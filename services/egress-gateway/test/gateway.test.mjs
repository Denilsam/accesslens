import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { PassThrough } from "node:stream";
import { after, describe, it } from "node:test";
import {
  createOriginCredential,
  isPublicIpAddress,
  verifyOriginCredential,
} from "../../shared/security.mjs";
import {
  createGatewayServer,
  isTlsClientHelloAllowed,
  parseTlsClientHello,
  resolvePinnedAddress,
} from "../server.mjs";

const secret = "gateway-secret-with-more-than-thirty-two-bytes";
const publicAddress = { address: "93.184.216.34", family: 4 };
const jobId = "2eb1e859-1bec-4986-89e0-63c36ebcbbf4";

function proxyHeader(origin, id = jobId, expiresAt = Date.now() + 120000) {
  const credential = createOriginCredential(origin, secret, id, expiresAt);
  return `Basic ${Buffer.from(`accesslens:${credential}`).toString("base64")}`;
}

async function startGateway(overrides = {}) {
  const server = createGatewayServer({ secret, ...overrides });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    server,
    port: address.port,
    close: () => new Promise((resolve, reject) => {
      server.stop((error) => error ? reject(error) : resolve());
    }),
  };
}

function connectThroughProxy(port, authority, authorization) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: "127.0.0.1",
      port,
      method: "CONNECT",
      path: authority,
      headers: { "proxy-authorization": authorization },
    });
    request.once("connect", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    request.once("response", (response) => resolve(response.statusCode));
    request.once("error", reject);
    request.end();
  });
}

function sendProxyRequest(port, targetUrl, authorization, method = "GET") {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: "127.0.0.1",
      port,
      method,
      path: targetUrl,
      headers: { "proxy-authorization": authorization },
    }, (response) => {
      response.resume();
      response.once("end", () => resolve(response.statusCode));
    });
    request.once("error", reject);
    request.end();
  });
}

async function sendConnectHello(port, authorization, hello) {
  const socket = netConnect(port, "127.0.0.1");
  const response = new Promise((resolve, reject) => {
    let responseText = "";
    socket.on("data", (chunk) => {
      responseText += chunk.toString("latin1");
      const end = responseText.indexOf("\r\n\r\n");
      if (end !== -1) resolve(Number(responseText.slice(9, 12)));
    });
    socket.once("error", reject);
  });
  await once(socket, "connect");
  socket.write(
    `CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\nProxy-Authorization: ${authorization}\r\n\r\n`,
  );
  socket.write(hello);
  return { socket, status: await response };
}

async function openRawConnect(port, authorization, hello = Buffer.alloc(0)) {
  const socket = netConnect(port, "127.0.0.1");
  let responseText = "";
  const response = new Promise((resolve, reject) => {
    socket.on("data", (chunk) => {
      responseText += chunk.toString("latin1");
      if (responseText.includes("\r\n\r\n")) resolve(Number(responseText.slice(9, 12)));
    });
    socket.once("error", reject);
  });
  await once(socket, "connect");
  const header = Buffer.from(
    `CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\nProxy-Authorization: ${authorization}\r\n\r\n`,
  );
  socket.write(Buffer.concat([header, hello]));
  return { socket, response };
}

function tlsClientHello(serverName, includeEch = false) {
  const extensions = [];
  if (serverName) {
    const name = Buffer.from(serverName);
    const names = Buffer.concat([
      Buffer.from([0, name.length + 3, 0, name.length >> 8, name.length]),
      name,
    ]);
    extensions.push(Buffer.concat([
      Buffer.from([0, 0, names.length >> 8, names.length]),
      names,
    ]));
  }
  if (includeEch) extensions.push(Buffer.from([0xfe, 0x0d, 0, 0]));
  const extensionData = Buffer.concat(extensions);
  const body = Buffer.concat([
    Buffer.from([3, 3]),
    Buffer.alloc(32),
    Buffer.from([0, 0, 2, 0x13, 1, 1, 0, extensionData.length >> 8, extensionData.length]),
    extensionData,
  ]);
  const handshake = Buffer.concat([
    Buffer.from([1, (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255]),
    body,
  ]);
  return Buffer.concat([
    Buffer.from([22, 3, 1, handshake.length >> 8, handshake.length]),
    handshake,
  ]);
}

describe("egress address policy", () => {
  it("rejects loopback, private, link-local, reserved, mapped and metadata ranges", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "203.0.113.1",
      "224.0.0.1",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fe80::1",
      "2001:db8::1",
      "2002::1",
      "3fff::1",
    ]) {
      assert.equal(isPublicIpAddress(address), false, address);
    }
    assert.equal(isPublicIpAddress("8.8.8.8"), true);
    assert.equal(isPublicIpAddress("2606:4700:4700::1111"), true);
  });

  it("rejects mixed public/private DNS answers before selecting or connecting", async () => {
    await assert.rejects(
      resolvePinnedAddress("example.com", async () => [
        publicAddress,
        { address: "127.0.0.1", family: 4 },
      ]),
      /destination-not-allowed/,
    );
    await assert.rejects(
      resolvePinnedAddress("example.com", async () => [
        publicAddress,
        { address: "fe80::1", family: 6 },
      ]),
      /destination-not-allowed/,
    );
  });

  it("signs origin-scoped proxy credentials and rejects tampering", () => {
    const expiresAt = Date.now() + 120000;
    const credential = createOriginCredential("https://example.com", secret, jobId, expiresAt);
    assert.deepEqual(verifyOriginCredential(credential, secret), {
      origin: "https://example.com",
      jobId,
      expiresAt,
    });
    assert.equal(verifyOriginCredential(`${credential}x`, secret), null);
    assert.equal(verifyOriginCredential(credential, "a-different-secret-that-is-long-enough"), null);
  });

  it("expires origin credentials and checks TLS SNI before tunneling", async () => {
    const shortLivedCredential = createOriginCredential(
      "https://example.com",
      secret,
      jobId,
      Date.now() + 10,
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(verifyOriginCredential(shortLivedCredential, secret), null);

    const hello = parseTlsClientHello(tlsClientHello("example.com"));
    assert.deepEqual(hello, { serverName: "example.com", encryptedClientHello: false });
    assert.equal(isTlsClientHelloAllowed("example.com", hello), true);
    assert.equal(
      isTlsClientHelloAllowed("example.com", parseTlsClientHello(tlsClientHello("other.example"))),
      false,
    );
    assert.equal(
      isTlsClientHelloAllowed("example.com", parseTlsClientHello(tlsClientHello("example.com", true))),
      false,
    );
    assert.equal(parseTlsClientHello(tlsClientHello("example.com").subarray(0, 8)), null);
  });
});

describe("egress proxy policy", () => {
  const gateways = [];
  after(async () => Promise.all(gateways.map((gateway) => gateway.close())));

  it("requires proxy authentication and rejects cross-origin CONNECT and nonstandard ports before DNS", async () => {
    let resolutionCount = 0;
    const gateway = await startGateway({
      resolver: async () => {
        resolutionCount += 1;
        return [publicAddress];
      },
    });
    gateways.push(gateway);
    const auth = proxyHeader("https://example.com");

    assert.equal(await connectThroughProxy(gateway.port, "other.example:443", auth), 403);
    assert.equal(await connectThroughProxy(gateway.port, "example.com:8443", auth), 403);
    assert.equal(await connectThroughProxy(gateway.port, "example.com:443", ""), 407);
    assert.equal(resolutionCount, 0);
  });

  it("rejects a private DNS answer and does not attempt an upstream request", async () => {
    let resolutionCount = 0;
    const gateway = await startGateway({
      resolver: async () => {
        resolutionCount += 1;
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });
    gateways.push(gateway);

    const status = await sendProxyRequest(
      gateway.port,
      "http://example.com/",
      proxyHeader("http://example.com"),
    );
    assert.equal(status, 403);
    assert.equal(resolutionCount, 1);
  });

  it("rejects cross-origin HTTP subrequests and unsupported methods", async () => {
    let resolutionCount = 0;
    const gateway = await startGateway({
      resolver: async () => {
        resolutionCount += 1;
        return [publicAddress];
      },
    });
    gateways.push(gateway);

    assert.equal(
      await sendProxyRequest(gateway.port, "https://other.example/", proxyHeader("https://example.com")),
      403,
    );
    assert.equal(
      await sendProxyRequest(gateway.port, "https://example.com/", proxyHeader("https://example.com"), "POST"),
      405,
    );
    assert.equal(resolutionCount, 0);
  });

  it("forwards only matching, non-ECH TLS ClientHello data through CONNECT", async () => {
    const forwarded = [];
    let fakeUpstream;
    const gateway = await startGateway({
      resolver: async () => [publicAddress],
      limits: { requestTimeoutMs: 250, connectTimeoutMs: 500, maxTunnelMs: 500 },
      connector: () => {
        fakeUpstream = new PassThrough();
        fakeUpstream.on("data", (chunk) => forwarded.push(Buffer.from(chunk)));
        fakeUpstream.setTimeout = () => fakeUpstream;
        setImmediate(() => fakeUpstream.emit("connect"));
        return fakeUpstream;
      },
    });
    gateways.push(gateway);

    const accepted = await sendConnectHello(
      gateway.port,
      proxyHeader("https://example.com"),
      tlsClientHello("example.com"),
    );
    assert.equal(accepted.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(Buffer.concat(forwarded), tlsClientHello("example.com"));
    const acceptedUpstreamClosed = once(fakeUpstream, "close");
    accepted.socket.destroy();
    await acceptedUpstreamClosed;

    forwarded.length = 0;
    const rejectedJobId = "8aedee0b-9ec8-4d38-bc4c-fbb13ea314cf";
    const rejected = await sendConnectHello(
      gateway.port,
      proxyHeader("https://example.com", rejectedJobId),
      tlsClientHello("other.example"),
    );
    assert.equal(rejected.status, 200);
    await new Promise((resolve) => setImmediate(resolve));
    rejected.socket.destroy();
    assert.equal(fakeUpstream.destroyed, true);
    assert.equal(forwarded.length, 0);

    const echJobId = "9f89fc45-c28f-4f98-9c96-ae02aac2912f";
    const echRejected = await sendConnectHello(
      gateway.port,
      proxyHeader("https://example.com", echJobId),
      tlsClientHello("example.com", true),
    );
    assert.equal(echRejected.status, 200);
    await new Promise((resolve) => setImmediate(resolve));
    echRejected.socket.destroy();
    assert.equal(fakeUpstream.destroyed, true);
    assert.equal(forwarded.length, 0);
  });

  it("rejects CONNECT payloads exceeding per-job byte limits before DNS", async () => {
    let resolutions = 0;
    let connections = 0;
    const byteLimitedGateway = await startGateway({
      resolver: async () => {
        resolutions += 1;
        return [publicAddress];
      },
      connector: () => {
        connections += 1;
        throw new Error("must-not-connect");
      },
      limits: { maxBytesPerJob: 8 },
    });
    gateways.push(byteLimitedGateway);
    const byteLimited = await openRawConnect(
      byteLimitedGateway.port,
      proxyHeader("https://example.com", "9f89fc45-c28f-4f98-9c96-ae02aac2912f"),
      tlsClientHello("example.com"),
    );
    assert.equal(await byteLimited.response, 403);
    byteLimited.socket.destroy();
    assert.equal(resolutions, 0);
    assert.equal(connections, 0);
  });
});
