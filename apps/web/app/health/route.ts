import { readHealth, sharedHealth } from "../../lib/health.ts";

export const dynamic = "force-dynamic";

const currentHealth = sharedHealth(() => readHealth(process.env.API_INTERNAL_URL));

export async function GET() {
  const health = await currentHealth();
  return Response.json(health, { status: health.status === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
