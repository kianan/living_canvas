# Membership: shared design

Read this before any `member-..` ticket. Decided with the user on 2026-12-25.

## What it is
A grown-up signs in with Google **on the big screen**. The plan belongs to the **tank**. Children scan and color as before, without an account.

| | Guest | Member (signed in) | Premium | Protected (tanks from before) |
|---|---|---|---|---|
| Animals in the tank | 5 | 10 | the owner chooses, 1 to 40 | 40, as today |
| Types to color | 10 | 15 | 25 | 25 |

A full tank makes room: the oldest swims away, as today. Types that are not in the plan are **hidden** on the iPad, never shown as locked. There is no admin page: the user changes numbers and plans in Supabase.

## Safety rules (they win over everything else)
1. **A plan never deletes a drawing.** It only decides how many of the newest are listed and shown. At 100 stored drawings or more, only a confirmed `lc_tanks.protected = false` allows the server to remove the oldest to make room. Protected tanks and tanks without a row keep all drawings up to about 500 (sends at the same moment may pass it by a few), then refuse new ones with `409 tank_full`. If protection cannot be checked, the server returns `503 storage_error` without deleting or saving. Retries of stored drawings still succeed. `/api/cleanup` stays paused.
2. **In doubt, no plan limits.** If the tables are missing, slow or broken, a tank behaves as today. The one exception: the iPad then offers the guest types, which every plan allows, so a child never colors something that is refused.
3. **Limits are off until the user switches them on:** `lc_config.limits_on` = `false`. Every ticket can go live before that without anybody noticing.
4. **A protected tank stays protected,** whoever owns it.

## Supabase (shared with another app of the user!)
- All names start with `lc_`. Never touch other tables, never add a trigger to `auth.users`, never delete a user from `auth.users`, never change the project's Site URL.
- Row Level Security is on for every `lc_` table, with **no policies**: the public key can neither read nor write them. Only our API, with the secret key, can.
- A user of the other app who signs in here is an ordinary member.

```
lc_config   key text primary key, value text                      -- limits_on = 'false'
lc_plans    id text primary key ('guest','member','premium'),
            max_animals int (1..40), max_types int (1..100),
            can_choose boolean                                     -- premium: owner sets the number up to max_animals
lc_members  user_id uuid primary key -> auth.users on delete cascade, plan text -> lc_plans default 'member', created_at
lc_tanks    id uuid primary key, owner uuid -> lc_members on delete set null, key_hash text, animals int (1..40),
            protected boolean default false, created_at, last_used_at
```
Start values: guest 5/10/no, member 10/15/no, premium 40/25/yes. SQL lives in `supabase/*.sql`; it can be run twice without harm. The user runs it in the SQL editor.

**Plan of a tank:** limits off → as today. Protected → as today. Has an owner → the owner's plan (premium: `animals`, or `max_animals` when empty). Has a row but no owner → guest. **No row at all → as today** (an aquarium from before, or one that couldn't be registered).

## Who may own a tank
The link in the QR code is known to every child who scanned it, so it must not be enough to take over a tank. The display makes a second random **tank key** for each new tank. It stays in the display's `localStorage`,
is never in the QR code, an address or a log, and the server stores only its SHA-256. A tank can be claimed only with its key, and only while it has no owner. Tanks from before have no key: the user sets their owner in Supabase.

The server creates a missing tank row only after confirming it has no drawings, and a row without a key can never be claimed.

## API
- Signed-in calls carry `Authorization: Bearer <access token>`; the server checks it with `auth.getUser(token)` and never trusts an id from the browser. No tokens, keys, e-mail addresses or tank ids in logs.
- `GET /api/tank?s=<id>` (public): `{ maxAnimals, types: string[] | null }`; `null` = all. Nothing about the owner. `Cache-Control: no-store`.
- `POST /api/tank` `{ s, key }`: registers a new tank; harmless when repeated. With a token it also claims it.
- `GET /api/me`: `{ plan, canChoose, maxChoice, tanks: [{ id, animals, count, createdAt, lastUsedAt }] }`, newest first, at most 20. Creates the member at the first call.
- `PATCH /api/me/tank` `{ s, animals }`: premium only. `DELETE /api/me`: see member-09.
- Shapes are checked with zod on both sides. The pretend server (`LC_FAKE_API=1`) offers the same, with made-up tokens, so tests never contact an outside service.

## Which types
`theme.json` gets `unlockOrder`, all 25 ids. A plan with `max_types` = n has the first n:
- **1 to 10:** fish-basic, clownfish, turtle, octopus, jellyfish, fish-shark, seahorse, crab, fish-puffer, dolphin
- **11 to 15:** fish-angel, sea-bunny, blue-whale, manta-ray, boxfish
- **16 to 25:** leaf-sheep, garden-eels, cuttlefish, hammerhead, whale-shark, parrotfish, giant-jellyfish, blacktip-shark, mola-mola, tuna

The chooser keeps the order of `templates`.

## Rules for every ticket
- Every merge goes live at canvas.kianan.dev by itself. Existing drawings, links and tests keep working; a test may change only if the ticket names it.
- The coloring page never loads sign-in code. Three.js stays on the display. No new dependency (`@supabase/supabase-js` is there).
- The local transport (development, tests) has no accounts and no limits.
- Server code: relative imports end in `.js`. Rules are pure functions with unit tests. Browser tests follow "gating or non-gating" in `AGENTS.md`.
