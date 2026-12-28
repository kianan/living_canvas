# tank-20 — "Clear all animals" keeps its name on a protected aquarium   🤖

**Goal:** on a protected aquarium the button says "Protected", so nobody can tell what it does. It should always say "Clear all animals", greyed out while protected.

## Scope
- `src/display/settingsMenu.ts`: in `syncClearButton` use `CLEAR_BUTTON_LABEL` when protected, and delete `PROTECTED_CLEAR_LABEL`. The button stays disabled and grey as today, and an unfinished "Tap again to clear" is still cancelled when protection goes on.
- `e2e/display-protect.spec.ts`: the three lines `await expect(clearButton).toHaveText("Protected");` become `toHaveText("Clear all animals")`, and the comment `Clear is disabled and says "Protected".` becomes `Clear is disabled and keeps its name.` **These existing test lines are meant to change**; no others.

## Acceptance criteria
1. Protected: the button reads "Clear all animals" and is disabled, also after a reload.
2. Not protected: "Clear all animals", then "Tap again to clear", as today.
3. New e2e test: press "Clear all animals" once, then turn on Protect: the button reads "Clear all animals", is disabled, and the animals are still there.
4. The word "Protected" is no longer the text of any button in Settings.
5. All other tests pass unchanged.

## Out of scope
The Protect switch, the message shown after pressing N, colours.
