import * as THREE from "three";
import { cleanName } from "../shared/animalName";
import { loadTemplateMeta } from "../shared/templateMeta";
import type {
  AddDrawingOptions,
  DisplayFishPosition,
  DisplayFrameStats,
  DisplayRendererInfo,
  DisplaySceneryInfo,
  DisplayTestHook,
} from "../shared/testHooks";
import type {
  Backdrop,
  DisplayLook,
  Drawing,
  TemplateFacing,
  TemplateMeta,
  ThemeManifest,
} from "../shared/types";
import {
  BODY_WAVE_SPATIAL_FREQ,
  BODY_WAVE_Y_SCALE,
  BODY_WAVE_Z_SCALE,
  stepWavePhase,
} from "./bodyWave";
import { backdropCrop, backdropUrl } from "./backdrop";
import { crowdScale, easeCrowdScale } from "./crowd";
import { resolveDisplayLook } from "./look";
import {
  getMotionModule,
  readMotionQuery,
  resolveMotionKind,
  stepMotionState,
  type MotionKind,
  type MotionPose,
} from "./motions";
import {
  computeAlphaVerticalBounds,
  createNameTagState,
  stepNameTags,
  type AlphaVerticalBounds,
  type NameTagEnvironment,
  type NameTagInput,
  type NameTagPlacement,
  type NameTagState,
} from "./nameTag";
import {
  NameTagTexturePool,
  type NameTagTextureAsset,
} from "./nameTagTexture";
import { buildPuffyShape, PUFFY_DEFAULT_GRID_WIDTH } from "./puffyShape";
import {
  createQualityState,
  getQualitySettings,
  stepQuality,
  type QualityState,
} from "./quality";
import {
  attemptContextLostReload,
  CONTEXT_LOST_RELOAD_DELAY_MS,
  getSafeSessionStorage,
} from "./recovery";
import {
  createReleaseState,
  evictOverflowAnimals,
  registerReleaseAnimal,
  resolveArrivalTimeMs,
  stepRelease,
  stepPlanOverflow,
  type ReleaseState,
} from "./release";
import {
  createSplashSpec,
  evaluateSplash,
  stepSplashAge,
  type SplashOrigin,
  type SplashSpec,
} from "./splash";
import { createScreenRateState, stepScreenRate } from "./screenRate";
import { FrameWindow, isStatsEnabled, StatsOverlay } from "./stats";
import { scaleImageForTexture, type TextureImageSource } from "./textureScale";
import {
  computeShowPlacement,
  createStagecraft,
  enqueueArrival,
  evaluateStagePose,
  nearestExitDirection,
  setStagecraftReducedMotion,
  SHOW_MIN_Z,
  SHOW_PREFERRED_Z,
  SHOW_SCALE,
  startLeaving,
  stepStagecraft,
  triggerNewTank,
  type ArrivalKind,
  type ScreenRect,
  type ShowPlacement,
  type StagecraftState,
  type StageItem,
  type StagePhase,
  type StagePoseSnapshot,
} from "./stagecraft";
import type { SwimBounds, SwimHeading } from "./swimmer";
import {
  computeAnimalFitScale,
  createTankAnimal,
  getTankBoundsAtDepth,
  getTankMotionAreaAtDepth,
  isGiantBaseSize,
  stepTankAnimals,
  TANK_REDUCED_MOTION_SPEED_SCALE,
  type TankAnimalState,
  type TankEnvironment,
} from "./tankMotion";
import {
  computeTurnAngle,
  smoothstep,
  stepTurningSwimmer,
  turnSpeedFactor,
  type TurningSwimmerState,
} from "./turn";
import {
  FLOOR_MAX_HEIGHT_FRACTION,
  WaterScenery,
  type WaterViewport,
} from "./water";

export const WEBGL_FALLBACK_MESSAGE = "This screen can't show the aquarium";

export interface DisplaySceneOptions {
  readonly stayDurationMs?: number | null;
  readonly onCountChange?: () => void;
  readonly onAnimalReleased?: (ids: readonly string[]) => void;
}

const MAX_DT_SECONDS = 0.1;
const MAX_TRACKED_FRAME_INTERVAL_MS = 2_000;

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

const REDUCED_MOTION_SPEED_SCALE = TANK_REDUCED_MOTION_SPEED_SCALE;
const FRAME_TIME_WINDOW = 60;
const BODY_WAVE_PROGRAM_CACHE_KEY = "fish-body-wave-v3";
const PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY = "fish-puffy-body-wave-v3";
const QR_CLEARANCE_MARGIN_PX = 24;
const SPLASH_RENDER_ORDER = 500;
const ARRIVING_RENDER_ORDER = 900;
const SHOWING_RENDER_ORDER = 1000;

interface SplashInstance {
  readonly spec: SplashSpec;
  age: number;
  readonly group: THREE.Group;
  readonly ringGeo: THREE.RingGeometry;
  readonly dropGeo: THREE.CircleGeometry;
  readonly bubbleGeo: THREE.RingGeometry;
  readonly ringMeshes: readonly THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >[];
  readonly dropMeshes: readonly THREE.Mesh<
    THREE.CircleGeometry,
    THREE.MeshBasicMaterial
  >[];
  readonly bubbleMeshes: readonly THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >[];
}

interface BodyWaveUniforms {
  readonly uWavePhase: { value: number };
  readonly uBend: { value: number };
  readonly uWidth: { value: number };
  readonly uHeight: { value: number };
  readonly uNoseDir: { value: number };
  readonly uSwimAxisY: { value: number };
  readonly uAnchorBottom: { value: number };
}

interface AlphaGrid {
  readonly alpha: Uint8Array;
  readonly alphaWidth: number;
  readonly alphaHeight: number;
}

interface SavedFishVisualState {
  readonly visible: boolean;
  readonly opacity: number;
  readonly depthTest: boolean;
  readonly position: THREE.Vector3;
  readonly rotation: THREE.Euler;
  readonly scale: THREE.Vector3;
}

interface FishEntry {
  readonly id: string;
  readonly instanceId: number;
  readonly addedOrder: number;
  readonly name: string | null;
  readonly width: number;
  readonly height: number;
  readonly baseSize: number;
  readonly bend: number;
  fitScale: number;
  readonly facing: TemplateFacing;
  readonly swimAxis: "x" | "y";
  readonly motionKind: MotionKind;
  readonly noseDir: SwimHeading;
  readonly alphaGrid: AlphaGrid;
  readonly shapeBounds: AlphaVerticalBounds;
  readonly textureSource: TextureImageSource;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  isPuffyMaterial: boolean;
  isPuffyFading: boolean;
  texture: THREE.Texture;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  tagAsset: NameTagTextureAsset | null;
  tagMaterial: THREE.MeshBasicMaterial | null;
  tagMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null;
  tagReleased: boolean;
  tagPlacement: NameTagPlacement | null;
  gpuDisposed: boolean;
  savedVisualState: SavedFishVisualState | null;
  readonly waveUniforms: BodyWaveUniforms;
  wavePhase: number;
  tankAnimal: TankAnimalState;
  swimmer: TurningSwimmerState;
  renderX: number;
  renderY: number;
  renderZ: number;
  renderScale: number;
  renderStageScale: number;
  renderSquashY: number;
  renderRotationY: number;
  renderTilt: number;
  renderTurn: number;
  stageVisible: boolean;
  stageOpacity: number;
  phase: StagePhase;
  showTarget: ShowPlacement | null;
  joinFrom: StagePoseSnapshot | null;
  leaveStart: StagePoseSnapshot | null;
  leaveTargetX: number;
  exitDirection: 1 | -1;
}

function createNameTagMaterial(
  texture: THREE.CanvasTexture,
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    side: THREE.FrontSide,
  });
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

function clampUnit(value: number): number {
  if (value < -1) {
    return -1;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

function poseRotationY(
  pose: Readonly<MotionPose>,
  facing: TemplateFacing,
): number {
  if (facing === "front") {
    return 0;
  }
  const signed = facing === "left" ? -pose.turn : pose.turn;
  const angle = Math.acos(clampUnit(signed));
  return angle === 0 ? 0 : angle;
}

function exitRotationY(
  exitDirection: 1 | -1,
  noseDir: SwimHeading,
  facing: TemplateFacing,
  motionKind: MotionKind,
): number {
  if (facing === "front" || motionKind === "walk" || motionKind === "sway") {
    return 0;
  }
  const effectiveHeading = (exitDirection * noseDir) as SwimHeading;
  return computeTurnAngle(effectiveHeading, 1);
}

function turnFromRotationY(
  rotationY: number,
  noseDir: SwimHeading,
  facing: TemplateFacing,
): number {
  if (facing === "front") {
    return 1;
  }
  const raw = Math.cos(rotationY) * noseDir;
  if (Math.abs(raw) < 1e-12) {
    return 0;
  }
  return Math.max(-1, Math.min(1, raw));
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
    shader.uniforms.uSwimAxisY = uniforms.uSwimAxisY;
    shader.uniforms.uAnchorBottom = uniforms.uAnchorBottom;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;
uniform float uSwimAxisY;
uniform float uAnchorBottom;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodySX = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcBodySYTop = clamp(0.5 - (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySYBottom = clamp(0.5 + (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySY = mix(lcBodySYTop, lcBodySYBottom, uAnchorBottom);
float lcBodyS = mix(lcBodySX, lcBodySY, uSwimAxisY);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
float lcRefSpan = mix(uWidth, uHeight, uSwimAxisY);
transformed.z += lcWaveOffset * lcRefSpan * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)} * (1.0 - uSwimAxisY);
transformed.x += lcWaveOffset * uWidth * ${BODY_WAVE_Y_SCALE.toFixed(6)} * uSwimAxisY;`,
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
    shader.uniforms.uSwimAxisY = uniforms.uSwimAxisY;
    shader.uniforms.uAnchorBottom = uniforms.uAnchorBottom;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;
uniform float uSwimAxisY;
uniform float uAnchorBottom;
varying vec3 vLcWorldNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodySX = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcBodySYTop = clamp(0.5 - (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySYBottom = clamp(0.5 + (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySY = mix(lcBodySYTop, lcBodySYBottom, uAnchorBottom);
float lcBodyS = mix(lcBodySX, lcBodySY, uSwimAxisY);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
float lcRefSpan = mix(uWidth, uHeight, uSwimAxisY);
transformed.z += lcWaveOffset * lcRefSpan * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)} * (1.0 - uSwimAxisY);
transformed.x += lcWaveOffset * uWidth * ${BODY_WAVE_Y_SCALE.toFixed(6)} * uSwimAxisY;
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

function createFishTexture(source: TextureImageSource): THREE.Texture {
  const texture = new THREE.Texture(source);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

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
  private backdrop: Backdrop;
  private pendingImage: HTMLImageElement | null = null;
  private picture: HTMLImageElement | null = null;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private backgroundTexture: THREE.Texture | null = null;
  private waterScenery: WaterScenery;
  private readonly themeName: string;
  private readonly themeMotion: string;
  private readonly queryMotion: string | null;
  private readonly warnedMotions = new Set<string>();
  private readonly knownTemplates: ReadonlySet<string>;
  private planMax: number | null = null;
  private readonly onCountChange?: () => void;
  private readonly maxOnScreen: number;
  private readonly reducedMotionQuery: MediaQueryList | null;
  private readonly frameWindow = new FrameWindow();
  private readonly statsOverlay: StatsOverlay | null;

  private readonly fishEntries: FishEntry[] = [];
  private readonly fishById = new Map<string, FishEntry>();
  private readonly activeByInstanceId = new Map<number, FishEntry>();
  private readonly leavingEntries: FishEntry[] = [];
  private readonly leavingByInstanceId = new Map<number, FishEntry>();
  private readonly splashes: SplashInstance[] = [];
  private readonly loadingIds = new Set<string>();
  private readonly frameSamples = new Float64Array(FRAME_TIME_WINDOW);
  private readonly nameTagPool = new NameTagTexturePool();

  private nameTagState: NameTagState = createNameTagState();
  private stagecraft: StagecraftState;
  private releaseState: ReleaseState = createReleaseState();
  private stayDurationMs: number | null;
  private readonly onAnimalReleased?: (ids: readonly string[]) => void;
  private clockOffsetMs = 0;
  private qualityState: QualityState = createQualityState();
  private screenRate = createScreenRateState();
  private currentLook: DisplayLook;
  private reducedMotion: boolean;
  private crowd = 1;
  private generation = 0;
  private nextAddedOrder = 0;
  private bubbleAnimalCursor = 0;
  private frameSampleCount = 0;
  private frameSampleIndex = 0;
  private lastFrameDurationMs = 0;
  private lastFrameTime: number | null = null;
  private skipNextInterval = true;
  private contextLost = false;
  private contextLostTimer: number | null = null;
  private rafId: number | null = null;
  private cachedQrRect: ScreenRect | null = null;
  private qrRectDirty = true;
  private qrRectAgeSeconds = 0;
  private disposed = false;

  constructor(
    container: HTMLElement,
    theme: ThemeManifest,
    backdrop: Backdrop,
    options?: DisplaySceneOptions,
  ) {
    this.backdrop = backdrop;
    this.themeName = theme.name;
    this.themeMotion = theme.motion;
    this.stayDurationMs = options?.stayDurationMs ?? null;
    this.onCountChange = options?.onCountChange;
    this.onAnimalReleased = options?.onAnimalReleased;
    this.queryMotion = readMotionQuery(window.location.search);
    this.knownTemplates = new Set(theme.templates);
    this.maxOnScreen = theme.maxOnScreen;
    this.currentLook = resolveDisplayLook(window.location.search, theme.look);
    if (this.queryMotion !== null) {
      // Validate query override once so an unknown ?motion= logs a single warning.
      this.resolveEntryMotion(undefined);
    }

    this.reducedMotionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    this.reducedMotion = this.reducedMotionQuery?.matches ?? false;
    this.stagecraft = createStagecraft({ reducedMotion: this.reducedMotion });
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
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(width, height);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      width / height,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    this.camera.position.set(0, 0, CAMERA_Z);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();

    this.waterScenery = this.buildBackdrop();

    container.prepend(this.renderer.domElement);
    this.statsOverlay = isStatsEnabled(window.location.search)
      ? new StatsOverlay(container)
      : null;

    window.addEventListener("resize", this.handleResize);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      this.handleContextLost,
    );
    this.renderer.domElement.addEventListener(
      "webglcontextrestored",
      this.handleContextRestored,
    );

    this.renderer.render(this.scene, this.camera);
    this.updateStatsOverlay(performance.now(), true);
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  setBackdrop(backdrop: Backdrop): void {
    if (this.disposed || this.backdrop.id === backdrop.id) return;
    this.backdrop = backdrop;
    if (this.contextLost) return;
    this.waterScenery.dispose();
    this.waterScenery = this.buildBackdrop();
    this.applyQualitySettings(false);
  }

  private replaceBackground(
    background: THREE.Texture | THREE.Color,
    picture: HTMLImageElement | null,
  ): void {
    this.backgroundTexture?.dispose();
    this.backgroundTexture =
      background instanceof THREE.Texture ? background : null;
    this.scene.background = background;
    this.picture = picture;
    this.cropBackground();
  }

  private cropBackground(): void {
    if (!this.picture || !this.backgroundTexture) return;
    const crop = backdropCrop(
      this.picture.naturalWidth / this.picture.naturalHeight,
      this.camera.aspect,
    );
    this.backgroundTexture.repeat.set(crop.width, crop.height);
    this.backgroundTexture.offset.set(crop.x, crop.y);
  }

  private cancelImage(): void {
    if (!this.pendingImage) return;
    this.pendingImage.onload = this.pendingImage.onerror = null;
    this.pendingImage.removeAttribute("src");
    this.pendingImage = null;
  }

  private buildBackdrop(): WaterScenery {
    const { top, bottom, image } = this.backdrop;
    const fogColor = new THREE.Color(top).lerp(new THREE.Color(bottom), 0.55);
    this.scene.fog = new THREE.Fog(fogColor, FOG_NEAR, FOG_FAR);
    this.cancelImage();
    const showGradient = () =>
      this.replaceBackground(createGradientBackground(top, bottom), null);
    // Keep a previous painting until its replacement loads or fails.
    if (!image || !this.picture) showGradient();
    if (image) {
      const img = new Image();
      this.pendingImage = img;
      img.onload = () => {
        this.pendingImage = null;
        img.onload = img.onerror = null;
        const texture = new THREE.Texture(img);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        this.replaceBackground(texture, img);
        if (this.backdrop.lights) {
          this.waterScenery.resize(this.getWaterViewport());
        }
      };
      img.onerror = () => {
        this.pendingImage = null;
        if (this.picture) showGradient();
      };
      img.src = backdropUrl(this.themeName, image);
    }
    return new WaterScenery(
      this.scene,
      this.backdrop,
      this.getWaterViewport(),
      {
        reducedMotion: this.reducedMotion,
      },
    );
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
    const arrivalKind: ArrivalKind = options?.arrival ?? "instant";
    const arrivedAtMs = resolveArrivalTimeMs({
      arrival: arrivalKind,
      createdAt: drawing.createdAt,
      nowMs: this.nowMs(),
    });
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
    const motionKind = this.resolveEntryMotion(meta.motion);
    const effectiveSwimAxis: "x" | "y" =
      motionKind === "sway" ? "y" : meta.swimAxis;
    const noseDir: SwimHeading = meta.facing === "left" ? -1 : 1;
    const scaled = scaleImageForTexture(
      image.source,
      image.width,
      image.height,
    );
    const texture = createFishTexture(scaled.source);

    const wavePhase = Math.random() * Math.PI * 2;
    const waveUniforms: BodyWaveUniforms = {
      uWavePhase: { value: wavePhase },
      uBend: {
        value: this.reducedMotion
          ? motionKind === "sway"
            ? meta.bend * 0.25
            : 0
          : meta.bend,
      },
      uWidth: { value: width },
      uHeight: { value: height },
      uNoseDir: { value: noseDir },
      uSwimAxisY: { value: effectiveSwimAxis === "y" ? 1 : 0 },
      uAnchorBottom: { value: motionKind === "sway" ? 1 : 0 },
    };

    const alphaGrid = extractAlphaGrid(
      scaled.source,
      scaled.width,
      scaled.height,
    );
    const shapeBounds = computeAlphaVerticalBounds(
      alphaGrid.alpha,
      alphaGrid.alphaWidth,
      alphaGrid.alphaHeight,
    );
    const cleanedName = cleanName(drawing.name) ?? null;
    let tagAsset: NameTagTextureAsset | null = null;
    let tagMaterial: THREE.MeshBasicMaterial | null = null;
    let tagMesh: THREE.Mesh<
      THREE.PlaneGeometry,
      THREE.MeshBasicMaterial
    > | null = null;

    if (cleanedName !== null) {
      tagAsset = this.nameTagPool.acquire(cleanedName);
      const tagGeo = this.nameTagPool.getGeometry();
      if (!this.contextLost && tagAsset.texture && tagGeo) {
        tagMaterial = createNameTagMaterial(tagAsset.texture);
        tagMesh = new THREE.Mesh(tagGeo, tagMaterial);
        tagMesh.visible = false;
      }
    }

    const { geometry, material, isPuffyMaterial } = this.buildFishRenderables(
      this.currentLook,
      alphaGrid,
      width,
      height,
      effectiveSwimAxis,
      texture,
      waveUniforms,
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.order = "ZYX";

    const qrRectForSpawn = this.getQrRect();
    const spawnEnv = this.getTankEnvironment(qrRectForSpawn);
    const fitScale = computeAnimalFitScale(
      spawnEnv,
      width,
      height,
      meta.baseSize,
    );
    const existingAnimals = this.fishEntries.map((item) => item.tankAnimal);
    const tankAnimal = createTankAnimal({
      id: drawing.id,
      width: width * this.crowd * fitScale,
      height: height * this.crowd * fitScale,
      baseSize: meta.baseSize,
      env: spawnEnv,
      minSpeed: MIN_SPEED,
      maxSpeed: MAX_SPEED,
      minBobAmplitude: MIN_BOB_AMPLITUDE,
      maxBobAmplitude: MAX_BOB_AMPLITUDE,
      minBobFrequency: MIN_BOB_FREQUENCY,
      maxBobFrequency: MAX_BOB_FREQUENCY,
      motion: motionKind,
      existingAnimals,
      overrides: options,
    });
    const swimmer = tankAnimal.swimmer;

    const enqueued = enqueueArrival(this.stagecraft, drawing.id, {
      kind: arrivalKind,
      fadeDelay: options?.fadeDelay,
    });
    this.stagecraft = enqueued.state;
    const stageItem = enqueued.item;

    const initialPose = tankAnimal.pose;
    const initialRotationY = poseRotationY(initialPose, meta.facing);
    const entry: FishEntry = {
      id: drawing.id,
      instanceId: stageItem.instanceId,
      addedOrder,
      name: cleanedName,
      width,
      height,
      baseSize: meta.baseSize,
      bend: meta.bend,
      fitScale,
      facing: meta.facing,
      swimAxis: effectiveSwimAxis,
      motionKind,
      noseDir,
      alphaGrid,
      shapeBounds,
      textureSource: scaled.source,
      geometry,
      material,
      isPuffyMaterial,
      isPuffyFading: false,
      texture,
      mesh,
      tagAsset,
      tagMaterial,
      tagMesh,
      tagReleased: false,
      tagPlacement: null,
      gpuDisposed: false,
      savedVisualState: null,
      waveUniforms,
      wavePhase: motionKind === "swim" ? wavePhase : initialPose.bodyWave.phase,
      tankAnimal,
      swimmer,
      renderX: initialPose.x,
      renderY: initialPose.y,
      renderZ: initialPose.z,
      renderScale: this.crowd * fitScale,
      renderStageScale: 1,
      renderSquashY: 1,
      renderRotationY: initialRotationY,
      renderTilt: this.reducedMotion ? 0 : initialPose.tilt,
      renderTurn: meta.facing === "front" ? 1 : initialPose.turn,
      stageVisible: true,
      stageOpacity: 1,
      phase: stageItem.phase,
      showTarget: null,
      joinFrom: null,
      leaveStart: null,
      leaveTargetX: 0,
      exitDirection: 1,
    };

    const qrRect =
      stageItem.phase === "arriving" || stageItem.phase === "showing"
        ? this.getQrRect()
        : null;
    this.applyActiveStagePose(entry, stageItem, qrRect, 0);

    this.scene.add(mesh);
    if (tagMesh) {
      this.scene.add(tagMesh);
    }
    this.fishById.set(drawing.id, entry);
    this.activeByInstanceId.set(entry.instanceId, entry);
    this.insertByAddedOrder(entry);
    this.releaseState = registerReleaseAnimal(
      this.releaseState,
      {
        id: drawing.id,
        arrivedAtMs,
        order: addedOrder,
      },
      this.nowMs(),
    );

    if (enqueued.launchedSplash) {
      const showTarget = this.computeEntryShowPlacement(entry, qrRect);
      this.spawnSplash({
        x: showTarget.x,
        surfaceY: showTarget.surfaceY,
        z: showTarget.z,
        scale: Math.max(
          0.8,
          Math.min(
            1.3,
            (entry.width * this.crowd * entry.fitScale) / FISH_BASE_SIZE,
          ),
        ),
      });
    }

    if (this.planMax === null) this.evictExcessFish();
    else this.stepReleases();
    this.onCountChange?.();
    this.updateNameTags(0);
    this.updateRenderOrder();
    this.updateStatsOverlay(performance.now(), true);
  }

  clear(): void {
    this.generation += 1;
    this.loadingIds.clear();
    this.stagecraft = createStagecraft({ reducedMotion: this.reducedMotion });
    this.releaseState = createReleaseState();

    const active = this.fishEntries.splice(0, this.fishEntries.length);
    this.fishById.clear();
    this.onCountChange?.();
    this.activeByInstanceId.clear();
    for (const entry of active) {
      this.disposeFishEntry(entry);
    }

    const leaving = this.leavingEntries.splice(0, this.leavingEntries.length);
    this.leavingByInstanceId.clear();
    for (const entry of leaving) {
      this.disposeFishEntry(entry);
    }

    this.nameTagState = createNameTagState();
    this.clearSplashes();
    this.updateStatsOverlay(performance.now(), true);
  }

  clearForNewTank(): void {
    this.generation += 1;
    this.loadingIds.clear();
    this.releaseState = createReleaseState();

    const activeSnapshot = this.fishEntries.splice(0, this.fishEntries.length);
    this.fishById.clear();
    this.onCountChange?.();

    const exitDirs = new Map<number, 1 | -1>();
    for (const entry of activeSnapshot) {
      const bounds = this.getBoundsAtDepth(
        entry.renderZ,
        entry.width * this.crowd * entry.fitScale,
        entry.height * this.crowd * entry.fitScale,
      );
      exitDirs.set(
        entry.instanceId,
        nearestExitDirection(entry.renderX, bounds.minX, bounds.maxX),
      );
    }

    const result = triggerNewTank(
      this.stagecraft,
      (item) => exitDirs.get(item.instanceId) ?? 1,
    );
    this.stagecraft = result.state;

    const removedSet = new Set(result.removedInstanceIds);
    for (const entry of activeSnapshot) {
      this.activeByInstanceId.delete(entry.instanceId);
      if (removedSet.has(entry.instanceId)) {
        this.disposeFishEntry(entry);
      } else {
        const exitDir = exitDirs.get(entry.instanceId) ?? 1;
        entry.phase = "leaving";
        entry.exitDirection = exitDir;
        entry.leaveStart = {
          x: entry.renderX,
          y: entry.renderY,
          z: entry.renderZ,
          scale: entry.renderStageScale,
          rotationY: entry.renderRotationY,
        };
        entry.leaveTargetX = this.computeLeaveTargetX(
          entry.renderZ,
          entry.width * entry.fitScale,
          this.crowd,
          exitDir,
        );
        this.leavingEntries.push(entry);
        this.leavingByInstanceId.set(entry.instanceId, entry);
      }
    }

    this.updateNameTags(0);
    this.updateRenderOrder();
    this.updateStatsOverlay(performance.now(), true);
  }

  clearAllKeepingTank(): string[] {
    const clearedIds = [
      ...this.fishEntries.map((entry) => entry.id),
      ...this.loadingIds,
    ];
    this.clearForNewTank();
    return clearedIds;
  }

  setPlanMax(max: number | null): void {
    this.planMax = max;
  }

  get animalLimit(): number {
    return Math.min(this.maxOnScreen, this.planMax ?? Infinity);
  }

  setStayDurationMs(durationMs: number | null): void {
    this.stayDurationMs = durationMs;
    if (!this.disposed) {
      this.stepReleases();
    }
  }

  invalidateQrRect(): void {
    this.qrRectDirty = true;
    this.qrRectAgeSeconds = 0;
    if (!this.disposed) {
      this.updateNameTags(0);
      if (!this.contextLost) {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }

  setClock(ms: number): void {
    if (!Number.isFinite(ms)) {
      return;
    }
    this.clockOffsetMs = ms - Date.now();
    if (!this.disposed) {
      this.stepReleases();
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
        .set(entry.renderX, entry.renderY, entry.renderZ)
        .project(this.camera);

      const distance = Math.max(0.1, this.camera.position.z - entry.renderZ);
      const visibleHeight = 2 * distance * tanHalfFov;
      const pxPerUnit = viewHeight / visibleHeight;

      const worldWidth = entry.width * entry.renderScale;
      const worldHeight = entry.height * entry.renderScale;

      const base: DisplayFishPosition = {
        id: entry.id,
        x: entry.renderX,
        y: entry.renderY,
        z: entry.renderZ,
        turn: entry.renderTurn,
        width: worldWidth,
        height: worldHeight,
        heading: entry.tankAnimal.pose.heading,
        screenX: (projected.x * 0.5 + 0.5) * viewWidth,
        screenY: (-projected.y * 0.5 + 0.5) * viewHeight,
        screenWidth: worldWidth * pxPerUnit,
        screenHeight: worldHeight * pxPerUnit,
        phase: entry.phase,
        motion: entry.motionKind,
        tilt: entry.renderTilt,
      };

      if (entry.name !== null && entry.tagPlacement !== null) {
        return {
          ...base,
          name: entry.name,
          nameTag: {
            x: entry.tagPlacement.screenX,
            y: entry.tagPlacement.screenY,
            width: entry.tagPlacement.width,
            height: entry.tagPlacement.height,
            letterHeight: entry.tagPlacement.letterHeight,
            opacity: entry.tagPlacement.opacity,
            visible: entry.tagPlacement.visible,
            side: entry.tagPlacement.side,
          },
        };
      }

      return base;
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
    if (this.contextLost) {
      return;
    }
    const allEntries = [...this.fishEntries, ...this.leavingEntries];
    for (const entry of allEntries) {
      const prevGeometry = entry.geometry;
      const prevMaterial = entry.material;
      const prevOpacity = prevMaterial.opacity;
      const prevDepthTest = prevMaterial.depthTest;
      const { geometry, material, isPuffyMaterial } = this.buildFishRenderables(
        nextLook,
        entry.alphaGrid,
        entry.width,
        entry.height,
        entry.swimAxis,
        entry.texture,
        entry.waveUniforms,
      );
      entry.geometry = geometry;
      entry.material = material;
      entry.isPuffyMaterial = isPuffyMaterial;
      entry.isPuffyFading = false;
      entry.mesh.geometry = geometry;
      entry.mesh.material = material;
      material.depthTest = prevDepthTest;
      this.applyMaterialOpacity(entry, prevOpacity);
      prevGeometry.dispose();
      prevMaterial.dispose();
    }

    this.updateNameTags(0);
    this.updateRenderOrder();
    this.renderer.render(this.scene, this.camera);
  }

  toggleLook(): DisplayLook {
    const nextLook: DisplayLook =
      this.currentLook === "puffy" ? "flat" : "puffy";
    this.setLook(nextLook);
    return this.currentLook;
  }

  capture(): Promise<Blob | null> {
    if (this.disposed || this.contextLost) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        // Start the snapshot before the browser discards the drawing buffer.
        this.renderer.render(this.scene, this.camera);
        if (this.renderer.getContext().isContextLost()) {
          resolve(null);
          return;
        }
        this.renderer.domElement.toBlob(resolve, "image/png");
      } catch {
        resolve(null);
      }
    });
  }

  rendererInfo(): DisplayRendererInfo {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  sceneryInfo(): DisplaySceneryInfo {
    return {
      ...this.waterScenery.getInfo(),
      backdropId: this.backdrop.id,
      imageLoaded: !!this.picture && !this.pendingImage,
      imageLoading: !!this.pendingImage,
    };
  }

  frameStats(): DisplayFrameStats {
    const samples = Math.min(this.frameSampleCount, FRAME_TIME_WINDOW);
    let total = 0;
    for (let i = 0; i < samples; i += 1) {
      total += this.frameSamples[i];
    }
    return {
      averageMs: samples > 0 ? total / samples : 0,
      lastMs: this.lastFrameDurationMs,
      samples: this.frameSampleCount,
    };
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  getTestHook(): DisplayTestHook {
    return {
      addDrawing: (drawing: Drawing, options?: AddDrawingOptions) =>
        this.addDrawing(drawing, options),
      clear: () => this.clear(),
      setClock: (ms: number) => this.setClock(ms),
      count: () => this.count(),
      ids: () => this.ids(),
      positions: () => this.positions(),
      look: () => this.look(),
      rendererInfo: () => this.rendererInfo(),
      sceneryInfo: () => this.sceneryInfo(),
      frameStats: () => this.frameStats(),
      isDisposed: () => this.isDisposed(),
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.contextLostTimer !== null) {
      window.clearTimeout(this.contextLostTimer);
      this.contextLostTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("resize", this.handleResize);
    document.removeEventListener(
      "visibilitychange",
      this.handleVisibilityChange,
    );
    this.renderer.domElement.removeEventListener(
      "webglcontextlost",
      this.handleContextLost,
    );
    this.renderer.domElement.removeEventListener(
      "webglcontextrestored",
      this.handleContextRestored,
    );
    this.reducedMotionQuery?.removeEventListener(
      "change",
      this.handleReducedMotionChange,
    );
    this.statsOverlay?.dispose();
    this.frameWindow.clear();
    this.clear();
    this.nameTagPool.disposeAll();
    this.waterScenery.dispose();
    this.cancelImage();
    this.picture = null;
    this.scene.background = null;
    this.backgroundTexture?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resolveEntryMotion(templateMotion?: string): MotionKind {
    return resolveMotionKind(
      {
        queryMotion: this.queryMotion,
        templateMotion,
        themeMotion: this.themeMotion,
      },
      (message) => {
        if (!this.warnedMotions.has(message)) {
          this.warnedMotions.add(message);
          console.warn(message);
        }
      },
    );
  }

  private buildFishRenderables(
    look: DisplayLook,
    alphaGrid: AlphaGrid,
    width: number,
    height: number,
    swimAxis: "x" | "y",
    texture: THREE.Texture,
    waveUniforms: BodyWaveUniforms,
  ): {
    geometry: THREE.BufferGeometry;
    material: THREE.MeshBasicMaterial;
    isPuffyMaterial: boolean;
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
      return { geometry, material, isPuffyMaterial: !isFlatFallback };
    }

    const widthSegments = swimAxis === "y" ? 1 : PLANE_WIDTH_SEGMENTS;
    const heightSegments = swimAxis === "y" ? PLANE_WIDTH_SEGMENTS : 1;
    const geometry = new THREE.PlaneGeometry(
      width,
      height,
      widthSegments,
      heightSegments,
    );
    const material = createBodyWaveMaterial(texture, waveUniforms);
    return { geometry, material, isPuffyMaterial: false };
  }

  private applyMaterialOpacity(entry: FishEntry, opacity: number): void {
    const clamped = Math.max(0, Math.min(1, opacity));
    entry.material.opacity = clamped;

    if (entry.isPuffyMaterial) {
      const shouldFade = clamped > 0.001 && clamped < 0.999;
      if (shouldFade !== entry.isPuffyFading) {
        entry.isPuffyFading = shouldFade;
        if (shouldFade) {
          entry.material.transparent = true;
          entry.material.alphaTest = 0;
          entry.material.depthWrite = false;
        } else {
          entry.material.transparent = false;
          entry.material.alphaTest = 0.5;
          entry.material.depthWrite = true;
        }
        entry.material.needsUpdate = true;
      }
    }
  }

  private getQrRect(): ScreenRect | null {
    if (!this.qrRectDirty) {
      return this.cachedQrRect;
    }
    this.qrRectDirty = false;
    this.qrRectAgeSeconds = 0;

    if (document.documentElement.classList.contains("qr-hidden")) {
      this.cachedQrRect = null;
      return null;
    }

    const el = document.querySelector<HTMLElement>(".qr-card");
    if (
      !el ||
      el.hidden ||
      el.inert ||
      el.classList.contains("is-hidden") ||
      el.getAttribute("aria-hidden") === "true"
    ) {
      this.cachedQrRect = null;
      return null;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.cachedQrRect = null;
      return null;
    }

    this.cachedQrRect = {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
    };
    return this.cachedQrRect;
  }

  private easeShowPlacement(
    current: Readonly<ShowPlacement>,
    target: Readonly<ShowPlacement>,
    dt: number,
  ): ShowPlacement {
    if (dt <= 0) {
      return target;
    }
    const factor = 1 - Math.exp(-dt / 0.14);
    const blend = (a: number, b: number): number => {
      const next = a + (b - a) * factor;
      return Math.abs(next - b) < 1e-4 ? b : next;
    };
    return {
      x: blend(current.x, target.x),
      y: blend(current.y, target.y),
      z: blend(current.z, target.z),
      surfaceY: blend(current.surfaceY, target.surfaceY),
      screenX: blend(current.screenX, target.screenX),
      screenY: blend(current.screenY, target.screenY),
      screenWidth: blend(current.screenWidth, target.screenWidth),
      screenHeight: blend(current.screenHeight, target.screenHeight),
    };
  }

  private computeEntryShowPlacement(
    entry: FishEntry,
    qrRect: Readonly<ScreenRect> | null,
  ): ShowPlacement {
    return computeShowPlacement({
      viewportWidth: Math.max(1, window.innerWidth),
      viewportHeight: Math.max(1, window.innerHeight),
      cameraZ: this.camera.position.z,
      cameraFovDeg: this.camera.fov,
      fishWidth: entry.width * this.crowd * entry.fitScale,
      fishHeight: entry.height * this.crowd * entry.fitScale,
      showScale: SHOW_SCALE,
      preferredZ: SHOW_PREFERRED_Z,
      minZ: isGiantBaseSize(entry.baseSize) ? MIN_DEPTH_Z : SHOW_MIN_Z,
      qrRect,
      marginPx: QR_CLEARANCE_MARGIN_PX,
    });
  }

  private computeLeaveTargetX(
    z: number,
    width: number,
    scale: number,
    exitDirection: 1 | -1,
  ): number {
    const distance = Math.max(0.1, this.camera.position.z - z);
    const halfVisibleHeight =
      distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfVisibleWidth = halfVisibleHeight * this.camera.aspect;
    const offscreenMargin = width * scale * 0.75 + 0.6;
    return exitDirection * (halfVisibleWidth + offscreenMargin);
  }

  private applyActiveStagePose(
    entry: FishEntry,
    item: Readonly<StageItem>,
    qrRect: Readonly<ScreenRect> | null,
    dt: number,
  ): void {
    const motionPose = entry.tankAnimal.pose;
    const swimRotY = poseRotationY(motionPose, entry.facing);
    const swimPose: StagePoseSnapshot = {
      x: motionPose.x,
      y: motionPose.y,
      z: motionPose.z,
      scale: 1,
      rotationY: swimRotY,
    };

    const needsShow = item.phase === "arriving" || item.phase === "showing";
    let showTarget: ShowPlacement;
    if (needsShow) {
      const desiredShowTarget = this.computeEntryShowPlacement(entry, qrRect);
      showTarget =
        entry.showTarget === null || dt <= 0
          ? desiredShowTarget
          : this.easeShowPlacement(entry.showTarget, desiredShowTarget, dt);
      entry.showTarget = showTarget;
    } else {
      entry.showTarget = null;
      showTarget = {
        x: 0,
        y: 0,
        z: SHOW_PREFERRED_Z,
        surfaceY: 4,
        screenX: 0,
        screenY: 0,
        screenWidth: 0,
        screenHeight: 0,
      };
    }

    const isFloorAnimal = getMotionModule(entry.motionKind).staysOnFloor;
    const pose = evaluateStagePose({
      item,
      swimPose,
      showTarget,
      fishHeight: entry.height * this.crowd * entry.fitScale,
      joinFrom: entry.joinFrom,
      leaveStart: null,
      leaveTargetX: 0,
      exitRotationY: swimRotY,
      isFloorAnimal,
    });

    const isJoining =
      item.phase === "swimming" &&
      entry.joinFrom !== null &&
      item.joinDuration > 0 &&
      item.joinElapsed < item.joinDuration;

    if (
      item.phase === "swimming" &&
      entry.joinFrom !== null &&
      item.joinElapsed >= item.joinDuration
    ) {
      entry.joinFrom = null;
    }

    let activeTilt = 0;
    let activeSquashX = 1;
    let activeSquashY = 1;
    if (item.phase === "swimming") {
      if (isJoining) {
        const joinEase = smoothstep(item.joinElapsed / item.joinDuration);
        activeTilt = this.reducedMotion ? 0 : motionPose.tilt * joinEase;
        activeSquashX = 1 + (motionPose.squash.x - 1) * joinEase;
        activeSquashY = 1 + (motionPose.squash.y - 1) * joinEase;
      } else {
        activeTilt = this.reducedMotion ? 0 : motionPose.tilt;
        activeSquashX = motionPose.squash.x;
        activeSquashY = motionPose.squash.y;
      }
    }

    const totalScale = this.crowd * entry.fitScale * pose.scaleMultiplier;
    const bottomAnchorOffsetY =
      item.phase === "swimming" && motionPose.anchorBottom
        ? 0.5 * entry.height * totalScale * (1 - activeSquashY)
        : 0;
    const meshY = pose.y - bottomAnchorOffsetY;

    entry.phase = item.phase;
    entry.renderX = pose.x;
    entry.renderY = meshY;
    entry.renderZ = pose.z;
    entry.renderStageScale = pose.scaleMultiplier;
    entry.renderScale = totalScale;
    entry.renderSquashY = activeSquashY;
    entry.renderRotationY = entry.facing === "front" ? 0 : pose.rotationY;
    entry.renderTilt = activeTilt;
    entry.renderTurn =
      entry.facing === "front"
        ? 1
        : item.phase === "swimming" && entry.joinFrom === null
          ? motionPose.turn
          : turnFromRotationY(
              entry.renderRotationY,
              entry.noseDir,
              entry.facing,
            );

    entry.mesh.position.set(pose.x, meshY, pose.z);
    entry.mesh.rotation.y = entry.renderRotationY;
    entry.mesh.rotation.z = activeTilt;
    entry.mesh.scale.set(
      totalScale * activeSquashX,
      totalScale * activeSquashY,
      totalScale,
    );
    entry.mesh.visible = pose.visible;
    entry.stageVisible = pose.visible;
    entry.stageOpacity = pose.opacity;
    entry.material.depthTest = !(
      item.phase === "showing" && pose.z < MAX_DEPTH_Z + 0.01
    );
    this.applyMaterialOpacity(entry, pose.opacity);
  }

  private applyLeavingStagePose(
    entry: FishEntry,
    item: Readonly<StageItem>,
  ): void {
    const motionPose = entry.tankAnimal.pose;
    const swimRotY = poseRotationY(motionPose, entry.facing);
    const swimPose: StagePoseSnapshot = {
      x: motionPose.x,
      y: motionPose.y,
      z: motionPose.z,
      scale: 1,
      rotationY: swimRotY,
    };

    const isFloorAnimal = getMotionModule(entry.motionKind).staysOnFloor;
    const pose = evaluateStagePose({
      item,
      swimPose,
      showTarget: {
        x: 0,
        y: 0,
        z: SHOW_PREFERRED_Z,
        surfaceY: 4,
        screenX: 0,
        screenY: 0,
        screenWidth: 0,
        screenHeight: 0,
      },
      fishHeight: entry.height * this.crowd * entry.fitScale,
      joinFrom: null,
      leaveStart: entry.leaveStart,
      leaveTargetX: entry.leaveTargetX,
      exitRotationY: exitRotationY(
        item.exitDirection,
        entry.noseDir,
        entry.facing,
        entry.motionKind,
      ),
      isFloorAnimal,
    });

    const totalScale = this.crowd * entry.fitScale * pose.scaleMultiplier;
    entry.phase = "leaving";
    entry.renderX = pose.x;
    entry.renderY = pose.y;
    entry.renderZ = pose.z;
    entry.renderStageScale = pose.scaleMultiplier;
    entry.renderScale = totalScale;
    entry.renderSquashY = 1;
    entry.renderRotationY = entry.facing === "front" ? 0 : pose.rotationY;
    entry.renderTilt = 0;
    entry.renderTurn = turnFromRotationY(
      entry.renderRotationY,
      entry.noseDir,
      entry.facing,
    );

    entry.mesh.position.set(pose.x, pose.y, pose.z);
    entry.mesh.rotation.y = entry.renderRotationY;
    entry.mesh.rotation.z = 0;
    entry.mesh.scale.setScalar(totalScale);
    entry.mesh.visible = pose.visible;
    entry.stageVisible = pose.visible;
    entry.stageOpacity = pose.opacity;
    entry.material.depthTest = true;
    this.applyMaterialOpacity(entry, pose.opacity);
  }

  private spawnSplash(origin: Readonly<SplashOrigin>): void {
    if (this.reducedMotion || this.disposed) {
      return;
    }

    const spec = createSplashSpec(origin);
    const group = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.76, 1.0, 64);
    const dropGeo = new THREE.CircleGeometry(1.0, 14);
    const bubbleGeo = new THREE.RingGeometry(0.55, 1.0, 64);

    const ringMeshes: THREE.Mesh<
      THREE.RingGeometry,
      THREE.MeshBasicMaterial
    >[] = spec.rings.map(() => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe0f7ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = Math.PI * 0.36;
      mesh.renderOrder = SPLASH_RENDER_ORDER;
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    });

    const dropMeshes: THREE.Mesh<
      THREE.CircleGeometry,
      THREE.MeshBasicMaterial
    >[] = spec.drops.map(() => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf0f9ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(dropGeo, mat);
      mesh.renderOrder = SPLASH_RENDER_ORDER;
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    });

    const bubbleMeshes: THREE.Mesh<
      THREE.RingGeometry,
      THREE.MeshBasicMaterial
    >[] = spec.bubbles.map(() => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(bubbleGeo, mat);
      mesh.renderOrder = SPLASH_RENDER_ORDER;
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    });

    const instance: SplashInstance = {
      spec,
      age: 0,
      group,
      ringGeo,
      dropGeo,
      bubbleGeo,
      ringMeshes,
      dropMeshes,
      bubbleMeshes,
    };

    this.scene.add(group);
    this.splashes.push(instance);
    this.syncSplashMeshes(instance);
  }

  private syncSplashMeshes(instance: SplashInstance): boolean {
    const evaluated = evaluateSplash(instance.spec, instance.age);
    if (evaluated.done) {
      return true;
    }

    for (let i = 0; i < evaluated.rings.length; i += 1) {
      const ring = evaluated.rings[i];
      const mesh = instance.ringMeshes[i];
      mesh.visible = ring.visible;
      if (ring.visible) {
        mesh.position.set(ring.x, ring.y, ring.z);
        mesh.scale.setScalar(ring.radius);
        mesh.material.opacity = ring.opacity;
      }
    }

    for (let i = 0; i < evaluated.drops.length; i += 1) {
      const drop = evaluated.drops[i];
      const mesh = instance.dropMeshes[i];
      mesh.visible = drop.visible;
      if (drop.visible) {
        mesh.position.set(drop.x, drop.y, drop.z);
        mesh.scale.setScalar(drop.radius);
        mesh.material.opacity = drop.opacity;
      }
    }

    for (let i = 0; i < evaluated.bubbles.length; i += 1) {
      const bubble = evaluated.bubbles[i];
      const mesh = instance.bubbleMeshes[i];
      mesh.visible = bubble.visible;
      if (bubble.visible) {
        mesh.position.set(bubble.x, bubble.y, bubble.z);
        mesh.scale.setScalar(bubble.radius);
        mesh.material.opacity = bubble.opacity;
      }
    }

    return false;
  }

  private updateSplashes(dt: number): void {
    for (let i = this.splashes.length - 1; i >= 0; i -= 1) {
      const instance = this.splashes[i];
      instance.age = stepSplashAge(instance.age, dt);
      const done = this.syncSplashMeshes(instance);
      if (done) {
        this.splashes.splice(i, 1);
        this.disposeSplash(instance);
      }
    }
  }

  private disposeSplash(instance: SplashInstance): void {
    this.scene.remove(instance.group);
    instance.ringGeo.dispose();
    instance.dropGeo.dispose();
    instance.bubbleGeo.dispose();
    for (const mesh of instance.ringMeshes) {
      mesh.material.dispose();
    }
    for (const mesh of instance.dropMeshes) {
      mesh.material.dispose();
    }
    for (const mesh of instance.bubbleMeshes) {
      mesh.material.dispose();
    }
  }

  private clearSplashes(): void {
    const all = this.splashes.splice(0, this.splashes.length);
    for (const instance of all) {
      this.disposeSplash(instance);
    }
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

  private nowMs(): number {
    return Date.now() + this.clockOffsetMs;
  }

  private startEntryLeaving(entry: FishEntry): void {
    const bounds = this.getBoundsAtDepth(
      entry.renderZ,
      entry.width * this.crowd * entry.fitScale,
      entry.height * this.crowd * entry.fitScale,
    );
    const exitDir = nearestExitDirection(
      entry.renderX,
      bounds.minX,
      bounds.maxX,
    );
    const leaveResult = startLeaving(
      this.stagecraft,
      entry.instanceId,
      exitDir,
    );
    this.stagecraft = leaveResult.state;

    if (leaveResult.removedImmediately || !leaveResult.item) {
      this.disposeFishEntry(entry);
    } else {
      entry.phase = "leaving";
      entry.exitDirection = exitDir;
      entry.leaveStart = {
        x: entry.renderX,
        y: entry.renderY,
        z: entry.renderZ,
        scale: entry.renderStageScale,
        rotationY: entry.renderRotationY,
      };
      entry.leaveTargetX = this.computeLeaveTargetX(
        entry.renderZ,
        entry.width * entry.fitScale,
        this.crowd,
        exitDir,
      );
      this.leavingEntries.push(entry);
      this.leavingByInstanceId.set(entry.instanceId, entry);
    }
  }

  private removeActiveEntryAndLeave(id: string): boolean {
    const entry = this.fishById.get(id);
    if (!entry) {
      return false;
    }
    const idx = this.fishEntries.indexOf(entry);
    if (idx !== -1) {
      this.fishEntries.splice(idx, 1);
    }
    this.fishById.delete(entry.id);
    this.activeByInstanceId.delete(entry.instanceId);
    this.startEntryLeaving(entry);
    return true;
  }

  private stepReleases(): void {
    if (this.disposed) {
      return;
    }
    const nowMs = this.nowMs();
    const timed = stepRelease(this.releaseState, {
      nowMs,
      stayDurationMs: this.stayDurationMs,
    });
    const step =
      timed.releaseId !== null
        ? timed
        : stepPlanOverflow(timed.state, nowMs, this.maxOnScreen, this.planMax);
    this.releaseState = step.state;
    if (
      step.releaseId !== null &&
      this.removeActiveEntryAndLeave(step.releaseId)
    ) {
      this.updateNameTags(0);
      this.updateRenderOrder();
      this.updateStatsOverlay(performance.now(), true);
      this.onCountChange?.();
      if (timed.releaseId !== null) this.onAnimalReleased?.([timed.releaseId]);
    }
  }

  private evictExcessFish(): void {
    const overflow = evictOverflowAnimals(this.releaseState, this.maxOnScreen);
    this.releaseState = overflow.state;
    if (overflow.evictedIds.length === 0) {
      return;
    }

    const releasedIds: string[] = [];
    for (const id of overflow.evictedIds) {
      if (this.removeActiveEntryAndLeave(id)) {
        releasedIds.push(id);
      }
    }

    if (releasedIds.length > 0) {
      this.onAnimalReleased?.(releasedIds);
    }
  }

  private disposeFishEntry(entry: FishEntry): void {
    if (this.fishById.get(entry.id) === entry) {
      this.fishById.delete(entry.id);
    }
    this.activeByInstanceId.delete(entry.instanceId);
    this.leavingByInstanceId.delete(entry.instanceId);
    if (entry.tagMesh) {
      this.scene.remove(entry.tagMesh);
      entry.tagMesh = null;
    }
    if (entry.tagMaterial) {
      entry.tagMaterial.dispose();
      entry.tagMaterial = null;
    }
    if (entry.name !== null && !entry.tagReleased) {
      entry.tagReleased = true;
      this.nameTagPool.release(entry.name);
    }
    entry.tagAsset = null;
    entry.tagPlacement = null;
    if (!entry.gpuDisposed) {
      this.scene.remove(entry.mesh);
      entry.geometry.dispose();
      entry.material.dispose();
      entry.texture.dispose();
      entry.gpuDisposed = true;
    }
    entry.savedVisualState = null;
  }

  private updateNameTags(dt: number): void {
    const namedEntries: FishEntry[] = [];
    const inputs: NameTagInput[] = [];

    const collect = (list: readonly FishEntry[]): void => {
      for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (entry.name === null || entry.tagAsset === null) {
          continue;
        }
        namedEntries.push(entry);
        inputs.push({
          id: String(entry.instanceId),
          name: entry.name,
          x: entry.renderX,
          y: entry.renderY,
          z: entry.renderZ,
          width: entry.width * entry.fitScale,
          height: entry.height * entry.fitScale * entry.renderSquashY,
          crowdScale: this.crowd,
          stageScale: entry.renderStageScale,
          phase: entry.phase,
          shapeBounds: entry.shapeBounds,
          widthToLetterRatio: entry.tagAsset.widthToLetterRatio,
          stageVisible: entry.stageVisible,
          stageOpacity: entry.stageOpacity,
        });
      }
    };

    collect(this.fishEntries);
    collect(this.leavingEntries);

    if (inputs.length === 0) {
      if (this.nameTagState.entries.size > 0) {
        this.nameTagState = createNameTagState();
      }
      return;
    }

    const env: NameTagEnvironment = {
      viewportWidth: Math.max(1, window.innerWidth),
      viewportHeight: Math.max(1, window.innerHeight),
      cameraZ: this.camera.position.z,
      cameraFovDeg: this.camera.fov,
      minDepthZ: MIN_DEPTH_Z,
      maxDepthZ: MAX_DEPTH_Z,
      qrRect: this.getQrRect(),
      reducedMotion: this.reducedMotion,
    };

    const result = stepNameTags(this.nameTagState, inputs, dt, env);
    this.nameTagState = result.state;

    for (let i = 0; i < namedEntries.length; i += 1) {
      const entry = namedEntries[i];
      const placement = result.placements.get(String(entry.instanceId)) ?? null;
      entry.tagPlacement = placement;

      if (!entry.tagMesh || !entry.tagMaterial || !entry.tagAsset) {
        continue;
      }
      if (!placement || !placement.visible) {
        entry.tagMesh.visible = false;
        continue;
      }

      const quadHeightPx =
        placement.letterHeight * entry.tagAsset.quadHeightToLetterRatio;
      const quadWidthPx = quadHeightPx * entry.tagAsset.quadAspect;
      const worldQuadWidth = quadWidthPx / placement.pxPerUnit;
      const worldQuadHeight = quadHeightPx / placement.pxPerUnit;

      entry.tagMesh.position.set(
        placement.worldX,
        placement.worldY,
        placement.worldZ,
      );
      entry.tagMesh.rotation.set(0, 0, 0);
      entry.tagMesh.scale.set(worldQuadWidth, worldQuadHeight, 1);
      entry.tagMesh.visible = true;
      entry.tagMaterial.opacity = placement.opacity;
      entry.tagMaterial.depthTest = entry.material.depthTest;
    }
  }

  private updateRenderOrder(): void {
    const regular: FishEntry[] = [];
    const arriving: FishEntry[] = [];
    const showing: FishEntry[] = [];

    for (const entry of this.fishEntries) {
      if (entry.phase === "showing") {
        showing.push(entry);
      } else if (entry.phase === "arriving") {
        arriving.push(entry);
      } else {
        regular.push(entry);
      }
    }
    for (const entry of this.leavingEntries) {
      regular.push(entry);
    }

    regular.sort((a, b) => a.renderZ - b.renderZ);
    for (let i = 0; i < regular.length; i += 1) {
      const baseOrder = i * 2;
      regular[i].mesh.renderOrder = baseOrder;
      const tagMesh = regular[i].tagMesh;
      if (tagMesh) {
        tagMesh.renderOrder = baseOrder + 1;
      }
    }
    for (let i = 0; i < arriving.length; i += 1) {
      const baseOrder = ARRIVING_RENDER_ORDER + i * 2;
      arriving[i].mesh.renderOrder = baseOrder;
      const tagMesh = arriving[i].tagMesh;
      if (tagMesh) {
        tagMesh.renderOrder = baseOrder + 1;
      }
    }
    for (let i = 0; i < showing.length; i += 1) {
      const baseOrder = SHOWING_RENDER_ORDER + i * 2;
      showing[i].mesh.renderOrder = baseOrder;
      const tagMesh = showing[i].tagMesh;
      if (tagMesh) {
        tagMesh.renderOrder = baseOrder + 1;
      }
    }
  }

  private getWaterViewport(): WaterViewport {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    return {
      width,
      height,
      aspect: width / height,
      cameraZ: this.camera.position.z,
      cameraFovDeg: this.camera.fov,
      crop:
        this.picture && !this.pendingImage && this.backgroundTexture
          ? {
              x: this.backgroundTexture.offset.x,
              y: this.backgroundTexture.offset.y,
              width: this.backgroundTexture.repeat.x,
              height: this.backgroundTexture.repeat.y,
            }
          : undefined,
    };
  }

  private getTankEnvironment(
    qrRect: Readonly<ScreenRect> | null,
  ): TankEnvironment {
    return {
      viewportWidth: Math.max(1, window.innerWidth),
      viewportHeight: Math.max(1, window.innerHeight),
      cameraZ: this.camera.position.z,
      cameraFovDeg: this.camera.fov,
      minDepthZ: MIN_DEPTH_Z,
      maxDepthZ: MAX_DEPTH_Z,
      viewportMargin: VIEWPORT_MARGIN,
      floorFraction:
        this.backdrop.image || this.waterScenery.hasFloor()
          ? FLOOR_MAX_HEIGHT_FRACTION
          : 0,
      qrRect,
      reducedMotion: this.reducedMotion,
    };
  }

  private getBoundsAtDepth(
    z: number,
    width: number,
    height: number,
  ): SwimBounds {
    return getTankBoundsAtDepth(
      this.getTankEnvironment(null),
      z,
      width,
      height,
    );
  }

  private readonly handleReducedMotionChange = (
    event: MediaQueryListEvent,
  ): void => {
    this.reducedMotion = event.matches;
    this.waterScenery.setReducedMotion(this.reducedMotion);
    this.stagecraft = setStagecraftReducedMotion(
      this.stagecraft,
      this.reducedMotion,
    );
    if (this.reducedMotion) {
      this.clearSplashes();
    }
    for (const entry of this.fishEntries) {
      entry.waveUniforms.uBend.value = this.reducedMotion
        ? entry.motionKind === "sway"
          ? entry.bend * 0.25
          : 0
        : entry.bend;
      if (this.reducedMotion) {
        entry.joinFrom = null;
      }
    }
    for (const entry of this.leavingEntries) {
      entry.waveUniforms.uBend.value = this.reducedMotion ? 0 : entry.bend;
    }
  };

  private getTargetPixelRatio(): number {
    const settings = getQualitySettings(this.qualityState);
    return Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio);
  }

  private applyQualitySettings(forceResize: boolean): void {
    const settings = getQualitySettings(this.qualityState);
    this.waterScenery.setQuality({
      bubbleScale: settings.bubbleScale,
      raysAndShimmer: settings.raysAndShimmer,
    });

    const targetDpr = this.getTargetPixelRatio();
    if (
      forceResize ||
      Math.abs(this.renderer.getPixelRatio() - targetDpr) > 1e-6
    ) {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      this.renderer.setPixelRatio(targetDpr);
      this.renderer.setSize(width, height);
    }
  }

  private updateStatsOverlay(nowMs: number, force: boolean): void {
    if (!this.statsOverlay || this.disposed) {
      return;
    }
    const summary = this.frameWindow.summarize(nowMs);
    this.statsOverlay.update(
      {
        fps: summary.fps,
        slowestFrameMs: summary.slowestFrameMs,
        animals: this.fishEntries.length,
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      },
      nowMs,
      force,
    );
  }

  private releaseLostContextResources(): void {
    // Release GPU objects while the WebGL context is lost (`gl.isContextLost() === true`).
    // Per the WebGL spec, `gl.delete*` calls on a lost context are silent no-ops, whereas
    // disposing pre-loss resources after `webglcontextrestored` triggers Three.js's old
    // dispose listeners against the restored context and logs INVALID_OPERATION on WebKit.
    this.clearSplashes();

    this.cancelImage();
    this.picture = null;
    this.scene.background = null;
    if (this.backgroundTexture) {
      this.backgroundTexture.dispose();
      this.backgroundTexture = null;
    }

    this.waterScenery.dispose();

    const allEntries = [...this.fishEntries, ...this.leavingEntries];
    for (const entry of allEntries) {
      if (entry.tagMesh) {
        this.scene.remove(entry.tagMesh);
        entry.tagMesh = null;
      }
      if (entry.tagMaterial) {
        entry.tagMaterial.dispose();
        entry.tagMaterial = null;
      }
      if (entry.gpuDisposed) {
        continue;
      }
      entry.savedVisualState = {
        visible: entry.mesh.visible,
        opacity: entry.material.opacity,
        depthTest: entry.material.depthTest,
        position: entry.mesh.position.clone(),
        rotation: entry.mesh.rotation.clone(),
        scale: entry.mesh.scale.clone(),
      };
      this.scene.remove(entry.mesh);
      entry.geometry.dispose();
      entry.material.dispose();
      entry.texture.dispose();
      entry.gpuDisposed = true;
    }

    this.nameTagPool.releaseGpu();
  }

  private rebuildAfterContextRestore(): void {
    this.waterScenery = this.buildBackdrop();

    const allEntries = [...this.fishEntries, ...this.leavingEntries];
    for (const entry of allEntries) {
      if (!entry.gpuDisposed) {
        // Added while context was lost (never uploaded to WebGL, already in scene).
        const wantPuffy = this.currentLook === "puffy";
        const currentlyFlat =
          !entry.isPuffyMaterial &&
          entry.geometry instanceof THREE.PlaneGeometry;
        if (wantPuffy === currentlyFlat) {
          const prevVisible = entry.mesh.visible;
          const prevOpacity = entry.material.opacity;
          const prevDepthTest = entry.material.depthTest;
          const prevPos = entry.mesh.position.clone();
          const prevRot = entry.mesh.rotation.clone();
          const prevScale = entry.mesh.scale.clone();

          this.scene.remove(entry.mesh);
          entry.geometry.dispose();
          entry.material.dispose();

          const { geometry, material, isPuffyMaterial } =
            this.buildFishRenderables(
              this.currentLook,
              entry.alphaGrid,
              entry.width,
              entry.height,
              entry.swimAxis,
              entry.texture,
              entry.waveUniforms,
            );
          const mesh = new THREE.Mesh(geometry, material);
          mesh.rotation.order = "ZYX";
          mesh.position.copy(prevPos);
          mesh.rotation.copy(prevRot);
          mesh.scale.copy(prevScale);
          mesh.visible = prevVisible;

          entry.geometry = geometry;
          entry.material = material;
          entry.isPuffyMaterial = isPuffyMaterial;
          entry.isPuffyFading = false;
          entry.mesh = mesh;
          material.depthTest = prevDepthTest;
          this.applyMaterialOpacity(entry, prevOpacity);
          this.scene.add(mesh);
        }
        continue;
      }

      const saved = entry.savedVisualState;
      const texture = createFishTexture(entry.textureSource);
      const { geometry, material, isPuffyMaterial } = this.buildFishRenderables(
        this.currentLook,
        entry.alphaGrid,
        entry.width,
        entry.height,
        entry.swimAxis,
        texture,
        entry.waveUniforms,
      );
      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.order = "ZYX";
      if (saved) {
        mesh.position.copy(saved.position);
        mesh.rotation.copy(saved.rotation);
        mesh.scale.copy(saved.scale);
        mesh.visible = saved.visible;
      }

      entry.texture = texture;
      entry.geometry = geometry;
      entry.material = material;
      entry.isPuffyMaterial = isPuffyMaterial;
      entry.isPuffyFading = false;
      entry.mesh = mesh;
      entry.gpuDisposed = false;
      entry.savedVisualState = null;

      if (saved) {
        material.depthTest = saved.depthTest;
        this.applyMaterialOpacity(entry, saved.opacity);
      }
      this.scene.add(mesh);
    }

    this.nameTagPool.rebuildGpu();
    const restoredTagGeo = this.nameTagPool.getGeometry();
    for (const entry of allEntries) {
      if (entry.name !== null && !entry.tagReleased && restoredTagGeo) {
        const asset = this.nameTagPool.getAsset(entry.name);
        if (asset && asset.texture) {
          entry.tagAsset = asset;
          if (!entry.tagMesh) {
            const tagMaterial = createNameTagMaterial(asset.texture);
            const tagMesh = new THREE.Mesh(restoredTagGeo, tagMaterial);
            tagMesh.visible = false;
            entry.tagMaterial = tagMaterial;
            entry.tagMesh = tagMesh;
            this.scene.add(tagMesh);
          } else if (entry.tagMaterial) {
            entry.tagMesh.geometry = restoredTagGeo;
            entry.tagMaterial.map = asset.texture;
            entry.tagMaterial.needsUpdate = true;
          }
        }
      }
    }

    this.applyQualitySettings(true);
    this.updateNameTags(0);
    this.updateRenderOrder();
    this.renderer.render(this.scene, this.camera);
    this.updateStatsOverlay(performance.now(), true);
  }

  private readonly handleVisibilityChange = (): void => {
    this.lastFrameTime = null;
    this.skipNextInterval = true;
  };

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.disposed) {
      return;
    }
    this.contextLost = true;
    this.lastFrameTime = null;
    this.skipNextInterval = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.releaseLostContextResources();
    if (this.contextLostTimer === null) {
      this.contextLostTimer = window.setTimeout(() => {
        this.contextLostTimer = null;
        if (this.disposed || !this.contextLost) {
          return;
        }
        attemptContextLostReload(getSafeSessionStorage(), Date.now(), () =>
          window.location.reload(),
        );
      }, CONTEXT_LOST_RELOAD_DELAY_MS);
    }
  };

  private readonly handleContextRestored = (): void => {
    if (this.contextLostTimer !== null) {
      window.clearTimeout(this.contextLostTimer);
      this.contextLostTimer = null;
    }
    if (this.disposed) {
      return;
    }
    this.contextLost = false;
    this.lastFrameTime = null;
    this.skipNextInterval = true;
    this.rebuildAfterContextRestore();
    if (this.rafId === null && !this.disposed) {
      this.rafId = window.requestAnimationFrame(this.tick);
    }
  };

  private readonly handleResize = (): void => {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);

    this.camera.aspect = width / height;
    this.cropBackground();
    this.camera.updateProjectionMatrix();
    this.qrRectDirty = true;
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(width, height);
    this.waterScenery.resize(this.getWaterViewport());
    const resizeEnv = this.getTankEnvironment(null);
    for (const entry of this.fishEntries) {
      entry.fitScale = computeAnimalFitScale(
        resizeEnv,
        entry.width,
        entry.height,
        entry.baseSize,
      );
    }
    for (const entry of this.leavingEntries) {
      entry.fitScale = computeAnimalFitScale(
        resizeEnv,
        entry.width,
        entry.height,
        entry.baseSize,
      );
    }
    this.updateNameTags(0);
    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
    }
  };

  private readonly tick = (now: number): void => {
    if (this.disposed || this.contextLost) {
      return;
    }

    const frameStart = performance.now();
    this.stepReleases();
    const rawIntervalMs =
      this.lastFrameTime === null ? 0 : now - this.lastFrameTime;
    const rawDt = rawIntervalMs / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DT_SECONDS);

    if (dt > 0) {
      this.qrRectAgeSeconds += dt;
      if (this.qrRectAgeSeconds >= 0.5) {
        this.qrRectDirty = true;
      }
      this.waterScenery.update(dt);
      this.crowd = easeCrowdScale(
        this.crowd,
        crowdScale(this.fishEntries.length),
        dt,
      );
      const stepDt = this.reducedMotion ? dt * REDUCED_MOTION_SPEED_SCALE : dt;

      const stageStep = stepStagecraft(this.stagecraft, dt);
      this.stagecraft = stageStep.state;

      for (const instanceId of stageStep.joinedInstanceIds) {
        const entry = this.activeByInstanceId.get(instanceId);
        if (entry) {
          entry.joinFrom = {
            x: entry.renderX,
            y: entry.renderY,
            z: entry.renderZ,
            scale: entry.renderStageScale,
            rotationY: entry.renderRotationY,
          };
        }
      }

      if (stageStep.removedInstanceIds.length > 0) {
        for (const instanceId of stageStep.removedInstanceIds) {
          const leaving = this.leavingByInstanceId.get(instanceId);
          if (leaving) {
            this.leavingByInstanceId.delete(instanceId);
            const idx = this.leavingEntries.indexOf(leaving);
            if (idx !== -1) {
              this.leavingEntries.splice(idx, 1);
            }
            this.disposeFishEntry(leaving);
          }
        }
      }

      const qrRect =
        this.stagecraft.active.length > 0 ? this.getQrRect() : null;
      const tankEnv = this.getTankEnvironment(qrRect);

      for (const entry of this.fishEntries) {
        entry.fitScale = computeAnimalFitScale(
          tankEnv,
          entry.width,
          entry.height,
          entry.baseSize,
        );
      }

      for (const instanceId of stageStep.splashInstanceIds) {
        const entry = this.activeByInstanceId.get(instanceId);
        if (entry) {
          const showTarget = this.computeEntryShowPlacement(entry, qrRect);
          this.spawnSplash({
            x: showTarget.x,
            surfaceY: showTarget.surfaceY,
            z: showTarget.z,
            scale: Math.max(
              0.8,
              Math.min(
                1.3,
                (entry.width * this.crowd * entry.fitScale) / FISH_BASE_SIZE,
              ),
            ),
          });
        }
      }

      const swimmingEntries: FishEntry[] = [];
      const swimmingStates: TankAnimalState[] = [];
      for (const item of this.stagecraft.active) {
        if (item.phase !== "swimming") {
          continue;
        }
        const entry = this.activeByInstanceId.get(item.instanceId);
        if (!entry) {
          continue;
        }
        swimmingEntries.push(entry);
        swimmingStates.push({
          ...entry.tankAnimal,
          width: entry.width * this.crowd * entry.fitScale,
          height: entry.height * this.crowd * entry.fitScale,
          baseSize: entry.baseSize,
          swimmer: entry.swimmer,
        });
      }

      if (swimmingStates.length > 0) {
        const steppedAnimals = stepTankAnimals(swimmingStates, dt, tankEnv);
        for (let i = 0; i < swimmingEntries.length; i += 1) {
          const entry = swimmingEntries[i];
          const steppedAnimal = steppedAnimals[i];
          entry.tankAnimal = steppedAnimal;
          entry.swimmer = steppedAnimal.swimmer;
        }
      }

      for (const item of this.stagecraft.active) {
        const entry = this.activeByInstanceId.get(item.instanceId);
        if (!entry) {
          continue;
        }

        if (item.phase === "swimming" && entry.motionKind !== "swim") {
          const motionWave = entry.tankAnimal.pose.bodyWave;
          entry.wavePhase = motionWave.phase;
          entry.waveUniforms.uWavePhase.value = entry.wavePhase;
          entry.waveUniforms.uBend.value = entry.bend * motionWave.amplitude;
          entry.waveUniforms.uAnchorBottom.value = motionWave.anchorBottom
            ? 1
            : 0;
        } else {
          const effectiveSpeed =
            item.phase === "swimming"
              ? entry.swimmer.speed *
                turnSpeedFactor(entry.swimmer.turnProgress)
              : 0.7;
          if (!this.reducedMotion) {
            entry.wavePhase = stepWavePhase(
              entry.wavePhase,
              effectiveSpeed,
              dt,
            );
          }
          entry.waveUniforms.uWavePhase.value = entry.wavePhase;
          entry.waveUniforms.uBend.value = this.reducedMotion ? 0 : entry.bend;
        }

        this.applyActiveStagePose(entry, item, qrRect, dt);
      }

      if (swimmingEntries.length > 0 && !this.reducedMotion) {
        const idx = this.bubbleAnimalCursor % swimmingEntries.length;
        this.bubbleAnimalCursor = (idx + 1) % swimmingEntries.length;
        const emitter = swimmingEntries[idx];
        if (emitter.swimmer.speed > 0) {
          const mouthX =
            emitter.renderX +
            (emitter.facing === "front"
              ? 0
              : emitter.tankAnimal.pose.heading *
                emitter.width *
                emitter.renderScale *
                0.42);
          const mouthY =
            emitter.renderY + emitter.height * emitter.renderScale * 0.08;
          this.waterScenery.maybeEmitAnimalBubble(
            mouthX,
            mouthY,
            emitter.renderZ - 0.08,
          );
        }
      }

      for (const item of this.stagecraft.leaving) {
        const entry = this.leavingByInstanceId.get(item.instanceId);
        if (!entry) {
          continue;
        }
        if (item.leaveMode === "fade") {
          if (entry.motionKind === "swim") {
            const bounds = this.getBoundsAtDepth(
              entry.swimmer.z,
              entry.width * this.crowd * entry.fitScale,
              entry.height * this.crowd * entry.fitScale,
            );
            const swimmerInput = { ...entry.swimmer, bobAmplitude: 0 };
            const stepped = stepTurningSwimmer(swimmerInput, stepDt, bounds);
            const restored = {
              ...stepped,
              bobAmplitude: entry.swimmer.bobAmplitude,
            };
            entry.swimmer = restored;
            entry.tankAnimal = {
              ...entry.tankAnimal,
              swimmer: restored,
              pose: {
                ...entry.tankAnimal.pose,
                x: restored.x,
                y: restored.y,
                z: restored.z,
                turn: restored.turn,
                heading: restored.heading,
              },
            };
          } else {
            const area = getTankMotionAreaAtDepth(
              this.getTankEnvironment(null),
              entry.tankAnimal.pose.z,
              entry.width * this.crowd * entry.fitScale,
              entry.height * this.crowd * entry.fitScale,
            );
            const nextMotion = stepMotionState(
              entry.tankAnimal.motionState,
              dt,
              area,
              { reducedMotion: true },
            );
            entry.tankAnimal = {
              ...entry.tankAnimal,
              motionState: nextMotion,
              pose: nextMotion.pose,
            };
          }
        }

        if (!this.reducedMotion) {
          entry.wavePhase = stepWavePhase(
            entry.wavePhase,
            entry.swimmer.speed * 1.8,
            dt,
          );
        }
        entry.waveUniforms.uWavePhase.value = entry.wavePhase;
        entry.waveUniforms.uBend.value = this.reducedMotion ? 0 : entry.bend;

        this.applyLeavingStagePose(entry, item);
      }

      this.updateSplashes(dt);
      this.updateNameTags(dt);
      this.updateRenderOrder();
    }

    this.renderer.render(this.scene, this.camera);
    const frameDuration = performance.now() - frameStart;
    this.lastFrameDurationMs = frameDuration;
    this.frameSamples[this.frameSampleIndex] = frameDuration;
    this.frameSampleIndex = (this.frameSampleIndex + 1) % FRAME_TIME_WINDOW;
    this.frameSampleCount += 1;

    if (document.hidden) {
      this.skipNextInterval = true;
    } else if (this.skipNextInterval) {
      this.skipNextInterval = false;
    } else if (
      rawIntervalMs > 0 &&
      rawIntervalMs <= MAX_TRACKED_FRAME_INTERVAL_MS
    ) {
      this.frameWindow.record(now, rawIntervalMs);
      const prevLevel = this.qualityState.level;
      this.screenRate = stepScreenRate(
        this.screenRate,
        prevLevel,
        rawIntervalMs,
        rawIntervalMs / 1000,
      );
      this.qualityState = this.screenRate.limitedByScreen
        ? createQualityState()
        : stepQuality(this.qualityState, rawIntervalMs, rawIntervalMs / 1000);
      if (this.qualityState.level !== prevLevel) {
        this.applyQualitySettings(false);
      }
    }

    this.updateStatsOverlay(now, false);

    this.rafId = window.requestAnimationFrame(this.tick);
  };
}

export function createDisplayScene(
  container: HTMLElement,
  theme: ThemeManifest,
  backdrop: Backdrop,
  options?: DisplaySceneOptions,
): DisplayScene | null {
  if (!isWebGL2Available()) {
    return null;
  }

  try {
    return new DisplayScene(container, theme, backdrop, options);
  } catch {
    return null;
  }
}
