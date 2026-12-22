import type { Notifier } from "./types.js";

const DEFAULT_BROADCAST_TIMEOUT_MS = 3000;
const BROADCAST_EVENT = "new-drawing";

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface SupabaseNotifierOptions {
  supabaseUrl: string;
  secretKey: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

export class SupabaseNotifier implements Notifier {
  private readonly baseUrl: string;
  private readonly secretKey: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: SupabaseNotifierOptions) {
    this.baseUrl = options.supabaseUrl.replace(/\/+$/, "");
    this.secretKey = options.secretKey;
    this.fetchFn = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_BROADCAST_TIMEOUT_MS;
  }

  async drawingAdded(sessionId: string, id: string): Promise<void> {
    const topic = `tank:${sessionId.toLowerCase()}`;
    const url = `${this.baseUrl}/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/${BROADCAST_EVENT}`;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error("Broadcast timed out"));
    }, this.timeoutMs);

    try {
      const response = await this.fetchFn(url, {
        method: "POST",
        headers: {
          apikey: this.secretKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Realtime broadcast failed with status ${response.status}`,
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createSupabaseNotifier(
  options: SupabaseNotifierOptions,
): SupabaseNotifier {
  return new SupabaseNotifier(options);
}
