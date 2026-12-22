export interface SupabaseEnv {
  supabaseUrl: string;
  supabaseSecretKey: string;
}

export class MissingEnvError extends Error {
  readonly variableName: string;

  constructor(variableName: string) {
    super(`Missing required environment variable: ${variableName}`);
    this.name = "MissingEnvError";
    this.variableName = variableName;
  }
}

function readRequiredEnv(
  env: Record<string, string | undefined>,
  name: string,
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new MissingEnvError(name);
  }
  return value;
}

export function readSupabaseEnv(
  env: Record<string, string | undefined> = process.env,
): SupabaseEnv {
  const supabaseUrl = readRequiredEnv(env, "SUPABASE_URL");
  const supabaseSecretKey = readRequiredEnv(env, "SUPABASE_SECRET_KEY");
  return { supabaseUrl, supabaseSecretKey };
}
