import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

const SCHEMA_VERSION = 1;
const DEFAULT_DATABASE_PATH = ".data/accesslens.sqlite";
const DATABASE_BUSY_TIMEOUT_MS = 5_000;

let sharedDatabase: DatabaseSync | undefined;

function isWithinDirectory(directory: string, target: string): boolean {
  const pathFromDirectory = relative(directory, target);
  return pathFromDirectory === "" ||
    (pathFromDirectory !== ".." &&
      !pathFromDirectory.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromDirectory));
}

export function getConfiguredDatabasePath(): string {
  const configuredPath = process.env.ACCESSLENS_DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH;
  if (configuredPath === ":memory:") {
    throw new Error("ACCESSLENS_DATABASE_PATH must refer to a file.");
  }

  const databasePath = resolve(process.cwd(), configuredPath);
  const publicDirectory = resolve(process.cwd(), "public");
  if (isWithinDirectory(publicDirectory, databasePath)) {
    throw new Error("The scan database must be stored outside the public directory.");
  }
  mkdirSync(dirname(databasePath), { recursive: true });

  const actualDatabasePath = existsSync(databasePath)
    ? realpathSync(databasePath)
    : resolve(realpathSync(dirname(databasePath)), basename(databasePath));
  const actualPublicDirectory = existsSync(publicDirectory)
    ? realpathSync(publicDirectory)
    : publicDirectory;
  if (isWithinDirectory(actualPublicDirectory, actualDatabasePath)) {
    throw new Error("The scan database must be stored outside the public directory.");
  }

  return databasePath;
}

function migrateDatabase(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const current = database.prepare(
    "SELECT MAX(version) AS version FROM schema_migrations",
  ).get();
  const currentVersion = typeof current?.version === "number" ? current.version : 0;
  if (currentVersion >= SCHEMA_VERSION) return;

  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(`
      CREATE TABLE scans (
        id TEXT PRIMARY KEY,
        website_url TEXT NOT NULL,
        hostname TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('completed', 'partial', 'failed')),
        started_at TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        max_pages INTEGER NOT NULL CHECK (max_pages > 0),
        crawl_depth INTEGER NOT NULL CHECK (crawl_depth > 0),
        pages_discovered INTEGER NOT NULL DEFAULT 0 CHECK (pages_discovered >= 0),
        pages_crawled INTEGER NOT NULL DEFAULT 0 CHECK (pages_crawled >= 0),
        crawl_failed_pages INTEGER NOT NULL DEFAULT 0 CHECK (crawl_failed_pages >= 0),
        blocked_pages INTEGER NOT NULL DEFAULT 0 CHECK (blocked_pages >= 0),
        skipped_pages INTEGER NOT NULL DEFAULT 0 CHECK (skipped_pages >= 0),
        ignored_links INTEGER NOT NULL DEFAULT 0 CHECK (ignored_links >= 0),
        pages_analyzed INTEGER NOT NULL DEFAULT 0 CHECK (pages_analyzed >= 0),
        analysis_failed_pages INTEGER NOT NULL DEFAULT 0 CHECK (analysis_failed_pages >= 0),
        total_violations INTEGER NOT NULL DEFAULT 0 CHECK (total_violations >= 0),
        critical_count INTEGER NOT NULL DEFAULT 0 CHECK (critical_count >= 0),
        serious_count INTEGER NOT NULL DEFAULT 0 CHECK (serious_count >= 0),
        moderate_count INTEGER NOT NULL DEFAULT 0 CHECK (moderate_count >= 0),
        minor_count INTEGER NOT NULL DEFAULT 0 CHECK (minor_count >= 0),
        affected_element_count INTEGER NOT NULL DEFAULT 0 CHECK (affected_element_count >= 0),
        passed_checks INTEGER NOT NULL DEFAULT 0 CHECK (passed_checks >= 0),
        incomplete_checks INTEGER NOT NULL DEFAULT 0 CHECK (incomplete_checks >= 0),
        crawl_duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (crawl_duration_ms >= 0),
        analysis_duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (analysis_duration_ms >= 0),
        crawl_truncated INTEGER NOT NULL DEFAULT 0 CHECK (crawl_truncated IN (0, 1)),
        analysis_truncated INTEGER NOT NULL DEFAULT 0 CHECK (analysis_truncated IN (0, 1)),
        crawler_user_agent TEXT NOT NULL,
        engine_version TEXT NOT NULL,
        analyzed_at TEXT NOT NULL
      );

      CREATE TABLE scan_pages (
        id TEXT PRIMARY KEY,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK (position >= 0),
        url TEXT NOT NULL,
        title TEXT,
        http_status INTEGER,
        depth INTEGER NOT NULL CHECK (depth >= 0),
        crawl_status TEXT NOT NULL CHECK (crawl_status IN ('success', 'failed', 'blocked', 'skipped')),
        crawl_message TEXT,
        analysis_status TEXT NOT NULL CHECK (analysis_status IN ('analyzed', 'failed', 'not-analyzed')),
        analysis_message TEXT,
        analyzed_at TEXT,
        violation_count INTEGER NOT NULL DEFAULT 0 CHECK (violation_count >= 0),
        critical_count INTEGER NOT NULL DEFAULT 0 CHECK (critical_count >= 0),
        serious_count INTEGER NOT NULL DEFAULT 0 CHECK (serious_count >= 0),
        moderate_count INTEGER NOT NULL DEFAULT 0 CHECK (moderate_count >= 0),
        minor_count INTEGER NOT NULL DEFAULT 0 CHECK (minor_count >= 0),
        affected_element_count INTEGER NOT NULL DEFAULT 0 CHECK (affected_element_count >= 0),
        incomplete_count INTEGER NOT NULL DEFAULT 0 CHECK (incomplete_count >= 0),
        pass_count INTEGER NOT NULL DEFAULT 0 CHECK (pass_count >= 0),
        analysis_truncated INTEGER NOT NULL DEFAULT 0 CHECK (analysis_truncated IN (0, 1)),
        UNIQUE (scan_id, position),
        UNIQUE (scan_id, url)
      );

      CREATE TABLE accessibility_findings (
        id TEXT PRIMARY KEY,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        scan_page_id TEXT NOT NULL REFERENCES scan_pages(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK (position >= 0),
        rule_id TEXT NOT NULL,
        description TEXT NOT NULL,
        impact TEXT CHECK (impact IS NULL OR impact IN ('critical', 'serious', 'moderate', 'minor')),
        severity TEXT NOT NULL CHECK (severity IN ('Critical', 'Serious', 'Moderate', 'Minor')),
        wcag_tags_json TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        affected_element_count INTEGER NOT NULL CHECK (affected_element_count >= 0),
        nodes_json TEXT NOT NULL,
        nodes_truncated INTEGER NOT NULL CHECK (nodes_truncated IN (0, 1)),
        help TEXT NOT NULL,
        help_url TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        analyzed_at TEXT NOT NULL,
        UNIQUE (scan_page_id, rule_id)
      );

      CREATE TABLE scan_checks (
        id TEXT PRIMARY KEY,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        scan_page_id TEXT NOT NULL REFERENCES scan_pages(id) ON DELETE CASCADE,
        check_type TEXT NOT NULL CHECK (check_type IN ('passed', 'incomplete')),
        position INTEGER NOT NULL CHECK (position >= 0),
        rule_id TEXT NOT NULL,
        description TEXT NOT NULL,
        impact TEXT CHECK (impact IS NULL OR impact IN ('critical', 'serious', 'moderate', 'minor')),
        tags_json TEXT NOT NULL,
        wcag_tags_json TEXT NOT NULL,
        affected_element_count INTEGER NOT NULL CHECK (affected_element_count >= 0),
        nodes_json TEXT NOT NULL,
        nodes_truncated INTEGER NOT NULL CHECK (nodes_truncated IN (0, 1)),
        help TEXT NOT NULL,
        help_url TEXT NOT NULL,
        UNIQUE (scan_page_id, check_type, rule_id)
      );

      CREATE INDEX idx_scans_started_at ON scans(started_at DESC);
      CREATE INDEX idx_scans_hostname_started ON scans(hostname, started_at DESC);
      CREATE INDEX idx_scans_status_started ON scans(status, started_at DESC);
      CREATE INDEX idx_scan_pages_scan_position ON scan_pages(scan_id, position);
      CREATE INDEX idx_findings_scan_page_position ON accessibility_findings(scan_id, scan_page_id, position);
      CREATE INDEX idx_findings_scan_severity ON accessibility_findings(scan_id, severity);
      CREATE INDEX idx_checks_scan_page_type ON scan_checks(scan_id, scan_page_id, check_type, position);
    `);
    database.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
      SCHEMA_VERSION,
      new Date().toISOString(),
    );
    database.exec("COMMIT");
  } catch (error) {
    if (database.isTransaction) database.exec("ROLLBACK");
    throw error;
  }
}

export function createDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path, {
    timeout: DATABASE_BUSY_TIMEOUT_MS,
    enableForeignKeyConstraints: true,
    allowExtension: false,
  });
  database.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") database.exec("PRAGMA journal_mode = WAL");
  database.exec("PRAGMA synchronous = NORMAL");
  migrateDatabase(database);
  return database;
}

export function getDatabase(): DatabaseSync {
  if (!sharedDatabase || !sharedDatabase.isOpen) {
    sharedDatabase = createDatabase(getConfiguredDatabasePath());
  }
  return sharedDatabase;
}
