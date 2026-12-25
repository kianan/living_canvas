# member-08 — Premium: how many animals?

**Goal:** a premium owner decides how full the aquarium is.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- Settings menu, for the owner of the tank on the screen when the plan has `can_choose`: **"Animals in this aquarium"** with a big minus and plus (at least 48 px) and the number between them; steps of 1 up to 10, then of 5; from 1 to the plan's
  `max_animals`. Works with the arrow keys. It is saved 1 second after the last tap ("Saved"), per tank.
- `PATCH /api/me/tank`: only the owner, only with `can_choose`, only 1 to `max_animals`.
- The aquarium follows at once: fewer → the oldest leave one by one; more → stored drawings that left only because of the number come back, oldest first, without the big entrance.
- Everybody else doesn't see this setting. For a protected tank it starts at 40.
- **A protected tank with a chosen number uses that number.** The owner chose it, and it can be raised again: nothing was deleted.
- README: how the user makes somebody premium in Supabase (`lc_members.plan` → `premium`), and changes the numbers of a plan (`lc_plans`).

## Acceptance criteria
1. Unit tests: owner, somebody else, guest, member; 0, 41, 2.5, text; the plan's `max_animals` lowered below the chosen number.
2. e2e (cloud): premium sets 3 → three stay; sets 10 → the others are back; after a reload it is still 10; a second tank has its own number.
3. e2e: a member and a guest don't see the setting.
4. e2e: saving fails → "Couldn't save", and the old number is shown again.

## Out of scope
Payment, buying premium, more than 40 on the screen.
