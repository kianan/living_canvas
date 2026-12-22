import { describe, expect, it } from "vitest";
import { PAGES, getPageMeta } from "./pages";

describe("pages metadata", () => {
  it("defines the color page heading, title, and path", () => {
    const color = getPageMeta("color");
    expect(color.heading).toBe("Color your fish");
    expect(color.path).toBe("/color/");
    expect(color.title).toContain("Color your fish");
  });

  it("defines the display page heading, title, and path", () => {
    const display = getPageMeta("display");
    expect(display.heading).toBe("Aquarium");
    expect(display.path).toBe("/display/");
    expect(display.title).toContain("Aquarium");
  });

  it("lists both pages", () => {
    expect(Object.keys(PAGES).sort()).toEqual(["color", "display"]);
  });
});
