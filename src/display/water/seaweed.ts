import * as THREE from "three";
import {
  createSeaweedBlades,
  evaluateSeaweedPoint,
  measureSeaweedCoverage,
  SEAWEED_BLADE_SEGMENTS,
  stepSeaweedTime,
  type SeaweedBladeSpec,
  type SeaweedCoverage,
} from "./seaweedMath";
import {
  visibleSizeAtZ,
  type WaterEffect,
  type WaterPalette,
  type WaterViewport,
} from "./types";

const BACK_SEAWEED_Z = -6.8;
const BACK_SEAWEED_RENDER_ORDER = -70;
const FRONT_SEAWEED_Z = 2.05;
const FRONT_SEAWEED_RENDER_ORDER = 300;

const SEAWEED_VERTEX_SHADER = `
attribute float aBladeTint;
varying vec2 vUv;
varying float vTint;
void main() {
  vUv = uv;
  vTint = aBladeTint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SEAWEED_FRAGMENT_SHADER = `
uniform vec3 uBaseColor;
uniform vec3 uTipColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vTint;

void main() {
  float edgeDist = abs(vUv.x - 0.5) * 2.0;
  float edgeSoft = 1.0 - smoothstep(0.72, 1.0, edgeDist);
  float centerVein = 1.0 - smoothstep(0.0, 0.22, edgeDist);
  vec3 col = mix(uBaseColor, uTipColor, smoothstep(0.0, 1.0, vUv.y));
  col *= 0.88 + 0.24 * vTint;
  col += vec3(0.03, 0.06, 0.04) * centerVein * (0.4 + 0.6 * vUv.y);
  float rootFade = smoothstep(0.0, 0.08, vUv.y);
  float tipFade = 1.0 - smoothstep(0.94, 1.0, vUv.y);
  gl_FragColor = vec4(col, uOpacity * edgeSoft * rootFade * tipFade);
}
`;

interface SeaweedLayerResources {
  readonly blades: readonly SeaweedBladeSpec[];
  readonly z: number;
  readonly geometry: THREE.BufferGeometry;
  readonly positionAttr: THREE.BufferAttribute;
  readonly material: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

function buildLayerResources(
  blades: readonly SeaweedBladeSpec[],
  z: number,
  renderOrder: number,
  baseColor: { readonly r: number; readonly g: number; readonly b: number },
  tipColor: { readonly r: number; readonly g: number; readonly b: number },
  opacity: number,
): SeaweedLayerResources {
  const ringsPerBlade = SEAWEED_BLADE_SEGMENTS + 1;
  const vertsPerBlade = ringsPerBlade * 2;
  const totalVerts = blades.length * vertsPerBlade;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const tints = new Float32Array(totalVerts);
  const indices: number[] = [];

  for (let b = 0; b < blades.length; b += 1) {
    const blade = blades[b];
    const baseVert = b * vertsPerBlade;

    for (let r = 0; r < ringsPerBlade; r += 1) {
      const s = r / SEAWEED_BLADE_SEGMENTS;
      const leftVert = baseVert + r * 2;
      const rightVert = leftVert + 1;

      uvs[leftVert * 2] = 0;
      uvs[leftVert * 2 + 1] = s;
      uvs[rightVert * 2] = 1;
      uvs[rightVert * 2 + 1] = s;

      tints[leftVert] = blade.tint;
      tints[rightVert] = blade.tint;

      if (r < SEAWEED_BLADE_SEGMENTS) {
        const nextLeft = leftVert + 2;
        const nextRight = leftVert + 3;
        indices.push(leftVert, rightVert, nextLeft);
        indices.push(rightVert, nextRight, nextLeft);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positionAttr);
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("aBladeTint", new THREE.BufferAttribute(tints, 1));
  geometry.setIndex(indices);

  const material = new THREE.ShaderMaterial({
    vertexShader: SEAWEED_VERTEX_SHADER,
    fragmentShader: SEAWEED_FRAGMENT_SHADER,
    uniforms: {
      uBaseColor: {
        value: new THREE.Vector3(baseColor.r, baseColor.g, baseColor.b),
      },
      uTipColor: {
        value: new THREE.Vector3(tipColor.r, tipColor.g, tipColor.b),
      },
      uOpacity: { value: opacity },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = renderOrder;
  mesh.frustumCulled = false;

  return { blades, z, geometry, positionAttr, material, mesh };
}

export class SeaweedEffect implements WaterEffect {
  readonly name = "seaweed" as const;

  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly allBlades: readonly SeaweedBladeSpec[];
  private readonly backLayer: SeaweedLayerResources;
  private readonly frontLayer: SeaweedLayerResources;

  private view: WaterViewport;
  private time = 0;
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
    this.allBlades = createSeaweedBlades(options.random);

    const backBlades = this.allBlades.filter((b) => b.layer === "back");
    const frontBlades = this.allBlades.filter((b) => b.layer === "front");

    this.group = new THREE.Group();
    this.backLayer = buildLayerResources(
      backBlades,
      BACK_SEAWEED_Z,
      BACK_SEAWEED_RENDER_ORDER,
      palette.seaweedBackBase,
      palette.seaweedBackTip,
      0.74,
    );
    this.frontLayer = buildLayerResources(
      frontBlades,
      FRONT_SEAWEED_Z,
      FRONT_SEAWEED_RENDER_ORDER,
      palette.seaweedFrontBase,
      palette.seaweedFrontTip,
      0.8,
    );

    this.group.add(this.backLayer.mesh);
    this.group.add(this.frontLayer.mesh);
    this.scene.add(this.group);

    this.syncGeometry();
  }

  update(dt: number): void {
    if (this.disposed || this.reducedMotion) {
      return;
    }
    this.time = stepSeaweedTime(this.time, dt);
    this.syncGeometry();
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }
    this.view = { ...view };
    this.syncGeometry();
  }

  setReducedMotion(reduced: boolean): void {
    if (this.disposed || this.reducedMotion === reduced) {
      return;
    }
    this.reducedMotion = reduced;
    this.syncGeometry();
  }

  getCoverage(): SeaweedCoverage {
    return measureSeaweedCoverage(this.allBlades, this.time, {
      swayScale: this.reducedMotion ? 0 : 1,
      aspect: this.view.aspect,
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.scene.remove(this.group);
    this.backLayer.geometry.dispose();
    this.backLayer.material.dispose();
    this.frontLayer.geometry.dispose();
    this.frontLayer.material.dispose();
  }

  private syncGeometry(): void {
    this.syncLayer(this.backLayer);
    this.syncLayer(this.frontLayer);
  }

  private syncLayer(layer: SeaweedLayerResources): void {
    const vis = visibleSizeAtZ(this.view, layer.z);
    const swayScale = this.reducedMotion ? 0 : 1;
    const ringsPerBlade = SEAWEED_BLADE_SEGMENTS + 1;
    const vertsPerBlade = ringsPerBlade * 2;
    const array = layer.positionAttr.array as Float32Array;

    for (let b = 0; b < layer.blades.length; b += 1) {
      const blade = layer.blades[b];
      const baseVert = b * vertsPerBlade;

      for (let r = 0; r < ringsPerBlade; r += 1) {
        const s = r / SEAWEED_BLADE_SEGMENTS;
        const sample = evaluateSeaweedPoint(blade, s, this.time, {
          swayScale,
          aspect: this.view.aspect,
        });

        const leftX = (sample.leftU - 0.5) * vis.width;
        const rightX = (sample.rightU - 0.5) * vis.width;
        const y = (sample.v - 0.5) * vis.height;

        const leftOffset = (baseVert + r * 2) * 3;
        const rightOffset = leftOffset + 3;

        array[leftOffset] = leftX;
        array[leftOffset + 1] = y;
        array[leftOffset + 2] = layer.z;

        array[rightOffset] = rightX;
        array[rightOffset + 1] = y;
        array[rightOffset + 2] = layer.z;
      }
    }

    layer.positionAttr.needsUpdate = true;
  }
}
