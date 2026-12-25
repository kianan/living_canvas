# member-07 — The types that belong to the plan

**Goal:** guests color 10 types, members 15. A child sees only what is there.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- The coloring page asks `GET /api/tank` while the first animal is already on the paper; nothing waits for the answer except the chooser button. The last answer is kept per tank on the iPad, for the next start.
- The chooser shows only the allowed types, in the order of `templates`. Its square grid follows the number of cards (10 to 16 → 4 × 4). No locks, no gray cards, no advertising.
- An unfinished drawing of a type that is no longer allowed is kept on the iPad, but not offered; the page opens with the first allowed one.
- No answer within 3 s → the first 10 of `unlockOrder`.
- `POST /api/drawings` refuses a type outside the plan with 403 `type_not_available`; a repeated sending of a drawing that is already stored still gets 200. The iPad then says "This animal can't swim here. Pick another one." and keeps the paint.
- Animals of any type that are already in a tank stay.

## Acceptance criteria
1. Unit tests: types for every plan; an unknown id in `unlockOrder` or a number above 25 breaks nothing.
2. Unit tests on the server: allowed, refused, repeated, limits off, protected, database down (→ accepted).
3. e2e (cloud, limits on): a guest's tank shows exactly the 10 cards of the list, a member's 15, a protected one 25.
4. e2e: no answer from the server → 10 cards, and the first drawing can be started at once.
5. e2e: the chooser at the five P3-01 sizes with 10 and 15 cards: all visible, none overlapping.
6. All existing chooser tests pass unchanged (they run without limits).

## Out of scope
Choosing which types a tank has, seasonal animals.
