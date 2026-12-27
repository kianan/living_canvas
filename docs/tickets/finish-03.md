# finish-03 — Keep my picture

**Goal:** the child keeps the finished drawing on the iPad.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are, except the ones named here. No new dependencies.
- Text from people is only set with `textContent` or drawn on a canvas. Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- On the card that appears after sending, next to "Color another": a button **"Keep picture"** (`data-testid="keep-picture"`), less prominent than "Color another".
- The picture: 1200×1200 px PNG, light blue background (`#dbeafe`), the drawing centered on it at up to 1000 px, below it the animal's name if it has one. Made in `src/color/keepPicture.ts` as soon as the card appears, so that the
  tap can use it at once.
- The tap: if `navigator.canShare({ files })` says yes, `navigator.share({ files })` (on an iPad: "Save Image"). Otherwise the file is downloaded. Closing the share sheet (`AbortError`) is not an error; any other failure of sharing falls back to
  the download.
- File name: `pictureFileName(species, name)`: only small letters, digits and `-`, for example `clownfish-nemo.png`; a name without such letters is left out; nothing left → `drawing.png`.
- If the picture can't be made, the button isn't shown. Sending and "Color another" never wait for it.
- Addresses made with `URL.createObjectURL` are released.

## Acceptance criteria
1. Unit tests for `pictureFileName`: with and without a name, spaces, accents, Chinese, emoji, `../../x`.
2. Unit tests for the tap with a pretend `navigator`: can share, can't share, share cancelled (no download), share fails (download).
3. e2e in Chrome: without sharing, a tap downloads a PNG of 1200×1200 with the right file name, whose corner is light blue and whose middle has the color of the drawing.
4. e2e: at 390×720 and 1194×834 both buttons are fully visible and don't overlap; the longest message still fits.
5. All existing tests for the card after sending pass unchanged.

## Out of scope
A gallery, keeping pictures of drawings that weren't sent, printing.
