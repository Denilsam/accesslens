# Architecture notes

## Phase 1 boundaries

Phase 1 establishes the Next.js application, shared styling, theme provider, and source-code boundaries. It intentionally does not implement persistence, authentication, crawling, or automated accessibility analysis.

## Planned scan flow

1. Validate and normalize the submitted origin.
2. Apply network safety checks before navigation and after redirects.
3. Discover same-origin pages within configured depth and page limits.
4. Run isolated browser checks on discovered pages.
5. Normalize findings into a stable internal issue schema.
6. Aggregate results and generate a report.

## Security requirements for the crawler

- Permit only HTTP and HTTPS.
- Reject credentials embedded in URLs and non-public IP destinations.
- Resolve DNS and reject loopback, private, link-local, multicast, and reserved address ranges for IPv4 and IPv6.
- Re-check every redirect and every resolved address to mitigate DNS rebinding.
- Restrict crawl depth, page count, response size, concurrency, and execution time.
- Run browser workers with restricted permissions and no access to local files or secrets.
- Do not expose internal error details or browser diagnostics to public users.
