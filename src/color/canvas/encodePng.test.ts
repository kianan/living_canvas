import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodePng, type PngCanvas } from "./encodePng";

const DIRECT = "data:image/png;base64,AQID";

function fakeCanvas(delayMs: number | null, blob: Blob | null) {
  const toDataURL = vi.fn(() => DIRECT);
  const canvas: PngCanvas = {
    toBlob: (callback) => {
      if (delayMs !== null) setTimeout(() => callback(blob), delayMs);
    },
    toDataURL,
  };
  return { canvas, toDataURL };
}

describe("encodePng", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses toBlob when it answers in time", async () => {
    const blob = new Blob(["fast"], { type: "image/png" });
    const { canvas, toDataURL } = fakeCanvas(50, blob);
    const result = encodePng(canvas, 300);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toBe(blob);
    expect(toDataURL).not.toHaveBeenCalled();
  });

  it("makes the picture directly when toBlob is slow or never answers", async () => {
    for (const delay of [6_700, null]) {
      const { canvas } = fakeCanvas(delay, new Blob(["late"]));
      const result = encodePng(canvas, 300);
      await vi.advanceTimersByTimeAsync(300);
      const png = await result;
      expect(png?.type).toBe("image/png");
      expect([...new Uint8Array(await png!.arrayBuffer())]).toEqual([1, 2, 3]);
    }
  });

  it("passes on that the browser made no picture", async () => {
    const { canvas } = fakeCanvas(10, null);
    const result = encodePng(canvas, 300);
    await vi.advanceTimersByTimeAsync(10);
    expect(await result).toBeNull();
  });
});
