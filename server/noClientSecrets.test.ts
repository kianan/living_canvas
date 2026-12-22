import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SERVER_DIR, "..");
const SRC_DIR = path.join(ROOT_DIR, "src");

const FORBIDDEN_SECRET_PATTERNS = ["SUPABASE_SECRET_KEY", "sb_secret_"] as const;

function listAllFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listAllFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("client source secret hygiene", () => {
  it("never mentions SUPABASE_SECRET_KEY or sb_secret_ anywhere under src/", () => {
    const files = listAllFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);

    const matches: Array<{ file: string; pattern: string }> = [];
    for (const file of files) {
      const contents = fs.readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
        if (contents.includes(pattern)) {
          matches.push({
            file: path.relative(ROOT_DIR, file),
            pattern,
          });
        }
      }
    }

    expect(matches).toEqual([]);
  });
});
