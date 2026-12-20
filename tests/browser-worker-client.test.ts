import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BrowserWorkerError,
  inspectStoredScanPage,
} from "../src/lib/server/browser-worker/client-core";

const scanId = "ddec4110-df00-464b-82aa-361f13625404";
const pageUrl = "https://example.com/page";
const workerToken = "worker-auth-secret-that-is-at-least-thirty-two-bytes";
const gatewayKey = "gateway-hmac-secret-that-is-at-least-thirty-two-bytes";
const env: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  BROWSER_WORKER_URL: "http://127.0.0.1:3102",
  BROWSER_WORKER_AUTH_TOKEN: workerToken,
  BROWSER_GATEWAY_HMAC_KEY: gatewayKey,
};

function scanLookup() {
  return () => ({
    result: { pages: [{ url: pageUrl, status: "success" }] },
  });
}

function response(
  result: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(result), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("server-side browser worker client", () => {
  it("only sends stored successful page references with a server token", async () => {
    let requestBody: Record<string, unknown> | undefined;
    let authorization: string | null = null;
    const metadata = await inspectStoredScanPage(scanId, pageUrl, {
      env,
      getScanById: scanLookup(),
      fetcher: async (_input, init) => {
        authorization = new Headers(init?.headers).get("authorization");
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return response({
          result: {
            scanId,
            jobId: String(requestBody?.jobId),
            pageUrl,
            finalUrl: pageUrl,
            title: "Example",
            httpStatus: 200,
          },
        });
      },
    });

    assert.equal(authorization, `Bearer ${workerToken}`);
    assert.equal(requestBody?.scanId, scanId);
    assert.equal(typeof requestBody?.jobId, "string");
    assert.equal(requestBody?.allowedOrigin, "https://example.com");
    assert.equal(typeof requestBody?.gatewayCredential, "string");
    assert.equal(metadata.title, "Example");
    assert.equal(metadata.httpStatus, 200);
  });

  it("refuses arbitrary pages and non-loopback worker endpoints before making a request", async () => {
    let requestCount = 0;
    const fetcher: typeof fetch = async () => {
      requestCount += 1;
      return response({});
    };

    await assert.rejects(
      inspectStoredScanPage(scanId, "https://example.com/not-scanned", {
        env,
        getScanById: scanLookup(),
        fetcher,
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "page-not-found",
    );
    await assert.rejects(
      inspectStoredScanPage(scanId, pageUrl, {
        env: { ...env, BROWSER_WORKER_URL: "http://worker.example:3102" },
        getScanById: scanLookup(),
        fetcher,
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "worker-configuration",
    );
    assert.equal(requestCount, 0);
  });

  it("reports worker unavailability and malformed responses safely", async () => {
    await assert.rejects(
      inspectStoredScanPage(scanId, pageUrl, {
        env,
        getScanById: scanLookup(),
        fetcher: async () => { throw new Error("private connection details"); },
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "worker-unavailable",
    );
    await assert.rejects(
      inspectStoredScanPage(scanId, pageUrl, {
        env,
        getScanById: scanLookup(),
        fetcher: async () => new Response("{", { status: 200 }),
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "worker-response-invalid",
    );
    await assert.rejects(
      inspectStoredScanPage(scanId, pageUrl, {
        env,
        getScanById: scanLookup(),
        fetcher: async () => response({
          result: {
            scanId,
            pageUrl,
            finalUrl: "https://other.example/",
            title: "Unexpected",
            httpStatus: 200,
          },
        }),
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "worker-response-invalid",
    );
  });

  it("validates scan identifiers before loading records", async () => {
    let lookupCalled = false;
    await assert.rejects(
      inspectStoredScanPage("bad", pageUrl, {
        env,
        getScanById: () => {
          lookupCalled = true;
          return null;
        },
      }),
      (error: unknown) => error instanceof BrowserWorkerError && error.code === "invalid-scan",
    );
    assert.equal(lookupCalled, false);
  });
});
