import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect as tcpConnect, isIP } from "node:net";
import {
  assertPublicHost,
  isPublicIpAddress,
  normalizeHostname,
  parsePublicHttpUrl,
  verifyOriginCredential,
} from "../shared/security.mjs";

const DEFAULT_LIMITS = Object.freeze({
  dnsTimeoutMs: 3000,
  connectTimeoutMs: 5000,
  requestTimeoutMs: 15000,
  maxResponseBytes: 8 * 1024 * 1024,
  maxTunnelBytes: 24 * 1024 * 1024,
  maxTunnelMs: 45000,
  maxConnections: 32,
  maxConnectionsPerJob: 16,
  maxBytesPerJob: 32 * 1024 * 1024,
  maxTrackedJobs: 256,
});
const hopByHopHeaders = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function proxyCredential(request, secret) {
  const header = request.headers["proxy-authorization"];
  if (typeof header !== "string" || !header.startsWith("Basic ")) return null;
  let decoded;
  try {
    decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  } catch {
    return null;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0 || decoded.slice(0, separator) !== "accesslens") return null;
  return verifyOriginCredential(decoded.slice(separator + 1), secret);
}

function parseConnectAuthority(authority) {
  let hostname;
  let portText;
  if (authority.startsWith("[")) {
    const closing = authority.indexOf("]");
    if (closing < 0 || authority[closing + 1] !== ":") throw new Error("invalid-authority");
    hostname = authority.slice(1, closing);
    portText = authority.slice(closing + 2);
  } else {
    const separator = authority.lastIndexOf(":");
    if (separator <= 0) throw new Error("invalid-authority");
    hostname = authority.slice(0, separator);
    portText = authority.slice(separator + 1);
  }
  if (!/^\d{1,5}$/.test(portText)) throw new Error("invalid-authority");
  const port = Number(portText);
  if (port !== 443) throw new Error("port-not-allowed");
  return { hostname: assertPublicHost(hostname), port };
}

export function parseTlsClientHello(buffer) {
  const handshakeParts = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (buffer.length - offset < 5) return null;
    if (buffer[offset] !== 22) throw new Error("invalid-tls-record");
    const recordLength = buffer.readUInt16BE(offset + 3);
    if (recordLength > 18432) throw new Error("oversized-tls-record");
    if (buffer.length - offset - 5 < recordLength) return null;
    handshakeParts.push(buffer.subarray(offset + 5, offset + 5 + recordLength));
    offset += 5 + recordLength;

    const handshake = Buffer.concat(handshakeParts);
    if (handshake.length < 4) continue;
    if (handshake[0] !== 1) throw new Error("expected-client-hello");
    const helloLength = handshake.readUIntBE(1, 3);
    if (helloLength > 32768) throw new Error("oversized-client-hello");
    if (handshake.length < helloLength + 4) continue;

    const hello = handshake.subarray(4, helloLength + 4);
    let cursor = 34;
    if (hello.length < cursor + 1) throw new Error("malformed-client-hello");
    const sessionIdLength = hello[cursor];
    cursor += 1 + sessionIdLength;
    if (hello.length < cursor + 2) throw new Error("malformed-client-hello");
    const cipherLength = hello.readUInt16BE(cursor);
    cursor += 2 + cipherLength;
    if (hello.length < cursor + 1) throw new Error("malformed-client-hello");
    const compressionLength = hello[cursor];
    cursor += 1 + compressionLength;
    if (hello.length === cursor) return { serverName: null, encryptedClientHello: false };
    if (hello.length < cursor + 2) throw new Error("malformed-client-hello");
    const extensionsLength = hello.readUInt16BE(cursor);
    cursor += 2;
    if (hello.length !== cursor + extensionsLength) throw new Error("malformed-client-hello");

    let serverName = null;
    let encryptedClientHello = false;
    const extensionEnd = cursor + extensionsLength;
    while (cursor < extensionEnd) {
      if (extensionEnd - cursor < 4) throw new Error("malformed-client-hello");
      const extensionType = hello.readUInt16BE(cursor);
      const extensionLength = hello.readUInt16BE(cursor + 2);
      cursor += 4;
      if (extensionEnd - cursor < extensionLength) throw new Error("malformed-client-hello");
      const extension = hello.subarray(cursor, cursor + extensionLength);
      cursor += extensionLength;

      if (extensionType === 0xfe0d || extensionType === 0xffce) {
        encryptedClientHello = true;
      }
      if (extensionType === 0) {
        if (extension.length < 5 || extension.readUInt16BE(0) !== extension.length - 2) {
          throw new Error("malformed-server-name");
        }
        let nameOffset = 2;
        while (nameOffset < extension.length) {
          if (extension.length - nameOffset < 3) throw new Error("malformed-server-name");
          const nameType = extension[nameOffset];
          const nameLength = extension.readUInt16BE(nameOffset + 1);
          nameOffset += 3;
          if (extension.length - nameOffset < nameLength) throw new Error("malformed-server-name");
          if (nameType === 0) {
            if (serverName !== null || nameLength === 0) throw new Error("malformed-server-name");
            serverName = extension.subarray(nameOffset, nameOffset + nameLength).toString("ascii");
          }
          nameOffset += nameLength;
        }
      }
    }
    return { serverName, encryptedClientHello };
  }
  return null;
}

export function isTlsClientHelloAllowed(hostname, clientHello) {
  if (!clientHello || clientHello.encryptedClientHello) return false;
  const expectedHostname = normalizeHostname(hostname);
  if (isIP(expectedHostname)) {
    return clientHello.serverName === null ||
      normalizeHostname(clientHello.serverName) === expectedHostname;
  }
  return typeof clientHello.serverName === "string" &&
    normalizeHostname(clientHello.serverName) === expectedHostname;
}

async function withTimeout(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function resolvePinnedAddress(hostname, resolver = lookup, timeoutMs = DEFAULT_LIMITS.dnsTimeoutMs) {
  const normalized = assertPublicHost(hostname);
  const family = isIP(normalized);
  if (family) {
    if (!isPublicIpAddress(normalized)) throw new Error("destination-not-allowed");
    return { address: normalized, family };
  }

  const answers = await withTimeout(
    resolver(normalized, { all: true, verbatim: true }),
    timeoutMs,
  );
  if (
    !Array.isArray(answers) ||
    answers.length === 0 ||
    answers.some(({ address, family: answerFamily }) =>
      isIP(address) !== answerFamily || !isPublicIpAddress(address))
  ) {
    throw new Error("destination-not-allowed");
  }
  return answers[0];
}

function isAllowedOrigin(target, allowedOrigin) {
  return target.origin === allowedOrigin;
}

function writeProxyError(response, status, message) {
  if (response.headersSent || response.destroyed) {
    response.destroy();
    return;
  }
  const headers = {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(message),
    "cache-control": "no-store",
    connection: "close",
  };
  if (status === 407) headers["proxy-authenticate"] = 'Basic realm="AccessLens Egress"';
  response.writeHead(status, headers);
  response.end(message);
}

function sanitizedHeaders(headers) {
  const output = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || hopByHopHeaders.has(name.toLowerCase())) continue;
    output[name] = value;
  }
  return output;
}

function makePinnedLookup(destination) {
  return (_hostname, options, callback) => {
    const result = { address: destination.address, family: destination.family };
    if (options?.all) callback(null, [result]);
    else callback(null, result.address, result.family);
  };
}

function getJobState(scope, jobStates, maxTrackedJobs) {
  const now = Date.now();
  for (const [jobId, state] of jobStates) {
    if (state.active === 0 && state.expiresAt <= now) jobStates.delete(jobId);
  }
  let state = jobStates.get(scope.jobId);
  if (!state) {
    if (jobStates.size >= maxTrackedJobs) return null;
    state = { active: 0, bytes: 0, expiresAt: scope.expiresAt };
    jobStates.set(scope.jobId, state);
  }
  if (state.expiresAt !== scope.expiresAt) return null;
  return state;
}

function releaseJobState(jobState, jobStates, jobId) {
  jobState.active -= 1;
  if (jobState.active === 0 && jobState.expiresAt <= Date.now()) {
    jobStates.delete(jobId);
  }
}

export function createGatewayServer({
  secret = process.env.BROWSER_GATEWAY_HMAC_KEY,
  resolver = lookup,
  connector = tcpConnect,
  limits = DEFAULT_LIMITS,
} = {}) {
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) {
    throw new Error("BROWSER_GATEWAY_HMAC_KEY must contain at least 32 bytes.");
  }
  let activeConnections = 0;
  let shuttingDown = false;
  const jobStates = new Map();
  const sockets = new Set();
  const tunnelClosers = new Set();

  const server = createServer((request, response) => {
    if (request.method === "GET" && request.url === "/healthz") {
      response.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
      response.end("ok");
      return;
    }

    void handleHttpRequest(request, response).catch(() => {
      writeProxyError(response, 502, "The egress request failed.");
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  async function handleHttpRequest(request, response) {
    const scope = proxyCredential(request, secret);
    if (!scope) return writeProxyError(response, 407, "Proxy authentication required.");
    if (activeConnections >= limits.maxConnections) {
      return writeProxyError(response, 503, "Gateway capacity is unavailable.");
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return writeProxyError(response, 405, "This request method is not allowed.");
    }
    if (request.headers["transfer-encoding"] || Number(request.headers["content-length"] || 0) > 0) {
      request.resume();
      return writeProxyError(response, 400, "Request bodies are not allowed.");
    }

    let target;
    try {
      target = parsePublicHttpUrl(request.url);
      if (!isAllowedOrigin(target, scope.origin)) throw new Error("origin-not-allowed");
    } catch {
      return writeProxyError(response, 403, "The destination is not allowed.");
    }

    const jobState = getJobState(scope, jobStates, limits.maxTrackedJobs);
    if (!jobState) return writeProxyError(response, 503, "Gateway capacity is unavailable.");
    if (jobState.active >= limits.maxConnectionsPerJob) {
      return writeProxyError(response, 429, "The browser job exceeded its connection limit.");
    }
    const incomingLength = Number(request.headers["content-length"] || 0);
    if (incomingLength > limits.maxBytesPerJob - jobState.bytes) {
      return writeProxyError(response, 413, "The browser job exceeded its transfer limit.");
    }

    activeConnections += 1;
    jobState.active += 1;
    try {
      const destination = await resolvePinnedAddress(target.hostname, resolver, limits.dnsTimeoutMs);
      if (shuttingDown) return;
      await new Promise((resolve) => {
        let finished = false;
        const requestDeadline = setTimeout(() => {
          upstream?.destroy(new Error("request-timeout"));
        }, limits.requestTimeoutMs);
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(requestDeadline);
          resolve();
        };
        let upstream;
        const requestOptions = {
          protocol: target.protocol,
          hostname: normalizeHostname(target.hostname),
          port: target.port || undefined,
          path: `${target.pathname}${target.search}`,
          method: request.method,
          headers: {
            ...sanitizedHeaders(request.headers),
            host: target.host,
            connection: "close",
          },
          lookup: makePinnedLookup(destination),
          servername: isIP(target.hostname) ? undefined : normalizeHostname(target.hostname),
          agent: false,
        };
        const transport = target.protocol === "https:" ? httpsRequest : httpRequest;
        upstream = transport(requestOptions, (upstreamResponse) => {
          const contentLength = Number(upstreamResponse.headers["content-length"]);
          if (Number.isFinite(contentLength) && contentLength > limits.maxResponseBytes) {
            upstreamResponse.destroy();
            writeProxyError(response, 502, "The destination response exceeded the size limit.");
            finish();
            return;
          }
          if (Number.isFinite(contentLength) && contentLength > limits.maxBytesPerJob - jobState.bytes) {
            upstreamResponse.destroy();
            writeProxyError(response, 413, "The browser job exceeded its transfer limit.");
            finish();
            return;
          }

          response.writeHead(upstreamResponse.statusCode || 502, sanitizedHeaders(upstreamResponse.headers));
          let receivedBytes = 0;
          upstreamResponse.on("data", (chunk) => {
            receivedBytes += chunk.length;
            jobState.bytes += chunk.length;
            if (
              receivedBytes > limits.maxResponseBytes ||
              jobState.bytes > limits.maxBytesPerJob
            ) {
              upstreamResponse.destroy();
              response.destroy();
              return;
            }
          });
          upstreamResponse.on("error", () => response.destroy());
          upstreamResponse.on("end", finish);
          upstreamResponse.on("close", finish);
          upstreamResponse.pipe(response);
        });
        upstream.setTimeout(limits.requestTimeoutMs, () => {
          upstream.destroy(new Error("request-timeout"));
        });
        upstream.on("error", () => {
          writeProxyError(response, 502, "The destination could not be reached.");
          finish();
        });
        response.on("close", () => {
          if (!response.writableEnded) upstream.destroy();
          finish();
        });
        upstream.end();
      });
    } catch {
      writeProxyError(response, 403, "The destination is not allowed.");
    } finally {
      activeConnections -= 1;
      releaseJobState(jobState, jobStates, scope.jobId);
    }
  }

  server.on("connect", (request, clientSocket, head) => {
    void handleConnect(request, clientSocket, head).catch(() => {
      if (!clientSocket.destroyed) clientSocket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    });
  });

  async function handleConnect(request, clientSocket, head) {
    if (shuttingDown) {
      clientSocket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    const scope = proxyCredential(request, secret);
    if (!scope) {
      clientSocket.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="AccessLens Egress"\r\nConnection: close\r\n\r\n',
      );
      return;
    }

    let destination;
    let targetHostname;
    let jobState;
    let connectionReserved = false;
    try {
      const authority = parseConnectAuthority(request.url);
      targetHostname = authority.hostname;
      const targetHost = isIP(authority.hostname) === 6
        ? `[${authority.hostname}]`
        : authority.hostname;
      const target = new URL(`https://${targetHost}`);
      if (target.origin !== scope.origin) throw new Error("origin-not-allowed");
      jobState = getJobState(scope, jobStates, limits.maxTrackedJobs);
      if (!jobState) throw new Error("gateway-capacity");
      if (activeConnections >= limits.maxConnections || jobState.active >= limits.maxConnectionsPerJob) {
        clientSocket.end("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
        return;
      }
      if (head.length > limits.maxBytesPerJob - jobState.bytes) throw new Error("job-byte-limit");
      activeConnections += 1;
      jobState.active += 1;
      jobState.bytes += head.length;
      connectionReserved = true;
      destination = await resolvePinnedAddress(authority.hostname, resolver, limits.dnsTimeoutMs);
      if (shuttingDown) {
        activeConnections -= 1;
        releaseJobState(jobState, jobStates, scope.jobId);
        connectionReserved = false;
        clientSocket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        return;
      }
    } catch {
      if (connectionReserved && jobState) {
        activeConnections -= 1;
        releaseJobState(jobState, jobStates, scope.jobId);
      }
      clientSocket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }

    const upstream = connector({
      host: destination.address,
      port: 443,
      family: destination.family,
    });
    let established = false;
    let closed = false;
    let tunnelBytes = head.length;
    let deadline;
    let connectDeadline;

    const close = () => {
      if (closed) return;
      closed = true;
      tunnelClosers.delete(close);
      clearTimeout(deadline);
      clearTimeout(connectDeadline);
      if (!clientSocket.destroyed) clientSocket.destroy();
      if (!upstream.destroyed) upstream.destroy();
      activeConnections -= 1;
      releaseJobState(jobState, jobStates, scope.jobId);
    };
    tunnelClosers.add(close);
    deadline = setTimeout(close, limits.maxTunnelMs);
    connectDeadline = setTimeout(() => {
      if (!established && !clientSocket.destroyed) {
        clientSocket.end("HTTP/1.1 504 Gateway Timeout\r\nConnection: close\r\n\r\n");
      }
      close();
    }, limits.connectTimeoutMs);
    clientSocket.on("error", close);
    upstream.on("error", () => {
      if (!established) {
        clientSocket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
      }
      close();
    });
    clientSocket.on("close", close);
    upstream.on("close", close);

    function countTunnelBytes(chunk) {
      tunnelBytes += chunk.length;
      jobState.bytes += chunk.length;
      if (tunnelBytes > limits.maxTunnelBytes || jobState.bytes > limits.maxBytesPerJob) close();
    }
    upstream.on("data", countTunnelBytes);

    upstream.setTimeout(limits.requestTimeoutMs, () => close());
    clientSocket.setTimeout(limits.requestTimeoutMs, () => close());
    upstream.once("connect", () => {
      established = true;
      clearTimeout(connectDeadline);
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      let helloBytes = Buffer.from(head);
      let inspecting = true;
      const helloDeadline = setTimeout(close, limits.connectTimeoutMs);
      const onClientData = (chunk) => {
        if (!inspecting) return;
        helloBytes = Buffer.concat([helloBytes, chunk]);
        if (helloBytes.length > 65536) {
          close();
          return;
        }

        let clientHello;
        try {
          clientHello = parseTlsClientHello(helloBytes);
        } catch {
          close();
          return;
        }
        if (!clientHello) return;
        if (!isTlsClientHelloAllowed(targetHostname, clientHello)) {
          close();
          return;
        }

        inspecting = false;
        clearTimeout(helloDeadline);
        clientSocket.off("data", onClientData);
        upstream.write(helloBytes);
        clientSocket.pipe(upstream);
        upstream.pipe(clientSocket);
      };
      clientSocket.on("data", countTunnelBytes);
      clientSocket.on("data", onClientData);
      if (helloBytes.length) onClientData(Buffer.alloc(0));
      clientSocket.resume();
    });
  }

  server.stop = (callback) => {
    shuttingDown = true;
    for (const close of tunnelClosers) close();
    for (const socket of sockets) socket.destroy();
    server.close(callback);
  };
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createGatewayServer();
  const port = Number(process.env.BROWSER_GATEWAY_PORT || 3128);
  server.listen(port, "0.0.0.0", () => {
    console.log(`Egress gateway listening on port ${port}.`);
  });
  const shutdown = () => server.stop(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
