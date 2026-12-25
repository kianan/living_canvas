# member-06 — As many animals as the plan allows

**Goal:** 5 for guests, 10 for members. The oldest swims away.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- `GET /api/drawings` lists the newest `maxAnimals` of the tank (today 60). **`POST` and storage stay as they are:** up to 100 are kept, nothing is deleted because of a plan.
- The display asks `GET /api/tank` at the start, after signing in or out, after opening another tank, and every 10 minutes, and uses the smaller of `maxAnimals` and the theme's `maxOnScreen`. If the number gets smaller, the oldest leave one by one,
  2 seconds apart, with the leaving swim that exists; if it gets bigger, nothing happens at once.
- **An animal that left because of the plan** is not remembered as released, so that it can come back after an upgrade. Cleared and timed-out ones stay away as today.
- The settings menu shows "5 of 5 animals. The oldest makes room." and, for guests, "Sign in for 10". Nothing of this on the iPad.
- With `limits_on` = `false`, a protected tank or a failed answer: exactly as today.

## Acceptance criteria
1. Unit tests on the server: 12 stored drawings → a guest gets the newest 5, oldest first; a member 10; premium its number; protected and limits off as today. In none of these cases `removeOldest` is called.
2. Unit tests on the display: number down, up, unchanged, no answer; which animals leave, and in what order.
3. e2e (cloud, limits on): a guest's sixth animal arrives and the first one leaves; after a reload there are the newest 5; after signing in, 10 fit, and stored ones are back after a reload.
4. e2e (cloud): with limits off, 12 animals stay.
5. The number in the database of the pretend server changes from 5 to 7 → the display follows without a reload.

## Out of scope
Types (member-07), choosing the number (member-08), telling a child that a tank is full.
