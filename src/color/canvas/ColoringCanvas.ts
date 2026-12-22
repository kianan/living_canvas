import {
  CANVAS_SIZE,
  clientToCanvasPoint,
  type Point,
  type RectLike,
} from "./coordinates";
import { alphaBounds, cropRect, outputSize } from "./crop";
import {
  History,
  clampHistoryRect,
  countNonZeroAlpha,
  diffPixelBuffers,
} from "./history";

export { CANVAS_SIZE, clientToCanvasPoint, type Point, type RectLike };

export type CanvasTool = "brush" | "eraser";
export type RgbaPixel = [number, number, number, number];

export interface ExportPngOptions {
  readonly maxSize?: number;
}

export interface ColoringCanvasOptions {
  readonly onChange?: () => void;
}

export interface ParsedTemplateSvg {
  readonly silhouettePathData: string;
  readonly outlineDataUrl: string;
}

const DEFAULT_COLOR = "#ef4444";
const DEFAULT_BRUSH_SIZE = 36;
const EXPORT_PADDING = 8;
const STROKE_BOUNDS_PAD = 4;

export function parseTemplateSvg(svgString: string): ParsedTemplateSvg {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, "image/svg+xml");

  if (doc.querySelector("parsererror")) {
    throw new Error("Invalid template SVG: unable to parse XML");
  }

  const svgRoot = doc.documentElement;
  if (!svgRoot || svgRoot.localName.toLowerCase() !== "svg") {
    throw new Error("Invalid template SVG: root element must be <svg>");
  }

  const outline =
    doc.getElementById("outline") ?? svgRoot.querySelector("#outline");
  if (!outline) {
    throw new Error('Invalid template SVG: missing "#outline" element');
  }

  const silhouette =
    doc.getElementById("silhouette") ?? svgRoot.querySelector("#silhouette");
  if (!silhouette) {
    throw new Error('Invalid template SVG: missing "#silhouette" element');
  }

  const silhouettePathData = silhouette.getAttribute("d")?.trim() ?? "";
  if (!silhouettePathData) {
    throw new Error(
      'Invalid template SVG: "#silhouette" element is missing a "d" attribute',
    );
  }

  silhouette.remove();

  if (!svgRoot.getAttribute("xmlns")) {
    svgRoot.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  svgRoot.setAttribute("width", String(CANVAS_SIZE));
  svgRoot.setAttribute("height", String(CANVAS_SIZE));
  if (!svgRoot.getAttribute("viewBox")) {
    svgRoot.setAttribute("viewBox", `0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}`);
  }

  const serialized = new XMLSerializer().serializeToString(svgRoot);
  const outlineDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  return {
    silhouettePathData,
    outlineDataUrl,
  };
}

function createLayerCanvas(layerName: string): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_SIZE;
  canvas.height = CANVAS_SIZE;
  canvas.dataset.layer = layerName;
  canvas.className = `lc-canvas-layer lc-canvas-${layerName}`;
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.pointerEvents = "none";
  canvas.style.touchAction = "none";

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error(`Could not initialize 2D canvas context for "${layerName}"`);
  }

  return { canvas, ctx };
}

function createOffscreenContext(name: string): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_SIZE;
  canvas.height = CANVAS_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error(`Could not initialize 2D canvas context for "${name}"`);
  }
  return ctx;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error("Failed to load template outline image"));
    };
    img.src = src;
  });
}

export class ColoringCanvas {
  public readonly paperCanvas: HTMLCanvasElement;
  public readonly paintCanvas: HTMLCanvasElement;
  public readonly outlineCanvas: HTMLCanvasElement;
  public readonly ready: Promise<void>;

  private readonly container: HTMLElement;
  private readonly paperCtx: CanvasRenderingContext2D;
  private readonly paintCtx: CanvasRenderingContext2D;
  private readonly outlineCtx: CanvasRenderingContext2D;
  private readonly snapshotCtx: CanvasRenderingContext2D;
  private readonly silhouettePath: Path2D;
  private readonly history = new History<ImageData>();
  private readonly onChange?: () => void;

  private color = DEFAULT_COLOR;
  private brushSize = DEFAULT_BRUSH_SIZE;
  private tool: CanvasTool = "brush";
  private activeTool: CanvasTool = "brush";
  private activePointerId: number | null = null;
  private activePointerType: string | null = null;
  private lastPoint: Point | null = null;
  private lastMidPoint: Point | null = null;
  private hasMoved = false;
  private strokeMinX = Number.POSITIVE_INFINITY;
  private strokeMinY = Number.POSITIVE_INFINITY;
  private strokeMaxX = Number.NEGATIVE_INFINITY;
  private strokeMaxY = Number.NEGATIVE_INFINITY;
  private paintedPixelCount = 0;
  private strokePaintedInSession = false;
  private enabled = true;
  private destroyed = false;
  private lastProcessedEvent: Event | null = null;

  constructor(
    svgString: string,
    container: HTMLElement,
    options: ColoringCanvasOptions = {},
  ) {
    const parsed = parseTemplateSvg(svgString);
    this.silhouettePath = new Path2D(parsed.silhouettePathData);
    this.container = container;
    this.onChange = options.onChange;

    const paper = createLayerCanvas("paper");
    const paint = createLayerCanvas("paint");
    const outline = createLayerCanvas("outline");

    this.paperCanvas = paper.canvas;
    this.paperCtx = paper.ctx;
    this.paintCanvas = paint.canvas;
    this.paintCtx = paint.ctx;
    this.outlineCanvas = outline.canvas;
    this.outlineCtx = outline.ctx;
    this.snapshotCtx = createOffscreenContext("snapshot");

    this.container.style.position = "relative";
    this.container.style.touchAction = "none";
    this.container.replaceChildren(
      this.paperCanvas,
      this.paintCanvas,
      this.outlineCanvas,
    );

    // Draw the white silhouette ("paper") below the paint layer.
    this.paperCtx.fillStyle = "#ffffff";
    this.paperCtx.fill(this.silhouettePath);

    // Clip the paint layer permanently to the silhouette path.
    this.paintCtx.save();
    this.paintCtx.clip(this.silhouettePath);

    this.ready = loadImage(parsed.outlineDataUrl).then((img) => {
      if (this.destroyed) {
        return;
      }
      this.outlineCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      this.outlineCtx.drawImage(img, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
    });

    this.container.addEventListener("pointerdown", this.handlePointerDown);
    this.container.addEventListener("pointermove", this.handlePointerMove);
    this.container.addEventListener("pointerup", this.handlePointerUp);
    this.container.addEventListener("pointercancel", this.handlePointerCancel);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerCancel);
  }

  public setColor(hex: string): void {
    const trimmed = hex.trim();
    if (trimmed.length > 0) {
      this.color = trimmed;
    }
  }

  public setBrushSize(px: number): void {
    if (Number.isFinite(px) && px > 0) {
      this.brushSize = px;
    }
  }

  public setTool(tool: CanvasTool): void {
    this.tool = tool;
  }

  public getTool(): CanvasTool {
    return this.tool;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.activePointerId !== null) {
      this.commitStroke();
      this.releaseActivePointer();
      this.onChange?.();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public canUndo(): boolean {
    return this.history.canUndo();
  }

  public canRedo(): boolean {
    return this.history.canRedo();
  }

  public undo(): void {
    if (this.destroyed || !this.enabled || this.activePointerId !== null) {
      return;
    }
    const entry = this.history.undo();
    if (!entry) {
      return;
    }
    this.paintCtx.putImageData(entry.before, entry.rect.x, entry.rect.y);
    const beforeCount = countNonZeroAlpha(entry.before.data);
    const afterCount = countNonZeroAlpha(entry.after.data);
    this.paintedPixelCount = Math.max(
      0,
      this.paintedPixelCount + (beforeCount - afterCount),
    );
    this.onChange?.();
  }

  public redo(): void {
    if (this.destroyed || !this.enabled || this.activePointerId !== null) {
      return;
    }
    const entry = this.history.redo();
    if (!entry) {
      return;
    }
    this.paintCtx.putImageData(entry.after, entry.rect.x, entry.rect.y);
    const beforeCount = countNonZeroAlpha(entry.before.data);
    const afterCount = countNonZeroAlpha(entry.after.data);
    this.paintedPixelCount = Math.max(
      0,
      this.paintedPixelCount + (afterCount - beforeCount),
    );
    this.onChange?.();
  }

  public resetHistory(): void {
    this.history.clear();
    this.onChange?.();
  }

  public clear(): void {
    const hadActiveStroke = this.activePointerId !== null;
    if (hadActiveStroke) {
      this.releaseActivePointer();
    }

    if (this.paintedPixelCount > 0 || hadActiveStroke) {
      const fullData = this.paintCtx.getImageData(
        0,
        0,
        CANVAS_SIZE,
        CANVAS_SIZE,
      ).data;
      const bounds = alphaBounds(fullData, CANVAS_SIZE, CANVAS_SIZE);
      if (bounds !== null) {
        const rect = {
          x: bounds.minX,
          y: bounds.minY,
          width: bounds.maxX - bounds.minX + 1,
          height: bounds.maxY - bounds.minY + 1,
        };
        const before = this.paintCtx.getImageData(
          rect.x,
          rect.y,
          rect.width,
          rect.height,
        );
        const after = this.paintCtx.createImageData(rect.width, rect.height);
        this.history.push({ rect, before, after });
      }
    }

    this.paintCtx.restore();
    this.paintCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    this.paintCtx.save();
    this.paintCtx.clip(this.silhouettePath);
    this.paintedPixelCount = 0;
    this.strokePaintedInSession = false;
    this.onChange?.();
  }

  public isEmpty(): boolean {
    if (this.paintedPixelCount > 0) {
      return false;
    }
    if (this.activePointerId !== null && this.strokePaintedInSession) {
      return false;
    }
    return true;
  }

  public samplePaint(x: number, y: number): RgbaPixel {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= CANVAS_SIZE || py >= CANVAS_SIZE) {
      return [0, 0, 0, 0];
    }

    const { data } = this.paintCtx.getImageData(px, py, 1, 1);
    return [data[0], data[1], data[2], data[3]];
  }

  public async exportPng({
    maxSize = CANVAS_SIZE,
  }: ExportPngOptions = {}): Promise<Blob> {
    if (!Number.isFinite(maxSize) || maxSize < 1) {
      throw new RangeError("maxSize must be a finite number >= 1");
    }

    await this.ready;

    const compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = CANVAS_SIZE;
    compositeCanvas.height = CANVAS_SIZE;
    const compositeCtx = compositeCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!compositeCtx) {
      throw new Error("Could not initialize 2D canvas context for PNG export");
    }

    // Bottom to top: white silhouette, paint, full outline.
    compositeCtx.drawImage(this.paperCanvas, 0, 0);
    compositeCtx.drawImage(this.paintCanvas, 0, 0);
    compositeCtx.drawImage(this.outlineCanvas, 0, 0);

    const { data } = compositeCtx.getImageData(
      0,
      0,
      CANVAS_SIZE,
      CANVAS_SIZE,
    );
    const bounds = alphaBounds(data, CANVAS_SIZE, CANVAS_SIZE);
    if (!bounds) {
      throw new Error("Cannot export PNG: canvas has no visible pixels");
    }

    const crop = cropRect(bounds, EXPORT_PADDING, CANVAS_SIZE);
    const target = outputSize(crop.width, crop.height, maxSize);
    if (target.width <= 0 || target.height <= 0) {
      throw new Error("Cannot export PNG: computed output size is empty");
    }

    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = target.width;
    outputCanvas.height = target.height;
    const outputCtx = outputCanvas.getContext("2d");
    if (!outputCtx) {
      throw new Error(
        "Could not initialize output 2D canvas context for PNG export",
      );
    }

    outputCtx.imageSmoothingEnabled = true;
    outputCtx.imageSmoothingQuality = "high";
    outputCtx.drawImage(
      compositeCanvas,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      target.width,
      target.height,
    );

    return new Promise<Blob>((resolve, reject) => {
      outputCanvas.toBlob((blob) => {
        if (!blob) {
          reject(
            new Error("Failed to export PNG: browser returned no image blob"),
          );
          return;
        }
        resolve(blob);
      }, "image/png");
    });
  }

  public destroy(): void {
    this.destroyed = true;
    this.activePointerId = null;
    this.activePointerType = null;
    this.lastPoint = null;
    this.lastMidPoint = null;
    this.hasMoved = false;
    this.resetStrokeBounds();
    this.strokePaintedInSession = false;

    this.container.removeEventListener("pointerdown", this.handlePointerDown);
    this.container.removeEventListener("pointermove", this.handlePointerMove);
    this.container.removeEventListener("pointerup", this.handlePointerUp);
    this.container.removeEventListener(
      "pointercancel",
      this.handlePointerCancel,
    );
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerCancel);
  }

  private toCanvasPoint(clientX: number, clientY: number): Point {
    const rect = this.container.getBoundingClientRect();
    return clientToCanvasPoint(clientX, clientY, rect, CANVAS_SIZE, CANVAS_SIZE);
  }

  private resetStrokeBounds(): void {
    this.strokeMinX = Number.POSITIVE_INFINITY;
    this.strokeMinY = Number.POSITIVE_INFINITY;
    this.strokeMaxX = Number.NEGATIVE_INFINITY;
    this.strokeMaxY = Number.NEGATIVE_INFINITY;
  }

  private expandStrokeBounds(point: Point, radius: number): void {
    const reach = radius + STROKE_BOUNDS_PAD;
    if (point.x - reach < this.strokeMinX) {
      this.strokeMinX = point.x - reach;
    }
    if (point.y - reach < this.strokeMinY) {
      this.strokeMinY = point.y - reach;
    }
    if (point.x + reach > this.strokeMaxX) {
      this.strokeMaxX = point.x + reach;
    }
    if (point.y + reach > this.strokeMaxY) {
      this.strokeMaxY = point.y + reach;
    }
  }

  private withToolComposite(draw: () => void): void {
    const previousComposite = this.paintCtx.globalCompositeOperation;
    this.paintCtx.globalCompositeOperation =
      this.activeTool === "eraser" ? "destination-out" : "source-over";
    try {
      draw();
    } finally {
      this.paintCtx.globalCompositeOperation = previousComposite;
    }
  }

  private drawDot(point: Point): void {
    const radius = this.brushSize / 2;
    this.expandStrokeBounds(point, radius);
    this.withToolComposite(() => {
      this.paintCtx.beginPath();
      this.paintCtx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      this.paintCtx.fillStyle =
        this.activeTool === "eraser" ? "#000000" : this.color;
      this.paintCtx.fill();
    });
  }

  private drawCurve(start: Point, control: Point, end: Point): void {
    const radius = this.brushSize / 2;
    this.expandStrokeBounds(start, radius);
    this.expandStrokeBounds(control, radius);
    this.expandStrokeBounds(end, radius);
    this.withToolComposite(() => {
      this.paintCtx.beginPath();
      this.paintCtx.moveTo(start.x, start.y);
      this.paintCtx.quadraticCurveTo(control.x, control.y, end.x, end.y);
      this.paintCtx.strokeStyle =
        this.activeTool === "eraser" ? "#000000" : this.color;
      this.paintCtx.lineWidth = this.brushSize;
      this.paintCtx.lineCap = "round";
      this.paintCtx.lineJoin = "round";
      this.paintCtx.stroke();
    });
  }

  private drawLine(start: Point, end: Point): void {
    const radius = this.brushSize / 2;
    this.expandStrokeBounds(start, radius);
    this.expandStrokeBounds(end, radius);
    this.withToolComposite(() => {
      this.paintCtx.beginPath();
      this.paintCtx.moveTo(start.x, start.y);
      this.paintCtx.lineTo(end.x, end.y);
      this.paintCtx.strokeStyle =
        this.activeTool === "eraser" ? "#000000" : this.color;
      this.paintCtx.lineWidth = this.brushSize;
      this.paintCtx.lineCap = "round";
      this.paintCtx.lineJoin = "round";
      this.paintCtx.stroke();
    });
  }

  private commitStroke(): void {
    const rect = clampHistoryRect(
      this.strokeMinX,
      this.strokeMinY,
      this.strokeMaxX,
      this.strokeMaxY,
      CANVAS_SIZE,
      CANVAS_SIZE,
    );
    this.resetStrokeBounds();
    this.strokePaintedInSession = false;

    if (!rect) {
      return;
    }

    const before = this.snapshotCtx.getImageData(
      rect.x,
      rect.y,
      rect.width,
      rect.height,
    );
    const after = this.paintCtx.getImageData(
      rect.x,
      rect.y,
      rect.width,
      rect.height,
    );

    const diff = diffPixelBuffers(before.data, after.data);
    if (!diff.changed) {
      return;
    }

    this.paintedPixelCount = Math.max(
      0,
      this.paintedPixelCount + (diff.afterNonZero - diff.beforeNonZero),
    );
    this.history.push({ rect, before, after });
  }

  private releaseActivePointer(): void {
    if (this.activePointerId !== null) {
      try {
        this.container.releasePointerCapture(this.activePointerId);
      } catch {
        // Ignore if pointer capture was not active or unsupported.
      }
    }
    this.activePointerId = null;
    this.activePointerType = null;
    this.lastPoint = null;
    this.lastMidPoint = null;
    this.hasMoved = false;
    this.resetStrokeBounds();
    this.strokePaintedInSession = false;
  }

  private isActivePointerEvent(event: PointerEvent): boolean {
    return (
      this.activePointerId === event.pointerId &&
      this.activePointerType === event.pointerType
    );
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.destroyed || !this.enabled) {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    if (this.activePointerId !== null) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    this.activePointerId = event.pointerId;
    this.activePointerType = event.pointerType;
    this.activeTool = this.tool;
    this.resetStrokeBounds();
    this.strokePaintedInSession = false;

    try {
      this.container.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic PointerEvents may throw on setPointerCapture; ignore.
    }

    // Copy the paint layer to the offscreen snapshot without a CPU readback.
    this.snapshotCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    this.snapshotCtx.drawImage(this.paintCanvas, 0, 0);

    const point = this.toCanvasPoint(event.clientX, event.clientY);
    this.lastPoint = point;
    this.lastMidPoint = point;
    this.hasMoved = false;
    this.drawDot(point);

    if (this.paintedPixelCount === 0 && this.activeTool === "brush") {
      const dotRect = clampHistoryRect(
        this.strokeMinX,
        this.strokeMinY,
        this.strokeMaxX,
        this.strokeMaxY,
        CANVAS_SIZE,
        CANVAS_SIZE,
      );
      if (dotRect) {
        const { data } = this.paintCtx.getImageData(
          dotRect.x,
          dotRect.y,
          dotRect.width,
          dotRect.height,
        );
        if (countNonZeroAlpha(data) > 0) {
          this.strokePaintedInSession = true;
        }
      }
    }

    this.onChange?.();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event === this.lastProcessedEvent) {
      return;
    }
    this.lastProcessedEvent = event;

    if (
      this.destroyed ||
      !this.enabled ||
      !this.isActivePointerEvent(event)
    ) {
      return;
    }
    if (!this.lastPoint || !this.lastMidPoint) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const rect = this.container.getBoundingClientRect();
    const coalesced =
      typeof event.getCoalescedEvents === "function"
        ? event.getCoalescedEvents()
        : [];
    const samples = coalesced.length > 0 ? coalesced : [event];
    let enteredSilhouette = false;

    for (let i = 0; i < samples.length; i += 1) {
      const sample = samples[i];
      const nextPoint = clientToCanvasPoint(
        sample.clientX,
        sample.clientY,
        rect,
        CANVAS_SIZE,
        CANVAS_SIZE,
      );
      const midPoint: Point = {
        x: (this.lastPoint.x + nextPoint.x) / 2,
        y: (this.lastPoint.y + nextPoint.y) / 2,
      };

      this.drawCurve(this.lastMidPoint, this.lastPoint, midPoint);
      if (
        this.paintedPixelCount === 0 &&
        !this.strokePaintedInSession &&
        this.activeTool === "brush" &&
        this.paintCtx.isPointInPath(
          this.silhouettePath,
          nextPoint.x,
          nextPoint.y,
        )
      ) {
        this.strokePaintedInSession = true;
        enteredSilhouette = true;
      }
      this.lastPoint = nextPoint;
      this.lastMidPoint = midPoint;
      this.hasMoved = true;
    }

    if (enteredSilhouette) {
      this.onChange?.();
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event === this.lastProcessedEvent) {
      return;
    }
    this.lastProcessedEvent = event;

    if (
      this.destroyed ||
      !this.enabled ||
      !this.isActivePointerEvent(event)
    ) {
      return;
    }

    if (this.hasMoved && this.lastPoint && this.lastMidPoint) {
      this.drawLine(this.lastMidPoint, this.lastPoint);
    }

    this.commitStroke();
    this.releaseActivePointer();
    this.onChange?.();
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (event === this.lastProcessedEvent) {
      return;
    }
    this.lastProcessedEvent = event;

    if (this.destroyed || !this.isActivePointerEvent(event)) {
      return;
    }

    this.commitStroke();
    this.releaseActivePointer();
    this.onChange?.();
  };
}
