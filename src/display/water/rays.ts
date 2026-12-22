import * as THREE from "three";
import {
  createLightRays,
  evaluateLightRay,
  evaluateShimmerPhases,
  LIGHT_RAY_COUNT,
  stepRaysTime,
  type LightRaySpec,
} from "./raysMath";
import {
  FLOOR_MAX_HEIGHT_FRACTION,
  visibleSizeAtZ,
  type WaterEffect,
  type WaterPalette,
  type WaterViewport,
} from "./types";

const RAYS_Z = -8.5;
const RAYS_RENDER_ORDER = -90;
const SHIMMER_Z = -6.55;
const SHIMMER_RENDER_ORDER = -55;

const RAYS_VERTEX_SHADER = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RAYS_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform vec4 uRayData[${LIGHT_RAY_COUNT}];
varying vec2 vUv;

void main() {
  float depthFromTop = 1.0 - vUv.y;
  float verticalFade =
    smoothstep(0.0, 0.08, depthFromTop) *
    (1.0 - smoothstep(0.30, 0.94, depthFromTop));
  float total = 0.0;
  for (int i = 0; i < ${LIGHT_RAY_COUNT}; i++) {
    vec4 ray = uRayData[i];
    float rayCenter = ray.x + ray.z * depthFromTop;
    float spreadWidth = ray.y * (0.72 + 1.15 * depthFromTop);
    float dist = abs(vUv.x - rayCenter) / max(spreadWidth, 0.001);
    float beam = exp(-dist * dist * 2.4);
    total += beam * ray.w;
  }
  float alpha = clamp(total * verticalFade, 0.0, 0.26);
  gl_FragColor = vec4(uColor, alpha);
}
`;

const SHIMMER_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uPhaseA;
uniform float uPhaseB;
uniform float uAspect;
varying vec2 vUv;

float sandHeight(float u) {
  float base = 0.088;
  float wave =
    0.015 * sin(u * 6.597345 + 0.4) +
    0.009 * sin(u * 13.508848 + 1.9) +
    0.005 * cos(u * 21.048671 + 0.8);
  return clamp(base + wave, 0.055, 0.12);
}

void main() {
  float hFrac = vUv.y * 0.12;
  float edge = sandHeight(vUv.x);
  float insideFloor = 1.0 - smoothstep(edge - 0.006, edge, hFrac);
  float nearTop = smoothstep(0.0, edge * 0.85, hFrac);

  float sx = vUv.x * max(uAspect, 0.6) * 7.5;
  float sy = vUv.y * 5.0;
  float w1 = sin(sx * 1.3 + sy * 1.8 + uPhaseA);
  float w2 = sin(sx * 2.1 - sy * 1.4 - uPhaseB * 1.1);
  float w3 = cos((sx + sy) * 1.7 + uPhaseA * 0.7 - uPhaseB * 0.6);
  float caustic = smoothstep(0.22, 0.95, (w1 + w2 + w3) / 3.0 * 0.5 + 0.5);

  float alpha = insideFloor * (0.35 + 0.65 * nearTop) * caustic * 0.22;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export interface RaysEffectOptions {
  readonly includeShimmer: boolean;
  readonly reducedMotion: boolean;
  readonly random?: () => number;
}

export class RaysEffect implements WaterEffect {
  readonly name = "rays" as const;

  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly rays: readonly LightRaySpec[];
  private readonly rayUniformArray: THREE.Vector4[];
  private readonly raysGeo: THREE.PlaneGeometry;
  private readonly raysMat: THREE.ShaderMaterial;
  private readonly raysMesh: THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.ShaderMaterial
  >;

  private readonly shimmerGeo: THREE.PlaneGeometry | null;
  private readonly shimmerMat: THREE.ShaderMaterial | null;
  private readonly shimmerMesh: THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.ShaderMaterial
  > | null;

  private time = 0;
  private reducedMotion: boolean;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    palette: Readonly<WaterPalette>,
    view: Readonly<WaterViewport>,
    options: Readonly<RaysEffectOptions>,
  ) {
    this.scene = scene;
    this.reducedMotion = options.reducedMotion;
    this.rays = createLightRays(options.random);
    this.rayUniformArray = Array.from(
      { length: LIGHT_RAY_COUNT },
      () => new THREE.Vector4(),
    );

    this.group = new THREE.Group();

    this.raysGeo = new THREE.PlaneGeometry(1, 1);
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
        uRayData: { value: this.rayUniformArray },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    this.raysMesh = new THREE.Mesh(this.raysGeo, this.raysMat);
    this.raysMesh.renderOrder = RAYS_RENDER_ORDER;
    this.group.add(this.raysMesh);

    if (options.includeShimmer) {
      this.shimmerGeo = new THREE.PlaneGeometry(1, 1);
      this.shimmerMat = new THREE.ShaderMaterial({
        vertexShader: RAYS_VERTEX_SHADER,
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
        depthTest: false,
      });
      this.shimmerMesh = new THREE.Mesh(this.shimmerGeo, this.shimmerMat);
      this.shimmerMesh.renderOrder = SHIMMER_RENDER_ORDER;
      this.group.add(this.shimmerMesh);
    } else {
      this.shimmerGeo = null;
      this.shimmerMat = null;
      this.shimmerMesh = null;
    }

    this.group.visible = !this.reducedMotion;
    this.scene.add(this.group);
    this.resize(view);
    this.syncUniforms();
  }

  update(dt: number): void {
    if (this.disposed || this.reducedMotion) {
      return;
    }
    this.time = stepRaysTime(this.time, dt);
    this.syncUniforms();
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }
    const raysVis = visibleSizeAtZ(view, RAYS_Z);
    this.raysMesh.position.set(0, 0, RAYS_Z);
    this.raysMesh.scale.set(raysVis.width * 1.02, raysVis.height * 1.02, 1);

    if (this.shimmerMesh && this.shimmerMat) {
      const floorVis = visibleSizeAtZ(view, SHIMMER_Z);
      const bandHeight = floorVis.height * FLOOR_MAX_HEIGHT_FRACTION;
      this.shimmerMesh.position.set(
        0,
        -floorVis.height / 2 + bandHeight / 2,
        SHIMMER_Z,
      );
      this.shimmerMesh.scale.set(floorVis.width * 1.02, bandHeight, 1);
      this.shimmerMat.uniforms.uAspect.value = view.aspect;
    }
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed) {
      return;
    }
    this.reducedMotion = reduced;
    this.group.visible = !reduced;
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

  private syncUniforms(): void {
    for (let i = 0; i < this.rays.length; i += 1) {
      const evaluated = evaluateLightRay(this.rays[i], this.time);
      this.rayUniformArray[i].set(
        evaluated.centerU,
        evaluated.widthU,
        evaluated.tilt,
        evaluated.alpha,
      );
    }

    if (this.shimmerMat) {
      const phases = evaluateShimmerPhases(this.time);
      this.shimmerMat.uniforms.uPhaseA.value = phases.phaseA;
      this.shimmerMat.uniforms.uPhaseB.value = phases.phaseB;
    }
  }
}
