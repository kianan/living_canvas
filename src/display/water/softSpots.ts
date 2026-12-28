import * as THREE from "three";
import type { RgbColor, WaterEffect, WaterViewport } from "./types";

export interface SpotOptions {
  readonly reducedMotion: boolean;
  readonly random?: () => number;
}

export interface Spot {
  x: number;
  y: number;
  radius: number;
  opacity: number;
}

// One batch per effect. Centers are measured from the top left, radii in
// screen heights. Clip space keeps the spots aligned with the background.
export abstract class SoftSpots implements WaterEffect {
  abstract readonly name: "drift" | "twinkle" | "glow";
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly spots: THREE.InstancedBufferAttribute;
  private time = 0;
  private disposed = false;
  private reduced: boolean;

  constructor(
    scene: THREE.Scene,
    color: RgbColor,
    capacity: number,
    options: SpotOptions,
  ) {
    this.reduced = options.reducedMotion;
    this.geometry.setIndex([0, 1, 2, 2, 3, 0]);
    this.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
        3,
      ),
    );
    this.spots = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 4),
      4,
    );
    this.spots.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("spot", this.spots);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Vector3(color.r, color.g, color.b) },
        aspect: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      // Opaque puffy animals already wrote depth before this transparent pass.
      depthTest: true,
      vertexShader: `
        attribute vec4 spot;
        uniform float aspect;
        varying vec2 localPos;
        varying float opacity;
        void main() {
          localPos = position.xy;
          opacity = spot.w;
          vec2 center = vec2(spot.x - 0.5, 0.5 - spot.y);
          vec2 offset = position.xy * spot.z / vec2(aspect, 1.);
          gl_Position = vec4(2. * (center + offset), 1., 1.);
        }`,
      fragmentShader: `
        uniform vec3 tint;
        varying vec2 localPos;
        varying float opacity;
        void main() {
          float fade = max(0., 1. - dot(localPos, localPos));
          gl_FragColor = vec4(tint, fade * fade * opacity);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    scene.add(this.mesh);
  }

  protected abstract draw(time: number): void;

  protected add({ x, y, radius, opacity }: Spot): void {
    this.spots.setXYZW(this.geometry.instanceCount++, x, y, radius, opacity);
  }

  private refresh(): void {
    this.geometry.instanceCount = 0;
    this.draw(this.time);
    this.mesh.visible = this.geometry.instanceCount > 0;
    this.spots.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.disposed || this.reduced || !Number.isFinite(dt) || dt <= 0)
      return;
    this.time += dt;
    this.refresh();
  }

  resize(view: WaterViewport): void {
    if (this.disposed) return;
    this.material.uniforms.aspect.value = view.aspect;
    this.refresh();
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
