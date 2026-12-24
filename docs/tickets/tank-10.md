# tank-10 — Visitor numbers with Vercel Analytics

**Goal:** see how many people open the coloring page and the aquarium, without collecting anything about a child or a tank.

## Good to know
- Web Analytics is already switched on in the Vercel project. The script `/_vercel/insights/script.js` appears with the first deployment after that.
- Vercel's example (`import { Analytics } from "@vercel/analytics/next"`) is for Next.js. This project has no React: use `inject` from `@vercel/analytics`. Don't add React.
- **The address of the coloring page contains the tank's id (`?s=<id>`), and that id is the only key to a tank.** It must never reach the statistics.

## Rules
- Every merge goes live at canvas.kianan.dev by itself.
- Existing tests and scripts stay as they are. No test contacts an outside service.
- The only new dependency is `@vercel/analytics` (2.x), with the lockfile. Three.js stays on the display page only.
- No cookies, no names, no drawings, no ids, no custom events.

## Scope
- `src/shared/analytics.ts`:
  - `cleanAnalyticsUrl(url)`, pure: keeps only origin and path (`https://canvas.kianan.dev/color/`), without query and hash. An address that can't be read → `null`.
  - `startAnalytics()`: calls `inject` with `mode: "production"`, `debug: false` and a `beforeSend` that returns the event with the cleaned address, or `null` (nothing is sent) when there is none.
    It never throws: if the script is blocked or missing, the page works as before.
- Called once on each of the three pages (`/`, `/color/`, `/display/`), after the page has started, so it never delays the first drawing.
- **Only on the real site.** `vite.config.ts` turns it on at build time when `process.env.VERCEL_ENV === "production"` (Vercel sets this by itself; nothing to add by hand). It is off in development, in tests,
  on preview deployments, and when the page has `?test=1`.
- README: one short paragraph on what is counted, what isn't, and where to look (Vercel → project → Analytics).

## Acceptance criteria
1. Unit tests for `cleanAnalyticsUrl`: `/color/?s=<uuid>`, a hash, extra parameters, a path only, an empty and a broken address. No result contains the id.
2. Unit tests for `startAnalytics` with a fake `inject`: called once when on, not at all when off or with `?test=1`; `beforeSend` gives the cleaned address for page views; an `inject` that throws is swallowed.
3. e2e: with the normal build, none of the three pages asks for anything under `/_vercel/`, and nothing is logged as an error.
4. A build with `VERCEL_ENV=production` contains the analytics script's address in all three pages' code; a build without it doesn't load it.
5. The report names how much larger the coloring page's JavaScript gets (compressed). At most 3 kB.

## After the merge (planner)
Open the three pages on the live site and look at the requests under `/_vercel/insights/`: the address in the message has no `?s=`. Then check that the visit shows up in the dashboard.

## Out of scope
Cloudflare Web Analytics, counting drawings or animals, Speed Insights, a cookie banner.
