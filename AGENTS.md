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

## Builder (gemini-4-neon-high)
- Implement the ticket and the tests it asks for.
- Finish with a report: files changed, how each acceptance criterion is met,
  commands run and their result, anything left undone.

## Tester (gemini-4-neon-medium)
- Do NOT read the builder's report first; test against the ticket only.
- For every acceptance criterion: check it (run tests, add a missing test, or drive the page
  with Playwright). You may add or fix **tests**; do not change app code.
- Finish with a JSON report:
  `{"ticket":"P1-02","verdict":"PASS|FAIL","criteria":[{"id":1,"result":"PASS|FAIL","evidence":"…"}],"notes":"…"}`
