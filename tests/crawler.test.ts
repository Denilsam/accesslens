import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isCrawlApiEnabled } from "../src/lib/server/crawler/crawl-api-access";
import { validateCrawlLimits } from "../src/lib/server/crawler/crawl-limits";
import type { CrawlDocument, CrawlOptions, ParsedDocument } from "../src/lib/server/crawler/crawl-types";
import { runCrawl, type CrawlEngineDependencies } from "../src/lib/server/crawler/crawler-engine";
import { parseRobotsPolicy, policyForRobotsResponse } from "../src/lib/server/crawler/robots";
import { fetchPublicResource, SafeHttpError, type SafeHttpDependencies } from "../src/lib/server/crawler/safe-http";
import {
  isPublicIpAddress,
  parsePublicHttpUrl,
  resolvePublicDestination,
} from "../src/lib/server/crawler/url-validator";

const publicAddress = { address: "93.184.216.34", family: 4 as const };

describe("crawl API access", () => {
  it("allows local development but disables unauthenticated crawling in production by default", () => {
    assert.equal(isCrawlApiEnabled("development", undefined), true);
    assert.equal(isCrawlApiEnabled("production", undefined), false);
    assert.equal(isCrawlApiEnabled("production", "false"), false);
    assert.equal(isCrawlApiEnabled("production", "true"), true);
  });
});

function options(overrides: Partial<CrawlOptions> = {}): CrawlOptions {
  return {
    url: "https://example.com/",
    maxPages: 10,
    crawlDepth: 3,
    includePatterns: [],
    excludePatterns: [],
    ...overrides,
  };
}

function makeDocument(url: URL, title: string, links: string[], status = 200): CrawlDocument {
  return {
    url,
    status,
    contentType: "text/html; charset=utf-8",
    body: Buffer.from(JSON.stringify({ title, links })),
  };
}

function engineDependencies(
  documents: Map<string, { title: string; links: string[]; status?: number }>,
  overrides: Partial<CrawlEngineDependencies> = {},
): CrawlEngineDependencies & { requested: string[] } {
  const requested: string[] = [];
  return {
    requested,
    getRobotsPolicy: async () => () => true,
    fetchDocument: async (url) => {
      requested.push(url.href);
      const document = documents.get(url.pathname);
      if (!document) throw new SafeHttpError("network-error");
      return makeDocument(url, document.title, document.links, document.status);
    },
    parseDocument: async (body): Promise<ParsedDocument> => JSON.parse(body.toString("utf8")) as ParsedDocument,
    ...overrides,
  };
}

describe("public URL validation", () => {
  it("allows only credential-free HTTP and HTTPS URLs on standard ports", () => {
    assert.equal(parsePublicHttpUrl("https://example.com/path#section").href, "https://example.com/path");
    assert.throws(() => parsePublicHttpUrl("file:///etc/passwd"));
    assert.throws(() => parsePublicHttpUrl("https://user:pass@example.com/"));
    assert.throws(() => parsePublicHttpUrl("http://@example.com/"));
    assert.throws(() => parsePublicHttpUrl("https://example.com:8443/"));
    assert.throws(() => parsePublicHttpUrl("https://localhost/"));
    assert.throws(() => parsePublicHttpUrl("https://metadata.google.internal/"));
  });

  it("rejects private, loopback, link-local, reserved, and mapped IP ranges", () => {
    const denied = [
      "0.1.2.3",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "224.0.0.1",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fe80::1",
      "2001:db8::1",
      "2002::1",
    ];
    for (const address of denied) assert.equal(isPublicIpAddress(address), false, address);
    assert.equal(isPublicIpAddress("8.8.8.8"), true);
    assert.equal(isPublicIpAddress("2606:4700:4700::1111"), true);
  });

  it("rejects DNS answers containing any non-public address", async () => {
    const publicOnly = await resolvePublicDestination(
      "https://example.com/",
      async () => [publicAddress],
    );
    assert.equal(publicOnly.address, publicAddress.address);

    await assert.rejects(resolvePublicDestination(
      "https://example.com/",
      async () => [publicAddress, { address: "127.0.0.1", family: 4 }],
    ));
  });

  it("enforces hard page and depth limits", () => {
    assert.deepEqual(validateCrawlLimits(50, 5), { maxPages: 50, crawlDepth: 5 });
    assert.throws(() => validateCrawlLimits(51, 1));
    assert.throws(() => validateCrawlLimits(1, 6));
    assert.throws(() => validateCrawlLimits(1.5, 1));
  });
});

describe("robots policy", () => {
  it("applies the AccessLens agent group and longest allow/disallow rule", () => {
    const policy = parseRobotsPolicy([
      "User-agent: *",
      "Disallow: /",
      "",
      "User-agent: AccessLensBot",
      "Disallow: /private",
      "Allow: /private/public",
    ].join("\n"));
    assert.equal(policy(new URL("https://example.com/")), true);
    assert.equal(policy(new URL("https://example.com/private")), false);
    assert.equal(policy(new URL("https://example.com/private/public")), true);
  });

  it("allows missing robots.txt but fails closed for inaccessible responses", () => {
    assert.equal(policyForRobotsResponse({ status: 404, body: Buffer.alloc(0) })(new URL("https://example.com/")), true);
    assert.equal(policyForRobotsResponse({ status: 503, body: Buffer.alloc(0) })(new URL("https://example.com/")), false);
    const tooManyRules = Array.from({ length: 201 }, (_, index) => `Disallow: /${index}`).join("\n");
    assert.equal(parseRobotsPolicy(`User-agent: *\n${tooManyRules}`)(new URL("https://example.com/")), false);
  });
});

describe("redirect validation", () => {
  it("resolves redirect hosts before rejecting cross-host destinations and never requests them", async () => {
    const resolutions: string[] = [];
    const requests: string[] = [];
    const dependencies: SafeHttpDependencies = {
      resolve: async (hostname) => {
        resolutions.push(hostname);
        return [publicAddress];
      },
      request: async (destination) => {
        requests.push(destination.url.hostname);
        return {
          url: destination.url,
          status: 302,
          headers: { location: "https://other.com/private" },
          body: Buffer.alloc(0),
        };
      },
    };

    await assert.rejects(
      fetchPublicResource("https://example.com/", new URL("https://example.com/"), 1_000, dependencies),
      (error: unknown) => error instanceof SafeHttpError && error.code === "destination-not-allowed",
    );
    assert.deepEqual(resolutions, ["example.com", "other.com"]);
    assert.deepEqual(requests, ["example.com"]);
  });

  it("rejects a private redirect target before making a second request", async () => {
    let requestCount = 0;
    const dependencies: SafeHttpDependencies = {
      resolve: async () => [publicAddress],
      request: async (destination) => {
        requestCount += 1;
        return {
          url: destination.url,
          status: 302,
          headers: { location: "http://127.0.0.1/admin" },
          body: Buffer.alloc(0),
        };
      },
    };
    await assert.rejects(
      fetchPublicResource("https://example.com/", new URL("https://example.com/"), 1_000, dependencies),
      (error: unknown) => error instanceof SafeHttpError && error.code === "destination-not-allowed",
    );
    assert.equal(requestCount, 1);
  });
});

describe("crawl orchestration", () => {
  it("deduplicates links and ignores cross-host destinations", async () => {
    const dependencies = engineDependencies(new Map([
      ["/", { title: "Home", links: ["/child", "/child#section", "https://other.com/page", "mailto:test@example.com"] }],
      ["/child", { title: "Child", links: [] }],
    ]));
    const result = await runCrawl(options(), dependencies);
    assert.deepEqual(dependencies.requested, ["https://example.com/", "https://example.com/child"]);
    assert.equal(result.pages.length, 2);
    assert.ok(result.summary.ignoredLinks >= 2);
  });

  it("enforces the page cap and reports a truncated crawl", async () => {
    const dependencies = engineDependencies(new Map([
      ["/", { title: "Home", links: ["/one", "/two", "/three"] }],
      ["/one", { title: "One", links: [] }],
      ["/two", { title: "Two", links: [] }],
      ["/three", { title: "Three", links: [] }],
    ]));
    const result = await runCrawl(options({ maxPages: 2 }), dependencies);
    assert.equal(result.pages.length, 2);
    assert.equal(result.summary.truncated, true);
  });

  it("does not follow links beyond the configured depth", async () => {
    const dependencies = engineDependencies(new Map([
      ["/", { title: "Home", links: ["/one"] }],
      ["/one", { title: "One", links: ["/two"] }],
      ["/two", { title: "Two", links: [] }],
    ]));
    const result = await runCrawl(options({ crawlDepth: 1 }), dependencies);
    assert.deepEqual(dependencies.requested, ["https://example.com/", "https://example.com/one"]);
    assert.deepEqual(result.pages.map((page) => page.depth), [0, 1]);
  });

  it("blocks robots-disallowed pages and fails closed if robots cannot be read", async () => {
    const documents = new Map([
      ["/", { title: "Home", links: ["/private"] }],
      ["/private", { title: "Private", links: [] }],
    ]);
    const blockedDependencies = engineDependencies(documents, {
      getRobotsPolicy: async () => (url) => url.pathname !== "/private",
    });
    const blockedResult = await runCrawl(options(), blockedDependencies);
    assert.deepEqual(blockedDependencies.requested, ["https://example.com/"]);
    assert.equal(blockedResult.pages[1].status, "blocked");

    const inaccessibleDependencies = engineDependencies(documents, {
      getRobotsPolicy: async () => { throw new Error("unavailable"); },
    });
    const inaccessibleResult = await runCrawl(options(), inaccessibleDependencies);
    assert.equal(inaccessibleResult.pages[0].status, "blocked");
    assert.equal(inaccessibleDependencies.requested.length, 0);
  });

  it("records timeouts, failed pages, and HTTP errors without exposing raw errors", async () => {
    const dependencies = engineDependencies(new Map([
      ["/", { title: "Home", links: ["/slow", "/missing", "/gone"] }],
    ]), {
      fetchDocument: async (url) => {
        if (url.pathname === "/slow") throw new SafeHttpError("timeout");
        if (url.pathname === "/missing") throw new SafeHttpError("network-error");
        if (url.pathname === "/") return makeDocument(url, "Home", ["/slow", "/missing", "/gone"]);
        return makeDocument(url, "", [], 404);
      },
    });
    const result = await runCrawl(options(), dependencies);
    assert.deepEqual(result.pages.slice(1).map((page) => page.status), ["failed", "failed", "failed"]);
    assert.equal(result.pages[1].message, "The request timed out.");
    assert.equal(result.pages[3].httpStatus, 404);
  });

  it("stops scheduling pages after the crawl deadline", async () => {
    let clock = 0;
    const dependencies = engineDependencies(new Map([
      ["/", { title: "Home", links: ["/one"] }],
      ["/one", { title: "One", links: [] }],
    ]), {
      now: () => clock,
      fetchDocument: async (url) => {
        clock += 60_001;
        return makeDocument(url, "Home", ["/one"]);
      },
    });
    const result = await runCrawl(options(), dependencies);
    assert.equal(result.pages.length, 1);
    assert.equal(result.summary.truncated, true);
  });
});
