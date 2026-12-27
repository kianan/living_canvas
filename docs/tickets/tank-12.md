# tank-12 — A reliable test for the wagging tail

**Goal:** the test "two screenshots of a slow fish 300 ms apart differ more in the tail half than in the head half" (`e2e/display-bodies.spec.ts`) passes every time while the tail wags, and fails when it doesn't.

## Why it fails now and then (about 1 in 8 under load)
- The wag starts at a **random** point (`wavePhase = Math.random() * 2π` in `scene.ts`). A slow fish wags about 0.9 times per second, so 300 ms is a bit more than a quarter of a wag. When the tail turns around
  halfway between the two pictures, it is back at nearly the same place, and the pictures hardly differ.
- Since P4-04 the light rays, the shimmer, the seaweed and the bubbles move behind the fish. They count as differences in both halves.

## Since tank-13
The test is **non-gating** (`{ tag: "@show" }`) and stays so: it needs a graphics card and real time. `npm run e2e` therefore skips it. To run it:
`npm run e2e:show -- e2e/display-bodies.spec.ts --project chromium`

## Rules
- Only `e2e/display-bodies.spec.ts` changes. No app code, no new test hook, no new dependency, no other test.
- No retries, and no weaker comparison: the tail must still move clearly more than the head (at least twice as much).

## Scope
- **No moving background:** the test serves `theme.json` with `scenery: []` through `page.route` (as `e2e/water-scenery.spec.ts` does), so that only the fish moves.
- **A whole wag instead of two moments:** take at least 8 pictures of the same area, spread over at least 1.3 seconds of the animation. For every pixel, take the difference between its largest and smallest
  value over all pictures (per color channel), and add these up for the tail half and the head half. The starting point then no longer matters.
- The fish swims very slowly. The area is chosen as now and stays the same for all pictures; the fish's own movement in that time must stay below 1 % of its width (use `speed: 0.01` or less, but not 0, which
  freezes it).
- The test's name says what it does now, and it keeps its `@show` tag. The first test in the file stays as it is.
- The skip on GitHub (`PATIENCE > 1`) stays: without a graphics card the pictures are too few and too far apart.

## Acceptance criteria
1. The tail half changes at least twice as much as the head half, and the total is greater than 0.
2. Both numbers are part of the error message when it fails.
3. The test takes less than 10 seconds on an ordinary laptop.
4. Lint, typecheck and all other tests pass unchanged.
5. The report says how often the new test was run, and the two numbers (tail and head) of at least three runs. If it couldn't be run, the report says so.

## Check before merging (planner)
- 40 repeats with 6 at a time: all pass, in Chrome and in the iPad browser.
- With the wag switched off on purpose (`uBend` = 0), and with the wave starting at the wrong end, the test fails. Both changes are undone afterwards.

## Out of scope
A fixed starting point for the wag, tests for other animals' movements.
