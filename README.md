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

## Docs

- Architecture and conventions: [CLAUDE.md](CLAUDE.md)
- Phased build plan: [docs/plan.md](docs/plan.md)
