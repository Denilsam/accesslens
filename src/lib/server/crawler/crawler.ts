import "server-only";

import axe from "axe-core";
import { chromium, type Browser } from "playwright";
import { MAX_ACCESSIBILITY_PAGE_TIME_MS } from "../accessibility/analysis-limits";
import { analyzeCrawledPages } from "../accessibility/analysis-runner";
import {
  createBrowserAccessibilityAnalyzer,
  type BrowserAccessibilityAnalyzer,
} from "../accessibility/axe-analyzer";
import { createBrowserDocumentParser, type BrowserDocumentParser } from "./document-parser";
import { MAX_PAGE_RESPONSE_BYTES, validateCrawlLimits, validateUrlPatterns } from "./crawl-limits";
import type { CrawlOptions } from "./crawl-types";
import { runCrawl } from "./crawler-engine";
import { fetchRobotsPolicy } from "./robots";
import { fetchPublicResource } from "./safe-http";
import { parsePublicHttpUrl, resolvePublicDestination } from "./url-validator";
import type { AccessibilityScanResult } from "@/types/accessibility";

export class CrawlStartError extends Error {
  constructor() {
    super("The starting website must be a public HTTP or HTTPS destination.");
    this.name = "CrawlStartError";
  }
}

export async function crawlWebsite(options: CrawlOptions): Promise<AccessibilityScanResult> {
  validateCrawlLimits(options.maxPages, options.crawlDepth);
  validateUrlPatterns(options.includePatterns, "Include URL patterns");
  validateUrlPatterns(options.excludePatterns, "Exclude URL patterns");

  let startUrl: URL;
  try {
    startUrl = parsePublicHttpUrl(options.url);
    await resolvePublicDestination(startUrl);
  } catch {
    throw new CrawlStartError();
  }

  const htmlByUrl = new Map<string, Buffer>();
  let browser: Browser | undefined;
  let browserPromise: Promise<Browser> | undefined;
  let parser: BrowserDocumentParser | undefined;
  let parserPromise: Promise<BrowserDocumentParser> | undefined;
  let analyzer: BrowserAccessibilityAnalyzer | undefined;
  let analyzerPromise: Promise<BrowserAccessibilityAnalyzer> | undefined;

  function getBrowser(): Promise<Browser> {
    browserPromise ??= chromium.launch({
      headless: true,
      timeout: MAX_ACCESSIBILITY_PAGE_TIME_MS,
    }).then((launched) => {
      browser = launched;
      return launched;
    });
    return browserPromise;
  }

  function getParser(): Promise<BrowserDocumentParser> {
    parserPromise ??= getBrowser().then((sharedBrowser) => createBrowserDocumentParser(sharedBrowser));
    return parserPromise.then((value) => {
      parser = value;
      return value;
    });
  }

  function getAnalyzer(): Promise<BrowserAccessibilityAnalyzer> {
    analyzerPromise ??= getBrowser().then((sharedBrowser) => createBrowserAccessibilityAnalyzer(sharedBrowser));
    return analyzerPromise.then((value) => {
      analyzer = value;
      return value;
    });
  }

  try {
    const crawlResult = await runCrawl({ ...options, url: startUrl.href }, {
      getRobotsPolicy: fetchRobotsPolicy,
      fetchDocument: async (url, siteUrl, robotsPolicy, timeoutMs) => {
        const response = await fetchPublicResource(
          url,
          siteUrl,
          MAX_PAGE_RESPONSE_BYTES,
          undefined,
          (destination) => robotsPolicy(destination),
          timeoutMs,
        );
        const contentType = response.headers["content-type"];
        if (
          response.status >= 200 &&
          response.status < 300 &&
          typeof contentType === "string" &&
          (contentType.toLowerCase().includes("text/html") ||
            contentType.toLowerCase().includes("application/xhtml+xml"))
        ) {
          htmlByUrl.set(response.url.href, response.body);
        }
        return {
          url: response.url,
          status: response.status,
          contentType: typeof contentType === "string" ? contentType : "",
          body: response.body,
        };
      },
      parseDocument: async (body, url) => {
        return (await getParser()).parse(body, url);
      },
    });

    const accessibility = await analyzeCrawledPages(
      crawlResult.pages,
      htmlByUrl,
      async (html, pageUrl, timeoutMs) => (await getAnalyzer()).analyze(html, pageUrl, timeoutMs),
      { engineVersion: axe.version },
    );
    return { ...crawlResult, accessibility };
  } finally {
    try {
      await parser?.close();
    } finally {
      try {
        await analyzer?.close();
      } finally {
        await browser?.close();
      }
    }
  }
}
