# member-11 — Hide "Sign in with Google" for now   🤖

**Goal:** nobody is offered the Google sign-in until Google shows "Living Canvas" instead of a technical address. Everything behind it stays, and one word brings it back.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing aquariums, drawings and links keep working.
- Only the display's page changes. No change to `api/`, `server/`, the database, or the plans. No sign-in code is deleted. No new dependencies.
- New browser tests are gating and wait for a state, never for a time.

## Scope
- New file `src/display/showSignIn.ts`: `const SHOW_SIGN_IN: boolean = false;` with a comment: set it to `true` when Google shows the app's name (member-12). It exports `signInShown(storage)`:
  - `true` when the constant is `true`;
  - in the pretend build only (`__LC_FAKE_API__`), also `true` when the storage has `lc.test.showSignIn` = `1`, so that the sign-in tests keep running. In the real build that key does nothing. Blocked storage → `false`.
- **Hidden and nobody signed in:** the settings menu has no "Account" part at all: no title, no text, no button, no divider, no empty gap. Opening the menu doesn't load the sign-in code.
- **Hidden, but somebody is already signed in on this screen** (`lc.auth` is there): the part appears as today, with the name and "Sign out", as soon as the sign-in is confirmed. After signing out, or if the sign-in turns out to be invalid, the whole part disappears. Signing out does with the aquarium exactly what it does today, also when it is protected.
- **Hidden, and the page is opened by Google's way back** (a sign-in that was started before this went live): it is finished as today. If it fails, the part stays hidden, and no error text is shown.
- **Shown** (constant `true`): exactly as today.
- Make sure that `hidden` really hides: the menu's CSS gives its parts a `display`.
- README: one short sentence on where to switch it on again.

## Acceptance criteria
1. Unit tests for `signInShown`: hidden by default; the test key counts only in the pretend build; blocked storage.
2. e2e (cloud): a guest opens the settings: no "Account", no "Sign in with Google"; the first part of the menu is "Aquarium name"; the sign-in script is never requested.
3. e2e (cloud): with a signed-in session and the button hidden: name and "Sign out" are there, also after a reload; after signing out, the part is gone.
4. The existing tests in `e2e/cloud/account.spec.ts` pass with `lc.test.showSignIn` set before the page loads. Nothing else in them changes, and none is removed or skipped.
5. All other existing tests pass unchanged, also the ones for the menu's layout.

## Out of scope
The app's name at Google, the privacy page (member-09), switching off the sign-in at Supabase, `/api/me`.
