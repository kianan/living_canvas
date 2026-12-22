# Build plan

Each phase ends with something you can see working. Tickets for the **next** phase are written
in detail (`docs/tickets/`); later phases stay as outlines and get detailed just before they
start, so they reflect what we learned.

Legend: 🤖 agent ticket · 🧑 needs you (accounts, devices, decisions)

## Phase 0 — Foundation
Goal: an empty but fully checked project.

| Ticket | Title | Depends |
|---|---|---|
| P0-01 🤖 | Project scaffold (Vite multi-page, TS, lint, Vitest) | — |
| P0-02 🤖 | Playwright end-to-end harness | P0-01 |
| P0-03 🤖 | Shared types + theme manifest loader + placeholder aquarium theme | P0-01 |
| P0-04 🧑🤖 | GitHub repo + CI (lint, typecheck, test, build, e2e) | P0-02 |

## Phase 1 — Works end to end, offline
Goal: in two browser tabs, color a fish, submit, and see it move on the display. No cloud yet.

| Ticket | Title | Depends |
|---|---|---|
| P1-01 🤖 | Tank session ID + QR code on the display | P0-03 |
| P1-02 🤖 | Coloring canvas v0: template layers + brush clipped to silhouette | P0-03 |
| P1-03 🤖 | Export transparent PNG | P1-02 |
| P1-04 🤖 | `DrawingTransport` interface + local BroadcastChannel transport | P0-03 |
| P1-05 🤖 | Three.js display v0: scene + drawing as a moving textured plane | P1-04 |
| P1-06 🤖 | Wire it up: Submit on /color → fish appears on /display | P1-01, P1-03, P1-05 |

**Phase 1 demo:** open `/display` and `/color?s=<id>` side by side, color, submit, watch it swim.

## Phase 2 — Cloud (Vercel + Supabase)  *(outline)*
- 🧑 Create Supabase project + `tanks` bucket; Vercel project; env vars.
- `POST /api/drawings`: check UUID, PNG signature, ≤2 MB; upload; broadcast via Realtime REST.
- `GET /api/drawings?s=`: list a tank.
- `SupabaseTransport` for the display: initial load, live messages, re-sync after reconnect, dedupe.
- Color page uses POST: sending / success / error + retry states.
- Daily cleanup cron (+ "new tank" deletes the old folder).
- 🧑 Real-device check: iPad + projector over home Wi-Fi.

## Phase 3 — Coloring for kids  *(outline)*
Fill bucket, undo/redo, big kid palette, template picker, optional name, "your fish is
swimming!" screen, no accidental zoom/scroll on iPad, Pencil pressure.

## Phase 4 — A living aquarium  *(outline)*
- Spike: flat card vs inflated silhouette, judged on the projector (🧑 decides).
- Swim motion module (path + body bend), depth/size variety, arrival splash.
- On-screen cap; oldest fish swim away. Bubbles, light rays, fog.
- Performance budget: 60 fps with 40 fish (debug stats overlay).

## Phase 5 — Themes  *(outline)*
Theme registry, theme switch on the display, admin hotkeys, a second theme (sky / birds).

## Phase 6 — Polish  *(outline)*
Add-to-Home-Screen app mode, admin panel, gallery download, art direction pass.

## Workflow per ticket
1. Branch `t/<ticket-id>` from `main`.
2. Builder: `agy -p "Build ticket docs/tickets/<id>.md. Follow AGENTS.md (Builder)." --model gemini-4-neon-high --mode accept-edits --sandbox`
3. Tester (fresh session): `agy -p "Test ticket docs/tickets/<id>.md. Follow AGENTS.md (Tester)." --model gemini-4-neon-medium --mode accept-edits --sandbox --output-format json`
4. FAIL → send the tester's report back to the builder (max 2 rounds, then a human looks).
5. PASS → Claude reviews the diff (cross-model check) → you merge.

Note: in headless mode agy refuses shell commands unless allowed, so it can't run
`npm test` etc. by default. Before the first ticket, allow only the check commands
(`npm install`, `npm run lint|typecheck|test|build|e2e`, `npx playwright install`) in agy's
`permissions.allow` for this project.
