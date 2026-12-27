import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "../server/env.js";
import { createSupabaseMembershipStore } from "../server/membershipStore.js";
import { createTankHandler } from "../server/tankHandler.js";

function makeHandler() {
  try {
    const { supabaseUrl, supabaseSecretKey } = readSupabaseEnv();
    const client = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    return createTankHandler(createSupabaseMembershipStore(client));
  } catch {
    return createTankHandler(null);
  }
}

const handler = makeHandler();
export async function GET(request: Request): Promise<Response> {
  return handler(request);
}
export async function POST(request: Request): Promise<Response> {
  return handler(request);
}
