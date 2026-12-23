/** Headers from the browser that the API may see. Everything else is dropped, including any fake client IP. */
const FORWARDED = ["accept", "content-type", "cookie", "origin", "user-agent"];
const RETURNED = ["content-type", "content-disposition", "retry-after", "cache-control", "location"];

export function apiHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = incoming.get(name);
    if (value) headers.set(name, value);
  }
  // Railway's edge sets x-real-ip to the address that connected to it.
  headers.set("x-client-ip", incoming.get("x-real-ip") ?? "unknown");
  return headers;
}

export async function proxyToApi(request: Request, apiUrl: string | undefined, fetcher: typeof fetch = fetch) {
  const unavailable = () => Response.json({ error: "The service is unavailable. Try again shortly." }, { status: 503 });
  if (!apiUrl) return unavailable();
  const { pathname, search } = new URL(request.url);
  const target = new URL(pathname + search, apiUrl);
  if (!target.pathname.startsWith("/api/")) return Response.json({ error: "Not found." }, { status: 404 });

  const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.body !== null;
  let response: Response;
  try {
    response = await fetcher(target, {
      method: request.method,
      headers: apiHeaders(request.headers),
      ...(hasBody ? { body: request.body, duplex: "half" } : {}),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(110_000),
    } as RequestInit);
  } catch {
    return unavailable();
  }
  const headers = new Headers();
  for (const name of RETURNED) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  for (const cookie of response.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers });
}
