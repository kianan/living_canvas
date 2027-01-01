import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

it("keeps scene modules acyclic and independent of DisplayScene", () => {
  const directory = resolve(import.meta.dirname, "scene");
  const scene = resolve(import.meta.dirname, "scene.ts");
  const visited = new Set<string>();
  const stack: string[] = [];

  function visit(file: string): void {
    expect(file, stack.join(" -> ")).not.toBe(scene);
    expect(stack, [...stack, file].join(" -> ")).not.toContain(file);
    if (visited.has(file)) return;

    stack.push(file);
    const { importedFiles } = ts.preProcessFile(
      readFileSync(file, "utf8"),
      true,
      true,
    );
    for (const { fileName } of importedFiles) {
      if (!fileName.startsWith(".")) continue;
      const { resolvedModule } = ts.resolveModuleName(
        fileName,
        file,
        { moduleResolution: ts.ModuleResolutionKind.Bundler },
        ts.sys,
      );
      if (resolvedModule?.resolvedFileName.endsWith(".ts")) {
        visit(resolve(resolvedModule.resolvedFileName));
      }
    }
    stack.pop();
    visited.add(file);
  }

  for (const file of readdirSync(directory, {
    recursive: true,
    encoding: "utf8",
  })) {
    if (file.endsWith(".ts")) visit(resolve(directory, file));
  }
  expect(visited.size).toBeGreaterThan(0);
});
