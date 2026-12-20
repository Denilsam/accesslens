import { NextResponse } from "next/server";
import { deleteScan, getScan, isValidScanId } from "@/lib/server/persistence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ScanRouteContext = {
  params: Promise<{ scanId: string }>;
};

async function getScanId(context: ScanRouteContext): Promise<string | null> {
  const { scanId } = await context.params;
  return isValidScanId(scanId) ? scanId : null;
}

export async function GET(_request: Request, context: ScanRouteContext) {
  const scanId = await getScanId(context);
  if (!scanId) {
    return NextResponse.json({ error: { message: "The scan ID is invalid." } }, { status: 400 });
  }

  try {
    const scan = getScan(scanId);
    if (!scan) return NextResponse.json({ error: { message: "Scan not found." } }, { status: 404 });
    return NextResponse.json(scan);
  } catch (error) {
    console.error("Could not retrieve scan details.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "Scan details are temporarily unavailable." } },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, context: ScanRouteContext) {
  const scanId = await getScanId(context);
  if (!scanId) {
    return NextResponse.json({ error: { message: "The scan ID is invalid." } }, { status: 400 });
  }

  try {
    if (!deleteScan(scanId)) {
      return NextResponse.json({ error: { message: "Scan not found." } }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, scanId });
  } catch (error) {
    console.error("Could not delete scan.", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json(
      { error: { message: "The scan could not be deleted." } },
      { status: 500 },
    );
  }
}
