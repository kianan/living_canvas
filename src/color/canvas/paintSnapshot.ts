import { alphaBounds } from "./crop";

const MAX_LITERAL_RUN = 128;
const MAX_REPEAT_RUN = 129;

export interface PaintSnapshotRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PaintSnapshot {
  readonly rect: PaintSnapshotRect;
  readonly encoded: Uint8Array;
  readonly paintedPixelCount: number;
}

function pixelsEqual(
  rgba: ArrayLike<number>,
  pixelA: number,
  pixelB: number,
): boolean {
  const a = pixelA * 4;
  const b = pixelB * 4;
  return (
    rgba[a] === rgba[b] &&
    rgba[a + 1] === rgba[b + 1] &&
    rgba[a + 2] === rgba[b + 2] &&
    rgba[a + 3] === rgba[b + 3]
  );
}

/**
 * Losslessly compresses an RGBA byte buffer using PackBits-style 32-bit pixel
 * run-length encoding.
 *
 * Packet header byte:
 * - 0..127   -> literal run of (header + 1) pixels, followed by (count * 4) bytes
 * - 128..255 -> repeat run of (header - 128 + 2) pixels, followed by 4 RGBA bytes
 */
export function encodeRgbaRle(rgba: ArrayLike<number>): Uint8Array {
  if (rgba.length % 4 !== 0) {
    throw new RangeError(
      `RGBA buffer length must be a multiple of 4, got ${rgba.length}`,
    );
  }

  const pixelCount = rgba.length / 4;
  if (pixelCount === 0) {
    return new Uint8Array(0);
  }

  // Worst case: 1 literal header byte per 128 pixels plus all raw RGBA bytes.
  const maxBytes = rgba.length + Math.ceil(pixelCount / MAX_LITERAL_RUN);
  const out = new Uint8Array(maxBytes);
  let outPos = 0;
  let i = 0;

  while (i < pixelCount) {
    if (i + 1 < pixelCount && pixelsEqual(rgba, i, i + 1)) {
      let runLen = 2;
      while (
        runLen < MAX_REPEAT_RUN &&
        i + runLen < pixelCount &&
        pixelsEqual(rgba, i, i + runLen)
      ) {
        runLen += 1;
      }

      const src = i * 4;
      out[outPos] = 128 + (runLen - 2);
      out[outPos + 1] = rgba[src];
      out[outPos + 2] = rgba[src + 1];
      out[outPos + 3] = rgba[src + 2];
      out[outPos + 4] = rgba[src + 3];
      outPos += 5;
      i += runLen;
      continue;
    }

    let litLen = 1;
    while (litLen < MAX_LITERAL_RUN && i + litLen < pixelCount) {
      const next = i + litLen;
      if (next + 1 < pixelCount && pixelsEqual(rgba, next, next + 1)) {
        break;
      }
      litLen += 1;
    }

    out[outPos] = litLen - 1;
    outPos += 1;
    const byteStart = i * 4;
    const byteEnd = (i + litLen) * 4;
    for (let b = byteStart; b < byteEnd; b += 1) {
      out[outPos] = rgba[b];
      outPos += 1;
    }
    i += litLen;
  }

  return out.slice(0, outPos);
}

/**
 * Decodes a PackBits-style 32-bit RGBA RLE buffer back into exact RGBA bytes.
 */
export function decodeRgbaRle(
  encoded: Uint8Array,
  pixelCount: number,
): Uint8ClampedArray {
  if (!Number.isInteger(pixelCount) || pixelCount < 0) {
    throw new RangeError("pixelCount must be a non-negative integer");
  }

  const out = new Uint8ClampedArray(pixelCount * 4);
  let inPos = 0;
  let outPixel = 0;

  while (inPos < encoded.length) {
    const header = encoded[inPos];
    inPos += 1;

    if (header >= 128) {
      const runLen = header - 128 + 2;
      if (inPos + 4 > encoded.length) {
        throw new Error("Truncated repeat packet in RGBA RLE payload");
      }
      if (outPixel + runLen > pixelCount) {
        throw new Error("RGBA RLE repeat packet exceeds expected pixel count");
      }

      const r = encoded[inPos];
      const g = encoded[inPos + 1];
      const b = encoded[inPos + 2];
      const a = encoded[inPos + 3];
      inPos += 4;

      let dst = outPixel * 4;
      for (let k = 0; k < runLen; k += 1) {
        out[dst] = r;
        out[dst + 1] = g;
        out[dst + 2] = b;
        out[dst + 3] = a;
        dst += 4;
      }
      outPixel += runLen;
    } else {
      const litLen = header + 1;
      const byteLen = litLen * 4;
      if (inPos + byteLen > encoded.length) {
        throw new Error("Truncated literal packet in RGBA RLE payload");
      }
      if (outPixel + litLen > pixelCount) {
        throw new Error("RGBA RLE literal packet exceeds expected pixel count");
      }

      out.set(encoded.subarray(inPos, inPos + byteLen), outPixel * 4);
      inPos += byteLen;
      outPixel += litLen;
    }
  }

  if (outPixel !== pixelCount) {
    throw new Error(
      `RGBA RLE decoded ${outPixel} pixels, expected ${pixelCount}`,
    );
  }

  return out;
}

/**
 * Crops a full-canvas RGBA buffer to its non-transparent bounding box and
 * returns a compact lossless snapshot, or null if no pixels are painted.
 */
export function capturePaintSnapshot(
  fullRgba: ArrayLike<number>,
  canvasWidth: number,
  canvasHeight: number,
): PaintSnapshot | null {
  const bounds = alphaBounds(fullRgba, canvasWidth, canvasHeight);
  if (!bounds) {
    return null;
  }

  const rect: PaintSnapshotRect = {
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.maxX - bounds.minX + 1,
    height: bounds.maxY - bounds.minY + 1,
  };

  const cropped = new Uint8ClampedArray(rect.width * rect.height * 4);
  let paintedPixelCount = 0;

  for (let row = 0; row < rect.height; row += 1) {
    const srcStart = ((rect.y + row) * canvasWidth + rect.x) * 4;
    const dstStart = row * rect.width * 4;
    for (let col = 0; col < rect.width; col += 1) {
      const s = srcStart + col * 4;
      const d = dstStart + col * 4;
      const a = fullRgba[s + 3];
      cropped[d] = fullRgba[s];
      cropped[d + 1] = fullRgba[s + 1];
      cropped[d + 2] = fullRgba[s + 2];
      cropped[d + 3] = a;
      if (a !== 0) {
        paintedPixelCount += 1;
      }
    }
  }

  return {
    rect,
    encoded: encodeRgbaRle(cropped),
    paintedPixelCount,
  };
}

/**
 * Restores a PaintSnapshot back to the exact cropped RGBA pixels for its rect.
 */
export function restorePaintSnapshot(
  snapshot: PaintSnapshot,
): Uint8ClampedArray {
  return decodeRgbaRle(
    snapshot.encoded,
    snapshot.rect.width * snapshot.rect.height,
  );
}
