import { cookies } from "next/headers";

export type Me = { name: string; email: string; twoFactorEnabled: boolean; isDemo: boolean; timeZone: string };

/** Asks the API who is signed in. The API makes the decision, not the web app. */
export async function currentUser(): Promise<Me | null> {
  const jar = await cookies();
  const response = await fetch(new URL("/api/me", process.env.API_INTERNAL_URL), {
    headers: { cookie: jar.toString() },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("The account could not be loaded");
  return (await response.json()) as Me;
}
