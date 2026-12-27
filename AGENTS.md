# Rules for coding agents (builder and tester)

Read `CLAUDE.md` for the architecture. Read `docs/code-map.md` before you search the code: it says which file does what. Work on exactly one ticket from `docs/tickets/`.

## Everyone
- Stay inside the ticket's scope. If something outside it is needed, stop and say so in
  your report instead of doing it.
- Do not add dependencies the ticket does not list, unless you explain why in the report.
- Keep `docs/code-map.md` right when you add, move or split a file.
- Never commit secrets. Never edit `.env*`, `docs/plan.md`, or other tickets.
- TypeScript strict mode; no `any` without a comment saying why.
- Checks that must pass before you report done:
  `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
  (and `npm run e2e` once it exists).

## Browser tests: gating or non-gating
A browser test is **gating** (`npm run e2e`, decides whether a change is good) only if all four are true.
Otherwise it is **non-gating** (`{ tag: "@show" }`, `npm run e2e:show`), or it goes:
1. **Same answer every time**, on a slow computer without a graphics card too. It waits for
   a state, not for a number of seconds (no `waitForTimeout` over 100 ms), and doesn't depend
   on chance.
2. **It protects something a family would notice:** coloring, undo, drafts, sending, arriving,
   names, settings, clearing, privacy, a page that opens.
3. **A cheaper test can't do it.** Rules and arithmetic belong in unit tests.
4. **No other test already checks it.**

Non-gating (`{ tag: "@show" }`): how something moves or looks while it moves, comparing
pictures of moving things, frame times, texture and geometry counts, lost graphics context,
crowds of 40, waiting for real seconds. They run after a merge and are only recorded. One that doesn't pass is
**unverified**, not failed: somebody has to look before it means anything.

The builder and tester may be Codex, Muse Glimmer or Gemini (see "Which engine builds a ticket" in `CLAUDE.md`);
these rules are the same for all of them. Never commit, push, reset or switch branches: the factory does that.

## Builder
- Implement the ticket and the tests it asks for.
- Write no `@show` browser test unless the ticket explicitly asks for one.
- Finish with a report: files changed, how each acceptance criterion is met,
  commands run and their result, anything left undone.

## Tester
- Do NOT read the builder's report first; test against the ticket only.
- For every acceptance criterion: check it (run tests, add a missing test, or drive the page
  with Playwright). You may add or fix **tests**; do not change app code.
- For every new or changed browser test, name its group (`gating`, `non-gating`, or `drop`)
  with a reason.
- Finish with a JSON report:
  `{"ticket":"P1-02","verdict":"PASS|FAIL","criteria":[{"id":1,"result":"PASS|FAIL","evidence":"…"}],"tests":[{"name":"file: title","group":"gating|non-gating|drop","reason":"…"}],"notes":"…"}`
