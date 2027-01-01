import type * as THREE from "three";
import type { TemplateFacing } from "../../shared/types";
import { type MotionKind } from "../motions";
import { type AlphaVerticalBounds, type NameTagPlacement } from "../nameTag";
import { type NameTagTextureAsset } from "../nameTagTexture";
import { type TextureImageSource } from "../textureScale";
import {
  type ShowPlacement,
  type StagePhase,
  type StagePoseSnapshot,
} from "../stagecraft";
import type { SwimHeading } from "../swimmer";
import { type TankAnimalState } from "../tankMotion";
import { type TurningSwimmerState } from "../turn";

export interface BodyWaveUniforms {
  readonly uWavePhase: { value: number };
  readonly uBend: { value: number };
  readonly uWidth: { value: number };
  readonly uHeight: { value: number };
  readonly uNoseDir: { value: number };
  readonly uSwimAxisY: { value: number };
  readonly uAnchorBottom: { value: number };
}

export interface AlphaGrid {
  readonly alpha: Uint8Array;
  readonly alphaWidth: number;
  readonly alphaHeight: number;
}

export interface SavedFishVisualState {
  readonly visible: boolean;
  readonly opacity: number;
  readonly depthTest: boolean;
  readonly position: THREE.Vector3;
  readonly rotation: THREE.Euler;
  readonly scale: THREE.Vector3;
}

export interface FishEntry {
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
