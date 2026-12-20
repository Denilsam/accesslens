import { NextResponse } from "next/server";
import { getScan, isValidScanId } from "@/lib/server/persistence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FindingsRouteContext = {
  params: Promise<{ scanId: string }>;
};

export async function GET(_request: Request, context: FindingsRouteContext) {
  const { scanId } = await context.params;
  if (!isValidScanId(scanId)) {
    return NextResponse.json({ error: { message: "The scan ID is invalid." } }, { status: 400 });
  }

  try {
    const scan = getScan(scanId);
    if (!scan) return NextResponse.json({ error: { message: "Scan not found." } }, { status: 404 });
    return NextResponse.json({
      scanId,
      summary: scan.result.accessibility.summary,
      pages: scan.result.accessibility.pages,
    });
  } catch (error) {
    console.error("Could not retrieve scan findings.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "Scan findings are temporarily unavailable." } },
      { status: 500 },
    );
  }
}
