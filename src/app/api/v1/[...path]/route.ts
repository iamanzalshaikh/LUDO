import { handle, preflight } from "@/api/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

async function run(req: Request, context: Context) {
  return handle(req, (await context.params).path);
}

export { run as GET, run as POST, run as PATCH, run as PUT, run as DELETE, preflight as OPTIONS };
