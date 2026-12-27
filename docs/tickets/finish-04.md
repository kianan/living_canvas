# finish-04 — An icon on the home screen   🤖🧑

**Goal:** the coloring page opens like an app, without the browser's bars.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are, except the ones named here. No new dependencies.
- Text from people is only set with `textContent` or drawn on a canvas. Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- `color/index.html`, `display/index.html` and `index.html` get:
  - `<link rel="icon" type="image/png" href="/icons/icon-180.png">` instead of the empty one, and `<link rel="apple-touch-icon" href="/icons/icon-180.png">`. Both pictures are already in `public/icons/`; don't change them.
  - `<meta name="mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-status-bar-style" content="default">`.
  - `<meta name="apple-mobile-web-app-title">`: "Color" on the coloring page, "Aquarium" on the display, "Living Canvas" on the first page.
  - `<meta name="theme-color">`: `#dbeafe` for coloring, `#08294d` for the display, `#dbeafe` for the first page.
- **No web app manifest.** With one, the iPad would open a fixed start address, and the tank's id (`?s=…`) would be lost. Without one it keeps the address that was open.
- README: a short part "On the iPad's home screen": open the link from the QR code in Safari → Share → "Add to Home Screen". The icon belongs to **this** aquarium; after a new tank it has to be added again.

## Acceptance criteria
1. A unit test reads the three HTML files: every tag above is there once, with the right value, and no file has `rel="manifest"`.
2. e2e: the icon's address answers with a PNG of 180×180 on the built page.
3. The coloring page keeps its `referrer` and `viewport` settings.
4. All existing tests pass unchanged.

## User, after the merge
Add the page to the iPad's home screen. Does it open without bars, with the right aquarium? Does sending work? Is the top edge free of the clock?

## Out of scope
Working without internet, notifications, an app in the App Store.
