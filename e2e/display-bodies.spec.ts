import type { Drawing, ThemeManifest } from "../src/shared/types";
import { expect, test } from "./fixtures";
import { PATIENCE } from "./patience";

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

function makeDrawing(
  id: string,
  templateId: string,
  imageUrl = VALID_PNG_DATA_URL,
): Drawing {
  return {
    id,
    sessionId: "550e8400-e29b-41d4-a716-446655440000",
    templateId,
    imageUrl,
    createdAt: "2026-12-22T00:00:00.000Z",
  };
}

test(
  "a shark is wider than a puffer and a drawing with an unknown template still appears",
  { tag: "@show" },
  async ({ page }) => {
  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  const result = await page.evaluate(
    async ({ shark, puffer, unknown }) => {
      const display = window.__lc?.display;
      if (!display) {
        throw new Error("window.__lc.display is not registered");
      }

      await display.addDrawing(shark, { z: -2 });
      await display.addDrawing(puffer, { z: -2 });
      await display.addDrawing(unknown, { z: -2 });

      const positions = display.positions();
      const sharkPos = positions.find((p) => p.id === shark.id);
      const pufferPos = positions.find((p) => p.id === puffer.id);
      const unknownPos = positions.find((p) => p.id === unknown.id);

      return {
        count: display.count(),
        ids: display.ids(),
        sharkWidth: sharkPos?.width ?? 0,
        pufferWidth: pufferPos?.width ?? 0,
        unknownWidth: unknownPos?.width ?? 0,
        sharkScreenWidth: sharkPos?.screenWidth ?? 0,
        pufferScreenWidth: pufferPos?.screenWidth ?? 0,
      };
    },
    {
      shark: makeDrawing("shark-1", "fish-shark"),
      puffer: makeDrawing("puffer-1", "fish-puffer"),
      unknown: makeDrawing("unknown-1", "mystery-creature"),
    },
  );

  expect(result.count).toBe(3);
  expect(result.ids).toContain("unknown-1");
  expect(result.sharkWidth).toBeGreaterThan(result.pufferWidth);
  expect(result.sharkScreenWidth).toBeGreaterThan(result.pufferScreenWidth);
  expect(result.unknownWidth).toBeGreaterThan(result.pufferWidth);
  expect(result.unknownWidth).toBeLessThan(result.sharkWidth);
});

test(
  "over a whole wag, the tail half of a slow fish changes at least twice as much as the head half",
  { tag: "@show" },
  async ({ page }) => {
  test.skip(PATIENCE > 1, "needs real-time speed, so a graphics card");

  // Serve the theme with no scenery, so only the fish moves between shots.
  await page.route("**/themes/aquarium/theme.json", async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as ThemeManifest;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...manifest, scenery: [] }),
    });
  });

  await page.goto("/display/?test=1");
  await page.waitForFunction(() => Boolean(window.__lc?.display));

  // Symmetric horizontal bar on transparent background so head and tail halves
  // have identical shape and edge contrast before the body-wave shader bends them.
  const fishPngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create 2D context");
    }
    ctx.fillStyle = "#ff6b1a";
    ctx.fillRect(8, 28, 240, 72);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 32, 232, 64);
    return canvas.toDataURL("image/png");
  });

  const box = await page.evaluate(async (imageUrl) => {
    const display = window.__lc?.display;
    if (!display) {
      throw new Error("window.__lc.display is not registered");
    }

    await display.addDrawing(
      {
        id: "slow-bender",
        sessionId: "550e8400-e29b-41d4-a716-446655440000",
        templateId: "fish-shark",
        imageUrl,
        createdAt: "2026-12-22T00:00:00.000Z",
      },
      {
        x: 0,
        y: 0,
        z: -2,
        heading: 1,
        // Slow enough that the fish moves well under 1% of its width over
        // the shots below, but not 0, which would freeze it.
        speed: 0.01,
        bobAmplitude: 0,
      },
    );

    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    const pos = display.positions()[0];
    if (!pos) {
      throw new Error("Expected slow-bender position");
    }

    return {
      screenX: pos.screenX,
      screenY: pos.screenY,
      screenWidth: pos.screenWidth,
      screenHeight: pos.screenHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }, fishPngDataUrl);

  const padX = Math.ceil(box.screenWidth * 0.15);
  const padY = Math.ceil(box.screenHeight * 0.5);
  const halfClipW = Math.max(
    2,
    Math.min(
      Math.ceil(box.screenWidth / 2 + padX),
      Math.floor(box.screenX),
      Math.floor(box.viewportWidth - box.screenX),
    ),
  );
  const x = Math.round(box.screenX - halfClipW);
  const width = halfClipW * 2;
  const rawY = Math.floor(box.screenY - box.screenHeight / 2 - padY);
  const y = Math.max(0, rawY);
  const height = Math.min(
    box.viewportHeight - y,
    Math.ceil(box.screenHeight + padY * 2),
  );

  const clip = { x, y, width, height };

  // Nine shots, 170 ms apart: 8 gaps of 170 ms span at least 1.36 s, more
  // than one full wag at about 0.9 Hz, so the wag's starting phase cannot
  // make the tail look still. The same clip is used for every shot.
  //
  // Fish also drift slowly nearer and farther, at a random pace, which makes
  // the whole outline grow or shrink by up to 10 % meanwhile. So each shot
  // remembers where the fish was, and the shots are lined up before comparing.
  type FishPlace = { x: number; y: number; width: number };
  const fishPlace = (): Promise<FishPlace> =>
    page.evaluate(() => {
      const pos = window.__lc?.display?.positions()[0];
      if (!pos) {
        throw new Error("Expected slow-bender position");
      }
      return { x: pos.screenX, y: pos.screenY, width: pos.screenWidth };
    });
  const SHOT_COUNT = 9;
  const SHOT_INTERVAL_MS = 170;
  const shots: { png: Buffer; place: FishPlace }[] = [];
  for (let i = 0; i < SHOT_COUNT; i += 1) {
    const before = await fishPlace();
    const png = await page.screenshot({ clip });
    const after = await fishPlace();
    shots.push({
      png,
      place: {
        x: (before.x + after.x) / 2 - clip.x,
        y: (before.y + after.y) / 2 - clip.y,
        width: (before.width + after.width) / 2,
      },
    });
    if (i < SHOT_COUNT - 1) {
      await page.waitForTimeout(SHOT_INTERVAL_MS);
    }
  }

  const { tailDiff, headDiff } = await page.evaluate(
    async ({ urls, places, clipWidth }) => {
      const loadImg = (src: string): Promise<HTMLImageElement> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Failed to decode screenshot"));
          img.src = src;
        });

      const imgs = await Promise.all(urls.map(loadImg));
      if (imgs.length === 0) {
        throw new Error("Expected at least one screenshot");
      }
      const w = Math.min(...imgs.map((img) => img.naturalWidth));
      const h = Math.min(...imgs.map((img) => img.naturalHeight));

      // Screenshot pixels per page pixel (2 on the iPad).
      const density = w / clipWidth;
      const first = places[0];

      // Draws a shot so that the fish has the place and size of the first shot.
      const readPixels = (
        img: HTMLImageElement,
        index: number,
      ): Uint8ClampedArray => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) {
          throw new Error("Could not create 2D context");
        }
        const place = places[index];
        const scale = first.width / place.width;
        ctx.drawImage(
          img,
          (first.x - place.x * scale) * density,
          (first.y - place.y * scale) * density,
          img.naturalWidth * scale,
          img.naturalHeight * scale,
        );
        return ctx.getImageData(0, 0, w, h).data;
      };

      const frames = imgs.map(readPixels);
      const midX = Math.floor(first.x * density);

      let tailTotal = 0;
      let headTotal = 0;

      for (let py = 0; py < h; py += 1) {
        for (let px = 0; px < w; px += 1) {
          const idx = (py * w + px) * 4;
          // Lining up can leave an empty strip at the border: skip it.
          if (frames.some((frame) => frame[idx + 3] < 255)) {
            continue;
          }
          // For each colour channel, how far this pixel travels over the
          // whole wag: largest value minus smallest value.
          let range = 0;
          for (let channel = 0; channel < 3; channel += 1) {
            let min = 255;
            let max = 0;
            for (const frame of frames) {
              const value = frame[idx + channel];
              if (value < min) {
                min = value;
              }
              if (value > max) {
                max = value;
              }
            }
            range += max - min;
          }
          // Fish faces right (heading = +1), so left half is tail and right half is head.
          if (px < midX) {
            tailTotal += range;
          } else {
            headTotal += range;
          }
        }
      }

      return { tailDiff: tailTotal, headDiff: headTotal };
    },
    {
      urls: shots.map(
        (shot) => `data:image/png;base64,${shot.png.toString("base64")}`,
      ),
      places: shots.map((shot) => shot.place),
      clipWidth: clip.width,
    },
  );

  const failureMessage =
    `Expected the tail half to change at least twice as much as the head ` +
    `half over a whole wag: tailDiff=${tailDiff}, headDiff=${headDiff}`;
  expect(tailDiff, failureMessage).toBeGreaterThanOrEqual(headDiff * 2);
  expect(tailDiff, failureMessage).toBeGreaterThan(0);
});
