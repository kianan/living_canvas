# back-04 — Icy sea

**Goal:** bright, quiet and cold: under the ice at the pole.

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
- New effect `ice` in `src/display/water/`, added to the `ice` backdrop in `theme.json`:
  - along the top edge, the underside of a sheet of ice: an uneven, pale blue band, 5 to 9 % of the screen's height, with two or three gaps through which the light rays fall; the aquarium's name stays readable on it;
  - 2 or 3 large icebergs far back, seen from below, in flat, soft facets;
  - on the floor, snow drifts and a few clear ice crystals at the sides (6 to 14 % of the height);
  - fine snow that sinks slowly: 60 to 90 tiny, pale dots.
- Movement: the snow sinks and drifts a little; the icebergs rise and fall by at most 0.5 % of the height in 8 to 12 seconds.
- White drawings must stand out: behind the animals the water is never lighter than `#7cc4e0`.

## Acceptance criteria
1. Unit tests: the band and the icebergs stay in their limits on 16:9, 4:3, 21:9 and portrait; snow that leaves at the bottom comes back at the top; the same result for long and short steps; still with reduced motion.
2. e2e: with `ice`, `sceneryInfo()` lists the effect; changing to `lagoon` removes it; no error on the page.
3. e2e: the title's place has enough contrast: white text on the band behind it, at least 3 : 1 with its shadow.
4. `@show` test: back and forth ten times leaves as many textures and geometries as at the start.
5. The report says how much time a frame takes with and without the ice. (The planner looks at pictures before merging, with a white and a pale blue drawing.)

## Out of scope
Penguins, seals and polar bears (new animals to color would be a ticket of their own), a frozen look for the drawings.
