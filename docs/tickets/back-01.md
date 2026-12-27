# back-01 — Choose a backdrop

**Goal:** the family picks where their animals live, from eight backdrops, and can change it at any time. (Replaces finish-08.)

## Rules for every Backdrops ticket
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working, and nothing changes for families who don't choose: **Blue lagoon stays exactly as today.**
- Existing tests stay exactly as they are. No new dependencies. A backdrop is **one painted picture** plus a little movement drawn in code; the pictures are made by the planner in back-02.
- **The drawings are the stars.** Decorations are calm, a little darker or paler than the drawings, without faces and without outlines like the animals', so nobody takes them for a drawing. They stand behind the animals, except for a few low pieces at the
  sides, which never cover more than 10 % of the width in front. The title, the names, the QR code and the menu stay readable.
- The floor stays where it is: crabs, sea slugs and garden eels need it.
- Movement is pure, unit-tested math with time passed in and randomness injected. With `prefers-reduced-motion` nothing moves by itself. Nothing flashes.
- Everything created is freed again. With 40 animals the display stays at 60 frames per second on an ordinary laptop; a backdrop adds at most 0.5 ms per frame.
- Browser tests follow "gating or non-gating" in `AGENTS.md`.

## The eight backdrops
| Id | Name | Picture | Moves (with effects that exist today) |
|---|---|---|---|
| `lagoon` | Blue lagoon | none: drawn in code, exactly as today | as today |
| `reef` | Coral reef | yes | rays, bubbles |
| `wreck` | Sunken ship | yes | bubbles |
| `ice` | Icy sea | yes | rays, bubbles |
| `space` | Outer space | yes | nothing yet |
| `candy` | Candy sea | yes | rays, bubbles |
| `bowl` | Fish bowl | yes | bubbles |
| `sunset` | Sunset | yes | rays, bubbles |

This ticket is built and tested with **one** picture, `candy`, which is already in `public/themes/aquarium/backdrops/candy.webp`. The others only add a file and an entry in `theme.json` (back-02).

## Scope
- `theme.json` gets an optional `backdrops` list: id, name, optional `image` (a file name in `backdrops/`, only letters, digits, `-` and `.webp`), `top` and `bottom` (for the fog, the page behind the canvas, and while the picture loads), `scenery`, and the palette
  colors that differ from today's; checked by the schema.
- **The picture** fills the screen without distortion: wide enough or high enough, cut at the sides or at the top, and **always resting on the bottom edge**, because crabs and sea slugs stand on its floor (its lowest 12 %). It lies behind everything,
  isn't touched by fog or light, and keeps its colors. With a picture, the drawn floor and seaweed are left out.
- A picture is loaded only when its backdrop is chosen, never on the coloring page. While it loads, and if it can't be loaded, the two colors are shown; the old picture stays until the new one is ready, so nothing flashes.
- The panel's small pictures are the real ones, scaled down, loaded only when the panel opens. The first one is the default. Without the list everything is as today, and there is no button.
- **Choosing:** a second round button to the left of the gear (`data-testid="backdrop-button"`, accessible name "Backdrop", at least 48 px). It appears and disappears with the gear. It opens a small panel (`data-testid="backdrop-panel"`) with one large
  button per backdrop: a small picture and the name; the current one is marked. A tap changes the backdrop at once, and the panel stays open for trying. Escape, a tap outside, or the button closes it. Only one of the panel and the
  settings menu is open at a time. It works with arrow keys and Enter, like the menu, for the TV remote.
- The key `B` takes the next one, after the last the first again; not while somebody types, and not with Ctrl, Alt or Cmd.
- **The animals don't notice:** they go on swimming from where they are, with their names; none is loaded again. The change covers the background, the fog, the scenery, and the page's color behind the canvas. What belonged to the old one is freed.
- Saved on this screen under `lc.backdrop`; unknown or broken values → the default. After a reload the right one is there from the start, without a flash of another.
- It works in the flat and the puffy look, after a lost graphics context, and after a resize.
- `sceneryInfo()` in the test hook also returns the backdrop's id.
- An unknown name in `scenery` is ignored with one `console.warn`, as now.

## Acceptance criteria
1. Unit tests: the schema (list, no list, wrong color, double id); the stored value (known, unknown, broken, storage that throws); `nextBackdrop(ids, current)`, also with an unknown current one.
2. A unit test makes sure that `lagoon` has today's colors and scenery.
3. e2e: choose "Candy sea" → `sceneryInfo()` says `candy`, with its picture loaded; the ids and the number of animals are the same as before; after a reload it is still `candy`. If the picture answers 404, the colors are shown and the animals swim.
4. e2e: `B` as often as there are backdrops → every id once, and back to the first; typing "Bob" as the aquarium's name changes nothing.
5. e2e: at 1280×720, 1024×768 and 1920×1080 the panel is fully visible and doesn't overlap the title, the gear or the QR code; it can be used with arrow keys and Enter only.
6. Unit tests for where the picture lies: 16:9, 4:3, 21:9 and portrait; no distortion, no gap, always on the bottom edge.
7. `@show` test: going through all of them twice leaves as many textures and geometries as at the start.

## Planner before the merge
Pictures of `lagoon` and `candy` with 12 and 40 animals, names and the QR code, in 16:9 and 4:3.

## Out of scope
New movement (back-03), own pictures uploaded by the family, changing the backdrop from the iPad, a backdrop per time of day, sounds.
