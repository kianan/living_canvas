import { createSupabaseMembershipStore } from "../server/membershipStore.js";
import { createClient } from "@supabase/supabase-js";
import { createDrawingsHandler } from "../server/drawingsHandler.js";
import {
  MissingEnvError,
  readSupabaseEnv,
  type SupabaseEnv,
} from "../server/env.js";
import { createSupabaseNotifier } from "../server/supabaseNotifier.js";
import { createSupabaseStore } from "../server/supabaseStore.js";

let cachedHandler: ((request: Request) => Promise<Response>) | null = null;

function notConfiguredResponse(): Response {
  return new Response(JSON.stringify({ error: "not_configured" }), {
    status: 503,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function getOrCreateHandler():
  ((request: Request) => Promise<Response>) | null {
  if (cachedHandler !== null) {
    return cachedHandler;
  }

  let env: SupabaseEnv;
  try {
    env = readSupabaseEnv();
  } catch (error) {
    if (error instanceof MissingEnvError) {
      console.error(
        `Missing required environment variable: ${error.variableName}`,
      );
      return null;
    }
    throw error;
  }

  const supabase = createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const store = createSupabaseStore(supabase.storage);
  const notifier = createSupabaseNotifier({
    supabaseUrl: env.supabaseUrl,
    secretKey: env.supabaseSecretKey,
    fetch: globalThis.fetch,
  });

  cachedHandler = createDrawingsHandler({
    store,
    notifier,
    readPlan: createSupabaseMembershipStore(supabase).plan,
    async readProtection(id, signal) {
      const { data, error } = await supabase
        .from("lc_tanks")
        .select("protected")
        .eq("id", id)
        .abortSignal(signal)
        .retry(false);
      if (error !== null) throw error;
      return data;
    },
  });
  return cachedHandler;
}

async function handle(request: Request): Promise<Response> {
  const handler = getOrCreateHandler();
  if (handler === null) {
    return notConfiguredResponse();
  }
  return handler(request);
}

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}
