import type { CrawlPageResult } from "../crawler/crawl-types";
import { MAX_PAGE_RESPONSE_BYTES } from "../crawler/crawl-limits";
import type {
  AccessibilityAnalysis,
  AccessibilityPageAnalysis,
  RawAxeResults,
} from "../../../types/accessibility";
import type { IssueSeverity } from "../../../types/dashboard";
import {
  MAX_ACCESSIBILITY_PAGE_TIME_MS,
  MAX_ACCESSIBILITY_SCAN_TIME_MS,
  MAX_FINDINGS_PER_SCAN,
  MAX_INCOMPLETE_PER_SCAN,
  MAX_PASSES_PER_SCAN,
} from "./analysis-limits";
import { normalizeAxeResults } from "./result-normalizer";

export type AnalysisErrorCode = "timeout" | "missing-html" | "response-too-large" | "analysis-failed";

export class AccessibilityAnalysisError extends Error {
  constructor(readonly code: AnalysisErrorCode) {
    super(code);
    this.name = "AccessibilityAnalysisError";
  }
}

export type AnalyzeHtml = (html: Buffer, pageUrl: string, timeoutMs: number) => Promise<RawAxeResults>;

const emptySeverityCounts = (): Record<IssueSeverity, number> => ({
  Critical: 0,
  Serious: 0,
  Moderate: 0,
  Minor: 0,
});

function failedPage(page: CrawlPageResult, analyzedAt: string, message: string): AccessibilityPageAnalysis {
  return {
    pageUrl: page.url,
    title: page.title,
    status: "failed",
    analyzedAt,
    message,
    violations: [],
    incomplete: [],
    passes: [],
    violationCount: 0,
    severityCounts: emptySeverityCounts(),
    incompleteCount: 0,
    passCount: 0,
    affectedElementCount: 0,
    truncated: false,
  };
}

function capPageResults(
  page: AccessibilityPageAnalysis,
  remaining: { findings: number; incomplete: number; passes: number },
): AccessibilityPageAnalysis {
  const violations = page.violations.slice(0, remaining.findings);
  const incomplete = page.incomplete.slice(0, remaining.incomplete);
  const passes = page.passes.slice(0, remaining.passes);
  remaining.findings -= violations.length;
  remaining.incomplete -= incomplete.length;
  remaining.passes -= passes.length;
  return {
    ...page,
    violations,
    incomplete,
    passes,
    truncated: page.truncated ||
      violations.length < page.violations.length ||
      incomplete.length < page.incomplete.length ||
      passes.length < page.passes.length,
  };
}

export async function analyzeCrawledPages(
  crawlPages: CrawlPageResult[],
  htmlByUrl: ReadonlyMap<string, Buffer>,
  analyzeHtml: AnalyzeHtml,
  options: {
    engineVersion: string;
    now?: () => number;
  },
): Promise<AccessibilityAnalysis> {
  const now = options.now ?? Date.now;
  const startedAt = now();
  const analyzedAt = () => new Date(now()).toISOString();
  const remaining = {
    findings: MAX_FINDINGS_PER_SCAN,
    incomplete: MAX_INCOMPLETE_PER_SCAN,
    passes: MAX_PASSES_PER_SCAN,
  };
  const pages: AccessibilityPageAnalysis[] = [];
  let truncated = false;
  const successfulPages = crawlPages.filter((page) => page.status === "success");

  for (let index = 0; index < successfulPages.length; index += 1) {
    const crawlPage = successfulPages[index];
    const pageTimestamp = analyzedAt();
    const remainingMs = MAX_ACCESSIBILITY_SCAN_TIME_MS - (now() - startedAt);

    if (remainingMs <= 0) {
      truncated = true;
      pages.push(failedPage(crawlPage, pageTimestamp, "The accessibility analysis time limit was reached."));
      continue;
    }

    const html = htmlByUrl.get(crawlPage.url);
    if (!html?.length) {
      pages.push(failedPage(crawlPage, pageTimestamp, "No HTML content was available for analysis."));
      continue;
    }
    if (html.length > MAX_PAGE_RESPONSE_BYTES) {
      pages.push(failedPage(crawlPage, pageTimestamp, "The page exceeds the accessibility analysis size limit."));
      continue;
    }

    try {
      const results = await analyzeHtml(
        html,
        crawlPage.url,
        Math.min(MAX_ACCESSIBILITY_PAGE_TIME_MS, remainingMs),
      );
      const pageAnalysis = normalizeAxeResults(results, crawlPage.url, crawlPage.title, analyzedAt());
      pages.push(capPageResults(pageAnalysis, remaining));
    } catch (error) {
      let message = "This page could not be analyzed.";
      if (error instanceof AccessibilityAnalysisError) {
        if (error.code === "timeout") message = "Accessibility analysis timed out for this page.";
        if (error.code === "missing-html") message = "No HTML content was available for analysis.";
        if (error.code === "response-too-large") message = "The page exceeds the accessibility analysis size limit.";
      }
      pages.push(failedPage(crawlPage, pageTimestamp, message));
    }
  }

  const severityCounts = emptySeverityCounts();
  let violationCount = 0;
  let affectedElementCount = 0;
  let incompleteCount = 0;
  let passCount = 0;
  for (const page of pages) {
    violationCount += page.violationCount;
    affectedElementCount += page.affectedElementCount;
    incompleteCount += page.incompleteCount;
    passCount += page.passCount;
    for (const severity of Object.keys(severityCounts) as IssueSeverity[]) {
      severityCounts[severity] += page.severityCounts[severity];
    }
    truncated ||= page.truncated;
  }

  return {
    engine: "axe-core",
    engineVersion: options.engineVersion,
    analyzedAt: analyzedAt(),
    pages,
    summary: {
      pagesAnalyzed: pages.filter((page) => page.status === "analyzed").length,
      pagesFailed: pages.filter((page) => page.status === "failed").length,
      violationCount,
      severityCounts,
      affectedElementCount,
      incompleteCount,
      passCount,
      truncated,
      durationMs: Math.max(0, now() - startedAt),
    },
  };
}
