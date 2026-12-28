# finish-11 — The home page's size limit counts with JavaScript on   🤖

**Goal:** the home page (finish-09) is finished and reviewed. One test asks for something that no page can do.

`e2e/home.spec.ts`, "initial phone load stays within 300 kB without scripts", fails with 471 kB. Browsers ignore `loading="lazy"` when JavaScript is off, on purpose, so that a site can't use it to follow how somebody scrolls. The 300 kB limit of finish-09 was meant for JavaScript on.

## Scope
Only `e2e/home.spec.ts`.
- With JavaScript off, the test checks that every request stays on our own site and none goes to `/api/`, without a size limit. Its name says so. A comment of one or two lines gives the reason above.
- With JavaScript on, both size tests stay exactly as they are: 300 kB, at the usual size and at 1080x1920.
- `index.html` and all other files stay as they are.

## Acceptance criteria
1. All tests in `e2e/home.spec.ts` pass in both browser projects.
2. The two tests with the 300 kB limit are unchanged.
3. The diff touches no other file.

## Out of scope
Making the pictures smaller, any change to the page.
