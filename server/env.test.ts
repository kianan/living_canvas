import { describe, expect, it } from "vitest";
import { MissingEnvError, readSupabaseEnv } from "./env.js";

describe("readSupabaseEnv", () => {
  it("reads and trims SUPABASE_URL and SUPABASE_SECRET_KEY", () => {
    const env = readSupabaseEnv({
      SUPABASE_URL: "  https://example.supabase.co  ",
      SUPABASE_SECRET_KEY: "  fake-secret-value  ",
    });

    expect(env).toEqual({
      supabaseUrl: "https://example.supabase.co",
      supabaseSecretKey: "fake-secret-value",
    });
  });

  it("throws MissingEnvError naming SUPABASE_URL when missing or blank", () => {
    for (const url of [undefined, "", "   "]) {
      let caught: unknown;
      try {
        readSupabaseEnv({
          SUPABASE_URL: url,
          SUPABASE_SECRET_KEY: "fake-secret-value",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MissingEnvError);
      const err = caught as MissingEnvError;
      expect(err.variableName).toBe("SUPABASE_URL");
      expect(err.message).toContain("SUPABASE_URL");
      expect(err.message).not.toContain("fake-secret-value");
    }
  });

  it("throws MissingEnvError naming SUPABASE_SECRET_KEY when missing or blank", () => {
    for (const key of [undefined, "", "   "]) {
      let caught: unknown;
      try {
        readSupabaseEnv({
          SUPABASE_URL: "https://example.supabase.co",
          SUPABASE_SECRET_KEY: key,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(MissingEnvError);
      const err = caught as MissingEnvError;
      expect(err.variableName).toBe("SUPABASE_SECRET_KEY");
      expect(err.message).toContain("SUPABASE_SECRET_KEY");
      expect(err.message).not.toContain("https://example.supabase.co");
    }
  });
});
