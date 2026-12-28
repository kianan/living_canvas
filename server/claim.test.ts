import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import {
  createSupabaseMembershipStore,
  createMemoryMembershipStore,
} from "./membershipStore.js";
import { createTankHandler } from "./tankHandler.js";

const alice = randomUUID();
const bob = randomUUID();
const s = randomUUID();
const key = randomUUID();

async function fixture() {
  const store = createMemoryMembershipStore();
  const handle = createTankHandler(store);
  async function post(user?: string, secret?: string) {
    const response = await handle(
      new Request("https://example.invalid/api/tank", {
        method: "POST",
        headers: user ? { Authorization: "Bearer pretend-access-" + user } : {},
        body: JSON.stringify({ s, key: secret }),
      }),
    );
    expect(response.status).toBe(200);
    return response.json();
  }
  await post(undefined, key);
  return { store, post };
}

afterEach(() => {
  vi.useRealTimers();
});

it("requires the original key, accepts the same owner and refuses others privately", async () => {
  const { store, post } = await fixture();
  expect(await post(alice)).toEqual({ ok: false });
  expect(await post(alice, randomUUID())).toEqual({ ok: false });
  expect(store.tanks.get(s)?.owner).toBeNull();
  expect(await post(alice, key)).toEqual({ ok: true });
  expect(await post(alice, key)).toEqual({ ok: true });
  expect(await post(alice)).toEqual({ ok: true });
  expect(await post(bob, key)).toEqual({ ok: false });
  expect(await post(bob)).toEqual({ ok: false });
  expect(store.tanks.get(s)?.owner).toBe(alice);
});

it("only one simultaneous claimant wins", async () => {
  const { post, store } = await fixture();
  const results = await Promise.all([post(alice, key), post(bob, key)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(store.tanks.get(s)?.owner).toBe(results[0].ok ? alice : bob);
});

it("records an owner's use at most hourly, including visits without a key", async () => {
  vi.useFakeTimers();
  const { store, post } = await fixture();
  const date = store.dates.get(s)!;
  const initial = date.lastUsedAt;
  await post(alice, key);
  vi.advanceTimersByTime(3599999);
  await post(alice);
  expect(date.lastUsedAt).toBe(initial);
  vi.advanceTimersByTime(1);
  await post(bob);
  expect(date.lastUsedAt).toBe(initial);
  await post(alice);
  expect(date.lastUsedAt).toBe(new Date().toISOString());
});

it("uses the verified user and conditional Supabase writes for ownership and hourly use", async () => {
  const now = new Date("2026-09-02T12:00:00Z");
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const requests: { url: URL; method: string; body: unknown }[] = [];
  const client = createClient("https://example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(String(input));
        if (url.pathname === "/auth/v1/user") {
          expect(new Headers(init?.headers).get("authorization")).toBe(
            "Bearer test-access",
          );
          return Response.json({ id: alice });
        }
        requests.push({
          url,
          method: init?.method ?? "GET",
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        if (init?.method === "GET")
          return Response.json([{ last_used_at: "2026-09-01T12:00:00Z" }]);
        return new Response(null, { status: 204 });
      },
    },
  });
  const handle = createTankHandler(createSupabaseMembershipStore(client));
  const response = await handle(
    new Request("https://example.invalid/api/tank", {
      method: "POST",
      headers: { Authorization: "Bearer test-access" },
      body: JSON.stringify({ s, key }),
    }),
  );
  expect(await response.json()).toEqual({ ok: true });
  const hash = createHash("sha256").update(key).digest("hex");
  const writes = requests.filter((r) => r.method === "PATCH");
  expect(writes).toHaveLength(2);
  const [claim, touch] = writes;
  expect(claim.body).toEqual({ owner: alice });
  expect(Object.fromEntries(claim.url.searchParams)).toMatchObject({
    id: "eq." + s,
    owner: "is.null",
    key_hash: "eq." + hash,
  });
  expect(touch.body).toEqual({ last_used_at: now.toISOString() });
  expect(Object.fromEntries(touch.url.searchParams)).toMatchObject({
    id: "eq." + s,
    owner: "eq." + alice,
    last_used_at: "lte.2026-09-02T11:00:00.000Z",
  });
  expect(JSON.stringify(requests)).not.toContain(key);
});
