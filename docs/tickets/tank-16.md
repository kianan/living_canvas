# tank-16 — Settings in the middle, in two columns   🤖

**Goal:** on an iPad (Safari, landscape) the settings menu is taller than the visible page: the title and the X scroll out of sight and the bottom is cut off. The X also has less space above it than to its right. Settings becomes a wide box in the middle of the screen with two columns, and the title row always stays in view.

## Files
Only `src/display/settingsMenu.ts` (order of the elements), `src/display/style.css`, and the tests named below. No new packages. Every class, `data-testid`, text and behaviour of the controls stays as it is.

## Scope
**1. Structure** (`settingsMenu.ts`, where `menu.append(...)` is):
```
section.settings-menu
├─ div.settings-menu-header          title, X (as now)
└─ div.settings-menu-columns
   ├─ div.settings-menu-column       nameField, showQrField, protectField, stayField
   └─ div.settings-menu-column       options.account (if there is one), actionsSection
```
`actionsSection` (Full screen, Clear all animals) is no longer a direct child of the menu, and the account no longer comes right after the header. Tab and the arrow keys follow this order by themselves: X, left column, right column.

**2. The box** (`style.css`):
- `.settings-menu`: fixed, centered both ways (`top: 50%; left: 50%; right: auto; transform: translate(-50%, -50%)`), `width: min(760px, calc(100vw - 32px))`, `max-height: calc(100vh - 32px)` followed by `max-height: calc(100dvh - 32px)` (on an iPad `100vh` is taller than what you see), `overflow: hidden`, `padding: 0`, `gap: 0`. Keep `display: flex; flex-direction: column` and the `[hidden]` rule.
- Behind it the screen is slightly dark: add `0 0 0 100vmax rgba(4, 18, 36, 0.45)` to its `box-shadow`. No extra element.
- Its `z-index` is higher than that of the gear and picture buttons (`.settings-button`), so they never cover the X on a phone.
- Delete the `@media (max-height: 1200px) and (min-width: 900px)` rule for `.settings-menu`: it is not needed any more.
- `.settings-menu-header`: doesn't shrink, padding `16px 16px 12px 20px`. The distance from the X to the top edge and to the right edge of the box is the same.
- `.settings-menu-columns`: the only part that scrolls (`flex: 1 1 auto; min-height: 0; overflow-y: auto`), a grid with two equal columns (`repeat(2, minmax(0, 1fr))`), 28px between them, padding `4px 20px 20px`. The rule `.settings-menu > * { flex-shrink: 0; }` must not apply to it.
- `.settings-menu-column`: a flex column, gap 14px, `min-width: 0`. A thin line (`1px solid rgba(255, 255, 255, 0.16)`) between the two columns.
- `.settings-account` loses its bottom line and bottom padding. `.settings-actions` keeps its top line and sits at the bottom of the right column (`margin-top: auto`).
- `.aquarium-list`: at most 176px high, scrolls by itself. Its rows never shrink (`flex-shrink: 0`): a row with "open now" on a second line shows both lines inside its border.

**3. Narrow screens** (`max-width: 699px`): one column, the left one first, then a thin line, then the right one; `.aquarium-list` has no height limit there. The title row stays in view while the rest scrolls.

## Tests that may change
The menu now lies on top of the screen, so it may cover the title, the QR code, the stats panel and the gear. In these tests, leave out **only** the pairs that contain `settings-menu`; all other pairs and checks stay:
- `e2e/display-settings.spec.ts`, "AC7: nothing overlaps…"
- `e2e/display-protect.spec.ts`, "the whole menu is visible without scrolling and nothing overlaps…"
- `e2e/display-hide-qr.spec.ts`, the test that compares `settings-menu` with other elements

A test that depends on the old order of the controls (account first) may follow the new order. If a click in a test is blocked because the menu now lies there, close the menu first. No other test changes.

## Acceptance criteria (Playwright)
1. At 1180x688, 1024x768 and 1280x720, menu open, as a guest: the box is in the middle (left and right space equal, top and bottom space equal, within 2px), completely inside the page, every control is visible without scrolling, and there are two columns: `aquarium-name-input` is left of `clear-all-animals`.
2. At 1180x688, 820x1050 and 390x760: the distance from `settings-close` to the top edge and to the right edge of `settings-menu` is equal (within 1px).
3. At 390x760 and 844x390: after scrolling to `clear-all-animals`, the title and the X are still completely visible, and a real click on the X closes the menu.
4. At 390x760: one column, no sideways scrolling.
5. Cloud test, signed in, 1180x688, four aquariums in "My aquariums": the box is inside the page, "Clear all animals" is visible without scrolling, and the text of the row with "open now" fits inside the row (`scrollHeight <= clientHeight`).
6. Down arrow from the X goes through the left column first, then the right.
7. Esc, the X and a click outside still close the menu; the focus goes back as before.

## Out of scope
New settings, other texts or colours, the backdrop panel, member-09.
