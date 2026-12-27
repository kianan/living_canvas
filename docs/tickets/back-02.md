# back-02 — Coral reef

**Goal:** a warm, colorful reef in which small fish feel at home.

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
- New effect `reef` in `src/display/water/`, added to the `reef` backdrop in `theme.json`. All shapes are simple, soft and drawn in code:
  - 3 kinds of coral: rounded "brain" domes with a few lines, branching "tree" corals, and fan corals; 8 to 12 pieces in groups at both sides and far back in the middle, 6 to 22 % of the screen's height;
  - 2 or 3 sponges like small vases, and a few starfish lying on the sand;
  - far behind, a pale row of rocks for depth.
- Fan corals sway very slowly (at most 3°, 5 to 8 seconds). The rest stands still.
- Colors from the palette: pink, orange, soft violet, sand; the back row paler, towards the color of the water.
- The arrangement is the same after every reload (fixed seed), and different on the left and the right.

## Acceptance criteria
1. Unit tests: positions and sizes stay in their limits on 16:9, 4:3, 21:9 and portrait; at most 10 % of the width is covered in front; the same seed gives the same reef; the sway never exceeds 3° and is 0 with reduced motion.
2. e2e: with `reef`, `sceneryInfo()` lists the effect; changing to `lagoon` removes it; no error on the page.
3. `@show` test: back and forth ten times leaves as many textures and geometries as at the start.
4. The report says how much time a frame takes with and without the reef. (The planner looks at pictures before merging, with 12 and with 40 animals.)

## Out of scope
Small fish as decoration (they would look like drawings), sea anemones that move.
