# tank-09 — Nine big swimmers

**Goal:** the giants of the sea, next to the small fish.

(The aquarium already has a small friendly shark and a small jellyfish. They stay; the new sharks and the giant jellyfish must look clearly different from them and from each other.)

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
**Nine new templates**, added to `theme.json` after `garden-eels`, in this order, with their names in `names`. Same drawing style and rules as in `docs/tickets/tank-08.md` and `docs/tickets/P3-04.md`
(read both, and look at `fish-shark`, `jellyfish` and the seven animals of tank-08 first): 5 to 14 closed areas of at least 2500 px, 70 to 92 % of the width or height, at least 30 px from every edge,
thin parts at least 40 px wide. Friendly: closed smiles, no teeth, no blood, round eyes. Original drawings.

| Id | Name | What makes it recognizable | `.json` |
|---|---|---|---|
| `blue-whale` | Blue whale | Very long body, huge head with a long curved mouth line, 4 to 6 long throat grooves as areas below it, small back fin far back, wide flat tail, small eye low on the head. | right, x, size 2, bend 0.1, motion `paddle` |
| `whale-shark` | Whale shark | Broad flat head with a wide straight mouth at the very front, two back fins, tall upright tail, 6 to 8 large round spots, light belly. | right, x, size 1.8, bend 0.18 |
| `hammerhead` | Hammerhead shark | A wide hammer across the front of the head with an eye at its end, tall pointed back fin, slim body, gill lines. Recognizable from its outline alone. | right, x, size 1.5, bend 0.3 |
| `manta-ray` | Manta ray | Seen from above, swimming right: two large pointed wings up and down, two curled head fins at the front, thin tail (at least 40 px where it starts, 24 px at its end), 2 large shoulder patches, two eyes. | right, x, size 1.6, bend 0.08, motion `flap` |
| `dolphin` | Dolphin | Arched back, a short beak with a smile, curved back fin, one flipper, flat tail, light belly and a side band. | right, x, size 1.3, bend 0.22 |
| `giant-jellyfish` | Giant jellyfish | Front view. A wide, flat bell with 8 rounded flaps along its edge (the small one has a wavy edge), frilly thick arms in the middle, 4 to 6 long wavy tentacles outside. Sleepy face. | front, y, size 1.7, bend 0.4, motion `pulse` |
| `blacktip-shark` | Blacktip reef shark | Slim, pointed snout, and **separate areas for the tips** of the back fin, side fin and both tail ends, so children can color them. Gill lines. | right, x, size 1.25, bend 0.32 |
| `mola-mola` | Mola mola | Nearly round, as if cut off at the back: a wavy frill instead of a tail, one very tall fin up and one down, tiny round mouth, big eye, a few big patches. | right, x, size 1.4, bend 0.06, motion `paddle` |
| `tuna` | Tuna | Spindle-shaped, very pointed at both ends, thin sickle tail, a row of 4 or 5 small triangle fins above the tail and below it (inside one area, or as lines, if smaller than 2500 px), light belly. | right, x, size 1.2, bend 0.3 |

**One new way of moving**, `flap` (manta ray), a module like the others: long calm curves through the whole tank, the wings beat slowly (every 2.5 to 4 seconds; the height changes by at most 14 %, smoothly),
it glides between beats and rises a little with each. Tilts at most 15° and turns gently. With `prefers-reduced-motion`: an even glide without beating. `?motion=flap` works.

**Big animals fit in.** `baseSize` may now be up to 2. An animal of size 2 stays inside the tank at every depth and on every screen shape (16:9, 4:3, 21:9, portrait), never covers more than about 45 % of the width
when it swims at the very front, avoids the QR card when it is shown, is fully visible during its big entrance, and shrinks with the crowd like the others.
Giants (size 1.5 and more) prefer the middle and the back of the tank, so they don't hide the small ones for long. Animals that already exist don't change.

**The chooser** shows 25 cards at once, 5 × 5, no scrolling: at least 88×88 px at the four iPad sizes, at least 56×56 px at the phone size. Also after sending.

## Existing tests that may change, and only like this
- `src/shared/templates.test.ts`: the list of templates in order, and the upper limit of `baseSize` (1.5 → 2).
- `e2e/animals.spec.ts` and `e2e/color-fish-chooser.spec.ts`: numbers of cards, rows and waiting templates (16 → 25, 17 → 26 with Close, 15 → 24), minimum card sizes as above, and comments and titles about them.
- Tests that tank-08 added: the same numbers.
- `src/display/motions/motions.test.ts`: lists of all motion kinds.

## Acceptance criteria
1. The template tests of P3-04 pass for all 25.
2. Unit tests for `flap` over a simulated 2 minutes: stays in its area, never faster than its top speed, the same result for long and short steps, uses at least 60 % of the width, height never changes by more than 14 %.
3. Unit tests: an animal of size 2 on four screen shapes keeps the limits above; giants spend less than 25 % of the time in the front third of the depth; a small animal moves exactly as before.
4. e2e: the chooser at the five P3-01 sizes with 25 cards: all fully visible, none overlapping; also after sending.
5. e2e: each new animal can be filled, sent, and arrives on the display with the right motion and its name tag.
6. e2e: 40 animals, among them all nine new kinds, then clear all: as many textures and geometries as at the start. The report says how long one frame takes.
7. The report describes each animal in one or two sentences. (The planner looks at the pictures before merging.)

## Out of scope
Jumping out of the water, whale songs, groups or pages in the chooser, changing "Color your fish".
