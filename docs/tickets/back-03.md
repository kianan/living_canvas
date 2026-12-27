# back-03 — Sunken ship

**Goal:** a little mystery: an old ship at the bottom of the sea, with treasure.

## Rules for every Backdrops ticket
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working, and nothing changes for families who don't choose: **Blue lagoon stays exactly as today.**
- Existing tests stay exactly as they are. No new dependencies, no picture files: everything is drawn in code, like `src/display/water/`.
- **The drawings are the stars.** Decorations are calm, a little darker or paler than the drawings, without faces and without outlines like the animals', so nobody takes them for a drawing. They stand behind the animals, except for a few low pieces at the
  sides, which never cover more than 10 % of the width in front. The title, the names, the QR code and the menu stay readable.
- The floor stays where it is: crabs, sea slugs and garden eels need it.
- Movement is pure, unit-tested math with time passed in and randomness injected. With `prefers-reduced-motion` nothing moves by itself. Nothing flashes.
- Everything created is freed again. With 40 animals the display stays at 60 frames per second on an ordinary laptop; a backdrop adds at most 0.5 ms per frame.
- Browser tests follow "gating or non-gating" in `AGENTS.md`.

## Scope
- New effect `wreck` in `src/display/water/`, added to the `wreck` backdrop in `theme.json`:
  - far back, to the left of the middle, the tilted silhouette of an old wooden ship: hull with planks, a broken mast with a torn sail, 3 or 4 round windows; 35 to 45 % of the screen's height, only a little darker than the water, so that it seems far away;
  - on the sand, small: an open treasure chest with a soft golden shine, an anchor, a few coins and a barrel, away from the QR code;
  - a warm, weak light in two of the windows.
- Movement: the sail moves very slowly; the light in the windows and the gold get a little brighter and darker over 4 to 7 seconds (by at most 25 %, never quickly); now and then a few bubbles rise from the chest, with the existing bubble effect.
- **Friendly, not scary:** no skeletons, skulls, weapons or monsters.

## Acceptance criteria
1. Unit tests: ship and chest stay visible and apart from the QR code's place on 16:9, 4:3, 21:9 and portrait; brightness stays in its limits, changes by at most 10 % per second, and is still with reduced motion.
2. e2e: with `wreck`, `sceneryInfo()` lists the effect; changing to `lagoon` removes it; no error on the page.
3. `@show` test: back and forth ten times leaves as many textures and geometries as at the start.
4. The report says how much time a frame takes with and without the ship. (The planner looks at pictures before merging. A white and a black drawing must both stand out.)

## Out of scope
Tapping the chest, hiding places for animals, sounds.
