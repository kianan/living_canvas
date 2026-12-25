# member-03 — Sign in on the big screen

**Goal:** a grown-up can sign in with Google and out again.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- Settings menu, new part at the top, "Account": signed out → a button **"Sign in with Google"** (at least 48 px) and one line "For grown-ups. Children don't need an account."; signed in → first name or e-mail address, the plan
  ("Member", "Premium"), and **"Sign out"**. The menu still fits at 1280×720; if it doesn't, it scrolls and "Clear all animals" stays last.
- `src/display/account.ts`: Supabase Auth with the PKCE flow in the same tab, back to `/display/`; own storage key `lc.auth`; the realtime client stays separate and without a session. The code is loaded only when the menu opens, when a
  session is stored, or when Google sends the browser back. After coming back, `code`, `state` and `error` disappear from the address at once (`history.replaceState`).
- **The tank survives signing in:** the same animals and QR code as before.
- `GET /api/me` with the checked token; it creates the member. An expired session signs out quietly and the aquarium goes on.
- Signing out asks nothing and starts a **new guest tank**, so that a borrowed screen shows nobody's aquarium. (From member-04 on, the old one is safe in the account; until then the button first says "Tap again: this aquarium leaves the screen".)
- Cancelled at Google or no network → "Couldn't sign in. Try again." in the menu; never an empty page.
- Only with the cloud transport. The analytics address stays without parameters.

## Acceptance criteria
1. Unit tests: token checks on the server (missing, wrong, expired, from another project) → 401 without details; `GET /api/me` creates a member once, also with two calls at the same time.
2. e2e (cloud, with a pretend Google): sign in → name and plan are shown, same tank, clean address; still signed in after a reload; sign out → a new tank, no `lc.auth` left.
3. e2e: cancelled sign-in shows the message, and the aquarium keeps working.
4. e2e: the coloring page and a signed-out display load no sign-in code.
5. Shortcuts and the other settings work as before.

## Out of scope
Other providers, signing in on the iPad, several accounts on one screen.
