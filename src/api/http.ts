import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { requireAdmin, requireUser } from "./auth";
import { cfg } from "./config";
import { ApiError, RawResponse, clientIp, errorResponse, json, prisma, rateLimit, readJson, requestId, sha256, uuidv7 } from "./core";
import { routes } from "./routes";

export type Access = "public" | "user" | "admin";

export type Ctx = {
  req: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  raw: string;
  ip: string;
  idempotencyKey: string;
  userId: string;
  sessionId: string;
  admin: { id: string; role: string; email: string };
};

export type Route = {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  access: Access;
  /** Admin roles allowed besides super_admin. Omit for "any admin". */
  roles?: string[];
  idempotent?: boolean;
  run: (ctx: Ctx) => unknown;
};

function match(pattern: string, path: string[]) {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== path.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) params[parts[i].slice(1)] = path[i];
    else if (parts[i] !== path[i]) return null;
  }
  return params;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  // Capacitor WebViews call the API from these origins.
  const allowed = ["capacitor://localhost", "https://localhost", "http://localhost", process.env.NEXT_PUBLIC_APP_URL];
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "authorization,content-type,idempotency-key",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

export function preflight(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

/** Runs a money-moving request once per key and replays the stored response afterwards. */
async function once(ctx: Ctx, owner: string, path: string, run: () => Promise<unknown>) {
  const key = ctx.idempotencyKey;
  if (!key || key.length > 100) throw new ApiError("VALIDATION_FAILED", "An Idempotency-Key header is required");
  const where = { userId_key_method_path: { userId: owner, key, method: ctx.req.method, path } };
  const hash = sha256(ctx.raw);
  try {
    await prisma.idempotencyRecord.create({
      data: { id: uuidv7(), userId: owner, key, method: ctx.req.method, path, requestHash: hash, statusCode: 0, responseJson: {} },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const prior = await prisma.idempotencyRecord.findUniqueOrThrow({ where });
    if (prior.requestHash !== hash) throw new ApiError("IDEMPOTENCY_MISMATCH", "This key was used for a different request");
    if (prior.statusCode === 0) {
      // A crashed request leaves a reservation behind; free it after a minute.
      if (Date.now() - prior.createdAt.getTime() > 60_000) await prisma.idempotencyRecord.delete({ where });
      throw new ApiError("CONFLICT", "This request is still being processed, retry shortly");
    }
    return prior.responseJson;
  }
  try {
    const result = await run();
    await prisma.idempotencyRecord.update({ where, data: { statusCode: 200, responseJson: result as Prisma.InputJsonValue } });
    return result;
  } catch (error) {
    await prisma.idempotencyRecord.delete({ where }).catch(() => undefined);
    throw error;
  }
}

export async function handle(req: Request, path: string[]) {
  const rid = requestId();
  let response: Response;
  try {
    let found: { route: Route; params: Record<string, string> } | null = null;
    for (const route of routes) {
      if (route.method !== req.method) continue;
      const params = match(route.path, path);
      if (params) {
        found = { route, params };
        break;
      }
    }
    if (!found) throw new ApiError("NOT_FOUND", "No such endpoint");
    const { route, params } = found;
    for (const [name, value] of Object.entries(params)) {
      if ((name === "id" || name === "userId") && !UUID.test(value) && !route.path.startsWith("/games/")) {
        throw new ApiError("NOT_FOUND", "Not found");
      }
    }
    const body = req.method === "GET" ? { raw: "", json: {} } : await readJson(req);
    const ctx: Ctx = {
      req,
      params,
      query: new URL(req.url).searchParams,
      body: body.json ?? {},
      raw: body.raw,
      ip: clientIp(req),
      idempotencyKey: req.headers.get("idempotency-key") ?? "",
      userId: "",
      sessionId: "",
      admin: { id: "", role: "", email: "" },
    };
    if (route.access === "user") {
      const auth = await requireUser(req.headers.get("authorization"));
      ctx.userId = auth.user.id;
      ctx.sessionId = auth.sessionId;
    }
    if (route.access === "admin") {
      const admin = await requireAdmin(req.headers.get("authorization"));
      if (route.roles && admin.role !== "super_admin" && !route.roles.includes(admin.role)) {
        throw new ApiError("FORBIDDEN", "Your role cannot do that");
      }
      ctx.admin = { id: admin.id, role: admin.role, email: admin.email };
    }
    const limits = await cfg<{ api_per_minute: number }>("rate_limit");
    rateLimit(`api:${ctx.userId || ctx.admin.id || ctx.ip}`, limits.api_per_minute);

    const run = async () => route.run(ctx);
    const result = route.idempotent ? await once(ctx, ctx.userId || ctx.admin.id, path.join("/"), run) : await run();
    response = result instanceof RawResponse ? result.response : json(result, 200, rid);
  } catch (error) {
    if (error instanceof ZodError) {
      response = errorResponse(new ApiError("VALIDATION_FAILED", "Request is not valid", error.issues), rid);
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      response = errorResponse(new ApiError("CONFLICT", "That already exists"), rid);
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      response = errorResponse(new ApiError("NOT_FOUND", "Not found"), rid);
    } else {
      response = errorResponse(error, rid);
    }
  }
  for (const [name, value] of Object.entries(corsHeaders(req))) response.headers.set(name, value);
  return response;
}
