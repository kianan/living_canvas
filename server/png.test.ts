import { describe, expect, it } from "vitest";
import { inspectPng } from "./png.js";

const REAL_1X1_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function makePngHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

describe("inspectPng", () => {
  it("reads width and height from a real 1x1 PNG", () => {
    const bytes = new Uint8Array(Buffer.from(REAL_1X1_PNG_BASE64, "base64"));
    expect(inspectPng(bytes)).toEqual({ width: 1, height: 1 });
  });

  it("reads arbitrary dimensions from a valid PNG header", () => {
    expect(inspectPng(makePngHeader(1024, 768))).toEqual({
      width: 1024,
      height: 768,
    });
    expect(inspectPng(makePngHeader(2048, 2048))).toEqual({
      width: 2048,
      height: 2048,
    });
    expect(inspectPng(makePngHeader(5000, 5000))).toEqual({
      width: 5000,
      height: 5000,
    });
    expect(inspectPng(makePngHeader(0, 100))).toEqual({
      width: 0,
      height: 100,
    });
  });

  it("handles a Uint8Array subarray with a non-zero byteOffset", () => {
    const png = makePngHeader(320, 240);
    const padded = new Uint8Array(png.length + 10);
    padded.set(png, 5);
    const slice = padded.subarray(5, 5 + png.length);

    expect(inspectPng(slice)).toEqual({ width: 320, height: 240 });
  });

  it("returns null for empty, truncated, or non-PNG bytes", () => {
    expect(inspectPng(new Uint8Array(0))).toBeNull();
    expect(inspectPng(new Uint8Array(23))).toBeNull();
    expect(
      inspectPng(new TextEncoder().encode("this is a plain text file, not png")),
    ).toBeNull();
  });

  it("returns null when the PNG signature is wrong", () => {
    const bytes = makePngHeader(64, 64);
    bytes[0] = 0x00;
    expect(inspectPng(bytes)).toBeNull();
  });

  it("returns null when the first chunk is not IHDR", () => {
    const bytes = makePngHeader(64, 64);
    bytes.set([0x49, 0x44, 0x41, 0x54], 12); // "IDAT"
    expect(inspectPng(bytes)).toBeNull();
  });

  it("returns null when the IHDR chunk length is not 13", () => {
    const bytes = makePngHeader(64, 64);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 12, false);
    expect(inspectPng(bytes)).toBeNull();
  });
});
