import { readHealth } from "../../lib/health.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await readHealth(process.env.API_INTERNAL_URL);
  return Response.json(health, { status: health.status === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
