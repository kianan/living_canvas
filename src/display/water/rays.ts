import * as THREE from "three";
import { createSandRibbonGeometry } from "./floor";
import { floorHeightFraction } from "./floorMath";
import {
  createLightRays,
  evaluateLightRay,
  evaluateShimmerPhases,
  LIGHT_RAY_COUNT,
  stepRaysTime,
  type LightRaySpec,
} from "./raysMath";
import {
  visibleSizeAtZ,
  type WaterEffect,
  type WaterPalette,
  type WaterViewport,
} from "./types";

const RAYS_Z = -8.5;
const RAYS_RENDER_ORDER = -90;
const SHIMMER_Z = -6.55;
const SHIMMER_RENDER_ORDER = -55;

const RAY_BOTTOM_DEPTH = 0.94;
const RAY_WIDTH_HALF_SCALE = 1.65;

const RAYS_VERTEX_SHADER = `
attribute float aRayAlpha;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vAlpha = aRayAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RAYS_FRAGMENT_SHADER = `
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha;

void main() {
  float depthFromTop = 1.0 - vUv.y;
  float verticalFade =
    smoothstep(0.0, 0.09, depthFromTop) *
    (1.0 - smoothstep(0.28, 1.0, depthFromTop));
  float horiz = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float beam = horiz * horiz * (3.0 - 2.0 * horiz);
  beam *= beam;
  float alpha = clamp(beam * verticalFade * vAlpha, 0.0, 0.24);
  gl_FragColor = vec4(uColor, alpha);
}
`;

const SHIMMER_VERTEX_SHADER = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHIMMER_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uPhaseA;
uniform float uPhaseB;
uniform float uAspect;
varying vec2 vUv;

void main() {
  float edgeMask = 1.0 - smoothstep(0.88, 1.0, vUv.y);
  float nearTop = smoothstep(0.0, 0.80, vUv.y);

  float sx = vUv.x * max(uAspect, 0.6) * 7.5;
  float sy = vUv.y * 4.5;
  float w1 = sin(sx * 1.35 + sy * 1.7 + uPhaseA);
  float w2 = sin(sx * 2.05 - sy * 1.35 - uPhaseB);
  float caustic = smoothstep(0.18, 0.94, (w1 + w2) * 0.25 + 0.5);

  float alpha = edgeMask * (0.35 + 0.65 * nearTop) * caustic * 0.22;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export interface RaysEffectOptions {
  readonly includeShimmer: boolean;
  readonly reducedMotion: boolean;
  readonly random?: () => number;
}

function createRaysGeometry(rayCount: number): {
  readonly geometry: THREE.BufferGeometry;
  readonly positionAttr: THREE.BufferAttribute;
  readonly alphaAttr: THREE.BufferAttribute;
} {
  const positions = new Float32Array(rayCount * 4 * 3);
  const uvs = new Float32Array(rayCount * 4 * 2);
  const alphas = new Float32Array(rayCount * 4);
  const indices: number[] = [];

  for (let i = 0; i < rayCount; i += 1) {
    const base = i * 4;
    // 0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right
    uvs[base * 2] = 0;
    uvs[base * 2 + 1] = 1;
    uvs[(base + 1) * 2] = 1;
    uvs[(base + 1) * 2 + 1] = 1;
    uvs[(base + 2) * 2] = 0;
    uvs[(base + 2) * 2 + 1] = 0;
    uvs[(base + 3) * 2] = 1;
    uvs[(base + 3) * 2 + 1] = 0;

    indices.push(base, base + 2, base + 1);
    indices.push(base + 1, base + 2, base + 3);
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute("position", positionAttr);
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("aRayAlpha", alphaAttr);
  geometry.setIndex(indices);

  return { geometry, positionAttr, alphaAttr };
}

export class RaysEffect implements WaterEffect {
  readonly name = "rays" as const;

  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly rays: readonly LightRaySpec[];
  private readonly raysGeo: THREE.BufferGeometry;
  private readonly raysPosAttr: THREE.BufferAttribute;
  private readonly raysAlphaAttr: THREE.BufferAttribute;
  private readonly raysMat: THREE.ShaderMaterial;
  private readonly raysMesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.ShaderMaterial
  >;

  private readonly shimmerGeo: THREE.BufferGeometry | null;
  private readonly shimmerMat: THREE.ShaderMaterial | null;
  private readonly shimmerMesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.ShaderMaterial
  > | null;

  private view: WaterViewport;
  private time = 0;
  private enabled = true;
  private reducedMotion: boolean;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    palette: Readonly<WaterPalette>,
    view: Readonly<WaterViewport>,
    options: Readonly<RaysEffectOptions>,
  ) {
    this.scene = scene;
    this.view = { ...view };
    this.reducedMotion = options.reducedMotion;
    this.rays = createLightRays(options.random);

    this.group = new THREE.Group();

    const built = createRaysGeometry(LIGHT_RAY_COUNT);
    this.raysGeo = built.geometry;
    this.raysPosAttr = built.positionAttr;
    this.raysAlphaAttr = built.alphaAttr;

    this.raysMat = new THREE.ShaderMaterial({
      vertexShader: RAYS_VERTEX_SHADER,
      fragmentShader: RAYS_FRAGMENT_SHADER,
      uniforms: {
        uColor: {
          value: new THREE.Vector3(
            palette.rayColor.r,
            palette.rayColor.g,
            palette.rayColor.b,
          ),
        },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.raysMesh = new THREE.Mesh(this.raysGeo, this.raysMat);
    this.raysMesh.renderOrder = RAYS_RENDER_ORDER;
    this.raysMesh.frustumCulled = false;
    this.group.add(this.raysMesh);

    if (options.includeShimmer) {
      this.shimmerGeo = createSandRibbonGeometry(floorHeightFraction);
      this.shimmerMat = new THREE.ShaderMaterial({
        vertexShader: SHIMMER_VERTEX_SHADER,
        fragmentShader: SHIMMER_FRAGMENT_SHADER,
        uniforms: {
          uColor: {
            value: new THREE.Vector3(
              palette.shimmerColor.r,
              palette.shimmerColor.g,
              palette.shimmerColor.b,
            ),
          },
          uPhaseA: { value: 0 },
          uPhaseB: { value: 0 },
          uAspect: { value: view.aspect },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
      });
      this.shimmerMesh = new THREE.Mesh(this.shimmerGeo, this.shimmerMat);
      this.shimmerMesh.renderOrder = SHIMMER_RENDER_ORDER;
      this.group.add(this.shimmerMesh);
    } else {
      this.shimmerGeo = null;
      this.shimmerMat = null;
      this.shimmerMesh = null;
    }

    this.group.visible = !this.reducedMotion && this.enabled;
    this.scene.add(this.group);
    this.resize(view);
  }

  update(dt: number): void {
    if (this.disposed || this.reducedMotion || !this.enabled) {
      return;
    }
    this.time = stepRaysTime(this.time, dt);
    this.syncRaysAndShimmer();
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }
    this.view = { ...view };
    this.syncRaysAndShimmer();

    if (this.shimmerMesh && this.shimmerMat) {
      const floorVis = visibleSizeAtZ(view, SHIMMER_Z);
      this.shimmerMesh.position.set(
        -floorVis.width / 2,
        -floorVis.height / 2,
        SHIMMER_Z,
      );
      this.shimmerMesh.scale.set(floorVis.width, floorVis.height, 1);
      this.shimmerMat.uniforms.uAspect.value = view.aspect;
    }
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed) {
      return;
    }
    this.reducedMotion = reduced;
    this.group.visible = !this.reducedMotion && this.enabled;
  }

  setEnabled(enabled: boolean): void {
    if (this.disposed || this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    this.group.visible = !this.reducedMotion && this.enabled;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.scene.remove(this.group);
    this.raysGeo.dispose();
    this.raysMat.dispose();
    this.shimmerGeo?.dispose();
    this.shimmerMat?.dispose();
  }

  private syncRaysAndShimmer(): void {
    const vis = visibleSizeAtZ(this.view, RAYS_Z);
    const posArr = this.raysPosAttr.array as Float32Array;
    const alphaArr = this.raysAlphaAttr.array as Float32Array;

    const topY = 0.52 * vis.height;
    const bottomY = (1 - RAY_BOTTOM_DEPTH - 0.5) * vis.height;

    for (let i = 0; i < this.rays.length; i += 1) {
      const evaluated = evaluateLightRay(this.rays[i], this.time);
      const topHalfU = evaluated.widthU * 0.72 * RAY_WIDTH_HALF_SCALE;
      const botCenterU = evaluated.centerU + evaluated.tilt * RAY_BOTTOM_DEPTH;
      const botHalfU =
        evaluated.widthU *
        (0.72 + 1.15 * RAY_BOTTOM_DEPTH) *
        RAY_WIDTH_HALF_SCALE;

      const topLeftX = (evaluated.centerU - topHalfU - 0.5) * vis.width;
      const topRightX = (evaluated.centerU + topHalfU - 0.5) * vis.width;
      const botLeftX = (botCenterU - botHalfU - 0.5) * vis.width;
      const botRightX = (botCenterU + botHalfU - 0.5) * vis.width;

      const baseVert = i * 4;
      const p0 = baseVert * 3;
      posArr[p0] = topLeftX;
      posArr[p0 + 1] = topY;
      posArr[p0 + 2] = RAYS_Z;

      posArr[p0 + 3] = topRightX;
      posArr[p0 + 4] = topY;
      posArr[p0 + 5] = RAYS_Z;

      posArr[p0 + 6] = botLeftX;
      posArr[p0 + 7] = bottomY;
      posArr[p0 + 8] = RAYS_Z;

      posArr[p0 + 9] = botRightX;
      posArr[p0 + 10] = bottomY;
      posArr[p0 + 11] = RAYS_Z;

      const shaftAlpha = evaluated.alpha * 1.15;
      alphaArr[baseVert] = shaftAlpha;
      alphaArr[baseVert + 1] = shaftAlpha;
      alphaArr[baseVert + 2] = shaftAlpha;
      alphaArr[baseVert + 3] = shaftAlpha;
    }

    this.raysPosAttr.needsUpdate = true;
    this.raysAlphaAttr.needsUpdate = true;

    if (this.shimmerMat) {
      const phases = evaluateShimmerPhases(this.time);
      this.shimmerMat.uniforms.uPhaseA.value = phases.phaseA;
      this.shimmerMat.uniforms.uPhaseB.value = phases.phaseB;
    }
  }
}
