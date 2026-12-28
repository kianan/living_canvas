import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseStore } from "./supabaseStore.js";
import { memoryDeletion, supabaseDeletion } from "./deleteAccount.js";
import { createMeHandler } from "./meHandler.js";
import { createMemoryMembershipStore } from "./membershipStore.js";
import { createMemoryStore } from "./memoryStore.js";

async function fixture(size = 1) {
  const drawings = createMemoryStore();
  const membership = createMemoryMembershipStore(drawings);
  const user = "pretend-member";
  membership.members.set(user, { plan: "member" });
  membership.members.set("other", { plan: "member" });
  async function add(owner: string | null, protectedTank = false) {
    const id = randomUUID();
    membership.tanks.set(id, {
      owner,
      protected: protectedTank,
      animals: null,
      key_hash: null,
    });
    for (let i = 0; i < 2; i++)
      await drawings.save({
        sessionId: id,
        id: randomUUID(),
        png: new Uint8Array(),
        templateId: "fish-basic",
      });
    return id;
  }
  const mine = await Promise.all(Array.from({ length: size }, () => add(user)));
  const kept = await add(user, true);
  const other = await add("other");
  const guest = await add(null);
  const deletion = memoryDeletion(membership, drawings);
  const handle = createMeHandler({
    verify: membership.verify,
    deletion,
    member: async () => {
      throw new Error();
    },
  });
  const auth = "Bearer pretend-access";
  async function preview() {
    const response = await handle(
      new Request("https://example.org/api/me?deletion", {
        headers: { Authorization: auth },
      }),
    );
    expect(response.status).toBe(200);
    return response.json();
  }
  function remove(version: string, token: string | null = auth) {
    return handle(
      new Request("https://example.org/api/me?s=" + other, {
        method: "DELETE",
        headers: {
          "If-Match": version,
          ...(token ? { Authorization: token } : {}),
        },
      }),
    );
  }
  async function verifyKept() {
    for (const id of [kept, other, guest])
      expect(await drawings.count(id)).toBe(2);
    expect(membership.tanks.get(kept)).toMatchObject({
      protected: true,
      owner: null,
    });
    expect(membership.tanks.get(other)?.owner).toBe("other");
    expect(membership.tanks.get(guest)?.owner).toBeNull();
    expect([...membership.members.keys()]).toEqual(["other"]);
  }
  return { mine, drawings, membership, deletion, preview, remove, verifyKept };
}

it("counts and clears all owned unprotected tanks beyond the list limit", async () => {
  const api = await fixture(25);
  const summary = await api.preview();
  expect(summary).toMatchObject({ aquariums: 25, drawings: 50, protected: 1 });
  expect((await api.remove(summary.version)).status).toBe(200);
  for (const id of api.mine) {
    expect(await api.drawings.count(id)).toBe(0);
    expect(api.membership.tanks.has(id)).toBe(false);
  }
  await api.verifyKept();
});

it.each(["clear", "removeTank", "removeMember"] as const)(
  "can resume after a failure following %s",
  async (step) => {
    const api = await fixture(2);
    const original = api.deletion[step];
    vi.spyOn(api.deletion, step).mockImplementationOnce(
      async (user: string, id?: string, expected?: number) => {
        await original(user, id!, expected!);
        throw new Error("lost response");
      },
    );
    expect((await api.remove((await api.preview()).version)).status).toBe(503);
    expect((await api.remove((await api.preview()).version)).status).toBe(200);
    for (const id of api.mine) {
      expect(await api.drawings.count(id)).toBe(0);
      expect(api.membership.tanks.has(id)).toBe(false);
    }
    await api.verifyKept();
  },
);

it.each([null, "Bearer wrong"])(
  "does nothing with authorization %s",
  async (token) => {
    const api = await fixture();
    const summary = await api.preview();
    const read = vi.spyOn(api.deletion, "owned");
    expect((await api.remove(summary.version, token)).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(await api.preview()).toEqual(summary);
  },
);

it.each(["owner", "protected"])(
  "rechecks %s between listing and clearing",
  async (change) => {
    const api = await fixture();
    const { version } = await api.preview();
    const id = api.mine[0];
    const tank = api.membership.tanks.get(id)!;
    const clear = api.deletion.clear;
    api.deletion.clear = async (user, id, expected) => {
      if (change === "owner") tank.owner = "other";
      else tank.protected = true;
      await clear(user, id, expected);
    };
    expect((await api.remove(version)).status).toBe(503);
    expect(await api.drawings.count(id)).toBe(2);
    expect(api.membership.tanks.get(id)).toBe(tank);
  },
);

it("rejects a stale confirmation before clearing any tank", async () => {
  const api = await fixture(2);
  const { version } = await api.preview();
  api.membership.tanks.get(api.mine[1])!.protected = true;
  expect((await api.remove(version)).status).toBe(412);
  expect(await api.drawings.count(api.mine[0])).toBe(2);
});

it("never invokes Auth user deletion or deletes shared users in SQL", () => {
  for (const root of ["api", "server", "src", "supabase"]) {
    for (const file of readdirSync(root, {
      recursive: true,
      encoding: "utf8",
    })) {
      if (!/\.(ts|sql|js)$/.test(file) || file.endsWith(".test.ts")) continue;
      expect(readFileSync(root + "/" + file, "utf8"), file).not.toMatch(
        /\bdeleteUser\b|delete\s+from\s+"?auth"?\."?users\b|auth\/v1\/admin\/users/i,
      );
    }
  }
});

it("checks the database after listing files and before every Storage batch", async () => {
  const id = randomUUID();
  const user = randomUUID();
  const events: string[] = [];
  const files = Array.from({ length: 101 }, () => ({
    name: randomUUID() + ".fish-basic.png",
  }));
  const client = createClient("https://project.example", "test-key", {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      async fetch(input, init) {
        const url = new URL(String(input));
        if (url.pathname === "/storage/v1/object/list/tanks") {
          events.push("list");
          const { offset, limit } = JSON.parse(String(init?.body));
          return Response.json(files.slice(offset, offset + limit));
        }
        if (url.pathname === "/rest/v1/lc_tanks") {
          events.push("check");
          expect(url.searchParams.get("id")).toBe("eq." + id);
          expect(url.searchParams.get("owner")).toBe("eq." + user);
          expect(url.searchParams.get("protected")).toBe("eq.false");
          return Response.json(
            events.includes("remove")
              ? null
              : { id, owner: user, protected: false },
          );
        }
        if (
          url.pathname === "/storage/v1/object/tanks" &&
          init?.method === "DELETE"
        ) {
          events.push("remove");
          return Response.json([]);
        }
        throw new Error("Unexpected request");
      },
    },
  });
  const store = supabaseDeletion(client, createSupabaseStore(client.storage));
  await expect(store.clear(user, id, files.length)).rejects.toThrow(
    "Cannot confirm",
  );
  expect(events).toEqual(["list", "list", "check", "remove", "check"]);
});
