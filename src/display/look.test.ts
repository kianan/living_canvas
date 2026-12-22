import { describe, expect, it } from "vitest";
import { themeManifestSchema } from "../shared/types";
import { resolveDisplayLook } from "./look";

describe("resolveDisplayLook", () => {
  it('defaults to "flat" when neither URL nor theme specifies look', () => {
    expect(resolveDisplayLook("")).toBe("flat");
    expect(resolveDisplayLook("?test=1")).toBe("flat");
  });

  it("uses theme.look when no URL override is present", () => {
    expect(resolveDisplayLook("", "puffy")).toBe("puffy");
    expect(resolveDisplayLook("?test=1", "puffy")).toBe("puffy");
    expect(resolveDisplayLook("", "flat")).toBe("flat");
  });

  it("lets ?look in the URL override theme.look", () => {
    expect(resolveDisplayLook("?look=puffy", "flat")).toBe("puffy");
    expect(resolveDisplayLook("?test=1&look=puffy", undefined)).toBe("puffy");
    expect(resolveDisplayLook("?look=flat", "puffy")).toBe("flat");
  });

  it('treats any invalid ?look value as "flat"', () => {
    expect(resolveDisplayLook("?look=bogus", "puffy")).toBe("flat");
    expect(resolveDisplayLook("?look=3d", "puffy")).toBe("flat");
    expect(resolveDisplayLook("?look=", "puffy")).toBe("flat");
    expect(resolveDisplayLook("?look=PUFFY", "puffy")).toBe("flat");
  });
});

describe("themeManifestSchema look field", () => {
  const base = {
    name: "aquarium",
    title: "Aquarium",
    background: { top: "#1b7fbd", bottom: "#08294d" },
    maxOnScreen: 30,
    motion: "swim",
    templates: ["fish-basic"],
  };

  it("allows look to be omitted, flat, or puffy, and rejects invalid values", () => {
    expect(themeManifestSchema.parse(base).look).toBeUndefined();
    expect(themeManifestSchema.parse({ ...base, look: "flat" }).look).toBe(
      "flat",
    );
    expect(themeManifestSchema.parse({ ...base, look: "puffy" }).look).toBe(
      "puffy",
    );
    expect(
      themeManifestSchema.safeParse({ ...base, look: "3d" }).success,
    ).toBe(false);
  });
});
