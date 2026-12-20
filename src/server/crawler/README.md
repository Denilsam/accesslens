# Crawler module

The server-side crawler implementation lives in `src/lib/server/crawler/`.
It uses a bounded Node.js HTTP(S) transport to fetch documents and a shared
Playwright Chromium process for both crawling and accessibility analysis. The
crawler parser has JavaScript disabled; the axe analyzer runs trusted axe-core
against sanitized static HTML in an offline context. Website scripts are
removed and browser network requests are blocked.

The `POST /api/crawl` endpoint accepts JSON containing `url`, `maxPages`,
`crawlDepth`, optional `includePatterns` and `excludePatterns`, and
`authorizationConfirmed: true`. That flag is only an explicit user attestation;
it is not authentication or proof of ownership. The response includes crawl
metadata and an `accessibility` result with per-page violations, incomplete
checks, passes, WCAG tags returned by axe-core, severity counts, and bounded
affected-node samples. Incomplete checks are not counted as violations.

Each page analysis is time-limited, total analysis time and serialized result
sizes are capped, and failures are recorded per page so remaining pages can
still be analyzed. Completed and partially completed scan results are stored in SQLite. The
default file is `.data/accesslens.sqlite`; set `ACCESSLENS_DATABASE_PATH` to
choose another file outside `public`. Scan pages, normalized violations, and
separate passed/incomplete rule summaries are saved transactionally. Original
page HTML is not stored. Scan history and individual reports are available
after a refresh or server restart.

SQLite uses Node.js's built-in `node:sqlite` module. Use Node.js 24 or newer.
The database is intended for local development or a single application
instance with a persistent writable filesystem; it is not configured for
multi-instance deployments or shared network filesystems.

Run `npm run test:crawler` and `npm run test:accessibility`. The accessibility
suite uses local HTML fixtures and requires Chromium installed with
`npx playwright install chromium`.

The crawl endpoint is disabled by default when `NODE_ENV=production`. Set
`ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API=true` only when deployment-level
authentication, private network access, and egress restrictions protect it.
This opt-in does not add authentication to the application. The service still
has no durable job queue or distributed concurrency control. Automated
axe-core results do not certify WCAG conformance and require manual review.

An optional isolated browser worker and origin-scoped egress gateway are
defined in `compose.yaml`. They provide a server-only page-metadata probe for
an already-saved successful scan page; screenshots and visual highlighting
are not implemented. See `src/server/security/README.md` for the network
topology, secrets, Docker commands, and unverified Docker Desktop limitations.
