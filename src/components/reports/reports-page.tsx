"use client";

import { AlertTriangle, ArrowRight, Check, CircleHelp, Code2, Copy, ExternalLink, Eye, Search, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeading } from "@/components/ui/page-heading";
import { getElementEvidence, getFindingGuidance } from "@/lib/accessibility/finding-guidance";
import type { AccessibilityFinding, AccessibilityRuleCheck } from "@/types/accessibility";
import type { IssueSeverity } from "@/types/dashboard";
import type { ScanDetailsResponse, ScanSummaryRecord } from "@/types/scans";

const severityOrder: IssueSeverity[] = ["Critical", "Serious", "Moderate", "Minor"];

const severityStyle: Record<IssueSeverity, { card: string; label: string; icon: typeof ShieldAlert }> = {
  Critical: { card: "border-red-500/20 bg-red-500/[0.045]", label: "text-danger", icon: ShieldAlert },
  Serious: { card: "border-amber-500/20 bg-amber-500/[0.045]", label: "text-warning", icon: AlertTriangle },
  Moderate: { card: "border-indigo-500/20 bg-indigo-500/[0.045]", label: "text-accent", icon: CircleHelp },
  Minor: { card: "border-emerald-500/20 bg-emerald-500/[0.045]", label: "text-success", icon: Check },
};

function matchesSearch(text: string, search: string): boolean {
  return !search || text.toLowerCase().includes(search);
}

function formatReportTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) return "Unknown date";
  return `${timestamp.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function LocatorElement({
  findingId,
  findingTitle,
  pageUrl,
  node,
  sampleIndex,
}: {
  findingId: string;
  findingTitle: string;
  pageUrl: string;
  node: AccessibilityFinding["nodes"][number];
  sampleIndex: number;
}) {
  const [copyMessage, setCopyMessage] = useState("");
  const evidence = getElementEvidence(node.html);
  const pageHref = safeHttpUrl(pageUrl);
  const sampleLabel = `affected element sample ${sampleIndex + 1}`;
  const controlContext = `${findingTitle} on ${pageUrl || "an unavailable page"}, ${sampleLabel}`;

  async function copyValue(label: string, value: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(value);
      setCopyMessage(`${label} copied.`);
    } catch {
      setCopyMessage(`Could not copy ${label.toLowerCase()}. Select the text and copy it manually.`);
    }
  }

  return (
    <li className="rounded-lg border border-border bg-app/60 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-semibold capitalize">{sampleLabel}</h5>
        {pageHref ? (
          <a
            href={pageHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-accent transition hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Open affected page <ExternalLink size={13} aria-hidden="true" />
          </a>
        ) : null}
      </div>
      <div className="mt-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Affected page</p>
        {pageHref ? (
          <a href={pageHref} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-xs text-accent underline decoration-accent/30 underline-offset-2">
            {pageUrl}
          </a>
        ) : (
          <p className="mt-1 text-xs text-muted">{pageUrl || "Page URL unavailable in this saved result."}</p>
        )}
      </div>

      <div className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">CSS selector</p>
        {node.selectors.length ? (
          <ul className="mt-1 space-y-2">
            {node.selectors.map((selector, selectorIndex) => (
              <li key={`${findingId}-${sampleIndex}-selector-${selectorIndex}`} className="flex flex-col gap-2 rounded-md border border-border bg-card p-2 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-between">
                <code className="min-w-0 break-all text-[11px] leading-5">{selector}</code>
                <button
                  type="button"
                  onClick={() => void copyValue("Selector", selector)}
                  aria-label={`Copy CSS selector for ${controlContext}`}
                  className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-md border border-border px-2.5 text-[11px] font-semibold transition hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 min-[480px]:self-auto"
                >
                  <Copy size={12} aria-hidden="true" /> Copy selector
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">No CSS selector was saved for this element.</p>
        )}
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-2 rounded-md border border-border bg-card p-3 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Element tag</dt>
          <dd className="mt-1 font-mono">{evidence.tagName ? `<${evidence.tagName}>` : "Not available in snippet"}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Accessible name or text found</dt>
          <dd className="mt-1 break-words">{evidence.availableName || "No name or visible text found in the saved snippet."}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Attributes in saved snippet</dt>
          {evidence.attributes.length ? (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {evidence.attributes.map((attribute, index) => (
                <li key={`${findingId}-${sampleIndex}-attr-${index}`} className="max-w-full break-all rounded bg-app px-2 py-1 font-mono text-[10px]">
                  {attribute.hasValue ? `${attribute.name}="${attribute.value}"` : attribute.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-muted">No attributes were available to display.</p>
          )}
        </div>
      </dl>

      <div className="mt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Affected HTML</p>
          {node.html ? (
            <button
              type="button"
              onClick={() => void copyValue("HTML", node.html)}
              aria-label={`Copy affected HTML for ${controlContext}`}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-border px-2.5 text-[11px] font-semibold transition hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Copy size={12} aria-hidden="true" /> Copy HTML
            </button>
          ) : null}
        </div>
        {node.html ? (
          <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-card p-3 text-[11px] leading-5"><code>{node.html}</code></pre>
        ) : (
          <p className="mt-1 text-xs text-muted">No HTML snippet was saved for this element.</p>
        )}
        {node.failureSummary ? (
          <div className="mt-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Axe-core failure summary</p>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">{node.failureSummary}</p>
          </div>
        ) : null}
      </div>
      <p className="mt-3 text-[10px] leading-4 text-muted">Surrounding page HTML was not saved, so additional context is unavailable.</p>
      <p role="status" aria-live="polite" className="mt-2 min-h-4 text-[10px] text-accent">{copyMessage}</p>
    </li>
  );
}

function IssueLocator({ finding }: { finding: AccessibilityFinding }) {
  return (
    <section className="mt-5 border-t border-border pt-4" aria-labelledby={`locator-${finding.id}`}>
      <h4 id={`locator-${finding.id}`} className="text-sm font-semibold">Where is this issue?</h4>
      <p className="mt-1 text-xs leading-5 text-muted">
        Use the page and selector to locate the element in your source or browser tools. This scan analyzes saved static HTML and cannot show screen coordinates or highlight an element on the live page.
      </p>
      <p className="mt-2 text-[10px] text-muted">
        {finding.affectedElementCount} affected element{finding.affectedElementCount === 1 ? "" : "s"} reported · {finding.nodes.length} saved sample{finding.nodes.length === 1 ? "" : "s"} shown
      </p>
      {finding.nodes.length ? (
        <ol className="mt-3 space-y-3">
          {finding.nodes.map((node, index) => (
            <LocatorElement
              key={`${finding.id}-locator-${index}`}
              findingId={finding.id}
              findingTitle={getFindingGuidance(finding).title}
              pageUrl={finding.pageUrl}
              node={node}
              sampleIndex={index}
            />
          ))}
        </ol>
      ) : (
        <p className="mt-3 rounded-lg border border-border bg-app/60 p-3 text-xs text-muted">
          The scan did not save affected-element markup for this finding. Use the affected page and rule reference for a manual review.
        </p>
      )}
      {finding.nodesTruncated ? (
        <p className="mt-2 text-xs text-warning">Only a sample of affected elements is shown; additional element details were omitted by the scan limits.</p>
      ) : null}
    </section>
  );
}

function FindingCard({
  finding,
  view,
}: {
  finding: AccessibilityFinding;
  view: "simple" | "developer";
}) {
  const guidance = getFindingGuidance(finding);
  const helpHref = safeHttpUrl(finding.helpUrl);

  return (
    <article className="p-4 sm:p-5">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold sm:text-base">{guidance.title}</h3>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${severityStyle[finding.severity].card} ${severityStyle[finding.severity].label}`}>
            {finding.severity}
          </span>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6">{guidance.explanation}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-app/70 p-3">
            <h4 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Why this matters</h4>
            <p className="mt-1 text-xs leading-5">{guidance.whyItMatters}</p>
          </div>
          <div className="rounded-lg bg-app/70 p-3">
            <h4 className="text-[10px] font-semibold uppercase tracking-wide text-muted">Who may be affected</h4>
            <p className="mt-1 text-xs leading-5">{guidance.whoMayBeAffected}</p>
          </div>
        </div>
        <div className="mt-3 rounded-lg border border-border p-3">
          <h4 className="text-xs font-semibold">Recommended action</h4>
          <p className="mt-1 text-xs leading-5 text-muted">{guidance.recommendation}</p>
          {guidance.example ? (
            <div className="mt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Example correction</p>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-app p-3 text-[11px] leading-5"><code>{guidance.example}</code></pre>
              {guidance.exampleNote ? <p className="mt-1 text-[10px] leading-4 text-muted">{guidance.exampleNote}</p> : null}
            </div>
          ) : null}
        </div>
      </div>

      <IssueLocator finding={finding} />

      <details open={view === "developer"} className="mt-5 border-t border-border pt-4">
        <summary className="cursor-pointer rounded-sm text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
          Developer details
        </summary>
        <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Axe rule ID</dt>
            <dd className="mt-1 break-all font-mono">{finding.ruleId}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Impact</dt>
            <dd className="mt-1">{finding.impact ?? "Not provided by axe-core"}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Affected element count</dt>
            <dd className="mt-1">{finding.affectedElementCount}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Analyzed at</dt>
            <dd className="mt-1 break-all">{finding.analyzedAt || "Not recorded"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Axe-core description</dt>
            <dd className="mt-1 leading-5">{finding.description}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Axe-core help text</dt>
            <dd className="mt-1 leading-5">{finding.help}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Technical recommendation</dt>
            <dd className="mt-1 leading-5">{guidance.recommendation}</dd>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-muted">Saved axe-core guidance</p>
            <p className="mt-1 leading-5 text-muted">{finding.recommendation || finding.help}</p>
          </div>
        </dl>
      </details>

      <section className="mt-4 border-t border-border pt-4" aria-label="WCAG references and resources">
        <h4 className="text-xs font-semibold">WCAG references and additional resources</h4>
        <p className="mt-1 break-words text-xs text-accent">
          {finding.wcagTags.length ? finding.wcagTags.join(", ") : "Axe-core returned no WCAG tags for this rule."}
        </p>
        {helpHref ? (
          <a href={helpHref} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-semibold text-accent underline decoration-accent/30 underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
            Open axe-core rule guidance <ExternalLink size={13} aria-hidden="true" />
          </a>
        ) : (
          <p className="mt-2 text-xs text-muted">No safe axe-core help URL was saved for this rule.</p>
        )}
      </section>
    </article>
  );
}

function CheckList({ checks }: { checks: AccessibilityRuleCheck[] }) {
  return (
    <ul className="mt-3 divide-y divide-[rgb(var(--border))]">
      {checks.map((check) => (
        <li key={check.ruleId} className="py-3 first:pt-0 last:pb-0">
          <p className="text-xs font-semibold">{check.help} <span className="font-mono font-normal text-muted">({check.ruleId})</span></p>
          <p className="mt-1 text-[11px] leading-5 text-muted">{check.description}</p>
          <p className="mt-1 text-[10px] text-accent">{check.wcagTags.length ? check.wcagTags.join(", ") : "No WCAG tags returned"}</p>
          {check.nodes.length ? (
            <div className="mt-2 space-y-2">
              {check.nodes.map((node, index) => (
                <div key={`${check.ruleId}-node-${index}`} className="rounded-lg bg-app p-2">
                  <p className="break-all font-mono text-[10px]">{node.selectors.length ? node.selectors.join(" · ") : "No selector returned"}</p>
                  {node.html ? <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-[10px]"><code>{node.html}</code></pre> : null}
                  {node.failureSummary ? <p className="mt-1 whitespace-pre-wrap text-[10px] text-muted">{node.failureSummary}</p> : null}
                </div>
              ))}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function ScanStatusLabel({ status }: { status: ScanSummaryRecord["status"] }) {
  const styles = {
    completed: "bg-success-soft text-success",
    partial: "bg-warning-soft text-warning",
    failed: "bg-danger-soft text-danger",
  }[status];
  return <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${styles}`}>{status}</span>;
}

export function ReportsPage({
  scan,
  history = [],
  detailPage = false,
}: {
  scan: ScanDetailsResponse | null;
  history?: ScanSummaryRecord[];
  detailPage?: boolean;
}) {
  const analysis = scan?.result.accessibility;
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState<IssueSeverity | "All severities">("All severities");
  const [view, setView] = useState<"simple" | "developer">("simple");
  const term = search.trim().toLowerCase();
  const findings = useMemo(() => {
    if (!analysis) return [];
    return analysis.pages.flatMap((page) => page.violations).filter((finding) => {
      const guidance = getFindingGuidance(finding);
      const text = [
        guidance.title,
        guidance.explanation,
        guidance.recommendation,
        finding.ruleId,
        finding.help,
        finding.description,
        finding.pageUrl,
        ...finding.wcagTags,
        ...finding.nodes.flatMap((node) => [...node.selectors, node.html]),
      ].join(" ").toLowerCase();
      return matchesSearch(text, term) && (severity === "All severities" || finding.severity === severity);
    });
  }, [analysis, term, severity]);
  const incompletePages = useMemo(() => {
    if (!analysis) return [];
    return analysis.pages.map((page) => ({
      ...page,
      incomplete: page.incomplete.filter((check) => matchesSearch(
        [check.ruleId, check.help, check.description, page.pageUrl, ...check.wcagTags].join(" ").toLowerCase(),
        term,
      )),
    })).filter((page) => page.incomplete.length > 0);
  }, [analysis, term]);
  const passedPages = analysis?.pages.filter((page) => page.passes.length > 0) ?? [];

  return (
    <>
      <PageHeading
        title={detailPage ? "Scan report" : "Accessibility reports"}
        description={detailPage ? "Review the saved crawl and axe-core results for this scan." : "Review saved axe-core results and open reports from previous scans."}
        action={
          <Link href={detailPage ? "/scans" : "/scans/new"} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-xs font-semibold transition hover:bg-app">
            {detailPage ? "Scan history" : "New scan"} <ArrowRight size={14} />
          </Link>
        }
      />

      <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3.5">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" />
        <div>
          <p className="text-xs font-semibold">Automated results are not WCAG certification</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            Axe-core can identify many issues, but incomplete checks and overall conformance require manual review by people with relevant accessibility expertise.
          </p>
        </div>
      </div>

      {!detailPage && history.length ? (
        <section className="mb-6 overflow-hidden rounded-xl border border-border bg-card" aria-label="Saved scan reports">
          <div className="border-b border-border p-4 sm:px-5">
            <h2 className="text-sm font-semibold">Saved scan reports</h2>
            <p className="mt-1 text-xs text-muted">Open a previous run to review its findings and checks.</p>
          </div>
          <ul className="divide-y divide-[rgb(var(--border))] px-4 sm:px-5">
            {history.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/scans/${item.id}`} className="block truncate text-xs font-semibold hover:text-accent">{item.hostname}</Link>
                  <p className="mt-1 truncate text-[10px] text-muted">{item.websiteUrl}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted">
                  <span>{item.pagesAnalyzed} pages · {item.totalViolations} violations</span>
                  <ScanStatusLabel status={item.status} />
                  <time dateTime={item.startedAt}>{formatReportTimestamp(item.startedAt)}</time>
                  <Link href={`/scans/${item.id}`} className="font-semibold text-accent hover:underline">Open report</Link>
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-border px-4 py-3 sm:px-5">
            <Link href="/scans" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
              View all scan history <ArrowRight size={13} />
            </Link>
          </div>
        </section>
      ) : null}

      {!analysis ? (
        <section className="rounded-xl border border-border bg-card p-6 text-center sm:p-10">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-app text-muted"><Search size={18} /></span>
          <h2 className="mt-4 text-sm font-semibold">No scan results yet</h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted">Run a website scan to populate this report. Sample findings are not shown as if they were real results.</p>
          <Link href="/scans/new" className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-500">
            Start a scan <ArrowRight size={14} />
          </Link>
        </section>
      ) : (
        <>
          <div className="mb-4 rounded-xl border border-border bg-card p-4 sm:p-5">
            <p className="text-xs font-semibold">{detailPage ? "Saved scan" : "Latest saved scan"} · {scan?.scan.websiteUrl}</p>
            <p className="mt-1 break-all text-[10px] text-muted">
              {scan?.scan.status} · Started {scan?.scan.startedAt} · Completed {scan?.scan.completedAt} · axe-core {analysis.engineVersion}
            </p>
          </div>

          {scan ? (
            <section aria-label="Scan summary" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {[
                { label: "Pages discovered", value: scan.scan.pagesDiscovered },
                { label: "Pages crawled", value: scan.scan.pagesCrawled },
                { label: "Pages analyzed", value: scan.scan.pagesAnalyzed },
                { label: "Violations", value: scan.scan.totalViolations },
                { label: "Passed checks", value: scan.scan.passedChecks },
                { label: "Incomplete checks", value: scan.scan.incompleteChecks },
                { label: "Failed pages", value: scan.scan.failedPages },
              ].map(({ label, value }) => (
                <div key={label} className="rounded-lg border border-border bg-card p-3">
                  <p className="text-[10px] text-muted">{label}</p>
                  <p className="mt-1 text-lg font-semibold">{value.toString()}</p>
                </div>
              ))}
            </section>
          ) : null}

          {scan ? (
            <section className="mb-5 overflow-hidden rounded-xl border border-border bg-card" aria-label="Crawled pages">
              <div className="border-b border-border p-4 sm:px-5">
                <h2 className="text-sm font-semibold">Crawled pages</h2>
                <p className="mt-1 text-xs text-muted">
                  {scan.scan.blockedPages} blocked · {scan.scan.skippedPages} skipped · {scan.scan.failedPages} failed
                </p>
              </div>
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead className="sticky top-0 bg-app">
                    <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-wide text-muted">
                      <th scope="col" className="px-4 py-3">Page</th>
                      <th scope="col" className="px-4 py-3">HTTP</th>
                      <th scope="col" className="px-4 py-3">Crawl status</th>
                      <th scope="col" className="px-4 py-3">Analysis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scan.result.pages.map((page) => {
                      const pageAnalysis = analysis.pages.find((item) => item.pageUrl === page.url);
                      return (
                        <tr key={`${page.url}-${page.depth}`} className="border-b border-border last:border-0">
                          <td className="max-w-[460px] px-4 py-3">
                            <p className="truncate text-xs font-medium" title={page.title ?? page.url}>{page.title || page.url}</p>
                            <p className="mt-1 truncate text-[10px] text-muted" title={page.url}>{page.url}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{page.httpStatus ?? "—"}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs capitalize">{page.status}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs">
                            {pageAnalysis ? (
                              <span className={pageAnalysis.status === "analyzed" ? "text-success" : "text-warning"}>
                                {pageAnalysis.status === "analyzed" ? "Analyzed" : "Failed"}
                              </span>
                            ) : <span className="text-muted">Not analyzed</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section aria-label="Violation totals by severity" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {severityOrder.map((item) => {
              const Icon = severityStyle[item].icon;
              const selected = severity === item;
              return (
                <button
                  type="button"
                  key={item}
                  onClick={() => setSeverity(selected ? "All severities" : item)}
                  aria-pressed={selected}
                  className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-sm ${severityStyle[item].card} ${selected ? "ring-2 ring-indigo-500/40" : ""}`}
                >
                  <span className="flex items-center justify-between">
                    <span className={`text-xs font-semibold ${severityStyle[item].label}`}>{item}</span>
                    <Icon size={16} className={severityStyle[item].label} />
                  </span>
                  <span className="mt-3 block text-[26px] font-semibold tracking-[-0.04em]">{analysis.summary.severityCounts[item]}</span>
                  <span className="mt-0.5 block text-[10px] text-muted">axe-core violations</span>
                </button>
              );
            })}
          </section>

          <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.03)]" aria-label="Confirmed accessibility violations">
            <div className="border-b border-border p-4 sm:px-5">
              <div>
                <h2 className="text-sm font-semibold">Confirmed violations</h2>
                <p className="mt-1 text-xs text-muted">{findings.length} findings shown · {analysis.summary.violationCount} rule violations total across {analysis.summary.affectedElementCount} affected elements</p>
              </div>
              <div className="mt-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div>
                  <p id="finding-view-help" className="sr-only">Simple View explains findings in plain language. Developer View includes axe rule details and technical data.</p>
                  <div role="group" aria-label="Finding detail view" aria-describedby="finding-view-help" className="inline-flex rounded-lg border border-border bg-app p-1">
                    <button
                      type="button"
                      aria-pressed={view === "simple"}
                      onClick={() => setView("simple")}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${view === "simple" ? "bg-card text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}
                    >
                      <Eye size={14} aria-hidden="true" /> Simple View
                    </button>
                    <button
                      type="button"
                      aria-pressed={view === "developer"}
                      onClick={() => setView("developer")}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${view === "developer" ? "bg-card text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}
                    >
                      <Code2 size={14} aria-hidden="true" /> Developer View
                    </button>
                  </div>
                </div>
                <div className="flex min-w-0 flex-col gap-2 min-[430px]:flex-row">
                  <label className="relative min-w-0 flex-1 min-[430px]:w-[220px]">
                    <span className="sr-only">Search findings</span>
                    <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search reports..."
                      className="h-9 w-full rounded-lg border border-border bg-app pl-9 pr-3 text-xs outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10"
                    />
                  </label>
                  <label>
                    <span className="sr-only">Filter by severity</span>
                    <select
                      value={severity}
                      onChange={(event) => setSeverity(event.target.value as IssueSeverity | "All severities")}
                      className="h-9 w-full rounded-lg border border-border bg-app px-3 text-xs outline-none transition focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10 min-[430px]:w-[154px]"
                    >
                      <option>All severities</option>
                      {severityOrder.map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            </div>

            {findings.length ? (
              <div className="divide-y divide-[rgb(var(--border))]">
                {findings.map((finding) => <FindingCard key={finding.id} finding={finding} view={view} />)}
              </div>
            ) : (
              <div className="flex min-h-[150px] flex-col items-center justify-center px-5 py-8 text-center">
                <h3 className="text-sm font-semibold">{analysis.summary.violationCount ? "No violations match" : "No confirmed violations found"}</h3>
                <p className="mt-1 text-xs text-muted">
                  {analysis.summary.violationCount
                    ? "Try another search term or severity filter."
                    : "A clean automated result does not establish WCAG conformance; review incomplete checks and test manually."}
                </p>
                {search || severity !== "All severities" ? (
                  <button type="button" onClick={() => { setSearch(""); setSeverity("All severities"); }} className="mt-3 text-xs font-semibold text-accent hover:underline">
                    Clear filters
                  </button>
                ) : null}
              </div>
            )}
            {analysis.summary.truncated ? <p className="border-t border-border px-4 py-3 text-[10px] text-warning sm:px-5">Some result details were omitted to stay within scan resource limits. Summary counts include the axe-core results processed.</p> : null}
          </section>

          <section className="mt-5 overflow-hidden rounded-xl border border-amber-500/20 bg-card" aria-labelledby="incomplete-heading">
            <div className="border-b border-border p-4 sm:p-5">
              <h2 id="incomplete-heading" className="text-sm font-semibold">Incomplete checks · not confirmed violations</h2>
              <p className="mt-1 text-xs text-muted">{analysis.summary.incompleteCount} checks need manual review. These are not counted as violations.</p>
            </div>
            {incompletePages.length ? (
              <div className="divide-y divide-[rgb(var(--border))]">
                {incompletePages.map((page) => (
                  <div key={page.pageUrl} className="p-4 sm:p-5">
                    <h3 className="break-all text-xs font-semibold">{page.title || page.pageUrl}</h3>
                    <p className="mt-1 break-all text-[10px] text-muted">{page.pageUrl}</p>
                    <CheckList checks={page.incomplete} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="p-4 text-xs text-muted">{term ? "No incomplete checks match the search." : "No incomplete checks were returned by axe-core."}</p>
            )}
          </section>

          <details className="mt-5 rounded-xl border border-border bg-card p-4 sm:p-5">
            <summary className="cursor-pointer text-sm font-semibold">Passed checks · {analysis.summary.passCount}</summary>
            <p className="mt-1 text-xs text-muted">A passed automated rule does not prove a page fully conforms to accessibility standards.</p>
            {passedPages.length ? (
              <div className="mt-4 divide-y divide-[rgb(var(--border))]">
                {passedPages.map((page) => (
                  <div key={page.pageUrl} className="py-3 first:pt-0 last:pb-0">
                    <h3 className="break-all text-xs font-semibold">{page.title || page.pageUrl}</h3>
                    <p className="mt-1 break-all text-[10px] text-muted">{page.pageUrl}</p>
                    <CheckList checks={page.passes} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">No passed checks were returned.</p>
            )}
          </details>
        </>
      )}
    </>
  );
}
