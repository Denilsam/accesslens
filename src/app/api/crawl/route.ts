import { NextResponse } from "next/server";
import {
  MAX_REQUEST_BODY_BYTES,
  validateCrawlLimits,
  validateUrlPatterns,
} from "@/lib/server/crawler/crawl-limits";
import { isCrawlApiEnabled } from "@/lib/server/crawler/crawl-api-access";
import { crawlWebsite, CrawlStartError } from "@/lib/server/crawler/crawler";
import { saveScan } from "@/lib/server/persistence";
import type { CrawlOptions } from "@/lib/server/crawler/crawl-types";
import type { AccessibilityScanResult } from "@/types/accessibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

class RequestError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new RequestError("Content-Type must be application/json.");
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    throw new RequestError("The request body is too large.", 413);
  }

  if (!request.body) throw new RequestError("A JSON request body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel();
        throw new RequestError("The request body is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8")) as unknown;
  } catch {
    throw new RequestError("The request body must be valid JSON.");
  }
}

function parseCrawlOptions(body: unknown): CrawlOptions {
  if (!isRecord(body)) throw new RequestError("The request body must be a JSON object.");
  if (body.authorizationConfirmed !== true) {
    throw new RequestError("Confirm that you are authorized to crawl this website.");
  }
  if (typeof body.url !== "string") throw new RequestError("A website URL is required.");

  try {
    const limits = validateCrawlLimits(body.maxPages, body.crawlDepth);
    const includePatterns = validateUrlPatterns(body.includePatterns, "Include URL patterns");
    const excludePatterns = validateUrlPatterns(body.excludePatterns, "Exclude URL patterns");
    return {
      url: body.url,
      ...limits,
      includePatterns,
      excludePatterns,
    };
  } catch (error) {
    throw new RequestError(error instanceof Error ? error.message : "The crawl configuration is invalid.");
  }
}

let crawlInProgress = false;

export async function POST(request: Request) {
  if (!isCrawlApiEnabled()) {
    return NextResponse.json(
      { error: { message: "Website crawling is disabled in production by default." } },
      { status: 503 },
    );
  }

  let options: CrawlOptions;
  try {
    options = parseCrawlOptions(await readJsonBody(request));
  } catch (error) {
    if (error instanceof RequestError) {
      return NextResponse.json({ error: { message: error.message } }, { status: error.status });
    }
    return NextResponse.json({ error: { message: "The crawl request could not be read." } }, { status: 400 });
  }

  if (crawlInProgress) {
    return NextResponse.json(
      { error: { message: "A crawl is already running. Try again when it finishes." } },
      { status: 429 },
    );
  }

  crawlInProgress = true;
  const startedAt = new Date().toISOString();
  let result: AccessibilityScanResult;
  try {
    result = await crawlWebsite(options);
  } catch (error) {
    if (error instanceof CrawlStartError) {
      return NextResponse.json({ error: { message: error.message } }, { status: 400 });
    }
    console.error("Crawl request failed.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "The crawl could not be completed. Try again later." } },
      { status: 500 },
    );
  } finally {
    crawlInProgress = false;
  }

  try {
    const savedScanId = saveScan({
      result,
      startedAt,
      completedAt: new Date().toISOString(),
      maxPages: options.maxPages,
      crawlDepth: options.crawlDepth,
    });
    return NextResponse.json({ result, scanId: savedScanId });
  } catch (error) {
    console.error("Could not save crawl results.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "The scan finished, but its results could not be saved." } },
      { status: 500 },
    );
  }
}
