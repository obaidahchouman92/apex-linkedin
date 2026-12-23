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
