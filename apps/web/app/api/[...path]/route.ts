import { proxyToApi } from "../../../lib/proxy-request.ts";

export const dynamic = "force-dynamic";

const handler = (request: Request) => proxyToApi(request, process.env.API_INTERNAL_URL);
export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
