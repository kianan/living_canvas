import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("creates only the four private membership tables and preserves existing settings", () => {
  const sql = readFileSync(
    "supabase/membership-1-tables.sql",
    "utf8",
  ).toLowerCase();
  expect(sql).not.toMatch(/\b(policy|policies|trigger|drop)\b/);
  const names = Array.from(
    sql.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.(\w+)/g),
    (match) => match[1],
  );
  expect(sql.match(/create\s+table\b/g)).toHaveLength(names.length);
  expect(names.sort()).toEqual([
    "lc_config",
    "lc_members",
    "lc_plans",
    "lc_tanks",
  ]);
  for (const name of names) {
    expect(sql).toContain(
      "alter table public." + name + " enable row level security",
    );
  }
  expect(sql).toContain("('limits_on', 'false')");
  // No statement may name a table that isn't ours, except the reference to the sign-ins.
  const others = Array.from(sql.matchAll(/\b(?:public|auth|storage)\.(\w+)/g), (m) => m[1]);
  expect(others.filter((name) => !name.startsWith("lc_"))).toEqual(["users"]);
  expect(sql).toContain("from anon, authenticated");
  expect(sql.match(/on conflict \(\w+\) do nothing/g)).toHaveLength(2);
});

it("gives the tank function the theme file it reads, so that limits can work on Vercel", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    functions?: Record<string, { includeFiles?: string }>;
  };
  expect(config.functions?.["api/tank.ts"]?.includeFiles).toBe(
    "public/themes/aquarium/theme.json",
  );
});
