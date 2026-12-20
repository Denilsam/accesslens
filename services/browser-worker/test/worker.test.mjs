import assert from "node:assert/strict";
import { once } from "node:events";
import { after, describe, it } from "node:test";
import { createOriginCredential } from "../../shared/security.mjs";
import { createBrowserWorkerServer, inspectPage } from "../server.mjs";

const workerToken = "worker-auth-secret-that-is-at-least-thirty-two-bytes";
const gatewayKey = "gateway-hmac-secret-that-is-at-least-thirty-two-bytes";
const scanId = "ddec4110-df00-464b-82aa-361f13625404";
const jobId = "2eb1e859-1bec-4986-89e0-63c36ebcbbf4";
const pageUrl = "https://example.com/page";
const allowedOrigin = "https://example.com";
const gatewayCredential = createOriginCredential(allowedOrigin, gatewayKey, jobId, Date.now() + 120000);

async function startWorker(options = {}) {
  const server = createBrowserWorkerServer({
    env: {
      BROWSER_WORKER_AUTH_TOKEN: workerToken,
      BROWSER_GATEWAY_URL: "http://egress-gateway:3128",
    },
    ...options,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

async function postJob(url, body, token = workerToken) {
  return fetch(`${url}/internal/inspect`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function validJob(overrides = {}) {
  return {
    scanId,
    jobId,
    pageUrl,
    allowedOrigin,
    gatewayCredential,
    operation: "page-metadata",
    ...overrides,
  };
}

describe("browser worker request boundary", () => {
  const workers = [];
  after(async () => Promise.all(workers.map((worker) => worker.close())));

  it("requires the server-side worker token and returns no browser details", async () => {
    const worker = await startWorker({ inspect: async () => { throw new Error("should-not-run"); } });
    workers.push(worker);

    const response = await postJob(worker.url, validJob(), "wrong-token");
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: { code: "unauthorized", message: "Unauthorized." },
    });
  });

  it("rejects malformed, private, cross-origin and invalid-identifier jobs", async () => {
    const worker = await startWorker({ inspect: async () => { throw new Error("should-not-run"); } });
    workers.push(worker);

    const cases = [
      [{ ...validJob(), scanId: "not-a-scan-id" }, 400],
      [{ ...validJob(), pageUrl: "http://127.0.0.1/" , allowedOrigin: "http://127.0.0.1" }, 400],
      [{ ...validJob(), pageUrl: "https://example.com/page", allowedOrigin: "https://other.example" }, 400],
      [{ ...validJob(), jobId: "8aedee0b-9ec8-4d38-bc4c-fbb13ea314cf" }, 400],
      [{ ...validJob(), extra: true }, 400],
    ];
    for (const [job, expectedStatus] of cases) {
      const response = await postJob(worker.url, job);
      assert.equal(response.status, expectedStatus);
    }
    const wrongType = await fetch(`${worker.url}/internal/inspect`, {
      method: "POST",
      headers: { authorization: `Bearer ${workerToken}`, "content-type": "text/plain" },
      body: "{}",
    });
    assert.equal(wrongType.status, 415);
  });

  it("limits simultaneous jobs and returns a safe busy response", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const worker = await startWorker({
      inspect: async (job) => {
        await pending;
        return {
          scanId: job.scanId,
          jobId: job.jobId,
          pageUrl: job.pageUrl,
          finalUrl: job.pageUrl,
          title: "Test",
          httpStatus: 200,
        };
      },
    });
    workers.push(worker);

    const first = postJob(worker.url, validJob());
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await postJob(worker.url, validJob());
    assert.equal(second.status, 429);
    release();
    assert.equal((await first).status, 200);
  });

  it("times out jobs and safely reports browser crashes", async () => {
    const timedOutWorker = await startWorker({
      jobTimeoutMs: 20,
      inspect: async (_job, { signal }) => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      }),
    });
    workers.push(timedOutWorker);
    const timeoutResponse = await postJob(timedOutWorker.url, validJob());
    assert.equal(timeoutResponse.status, 504);
    assert.equal((await timeoutResponse.json()).error.code, "job_timeout");

    const crashedWorker = await startWorker({
      inspect: async () => { throw new Error("sensitive browser internals"); },
    });
    workers.push(crashedWorker);
    const crashResponse = await postJob(crashedWorker.url, validJob());
    assert.equal(crashResponse.status, 502);
    assert.deepEqual(await crashResponse.json(), {
      error: { code: "browser_operation_failed", message: "The browser operation failed." },
    });
  });
});

describe("isolated browser lifecycle", () => {
  it("uses the origin-scoped gateway, sandboxed Chromium, and closes all resources", async () => {
    const calls = {
      launchOptions: null,
      contextOptions: null,
      routeHandler: null,
      websocketHandler: null,
      pageHandler: null,
      mainPage: null,
      contextClosed: false,
      browserClosed: false,
    };
    const context = {
      routeWebSocket: async (_pattern, handler) => { calls.websocketHandler = handler; },
      route: async (_pattern, handler) => { calls.routeHandler = handler; },
      newPage: async () => {
        calls.mainPage = {
          goto: async () => ({ status: () => 200 }),
          url: () => pageUrl,
          title: async () => "Example",
        };
        return calls.mainPage;
      },
      on: (_event, handler) => { calls.pageHandler = handler; },
      close: async () => { calls.contextClosed = true; },
    };
    const browser = {
      newContext: async (options) => { calls.contextOptions = options; return context; },
      close: async () => { calls.browserClosed = true; },
    };
    const browserType = {
      launch: async (options) => { calls.launchOptions = options; return browser; },
    };

    const result = await inspectPage(validJob(), { browserType });
    assert.equal(result.title, "Example");
    assert.equal(calls.launchOptions.chromiumSandbox, true);
    assert.equal(calls.contextOptions.acceptDownloads, false);
    assert.equal(calls.contextOptions.serviceWorkers, "block");
    assert.equal(calls.contextOptions.proxy.username, "accesslens");
    assert.equal(
      calls.contextOptions.proxy.password,
      gatewayCredential,
    );
    assert.equal(calls.contextClosed, true);
    assert.equal(calls.browserClosed, true);

    let aborted = false;
    await calls.routeHandler({
      request: () => ({
        url: () => "https://other.example/script.js",
        frame: () => ({ parentFrame: () => null }),
        isNavigationRequest: () => false,
      }),
      abort: async () => { aborted = true; },
      continue: async () => assert.fail("cross-origin resource was allowed"),
    });
    assert.equal(aborted, true);

    let iframeAborted = false;
    await calls.routeHandler({
      request: () => ({
        url: () => pageUrl,
        frame: () => ({ parentFrame: () => ({}) }),
        isNavigationRequest: () => true,
      }),
      abort: async () => { iframeAborted = true; },
      continue: async () => assert.fail("iframe navigation was allowed"),
    });
    assert.equal(iframeAborted, true);

    let websocketClosed = false;
    await calls.websocketHandler({ close: async () => { websocketClosed = true; } });
    assert.equal(websocketClosed, true);

    let popupClosed = false;
    calls.pageHandler({ close: async () => { popupClosed = true; } });
    assert.equal(popupClosed, true);
  });

  it("closes browser resources when page navigation fails", async () => {
    let contextClosed = false;
    let browserClosed = false;
    const browserType = {
      launch: async () => ({
        newContext: async () => ({
          routeWebSocket: async () => {},
          route: async () => {},
          newPage: async () => ({
            goto: async () => { throw new Error("navigation failed"); },
            url: () => pageUrl,
            title: async () => "",
          }),
          on: () => {},
          close: async () => { contextClosed = true; },
        }),
        close: async () => { browserClosed = true; },
      }),
    };
    await assert.rejects(inspectPage(validJob(), { browserType }));
    assert.equal(contextClosed, true);
    assert.equal(browserClosed, true);
  });
});
