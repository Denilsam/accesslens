import { createServer } from "node:http";
import { chromium } from "playwright";
import {
  parsePublicHttpUrl,
  safeSecretEqual,
} from "../shared/security.mjs";

const MAX_BODY_BYTES = 16 * 1024;
const MAX_JOB_MS = 20000;
const MAX_NAVIGATION_MS = 12000;
const MAX_REQUESTS_PER_PAGE = 120;
const scanIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function ensureJobActive(signal) {
  if (signal?.aborted) throw new Error("job-cancelled");
}

class WorkerRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function credentialMatchesJob(credential, origin, jobId) {
  try {
    const [encodedPayload, signature, ...extra] = credential.split(".");
    if (extra.length || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return false;
    const [signedOrigin, signedJobId, expiryText, ...payloadExtra] = Buffer
      .from(encodedPayload, "base64url")
      .toString("utf8")
      .split("\n");
    const expiresAt = Number(expiryText);
    return (
      payloadExtra.length === 0 &&
      signedOrigin === origin &&
      signedJobId === jobId &&
      Number.isSafeInteger(expiresAt) &&
      expiresAt > Date.now() &&
      expiresAt <= Date.now() + 5 * 60 * 1000
    );
  } catch {
    return false;
  }
}

function validateJob(value) {
  if (!isRecord(value)) {
    throw new WorkerRequestError(400, "invalid_job", "The browser job is invalid.");
  }
  const keys = Object.keys(value).sort();
  if (
    keys.join(",") !== "allowedOrigin,gatewayCredential,jobId,operation,pageUrl,scanId" ||
    value.operation !== "page-metadata" ||
    typeof value.scanId !== "string" ||
    !scanIdPattern.test(value.scanId) ||
    typeof value.jobId !== "string" ||
    !scanIdPattern.test(value.jobId) ||
    typeof value.pageUrl !== "string" ||
    typeof value.allowedOrigin !== "string" ||
    typeof value.gatewayCredential !== "string" ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value.gatewayCredential)
  ) {
    throw new WorkerRequestError(400, "invalid_job", "The browser job is invalid.");
  }

  let target;
  try {
    target = parsePublicHttpUrl(value.pageUrl);
  } catch {
    throw new WorkerRequestError(400, "invalid_target", "The target URL is not allowed.");
  }
  if (target.origin !== value.allowedOrigin) {
    throw new WorkerRequestError(400, "invalid_origin", "The target origin does not match the authorized origin.");
  }
  if (!credentialMatchesJob(value.gatewayCredential, target.origin, value.jobId)) {
    throw new WorkerRequestError(400, "invalid_gateway_credential", "The egress credential is invalid.");
  }

  return {
    scanId: value.scanId,
    jobId: value.jobId,
    pageUrl: target.href,
    allowedOrigin: target.origin,
    gatewayCredential: value.gatewayCredential,
  };
}

function authorized(request, token) {
  const header = request.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  return safeSecretEqual(header.slice(7), token);
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    request.resume();
    throw new WorkerRequestError(415, "unsupported_media_type", "Content-Type must be application/json.");
  }

  const contentLength = Number(request.headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    request.resume();
    throw new WorkerRequestError(413, "request_too_large", "The browser job is too large.");
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) {
      request.resume();
      throw new WorkerRequestError(413, "request_too_large", "The browser job is too large.");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new WorkerRequestError(400, "invalid_json", "The browser job must be valid JSON.");
  }
}

function jsonResponse(response, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": body.length,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
}

export async function inspectPage(job, {
  browserType = chromium,
  gatewayUrl = process.env.BROWSER_GATEWAY_URL || "http://egress-gateway:3128",
  signal,
} = {}) {
  if (signal?.aborted) throw new Error("job-cancelled");

  let browser;
  let context;
  let page;
  let requestCount = 0;
  const abortBrowser = () => {
    void context?.close().catch(() => {});
    void browser?.close().catch(() => {});
  };
  signal?.addEventListener("abort", abortBrowser, { once: true });

  try {
    browser = await browserType.launch({
      headless: true,
      chromiumSandbox: true,
      timeout: MAX_NAVIGATION_MS,
      env: {
        PATH: process.env.PATH,
        HOME: "/tmp",
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
      },
    });
    ensureJobActive(signal);
    context = await browser.newContext({
      proxy: {
        server: gatewayUrl,
        username: "accesslens",
        password: job.gatewayCredential,
      },
      javaScriptEnabled: true,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    ensureJobActive(signal);

    await context.routeWebSocket("**/*", (route) => route.close());
    await context.route("**/*", async (route) => {
      const request = route.request();
      let permitted = false;
      try {
        const url = new URL(request.url());
        const frame = request.frame();
        const isSubframeNavigation = request.isNavigationRequest() && Boolean(frame.parentFrame());
        permitted =
          ["http:", "https:"].includes(url.protocol) &&
          url.origin === job.allowedOrigin &&
          !isSubframeNavigation &&
          requestCount < MAX_REQUESTS_PER_PAGE;
      } catch {
        permitted = false;
      }

      requestCount += 1;
      if (permitted) await route.continue();
      else await route.abort("blockedbyclient");
    });

    ensureJobActive(signal);
    page = await context.newPage();
    context.on("page", (openedPage) => {
      if (openedPage !== page) void openedPage.close();
    });
    const navigation = await page.goto(job.pageUrl, {
      waitUntil: "domcontentloaded",
      timeout: MAX_NAVIGATION_MS,
    });
    ensureJobActive(signal);
    const finalUrl = new URL(page.url());
    if (finalUrl.origin !== job.allowedOrigin) throw new Error("cross-origin-navigation");
    return {
      scanId: job.scanId,
      jobId: job.jobId,
      pageUrl: job.pageUrl,
      finalUrl: finalUrl.href,
      title: (await page.title()).slice(0, 300),
      httpStatus: navigation?.status() ?? null,
    };
  } finally {
    signal?.removeEventListener("abort", abortBrowser);
    try {
      await context?.close();
    } finally {
      await browser?.close();
    }
  }
}

export function createBrowserWorkerServer({
  env = process.env,
  browserType = chromium,
  inspect = inspectPage,
  jobTimeoutMs = MAX_JOB_MS,
} = {}) {
  const workerToken = env.BROWSER_WORKER_AUTH_TOKEN;
  if (typeof workerToken !== "string" || Buffer.byteLength(workerToken) < 32) {
    throw new Error("BROWSER_WORKER_AUTH_TOKEN must contain at least 32 bytes.");
  }

  let activeJobs = 0;
  const activeControllers = new Set();
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/healthz") {
      return jsonResponse(response, 200, { status: "ok" });
    }
    if (request.method !== "POST" || request.url !== "/internal/inspect") {
      return jsonResponse(response, 404, { error: { code: "not_found", message: "Not found." } });
    }
    if (!authorized(request, workerToken)) {
      return jsonResponse(response, 401, { error: { code: "unauthorized", message: "Unauthorized." } });
    }

    let job;
    try {
      job = validateJob(await readJsonBody(request));
    } catch (error) {
      if (error instanceof WorkerRequestError) {
        return jsonResponse(response, error.status, {
          error: { code: error.code, message: error.message },
        });
      }
      return jsonResponse(response, 400, {
        error: { code: "invalid_request", message: "The browser job could not be read." },
      });
    }

    if (activeJobs >= 1) {
      return jsonResponse(response, 429, {
        error: { code: "worker_busy", message: "The browser worker is busy." },
      });
    }

    activeJobs += 1;
    const controller = new AbortController();
    activeControllers.add(controller);
    let timedOut = false;
    const deadline = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, jobTimeoutMs);
    response.on("close", () => {
      if (!response.writableEnded) controller.abort();
    });
    try {
      const result = await inspect(job, {
        browserType,
        gatewayUrl: env.BROWSER_GATEWAY_URL || "http://egress-gateway:3128",
        signal: controller.signal,
      });
      if (!controller.signal.aborted && !response.destroyed) {
        jsonResponse(response, 200, { result });
      }
    } catch (error) {
      if (!response.destroyed) {
        jsonResponse(response, timedOut ? 504 : 502, {
          error: {
            code: timedOut ? "job_timeout" : "browser_operation_failed",
            message: timedOut ? "The browser job timed out." : "The browser operation failed.",
          },
        });
      }
      console.error("Browser worker job failed.", error instanceof Error ? error.name : "UnknownError");
    } finally {
      clearTimeout(deadline);
      activeJobs -= 1;
      activeControllers.delete(controller);
    }
  });

  server.stop = (callback) => {
    for (const controller of activeControllers) controller.abort();
    server.close(callback);
  };
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createBrowserWorkerServer();
  const port = Number(process.env.BROWSER_WORKER_PORT || 3102);
  server.listen(port, "0.0.0.0", () => {
    console.log(`Browser worker listening on port ${port}.`);
  });

  const shutdown = () => {
    server.stop(() => process.exit(0));
    setTimeout(() => process.exit(1), MAX_JOB_MS + 1000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
