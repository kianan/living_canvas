# tank-17 — Settings in two columns: the last bits   🤖

**Goal:** tank-16 is almost done and already in this folder (the layout and the changed old tests). Two things are missing: space beside the line in the middle, and the new tests.

**Read only** `docs/tickets/tank-16.md`, the part of `src/display/style.css` from `.settings-menu {` to `.settings-menu-title`, `e2e/cloud/account.spec.ts` and the first 60 lines of `e2e/display-settings.spec.ts`. Nothing else is needed; don't read `scene.ts` or `settingsMenu.ts`.

## Scope
**1. `src/display/style.css`:** the line between the columns touches the controls on its left.
- Two columns: `.settings-menu-column:first-child` gets `padding-right: 20px`, and `.settings-menu-columns` gets `column-gap: 20px`.
- One column (`max-width: 699px`): `.settings-menu-column:first-child` gets `padding-right: 0` and `padding-bottom: 16px`.
- Nothing else in this file changes.

**2. New file `e2e/settings-columns.spec.ts`:** criteria 1, 2, 3, 4, 6 and 7 of tank-16. Open `/display/?test=1`, press `s`. Compare positions with `boundingBox()`. For criterion 3 use `scrollIntoViewIfNeeded()` on `clear-all-animals`, then `getByTestId("settings-close").click()`.

**3. `e2e/cloud/account.spec.ts`:** one new test for criterion 5 of tank-16. Sign in the way the other tests in this file do.

## Acceptance criteria
1. Every criterion of tank-16 has a test.
2. At 1180x688 the right edge of `protect` is at least 16px left of the line (the right edge of the first `.settings-menu-column`).
3. No existing test changes.

## Out of scope
Everything else.
