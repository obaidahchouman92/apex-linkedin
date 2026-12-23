export type PublicHealth = { status: "ok" | "unavailable" };

/** Asks the private API for its health, and passes on nothing except ok or unavailable. */
export async function readHealth(apiUrl: string | undefined, fetcher: typeof fetch = fetch): Promise<PublicHealth> {
  if (!apiUrl) return { status: "unavailable" };
  try {
    const response = await fetcher(new URL("/health", apiUrl), { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    return { status: response.ok ? "ok" : "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

const REUSE_MS = 5_000;

/** This page is public and has no sign-in. Visitors share one answer, so many requests cannot keep the database busy. */
export function sharedHealth(read: () => Promise<PublicHealth>, now: () => number = Date.now): () => Promise<PublicHealth> {
  let latest: { at: number; answer: Promise<PublicHealth> } | undefined;
  return () => {
    if (!latest || now() - latest.at >= REUSE_MS) latest = { at: now(), answer: read() };
    return latest.answer;
  };
}
