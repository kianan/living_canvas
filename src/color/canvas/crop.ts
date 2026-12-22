export interface AlphaBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface CropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Dimensions {
  readonly width: number;
  readonly height: number;
}

/**
 * Finds the tightest inclusive pixel bounding box of pixels with alpha > 0
 * in an RGBA byte buffer. Returns null when all pixels are transparent.
 */
export function alphaBounds(
  data: ArrayLike<number>,
  width: number,
  height: number,
): AlphaBounds | null {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  const requiredLength = width * height * 4;
  if (data.length < requiredLength) {
    throw new RangeError(
      `RGBA buffer too short: expected at least ${requiredLength} values, got ${data.length}`,
    );
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (data[rowOffset + x * 4 + 3] > 0) {
        if (x < minX) {
          minX = x;
        }
        if (x > maxX) {
          maxX = x;
        }
        if (y < minY) {
          minY = y;
        }
        if (y > maxY) {
          maxY = y;
        }
      }
    }
  }

  if (maxX < 0) {
    return null;
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Expands inclusive pixel bounds by `padding` pixels on all sides and clamps
 * the resulting rectangle to `[0, canvasWidth] × [0, canvasHeight]`.
 */
export function cropRect(
  bounds: AlphaBounds,
  padding: number,
  canvasSize: number | Dimensions,
): CropRect {
  const canvasWidth =
    typeof canvasSize === "number" ? canvasSize : canvasSize.width;
  const canvasHeight =
    typeof canvasSize === "number" ? canvasSize : canvasSize.height;

  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const safePadding = Math.max(0, padding);
  const x = Math.max(
    0,
    Math.min(canvasWidth, Math.floor(bounds.minX - safePadding)),
  );
  const y = Math.max(
    0,
    Math.min(canvasHeight, Math.floor(bounds.minY - safePadding)),
  );
  const right = Math.max(
    x,
    Math.min(canvasWidth, Math.ceil(bounds.maxX + 1 + safePadding)),
  );
  const bottom = Math.max(
    y,
    Math.min(canvasHeight, Math.ceil(bounds.maxY + 1 + safePadding)),
  );

  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}

/**
 * Computes output dimensions that scale `(width, height)` down so the long
 * side is at most `maxSize`, preserving aspect ratio and never scaling up.
 */
export function outputSize(
  width: number,
  height: number,
  maxSize: number,
): Dimensions {
  if (!Number.isFinite(maxSize) || maxSize < 1) {
    throw new RangeError("maxSize must be a finite number >= 1");
  }

  if (width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }

  const limit = Math.floor(maxSize);
  const longSide = Math.max(width, height);
  if (longSide <= limit) {
    return { width, height };
  }

  const scale = limit / longSide;
  if (width >= height) {
    return {
      width: limit,
      height: Math.max(1, Math.round(height * scale)),
    };
  }

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: limit,
  };
}
