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
  expect(sql.match(/on conflict \(\w+\) do nothing/g)).toHaveLength(2);
});
