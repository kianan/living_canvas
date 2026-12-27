# finish-01 — Protect this aquarium

**Goal:** nobody wipes the aquarium by accident.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are, except the ones named here. No new dependencies.
- Text from people is only set with `textContent` or drawn on a canvas. Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- Settings menu on the display: a switch **"Protect this aquarium"** (`data-testid="protect"`), directly under "Show QR code", built the same way (`role="switch"`, same look). Off by default. Saved on this screen under
  `lc.protect` with a small store like `createShowQrSettingsStore` in `src/display/settings.ts`; broken values count as off. It stays after a reload.
- While it is on:
  - `N` starts no new tank. A short message appears for 3 seconds at the bottom center: "This aquarium is protected. You can change that in Settings." (`data-testid="protected-message"`, `role="status"`).
  - "Clear all animals" is disabled and says "Protected".
- Switching protection **off** needs two taps: the first changes the label to "Tap again to unprotect" for 4 seconds, like "Clear all animals" does. Switching it on needs one.
- Everything else works as before: drawings arrive, a full tank still lets its oldest go, `L`, `F`, `S`, `Q`.

## Acceptance criteria
1. Unit tests for the store: default off, saved, broken value, storage that throws.
2. e2e: switch on → `N` keeps the same `data-session-id` and shows the message; "Clear all animals" is disabled; both still true after a reload.
3. e2e: one tap on the switch keeps the protection; two taps end it, and then `N` starts a new tank.
4. e2e: a drawing sent to a protected aquarium arrives.
5. e2e: at 1280×720 and 1024×768 the whole menu is visible without scrolling, and nothing overlaps.

## Out of scope
A password, protection against the iPad, "Animals stay" (it keeps working), protecting single animals.
