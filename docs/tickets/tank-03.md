# tank-03 — Names travel with the drawing

**Goal:** a name given on the iPad arrives at the aquarium. Nothing to see yet.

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
- `src/shared/animalName.ts`, `cleanName(text): string | undefined`, used on both sides: normalizes (NFC), turns any run of white space into one space, trims, removes control characters, invisible
  characters and direction overrides (but keeps the joiners inside emoji), cuts to **12 visible characters** (`Intl.Segmenter`, with a simple fallback) and at most 48 UTF-8 bytes without
  breaking a character. Nothing left → `undefined`.
- **Cloud:** `CloudTransport.submit` sends the cleaned name as `n` in the address, only when there is one. The server cleans it again and never refuses a drawing because of its name.
  - There is no database: the name becomes part of the file name, `<sessionId>/<id>.<templateId>.<name as base64url of UTF-8>.png`; without a name it is as before. `list` reads both kinds and returns
    `name` when there is one. A name part that can't be read is ignored, and the drawing is still shown.
  - **Same id, other name** (a retry after changing the name) must not store a second drawing: before saving, look for a file in the tank's folder that starts with the id. If there is one, it counts as existing.
  - `StoredDrawing` and the JSON answer get an optional `name`. The pretend server behaves the same.
- **Local transport:** cleans the name the same way (it already stores one).
- Broadcast messages stay as they are: only the id.

## Existing tests that may change
`src/shared/transports/cloud.test.ts`: the test that says the name isn't sent. `server/*.test.ts` fakes, where `list` needs to support a search.

## Acceptance criteria
1. Unit tests for `cleanName`: spaces, 30 letters, Chinese, a family emoji (one character), accents in both forms, control and direction characters, only spaces, `../../x`, `<b>`.
2. Unit tests for the store: file names with and without a name; reading back; every allowed name survives the way there and back; damaged name parts; old files.
3. Unit tests: the same id with another name keeps one drawing and gives 200.
4. e2e (cloud project): a drawing submitted through the hook with the name "Zoë 🐢" is listed with it on another device.
5. The path never contains anything but letters, digits, `-`, `_`, `.` and one `/`.

## Out of scope
Fields and labels, a list of forbidden words.
