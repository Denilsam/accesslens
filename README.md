# AccessLens

## Understand. Detect. Improve.

AccessLens is an open-source website accessibility auditing platform that helps developers and website owners discover accessibility issues, understand their impact, and improve their websites.

AccessLens is under active development. It provides URL-based crawling, automated axe-core analysis, and saved scan reports, but its results are not a substitute for a complete manual accessibility evaluation.

## Features

- Responsive Next.js dashboard, scan history, reports, and settings.
- Bounded URL-based crawling with public-destination validation, redirect checks, crawl limits, and robots.txt policy. Discovered pages are restricted to the original hostname.
- axe-core analysis of sanitized, statically fetched HTML. Website JavaScript is not run during accessibility analysis.
- Separate confirmed violations, passed checks, and incomplete checks, with axe rule metadata and WCAG-related tags.
- Persistent scan history and findings stored in local SQLite.
- Simple and Developer report views, including finding guidance and available affected-element selectors and HTML snippets.
- Optional isolated browser-worker and egress-gateway services for page metadata inspection. They are not integrated with screenshot or highlighting UI.

## Requirements

- Node.js 24 or newer
- npm
- Chromium installed through Playwright for crawl and accessibility analysis
- Docker Desktop only if you intend to run the optional browser worker

## Local development

Install dependencies and the Playwright browser:

```bash
npm ci
npx playwright install chromium
```

Create a local environment file from the example. In PowerShell:

```powershell
Copy-Item .env.example .env.local
```

On macOS or Linux:

```bash
cp .env.example .env.local
```

The default database is created at `.data/accesslens.sqlite`. Keep local environment files and scan databases out of source control. The optional worker credentials are blank in `.env.example`; the regular crawler does not require the worker.

Start the application:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Environment configuration

| Variable | Purpose |
| --- | --- |
| `ACCESSLENS_DATABASE_PATH` | SQLite database location. Defaults to `.data/accesslens.sqlite`; keep it outside `public`. |
| `BROWSER_WORKER_URL` | Must be explicitly configured to enable the worker. The supplied `.env.example` contains the development configuration `http://127.0.0.1:3102`. |
| `BROWSER_WORKER_AUTH_TOKEN` | Optional worker authentication secret. Use a separate random value of at least 32 bytes when enabling the worker. |
| `BROWSER_GATEWAY_HMAC_KEY` | Optional gateway signing secret. Use a different random value of at least 32 bytes when enabling the worker. |
| `ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API` | Production-only opt-in for the crawl API. Unset by default; setting it to `true` is not authentication. |

Do not commit `.env.local` or any other file containing real credentials. See [SECURITY.md](./SECURITY.md) before exposing the service to a network.

## Application and API

| Route | Purpose |
| --- | --- |
| `/` | Dashboard overview using persisted scan data. |
| `/scans` | Searchable scan history and scan actions. |
| `/scans/new` | Configure and start a website scan. |
| `/scans/[scanId]` | View a saved scan report. |
| `/reports` | Review accessibility findings and guidance. |
| `/settings` | Configure local workspace preferences. |
| `POST /api/crawl` | Crawl and analyze a submitted website, then persist the result. Requires `authorizationConfirmed: true` as a user attestation; this is not authentication. |
| `GET /api/scans` | List saved scans; supports search, status, limit, and offset parameters. |
| `GET /api/scans/[scanId]` | Retrieve one saved scan. |
| `DELETE /api/scans/[scanId]` | Delete a saved scan and its related records. |
| `GET /api/scans/[scanId]/findings` | Retrieve accessibility summaries and page findings. |

`POST /api/crawl` is disabled by default when `NODE_ENV=production` and returns HTTP 503. It can be enabled with `ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API=true`, but this adds no authentication. Only enable it when deployment-level access controls, private networking, egress restrictions, and monitoring are in place.

## Checks and tests

```bash
npm run typecheck
npm run lint
npm run test:crawler
npm run test:accessibility
npm run test:persistence
npm run test:browser-worker
npm run build
```

The worker and gateway tests exercise their request and policy logic without requiring Docker. They do not prove container network isolation.

## Project structure

```text
src/
  app/                         # Next.js pages and API routes
  components/                  # Dashboard, layout, scans, reports, settings, UI
  lib/
    accessibility/             # Finding guidance
    server/
      accessibility/           # Offline axe-core analysis
      browser-worker/          # Server-only optional worker client
      crawler/                 # URL validation and crawler
      persistence/              # SQLite schema and scan store
  types/                       # Shared accessibility and scan types
services/
  browser-worker/               # Optional Playwright worker and tests
  egress-gateway/               # Origin-scoped egress proxy and tests
  shared/                       # Shared destination and credential policy
tests/                           # Crawler, accessibility, persistence, client tests
```

## Limitations

- Automated axe-core results do not certify WCAG conformance. Manual testing, including assistive-technology and human review, is still necessary.
- Analysis uses statically fetched HTML. It does not execute the website's JavaScript, and may not reflect the final rendered page or all dynamic interactions.
- Screenshot-based browser evidence and visual element highlighting are not implemented.
- Docker worker isolation has not been independently verified in a real Docker environment. Do not treat the Compose network configuration as a proven security boundary.
- SQLite is intended for local development or a single application instance with a persistent writable filesystem; it is not configured for multi-instance deployments.
- The application has no user authentication. The production crawl API remains disabled by default; deployment protections are required before enabling it.

## License

AccessLens is licensed under the MIT License. See [LICENSE](./LICENSE).
