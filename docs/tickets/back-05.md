# back-05 — Outer space

**Goal:** the silly one: fish that swim through space, over the moon.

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
- New effect `space` in `src/display/water/`, added to the `space` backdrop in `theme.json`:
  - 150 to 220 stars of three sizes in two layers, a few of them pale yellow or blue;
  - a soft, wide band of violet and blue mist across the sky;
  - one large planet with a ring at the upper right (14 to 20 % of the height, not under the gear) and a small far one at the left, in muted colors;
  - craters on the floor, which is moon dust here, and a small flag without a picture;
  - instead of the bubbles, 8 to 14 tiny glowing dots that float up slowly.
- Movement: a few stars get slowly brighter and darker (3 to 6 seconds, never quickly); the near layer of stars drifts by at most 1 % of the width per minute; every 40 to 90 seconds a single soft shooting star, less than 1.2 seconds long.
- Everything else stays: the animals swim, the crab walks on the moon, and a new drawing still arrives with its splash.
- Black and dark blue drawings must stand out: behind the animals it is never darker than `#0c0824`, and the fog takes a violet tone.

## Acceptance criteria
1. Unit tests: number and size of the stars; planets stay visible and away from the title, the gear and the QR code on 16:9, 4:3, 21:9 and portrait; the times between shooting stars; brightness changes by at most 40 % per second;
   nothing moves with reduced motion.
2. e2e: with `space`, `sceneryInfo()` lists the effect and no bubbles; changing to `lagoon` removes it and brings the bubbles back; no error on the page.
3. `@show` test: back and forth ten times leaves as many textures and geometries as at the start.
4. The report says how much time a frame takes with and without the effect. (The planner looks at pictures before merging, with a black and a dark blue drawing.)

## Out of scope
Rockets, astronauts or aliens to color, animals that float upside down, another sound or word for the splash.
