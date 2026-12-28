# tank-19 — Settings: a spinner until we know who is signed in   🤖

**Goal:** a signed-in grown-up opens Settings and first sees "Sign in with Google", then "Sign out". Never show a sign-in state we don't know yet.

**Cause:** `mountAccount` in `src/display/account.ts` calls `guest()` before `restore()` has an answer. The guest view stays until `getSession()` **and** `/api/me` (up to 10 s) are done. Before that, while `account.ts` itself is loading, the section is empty (`src/display/main.ts`, `loadAccount`).

## Scope
Three states, and only these changes between them:

| State | When | What the Account section shows |
|---|---|---|
| Unknown | from opening Settings until the saved session is read (and refreshed, or the Google code exchanged) | "Account" title and a spinner. No sign-in, sign-out, "My aquariums" or delete controls |
| Guest | there is no session | as today |
| Signed in | as soon as there is a session, **without waiting for `/api/me`** | name (or email) and "Sign out"; " · Member" / " · Premium" is added to the same line when `/api/me` answers |

- The spinner starts in `main.ts`, before `account.ts` is loaded, and stays the same element until the state is known. Put it in one small shared helper; don't build it twice.
- The spinner is a CSS ring, about 24px, `role="status"` with the accessible name "Checking your account". It becomes visible only after 150 ms, so that a guest with a fast answer sees no flash. With `prefers-reduced-motion` it doesn't turn: show the text "Checking…" instead.
- The section keeps a minimum height while unknown, about that of the guest view, so that the right column doesn't jump. "Clear all animals" stays at the bottom.
- "My aquariums" is visible from the first signed-in moment, disabled until the aquarium check (`change`) is done. The line above it says "Checking this aquarium…" until it says "Saved to your account" (or the other two texts of today), so nothing moves.
- A waiting plan is not a failure: "Couldn't sign in. Try again." appears only when `/api/me` really failed, as today. A 401 still signs out and shows the guest view.
- Signing out while `/api/me` is still on its way: its late answer must not bring the signed-in view back.
- If loading `account.ts` fails: today's error text, and the next opening of Settings shows the spinner and tries again.
- With sign-in hidden (`showSignIn` false) the section stays hidden while unknown, as today.

Files: `src/display/account.ts`, `src/display/main.ts`, `src/display/style.css`, one small helper, tests.

## Acceptance criteria
1. e2e (cloud), saved session, `/api/me` held back: Settings shows the name and "Sign out" while it is held; after release the same line ends with "· Member". A `MutationObserver` started before the page's scripts never records "Sign in with Google" or "Couldn't sign in".
2. e2e (cloud), saved session that has expired, with the token refresh held back: the spinner is visible, and none of the buttons "Sign in with Google", "Sign out", "My aquariums" is. After release: name and "Sign out".
3. e2e (cloud), the `account.ts` script held back: the spinner is visible. After release, a guest sees an enabled "Sign in with Google" and no spinner.
4. e2e (cloud): sign out while `/api/me` is held, then release it: the guest view stays.
5. e2e (cloud), 1180x688: from the first signed-in moment until everything has loaded, "Sign out", "My aquariums" and "Clear all animals" don't move by more than 2px.
6. e2e (cloud), reduced motion: "Checking…" is visible and nothing is animated in the section.
7. Tests hold requests back with `page.route` and release them; no fixed waiting times. The test of criterion 1 fails without the change.
8. All other tests pass unchanged.

## Out of scope
The sign-in itself, the server, the text of the buttons, the colouring page.
