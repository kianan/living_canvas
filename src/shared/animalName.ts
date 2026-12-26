import { isBlockedName } from "./blockedNames.js";

export const MAX_ANIMAL_NAME_CHARS = 12;
export const MAX_ANIMAL_NAME_BYTES = 48;

const WHITESPACE_RE = /\s/;
const NEXT_LINE = "\u0085";
const BOM = "\uFEFF";

function isWhitespace(ch: string): boolean {
  return ch !== BOM && (ch === NEXT_LINE || WHITESPACE_RE.test(ch));
}

// Control characters (Cc) and format characters (Cf: bidi overrides/isolates, ZWSP,
// ZWNJ, BOM, soft hyphen, word joiner, etc.). U+200D (ZWJ) is filtered separately so
// joiners inside emoji sequences are preserved.
const STRIPPED_CONTROL_OR_FORMAT_RE = /[\p{Cc}\p{Cf}]/u;

// Invisible characters outside Cc/Cf (combining grapheme joiner, Hangul fillers,
// Khmer inherent vowels, Mongolian free variation selectors / vowel separator).
const EXTRA_INVISIBLE_CODE_POINTS = new Set([
  0x034f, // Combining Grapheme Joiner
  0x115f, // Hangul Choseong Filler
  0x1160, // Hangul Jungseong Filler
  0x17b4, // Khmer Vowel Inherent Aq
  0x17b5, // Khmer Vowel Inherent Aa
  0x180b, // Mongolian Free Variation Selector One
  0x180c, // Mongolian Free Variation Selector Two
  0x180d, // Mongolian Free Variation Selector Three
  0x180e, // Mongolian Vowel Separator
  0x3164, // Hangul Filler
  0xffa0, // Halfwidth Hangul Filler
]);

const EMOJI_RE = /\p{Emoji}/u;
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const EMOJI_MODIFIER_RE = /\p{Emoji_Modifier}/u;

const ZERO_WIDTH_JOINER = "\u200D";
const VARIATION_SELECTOR_TEXT = "\uFE0E";
const VARIATION_SELECTOR_EMOJI = "\uFE0F";

const utf8Encoder = new TextEncoder();

let cachedSegmenterCtor: typeof Intl.Segmenter | undefined;
let cachedSegmenter: Intl.Segmenter | null = null;

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    if (cachedSegmenterCtor !== Intl.Segmenter || cachedSegmenter === null) {
      cachedSegmenterCtor = Intl.Segmenter;
      cachedSegmenter = new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      });
    }
    return Array.from(cachedSegmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

function stripUnsafeCodePoints(text: string): string {
  const pass1: string[] = [];

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    let ch: string;

    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          ch = text.slice(i, i + 2);
          i += 1;
        } else {
          continue;
        }
      } else {
        continue;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    } else {
      ch = text[i];
    }

    if (isWhitespace(ch)) {
      pass1.push(" ");
      continue;
    }

    if (ch === ZERO_WIDTH_JOINER) {
      pass1.push(ch);
      continue;
    }

    if (ch === VARIATION_SELECTOR_TEXT || ch === VARIATION_SELECTOR_EMOJI) {
      const prev = pass1[pass1.length - 1];
      if (prev !== undefined && EMOJI_RE.test(prev)) {
        pass1.push(ch);
      }
      continue;
    }

    const cp = ch.codePointAt(0);
    if (
      STRIPPED_CONTROL_OR_FORMAT_RE.test(ch) ||
      (cp !== undefined && EXTRA_INVISIBLE_CODE_POINTS.has(cp))
    ) {
      continue;
    }

    pass1.push(ch);
  }

  const pass2: string[] = [];
  for (let i = 0; i < pass1.length; i += 1) {
    const ch = pass1[i];
    if (ch === ZERO_WIDTH_JOINER) {
      const prev = pass2[pass2.length - 1];
      const next = pass1[i + 1];
      const validPrev =
        prev !== undefined &&
        (EXTENDED_PICTOGRAPHIC_RE.test(prev) ||
          EMOJI_MODIFIER_RE.test(prev) ||
          prev === VARIATION_SELECTOR_EMOJI);
      const validNext =
        next !== undefined && EXTENDED_PICTOGRAPHIC_RE.test(next);
      if (validPrev && validNext) {
        pass2.push(ch);
      }
      continue;
    }
    pass2.push(ch);
  }

  return pass2.join("");
}

export function cleanName(
  text: string | null | undefined,
): string | undefined {
  if (typeof text !== "string") {
    return undefined;
  }

  const normalized = text.normalize("NFC");
  const stripped = stripUnsafeCodePoints(normalized).normalize("NFC");
  const collapsed = stripped.replace(/ +/g, " ").trim();

  if (collapsed.length === 0) {
    return undefined;
  }

  const graphemes = splitGraphemes(collapsed);
  let result = "";
  let charCount = 0;
  let byteCount = 0;

  for (const grapheme of graphemes) {
    if (charCount >= MAX_ANIMAL_NAME_CHARS) {
      break;
    }
    const graphemeBytes = utf8Encoder.encode(grapheme).byteLength;
    if (byteCount + graphemeBytes > MAX_ANIMAL_NAME_BYTES) {
      break;
    }
    result += grapheme;
    charCount += 1;
    byteCount += graphemeBytes;
  }

  const finalName = result.trim();
  if (finalName.length === 0 || isBlockedName(finalName)) {
    return undefined;
  }
  return finalName;
}
