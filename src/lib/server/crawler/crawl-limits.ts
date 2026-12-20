export const MAX_CRAWL_PAGES = 50;
export const MAX_CRAWL_DEPTH = 5;
export const MAX_CRAWL_DURATION_MS = 60_000;
export const MAX_NAVIGATION_TIME_MS = 8_000;
export const DNS_RESOLUTION_TIMEOUT_MS = 4_000;
export const MAX_REDIRECTS = 5;
export const MAX_PAGE_RESPONSE_BYTES = 1_000_000;
export const MAX_ROBOTS_RESPONSE_BYTES = 256_000;
export const MAX_URL_LENGTH = 2_048;
export const MAX_URL_PATTERNS = 10;
export const MAX_URL_PATTERN_LENGTH = 128;
export const MAX_REQUEST_BODY_BYTES = 16_000;
export const MAX_LINKS_PER_PAGE = 500;
export const MAX_ROBOTS_RULES = 200;
export const MAX_ROBOTS_RULE_LENGTH = 512;

export type CrawlLimits = {
  maxPages: number;
  crawlDepth: number;
};

export function validateCrawlLimits(maxPages: unknown, crawlDepth: unknown): CrawlLimits {
  if (typeof maxPages !== "number" || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_CRAWL_PAGES) {
    throw new Error(`Maximum pages must be a whole number between 1 and ${MAX_CRAWL_PAGES}.`);
  }
  if (typeof crawlDepth !== "number" || !Number.isInteger(crawlDepth) || crawlDepth < 1 || crawlDepth > MAX_CRAWL_DEPTH) {
    throw new Error(`Crawl depth must be a whole number between 1 and ${MAX_CRAWL_DEPTH}.`);
  }
  return { maxPages, crawlDepth };
}

export function validateUrlPatterns(value: unknown, label: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_URL_PATTERNS) {
    throw new Error(`${label} must contain no more than ${MAX_URL_PATTERNS} patterns.`);
  }
  if (value.some((pattern) => typeof pattern !== "string" || pattern.length > MAX_URL_PATTERN_LENGTH)) {
    throw new Error(`${label} contains an invalid pattern.`);
  }
  return value.map((pattern) => pattern.trim()).filter(Boolean);
}
