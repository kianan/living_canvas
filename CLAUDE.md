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
  **Default for now: Muse Glimmer, local and free** (~30 min per small ticket; tmux session `omlx` must be running):
  `FACTORY_ENGINE=local ~/Project/system/agent-stack/factory/factory build . docs/tickets/<id>.md`
  Faster, uses the agy allowance, only when the user asks: the same command without `FACTORY_ENGINE=local`
  (builder `agy` with `gemini-4-neon-high`, tester `gemini-4-neon-medium`).
  Claude writes tickets and reviews; the user merges. Rules for agents: `AGENTS.md`.

## Open questions
- Ages (tap-to-fill vs brush)? How many iPads at once?
