import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newId } from "../id";
import { isValidSessionId } from "../session";
import type { Drawing } from "../types";
import { LocalTransport, tankChannelName } from "./local";

function makePngBlob(bytes: readonly number[]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "image/png" });
}

function decodePngDataUrl(dataUrl: string): Uint8Array {
  const prefix = "data:image/png;base64,";
  expect(dataUrl.startsWith(prefix)).toBe(true);
  const binary = atob(dataUrl.slice(prefix.length));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe("LocalTransport", () => {
  let dbName: string;
  let transport: LocalTransport;
  const cleanups: Array<() => void> = [];

  beforeEach(() => {
    dbName = `lc-test-${newId()}`;
    transport = new LocalTransport(dbName);
  });

  afterEach(async () => {
    while (cleanups.length > 0) {
      const cleanup = cleanups.pop();
      cleanup?.();
    }
    vi.useRealTimers();
    await transport.close();
  });

  it("submit then list returns a data URL decoding to the same bytes, isolates sessions, and keeps name", async () => {
    const sessionA = newId();
    const sessionB = newId();
    const pngBytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x80, 0x42,
    ];

    const submitted = await transport.submit(sessionA, makePngBlob(pngBytes), {
      templateId: "fish-basic",
      name: "Nemo",
    });

    expect(isValidSessionId(submitted.id)).toBe(true);
    expect(submitted.sessionId).toBe(sessionA);
    expect(submitted.templateId).toBe("fish-basic");
    expect(submitted.name).toBe("Nemo");
    expect(new Date(submitted.createdAt).toISOString()).toBe(
      submitted.createdAt,
    );
    expect(Array.from(decodePngDataUrl(submitted.imageUrl))).toEqual(pngBytes);

    const listedA = await transport.list(sessionA);
    expect(listedA).toEqual([submitted]);
    expect(Array.from(decodePngDataUrl(listedA[0].imageUrl))).toEqual(pngBytes);

    const listedB = await transport.list(sessionB);
    expect(listedB).toEqual([]);
  });

  it("cleans submitted names with cleanName and omits empty names", async () => {
    const sessionId = newId();
    const cleaned = await transport.submit(sessionId, makePngBlob([1, 2]), {
      templateId: "fish-basic",
      name: "  Zoe\u0308   🐢 \u202E ",
    });
    expect(cleaned.name).toBe("Zoë 🐢");

    const trimmedLong = await transport.submit(sessionId, makePngBlob([3, 4]), {
      templateId: "fish-basic",
      name: "abcdefghijklmnopqrstuvwxyzABCD",
    });
    expect(trimmedLong.name).toBe("abcdefghijkl");

    const blank = await transport.submit(sessionId, makePngBlob([5, 6]), {
      templateId: "fish-basic",
      name: "   \t\u200B\u202E  ",
    });
    expect(blank.name).toBeUndefined();

    const listed = await transport.list(sessionId);
    expect(listed.map((d) => d.name)).toEqual([
      "Zoë 🐢",
      "abcdefghijkl",
      undefined,
    ]);
  });

  it("encodes and decodes large PNG payloads without overflowing the stack", async () => {
    const sessionId = newId();
    const largeBytes = new Uint8Array(100_000);
    for (let i = 0; i < largeBytes.length; i += 1) {
      largeBytes[i] = i % 256;
    }

    const submitted = await transport.submit(
      sessionId,
      new Blob([largeBytes], { type: "image/png" }),
      { templateId: "fish-basic" },
    );

    expect(submitted.name).toBeUndefined();
    const decoded = decodePngDataUrl(submitted.imageUrl);
    expect(decoded.length).toBe(largeBytes.length);
    expect(decoded[0]).toBe(0);
    expect(decoded[65535]).toBe(255);
    expect(decoded[99999]).toBe(99999 % 256);
  });

  it("lists drawings oldest first and preserves insertion order for same-time drawings", async () => {
    const sessionId = newId();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));
    const first = await transport.submit(sessionId, makePngBlob([1]), {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      templateId: "fish-basic",
      name: "First",
    });

    // Same timestamp, lexicographically smaller id: must still come after First.
    const second = await transport.submit(sessionId, makePngBlob([2]), {
      id: "00000000-0000-4000-8000-000000000000",
      templateId: "fish-basic",
      name: "Second",
    });

    const third = await transport.submit(sessionId, makePngBlob([3]), {
      id: "88888888-8888-4888-8888-888888888888",
      templateId: "fish-basic",
      name: "Third",
    });

    vi.setSystemTime(new Date("2026-06-01T12:00:05.000Z"));
    const fourth = await transport.submit(sessionId, makePngBlob([4]), {
      id: "00000000-0000-4000-8000-000000000001",
      templateId: "fish-basic",
      name: "Fourth",
    });

    const listed = await transport.list(sessionId);
    expect(listed.map((d) => d.id)).toEqual([
      first.id,
      second.id,
      third.id,
      fourth.id,
    ]);
    expect(listed.map((d) => d.name)).toEqual([
      "First",
      "Second",
      "Third",
      "Fourth",
    ]);
  });

  it("stores PNG bytes as an ArrayBuffer in IndexedDB with a sessionId index and announces only the id", async () => {
    const sessionId = newId();
    const announcedMessages: unknown[] = [];
    const listener = new BroadcastChannel(tankChannelName(sessionId));
    cleanups.push(() => listener.close());
    listener.onmessage = (event: MessageEvent<unknown>) => {
      announcedMessages.push(event.data);
    };

    const submitted = await transport.submit(
      sessionId,
      makePngBlob([0x89, 0x50, 0x4e, 0x47]),
      { templateId: "fish-basic" },
    );

    await vi.waitFor(() => {
      expect(announcedMessages).toHaveLength(1);
    });
    expect(announcedMessages[0]).toEqual({ id: submitted.id });

    const rawDb = await openDB(dbName, 1);
    cleanups.push(() => rawDb.close());
    const tx = rawDb.transaction("drawings", "readonly");
    expect(tx.store.indexNames.contains("sessionId")).toBe(true);
    const storedRecords: unknown[] = await tx.store
      .index("sessionId")
      .getAll(sessionId);
    await tx.done;

    expect(storedRecords).toHaveLength(1);
    const stored = storedRecords[0] as { png: unknown };
    expect(stored.png instanceof ArrayBuffer).toBe(true);
    expect(stored.png instanceof Blob).toBe(false);
  });

  it("subscribe fires exactly once per submit, not after unsubscribe, and not for another session", async () => {
    const sessionA = newId();
    const sessionB = newId();
    const receivedA: Drawing[] = [];
    const receivedB: Drawing[] = [];

    const unsubA = transport.subscribe(sessionA, (drawing) => {
      receivedA.push(drawing);
    });
    cleanups.push(unsubA);

    const unsubB = transport.subscribe(sessionB, (drawing) => {
      receivedB.push(drawing);
    });
    cleanups.push(unsubB);

    const first = await transport.submit(sessionA, makePngBlob([10, 20, 30]), {
      templateId: "fish-basic",
      name: "Fin",
    });

    await vi.waitFor(() => {
      expect(receivedA).toHaveLength(1);
    });
    await delay(30);
    expect(receivedA).toEqual([first]);
    expect(receivedB).toEqual([]);

    const other = await transport.submit(sessionB, makePngBlob([40, 50]), {
      templateId: "fish-basic",
    });

    await vi.waitFor(() => {
      expect(receivedB).toHaveLength(1);
    });
    await delay(30);
    expect(receivedB).toEqual([other]);
    expect(receivedA).toEqual([first]);

    // Unsubscribe A, add a sentinel subscriber on A to confirm delivery completed.
    unsubA();
    const sentinelA: Drawing[] = [];
    const unsubSentinel = transport.subscribe(sessionA, (drawing) => {
      sentinelA.push(drawing);
    });
    cleanups.push(unsubSentinel);

    const second = await transport.submit(sessionA, makePngBlob([60, 70]), {
      templateId: "fish-basic",
    });

    await vi.waitFor(() => {
      expect(sentinelA).toHaveLength(1);
    });
    expect(sentinelA).toEqual([second]);
    expect(receivedA).toEqual([first]);
  });

  it("delivers nothing after unsubscribe even when an IndexedDB read is already in progress", async () => {
    const sessionId = newId();
    const received: Drawing[] = [];

    const unsub = transport.subscribe(sessionId, (drawing) => {
      received.push(drawing);
    });
    cleanups.push(unsub);

    // Trigger unsubscribe right after the subscriber's channel receives the message
    // while its async IndexedDB lookup is still pending.
    const interrupter = new BroadcastChannel(tankChannelName(sessionId));
    cleanups.push(() => interrupter.close());
    let interrupted = false;
    interrupter.onmessage = () => {
      interrupted = true;
      unsub();
    };

    await transport.submit(sessionId, makePngBlob([1, 2, 3, 4]), {
      templateId: "fish-basic",
    });

    await vi.waitFor(() => {
      expect(interrupted).toBe(true);
    });
    await delay(40);
    expect(received).toEqual([]);
  });

  it("submitting the same meta.id twice stores one drawing and returns the stored drawing", async () => {
    const sessionId = newId();
    const fixedId = newId();
    const received: Drawing[] = [];

    const unsub = transport.subscribe(sessionId, (drawing) => {
      received.push(drawing);
    });
    cleanups.push(unsub);

    const first = await transport.submit(sessionId, makePngBlob([1, 2, 3]), {
      id: fixedId,
      templateId: "fish-basic",
      name: "Original",
    });

    const retry = await transport.submit(sessionId, makePngBlob([9, 9, 9]), {
      id: fixedId,
      templateId: "fish-basic",
      name: "Retry",
    });

    expect(retry).toEqual(first);
    expect(await transport.list(sessionId)).toEqual([first]);

    await vi.waitFor(() => {
      expect(received).toHaveLength(1);
    });
    await delay(30);
    expect(received).toEqual([first]);
  });

  it("refuses invalid session ids in submit, list, and subscribe", async () => {
    const png = makePngBlob([1, 2, 3]);
    const invalidIds = ["", "abc", "not-a-uuid", `../${newId()}`];

    for (const invalidId of invalidIds) {
      await expect(
        transport.submit(invalidId, png, { templateId: "fish-basic" }),
      ).rejects.toThrow();

      await expect(transport.list(invalidId)).rejects.toThrow();

      expect(() =>
        transport.subscribe(invalidId, () => {
          // noop
        }),
      ).toThrow();
    }
  });
});
