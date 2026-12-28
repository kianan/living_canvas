# back-03 — A little life in the pictures

**Goal:** each backdrop moves gently, so it doesn't look like a poster.

## Rules for every Backdrops ticket
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working, and nothing changes for families who don't choose: **Blue lagoon stays exactly as today.**
- Existing tests stay exactly as they are. No new dependencies. A backdrop is **one painted picture** plus a little movement drawn in code; the pictures are made by the planner in back-02.
- **The drawings are the stars.** Decorations are calm, a little darker or paler than the drawings, without faces and without outlines like the animals', so nobody takes them for a drawing. They stand behind the animals, except for a few low pieces at the
  sides, which never cover more than 10 % of the width in front. The title, the names, the QR code and the menu stay readable.
- The floor stays where it is: crabs, sea slugs and garden eels need it.
- Movement is pure, unit-tested math with time passed in and randomness injected. With `prefers-reduced-motion` nothing moves by itself. Nothing flashes.
- Everything created is freed again. With 40 animals the display stays at 60 frames per second on an ordinary laptop; a backdrop adds at most 0.5 ms per frame.
- Browser tests follow "gating or non-gating" in `AGENTS.md`.

## Scope
Three small new effects in `src/display/water/`, each with `update`, `resize`, `setReducedMotion` and `dispose`, named in `scenery`, with colors from the palette:
- **`drift`**: 60 to 90 tiny soft dots that sink or rise slowly. Snow in `ice` (sinking), sugar sparkle in `candy` (rising), dust in `wreck` (rising, few).
- **`twinkle`**: 40 to 60 small stars that get slowly brighter and darker (3 to 6 seconds, by at most 40 % per second), and every 40 to 90 seconds one soft shooting star. For `space`.
- **`glow`**: up to 3 round, warm lights at places given in `theme.json` (in parts of the picture's width and height), breathing by at most 25 % over 4 to 7 seconds. The windows and the chest in `wreck`, the sun in `sunset`, the window light in `bowl`.

A place in the picture stays the same place when the picture is cut for another screen shape.

## Files
- New: `src/display/water/drift.ts`, `twinkle.ts`, `glow.ts`, each with its math in `…Math.ts` beside it, like `bubbles.ts` and `bubblesMath.ts`.
- `src/display/water/index.ts` (creating the effects), `src/display/water/types.ts` (names, colors), `src/shared/types.ts` (schema for the places of the lights), `public/themes/aquarium/theme.json`.
- `src/display/backdrop.ts` has `backdropCrop`, which says what part of the picture is on the screen: use it for `glow`. `scene.ts` only where the crop has to be passed on.
- `src/display/backdrop.test.ts` compares the entry of the lagoon: it stays as it is.

## Places of the lights
Parts of the picture's width from the left and height **from the top**:
| Backdrop | Lights |
|---|---|
| `wreck` | windows 0.825 / 0.763 and 0.846 / 0.772 (small); chest 0.122 / 0.84 (larger, soft) |
| `sunset` | sun 0.195 / 0.12 (large, soft) |
| `bowl` | window 0.09 / 0.24 (large, very soft) |

## Acceptance criteria
1. Unit tests for each effect over a simulated minute: limits of place, number and brightness; the same result for long and short steps; nothing moves with reduced motion.
2. Unit test: `glow` stays on its place in the picture on 16:9, 4:3, 21:9 and portrait, and isn't drawn when that place is cut off.
3. e2e: every backdrop can be chosen without an error on the page, and `sceneryInfo()` lists its effects.
4. `@show` test: through all of them ten times leaves as many textures and geometries as at the start.
5. The report says how much time a frame takes for each backdrop.

## Out of scope
Animated pictures or videos, sounds.
