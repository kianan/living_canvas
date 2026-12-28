# finish-12 — Home page: buy me a coffee   🤖🧑

**Goal:** a grown-up who likes Living Canvas can support it on Ko-fi, without the page feeling like it asks for money.

## Where, and why
At the end of the home page, after "For grown-ups" and right above the footer. By then a visitor knows what it is and that it is free. It is **not** at the top (the first job there is opening the aquarium), **not** on the coloring page and **not** on the big screen: children use those.

## Scope
Only `index.html` and `e2e/home.spec.ts`.
- A small section, `id="support"`, in the look of the page:
  - Heading: **Like it? Buy me a coffee.**
  - Text (word for word, approved by the user): **Living Canvas is free and made by one parent. If your kids love it, you can help keep it running.**
  - Link in the style of the second button (`btn other`), not the yellow main one: **Support me on Ko-fi** → `https://ko-fi.com/kianan`, opened in a new tab, `rel="noopener noreferrer"`.
  - Below it, smaller: **Using Living Canvas at your school, café or venue? Write to me and let’s work something out.** "Write to me" is a `mailto:` link to the contact address that the privacy page uses, subject "Living Canvas at our place". The user allowed this address on the home page (2026-12-28).
- A plain link only: no Ko-fi script, widget, picture or font. Nothing is loaded from Ko-fi before somebody taps.
- No pop-up, no counter, no goal. It doesn't say or suggest that a donation gives Premium or anything else.

## Acceptance criteria
1. e2e: the section comes after "For grown-ups" and before the footer; the link has exactly this address, a new tab and `noopener`.
2. e2e: opening the page makes no request outside our own address (the existing tests pass unchanged).
3. e2e: `/color/`, `/display/` and `/privacy/` contain no link to Ko-fi.
4. Readable with JavaScript off; no sideways scrolling at 390, 820 and 1280 px; the link is at least 44 px high.

## User before the merge
Look at a picture of the section and check the words. Open the Ko-fi address once.

## Out of scope
Payments on our own site, thank-you messages, Premium (finish-13).
