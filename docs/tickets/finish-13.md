# finish-13 — Home page: sign in, and ask for Premium   🤖🧑

**Goal:** a grown-up sees what signing in gives them, and how to ask for Premium.

**Goes live only after member-10** (limits switched on). Until then everybody already has everything, and the page would promise something that makes no difference.

## Where, and why
Inside "For grown-ups", which exists. That is where somebody looks who has questions about accounts; a child never needs it. The top of the page stays about coloring.

## Scope
Only `index.html`, `privacy/index.html` (one sentence) and their e2e tests.
- Right under the list of "For grown-ups", three cards next to each other (below each other on a phone):

| | Without signing in | Signed in, free | Premium |
|---|---|---|---|
| Animals swimming | 5 | 10 | up to 40, you choose |
| Animals to color | 10 | 15 | all 25 |
| My aquariums | – | yes | yes |

- Under it: **"Sign in on the big screen: open the aquarium, then Settings."** with a link to `/display/`.
- Then: **"Want Premium? Sign in once, then write to me and I'll switch it on for you."** with a link **Ask for Premium**: `mailto:` to the contact address that the privacy page uses, subject "Living Canvas Premium", and this text in the mail: "Hello, please switch on Premium for the Google account with this address: ".
- The item "Signing in is optional" stays, and says that aquariums are then kept together in the account.
- In step 3 of "How to start", "Pick one of 25 sea animals" becomes "Pick a sea animal": guests have 10.
- Privacy page: one sentence saying that whoever writes to us for Premium gives us their address, and that we use it only to switch Premium on and to answer.
- Premium has no price and is not connected with Ko-fi (finish-12). No countdown, no "only today", nothing on the coloring page.

## Acceptance criteria
1. The numbers are the same as the start values in `supabase/membership-1-tables.sql`; a unit test compares them, so that they can't drift apart unnoticed.
2. e2e: three cards side by side at 1280 px, below each other at 390 px, no sideways scrolling; readable with JavaScript off.
3. e2e: the mail link has the right address, subject and text; the link to `/display/` works.
4. e2e: `/color/` says nothing about Premium or signing in.
5. The other tests of the home page and the privacy page pass; only the sentences named here may change in them.

## User before the merge
Look at pictures (phone and laptop). The e-mail address may stand on the home page (user, 2026-12-28).

## How the user switches Premium on
Supabase → Authentication → Users: find the address, copy its id. Table Editor → `lc_members` → the row with that id → `plan` → `premium`.

## Out of scope
Paying for Premium, a form, switching it on automatically.
