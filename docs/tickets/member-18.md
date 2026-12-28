# member-18 — Slow internet: keep the animals the iPad already knows   🤖

**Goal:** when `/api/tank` doesn't answer within 3 seconds, or says that the plan is unavailable, the coloring page falls back to the 10 guest animals, even if the last answer for this aquarium, kept on the iPad, said 25. A child in a protected aquarium then loses 15 animals from the chooser, and an unfinished picture of one of them is hidden, only because the Wi-Fi was slow.

## Scope
Only `src/color/availableTypes.ts`, its unit test, and `e2e/cloud/color-types.spec.ts`.
- No answer, a failed answer, `X-Plan-Unavailable` or an unreadable answer → **the last kept answer for this aquarium**; only if there is none (or it can't be read) → the first 10 of `unlockOrder`, as now.
- A good answer always wins and is kept, also when it allows fewer animals than before.
- If the kept answer is out of date and the server refuses a type, the sentence that exists ("This animal can't swim here. Pick another one.") is enough.
- `docs/membership.md`, safety rule 2: "the iPad then offers the guest types" becomes "the iPad then offers the types of the last answer it kept, or the guest types if there is none".

## Acceptance criteria
1. Unit tests: kept 25 + timeout → 25; kept 15 + `X-Plan-Unavailable` → 15; kept answer broken + network error → 10; nothing kept + timeout → 10; kept 25 + a good answer with 10 → 10, and 10 is kept.
2. The line in the existing unit test that expects the guest types after an outage although an answer is kept changes to the kept types. No other existing test changes.
3. e2e (cloud): a protected aquarium is opened once, `tuna` is chosen and painted; then `/api/tank` stays without an answer and the page is loaded again → `tuna` with its paint is on the paper, and the chooser has 25 cards after 3 seconds.
4. e2e: the test "paint immediately while the plan stalls…" passes unchanged.

## Out of scope
Everything else.
