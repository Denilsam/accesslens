"use client";

import { AlertCircle, ArrowLeft, ArrowRight, Globe2, Info, LoaderCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { PageHeading } from "@/components/ui/page-heading";
import { parseSavedScanDefaults, preferencesStorageKey } from "@/lib/preferences";
import { MAX_CRAWL_DEPTH, MAX_CRAWL_PAGES } from "@/lib/server/crawler/crawl-limits";
import type {
  AccessibilityFinding,
  AccessibilityNode,
  AccessibilityPageAnalysis,
  AccessibilityRuleCheck,
  AccessibilityScanResult,
} from "@/types/accessibility";
import type { CrawlPageResult } from "@/lib/server/crawler/crawl-types";
import type { IssueSeverity } from "@/types/dashboard";

type ScanFormValues = {
  url: string;
  maxPages: string;
  crawlDepth: string;
  includePatterns: string;
  excludePatterns: string;
};

type FormErrors = Partial<Record<"url" | "maxPages" | "crawlDepth" | "authorizationConfirmed", string>>;

const initialValues: ScanFormValues = {
  url: "",
  maxPages: String(MAX_CRAWL_PAGES),
  crawlDepth: "3",
  includePatterns: "",
  excludePatterns: "",
};

const severityOrder: IssueSeverity[] = ["Critical", "Serious", "Moderate", "Minor"];

function FieldLabel({ htmlFor, children, hint }: { htmlFor: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="text-xs font-semibold">{children}</label>
      {hint ? <span className="text-[10px] text-muted">{hint}</span> : null}
    </div>
  );
}

function isCrawlPageResult(value: unknown): value is CrawlPageResult {
  if (typeof value !== "object" || value === null || !("url" in value) || !("title" in value) ||
      !("httpStatus" in value) || !("depth" in value) || !("status" in value)) return false;
  return typeof value.url === "string" &&
    (typeof value.title === "string" || value.title === null) &&
    (typeof value.httpStatus === "number" || value.httpStatus === null) &&
    typeof value.depth === "number" &&
    (value.status === "success" || value.status === "failed" || value.status === "blocked" || value.status === "skipped") &&
    (!("message" in value) || typeof value.message === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasSeverityCounts(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return ["Critical", "Serious", "Moderate", "Minor"].every((key) => typeof value[key] === "number");
}

function isAccessibilityNode(value: unknown): value is AccessibilityNode {
  return isRecord(value) &&
    Array.isArray(value.selectors) && value.selectors.every((selector) => typeof selector === "string") &&
    typeof value.html === "string" &&
    (typeof value.failureSummary === "string" || value.failureSummary === null);
}

function isRuleCheck(value: unknown): value is AccessibilityRuleCheck {
  return isRecord(value) &&
    typeof value.ruleId === "string" &&
    typeof value.description === "string" &&
    typeof value.help === "string" &&
    typeof value.helpUrl === "string" &&
    Array.isArray(value.tags) && value.tags.every((tag) => typeof tag === "string") &&
    Array.isArray(value.wcagTags) && value.wcagTags.every((tag) => typeof tag === "string") &&
    typeof value.affectedElementCount === "number" &&
    Array.isArray(value.nodes) && value.nodes.every(isAccessibilityNode) &&
    typeof value.nodesTruncated === "boolean";
}

function isFinding(value: unknown): value is AccessibilityFinding {
  return isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.pageUrl === "string" &&
    (value.severity === "Critical" || value.severity === "Serious" ||
      value.severity === "Moderate" || value.severity === "Minor") &&
    typeof value.analyzedAt === "string" &&
    typeof value.recommendation === "string" &&
    isRuleCheck(value);
}

function isAccessibilityPage(value: unknown): value is AccessibilityPageAnalysis {
  if (!isRecord(value)) return false;
  return typeof value.pageUrl === "string" &&
    (typeof value.title === "string" || value.title === null) &&
    (value.status === "analyzed" || value.status === "failed") &&
    typeof value.analyzedAt === "string" &&
    (value.message === undefined || typeof value.message === "string") &&
    Array.isArray(value.violations) && value.violations.every(isFinding) &&
    Array.isArray(value.incomplete) && value.incomplete.every(isRuleCheck) &&
    Array.isArray(value.passes) && value.passes.every(isRuleCheck) &&
    typeof value.violationCount === "number" &&
    hasSeverityCounts(value.severityCounts) &&
    typeof value.incompleteCount === "number" &&
    typeof value.passCount === "number" &&
    typeof value.affectedElementCount === "number" &&
    typeof value.truncated === "boolean";
}

function isAccessibilityAnalysis(value: unknown): value is AccessibilityScanResult["accessibility"] {
  if (!isRecord(value) || !isRecord(value.summary)) return false;
  const summary = value.summary;
  return value.engine === "axe-core" &&
    typeof value.engineVersion === "string" &&
    typeof value.analyzedAt === "string" &&
    Array.isArray(value.pages) && value.pages.every(isAccessibilityPage) &&
    typeof summary.pagesAnalyzed === "number" &&
    typeof summary.pagesFailed === "number" &&
    typeof summary.violationCount === "number" &&
    hasSeverityCounts(summary.severityCounts) &&
    typeof summary.affectedElementCount === "number" &&
    typeof summary.incompleteCount === "number" &&
    typeof summary.passCount === "number" &&
    typeof summary.truncated === "boolean" &&
    typeof summary.durationMs === "number";
}

function isCrawlResult(value: unknown): value is AccessibilityScanResult {
  if (typeof value !== "object" || value === null || !("startUrl" in value) ||
      !("crawlerUserAgent" in value) || !("pages" in value) || !("summary" in value) ||
      !("accessibility" in value)) return false;
  if (typeof value.startUrl !== "string" || typeof value.crawlerUserAgent !== "string" ||
      !Array.isArray(value.pages) || !value.pages.every(isCrawlPageResult) ||
      typeof value.summary !== "object" || value.summary === null) return false;
  const summary = value.summary;
  return "succeeded" in summary && typeof summary.succeeded === "number" &&
    "failed" in summary && typeof summary.failed === "number" &&
    "blocked" in summary && typeof summary.blocked === "number" &&
    "skipped" in summary && typeof summary.skipped === "number" &&
    "ignoredLinks" in summary && typeof summary.ignoredLinks === "number" &&
    "truncated" in summary && typeof summary.truncated === "boolean" &&
    "durationMs" in summary && typeof summary.durationMs === "number" &&
    isAccessibilityAnalysis(value.accessibility);
}

function getCrawlResponse(payload: unknown): AccessibilityScanResult | null {
  if (typeof payload !== "object" || payload === null || !("result" in payload)) return null;
  return isCrawlResult(payload.result) ? payload.result : null;
}

function getPersistentScanId(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || !("scanId" in payload)) return null;
  return typeof payload.scanId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.scanId)
    ? payload.scanId
    : null;
}

function getApiError(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || !("error" in payload)) return null;
  const error = payload.error;
  if (typeof error !== "object" || error === null || !("message" in error)) return null;
  return typeof error.message === "string" ? error.message : null;
}

export function NewScanForm() {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [defaultsNotice, setDefaultsNotice] = useState("");
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState("");
  const [crawlResult, setCrawlResult] = useState<AccessibilityScanResult | null>(null);
  const [savedScanId, setSavedScanId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(preferencesStorageKey);
      if (!saved) return;
      const defaults = parseSavedScanDefaults(saved);
      setValues((current) => ({
        ...current,
        maxPages: String(defaults.maxPages),
        crawlDepth: String(defaults.crawlDepth),
      }));
      setDefaultsNotice("Loaded from your saved browser preferences.");
    } catch {
      setDefaultsNotice("Saved defaults could not be loaded. Update them in Settings and try again.");
    }
  }, []);

  function update<K extends keyof ScanFormValues>(key: K, value: ScanFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setCrawlResult(null);
    setSavedScanId(null);
    setApiError("");
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    const nextErrors: FormErrors = {};
    let normalizedUrl = "";

    try {
      const parsedUrl = new URL(values.url);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        nextErrors.url = "Enter a website address that begins with http:// or https://.";
      } else {
        normalizedUrl = parsedUrl.href;
      }
    } catch {
      nextErrors.url = "Enter a valid website URL, such as https://example.com.";
    }

    const maxPages = Number(values.maxPages);
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_CRAWL_PAGES) {
      nextErrors.maxPages = `Enter a whole number between 1 and ${MAX_CRAWL_PAGES}.`;
    }

    const crawlDepth = Number(values.crawlDepth);
    if (!Number.isInteger(crawlDepth) || crawlDepth < 1 || crawlDepth > MAX_CRAWL_DEPTH) {
      nextErrors.crawlDepth = `Enter a whole number between 1 and ${MAX_CRAWL_DEPTH}.`;
    }
    if (!authorizationConfirmed) {
      nextErrors.authorizationConfirmed = "Confirm that you are authorized to crawl this website.";
    }

    setErrors(nextErrors);
    setApiError("");
    setCrawlResult(null);
    setSavedScanId(null);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/crawl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: normalizedUrl,
          maxPages,
          crawlDepth,
          authorizationConfirmed,
          includePatterns: values.includePatterns.split(/\r?\n/).map((pattern) => pattern.trim()).filter(Boolean),
          excludePatterns: values.excludePatterns.split(/\r?\n/).map((pattern) => pattern.trim()).filter(Boolean),
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        setApiError(getApiError(payload) ?? "The crawl could not be started.");
        return;
      }

      const result = getCrawlResponse(payload);
      if (!result) {
        setApiError("The server returned an unexpected crawl response.");
        return;
      }
      const scanId = getPersistentScanId(payload);
      if (!scanId) {
        setApiError("The scan completed, but the server did not confirm that its results were saved.");
        return;
      }
      setCrawlResult(result);
      setSavedScanId(scanId);
    } catch {
      setApiError("The crawl request could not be completed. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass = "h-10 w-full rounded-lg border border-border bg-app px-3 text-xs outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10";
  const errorClass = "mt-1.5 flex items-center gap-1.5 text-[11px] text-danger";
  const includeCount = values.includePatterns.trim().split(/\r?\n/).filter(Boolean).length;
  const excludeCount = values.excludePatterns.trim().split(/\r?\n/).filter(Boolean).length;

  return (
    <>
      <PageHeading title="Configure a scan" description="Set crawl limits and URL rules for an automated accessibility scan." />
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3.5">
        <Info size={16} className="mt-0.5 shrink-0 text-warning" />
        <p className="text-xs leading-5 text-muted"><span className="font-semibold text-app">Static HTML analysis.</span> AccessLens crawls authorized public pages and runs axe-core without executing website scripts. Automated results require manual review.</p>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(280px,0.8fr)]">
        <form onSubmit={handleSubmit} noValidate className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-6">
          <div className="mb-6 border-b border-border pb-4">
            <h2 className="text-sm font-semibold">Website details</h2>
            <p className="mt-1 text-xs text-muted">Set crawl limits and confirm that you are authorized to crawl this website.</p>
          </div>

          <div className="mb-6">
            <FieldLabel htmlFor="website-url" hint="Required">Website URL</FieldLabel>
            <div className="relative">
              <Globe2 size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                id="website-url"
                type="url"
                autoComplete="url"
                value={values.url}
                onChange={(event) => update("url", event.target.value)}
                placeholder="https://example.com"
                aria-invalid={Boolean(errors.url)}
                aria-describedby={errors.url ? "website-url-error" : "website-url-hint"}
                className={`${inputClass} pl-9 ${errors.url ? "border-red-500/70" : ""}`}
              />
            </div>
            {errors.url ? <p id="website-url-error" className={errorClass}><AlertCircle size={13} />{errors.url}</p> : <p id="website-url-hint" className="mt-1.5 text-[11px] text-muted">Use the full address of the website you want to configure.</p>}
          </div>

          <div className="mb-6 grid gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="max-pages" hint={`1–${MAX_CRAWL_PAGES}`}>Maximum pages</FieldLabel>
              <input
                id="max-pages"
                type="number"
                min="1"
                max={MAX_CRAWL_PAGES}
                step="1"
                value={values.maxPages}
                onChange={(event) => update("maxPages", event.target.value)}
                aria-invalid={Boolean(errors.maxPages)}
                aria-describedby={errors.maxPages ? "max-pages-error" : undefined}
                className={`${inputClass} ${errors.maxPages ? "border-red-500/70" : ""}`}
              />
              {defaultsNotice ? <p className="mt-1.5 text-[10px] text-muted">{defaultsNotice}</p> : null}
              {errors.maxPages ? <p id="max-pages-error" className={errorClass}><AlertCircle size={13} />{errors.maxPages}</p> : null}
            </div>
            <div>
              <FieldLabel htmlFor="crawl-depth" hint={`1–${MAX_CRAWL_DEPTH}`}>Crawl depth</FieldLabel>
              <input
                id="crawl-depth"
                type="number"
                min="1"
                max={MAX_CRAWL_DEPTH}
                step="1"
                value={values.crawlDepth}
                onChange={(event) => update("crawlDepth", event.target.value)}
                aria-invalid={Boolean(errors.crawlDepth)}
                aria-describedby={errors.crawlDepth ? "crawl-depth-error" : undefined}
                className={`${inputClass} ${errors.crawlDepth ? "border-red-500/70" : ""}`}
              />
              {errors.crawlDepth ? <p id="crawl-depth-error" className={errorClass}><AlertCircle size={13} />{errors.crawlDepth}</p> : null}
            </div>
          </div>

          <div className="mb-6 flex items-start gap-3 rounded-lg border border-border bg-app/60 p-3.5">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-accent" />
            <p className="text-[11px] leading-5 text-muted"><span className="font-semibold text-app">Same-host boundary is always on.</span> Links and redirects to other hosts are never crawled.</p>
          </div>

          <div className="mb-6">
            <label htmlFor="authorization-confirmed" className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-app/60 p-3.5">
              <input
                id="authorization-confirmed"
                type="checkbox"
                checked={authorizationConfirmed}
                onChange={(event) => {
                  setAuthorizationConfirmed(event.target.checked);
                  setErrors((current) => ({ ...current, authorizationConfirmed: undefined }));
                  setApiError("");
                }}
                aria-invalid={Boolean(errors.authorizationConfirmed)}
                aria-describedby={errors.authorizationConfirmed ? "authorization-error" : "authorization-hint"}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-border accent-indigo-600"
              />
              <span>
                <span className="block text-xs font-semibold">I am authorized to crawl this public website.</span>
                <span id="authorization-hint" className="mt-1 block text-[11px] leading-5 text-muted">Robots.txt restrictions and the crawler’s safety limits will still apply.</span>
              </span>
            </label>
            {errors.authorizationConfirmed ? <p id="authorization-error" className={errorClass}><AlertCircle size={13} />{errors.authorizationConfirmed}</p> : null}
          </div>

          <div className="mb-5">
            <FieldLabel htmlFor="include-patterns" hint="Optional · one per line">Include URL patterns</FieldLabel>
            <textarea
              id="include-patterns"
              rows={3}
              value={values.includePatterns}
              onChange={(event) => update("includePatterns", event.target.value)}
              placeholder={"/products/*\n/blog/*"}
              className="w-full resize-y rounded-lg border border-border bg-app px-3 py-2.5 text-xs leading-5 outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10"
            />
            <p className="mt-1.5 text-[11px] text-muted">Only matching same-host pages will be included in this crawl.</p>
          </div>

          <div className="mb-6">
            <FieldLabel htmlFor="exclude-patterns" hint="Optional · one per line">Exclude URL patterns</FieldLabel>
            <textarea
              id="exclude-patterns"
              rows={3}
              value={values.excludePatterns}
              onChange={(event) => update("excludePatterns", event.target.value)}
              placeholder={"/account/*\n/search"}
              className="w-full resize-y rounded-lg border border-border bg-app px-3 py-2.5 text-xs leading-5 outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10"
            />
            <p className="mt-1.5 text-[11px] text-muted">Matching pages will be skipped.</p>
          </div>

          {isSubmitting ? (
            <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-indigo-500/20 bg-indigo-500/[0.05] p-3 text-xs text-muted">
              <LoaderCircle size={15} className="animate-spin text-accent" />
              Crawling pages and analyzing static HTML. This may take a little while.
            </div>
          ) : null}
          {apiError ? <p role="alert" className="mb-4 flex items-start gap-2 text-xs leading-5 text-danger"><AlertCircle size={15} className="mt-0.5 shrink-0" />{apiError}</p> : null}

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-between">
            <Link href="/scans" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border px-4 text-xs font-semibold transition hover:bg-app">
              <ArrowLeft size={14} /> Back to scans
            </Link>
            <button type="submit" disabled={isSubmitting} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? "Analyzing website" : "Start accessibility scan"} {isSubmitting ? <LoaderCircle size={14} className="animate-spin" /> : <ArrowRight size={14} />}
            </button>
          </div>
        </form>

        <aside className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5" aria-labelledby="summary-heading">
          <h2 id="summary-heading" className="text-sm font-semibold">Configuration summary</h2>
          <p className="mt-1 text-xs text-muted">A preview of the selected scan limits.</p>
          <dl className="mt-5 divide-y divide-[rgb(var(--border))]">
            <div className="py-3 first:pt-0">
              <dt className="text-[11px] text-muted">Starting website</dt>
              <dd className="mt-1 break-all text-xs font-medium">{values.url || "Not set"}</dd>
            </div>
            <div className="py-3">
              <dt className="text-[11px] text-muted">Maximum pages</dt>
              <dd className="mt-1 text-xs font-medium">{values.maxPages || "Not set"} pages</dd>
            </div>
            <div className="py-3">
              <dt className="text-[11px] text-muted">Crawl depth</dt>
              <dd className="mt-1 text-xs font-medium">{values.crawlDepth || "Not set"} levels</dd>
            </div>
            <div className="py-3">
              <dt className="text-[11px] text-muted">Domain restriction</dt>
              <dd className="mt-1 text-xs font-medium">Starting hostname only</dd>
            </div>
            <div className="py-3">
              <dt className="text-[11px] text-muted">URL patterns</dt>
              <dd className="mt-1 text-xs font-medium">
                {includeCount} include · {excludeCount} exclude
              </dd>
            </div>
          </dl>
          <div className="mt-2 flex items-start gap-2 rounded-lg bg-app p-3 text-[11px] leading-5 text-muted">
            <Info size={14} className="mt-0.5 shrink-0" />
            <p>Successful pages are checked with axe-core. Results are automated and do not certify WCAG conformance.</p>
          </div>
        </aside>
      </div>

      {savedScanId ? (
        <div role="status" className="mt-5 flex flex-col gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-success">Scan results were saved to scan history.</p>
          <Link href={`/scans/${savedScanId}`} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-500">
            Open saved report <ArrowRight size={14} />
          </Link>
        </div>
      ) : null}

      {crawlResult ? (
        <>
          <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.03)]" aria-labelledby="crawl-results-heading">
            <div className="border-b border-border p-4 sm:p-5">
              <h2 id="crawl-results-heading" className="text-sm font-semibold">Crawl results</h2>
              <p className="mt-1 text-xs text-muted">
                {crawlResult.summary.succeeded} pages fetched · {crawlResult.summary.failed} failed · {crawlResult.summary.blocked} blocked · {crawlResult.summary.skipped} skipped
              </p>
              {crawlResult.summary.truncated ? <p className="mt-1 text-[11px] text-muted">Crawl stopped at a safety limit; some links were not visited.</p> : null}
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full min-w-[680px] border-collapse text-left">
                <thead className="sticky top-0 bg-app">
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th scope="col" className="px-4 py-3">Page URL</th>
                    <th scope="col" className="px-4 py-3">Title</th>
                    <th scope="col" className="px-4 py-3">HTTP</th>
                    <th scope="col" className="px-4 py-3">Depth</th>
                    <th scope="col" className="px-4 py-3">Crawl status</th>
                  </tr>
                </thead>
                <tbody>
                  {crawlResult.pages.map((page) => (
                    <tr key={`${page.url}-${page.depth}`} className="border-b border-border last:border-0">
                      <td className="max-w-[260px] truncate px-4 py-3 text-xs" title={page.url}>{page.url}</td>
                      <td className="max-w-[220px] truncate px-4 py-3 text-xs text-muted" title={page.title ?? undefined}>{page.title ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{page.httpStatus ?? "—"}</td>
                      <td className="px-4 py-3 text-xs text-muted">{page.depth}</td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium capitalize">{page.status}</span>
                        {page.message ? <span className="mt-1 block max-w-[220px] text-[10px] leading-4 text-muted">{page.message}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-5 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.03)]" aria-labelledby="accessibility-results-heading">
            <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
              <div>
                <h2 id="accessibility-results-heading" className="text-sm font-semibold">Accessibility analysis</h2>
                <p className="mt-1 text-xs text-muted">
                  axe-core {crawlResult.accessibility.engineVersion} · {crawlResult.accessibility.summary.pagesAnalyzed} pages analyzed · {crawlResult.accessibility.summary.pagesFailed} analysis failures
                </p>
                <p className="mt-2 text-[11px] text-warning">Automated results do not certify WCAG conformance. Manual review is still required.</p>
              </div>
              <Link href={savedScanId ? `/scans/${savedScanId}` : "/scans"} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold transition hover:bg-app">
                Open saved report <ArrowRight size={14} />
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-5">
              {severityOrder.map((severity) => (
                <div key={severity} className="rounded-lg border border-border bg-app/60 p-3">
                  <p className="text-[11px] text-muted">{severity} violations</p>
                  <p className="mt-1 text-xl font-semibold">{crawlResult.accessibility.summary.severityCounts[severity]}</p>
                </div>
              ))}
              <div className="rounded-lg border border-border bg-app/60 p-3">
                <p className="text-[11px] text-muted">Passed checks</p>
                <p className="mt-1 text-xl font-semibold">{crawlResult.accessibility.summary.passCount}</p>
              </div>
              <div className="rounded-lg border border-border bg-app/60 p-3">
                <p className="text-[11px] text-muted">Incomplete checks</p>
                <p className="mt-1 text-xl font-semibold">{crawlResult.accessibility.summary.incompleteCount}</p>
              </div>
            </div>

            {crawlResult.accessibility.summary.truncated ? (
              <p className="border-t border-border px-4 py-3 text-[11px] text-warning sm:px-5">
                Some analysis details were omitted after reaching a time or result-size limit. Summary counts include returned axe-core results.
              </p>
            ) : null}

            <div className="border-t border-border">
              {crawlResult.accessibility.pages.map((page) => (
                <div key={page.pageUrl} className="flex flex-col gap-2 border-b border-border px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium" title={page.pageUrl}>{page.title || page.pageUrl}</p>
                    {page.title ? <p className="mt-1 truncate text-[10px] text-muted">{page.pageUrl}</p> : null}
                    {page.message ? <p className="mt-1 text-[10px] text-warning">{page.message}</p> : null}
                  </div>
                  <p className="shrink-0 text-[11px] text-muted">
                    {page.status === "analyzed"
                      ? `${page.violationCount} violations · ${page.passCount} passed · ${page.incompleteCount} incomplete`
                      : "Analysis failed"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}
