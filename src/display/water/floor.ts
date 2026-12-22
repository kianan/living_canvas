import * as THREE from "three";
import {
  backFloorHeightFraction,
  computeStonePlacements,
  createStoneSpecs,
  FLOOR_SEGMENTS,
  floorHeightFraction,
  type StoneSpec,
} from "./floorMath";
import {
  visibleSizeAtZ,
  type WaterEffect,
  type WaterPalette,
  type WaterViewport,
} from "./types";

const BACK_SAND_Z = -7.2;
const BACK_SAND_RENDER_ORDER = -80;
const MAIN_SAND_Z = -6.6;
const MAIN_SAND_RENDER_ORDER = -60;
const STONES_Z = -6.5;
const STONES_RENDER_ORDER = -50;

const SAND_VERTEX_SHADER = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SAND_FRAGMENT_SHADER = `
uniform vec3 uTopColor;
uniform vec3 uBottomColor;
uniform float uOpacity;
varying vec2 vUv;

void main() {
  float t = smoothstep(0.0, 1.0, vUv.y);
  float rim = smoothstep(0.80, 0.96, vUv.y) * 0.06;
  vec3 col = mix(uBottomColor, uTopColor, t) + vec3(rim);
  float edgeAlpha = (1.0 - smoothstep(0.95, 1.0, vUv.y)) * uOpacity;
  gl_FragColor = vec4(col, edgeAlpha);
}
`;

const STONE_VERTEX_SHADER = `
attribute float aShade;
varying vec2 vLocalPos;
varying float vShade;
void main() {
  vLocalPos = position.xy;
  vShade = aShade;
  #ifdef USE_INSTANCING
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`;

const STONE_FRAGMENT_SHADER = `
uniform vec3 uLightColor;
uniform vec3 uDarkColor;
varying vec2 vLocalPos;
varying float vShade;

void main() {
  float r = length(vLocalPos);
  float alpha = 1.0 - smoothstep(0.90, 1.0, r);
  if (alpha <= 0.001) discard;
  float light = clamp(0.55 + vLocalPos.y * 0.42 - vLocalPos.x * 0.14, 0.0, 1.0);
  vec3 baseCol = mix(uDarkColor, uLightColor, mix(0.25, 0.85, vShade));
  vec3 shaded = baseCol * (0.70 + 0.38 * light);
  gl_FragColor = vec4(shaded, alpha * 0.94);
}
`;

export function createSandRibbonGeometry(
  heightFn: (u: number) => number,
): THREE.BufferGeometry {
  const cols = FLOOR_SEGMENTS + 1;
  const positions = new Float32Array(cols * 2 * 3);
  const uvs = new Float32Array(cols * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < cols; i += 1) {
    const t = i / FLOOR_SEGMENTS;
    // Small bleed past 0 and 1 so resizing never exposes side seams.
    const u = -0.02 + t * 1.04;
    const clampedU = Math.max(0, Math.min(1, u));
    const topV = heightFn(clampedU);

    const bottomIdx = i * 2;
    const topIdx = bottomIdx + 1;

    positions[bottomIdx * 3] = u;
    positions[bottomIdx * 3 + 1] = -0.01;
    positions[bottomIdx * 3 + 2] = 0;

    positions[topIdx * 3] = u;
    positions[topIdx * 3 + 1] = topV;
    positions[topIdx * 3 + 2] = 0;

    uvs[bottomIdx * 2] = clampedU;
    uvs[bottomIdx * 2 + 1] = 0;

    uvs[topIdx * 2] = clampedU;
    uvs[topIdx * 2 + 1] = 1;

    if (i < FLOOR_SEGMENTS) {
      const nextBottom = bottomIdx + 2;
      const nextTop = bottomIdx + 3;
      indices.push(bottomIdx, nextBottom, topIdx);
      indices.push(topIdx, nextBottom, nextTop);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export class FloorEffect implements WaterEffect {
  readonly name = "floor" as const;

  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly backSandGeo: THREE.BufferGeometry;
  private readonly backSandMat: THREE.ShaderMaterial;
  private readonly backSandMesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.ShaderMaterial
  >;
  private readonly mainSandGeo: THREE.BufferGeometry;
  private readonly mainSandMat: THREE.ShaderMaterial;
  private readonly mainSandMesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.ShaderMaterial
  >;
  private readonly stones: readonly StoneSpec[];
  private readonly stoneGeo: THREE.CircleGeometry;
  private readonly stoneMat: THREE.ShaderMaterial;
  private readonly stoneMesh: THREE.InstancedMesh<
    THREE.CircleGeometry,
    THREE.ShaderMaterial
  >;

  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyScale = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    palette: Readonly<WaterPalette>,
    view: Readonly<WaterViewport>,
    random?: () => number,
  ) {
    this.scene = scene;
    this.group = new THREE.Group();

    this.backSandGeo = createSandRibbonGeometry(backFloorHeightFraction);
    this.backSandMat = new THREE.ShaderMaterial({
      vertexShader: SAND_VERTEX_SHADER,
      fragmentShader: SAND_FRAGMENT_SHADER,
      uniforms: {
        uTopColor: {
          value: new THREE.Vector3(
            palette.sandBack.r,
            palette.sandBack.g,
            palette.sandBack.b,
          ),
        },
        uBottomColor: {
          value: new THREE.Vector3(
            palette.sandBottom.r,
            palette.sandBottom.g,
            palette.sandBottom.b,
          ),
        },
        uOpacity: { value: 0.78 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.backSandMesh = new THREE.Mesh(this.backSandGeo, this.backSandMat);
    this.backSandMesh.renderOrder = BACK_SAND_RENDER_ORDER;
    this.group.add(this.backSandMesh);

    this.mainSandGeo = createSandRibbonGeometry(floorHeightFraction);
    this.mainSandMat = new THREE.ShaderMaterial({
      vertexShader: SAND_VERTEX_SHADER,
      fragmentShader: SAND_FRAGMENT_SHADER,
      uniforms: {
        uTopColor: {
          value: new THREE.Vector3(
            palette.sandTop.r,
            palette.sandTop.g,
            palette.sandTop.b,
          ),
        },
        uBottomColor: {
          value: new THREE.Vector3(
            palette.sandBottom.r,
            palette.sandBottom.g,
            palette.sandBottom.b,
          ),
        },
        uOpacity: { value: 0.96 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    this.mainSandMesh = new THREE.Mesh(this.mainSandGeo, this.mainSandMat);
    this.mainSandMesh.renderOrder = MAIN_SAND_RENDER_ORDER;
    this.group.add(this.mainSandMesh);

    this.stones = createStoneSpecs(random);
    this.stoneGeo = new THREE.CircleGeometry(1, 28);
    const shades = new Float32Array(this.stones.length);
    for (let i = 0; i < this.stones.length; i += 1) {
      shades[i] = this.stones[i].shade;
    }
    this.stoneGeo.setAttribute(
      "aShade",
      new THREE.InstancedBufferAttribute(shades, 1),
    );

    this.stoneMat = new THREE.ShaderMaterial({
      vertexShader: STONE_VERTEX_SHADER,
      fragmentShader: STONE_FRAGMENT_SHADER,
      uniforms: {
        uLightColor: {
          value: new THREE.Vector3(
            palette.stoneLight.r,
            palette.stoneLight.g,
            palette.stoneLight.b,
          ),
        },
        uDarkColor: {
          value: new THREE.Vector3(
            palette.stoneDark.r,
            palette.stoneDark.g,
            palette.stoneDark.b,
          ),
        },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    this.stoneMesh = new THREE.InstancedMesh(
      this.stoneGeo,
      this.stoneMat,
      this.stones.length,
    );
    this.stoneMesh.renderOrder = STONES_RENDER_ORDER;
    this.stoneMesh.frustumCulled = false;
    this.group.add(this.stoneMesh);

    this.scene.add(this.group);
    this.resize(view);
  }

  update(): void {
    // Sandy floor and stones are calm static geometry.
  }

  resize(view: Readonly<WaterViewport>): void {
    if (this.disposed) {
      return;
    }

    const backVis = visibleSizeAtZ(view, BACK_SAND_Z);
    this.backSandMesh.position.set(
      -backVis.width / 2,
      -backVis.height / 2,
      BACK_SAND_Z,
    );
    this.backSandMesh.scale.set(backVis.width, backVis.height, 1);

    const mainVis = visibleSizeAtZ(view, MAIN_SAND_Z);
    this.mainSandMesh.position.set(
      -mainVis.width / 2,
      -mainVis.height / 2,
      MAIN_SAND_Z,
    );
    this.mainSandMesh.scale.set(mainVis.width, mainVis.height, 1);

    const stonesVis = visibleSizeAtZ(view, STONES_Z);
    const placements = computeStonePlacements(
      this.stones,
      stonesVis.width,
      stonesVis.height,
    );

    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      this.dummyPos.set(p.x, p.y, STONES_Z);
      this.dummyQuat.setFromAxisAngle(this.zAxis, p.rotation);
      this.dummyScale.set(p.radiusX, p.radiusY, 1);
      this.dummyMatrix.compose(
        this.dummyPos,
        this.dummyQuat,
        this.dummyScale,
      );
      this.stoneMesh.setMatrixAt(i, this.dummyMatrix);
    }
    this.stoneMesh.instanceMatrix.needsUpdate = true;
  }

  setReducedMotion(): void {
    // Sandy floor is already still under reduced motion.
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.scene.remove(this.group);
    this.backSandGeo.dispose();
    this.backSandMat.dispose();
    this.mainSandGeo.dispose();
    this.mainSandMat.dispose();
    this.stoneMesh.dispose();
    this.stoneGeo.dispose();
    this.stoneMat.dispose();
  }
}
