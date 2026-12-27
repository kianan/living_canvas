# back-01 — Choose a backdrop

**Goal:** the family picks where their animals live, from five backdrops, and can change it at any time. (Replaces finish-08.)

## Rules for every Backdrops ticket
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working, and nothing changes for families who don't choose: **Blue lagoon stays exactly as today.**
- Existing tests stay exactly as they are. No new dependencies, no picture files: everything is drawn in code, like `src/display/water/`.
- **The drawings are the stars.** Decorations are calm, a little darker or paler than the drawings, without faces and without outlines like the animals', so nobody takes them for a drawing. They stand behind the animals, except for a few low pieces at the
  sides, which never cover more than 10 % of the width in front. The title, the names, the QR code and the menu stay readable.
- The floor stays where it is: crabs, sea slugs and garden eels need it.
- Movement is pure, unit-tested math with time passed in and randomness injected. With `prefers-reduced-motion` nothing moves by itself. Nothing flashes.
- Everything created is freed again. With 40 animals the display stays at 60 frames per second on an ordinary laptop; a backdrop adds at most 0.5 ms per frame.
- Browser tests follow "gating or non-gating" in `AGENTS.md`.

## The five backdrops
This ticket brings the colors and the choosing. The decorations come with back-02 to back-05; until then a backdrop is already usable without them.

| Id | Name | Behind (top → bottom) | Floor | Plants (base → tip) | Scenery now |
|---|---|---|---|---|---|
| `lagoon` | Blue lagoon | as today | as today | as today | as today |
| `reef` | Coral reef | `#2fb8c6` → `#0b4f6c` | warm sand, `#f3d9b1` | `#c2415b` → `#ff9a8b` | rays, floor, seaweed, bubbles |
| `wreck` | Sunken ship | `#12406b` → `#03101f` | gray-blue sand, `#5a6b7d` | `#0b4f5c` → `#2ba59b` | rays (weak), floor, seaweed, bubbles |
| `ice` | Icy sea | `#7cc4e0` → `#1f5f86` | snow, `#eaf5fa` | none | rays, floor, bubbles |
| `space` | Outer space | `#1b1446` → `#05030f` | moon dust, `#8d8a9c` | none | floor |

The other colors of `WaterPalette` are chosen to fit.

## Scope
- `theme.json` gets an optional `backdrops` list: id, name, `top`, `bottom`, `scenery`, and the palette colors that differ from today's; checked by the schema. The first one is the default. Without the list everything is as today, and there is no button.
- **Choosing:** a second round button to the left of the gear (`data-testid="backdrop-button"`, accessible name "Backdrop", at least 48 px). It appears and disappears with the gear. It opens a small panel (`data-testid="backdrop-panel"`) with the five as
  large buttons: a small picture in the backdrop's colors, and the name; the current one is marked. A tap changes the backdrop at once, and the panel stays open for trying. Escape, a tap outside, or the button closes it. Only one of the panel and the
  settings menu is open at a time. It works with arrow keys and Enter, like the menu, for the TV remote.
- The key `B` takes the next one, after the last the first again; not while somebody types, and not with Ctrl, Alt or Cmd.
- **The animals don't notice:** they go on swimming from where they are, with their names; none is loaded again. The change covers the background, the fog, the scenery, and the page's color behind the canvas. What belonged to the old one is freed.
- Saved on this screen under `lc.backdrop`; unknown or broken values → the default. After a reload the right one is there from the start, without a flash of another.
- It works in the flat and the puffy look, after a lost graphics context, and after a resize.
- `sceneryInfo()` in the test hook also returns the backdrop's id.
- An effect of a backdrop gets its colors from the palette it is given, so that back-02 to back-05 only add files and one line in `theme.json`. An unknown name in `scenery` is ignored with one `console.warn`, as now.

## Acceptance criteria
1. Unit tests: the schema (list, no list, wrong color, double id); the stored value (known, unknown, broken, storage that throws); `nextBackdrop(ids, current)`, also with an unknown current one.
2. A unit test makes sure that `lagoon` has today's colors and scenery.
3. e2e: choose "Outer space" → `sceneryInfo()` says `space`; the ids and the number of animals are the same as before; after a reload it is still `space`.
4. e2e: `B` five times → every id once, and back to the first; typing "Bob" as the aquarium's name changes nothing.
5. e2e: at 1280×720, 1024×768 and 1920×1080 the panel is fully visible and doesn't overlap the title, the gear or the QR code; it can be used with arrow keys and Enter only.
6. `@show` test: going through all five twice leaves as many textures and geometries as at the start.

## Planner before the merge
Pictures of all five with animals, names and the QR code.

## Out of scope
The decorations, own pictures, changing the backdrop from the iPad, a backdrop per time of day, sounds.
