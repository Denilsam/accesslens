export type CrawlPageStatus = "success" | "failed" | "blocked" | "skipped";

export type CrawlPageResult = {
  url: string;
  title: string | null;
  httpStatus: number | null;
  depth: number;
  status: CrawlPageStatus;
  message?: string;
};

export type CrawlResult = {
  startUrl: string;
  crawlerUserAgent: string;
  pages: CrawlPageResult[];
  summary: {
    succeeded: number;
    failed: number;
    blocked: number;
    skipped: number;
    ignoredLinks: number;
    truncated: boolean;
    durationMs: number;
  };
};

export type CrawlOptions = {
  url: string;
  maxPages: number;
  crawlDepth: number;
  includePatterns: string[];
  excludePatterns: string[];
};

export type ParsedDocument = {
  title: string | null;
  links: string[];
};

export type CrawlDocument = {
  url: URL;
  status: number;
  contentType: string;
  body: Buffer;
};

export type RobotsFetchResult = {
  status: number;
  body: Buffer;
};
