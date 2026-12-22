import {
  THEME_NAME_PATTERN,
  templateMetaSchema,
  type TemplateMeta,
} from "./types";

export const DEFAULT_TEMPLATE_META: Readonly<TemplateMeta> = Object.freeze({
  facing: "right",
  swimAxis: "x",
  baseSize: 1,
  bend: 0.25,
});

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

function defaultMetaCopy(): TemplateMeta {
  return { ...DEFAULT_TEMPLATE_META };
}

function hasTemplateId(
  knownTemplates: ReadonlySet<string> | readonly string[],
  templateId: string,
): boolean {
  if (knownTemplates instanceof Set) {
    return knownTemplates.has(templateId);
  }
  return knownTemplates.includes(templateId);
}

const templateMetaCache = new Map<string, Promise<TemplateMeta>>();

export function clearTemplateMetaCache(): void {
  templateMetaCache.clear();
}

async function fetchTemplateMeta(
  themeName: string,
  templateId: string,
  knownTemplates?: ReadonlySet<string> | readonly string[],
): Promise<TemplateMeta> {
  if (!THEME_NAME_PATTERN.test(themeName)) {
    console.warn(
      `Using default template metadata for "${templateId}": invalid theme name "${themeName}"`,
    );
    return defaultMetaCopy();
  }

  if (!THEME_NAME_PATTERN.test(templateId)) {
    console.warn(
      `Using default template metadata: invalid template id "${templateId}"`,
    );
    return defaultMetaCopy();
  }

  if (knownTemplates && !hasTemplateId(knownTemplates, templateId)) {
    console.warn(
      `Using default template metadata: unknown template "${templateId}" in theme "${themeName}"`,
    );
    return defaultMetaCopy();
  }

  const url = `/themes/${themeName}/templates/${templateId}.json`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `Using default template metadata for "${templateId}": failed to fetch ${url} (${reason})`,
    );
    return defaultMetaCopy();
  }

  if (!response.ok) {
    const statusDetail = response.statusText
      ? `${response.status} ${response.statusText}`
      : String(response.status);
    console.warn(
      `Using default template metadata for "${templateId}": HTTP ${statusDetail} fetching ${url}`,
    );
    return defaultMetaCopy();
  }

  const contentType = response.headers?.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("text/html")) {
    console.warn(
      `Using default template metadata for "${templateId}": expected JSON from ${url}, got ${contentType}`,
    );
    return defaultMetaCopy();
  }

  let data: unknown;
  try {
    if (typeof response.text === "function") {
      const raw = await response.text();
      data = JSON.parse(raw) as unknown;
    } else {
      data = (await response.json()) as unknown;
    }
  } catch {
    console.warn(
      `Using default template metadata for "${templateId}": response from ${url} is not valid JSON`,
    );
    return defaultMetaCopy();
  }

  const parsed = templateMetaSchema.safeParse(data);
  if (!parsed.success) {
    const details = formatValidationIssues(parsed.error.issues);
    console.warn(
      `Using default template metadata for "${templateId}": invalid metadata (${details})`,
    );
    return defaultMetaCopy();
  }

  return parsed.data;
}

/**
 * Loads and validates `/themes/<theme>/templates/<templateId>.json` once per
 * `(theme, templateId)` pair. Any unknown template, 404, network error, or
 * invalid payload logs a single warning and resolves to DEFAULT_TEMPLATE_META.
 */
export function loadTemplateMeta(
  themeName: string,
  templateId: string,
  knownTemplates?: ReadonlySet<string> | readonly string[],
): Promise<TemplateMeta> {
  const cacheKey = `${themeName}/${templateId}`;
  const cached = templateMetaCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const pending = fetchTemplateMeta(themeName, templateId, knownTemplates);
  templateMetaCache.set(cacheKey, pending);
  return pending;
}
