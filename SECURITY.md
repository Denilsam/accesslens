# Security Policy

AccessLens is an actively developed project. This policy covers the application, its API routes, crawler, accessibility analysis, SQLite persistence, and the optional browser-worker and egress-gateway services.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository if it is enabled. Do not publish exploit details, credentials, personal data, or sensitive scan URLs in a public issue or pull request.

If private vulnerability reporting is unavailable, open a minimal public issue asking the maintainers for a private reporting channel. Do not include exploit steps or sensitive details in that issue.

Reports are reviewed as maintainer capacity allows. Please include the affected component, impact, and a minimal reproduction that does not access systems or data you do not own or have explicit permission to test.

## Scope and safe testing

Only test AccessLens installations and websites for which you have authorization. Do not use the crawler or worker to probe private networks, cloud metadata services, or third-party sites without permission. Do not perform denial-of-service, destructive, or privacy-invasive testing.

The crawler is designed to restrict targets to validated public HTTP(S) destinations, revalidate redirects, pin requests to validated addresses, apply crawl limits, and respect robots.txt. These controls reduce risk but do not replace deployment-level egress controls or authorization to scan a site.

The `authorizationConfirmed` request field is a user attestation, not authentication or proof of ownership. The application currently has no user authentication. `POST /api/crawl` is disabled by default in production. Setting `ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API=true` enables it without adding authentication; do so only behind deployment-level access controls, private networking, egress restrictions, rate/concurrency controls, and monitoring.

## Optional browser worker

The worker and egress gateway are optional. Their Compose configuration intends to isolate Chromium and route its network access through a validated gateway, but real container isolation has not been independently verified. Docker network behavior, image hardening, and host-firewall boundaries must be validated in the deployment environment. Do not claim that Docker isolation is proven based only on the configuration or offline tests.

The worker currently returns page metadata only. It does not provide screenshot evidence or visual highlighting.

## Data and credentials

Scan URLs, page metadata, findings, and selected affected-element snippets are stored in SQLite. The default database is `.data/accesslens.sqlite`; configure `ACCESSLENS_DATABASE_PATH` to use another location outside `public`. Keep the database, its journal files, local environment files, and backups private and out of source control. SQLite is intended for a single application instance with persistent writable storage.

Keep worker tokens and gateway signing keys in environment configuration or an appropriate secret manager. Never commit credentials or include them in logs, issue reports, test fixtures intended to represent real credentials, or public screenshots.

## Automated accessibility results

axe-core findings are automated checks, not a WCAG conformance certification. Manual review remains necessary.
