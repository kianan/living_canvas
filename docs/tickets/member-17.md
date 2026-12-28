# member-17 — Full aquarium: 500 is a soft limit   🤖

**Goal:** member-16 is right in everything that matters: a protected aquarium never loses a drawing. One new test asks for more than needed: exactly 500 even when several servers store at the same instant. **500 only keeps an aquarium from growing without end. A few drawings more, sent at the same moment, are fine.** A drawing must never wait for another one because of it.

## Scope
Only `server/drawingsHandler.ts`, `server/drawingsHandler.test.ts` and `docs/membership.md`.
1. `drawingsHandler.ts`: remove the queue (`pendingWrites`, `withTankWrite`). One slow send must not hold up the others. Everything else stays exactly as it is: the order of the checks, `removalPolicy`, the answers 200, 201, 409 and 503.
2. `drawingsHandler.test.ts`: remove the two tests "accepts only one of two concurrent sends at 499 protected drawings" and "keeps the protected limit when two API handlers share storage at 499". In their place one test: two sends at the same time at 499, protected → nothing is removed, no drawing is lost, 500 or 501 are stored, and the next send gets 409 `tank_full`.
3. One more test: the first send hangs in the storage; a second send to the same tank is answered all the same.
4. `docs/membership.md`, safety rule 1: "up to 500" becomes "up to about 500 (sends at the same moment may pass it by a few)".

## Acceptance criteria
1. Both new tests pass; all others stay unchanged and pass.
2. In no case with a protected tank, or a tank without a row, is `removeOldest` or the storage's `remove` called.

## Out of scope
A lock in the database or in the storage; everything else.
