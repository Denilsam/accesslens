import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CrawlPageResult } from "../src/lib/server/crawler/crawl-types";
import {
  analyzeCrawledPages,
  AccessibilityAnalysisError,
  type AnalyzeHtml,
} from "../src/lib/server/accessibility/analysis-runner";
import { createBrowserAccessibilityAnalyzer } from "../src/lib/server/accessibility/axe-analyzer";
import { classifySeverity, normalizeAxeResults } from "../src/lib/server/accessibility/result-normalizer";
import { getElementEvidence, getFindingGuidance } from "../src/lib/accessibility/finding-guidance";
import type { RawAxeResults, RawAxeRule } from "../src/types/accessibility";

function rule(id: string, impact: RawAxeRule["impact"], affectedElementCount = 1): RawAxeRule {
  return {
    id,
    description: `${id} description`,
    help: `${id} help`,
    helpUrl: `https://dequeuniversity.com/rules/axe/${id}`,
    impact,
    tags: ["wcag2a", "best-practice"],
    affectedElementCount,
    nodes: [{
      selectors: [`#${id}`],
      html: `<div id="${id}"></div>`,
      failureSummary: `${id} failed`,
    }],
    nodesTruncated: false,
  };
}

function axeResults(overrides: Partial<RawAxeResults> = {}): RawAxeResults {
  return {
    violations: {
      count: 0,
      affectedElementCount: 0,
      rules: [],
      truncated: false,
      severityCounts: { Critical: 0, Serious: 0, Moderate: 0, Minor: 0 },
    },
    incomplete: { count: 0, affectedElementCount: 0, rules: [], truncated: false },
    passes: { count: 0, affectedElementCount: 0, rules: [], truncated: false },
    ...overrides,
  };
}

function crawlPage(url: string, status: CrawlPageResult["status"] = "success"): CrawlPageResult {
  return {
    url,
    title: "Test page",
    httpStatus: 200,
    depth: 0,
    status,
  };
}

function rawViolationGroup(rules: RawAxeRule[]): RawAxeResults["violations"] {
  const severityCounts = { Critical: 0, Serious: 0, Moderate: 0, Minor: 0 };
  const severityByImpact = {
    critical: "Critical",
    serious: "Serious",
    moderate: "Moderate",
    minor: "Minor",
  } as const;
  for (const result of rules) severityCounts[result.impact ? severityByImpact[result.impact] : "Moderate"] += 1;
  return {
    count: rules.length,
    affectedElementCount: rules.reduce((sum, result) => sum + result.affectedElementCount, 0),
    rules,
    truncated: false,
    severityCounts,
  };
}

describe("axe result normalization", () => {
  it("maps axe impact values to the application's severity scale", () => {
    assert.equal(classifySeverity("critical"), "Critical");
    assert.equal(classifySeverity("serious"), "Serious");
    assert.equal(classifySeverity("moderate"), "Moderate");
    assert.equal(classifySeverity("minor"), "Minor");
    assert.equal(classifySeverity(null), "Moderate");
  });

  it("preserves violation metadata, WCAG tags, selectors, and affected HTML", () => {
    const result = rule("image-alt", "critical", 2);
    const page = normalizeAxeResults({
      ...axeResults(),
      violations: rawViolationGroup([result]),
    }, "https://example.com/", "Test page", "2026-12-20T00:00:00.000Z");

    assert.equal(page.violationCount, 1);
    assert.equal(page.severityCounts.Critical, 1);
    assert.equal(page.affectedElementCount, 2);
    assert.equal(page.violations[0].ruleId, "image-alt");
    assert.equal(page.violations[0].wcagTags[0], "wcag2a");
    assert.equal(page.violations[0].nodes[0].selectors[0], "#image-alt");
    assert.match(page.violations[0].nodes[0].html, /<div/);
    assert.equal(page.violations[0].recommendation, result.help);
  });

  it("keeps passed and incomplete checks separate from confirmed violations", () => {
    const results = axeResults({
      violations: rawViolationGroup([rule("button-name", "serious")]),
      incomplete: { count: 1, affectedElementCount: 1, rules: [rule("color-contrast", "moderate")], truncated: false },
      passes: { count: 1, affectedElementCount: 1, rules: [rule("html-has-lang", null)], truncated: false },
    });
    const page = normalizeAxeResults(results, "https://example.com/", null, "2026-12-20T00:00:00.000Z");

    assert.equal(page.violations.length, 1);
    assert.equal(page.incomplete[0].ruleId, "color-contrast");
    assert.equal(page.passes[0].ruleId, "html-has-lang");
    assert.equal(page.violationCount, 1);
    assert.equal(page.incompleteCount, 1);
    assert.equal(page.passCount, 1);
  });
});

describe("user-friendly finding guidance", () => {
  it("extracts element evidence and conditionally recommends the supported current-page state", () => {
    const element = getElementEvidence(
      '<a class="snavlink current" aria-selected="true" href="/topics">TOPICS</a>',
    );
    assert.equal(element.tagName, "a");
    assert.equal(element.visibleText, "TOPICS");
    assert.equal(element.availableName, "TOPICS");
    assert.deepEqual(element.attributes.map(({ name }) => name), ["class", "aria-selected", "href"]);
    assert.deepEqual(element.attributes.find(({ name }) => name === "aria-selected"), {
      name: "aria-selected",
      value: "true",
      hasValue: true,
    });

    const finding = normalizeAxeResults({
      ...axeResults(),
      violations: rawViolationGroup([{
        ...rule("aria-allowed-attr", "serious"),
        nodes: [{
          selectors: [".snavlink"],
          html: '<a class="snavlink current" aria-selected="true" href="/topics">TOPICS</a>',
          failureSummary: null,
        }],
      }]),
    }, "https://example.com/topics", "Topics", "2026-12-20T00:00:00.000Z").violations[0];
    const guidance = getFindingGuidance(finding);

    assert.match(guidance.title, /link/i);
    assert.match(guidance.recommendation, /If the link represents the current page/);
    assert.match(guidance.example ?? "", /aria-current="page"/);
  });

  it("does not suggest link-specific ARIA replacements for other element roles", () => {
    const finding = normalizeAxeResults({
      ...axeResults(),
      violations: rawViolationGroup([{
        ...rule("aria-allowed-attr", "serious"),
        nodes: [{
          selectors: [".choice"],
          html: '<button role="option" aria-selected="true">Choice</button>',
          failureSummary: null,
        }],
      }]),
    }, "https://example.com/", null, "2026-12-20T00:00:00.000Z").violations[0];
    const guidance = getFindingGuidance(finding);

    assert.equal(guidance.example, undefined);
    assert.match(guidance.recommendation, /Review the element's purpose/);

    const anchorWithoutHref = normalizeAxeResults({
      ...axeResults(),
      violations: rawViolationGroup([{
        ...rule("aria-allowed-attr", "serious"),
        nodes: [{
          selectors: ["a.choice"],
          html: '<a class="choice" aria-selected="true">Choice</a>',
          failureSummary: null,
        }],
      }]),
    }, "https://example.com/", null, "2026-12-20T00:00:00.000Z").violations[0];
    assert.equal(getFindingGuidance(anchorWithoutHref).example, undefined);
  });

  it("handles absent selectors and HTML without inventing element details", () => {
    const finding = normalizeAxeResults({
      ...axeResults(),
      violations: rawViolationGroup([{
        ...rule("unknown-rule", "moderate"),
        nodes: [{ selectors: [], html: "", failureSummary: null }],
      }]),
    }, "", null, "2026-12-20T00:00:00.000Z").violations[0];
    const evidence = getElementEvidence(finding.nodes[0].html);
    const guidance = getFindingGuidance(finding);

    assert.equal(evidence.tagName, null);
    assert.equal(evidence.availableName, null);
    assert.equal(finding.nodes[0].selectors.length, 0);
    assert.equal(guidance.example, undefined);
    assert.match(guidance.recommendation, /not be enough to choose a safe code change/i);
  });
});

describe("multi-page accessibility analysis", () => {
  it("aggregates multiple findings across pages and counts every severity", async () => {
    const pages = [crawlPage("https://example.com/"), crawlPage("https://example.com/about")];
    const html = new Map(pages.map((page) => [page.url, Buffer.from("<html></html>")]));
    const analyzer: AnalyzeHtml = async (_body, url) => {
      if (url.endsWith("/about")) {
        return {
          ...axeResults(),
          violations: rawViolationGroup([rule("button-name", "serious"), rule("image-alt", "critical", 3)]),
          passes: { count: 2, affectedElementCount: 2, rules: [rule("html-has-lang", null), rule("document-title", null)], truncated: false },
        };
      }
      return {
        ...axeResults(),
        violations: rawViolationGroup([rule("link-name", "moderate")]),
        incomplete: { count: 1, affectedElementCount: 1, rules: [rule("color-contrast", "moderate")], truncated: false },
      };
    };

    const result = await analyzeCrawledPages(pages, html, analyzer, {
      engineVersion: "4.x",
      now: () => Date.parse("2026-12-20T00:00:00.000Z"),
    });

    assert.equal(result.summary.pagesAnalyzed, 2);
    assert.equal(result.summary.pagesFailed, 0);
    assert.equal(result.summary.violationCount, 3);
    assert.deepEqual(result.summary.severityCounts, { Critical: 1, Serious: 1, Moderate: 1, Minor: 0 });
    assert.equal(result.summary.affectedElementCount, 5);
    assert.equal(result.summary.incompleteCount, 1);
    assert.equal(result.summary.passCount, 2);
    assert.equal(result.pages[0].violations[0].pageUrl, pages[0].url);
    assert.equal(result.pages[1].violations.length, 2);
  });

  it("handles empty crawls without fabricating results or calling the analyzer", async () => {
    let called = false;
    const analyzer: AnalyzeHtml = async () => {
      called = true;
      return axeResults();
    };
    const result = await analyzeCrawledPages([], new Map(), analyzer, { engineVersion: "4.x" });

    assert.equal(called, false);
    assert.equal(result.pages.length, 0);
    assert.equal(result.summary.pagesAnalyzed, 0);
    assert.equal(result.summary.violationCount, 0);
    assert.equal(result.summary.passCount, 0);
  });

  it("reports missing HTML and continues after an individual page-analysis timeout", async () => {
    const pages = [
      crawlPage("https://example.com/missing"),
      crawlPage("https://example.com/timeout"),
      crawlPage("https://example.com/ok"),
    ];
    const html = new Map([
      [pages[1].url, Buffer.from("<html></html>")],
      [pages[2].url, Buffer.from("<html></html>")],
    ]);
    const analyzer: AnalyzeHtml = async (_body, url) => {
      if (url.endsWith("/timeout")) throw new AccessibilityAnalysisError("timeout");
      return {
        ...axeResults(),
        passes: { count: 1, affectedElementCount: 1, rules: [rule("html-has-lang", null)], truncated: false },
      };
    };
    const result = await analyzeCrawledPages(pages, html, analyzer, { engineVersion: "4.x" });

    assert.equal(result.summary.pagesAnalyzed, 1);
    assert.equal(result.summary.pagesFailed, 2);
    assert.match(result.pages[0].message ?? "", /No HTML/);
    assert.match(result.pages[1].message ?? "", /timed out/);
    assert.equal(result.pages[2].status, "analyzed");
    assert.equal(result.summary.passCount, 1);
  });

  it("records malformed-but-recoverable HTML and isolates unexpected page failures", async () => {
    const pages = [crawlPage("https://example.com/broken"), crawlPage("https://example.com/good")];
    const html = new Map(pages.map((page) => [page.url, Buffer.from("<html><body><h1>")]));
    const analyzer: AnalyzeHtml = async (_body, url) => {
      if (url.endsWith("/broken")) throw new Error("parser failure");
      return axeResults();
    };
    const result = await analyzeCrawledPages(pages, html, analyzer, { engineVersion: "4.x" });

    assert.equal(result.pages[0].status, "failed");
    assert.equal(result.pages[0].message, "This page could not be analyzed.");
    assert.equal(result.pages[1].status, "analyzed");
  });
});

describe("offline axe-core browser analysis", () => {
  it("finds violations in sanitized static HTML without running page scripts", { timeout: 20_000 }, async () => {
    const analyzer = await createBrowserAccessibilityAnalyzer();
    try {
      const results = await analyzer.analyze(Buffer.from(`<!doctype html>
        <html lang="en"><head><title>Fixture</title></head><body>
          <script>document.body.innerHTML = "site script ran";</script>
          <main><h1>Fixture</h1><img src="https://invalid.example/pixel"></main>
        </body></html>`), "https://example.com/", 8_000);

      assert.ok(results.violations.rules.some((result) => result.id === "image-alt"));
      assert.ok(results.passes.count > 0);
      assert.equal(results.violations.rules.find((result) => result.id === "image-alt")?.nodes[0].html.includes("img"), true);
    } finally {
      await analyzer.close();
    }
  });

  it("returns an explicit failure for missing HTML", { timeout: 20_000 }, async () => {
    const analyzer = await createBrowserAccessibilityAnalyzer();
    try {
      await assert.rejects(
        analyzer.analyze(Buffer.alloc(0), "https://example.com/", 1_000),
        (error: unknown) => error instanceof AccessibilityAnalysisError && error.code === "missing-html",
      );
    } finally {
      await analyzer.close();
    }
  });
});
