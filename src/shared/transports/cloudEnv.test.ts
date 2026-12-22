import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../id";
import { CloudTransport, type SupabaseModuleLike } from "./cloud";

const LINK = "https://example.supabase.co";
const KEY = "sb_publishable_fake_key";

/** Subscribes once and returns the address and key the live connection used. */
async function usedConnection(): Promise<[string, string] | null> {
  let used: [string, string] | null = null;
  const loadSupabase = vi.fn(
    async (): Promise<SupabaseModuleLike> => ({
      createClient(url, key) {
        used = [url, key];
        return {
          channel: () => ({ on: () => undefined, subscribe: () => undefined }),
        };
      },
    }),
  );
  const transport = new CloudTransport({
    fetch: async () => Response.json({ drawings: [] }),
    loadSupabase,
    document: null,
    window: null,
  });
  const unsubscribe = transport.subscribe(newId(), () => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
  unsubscribe();
  return used;
}

describe("Supabase settings from Vercel's integration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the NEXT_PUBLIC_ values when no VITE_ values are set", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", LINK);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", KEY);
    expect(await usedConnection()).toEqual([LINK, KEY]);
  });

  it("prefers the VITE_ values when both are set", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", LINK);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", KEY);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://other.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_other");
    expect(await usedConnection()).toEqual([LINK, KEY]);
  });

  it("stays without a live connection when neither is set", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(await usedConnection()).toBeNull();
  });
});
