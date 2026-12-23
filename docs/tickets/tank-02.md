# tank-02 — Older animals make room

**Goal:** the tank stays fresh by itself, all evening long.

## Rules for every Tank Keeper ticket
- Every merge goes live at canvas.kianan.dev by itself. Drawings that are already stored must keep working.
- Keep existing scripts and existing tests exactly as they are, unless this ticket names a test that may change. The h1 is "Aquarium" and the
  theme title stays visible until somebody chooses another name.
- The aquarium works the same with the local and the cloud transport, over plain http and https, and when `localStorage` is blocked.
- Keyboard shortcuts of the display (`N`, `L`, `F`, `S`) do nothing while somebody types in a field.
- Text that people type is only ever shown as text (`textContent` or drawn on a canvas), never as HTML.
- Server code: relative imports end in `.js`; no secret is logged or returned. No test contacts an outside service.
- Movement and rules are pure functions with unit tests; time is passed in, so tests don't wait. Time limits in display e2e tests go through `patient()`.
- Works with `prefers-reduced-motion`. No new dependencies.

## Scope
- **Setting "Animals stay"** in the menu, five large choices: **Until the tank is full** (default), 5 minutes, 15 minutes, 30 minutes, 1 hour.
  - With a time chosen, an animal swims away once it has been in the tank that long. One leaves at a time, about 2 seconds apart, oldest first, with the leaving swim that exists.
    A change of the setting works at once for everybody in the tank, still one by one.
  - The time counts from its arrival: for a live arrival this screen's clock, for one found after a refresh its `createdAt` (never in the future).
  - **A full tank always makes room**, whatever is chosen: over `maxOnScreen` the oldest leaves, as now.
- **Released animals don't come back.** Their ids are remembered in `localStorage` per tank, at most 500 per tank and 5 tanks. A refresh, a reconnect or a check for new drawings doesn't
  add them again. This also covers animals that left because the tank was full.
- **"Clear all animals"** in the menu: the first press turns the button into "Tap again to clear" for 4 seconds, the second makes everybody swim off, like `N`, but the tank and
  its QR code **stay the same**, so children who are coloring can still send. They don't come back after a refresh. Animals still loading or waiting in line are cleared too.
- **The server makes room as well:** today a tank refuses new drawings after 100, which would stop a long evening. Instead, it deletes the oldest drawings of that tank until the new one fits.
  `DrawingStore` gets `removeOldest(sessionId, keep)`. If deleting fails, answer 409 `tank_full` as before.
- `src/display/release.ts`: the rules, pure: who leaves when.
- Test hook: `window.__lc.display.setClock(ms)` or similar, so tests can jump ahead.

## Existing tests that may change
`server/drawingsHandler.test.ts`: only the part that expects 409 at 100 drawings, which becomes "the oldest makes room". The rest of that test stays. The fakes for `DrawingStore` get the new function.

## Acceptance criteria
1. Unit tests for the rules: nobody leaves with "until full"; with 5 minutes the right ones, oldest first, 2 s apart; a changed setting; a computer that slept for an hour; a clock that jumps back; `createdAt` in the future.
2. e2e: with 5 minutes and the clock moved ahead, animals leave one by one; a newer one stays; after a reload the released ones stay away.
3. e2e: clear all needs two presses; the count goes to 0; the QR code is the same; a drawing sent afterwards appears; a reload shows only that one. One press and 5 seconds: nothing happens.
4. e2e (cloud project): the same with the pretend server, including its regular check for new drawings.
5. Unit tests on the server: drawing number 101 is accepted and the oldest is gone; a retry of a stored one deletes nothing; a failing delete gives 409.
6. Unit tests for the remembered ids: limits, broken storage, blocked storage.

## Out of scope
Deleting from the cloud when an animal leaves the screen (the nightly cleanup does that), a gallery.
