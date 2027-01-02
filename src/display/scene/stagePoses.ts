import * as THREE from "three";
import type { TemplateFacing } from "../../shared/types";
import {
  getMotionModule,
  stepMotionState,
  type MotionArea,
  type MotionKind,
  type MotionPose,
} from "../motions";
import {
  computeShowPlacement,
  evaluateStagePose,
  SHOW_MIN_Z,
  SHOW_PREFERRED_Z,
  SHOW_SCALE,
  type ScreenRect,
  type ShowPlacement,
  type StageItem,
  type StagePoseSnapshot,
} from "../stagecraft";
import type { SwimBounds, SwimHeading } from "../swimmer";
import { isGiantBaseSize } from "../tankMotion";
import { computeTurnAngle, smoothstep, stepTurningSwimmer } from "../turn";
import { MIN_DEPTH_Z, MAX_DEPTH_Z, QR_CLEARANCE_MARGIN_PX } from "./constants";
import { type FishEntry } from "./fishEntry";
import { applyMaterialOpacity } from "./fishLook";

function clampUnit(value: number): number {
  if (value < -1) {
    return -1;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

export function poseRotationY(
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

export function exitRotationY(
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

export function turnFromRotationY(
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

function easeShowPlacement(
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

export function computeEntryShowPlacement(
  camera: THREE.PerspectiveCamera,
  crowd: number,
  entry: FishEntry,
  qrRect: Readonly<ScreenRect> | null,
): ShowPlacement {
  return computeShowPlacement({
    viewportWidth: Math.max(1, window.innerWidth),
    viewportHeight: Math.max(1, window.innerHeight),
    cameraZ: camera.position.z,
    cameraFovDeg: camera.fov,
    fishWidth: entry.width * crowd * entry.fitScale,
    fishHeight: entry.height * crowd * entry.fitScale,
    showScale: SHOW_SCALE,
    preferredZ: SHOW_PREFERRED_Z,
    minZ: isGiantBaseSize(entry.baseSize) ? MIN_DEPTH_Z : SHOW_MIN_Z,
    qrRect,
    marginPx: QR_CLEARANCE_MARGIN_PX,
  });
}

function computeLeaveTargetX(
  camera: THREE.PerspectiveCamera,
  z: number,
  width: number,
  scale: number,
  exitDirection: 1 | -1,
): number {
  const distance = Math.max(0.1, camera.position.z - z);
  const halfVisibleHeight =
    distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfVisibleWidth = halfVisibleHeight * camera.aspect;
  const offscreenMargin = width * scale * 0.75 + 0.6;
  return exitDirection * (halfVisibleWidth + offscreenMargin);
}

export function applyActiveStagePose(
  camera: THREE.PerspectiveCamera,
  crowd: number,
  reducedMotion: boolean,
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
    const desiredShowTarget = computeEntryShowPlacement(camera, crowd, entry, qrRect);
    showTarget =
      entry.showTarget === null || dt <= 0
        ? desiredShowTarget
        : easeShowPlacement(entry.showTarget, desiredShowTarget, dt);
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
    fishHeight: entry.height * crowd * entry.fitScale,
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
      activeTilt = reducedMotion ? 0 : motionPose.tilt * joinEase;
      activeSquashX = 1 + (motionPose.squash.x - 1) * joinEase;
      activeSquashY = 1 + (motionPose.squash.y - 1) * joinEase;
    } else {
      activeTilt = reducedMotion ? 0 : motionPose.tilt;
      activeSquashX = motionPose.squash.x;
      activeSquashY = motionPose.squash.y;
    }
  }

  const totalScale = crowd * entry.fitScale * pose.scaleMultiplier;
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
  applyMaterialOpacity(entry, pose.opacity);
}

export function applyLeavingStagePose(
  crowd: number,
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
    fishHeight: entry.height * crowd * entry.fitScale,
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

  const totalScale = crowd * entry.fitScale * pose.scaleMultiplier;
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
  applyMaterialOpacity(entry, pose.opacity);
}

export function stepFadingSwimmer(
  entry: FishEntry,
  stepDt: number,
  bounds: SwimBounds,
): void {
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
}

export function stepFadingMotion(
  entry: FishEntry,
  dt: number,
  area: MotionArea,
): void {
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

export function setLeavePose(
  entry: FishEntry,
  exitDir: 1 | -1,
  camera: THREE.PerspectiveCamera,
  crowd: number,
): void {
  entry.phase = "leaving";
  entry.exitDirection = exitDir;
  entry.leaveStart = {
    x: entry.renderX,
    y: entry.renderY,
    z: entry.renderZ,
    scale: entry.renderStageScale,
    rotationY: entry.renderRotationY,
  };
  entry.leaveTargetX = computeLeaveTargetX(
    camera,
    entry.renderZ,
    entry.width * entry.fitScale,
    crowd,
    exitDir,
  );
}
