import { createHmac, randomUUID } from "node:crypto";
import { parsePublicHttpUrl } from "../crawler/url-validator";
import { isValidScanId } from "../persistence/scan-id";

const MAX_WORKER_RESPONSE_BYTES = 16 * 1024;
const WORKER_TIMEOUT_MS = 25000;

type AuthorizedScanPages = {
  result: { pages: readonly { url: string; status: string }[] };
} | null;

export type BrowserWorkerClientOptions = {
  fetcher?: typeof fetch;
  getScanById?: (scanId: string) => AuthorizedScanPages;
  env?: NodeJS.ProcessEnv;
};

export type BrowserPageMetadata = {
  scanId: string;
  jobId: string;
  pageUrl: string;
  finalUrl: string;
  title: string;
  httpStatus: number | null;
};

export class BrowserWorkerError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "BrowserWorkerError";
  }
}

function createGatewayCredential(
  origin: string,
  jobId: string,
  expiresAt: number,
  env: NodeJS.ProcessEnv,
): string {
  const key = env.BROWSER_GATEWAY_HMAC_KEY;
  if (!key || Buffer.byteLength(key) < 32) {
    throw new BrowserWorkerError("worker-configuration", "The browser gateway is not configured.");
  }
  const payload = `${origin}\n${jobId}\n${expiresAt}`;
  const encodedPayload = Buffer.from(payload).toString("base64url");
  const signature = createHmac("sha256", key).update(payload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function workerEndpoint(env: NodeJS.ProcessEnv): URL {
  const configured = env.BROWSER_WORKER_URL;
  const token = env.BROWSER_WORKER_AUTH_TOKEN;
  if (!configured || !token || Buffer.byteLength(token) < 32) {
    throw new BrowserWorkerError("worker-unavailable", "The browser worker is not configured.");
  }

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new BrowserWorkerError("worker-configuration", "The browser worker URL is invalid.");
  }
  const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);
  if (
    url.protocol !== "http:" ||
    !loopbackHosts.has(url.hostname) ||
    url.port !== "3102" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new BrowserWorkerError("worker-configuration", "The browser worker must use its loopback endpoint.");
  }
  return url;
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_WORKER_RESPONSE_BYTES) {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned an oversized response.");
  }
  if (!response.body) {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned an empty response.");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_WORKER_RESPONSE_BYTES) {
        await reader.cancel();
        throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned an oversized response.");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof BrowserWorkerError) throw error;
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker response could not be read.");
  } finally {
    reader.releaseLock();
  }

  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8")) as unknown;
  } catch {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned malformed data.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function inspectStoredScanPage(
  scanId: string,
  pageUrl: string,
  options: BrowserWorkerClientOptions = {},
): Promise<BrowserPageMetadata> {
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const getScanById = options.getScanById;
  if (!isValidScanId(scanId)) {
    throw new BrowserWorkerError("invalid-scan", "The scan identifier is invalid.");
  }
  if (!getScanById) {
    throw new BrowserWorkerError("worker-configuration", "The scan page lookup is not configured.");
  }

  const scanDetails = getScanById(scanId);
  let target: URL;
  try {
    target = parsePublicHttpUrl(pageUrl);
  } catch {
    throw new BrowserWorkerError("invalid-target", "The page URL is not allowed.");
  }
  const authorizedPage = scanDetails?.result.pages.some(
    (page) => page.status === "success" && page.url === target.href,
  );
  if (!authorizedPage) {
    throw new BrowserWorkerError("page-not-found", "The page is not part of this completed scan.");
  }

  const endpoint = workerEndpoint(env);
  const token = env.BROWSER_WORKER_AUTH_TOKEN;
  if (!token) throw new BrowserWorkerError("worker-unavailable", "The browser worker is not configured.");
  const jobId = randomUUID();
  const expiresAt = Date.now() + 60_000;
  const gatewayCredential = createGatewayCredential(target.origin, jobId, expiresAt, env);

  let response: Response;
  try {
    response = await fetcher(new URL("/internal/inspect", endpoint), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        scanId,
        jobId,
        pageUrl: target.href,
        allowedOrigin: target.origin,
        gatewayCredential,
        operation: "page-metadata",
      }),
      signal: AbortSignal.timeout(WORKER_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new BrowserWorkerError("worker-unavailable", "The browser worker could not be reached.");
  }

  const payload = await readJsonResponse(response);
  if (!response.ok) {
    const code = isRecord(payload) && isRecord(payload.error) && typeof payload.error.code === "string"
      ? payload.error.code
      : "worker-rejected";
    throw new BrowserWorkerError(code, "The browser worker did not complete the request.");
  }
  if (!isRecord(payload) || !isRecord(payload.result)) {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned malformed data.");
  }

  const result = payload.result;
  const httpStatus = result.httpStatus;
  if (
    result.scanId !== scanId ||
    result.jobId !== jobId ||
    result.pageUrl !== target.href ||
    typeof result.finalUrl !== "string" ||
    typeof result.title !== "string" ||
    !(
      httpStatus === null ||
      (typeof httpStatus === "number" && Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599)
    )
  ) {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned malformed data.");
  }

  let finalUrl: URL;
  try {
    finalUrl = parsePublicHttpUrl(result.finalUrl);
  } catch {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned an invalid page URL.");
  }
  if (finalUrl.origin !== target.origin) {
    throw new BrowserWorkerError("worker-response-invalid", "The browser worker returned a cross-origin page URL.");
  }

  return {
    scanId,
    jobId,
    pageUrl: target.href,
    finalUrl: finalUrl.href,
    title: result.title.slice(0, 300),
    httpStatus,
  };
}
