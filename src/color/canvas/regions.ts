export const OUTLINE_ALPHA_THRESHOLD = 128;
export const MIN_REGION_AREA = 60;
export const DEFAULT_BLEED_RADIUS = 6;
export const DEFAULT_SNAP_RADIUS = 28;

export interface LabelRegionsInput {
  readonly outlineAlpha: ArrayLike<number>;
  readonly insideAlpha: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
}

export interface RegionBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface RegionInfo {
  readonly id: number;
  readonly area: number;
  readonly bounds: RegionBounds;
}

export interface RegionMap {
  readonly width: number;
  readonly height: number;
  readonly labels: Uint32Array;
  readonly count: number;
  readonly regions: readonly RegionInfo[];
}

export interface ExpandedRegionMap {
  readonly width: number;
  readonly height: number;
  readonly labels: Uint32Array;
  readonly bounds: readonly RegionBounds[];
}

const NEIGHBOR_DX = [-1, 1, 0, 0, -1, 1, -1, 1] as const;
const NEIGHBOR_DY = [0, 0, -1, 1, -1, -1, 1, 1] as const;

/**
 * Labels 4-connected regions inside the silhouette whose outline alpha is
 * strictly under 128. Regions smaller than 60 pixels are ignored (labeled 0).
 * Iterative (no recursion) so full 1024×1024 areas never overflow the stack.
 */
export function labelRegions({
  outlineAlpha,
  insideAlpha,
  width,
  height,
}: LabelRegionsInput): RegionMap {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return {
      width: Math.max(0, Math.floor(width)),
      height: Math.max(0, Math.floor(height)),
      labels: new Uint32Array(0),
      count: 0,
      regions: [],
    };
  }

  const total = width * height;
  if (outlineAlpha.length < total) {
    throw new RangeError(
      `outlineAlpha buffer too short: expected at least ${total} values, got ${outlineAlpha.length}`,
    );
  }
  if (insideAlpha.length < total) {
    throw new RangeError(
      `insideAlpha buffer too short: expected at least ${total} values, got ${insideAlpha.length}`,
    );
  }

  const labels = new Uint32Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const regions: RegionInfo[] = [];

  for (let startIdx = 0; startIdx < total; startIdx += 1) {
    if (
      visited[startIdx] !== 0 ||
      insideAlpha[startIdx] <= 0 ||
      outlineAlpha[startIdx] >= OUTLINE_ALPHA_THRESHOLD
    ) {
      continue;
    }

    let head = 0;
    let tail = 0;
    visited[startIdx] = 1;
    queue[tail] = startIdx;
    tail += 1;

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    while (head < tail) {
      const idx = queue[head];
      head += 1;

      const y = (idx / width) | 0;
      const x = idx - y * width;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const left = idx - 1;
        if (
          visited[left] === 0 &&
          insideAlpha[left] > 0 &&
          outlineAlpha[left] < OUTLINE_ALPHA_THRESHOLD
        ) {
          visited[left] = 1;
          queue[tail] = left;
          tail += 1;
        }
      }

      if (x + 1 < width) {
        const right = idx + 1;
        if (
          visited[right] === 0 &&
          insideAlpha[right] > 0 &&
          outlineAlpha[right] < OUTLINE_ALPHA_THRESHOLD
        ) {
          visited[right] = 1;
          queue[tail] = right;
          tail += 1;
        }
      }

      if (y > 0) {
        const up = idx - width;
        if (
          visited[up] === 0 &&
          insideAlpha[up] > 0 &&
          outlineAlpha[up] < OUTLINE_ALPHA_THRESHOLD
        ) {
          visited[up] = 1;
          queue[tail] = up;
          tail += 1;
        }
      }

      if (y + 1 < height) {
        const down = idx + width;
        if (
          visited[down] === 0 &&
          insideAlpha[down] > 0 &&
          outlineAlpha[down] < OUTLINE_ALPHA_THRESHOLD
        ) {
          visited[down] = 1;
          queue[tail] = down;
          tail += 1;
        }
      }
    }

    if (tail >= MIN_REGION_AREA) {
      const id = regions.length + 1;
      for (let k = 0; k < tail; k += 1) {
        labels[queue[k]] = id;
      }
      regions.push({
        id,
        area: tail,
        bounds: { minX, minY, maxX, maxY },
      });
    }
  }

  return {
    width,
    height,
    labels,
    count: regions.length,
    regions,
  };
}

/**
 * Expands every labeled region into surrounding non-region pixels inside the
 * silhouette (typically under outline strokes) up to `radius` pixels using
 * multi-source Euclidean Voronoi propagation. Regions meet at the midline
 * under separating lines, so a fill never crosses into a neighboring region
 * and never leaves the silhouette.
 */
export function expandRegions(
  regionMap: RegionMap,
  insideAlpha: ArrayLike<number>,
  radius: number = DEFAULT_BLEED_RADIUS,
): ExpandedRegionMap {
  const { width, height, labels, count, regions } = regionMap;
  const total = width * height;
  const expanded = new Uint32Array(labels);

  if (count === 0 || total === 0 || !Number.isFinite(radius) || radius <= 0) {
    return {
      width,
      height,
      labels: expanded,
      bounds: regions.map((region) => region.bounds),
    };
  }

  if (insideAlpha.length < total) {
    throw new RangeError(
      `insideAlpha buffer too short: expected at least ${total} values, got ${insideAlpha.length}`,
    );
  }

  const maxRadius = Math.floor(radius);
  const maxDistSq = maxRadius * maxRadius;
  const bestDistSq = new Uint16Array(total);
  bestDistSq.fill(maxDistSq + 1);

  const minXs = new Int32Array(count);
  const minYs = new Int32Array(count);
  const maxXs = new Int32Array(count);
  const maxYs = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const b = regions[i].bounds;
    minXs[i] = b.minX;
    minYs[i] = b.minY;
    maxXs[i] = b.maxX;
    maxYs[i] = b.maxY;
  }

  const buckets: number[][] = Array.from({ length: maxDistSq + 1 }, () => []);

  for (let i = 0; i < total; i += 1) {
    if (labels[i] === 0) {
      continue;
    }
    bestDistSq[i] = 0;

    const y = (i / width) | 0;
    const x = i - y * width;
    let isBoundary = false;

    for (let dir = 0; dir < 8; dir += 1) {
      const nx = x + NEIGHBOR_DX[dir];
      const ny = y + NEIGHBOR_DY[dir];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
        continue;
      }
      const nIdx = ny * width + nx;
      if (labels[nIdx] === 0 && insideAlpha[nIdx] > 0) {
        isBoundary = true;
        break;
      }
    }

    if (isBoundary) {
      buckets[0].push(i, i);
    }
  }

  for (let d = 0; d <= maxDistSq; d += 1) {
    const bucket = buckets[d];
    for (let p = 0; p < bucket.length; p += 2) {
      const idx = bucket[p];
      if (bestDistSq[idx] < d) {
        continue;
      }

      const originIdx = bucket[p + 1];
      const regionId = expanded[idx];
      const y = (idx / width) | 0;
      const x = idx - y * width;

      if (d > 0) {
        const slot = regionId - 1;
        if (x < minXs[slot]) minXs[slot] = x;
        if (x > maxXs[slot]) maxXs[slot] = x;
        if (y < minYs[slot]) minYs[slot] = y;
        if (y > maxYs[slot]) maxYs[slot] = y;
      }

      if (d === maxDistSq) {
        continue;
      }

      const oy = (originIdx / width) | 0;
      const ox = originIdx - oy * width;

      for (let dir = 0; dir < 8; dir += 1) {
        const nx = x + NEIGHBOR_DX[dir];
        const ny = y + NEIGHBOR_DY[dir];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
          continue;
        }
        const nIdx = ny * width + nx;
        if (labels[nIdx] !== 0 || insideAlpha[nIdx] <= 0) {
          continue;
        }

        const dx = nx - ox;
        const dy = ny - oy;
        const nd = dx * dx + dy * dy;
        if (nd > maxDistSq || nd >= bestDistSq[nIdx]) {
          continue;
        }

        bestDistSq[nIdx] = nd;
        expanded[nIdx] = regionId;
        buckets[nd].push(nIdx, originIdx);
      }
    }
  }

  const bounds: RegionBounds[] = new Array<RegionBounds>(count);
  for (let i = 0; i < count; i += 1) {
    bounds[i] = {
      minX: minXs[i],
      minY: minYs[i],
      maxX: maxXs[i],
      maxY: maxYs[i],
    };
  }

  return {
    width,
    height,
    labels: expanded,
    bounds,
  };
}

/**
 * Returns the region id at `(x, y)` if that pixel belongs to a region, or
 * otherwise the nearest region id within `maxRadius` pixels (Euclidean).
 * Returns 0 when no region lies within `maxRadius`.
 */
export function findNearestRegion(
  regionMap: RegionMap,
  x: number,
  y: number,
  maxRadius: number = DEFAULT_SNAP_RADIUS,
): number {
  const { width, height, labels, count } = regionMap;
  if (
    count === 0 ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return 0;
  }

  const cx = Math.floor(x);
  const cy = Math.floor(y);

  if (cx >= 0 && cy >= 0 && cx < width && cy < height) {
    const direct = labels[cy * width + cx];
    if (direct !== 0) {
      return direct;
    }
  }

  if (!Number.isFinite(maxRadius) || maxRadius <= 0) {
    return 0;
  }

  const radius = Math.floor(maxRadius);
  const maxDistSq = radius * radius;
  const minX = Math.max(0, cx - radius);
  const maxX = Math.min(width - 1, cx + radius);
  const minY = Math.max(0, cy - radius);
  const maxY = Math.min(height - 1, cy + radius);

  let bestId = 0;
  let bestDistSq = maxDistSq + 1;

  for (let py = minY; py <= maxY; py += 1) {
    const dy = py - cy;
    const dySq = dy * dy;
    if (dySq >= bestDistSq) {
      continue;
    }
    const rowOffset = py * width;
    for (let px = minX; px <= maxX; px += 1) {
      const dx = px - cx;
      const distSq = dx * dx + dySq;
      if (distSq >= bestDistSq) {
        continue;
      }
      const candidate = labels[rowOffset + px];
      if (candidate !== 0) {
        bestDistSq = distSq;
        bestId = candidate;
      }
    }
  }

  return bestId;
}
