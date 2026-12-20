import { AlertCircle, ArrowRight, CheckCircle2, CircleHelp, ScanLine, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { PageHeading } from "@/components/ui/page-heading";
import type { IssueSeverity } from "@/types/dashboard";
import type { ScanDetailsResponse, ScanSummaryRecord } from "@/types/scans";

const severityOrder: IssueSeverity[] = ["Critical", "Serious", "Moderate", "Minor"];

const severityStyle: Record<IssueSeverity, { dot: string; badge: string; text: string }> = {
  Critical: { dot: "bg-red-500", badge: "bg-danger-soft", text: "text-danger" },
  Serious: { dot: "bg-amber-500", badge: "bg-warning-soft", text: "text-warning" },
  Moderate: { dot: "bg-indigo-500", badge: "bg-accent-soft", text: "text-accent" },
  Minor: { dot: "bg-emerald-500", badge: "bg-success-soft", text: "text-success" },
};

function SeverityDistribution({ counts }: { counts: Record<IssueSeverity, number> }) {
  const total = severityOrder.reduce((sum, severity) => sum + counts[severity], 0);

  return (
    <>
      <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-app" aria-label="Violation severity distribution">
        {severityOrder.map((severity) => (
          <span
            key={severity}
            className={`${severityStyle[severity].dot} h-full`}
            style={{ width: total ? `${(counts[severity] / total) * 100}%` : "0%" }}
          />
        ))}
      </div>
      <div className="mt-5 space-y-3">
        {severityOrder.map((severity) => (
          <div key={severity} className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs text-muted">
              <span className={`h-2 w-2 rounded-full ${severityStyle[severity].dot}`} />
              {severity}
            </span>
            <span className={`rounded-md px-2 py-1 text-[11px] font-semibold ${severityStyle[severity].badge} ${severityStyle[severity].text}`}>
              {counts[severity]}
            </span>
          </div>
        ))}
      </div>
      <Link href="/reports" className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent transition hover:gap-2.5">
        Review findings <ArrowRight size={14} />
      </Link>
    </>
  );
}

function StatusBadge({ status }: { status: ScanSummaryRecord["status"] }) {
  const classes = {
    completed: "bg-success-soft text-success",
    partial: "bg-warning-soft text-warning",
    failed: "bg-danger-soft text-danger",
  }[status];
  return <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${classes}`}>{status}</span>;
}

type OverviewDashboardProps = {
  totalScans: number;
  websitesScanned: number;
  recentScans: ScanSummaryRecord[];
  latestScan: ScanDetailsResponse | null;
};

export function OverviewDashboard({
  totalScans,
  websitesScanned,
  recentScans,
  latestScan,
}: OverviewDashboardProps) {
  const result = latestScan?.result;
  const summary = result?.accessibility.summary;

  return (
    <>
      <PageHeading
        title="Accessibility overview"
        description="Review persisted scan activity and accessibility findings."
        action={
          <Link href="/scans/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500">
            <ScanLine size={15} /> New website scan
          </Link>
        }
      />

      <section aria-label="Workspace scan totals" className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Total scans", value: totalScans, detail: "Saved in this workspace", icon: ScanLine },
          { label: "Websites scanned", value: websitesScanned, detail: "Unique hostnames", icon: ShieldCheck },
          { label: "Pages analyzed", value: summary?.pagesAnalyzed ?? "—", detail: "Latest scan", icon: CheckCircle2 },
          { label: "Violations", value: summary?.violationCount ?? "—", detail: "Latest scan", icon: AlertCircle },
        ].map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">{label}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-app text-muted"><Icon size={16} /></span>
            </div>
            <p className="mt-4 text-[27px] font-semibold tracking-[-0.045em]">{value}</p>
            <p className="mt-2 text-[11px] text-muted">{detail}</p>
          </article>
        ))}
      </section>

      {latestScan && result && summary ? (
        <>
          <div className="mb-5 flex flex-col gap-2 rounded-xl border border-indigo-500/15 bg-indigo-500/[0.045] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold">Latest scan · {latestScan.scan.websiteUrl}</p>
              <p className="mt-1 break-all text-[11px] leading-5 text-muted">
                axe-core {result.accessibility.engineVersion} · {latestScan.scan.completedAt} · automated results require manual accessibility review.
              </p>
            </div>
            <Link href={`/scans/${latestScan.scan.id}`} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold transition hover:bg-app">
              Open report <ArrowRight size={14} />
            </Link>
          </div>

          <section aria-label="Latest scan metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Pages analyzed", value: summary.pagesAnalyzed, detail: `${summary.pagesFailed} analysis failures`, icon: ScanLine },
              { label: "Violations", value: summary.violationCount, detail: `${summary.affectedElementCount} affected elements`, icon: AlertCircle },
              { label: "Passed checks", value: summary.passCount, detail: "Axe-core rules passed", icon: CheckCircle2 },
              { label: "Incomplete checks", value: summary.incompleteCount, detail: "Require human review", icon: CircleHelp },
            ].map(({ label, value, detail, icon: Icon }) => (
              <article key={label} className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">{label}</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-app text-muted"><Icon size={16} /></span>
                </div>
                <p className="mt-4 text-[27px] font-semibold tracking-[-0.045em]">{value.toLocaleString()}</p>
                <p className="mt-2 text-[11px] text-muted">{detail}</p>
              </article>
            ))}
          </section>

          <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <article className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5">
              <h2 className="text-sm font-semibold">Violations by severity</h2>
              <p className="mt-1 text-xs text-muted">Counts are axe-core rule violations in the latest saved scan.</p>
              <SeverityDistribution counts={summary.severityCounts} />
            </article>

            <article className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)] sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Findings by page</h2>
                  <p className="mt-1 text-xs text-muted">Confirmed violations and analysis status.</p>
                </div>
                <Link href={`/scans/${latestScan.scan.id}`} className="shrink-0 text-xs font-semibold text-accent hover:underline">View report</Link>
              </div>
              <div className="mt-4 divide-y divide-[rgb(var(--border))]">
                {result.accessibility.pages.slice(0, 8).map((page) => (
                  <div key={page.pageUrl} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium" title={page.pageUrl}>{page.title || page.pageUrl}</p>
                      <p className="mt-1 truncate text-[10px] text-muted">{page.pageUrl}</p>
                    </div>
                    {page.status === "analyzed" ? (
                      <span className="shrink-0 rounded-md bg-danger-soft px-2 py-1 text-[10px] font-semibold text-danger">{page.violationCount} violations</span>
                    ) : (
                      <span className="shrink-0 rounded-md bg-warning-soft px-2 py-1 text-[10px] font-semibold text-warning">Analysis failed</span>
                    )}
                  </div>
                ))}
                {!result.accessibility.pages.length ? <p className="py-4 text-xs text-muted">No pages were available for accessibility analysis.</p> : null}
                {result.accessibility.pages.length > 8 ? <p className="pt-3 text-[10px] text-muted">Showing 8 of {result.accessibility.pages.length} analyzed page records.</p> : null}
              </div>
            </article>
          </section>
        </>
      ) : (
        <section className="rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="no-scan-heading">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-app text-muted"><CircleHelp size={17} /></span>
            <div>
              <h2 id="no-scan-heading" className="text-sm font-semibold">No saved accessibility scans yet</h2>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">Run a scan to populate this dashboard. Results and findings are stored locally in the configured SQLite database.</p>
              <Link href="/scans/new" className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-500">
                Start a website scan <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="mt-5 overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.03)]" aria-label="Recent scan history">
        <div className="flex items-center justify-between border-b border-border p-4 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold">Recent scans</h2>
            <p className="mt-1 text-xs text-muted">Latest persisted scan activity</p>
          </div>
          <Link href="/scans" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
            View history <ArrowRight size={14} />
          </Link>
        </div>
        {recentScans.length ? (
          <ul className="divide-y divide-[rgb(var(--border))] px-4 sm:px-5">
            {recentScans.map((scan) => (
              <li key={scan.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <Link href={`/scans/${scan.id}`} className="block truncate text-xs font-semibold hover:text-accent">{scan.hostname}</Link>
                  <p className="mt-1 truncate text-[10px] text-muted">{scan.websiteUrl}</p>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-muted">
                  <span>{scan.pagesAnalyzed} pages · {scan.totalViolations} violations</span>
                  <StatusBadge status={scan.status} />
                  <time dateTime={scan.startedAt}>{new Date(scan.startedAt).toLocaleDateString()}</time>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-xs text-muted sm:px-5">Your saved scan activity will appear here.</p>
        )}
      </section>
    </>
  );
}
