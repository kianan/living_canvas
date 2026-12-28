import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  deleteAccount,
  preview,
  supabaseDeletion,
  type DeletionStore,
} from "./deleteAccount.js";
import { deleted, me } from "../src/shared/me.js";
import { createSupabaseStore } from "./supabaseStore.js";

interface AccountStore {
  deletion: DeletionStore;
  verify(token: string): Promise<string | null>;
  member(userId: string): Promise<unknown>;
}

function json(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function bearerToken(request: Request) {
  return /^Bearer ([^\s,]+)$/i.exec(
    request.headers.get("Authorization") ?? "",
  )?.[1];
}

export function createMeHandler(store: AccountStore | null) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "DELETE")
      return json({ error: "method_not_allowed" }, 405);
    const token = bearerToken(request);
    const unauthorized = () => json({ error: "unauthorized" }, 401);
    if (!token) return unauthorized();
    try {
      if (!store) return json({ error: "unavailable" }, 503);
      const id = await store.verify(token);
      if (!id) return unauthorized();
      if (request.method === "DELETE") {
        const version = request.headers.get("If-Match");
        if (!version || !(await deleteAccount(store.deletion, id, version)))
          return json({ error: "preview_required" }, 412);
        return json(deleted.parse({ deleted: true }), 200);
      }
      if (new URL(request.url).searchParams.has("deletion"))
        return json((await preview(store.deletion, id)).summary, 200);
      return json(me.parse(await store.member(id)), 200);
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  };
}

const planRow = z.object({
  plan: z.string(),
  lc_plans: z.object({ can_choose: z.boolean(), max_animals: z.int() }),
});
const ownedRows = z.array(
  z.object({
    id: z.uuid(),
    animals: z.int().nullable(),
    created_at: z.string(),
    last_used_at: z.string(),
  }),
);

export async function verifyUser(client: SupabaseClient, token: string) {
  const { data, error } = await client.auth.getUser(token);
  if (error && (!error.status || error.status >= 500)) throw error;
  return error ? null : data.user.id;
}

export async function ensureMember(client: SupabaseClient, userId: string) {
  // The primary key arbitrates concurrent first visits. Never overwrite a plan.
  await client
    .from("lc_members")
    .upsert(
      { user_id: userId },
      { onConflict: "user_id", ignoreDuplicates: true },
    )
    .throwOnError();
}

export function supabaseAccounts(client: SupabaseClient): AccountStore {
  const drawings = createSupabaseStore(client.storage);
  return {
    deletion: supabaseDeletion(client, drawings),
    verify: (token) => verifyUser(client, token),
    async member(userId) {
      await ensureMember(client, userId);
      const { data } = await client
        .from("lc_members")
        .select("plan,lc_plans(can_choose,max_animals)")
        .eq("user_id", userId)
        .single()
        .throwOnError();
      const { plan, lc_plans } = planRow.parse(data);
      const rows = await client
        .from("lc_tanks")
        .select("id,animals,created_at,last_used_at")
        .eq("owner", userId)
        .order("last_used_at", { ascending: false })
        .limit(20)
        .throwOnError();
      const tanks = await Promise.all(
        ownedRows.parse(rows.data).map(async (row) => ({
          id: row.id,
          animals: row.animals,
          count: await drawings.count(row.id),
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at,
        })),
      );
      return {
        plan,
        canChoose: lc_plans.can_choose,
        maxChoice: lc_plans.max_animals,
        tanks,
      };
    },
  };
}
