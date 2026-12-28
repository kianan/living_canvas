import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "../server/env.js";
import { createMeHandler, supabaseAccounts } from "../server/meHandler.js";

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
    return createMeHandler(supabaseAccounts(client));
  } catch {
    return createMeHandler(null);
  }
}

export const GET = makeHandler();
export const DELETE = GET;
