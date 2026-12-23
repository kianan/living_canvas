import * as THREE from "three";

/**
 * Rendered font size on the offscreen 2D canvas.
 * At 1080p @ 2× DPR, 4% screen height is ~86 physical px, so 104 px stays sharp at 2× density.
 */
const CANVAS_FONT_SIZE_PX = 104;
const MAX_CANVAS_WIDTH_PX = 1024;
const MIN_CANVAS_WIDTH_PX = 64;
const CANVAS_HEIGHT_RATIO = 1.75;
const HORIZONTAL_PADDING_RATIO = 0.44;
const OUTER_STROKE_WIDTH_RATIO = 0.21;
const INNER_STROKE_WIDTH_RATIO = 0.13;
const SHADOW_BLUR_RATIO = 0.22;
const SHADOW_OFFSET_Y_RATIO = 0.04;

const NAME_TAG_FONT_FAMILY =
  '"SF Pro Rounded", "Hiragino Maru Gothic ProN", "Rounded Mplus 1c", "PingFang SC", "PingFang TC", "Noto Sans CJK SC", "Microsoft YaHei", "Segoe UI", Roboto, ui-rounded, system-ui, -apple-system, BlinkMacSystemFont, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export interface NameTagTextureAsset {
  readonly name: string;
  readonly texture: THREE.CanvasTexture | null;
  /** Visual width of the rendered text + dark outline relative to letter height. */
  readonly widthToLetterRatio: number;
  /** Full texture quad height relative to letter height. */
  readonly quadHeightToLetterRatio: number;
  /** Texture quad aspect ratio (`canvasWidth / canvasHeight`). */
  readonly quadAspect: number;
}

interface RenderedTagCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly widthToLetterRatio: number;
  readonly quadHeightToLetterRatio: number;
  readonly quadAspect: number;
}

interface PoolEntry {
  readonly name: string;
  refCount: number;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture | null;
  readonly widthToLetterRatio: number;
  readonly quadHeightToLetterRatio: number;
  readonly quadAspect: number;
}

function buildFontString(fontSize: number): string {
  return `700 ${fontSize}px ${NAME_TAG_FONT_FAMILY}`;
}

function measureTextSpan(
  ctx: CanvasRenderingContext2D,
  text: string,
): {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
  readonly hasActualMetrics: boolean;
} {
  const metrics = ctx.measureText(text);
  const actualLeft = metrics.actualBoundingBoxLeft;
  const actualRight = metrics.actualBoundingBoxRight;
  const actualWidth =
    Number.isFinite(actualLeft) && Number.isFinite(actualRight)
      ? actualLeft + actualRight
      : 0;
  const width = Math.max(metrics.width, actualWidth, 1);

  const ascent = metrics.actualBoundingBoxAscent;
  const descent = metrics.actualBoundingBoxDescent;
  const hasActualMetrics =
    Number.isFinite(ascent) &&
    Number.isFinite(descent) &&
    ascent + descent > 0;

  return {
    width,
    ascent: hasActualMetrics ? ascent : 0,
    descent: hasActualMetrics ? descent : 0,
    hasActualMetrics,
  };
}

/**
 * Renders a single name into a crisp transparent 2D canvas:
 * white rounded system letters with a soft dark edge for readability on any background.
 */
function renderNameTagCanvas(name: string): RenderedTagCanvas {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const defaultCanvasHeight = Math.ceil(
    CANVAS_FONT_SIZE_PX * CANVAS_HEIGHT_RATIO,
  );
  if (!ctx) {
    canvas.width = MIN_CANVAS_WIDTH_PX;
    canvas.height = defaultCanvasHeight;
    return {
      canvas,
      widthToLetterRatio: Math.max(1.2, name.length * 0.65),
      quadHeightToLetterRatio: CANVAS_HEIGHT_RATIO,
      quadAspect: canvas.width / canvas.height,
    };
  }

  let fontSize = CANVAS_FONT_SIZE_PX;
  ctx.font = buildFontString(fontSize);
  let measured = measureTextSpan(ctx, name);

  const maxTextWidth =
    MAX_CANVAS_WIDTH_PX - Math.ceil(fontSize * HORIZONTAL_PADDING_RATIO * 2);
  if (measured.width > maxTextWidth && maxTextWidth > 0) {
    const shrink = maxTextWidth / measured.width;
    fontSize = Math.max(24, Math.floor(fontSize * shrink));
    ctx.font = buildFontString(fontSize);
    measured = measureTextSpan(ctx, name);
  }

  const padX = Math.ceil(fontSize * HORIZONTAL_PADDING_RATIO);
  const canvasWidth = Math.max(
    MIN_CANVAS_WIDTH_PX,
    Math.min(MAX_CANVAS_WIDTH_PX, Math.ceil(measured.width + padX * 2)),
  );

  const minHeightForGlyphs = measured.hasActualMetrics
    ? Math.ceil(
        measured.ascent +
          measured.descent +
          fontSize * (OUTER_STROKE_WIDTH_RATIO + SHADOW_BLUR_RATIO * 2 + 0.16),
      )
    : 0;
  const canvasHeight = Math.max(
    Math.ceil(fontSize * CANVAS_HEIGHT_RATIO),
    minHeightForGlyphs,
  );

  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.font = buildFontString(fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.miterLimit = 2;

  const cx = canvasWidth * 0.5;
  const opticalOffset = measured.hasActualMetrics
    ? Math.max(
        -fontSize * 0.14,
        Math.min(fontSize * 0.14, (measured.ascent - measured.descent) * 0.3),
      )
    : 0;
  const cy = canvasHeight * 0.5 + opticalOffset;

  // Pass 1: soft dark outer halo for readability on bright water, fish, or sand.
  ctx.save();
  ctx.shadowColor = "rgba(4, 16, 36, 0.88)";
  ctx.shadowBlur = fontSize * SHADOW_BLUR_RATIO;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = fontSize * SHADOW_OFFSET_Y_RATIO;
  ctx.strokeStyle = "rgba(5, 19, 42, 0.92)";
  ctx.lineWidth = fontSize * OUTER_STROKE_WIDTH_RATIO;
  ctx.strokeText(name, cx, cy);
  ctx.restore();

  // Pass 2: crisp dark inner outline separating the white letters from the halo.
  ctx.strokeStyle = "rgba(8, 24, 52, 0.94)";
  ctx.lineWidth = fontSize * INNER_STROKE_WIDTH_RATIO;
  ctx.strokeText(name, cx, cy);

  // Pass 3: solid white letter fill (and full-color system emoji).
  ctx.fillStyle = "#ffffff";
  ctx.fillText(name, cx, cy);

  const visualWidthPx = measured.width + fontSize * OUTER_STROKE_WIDTH_RATIO;
  return {
    canvas,
    widthToLetterRatio: visualWidthPx / fontSize,
    quadHeightToLetterRatio: canvasHeight / fontSize,
    quadAspect: canvasWidth / canvasHeight,
  };
}

function createCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Ref-counted pool of shared name-tag textures and a single shared unit quad geometry.
 * Allocates GPU resources lazily when the first named animal is added and frees every
 * texture and the shared geometry as soon as the last animal using them is gone.
 */
export class NameTagTexturePool {
  private readonly entries = new Map<string, PoolEntry>();
  private sharedGeometry: THREE.PlaneGeometry | null = null;
  private totalRefs = 0;
  private gpuReleased = false;

  getGeometry(): THREE.PlaneGeometry | null {
    if (this.gpuReleased || this.totalRefs <= 0) {
      return null;
    }
    if (!this.sharedGeometry) {
      this.sharedGeometry = new THREE.PlaneGeometry(1, 1);
    }
    return this.sharedGeometry;
  }

  acquire(name: string): NameTagTextureAsset {
    this.totalRefs += 1;
    if (!this.gpuReleased && !this.sharedGeometry) {
      this.sharedGeometry = new THREE.PlaneGeometry(1, 1);
    }

    const existing = this.entries.get(name);
    if (existing) {
      existing.refCount += 1;
      return {
        name: existing.name,
        texture: existing.texture,
        widthToLetterRatio: existing.widthToLetterRatio,
        quadHeightToLetterRatio: existing.quadHeightToLetterRatio,
        quadAspect: existing.quadAspect,
      };
    }

    const rendered = renderNameTagCanvas(name);
    const texture = this.gpuReleased
      ? null
      : createCanvasTexture(rendered.canvas);

    const entry: PoolEntry = {
      name,
      refCount: 1,
      canvas: rendered.canvas,
      texture,
      widthToLetterRatio: rendered.widthToLetterRatio,
      quadHeightToLetterRatio: rendered.quadHeightToLetterRatio,
      quadAspect: rendered.quadAspect,
    };
    this.entries.set(name, entry);

    return {
      name: entry.name,
      texture: entry.texture,
      widthToLetterRatio: entry.widthToLetterRatio,
      quadHeightToLetterRatio: entry.quadHeightToLetterRatio,
      quadAspect: entry.quadAspect,
    };
  }

  getAsset(name: string): NameTagTextureAsset | null {
    const entry = this.entries.get(name);
    if (!entry) {
      return null;
    }
    return {
      name: entry.name,
      texture: entry.texture,
      widthToLetterRatio: entry.widthToLetterRatio,
      quadHeightToLetterRatio: entry.quadHeightToLetterRatio,
      quadAspect: entry.quadAspect,
    };
  }

  release(name: string): void {
    const entry = this.entries.get(name);
    if (!entry) {
      return;
    }

    entry.refCount -= 1;
    this.totalRefs = Math.max(0, this.totalRefs - 1);

    if (entry.refCount <= 0) {
      this.entries.delete(name);
      if (entry.texture) {
        entry.texture.dispose();
        entry.texture = null;
      }
    }

    if (this.totalRefs === 0 && this.sharedGeometry) {
      this.sharedGeometry.dispose();
      this.sharedGeometry = null;
    }
  }

  /**
   * Releases all GPU objects while WebGL context is lost, keeping refcounts and
   * offscreen canvases so everything can be rebuilt cleanly on restore.
   */
  releaseGpu(): void {
    this.gpuReleased = true;
    for (const entry of this.entries.values()) {
      if (entry.texture) {
        entry.texture.dispose();
        entry.texture = null;
      }
    }
    if (this.sharedGeometry) {
      this.sharedGeometry.dispose();
      this.sharedGeometry = null;
    }
  }

  /**
   * Rebuilds the shared geometry and all pooled CanvasTextures after WebGL context restore.
   */
  rebuildGpu(): void {
    this.gpuReleased = false;
    if (this.totalRefs > 0 && !this.sharedGeometry) {
      this.sharedGeometry = new THREE.PlaneGeometry(1, 1);
    }
    for (const entry of this.entries.values()) {
      if (!entry.texture) {
        entry.texture = createCanvasTexture(entry.canvas);
      }
    }
  }

  disposeAll(): void {
    for (const entry of this.entries.values()) {
      if (entry.texture) {
        entry.texture.dispose();
        entry.texture = null;
      }
    }
    this.entries.clear();
    if (this.sharedGeometry) {
      this.sharedGeometry.dispose();
      this.sharedGeometry = null;
    }
    this.totalRefs = 0;
  }
}
