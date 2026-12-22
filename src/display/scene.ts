import * as THREE from "three";
import { loadTemplateMeta } from "../shared/templateMeta";
import type {
  AddDrawingOptions,
  DisplayFishPosition,
  DisplayRendererInfo,
  DisplayTestHook,
} from "../shared/testHooks";
import type {
  DisplayLook,
  Drawing,
  TemplateMeta,
  ThemeManifest,
} from "../shared/types";
import {
  BODY_WAVE_SPATIAL_FREQ,
  BODY_WAVE_Y_SCALE,
  BODY_WAVE_Z_SCALE,
  stepWavePhase,
} from "./bodyWave";
import { crowdScale, easeCrowdScale } from "./crowd";
import { resolveDisplayLook } from "./look";
import { buildPuffyShape, PUFFY_DEFAULT_GRID_WIDTH } from "./puffyShape";
import type { SwimBounds, SwimHeading } from "./swimmer";
import {
  computeTurnAngle,
  createTurningSwimmer,
  stepTurningSwimmer,
  turnSpeedFactor,
  type TurningSwimmerState,
} from "./turn";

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

// World-unit long side for a baseSize=1 fish (~16% of 16:9 viewport width at middle depth z=-2).
const FISH_BASE_SIZE = 3.2;
const PLANE_WIDTH_SEGMENTS = 24;
const VIEWPORT_MARGIN = 0.15;

const MIN_SPEED = 0.9;
const MAX_SPEED = 2.2;
const MIN_BOB_AMPLITUDE = 0.12;
const MAX_BOB_AMPLITUDE = 0.3;
const MIN_BOB_FREQUENCY = 1.2;
const MAX_BOB_FREQUENCY = 2.4;

const REDUCED_MOTION_SPEED_SCALE = 0.35;
const BODY_WAVE_PROGRAM_CACHE_KEY = "fish-body-wave-v1";
const PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY = "fish-puffy-body-wave-v1";

interface BodyWaveUniforms {
  readonly uWavePhase: { value: number };
  readonly uBend: { value: number };
  readonly uWidth: { value: number };
  readonly uHeight: { value: number };
  readonly uNoseDir: { value: number };
}

interface AlphaGrid {
  readonly alpha: Uint8Array;
  readonly alphaWidth: number;
  readonly alphaHeight: number;
}

interface FishEntry {
  readonly id: string;
  readonly addedOrder: number;
  readonly width: number;
  readonly height: number;
  readonly bend: number;
  readonly noseDir: SwimHeading;
  readonly alphaGrid: AlphaGrid;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  readonly texture: THREE.Texture;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly waveUniforms: BodyWaveUniforms;
  wavePhase: number;
  swimmer: TurningSwimmerState;
}

function computePlaneSize(
  naturalWidth: number,
  naturalHeight: number,
  baseSize: number,
): { width: number; height: number } {
  const aspect =
    naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;
  const safeBaseSize =
    Number.isFinite(baseSize) && baseSize > 0 ? baseSize : 1;
  const extent = FISH_BASE_SIZE * safeBaseSize;

  if (aspect >= 1) {
    return { width: extent, height: extent / aspect };
  }
  return { width: extent * aspect, height: extent };
}

function meshRotationY(
  swimmer: Readonly<TurningSwimmerState>,
  noseDir: SwimHeading,
): number {
  const effectiveHeading = (swimmer.heading * noseDir) as SwimHeading;
  return computeTurnAngle(effectiveHeading, swimmer.turnProgress);
}

function createBodyWaveMaterial(
  texture: THREE.Texture,
  uniforms: BodyWaveUniforms,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  material.customProgramCacheKey = () => BODY_WAVE_PROGRAM_CACHE_KEY;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWavePhase = uniforms.uWavePhase;
    shader.uniforms.uBend = uniforms.uBend;
    shader.uniforms.uWidth = uniforms.uWidth;
    shader.uniforms.uHeight = uniforms.uHeight;
    shader.uniforms.uNoseDir = uniforms.uNoseDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodyS = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
transformed.z += lcWaveOffset * uWidth * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)};`,
      );
  };

  return material;
}

function createPuffyBodyWaveMaterial(
  texture: THREE.Texture,
  uniforms: BodyWaveUniforms,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: false,
    alphaTest: 0.5,
    alphaToCoverage: true,
    side: THREE.FrontSide,
    depthWrite: true,
  });

  material.customProgramCacheKey = () => PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWavePhase = uniforms.uWavePhase;
    shader.uniforms.uBend = uniforms.uBend;
    shader.uniforms.uWidth = uniforms.uWidth;
    shader.uniforms.uHeight = uniforms.uHeight;
    shader.uniforms.uNoseDir = uniforms.uNoseDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;
varying vec3 vLcWorldNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodyS = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
transformed.z += lcWaveOffset * uWidth * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)};
vLcWorldNormal = normalize(mat3(modelMatrix) * normal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vLcWorldNormal;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
float lcNormLen = length(vLcWorldNormal);
vec3 lcNormal = lcNormLen > 0.0001 ? vLcWorldNormal / lcNormLen : vec3(0.0, 0.0, 1.0);
vec3 lcLightDir = normalize(vec3(0.12, 0.72, 0.68));
float lcWrap = clamp(dot(lcNormal, lcLightDir) * 0.5 + 0.5, 0.0, 1.0);
float lcCurve = lcWrap * (0.82 + 0.18 * lcWrap);
float lcShade = mix(0.60, 1.0, lcCurve);
diffuseColor.rgb *= lcShade;`,
      );
  };

  return material;
}

function createPuffyGeometry(
  alphaGrid: AlphaGrid,
  width: number,
  height: number,
): { geometry: THREE.BufferGeometry; isFlatFallback: boolean } {
  const shape = buildPuffyShape({
    alpha: alphaGrid.alpha,
    alphaWidth: alphaGrid.alphaWidth,
    alphaHeight: alphaGrid.alphaHeight,
    width,
    height,
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(shape.positions, 3),
  );
  geometry.setAttribute("normal", new THREE.BufferAttribute(shape.normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(shape.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(shape.indices, 1));
  geometry.computeBoundingSphere();

  return { geometry, isFlatFallback: shape.isFlatFallback };
}

type TextureImageSource = HTMLImageElement | HTMLCanvasElement;

function extractAlphaGrid(
  source: TextureImageSource,
  width: number,
  height: number,
  maxDim: number = PUFFY_DEFAULT_GRID_WIDTH,
): AlphaGrid {
  if (width < 2 || height < 2) {
    return { alpha: new Uint8Array(0), alphaWidth: width, alphaHeight: height };
  }

  let targetWidth = width;
  let targetHeight = height;
  if (targetWidth > maxDim || targetHeight > maxDim) {
    const scale = maxDim / Math.max(targetWidth, targetHeight);
    targetWidth = Math.max(2, Math.round(targetWidth * scale));
    targetHeight = Math.max(2, Math.round(targetHeight * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { alpha: new Uint8Array(0), alphaWidth: 0, alphaHeight: 0 };
  }

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, targetWidth, targetHeight).data;
  } catch {
    return { alpha: new Uint8Array(0), alphaWidth: 0, alphaHeight: 0 };
  }

  const alpha = new Uint8Array(targetWidth * targetHeight);
  for (let i = 0; i < alpha.length; i += 1) {
    alpha[i] = data[i * 4 + 3];
  }

  return { alpha, alphaWidth: targetWidth, alphaHeight: targetHeight };
}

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
  private readonly themeName: string;
  private readonly knownTemplates: ReadonlySet<string>;
  private readonly maxOnScreen: number;
  private readonly reducedMotionQuery: MediaQueryList | null;

  private readonly fishEntries: FishEntry[] = [];
  private readonly fishById = new Map<string, FishEntry>();
  private readonly loadingIds = new Set<string>();

  private currentLook: DisplayLook;
  private reducedMotion: boolean;
  private crowd = 1;
  private generation = 0;
  private nextAddedOrder = 0;
  private lastFrameTime: number | null = null;
  private rafId: number | null = null;
  private disposed = false;

  constructor(container: HTMLElement, theme: ThemeManifest) {
    this.themeName = theme.name;
    this.knownTemplates = new Set(theme.templates);
    this.maxOnScreen = theme.maxOnScreen;
    this.currentLook = resolveDisplayLook(window.location.search, theme.look);

    this.reducedMotionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    this.reducedMotion = this.reducedMotionQuery?.matches ?? false;
    this.reducedMotionQuery?.addEventListener(
      "change",
      this.handleReducedMotionChange,
    );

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
    this.camera.updateMatrixWorld();

    container.prepend(this.renderer.domElement);
    window.addEventListener("resize", this.handleResize);

    this.renderer.render(this.scene, this.camera);
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  async addDrawing(
    drawing: Drawing,
    options?: AddDrawingOptions,
  ): Promise<void> {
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
    let meta: TemplateMeta;
    try {
      [image, meta] = await Promise.all([
        loadImage(drawing.imageUrl),
        loadTemplateMeta(
          this.themeName,
          drawing.templateId,
          this.knownTemplates,
        ),
      ]);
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

    const { width, height } = computePlaneSize(
      image.width,
      image.height,
      meta.baseSize,
    );
    const noseDir: SwimHeading = meta.facing === "left" ? -1 : 1;
    const texture: THREE.Texture = new THREE.Texture(image.source);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    const wavePhase = Math.random() * Math.PI * 2;
    const waveUniforms: BodyWaveUniforms = {
      uWavePhase: { value: wavePhase },
      uBend: { value: this.reducedMotion ? 0 : meta.bend },
      uWidth: { value: width },
      uHeight: { value: height },
      uNoseDir: { value: noseDir },
    };

    const alphaGrid = extractAlphaGrid(image.source, image.width, image.height);
    const { geometry, material } = this.buildFishRenderables(
      this.currentLook,
      alphaGrid,
      width,
      height,
      texture,
      waveUniforms,
    );
    const mesh = new THREE.Mesh(geometry, material);

    const swimmer = createTurningSwimmer({
      minDepthZ: MIN_DEPTH_Z,
      maxDepthZ: MAX_DEPTH_Z,
      minSpeed: MIN_SPEED,
      maxSpeed: MAX_SPEED,
      minBobAmplitude: MIN_BOB_AMPLITUDE,
      maxBobAmplitude: MAX_BOB_AMPLITUDE,
      minBobFrequency: MIN_BOB_FREQUENCY,
      maxBobFrequency: MAX_BOB_FREQUENCY,
      getBoundsAtDepth: (z) =>
        this.getBoundsAtDepth(z, width * this.crowd, height * this.crowd),
      overrides: options,
    });

    mesh.position.set(swimmer.x, swimmer.y, swimmer.z);
    mesh.rotation.y = meshRotationY(swimmer, noseDir);
    mesh.scale.setScalar(this.crowd);

    const entry: FishEntry = {
      id: drawing.id,
      addedOrder,
      width,
      height,
      bend: meta.bend,
      noseDir,
      alphaGrid,
      geometry,
      material,
      texture,
      mesh,
      waveUniforms,
      wavePhase,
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
    const viewWidth = Math.max(1, window.innerWidth);
    const viewHeight = Math.max(1, window.innerHeight);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.updateMatrixWorld();

    const projected = new THREE.Vector3();
    return this.fishEntries.map((entry) => {
      projected
        .set(entry.swimmer.x, entry.swimmer.y, entry.swimmer.z)
        .project(this.camera);

      const distance = Math.max(0.1, this.camera.position.z - entry.swimmer.z);
      const visibleHeight = 2 * distance * tanHalfFov;
      const pxPerUnit = viewHeight / visibleHeight;

      return {
        id: entry.id,
        x: entry.swimmer.x,
        y: entry.swimmer.y,
        z: entry.swimmer.z,
        turn: entry.swimmer.turn,
        width: entry.width * this.crowd,
        height: entry.height * this.crowd,
        heading: entry.swimmer.heading,
        screenX: (projected.x * 0.5 + 0.5) * viewWidth,
        screenY: (-projected.y * 0.5 + 0.5) * viewHeight,
        screenWidth: entry.width * this.crowd * pxPerUnit,
        screenHeight: entry.height * this.crowd * pxPerUnit,
      };
    });
  }

  look(): DisplayLook {
    return this.currentLook;
  }

  setLook(nextLook: DisplayLook): void {
    if (this.disposed || nextLook === this.currentLook) {
      return;
    }

    this.currentLook = nextLook;
    for (const entry of this.fishEntries) {
      const prevGeometry = entry.geometry;
      const prevMaterial = entry.material;
      const { geometry, material } = this.buildFishRenderables(
        nextLook,
        entry.alphaGrid,
        entry.width,
        entry.height,
        entry.texture,
        entry.waveUniforms,
      );
      entry.geometry = geometry;
      entry.material = material;
      entry.mesh.geometry = geometry;
      entry.mesh.material = material;
      prevGeometry.dispose();
      prevMaterial.dispose();
    }

    this.renderer.render(this.scene, this.camera);
  }

  toggleLook(): DisplayLook {
    const nextLook: DisplayLook =
      this.currentLook === "puffy" ? "flat" : "puffy";
    this.setLook(nextLook);
    return this.currentLook;
  }

  rendererInfo(): DisplayRendererInfo {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  getTestHook(): DisplayTestHook {
    return {
      addDrawing: (drawing: Drawing, options?: AddDrawingOptions) =>
        this.addDrawing(drawing, options),
      clear: () => this.clear(),
      count: () => this.count(),
      ids: () => this.ids(),
      positions: () => this.positions(),
      look: () => this.look(),
      rendererInfo: () => this.rendererInfo(),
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
    this.reducedMotionQuery?.removeEventListener(
      "change",
      this.handleReducedMotionChange,
    );
    this.clear();
    this.backgroundTexture?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private buildFishRenderables(
    look: DisplayLook,
    alphaGrid: AlphaGrid,
    width: number,
    height: number,
    texture: THREE.Texture,
    waveUniforms: BodyWaveUniforms,
  ): {
    geometry: THREE.BufferGeometry;
    material: THREE.MeshBasicMaterial;
  } {
    if (look === "puffy") {
      const { geometry, isFlatFallback } = createPuffyGeometry(
        alphaGrid,
        width,
        height,
      );
      const material = isFlatFallback
        ? createBodyWaveMaterial(texture, waveUniforms)
        : createPuffyBodyWaveMaterial(texture, waveUniforms);
      return { geometry, material };
    }

    const geometry = new THREE.PlaneGeometry(
      width,
      height,
      PLANE_WIDTH_SEGMENTS,
      1,
    );
    const material = createBodyWaveMaterial(texture, waveUniforms);
    return { geometry, material };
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

  private readonly handleReducedMotionChange = (
    event: MediaQueryListEvent,
  ): void => {
    this.reducedMotion = event.matches;
    for (const entry of this.fishEntries) {
      entry.waveUniforms.uBend.value = this.reducedMotion ? 0 : entry.bend;
    }
  };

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
      this.crowd = easeCrowdScale(
        this.crowd,
        crowdScale(this.fishEntries.length),
        dt,
      );
      const stepDt = this.reducedMotion
        ? dt * REDUCED_MOTION_SPEED_SCALE
        : dt;

      for (const entry of this.fishEntries) {
        const bounds = this.getBoundsAtDepth(
          entry.swimmer.z,
          entry.width * this.crowd,
          entry.height * this.crowd,
        );
        const swimmerInput = this.reducedMotion
          ? { ...entry.swimmer, bobAmplitude: 0 }
          : entry.swimmer;
        const stepped = stepTurningSwimmer(swimmerInput, stepDt, bounds);
        entry.swimmer = this.reducedMotion
          ? { ...stepped, bobAmplitude: entry.swimmer.bobAmplitude }
          : stepped;

        const effectiveSpeed =
          entry.swimmer.speed * turnSpeedFactor(entry.swimmer.turnProgress);
        if (!this.reducedMotion) {
          entry.wavePhase = stepWavePhase(entry.wavePhase, effectiveSpeed, dt);
        }
        entry.waveUniforms.uWavePhase.value = entry.wavePhase;
        entry.waveUniforms.uBend.value = this.reducedMotion ? 0 : entry.bend;

        entry.mesh.position.set(
          entry.swimmer.x,
          entry.swimmer.y,
          entry.swimmer.z,
        );
        entry.mesh.rotation.y = meshRotationY(entry.swimmer, entry.noseDir);
        entry.mesh.scale.setScalar(this.crowd);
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
