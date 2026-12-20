import {
  MAX_CRAWL_DURATION_MS,
  MAX_NAVIGATION_TIME_MS,
  validateCrawlLimits,
  validateUrlPatterns,
} from "./crawl-limits";
import type {
  CrawlDocument,
  CrawlOptions,
  CrawlPageResult,
  CrawlResult,
  ParsedDocument,
} from "./crawl-types";
import { CRAWLER_USER_AGENT, type RobotsPolicy } from "./robots";
import { SafeHttpError } from "./safe-http";
import { isSameCrawlHost, normalizeCrawlUrl, parsePublicHttpUrl } from "./url-validator";

type CrawlQueueItem = {
  url: URL;
  depth: number;
};

export type CrawlEngineDependencies = {
  getRobotsPolicy: (startUrl: URL) => Promise<RobotsPolicy>;
  fetchDocument: (
    url: URL,
    startUrl: URL,
    robotsPolicy: RobotsPolicy,
    timeoutMs: number,
  ) => Promise<CrawlDocument>;
  parseDocument: (body: Buffer, url: URL) => Promise<ParsedDocument>;
  now?: () => number;
};

function pathPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function matchesPatterns(url: URL, patterns: RegExp[]): boolean {
  const path = `${url.pathname}${url.search}`;
  return patterns.some((pattern) => pattern.test(path));
}

function safeFailureMessage(error: unknown): string {
  if (!(error instanceof SafeHttpError)) return "The page could not be processed.";
  switch (error.code) {
    case "timeout":
      return "The request timed out.";
    case "response-too-large":
      return "The response exceeded the size limit.";
    case "unsupported-content-encoding":
      return "The response used an unsupported content encoding.";
    case "redirect-limit":
      return "The page exceeded the redirect limit.";
    case "destination-not-allowed":
      return "The destination was blocked by the crawl policy.";
    case "robots-disallowed":
      return "The destination is disallowed by robots.txt.";
    case "network-error":
      return "The page could not be reached.";
  }
}

function resultFromFailure(url: URL, depth: number, error: unknown): CrawlPageResult {
  const blocked = error instanceof SafeHttpError &&
    (error.code === "destination-not-allowed" || error.code === "robots-disallowed");
  return {
    url: url.href,
    title: null,
    httpStatus: null,
    depth,
    status: blocked ? "blocked" : "failed",
    message: safeFailureMessage(error),
  };
}

function isHtml(contentType: string): boolean {
  const normalized = contentType.toLowerCase();
  return normalized.includes("text/html") || normalized.includes("application/xhtml+xml");
}

export async function runCrawl(
  options: CrawlOptions,
  dependencies: CrawlEngineDependencies,
): Promise<CrawlResult> {
  const limits = validateCrawlLimits(options.maxPages, options.crawlDepth);
  const includePatterns = validateUrlPatterns(options.includePatterns, "Include URL patterns").map(pathPattern);
  const excludePatterns = validateUrlPatterns(options.excludePatterns, "Exclude URL patterns").map(pathPattern);
  const startUrl = parsePublicHttpUrl(options.url);
  const now = dependencies.now ?? Date.now;
  const startedAt = now();
  let robotsPolicy: RobotsPolicy;

  try {
    robotsPolicy = await dependencies.getRobotsPolicy(startUrl);
  } catch {
    robotsPolicy = () => false;
  }

  const pages: CrawlPageResult[] = [];
  const queue: CrawlQueueItem[] = [{ url: startUrl, depth: 0 }];
  const queued = new Set([startUrl.href]);
  const completed = new Set<string>();
  let ignoredLinks = 0;
  let truncated = false;

  while (queue.length && pages.length < limits.maxPages) {
    const remainingMs = MAX_CRAWL_DURATION_MS - (now() - startedAt);
    if (remainingMs <= 0) {
      truncated = true;
      break;
    }

    const current = queue.shift();
    if (!current || completed.has(current.url.href)) continue;

    if (!robotsPolicy(current.url)) {
      pages.push({
        url: current.url.href,
        title: null,
        httpStatus: null,
        depth: current.depth,
        status: "blocked",
        message: "Disallowed by robots.txt.",
      });
      completed.add(current.url.href);
      continue;
    }

    let document: CrawlDocument;
    try {
      document = await dependencies.fetchDocument(
        current.url,
        startUrl,
        robotsPolicy,
        Math.min(MAX_NAVIGATION_TIME_MS, remainingMs),
      );
    } catch (error) {
      pages.push(resultFromFailure(current.url, current.depth, error));
      completed.add(current.url.href);
      continue;
    }

    completed.add(current.url.href);
    completed.add(document.url.href);
    if (!robotsPolicy(document.url)) {
      pages.push({
        url: document.url.href,
        title: null,
        httpStatus: document.status,
        depth: current.depth,
        status: "blocked",
        message: "Redirect destination is disallowed by robots.txt.",
      });
      continue;
    }

    if (document.status < 200 || document.status >= 300) {
      pages.push({
        url: document.url.href,
        title: null,
        httpStatus: document.status,
        depth: current.depth,
        status: "failed",
        message: `The page returned HTTP ${document.status}.`,
      });
      continue;
    }

    if (!isHtml(document.contentType)) {
      pages.push({
        url: document.url.href,
        title: null,
        httpStatus: document.status,
        depth: current.depth,
        status: "skipped",
        message: "The response was not an HTML page.",
      });
      continue;
    }

    let parsed: ParsedDocument;
    try {
      parsed = await dependencies.parseDocument(document.body, document.url);
    } catch {
      pages.push({
        url: document.url.href,
        title: null,
        httpStatus: document.status,
        depth: current.depth,
        status: "failed",
        message: "The page content could not be parsed.",
      });
      continue;
    }

    pages.push({
      url: document.url.href,
      title: parsed.title,
      httpStatus: document.status,
      depth: current.depth,
      status: "success",
    });

    if (current.depth >= limits.crawlDepth) continue;

    for (const link of parsed.links) {
      const candidate = normalizeCrawlUrl(link, document.url);
      if (!candidate || !isSameCrawlHost(candidate, startUrl) || !isSameCrawlHost(candidate, document.url)) {
        ignoredLinks += 1;
        continue;
      }
      if (excludePatterns.length && matchesPatterns(candidate, excludePatterns)) {
        ignoredLinks += 1;
        continue;
      }
      if (includePatterns.length && !matchesPatterns(candidate, includePatterns)) {
        ignoredLinks += 1;
        continue;
      }
      if (queued.has(candidate.href) || completed.has(candidate.href)) continue;
      if (queue.length + pages.length >= limits.maxPages) {
        truncated = true;
        break;
      }
      queued.add(candidate.href);
      queue.push({ url: candidate, depth: current.depth + 1 });
    }
  }

  if (queue.length) truncated = true;
  const count = (status: CrawlPageResult["status"]) => pages.filter((page) => page.status === status).length;
  return {
    startUrl: startUrl.href,
    crawlerUserAgent: CRAWLER_USER_AGENT,
    pages,
    summary: {
      succeeded: count("success"),
      failed: count("failed"),
      blocked: count("blocked"),
      skipped: count("skipped"),
      ignoredLinks,
      truncated,
      durationMs: Math.max(0, now() - startedAt),
    },
  };
}
