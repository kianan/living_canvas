export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface PageCheckSpec {
  readonly path: string;
  readonly expectedH1: string;
}

export interface CheckResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: string;
}

export type ParseTargetUrlResult =
  | { readonly ok: true; readonly baseUrl: string }
  | { readonly ok: false; readonly error: string };

export interface BaseCheckOptions {
  baseUrl: string;
  fetch: FetchLike;
  timeoutMs?: number;
}

export interface CheckThemeOptions extends BaseCheckOptions {
  theme?: string;
}

export interface CheckUploadOptions extends BaseCheckOptions {
  tankId: string;
  drawingId: string;
  templateId?: string;
  pngBytes: Uint8Array;
}

export interface CheckListAndDownloadOptions extends BaseCheckOptions {
  tankId: string;
  drawingId: string;
  pngBytes: Uint8Array;
}

export interface CheckRejectAndEmptyOptions extends BaseCheckOptions {
  tankId: string;
  otherTankId: string;
  invalidDrawingId: string;
  templateId?: string;
}

export interface RunLiveChecksOptions {
  baseUrl: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  tankId?: string;
  otherTankId?: string;
  drawingId?: string;
  invalidDrawingId?: string;
  templateId?: string;
  theme?: string;
  pngBytes?: Uint8Array;
  onLine?: (line: string) => void;
}

export interface RunLiveChecksSummary {
  readonly ok: boolean;
  readonly exitCode: 0 | 1;
  readonly results: readonly CheckResult[];
  readonly lines: readonly string[];
}

export interface RunCliOptions {
  fetch?: FetchLike;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  timeoutMs?: number;
}

export const REQUEST_TIMEOUT_MS: number;
export const DEFAULT_THEME: string;
export const DEFAULT_TEMPLATE_ID: string;
export const USAGE: string;
export const PAGE_CHECKS: readonly PageCheckSpec[];

export function buildSamplePng(): Uint8Array;
export function parseTargetUrl(raw: unknown): ParseTargetUrlResult;
export function extractH1(html: string): string | null;
export function formatCheckLine(result: CheckResult): string;

export function checkPages(options: BaseCheckOptions): Promise<CheckResult>;
export function checkTheme(options: CheckThemeOptions): Promise<CheckResult>;
export function checkUploadIdempotency(
  options: CheckUploadOptions,
): Promise<CheckResult>;
export function checkListAndDownload(
  options: CheckListAndDownloadOptions,
): Promise<CheckResult>;
export function checkRejectTextAndOtherTankEmpty(
  options: CheckRejectAndEmptyOptions,
): Promise<CheckResult>;
export function checkCleanupUnauthorized(
  options: BaseCheckOptions,
): Promise<CheckResult>;

export function runLiveChecks(
  options: RunLiveChecksOptions,
): Promise<RunLiveChecksSummary>;

export function runCli(
  argv: readonly string[],
  options?: RunCliOptions,
): Promise<0 | 1>;
