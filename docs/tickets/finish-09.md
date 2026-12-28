# finish-09 — A real home page   🤖🧑

**The user approved the mock-up on 2026-12-28. Starts after member-13 is merged.**

**Goal:** somebody who opens canvas.kianan.dev for the first time understands in a few seconds what it is, and how to start. It replaces the plain first page from member-13. Google also looks at this page when it checks the app's name.

Read `docs/code-map.md` first. **The mock-up is `docs/mockups/home.html`**: open it in a browser. Match its layout, colors, text and movement. Its links and pictures are examples; this ticket says what to use.

## The page, from top to bottom
1. **Name, title, one sentence, two buttons.** "Open the aquarium" goes to `/display/`. "How to start" jumps to the steps. No button to `/color/`: without the aquarium's code that page can only say "scan the code".
2. **The picture:** paper above, water below, with a wavy line between them. A clownfish dives through the line: only an outline above, colored in below. A turtle and an octopus swim in the water. At 390 px the clownfish is whole, and no other animal is cut off at the edge.
3. **How to start:** open the aquarium, scan the code, color and send.
4. **Eight places to swim:** a row of pictures to swipe through, one for each backdrop.
5. **For grown-ups:** no account for children; only people with the link; signing in is optional; no advertising.
6. **Bottom:** the link to `/privacy/`.

## Ready for more themes
The aquarium is the first theme; a jungle or the sky may follow. Later the top of the page becomes a carousel with one picture per theme, and what is below it changes with the theme.
- Everything about the aquarium (parts 1 to 4, without the name "Living Canvas") sits in **one block**: `<section data-theme="aquarium">`. Its own title, sentence, button, picture, steps and places are in there, and its colors are CSS variables on that block.
- What is the same for every theme stays outside: the name, "For grown-ups", the bottom. Those texts never say fish, sea or aquarium.
- A second theme must need only a second block and its pictures. No rule in the CSS and no id assumes that there is only one; ids start with the theme's name, such as `aquarium-start`.
- **Don't build the carousel now**: no arrows, no dots, no "coming soon". That is finish-10.

## Rules
- Every merge goes live by itself. Nothing changes on `/color/`, `/display/`, `/privacy/`, in `api/`, `server/` or the database.
- No new dependencies, no fonts or files from other sites, no Three.js, no sign-in code, no `/api/` calls. The only script is the visitor counter. The whole page can be read without JavaScript.
- **Pictures:** use `public/themes/aquarium/backdrops/*.webp` as they are, loaded only when needed. The lagoon has no picture, so draw it with its two colors from `theme.json`. No screenshots with a QR code. The outlines are the ones in `public/themes/aquarium/templates/`.
- The number of animals (25) and the names of the backdrops must match `theme.json`; a unit test compares them.
- Movement is slow, and stops with "reduce motion".
- The home-screen icon tags stay as they are.

## Acceptance criteria
1. Unit test: number of animals and backdrop names on the page equal those in `theme.json`.
2. e2e: "Open the aquarium" opens `/display/`; "How to start" brings the steps into view; "Privacy" opens `/privacy/`.
3. e2e: no sideways scrolling of the page at 390, 820 and 1280 px; the row of places scrolls by itself, by touch and by keyboard.
4. e2e: with JavaScript off, all text is there. With "reduce motion", nothing moves.
5. e2e: before scrolling, the page loads at most 300 kB, and nothing from another site except the visitor counter.
6. Older tests change only where they look for the first page's old link to `/color/` or its old text. Name each one in the commit.
7. `docs/code-map.md` has a line for the home page.

## User before the merge
Look at it on a phone and on a laptop.

## Out of scope
The carousel (finish-10), a second theme. The sign-in button (member-12), photos or a video of real children, languages other than English, a shop or prices.
