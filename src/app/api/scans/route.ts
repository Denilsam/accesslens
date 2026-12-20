import { NextResponse } from "next/server";
import { listScans } from "@/lib/server/persistence";
import type { PersistedScanStatus } from "@/types/scans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const scanStatuses: PersistedScanStatus[] = ["completed", "partial", "failed"];

class QueryError extends Error {}

function parseIntegerParameter(
  parameters: URLSearchParams,
  name: string,
  defaultValue: number,
  minimum: number,
  maximum: number,
): number {
  const raw = parameters.get(name);
  if (raw === null) return defaultValue;
  if (!/^\d+$/.test(raw)) throw new QueryError(`The ${name} parameter must be a whole number.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new QueryError(`The ${name} parameter is outside the allowed range.`);
  }
  return value;
}

export async function GET(request: Request) {
  const parameters = new URL(request.url).searchParams;
  try {
    const limit = parseIntegerParameter(parameters, "limit", 25, 1, 100);
    const offset = parseIntegerParameter(parameters, "offset", 0, 0, 1_000_000);
    const search = parameters.get("search")?.trim() ?? "";
    if (search.length > 200) throw new QueryError("Search text must be 200 characters or fewer.");
    const rawStatus = parameters.get("status") ?? "";
    if (rawStatus && !scanStatuses.includes(rawStatus as PersistedScanStatus)) {
      throw new QueryError("The status filter is invalid.");
    }

    return NextResponse.json(listScans({
      limit,
      offset,
      search,
      status: rawStatus ? rawStatus as PersistedScanStatus : undefined,
    }));
  } catch (error) {
    if (error instanceof QueryError) {
      return NextResponse.json({ error: { message: error.message } }, { status: 400 });
    }
    console.error("Could not retrieve scan history.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "Scan history is temporarily unavailable." } },
      { status: 500 },
    );
  }
}
