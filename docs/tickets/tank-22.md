# tank-22 — Account tests don't share one made-up person   🤖

**Goal:** "four aquariums fit in landscape settings…" (`e2e/cloud/account.spec.ts`) sometimes fails first and then passes. `pretendGoogle` gives every test the token `"pretend-access"`, which the pretend server treats as one person, so tests that run at the same time see each other's aquariums and `account.tanks[0]` can belong to another test.

## Scope
Tests only: no file in `src/`, `server/` or `api/` changes.
- `e2e/cloud/account.spec.ts`: `pretendGoogle` uses a new `"pretend-access-" + randomUUID()` for each call (the pretend server already gives each of these its own person; see `e2e/cloud/aquariums.spec.ts`).
- `e2e/cloud/hiddenSignIn.spec.ts`: the same in `seedAccount`.
- **These two token lines are meant to change.** No assertion changes.

## Acceptance criteria
1. No file in `e2e/` contains the bare token `"pretend-access"`.
2. `account.spec.ts` and `hiddenSignIn.spec.ts` pass 10 times in a row with `--repeat-each=10` and retries off.
3. All other tests pass unchanged.

## Out of scope
Longer timeouts, more retries, skipping tests.
