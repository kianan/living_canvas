import { expect, test } from "./fixtures";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPngDimensions(body: Buffer): { width: number; height: number } {
  expect([...body.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
  expect(body.toString("ascii", 12, 16)).toBe("IHDR");
  return {
    width: body.readUInt32BE(16),
    height: body.readUInt32BE(20),
  };
}

test("the home-screen icon answers with a 180x180 PNG on the built page", async ({
  page,
}) => {
  const response = await page.request.get("/icons/icon-180.png");

  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain("image/png");
  expect(readPngDimensions(await response.body())).toEqual({
    width: 180,
    height: 180,
  });
});
