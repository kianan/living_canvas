# finish-02 — Surprise me

**Goal:** a child who can't decide taps a dice and gets a random animal.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are, except the ones named here. No new dependencies.
- Text from people is only set with `textContent` or drawn on a canvas. Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- In the dialog where the animal is chosen (`src/color/fishChooser.ts`), left in the bar that holds "Close": a button with a dice icon and the text **"Surprise me"** (`data-testid="surprise-me"`, at least 56×56 px).
  It is there in both versions of the dialog: from "Change fish" and after sending.
- A tap opens a random animal exactly as if its card had been tapped. Never the one that is on the paper now.
- `pickSurprise(ids, currentId, random = Math.random)` in `src/color/surprise.ts`, pure. One animal or none to choose from → `null`, and the button isn't shown.
- The dice icon is an SVG made like the others in `src/color/icons.ts`.

## Existing test that may change, and only like this
`e2e/color-fish-chooser.spec.ts`: the number of buttons in the dialog, 26 → 27, and its comment.

## Acceptance criteria
1. Unit tests for `pickSurprise`: never the current one over 200 picks, every other one can come up, random value 0 and 0.9999, one id, no ids, a current id that isn't in the list.
2. e2e: tap "Surprise me" → the dialog closes, and the species name at the top is another one than before.
3. e2e: after sending → "Color another" → "Surprise me" → a new animal is on the paper, and it can be colored and sent.
4. e2e: at 390×720 and 1194×834 the button doesn't overlap "Close" or a card, and all 25 cards are still fully visible.

## Out of scope
An animation of the dice, remembering which animals were colored before.
