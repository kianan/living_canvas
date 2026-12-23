# tank-04 — Give your animal a name

**Goal:** a child, or a grown-up helping, names the animal while coloring. It is never required.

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
- A name tag on the coloring page, near the animal but not on the drawing area: a tag-shaped button (at least 56×56 px, icon plus the name or a dotted line). Accessible name "Name tag", also when a name is
  shown. No other button's name may be part of it, and it contains no color word (tests find buttons by partial name).
- Tapping it opens a small panel: one large text field (at least 24 px text, so iPads don't zoom in), a big check mark button and an X. Enter also confirms. The panel stays visible above the
  on-screen keyboard (`visualViewport`), and drawing is paused while it is open. Shown with the 12-character limit from `cleanName`; what is typed is cleaned when confirmed.
  - `autocomplete="off"`, `autocapitalize="words"`, `spellcheck="false"`, `enterkeyhint="done"`.
  - Up to 4 names used on this device today are offered as large buttons, so brothers and sisters only tap. They are kept on the device only, and an X on each removes it.
- **One name per animal:** changing to another animal shows that one's name. After sending, that animal's name is empty again (its name stays in the suggestions).
- The name is part of the draft: it comes back after a refresh, together with the paint. Old drafts without a name still load.
- Sending passes the name on. "Your fish is swimming! 🐟" stays as it is. In the goodbye animation, the name swims along under the animal.
- Everything still fits at the five sizes from `docs/tickets/P3-01.md`, without scrolling and without making the drawing area more than 5 % smaller.

## Acceptance criteria
1. e2e: name an animal, send it, and the drawing on the other page has that name; without a name it has none.
2. e2e: two animals keep separate names; after sending, the name is gone and offered as a suggestion; a removed suggestion stays away.
3. e2e: a refresh keeps name and paint; a draft saved by the old version still loads.
4. e2e: X and Escape change nothing; Enter confirms; no stroke is drawn while the panel is open; undo isn't affected by names.
5. e2e: the five sizes, with the longest name shown ("WWWWWWWWWWWW"); every button at least 56×56 px and none overlapping.
6. e2e: with a small `visualViewport` (keyboard open), the field and the check mark are visible.
7. All existing tests pass unchanged, in particular those that count or look up buttons.

## Out of scope
Labels on the big screen, voice input, a list of forbidden words.
