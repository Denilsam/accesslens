export function isCrawlApiEnabled(
  nodeEnv = process.env.NODE_ENV,
  allowUnauthenticatedProduction = process.env.ACCESSLENS_ENABLE_UNAUTHENTICATED_CRAWL_API,
): boolean {
  return nodeEnv !== "production" || allowUnauthenticatedProduction === "true";
}
