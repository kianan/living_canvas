# member-14 — The privacy page answers Google's four questions   🤖

**Goal:** Google's check said that the page "does not have sufficient content". Google wants to read how the app **accesses, uses, stores and shares** Google user data, that people are told about changes, and that the page clearly belongs to this app (https://support.google.com/cloud/answer/13806988).

## Scope
Only `privacy/index.html` and its test `e2e/privacy.spec.ts`. The contact address stays as it is.

**1. First lines:** the page is the privacy policy of Living Canvas at canvas.kianan.dev. The heading becomes "Privacy policy"; the title "Privacy policy — Living Canvas".

**2. The part "Google sign-in for grown-ups"** gets four short parts with these headings, and says no less than this:
- **What we get from Google:** only after a grown-up chooses "Sign in with Google": e-mail address, name, profile picture address, and the account's ID from Google. Never the password. No access to Gmail, Drive, contacts, calendar or anything else in the Google account.
- **What we use it for:** to sign the grown-up in, to show on the big screen's settings menu who is signed in, and to know which aquariums are theirs. Nothing else: no advertising, no profiles, no training of AI.
- **Where it is stored:** in our database at Supabase, sent over an encrypted connection. The browser of the big screen keeps the sign-in until "Sign out". It stays until the grown-up asks us to delete it.
- **Who we share it with:** nobody. We never sell it. Supabase (database and sign-in) and Vercel (website) process it for us, only to run Living Canvas.

**3. "Deleting your data":** write to the contact address to have drawings, or the account with its Google data, deleted. Living Canvas can also be removed in the Google account, under the apps with access (link to https://myaccount.google.com/connections); that ends the access, and doesn't delete what is stored.

**4. "Changes":** if we change how we use Google data, we say so on this page, with a new date, before the change starts.

The other parts stay, and nothing is said twice.

## Rules
- Compare each sentence with the code (`src/display/account.ts`, `server/meHandler.ts`, `docs/membership.md`). If one isn't true, stop and say which.
- Plain words. No template language, no "we may". No JavaScript needed.
- No other file changes. No new dependencies.

## Acceptance criteria
1. e2e, with JavaScript off: all the new headings and statements are visible.
2. The other tests of the page pass; only texts that moved or changed are updated.
3. No sideways scrolling at 390 px.

## Out of scope
The look of the page, the first page (finish-09), the "Delete my data" button (member-09).
