import * as THREE from "three";
import {
  createAnimalBubble,
  createBubbleStreams,
  evaluateAnimalBubble,
  evaluateStreamBubble,
  MAX_ANIMAL_BUBBLES,
  stepAnimalBubbles,
  stepBubbleTime,
  type AnimalBubbleState,
  type BubbleStreamSpec,
} from "./bubblesMath";
import {
  visibleSizeAtZ,
  type WaterEffect,
  type WaterPalette,
  type WaterViewport,
} from "./types";

const BUBBLES_RENDER_ORDER = -40;

const BUBBLE_VERTEX_SHADER = `
attribute float aOpacity;
varying vec2 vLocalPos;
varying float vOpacity;
void main() {
  vLocalPos = position.xy;
  vOpacity = aOpacity;
  #ifdef USE_INSTANCING
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const BUBBLE_FRAGMENT_SHADER = `
uniform vec3 uRimColor;
varying vec2 vLocalPos;
varying float vOpacity;

void main() {
  if (vOpacity <= 0.001) discard;
  float r = length(vLocalPos);
  if (r > 1.0) discard;
  float outer = 1.0 - smoothstep(0.84, 1.0, r);
  float rim = smoothstep(0.56, 0.86, r);
  float glint = 1.0 - smoothstep(0.0, 0.34, length(vLocalPos - vec2(-0.32, 0.34)));
  float fill = 0.14 + 0.68 * rim + 0.78 * glint;
  float alpha = clamp(outer * fill * vOpacity, 0.0, 0.85);
  vec3 col = mix(uRimColor, vec3(1.0), glint * 0.65);
  gl_FragColor = vec4(col, alpha);
}
`;

export class BubblesEffect implements WaterEffect {
  readonly name = "bubbles" as const;

  private readonly scene: THREE.Scene;
  private readonly streams: readonly BubbleStreamSpec[];
  private readonly streamSlotCount: number;
  private readonly totalSlots: number;
  private readonly random: () => number;

  private readonly geometry: THREE.PlaneGeometry;
  private readonly opacityAttr: THREE.InstancedBufferAttribute;
  private readonly opacityArray: Float32Array;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.InstancedMesh<
    THREE.PlaneGeometry,
    THREE.ShaderMaterial
  >;

  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyScale = new THREE.Vector3();

  private view: WaterViewport;
  private time = 0;
  private animalBubbles: AnimalBubbleState[] = [];
  private emitCooldown = 1.4;
  private densityScale = 1;
  private reducedMotion: boolean;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    palette: Readonly<WaterPalette>,
    view: Readonly<WaterViewport>,
    options: { readonly reducedMotion: boolean; readonly random?: () => number },
  ) {
    this.scene = scene;
    this.view = { ...view };
    this.reducedMotion = options.reducedMotion;
    this.random = options.random ?? Math.random;
    this.streams = createBubbleStreams(this.random);

    let count = 0;
    for (const stream of this.streams) {
      count += stream.bubbles.length;
    }
    this.streamSlotCount = count;
    this.totalSlots = this.streamSlotCount + MAX_ANIMAL_BUBBLES;

    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.opacityArray = new Float32Array(this.totalSlots);
    this.opacityAttr = new THREE.InstancedBufferAttribute(
      this.opacityArray,
      1,
    );
    this.opacityAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("aOpacity", this.opacityAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: BUBBLE_VERTEX_SHADER,
      fragmentShader: BUBBLE_FRAGMENT_SHADER,
      uniforms: {
        uRimColor: {
          value: new THREE.Vector3(
            palette.bubbleRim.r,
            palette.bubbleRim.g,
            palette.bubbleRim.b,
          ),
        },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    this.mesh = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      this.totalSlots,
    );
    this.mesh.renderOrder = BUBBLES_RENDER_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.visible = !this.reducedMotion;

    this.scene.add(this.mesh);
    this.syncInstances();
  }

  update(dt: number): void {
    if (this.disposed || this.reducedMotion) {
      return;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time = stepBubbleTime(this.time, safeDt);
    this.emitCooldown = Math.max(0, this.emitCooldown - safeDt);
    if (this.animalBubbles.length > 0) {
      this.animalBubbles = stepAnimalBubbles(this.animalBubbles, safeDt);
    }
    this.syncInstances();
  }

  /**
   * Occasionally emits a small bubble from a passing animal without allocating GPU resources.
   */
  maybeEmitFromAnimal(x: number, y: number, z: number): void {
    if (
      this.disposed ||
      this.reducedMotion ||
      this.emitCooldown > 0 ||
      this.animalBubbles.length >= this.maxActiveAnimalBubbles()
    ) {
      return;
    }

    const vis = visibleSizeAtZ(this.view, z);
    const topY = vis.height / 2;
    if (y >= topY - 0.3) {
      return;
    }

    this.animalBubbles.push(
      createAnimalBubble({ x, y, z, topY }, this.random),
    );
    const cooldownScale = this.densityScale < 1 ? 1.8 : 1;
    this.emitCooldown = (1.6 + this.random() * 2.2) * cooldownScale;
  }

  setDensityScale(scale: number): void {
    if (this.disposed) {
      return;
    }
    const clamped = Number.isFinite(scale)
      ? Math.max(0, Math.min(1, scale))
      : 1;
    if (clamped === this.densityScale) {
      return;
    }
    this.densityScale = clamped;
    const maxAnimal = this.maxActiveAnimalBubbles();
    if (this.animalBubbles.length > maxAnimal) {
      this.animalBubbles = this.animalBubbles.slice(0, maxAnimal);
    }
    this.syncInstances();
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }
    this.view = { ...view };
    this.syncInstances();
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed) {
      return;
    }
    this.reducedMotion = reduced;
    this.mesh.visible = !reduced;
    if (reduced) {
      this.animalBubbles = [];
      this.syncInstances();
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.animalBubbles = [];
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }

  private maxActiveAnimalBubbles(): number {
    if (this.densityScale <= 0) {
      return 0;
    }
    return Math.max(1, Math.round(MAX_ANIMAL_BUBBLES * this.densityScale));
  }

  private syncInstances(): void {
    let slot = 0;

    for (const stream of this.streams) {
      const vis = visibleSizeAtZ(this.view, stream.z);
      const visibleCount =
        this.densityScale <= 0
          ? 0
          : Math.max(1, Math.round(stream.bubbles.length * this.densityScale));

      for (let i = 0; i < stream.bubbles.length; i += 1) {
        if (i < visibleCount) {
          const bubble = stream.bubbles[i];
          const evaluated = evaluateStreamBubble(stream, bubble, this.time);
          const x = (evaluated.u - 0.5) * vis.width;
          const y = (evaluated.v - 0.5) * vis.height;
          const radius = evaluated.radiusFraction * vis.height;

          this.writeSlot(slot, x, y, evaluated.z, radius, evaluated.opacity);
        } else {
          this.writeSlot(slot, 0, 0, -20, 0, 0);
        }
        slot += 1;
      }
    }

    const maxAnimal = this.maxActiveAnimalBubbles();
    for (let i = 0; i < MAX_ANIMAL_BUBBLES; i += 1) {
      const animalBubble = i < maxAnimal ? this.animalBubbles[i] : undefined;
      if (animalBubble) {
        const evaluated = evaluateAnimalBubble(animalBubble);
        if (evaluated.alive && evaluated.opacity > 0.001) {
          this.writeSlot(
            slot,
            evaluated.x,
            evaluated.y,
            evaluated.z,
            evaluated.radius,
            evaluated.opacity,
          );
          slot += 1;
          continue;
        }
      }
      this.writeSlot(slot, 0, 0, -20, 0, 0);
      slot += 1;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.opacityAttr.needsUpdate = true;
  }

  private writeSlot(
    slot: number,
    x: number,
    y: number,
    z: number,
    radius: number,
    opacity: number,
  ): void {
    this.dummyPos.set(x, y, z);
    this.dummyScale.set(radius, radius, 1);
    this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
    this.mesh.setMatrixAt(slot, this.dummyMatrix);
    this.opacityArray[slot] = opacity;
  }
}
