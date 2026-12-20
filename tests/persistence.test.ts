import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabase, getConfiguredDatabasePath } from "../src/lib/server/persistence/database";
import { createScanStore, isValidScanId } from "../src/lib/server/persistence/scan-store";
import type {
  AccessibilityFinding,
  AccessibilityPageAnalysis,
  AccessibilityRuleCheck,
  AccessibilityScanResult,
} from "../src/types/accessibility";

const temporaryDirectory = mkdtempSync(join(tmpdir(), "accesslens-scan-store-"));
const startedAt = "2026-01-02T03:04:05.000Z";
const completedAt = "2026-01-02T03:05:06.000Z";
const analyzedAt = "2026-01-02T03:05:00.000Z";

after(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

function openTestDatabase(): ReturnType<typeof createDatabase> {
  return createDatabase(join(temporaryDirectory, `${randomUUID()}.sqlite`));
}

function check(ruleId: string): AccessibilityRuleCheck {
  return {
    ruleId,
    description: `${ruleId} description`,
    help: `${ruleId} help`,
    helpUrl: `https://example.test/help/${ruleId}`,
    impact: "minor",
    tags: ["wcag2a", "best-practice"],
    wcagTags: ["wcag2a"],
    affectedElementCount: 1,
    nodes: [{ selectors: [".target"], html: "<div class=\"target\"></div>", failureSummary: null }],
    nodesTruncated: false,
  };
}

function finding(): AccessibilityFinding {
  return {
    ...check("image-alt"),
    id: "https://example.test/::image-alt",
    pageUrl: "https://example.test/",
    severity: "Critical",
    analyzedAt,
    recommendation: "Provide text alternatives.",
    impact: "critical",
  };
}

function analyzedPage(): AccessibilityPageAnalysis {
  return {
    pageUrl: "https://example.test/",
    title: "Example test",
    status: "analyzed",
    analyzedAt,
    violations: [finding()],
    incomplete: [check("color-contrast")],
    passes: [check("document-title")],
    violationCount: 1,
    severityCounts: { Critical: 1, Serious: 0, Moderate: 0, Minor: 0 },
    incompleteCount: 1,
    passCount: 1,
    affectedElementCount: 1,
    truncated: false,
  };
}

function makeResult(partial = false): AccessibilityScanResult {
  const pages = partial
    ? [
        { url: "https://example.test/", title: "Example test", httpStatus: 200, depth: 0, status: "success" as const },
        { url: "https://example.test/broken", title: null, httpStatus: 500, depth: 1, status: "failed" as const, message: "The page returned an error." },
      ]
    : [
        { url: "https://example.test/", title: "Example test", httpStatus: 200, depth: 0, status: "success" as const },
        { url: "https://example.test/blocked", title: null, httpStatus: 403, depth: 1, status: "blocked" as const, message: "Robots policy disallowed this page." },
      ];
  const pageAnalysis: AccessibilityPageAnalysis = partial
    ? {
        ...analyzedPage(),
        status: "failed",
        message: "Accessibility analysis timed out for this page.",
        violations: [],
        incomplete: [],
        passes: [],
        violationCount: 0,
        severityCounts: { Critical: 0, Serious: 0, Moderate: 0, Minor: 0 },
        incompleteCount: 0,
        passCount: 0,
        affectedElementCount: 0,
      }
    : analyzedPage();

  return {
    startUrl: "https://example.test/",
    crawlerUserAgent: "AccessLensTest/1.0",
    pages,
    summary: {
      succeeded: 1,
      failed: Number(partial),
      blocked: Number(!partial),
      skipped: 0,
      ignoredLinks: 2,
      truncated: false,
      durationMs: 1_234,
    },
    accessibility: {
      engine: "axe-core",
      engineVersion: "4.14.1",
      analyzedAt,
      pages: [pageAnalysis],
      summary: {
        pagesAnalyzed: Number(!partial),
        pagesFailed: Number(partial),
        violationCount: Number(!partial),
        severityCounts: {
          Critical: Number(!partial),
          Serious: 0,
          Moderate: 0,
          Minor: 0,
        },
        affectedElementCount: Number(!partial),
        incompleteCount: Number(!partial),
        passCount: Number(!partial),
        truncated: false,
        durationMs: 567,
      },
    },
  };
}

function saveTestScan(database: ReturnType<typeof createDatabase>, result = makeResult()): string {
  return createScanStore(database).saveScan({
    result,
    startedAt,
    completedAt,
    maxPages: 10,
    crawlDepth: 3,
  });
}

test("initializes schema and returns empty scan history", () => {
  const database = openTestDatabase();
  try {
    const tables = database.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    ).all().map((row) => row.name);
    assert.deepEqual(tables, [
      "accessibility_findings",
      "scan_checks",
      "scan_pages",
      "scans",
      "schema_migrations",
    ]);
    assert.deepEqual(createScanStore(database).listScans({ limit: 25, offset: 0 }), {
      scans: [],
      pagination: { offset: 0, limit: 25, total: 0 },
      totals: { scans: 0, websites: 0 },
    });
  } finally {
    database.close();
  }
});

test("saves scan pages, findings, passed and incomplete checks, and lists filtered scans", () => {
  const database = openTestDatabase();
  try {
    const store = createScanStore(database);
    const scanId = saveTestScan(database);
    const details = store.getScan(scanId);
    assert.ok(details);
    assert.equal(details.scan.status, "completed");
    assert.equal(details.scan.pagesDiscovered, 2);
    assert.equal(details.scan.pagesCrawled, 1);
    assert.equal(details.scan.pagesAnalyzed, 1);
    assert.equal(details.scan.totalViolations, 1);
    assert.deepEqual(details.scan.severityCounts, { Critical: 1, Serious: 0, Moderate: 0, Minor: 0 });
    assert.equal(details.scan.passedChecks, 1);
    assert.equal(details.scan.incompleteChecks, 1);
    assert.equal(details.result.pages[1].status, "blocked");
    assert.equal(details.result.accessibility.pages[0].violations[0].ruleId, "image-alt");
    assert.equal(details.result.accessibility.pages[0].violations[0].nodes[0].html, "<div class=\"target\"></div>");
    assert.equal(details.result.accessibility.pages[0].incomplete[0].ruleId, "color-contrast");
    assert.equal(details.result.accessibility.pages[0].passes[0].ruleId, "document-title");

    const list = store.listScans({ limit: 10, offset: 0, search: "example.test", status: "completed" });
    assert.equal(list.pagination.total, 1);
    assert.equal(list.scans[0].id, scanId);
    assert.equal(list.totals.websites, 1);
  } finally {
    database.close();
  }
});

test("keeps partial crawl and analysis failures instead of reporting success", () => {
  const database = openTestDatabase();
  try {
    const store = createScanStore(database);
    const scanId = saveTestScan(database, makeResult(true));
    const details = store.getScan(scanId);
    assert.ok(details);
    assert.equal(details.scan.status, "partial");
    assert.equal(details.scan.failedPages, 2);
    assert.equal(details.scan.pagesAnalyzed, 0);
    assert.equal(details.result.pages[1].status, "failed");
    assert.equal(details.result.accessibility.pages[0].status, "failed");
    assert.equal(details.result.accessibility.summary.pagesFailed, 1);
  } finally {
    database.close();
  }
});

test("persists results across a database close and reopen", () => {
  const databasePath = join(temporaryDirectory, `${randomUUID()}.sqlite`);
  const firstDatabase = createDatabase(databasePath);
  const scanId = saveTestScan(firstDatabase);
  firstDatabase.close();

  const reopenedDatabase = createDatabase(databasePath);
  try {
    const persisted = createScanStore(reopenedDatabase).getScan(scanId);
    assert.ok(persisted);
    assert.equal(persisted.scan.websiteUrl, "https://example.test/");
    assert.equal(persisted.result.accessibility.summary.violationCount, 1);
  } finally {
    reopenedDatabase.close();
  }
});

test("deletes scans and cascades to pages, findings, and check summaries", () => {
  const database = openTestDatabase();
  try {
    const store = createScanStore(database);
    const scanId = saveTestScan(database);
    for (const table of ["scan_pages", "accessibility_findings", "scan_checks"]) {
      const count = database.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE scan_id = ?`).get(scanId);
      const expected = table === "accessibility_findings" ? 1 : 2;
      assert.equal(count?.count, expected);
    }

    assert.equal(store.deleteScan(scanId), true);
    assert.equal(store.deleteScan(scanId), false);
    for (const table of ["scans", "scan_pages", "accessibility_findings", "scan_checks"]) {
      const count = database.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${table === "scans" ? "id" : "scan_id"} = ?`).get(scanId);
      assert.equal(count?.count, 0);
    }
  } finally {
    database.close();
  }
});

test("rolls back all scan rows if a related page insert fails", () => {
  const database = openTestDatabase();
  try {
    const duplicatePageResult = makeResult();
    duplicatePageResult.pages.push({ ...duplicatePageResult.pages[0] });
    assert.throws(() => saveTestScan(database, duplicatePageResult));
    const count = database.prepare("SELECT COUNT(*) AS count FROM scans").get();
    assert.equal(count?.count, 0);
  } finally {
    database.close();
  }
});

test("validates scan identifiers and rejects database paths under public", () => {
  assert.equal(isValidScanId(randomUUID()), true);
  assert.equal(isValidScanId("../accesslens.sqlite"), false);
  assert.equal(isValidScanId("not-a-uuid"), false);

  const previous = process.env.ACCESSLENS_DATABASE_PATH;
  try {
    process.env.ACCESSLENS_DATABASE_PATH = join(process.cwd(), "public", "private.sqlite");
    assert.throws(() => getConfiguredDatabasePath(), /outside the public directory/);
  } finally {
    if (previous === undefined) delete process.env.ACCESSLENS_DATABASE_PATH;
    else process.env.ACCESSLENS_DATABASE_PATH = previous;
  }
});
