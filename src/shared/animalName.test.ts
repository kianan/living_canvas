import { describe, expect, it } from "vitest";
import {
  cleanName,
  MAX_ANIMAL_NAME_BYTES,
  MAX_ANIMAL_NAME_CHARS,
} from "./animalName";

const utf8Bytes = (s: string): number => new TextEncoder().encode(s).byteLength;

describe("cleanName", () => {
  it("collapses runs of whitespace into one space and trims edges", () => {
    expect(cleanName("  Zoë   🐢  ")).toBe("Zoë 🐢");
    expect(cleanName("\t\nBlue\r\n  Fish\u00A0\u3000!")).toBe("Blue Fish !");
    expect(cleanName("  hi\u2003\u2009there  ")).toBe("hi there");
  });

  it("returns undefined for empty, nullish, or whitespace-only input", () => {
    expect(cleanName(undefined)).toBeUndefined();
    expect(cleanName(null)).toBeUndefined();
    expect(cleanName("")).toBeUndefined();
    expect(cleanName("     ")).toBeUndefined();
    expect(cleanName(" \t\n\r\u00A0\u3000 ")).toBeUndefined();
  });

  it("cuts 30 letters to 12 visible characters and trims any trailing space left by the cut", () => {
    const thirty = "abcdefghijklmnopqrstuvwxyzABCD";
    expect(thirty).toHaveLength(30);
    expect(cleanName(thirty)).toBe("abcdefghijkl");
    expect(cleanName(thirty)?.length).toBe(MAX_ANIMAL_NAME_CHARS);
    expect(cleanName("12345678901 fish")).toBe("12345678901");
  });

  it("handles Chinese characters up to 12 visible characters", () => {
    expect(cleanName("小蓝鱼")).toBe("小蓝鱼");
    expect(cleanName("一二三四五六七八九十十一")).toBe("一二三四五六七八九十十一");
    expect(cleanName("一二三四五六七八九十十一二三四")).toBe(
      "一二三四五六七八九十十一",
    );
    expect(utf8Bytes(cleanName("一二三四五六七八九十十一") ?? "")).toBe(36);
  });

  it("treats a family emoji as one visible character and keeps emoji joiners", () => {
    const family = "👨‍👩‍👧‍👦";
    expect(cleanName(family)).toBe(family);
    // 1 family emoji + 11 ASCII letters = 12 visible characters, 36 UTF-8 bytes.
    expect(cleanName(`${family}12345678901234`)).toBe(`${family}12345678901`);
    // Two family emojis = 50 UTF-8 bytes (> 48), so the second is dropped intact.
    expect(cleanName(`${family}${family}`)).toBe(family);
    expect(utf8Bytes(cleanName(`${family}${family}`) ?? "")).toBeLessThanOrEqual(
      MAX_ANIMAL_NAME_BYTES,
    );
    // Other ZWJ emoji sequences also stay intact.
    expect(cleanName("🏳️‍🌈 👩🏽‍🚀")).toBe("🏳️‍🌈 👩🏽‍🚀");
  });

  it("normalizes accents in both NFC and NFD forms to identical NFC output", () => {
    const nfc = "Zo\u00EB Caf\u00E9";
    const nfd = "Zoe\u0308 Cafe\u0301";
    expect(nfc).not.toBe(nfd);
    expect(cleanName(nfc)).toBe("Zoë Café");
    expect(cleanName(nfd)).toBe("Zoë Café");
    expect(cleanName(nfd)).toBe(cleanName(nfc));
  });

  it("removes control characters, invisible characters, and direction overrides", () => {
    // C0, DEL, C1 controls
    expect(cleanName("\u0000\u0007\u001BFish\u007F\u0080\u009F")).toBe("Fish");
    // Bidi overrides, marks, and isolates
    expect(
      cleanName("\u202Eabc\u202C\u2066\u2069\u200E\u200F\u061C"),
    ).toBe("abc");
    // Invisible format chars, standalone ZWJ, BOM, soft hyphen, Hangul filler, orphan VS16
    expect(
      cleanName("a\u200Bb\u200Cc\u200Dd\uFEFFe\u00ADf\u2060g\u3164h"),
    ).toBe("abcdefgh");
    expect(cleanName("\u200B\u200D\u202E\uFEFF\uFE0F\u0000")).toBeUndefined();
    // Lone surrogates are dropped cleanly
    expect(cleanName("\uD800Nemo\uDFFF")).toBe("Nemo");
    expect(cleanName("\uD800")).toBeUndefined();
  });

  it("keeps literal punctuation like ../../x and <b> as plain text", () => {
    expect(cleanName("../../x")).toBe("../../x");
    expect(cleanName("<b>")).toBe("<b>");
  });

  it("enforces the 48 UTF-8 byte cap without breaking a multi-byte character", () => {
    // 12 four-byte emojis = exactly 48 bytes -> all 12 kept.
    const twelveTurtles = "🐢".repeat(12);
    expect(cleanName(twelveTurtles)).toBe(twelveTurtles);
    expect(utf8Bytes(twelveTurtles)).toBe(48);

    // 13 turtles -> cut to 12.
    expect(cleanName("🐢".repeat(13))).toBe(twelveTurtles);

    // 1 family emoji (25 bytes) + 5 turtles (20 bytes) = 45 bytes; adding one more turtle (49 bytes) must drop it intact.
    const familyPlusSixTurtles = `👨‍👩‍👧‍👦${"🐢".repeat(6)}`;
    const cleaned = cleanName(familyPlusSixTurtles);
    expect(cleaned).toBe(`👨‍👩‍👧‍👦${"🐢".repeat(5)}`);
    expect(utf8Bytes(cleaned ?? "")).toBe(45);
  });

  it("falls back cleanly when Intl.Segmenter is unavailable", () => {
    const originalSegmenter = Intl.Segmenter;
    Object.defineProperty(Intl, "Segmenter", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      expect(cleanName("  Zoë   🐢  ")).toBe("Zoë 🐢");
      expect(cleanName("abcdefghijklmnopqrstuvwxyz")).toBe("abcdefghijkl");
      expect(cleanName("🐢".repeat(15))).toBe("🐢".repeat(12));
    } finally {
      Object.defineProperty(Intl, "Segmenter", {
        value: originalSegmenter,
        configurable: true,
        writable: true,
      });
    }
  });
});
