import * as THREE from "three";
import {
  createSplashSpec,
  evaluateSplash,
  stepSplashAge,
  type SplashOrigin,
  type SplashSpec,
} from "../splash";
import { type ScreenRect } from "../stagecraft";
import { FISH_BASE_SIZE, SPLASH_RENDER_ORDER } from "./constants";
import { type FishEntry } from "./fishEntry";
import { computeEntryShowPlacement } from "./stagePoses";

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

export class SplashLayer {
  private readonly splashes: SplashInstance[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {}

  spawnForEntry(
    entry: FishEntry,
    qrRect: Readonly<ScreenRect> | null,
    crowd: number,
    reducedMotion: boolean,
    disposed: boolean,
  ): void {
    const showTarget = computeEntryShowPlacement(this.camera, crowd, entry, qrRect);
    this.spawn({
      x: showTarget.x,
      surfaceY: showTarget.surfaceY,
      z: showTarget.z,
      scale: Math.max(
        0.8,
        Math.min(
          1.3,
          (entry.width * crowd * entry.fitScale) / FISH_BASE_SIZE,
        ),
      ),
    }, reducedMotion, disposed);
  }

  spawn(origin: Readonly<SplashOrigin>, reducedMotion: boolean, disposed: boolean): void {
    if (reducedMotion || disposed) {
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

  update(dt: number): void {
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

  clear(): void {
    const all = this.splashes.splice(0, this.splashes.length);
    for (const instance of all) {
      this.disposeSplash(instance);
    }
  }
}
