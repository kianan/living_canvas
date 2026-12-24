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

Once deployed, verify the live site with:

```bash
npm run check:live -- https://<your-deployment-url>
```

Drawings are stored temporarily in a private bucket and automatically deleted after about two days.

Production deployments use Vercel Web Analytics to count page visits to `/`, `/color/`, and `/display/`. No cookies, names, drawings, tank IDs (`?s=` query parameters and hashes are stripped before anything is sent), or custom events are collected, and analytics stay off in local development, preview deployments, and tests. View visitor counts in Vercel → project → Analytics.

## Docs

- Architecture and conventions: [CLAUDE.md](CLAUDE.md)
- Phased build plan: [docs/plan.md](docs/plan.md)
