# AccessLens security architecture

## Existing crawler boundary

The server-side Node crawler in `src/lib/server/crawler/`:

- Accepts credential-free HTTP(S) URLs on standard ports and blocks local,
  private, reserved, and known metadata destinations.
- Resolves each hostname, rejects mixed public/private DNS answers, and pins
  the HTTP(S) connection to a validated address. Redirects are independently
  validated; cross-host redirects and HTTPS downgrades are rejected.
- Applies response-size, request-time, redirect-count, page-count, depth,
  URL-pattern, and total-crawl limits. Requests are sequential.
- Fetches and conservatively enforces `robots.txt`; unavailable or invalid
  policies fail closed, while 404/410 mean no published policy.
- Parses returned HTML offline. The axe-core analyzer uses a separate offline
  browser context with page scripts and external requests removed or blocked.

The existing crawler and offline axe-core analysis remain available in local
development. The new browser worker is optional and is not a fallback for
either feature.

## Optional browser worker topology

```text
Next.js application (host; server-only client)
  | POST /internal/inspect over 127.0.0.1:3102 + bearer token
  v
Browser worker (non-root; Chromium sandbox enabled)
  | HTTP proxy + origin-scoped signed credential
  v
Egress gateway (separate container)
  | validated, pinned HTTP(S) connection
  v
Authorized public page origin
```

`compose.yaml` defines two optional services:

- `browser-worker` is attached only to the `browser-internal` Docker network,
  which is marked `internal: true`. Its service port is published only on
  host loopback (`127.0.0.1:3102`), not on public interfaces.
- `egress-gateway` is the only service attached to both `browser-internal`
  and the outbound `gateway-egress` network. It has no published host port.
  The worker has no direct route to that egress network.
- The worker image is version-pinned, runs as UID 10001, enables Chromium's
  sandbox, drops Linux capabilities, uses `no-new-privileges`, a read-only
  root filesystem, bounded temporary storage, CPU/memory/PID limits, and an
  init process. It does not mount host files or the Docker socket.
- Each job creates a fresh browser and context. Downloads, popups, service
  workers, WebSockets, cross-origin resources, and iframe navigations are
  blocked. Navigation is limited to the exact authorized origin.
- The gateway independently validates the signed origin, protocol, port,
  hostname, every DNS answer, and the resolved IP before connecting. It pins
  the outbound connection to that validated IP, rejects redirects to other
  origins when the browser follows them, and checks each TLS ClientHello SNI
  against the authorized CONNECT host. Encrypted ClientHello, malformed or
  oversized ClientHello data, and SNI mismatches are rejected before the TLS
  bytes are forwarded. Credentials expire and are bound to one job and
  origin; per-job connection, byte, response, and tunnel-duration limits are
  enforced. Proxy credentials are not forwarded to the destination. HTTPS
  contents remain encrypted, so the gateway enforces origin-level, not
  path-level, policy inside a TLS tunnel.
- The application-side `inspectStoredScanPage` server-only client verifies
  that the requested URL is a successfully crawled page in the named saved
  scan before sending a job. No ordinary AccessLens user authentication was
  added.
- The worker returns page metadata only. Screenshot capture, persistence,
  visual highlighting, and user-facing UI are not part of this milestone.

The worker receives an application-to-worker bearer token and a per-origin
gateway credential. The HMAC signing key is held by the application and
gateway only; it is not passed to Chromium or the worker. The gateway
credential authorizes only the origin in that job. Secrets are sent in
headers or environment variables, never in client-side code or logs.

## Local development and operation

The existing application works without Docker:

```powershell
npm run dev
npm run test:browser-worker
```

The worker can be started independently after Docker Desktop is installed and
running. Copy `.env.example` to `.env`, replace the worker token and gateway
key with separate random values of at least 32 bytes, then run:

```powershell
docker compose --profile browser-worker up --build -d
docker compose --profile browser-worker ps
Invoke-RestMethod http://127.0.0.1:3102/healthz
docker compose --profile browser-worker down
```

Generate a value in PowerShell with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Set the generated values as `BROWSER_WORKER_AUTH_TOKEN` and
`BROWSER_GATEWAY_HMAC_KEY` in the ignored `.env` file. Keep these values
different. The application-side worker URL defaults to
`http://127.0.0.1:3102`. If the worker is unavailable, the server-only client
returns a safe error; it never falls back to local unrestricted Chromium.

The direct-egress Compose probe can be run with:

```powershell
docker compose --profile browser-security-test run --rm browser-egress-probe
```

It attempts only a public site and a documentation-only reserved address from
an internal-network probe container. A successful response is a test failure.
The gateway policy has separate offline unit tests for private IPv4/IPv6,
metadata, mixed DNS answers, origin restrictions, and prohibited ports.

## Production crawl API gate

`POST /api/crawl` remains disabled by default when `NODE_ENV=production`.
`ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API=true` is an explicit opt-in, not
authentication. Do not set it unless deployment-level authentication, private
network access, egress restrictions, durable rate/concurrency controls, and
monitoring protect the endpoint.

## Threat model and limitations

The design limits a malicious page/browser to an origin-scoped gateway
credential and makes the gateway independently reject private/reserved
destinations. It does not make the worker a general-purpose public browsing
service and does not protect against compromise of the application, gateway,
Docker daemon, host kernel, or authorized public origin.

**Docker Desktop network behavior has not been verified in this environment.**
Docker and Go are unavailable here. The Compose topology, Dockerfiles, and
network probe are implemented, and gateway/worker logic has offline tests,
but no image build, container inspection, actual firewall/egress test, or
authorized live navigation was performed. In particular, do not claim that
the worker cannot reach host services or that network isolation is proven
until the Compose integration checks pass on the target Docker Desktop
version. Docker's `internal: true` network is the intended direct-egress
boundary; it is not a substitute for verified host firewall policy.

For production, deploy the app and worker on a private network, keep the
worker port private, enforce egress outside the application where possible,
and monitor worker restarts, timeouts, and gateway denials. Use persistent
backups for the existing SQLite store. SQLite remains single-instance only.
Automated axe-core results do not certify WCAG conformance; manual review is
required.
