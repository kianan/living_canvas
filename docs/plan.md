# Build plan

Each phase ends with something you can see working. Tickets for the **next** phase are written
in detail (`docs/tickets/`); later phases stay as outlines and get detailed just before they
start, so they reflect what we learned.

Legend: 🤖 agent ticket · 🧑 needs you (accounts, devices, decisions)

Phases have names, in this order: Foundation, First Fish, Going Online, Little Hands, Living Aquarium, **Tank Keeper**, Membership, Backdrops, New Worlds,
Finishing Touches. Finished tickets keep their old codes (P0 to P4 are the first five phases), because commits and branches use them.
New tickets start with a short word for their phase, such as `tank-01`.

## Foundation ✅
Goal: an empty but fully checked project.

| Ticket | Title | Depends |
|---|---|---|
| P0-01 🤖 | Project scaffold (Vite multi-page, TS, lint, Vitest) | — |
| P0-02 🤖 | Playwright end-to-end harness | P0-01 |
| P0-03 🤖 | Shared types + theme manifest loader + placeholder aquarium theme | P0-01 |
| P0-04 🧑🤖 | GitHub repo + CI (lint, typecheck, test, build, e2e) | P0-02 |

## First Fish ✅
Goal: in two browser tabs, color a fish, submit, and see it move on the display. No cloud yet.

| Ticket | Title | Depends |
|---|---|---|
| P1-01 🤖 | Tank session ID + QR code on the display | P0-03 |
| P1-02 🤖 | Coloring canvas v0: template layers + brush clipped to silhouette | P0-03 |
| P1-03 🤖 | Export transparent PNG | P1-02 |
| P1-04 🤖 | `DrawingTransport` interface + local BroadcastChannel transport | P0-03 |
| P1-05 🤖 | Three.js display v0: scene + drawing as a moving textured plane | P1-04 |
| P1-06 🤖 | Wire it up: Submit on /color → fish appears on /display | P1-01, P1-03, P1-05 |

**First Fish demo:** open `/display` and `/color?s=<id>` side by side, color, submit, watch it swim.

## Going Online ✅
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

**Going Online demo:** projector shows the QR code, iPad scans it, fish swims in within seconds.

## Little Hands ✅ built, waiting for your test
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

**Little Hands demo:** hand a child the iPad, say nothing, and watch.

## Living Aquarium ✅ built, waiting for your test
Goal: the animals look alive, and there are more of them.

| Ticket | Title | Depends |
|---|---|---|
| P4-01 🤖 | Bodies that bend, real turns, right sizes | P3-07 |
| P4-02 🤖🧑 | Flat or puffy? (`L` switches; you choose on the projector) | P4-01 |
| P4-03 🤖 | Hello and goodbye on the big screen | P4-01 |
| P4-04 🤖 | Living water: rays, sand, seaweed, bubbles | P4-03 |
| P4-05 🤖 | Every animal moves its own way | P4-04 |
| P4-06 🤖 | Turtle, jellyfish, octopus, seahorse, crab | P4-05, ideally P3-08 |
| P4-07 🤖 | Smooth all evening (60 fps with 40 animals) | P4-06 |
| P4-08 🧑 | An evening with the projector | P4-07 |

Decided: no hand-made 3D models. Each animal would need its own model and another way of coloring.

**Living Aquarium demo:** lights off, projector on, everyone sends an animal.

## Tank Keeper ✅ (tank-06, trying it with the kids, is still open)
Goal: every animal has a name, and the tank looks after itself all evening.

| Ticket | Title | Depends |
|---|---|---|
| tank-01 🤖 | Clickable link, settings menu, aquarium name | Living Aquarium |
| tank-02 🤖 | Older animals make room: idle time, full tank, clear all | tank-01 |
| tank-03 🤖 | Names travel with the drawing | tank-02 |
| tank-04 🤖 | Give your animal a name | tank-03 |
| tank-05 🤖 | Name tags in the aquarium | tank-03 |
| tank-06 🧑 | Try it with the kids | tank-05 |
| tank-07 🤖 | Hide the QR code | tank-05 |
| tank-08 🤖 | Seven new animals: clownfish, boxfish, parrotfish, cuttlefish, leaf sheep, sea bunny, garden eels | tank-07 |
| tank-09 🤖 | Nine big swimmers: blue whale, whale shark, hammerhead, manta ray, dolphin, giant jellyfish, blacktip shark, mola mola, tuna | tank-08 |
| tank-10 🤖 | Visitor numbers with Vercel Analytics | — |
| tank-11 🤖 | A goodbye that fits the animal | tank-09 |
| tank-12 ✅ | A reliable test for the wagging tail (non-gating) | tank-13 |
| tank-13 ✅ | Gating tests, and non-gating ones that only leave a record | — |
| tank-14 ✅ | No rude names on the big screen (first ticket by the local model) | tank-03 |
| tank-15 ✅ | Split `scene.ts` into smaller files; nothing on the screen changes | back-01, back-03 |
| tank-16 ✅ | Settings in the middle of the screen, in two columns; the X always in view | member-04, member-15 |
| tank-17 ✅ | Two-column settings: space beside the line, tests | tank-16 |
| tank-18 ✅ | Two-column settings on a phone: nothing overlaps | tank-17 |
| tank-19 ✅ | Settings: a spinner until we know who is signed in, no flash of "Sign in" | member-09 |
| tank-20 ✅ | "Clear all animals" keeps its name on a protected aquarium | tank-18 |
| tank-21 ✅ | No password manager icon in the name fields | tank-18 |
| tank-22 ✅ | Account tests don't share one made-up person (tests only) | member-09 |
| tank-23 ✅ | The sent-message test scribbles less, so it stops timing out (tests only) | — |

**Tank Keeper demo:** name a turtle, watch it swim with its name, and find a fresh tank an hour later.

## Membership
Goal: a grown-up signs in with Google on the big screen, keeps the aquarium, and gets more animals. Design: [`membership.md`](membership.md).

| Ticket | Title | Depends |
|---|---|---|
| member-01 ✅ | Google sign-in for the project | — |
| member-02 ✅ | Plans and tanks in the database | — |
| member-03 ✅ | Sign in on the big screen | member-01, member-02 |
| member-04 ✅ | My aquariums | member-12 |
| member-05 ✅ | Protect the aquariums from before (run 2026-12-28; once more in member-10) | member-02 |
| member-06 ✅ | As many animals as the plan allows | member-04, member-05 |
| member-07 ✅ | The types that belong to the plan | member-04, member-05 |
| member-08 🤖 | Premium: how many animals? | member-06 |
| member-09 ✅ | Deleting my data (a protected aquarium is never deleted) | member-15, member-05 |
| member-10 🧑 | Switch the limits on, and try it | all |
| member-11 ✅ | Hide "Sign in with Google" for now | member-03 |
| member-12 ✅ | Show "Sign in with Google" again | member-13, member-11 |
| member-13 ✅ | Privacy page, and a first page that says what this is (Google asks for both) | — |
| member-14 ✅ | The privacy page answers Google's questions: what we get, use, store and share | member-13 |
| member-15 ✅ | Nobody can claim an aquarium from before; built on top of member-04, goes live with it | member-04 |
| member-16 ✅ | A protected aquarium never loses a drawing | member-15 |
| member-17 ✅ | A full protected aquarium: 500 is a soft limit | member-16 |
| member-18 ✅ | Slow internet: the iPad keeps the last known animal types | member-07 |

**Build order (2026-12-28), Codex, one at a time:** member-09, member-06, member-07, finish-12.

**Membership demo:** a guest's sixth fish makes the first one leave; after signing in, ten fit, and the same aquarium opens on another screen.

## Backdrops
Goal: the same animals, eight places to live: blue lagoon (as today), coral reef, sunken ship, icy sea, outer space, candy sea, fish bowl, sunset. Each new one is a painted picture with a little movement.

| Ticket | Title | Depends |
|---|---|---|
| back-01 ✅ | Choose a backdrop: the button, the key `B`, and painted pictures | finish-07 |
| back-02 ✅ | Paint the seven pictures; the user picks | — |
| back-03 ✅ | A little life in the pictures: snow, stars, warm lights | back-01, back-02 |
| back-04 🧑 | Which one do the children like? | back-03 |

**Backdrops demo:** press `B` with a full aquarium: from the lagoon to the candy sea to the moon, and nobody stops swimming.

## New Worlds  *(outline)*
Theme registry, theme switch on the display, admin hotkeys, a second theme (sky / birds).

## Finishing Touches
Goal: small comforts for the family. The tickets don't depend on each other, except where the menu gets fuller. Built before Membership, because they are small.

| Ticket | Title | Depends |
|---|---|---|
| finish-01 ✅ | Protect this aquarium | — |
| finish-02 ✅ | Surprise me | — |
| finish-03 🤖 | Keep my picture | — |
| finish-04 ✅🧑 | An icon on the home screen | — |
| finish-05 ✅ | A photo of the aquarium | finish-01 |
| finish-06 ✅ | Open an aquarium by its link | finish-01 |
| finish-07 ✅🧑 | Full screen with one tap (works on the Samsung projector?) | — |
| ~~finish-08~~ | Choose a background: replaced by Backdrops, back-01 | — |
| finish-09 ✅ | A real home page: what it is, how to start | member-13 |
| finish-10 🤖 | Home page: a carousel of themes; the steps below change with the theme. Turned by hand, never by itself; each theme has its own link (ticket to be written with the second theme) | finish-09, a second theme |
| finish-12 ✅ | Home page: buy me a coffee (Ko-fi), above the footer | finish-09 |
| finish-13 🤖🧑 | Home page: what signing in gives, and how to ask for Premium | member-10 |

Left out of the old outline: the admin panel (the settings menu does that) and the art direction pass (needs the user's eyes on the projector).

**Finishing Touches demo:** protect the aquarium, let the dice choose, keep the picture, and take a photo of everybody's animals.

## Workflow per ticket
1. Branch `t/<ticket-id>` from `main`.
2. Builder: `agy -p "Build ticket docs/tickets/<id>.md. Follow AGENTS.md (Builder)." --model gemini-4-neon-high --mode accept-edits --sandbox`
3. Tester (fresh session): `agy -p "Test ticket docs/tickets/<id>.md. Follow AGENTS.md (Tester)." --model gemini-4-neon-medium --mode accept-edits --sandbox --output-format json`
4. FAIL → send the tester's report back to the builder (max 2 rounds, then a human looks).
5. PASS → Claude reviews the diff (cross-model check) → you merge.
6. After the merge: `factory record .` in the background. It runs the non-gating tests (`@show`) and only writes down the result; `factory history . "<test>"` shows it when somebody needs it.

Note: in headless mode agy refuses shell commands unless allowed, so it can't run
`npm test` etc. by default. Before the first ticket, allow only the check commands
(`npm install`, `npm run lint|typecheck|test|build|e2e`, `npx playwright install`) in agy's
`permissions.allow` for this project.
