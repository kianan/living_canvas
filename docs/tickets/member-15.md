# member-15 — Nobody can claim an aquarium from before   🤖

**Goal:** "My aquariums" (member-04) is finished, but one hole must be closed before it goes live.

**The hole:** most aquariums from before the accounts have drawings but no row in `lc_tanks`. `POST /api/tank` creates the missing row with whatever key it is sent. So somebody who only knows the link (every child who scanned it) can make up a key, become the owner, and with member-09 delete everything. Read `docs/membership.md`, "Who may own a tank".

## Scope
**1. Server, `POST /api/tank`, with and without a token:** a row is only created for a tank that has **no drawings yet**.
- No row, and the tank has at least one drawing → no row is written. With a token the answer is `{ ok: false }`; without a token it is `{ ok: true }` as for any harmless repeat, so the display doesn't try again for ever. The tank goes on working as today, without limits.
- The number of drawings can't be read → nothing is written; the answer is 503.
- A row exists → exactly as now: only the matching key, only without an owner. **A row without a key (`key_hash` null) can never be claimed.**
- The check sits in the one place that both ways use, for Supabase and for the pretend server. The drawings are counted only when a row is missing, not on every visit.
- `docs/membership.md`: one sentence with this rule.

**2. The list:** aquariums from the same day look the same. The row shows the date **and the time** it was started, and the number of drawings; "open now" stands on its own second line. The time follows the browser's own format.

## Acceptance criteria
1. Unit tests, for the pretend store and for the Supabase requests: no row with a drawing + made-up key + token → `{ ok: false }`, no row, no owner; the same without a token → no row; no row without drawings → created and owned; the count fails → nothing written, 503; a row with `key_hash` null → refused with any key.
2. e2e (cloud): an aquarium with a drawing that was never registered: another account opens its link and signs in → "This aquarium isn't in your account", its list is empty, the drawing is still there. A direct request with a made-up key is refused too.
3. e2e: two aquariums started on the same day can be told apart by their time.
4. The tests of member-04 pass; only the text of the rows may change in them.

## Out of scope
Protecting the old aquariums in the database (member-05), deleting (member-09), hiding empty aquariums.
