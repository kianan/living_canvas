# member-09 — Deleting my data   🤖🧑

**Goal:** a grown-up can remove what Living Canvas keeps for their account, without writing an e-mail.

Starts after member-04 is merged. Read `docs/code-map.md`, then `docs/membership.md`: design, safety rules and rules for every ticket. The privacy page exists already (member-13, member-14).

**This deletes children's drawings for good. In doubt, delete nothing and say so.**

## Scope
- Settings menu → Account: a link to `/privacy/`, and **"Delete my data"**. It first says exactly what goes, with numbers from the server: "This deletes 3 aquariums with 41 drawings. It can't be undone." Then the word DELETE has to be typed.
- **Place:** the settings menu has two columns since tank-16. The link and the button are small text links side by side under "Sign out" in the right column, only for somebody who is signed in. The question, the numbers and the field for DELETE take the place of the account part while they are open, with a "Cancel" button. At 1180x688 nothing is cut off, with "My aquariums" closed; `e2e/settings-columns.spec.ts` passes unchanged.
- `DELETE /api/me` removes the drawings of **all** tanks the account owns (not only the 20 in the list), then those tanks, then the member.
  - It checks the owner of each tank again on the server right before deleting its drawings. No tank id is ever taken from the browser.
  - **A protected tank (`lc_tanks.protected`) is never deleted.** It keeps its drawings, its row and its protection, and only loses its owner. The text names it: "1 protected aquarium stays, and is no longer in your account."
  - It works in steps that can be repeated: drawings, tanks, member. If it stops halfway, the menu says so, and the next try finishes it.
- **A screen with "Protect this aquarium" on** doesn't offer the button; one line says to turn Protect off first.
- **The sign-in itself in `auth.users` stays,** because the user's other app may use it. The text says: "Your Google sign-in details (e-mail, name) are kept, because another app of ours may use them. Write to us to remove them." with the link to `/privacy/`.
- Afterwards the screen is signed out and shows a new guest tank.
- Privacy page, "Deleting your data": one more sentence about the button and what it leaves; the rest stays.

## Acceptance criteria
1. Unit tests: only my tanks are touched; a tank without an owner, somebody else's tank and a protected tank keep every drawing; more than 20 tanks; a failure after each step, then a second try that finishes; a call without a token, or with a bad one, does nothing.
2. Unit test: a tank that changes its owner between the list and the delete keeps its drawings.
3. A unit test makes sure that no code calls a function that deletes a user from `auth.users`.
4. e2e (cloud): the numbers are right; anything else than DELETE keeps the button off; after deleting, the old link shows an empty tank, the list is gone and the screen is signed out.
5. e2e (cloud): with Protect on, there is no way to delete.
6. e2e: the privacy page says the new sentence, with JavaScript off, and doesn't scroll sideways at 390 px.

## User before the merge
Look at pictures of each step and say yes. Tests run only against the pretend server, never against real drawings.

## Out of scope
Deleting a single tank or drawing, downloading all drawings, a cookie banner, terms of use.
