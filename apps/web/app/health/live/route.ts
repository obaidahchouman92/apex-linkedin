// Used by Railway to check that the web process itself is running.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" });
}
