# tank-21 — No password manager icon in the name fields   🤖

**Goal:** a password manager puts its red icon inside "Aquarium name", because it takes the field for a login. The name fields should ask password managers to stay away.

## Scope
- A small shared helper, `src/shared/noPasswordManager.ts`, that sets on an input: `autocomplete="off"`, `data-lpignore="true"` (LastPass), `data-1p-ignore` (1Password), `data-bwignore` (Bitwarden), `data-form-type="other"` (Dashlane).
- Use it for the aquarium name (`src/display/settingsMenu.ts`) and for the animal's name on the iPad (`src/color/nameTag.ts`), in place of their own `autocomplete` lines.

## Acceptance criteria
1. Unit test: the helper sets all five attributes.
2. e2e: `aquarium-name-input` and `name-input` both have `data-lpignore="true"` and `autocomplete="off"`.
3. Typing, saving and the length limits of both names work as today; all other tests pass unchanged.

## By hand (user)
Open Settings in the browser with the password manager: the red icon is gone. These attributes are requests; an extension may ignore them.

## Out of scope
The "Type DELETE to confirm" field, labels, layout.
