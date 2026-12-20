import { createHmac, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { domainToASCII } from "node:url";

const blockedIpv4 = new BlockList();
for (const [network, prefix] of [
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
]) {
  blockedIpv4.addSubnet(network, prefix, "ipv4");
}

const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");
const blockedIpv6 = new BlockList();
for (const [network, prefix] of [
  ["2001::", 23],
  ["2001:20::", 28],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
]) {
  blockedIpv6.addSubnet(network, prefix, "ipv6");
}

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

export function normalizeHostname(hostname) {
  const withoutBrackets = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
  const normalized = withoutBrackets.replace(/\.$/, "").toLowerCase();
  return isIP(normalized) ? normalized : domainToASCII(normalized);
}

export function isPublicIpAddress(address) {
  const normalized = normalizeHostname(address);
  const family = isIP(normalized);
  if (family === 4) return !blockedIpv4.check(normalized, "ipv4");
  if (family === 6) {
    return publicIpv6.check(normalized, "ipv6") && !blockedIpv6.check(normalized, "ipv6");
  }
  return false;
}

export function assertPublicHost(hostname) {
  const normalized = normalizeHostname(hostname);
  if (!normalized || normalized.includes("%") || metadataHosts.has(normalized)) {
    throw new Error("destination-not-allowed");
  }

  const family = isIP(normalized);
  if (family !== 0) {
    if (!isPublicIpAddress(normalized)) throw new Error("destination-not-allowed");
    return normalized;
  }

  if (
    !normalized.includes(".") ||
    blockedHostSuffixes.some((suffix) => normalized.endsWith(suffix))
  ) {
    throw new Error("destination-not-allowed");
  }
  return normalized;
}

export function parsePublicHttpUrl(input) {
  if (typeof input !== "string" || input.length === 0 || input.length > 4096) {
    throw new Error("invalid-url");
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("invalid-url");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !url.hostname
  ) {
    throw new Error("destination-not-allowed");
  }

  const expectedPort = url.protocol === "https:" ? "443" : "80";
  if (url.port && url.port !== expectedPort) throw new Error("port-not-allowed");
  assertPublicHost(url.hostname);
  return url;
}

export function createOriginCredential(origin, secret, jobId, expiresAt) {
  const parsed = parsePublicHttpUrl(origin);
  if (
    parsed.origin !== origin ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now() ||
    expiresAt > Date.now() + 5 * 60 * 1000
  ) {
    throw new Error("invalid-origin");
  }
  const payload = `${origin}\n${jobId}\n${expiresAt}`;
  const encodedPayload = Buffer.from(payload).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyOriginCredential(credential, secret) {
  if (typeof credential !== "string" || credential.length > 2048) return null;
  const separator = credential.indexOf(".");
  if (separator <= 0 || separator === credential.length - 1) return null;

  let payload;
  let suppliedSignature;
  try {
    payload = Buffer.from(credential.slice(0, separator), "base64url").toString("utf8");
    suppliedSignature = Buffer.from(credential.slice(separator + 1), "base64url");
    const [origin, jobId, expiresText, ...extra] = payload.split("\n");
    const expiresAt = Number(expiresText);
    if (
      extra.length ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId) ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= Date.now() ||
      expiresAt > Date.now() + 5 * 60 * 1000
    ) {
      return null;
    }
    const parsed = parsePublicHttpUrl(origin);
    if (parsed.origin !== origin || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
  } catch {
    return null;
  }

  const expectedSignature = createHmac("sha256", secret).update(payload).digest();
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    return null;
  }
  const [origin, jobId, expiresText] = payload.split("\n");
  return { origin, jobId, expiresAt: Number(expiresText) };
}

export function safeSecretEqual(supplied, expected) {
  if (typeof supplied !== "string" || typeof expected !== "string") return false;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}
