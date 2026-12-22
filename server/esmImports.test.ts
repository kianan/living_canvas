import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SERVER_DIR, "..");

function listTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }

  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFiles(fullPath));
    } else if (
      entry.isFile() &&
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".d.ts")
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractRelativeSpecifiers(filePath: string): string[] {
  const sourceText = fs.readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );

  const specifiers: string[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  return specifiers.filter(
    (spec) => spec.startsWith("./") || spec.startsWith("../"),
  );
}

function resolveTsTarget(fromFile: string, specifier: string): string | null {
  const baseDir = path.dirname(fromFile);
  const candidates: string[] = [];

  if (specifier.endsWith(".js")) {
    const withoutExt = specifier.slice(0, -3);
    candidates.push(
      path.resolve(baseDir, `${withoutExt}.ts`),
      path.resolve(baseDir, `${withoutExt}.tsx`),
    );
  } else {
    candidates.push(
      path.resolve(baseDir, `${specifier}.ts`),
      path.resolve(baseDir, `${specifier}.tsx`),
      path.resolve(baseDir, specifier, "index.ts"),
    );
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  return null;
}

describe("ESM relative imports for server code", () => {
  it("ends every relative import in api/, server/, and the src/ files they import with .js", () => {
    const apiDir = path.join(ROOT_DIR, "api");
    const serverDir = path.join(ROOT_DIR, "server");
    const srcDir = path.join(ROOT_DIR, "src");

    const queue = [...listTsFiles(apiDir), ...listTsFiles(serverDir)];
    const visited = new Set<string>();
    const violations: Array<{ file: string; specifier: string }> = [];

    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) {
        continue;
      }
      const normalized = path.resolve(current);
      if (visited.has(normalized)) {
        continue;
      }
      visited.add(normalized);

      const specifiers = extractRelativeSpecifiers(normalized);
      for (const specifier of specifiers) {
        if (!specifier.endsWith(".js")) {
          violations.push({
            file: path.relative(ROOT_DIR, normalized),
            specifier,
          });
        }

        const resolved = resolveTsTarget(normalized, specifier);
        if (resolved !== null && !visited.has(resolved)) {
          queue.push(resolved);
        }
      }
    }

    const visitedFiles = Array.from(visited);
    expect(visitedFiles.some((f) => f.startsWith(`${apiDir}${path.sep}`))).toBe(
      true,
    );
    expect(
      visitedFiles.some((f) => f.startsWith(`${serverDir}${path.sep}`)),
    ).toBe(true);
    expect(visitedFiles.some((f) => f.startsWith(`${srcDir}${path.sep}`))).toBe(
      true,
    );
    expect(violations).toEqual([]);
  });
});
