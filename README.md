# Living Canvas

Living Canvas is an interactive art-and-science-museum-style experience for kids at home. A child colors a 2D outline on an iPad and submits it so the drawing comes to life and animates on a projected big screen alongside everyone else's creations. Themes are pluggable, starting with an aquarium.

## Running locally

Requires Node.js 24 (see `.nvmrc`).

```bash
npm install
npm run dev
```

Open the local URL printed by Vite to access the index page, `/color/`, and `/display/`.

To preview a production build locally:

```bash
npm run build
npm run preview
```

## Checks

Before running end-to-end tests for the first time, install the Playwright browsers once:

```bash
npx playwright install chromium webkit
```

Available check commands:

- `npm run lint` — lint with ESLint
- `npm run typecheck` — type-check with TypeScript
- `npm test` — run unit tests with Vitest
- `npm run build` — type-check and build the app with Vite
- `npm run e2e` — run Playwright end-to-end tests
- `npm run format:check` — check formatting with Prettier (`npm run format` to apply)

## Live version

To deploy the cloud version (Vercel + Supabase), follow the account and environment variable setup in [docs/tickets/P2-00.md](docs/tickets/P2-00.md).

To hide Google sign-in again, set `SHOW_SIGN_IN` to `false` in `src/display/showSignIn.ts`.

Once deployed, verify the live site with:

```bash
npm run check:live -- https://<your-deployment-url>
```

Drawings are stored in a private bucket and stay there. A tank keeps its newest 100.

### Daily cleanup (paused since 2026-12-25)
`/api/cleanup` deletes every drawing older than 48 hours, in all tanks. It no longer runs by itself. To switch it on again, add this to `vercel.json`, change
the test in `server/apiCleanup.test.ts`, and push. **The first run then deletes everything older than 48 hours.**
```json
"crons": [{ "path": "/api/cleanup", "schedule": "0 19 * * *" }]
```

Production deployments use Vercel Web Analytics to count page visits to `/`, `/color/`, and `/display/`. No cookies, names, drawings, tank IDs (`?s=` query parameters and hashes are stripped before anything is sent), or custom events are collected, and analytics stay off in local development, preview deployments, and tests. View visitor counts in Vercel → project → Analytics.

## Open an aquarium on another screen

Take the link under the QR code on the display and change `/color/` to `/display/` — for example, `https://canvas.kianan.dev/display/?s=<id>`. That link can be bookmarked, and whoever has it can see the aquarium. The aquarium's name, protection, and the other settings are saved per screen, so each screen keeps its own.

## On the iPad's home screen

Open the link from the QR code in Safari, tap Share → "Add to Home Screen". The icon belongs to **this** aquarium: its address includes the tank's id, so after starting a new tank, add the new link to the home screen again.

## Docs

- Architecture and conventions: [CLAUDE.md](CLAUDE.md)
- Phased build plan: [docs/plan.md](docs/plan.md)

## My aquariums

Sign in on the big screen and open **Settings → My aquariums** to return to a saved aquarium. Turn off **Protect this aquarium** before switching. Animals you clear or that leave when their time is up are remembered on that screen only. They may appear again when you open the aquarium on another screen.

For an older aquarium without a tank key, see the commented example in `supabase/set-owner.sql`.
