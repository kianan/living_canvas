import {
  inject as vercelInject,
  type BeforeSendEvent,
} from "@vercel/analytics";
import { isTestMode } from "./testHooks";

declare const __LC_ANALYTICS_ENABLED__: boolean | undefined;

export type AnalyticsInject = typeof vercelInject;

export interface StartAnalyticsOptions {
  readonly enabled?: boolean;
  readonly search?: string;
  readonly inject?: AnalyticsInject;
}

export function cleanAnalyticsUrl(url: string): string | null {
  if (typeof url !== "string" || url.length === 0) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  return `${parsed.origin}${parsed.pathname}`;
}

function readWindowSearch(): string {
  try {
    return typeof window !== "undefined" ? window.location.search : "";
  } catch {
    return "";
  }
}

export function startAnalytics(options: StartAnalyticsOptions = {}): void {
  const buildEnabled =
    typeof __LC_ANALYTICS_ENABLED__ !== "undefined" &&
    __LC_ANALYTICS_ENABLED__ === true;
  const enabled = options.enabled ?? buildEnabled;
  if (!enabled) {
    return;
  }

  const search = options.search ?? readWindowSearch();
  if (isTestMode(search)) {
    return;
  }

  const defaultInject: AnalyticsInject | null = buildEnabled
    ? vercelInject
    : null;
  const injectFn = options.inject ?? defaultInject;
  if (!injectFn) {
    return;
  }

  try {
    injectFn({
      mode: "production",
      debug: false,
      beforeSend: (event: BeforeSendEvent): BeforeSendEvent | null => {
        const cleanedUrl = cleanAnalyticsUrl(event.url);
        if (cleanedUrl === null) {
          return null;
        }
        return {
          ...event,
          url: cleanedUrl,
        };
      },
    });
  } catch {
    // Keep the page working even if analytics injection fails or is blocked.
  }
}
