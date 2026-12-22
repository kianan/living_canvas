/** Maximum long-side pixel size for animal textures (keeps VRAM low and avoids shimmer). */
export const MAX_TEXTURE_SIDE = 512;

export type TextureImageSource = HTMLImageElement | HTMLCanvasElement;

export interface ScaledTextureImage {
  readonly source: TextureImageSource;
  readonly width: number;
  readonly height: number;
}

/**
 * Pure sizing math: preserves aspect ratio while capping the longer side at `maxSide`.
 * Never upscales images that are already within `maxSide`.
 */
export function computeScaledTextureDimensions(
  width: number,
  height: number,
  maxSide: number = MAX_TEXTURE_SIDE,
): { readonly width: number; readonly height: number } {
  const safeW = Number.isFinite(width) && width > 0 ? Math.round(width) : 1;
  const safeH = Number.isFinite(height) && height > 0 ? Math.round(height) : 1;
  const safeMax =
    Number.isFinite(maxSide) && maxSide >= 1
      ? Math.round(maxSide)
      : MAX_TEXTURE_SIDE;

  const longSide = Math.max(safeW, safeH);
  if (longSide <= safeMax) {
    return { width: safeW, height: safeH };
  }

  const scale = safeMax / longSide;
  return {
    width: Math.max(1, Math.min(safeMax, Math.round(safeW * scale))),
    height: Math.max(1, Math.min(safeMax, Math.round(safeH * scale))),
  };
}

/**
 * Scales an image down to at most `maxSide` px on its long side before uploading as a GPU texture.
 * Returns the original image untouched if it already fits within `maxSide`.
 */
export function scaleImageForTexture(
  source: TextureImageSource,
  width: number,
  height: number,
  maxSide: number = MAX_TEXTURE_SIDE,
): ScaledTextureImage {
  const target = computeScaledTextureDimensions(width, height, maxSide);
  if (target.width === width && target.height === height) {
    return { source, width, height };
  }

  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { source, width, height };
  }

  ctx.clearRect(0, 0, target.width, target.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, target.width, target.height);

  return {
    source: canvas,
    width: target.width,
    height: target.height,
  };
}
