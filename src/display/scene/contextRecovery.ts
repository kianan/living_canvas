import * as THREE from "three";
import type { DisplayLook } from "../../shared/types";
import { type FishEntry } from "./fishEntry";
import {
  createFishTexture,
  buildFishRenderables,
  applyMaterialOpacity,
} from "./fishLook";
import type { NameTagLayer } from "./nameTagLayer";

export function releaseLostContextResources(
  scene: THREE.Scene,
  fishEntries: readonly FishEntry[],
  leavingEntries: readonly FishEntry[],
  nameTagLayer: NameTagLayer,
): void {
  const allEntries = [...fishEntries, ...leavingEntries];
  for (const entry of allEntries) {
    nameTagLayer.removeMesh(entry);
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
    scene.remove(entry.mesh);
    entry.geometry.dispose();
    entry.material.dispose();
    entry.texture.dispose();
    entry.gpuDisposed = true;
  }

  nameTagLayer.releaseGpu();
}

export function rebuildAfterContextRestore(
  scene: THREE.Scene,
  fishEntries: readonly FishEntry[],
  leavingEntries: readonly FishEntry[],
  nameTagLayer: NameTagLayer,
  currentLook: DisplayLook,
): void {
  const allEntries = [...fishEntries, ...leavingEntries];
  for (const entry of allEntries) {
    if (!entry.gpuDisposed) {
      // Added while context was lost (never uploaded to WebGL, already in scene).
      const wantPuffy = currentLook === "puffy";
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

        scene.remove(entry.mesh);
        entry.geometry.dispose();
        entry.material.dispose();

        const { geometry, material, isPuffyMaterial } =
          buildFishRenderables(
            currentLook,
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
        applyMaterialOpacity(entry, prevOpacity);
        scene.add(mesh);
      }
      continue;
    }

    const saved = entry.savedVisualState;
    const texture = createFishTexture(entry.textureSource);
    const { geometry, material, isPuffyMaterial } = buildFishRenderables(
      currentLook,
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
      applyMaterialOpacity(entry, saved.opacity);
    }
    scene.add(mesh);
  }

  nameTagLayer.restore(allEntries);
}
