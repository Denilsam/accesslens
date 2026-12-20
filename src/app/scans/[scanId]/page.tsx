import { notFound } from "next/navigation";
import { ReportsPage } from "@/components/reports/reports-page";
import { getScan, isValidScanId } from "@/lib/server/persistence";

export const dynamic = "force-dynamic";

type ScanDetailRouteProps = {
  params: Promise<{ scanId: string }>;
};

export default async function ScanDetailRoute({ params }: ScanDetailRouteProps) {
  const { scanId } = await params;
  if (!isValidScanId(scanId)) notFound();
  const scan = getScan(scanId);
  if (!scan) notFound();
  return <ReportsPage scan={scan} detailPage />;
}
