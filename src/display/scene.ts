import * as THREE from "three";
import type {
  DisplayFishPosition,
  DisplayTestHook,
} from "../shared/testHooks";
import type { Drawing, ThemeManifest } from "../shared/types";
import {
  stepSwimmer,
  type SwimBounds,
  type SwimHeading,
  type SwimmerState,
} from "./swimmer";

export const WEBGL_FALLBACK_MESSAGE = "This screen can't show the aquarium";

const MAX_PIXEL_RATIO = 2;
const MAX_DT_SECONDS = 0.1;

const CAMERA_FOV = 50;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 100;
const CAMERA_Z = 10;

const MIN_DEPTH_Z = -6;
const MAX_DEPTH_Z = 2;

const FOG_NEAR = 10;
const FOG_FAR = 32;

const BASE_FISH_HEIGHT = 1.6;
const MAX_FISH_EXTENT = 2.6;
const VIEWPORT_MARGIN = 0.15;

const MIN_SPEED = 0.9;
const MAX_SPEED = 2.2;
const MIN_BOB_AMPLITUDE = 0.12;
const MAX_BOB_AMPLITUDE = 0.3;
const MIN_BOB_FREQUENCY = 1.2;
const MAX_BOB_FREQUENCY = 2.4;

interface FishEntry {
  readonly id: string;
  readonly addedOrder: number;
  readonly width: number;
  readonly height: number;
  readonly geometry: THREE.PlaneGeometry;
  readonly material: THREE.MeshBasicMaterial;
  readonly texture: THREE.Texture;
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  swimmer: SwimmerState;
}

function randomBetween(min: number, max: number): number {
  if (max <= min) {
    return min;
  }
  return min + Math.random() * (max - min);
}

function computePlaneSize(
  naturalWidth: number,
  naturalHeight: number,
): { width: number; height: number } {
  const aspect =
    naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;
  let height = BASE_FISH_HEIGHT;
  let width = height * aspect;

  if (width > MAX_FISH_EXTENT) {
    const scale = MAX_FISH_EXTENT / width;
    width *= scale;
    height *= scale;
  }
  if (height > MAX_FISH_EXTENT) {
    const scale = MAX_FISH_EXTENT / height;
    width *= scale;
    height *= scale;
  }

  return { width, height };
}

type TextureImageSource = HTMLImageElement | HTMLCanvasElement;

interface LoadedImage {
  readonly source: TextureImageSource;
  readonly width: number;
  readonly height: number;
}

const ALLOWED_IMAGE_PROTOCOLS = new Set(["http:", "https:", "data:", "blob:"]);

function parseDataUrlToBlob(url: string): Blob {
  const commaIndex = url.indexOf(",");
  if (commaIndex === -1) {
    throw new Error("Malformed data URL: missing comma");
  }

  const header = url.slice(5, commaIndex);
  const payload = url.slice(commaIndex + 1);
  const parts = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const isBase64 =
    parts.length > 0 && parts[parts.length - 1].toLowerCase() === "base64";
  const mediaParts = isBase64 ? parts.slice(0, -1) : parts;
  const rawMime =
    mediaParts.length > 0 && !mediaParts[0].includes("=")
      ? mediaParts[0].toLowerCase()
      : "";
  const mimeType = rawMime || "text/plain";

  if (isBase64) {
    const percentDecoded = payload.includes("%")
      ? decodeURIComponent(payload)
      : payload;
    const normalized = percentDecoded.replace(/[\t\n\f\r ]+/g, "");
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  return new Blob([decodeURIComponent(payload)], { type: mimeType });
}

function loadImageElement(
  src: string,
  crossOrigin?: "anonymous",
): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } else {
        reject(new Error(`Image has invalid dimensions: ${src}`));
      }
    };
    img.onerror = () => {
      reject(new Error(`Failed to load image: ${src}`));
    };

    try {
      img.src = src;
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function loadImageFromBlob(blob: Blob): Promise<LoadedImage> {
  if (blob.size === 0) {
    throw new Error("Empty image data");
  }

  if (
    blob.type !== "image/svg+xml" &&
    typeof createImageBitmap === "function"
  ) {
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width <= 0 || bitmap.height <= 0) {
        throw new Error("Decoded image has invalid dimensions");
      }
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        return {
          source: canvas,
          width: canvas.width,
          height: canvas.height,
        };
      }
    } finally {
      bitmap.close();
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const loaded = await loadImageElement(objectUrl);
    if (
      loaded.source instanceof HTMLImageElement &&
      typeof loaded.source.decode === "function"
    ) {
      try {
        await loaded.source.decode();
      } catch {
        // Ignore decode() rejections once onload has confirmed valid dimensions.
      }
    }
    return loaded;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function loadImage(url: string): Promise<LoadedImage> {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error("Empty image URL");
  }

  if (/^data:/i.test(trimmed)) {
    const blob = parseDataUrlToBlob(trimmed);
    return loadImageFromBlob(blob);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, window.location.href);
  } catch {
    throw new Error(`Invalid image URL: ${trimmed}`);
  }

  if (!ALLOWED_IMAGE_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported image URL protocol: ${parsed.protocol}`);
  }

  const crossOrigin =
    parsed.protocol === "http:" || parsed.protocol === "https:"
      ? "anonymous"
      : undefined;

  return loadImageElement(parsed.href, crossOrigin);
}

function createGradientBackground(
  topHex: string,
  bottomHex: string,
): THREE.CanvasTexture | THREE.Color {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return new THREE.Color(bottomHex);
  }

  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, topHex);
  gradient.addColorStop(1, bottomHex);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function isWebGL2Available(): boolean {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2");
    if (!gl) {
      return false;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export class DisplayScene {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly backgroundTexture: THREE.CanvasTexture | null;
  private readonly maxOnScreen: number;

  private readonly fishEntries: FishEntry[] = [];
  private readonly fishById = new Map<string, FishEntry>();
  private readonly loadingIds = new Set<string>();

  private generation = 0;
  private nextAddedOrder = 0;
  private lastFrameTime: number | null = null;
  private rafId: number | null = null;
  private disposed = false;

  constructor(container: HTMLElement, theme: ThemeManifest) {
    this.maxOnScreen = theme.maxOnScreen;

    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    const canvas = document.createElement("canvas");
    canvas.className = "scene-canvas";
    canvas.dataset.testid = "aquarium-canvas";

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
    );
    this.renderer.setSize(width, height);

    this.scene = new THREE.Scene();
    const bg = createGradientBackground(
      theme.background.top,
      theme.background.bottom,
    );
    if (bg instanceof THREE.CanvasTexture) {
      this.backgroundTexture = bg;
      this.scene.background = bg;
    } else {
      this.backgroundTexture = null;
      this.scene.background = bg;
    }

    const fogColor = new THREE.Color(theme.background.top).lerp(
      new THREE.Color(theme.background.bottom),
      0.55,
    );
    this.scene.fog = new THREE.Fog(fogColor, FOG_NEAR, FOG_FAR);

    this.camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      width / height,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    this.camera.position.set(0, 0, CAMERA_Z);
    this.camera.lookAt(0, 0, 0);

    container.prepend(this.renderer.domElement);
    window.addEventListener("resize", this.handleResize);

    this.renderer.render(this.scene, this.camera);
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  async addDrawing(drawing: Drawing): Promise<void> {
    if (
      this.disposed ||
      this.fishById.has(drawing.id) ||
      this.loadingIds.has(drawing.id)
    ) {
      return;
    }

    const loadGeneration = this.generation;
    const addedOrder = ++this.nextAddedOrder;
    this.loadingIds.add(drawing.id);

    let image: LoadedImage;
    try {
      image = await loadImage(drawing.imageUrl);
    } catch (error) {
      if (loadGeneration === this.generation) {
        this.loadingIds.delete(drawing.id);
      }
      console.warn(
        `Skipping drawing "${drawing.id}": could not load image`,
        error,
      );
      return;
    }

    if (loadGeneration === this.generation) {
      this.loadingIds.delete(drawing.id);
    }

    if (
      this.disposed ||
      loadGeneration !== this.generation ||
      this.fishById.has(drawing.id)
    ) {
      return;
    }

    const { width, height } = computePlaneSize(image.width, image.height);
    const texture: THREE.Texture = new THREE.Texture(image.source);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    const z = randomBetween(MIN_DEPTH_Z, MAX_DEPTH_Z);
    const bounds = this.getBoundsAtDepth(z, width, height);
    const halfHeightSpan = Math.max(0, (bounds.maxY - bounds.minY) / 2);
    const bobAmplitude = Math.min(
      randomBetween(MIN_BOB_AMPLITUDE, MAX_BOB_AMPLITUDE),
      halfHeightSpan * 0.35,
    );
    const baseYMin = bounds.minY + bobAmplitude;
    const baseYMax = bounds.maxY - bobAmplitude;
    const baseY =
      baseYMin <= baseYMax
        ? randomBetween(baseYMin, baseYMax)
        : (bounds.minY + bounds.maxY) / 2;
    const phase = randomBetween(0, Math.PI * 2);
    const heading: SwimHeading = Math.random() < 0.5 ? 1 : -1;
    const initialX = randomBetween(bounds.minX, bounds.maxX);
    const initialY = Math.min(
      bounds.maxY,
      Math.max(bounds.minY, baseY + Math.sin(phase) * bobAmplitude),
    );

    const swimmer: SwimmerState = {
      x: initialX,
      y: initialY,
      z,
      baseY,
      heading,
      speed: randomBetween(MIN_SPEED, MAX_SPEED),
      bobAmplitude,
      bobFrequency: randomBetween(MIN_BOB_FREQUENCY, MAX_BOB_FREQUENCY),
      phase,
    };

    mesh.position.set(swimmer.x, swimmer.y, swimmer.z);
    mesh.scale.x = swimmer.heading;

    const entry: FishEntry = {
      id: drawing.id,
      addedOrder,
      width,
      height,
      geometry,
      material,
      texture,
      mesh,
      swimmer,
    };

    this.scene.add(mesh);
    this.fishById.set(drawing.id, entry);
    this.insertByAddedOrder(entry);
    this.evictExcessFish();
    this.updateRenderOrder();
  }

  clear(): void {
    this.generation += 1;
    this.loadingIds.clear();
    const entries = this.fishEntries.splice(0, this.fishEntries.length);
    for (const entry of entries) {
      this.disposeFishEntry(entry);
    }
  }

  count(): number {
    return this.fishEntries.length;
  }

  ids(): string[] {
    return this.fishEntries.map((entry) => entry.id);
  }

  positions(): DisplayFishPosition[] {
    return this.fishEntries.map((entry) => ({
      id: entry.id,
      x: entry.swimmer.x,
      y: entry.swimmer.y,
      z: entry.swimmer.z,
    }));
  }

  getTestHook(): DisplayTestHook {
    return {
      addDrawing: (drawing: Drawing) => this.addDrawing(drawing),
      clear: () => this.clear(),
      count: () => this.count(),
      ids: () => this.ids(),
      positions: () => this.positions(),
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("resize", this.handleResize);
    this.clear();
    this.backgroundTexture?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private insertByAddedOrder(entry: FishEntry): void {
    let insertAt = this.fishEntries.length;
    while (
      insertAt > 0 &&
      this.fishEntries[insertAt - 1].addedOrder > entry.addedOrder
    ) {
      insertAt -= 1;
    }
    this.fishEntries.splice(insertAt, 0, entry);
  }

  private evictExcessFish(): void {
    while (this.fishEntries.length > this.maxOnScreen) {
      const oldest = this.fishEntries.shift();
      if (oldest) {
        this.disposeFishEntry(oldest);
      }
    }
  }

  private disposeFishEntry(entry: FishEntry): void {
    this.fishById.delete(entry.id);
    this.scene.remove(entry.mesh);
    entry.geometry.dispose();
    entry.material.dispose();
    entry.texture.dispose();
  }

  private updateRenderOrder(): void {
    const byDepth = [...this.fishEntries].sort(
      (a, b) => a.swimmer.z - b.swimmer.z,
    );
    for (let i = 0; i < byDepth.length; i += 1) {
      byDepth[i].mesh.renderOrder = i;
    }
  }

  private getBoundsAtDepth(
    z: number,
    width: number,
    height: number,
  ): SwimBounds {
    const distance = Math.max(0.1, this.camera.position.z - z);
    const halfVisibleHeight =
      distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfVisibleWidth = halfVisibleHeight * this.camera.aspect;

    const maxX = Math.max(0, halfVisibleWidth - width / 2 - VIEWPORT_MARGIN);
    const maxY = Math.max(0, halfVisibleHeight - height / 2 - VIEWPORT_MARGIN);

    return {
      minX: -maxX,
      maxX,
      minY: -maxY,
      maxY,
    };
  }

  private readonly handleResize = (): void => {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
    );
    this.renderer.setSize(width, height);
    this.renderer.render(this.scene, this.camera);
  };

  private readonly tick = (now: number): void => {
    if (this.disposed) {
      return;
    }

    const rawDt =
      this.lastFrameTime === null ? 0 : (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DT_SECONDS);

    if (dt > 0) {
      for (const entry of this.fishEntries) {
        const bounds = this.getBoundsAtDepth(
          entry.swimmer.z,
          entry.width,
          entry.height,
        );
        entry.swimmer = stepSwimmer(entry.swimmer, dt, bounds);
        entry.mesh.position.set(
          entry.swimmer.x,
          entry.swimmer.y,
          entry.swimmer.z,
        );
        entry.mesh.scale.x = entry.swimmer.heading;
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = window.requestAnimationFrame(this.tick);
  };
}

export function createDisplayScene(
  container: HTMLElement,
  theme: ThemeManifest,
): DisplayScene | null {
  if (!isWebGL2Available()) {
    return null;
  }

  try {
    return new DisplayScene(container, theme);
  } catch {
    return null;
  }
}
