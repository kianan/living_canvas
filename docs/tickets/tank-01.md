# tank-01 — Clickable link, settings menu, aquarium name

**Goal:** a quiet place on the big screen for the grown-ups.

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
- **Link:** the address under the QR code is a real link (`<a data-testid="join-url">`, same text as now) that opens the coloring page in a new tab
  (`target="_blank"`, `rel="noopener"`). The QR picture is a link to the same place. Both follow a new tank.
- **Settings menu** on the display:
  - A round gear button at the top right (`data-testid="settings-button"`, 48 px, accessible name "Settings"). It shows while the mouse has moved in the last
    3 seconds (same rule as the hidden pointer), after a tap on the aquarium, or while the menu is open. Otherwise it is invisible and can't be tapped.
  - The button, or `S`, opens and closes the menu (`data-testid="settings-menu"`): a small panel at the top right that doesn't cover the QR card. Escape, a click outside it, or
    the X closes it. The aquarium keeps moving behind it. Focus moves in and returns.
  - Large text and controls (at least 44 px high): it is used from a sofa with a laptop or on a touch screen. If `?stats=1` is on, the two don't overlap.
- **Aquarium name** in the menu: a text field with up to 30 characters. The big title on the display shows it at once; empty means "Aquarium" again. With a name of its own, the
  small theme title below it stays as it is.
- `src/display/settings.ts`: settings are checked with zod, saved in `localStorage` for this screen, and shared by all tanks on it. Broken or old values fall back to the
  defaults one by one. Later tickets add settings here. `onChange` for the parts that react.

## Acceptance criteria
1. e2e: clicking the address opens the coloring page of this tank in a new tab; after `N` it opens the new tank's. The link text is unchanged.
2. e2e: the gear isn't visible at first, appears on mouse movement and disappears about 3 s later, but stays while the menu is open.
3. e2e: open and close with the button, `S`, Escape, a click outside and the X; focus returns.
4. e2e: typing "Nemo's Lagoon FNLS" in the name field changes the title and triggers no shortcut; it is still there after a reload and after `N`; emptying it brings "Aquarium" back.
5. e2e: `<b>x</b>` as a name is shown literally.
6. Unit tests for the settings: defaults, saving, broken JSON, one bad value among good ones, storage that throws.
7. e2e: nothing overlaps at 1920×1080, 1280×720 and 1024×768.

## Out of scope
Releasing animals, clearing, names of animals, passwords.
