export const PUFFY_DEFAULT_GRID_WIDTH = 96;
export const PUFFY_MAX_TRIANGLES = 6000;
/** Target peak total thickness (front-to-back = 2 * maxZ) relative to drawing height. */
export const PUFFY_MAX_THICKNESS_RATIO = 0.22;

const ALPHA_THRESHOLD = 0.5;
const INITIAL_MESH_MAX_DIM = 52;
const POISSON_ITERATIONS = 40;
const POISSON_OMEGA = 1.65;
const PILLOW_REF_SCALE_RATIO = 0.125;
const EDGE_T_EPSILON = 0.05;
/** The body reaches this many cells past the drawing; the drawing's own alpha cuts the edge. */
const GROW_CELLS = 2.2;
/** Flat rim, like the seam of a plush toy: keeps the outline crisp and unstretched. */
const SEAM_FLAT_CELLS = 1.3;
const SEAM_FULL_CELLS = 5;
const FLAT_FALLBACK_SEGMENTS_X = 8;

export interface PuffyShapeInput {
  /** Alpha values in [0, 255], row-major, top-to-bottom (length >= alphaWidth * alphaHeight). */
  readonly alpha: Uint8Array | Uint8ClampedArray;
  /** Width of the input alpha grid in pixels. */
  readonly alphaWidth: number;
  /** Height of the input alpha grid in pixels. */
  readonly alphaHeight: number;
  /** World-space width of the drawing. Defaults to 1. */
  readonly width?: number;
  /** World-space height of the drawing. Defaults to 1. */
  readonly height?: number;
  /** Maximum working grid dimension for the alpha/height field. Defaults to 96. */
  readonly maxGridWidth?: number;
}

export interface PuffyShapeGeometry {
  /** Interleaved XYZ vertex positions, length = vertexCount * 3. */
  readonly positions: Float32Array;
  /** Interleaved unit XYZ outward vertex normals, length = vertexCount * 3. */
  readonly normals: Float32Array;
  /** Interleaved UV texture coordinates in [0, 1], length = vertexCount * 2. */
  readonly uvs: Float32Array;
  /** Triangle indices (CCW outward winding), length = triangleCount * 3. */
  readonly indices: Uint32Array;
  /** True when the input was empty or degenerate and a flat fallback shape was returned. */
  readonly isFlatFallback: boolean;
  /** Peak half-thickness (`max |z|`) in world units. */
  readonly maxZ: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function buildFlatFallback(width: number, height: number): PuffyShapeGeometry {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1;
  const safeH = Number.isFinite(height) && height > 0 ? height : 1;
  const segX = FLAT_FALLBACK_SEGMENTS_X;
  const cols = segX + 1;
  const vertexCount = cols * 2;
  const triangleCount = segX * 2;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(triangleCount * 3);

  for (let i = 0; i <= segX; i += 1) {
    const u = i / segX;
    const x = (u - 0.5) * safeW;

    // Bottom vertex (v = 0, y = -safeH / 2)
    const bi = i * 2;
    positions[bi * 3] = x;
    positions[bi * 3 + 1] = -safeH * 0.5;
    positions[bi * 3 + 2] = 0;
    normals[bi * 3] = 0;
    normals[bi * 3 + 1] = 0;
    normals[bi * 3 + 2] = 1;
    uvs[bi * 2] = u;
    uvs[bi * 2 + 1] = 0;

    // Top vertex (v = 1, y = +safeH / 2)
    const ti = bi + 1;
    positions[ti * 3] = x;
    positions[ti * 3 + 1] = safeH * 0.5;
    positions[ti * 3 + 2] = 0;
    normals[ti * 3] = 0;
    normals[ti * 3 + 1] = 0;
    normals[ti * 3 + 2] = 1;
    uvs[ti * 2] = u;
    uvs[ti * 2 + 1] = 1;
  }

  let idx = 0;
  for (let i = 0; i < segX; i += 1) {
    const bl = i * 2;
    const tl = bl + 1;
    const br = bl + 2;
    const tr = bl + 3;

    indices[idx++] = bl;
    indices[idx++] = br;
    indices[idx++] = tr;

    indices[idx++] = bl;
    indices[idx++] = tr;
    indices[idx++] = tl;
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    isFlatFallback: true,
    maxZ: 0,
  };
}

/**
 * Downscales (or copies) input alpha into a 1-pixel zero-padded normalized
 * Float32Array of size `(gw + 2) * (gh + 2)`.
 */
function buildPaddedAlphaGrid(
  alpha: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  gw: number,
  gh: number,
): { padded: Float32Array; opaqueCount: number } {
  const pw = gw + 2;
  const ph = gh + 2;
  const padded = new Float32Array(pw * ph);
  let opaqueCount = 0;

  if (srcW === gw && srcH === gh) {
    for (let y = 0; y < gh; y += 1) {
      const srcRow = y * srcW;
      const dstRow = (y + 1) * pw + 1;
      for (let x = 0; x < gw; x += 1) {
        const a = alpha[srcRow + x] / 255;
        padded[dstRow + x] = a;
        if (a >= ALPHA_THRESHOLD) {
          opaqueCount += 1;
        }
      }
    }
    return { padded, opaqueCount };
  }

  const scaleX = srcW / gw;
  const scaleY = srcH / gh;

  for (let y = 0; y < gh; y += 1) {
    const y0 = Math.floor(y * scaleY);
    const y1 = Math.max(y0 + 1, Math.min(srcH, Math.ceil((y + 1) * scaleY)));
    const dstRow = (y + 1) * pw + 1;

    for (let x = 0; x < gw; x += 1) {
      const x0 = Math.floor(x * scaleX);
      const x1 = Math.max(x0 + 1, Math.min(srcW, Math.ceil((x + 1) * scaleX)));

      let sum = 0;
      let count = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        const srcRow = sy * srcW;
        for (let sx = x0; sx < x1; sx += 1) {
          sum += alpha[srcRow + sx];
          count += 1;
        }
      }

      const a = count > 0 ? sum / (count * 255) : 0;
      padded[dstRow + x] = a;
      if (a >= ALPHA_THRESHOLD) {
        opaqueCount += 1;
      }
    }
  }

  return { padded, opaqueCount };
}

/**
 * 1D Felzenszwalb-Huttenlocher exact squared Euclidean distance transform.
 */
function edt1d(
  f: Float64Array,
  out: Float64Array,
  n: number,
  stepSq: number,
  v: Int32Array,
  z: Float64Array,
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;

  for (let q = 1; q < n; q += 1) {
    let r = v[k];
    let s =
      (f[q] + stepSq * q * q - (f[r] + stepSq * r * r)) /
      (2 * stepSq * (q - r));
    while (s <= z[k] && k > 0) {
      k -= 1;
      r = v[k];
      s =
        (f[q] + stepSq * q * q - (f[r] + stepSq * r * r)) /
        (2 * stepSq * (q - r));
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }

  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) {
      k += 1;
    }
    const r = v[k];
    const diff = q - r;
    out[q] = stepSq * diff * diff + f[r];
  }
}

/**
 * Exact 2D Euclidean distance transform to the nearest outside (`alpha < 0.5`) pixel.
 */
function computeDistanceField(
  paddedAlpha: Float32Array,
  pw: number,
  ph: number,
  dx: number,
  dy: number,
): Float32Array {
  const total = pw * ph;
  const diagSq = pw * dx * (pw * dx) + ph * dy * (ph * dy);
  const inf = Math.max(1, diagSq) * 1e6;

  const grid = new Float64Array(total);
  for (let i = 0; i < total; i += 1) {
    grid[i] = paddedAlpha[i] >= ALPHA_THRESHOLD ? inf : 0;
  }

  const maxDim = Math.max(pw, ph);
  const lineIn = new Float64Array(maxDim);
  const lineOut = new Float64Array(maxDim);
  const v = new Int32Array(maxDim);
  const z = new Float64Array(maxDim + 1);

  // Pass 1: columns (along Y)
  const dySq = dy * dy;
  for (let x = 0; x < pw; x += 1) {
    for (let y = 0; y < ph; y += 1) {
      lineIn[y] = grid[y * pw + x];
    }
    edt1d(lineIn, lineOut, ph, dySq, v, z);
    for (let y = 0; y < ph; y += 1) {
      grid[y * pw + x] = lineOut[y];
    }
  }

  // Pass 2: rows (along X)
  const dxSq = dx * dx;
  const dist = new Float32Array(total);
  for (let y = 0; y < ph; y += 1) {
    const row = y * pw;
    for (let x = 0; x < pw; x += 1) {
      lineIn[x] = grid[row + x];
    }
    edt1d(lineIn, lineOut, pw, dxSq, v, z);
    for (let x = 0; x < pw; x += 1) {
      const d2 = lineOut[x];
      dist[row + x] = d2 > 0 && d2 < inf * 0.5 ? Math.sqrt(d2) : 0;
    }
  }

  return dist;
}

/**
 * Computes a smooth pillow height field via Poisson membrane inflation (`-∇²φ = 1`
 * inside the silhouette, `φ = 0` outside), warm-started from the Euclidean distance
 * field and mapped through a smooth pillow saturation curve.
 */
function computePillowHeightField(
  paddedAlpha: Float32Array,
  distField: Float32Array,
  pw: number,
  ph: number,
  dx: number,
  dy: number,
  height: number,
): Float32Array {
  const total = pw * ph;
  const phi = new Float32Array(total);
  const activeIndices: number[] = [];

  for (let y = 1; y < ph - 1; y += 1) {
    const row = y * pw;
    for (let x = 1; x < pw - 1; x += 1) {
      const idx = row + x;
      if (paddedAlpha[idx] >= ALPHA_THRESHOLD) {
        const d = distField[idx];
        phi[idx] = 0.3 * d * d;
        activeIndices.push(idx);
      }
    }
  }

  const invDx2 = 1 / (dx * dx);
  const invDy2 = 1 / (dy * dy);
  const invDenom = 1 / (2 * (invDx2 + invDy2));
  const activeCount = activeIndices.length;

  for (let iter = 0; iter < POISSON_ITERATIONS; iter += 1) {
    for (let i = 0; i < activeCount; i += 1) {
      const idx = activeIndices[i];
      const target =
        ((phi[idx - 1] + phi[idx + 1]) * invDx2 +
          (phi[idx - pw] + phi[idx + pw]) * invDy2 +
          1) *
        invDenom;
      const updated = phi[idx] + POISSON_OMEGA * (target - phi[idx]);
      phi[idx] = updated > 0 ? updated : 0;
    }
  }

  const maxHalfZ = 0.5 * PUFFY_MAX_THICKNESS_RATIO * height;
  const refScale = Math.max(1e-6, PILLOW_REF_SCALE_RATIO * height);
  const heightField = new Float32Array(total);

  for (let i = 0; i < activeCount; i += 1) {
    const idx = activeIndices[i];
    const hRaw = Math.sqrt(phi[idx]);
    heightField[idx] = maxHalfZ * Math.tanh(hRaw / refScale);
  }

  return heightField;
}

/**
 * Mask for the mesh: the drawing plus a small margin, so that the coarse mesh
 * edge never cuts through the outline.
 */
function growMask(
  paddedAlpha: Float32Array,
  pw: number,
  ph: number,
  dx: number,
  dy: number,
): Float32Array {
  const outside = paddedAlpha.map((a) => (a >= ALPHA_THRESHOLD ? 0 : 1));
  const distance = computeDistanceField(outside, pw, ph, dx, dy);
  const cell = Math.max(dx, dy);
  return paddedAlpha.map((a, i) =>
    a >= ALPHA_THRESHOLD
      ? 1
      : clamp(ALPHA_THRESHOLD + GROW_CELLS - distance[i] / cell, 0, 1),
  );
}

/** Presses the body flat along its edge and lets it rise smoothly from there. */
function pressSeam(
  heightField: Float32Array,
  distField: Float32Array,
  cell: number,
): Float32Array {
  return heightField.map((h, i) => {
    const t = clamp(
      (distField[i] / cell - SEAM_FLAT_CELLS) /
        (SEAM_FULL_CELLS - SEAM_FLAT_CELLS),
      0,
      1,
    );
    return h * t * t * (3 - 2 * t);
  });
}

function sampleBilinear(
  grid: Float32Array,
  pw: number,
  ph: number,
  fx: number,
  fy: number,
): number {
  const cx = clamp(fx, 0, pw - 1);
  const cy = clamp(fy, 0, ph - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(pw - 1, x0 + 1);
  const y1 = Math.min(ph - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const row0 = y0 * pw;
  const row1 = y1 * pw;
  const v00 = grid[row0 + x0];
  const v10 = grid[row0 + x1];
  const v01 = grid[row1 + x0];
  const v11 = grid[row1 + x1];

  const top = v00 + (v10 - v00) * tx;
  const bottom = v01 + (v11 - v01) * tx;
  return top + (bottom - top) * ty;
}

interface SampledMeshGrid {
  readonly mw: number;
  readonly mh: number;
  readonly mpw: number;
  readonly mph: number;
  readonly mask: Float32Array;
  readonly height: Float32Array;
}

function sampleMeshGrid(
  paddedAlpha: Float32Array,
  heightField: Float32Array,
  gw: number,
  gh: number,
  mw: number,
  mh: number,
): SampledMeshGrid {
  const pw = gw + 2;
  const ph = gh + 2;
  const mpw = mw + 2;
  const mph = mh + 2;
  const total = mpw * mph;
  const mask = new Float32Array(total);
  const height = new Float32Array(total);

  // Border nodes stay outside so every silhouette closes cleanly at z = 0.
  mask.fill(-ALPHA_THRESHOLD);

  const exactCopy = mw === gw && mh === gh;

  for (let my = 1; my <= mh; my += 1) {
    const dstRow = my * mpw;
    const srcY = ((my - 0.5) / mh) * gh + 0.5;
    for (let mx = 1; mx <= mw; mx += 1) {
      const dstIdx = dstRow + mx;
      let alphaVal: number;
      let hVal: number;
      if (exactCopy) {
        const srcIdx = my * pw + mx;
        alphaVal = paddedAlpha[srcIdx];
        hVal = heightField[srcIdx];
      } else {
        const srcX = ((mx - 0.5) / mw) * gw + 0.5;
        alphaVal = sampleBilinear(paddedAlpha, pw, ph, srcX, srcY);
        hVal = sampleBilinear(heightField, pw, ph, srcX, srcY);
      }

      const m = alphaVal - ALPHA_THRESHOLD;
      mask[dstIdx] = m;
      height[dstIdx] = m > 0 ? Math.max(0, hVal) : 0;
    }
  }

  return { mw, mh, mpw, mph, mask, height };
}

function countMeshTriangles(grid: SampledMeshGrid): number {
  const { mpw, mph, mask } = grid;
  let frontTris = 0;

  for (let cy = 0; cy < mph - 1; cy += 1) {
    const rowTop = cy * mpw;
    const rowBot = rowTop + mpw;
    for (let cx = 0; cx < mpw - 1; cx += 1) {
      const m0 = mask[rowBot + cx]; // BL
      const m1 = mask[rowBot + cx + 1]; // BR
      const m2 = mask[rowTop + cx + 1]; // TR
      const m3 = mask[rowTop + cx]; // TL

      const bits =
        (m0 > 0 ? 1 : 0) |
        (m1 > 0 ? 2 : 0) |
        (m2 > 0 ? 4 : 0) |
        (m3 > 0 ? 8 : 0);

      switch (bits) {
        case 0:
          break;
        case 1:
        case 2:
        case 4:
        case 8:
          frontTris += 1;
          break;
        case 3:
        case 6:
        case 9:
        case 12:
        case 15:
          frontTris += 2;
          break;
        case 7:
        case 11:
        case 13:
        case 14:
          frontTris += 3;
          break;
        case 5:
        case 10:
          frontTris += m0 + m1 + m2 + m3 > 0 ? 4 : 2;
          break;
      }
    }
  }

  return frontTris * 2;
}

function triangulatePuffyGrid(
  grid: SampledMeshGrid,
  width: number,
  height: number,
): PuffyShapeGeometry {
  const { mw, mh, mpw, mph, mask, height: hGrid } = grid;
  const nodeCount = mpw * mph;

  const frontCornerVert = new Int32Array(nodeCount).fill(-1);
  const horizEdgeVert = new Int32Array(nodeCount).fill(-1);
  const vertEdgeVert = new Int32Array(nodeCount).fill(-1);

  const posList: number[] = [];
  const uvList: number[] = [];
  const backOfVert: number[] = [];
  const idxList: number[] = [];
  let maxZ = 0;

  function addVertex(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
  ): number {
    const id = posList.length / 3;
    posList.push(x, y, z);
    uvList.push(u, v);
    backOfVert.push(id);
    return id;
  }

  function getCornerVert(gx: number, gy: number): number {
    const nodeIdx = gy * mpw + gx;
    const existing = frontCornerVert[nodeIdx];
    if (existing !== -1) {
      return existing;
    }

    const u = clamp((gx - 0.5) / mw, 0, 1);
    const v = clamp(1 - (gy - 0.5) / mh, 0, 1);
    const x = (u - 0.5) * width;
    const y = (v - 0.5) * height;
    const z = hGrid[nodeIdx];
    if (z > maxZ) {
      maxZ = z;
    }

    const frontId = addVertex(x, y, z, u, v);
    const backId = addVertex(x, y, -z, u, v);
    backOfVert[frontId] = backId;
    frontCornerVert[nodeIdx] = frontId;
    return frontId;
  }

  function getHorizEdgeVert(ex: number, ey: number): number {
    const edgeIdx = ey * mpw + ex;
    const existing = horizEdgeVert[edgeIdx];
    if (existing !== -1) {
      return existing;
    }

    const m0 = mask[edgeIdx];
    const m1 = mask[edgeIdx + 1];
    let gx: number;
    let gxUv: number;
    if (m0 > 0) {
      const t = clamp(m0 / (m0 - m1), EDGE_T_EPSILON, 1 - EDGE_T_EPSILON);
      gx = ex + t;
      gxUv = ex + t;
    } else {
      const t = clamp(m1 / (m1 - m0), EDGE_T_EPSILON, 1 - EDGE_T_EPSILON);
      gx = ex + 1 - t;
      gxUv = ex + 1 - t;
    }

    const uPos = clamp((gx - 0.5) / mw, 0, 1);
    const vPos = clamp(1 - (ey - 0.5) / mh, 0, 1);
    const uTex = clamp((gxUv - 0.5) / mw, 0, 1);
    const x = (uPos - 0.5) * width;
    const y = (vPos - 0.5) * height;

    const vertId = addVertex(x, y, 0, uTex, vPos);
    horizEdgeVert[edgeIdx] = vertId;
    return vertId;
  }

  function getVertEdgeVert(ex: number, ey: number): number {
    const edgeIdx = ey * mpw + ex;
    const existing = vertEdgeVert[edgeIdx];
    if (existing !== -1) {
      return existing;
    }

    const m0 = mask[edgeIdx];
    const m1 = mask[edgeIdx + mpw];
    let gy: number;
    let gyUv: number;
    if (m0 > 0) {
      const t = clamp(m0 / (m0 - m1), EDGE_T_EPSILON, 1 - EDGE_T_EPSILON);
      gy = ey + t;
      gyUv = ey + t;
    } else {
      const t = clamp(m1 / (m1 - m0), EDGE_T_EPSILON, 1 - EDGE_T_EPSILON);
      gy = ey + 1 - t;
      gyUv = ey + 1 - t;
    }

    const uPos = clamp((ex - 0.5) / mw, 0, 1);
    const vPos = clamp(1 - (gy - 0.5) / mh, 0, 1);
    const vTex = clamp(1 - (gyUv - 0.5) / mh, 0, 1);
    const x = (uPos - 0.5) * width;
    const y = (vPos - 0.5) * height;

    const vertId = addVertex(x, y, 0, uPos, vTex);
    vertEdgeVert[edgeIdx] = vertId;
    return vertId;
  }

  function emitDoubleSidedTri(a: number, b: number, c: number): void {
    // Front face (CCW looking from +Z)
    idxList.push(a, b, c);
    // Mirrored back face (CCW looking from -Z; boundary vertices share indices)
    idxList.push(backOfVert[a], backOfVert[c], backOfVert[b]);
  }

  function emitFan(poly: readonly number[]): void {
    const v0 = poly[0];
    for (let i = 1; i < poly.length - 1; i += 1) {
      emitDoubleSidedTri(v0, poly[i], poly[i + 1]);
    }
  }

  for (let cy = 0; cy < mph - 1; cy += 1) {
    const rowTop = cy * mpw;
    const rowBot = rowTop + mpw;
    for (let cx = 0; cx < mpw - 1; cx += 1) {
      const m0 = mask[rowBot + cx]; // BL
      const m1 = mask[rowBot + cx + 1]; // BR
      const m2 = mask[rowTop + cx + 1]; // TR
      const m3 = mask[rowTop + cx]; // TL

      const bits =
        (m0 > 0 ? 1 : 0) |
        (m1 > 0 ? 2 : 0) |
        (m2 > 0 ? 4 : 0) |
        (m3 > 0 ? 8 : 0);

      if (bits === 0) {
        continue;
      }

      if (bits === 15) {
        const c0 = getCornerVert(cx, cy + 1);
        const c1 = getCornerVert(cx + 1, cy + 1);
        const c2 = getCornerVert(cx + 1, cy);
        const c3 = getCornerVert(cx, cy);
        emitDoubleSidedTri(c0, c1, c2);
        emitDoubleSidedTri(c0, c2, c3);
        continue;
      }

      const c0 = (bits & 1) !== 0 ? getCornerVert(cx, cy + 1) : -1;
      const c1 = (bits & 2) !== 0 ? getCornerVert(cx + 1, cy + 1) : -1;
      const c2 = (bits & 4) !== 0 ? getCornerVert(cx + 1, cy) : -1;
      const c3 = (bits & 8) !== 0 ? getCornerVert(cx, cy) : -1;

      const e0 =
        ((bits & 1) !== 0) !== ((bits & 2) !== 0)
          ? getHorizEdgeVert(cx, cy + 1)
          : -1;
      const e1 =
        ((bits & 2) !== 0) !== ((bits & 4) !== 0)
          ? getVertEdgeVert(cx + 1, cy)
          : -1;
      const e2 =
        ((bits & 4) !== 0) !== ((bits & 8) !== 0)
          ? getHorizEdgeVert(cx, cy)
          : -1;
      const e3 =
        ((bits & 8) !== 0) !== ((bits & 1) !== 0)
          ? getVertEdgeVert(cx, cy)
          : -1;

      switch (bits) {
        case 1:
          emitDoubleSidedTri(e3, c0, e0);
          break;
        case 2:
          emitDoubleSidedTri(e0, c1, e1);
          break;
        case 3:
          emitFan([e3, c0, c1, e1]);
          break;
        case 4:
          emitDoubleSidedTri(e1, c2, e2);
          break;
        case 5: {
          if (m0 + m1 + m2 + m3 > 0) {
            emitFan([c0, e0, e1, c2, e2, e3]);
          } else {
            emitDoubleSidedTri(e3, c0, e0);
            emitDoubleSidedTri(e1, c2, e2);
          }
          break;
        }
        case 6:
          emitFan([e0, c1, c2, e2]);
          break;
        case 7:
          emitFan([e3, c0, c1, c2, e2]);
          break;
        case 8:
          emitDoubleSidedTri(e2, c3, e3);
          break;
        case 9:
          emitFan([e2, c3, c0, e0]);
          break;
        case 10: {
          if (m0 + m1 + m2 + m3 > 0) {
            emitFan([c1, e1, e2, c3, e3, e0]);
          } else {
            emitDoubleSidedTri(e0, c1, e1);
            emitDoubleSidedTri(e2, c3, e3);
          }
          break;
        }
        case 11:
          emitFan([e2, c3, c0, c1, e1]);
          break;
        case 12:
          emitFan([e1, c2, c3, e3]);
          break;
        case 13:
          emitFan([e1, c2, c3, c0, e0]);
          break;
        case 14:
          emitFan([e0, c1, c2, c3, e3]);
          break;
      }
    }
  }

  if (idxList.length === 0) {
    return buildFlatFallback(width, height);
  }

  const positions = new Float32Array(posList);
  const uvs = new Float32Array(uvList);
  const indices = new Uint32Array(idxList);
  const normals = new Float32Array(positions.length);

  // Accumulate area-weighted face normals onto vertices.
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3;
    const ib = indices[i + 1] * 3;
    const ic = indices[i + 2] * 3;

    const ax = positions[ia];
    const ay = positions[ia + 1];
    const az = positions[ia + 2];

    const abx = positions[ib] - ax;
    const aby = positions[ib + 1] - ay;
    const abz = positions[ib + 2] - az;

    const acx = positions[ic] - ax;
    const acy = positions[ic + 1] - ay;
    const acz = positions[ic + 2] - az;

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[ia] += nx;
    normals[ia + 1] += ny;
    normals[ia + 2] += nz;

    normals[ib] += nx;
    normals[ib + 1] += ny;
    normals[ib + 2] += nz;

    normals[ic] += nx;
    normals[ic + 1] += ny;
    normals[ic + 2] += nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const nx = normals[i];
    const ny = normals[i + 1];
    const nz = normals[i + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      normals[i] = nx / len;
      normals[i + 1] = ny / len;
      normals[i + 2] = nz / len;
    } else {
      normals[i] = 0;
      normals[i + 1] = 0;
      normals[i + 2] = 1;
    }
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    isFlatFallback: false,
    maxZ,
  };
}

/**
 * Pure 3D cushion/pillow mesh builder from a drawing's alpha channel.
 * Produces a watertight closed front+back mesh following the silhouette outline
 * (including holes and separate parts), capped at `PUFFY_MAX_TRIANGLES`.
 */
export function buildPuffyShape(input: PuffyShapeInput): PuffyShapeGeometry {
  const width =
    input.width !== undefined &&
    Number.isFinite(input.width) &&
    input.width > 0
      ? input.width
      : 1;
  const height =
    input.height !== undefined &&
    Number.isFinite(input.height) &&
    input.height > 0
      ? input.height
      : 1;

  const srcW = Math.floor(input.alphaWidth);
  const srcH = Math.floor(input.alphaHeight);
  if (
    !Number.isFinite(srcW) ||
    !Number.isFinite(srcH) ||
    srcW < 2 ||
    srcH < 2 ||
    input.alpha.length < srcW * srcH
  ) {
    return buildFlatFallback(width, height);
  }

  const maxDim = Math.max(
    2,
    Math.round(
      input.maxGridWidth !== undefined &&
        Number.isFinite(input.maxGridWidth) &&
        input.maxGridWidth >= 2
        ? input.maxGridWidth
        : PUFFY_DEFAULT_GRID_WIDTH,
    ),
  );

  let gw = srcW;
  let gh = srcH;
  if (gw > maxDim || gh > maxDim) {
    const scale = maxDim / Math.max(gw, gh);
    gw = Math.max(2, Math.round(gw * scale));
    gh = Math.max(2, Math.round(gh * scale));
  }

  const { padded: paddedAlpha, opaqueCount } = buildPaddedAlphaGrid(
    input.alpha,
    srcW,
    srcH,
    gw,
    gh,
  );
  if (opaqueCount === 0) {
    return buildFlatFallback(width, height);
  }

  const pw = gw + 2;
  const ph = gh + 2;
  const dx = width / gw;
  const dy = height / gh;

  const distField = computeDistanceField(paddedAlpha, pw, ph, dx, dy);
  const heightField = pressSeam(
    computePillowHeightField(paddedAlpha, distField, pw, ph, dx, dy, height),
    distField,
    Math.max(dx, dy),
  );
  const meshMask = growMask(paddedAlpha, pw, ph, dx, dy);

  // Choose the finest mesh grid whose triangle count stays within PUFFY_MAX_TRIANGLES.
  let mw = gw;
  let mh = gh;
  if (mw > INITIAL_MESH_MAX_DIM || mh > INITIAL_MESH_MAX_DIM) {
    const scale = INITIAL_MESH_MAX_DIM / Math.max(mw, mh);
    mw = Math.max(2, Math.round(mw * scale));
    mh = Math.max(2, Math.round(mh * scale));
  }

  let sampled = sampleMeshGrid(meshMask, heightField, gw, gh, mw, mh);
  let triCount = countMeshTriangles(sampled);

  while (triCount > PUFFY_MAX_TRIANGLES && (mw > 2 || mh > 2)) {
    const ratio = Math.sqrt((PUFFY_MAX_TRIANGLES * 0.92) / triCount);
    const nextMw = Math.max(2, Math.min(mw - 1, Math.floor(mw * ratio)));
    const nextMh = Math.max(2, Math.min(mh - 1, Math.floor(mh * ratio)));
    if (nextMw === mw && nextMh === mh) {
      break;
    }
    mw = nextMw;
    mh = nextMh;
    sampled = sampleMeshGrid(meshMask, heightField, gw, gh, mw, mh);
    triCount = countMeshTriangles(sampled);
  }

  if (triCount === 0) {
    return buildFlatFallback(width, height);
  }

  return triangulatePuffyGrid(sampled, width, height);
}
