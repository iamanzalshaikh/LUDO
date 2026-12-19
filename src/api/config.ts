import { Prisma } from "@prisma/client";
import { ApiError, audit, prisma, uuidv7 } from "./core";

export const DEFAULTS: Record<string, unknown> = {
  signup_bonus: 5000,
  daily_calendar: [200, 300, 400, 500, 700, 900, 1500],
  streak_bonus: 500,
  referral_reward: 1000,
  referral_window_hours: 168,
  ad_reward_coins: 2000,
  ad_daily_cap: 5,
  coin_packs: [
    { product_id: "coins_small", coins: 10000, amount_minor: 4900, currency: "INR", title: "Small pile" },
    { product_id: "coins_medium", coins: 55000, amount_minor: 19900, currency: "INR", title: "Brass chest" },
    { product_id: "coins_large", coins: 120000, amount_minor: 39900, currency: "INR", title: "Royal chest" },
  ],
  vip_plans: [
    { id: "vip_month", title: "VIP 30 days", days: 30, amount_minor: 29900, currency: "INR", product_id: "vip_month" },
  ],
  ad_free_plan: { id: "ad_free_month", title: "Ad-free 30 days", days: 30, amount_minor: 9900, currency: "INR", product_id: "ad_free_month" },
  house_share_percent: 0,
  turn_timeout_seconds: 20,
  timeouts_before_remove: 3,
  reconnect_seconds: 45,
  match_gather_seconds: 4,
  queue_timeout_seconds: 90,
  chat_body_max: 500,
  session_limit: 1,
  admin_session_minutes: 720,
  rate_limit: { auth_per_minute: 30, api_per_minute: 180, game_input_per_minute: 40 },
  languages: ["en"],
  ads: { enabled: true, placements: { home_bonus: true, match_end: true } },
  leaderboard_banned: [],
  leaderboard_reset: { daily: null, weekly: null, all_time: null },
  cms_banners: [],
  cms_announcements: [],
  cms_support_contacts: { email: "support@ludo.local", whatsapp: "" },
  cms_pages: {
    terms: "Coins are for play inside Ludo. They cannot be withdrawn, transferred for cash, or redeemed for money.",
    privacy: "We store a display name, an 8-digit player code, a device id for guest play, and an append-only coin ledger.",
  },
  cms_translations: { en: { app_name: "Ludo" } },
};

let cache: { at: number; values: Record<string, unknown> } | null = null;

export function clearConfigCache() {
  cache = null;
}

let loading: Promise<Record<string, unknown>> | null = null;

async function loadConfig() {
  const rows = await prisma.config.findMany();
  const values: Record<string, unknown> = { ...DEFAULTS };
  for (const row of rows) values[row.key] = row.valueJson;
  cache = { at: Date.now(), values };
  return values;
}

/** Requests never wait for a routine refresh: the old values are served while new ones load. */
export async function allConfig() {
  if (cache && Date.now() - cache.at < 5000) return cache.values;
  loading ??= loadConfig().finally(() => {
    loading = null;
  });
  if (!cache) return loading;
  loading.catch(() => undefined);
  return cache.values;
}

export async function cfg<T>(key: string): Promise<T> {
  const all = await allConfig();
  return all[key] as T;
}

export async function publicConfig() {
  const all = await allConfig();
  const games = await prisma.game.findMany({
    where: { enabled: true },
    include: { tables: { where: { enabled: true }, orderBy: { entryCoins: "asc" } } },
  });
  return {
    languages: all.languages,
    coin_packs: all.coin_packs,
    vip_plans: all.vip_plans,
    ad_free_plan: all.ad_free_plan,
    daily_calendar: all.daily_calendar,
    signup_bonus: all.signup_bonus,
    ads: all.ads,
    games: games.map((game) => ({
      id: game.id,
      code: game.code,
      name: game.name,
      min_players: game.minPlayers,
      max_players: game.maxPlayers,
      tables: game.tables.map((table) => ({
        id: table.id,
        entry_coins: table.entryCoins,
        player_cap: table.playerCap,
      })),
    })),
    pages: all.cms_pages,
    support: all.cms_support_contacts,
  };
}

export async function setConfig(key: string, value: unknown, actorId: string, ip: string | null) {
  if (!(key in DEFAULTS) && !key.startsWith("cms_")) {
    const known = await prisma.config.findUnique({ where: { key } });
    if (!known) throw new ApiError("NOT_FOUND", "Unknown config key");
  }
  return prisma.$transaction(async (tx) => {
    const prev = await tx.config.findUnique({ where: { key } });
    const next = await tx.config.upsert({
      where: { key },
      create: { key, valueJson: value as Prisma.InputJsonValue, version: 1, updatedBy: actorId },
      update: { valueJson: value as Prisma.InputJsonValue, version: { increment: 1 }, updatedBy: actorId, updatedAt: new Date() },
    });
    await audit(tx, {
      actorId,
      action: "CONFIG_UPDATE",
      targetType: "config",
      targetId: key,
      before: prev?.valueJson ?? null,
      after: value,
      ip,
    });
    clearConfigCache();
    return { key: next.key, value: next.valueJson, version: next.version };
  });
}
