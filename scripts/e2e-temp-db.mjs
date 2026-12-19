// Creates a temporary database next to the real one, runs scripts/e2e.mjs against a
// production server pointed at it, then drops it. Run `npm run build` first.
import { execSync, spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim();
}
const { PrismaClient } = createRequire(import.meta.url)("@prisma/client");
const name = `ludo_e2e_${Date.now()}`;
const swap = (url) => {
  const next = new URL(url);
  next.pathname = `/${name}`;
  return next.toString();
};
const main = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
await main.$executeRawUnsafe(`CREATE DATABASE ${name}`);
const env = { ...process.env, DATABASE_URL: swap(process.env.DATABASE_URL), DIRECT_URL: swap(process.env.DIRECT_URL), PAYMENT_WEBHOOK_SECRET: "", STORE_RECEIPT_SECRET: "", GOOGLE_CLIENT_ID: "", RAZORPAY_WEBHOOK_SECRET: "e2e-webhook-secret" };
const PORT = process.env.E2E_PORT ?? "3102";
env.BASE_URL = `http://localhost:${PORT}`;
let server;
let code = 1;
try {
  const sh = (cmd) => execSync(cmd, { env, stdio: "pipe" });
  sh("npx prisma db push --skip-generate");
  sh("npx prisma db execute --schema prisma/schema.prisma --file prisma/sql/append-only.sql");
  sh("npx tsx prisma/seed.ts");
  const test = new PrismaClient({ datasourceUrl: env.DIRECT_URL });
  for (const [key, value] of Object.entries({ turn_timeout_seconds: 10, match_gather_seconds: 0 })) {
    await test.config.create({ data: { key, valueJson: value } });
  }
  await test.$disconnect();
  server = spawn(process.execPath, ["--import", "tsx", "server.ts", "--prod", "-p", PORT], { env, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://localhost:${PORT}/health`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  code = spawnSync(process.execPath, [process.argv[2] ?? "scripts/e2e.mjs"], { env, stdio: "inherit" }).status ?? 1;
  for (const path of process.argv[2] ? [] : ["/admin/login", "/admin", "/welcome", "/login", "/notifications", "/", "/play", "/match", "/wallet", "/store", "/friends", "/chat", "/ranks", "/events", "/profile", "/api/docs"]) {
    const status = (await fetch(`http://localhost:${PORT}${path}`)).status;
    console.log("page", path, status);
  }
} catch (error) {
  console.error(error.message, String(error.stdout ?? ""), String(error.stderr ?? ""));
} finally {
  server?.kill();
  await main.$executeRawUnsafe(`DROP DATABASE ${name} WITH (FORCE)`);
  await main.$disconnect();
  console.log("temporary database dropped");
}
process.exit(code);
