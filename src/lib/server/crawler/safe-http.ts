import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest, type RequestOptions as HttpsRequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import {
  MAX_NAVIGATION_TIME_MS,
  MAX_REDIRECTS,
} from "./crawl-limits";
import {
  resolveHostnamePublicCandidates,
  isSameCrawlHost,
  normalizeHostname,
  parsePublicHttpUrl,
  resolvePublicDestination,
  type AddressResolver,
  type ValidatedDestination,
} from "./url-validator";

export type SafeHttpErrorCode =
  | "timeout"
  | "response-too-large"
  | "unsupported-content-encoding"
  | "redirect-limit"
  | "destination-not-allowed"
  | "robots-disallowed"
  | "network-error";

export class SafeHttpError extends Error {
  constructor(readonly code: SafeHttpErrorCode) {
    super(code);
    this.name = "SafeHttpError";
  }
}

export type SafeHttpResponse = {
  url: URL;
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
};

export type PinnedRequest = (
  destination: ValidatedDestination,
  maxBytes: number,
  timeoutMs: number,
) => Promise<SafeHttpResponse>;

export type SafeHttpDependencies = {
  resolve: AddressResolver;
  request: PinnedRequest;
};

const defaultDependencies: SafeHttpDependencies = {
  resolve: resolveHostnamePublicCandidates,
  request: requestPinned,
};

function pinnedLookup(destination: ValidatedDestination): LookupFunction {
  return (_hostname, options, callback) => {
    const result = { address: destination.address, family: destination.family };
    if (options.all) {
      callback(null, [result]);
    } else {
      callback(null, result.address, result.family);
    }
  };
}

function requestPinned(
  destination: ValidatedDestination,
  maxBytes: number,
  timeoutMs: number,
): Promise<SafeHttpResponse> {
  return new Promise((resolve, reject) => {
    const { url } = destination;
    const hostname = normalizeHostname(url.hostname);
    const requestOptions: HttpsRequestOptions = {
      protocol: url.protocol,
      hostname,
      port: url.port || undefined,
      path: `${url.pathname || "/"}${url.search}`,
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1",
        "Accept-Encoding": "identity",
        "User-Agent": "AccessLensBot/0.1",
        Host: url.host,
        Connection: "close",
      },
      lookup: pinnedLookup(destination),
      servername: isIP(hostname) ? undefined : hostname,
      agent: false,
    };

    const request = url.protocol === "https:"
      ? httpsRequest(requestOptions, onResponse)
      : httpRequest(requestOptions, onResponse);
    let settled = false;
    const chunks: Buffer[] = [];
    let byteLength = 0;
    const timer = setTimeout(() => {
      request.destroy(new SafeHttpError("timeout"));
    }, timeoutMs);

    function finish(error?: Error, response?: SafeHttpResponse): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else if (response) resolve(response);
      else reject(new SafeHttpError("network-error"));
    }

    function onResponse(incoming: import("node:http").IncomingMessage): void {
      const encoding = incoming.headers["content-encoding"];
      const contentLength = Number(incoming.headers["content-length"]);
      if (encoding && encoding.toLowerCase() !== "identity") {
        incoming.destroy();
        finish(new SafeHttpError("unsupported-content-encoding"));
        return;
      }
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        incoming.destroy();
        finish(new SafeHttpError("response-too-large"));
        return;
      }

      incoming.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        byteLength += buffer.byteLength;
        if (byteLength > maxBytes) {
          incoming.destroy(new SafeHttpError("response-too-large"));
          return;
        }
        chunks.push(buffer);
      });
      incoming.on("end", () => {
        const status = incoming.statusCode;
        if (!status) {
          finish(new SafeHttpError("network-error"));
          return;
        }
        finish(undefined, {
          url,
          status,
          headers: incoming.headers,
          body: Buffer.concat(chunks, byteLength),
        });
      });
      incoming.on("error", (error: Error) => finish(error));
      incoming.on("aborted", () => finish(new SafeHttpError("network-error")));
    }

    request.on("error", (error: Error) => {
      finish(error instanceof SafeHttpError ? error : new SafeHttpError("network-error"));
    });
    request.end();
  });
}

async function resolveWithTimeout(
  url: URL,
  resolver: AddressResolver,
  timeoutMs: number,
): Promise<ValidatedDestination> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      resolvePublicDestination(url, resolver),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SafeHttpError("timeout")), timeoutMs);
      }),
    ]);
  } catch (error) {
    if (error instanceof SafeHttpError) throw error;
    throw new SafeHttpError("destination-not-allowed");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

export async function fetchPublicResource(
  input: string | URL,
  startingUrl: URL,
  maxBytes: number,
  dependencies: SafeHttpDependencies = defaultDependencies,
  beforeRequest?: (url: URL) => boolean,
  timeoutMs = MAX_NAVIGATION_TIME_MS,
): Promise<SafeHttpResponse> {
  let currentUrl: URL;
  try {
    currentUrl = parsePublicHttpUrl(input);
  } catch {
    throw new SafeHttpError("destination-not-allowed");
  }

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const destination = await resolveWithTimeout(currentUrl, dependencies.resolve, timeoutMs);
    if (!isSameCrawlHost(currentUrl, startingUrl)) {
      throw new SafeHttpError("destination-not-allowed");
    }
    if (beforeRequest && !beforeRequest(currentUrl)) {
      throw new SafeHttpError("robots-disallowed");
    }

    let response: SafeHttpResponse;
    try {
      response = await dependencies.request(destination, maxBytes, timeoutMs);
    } catch (error) {
      if (error instanceof SafeHttpError) throw error;
      throw new SafeHttpError("network-error");
    }

    if (!isRedirectStatus(response.status)) return response;
    const location = response.headers.location;
    if (typeof location !== "string" || !location.trim()) return response;
    if (redirectCount === MAX_REDIRECTS) throw new SafeHttpError("redirect-limit");

    try {
      currentUrl = parsePublicHttpUrl(new URL(location, currentUrl));
    } catch {
      throw new SafeHttpError("destination-not-allowed");
    }
  }

  throw new SafeHttpError("redirect-limit");
}
