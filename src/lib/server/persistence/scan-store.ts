import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AccessibilityFinding,
  AccessibilityPageAnalysis,
  AccessibilityRuleCheck,
  AccessibilityScanResult,
} from "../../../types/accessibility";
import type { IssueSeverity } from "../../../types/dashboard";
import type { CrawlPageStatus } from "../crawler/crawl-types";
import { getDatabase } from "./database";
export { isValidScanId } from "./scan-id";
import type {
  PersistedScanStatus,
  ScanDetailsResponse,
  ScanListResponse,
  ScanRecord,
  ScanSummaryRecord,
} from "../../../types/scans";

type SqliteRow = Record<string, unknown>;

const scanStatuses: PersistedScanStatus[] = ["completed", "partial", "failed"];

export type ScanListOptions = {
  limit: number;
  offset: number;
  search?: string;
  status?: PersistedScanStatus;
};

export type SaveScanInput = {
  result: AccessibilityScanResult;
  startedAt: string;
  completedAt: string;
  maxPages: number;
  crawlDepth: number;
};

function stringValue(row: SqliteRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error("Invalid text value in scan database.");
  return value;
}

function nullableStringValue(row: SqliteRow, key: string): string | null {
  const value = row[key];
  if (value === null) return null;
  if (typeof value !== "string") throw new Error("Invalid nullable text value in scan database.");
  return value;
}

function numberValue(row: SqliteRow, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error("Invalid integer value in scan database.");
  }
  return value;
}

function booleanValue(row: SqliteRow, key: string): boolean {
  return numberValue(row, key) === 1;
}

function jsonValue<T>(row: SqliteRow, key: string): T {
  return JSON.parse(stringValue(row, key)) as T;
}

function scanStatus(value: string): PersistedScanStatus {
  if (!scanStatuses.includes(value as PersistedScanStatus)) {
    throw new Error("Invalid scan status in scan database.");
  }
  return value as PersistedScanStatus;
}

function crawlStatus(value: string): CrawlPageStatus {
  if (value === "success" || value === "failed" || value === "blocked" || value === "skipped") return value;
  throw new Error("Invalid crawl status in scan database.");
}

function severityCounts(row: SqliteRow, prefix = ""): Record<IssueSeverity, number> {
  return {
    Critical: numberValue(row, `${prefix}critical_count`),
    Serious: numberValue(row, `${prefix}serious_count`),
    Moderate: numberValue(row, `${prefix}moderate_count`),
    Minor: numberValue(row, `${prefix}minor_count`),
  };
}

function toScanRecord(row: SqliteRow): ScanRecord {
  const failedPages = numberValue(row, "crawl_failed_pages") +
    numberValue(row, "analysis_failed_pages");
  return {
    id: stringValue(row, "id"),
    websiteUrl: stringValue(row, "website_url"),
    hostname: stringValue(row, "hostname"),
    status: scanStatus(stringValue(row, "status")),
    startedAt: stringValue(row, "started_at"),
    completedAt: stringValue(row, "completed_at"),
    pagesDiscovered: numberValue(row, "pages_discovered"),
    pagesCrawled: numberValue(row, "pages_crawled"),
    pagesAnalyzed: numberValue(row, "pages_analyzed"),
    totalViolations: numberValue(row, "total_violations"),
    severityCounts: severityCounts(row),
    passedChecks: numberValue(row, "passed_checks"),
    incompleteChecks: numberValue(row, "incomplete_checks"),
    failedPages,
    blockedPages: numberValue(row, "blocked_pages"),
    skippedPages: numberValue(row, "skipped_pages"),
    ignoredLinks: numberValue(row, "ignored_links"),
    affectedElementCount: numberValue(row, "affected_element_count"),
    crawlDurationMs: numberValue(row, "crawl_duration_ms"),
    analysisDurationMs: numberValue(row, "analysis_duration_ms"),
    crawlTruncated: booleanValue(row, "crawl_truncated"),
    analysisTruncated: booleanValue(row, "analysis_truncated"),
    crawlerUserAgent: stringValue(row, "crawler_user_agent"),
    engineVersion: stringValue(row, "engine_version"),
    analyzedAt: stringValue(row, "analyzed_at"),
    maxPages: numberValue(row, "max_pages"),
    crawlDepth: numberValue(row, "crawl_depth"),
  };
}

function toScanSummary(row: SqliteRow): ScanSummaryRecord {
  const scan = toScanRecord(row);
  return {
    id: scan.id,
    websiteUrl: scan.websiteUrl,
    hostname: scan.hostname,
    status: scan.status,
    startedAt: scan.startedAt,
    completedAt: scan.completedAt,
    pagesDiscovered: scan.pagesDiscovered,
    pagesCrawled: scan.pagesCrawled,
    pagesAnalyzed: scan.pagesAnalyzed,
    totalViolations: scan.totalViolations,
    severityCounts: scan.severityCounts,
    passedChecks: scan.passedChecks,
    incompleteChecks: scan.incompleteChecks,
    failedPages: scan.failedPages,
  };
}

function getScanStatus(result: AccessibilityScanResult): PersistedScanStatus {
  if (result.summary.succeeded === 0 && result.accessibility.summary.pagesAnalyzed === 0) return "failed";
  if (
    result.summary.failed > 0 ||
    result.accessibility.summary.pagesFailed > 0 ||
    result.summary.truncated ||
    result.accessibility.summary.truncated
  ) {
    return "partial";
  }
  return "completed";
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function mapFinding(row: SqliteRow, pageUrl: string): AccessibilityFinding {
  return {
    id: stringValue(row, "id"),
    pageUrl,
    ruleId: stringValue(row, "rule_id"),
    description: stringValue(row, "description"),
    impact: nullableStringValue(row, "impact") as AccessibilityFinding["impact"],
    severity: stringValue(row, "severity") as IssueSeverity,
    wcagTags: jsonValue<string[]>(row, "wcag_tags_json"),
    tags: jsonValue<string[]>(row, "tags_json"),
    affectedElementCount: numberValue(row, "affected_element_count"),
    nodes: jsonValue<AccessibilityFinding["nodes"]>(row, "nodes_json"),
    nodesTruncated: booleanValue(row, "nodes_truncated"),
    help: stringValue(row, "help"),
    helpUrl: stringValue(row, "help_url"),
    recommendation: stringValue(row, "recommendation"),
    analyzedAt: stringValue(row, "analyzed_at"),
  };
}

function mapRuleCheck(row: SqliteRow): AccessibilityRuleCheck {
  return {
    ruleId: stringValue(row, "rule_id"),
    description: stringValue(row, "description"),
    impact: nullableStringValue(row, "impact") as AccessibilityRuleCheck["impact"],
    tags: jsonValue<string[]>(row, "tags_json"),
    wcagTags: jsonValue<string[]>(row, "wcag_tags_json"),
    affectedElementCount: numberValue(row, "affected_element_count"),
    nodes: jsonValue<AccessibilityRuleCheck["nodes"]>(row, "nodes_json"),
    nodesTruncated: booleanValue(row, "nodes_truncated"),
    help: stringValue(row, "help"),
    helpUrl: stringValue(row, "help_url"),
  };
}

function mapPageAnalysis(
  page: SqliteRow,
  findings: AccessibilityFinding[],
  incomplete: AccessibilityRuleCheck[],
  passes: AccessibilityRuleCheck[],
): AccessibilityPageAnalysis {
  const status = stringValue(page, "analysis_status");
  const analysis: AccessibilityPageAnalysis = {
    pageUrl: stringValue(page, "url"),
    title: nullableStringValue(page, "title"),
    status: status === "failed" ? "failed" : "analyzed",
    analyzedAt: nullableStringValue(page, "analyzed_at") ?? "",
    violations: findings,
    incomplete,
    passes,
    violationCount: numberValue(page, "violation_count"),
    severityCounts: severityCounts(page),
    incompleteCount: numberValue(page, "incomplete_count"),
    passCount: numberValue(page, "pass_count"),
    affectedElementCount: numberValue(page, "affected_element_count"),
    truncated: booleanValue(page, "analysis_truncated"),
  };
  const message = nullableStringValue(page, "analysis_message");
  if (message) analysis.message = message;
  return analysis;
}

function loadScanDetails(database: DatabaseSync, scanId: string): ScanDetailsResponse | null {
  const row = database.prepare("SELECT * FROM scans WHERE id = ?").get(scanId);
  if (!row) return null;
  const scan = toScanRecord(row);
  const pageRows = database.prepare(
    "SELECT * FROM scan_pages WHERE scan_id = ? ORDER BY position",
  ).all(scanId);
  const pages = pageRows.map((page) => {
    const message = nullableStringValue(page, "crawl_message");
    return {
      url: stringValue(page, "url"),
      title: nullableStringValue(page, "title"),
      httpStatus: page.http_status === null ? null : numberValue(page, "http_status"),
      depth: numberValue(page, "depth"),
      status: crawlStatus(stringValue(page, "crawl_status")),
      ...(message === null ? {} : { message }),
    };
  });
  const accessibilityPages: AccessibilityPageAnalysis[] = [];

  for (const page of pageRows) {
    if (stringValue(page, "crawl_status") !== "success") continue;
    const pageId = stringValue(page, "id");
    const findingRows = database.prepare(
      "SELECT * FROM accessibility_findings WHERE scan_page_id = ? ORDER BY position",
    ).all(pageId);
    const checkRows = database.prepare(
      "SELECT * FROM scan_checks WHERE scan_page_id = ? ORDER BY position",
    ).all(pageId);
    const pageUrl = stringValue(page, "url");
    const findings = findingRows.map((finding) => mapFinding(finding, pageUrl));
    const incomplete = checkRows
      .filter((check) => stringValue(check, "check_type") === "incomplete")
      .map(mapRuleCheck);
    const passes = checkRows
      .filter((check) => stringValue(check, "check_type") === "passed")
      .map(mapRuleCheck);
    if (stringValue(page, "analysis_status") !== "not-analyzed") {
      accessibilityPages.push(mapPageAnalysis(page, findings, incomplete, passes));
    }
  }

  const crawlFailedPages = database.prepare(
    "SELECT crawl_failed_pages FROM scans WHERE id = ?",
  ).get(scanId);
  if (!crawlFailedPages) return null;

  const result: AccessibilityScanResult = {
    startUrl: scan.websiteUrl,
    crawlerUserAgent: scan.crawlerUserAgent,
    pages,
    summary: {
      succeeded: scan.pagesCrawled,
      failed: numberValue(crawlFailedPages, "crawl_failed_pages"),
      blocked: scan.blockedPages,
      skipped: scan.skippedPages,
      ignoredLinks: scan.ignoredLinks,
      truncated: scan.crawlTruncated,
      durationMs: scan.crawlDurationMs,
    },
    accessibility: {
      engine: "axe-core",
      engineVersion: scan.engineVersion,
      analyzedAt: scan.analyzedAt,
      pages: accessibilityPages,
      summary: {
        pagesAnalyzed: scan.pagesAnalyzed,
        pagesFailed: scan.failedPages - numberValue(crawlFailedPages, "crawl_failed_pages"),
        violationCount: scan.totalViolations,
        severityCounts: scan.severityCounts,
        affectedElementCount: scan.affectedElementCount,
        incompleteCount: scan.incompleteChecks,
        passCount: scan.passedChecks,
        truncated: scan.analysisTruncated,
        durationMs: scan.analysisDurationMs,
      },
    },
  };

  return { scan, result };
}

function insertCheck(
  statement: ReturnType<DatabaseSync["prepare"]>,
  scanId: string,
  pageId: string,
  checkType: "passed" | "incomplete",
  check: AccessibilityRuleCheck,
  position: number,
): void {
  statement.run(
    randomUUID(),
    scanId,
    pageId,
    checkType,
    position,
    check.ruleId,
    check.description,
    check.impact,
    json(check.tags),
    json(check.wcagTags),
    check.affectedElementCount,
    json(check.nodes),
    Number(check.nodesTruncated),
    check.help,
    check.helpUrl,
  );
}

export function createScanStore(database: DatabaseSync = getDatabase()) {
  return {
    saveScan(input: SaveScanInput): string {
      const { result } = input;
      const scanId = randomUUID();
      const hostname = new URL(result.startUrl).hostname;
      const status = getScanStatus(result);
      const summary = result.accessibility.summary;
      const crawlSummary = result.summary;
      const pageAnalyses = new Map(result.accessibility.pages.map((page) => [page.pageUrl, page]));
      const analysisFailedPages = summary.pagesFailed;
      const scanInsert = database.prepare(`
        INSERT INTO scans (
          id, website_url, hostname, status, started_at, completed_at, max_pages, crawl_depth,
          pages_discovered, pages_crawled, crawl_failed_pages, blocked_pages, skipped_pages, ignored_links,
          pages_analyzed, analysis_failed_pages, total_violations, critical_count, serious_count,
          moderate_count, minor_count, affected_element_count, passed_checks, incomplete_checks,
          crawl_duration_ms, analysis_duration_ms, crawl_truncated, analysis_truncated,
          crawler_user_agent, engine_version, analyzed_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )
      `);
      const pageInsert = database.prepare(`
        INSERT INTO scan_pages (
          id, scan_id, position, url, title, http_status, depth, crawl_status, crawl_message,
          analysis_status, analysis_message, analyzed_at, violation_count, critical_count,
          serious_count, moderate_count, minor_count, affected_element_count, incomplete_count,
          pass_count, analysis_truncated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const findingInsert = database.prepare(`
        INSERT INTO accessibility_findings (
          id, scan_id, scan_page_id, position, rule_id, description, impact, severity, wcag_tags_json,
          tags_json, affected_element_count, nodes_json, nodes_truncated, help, help_url,
          recommendation, analyzed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const checkInsert = database.prepare(`
        INSERT INTO scan_checks (
          id, scan_id, scan_page_id, check_type, position, rule_id, description, impact, tags_json,
          wcag_tags_json, affected_element_count, nodes_json, nodes_truncated, help, help_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      database.exec("BEGIN IMMEDIATE");
      try {
        scanInsert.run(
          scanId,
          result.startUrl,
          hostname,
          status,
          input.startedAt,
          input.completedAt,
          input.maxPages,
          input.crawlDepth,
          result.pages.length,
          crawlSummary.succeeded,
          crawlSummary.failed,
          crawlSummary.blocked,
          crawlSummary.skipped,
          crawlSummary.ignoredLinks,
          summary.pagesAnalyzed,
          analysisFailedPages,
          summary.violationCount,
          summary.severityCounts.Critical,
          summary.severityCounts.Serious,
          summary.severityCounts.Moderate,
          summary.severityCounts.Minor,
          summary.affectedElementCount,
          summary.passCount,
          summary.incompleteCount,
          crawlSummary.durationMs,
          summary.durationMs,
          Number(crawlSummary.truncated),
          Number(summary.truncated),
          result.crawlerUserAgent,
          result.accessibility.engineVersion,
          result.accessibility.analyzedAt,
        );

        result.pages.forEach((crawlPage, position) => {
          const analysis = pageAnalyses.get(crawlPage.url);
          const pageId = randomUUID();
          const pageAnalysisStatus = crawlPage.status !== "success"
            ? "not-analyzed"
            : analysis?.status ?? "failed";
          const counts = analysis?.severityCounts ?? {
            Critical: 0,
            Serious: 0,
            Moderate: 0,
            Minor: 0,
          };

          pageInsert.run(
            pageId,
            scanId,
            position,
            crawlPage.url,
            crawlPage.title,
            crawlPage.httpStatus,
            crawlPage.depth,
            crawlPage.status,
            crawlPage.message ?? null,
            pageAnalysisStatus,
            analysis?.message ?? (crawlPage.status === "success" && !analysis ? "No accessibility analysis result was returned." : null),
            analysis?.analyzedAt ?? null,
            analysis?.violationCount ?? 0,
            counts.Critical,
            counts.Serious,
            counts.Moderate,
            counts.Minor,
            analysis?.affectedElementCount ?? 0,
            analysis?.incompleteCount ?? 0,
            analysis?.passCount ?? 0,
            Number(analysis?.truncated ?? false),
          );

          if (!analysis) return;
          analysis.violations.forEach((finding: AccessibilityFinding, findingPosition) => {
            findingInsert.run(
              randomUUID(),
              scanId,
              pageId,
              findingPosition,
              finding.ruleId,
              finding.description,
              finding.impact,
              finding.severity,
              json(finding.wcagTags),
              json(finding.tags),
              finding.affectedElementCount,
              json(finding.nodes),
              Number(finding.nodesTruncated),
              finding.help,
              finding.helpUrl,
              finding.recommendation,
              finding.analyzedAt,
            );
          });
          analysis.incomplete.forEach((check, checkPosition) => {
            insertCheck(checkInsert, scanId, pageId, "incomplete", check, checkPosition);
          });
          analysis.passes.forEach((check, checkPosition) => {
            insertCheck(checkInsert, scanId, pageId, "passed", check, checkPosition);
          });
        });
        database.exec("COMMIT");
      } catch (error) {
        if (database.isTransaction) database.exec("ROLLBACK");
        throw error;
      }

      return scanId;
    },

    listScans(options: ScanListOptions): ScanListResponse {
      const conditions: string[] = [];
      const parameters: (string | number)[] = [];
      if (options.search) {
        conditions.push("(instr(lower(website_url), lower(?)) > 0 OR instr(lower(hostname), lower(?)) > 0)");
        parameters.push(options.search, options.search);
      }
      if (options.status) {
        conditions.push("status = ?");
        parameters.push(options.status);
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const paginationValues: (string | number)[] = [...parameters, options.limit, options.offset];
      const rows = database.prepare(
        `SELECT * FROM scans ${where} ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?`,
      ).all(...paginationValues);
      const filteredCount = database.prepare(
        `SELECT COUNT(*) AS count FROM scans ${where}`,
      ).get(...parameters);
      const totals = database.prepare(
        "SELECT COUNT(*) AS scans, COUNT(DISTINCT hostname) AS websites FROM scans",
      ).get();
      if (!filteredCount || !totals) throw new Error("Could not read scan totals.");
      return {
        scans: rows.map(toScanSummary),
        pagination: {
          offset: options.offset,
          limit: options.limit,
          total: numberValue(filteredCount, "count"),
        },
        totals: {
          scans: numberValue(totals, "scans"),
          websites: numberValue(totals, "websites"),
        },
      };
    },

    getScan(scanId: string): ScanDetailsResponse | null {
      return loadScanDetails(database, scanId);
    },

    deleteScan(scanId: string): boolean {
      const result = database.prepare("DELETE FROM scans WHERE id = ?").run(scanId);
      return Number(result.changes) > 0;
    },
  };
}

export function saveScan(input: SaveScanInput): string {
  return createScanStore().saveScan(input);
}

export function listScans(options: ScanListOptions): ScanListResponse {
  return createScanStore().listScans(options);
}

export function getScan(scanId: string): ScanDetailsResponse | null {
  return createScanStore().getScan(scanId);
}

export function deleteScan(scanId: string): boolean {
  return createScanStore().deleteScan(scanId);
}
