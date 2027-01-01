import * as THREE from "three";
import type { DisplayLook } from "../../shared/types";
import {
  BODY_WAVE_SPATIAL_FREQ,
  BODY_WAVE_Y_SCALE,
  BODY_WAVE_Z_SCALE,
  stepWavePhase,
} from "../bodyWave";
import { buildPuffyShape, PUFFY_DEFAULT_GRID_WIDTH } from "../puffyShape";
import { type TextureImageSource } from "../textureScale";
import { type StageItem } from "../stagecraft";
import { turnSpeedFactor } from "../turn";
import {
  FISH_BASE_SIZE,
  PLANE_WIDTH_SEGMENTS,
  BODY_WAVE_PROGRAM_CACHE_KEY,
  PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY,
} from "./constants";
import {
  type BodyWaveUniforms,
  type AlphaGrid,
  type FishEntry,
} from "./fishEntry";

export function computePlaneSize(
  naturalWidth: number,
  naturalHeight: number,
  baseSize: number,
): { width: number; height: number } {
  const aspect =
    naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;
  const safeBaseSize =
    Number.isFinite(baseSize) && baseSize > 0 ? baseSize : 1;
  const extent = FISH_BASE_SIZE * safeBaseSize;

  if (aspect >= 1) {
    return { width: extent, height: extent / aspect };
  }
  return { width: extent * aspect, height: extent };
}

function createBodyWaveMaterial(
  texture: THREE.Texture,
  uniforms: BodyWaveUniforms,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  material.customProgramCacheKey = () => BODY_WAVE_PROGRAM_CACHE_KEY;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWavePhase = uniforms.uWavePhase;
    shader.uniforms.uBend = uniforms.uBend;
    shader.uniforms.uWidth = uniforms.uWidth;
    shader.uniforms.uHeight = uniforms.uHeight;
    shader.uniforms.uNoseDir = uniforms.uNoseDir;
    shader.uniforms.uSwimAxisY = uniforms.uSwimAxisY;
    shader.uniforms.uAnchorBottom = uniforms.uAnchorBottom;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;
uniform float uSwimAxisY;
uniform float uAnchorBottom;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodySX = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcBodySYTop = clamp(0.5 - (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySYBottom = clamp(0.5 + (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySY = mix(lcBodySYTop, lcBodySYBottom, uAnchorBottom);
float lcBodyS = mix(lcBodySX, lcBodySY, uSwimAxisY);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
float lcRefSpan = mix(uWidth, uHeight, uSwimAxisY);
transformed.z += lcWaveOffset * lcRefSpan * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)} * (1.0 - uSwimAxisY);
transformed.x += lcWaveOffset * uWidth * ${BODY_WAVE_Y_SCALE.toFixed(6)} * uSwimAxisY;`,
      );
  };

  return material;
}

function createPuffyBodyWaveMaterial(
  texture: THREE.Texture,
  uniforms: BodyWaveUniforms,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: false,
    alphaTest: 0.5,
    alphaToCoverage: true,
    side: THREE.FrontSide,
    depthWrite: true,
  });

  material.customProgramCacheKey = () => PUFFY_BODY_WAVE_PROGRAM_CACHE_KEY;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWavePhase = uniforms.uWavePhase;
    shader.uniforms.uBend = uniforms.uBend;
    shader.uniforms.uWidth = uniforms.uWidth;
    shader.uniforms.uHeight = uniforms.uHeight;
    shader.uniforms.uNoseDir = uniforms.uNoseDir;
    shader.uniforms.uSwimAxisY = uniforms.uSwimAxisY;
    shader.uniforms.uAnchorBottom = uniforms.uAnchorBottom;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uWavePhase;
uniform float uBend;
uniform float uWidth;
uniform float uHeight;
uniform float uNoseDir;
uniform float uSwimAxisY;
uniform float uAnchorBottom;
varying vec3 vLcWorldNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float lcBodySX = clamp(0.5 - uNoseDir * (position.x / max(uWidth, 0.0001)), 0.0, 1.0);
float lcBodySYTop = clamp(0.5 - (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySYBottom = clamp(0.5 + (position.y / max(uHeight, 0.0001)), 0.0, 1.0);
float lcBodySY = mix(lcBodySYTop, lcBodySYBottom, uAnchorBottom);
float lcBodyS = mix(lcBodySX, lcBodySY, uSwimAxisY);
float lcWaveOffset = uBend * lcBodyS * lcBodyS * sin(uWavePhase - ${BODY_WAVE_SPATIAL_FREQ.toFixed(6)} * lcBodyS);
float lcRefSpan = mix(uWidth, uHeight, uSwimAxisY);
transformed.z += lcWaveOffset * lcRefSpan * ${BODY_WAVE_Z_SCALE.toFixed(6)};
transformed.y += lcWaveOffset * uHeight * ${BODY_WAVE_Y_SCALE.toFixed(6)} * (1.0 - uSwimAxisY);
transformed.x += lcWaveOffset * uWidth * ${BODY_WAVE_Y_SCALE.toFixed(6)} * uSwimAxisY;
vLcWorldNormal = normalize(mat3(modelMatrix) * normal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vLcWorldNormal;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
float lcNormLen = length(vLcWorldNormal);
vec3 lcNormal = lcNormLen > 0.0001 ? vLcWorldNormal / lcNormLen : vec3(0.0, 0.0, 1.0);
vec3 lcLightDir = normalize(vec3(0.12, 0.72, 0.68));
float lcWrap = clamp(dot(lcNormal, lcLightDir) * 0.5 + 0.5, 0.0, 1.0);
float lcCurve = lcWrap * (0.82 + 0.18 * lcWrap);
float lcShade = mix(0.60, 1.0, lcCurve);
diffuseColor.rgb *= lcShade;`,
      );
  };

  return material;
}

function createPuffyGeometry(
  alphaGrid: AlphaGrid,
  width: number,
  height: number,
): { geometry: THREE.BufferGeometry; isFlatFallback: boolean } {
  const shape = buildPuffyShape({
    alpha: alphaGrid.alpha,
    alphaWidth: alphaGrid.alphaWidth,
    alphaHeight: alphaGrid.alphaHeight,
    width,
    height,
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(shape.positions, 3),
  );
  geometry.setAttribute("normal", new THREE.BufferAttribute(shape.normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(shape.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(shape.indices, 1));
  geometry.computeBoundingSphere();

  return { geometry, isFlatFallback: shape.isFlatFallback };
}

export function createFishTexture(source: TextureImageSource): THREE.Texture {
  const texture = new THREE.Texture(source);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function extractAlphaGrid(
  source: TextureImageSource,
  width: number,
  height: number,
  maxDim: number = PUFFY_DEFAULT_GRID_WIDTH,
): AlphaGrid {
  if (width < 2 || height < 2) {
    return { alpha: new Uint8Array(0), alphaWidth: width, alphaHeight: height };
  }

  let targetWidth = width;
  let targetHeight = height;
  if (targetWidth > maxDim || targetHeight > maxDim) {
    const scale = maxDim / Math.max(targetWidth, targetHeight);
    targetWidth = Math.max(2, Math.round(targetWidth * scale));
    targetHeight = Math.max(2, Math.round(targetHeight * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { alpha: new Uint8Array(0), alphaWidth: 0, alphaHeight: 0 };
  }

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, targetWidth, targetHeight).data;
  } catch {
    return { alpha: new Uint8Array(0), alphaWidth: 0, alphaHeight: 0 };
  }

  const alpha = new Uint8Array(targetWidth * targetHeight);
  for (let i = 0; i < alpha.length; i += 1) {
    alpha[i] = data[i * 4 + 3];
  }

  return { alpha, alphaWidth: targetWidth, alphaHeight: targetHeight };
}

export function buildFishRenderables(
  look: DisplayLook,
  alphaGrid: AlphaGrid,
  width: number,
  height: number,
  swimAxis: "x" | "y",
  texture: THREE.Texture,
  waveUniforms: BodyWaveUniforms,
): {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  isPuffyMaterial: boolean;
} {
  if (look === "puffy") {
    const { geometry, isFlatFallback } = createPuffyGeometry(
      alphaGrid,
      width,
      height,
    );
    const material = isFlatFallback
      ? createBodyWaveMaterial(texture, waveUniforms)
      : createPuffyBodyWaveMaterial(texture, waveUniforms);
    return { geometry, material, isPuffyMaterial: !isFlatFallback };
  }

  const widthSegments = swimAxis === "y" ? 1 : PLANE_WIDTH_SEGMENTS;
  const heightSegments = swimAxis === "y" ? PLANE_WIDTH_SEGMENTS : 1;
  const geometry = new THREE.PlaneGeometry(
    width,
    height,
    widthSegments,
    heightSegments,
  );
  const material = createBodyWaveMaterial(texture, waveUniforms);
  return { geometry, material, isPuffyMaterial: false };
}

export function applyMaterialOpacity(entry: FishEntry, opacity: number): void {
  const clamped = Math.max(0, Math.min(1, opacity));
  entry.material.opacity = clamped;

  if (entry.isPuffyMaterial) {
    const shouldFade = clamped > 0.001 && clamped < 0.999;
    if (shouldFade !== entry.isPuffyFading) {
      entry.isPuffyFading = shouldFade;
      if (shouldFade) {
        entry.material.transparent = true;
        entry.material.alphaTest = 0;
        entry.material.depthWrite = false;
      } else {
        entry.material.transparent = false;
        entry.material.alphaTest = 0.5;
        entry.material.depthWrite = true;
      }
      entry.material.needsUpdate = true;
    }
  }
}

export function changeFishLook(entry: FishEntry, nextLook: DisplayLook): void {
  const prevGeometry = entry.geometry;
  const prevMaterial = entry.material;
  const prevOpacity = prevMaterial.opacity;
  const prevDepthTest = prevMaterial.depthTest;
  const { geometry, material, isPuffyMaterial } = buildFishRenderables(
    nextLook,
    entry.alphaGrid,
    entry.width,
    entry.height,
    entry.swimAxis,
    entry.texture,
    entry.waveUniforms,
  );
  entry.geometry = geometry;
  entry.material = material;
  entry.isPuffyMaterial = isPuffyMaterial;
  entry.isPuffyFading = false;
  entry.mesh.geometry = geometry;
  entry.mesh.material = material;
  material.depthTest = prevDepthTest;
  applyMaterialOpacity(entry, prevOpacity);
  prevGeometry.dispose();
  prevMaterial.dispose();
}

export function updateActiveWave(
  entry: FishEntry,
  item: Readonly<StageItem>,
  dt: number,
  reducedMotion: boolean,
): void {
  if (item.phase === "swimming" && entry.motionKind !== "swim") {
    const motionWave = entry.tankAnimal.pose.bodyWave;
    entry.wavePhase = motionWave.phase;
    entry.waveUniforms.uWavePhase.value = entry.wavePhase;
    entry.waveUniforms.uBend.value = entry.bend * motionWave.amplitude;
    entry.waveUniforms.uAnchorBottom.value = motionWave.anchorBottom
      ? 1
      : 0;
  } else {
    const effectiveSpeed =
      item.phase === "swimming"
        ? entry.swimmer.speed *
          turnSpeedFactor(entry.swimmer.turnProgress)
        : 0.7;
    if (!reducedMotion) {
      entry.wavePhase = stepWavePhase(
        entry.wavePhase,
        effectiveSpeed,
        dt,
      );
    }
    entry.waveUniforms.uWavePhase.value = entry.wavePhase;
    entry.waveUniforms.uBend.value = reducedMotion ? 0 : entry.bend;
  }
}

export function updateLeavingWave(
  entry: FishEntry,
  dt: number,
  reducedMotion: boolean,
): void {
  if (!reducedMotion) {
    entry.wavePhase = stepWavePhase(
      entry.wavePhase,
      entry.swimmer.speed * 1.8,
      dt,
    );
  }
  entry.waveUniforms.uWavePhase.value = entry.wavePhase;
  entry.waveUniforms.uBend.value = reducedMotion ? 0 : entry.bend;
}
