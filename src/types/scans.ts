import type { AccessibilityScanResult } from "./accessibility";
import type { IssueSeverity } from "./dashboard";

export type PersistedScanStatus = "completed" | "partial" | "failed";

export type ScanSummaryRecord = {
  id: string;
  websiteUrl: string;
  hostname: string;
  status: PersistedScanStatus;
  startedAt: string;
  completedAt: string;
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesAnalyzed: number;
  totalViolations: number;
  severityCounts: Record<IssueSeverity, number>;
  passedChecks: number;
  incompleteChecks: number;
  failedPages: number;
};

export type ScanRecord = ScanSummaryRecord & {
  blockedPages: number;
  skippedPages: number;
  ignoredLinks: number;
  affectedElementCount: number;
  crawlDurationMs: number;
  analysisDurationMs: number;
  crawlTruncated: boolean;
  analysisTruncated: boolean;
  crawlerUserAgent: string;
  engineVersion: string;
  analyzedAt: string;
  maxPages: number;
  crawlDepth: number;
};

export type ScanDetailsResponse = {
  scan: ScanRecord;
  result: AccessibilityScanResult;
};

export type ScanListResponse = {
  scans: ScanSummaryRecord[];
  pagination: {
    offset: number;
    limit: number;
    total: number;
  };
  totals: {
    scans: number;
    websites: number;
  };
};
