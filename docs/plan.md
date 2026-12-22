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

## Phase 2 — Cloud (Vercel + Supabase)
Goal: color on the iPad, see it on the projector, from anywhere, through one permanent link.

| Ticket | Title | Depends |
|---|---|---|
| P2-00 🧑 | Accounts and settings (Supabase, Vercel) | — |
| P2-01 🤖 | Drawings API: rules and logic, no cloud yet | P1-06 |
| P2-02 🤖 | Supabase storage, messages, Vercel entry points | P2-01 |
| P2-03 🤖 | Daily cleanup (48 hours) | P2-02 |
| P2-04 🤖 | Cloud transport in the browser, tested with a pretend server | P2-01 |
| P2-05 🤖 | Live messages: the fish appears right away | P2-04 |
| P2-06 🤖🧑 | Go live and check for real | all |

**Phase 2 demo:** projector shows the QR code, iPad scans it, fish swims in within seconds.

## Phase 3 — Coloring for kids
Goal: a four-year-old can color and send a fish without help.

| Ticket | Title | Depends |
|---|---|---|
| P3-01 🤖 | A toolbar for small hands (layout, icons, no accidental zoom) | P2-06 |
| P3-02 🤖 | Undo, put back, and an eraser | P3-01 |
| P3-03 🤖 | Tap to fill | P3-02 |
| P3-04 🤖 | Three more fish: puffer, angelfish, shark | P3-03 |
| P3-05 🤖 | Choose your fish | P3-04 |
| P3-06 🤖 | Apple Pencil and resting hands | P3-03 |
| P3-07 🤖 | Never lose a drawing, and a happy goodbye | P3-05 |
| P3-08 🧑 | Let the kids try it | P3-07 |

**Phase 3 demo:** hand a child the iPad, say nothing, and watch.

## Phase 4 — A living 3D aquarium  *(outline)*
Three.js is already in use (flat drawings in a 3D scene). This phase makes it look and move like 3D.
- Spike: flat card vs inflated silhouette vs real 3D model, judged on the projector (🧑 decides).
- Swim motion module (path + body bend), depth/size variety, arrival splash.
- **More animals** (user request, 2026-12-22): e.g. turtle, jellyfish, octopus, seahorse, crab. Each needs an
  outline template and its own way of moving (`motion` per template, not only per theme). 🧑 picks the list.
- On-screen cap; oldest fish swim away. Bubbles, light rays, fog.
- Performance budget: 60 fps with 40 animals (debug stats overlay).
- Tuning after seeing it on the projector: fish size, speed, brush sizes (user: fine for now).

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
