# tank-05 — Name tags in the aquarium

**Goal:** "Look, that's mine!", from the sofa.

## Rules for every Tank Keeper ticket
- Every merge goes live at canvas.kianan.dev by itself. Drawings that are already stored must keep working.
- Keep existing scripts and existing tests exactly as they are, unless this ticket names a test that may change. The h1 is "Aquarium" and the
  theme title stays visible until somebody chooses another name.
- The aquarium works the same with the local and the cloud transport, over plain http and https, and when `localStorage` is blocked.
- Keyboard shortcuts of the display (`N`, `L`, `F`, `S`) do nothing while somebody types in a field.
- Text that people type is only ever shown as text (`textContent` or drawn on a canvas), never as HTML.
- Server code: relative imports end in `.js`; no secret is logged or returned. No test contacts an outside service.
- Movement and rules are pure functions with unit tests; time is passed in, so tests don't wait. Time limits in display e2e tests go through `patient()`.
- Works with `prefers-reduced-motion`. No new dependencies.

## Scope
- An animal with a name carries it below its body: white rounded letters with a dark, soft edge, readable on every background, also for Chinese and emoji (system fonts). An animal without a name has nothing.
- **Anchored:** it follows the animal's position, size and depth, including arrival, crowd size and leaving. It always stays upright and readable: it never mirrors, tilts, bends or turns with the body.
  - Placed by the animal's real shape, so a tall seahorse and a flat shark both have it just below. The crab's sits above it if there is no room between it and the bottom edge of the screen.
  - Size: grows and shrinks with depth, but the letters stay between 1.6 % and 4 % of the screen's height (about 17 to 43 px at 1080p). During the big entrance up to 7 %.
  - Far away or behind others it fades a little, never below 55 %. Tags are drawn in the depth order of their animals, so a nearer animal covers the tag of one behind it.
- **Two tags on top of each other:** the one farther away moves down smoothly by up to its own height, or fades, so that at least one is readable. No flicker: a decision holds for at least 1 second.
- Never over the QR card.
- One small texture per different name, shared, sharp at twice the pixel density, freed when the last animal with it is gone. 40 names cost less than 1 ms per frame on an ordinary laptop.
- Works in flat and puffy, after `L`, after a lost graphics context, and with `prefers-reduced-motion`.
- `src/display/nameTag.ts`: the placement rules, pure. Test hook: `positions()` also returns `name` and the tag's place on the screen.

## Acceptance criteria
1. Unit tests for placement: below the shape, size limits, crab near the bottom, two overlapping tags, no flicker over a simulated minute with 40 animals.
2. e2e: a named animal's tag stays within a small distance below it while it swims, turns and arrives; an unnamed one has none.
3. e2e: seen while the animal swims left, the tag isn't mirrored (compare its pixels with those of a right-swimming one).
4. e2e: 40 named animals, then clear all: as many textures and geometries as at the start.
5. e2e: `L`, a resize and a lost and restored graphics context keep the names.
6. The report says how long one frame takes with 40 names and with none. (The planner looks at pictures before merging.)

## Out of scope
Turning names off, colors for names, reading names aloud.
