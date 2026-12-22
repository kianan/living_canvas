import type { DisplayLook } from "../shared/types";

export function parseDisplayLook(value: unknown): DisplayLook | null {
  if (value === "flat" || value === "puffy") {
    return value;
  }
  return null;
}

/**
 * Resolves the active display look from URL query parameters and `theme.json`.
 * - `?look=puffy` or `?look=flat` in the URL wins.
 * - Any other `?look=...` value counts as `"flat"`.
 * - When `?look` is absent, falls back to `themeLook` if valid, else `"flat"`.
 */
export function resolveDisplayLook(
  search: string,
  themeLook?: unknown,
): DisplayLook {
  const params = new URLSearchParams(search);
  if (params.has("look")) {
    return parseDisplayLook(params.get("look")) ?? "flat";
  }
  return parseDisplayLook(themeLook) ?? "flat";
}
