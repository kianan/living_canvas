import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import {
  createMemoryMembershipStore,
  createSupabaseMembershipStore,
} from "./membershipStore.js";
import { createTankHandler } from "./tankHandler.js";

const url = "https://example.invalid/api/tank";
const s = randomUUID();
const key = randomUUID();
const post = (body: unknown) =>
  new Request(url, { method: "POST", body: JSON.stringify(body) });
const get = new Request(url + "?s=" + s);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("rejects invalid ids, malformed bodies, bad keys and owner fields", async () => {
  const store = createMemoryMembershipStore();
  const handle = createTankHandler(store);
  for (const request of [
    new Request(url),
    new Request(url + "?s=bad"),
    post({ s: "bad", key }),
    post({ s }),
    post({ s, key: "" }),
    post({ s, key: "a".repeat(1000) }),
    post({ s, key: 123 }),
    post({ s, key, owner: randomUUID() }),
    new Request(url, { method: "POST", body: "{" }),
  ]) {
    const response = await handle(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
  }
  expect(store.tanks.size).toBe(0);
});

it("stores only a hash, never replaces a registration, and keeps responses and logs public", async () => {
  const logs = (["log", "info", "warn", "error", "debug"] as const).map(
    (method) => vi.spyOn(console, method).mockImplementation(() => {}),
  );
  const store = createMemoryMembershipStore();
  const handle = createTankHandler(store);
  const hash = createHash("sha256").update(key).digest("hex");
  const first = await handle(post({ s, key }));
  expect(await first.json()).toEqual({ ok: true });
  const row = store.tanks.get(s)!;
  expect(row).toEqual({
    key_hash: hash,
    owner: null,
    animals: null,
    protected: false,
  });
  const owner = randomUUID();
  row.owner = owner;
  store.members.set(owner, { plan: "premium" });
  row.animals = 8;
  const snapshot = { ...row };
  const second = await handle(post({ s, key: randomUUID() }));
  expect(await second.json()).toEqual({ ok: true });
  expect(store.tanks.get(s)).toEqual(snapshot);
  expect(await (await handle(get)).json()).toEqual({
    maxAnimals: 40,
    types: null,
  });
  store.limitsOn = true;
  const response = await handle(get);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ maxAnimals: 8, types: null });
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

it.each(["fails", "takes five seconds"])(
  "fails open within 1.5 seconds when Supabase %s",
  async (mode) => {
    vi.useFakeTimers();
    const send = vi.fn<typeof fetch>(async () => {
      if (mode === "takes five seconds")
        await new Promise((resolve) => setTimeout(resolve, 5000));
      throw new Error("database unavailable");
    });
    const client = createClient("https://example.invalid", "test", {
      global: { fetch: send },
    });
    const handle = createTankHandler(createSupabaseMembershipStore(client));
    const read = handle(get);
    const write = handle(post({ s, key }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(await (await read).json()).toEqual({ maxAnimals: 40, types: null });
    expect((await write).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(2);
  },
);

it("uses a single insert ignoring duplicates and a single plan snapshot in Supabase", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(
      Response.json({
        limitsOn: true,
        tank: { protected: false, owner: randomUUID(), animals: null },
        member: { plan: "member" },
        plans: [
          { id: "member", max_animals: 9, max_types: 1, can_choose: false },
        ],
      }),
    );
  const client = createClient("https://example.invalid", "test", {
    global: { fetch: send },
  });
  const handle = createTankHandler(createSupabaseMembershipStore(client));
  expect((await handle(post({ s, key }))).status).toBe(200);
  expect(String(send.mock.calls[0][0])).toContain("id=eq." + s);
  expect(String(send.mock.calls[1][0])).toContain("/object/list/tanks");
  const [target, options] = send.mock.calls[2];
  expect(String(target)).toContain("/rest/v1/lc_tanks?on_conflict=id");
  expect(new Headers(options?.headers).get("prefer")).toContain(
    "resolution=ignore-duplicates",
  );
  expect(JSON.parse(String(options?.body))).toEqual({
    id: s,
    key_hash: createHash("sha256").update(key).digest("hex"),
  });
  expect(await (await handle(get)).json()).toEqual({
    maxAnimals: 9,
    types: ["fish-basic"],
  });
  expect(String(send.mock.calls[3][0])).toContain(
    "/rest/v1/rpc/lc_plan_inputs",
  );
  expect(send).toHaveBeenCalledTimes(4);
});
