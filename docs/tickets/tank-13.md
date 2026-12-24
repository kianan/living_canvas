# tank-13 — Two groups of tests

**Goal:** only tests that always give the same answer decide whether a change is good (**gating** tests). Animation tests still run after every merge, but only leave a record (**non-gating** tests): nobody reads it
until it is needed.

In this ticket "always" means gating and "on demand" means non-gating: recorded after each merge, looked at on demand.

## Why
Running a test costs no tokens. An unreliable or unnecessary one does: a red result sends the ticket back to the builder, and somebody has to read the log. Of 62 build tries so far, 12 were sent back because of the
browser tests alone. Some of those were real mistakes, others only bad timing. The browser tests are also half as long as the app itself, and every line was written with tokens.

## The rule
A browser test belongs to **always** only if all four are true. Otherwise it is **on demand**, or it goes.
1. **Same answer every time**, on a slow computer without a graphics card too. It waits for a state, not for a number of seconds, and doesn't depend on chance.
2. **It protects something a family would notice:** coloring, undo, drafts, sending, arriving, names, settings, clearing, privacy, a page that opens.
3. **A cheaper test can't do it.** Rules and arithmetic belong in unit tests.
4. **No other test already checks it.**

On demand (tag `@show`): how something moves or looks while it moves, comparing pictures of moving things, frame times, texture and geometry counts, lost graphics context, crowds of 40, waiting for real seconds.

## Rules
- No app code changes. No test is loosened, and none is rewritten except to split it. A test only gets the tag, moves to another file, or is deleted as listed here.
- Unit tests stay as they are: 542 tests in under 3 seconds.
- No new dependency.

## Scope
- `package.json`: `e2e` = everything without `@show`; `e2e:show` = only `@show`; `e2e:all` = both.
- Tag with `{ tag: "@show" }`:
  - whole files: `display-motions`, `display-name-tags`, `display-stagecraft`, `display-smooth`, `display-bodies`, `puffy-look`, `water-scenery`, `cloud/release`;
  - single tests: in `seven-animals` the ones about turning (AC5), all 25 kinds (AC6) and `?motion=`; in `big-swimmers` the 40 animals (AC6) and `?motion=`; in `display` "x position changes over time"; in
    `display-settings` the gear that disappears after 3 s (AC2); in `display-hide-qr` the corner test (AC5); in `animals` AC3.
- Kept in **always** from those files, moved to `e2e/display-core.spec.ts` and shortened so that they wait for a state only: a named drawing arrives with its name; `L` switches the look and back; an animal of every
  template can be added without an error and `clear()` empties the tank; without WebGL a message appears.
- Delete duplicates: the chooser's layout is tested in `animals`, `seven-animals` and `big-swimmers`. Keep the one in `big-swimmers` (it covers all 25, both versions).
- `.github/workflows`: after a push, `e2e` only. A second workflow "Animation tests" that is started by hand (`workflow_dispatch`) runs `e2e:show`. Both keep the Playwright container.
- `AGENTS.md`: the rule above; the builder writes no `@show` test unless the ticket asks for one; the tester names a group for every new browser test (see below).
- `playwright.config.ts`: whatever the groups make unnecessary may go (for example the list of display files that the iPad skips on GitHub), if `e2e:all` still works.

## Acceptance criteria
1. `npm run e2e` takes less than 90 seconds on the Mac Studio, and passes 10 times in a row with 6 workers.
2. `e2e` + `e2e:show` together list every test that exists today, except the deleted ones. The report has a table: file, always, on demand, deleted, and why.
3. No test in **always** uses `waitForTimeout` with more than 100 ms, compares two pictures of something that moves, or reads frame times.
4. A drawing's whole way (color, name, send, arrive, reload, clear) is still tested in **always**, with the local and with the cloud transport.
5. GitHub needs less than 4 minutes after a push.
6. `npm run e2e:show -- --reporter=json` writes a result for every `@show` test, also when some fail (the factory's record is made from it).

## Planner's part, in the factory (not in this repo)
- **Record, don't analyse.** `factory record <repo>`, started in the background after each merge, runs `e2e:show` once on the Mac (it has a graphics card, GitHub doesn't) in a separate copy of the merged commit. It never
  calls an agent, never blocks or undoes a merge, and prints one line: "recorded: 41 passed, 2 unverified".
  - One line per run in `~/factory/records/<project>.jsonl`, kept for good: time, commit, ticket, how busy the computer was, and for every test: name, status, seconds, first line of the error.
  - **The status says only what is known.** A non-gating test is never recorded as "failed":
    - `passed` ✓: it passed on this merge.
    - `unverified` ?: it didn't pass, and nobody has looked yet. It may be a real fault or bad timing.
    - `broken` ✗: somebody looked, and the app really is at fault. `false-alarm` ~: somebody looked, and the app is fine.
    - `skipped`, `not recorded`: it didn't run.
    `factory verify <repo> <part of a test's name> broken|false-alarm "<reason>"` changes `unverified` into one of the two, with date and reason. The first result is kept next to it.
  - Playwright's pictures and full logs of **unverified** tests in `~/factory/records/<project>/<commit>/`, for the last 30 merges.
  - Only one recording at a time. If merges come faster, the newest waiting commit is recorded and the skipped ones are noted as "not recorded".
- `factory history <repo> <part of a test's name>` shows, without tokens: the last merges with their signs (✓ ? ✗ ~), the last commit it passed on, the first one after that where it didn't, and how often it didn't pass in all.
- **When a test has to be verified:** look at the history first. Mostly ✓ and then ? from one merge on → that merge is the suspect. ✓ and ? mixed → the test is probably unreliable. One single result proves nothing: run it 5 times.
- The **tester** becomes the test keeper: for each new or changed browser test, its verdict says `always`, `on-demand` or `drop`, with a reason. The same call as now, so no extra agent.
- The factory proves the claim by itself, without tokens: new or changed browser tests run 5 times. Not green every time → not allowed in **always**.
- If a browser test fails, the factory runs only that test again. Green the second time → noted as unreliable, and the builder is **not** called.
- `@show` results are never sent to the builder or the tester. The planner looks only when the user reports something, or when a ticket is about that very animation.

## Out of scope
Rewriting on-demand tests to make them reliable (tank-12 waits until somebody needs that test).
