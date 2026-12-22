import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../src/shared/id.js";
import { createMemoryStore } from "./memoryStore.js";

function decodeDataUrl(url: string): Uint8Array {
  const prefix = "data:image/png;base64,";
  expect(url.startsWith(prefix)).toBe(true);
  return new Uint8Array(Buffer.from(url.slice(prefix.length), "base64"));
}

describe("MemoryStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves once, returns created then exists, and encodes bytes as a PNG data URL", async () => {
    const store = createMemoryStore();
    const sessionId = newId();
    const id = newId();
    const originalBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
    ]);

    const first = await store.save({
      id,
      sessionId,
      templateId: "fish-basic",
      png: originalBytes,
    });
    const second = await store.save({
      id,
      sessionId,
      templateId: "fish-other",
      png: new Uint8Array([9, 9, 9]),
    });

    expect(first).toBe("created");
    expect(second).toBe("exists");
    expect(await store.count(sessionId)).toBe(1);

    const listed = await store.list(sessionId, 60);
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(id);
    expect(listed[0].sessionId).toBe(sessionId);
    expect(listed[0].templateId).toBe("fish-basic");
    expect(new Date(listed[0].createdAt).toISOString()).toBe(
      listed[0].createdAt,
    );
    expect(Array.from(decodeDataUrl(listed[0].imageUrl))).toEqual(
      Array.from(originalBytes),
    );
  });

  it("isolates drawings by sessionId", async () => {
    const store = createMemoryStore();
    const sessionA = newId();
    const sessionB = newId();
    const sharedDrawingId = newId();

    expect(
      await store.save({
        id: sharedDrawingId,
        sessionId: sessionA,
        templateId: "fish-a",
        png: new Uint8Array([1, 2, 3]),
      }),
    ).toBe("created");

    expect(
      await store.save({
        id: sharedDrawingId,
        sessionId: sessionB,
        templateId: "fish-b",
        png: new Uint8Array([4, 5, 6]),
      }),
    ).toBe("created");

    expect(await store.count(sessionA)).toBe(1);
    expect(await store.count(sessionB)).toBe(1);
    expect(await store.count(newId())).toBe(0);

    const listA = await store.list(sessionA, 10);
    const listB = await store.list(sessionB, 10);
    expect(listA[0].templateId).toBe("fish-a");
    expect(listB[0].templateId).toBe("fish-b");
  });

  it("lists the newest `limit` drawings in oldest-first order", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));

    const store = createMemoryStore();
    const sessionId = newId();
    const ids: string[] = [];

    for (let i = 0; i < 10; i += 1) {
      const id = newId();
      ids.push(id);
      await store.save({
        id,
        sessionId,
        templateId: `fish-${i}`,
        png: new Uint8Array([i]),
      });
    }

    const newestFour = await store.list(sessionId, 4);
    expect(newestFour.map((d) => d.id)).toEqual(ids.slice(6));
    expect(await store.list(sessionId, 0)).toEqual([]);
  });
});
