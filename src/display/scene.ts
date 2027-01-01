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
  TemplateMeta,
  ThemeManifest,
} from "../shared/types";
import { backdropCrop, backdropUrl } from "./backdrop";
import { crowdScale, easeCrowdScale } from "./crowd";
import { resolveDisplayLook } from "./look";
import { readMotionQuery, resolveMotionKind, type MotionKind } from "./motions";
import { computeAlphaVerticalBounds } from "./nameTag";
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
import { createScreenRateState, stepScreenRate } from "./screenRate";
import { FrameWindow, isStatsEnabled, StatsOverlay } from "./stats";
import { scaleImageForTexture } from "./textureScale";
import {
  createStagecraft,
  enqueueArrival,
  nearestExitDirection,
  setStagecraftReducedMotion,
  startLeaving,
  stepStagecraft,
  triggerNewTank,
  type ArrivalKind,
  type ScreenRect,
  type StagecraftState,
} from "./stagecraft";
import type { SwimBounds, SwimHeading } from "./swimmer";
import {
  computeAnimalFitScale,
  createTankAnimal,
  getTankBoundsAtDepth,
  getTankMotionAreaAtDepth,
  stepTankAnimals,
  type TankAnimalState,
  type TankEnvironment,
} from "./tankMotion";
import {
  FLOOR_MAX_HEIGHT_FRACTION,
  WaterScenery,
  type WaterViewport,
} from "./water";
import {
  MAX_DT_SECONDS,
  MAX_TRACKED_FRAME_INTERVAL_MS,
  CAMERA_FOV,
  CAMERA_NEAR,
  CAMERA_FAR,
  CAMERA_Z,
  MIN_DEPTH_Z,
  MAX_DEPTH_Z,
  FOG_NEAR,
  FOG_FAR,
  VIEWPORT_MARGIN,
  MIN_SPEED,
  MAX_SPEED,
  MIN_BOB_AMPLITUDE,
  MAX_BOB_AMPLITUDE,
  MIN_BOB_FREQUENCY,
  MAX_BOB_FREQUENCY,
  REDUCED_MOTION_SPEED_SCALE,
  FRAME_TIME_WINDOW,
} from "./scene/constants";
import { type BodyWaveUniforms, type FishEntry } from "./scene/fishEntry";
import { type LoadedImage, loadImage } from "./scene/loadImage";
import {
  computePlaneSize,
  createFishTexture,
  extractAlphaGrid,
  buildFishRenderables,
  changeFishLook,
  updateActiveWave,
  updateLeavingWave,
} from "./scene/fishLook";
import {
  poseRotationY,
  applyActiveStagePose,
  applyLeavingStagePose,
  stepFadingSwimmer,
  stepFadingMotion,
  setLeavePose,
} from "./scene/stagePoses";
import { updateRenderOrder } from "./scene/renderOrder";
import { SplashLayer } from "./scene/splashLayer";
import { NameTagLayer } from "./scene/nameTagLayer";
import {
  releaseLostContextResources,
  rebuildAfterContextRestore,
} from "./scene/contextRecovery";

export const WEBGL_FALLBACK_MESSAGE = "This screen can't show the aquarium";

export interface DisplaySceneOptions {
  readonly stayDurationMs?: number | null;
  readonly onCountChange?: () => void;
  readonly onAnimalReleased?: (ids: readonly string[]) => void;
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
  private readonly splashLayer: SplashLayer;
  private readonly loadingIds = new Set<string>();
  private readonly frameSamples = new Float64Array(FRAME_TIME_WINDOW);
  private readonly nameTagLayer: NameTagLayer;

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

    this.splashLayer = new SplashLayer(this.scene, this.camera);
    this.nameTagLayer = new NameTagLayer(
      this.scene, this.camera, this.fishEntries, this.leavingEntries,
      () => this.getQrRect(),
    );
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
    const { tagAsset, tagMaterial, tagMesh } = this.nameTagLayer.create(cleanedName, this.contextLost);

    const { geometry, material, isPuffyMaterial } = buildFishRenderables(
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
    applyActiveStagePose(this.camera, this.crowd, this.reducedMotion, entry, stageItem, qrRect, 0);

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
      this.splashLayer.spawnForEntry(entry, qrRect, this.crowd, this.reducedMotion, this.disposed);
    }

    if (this.planMax === null) this.evictExcessFish();
    else this.stepReleases();
    this.onCountChange?.();
    this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
    updateRenderOrder(this.fishEntries, this.leavingEntries);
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

    this.nameTagLayer.reset();
    this.splashLayer.clear();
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
        setLeavePose(entry, exitDir, this.camera, this.crowd);
        this.leavingEntries.push(entry);
        this.leavingByInstanceId.set(entry.instanceId, entry);
      }
    }

    this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
    updateRenderOrder(this.fishEntries, this.leavingEntries);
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
      this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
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
      changeFishLook(entry, nextLook);
    }

    this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
    updateRenderOrder(this.fishEntries, this.leavingEntries);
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
    this.nameTagLayer.disposeAll();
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
      setLeavePose(entry, exitDir, this.camera, this.crowd);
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
      this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
      updateRenderOrder(this.fishEntries, this.leavingEntries);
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
    this.nameTagLayer.free(entry);
    if (!entry.gpuDisposed) {
      this.scene.remove(entry.mesh);
      entry.geometry.dispose();
      entry.material.dispose();
      entry.texture.dispose();
      entry.gpuDisposed = true;
    }
    entry.savedVisualState = null;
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
      this.splashLayer.clear();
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
    this.splashLayer.clear();

    this.cancelImage();
    this.picture = null;
    this.scene.background = null;
    if (this.backgroundTexture) {
      this.backgroundTexture.dispose();
      this.backgroundTexture = null;
    }

    this.waterScenery.dispose();

    releaseLostContextResources(
      this.scene, this.fishEntries, this.leavingEntries, this.nameTagLayer,
    );
  }

  private rebuildAfterContextRestore(): void {
    this.waterScenery = this.buildBackdrop();

    rebuildAfterContextRestore(
      this.scene, this.fishEntries, this.leavingEntries, this.nameTagLayer,
      this.currentLook,
    );

    this.applyQualitySettings(true);
    this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
    updateRenderOrder(this.fishEntries, this.leavingEntries);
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
    this.nameTagLayer.updateNameTags(0, this.crowd, this.reducedMotion);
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
          this.splashLayer.spawnForEntry(entry, qrRect, this.crowd, this.reducedMotion, this.disposed);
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

        updateActiveWave(entry, item, dt, this.reducedMotion);

        applyActiveStagePose(this.camera, this.crowd, this.reducedMotion, entry, item, qrRect, dt);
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
            stepFadingSwimmer(entry, stepDt, bounds);
          } else {
            const area = getTankMotionAreaAtDepth(
              this.getTankEnvironment(null),
              entry.tankAnimal.pose.z,
              entry.width * this.crowd * entry.fitScale,
              entry.height * this.crowd * entry.fitScale,
            );
            stepFadingMotion(entry, dt, area);
          }
        }

        updateLeavingWave(entry, dt, this.reducedMotion);

        applyLeavingStagePose(this.crowd, entry, item);
      }

      this.splashLayer.update(dt);
      this.nameTagLayer.updateNameTags(dt, this.crowd, this.reducedMotion);
      updateRenderOrder(this.fishEntries, this.leavingEntries);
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
