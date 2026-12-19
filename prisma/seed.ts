import { readFileSync, existsSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { hashPassword, uuidv7 } from "../src/api/core";

if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const prisma = new PrismaClient();

async function main() {
  const game = await prisma.game.upsert({
    where: { code: "ludo" },
    create: { id: uuidv7(), code: "ludo", name: "Ludo", minPlayers: 2, maxPlayers: 4, rulesJson: { variant: "standard" } },
    update: {},
  });
  for (const [entryCoins, playerCap] of [[100, 2], [500, 4], [2000, 4]]) {
    await prisma.gameTable.upsert({
      where: { gameId_entryCoins: { gameId: game.id, entryCoins } },
      create: { id: uuidv7(), gameId: game.id, entryCoins, playerCap, payoutRuleJson: { house_share_percent: 0 } },
      update: {},
    });
  }
  // Starter tournaments. Fixed ids, so running the seed again adds nothing.
  const day = 86_400_000;
  for (const [n, type, entryCoins, playerCap, days, vipOnly] of [
    [1, "daily_cup", 100, 16, 1, false],
    [2, "weekend_cup", 500, 64, 3, false],
    [3, "grand_royale", 1000, 128, 7, false],
  ] as const) {
    const id = `00000000-0000-7000-a000-00000000000${n}`;
    await prisma.tournament.upsert({
      where: { id },
      create: { id, type, status: "open", entryCoins, playerCap, vipOnly, startsAt: new Date(Date.now() + days * day) },
      update: {},
    });
  }
  const email = process.env.SEED_SUPER_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD;
  if (email && password) {
    await prisma.adminUser.upsert({
      where: { email },
      create: { id: uuidv7(), email, role: "super_admin", passwordHash: await hashPassword(password) },
      update: {},
    });
  }
  console.log("Seeded Ludo, entry tables, tournaments and the super admin");
}

main().finally(() => prisma.$disconnect());
