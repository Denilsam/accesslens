"use client";

import { ArrowDownUp, ArrowLeft, ArrowRight, LoaderCircle, Search, ScanLine, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeading } from "@/components/ui/page-heading";
import type { IssueSeverity } from "@/types/dashboard";
import type { PersistedScanStatus, ScanListResponse, ScanSummaryRecord } from "@/types/scans";

const PAGE_SIZE = 25;
const severityOrder: IssueSeverity[] = ["Critical", "Serious", "Moderate", "Minor"];
const statuses: Array<{ value: PersistedScanStatus | "all"; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "partial", label: "Partial" },
  { value: "failed", label: "Failed" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScanSummary(value: unknown): value is ScanSummaryRecord {
  if (!isRecord(value)) return false;
  const counts = value.severityCounts;
  if (!isRecord(counts)) return false;
  return typeof value.id === "string" &&
    typeof value.websiteUrl === "string" &&
    typeof value.hostname === "string" &&
    (value.status === "completed" || value.status === "partial" || value.status === "failed") &&
    typeof value.startedAt === "string" &&
    typeof value.completedAt === "string" &&
    typeof value.pagesDiscovered === "number" &&
    typeof value.pagesCrawled === "number" &&
    typeof value.pagesAnalyzed === "number" &&
    typeof value.totalViolations === "number" &&
    severityOrder.every((severity) => typeof counts[severity] === "number") &&
    typeof value.passedChecks === "number" &&
    typeof value.incompleteChecks === "number" &&
    typeof value.failedPages === "number";
}

function parseScanList(value: unknown): ScanListResponse | null {
  if (!isRecord(value) || !Array.isArray(value.scans) || !isRecord(value.pagination) || !isRecord(value.totals)) {
    return null;
  }
  const { pagination, totals } = value;
  const scans = value.scans.filter(isScanSummary);
  const offset = pagination.offset;
  const limit = pagination.limit;
  const total = pagination.total;
  const totalScans = totals.scans;
  const websites = totals.websites;
  if (
    scans.length !== value.scans.length ||
    typeof offset !== "number" ||
    typeof limit !== "number" ||
    typeof total !== "number" ||
    typeof totalScans !== "number" ||
    typeof websites !== "number"
  ) return null;
  return {
    scans,
    pagination: { offset, limit, total },
    totals: { scans: totalScans, websites },
  };
}

function apiError(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.error) || typeof payload.error.message !== "string") return null;
  return payload.error.message;
}

function StatusBadge({ status }: { status: PersistedScanStatus }) {
  const style: Record<PersistedScanStatus, string> = {
    completed: "bg-success-soft text-success",
    partial: "bg-warning-soft text-warning",
    failed: "bg-danger-soft text-danger",
  };
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${style[status]}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{label}</span>;
}

function SeveritySummary({ scan }: { scan: ScanSummaryRecord }) {
  return (
    <span className="whitespace-nowrap text-[10px] text-muted">
      {severityOrder.map((severity, index) => (
        <span key={severity}>
          {index ? " · " : ""}
          <span className="font-semibold text-app">{severity[0]}</span> {scan.severityCounts[severity]}
        </span>
      ))}
    </span>
  );
}

export function ScansPage({ initialSearch = "" }: { initialSearch?: string }) {
  const [search, setSearch] = useState(initialSearch);
  const [status, setStatus] = useState<PersistedScanStatus | "all">("all");
  const [offset, setOffset] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<ScanListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const parameters = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      if (search.trim()) parameters.set("search", search.trim());
      if (status !== "all") parameters.set("status", status);

      try {
        const response = await fetch(`/api/scans?${parameters.toString()}`, { signal: controller.signal });
        const payload: unknown = await response.json();
        if (!response.ok) {
          setError(apiError(payload) ?? "Scan history could not be loaded.");
          setData(null);
          return;
        }
        const scanList = parseScanList(payload);
        if (!scanList) {
          setError("The server returned an unexpected scan history response.");
          setData(null);
          return;
        }
        setData(scanList);
        setError("");
      } catch {
        if (!controller.signal.aborted) {
          setError("Scan history could not be loaded. Check your connection and try again.");
          setData(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, search.trim() ? 200 : 0);

    setLoading(true);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [offset, reloadKey, search, status]);

  async function removeScan(scan: ScanSummaryRecord) {
    if (!window.confirm(`Delete the scan for ${scan.websiteUrl}? Its findings and page records will also be deleted.`)) {
      return;
    }

    setDeletingId(scan.id);
    setError("");
    try {
      const response = await fetch(`/api/scans/${scan.id}`, { method: "DELETE" });
      const payload: unknown = await response.json();
      if (!response.ok) {
        setError(apiError(payload) ?? "The scan could not be deleted.");
        return;
      }
      if (data?.scans.length === 1 && offset > 0) setOffset(Math.max(0, offset - PAGE_SIZE));
      setReloadKey((current) => current + 1);
    } catch {
      setError("The scan could not be deleted. Check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  }

  const hasFilters = Boolean(search.trim()) || status !== "all";
  const noSavedScans = data?.pagination.total === 0 && data.totals.scans === 0;

  return (
    <>
      <PageHeading
        title="Scans"
        description="Review saved website scans and monitor accessibility changes across your sites."
        action={
          <Link href="/scans/new" className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500">
            <ScanLine size={15} /> New website scan
          </Link>
        }
      />

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,0.03)]" aria-label="Scan history">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-sm font-semibold">Website scan history</h2>
            <p className="mt-1 text-xs text-muted">
              {data ? `${data.pagination.total} matching scans · ${data.totals.websites} websites scanned` : "Stored scan results"}
            </p>
          </div>
          <div className="flex flex-col gap-2 min-[430px]:flex-row">
            <label className="relative min-w-0 flex-1 min-[430px]:w-[220px]">
              <span className="sr-only">Search scan history</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setOffset(0); }}
                placeholder="Search websites..."
                className="h-9 w-full rounded-lg border border-border bg-app pl-9 pr-3 text-xs outline-none transition placeholder:text-muted focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10"
              />
            </label>
            <label className="relative">
              <span className="sr-only">Filter by scan status</span>
              <ArrowDownUp size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <select
                value={status}
                onChange={(event) => { setStatus(event.target.value as PersistedScanStatus | "all"); setOffset(0); }}
                className="h-9 w-full appearance-none rounded-lg border border-border bg-app pl-9 pr-8 text-xs outline-none transition focus:border-indigo-500/60 focus:ring-2 focus:ring-indigo-500/10 min-[430px]:w-[154px]"
              >
                {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>
        </div>

        {error ? <p role="alert" className="border-b border-border px-4 py-3 text-xs text-danger sm:px-5">{error}</p> : null}
        {loading ? (
          <div role="status" className="flex min-h-[220px] items-center justify-center gap-2 text-xs text-muted">
            <LoaderCircle size={16} className="animate-spin" /> Loading saved scans
          </div>
        ) : error && !data ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center px-5 py-8 text-center">
            <p className="text-sm font-semibold">Scan history is unavailable</p>
            <p className="mt-1 max-w-sm text-xs text-muted">Check the database configuration and try again.</p>
            <button type="button" onClick={() => setReloadKey((current) => current + 1)} className="mt-3 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-app">
              Retry
            </button>
          </div>
        ) : data?.scans.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-left">
                <thead className="bg-app/70">
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                    <th scope="col" className="px-4 py-3 sm:px-5">Website</th>
                    <th scope="col" className="px-4 py-3">Pages analyzed</th>
                    <th scope="col" className="px-4 py-3">Violations</th>
                    <th scope="col" className="px-4 py-3">Severity</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Scan date</th>
                    <th scope="col" className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.scans.map((scan) => (
                    <tr key={scan.id} className="border-b border-border last:border-0 transition hover:bg-app/60">
                      <td className="px-4 py-4 sm:px-5">
                        <Link href={`/scans/${scan.id}`} className="group flex items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-app text-muted"><ScanLine size={16} /></span>
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold group-hover:text-accent">{scan.hostname}</span>
                            <span className="mt-1 block max-w-[260px] truncate text-[11px] text-muted">{scan.websiteUrl}</span>
                          </span>
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs text-muted">{scan.pagesAnalyzed} / {scan.pagesDiscovered}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs font-semibold">{scan.totalViolations}</td>
                      <td className="px-4 py-4"><SeveritySummary scan={scan} /></td>
                      <td className="whitespace-nowrap px-4 py-4"><StatusBadge status={scan.status} /></td>
                      <td className="whitespace-nowrap px-4 py-4 text-xs text-muted">{new Date(scan.startedAt).toLocaleString()}</td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="flex items-center gap-2">
                          <Link href={`/scans/${scan.id}`} className="inline-flex h-8 items-center rounded-md border border-border px-2.5 text-[11px] font-semibold transition hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                            Open report
                          </Link>
                          <button
                            type="button"
                            onClick={() => void removeScan(scan)}
                            disabled={deletingId !== null}
                            aria-label={`Delete scan for ${scan.hostname}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:bg-danger-soft hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {deletingId === scan.id ? <LoaderCircle size={14} className="animate-spin" /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 sm:px-5">
              <p className="text-[11px] text-muted">
                Showing {offset + 1}–{Math.min(offset + data.scans.length, data.pagination.total)} of {data.pagination.total}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
                  disabled={offset === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-[11px] font-semibold transition hover:bg-app disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowLeft size={13} /> Previous
                </button>
                <button
                  type="button"
                  onClick={() => setOffset((current) => current + PAGE_SIZE)}
                  disabled={offset + data.scans.length >= data.pagination.total}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-[11px] font-semibold transition hover:bg-app disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next <ArrowRight size={13} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex min-h-[300px] flex-col items-center justify-center px-5 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-app text-muted"><Search size={19} /></span>
            <h3 className="mt-4 text-sm font-semibold">{noSavedScans ? "No saved scans yet" : "No scans match your filters"}</h3>
            <p className="mt-1.5 max-w-sm text-xs leading-5 text-muted">
              {noSavedScans
                ? "Run a website scan to create a persistent report. Results will remain available after you refresh."
                : "Try another search term or status, or clear the current filters."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {hasFilters ? (
                <button
                  type="button"
                  onClick={() => { setSearch(""); setStatus("all"); setOffset(0); }}
                  className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold transition hover:bg-app"
                >
                  Clear filters
                </button>
              ) : null}
              <Link href="/scans/new" className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition hover:bg-indigo-500">
                Configure a scan <ScanLine size={14} />
              </Link>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
