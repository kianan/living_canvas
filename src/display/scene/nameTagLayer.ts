import * as THREE from "three";
import {
  createNameTagState,
  stepNameTags,
  type NameTagEnvironment,
  type NameTagInput,
  type NameTagState,
} from "../nameTag";
import {
  NameTagTexturePool,
  type NameTagTextureAsset,
} from "../nameTagTexture";
import { type ScreenRect } from "../stagecraft";
import { MIN_DEPTH_Z, MAX_DEPTH_Z } from "./constants";
import { type FishEntry } from "./fishEntry";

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

export class NameTagLayer {
  private readonly nameTagPool = new NameTagTexturePool();

  private nameTagState: NameTagState = createNameTagState();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly fishEntries: readonly FishEntry[],
    private readonly leavingEntries: readonly FishEntry[],
    private readonly getQrRect: () => ScreenRect | null,
  ) {}

  create(cleanedName: string | null, contextLost: boolean) {
    let tagAsset: NameTagTextureAsset | null = null;
    let tagMaterial: THREE.MeshBasicMaterial | null = null;
    let tagMesh: THREE.Mesh<
      THREE.PlaneGeometry,
      THREE.MeshBasicMaterial
    > | null = null;

    if (cleanedName !== null) {
      tagAsset = this.nameTagPool.acquire(cleanedName);
      const tagGeo = this.nameTagPool.getGeometry();
      if (!contextLost && tagAsset.texture && tagGeo) {
        tagMaterial = createNameTagMaterial(tagAsset.texture);
        tagMesh = new THREE.Mesh(tagGeo, tagMaterial);
        tagMesh.visible = false;
      }
    }
    return { tagAsset, tagMaterial, tagMesh };
  }

  reset(): void {
    this.nameTagState = createNameTagState();
  }

  disposeAll(): void {
    this.nameTagPool.disposeAll();
  }

  removeMesh(entry: FishEntry): void {
    if (entry.tagMesh) {
      this.scene.remove(entry.tagMesh);
      entry.tagMesh = null;
    }
    if (entry.tagMaterial) {
      entry.tagMaterial.dispose();
      entry.tagMaterial = null;
    }
  }

  free(entry: FishEntry): void {
    this.removeMesh(entry);
    if (entry.name !== null && !entry.tagReleased) {
      entry.tagReleased = true;
      this.nameTagPool.release(entry.name);
    }
    entry.tagAsset = null;
    entry.tagPlacement = null;
  }

  releaseGpu(): void {
    this.nameTagPool.releaseGpu();
  }

  restore(allEntries: readonly FishEntry[]): void {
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
  }

  updateNameTags(dt: number, crowd: number, reducedMotion: boolean): void {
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
          crowdScale: crowd,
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
      reducedMotion: reducedMotion,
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
}
