import { routes } from "@/api/routes";

export const dynamic = "force-dynamic";

/** OpenAPI listing built from the router, so it cannot drift. Hidden in production. */
export async function GET() {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of routes) {
    const path = route.path.replace(/:(\w+)/g, "{$1}");
    (paths[path] ??= {})[route.method.toLowerCase()] = {
      security: route.access === "public" ? [] : [{ bearer: [] }],
      parameters: [
        ...[...route.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
        ...(route.idempotent ? [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } }] : []),
      ],
      responses: { "200": { description: "OK" } },
    };
  }
  return Response.json({
    openapi: "3.0.3",
    info: { title: "Ludo API", version: "1" },
    servers: [{ url: "/api/v1" }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    paths,
  });
}
