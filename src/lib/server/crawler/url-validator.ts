import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { DNS_RESOLUTION_TIMEOUT_MS, MAX_URL_LENGTH } from "./crawl-limits";

export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

export type ValidatedDestination = {
  url: URL;
  address: string;
  family: 4 | 6;
};

export type AddressResolver = (hostname: string) => Promise<ResolvedAddress[]>;

const blockedIpv4 = new BlockList();
const blockedIpv4Ranges: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
blockedIpv4Ranges.forEach(([network, prefix]) => blockedIpv4.addSubnet(network, prefix, "ipv4"));

const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");
const blockedIpv6 = new BlockList();
const blockedIpv6Ranges: readonly [string, number][] = [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
];
blockedIpv6Ranges.forEach(([network, prefix]) => blockedIpv6.addSubnet(network, prefix, "ipv6"));

const blockedHostSuffixes = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".home.arpa",
  ".test",
  ".invalid",
  ".example",
  ".onion",
  ".arpa",
];

const metadataHosts = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.azure.internal",
  "instance-data.ec2.internal",
]);

export function normalizeHostname(hostname: string): string {
  const withoutBrackets = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
  return withoutBrackets.replace(/\.$/, "").toLowerCase();
}

export function isPublicIpAddress(address: string): boolean {
  const normalized = normalizeHostname(address);
  const family = isIP(normalized);
  if (family === 4) return !blockedIpv4.check(normalized, "ipv4");
  if (family === 6) return publicIpv6.check(normalized, "ipv6") && !blockedIpv6.check(normalized, "ipv6");
  return false;
}

function assertPublicHostname(hostname: string): void {
  const normalized = normalizeHostname(hostname);
  if (!normalized || normalized.includes("%") || metadataHosts.has(normalized)) {
    throw new Error("The requested destination is not allowed.");
  }

  const family = isIP(normalized);
  if (family !== 0) {
    if (!isPublicIpAddress(normalized)) throw new Error("The requested destination is not allowed.");
    return;
  }

  if (!normalized.includes(".") || blockedHostSuffixes.some((suffix) => normalized.endsWith(suffix))) {
    throw new Error("The requested destination is not allowed.");
  }
}

export function parsePublicHttpUrl(input: string | URL): URL {
  const raw = typeof input === "string" ? input.trim() : input.href;
  if (!raw || raw.length > MAX_URL_LENGTH) throw new Error("Enter a valid website URL.");

  const authority = raw.match(/^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i)?.[1];
  if (authority?.includes("@")) throw new Error("URLs with embedded credentials are not allowed.");

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a valid website URL.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS URLs are allowed.");
  }
  if (url.username || url.password) throw new Error("URLs with embedded credentials are not allowed.");
  if (!url.hostname) throw new Error("Enter a valid website URL.");

  const expectedPort = url.protocol === "https:" ? "443" : "80";
  if (url.port && url.port !== expectedPort) {
    throw new Error("Only the standard HTTP and HTTPS ports are allowed.");
  }
  assertPublicHostname(url.hostname);

  url.hash = "";
  return url;
}

export async function resolveHostnamePublicCandidates(hostname: string): Promise<ResolvedAddress[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map(({ address, family }) => ({ address, family: family as 4 | 6 }));
}

export async function resolvePublicDestination(
  input: string | URL,
  resolver: AddressResolver = resolveHostnamePublicCandidates,
): Promise<ValidatedDestination> {
  const url = parsePublicHttpUrl(input);
  const hostname = normalizeHostname(url.hostname);
  const literalFamily = isIP(hostname);
  let records: ResolvedAddress[];
  if (literalFamily) {
    records = [{ address: hostname, family: literalFamily as 4 | 6 }];
  } else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      records = await Promise.race([
        resolver(hostname),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("DNS lookup timed out.")), DNS_RESOLUTION_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  if (!records.length || records.some(({ address, family }) => family !== isIP(address) || !isPublicIpAddress(address))) {
    throw new Error("The requested destination did not resolve exclusively to public addresses.");
  }

  return { url, address: records[0].address, family: records[0].family };
}

export function isSameCrawlHost(candidate: URL, startingUrl: URL): boolean {
  if (normalizeHostname(candidate.hostname) !== normalizeHostname(startingUrl.hostname)) return false;
  if (startingUrl.protocol === "https:" && candidate.protocol !== "https:") return false;
  return true;
}

export function normalizeCrawlUrl(input: string | URL, baseUrl?: URL): URL | null {
  let url: URL;
  try {
    url = baseUrl ? new URL(input.toString(), baseUrl) : new URL(input.toString());
    url = parsePublicHttpUrl(url);
  } catch {
    return null;
  }
  url.hash = "";
  return url;
}
