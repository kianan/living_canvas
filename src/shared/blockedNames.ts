export const BLOCKED_NAME_WORDS = [
  "poop",
  "poo",
  "stupid",
  "idiot",
  "dumb",
  "ugly",
  "fart",
  "butt",
] as const;

const BLOCKED_NAME_WORDS_SET: ReadonlySet<string> = new Set<string>(
  BLOCKED_NAME_WORDS,
);

// A word is a run of letters, combining marks, or numbers. Whitespace and
// punctuation separate words, so "poop!" is the word "poop".
const WORD_RE = /[\p{L}\p{M}\p{N}]+/gu;

function mergeSingleLetterRuns(words: readonly string[]): string[] {
  const merged: string[] = [];
  let singleLetters = "";

  for (const word of words) {
    if (Array.from(word).length === 1) {
      singleLetters += word;
      continue;
    }
    if (singleLetters.length > 0) {
      merged.push(singleLetters);
      singleLetters = "";
    }
    merged.push(word);
  }

  if (singleLetters.length > 0) {
    merged.push(singleLetters);
  }

  return merged;
}

export function isBlockedName(name: string): boolean {
  const words = name.normalize("NFC").toLowerCase().match(WORD_RE) ?? [];

  // Join runs of single letters ("p o o p" -> "poop") before the whole-word
  // check, so spacing letters out does not get around the list. Longer words
  // are checked as-is, so a blocked word inside a longer word ("Buttercup")
  // is not blocked.
  return mergeSingleLetterRuns(words).some((word) =>
    BLOCKED_NAME_WORDS_SET.has(word),
  );
}
