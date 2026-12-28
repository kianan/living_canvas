# member-13 — Privacy page, and a first page that says what this is   🤖

**Goal:** Google can check the app's name. It asks for a public home page that explains the app and links to a privacy page.

This is the page part of member-09, brought forward. "Delete my data" stays in member-09.
Read `docs/code-map.md` first, and `docs/membership.md` for the safety rules.

## The contact address
The user hasn't given it yet. Build with the stand-in `contact@example.com`, written **once** in `privacy/index.html` as `<a id="contact" href="mailto:contact@example.com">contact@example.com</a>`; other sentences link to `#contact`. Tests read the address from the page and don't repeat it.
Never take an address from git, a config file or anywhere else. **Not merged before the real address is in.**

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing aquariums, drawings and links keep working.
- No change to `api/`, `server/`, the database, the coloring page or the big screen. No new dependencies.
- The page tells the truth about today's code. If a sentence below doesn't match the code, stop and say so.

## Scope
**1. New page `/privacy/`** (`privacy/index.html`, added to `vite.config.ts`), title "Privacy — Living Canvas". Plain HTML and CSS that can be read without JavaScript. The visitor counter as on the first page is the only script.
Plain words, short parts, readable on a phone. It says:
- **Who:** Living Canvas is a small family project. Contact: the address, as a `mailto:` link.
- **What is stored:** the drawings that are sent; the name typed on a drawing, if there is one (tip: use a nickname); and, for a grown-up who signs in with Google, the e-mail address, name and profile picture address that Google sends, and which aquariums are theirs.
- **Why:** to show the drawings on the big screen, and to keep a grown-up's aquariums together. The Google data is used for nothing else, never sold, and never used for advertising.
- **Where:** Supabase (drawings and accounts) and Vercel (the website).
- **Who can see drawings:** everyone who has the aquarium's link or QR code.
- **How long:** until they are deleted. There is no automatic daily deletion. An aquarium keeps its newest 100 drawings; older ones are deleted.
- **On this device:** the browser remembers the aquarium, settings and unfinished pictures.
- **Counting visits:** Vercel Web Analytics, without cookies and without the aquarium's link.
- **Children** need no account.
- **Deleting:** write to the contact address to have drawings or an account removed.
- "Last changed: <date of the build>", and a link back to the first page.

**2. First page `/`:** under the title, one or two sentences: children color a sea animal on a tablet, and it swims on the big screen with everybody else's; a grown-up can sign in with Google to keep their aquarium. A small "Privacy" link at the bottom. The two existing links stay as they are.

**3.** One line for the page in `docs/code-map.md`.

## Acceptance criteria
1. The page has the same icon and home-screen tags as the first page; `src/shared/homeScreen.test.ts` covers it too.
2. e2e: `/` shows the sentence and the link; the link opens `/privacy/`; the page shows the contact as a `mailto:` link, and leads back to `/`.
3. e2e: with JavaScript off, all of the privacy text is there.
4. e2e: at 390 px wide, neither page scrolls sideways.
5. e2e: the privacy page loads no Three.js, no sign-in code, and calls no `/api/`.
6. All existing tests pass unchanged, except the list of pages in `homeScreen.test.ts`.

## User before the merge
Give the contact address, and read the page once. It is a plain description, not legal advice.

## Out of scope
"Delete my data" (member-09), showing the sign-in button (member-12), a cookie banner, terms of use, a new look for the first page.
