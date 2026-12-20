import axe from "axe-core";
import { chromium, type Browser, type BrowserContext } from "playwright";
import type { AxeImpact, RawAxeResults } from "../../../types/accessibility";
import { MAX_PAGE_RESPONSE_BYTES } from "../crawler/crawl-limits";
import {
  MAX_ACCESSIBILITY_PAGE_TIME_MS,
  MAX_NODE_HTML_LENGTH,
  MAX_NODES_PER_RULE,
  MAX_RULE_RESULTS_PER_PAGE,
  MAX_SELECTORS_PER_NODE,
  MAX_SELECTOR_LENGTH,
} from "./analysis-limits";
import { AccessibilityAnalysisError } from "./analysis-runner";

type BrowserAxeNode = {
  target: unknown;
  html: string;
  failureSummary?: string;
};

type BrowserAxeRule = {
  id: string;
  description: string;
  help: string;
  helpUrl: string;
  impact: AxeImpact;
  tags: string[];
  nodes: BrowserAxeNode[];
};

type BrowserAxeResults = {
  violations: BrowserAxeRule[];
  incomplete: BrowserAxeRule[];
  passes: BrowserAxeRule[];
};

export type BrowserAccessibilityAnalyzer = {
  analyze(html: Buffer, pageUrl: string, timeoutMs?: number): Promise<RawAxeResults>;
  close(): Promise<void>;
};

async function createContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({
    javaScriptEnabled: true,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  try {
    await context.setOffline(true);
    await context.route("**/*", (route) => route.abort());
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function createBrowserAccessibilityAnalyzer(
  browser?: Browser,
): Promise<BrowserAccessibilityAnalyzer> {
  const ownsBrowser = !browser;
  const activeBrowser = browser ?? await chromium.launch({
    headless: true,
    timeout: MAX_ACCESSIBILITY_PAGE_TIME_MS,
  });

  return {
    async analyze(html, _pageUrl, requestedTimeout = MAX_ACCESSIBILITY_PAGE_TIME_MS) {
      if (!html.length) throw new AccessibilityAnalysisError("missing-html");
      if (html.length > MAX_PAGE_RESPONSE_BYTES) {
        throw new AccessibilityAnalysisError("response-too-large");
      }

      const timeoutMs = Math.max(1, Math.min(requestedTimeout, MAX_ACCESSIBILITY_PAGE_TIME_MS));
      let context: BrowserContext | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let timedOut = false;
      const operation = (async () => {
        context = await createContext(activeBrowser);
        if (timedOut) {
          await context.close();
          throw new AccessibilityAnalysisError("timeout");
        }
        const page = await context.newPage();
        await page.setContent("<!doctype html><html><head></head><body></body></html>", {
          waitUntil: "domcontentloaded",
          timeout: timeoutMs,
        });
        await page.addScriptTag({ content: axe.source });

        return page.evaluate(async ({ source, maxNodes, maxHtmlLength, maxSelectors, maxSelectorLength, maxRules }) => {
          const parsed = new DOMParser().parseFromString(source, "text/html");
          parsed.querySelectorAll("script, iframe, frame, object, embed, base, link[rel~='stylesheet'], meta[http-equiv]")
            .forEach((element) => element.remove());
          parsed.querySelectorAll("*").forEach((element) => {
            for (const attribute of Array.from(element.attributes)) {
              if (/^on/i.test(attribute.name) || attribute.name === "srcdoc" || attribute.name === "formaction") {
                element.removeAttribute(attribute.name);
              }
            }
          });
          document.documentElement.replaceWith(parsed.documentElement.cloneNode(true));

          type AxeApi = {
            run: (
              context: Document,
              options: { resultTypes: string[]; iframes: boolean },
            ) => Promise<BrowserAxeResults>;
          };
          const axeApi = (window as Window & { axe?: AxeApi }).axe;
          if (!axeApi) throw new Error("The accessibility engine was not initialized.");

          const results = await axeApi.run(document, {
            resultTypes: ["violations", "incomplete", "passes"],
            iframes: false,
          });
          const group = (rules: BrowserAxeRule[]) => ({
            count: rules.length,
            affectedElementCount: rules.reduce((count, rule) => count + rule.nodes.length, 0),
            rules: rules.slice(0, maxRules).map((rule) => ({
              id: rule.id,
              description: rule.description,
              help: rule.help,
              helpUrl: rule.helpUrl,
              impact: rule.impact ?? null,
              tags: rule.tags,
              affectedElementCount: rule.nodes.length,
              nodes: rule.nodes.slice(0, maxNodes).map((node) => ({
                selectors: Array.isArray(node.target)
                  ? node.target.flatMap((selector) => Array.isArray(selector) ? selector : [selector])
                    .filter((selector): selector is string => typeof selector === "string")
                    .slice(0, maxSelectors)
                    .map((selector) => selector.slice(0, maxSelectorLength))
                  : [],
                html: node.html.slice(0, maxHtmlLength),
                failureSummary: node.failureSummary?.slice(0, maxHtmlLength) ?? null,
              })),
              nodesTruncated: rule.nodes.length > maxNodes,
            })),
            truncated: rules.length > maxRules,
          });
          const violations = group(results.violations);
          const incomplete = group(results.incomplete);
          const passes = group(results.passes);
          const severityCounts = { Critical: 0, Serious: 0, Moderate: 0, Minor: 0 };
          for (const rule of results.violations) {
            switch (rule.impact) {
              case "critical":
                severityCounts.Critical += 1;
                break;
              case "serious":
                severityCounts.Serious += 1;
                break;
              case "minor":
                severityCounts.Minor += 1;
                break;
              case "moderate":
              case null:
              case undefined:
                severityCounts.Moderate += 1;
                break;
            }
          }
          return {
            violations: { ...violations, severityCounts },
            incomplete,
            passes,
          };
        }, {
          source: html.toString("utf8"),
          maxNodes: MAX_NODES_PER_RULE,
          maxHtmlLength: MAX_NODE_HTML_LENGTH,
          maxSelectors: MAX_SELECTORS_PER_NODE,
          maxSelectorLength: MAX_SELECTOR_LENGTH,
          maxRules: MAX_RULE_RESULTS_PER_PAGE,
        });
      })();

      try {
        return await Promise.race([
          operation,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              timedOut = true;
              reject(new AccessibilityAnalysisError("timeout"));
            }, timeoutMs);
          }),
        ]);
      } catch (error) {
        if (error instanceof AccessibilityAnalysisError) throw error;
        throw new AccessibilityAnalysisError("analysis-failed");
      } finally {
        if (timer) clearTimeout(timer);
        await context?.close();
      }
    },
    async close() {
      if (ownsBrowser) await activeBrowser.close();
    },
  };
}
