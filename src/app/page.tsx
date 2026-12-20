import { OverviewDashboard } from "@/components/dashboard/overview-dashboard";
import { getScan, listScans } from "@/lib/server/persistence";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const recent = listScans({ limit: 5, offset: 0 });
  const latestScan = recent.scans[0] ? getScan(recent.scans[0].id) : null;
  return (
    <OverviewDashboard
      totalScans={recent.totals.scans}
      websitesScanned={recent.totals.websites}
      recentScans={recent.scans}
      latestScan={latestScan}
    />
  );
}
