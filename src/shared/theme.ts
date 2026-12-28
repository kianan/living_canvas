import {
  THEME_NAME_PATTERN,
  themeManifestSchema,
  type ThemeManifest,
} from "./types";

interface ValidationIssue {
  readonly path: ReadonlyArray<PropertyKey>;
  readonly message: string;
}

function formatValidationIssues(
  issues: ReadonlyArray<ValidationIssue>,
): string {
  return issues
    .map((issue) => {
      const field = issue.path.map(String).join(".");
      return field ? `${field}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

export async function loadTheme(name: string): Promise<ThemeManifest> {
  if (!THEME_NAME_PATTERN.test(name)) {
    throw new Error(
      `Failed to load theme "${name}": invalid theme name (must contain only lowercase letters, digits, and hyphens)`,
    );
  }

  const url = `/themes/${name}/theme.json`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to load theme "${name}": failed to fetch ${url} (${reason})`,
      { cause: error },
    );
  }

  if (!response.ok) {
    const statusDetail = response.statusText
      ? `${response.status} ${response.statusText}`
      : String(response.status);
    throw new Error(
      `Failed to load theme "${name}": HTTP ${statusDetail} fetching ${url}`,
    );
  }

  const contentType = response.headers?.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("text/html")) {
    throw new Error(
      `Failed to load theme "${name}": expected JSON response, got ${contentType}`,
    );
  }

  let data: unknown;
  try {
    if (typeof response.text === "function") {
      const raw = await response.text();
      data = JSON.parse(raw) as unknown;
    } else {
      data = (await response.json()) as unknown;
    }
  } catch (error) {
    throw new Error(
      `Failed to load theme "${name}": response is not valid JSON`,
      { cause: error },
    );
  }

  // A stale unlock list must not prevent the artwork from loading.
  if (
    data &&
    typeof data === "object" &&
    "unlockOrder" in data &&
    Array.isArray(data.unlockOrder) &&
    "templates" in data &&
    Array.isArray(data.templates)
  ) {
    const known = new Set<unknown>(data.templates);
    const order = data.unlockOrder.filter((id: unknown) => known.delete(id));
    if (known.delete("fish-basic")) order.unshift("fish-basic");
    data.unlockOrder = [...order, ...known];
  }
  const parsed = themeManifestSchema.safeParse(data);
  if (!parsed.success) {
    const details = formatValidationIssues(parsed.error.issues);
    throw new Error(
      `Failed to load theme "${name}": invalid manifest (${details})`,
    );
  }

  return parsed.data;
}
