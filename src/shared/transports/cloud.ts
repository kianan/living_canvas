import { z } from "zod";
import { cleanName } from "../animalName";
import { newId } from "../id";
import { isValidSessionId } from "../session";
import type { DrawingMeta, DrawingTransport } from "../transport";
import type { Drawing } from "../types";
import {
  connectLiveSignal,
  type LiveSignalChannel,
  type LiveSignalClient,
} from "./liveSignal";

const DEFAULT_API_PATH = "/api/drawings";
const DEFAULT_SUBMIT_TIMEOUT_MS = 20_000;
const DEFAULT_LIST_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_INTERVAL_MS = 10_000;
const DEFAULT_CONNECTED_POLL_INTERVAL_MS = 60_000;

export const drawingSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  templateId: z.string().min(1),
  imageUrl: z.string().min(1),
  createdAt: z.string().min(1),
  name: z.string().optional(),
});

export const listDrawingsResponseSchema = z.object({
  drawings: z.array(drawingSchema),
});

export class CloudTransportError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? `Cloud transport request failed (${status}: ${code})`);
    this.name = "CloudTransportError";
    this.status = status;
    this.code = code;
  }
}

export interface VisibilityDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface OnlineWindow {
  addEventListener(type: "online", listener: () => void): void;
  removeEventListener(type: "online", listener: () => void): void;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface SupabaseModuleLike {
  createClient(url: string, key: string): LiveSignalClient;
}

export interface CloudTransportOptions {
  fetch?: FetchLike;
  apiPath?: string;
  submitTimeoutMs?: number;
  listTimeoutMs?: number;
  pollIntervalMs?: number;
  connectedPollIntervalMs?: number;
  document?: VisibilityDocument | null;
  window?: OnlineWindow | null;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  loadSupabase?: () => Promise<SupabaseModuleLike>;
}

interface SubscriptionState {
  active: boolean;
  inFlight: boolean;
  pendingCheck: boolean;
  controller: AbortController | null;
  readonly seenIds: Set<string>;
  readonly triggerCheck: () => void;
}

function assertValidSessionId(sessionId: string): void {
  if (!isValidSessionId(sessionId)) {
    throw new Error(`Invalid session id: "${sessionId}"`);
  }
}

function sortOldestFirst(drawings: readonly Drawing[]): Drawing[] {
  return [...drawings].sort((a, b) => {
    if (a.createdAt < b.createdAt) {
      return -1;
    }
    if (a.createdAt > b.createdAt) {
      return 1;
    }
    return 0;
  });
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.map(String).join(".");
      return field ? `${field}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

async function extractErrorCode(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof (data as { error: unknown }).error === "string" &&
      (data as { error: string }).error.length > 0
    ) {
      return (data as { error: string }).error;
    }
  } catch {
    // Non-JSON or empty error response body.
  }
  return "http_error";
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch (error) {
    throw new Error("Invalid JSON response from drawings API", {
      cause: error,
    });
  }
}

function parseDrawing(data: unknown): Drawing {
  const parsed = drawingSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(
      `Invalid drawing response (${formatZodError(parsed.error)})`,
    );
  }
  return parsed.data;
}

function parseListResponse(data: unknown): Drawing[] {
  const parsed = listDrawingsResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(
      `Invalid drawings list response (${formatZodError(parsed.error)})`,
    );
  }
  return parsed.data.drawings;
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class CloudTransport implements DrawingTransport {
  private readonly customFetch?: FetchLike;
  private readonly apiPath: string;
  private readonly submitTimeoutMs: number;
  private readonly listTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly connectedPollIntervalMs: number;
  private readonly documentOverride?: VisibilityDocument | null;
  private readonly windowOverride?: OnlineWindow | null;
  private readonly supabaseUrlOverride?: string;
  private readonly supabasePublishableKeyOverride?: string;
  private readonly customLoadSupabase?: () => Promise<SupabaseModuleLike>;

  private readonly listedIds = new Map<string, Set<string>>();
  private readonly subscriptions = new Map<string, Set<SubscriptionState>>();

  constructor(options: CloudTransportOptions = {}) {
    this.customFetch = options.fetch;
    this.apiPath = options.apiPath ?? DEFAULT_API_PATH;
    this.submitTimeoutMs = options.submitTimeoutMs ?? DEFAULT_SUBMIT_TIMEOUT_MS;
    this.listTimeoutMs = options.listTimeoutMs ?? DEFAULT_LIST_TIMEOUT_MS;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.connectedPollIntervalMs =
      options.connectedPollIntervalMs ?? DEFAULT_CONNECTED_POLL_INTERVAL_MS;
    this.documentOverride = options.document;
    this.windowOverride = options.window;
    this.supabaseUrlOverride = options.supabaseUrl;
    this.supabasePublishableKeyOverride = options.supabasePublishableKey;
    this.customLoadSupabase = options.loadSupabase;
  }

  private callFetch(input: string, init?: RequestInit): Promise<Response> {
    if (this.customFetch) {
      return this.customFetch(input, init);
    }
    return globalThis.fetch(input, init);
  }

  private resolveDocument(): VisibilityDocument | null {
    if (this.documentOverride !== undefined) {
      return this.documentOverride;
    }
    return typeof document !== "undefined" ? document : null;
  }

  private resolveWindow(): OnlineWindow | null {
    if (this.windowOverride !== undefined) {
      return this.windowOverride;
    }
    return typeof window !== "undefined" ? window : null;
  }

  private resolveSupabaseConfig(): { url: string; key: string } | null {
    const rawUrl: unknown =
      this.supabaseUrlOverride !== undefined
        ? this.supabaseUrlOverride
        : (readNonEmptyString(import.meta.env.VITE_SUPABASE_URL) ??
          import.meta.env.NEXT_PUBLIC_SUPABASE_URL);
    const rawKey: unknown =
      this.supabasePublishableKeyOverride !== undefined
        ? this.supabasePublishableKeyOverride
        : (readNonEmptyString(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) ??
          import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

    const url = readNonEmptyString(rawUrl);
    const key = readNonEmptyString(rawKey);
    if (!url || !key) {
      return null;
    }
    return { url, key };
  }

  private async fetchList(
    sessionId: string,
    externalSignal?: AbortSignal,
  ): Promise<Drawing[]> {
    const params = new URLSearchParams({ s: sessionId });
    const url = `${this.apiPath}?${params.toString()}`;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const requestWork = (async (): Promise<Drawing[]> => {
      const response = await this.callFetch(url, {
        method: "GET",
        signal: controller.signal,
      });

      if (!response.ok) {
        const code = await extractErrorCode(response);
        throw new CloudTransportError(response.status, code);
      }

      const data = await parseJsonResponse(response);
      return parseListResponse(data);
    })();

    // Prevent unhandled rejections if timeout or abort settles before requestWork rejects.
    void requestWork.catch(() => undefined);

    let onExternalAbort: (() => void) | undefined;

    const cancelPromise = new Promise<never>((_, reject) => {
      if (externalSignal?.aborted) {
        controller.abort();
        reject(new Error("Drawing list aborted"));
        return;
      }

      onExternalAbort = (): void => {
        controller.abort();
        reject(new Error("Drawing list aborted"));
      };
      externalSignal?.addEventListener("abort", onExternalAbort, {
        once: true,
      });

      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Drawing list timed out"));
      }, this.listTimeoutMs);
    });

    try {
      return await Promise.race([requestWork, cancelPromise]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (externalSignal && onExternalAbort) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  private recordListedIds(
    sessionId: string,
    drawings: readonly Drawing[],
  ): void {
    let known = this.listedIds.get(sessionId);
    if (!known) {
      known = new Set<string>();
      this.listedIds.set(sessionId, known);
    }

    const openSubs = this.subscriptions.get(sessionId);
    for (const drawing of drawings) {
      known.add(drawing.id);
      if (openSubs) {
        for (const sub of openSubs) {
          sub.seenIds.add(drawing.id);
        }
      }
    }
  }

  async submit(
    sessionId: string,
    png: Blob,
    meta: DrawingMeta,
  ): Promise<Drawing> {
    assertValidSessionId(sessionId);

    const id =
      meta.id !== undefined && meta.id.length > 0 ? meta.id : newId();

    const params = new URLSearchParams({
      s: sessionId,
      id,
      t: meta.templateId,
    });
    const cleanedName = cleanName(meta.name);
    if (cleanedName !== undefined) {
      params.set("n", cleanedName);
    }
    const url = `${this.apiPath}?${params.toString()}`;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const requestWork = (async (): Promise<Drawing> => {
      const response = await this.callFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "image/png",
        },
        body: png,
        signal: controller.signal,
      });

      if (!response.ok) {
        const code = await extractErrorCode(response);
        throw new CloudTransportError(response.status, code);
      }

      const data = await parseJsonResponse(response);
      return parseDrawing(data);
    })();

    // Prevent unhandled rejections if timeout settles before requestWork rejects.
    void requestWork.catch(() => undefined);

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Drawing submit timed out"));
      }, this.submitTimeoutMs);
    });

    try {
      return await Promise.race([requestWork, timeoutPromise]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  async list(sessionId: string): Promise<Drawing[]> {
    assertValidSessionId(sessionId);

    const drawings = sortOldestFirst(await this.fetchList(sessionId));
    this.recordListedIds(sessionId, drawings);
    return drawings;
  }

  subscribe(sessionId: string, onDrawing: (d: Drawing) => void): () => void {
    assertValidSessionId(sessionId);

    const seenIds = new Set<string>(this.listedIds.get(sessionId));
    const doc = this.resolveDocument();
    const win = this.resolveWindow();

    const isHidden = (): boolean => doc?.visibilityState === "hidden";

    const runCheck = async (): Promise<void> => {
      if (!state.active || isHidden()) {
        return;
      }

      if (state.inFlight) {
        state.pendingCheck = true;
        return;
      }

      state.inFlight = true;
      const controller = new AbortController();
      state.controller = controller;

      try {
        const drawings = await this.fetchList(sessionId, controller.signal);
        if (!state.active) {
          return;
        }
        const ordered = sortOldestFirst(drawings);
        // A larger plan can expose older history before the known window.
        // Leave that prefix for the next full list, not a live entrance.
        const firstKnown = ordered.findIndex((d) => state.seenIds.has(d.id));
        for (const drawing of ordered.slice(Math.max(0, firstKnown))) {
          if (!state.active) {
            break;
          }
          if (state.seenIds.has(drawing.id)) {
            continue;
          }
          state.seenIds.add(drawing.id);
          onDrawing(drawing);
        }
      } catch {
        // Ignore poll failures; the next trigger will try again.
      } finally {
        if (state.controller === controller) {
          state.controller = null;
        }
        state.inFlight = false;
        if (state.active && state.pendingCheck) {
          state.pendingCheck = false;
          if (!isHidden()) {
            void runCheck();
          }
        }
      }
    };

    const triggerCheck = (): void => {
      void runCheck();
    };

    const state: SubscriptionState = {
      active: true,
      inFlight: false,
      pendingCheck: false,
      controller: null,
      seenIds,
      triggerCheck,
    };

    let sessionSubs = this.subscriptions.get(sessionId);
    if (!sessionSubs) {
      sessionSubs = new Set<SubscriptionState>();
      this.subscriptions.set(sessionId, sessionSubs);
    }
    sessionSubs.add(state);

    const handleVisibilityChange = (): void => {
      if (!isHidden()) {
        triggerCheck();
      }
    };

    const handleOnline = (): void => {
      triggerCheck();
    };

    let pollTimerId: ReturnType<typeof setInterval> | null = null;
    let currentPollMs = -1;

    const setPollInterval = (intervalMs: number): void => {
      if (!state.active || currentPollMs === intervalMs) {
        return;
      }
      if (pollTimerId !== null) {
        clearInterval(pollTimerId);
      }
      currentPollMs = intervalMs;
      pollTimerId = setInterval(() => {
        triggerCheck();
      }, intervalMs);
    };

    setPollInterval(this.pollIntervalMs);

    doc?.addEventListener("visibilitychange", handleVisibilityChange);
    win?.addEventListener("online", handleOnline);

    let disconnectLiveSignal: (() => void) | null = null;
    const supabaseConfig = this.resolveSupabaseConfig();

    if (supabaseConfig) {
      const loadSupabaseModule = async (): Promise<SupabaseModuleLike> => {
        if (this.customLoadSupabase) {
          return this.customLoadSupabase();
        }
        const { createLiveClient } = await import("./realtime");
        return {
          createClient(url, key) {
            const client = createLiveClient(url, key);
            return {
              channel(name: string) {
                const ch = client.channel(name);
                const wrapper: LiveSignalChannel = {
                  on(type, filter, callback) {
                    ch.on(type, filter, () => {
                      callback();
                    });
                    return wrapper;
                  },
                  subscribe(callback) {
                    return ch.subscribe((status) => {
                      callback?.(status);
                    });
                  },
                  unsubscribe() {
                    return client.removeChannel(ch);
                  },
                };
                return wrapper;
              },
            };
          },
        };
      };

      void loadSupabaseModule()
        .then((supabaseModule) => {
          if (!state.active) {
            return;
          }
          const disconnect = connectLiveSignal({
            sessionId,
            onSignal: triggerCheck,
            createClient: () =>
              supabaseModule.createClient(
                supabaseConfig.url,
                supabaseConfig.key,
              ),
            onConnectionChange: (isConnected) => {
              if (!state.active) {
                return;
              }
              setPollInterval(
                isConnected
                  ? this.connectedPollIntervalMs
                  : this.pollIntervalMs,
              );
            },
          });
          if (!state.active) {
            disconnect();
            return;
          }
          disconnectLiveSignal = disconnect;
        })
        .catch(() => {
          // If the dynamic import fails, polling continues uninterrupted.
        });
    }

    return () => {
      if (!state.active) {
        return;
      }
      state.active = false;
      state.pendingCheck = false;
      if (pollTimerId !== null) {
        clearInterval(pollTimerId);
        pollTimerId = null;
      }
      doc?.removeEventListener("visibilitychange", handleVisibilityChange);
      win?.removeEventListener("online", handleOnline);

      const disconnect = disconnectLiveSignal;
      disconnectLiveSignal = null;
      disconnect?.();

      const controller = state.controller;
      state.controller = null;
      controller?.abort();

      const subs = this.subscriptions.get(sessionId);
      if (subs) {
        subs.delete(state);
        if (subs.size === 0) {
          this.subscriptions.delete(sessionId);
        }
      }
    };
  }

  checkNow(sessionId: string): void {
    assertValidSessionId(sessionId);
    const subs = this.subscriptions.get(sessionId);
    if (!subs) {
      return;
    }
    for (const sub of [...subs]) {
      sub.triggerCheck();
    }
  }
}
