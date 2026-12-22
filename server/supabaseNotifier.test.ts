import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../src/shared/id.js";
import {
  createSupabaseNotifier,
  type FetchLike,
} from "./supabaseNotifier.js";

describe("SupabaseNotifier", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("POSTs to the URL-encoded lowercased tank topic with apikey header and only { id } in body", async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const fakeFetch: FetchLike = async (input, init) => {
      calls.push({ input, init });
      return new Response(null, { status: 202 });
    };

    const notifier = createSupabaseNotifier({
      supabaseUrl: "https://example.supabase.co/",
      secretKey: "fake-secret-key",
      fetch: fakeFetch,
    });

    const rawSessionId = "550E8400-E29B-41D4-A716-446655440000";
    const drawingId = newId();

    await notifier.drawingAdded(rawSessionId, drawingId);

    expect(calls).toHaveLength(1);
    const { input, init } = calls[0];
    expect(input).toBe(
      "https://example.supabase.co/realtime/v1/api/broadcast/tank%3A550e8400-e29b-41d4-a716-446655440000/events/new-drawing",
    );
    expect(init?.method).toBe("POST");

    const headers = new Headers(init?.headers);
    expect(headers.get("apikey")).toBe("fake-secret-key");
    expect(headers.get("content-type")).toBe("application/json");

    expect(typeof init?.body).toBe("string");
    const parsedBody = JSON.parse(init?.body as string) as Record<
      string,
      unknown
    >;
    expect(parsedBody).toEqual({ id: drawingId });
    expect(Object.keys(parsedBody)).toEqual(["id"]);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects on non-2xx responses without leaking the secret key", async () => {
    const secretKey = "fake-secret-key-do-not-leak";
    for (const status of [400, 401, 403, 500, 503]) {
      const fakeFetch: FetchLike = async () =>
        new Response("error", { status });

      const notifier = createSupabaseNotifier({
        supabaseUrl: "https://example.supabase.co",
        secretKey,
        fetch: fakeFetch,
      });

      const error = await notifier
        .drawingAdded(newId(), newId())
        .catch((err: unknown) => err);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(String(status));
      expect((error as Error).message).not.toContain(secretKey);
    }
  });

  it("aborts the request after 3 seconds", async () => {
    vi.useFakeTimers();

    let capturedSignal: AbortSignal | undefined;
    const fakeFetch: FetchLike = (_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        capturedSignal?.addEventListener("abort", () => {
          reject(capturedSignal?.reason ?? new Error("aborted"));
        });
      });
    };

    const notifier = createSupabaseNotifier({
      supabaseUrl: "https://example.supabase.co",
      secretKey: "fake-secret-key",
      fetch: fakeFetch,
    });

    const promise = notifier.drawingAdded(newId(), newId());
    const outcome = promise.then(
      () => "resolved",
      () => "rejected",
    );

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(2999);
    expect(capturedSignal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(capturedSignal?.aborted).toBe(true);
    expect(await outcome).toBe("rejected");
  });
});
