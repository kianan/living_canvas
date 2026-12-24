# Rules for coding agents (builder and tester)

Read `CLAUDE.md` for the architecture. Work on exactly one ticket from `docs/tickets/`.

## Everyone
- Stay inside the ticket's scope. If something outside it is needed, stop and say so in
  your report instead of doing it.
- Do not add dependencies the ticket does not list, unless you explain why in the report.
- Never commit secrets. Never edit `.env*`, `docs/plan.md`, or other tickets.
- TypeScript strict mode; no `any` without a comment saying why.
- Checks that must pass before you report done:
  `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
  (and `npm run e2e` once it exists).

## Browser tests (always vs on-demand)
A browser test belongs to **always** (gating, `npm run e2e`) only if all four are true.
Otherwise it is **on demand** (`{ tag: "@show" }`, `npm run e2e:show`), or it goes:
1. **Same answer every time**, on a slow computer without a graphics card too. It waits for
   a state, not for a number of seconds (no `waitForTimeout` over 100 ms), and doesn't depend
   on chance.
2. **It protects something a family would notice:** coloring, undo, drafts, sending, arriving,
   names, settings, clearing, privacy, a page that opens.
3. **A cheaper test can't do it.** Rules and arithmetic belong in unit tests.
4. **No other test already checks it.**

On demand (`{ tag: "@show" }`): how something moves or looks while it moves, comparing
pictures of moving things, frame times, texture and geometry counts, lost graphics context,
crowds of 40, waiting for real seconds.

## Builder (gemini-4-neon-high)
- Implement the ticket and the tests it asks for.
- Write no `@show` browser test unless the ticket explicitly asks for one.
- Finish with a report: files changed, how each acceptance criterion is met,
  commands run and their result, anything left undone.

## Tester (gemini-4-neon-medium)
- Do NOT read the builder's report first; test against the ticket only.
- For every acceptance criterion: check it (run tests, add a missing test, or drive the page
  with Playwright). You may add or fix **tests**; do not change app code.
- For every new or changed browser test, name its group (`always`, `on-demand`, or `drop`)
  with a reason.
- Finish with a JSON report:
  `{"ticket":"P1-02","verdict":"PASS|FAIL","criteria":[{"id":1,"result":"PASS|FAIL","evidence":"…"}],"browserTests":[{"test":"…","group":"always|on-demand|drop","reason":"…"}],"notes":"…"}`
