import {
  CANVAS_SIZE,
  clientToCanvasPoint,
  type Point,
  type RectLike,
} from "./coordinates";
import { alphaBounds, cropRect, outputSize } from "./crop";

export { CANVAS_SIZE, clientToCanvasPoint, type Point, type RectLike };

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
  private readonly silhouettePath: Path2D;
  private readonly onChange?: () => void;

  private color = DEFAULT_COLOR;
  private brushSize = DEFAULT_BRUSH_SIZE;
  private activePointerId: number | null = null;
  private lastPoint: Point | null = null;
  private lastMidPoint: Point | null = null;
  private hasMoved = false;
  private hasPaint = false;
  private dirtyCheckNeeded = false;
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

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.activePointerId !== null) {
      this.finishPointer(this.activePointerId);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public clear(): void {
    this.paintCtx.restore();
    this.paintCtx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    this.paintCtx.save();
    this.paintCtx.clip(this.silhouettePath);
    this.hasPaint = false;
    this.dirtyCheckNeeded = false;
    this.onChange?.();
  }

  public isEmpty(): boolean {
    if (this.hasPaint) {
      return false;
    }
    if (!this.dirtyCheckNeeded) {
      return true;
    }

    const { data } = this.paintCtx.getImageData(
      0,
      0,
      CANVAS_SIZE,
      CANVAS_SIZE,
    );
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) {
        this.hasPaint = true;
        this.dirtyCheckNeeded = false;
        return false;
      }
    }

    this.dirtyCheckNeeded = false;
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
    this.lastPoint = null;
    this.lastMidPoint = null;
    this.hasMoved = false;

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

  private drawDot(point: Point): void {
    this.paintCtx.beginPath();
    this.paintCtx.arc(point.x, point.y, this.brushSize / 2, 0, Math.PI * 2);
    this.paintCtx.fillStyle = this.color;
    this.paintCtx.fill();
    if (!this.hasPaint) {
      this.dirtyCheckNeeded = true;
    }
  }

  private drawCurve(start: Point, control: Point, end: Point): void {
    this.paintCtx.beginPath();
    this.paintCtx.moveTo(start.x, start.y);
    this.paintCtx.quadraticCurveTo(control.x, control.y, end.x, end.y);
    this.paintCtx.strokeStyle = this.color;
    this.paintCtx.lineWidth = this.brushSize;
    this.paintCtx.lineCap = "round";
    this.paintCtx.lineJoin = "round";
    this.paintCtx.stroke();
    if (!this.hasPaint) {
      this.dirtyCheckNeeded = true;
    }
  }

  private drawLine(start: Point, end: Point): void {
    this.paintCtx.beginPath();
    this.paintCtx.moveTo(start.x, start.y);
    this.paintCtx.lineTo(end.x, end.y);
    this.paintCtx.strokeStyle = this.color;
    this.paintCtx.lineWidth = this.brushSize;
    this.paintCtx.lineCap = "round";
    this.paintCtx.lineJoin = "round";
    this.paintCtx.stroke();
    if (!this.hasPaint) {
      this.dirtyCheckNeeded = true;
    }
  }

  private finishPointer(pointerId: number): void {
    try {
      this.container.releasePointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture was not active or unsupported.
    }
    this.activePointerId = null;
    this.lastPoint = null;
    this.lastMidPoint = null;
    this.hasMoved = false;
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
    try {
      this.container.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic PointerEvents may throw on setPointerCapture; ignore.
    }

    const point = this.toCanvasPoint(event.clientX, event.clientY);
    this.lastPoint = point;
    this.lastMidPoint = point;
    this.hasMoved = false;
    this.drawDot(point);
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
      this.activePointerId !== event.pointerId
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
        !this.hasPaint &&
        !enteredSilhouette &&
        this.paintCtx.isPointInPath(
          this.silhouettePath,
          nextPoint.x,
          nextPoint.y,
        )
      ) {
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
      this.activePointerId !== event.pointerId
    ) {
      return;
    }

    if (this.hasMoved && this.lastPoint && this.lastMidPoint) {
      this.drawLine(this.lastMidPoint, this.lastPoint);
    }

    this.finishPointer(event.pointerId);
    this.onChange?.();
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (event === this.lastProcessedEvent) {
      return;
    }
    this.lastProcessedEvent = event;

    if (this.destroyed || this.activePointerId !== event.pointerId) {
      return;
    }

    this.finishPointer(event.pointerId);
    this.onChange?.();
  };
}
