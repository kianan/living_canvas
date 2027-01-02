# tank-23 — The sent-message test scribbles less   🤖

**Type:** development
**Engine:** codex
**Depends:** —

**Goal:** `e2e/sent-message.spec.ts` › "the sent message is the sentence of the animal that was sent" usually needs about 25 of its 30 seconds in Chrome and sometimes times out (30.1 s), although the app is fine. It made two builds look broken on 2 Jan 2027.

**Cause (measured on 2 Jan 2027):** the page is idle. It handles a `pointermove` in about 0.25 ms, but Chrome without a window answers each `page.mouse.move` step only after about 100 ms. `scribble` makes 10 strokes of 1 + 8 moves, and this test scribbles three times: about 270 moves, so about 27 seconds.

## Scope
Only `e2e/sent-message.spec.ts`, and in it only the function `scribble`: fewer strokes and fewer steps, still inside the visible part of the canvas, still enough paint on every animal these tests use for "Send" to work. **These existing test lines are meant to change**; no assertion changes.

## Acceptance criteria
1. `scribble` makes at most 15 mouse moves per call, steps included.
2. `npx playwright test e2e/sent-message.spec.ts --repeat-each=10 --retries=0 --trace off` passes on all its projects.
3. In that run, no single test in the file takes longer than 12 seconds in Chrome.
4. The three animals (crab, garden eels, Fish 1) are still each painted and sent, and all assertions are unchanged.
5. All other tests pass unchanged.

## Out of scope
A longer time limit, retries, skipping or splitting the test, changes in `src/`, other test files.
