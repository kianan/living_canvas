# finish-07 — Full screen with one tap   🤖🧑

**Goal:** a grown-up at the big screen can switch full screen on and off with a button, not only with the `F` key.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are. No new dependencies.
- Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- Settings menu on the display (`src/display/settingsMenu.ts`): a button **"Full screen"** (`data-testid="fullscreen"`),
  in the actions part, above "Clear all animals". "Clear all animals" stays the last button.
- A tap calls the existing `toggleFullscreen()` from `src/display/pointerHide.ts` (don't write a second one) and closes the menu.
- The text follows the real state, also when full screen is changed with `F` or `Esc`: **"Full screen"** when off,
  **"Exit full screen"** when on (listen to `fullscreenchange`; remove the listener when the menu is destroyed, if the menu has such a step).
- Where the browser has no full screen (`document.fullscreenEnabled` is false or missing, e.g. iPhone), the button isn't shown.
- **Older TV browsers** (Samsung projector / Tizen): `toggleFullscreen()` also tries the `webkit` versions when the standard
  ones are missing: `webkitFullscreenElement`, `webkitRequestFullscreen`, `webkitExitFullscreen`, and `webkitfullscreenchange`.
  "Available" means `fullscreenEnabled` or `webkitFullscreenEnabled` is true.
- The button works with a TV remote: it is a real `<button>`, reachable with arrow keys / Tab, and OK (Enter) presses it.
- The `F` key keeps working as today.
- A pure helper `fullscreenLabel(isOn: boolean): string` in `src/display/fullscreenButton.ts`, with the button code.

## Acceptance criteria
1. Unit tests: `fullscreenLabel` for on and off; the button is not created when full screen isn't available (pretend `document`);
   with a pretend `document` that only has the `webkit` versions, `toggleFullscreen()` turns full screen on and off.
2. e2e in Chrome: open the menu, tap "Full screen" → `document.fullscreenElement` is set, the menu is closed, and on opening it again the button says "Exit full screen". Tap it → full screen is off and it says "Full screen".
3. e2e: `F` turns full screen on → the button (menu opened afterwards) says "Exit full screen".
4. e2e: at 1280×720 and 1024×768 the whole menu still fits without scrolling, nothing overlaps, and "Clear all animals" is the last button.
5. 🧑 The user opens the display in the Samsung projector's browser and taps the button with the remote. If it does nothing there, note it in `docs/plan.md`; the button still helps on laptops.
