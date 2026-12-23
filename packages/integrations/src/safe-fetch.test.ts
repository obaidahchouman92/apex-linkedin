import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createPageFetcher, isPublicAddress } from "./safe-fetch.ts";

const servers: Server[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

async function serve(handler: RequestListener) {
  let hits = 0;
  const server = createServer((request, response) => {
    hits += 1;
    handler(request, response);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as AddressInfo).port, hits: () => hits };
}
const page = (response: Parameters<RequestListener>[1], body = "<p>Hello</p>", type = "text/html") =>
  response.writeHead(200, { "content-type": type }).end(body);
const loopback = async () => [{ address: "127.0.0.1", family: 4 }];

describe("addresses that must never be reached", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "255.255.255.255",
    "::1", "::", "fe80::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "64:ff9b::7f00:1", "2002:7f00:1::", "not an address",
  ])("blocks %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it("allows public addresses", () => {
    expect(isPublicAddress("93.184.215.14")).toBe(true);
    expect(isPublicAddress("2606:4700::6810:84e5")).toBe(true);
  });
});

describe("links", () => {
  const strict = createPageFetcher({ resolve: loopback, allowPort: () => true });

  it.each([
    "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://127.1/", "http://[::1]/", "http://[::ffff:169.254.169.254]/",
    "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd", "ftp://example.com/", "javascript:alert(1)",
    "http://user:pass@example.com/", "not a link",
  ])("refuses %s", async (link) => {
    await expect(strict(link)).rejects.toMatchObject({ reason: "blocked" });
  });

  it("refuses a public name that points to a private address, without connecting", async () => {
    const { port, hits } = await serve((_request, response) => page(response));
    await expect(strict(`http://innocent.example:${port}/`)).rejects.toMatchObject({ reason: "blocked" });
    expect(hits()).toBe(0);
  });

  it("refuses a name when only one of its addresses is private", async () => {
    const mixed = async () => [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.1", family: 4 }];
    await expect(createPageFetcher({ resolve: mixed })("http://mixed.example/")).rejects.toMatchObject({ reason: "blocked" });
  });

  it("refuses unusual ports", async () => {
    await expect(createPageFetcher()("http://example.com:6379/")).rejects.toMatchObject({ reason: "blocked" });
  });

  it("checks every redirect", async () => {
    const internal = await serve((_request, response) => page(response, "internal secret"));
    const outside = await serve((_request, response) => response.writeHead(302, { location: `http://internal.example:${internal.port}/` }).end());
    // Only the first name is public here.
    const resolve = async (host: string) => [{ address: host === "public.example" ? "127.0.0.1" : "127.0.0.2", family: 4 }];
    const fetchPage = createPageFetcher({ resolve, allowPort: () => true, allowAddress: (address) => address === "127.0.0.1" });
    await expect(fetchPage(`http://public.example:${outside.port}/`)).rejects.toMatchObject({ reason: "blocked" });
    expect(internal.hits()).toBe(0);
  });

  it.each(["http://127.0.0.2:1/", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd"])("refuses a redirect to %s", async (location) => {
    const { port } = await serve((_request, response) => response.writeHead(302, { location }).end());
    const fetchPage = createPageFetcher({ resolve: loopback, allowPort: () => true, allowAddress: (address) => address === "127.0.0.1" });
    await expect(fetchPage(`http://public.example:${port}/`)).rejects.toMatchObject({ reason: "blocked" });
  });
});

describe("limits", () => {
  const local = createPageFetcher({ resolve: loopback, allowPort: () => true, allowAddress: () => true, timeoutMs: 400 });
  const open = async (handler: RequestListener) => local(`http://page.example:${(await serve(handler)).port}/`);

  it("reads a normal page and sends no cookies or identity", async () => {
    let sent: object = {};
    const result = await open((request, response) => {
      sent = request.headers;
      page(response);
    });
    expect(result).toMatchObject({ html: true, text: "<p>Hello</p>" });
    expect(Object.keys(sent).sort()).toEqual(["accept", "accept-encoding", "connection", "host", "user-agent"]);
  });
  it("stops at a size limit", async () => {
    await expect(open((_request, response) => page(response, "x".repeat(3 * 1024 * 1024)))).rejects.toMatchObject({ reason: "too_large" });
  });
  it("stops slow pages", async () => {
    await expect(open(() => {})).rejects.toMatchObject({ reason: "unreachable" });
  });
  it("stops endless redirects", async () => {
    await expect(open((_request, response) => response.writeHead(302, { location: "/again" }).end())).rejects.toMatchObject({ reason: "unreachable" });
  });
  it("accepts only text", async () => {
    await expect(open((_request, response) => page(response, "x", "application/pdf"))).rejects.toMatchObject({ reason: "not_text" });
  });
});
