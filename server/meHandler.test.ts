import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { createMeHandler, supabaseAccounts } from "./meHandler.js";

function fixture() {
  const id = "9a19c00b-9745-466e-9c8c-1c4234b6e6c0";
  let inserts = 0;
  let checks = 0;
  let plan: string | undefined;
  const client = createClient("https://project.example", "test-key", {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      async fetch(input, init) {
        const url = new URL(String(input));
        const headers = new Headers(init?.headers);
        if (url.pathname === "/auth/v1/user") {
          checks++;
          const token = headers.get("Authorization");
          if (token === "Bearer valid") return Response.json({ id });
          return Response.json(
            { message: "private auth failure", code: "bad_jwt" },
            { status: token === "Bearer expired" ? 403 : 401 },
          );
        }
        if (
          url.pathname === "/rest/v1/lc_tanks" &&
          url.searchParams.get("owner") === "eq." + id
        )
          return Response.json([]);
        if (url.pathname !== "/rest/v1/lc_members") throw new Error();
        if (init?.method === "POST") {
          expect(JSON.parse(String(init.body))).toEqual({ user_id: id });
          expect(url.searchParams.get("on_conflict")).toBe("user_id");
          expect(headers.get("Prefer")).toContain(
            "resolution=ignore-duplicates",
          );
          if (!plan) {
            inserts++;
            plan = "member";
          }
          return new Response(null, { status: 201 });
        }
        expect(url.searchParams.get("user_id")).toBe("eq." + id);
        return Response.json({
          plan,
          lc_plans: {
            can_choose: plan === "premium",
            max_animals: plan === "premium" ? 40 : 10,
          },
        });
      },
    },
  });
  const handler = createMeHandler(supabaseAccounts(client));
  return {
    read: (token?: string) =>
      handler(
        new Request("https://canvas.example/api/me?user_id=ignored", {
          headers: token ? { Authorization: "Bearer " + token } : {},
        }),
      ),
    upgrade: () => {
      plan = "premium";
    },
    stats: () => ({ inserts, checks }),
  };
}

it.each([undefined, "wrong", "expired", "another-project"])(
  "rejects %s without disclosing auth details",
  async (token) => {
    const api = fixture();
    const response = await api.read(token);
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(api.stats()).toEqual({ checks: token ? 1 : 0, inserts: 0 });
  },
);

it("creates one member on simultaneous first visits and preserves their plan", async () => {
  const api = fixture();
  for (const response of await Promise.all([
    api.read("valid"),
    api.read("valid"),
  ])) {
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      plan: "member",
      canChoose: false,
      maxChoice: 10,
      tanks: [],
    });
  }
  api.upgrade();
  expect(await (await api.read("valid")).json()).toEqual({
    plan: "premium",
    canChoose: true,
    maxChoice: 40,
    tanks: [],
  });
  expect(api.stats()).toEqual({ checks: 3, inserts: 1 });
});
