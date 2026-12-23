import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";

export class LinkError extends Error {
  constructor(readonly reason: "blocked" | "unreachable" | "too_large" | "not_text") {
    super(`Link refused: ${reason}`);
    this.name = "LinkError";
  }
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

/** Only normal public addresses. Private, loopback, link-local, metadata and translated ranges all have other names. */
export function isPublicAddress(address: string): boolean {
  // "process" also unpacks IPv4 addresses hidden inside IPv6, such as ::ffff:127.0.0.1.
  return ipaddr.isValid(address) && ipaddr.process(address).range() === "unicast";
}

type Options = {
  resolve?: (host: string) => Promise<{ address: string; family: number }[]>;
  /** Tests replace these two to reach a server on this computer. */
  allowAddress?: (address: string) => boolean;
  allowPort?: (port: string) => boolean;
  timeoutMs?: number;
};

/**
 * Downloads a web page that a user named. The user could name an internal address, so every step is checked:
 * the address is checked at the moment of connecting, and again for every redirect.
 */
export function createPageFetcher(options: Options = {}) {
  const resolve = options.resolve ?? ((host: string) => dnsLookup(host, { all: true }));
  const allowAddress = options.allowAddress ?? isPublicAddress;
  const allowPort = options.allowPort ?? ((port: string) => port === "");

  /** Node connects to exactly the address we return, so a second DNS answer cannot change the target. */
  const checkedLookup: LookupFunction = (host, _options, callback) => {
    resolve(host).then(
      (found) => {
        if (found.length === 0) return callback(new LinkError("unreachable"), "");
        if (!found.every(({ address }) => allowAddress(address))) return callback(new LinkError("blocked"), "");
        if (_options.all) return callback(null, found);
        callback(null, found[0]!.address, found[0]!.family);
      },
      () => callback(new LinkError("unreachable"), ""),
    );
  };

  function checkUrl(value: string, base?: string): URL {
    let url: URL;
    try {
      url = new URL(value, base);
    } catch {
      throw new LinkError("blocked");
    }
    const webAddress = url.protocol === "http:" || url.protocol === "https:";
    if (!webAddress || url.username || url.password || !allowPort(url.port)) throw new LinkError("blocked");
    // A plain IP address skips the DNS lookup, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (ipaddr.isValid(host) && !allowAddress(host)) throw new LinkError("blocked");
    return url;
  }

  function request(url: URL, signal: AbortSignal) {
    return new Promise<{ redirect: string } | { type: string; bytes: Buffer }>((done, fail) => {
      const headers = { accept: "text/html, text/plain;q=0.9", "accept-encoding": "identity", "user-agent": "Mozilla/5.0 (compatible; ArticleReader/1.0)" };
      const client = url.protocol === "https:" ? https : http;
      // No shared agent, so a connection is never reused for another check.
      const req = client.get(url, { headers, lookup: checkedLookup, agent: false, signal }, (response) => {
        const refuse = (error: LinkError) => {
          response.destroy();
          fail(error);
        };
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location) {
          response.destroy();
          return done({ redirect: response.headers.location });
        }
        if (status !== 200) return refuse(new LinkError("unreachable"));
        const type = response.headers["content-type"] ?? "";
        const encoding = response.headers["content-encoding"] ?? "identity";
        if (!/^(text\/html|application\/xhtml\+xml|text\/plain)\b/i.test(type) || encoding !== "identity") {
          return refuse(new LinkError("not_text"));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) return refuse(new LinkError("too_large"));
          chunks.push(chunk);
        });
        response.on("end", () => done({ type, bytes: Buffer.concat(chunks) }));
        response.on("error", () => fail(new LinkError("unreachable")));
      });
      req.on("error", (error) => fail(error instanceof LinkError ? error : new LinkError("unreachable")));
    });
  }

  return async function fetchPage(link: string): Promise<{ url: string; html: boolean; text: string }> {
    // One time limit for everything, including redirects.
    const signal = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS);
    let url = checkUrl(link);
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const answer = await request(url, signal);
      if ("redirect" in answer) {
        url = checkUrl(answer.redirect, url.href);
        continue;
      }
      return { url: url.href, html: !/^text\/plain/i.test(answer.type), text: decode(answer.bytes, answer.type) };
    }
    throw new LinkError("unreachable");
  };
}
export type PageFetcher = ReturnType<typeof createPageFetcher>;

function decode(bytes: Buffer, type: string): string {
  const charset = type.match(/charset="?([\w-]+)/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
