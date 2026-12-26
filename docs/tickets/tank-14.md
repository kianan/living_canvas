# tank-14 — No rude names on the big screen

**Goal:** a rude word typed as an animal's name never shows on the projector. The animal swims without a name tag instead.

## Rules
- Every merge goes live at canvas.kianan.dev by itself.
- Existing tests and scripts stay exactly as they are. No new dependencies.

## Scope
- New `src/shared/blockedNames.ts` exports `BLOCKED_NAME_WORDS` (lowercase words, starter list below) and
  `isBlockedName(name: string): boolean`.
- `cleanName` in `src/shared/animalName.ts` returns `undefined` when `isBlockedName` is true for its cleaned result,
  so everything that already calls `cleanName` treats it as "no name".
- Starter list, word for word: `poop`, `poo`, `stupid`, `idiot`, `dumb`, `ugly`, `fart`, `butt`. Kian edits it later.

## Acceptance criteria
1. `cleanName("Poop")`, `cleanName("  STUPID ")` and `cleanName("idiot fish")` return `undefined`: letter case doesn't matter, whole words are checked.
2. `cleanName("Scooby")` and `cleanName("Buttercup")` keep their names: a blocked word inside a longer word is fine.
3. `cleanName("p o o p")` and `cleanName("poop!")` return `undefined`: single letters with spaces between them, and punctuation, don't get around it.
4. Every existing `cleanName` test passes unchanged.
5. A unit test in `src/shared/blockedNames.test.ts` covers each case above.

## Out of scope
The aquarium name in settings, the display code, any word list from the internet. Anything else.
