# member-09 — Privacy page, and deleting my data

**Goal:** a grown-up understands what is stored, and can remove it. Google wants such a page before everybody may sign in.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- **The page is built in member-13; here it only gets the sentence about "Delete my data" and the link from "Account".** `/privacy/`, a plain page, linked from the first page and from "Account": what is stored (drawings, the names on them, the account's e-mail address and name from Google), where (Supabase, Vercel), for how long, who can see it (everyone who has
  the tank's link), visitor counting without cookies, no advertising, children need no account, how to have things deleted. Plain words, at most one screen and a half on a phone. The contact address is a placeholder that the user fills in.
- Settings menu → Account → **"Delete my data"**: explains in one sentence what goes, then the word DELETE has to be typed. `DELETE /api/me` removes the drawings of all tanks the account owns, the tanks, and the member.
  - **The sign-in itself in `auth.users` stays,** because the user's other app may use it. The text says: "Your sign-in is kept, because it can also be used for another app of ours. Write to us to remove it."
  - It works in steps that can be repeated: drawings first, then rows. If it stops halfway, the menu says so and the next try finishes it.
- Afterwards the screen is signed out and shows a new guest tank.

## Acceptance criteria
1. Unit tests: only my tanks are touched; a tank without an owner and somebody else's tank stay; a failure in the middle, then a second try; a call without a token does nothing.
2. A unit test makes sure that no code calls a function that deletes a user from `auth.users`.
3. e2e (cloud): typing something else than DELETE keeps the button off; after deleting, the old link shows an empty tank and the list is gone.
4. e2e: the privacy page opens from both places, without sign-in code and without Three.js, and has no horizontal scrolling at 390 px.

## User before the merge
Read the page and fill in the contact address. It is a plain description, not legal advice.

## Out of scope
A cookie banner, terms of use, downloading all drawings.
