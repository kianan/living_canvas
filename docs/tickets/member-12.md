# member-12 — Show "Sign in with Google" again   🤖

**Ready.** On 2026-12-28 the user confirmed: Google's branding is verified, and its sign-in screen says "Living Canvas".

**Goal:** a grown-up can sign in with Google on the big screen again.

Read `docs/code-map.md` first, and `docs/membership.md` for the safety rules.

## Scope
1. `SHOW_SIGN_IN` becomes `true` in `src/display/showSignIn.ts`. Its comment says that Google shows the name, and that `false` hides the button again.
2. The first page: "When Google sign-in is available, a grown-up can sign in" becomes "A grown-up can sign in", if that sentence is still there.
3. README, `docs/code-map.md`: they no longer say that sign-in is hidden.
4. Nothing else changes. The way to hide it stays, and so does its code.

## Acceptance criteria
1. Tests that expect the button hidden now expect it shown. Tests of the hidden way stay where they can still set it hidden; name each test that can't, and why, in the commit.
2. e2e (cloud): a guest opens the settings and sees "Account" with "Sign in with Google" and "For grown-ups. Children don't need an account."; pressing it goes to the sign-in address.
3. e2e (cloud): the tests in `e2e/cloud/account.spec.ts` pass without `lc.test.showSignIn`.
4. The menu fits and scrolls as before at 390x844, 820x1180 and 1280x720.
5. All other tests pass unchanged.

## User after the merge
Sign in once on the real big screen: every Google screen says "Living Canvas", and the name shows in the settings.

## Out of scope
"My aquariums" (member-04), limits (they stay off), the look of the menu.
