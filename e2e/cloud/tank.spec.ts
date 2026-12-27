import { create } from "qrcode";
import { expect, test } from "../fixtures";

test("a new display registers once and shares only the public tank link", async ({
  page,
}) => {
  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/tank"
    )
      posts++;
  });
  const registration = page.waitForResponse("**/api/tank");
  await page.goto("/display/");
  const response = await registration;
  expect(response.ok()).toBe(true);
  const { s, key } = response.request().postDataJSON() as {
    s: string;
    key: string;
  };
  expect(Boolean(key && key !== s && !page.url().includes(key))).toBe(true);
  const link = new URL("/color/?s=" + s, page.url()).href;
  expect(
    (await page.getByTestId("qr-link").getAttribute("href")) === link,
  ).toBe(true);
  // Sample the centers of the actual QR modules, including the two-module margin.
  const { modules } = create(link);
  const qr = page.getByTestId("qr");
  await expect(qr).toHaveAttribute("src", /^data:image/);
  const pixels = await qr.evaluate(async (node, size) => {
    const image = node as HTMLImageElement;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = image.naturalWidth;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const scale = canvas.width / (size + 4);
    return Array.from({ length: size * size }, (_, index) => {
      const x = ((index % size) + 2.5) * scale;
      const y = (Math.floor(index / size) + 2.5) * scale;
      return Number(ctx.getImageData(x, y, 1, 1).data[0] < 128);
    });
  }, modules.size);
  expect(pixels).toEqual(Array.from(modules.data));
  await page.waitForFunction((id) => {
    const entry = localStorage.getItem("lc.tankKey." + id);
    return entry && JSON.parse(entry).retry === false;
  }, s);
  await page.reload();
  await expect(page.getByTestId("qr")).toHaveAttribute("src", /^data:image/);
  expect(posts).toBe(1);
});
