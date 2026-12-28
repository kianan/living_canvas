# member-04 — My aquariums

**Goal:** a tank belongs to an account, and can't get lost any more.

Starts after member-12 is merged. Read `docs/code-map.md`, then `docs/membership.md`: design, safety rules and rules for every ticket.

## Scope
- **Claiming:** after signing in, the tank on the screen becomes yours, if it has no owner and the display has its key. New tanks of a signed-in display (`N`) are yours from the start. No question is asked; the menu says "Saved to your account".
- **Someone else's tank** (or one without a key) stays as it is, and the menu says "This aquarium isn't in your account". Signing in never changes what is on the screen.
- Settings menu → **"My aquariums"**: a list with the date it was started, the number of drawings, and "open now" at the current one. Tapping one opens it with its own QR code. Newest use first, at most 20.
- **A screen with "Protect this aquarium" on** never changes its aquarium from the list: the rows can't be tapped, and one line says to turn Protect off first. Claiming works there as anywhere else.
- `last_used_at` is updated at most once an hour.
- Released animals (cleared, or left when their time was up) are remembered per screen, as today. On another screen they may be there again; the README says so.
- `supabase/set-owner.sql`: a short, commented example of how the user gives a tank from before to an account.

## Acceptance criteria
1. Unit tests: claim with the right key; wrong key; already owned (by me: fine; by somebody else: refused, without saying by whom); two claims at the same time → exactly one wins.
2. e2e (cloud): sign in → the tank is in the list; `N` → two tanks; tap the first → its animals and its QR code are back.
3. e2e: on a second "computer" with the same account, the list opens the same aquarium.
4. e2e: another account that only knows the link can't claim it, and doesn't see it in its list.
5. A drawing sent to an opened tank arrives there and nowhere else.

6. e2e: with Protect on, the list opens nothing; after turning it off, it does.
7. Unit test: when claiming fails or the server is slow, the aquarium stays on the screen and works as before.

## Out of scope
Sharing a tank between accounts, renaming in the list, deleting a single tank.
