import { THEME_NAME_PATTERN } from "../shared/types";

export async function loadTemplateSvg(
  themeName: string,
  templateId: string,
): Promise<string> {
  if (!THEME_NAME_PATTERN.test(themeName)) {
    throw new Error(`Invalid theme name "${themeName}"`);
  }
  if (!THEME_NAME_PATTERN.test(templateId)) {
    throw new Error(`Invalid template id "${templateId}"`);
  }

  const url = `/themes/${themeName}/templates/${templateId}.svg`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to fetch template "${templateId}" (${reason})`, {
      cause: error,
    });
  }

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} loading template "${templateId}" from ${url}`,
    );
  }

  const contentType = response.headers?.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("text/html")) {
    throw new Error(
      `Expected SVG for template "${templateId}", got ${contentType}`,
    );
  }

  const svgText = await response.text();
  if (!svgText.trim()) {
    throw new Error(`Template "${templateId}" is empty`);
  }

  return svgText;
}
