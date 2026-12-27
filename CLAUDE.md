# living_canvas

An interactive art-and-science-museum-style experience for kids at home.

## Concept
- A child colors a 2D outline (first theme: **fish / aquarium**) on an **iPad**.
- On submit, the colored drawing appears on a **projected big screen**, animated
  (swimming fish) alongside everyone else's submissions.
- Themes are pluggable: aquarium first, later jungle, sky, space, etc.
  Each theme = background scene + set of outline templates + motion behavior.

## Architecture (decided 2026-12-22)

```
iPad /color?s=<id> ──POST png──▶ Vercel /api/drawings ──upload──▶ Supabase Storage tanks/<id>/<uuid>.png
                                       └──broadcast {id}────────▶ Supabase Realtime channel tank:<id>
Display /display ◀── "look now" ── Realtime;  then, on load and on a timer: GET /api/drawings?s=<id>
```

- **Flow:** display shows a QR code → iPad scans it, child colors → PNG is POSTed →
  stored → display gets a small message, asks the API for the list, downloads the PNG, and the fish swims in.
- **Language / build:** TypeScript, Vite multi-page app (`/color`, `/display`).
- **Hosting:** Vercel — static pages + theme files, plus API routes:
  `POST /api/drawings` (validate, store, broadcast), `GET /api/drawings` (list a tank),
  `/api/cleanup`, which deletes drawings older than 48 h. **Its daily cron is paused** (a child's aquarium must stay); see README.
- **Supabase:** Storage (PNGs, **private bucket**, 24 h signed URLs) + Realtime **Broadcast** (notices). No database tables yet; the Membership phase adds a few (`docs/membership.md`).
  Broadcast messages carry only an id and are never trusted: anyone with the public key can send one.
  The display also polls, so a lost message only delays a fish.
  Service key lives only in Vercel env vars, never in the browser.
- **Sessions:** display makes a random UUID, keeps it in localStorage, puts it in the QR.
  "New tank" starts a fresh one. The UUID is the only access control (unguessable link).
- **iPad coloring:** HTML Canvas + Pointer Events; layers = paint / outline / silhouette mask.
  Fill bucket + brush clipped to the silhouette. Exports a transparent PNG, ≤1024 px long side.
- **Display:** **Three.js**. Drawings start as textured planes in a 3D scene (fog, depth);
  an "inflated silhouette" look is a planned spike. On-screen cap; oldest fish leave.
- **Transport is an interface** (`DrawingTransport`): a local `BroadcastChannel` version for
  dev/tests (two tabs, no cloud) and the Supabase/Vercel version for real use.
- **Themes:** `themes/<name>/` = `theme.json`, background assets, SVG templates
  (outline + silhouette), and a motion module. Motion (position / heading / bend over time)
  is kept separate from rendering, so a theme could later use a different renderer.
- **Art direction:** undecided on purpose — placeholder art first, decide on the projector.

## Template rules (keep, whatever the art style)
- Closed regions (so the fill bucket works); outline stroke ≥ 4 px at 1024 px.
- Each SVG has an `#outline` group and a `#silhouette` path.
- Sidecar JSON: facing direction, swim axis, base size, bend amount.

- **Names:** optional, up to 12 characters, cleaned by `cleanName` on both sides. No database: the name is part of the
  file name, `<uuid>.<template>.<name as base64url>.png`. A tank keeps 100 drawings; the server deletes its oldest to fit a new one.

## Trade-offs accepted
- Needs internet. Drawings stay in Supabase while the daily cleanup is paused. Free Supabase projects may pause
  after ~a week of no use.

## How we build
- Phased plan and tickets: `docs/plan.md`, one file per ticket in `docs/tickets/`.
- Build with the factory (`~/Project/system/agent-stack/factory/factory`, guide: its `README.md`), in the background.
  Claude writes tickets and reviews; the user merges. Rules for agents: `AGENTS.md`.

### Which engine builds a ticket
Pick by the local time when the build starts (`date`) and the ticket's size:

| | Small ticket | Big ticket |
|---|---|---|
| **Waking hours** (07:00–23:00) | ask | **Codex** |
| **Overnight** (23:00–07:00) | **Muse Glimmer** | ask |

- **Small:** one clear rule or fix, about 1–3 source files, unit tests only (like tank-14).
- **Big:** anything more: 4+ files, the API, storage, Realtime, the display scene, or browser tests.
- **Ask** the user, in one short line with your suggestion, when the table says "ask", when you can't tell the size,
  or when the chosen engine isn't ready. Never switch engines on your own.
- The user can always name the engine; that wins.

Commands (`F=~/Project/system/agent-stack/factory/factory`):
- **Codex** (fast, ~a few min; uses the ChatGPT allowance): `FACTORY_ENGINE=codex $F build . docs/tickets/<id>.md`
  Ready if `codex login status` says logged in. If a run stops on a usage limit, tell the user; don't retry on another engine.
- **Muse Glimmer** (local, free, ~30 min per small ticket): `FACTORY_ENGINE=local $F build . docs/tickets/<id>.md`
  Ready if tmux session `omlx` is running (`tmux has-session -t omlx`). Don't start or restart it yourself.
- **agy** (Gemini; only when the user asks): `$F build . docs/tickets/<id>.md`

## Open questions
- Ages (tap-to-fill vs brush)? How many iPads at once?
