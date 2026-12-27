# finish-06 — Open an aquarium by its link

**Goal:** `https://canvas.kianan.dev/display/?s=<id>` shows that aquarium on any screen, so that it can be bookmarked.

## Rules
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings and links keep working.
- Existing tests stay exactly as they are. No new dependencies.
- New browser tests follow "gating or non-gating" in `AGENTS.md`: they wait for a state, never for a time.

## Scope
- When the display starts and its address has a valid `s` (use `readSessionIdFromSearch` in `src/shared/session.ts`):
  - that id becomes this screen's aquarium: it is saved under `lc.sessionId`, and animals, QR code and link belong to it;
  - then only `s` is removed from the address with `history.replaceState`; other parameters (`test`, `look`, `motion`, `stats`) stay. So a reload, or `N` and then a reload, doesn't bring the old one back by surprise.
- **Protected screens keep their aquarium:** if "Protect this aquarium" is on and the link has another id, the display stays with its own, removes `s` from the address, and shows for 5 seconds: "This screen is protected. Switch that off in Settings to open
  another aquarium." The existing `protected-message` element is used. With the same id nothing special happens.
- Without `s`, or with a broken one, everything is as today; a broken `s` is removed from the address too.
- The rule is a pure function in `src/display/openByLink.ts`: `decideSession({ linkId, storedId, isProtected })` → which id to use and whether to show the message. Ids are compared without regard to upper and lower case.
- `display/index.html`: `<meta name="referrer" content="strict-origin" />`, as on the coloring page, because the address can hold the id now.
- README, a short part "Open an aquarium on another screen": take the link under the QR code and change `/color/` to `/display/`; that link can be bookmarked; whoever has it can see the aquarium; name, protection and the other settings are saved per screen.

## Acceptance criteria
1. Unit tests for `decideSession`: no link, same id, same id in capital letters, another id, another id on a protected screen, a link on a screen without a stored id, protected without a stored id (→ the link's id).
2. e2e: a drawing is sent to aquarium A; then the display is opened with A's id on a screen that had B → A's drawing is there, `data-session-id` and the link under the QR code belong to A, the address has no `s`, and `test=1` is still in it.
3. e2e: after that, a reload still shows A; `N` and a reload show the new one, not A.
4. e2e: on a protected screen with B, opening A's link keeps B and shows the message.
5. e2e: `?s=not-an-id` shows this screen's own aquarium, and the address is clean.

## Out of scope
A list of aquariums, a button to copy the link, an account (Membership), changing the coloring page.
