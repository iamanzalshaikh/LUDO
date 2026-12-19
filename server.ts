// Next.js plus the game WebSocket on one port. `npm run dev` and `npm start` both run this.
import { createServer } from "node:http";
import { loadEnvConfig } from "@next/env";

async function main() {
  const dev = !process.argv.includes("--prod");
  const flag = process.argv.indexOf("-p");
  const port = Number(flag > 0 ? process.argv[flag + 1] : process.env.PORT) || 3000;
  Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" });
  loadEnvConfig(process.cwd(), dev);

  // Loaded after the environment, so database and secret settings are already in place.
  const { default: next } = await import("next");
  const { attachSockets } = await import("./src/api/socket");

  const app = next({ dev, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  const server = createServer((req, res) => void handle(req, res));
  // Only the game socket is handled here. Next adds its own listener for hot reload.
  attachSockets(server, app.getUpgradeHandler());
  // Connect to the database and load settings now, so the first visitor does not wait for it.
  const { allConfig } = await import("./src/api/config");
  void allConfig().catch(() => console.warn("Database is not reachable yet"));
  // Neon pauses an idle database. DB_KEEP_ALIVE=1 keeps it awake (uses more compute hours).
  if (process.env.DB_KEEP_ALIVE === "1") {
    const { prisma } = await import("./src/api/core");
    setInterval(() => void prisma.$queryRaw`select 1`.catch(() => undefined), 240_000).unref();
  }
  if (dev) {
    server.once("listening", async () => {
      const screens = ["/", "/login", "/welcome", "/play", "/match", "/store", "/friends", "/chat", "/ranks", "/events", "/profile", "/wallet", "/notifications", "/api/v1/config/public"];
      const started = Date.now();
      for (const screen of screens) await fetch(`http://localhost:${port}${screen}`).then((res) => res.arrayBuffer()).catch(() => undefined);
      console.log(`All screens are built (${Math.round((Date.now() - started) / 1000)}s). Tapping around is now fast.`);
    });
  }
  server.listen(port, () => console.log(`Ludo Royale ready on http://localhost:${port}`));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
