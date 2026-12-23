# tank-08 — Seven new animals

**Goal:** more to color. Real, slightly odd sea animals that children can tell apart at once.

(The octopus and the angelfish were on the wish list too. They are already in the aquarium and stay as they are.)

## Rules for every Tank Keeper ticket
- Every merge goes live at canvas.kianan.dev by itself. Drawings that are already stored must keep working.
- Keep existing scripts and existing tests exactly as they are, unless this ticket names a test that may change. The h1 is "Aquarium" and the
  theme title stays visible until somebody chooses another name.
- The aquarium works the same with the local and the cloud transport, over plain http and https, and when `localStorage` is blocked.
- Keyboard shortcuts of the display (`N`, `L`, `F`, `S`, and the new `Q`) do nothing while somebody types in a field.
- Text that people type is only ever shown as text (`textContent` or drawn on a canvas), never as HTML.
- Server code: relative imports end in `.js`; no secret is logged or returned. No test contacts an outside service.
- Movement and rules are pure functions with unit tests; time is passed in, so tests don't wait. Time limits in display e2e tests go through `patient()`.
- Works with `prefers-reduced-motion`. No new dependencies.

## Scope
**Seven new templates**, added to `theme.json` after `crab`, in this order. Each has an `.svg` and a `.json`. Drawing style and rules as in `docs/tickets/P3-04.md`
(read it, and look at `fish-basic`, `fish-puffer`, `turtle` and `seahorse` first): viewBox `0 0 1024 1024`, one closed `#silhouette` around everything, `#outline` with lines of 10 to 14,
5 to 14 closed areas of at least 2500 px, 70 to 92 % of the width or height, at least 30 px from every edge. Friendly, simple, round, one style. Thin parts are at least 40 px wide. Original drawings.

| Id | Name | What makes it recognizable | `.json` |
|---|---|---|---|
| `clownfish` | Clownfish | Chubby oval body, three wide bands across it with gently curved edges, rounded fins and round tail, a smile. | right, x, size 0.85, bend 0.3 |
| `boxfish` | Boxfish | A body like a box with rounded corners, tiny fins, small tail on a short stalk, puckered lips, 4 to 6 big round spots. | right, x, size 0.8, bend 0.06 |
| `parrotfish` | Bumphead parrotfish | Big heavy fish with a large round bump on its forehead, a beak-like mouth, long low back fin, a few rows of large scales or bands. | right, x, size 1.4, bend 0.2 |
| `cuttlefish` | Giant cuttlefish | Long oval body seen from the side, a frilly fin along its whole lower or upper edge, a big eye with a W-shaped pupil, 5 or 6 short, thick arms at the front, wavy stripes on the back. | right, x, size 1.35, bend 0.12, motion `paddle` |
| `leaf-sheep` | Leaf sheep | A tiny sea slug: a round sheep-like face with two small dot eyes, two ear-like feelers, and 6 to 9 plump leaves standing on its back. | right, x, size 0.75, bend 0.08, motion `crawl` |
| `sea-bunny` | Sea bunny | A fluffy oval slug with a softly bumpy edge, two upright bunny ears, a little flower-like tuft at the back, a few big spots, small eyes, a smile. | right, x, size 0.7, bend 0.06, motion `crawl` |
| `garden-eels` | Garden eels | **Three** eels of different heights standing up out of one low mound of sand, each at least 80 px wide, with bands, a round eye and a smile, looking right. The mound is one or two areas. | front, y, size 1.15, bend 0.25, motion `sway` |

**Two new ways of moving**, modules like the others in `src/display/motions/`, both `staysOnFloor`:
- `crawl` (sea slugs): along the floor, slowly and steadily (0.12 to 0.35 units per second), with short rests. A soft wave stretches and squashes the body by at most 6 %, feet always on the sand.
  They turn gently when they change direction (the scene must not treat them like the crab, which never turns).
- `sway` (garden eels): they stand in one place. **The bottom stays still and the tops sway**, the opposite of a jellyfish, so the body wave gets a way to be anchored at the bottom. Works in the flat and the puffy look.
  About every 20 to 40 seconds they duck (height down to about 55 % with the bottom fixed, never less), glide up to 1.5 units along the floor, and rise again.
  If they stand where the QR card is, they do this at once and move away from it.
- With `prefers-reduced-motion`: `crawl` slow and even without squashing; `sway` only a small, slow sway, and no ducking except to leave the QR card.
- Arriving, leaving, name tags, releasing, `?motion=crawl` and `?motion=sway` work as for the crab.

**The chooser on the coloring page** shows all 16 cards at once, 4 × 4, no scrolling: at least 96×96 px at the four iPad sizes, at least 72×72 px at the phone size. Also after sending.
- The first nine cards keep their accessible names "Fish 1" to "Fish 9". The new ones are called by their name from the table ("Fish 10" would be found by a search for "Fish 1").
  Names come from an optional `names` record (id → name) in `theme.json`, checked by the schema; a template without one is "Fish" plus its number as now.
- The grid is square and follows the number of cards: 3 × 3 up to nine, 4 × 4 up to 16, 5 × 5 up to 25 (the next ticket brings it to 25). It is worked out, not written down once per number. The page is as quickly usable as before: the first template first, the others in the background.

## Existing tests that may change, and only like this
- `src/shared/templates.test.ts`: the list of templates in order.
- `e2e/animals.spec.ts`: AC2 (nine cards in 3×3 becomes sixteen in 4×4, the phone's minimum size becomes 72) and AC4 (8 waiting templates become 15; the count of cards called "Fish" plus a number stays 9).
- `e2e/color-fish-chooser.spec.ts`: total numbers of cards and buttons in the dialog (9 → 16, 10 → 17 with Close, 8 → 15 when one can't load), minimum card size on the phone, and the comments about them.
- `e2e/templates.spec.ts`: the eye rule may allow up to 6 small areas for `garden-eels`.
- `src/display/motions/motions.test.ts`: lists of all motion kinds.

## Acceptance criteria
1. The template tests of P3-04 pass for all 16.
2. Unit tests over a simulated 2 minutes for `crawl` and `sway`: always on the floor, never faster than their top speed, the same result for long and short steps, don't stop for good; `sway` keeps its bottom still
   while the top moves, and leaves the QR card's area within 6 seconds.
3. e2e: the chooser at the five P3-01 sizes with 16 cards: all fully visible, none overlapping; also in the version after sending.
4. e2e: each new animal can be filled, sent, and arrives on the display with the right motion; its name tag is visible.
5. e2e: a sea slug that changes direction is turned the other way; garden eels are never mirrored.
6. e2e: with all 16 kinds on the display, `L`, a resize and clear all work, and nothing is left over afterwards.
7. The report describes each animal in one or two sentences. (The planner looks at the pictures before merging.)

## Out of scope
Animals hiding in holes in the sand, color changes of the cuttlefish, groups or pages in the chooser, changing "Color your fish".
