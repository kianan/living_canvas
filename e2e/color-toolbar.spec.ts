import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const VALID_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TEST_COLOR_URL = `/color/?s=${VALID_SESSION_ID}&test=1`;

interface ViewportSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "iPad Pro landscape", width: 1194, height: 834 },
  { name: "iPad Pro portrait", width: 834, height: 1194 },
  { name: "small iPad landscape", width: 1080, height: 700 },
  { name: "small iPad portrait", width: 810, height: 960 },
  { name: "phone portrait", width: 390, height: 720 },
];

interface Box {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function assertLayoutFits(
  page: Page,
  viewport: ViewportSpec,
): Promise<void> {
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("theme-title")).toBeVisible();
  const canvas = page.getByTestId("canvas");
  await expect(canvas).toBeVisible();

  const overflow = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    docScrollHeight: document.documentElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }));

  expect(
    overflow.docScrollWidth,
    `${viewport.name}: horizontal scroll overflow`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
  expect(
    overflow.docScrollHeight,
    `${viewport.name}: vertical scroll overflow`,
  ).toBeLessThanOrEqual(overflow.innerHeight);
  expect(
    overflow.bodyScrollWidth,
    `${viewport.name}: body horizontal overflow`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
  expect(
    overflow.bodyScrollHeight,
    `${viewport.name}: body vertical overflow`,
  ).toBeLessThanOrEqual(overflow.innerHeight);

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox, `${viewport.name}: canvas boundingBox`).not.toBeNull();
  if (!canvasBox) {
    return;
  }

  expect(
    canvasBox.width,
    `${viewport.name}: canvas width >= 300`,
  ).toBeGreaterThanOrEqual(300);
  expect(
    canvasBox.height,
    `${viewport.name}: canvas height >= 300`,
  ).toBeGreaterThanOrEqual(300);
  expect(canvasBox.x, `${viewport.name}: canvas left`).toBeGreaterThanOrEqual(
    0,
  );
  expect(canvasBox.y, `${viewport.name}: canvas top`).toBeGreaterThanOrEqual(0);
  expect(
    canvasBox.x + canvasBox.width,
    `${viewport.name}: canvas right`,
  ).toBeLessThanOrEqual(viewport.width);
  expect(
    canvasBox.y + canvasBox.height,
    `${viewport.name}: canvas bottom`,
  ).toBeLessThanOrEqual(viewport.height);

  const buttons = page.getByRole("button");
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);

  const boxes: Box[] = [];
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    const box = await button.boundingBox();
    const label =
      (await button.getAttribute("aria-label")) ??
      (await button.textContent())?.trim() ??
      `button-${i}`;
    expect(box, `${viewport.name}: ${label} boundingBox`).not.toBeNull();
    if (!box) {
      continue;
    }

    expect(
      box.width,
      `${viewport.name}: ${label} width >= 56`,
    ).toBeGreaterThanOrEqual(56);
    expect(
      box.height,
      `${viewport.name}: ${label} height >= 56`,
    ).toBeGreaterThanOrEqual(56);
    expect(
      box.x,
      `${viewport.name}: ${label} left inside window`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      box.y,
      `${viewport.name}: ${label} top inside window`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      box.x + box.width,
      `${viewport.name}: ${label} right inside window`,
    ).toBeLessThanOrEqual(viewport.width);
    expect(
      box.y + box.height,
      `${viewport.name}: ${label} bottom inside window`,
    ).toBeLessThanOrEqual(viewport.height);

    boxes.push({
      label,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    });
  }

  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      expect(
        boxesOverlap(boxes[i], boxes[j]),
        `${viewport.name}: "${boxes[i].label}" overlaps "${boxes[j].label}"`,
      ).toBe(false);
    }
    expect(
      boxesOverlap(boxes[i], {
        label: "canvas",
        x: canvasBox.x,
        y: canvasBox.y,
        width: canvasBox.width,
        height: canvasBox.height,
      }),
      `${viewport.name}: "${boxes[i].label}" overlaps canvas`,
    ).toBe(false);
  }
}

test("toolbar groups, icons, and layout fit at all five viewport sizes without scroll or overlap", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const groupLabels = await page
    .getByTestId("toolbar")
    .locator('[role="group"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  expect(groupLabels).toEqual(["Colors", "Tools", "Brush sizes"]);

  const brushButton = page.getByRole("button", { name: "Brush", exact: true });
  await expect(brushButton).toHaveAttribute("aria-pressed", "true");
  await expect(brushButton.locator("svg")).toHaveCount(1);

  const clearButton = page.getByRole("button", { name: "Clear", exact: true });
  await expect(clearButton).toHaveText("Clear");
  await expect(clearButton.locator("svg")).toHaveCount(1);

  const sendButton = page.getByTestId("send");
  await expect(sendButton).toHaveText("Send to aquarium");
  await expect(sendButton.locator("svg")).toHaveCount(1);

  for (const viewport of VIEWPORTS) {
    await assertLayoutFits(page, viewport);
  }
});

test("layout still fits at all five sizes with four placeholder buttons added", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const initialCount = await page.getByRole("button").count();

  await page.evaluate(() => {
    const toolsGroup = document.querySelector<HTMLElement>(
      '[data-testid="tools-group"]',
    );
    const actionsRow = document.querySelector<HTMLElement>(
      '[data-testid="actions-row"]',
    );
    if (!toolsGroup || !actionsRow) {
      throw new Error("Expected tools-group and actions-row in the toolbar");
    }

    const makePlaceholder = (label: string): HTMLButtonElement => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tool-btn";
      btn.setAttribute("aria-label", label);
      return btn;
    };

    toolsGroup.append(makePlaceholder("Tool slot 2"));
    toolsGroup.append(makePlaceholder("Tool slot 3"));
    actionsRow.prepend(
      makePlaceholder("Action slot 1"),
      makePlaceholder("Action slot 2"),
    );
  });

  await expect(page.getByRole("button")).toHaveCount(initialCount + 4);

  for (const viewport of VIEWPORTS) {
    await assertLayoutFits(page, viewport);
  }
});

test("choosing a color changes all brush dots to that color and enlarges the selected swatch", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const readDotColors = async (): Promise<string[]> =>
    page
      .locator(".brush-dot")
      .evaluateAll((dots) =>
        dots.map((dot) => window.getComputedStyle(dot).backgroundColor),
      );

  // Initial color is Red (#ef4444).
  expect(await readDotColors()).toEqual([
    "rgb(239, 68, 68)",
    "rgb(239, 68, 68)",
    "rgb(239, 68, 68)",
  ]);

  await page.getByRole("button", { name: "Blue" }).click();
  expect(await readDotColors()).toEqual([
    "rgb(59, 130, 246)",
    "rgb(59, 130, 246)",
    "rgb(59, 130, 246)",
  ]);

  await page.getByRole("button", { name: "Green" }).click();
  expect(await readDotColors()).toEqual([
    "rgb(34, 197, 94)",
    "rgb(34, 197, 94)",
    "rgb(34, 197, 94)",
  ]);

  await page.getByRole("button", { name: "Purple" }).click();
  expect(await readDotColors()).toEqual([
    "rgb(139, 92, 246)",
    "rgb(139, 92, 246)",
    "rgb(139, 92, 246)",
  ]);

  const purpleBox = await page
    .getByRole("button", { name: "Purple" })
    .boundingBox();
  const redBox = await page.getByRole("button", { name: "Red" }).boundingBox();
  expect(purpleBox).not.toBeNull();
  expect(redBox).not.toBeNull();
  if (purpleBox && redBox) {
    expect(purpleBox.width).toBeGreaterThan(redBox.width);
    expect(purpleBox.height).toBeGreaterThan(redBox.height);
  }
});

test("gesturestart and dblclick are prevented, user-select is none, and viewport-fit=cover is set", async ({
  page,
}) => {
  await page.goto(TEST_COLOR_URL);
  await expect(page.getByTestId("canvas")).toBeVisible();

  const result = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLElement>(
      '[data-testid="canvas"]',
    );
    if (!canvas) {
      throw new Error("Canvas element not found");
    }

    const docGesture = new Event("gesturestart", {
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(docGesture);

    const canvasGesture = new Event("gesturestart", {
      bubbles: true,
      cancelable: true,
    });
    canvas.dispatchEvent(canvasGesture);

    const bodyDblClick = new MouseEvent("dblclick", {
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(bodyDblClick);

    const canvasDblClick = new MouseEvent("dblclick", {
      bubbles: true,
      cancelable: true,
    });
    canvas.dispatchEvent(canvasDblClick);

    const readUserSelect = (el: Element): string => {
      const style = window.getComputedStyle(el);
      return (
        style.getPropertyValue("user-select") ||
        style.getPropertyValue("-webkit-user-select")
      );
    };

    const viewportMeta =
      document
        .querySelector('meta[name="viewport"]')
        ?.getAttribute("content") ?? "";

    return {
      docGesturePrevented: docGesture.defaultPrevented,
      canvasGesturePrevented: canvasGesture.defaultPrevented,
      bodyDblClickPrevented: bodyDblClick.defaultPrevented,
      canvasDblClickPrevented: canvasDblClick.defaultPrevented,
      htmlUserSelect: readUserSelect(document.documentElement),
      bodyUserSelect: readUserSelect(document.body),
      appUserSelect: readUserSelect(
        document.querySelector("#app") ?? document.body,
      ),
      viewportMeta,
    };
  });

  expect(result.docGesturePrevented).toBe(true);
  expect(result.canvasGesturePrevented).toBe(true);
  expect(result.bodyDblClickPrevented).toBe(true);
  expect(result.canvasDblClickPrevented).toBe(true);
  expect(result.htmlUserSelect).toBe("none");
  expect(result.bodyUserSelect).toBe("none");
  expect(result.appUserSelect).toBe("none");
  expect(result.viewportMeta).toContain("viewport-fit=cover");
});
