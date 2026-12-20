import { ScansPage } from "@/components/scans/scans-page";

type ScansRouteProps = {
  searchParams: Promise<{ search?: string }>;
};

export default async function ScansRoute({ searchParams }: ScansRouteProps) {
  const { search = "" } = await searchParams;
  return <ScansPage initialSearch={search} />;
}
