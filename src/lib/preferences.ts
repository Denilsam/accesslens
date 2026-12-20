import { MAX_CRAWL_DEPTH, MAX_CRAWL_PAGES } from "@/lib/server/crawler/crawl-limits";

export const preferencesStorageKey = "accesslens-preferences";

export type SavedScanDefaults = {
  maxPages: number;
  crawlDepth: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseSavedScanDefaults(raw: string): SavedScanDefaults {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new Error("Saved preferences are not in the expected format.");

  const { maxPages, crawlDepth } = parsed;
  if (typeof maxPages !== "number" || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_CRAWL_PAGES) {
    throw new Error("Saved maximum page count is invalid.");
  }
  if (typeof crawlDepth !== "number" || !Number.isInteger(crawlDepth) || crawlDepth < 1 || crawlDepth > MAX_CRAWL_DEPTH) {
    throw new Error("Saved crawl depth is invalid.");
  }

  return { maxPages, crawlDepth };
}
