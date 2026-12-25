# member-02 — Plans and tanks in the database

**Goal:** the server knows the plan of every tank. Nothing is limited yet.

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

## Scope
- `supabase/membership-1-tables.sql`: the four tables, Row Level Security without policies, start values, `limits_on` = `false`. Can be run twice; the second time it changes no value that the user has edited.
- `server/plans.ts`, pure: `planOfTank({ limitsOn, tank, member, plans })` → `{ maxAnimals, types }`, with the order "off, protected, owner, guest". Numbers out of range are pulled into range.
- `server/membershipStore.ts`: an interface plus a Supabase and an in-memory version. One request may ask the database at most twice, and waits at most 1.5 s; then "in doubt, no limits".
- `GET /api/tank` and `POST /api/tank` (register with a key, without claiming).
- The display makes a tank key together with every new tank and registers it, once, quietly, with one more try at the next start. Without `localStorage` or network everything works as today.
- `theme.json`: `unlockOrder`, checked by the schema and a unit test: exactly the ids in `templates`, each once, `fish-basic` first.

## Acceptance criteria
1. Unit tests for `planOfTank`: every row of the table in `docs/membership.md`, limits off, protected with an owner, premium with and without a chosen number, unknown plan, missing rows.
2. Unit tests: a database that fails or takes 5 s gives today's behavior within 2 s.
3. Unit tests for the API: bad ids, bad keys, a second registration with another key changes nothing, answers and logs never contain a key, its hash or the owner.
4. A unit test reads the SQL file: every `create table` starts with `lc_`, has Row Level Security switched on, and there is no `policy`, no `trigger` and no `drop`.
5. e2e (cloud project): a new tank registers itself once; the QR code and the page address don't contain the key.
6. All existing tests pass unchanged.

## Planner and user before the merge
The user runs the SQL file. Then the planner checks with the public key that all four tables refuse to be read.

## Out of scope
Signing in, limits that somebody notices.
