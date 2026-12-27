# finish-05 — A photo of the aquarium

**Goal:** keep a picture of the whole aquarium with everybody's animals.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are, except the ones named here. No new dependencies.
- Text from people is only set with `textContent` or drawn on a canvas. Buttons are at least 48 px high and work with keyboard and touch.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- Settings menu on the display: a button **"Take a photo"** (`data-testid="take-photo"`), above "Clear all animals". Also the key `P`, which does nothing while somebody types.
- The photo is the 3D scene as it is on the screen, with the animals and their names, in the scene's own pixel size, plus the aquarium's name at the top left and the date below it, written like the title on the page. Without the QR code, the menu
  and `?stats=1`.
- `DisplayScene` gets `capture(): Promise<Blob | null>`: it draws one frame and reads the canvas **in the same step** (the browser throws the picture away afterwards; don't switch on `preserveDrawingBuffer`).
- `src/display/photo.ts` adds the text on a 2D canvas and downloads the PNG. File name from `photoFileName(aquariumName, date)`: `nemos-lagoon-2026-12-27.png`; only small letters, digits and `-`; without usable letters `aquarium-…`.
- A white flash of 0.2 seconds shows that it worked; with `prefers-reduced-motion` the button only says "Saved". While a photo is being made, another tap does nothing.
- Without a picture (lost graphics context, no WebGL) the button says "Couldn't take a photo" for 3 seconds.

## Acceptance criteria
1. Unit tests for `photoFileName`: spaces, apostrophe, accents, Chinese, emoji, empty, a fixed date.
2. e2e in Chrome: with one named animal, the button downloads a PNG as large as the scene's canvas; it isn't one single color; the file name is right.
3. e2e: `P` takes a photo; typing "Pip" as the aquarium's name doesn't.
4. e2e: at 1280×720 the menu still fits, and "Clear all animals" is the last button.
5. The aquarium goes on moving afterwards, and the number of textures and geometries is unchanged.

## Out of scope
Videos, sending the photo to the iPad, a gallery.
