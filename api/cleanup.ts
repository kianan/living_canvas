import { createClient } from "@supabase/supabase-js";
import { createCleanupHandler } from "../server/cleanupHandler.js";
import { readSupabaseEnv } from "../server/env.js";

const handler = createCleanupHandler({
  getSecret: () => process.env.CRON_SECRET,
  getStorage: () => {
    const env = readSupabaseEnv();
    const supabase = createClient(env.supabaseUrl, env.supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    return supabase.storage;
  },
});

export async function GET(request: Request): Promise<Response> {
  return handler(request);
}
