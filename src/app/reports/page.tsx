import type { Metadata } from "next";
import { ReportsPage } from "@/components/reports/reports-page";
import { getScan, listScans } from "@/lib/server/persistence";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default function ReportsRoute() {
  const recentScans = listScans({ limit: 25, offset: 0 }).scans;
  const latestScan = recentScans[0] ? getScan(recentScans[0].id) : null;
  return <ReportsPage scan={latestScan} history={recentScans} />;
}
