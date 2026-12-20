# Contributing

Thank you for helping improve AccessLens. Keep contributions focused, preserve existing behavior, and document user-visible or operational changes.

## Prerequisites

- Node.js 24 or newer and npm
- Git
- Chromium installed through Playwright for crawler and accessibility work
- Docker Desktop only when validating the optional worker containers

## Local setup

```bash
npm ci
npx playwright install chromium
```

Create `.env.local` from `.env.example` if local configuration is needed. Keep real credentials and scan databases out of commits. Start the development server with:

```bash
npm run dev
```

## Validation

Run the checks relevant to your change:

```bash
npm run typecheck
npm run lint
npm run test:crawler
npm run test:accessibility
npm run test:persistence
npm run test:browser-worker
```

Run `npm run build` for changes that may affect production compilation. The browser-worker tests are not a substitute for Docker image, network, or isolation validation.

Tests that exercise crawler protections should use controlled fixtures and must not access sensitive internal services or websites without authorization.

## Branches and pull requests

- Create a focused branch, such as `feature/short-description` or `fix/short-description`.
- Keep pull requests small and explain the user impact, implementation, and validation performed.
- Link a related issue when available and call out limitations or follow-up work.
- Do not claim WCAG conformance or verified container isolation without evidence.

## Coding standards

- Use the existing TypeScript, Next.js, and component patterns.
- Keep server-only code and SQLite access out of client components.
- Prefer small, typed changes and focused tests.
- Follow the existing ESLint and formatting conventions.
- Update relevant documentation when behavior, configuration, or operational requirements change.

## Security-sensitive changes

Changes to URL validation, DNS resolution, redirects, request routing, crawl limits, credentials, persistence, or worker isolation require a clear threat analysis and focused tests. Preserve fail-closed behavior, never weaken validation to make a test pass, and do not test SSRF controls against real private or metadata services.

For suspected vulnerabilities, follow [SECURITY.md](./SECURITY.md) and do not publish sensitive details in an issue or pull request.
