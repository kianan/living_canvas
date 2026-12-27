# finish-08 — Choose a background   (replaced by the Backdrops phase, `back-01`; don't build)

**Goal:** the family picks the sea their animals live in, and can change it at any time.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are. No new dependencies, no picture files: everything is drawn in code, as now.
- Buttons are at least 48 px high and work with keyboard, touch and a TV remote.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## The six backgrounds
| Id | Name | Water top → bottom | Sand | Plants (base → tip) | Scenery |
|---|---|---|---|---|---|
| `lagoon` | Blue lagoon | exactly as today | as today | as today | as today |
| `coral` | Coral reef | `#2fb8c6` → `#0b4f6c` | warm, `#f3d9b1` | coral pink, `#c2415b` → `#ff9a8b` | rays, floor, seaweed, bubbles |
| `kelp` | Kelp forest | `#4f9d69` → `#0d2b1f` | olive brown, `#8a7f55` | `#2f4a1e` → `#a3b84c` | rays, floor, seaweed, bubbles |
| `deep` | Deep sea | `#0b1e4b` → `#02040f` | slate, `#2b3550` | glowing, `#0b4f5c` → `#2be0d0` | floor, seaweed, bubbles (no rays) |
| `sunset` | Sunset | `#f08a5d` → `#3b1c4a` | violet, `#8d6a8a` | `#3a1f4d` → `#b0679a` | rays, floor, seaweed, bubbles |
| `ice` | Icy sea | `#7cc4e0` → `#1f5f86` | snow, `#eaf5fa` | `#3f86a6` → `#c9ecf7` | rays, floor, bubbles (no plants) |

The other colors of `WaterPalette` (rays, shimmer, back of the sand, stones, front plants, bubbles) are chosen to fit: calm, and never brighter or more colorful than the drawings.

## Scope
- `theme.json` gets an optional `backgrounds` list: id, name, `top`, `bottom`, `scenery`, and the colors that differ from today's palette; checked by the schema. The first one is the default. A theme without the list works as today and has no
  button for it.
- **Choosing:** a second round button to the left of the gear (`data-testid="background-button"`, accessible name "Background", a small wave or drop icon). It appears and disappears together with the gear. It opens a small panel
  (`data-testid="background-panel"`) with the six as large buttons, 2 columns × 3 rows: a stripe of the water's colors and the name; the current one is marked. A tap changes the sea at once, and the panel stays open for trying.
  Escape, a tap outside, or the button closes it. Only one of the panel and the settings menu is open at a time.
- The key `B` takes the next one, after the last the first again. It does nothing while somebody types.
- **The animals don't notice:** they go on swimming from where they are, with their names; none is loaded again. The change covers the water, the fog, the scenery, and the color of the page behind the canvas. What belonged to the old background is freed.
- Saved on this screen under `lc.background`; unknown or broken values → the default. After a reload the page shows the right one from the start, without a flash of the old.
- It also works in the flat and the puffy look, after a lost graphics context, and with `prefers-reduced-motion`.
- `sceneryInfo()` in the test hook also returns the background's id.

## Acceptance criteria
1. Unit tests: the schema (list, no list, a wrong color, a double id); the stored value (known, unknown, broken, storage that throws); `nextBackground(ids, current)`, also with an unknown current one.
2. A unit test makes sure that `lagoon` has today's colors and scenery, so nothing changes for families who don't choose.
3. e2e: open the panel, choose "Deep sea" → `sceneryInfo()` says `deep`, without rays; the ids and the number of animals are the same as before; after a reload it is still `deep`.
4. e2e: `B` six times → every id once, then the first again; typing "Bob" as the aquarium's name changes nothing.
5. e2e: at 1280×720, 1024×768 and 1920×1080 the panel is fully visible and doesn't overlap the title, the gear or the QR code.
6. `@show` test: after going through all six twice, there are as many textures and geometries as at the start.
7. The report has one line per background about the colors that were chosen. (The planner looks at pictures of all six, with animals, names and the QR code, before merging.)

## Out of scope
New decorations such as corals, a shipwreck, ice floes or glowing plankton (a ticket of their own, once the family has a favorite), sounds, a background for each time of day, uploading an own picture, changing the background from the iPad.
