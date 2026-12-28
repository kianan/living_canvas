# tank-18 — Settings on a phone: nothing on top of each other   🤖

**Goal:** at 390x760 the "Account" title and the line above it lie on top of "30 minutes" and "1 hour". The left column is squeezed smaller than its content, because `.settings-menu-column` has `min-height: 0` inside a grid with a limited height.

## Scope
- `src/display/style.css`: remove `min-height: 0` from `.settings-menu-column`, and give `.settings-menu-columns` `grid-auto-rows: max-content` and `align-content: start`, so that a column is always as high as its content and the area scrolls instead. With two columns both stay equally high: "Clear all animals" still sits at the bottom of the right column, next to "30 minutes" / "1 hour". Nothing else changes.
- `e2e/settings-columns.spec.ts`: new tests only.

## Acceptance criteria
1. e2e at 390x760, 390x600, 844x390 and 1180x688: no two visible controls or labels of the menu overlap, scrolled to the top and scrolled to the end. Compare the **controls and labels themselves** (`button`, `input`, `.settings-label`, the "Account" heading), not the boxes of the columns: those boxes were fine while the content lay on top of each other.
2. e2e at 390x760 and 844x390: each column is at least as high as its content (`scrollHeight <= clientHeight` for `.settings-menu-column`), and the scrolling area can be scrolled to its end with the last button completely visible.
3. e2e at 1180x688: the bottoms of `clear-all-animals` and `animals-stay-60` are at the same height (within 2px) as a guest.
4. The new test of criterion 1 fails without the change in `style.css`.
5. All other tests pass unchanged.

## Out of scope
Everything else.
