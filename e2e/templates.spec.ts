import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface ThemeJson {
  readonly templates: readonly string[];
}

const themePath = fileURLToPath(
  new URL("../public/themes/aquarium/theme.json", import.meta.url),
);
const THEME = JSON.parse(readFileSync(themePath, "utf8")) as ThemeJson;

const FILL_COLORS = [
  "#ef4444",
  "#f97316",
  "#facc15",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
] as const;

for (const templateId of THEME.templates) {
  test(`template "${templateId}" meets region, margin, size, alignment, and full-fill criteria`, async ({
    page,
  }) => {
    await page.goto(TEST_COLOR_URL);
    await expect(page.getByTestId("canvas")).toBeVisible();

    const audit = await page.evaluate(
      async ({ id, colors }) => {
        const hooks = window.__lc;
        if (!hooks?.loadTemplate) {
          throw new Error("window.__lc.loadTemplate is not registered");
        }

        await hooks.loadTemplate(id);

        const canvas = window.__lc?.canvas;
        if (!canvas) {
          throw new Error("window.__lc.canvas is not registered");
        }

        const size = 1024;
        const paperCtx = canvas.paperCanvas.getContext("2d");
        const outlineCtx = canvas.outlineCanvas.getContext("2d");
        const paintCtx = canvas.paintCanvas.getContext("2d");
        if (!paperCtx || !outlineCtx || !paintCtx) {
          throw new Error("Canvas layer contexts unavailable");
        }

        const paper = paperCtx.getImageData(0, 0, size, size).data;
        const outline = outlineCtx.getImageData(0, 0, size, size).data;

        let silMinX = size;
        let silMinY = size;
        let silMaxX = -1;
        let silMaxY = -1;
        let visMinX = size;
        let visMinY = size;
        let visMaxX = -1;
        let visMaxY = -1;

        const inside = new Uint8Array(size * size);

        for (let y = 0; y < size; y += 1) {
          const row = y * size;
          for (let x = 0; x < size; x += 1) {
            const idx = row + x;
            const pAlpha = paper[idx * 4 + 3];
            const oAlpha = outline[idx * 4 + 3];
            if (pAlpha > 0) {
              if (x < silMinX) silMinX = x;
              if (x > silMaxX) silMaxX = x;
              if (y < silMinY) silMinY = y;
              if (y > silMaxY) silMaxY = y;
            }
            if (pAlpha === 255) {
              inside[idx] = 1;
            }
            if (pAlpha > 0 || oAlpha >= 128) {
              if (x < visMinX) visMinX = x;
              if (x > visMaxX) visMaxX = x;
              if (y < visMinY) visMinY = y;
              if (y > visMaxY) visMaxY = y;
            }
          }
        }

        // Collect P3-03 region areas and one sample point per region.
        const regionCount = canvas.regionCount();
        const regionAreas = new Array<number>(regionCount).fill(0);
        const sampleX = new Int32Array(regionCount);
        const sampleY = new Int32Array(regionCount);
        sampleX.fill(-1);

        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const regionId = canvas.regionAt(x, y);
            if (regionId > 0 && regionId <= regionCount) {
              const slot = regionId - 1;
              regionAreas[slot] += 1;
              if (sampleX[slot] === -1) {
                sampleX[slot] = x;
                sampleY[slot] = y;
              }
            }
          }
        }

        // Check outline opaque pixels within 8 px of the silhouette's inside.
        const offsets: Array<readonly [number, number, number]> = [];
        for (let dy = -8; dy <= 8; dy += 1) {
          for (let dx = -8; dx <= 8; dx += 1) {
            const distSq = dx * dx + dy * dy;
            if (distSq > 0 && distSq <= 64) {
              offsets.push([dx, dy, distSq]);
            }
          }
        }
        offsets.sort((a, b) => a[2] - b[2]);

        let outlineOpaquePixels = 0;
        let outlineWithin8Px = 0;

        for (let y = 0; y < size; y += 1) {
          const row = y * size;
          for (let x = 0; x < size; x += 1) {
            const idx = row + x;
            if (outline[idx * 4 + 3] < 128) {
              continue;
            }
            outlineOpaquePixels += 1;
            if (inside[idx] === 1) {
              outlineWithin8Px += 1;
              continue;
            }
            let near = false;
            for (let k = 0; k < offsets.length; k += 1) {
              const nx = x + offsets[k][0];
              const ny = y + offsets[k][1];
              if (nx < 0 || ny < 0 || nx >= size || ny >= size) {
                continue;
              }
              if (inside[ny * size + nx] === 1) {
                near = true;
                break;
              }
            }
            if (near) {
              outlineWithin8Px += 1;
            }
          }
        }

        // Fill every P3-03 region and check remaining unpainted non-line silhouette pixels.
        let filledRegionCount = 0;
        for (let i = 0; i < regionCount; i += 1) {
          if (sampleX[i] < 0) {
            continue;
          }
          canvas.setColor(colors[i % colors.length]);
          if (canvas.fillAt(sampleX[i], sampleY[i])) {
            filledRegionCount += 1;
          }
        }

        const paint = paintCtx.getImageData(0, 0, size, size).data;
        let silhouettePixels = 0;
        let uncoveredSilhouettePixels = 0;
        let outsidePaintedPixels = 0;

        for (let i = 0; i < size * size; i += 1) {
          const pAlpha = paper[i * 4 + 3];
          const oAlpha = outline[i * 4 + 3];
          const paintAlpha = paint[i * 4 + 3];

          if (pAlpha > 0) {
            silhouettePixels += 1;
            if (paintAlpha === 0 && oAlpha < 128) {
              uncoveredSilhouettePixels += 1;
            }
          } else if (paintAlpha > 0) {
            outsidePaintedPixels += 1;
          }
        }

        return {
          silMinX,
          silMinY,
          silMaxX,
          silMaxY,
          visMinX,
          visMinY,
          visMaxX,
          visMaxY,
          regionCount,
          regionAreas,
          filledRegionCount,
          outlineOpaquePixels,
          outlineWithin8Px,
          silhouettePixels,
          uncoveredSilhouettePixels,
          outsidePaintedPixels,
        };
      },
      { id: templateId, colors: FILL_COLORS },
    );

    // Criterion 2: margins (>= 30 px from every edge), size (70..92% of width or height), centered.
    expect(audit.visMinX).toBeGreaterThanOrEqual(30);
    expect(audit.visMinY).toBeGreaterThanOrEqual(30);
    expect(1023 - audit.visMaxX).toBeGreaterThanOrEqual(30);
    expect(1023 - audit.visMaxY).toBeGreaterThanOrEqual(30);

    const widthRatio = (audit.silMaxX - audit.silMinX + 1) / 1024;
    const heightRatio = (audit.silMaxY - audit.silMinY + 1) / 1024;
    expect(widthRatio).toBeLessThanOrEqual(0.92);
    expect(heightRatio).toBeLessThanOrEqual(0.92);
    expect(Math.max(widthRatio, heightRatio)).toBeGreaterThanOrEqual(0.7);

    const centerX = (audit.silMinX + audit.silMaxX) / 2;
    const centerY = (audit.silMinY + audit.silMaxY) / 2;
    expect(Math.abs(centerX - 512)).toBeLessThanOrEqual(64);
    expect(Math.abs(centerY - 512)).toBeLessThanOrEqual(64);

    // Criterion 2: region count and minimum region sizes.
    expect(audit.regionCount).toBeGreaterThanOrEqual(5);
    if (templateId !== "fish-basic") {
      expect(audit.regionCount).toBeLessThanOrEqual(14);
      const smallRegions = audit.regionAreas.filter((area) => area < 2500);
      const largeRegions = audit.regionAreas.filter((area) => area >= 2500);
      // Only the eye's inside and/or mouth may be smaller than 2500 px
      // (garden-eels has three eels, so up to 6 small areas are allowed).
      const maxSmallRegions = templateId === "garden-eels" ? 6 : 2;
      expect(smallRegions.length).toBeLessThanOrEqual(maxSmallRegions);
      expect(largeRegions.length).toBeGreaterThanOrEqual(5);
    }

    // Criterion 3: at least 99.5% of outline opaque pixels within 8 px of silhouette inside.
    expect(audit.outlineOpaquePixels).toBeGreaterThan(0);
    const outlineCoverage = audit.outlineWithin8Px / audit.outlineOpaquePixels;
    expect(outlineCoverage).toBeGreaterThanOrEqual(0.995);

    // Criterion 4: filling every area leaves < 0.5% of silhouette pixels without paint or line.
    expect(audit.filledRegionCount).toBe(audit.regionCount);
    expect(audit.silhouettePixels).toBeGreaterThan(0);
    const uncoveredRatio =
      audit.uncoveredSilhouettePixels / audit.silhouettePixels;
    expect(uncoveredRatio).toBeLessThan(0.005);
    expect(audit.outsidePaintedPixels).toBe(0);
  });
}
