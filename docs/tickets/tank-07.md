# tank-07 — Hide the QR code

**Goal:** once everybody has joined, the whole screen belongs to the animals.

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
- **Setting "Show QR code"** in the menu, a large on/off switch (at least 44 px high, `role="switch"`, `data-testid="show-qr"`), between "Aquarium name" and "Animals stay". On by default.
  - Off hides the whole card: QR code and address. On brings it back. It fades in about 0.3 s, at once with `prefers-reduced-motion`.
  - `Q` on the keyboard does the same, also while the menu is closed.
  - Saved on this screen like the other settings. It stays as chosen after a refresh and after `N`. Broken or old values fall back to "on".
  - A hidden card can't be clicked, focused with Tab or read by a screen reader, and doesn't flash up while the page loads.
- **Only the picture is hidden.** The tank stays open: children who have already joined can still send, and the address and QR code are kept up to date, so they are right when shown again.
- **The animals use the free space:** with the card hidden, swimming, the big entrance and the name tags no longer avoid that corner. When it comes back, they move away as they do now; none jumps.
  - The scene reads the card's place through `getQrRect()`. "There is no card" must be remembered as well, so that the page isn't measured again in every frame, and a switch must take effect at once.
- The menu still fits without scrolling at 1280×720 and 1024×768, with the card shown and hidden.

## Existing tests that may change
None.

## Acceptance criteria
1. Unit tests for the setting: default on, saved, one broken value keeps the others.
2. e2e: the switch and `Q` hide and show the card; it stays hidden after a reload and after `N`; when shown again, address and QR code belong to the current tank.
3. e2e: typing "Queen" as the aquarium's name doesn't hide the card.
4. e2e: a drawing sent while the card is hidden arrives.
5. e2e: with the card hidden, the link can't be reached with Tab; an animal and its name can be in the corner where the card was, and leave it after the card is shown again.
6. e2e: nothing in the menu is cut off at the two small sizes, and nothing overlaps.

## Out of scope
Closing a tank to new children, hiding by itself after a while, moving or resizing the card.
