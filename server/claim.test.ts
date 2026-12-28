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

function registrationRequest(signed: boolean, secret: string = key) {
  return new Request("https://example.invalid/api/tank", {
    method: "POST",
    headers: signed ? { Authorization: "Bearer pretend-access-" + alice } : {},
    body: JSON.stringify({ s, key: secret }),
  });
}

it.each([true, false])(
  "memory leaves unregistered drawings alone and fails closed on count errors (signed: %s)",
  async (signed) => {
    const count = vi.fn<(id: string) => Promise<number>>().mockResolvedValue(1);
    const store = createMemoryMembershipStore({ count });
    const handle = createTankHandler(store);
    const response = await handle(registrationRequest(signed));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: !signed });
    expect(count).toHaveBeenCalledWith(s);
    expect(store.tanks.size).toBe(0);
    count.mockRejectedValueOnce(new Error("unavailable"));
    expect((await handle(registrationRequest(signed))).status).toBe(503);
    expect(store.tanks.size).toBe(0);
    expect(store.members.size).toBe(0);
    expect(store.dates.size).toBe(0);
  },
);

it("memory creates an owned empty tank and never claims a keyless row", async () => {
  const count = vi.fn(async () => 0);
  const store = createMemoryMembershipStore({ count });
  const handle = createTankHandler(store);
  expect(await (await handle(registrationRequest(true))).json()).toEqual({
    ok: true,
  });
  const row = store.tanks.get(s)!;
  expect(row.owner).toBe(alice);
  row.owner = null;
  row.key_hash = null;
  await handle(registrationRequest(false));
  for (const secret of [key, randomUUID()]) {
    const response = await handle(registrationRequest(true, secret));
    expect(await response.json()).toEqual({ ok: false });
  }
  expect(row.owner).toBeNull();
  expect(row.key_hash).toBeNull();
  expect(count).toHaveBeenCalledTimes(1);
});

function supabaseFixture(files: Response, keyless = false) {
  const writes: { method: string; url: URL; body: unknown }[] = [];
  const prefixes: string[] = [];
  const client = createClient("https://example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const url = new URL(String(input));
        if (url.pathname === "/auth/v1/user")
          return Response.json({ id: alice });
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        if (url.pathname === "/storage/v1/object/list/tanks") {
          prefixes.push(body.prefix);
          return files.clone();
        }
        if (method === "GET") {
          if (url.searchParams.has("owner"))
            return Response.json(
              keyless ? [] : [{ last_used_at: new Date().toISOString() }],
            );
          return Response.json(keyless ? [{ id: s, key_hash: null }] : []);
        }
        writes.push({ method, url, body });
        return new Response(null, { status: 204 });
      },
    },
  });
  return {
    handle: createTankHandler(createSupabaseMembershipStore(client)),
    writes,
    prefixes,
  };
}

it.each([true, false])(
  "Supabase refuses registration over drawings and makes no writes on count failure (signed: %s)",
  async (signed) => {
    const legacy = supabaseFixture(
      Response.json([{ name: randomUUID() + ".fish-basic.png" }]),
    );
    const response = await legacy.handle(registrationRequest(signed));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: !signed });
    expect(legacy.prefixes).toEqual([s]);
    expect(legacy.writes).toEqual([]);

    for (const files of [
      Response.json({ message: "unavailable" }, { status: 400 }),
      Response.json(null),
    ]) {
      const failed = supabaseFixture(files);
      const result = await failed.handle(registrationRequest(signed));
      expect(result.status).toBe(503);
      expect(failed.prefixes).toEqual([s]);
      expect(failed.writes).toEqual([]);
    }
  },
);

it("Supabase inserts an empty tank with the verified owner", async () => {
  const { handle, writes, prefixes } = supabaseFixture(Response.json([]));
  const response = await handle(registrationRequest(true));
  expect(await response.json()).toEqual({ ok: true });
  expect(prefixes).toEqual([s]);
  const inserts = writes.filter(
    (w) => w.method === "POST" && w.url.pathname === "/rest/v1/lc_tanks",
  );
  expect(inserts.map((w) => w.body)).toEqual([
    {
      id: s,
      owner: alice,
      key_hash: createHash("sha256").update(key).digest("hex"),
    },
  ]);
});

it("Supabase never replaces a null key or counts an existing tank", async () => {
  const { handle, writes, prefixes } = supabaseFixture(Response.json([]), true);
  await handle(registrationRequest(false));
  for (const secret of [key, randomUUID()]) {
    const response = await handle(registrationRequest(true, secret));
    expect(await response.json()).toEqual({ ok: false });
  }
  expect(prefixes).toEqual([]);
  const tankWrites = writes.filter(
    (w) => w.url.pathname === "/rest/v1/lc_tanks",
  );
  for (const write of tankWrites) {
    expect(write.method).toBe("PATCH");
    expect(write.body).toEqual({ owner: alice });
    expect(write.url.searchParams.get("owner")).toBe("is.null");
    expect(write.url.searchParams.get("key_hash")).toMatch(/^eq\.[a-f0-9]{64}$/);
  }
});
