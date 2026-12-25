# member-05 — Protect the aquariums from before   🧑🤖

**Goal:** no aquarium that exists today gets smaller. **This comes before any limit.**

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Planner writes
`supabase/membership-2-protect.sql`:
- finds every tank that has drawings (`storage.objects`, bucket `tanks`, first part of the path is a UUID) and adds it to `lc_tanks` with `protected = true`; a tank that is already there and has **no owner** is only marked;
- changes and deletes nothing in `storage`, can be run again at any time, and prints how many tanks are protected.

`supabase/check-tank.sql`: put in a tank's id → is it protected, who owns it, how many drawings, which numbers apply with limits on.

## User does
1. Run `membership-2-protect.sql` in Supabase → SQL Editor.
2. Copy the link under the QR code of your child's aquarium. The part after `s=` is the id. Run `check-tank.sql` with it: **protected** must say `true`.
3. After member-04: make yourself its owner with `set-owner.sql`.

## Done when
The user has seen `true` for the child's aquarium. The same file is run once more in member-10, just before the limits are switched on.
