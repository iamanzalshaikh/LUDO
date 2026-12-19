import { z } from "zod";
import * as admin from "./admin";
import * as auth from "./auth";
import { allConfig, cfg, publicConfig, setConfig } from "./config";
import { ApiError, RawResponse, prisma, safeEqual } from "./core";
import type { Route } from "./http";
import * as matches from "./matches";
import * as razorpay from "./razorpay";
import * as payments from "./payments";
import * as rewards from "./rewards";
import * as social from "./social";
import * as wallet from "./wallet";

const str = z.string().min(1).max(4096);
const uuid = z.string().uuid();
const device = z.string().min(8).max(80);
const whole = z.number().int().min(0).max(1_000_000_000);
const limitOf = (q: URLSearchParams) => Number(q.get("limit")) || 30;
const cursorOf = (q: URLSearchParams) => q.get("cursor");

const plan = z.object({
  id: z.string().regex(/^vip[a-z0-9_]*$/),
  title: str,
  days: z.number().int().positive(),
  amount_minor: whole,
  currency: z.string().length(3),
  product_id: str,
});
type Plan = z.infer<typeof plan>;

const gameBody = z.object({
  code: z.string().min(2).max(30).optional(),
  name: str.optional(),
  min_players: z.number().int().min(2).max(4).optional(),
  max_players: z.number().int().min(2).max(4).optional(),
  enabled: z.boolean().optional(),
});

const CMS = {
  banners: "cms_banners",
  announcements: "cms_announcements",
  "support-contacts": "cms_support_contacts",
} as const;

async function cmsObject(key: "cms_pages" | "cms_translations", name: string) {
  const all = await cfg<Record<string, unknown>>(key);
  if (!(name in all)) throw new ApiError("NOT_FOUND", "Not found");
  return all[name];
}

const cmsRoutes: Route[] = [
  ...Object.entries(CMS).flatMap(([slug, key]): Route[] => [
    { method: "GET", path: `/admin/cms/${slug}`, access: "admin", roles: ["content"], run: () => admin.cmsGet(key) },
    { method: "PUT", path: `/admin/cms/${slug}`, access: "admin", roles: ["content"], run: (c) => admin.cmsPut(c.admin, key, z.object({ value: z.unknown() }).parse(c.body).value, c.ip) },
  ]),
  { method: "GET", path: "/admin/cms/pages/:slug", access: "admin", roles: ["content"], run: (c) => cmsObject("cms_pages", c.params.slug) },
  { method: "GET", path: "/admin/cms/translations/:lang", access: "admin", roles: ["content"], run: (c) => cmsObject("cms_translations", c.params.lang) },
  {
    method: "PUT", path: "/admin/cms/pages/:slug", access: "admin", roles: ["content"],
    run: async (c) => admin.cmsPut(c.admin, "cms_pages", { ...(await cfg<object>("cms_pages")), [c.params.slug]: z.object({ value: z.string().max(20000) }).parse(c.body).value }, c.ip),
  },
  {
    method: "PUT", path: "/admin/cms/translations/:lang", access: "admin", roles: ["content"],
    run: async (c) => admin.cmsPut(c.admin, "cms_translations", { ...(await cfg<object>("cms_translations")), [c.params.lang]: z.object({ value: z.record(z.string()) }).parse(c.body).value }, c.ip),
  },
];

export const routes: Route[] = [
  // Accounts
  { method: "POST", path: "/auth/google", access: "public", run: (c) => { const b = z.object({ id_token: str, device_id: device }).parse(c.body); return auth.googleAuth(b.id_token, b.device_id, c.ip); } },
  { method: "POST", path: "/auth/facebook", access: "public", run: (c) => { const b = z.object({ access_token: str, device_id: device }).parse(c.body); return auth.facebookAuth(b.access_token, b.device_id, c.ip); } },
  { method: "POST", path: "/auth/register", access: "public", run: (c) => { const b = z.object({ email: z.string().email().max(120), password: z.string().min(8).max(100), display_name: z.string().trim().min(2).max(24), device_id: device }).parse(c.body); return auth.emailRegister(b.email, b.password, b.display_name, b.device_id, c.ip); } },
  { method: "POST", path: "/auth/login", access: "public", run: (c) => { const b = z.object({ email: z.string().email(), password: z.string().min(1).max(100), device_id: device }).parse(c.body); return auth.emailLogin(b.email, b.password, b.device_id, c.ip); } },
  { method: "POST", path: "/auth/guest", access: "public", run: (c) => auth.guestAuth(z.object({ device_id: device }).parse(c.body).device_id, c.ip) },
  { method: "POST", path: "/auth/link", access: "user", run: (c) => { const b = z.object({ provider: z.enum(["google", "facebook"]), token: str }).parse(c.body); return auth.linkProvider(c.userId, b.provider, b.token); } },
  { method: "POST", path: "/auth/refresh", access: "public", run: (c) => auth.refreshSession(z.object({ refresh_token: str }).parse(c.body).refresh_token) },
  { method: "POST", path: "/auth/logout", access: "user", run: (c) => auth.logout(c.sessionId) },
  { method: "GET", path: "/me", access: "user", run: (c) => auth.getMe(c.userId) },
  { method: "PATCH", path: "/me", access: "user", run: (c) => auth.updateMe(c.userId, z.object({ display_name: z.string().optional(), avatar_key: z.string().optional(), language: z.string().optional(), country: z.string().length(2).optional() }).parse(c.body)) },

  // Wallet, games, config
  { method: "GET", path: "/wallet", access: "user", run: (c) => wallet.walletView(c.userId) },
  { method: "GET", path: "/wallet/ledger", access: "user", run: (c) => wallet.ledgerPage(c.userId, cursorOf(c.query), limitOf(c.query)) },
  { method: "GET", path: "/config/public", access: "public", run: () => publicConfig() },
  { method: "GET", path: "/games", access: "user", run: async () => ({ data: await matches.listGames() }) },
  { method: "GET", path: "/games/:id/tables", access: "user", run: (c) => matches.listTables(c.userId, c.params.id) },

  // Rewards
  { method: "POST", path: "/rewards/daily/claim", access: "user", idempotent: true, run: (c) => rewards.claimDaily(c.userId) },
  { method: "GET", path: "/rewards/streak", access: "user", run: (c) => rewards.streakView(c.userId) },
  { method: "GET", path: "/referral", access: "user", run: (c) => rewards.referralView(c.userId, process.env.NEXT_PUBLIC_APP_URL ?? new URL(c.req.url).origin) },
  { method: "POST", path: "/referral/apply", access: "user", idempotent: true, run: (c) => rewards.applyReferral(c.userId, z.object({ code: z.string().length(8) }).parse(c.body).code) },
  { method: "POST", path: "/ads/reward-callback", access: "public", run: (c) => rewards.adCallback(c.raw, c.req.headers.get("x-signature"), z.object({ network_txn_id: z.string().max(200), user_id: uuid }).parse(c.body)) },

  // Payments
  { method: "GET", path: "/store/packs", access: "user", run: () => payments.storePacks() },
  { method: "POST", path: "/purchases/verify", access: "user", idempotent: true, run: (c) => payments.verifyPurchase(c.userId, z.object({ provider: str, product_id: str, provider_txn_id: str, receipt: str }).parse(c.body)) },
  { method: "POST", path: "/webhooks/payment", access: "public", run: (c) => payments.paymentWebhook(c.raw, c.req.headers.get("x-signature")) },
  { method: "POST", path: "/payments/order", access: "user", run: (c) => razorpay.createOrder(c.userId, z.object({ product_id: z.string().max(60) }).parse(c.body).product_id) },
  { method: "POST", path: "/payments/confirm", access: "user", run: (c) => razorpay.confirmPayment(c.userId, z.object({ order_id: z.string().max(60), payment_id: z.string().max(60), signature: z.string().max(200) }).parse(c.body)) },
  { method: "POST", path: "/payments/reconcile", access: "user", run: (c) => razorpay.reconcile(c.userId) },
  { method: "POST", path: "/webhooks/razorpay", access: "public", run: (c) => razorpay.razorpayWebhook(c.raw, c.req.headers.get("x-razorpay-signature")) },
  { method: "GET", path: "/purchases", access: "user", run: (c) => payments.myPurchases(c.userId, cursorOf(c.query), limitOf(c.query)) },
  { method: "GET", path: "/subscriptions/me", access: "user", run: (c) => payments.membershipView(c.userId) },
  { method: "GET", path: "/membership", access: "user", run: (c) => payments.membershipView(c.userId) },

  // Matches. These HTTP endpoints carry the socket events (match:join, game:input, game:state); clients poll.
  { method: "POST", path: "/matchmaking/join", access: "user", run: (c) => { const b = z.object({ game_code: str, table_id: uuid }).parse(c.body); return matches.joinQueue(c.userId, b.game_code, b.table_id); } },
  { method: "POST", path: "/matchmaking/leave", access: "user", run: (c) => matches.leaveQueue(c.userId, z.object({ match_id: uuid.optional() }).parse(c.body).match_id) },
  { method: "GET", path: "/matchmaking/current", access: "user", run: (c) => matches.currentTicket(c.userId) },
  { method: "POST", path: "/matches/:id/input", access: "user", run: (c) => { const b = z.object({ action: z.enum(["roll", "move"]), token_id: z.string().max(8).nullish(), client_seq: z.number().int().positive() }).parse(c.body); return matches.playInput(c.userId, c.params.id, b.action, b.token_id ?? null, b.client_seq, c.ip); } },
  { method: "GET", path: "/matches/history", access: "user", run: (c) => matches.matchHistory(c.userId, cursorOf(c.query), limitOf(c.query)) },
  { method: "GET", path: "/matches/:id", access: "user", run: (c) => matches.getMatch(c.userId, c.params.id) },

  // Tournaments and social
  { method: "GET", path: "/tournaments", access: "user", run: (c) => social.listTournaments(c.query.get("status"), c.userId) },
  { method: "POST", path: "/tournaments/:id/join", access: "user", idempotent: true, run: (c) => social.joinTournament(c.userId, c.params.id) },
  { method: "POST", path: "/tournaments/:id/leave", access: "user", idempotent: true, run: (c) => social.leaveTournament(c.userId, c.params.id) },
  { method: "GET", path: "/tournaments/:id/ranking", access: "user", run: (c) => social.tournamentRanking(c.params.id) },
  { method: "GET", path: "/leaderboard", access: "user", run: (c) => matches.leaderboard(c.userId, z.enum(["daily", "weekly", "all_time"]).parse(c.query.get("scope") ?? "weekly"), c.query.get("game")) },
  { method: "GET", path: "/friends", access: "user", run: (c) => social.listFriends(c.userId) },
  { method: "POST", path: "/friends", access: "user", run: (c) => social.requestFriend(c.userId, z.object({ player_code: z.string().length(8) }).parse(c.body).player_code) },
  { method: "POST", path: "/friends/:id/accept", access: "user", run: (c) => social.acceptFriend(c.userId, c.params.id) },
  { method: "POST", path: "/friends/:id/decline", access: "user", run: (c) => social.declineFriend(c.userId, c.params.id) },
  { method: "DELETE", path: "/friends/:id", access: "user", run: (c) => social.declineFriend(c.userId, c.params.id) },
  { method: "POST", path: "/blocks/:userId", access: "user", run: (c) => social.blockUser(c.userId, c.params.userId) },
  { method: "DELETE", path: "/blocks/:userId", access: "user", run: (c) => social.unblockUser(c.userId, c.params.userId) },
  { method: "GET", path: "/chats/:id/messages", access: "user", run: (c) => social.chatMessages(c.userId, c.params.id, cursorOf(c.query), limitOf(c.query)) },
  { method: "POST", path: "/chats/:id/messages", access: "user", run: (c) => { const b = z.object({ body: z.string(), client_msg_id: z.string().min(1).max(80) }).parse(c.body); return social.sendChat(c.userId, c.params.id, b.body, b.client_msg_id); } },
  { method: "POST", path: "/reports", access: "user", run: (c) => { const b = z.object({ target_user_id: uuid, reason: str, message_id: uuid.optional() }).parse(c.body); return social.reportUser(c.userId, b.target_user_id, b.reason, b.message_id); } },
  { method: "POST", path: "/calls/token", access: "user", run: (c) => { const b = z.object({ peer_id: uuid.optional(), match_id: uuid.optional() }).parse(c.body); return social.callToken(c.userId, b.peer_id ?? null, b.match_id ?? null); } },
  { method: "GET", path: "/notifications", access: "user", run: async (c) => ({ data: (await prisma.notification.findMany({ where: { userId: c.userId }, orderBy: { createdAt: "desc" }, take: 50 })).map((n) => ({ id: n.id, title: n.title, body: n.body, created_at: n.createdAt.toISOString() })) }) },
  { method: "GET", path: "/notifications/settings", access: "user", run: (c) => social.notificationSettings(c.userId) },
  { method: "PATCH", path: "/notifications/settings", access: "user", run: (c) => social.updateNotificationSettings(c.userId, z.record(z.boolean()).parse(c.body)) },

  // Housekeeping (point a scheduler at this with Authorization: Bearer $CRON_SECRET)
  {
    method: "GET", path: "/cron", access: "public",
    run: (c) => {
      const secret = process.env.CRON_SECRET;
      if (!secret || !safeEqual(c.req.headers.get("authorization") ?? "", `Bearer ${secret}`)) throw new ApiError("UNAUTHENTICATED", "Not allowed");
      return payments.expireMemberships();
    },
  },

  // Admin: sign-in
  ...["/admin/auth/login", "/admin/auth/2fa/verify"].map((path): Route => ({
    method: "POST", path, access: "public",
    run: (c) => { const b = z.object({ email: z.string().email(), password: str }).parse(c.body); return auth.adminLogin(b.email, b.password, c.ip); },
  })),

  { method: "GET", path: "/admin/dashboard", access: "admin", run: () => admin.dashboard() },
  { method: "PATCH", path: "/admin/config/:key", access: "admin", roles: [], run: (c) => setConfig(c.params.key, z.object({ value: z.unknown().refine((v) => v !== undefined) }).parse(c.body).value, c.admin.id, c.ip) },

  { method: "GET", path: "/admin/config", access: "admin", roles: [], run: async () => allConfig() },
  { method: "GET", path: "/admin/tournaments/:id/entries", access: "admin", roles: [], run: (c) => social.tournamentRanking(c.params.id) },

  { method: "GET", path: "/admin/users", access: "admin", roles: ["support"], run: (c) => admin.searchUsers(c.query.get("q") ?? "", cursorOf(c.query)) },
  { method: "GET", path: "/admin/users/:id", access: "admin", roles: ["support"], run: (c) => admin.userDetail(c.params.id) },
  { method: "POST", path: "/admin/users/:id/block", access: "admin", roles: ["support"], run: (c) => admin.setBlock(c.admin, c.params.id, z.object({ blocked: z.boolean() }).parse(c.body).blocked, c.ip) },
  { method: "POST", path: "/admin/users/:id/reset-guest-link", access: "admin", roles: ["support"], run: (c) => admin.resetGuestLink(c.admin, c.params.id, c.ip) },
  { method: "GET", path: "/admin/users/:id/reports", access: "admin", roles: ["support"], run: (c) => admin.userReports(c.params.id) },

  { method: "GET", path: "/admin/games", access: "admin", roles: [], run: async () => ({ data: await prisma.game.findMany({ include: { tables: true } }) }) },
  { method: "POST", path: "/admin/games", access: "admin", roles: [], run: (c) => admin.saveGame(c.admin, gameBody.required({ code: true, name: true }).parse(c.body), c.ip) },
  { method: "PATCH", path: "/admin/games/:id", access: "admin", roles: [], run: (c) => admin.saveGame(c.admin, gameBody.parse(c.body), c.ip, c.params.id) },
  { method: "PUT", path: "/admin/games/:id/tables", access: "admin", roles: [], run: async (c) => ({ data: await admin.replaceTables(c.admin, c.params.id, z.object({ tables: z.array(z.object({ entry_coins: whole.min(1), player_cap: z.number().int().min(2).max(4) })).max(20) }).parse(c.body).tables as { entry_coins: number; player_cap: number }[], c.ip) }) },

  { method: "POST", path: "/admin/coins/adjust", access: "admin", roles: ["finance"], idempotent: true, run: (c) => { const b = z.object({ user_id: uuid, amount: z.number().int(), reason: str }).parse(c.body); return admin.adjustCoins(c.admin, b.user_id, b.amount, b.reason, c.idempotencyKey, c.ip); } },
  { method: "GET", path: "/admin/economy/totals", access: "admin", roles: ["finance"], run: () => admin.economyTotals() },
  { method: "GET", path: "/admin/wallet/ledger", access: "admin", roles: ["finance"], run: (c) => admin.filteredLedger(cursorOf(c.query), c.query.get("user_id")) },
  { method: "GET", path: "/admin/wallet/ledger/export", access: "admin", roles: ["finance"], run: async (c) => new RawResponse(new Response(await admin.exportLedger(c.query.get("from"), c.query.get("to")), { headers: { "content-type": "text/csv", "content-disposition": "attachment; filename=ledger.csv" } })) },

  { method: "GET", path: "/admin/tournaments", access: "admin", roles: [], run: async () => ({ data: (await prisma.tournament.findMany({ orderBy: { startsAt: "desc" }, take: 100, include: { _count: { select: { entries: { where: { status: { in: ["joined", "finished"] } } } } } } })).map(({ _count, ...t }) => ({ ...t, players: _count.entries, prizePoolCoins: Number(t.prizePoolCoins) })) }) },
  { method: "POST", path: "/admin/tournaments", access: "admin", roles: [], run: async (c) => { const row = await admin.createTournament(c.admin, z.object({ entry_coins: whole, player_cap: z.number().int().min(2).max(1000), starts_at: z.string().datetime(), vip_only: z.boolean().optional(), type: z.string().max(30).optional() }).parse(c.body), c.ip); return { ...row, prizePoolCoins: Number(row.prizePoolCoins) }; } },
  { method: "PATCH", path: "/admin/tournaments/:id", access: "admin", roles: [], run: async (c) => { const row = await admin.patchTournament(c.admin, c.params.id, z.object({ status: str }).parse(c.body).status, c.ip); return { ...row, prizePoolCoins: Number(row.prizePoolCoins) }; } },
  { method: "POST", path: "/admin/tournaments/:id/approve", access: "admin", roles: [], idempotent: true, run: (c) => admin.approveTournament(c.admin, c.params.id, z.object({ ranking: z.array(z.object({ user_id: uuid, rank: z.number().int().positive() })) }).parse(c.body).ranking as { user_id: string; rank: number }[], c.ip) },
  { method: "POST", path: "/admin/tournaments/:id/cancel", access: "admin", roles: [], run: (c) => admin.cancelTournament(c.admin, c.params.id, c.ip) },

  { method: "GET", path: "/admin/vip/plans", access: "admin", roles: ["finance"], run: async () => ({ data: await cfg<Plan[]>("vip_plans") }) },
  { method: "POST", path: "/admin/vip/plans", access: "admin", roles: ["finance"], run: async (c) => { const next = plan.parse(c.body); const plans = await cfg<Plan[]>("vip_plans"); if (plans.some((p) => p.id === next.id)) throw new ApiError("CONFLICT", "Plan id already exists"); return setConfig("vip_plans", [...plans, next], c.admin.id, c.ip); } },
  { method: "PATCH", path: "/admin/vip/plans/:planId", access: "admin", roles: ["finance"], run: async (c) => { const patch = plan.partial().omit({ id: true }).parse(c.body); const plans = await cfg<Plan[]>("vip_plans"); if (!plans.some((p) => p.id === c.params.planId)) throw new ApiError("NOT_FOUND", "Plan not found"); return setConfig("vip_plans", plans.map((p) => (p.id === c.params.planId ? { ...p, ...patch } : p)), c.admin.id, c.ip); } },
  { method: "GET", path: "/admin/vip/members", access: "admin", roles: ["finance"], run: async () => ({ data: await prisma.membership.findMany({ where: { planId: { startsWith: "vip" }, endsAt: { gt: new Date() } }, take: 200, orderBy: { endsAt: "desc" } }) }) },

  { method: "GET", path: "/admin/ads/settings", access: "admin", roles: [], run: async () => { const all = await allConfig(); return { ads: all.ads, ad_reward_coins: all.ad_reward_coins, ad_daily_cap: all.ad_daily_cap, ad_free_plan: all.ad_free_plan }; } },
  { method: "PATCH", path: "/admin/ads/settings", access: "admin", roles: [], run: async (c) => { const b = z.object({ ad_reward_coins: whole.min(1).optional(), ad_daily_cap: whole.optional(), ad_free_price_minor: whole.optional() }).parse(c.body); if (b.ad_reward_coins !== undefined) await setConfig("ad_reward_coins", b.ad_reward_coins, c.admin.id, c.ip); if (b.ad_daily_cap !== undefined) await setConfig("ad_daily_cap", b.ad_daily_cap, c.admin.id, c.ip); if (b.ad_free_price_minor !== undefined) await setConfig("ad_free_plan", { ...(await cfg<object>("ad_free_plan")), amount_minor: b.ad_free_price_minor }, c.admin.id, c.ip); return { updated: true }; } },
  { method: "PATCH", path: "/admin/ads/placements/:placementId", access: "admin", roles: [], run: async (c) => { const ads = await cfg<{ enabled: boolean; placements: Record<string, boolean> }>("ads"); return setConfig("ads", { ...ads, placements: { ...ads.placements, [c.params.placementId]: z.object({ enabled: z.boolean() }).parse(c.body).enabled } }, c.admin.id, c.ip); } },

  { method: "GET", path: "/admin/referral/settings", access: "admin", roles: ["support"], run: async () => ({ referral_reward: await cfg<number>("referral_reward"), referral_window_hours: await cfg<number>("referral_window_hours") }) },
  { method: "PATCH", path: "/admin/referral/settings", access: "admin", roles: ["support"], run: (c) => setConfig("referral_reward", z.object({ referral_reward: whole.min(1) }).parse(c.body).referral_reward, c.admin.id, c.ip) },
  { method: "GET", path: "/admin/referral/tree", access: "admin", roles: ["support"], run: async () => ({ data: await prisma.referral.findMany({ orderBy: { createdAt: "desc" }, take: 500 }) }) },
  { method: "POST", path: "/admin/referral/:id/flag", access: "admin", roles: ["support"], run: (c) => admin.flagReferral(c.admin, c.params.id, c.ip) },

  { method: "GET", path: "/admin/leaderboards", access: "admin", roles: [], run: () => admin.adminLeaderboard() },
  { method: "POST", path: "/admin/leaderboards/remove-user", access: "admin", roles: [], run: (c) => admin.removeFromBoard(c.admin, z.object({ user_id: uuid }).parse(c.body).user_id, c.ip) },
  { method: "POST", path: "/admin/leaderboards/:scope/reset", access: "admin", roles: [], run: (c) => admin.resetBoard(c.admin, z.enum(["daily", "weekly", "all_time"]).parse(c.params.scope), c.ip) },

  { method: "POST", path: "/admin/notifications", access: "admin", roles: ["content"], idempotent: true, run: (c) => admin.sendNotification(c.admin, z.object({ segment: z.enum(["all", "vip", "inactive", "language"]).optional(), category: z.string().optional(), title: str, body: z.string().max(500).optional(), language: z.string().optional() }).parse(c.body), c.idempotencyKey, c.ip) },
  { method: "GET", path: "/admin/notifications", access: "admin", roles: ["content"], run: async () => ({ data: await prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) }) },

  { method: "GET", path: "/admin/reports", access: "admin", roles: ["support"], run: async (c) => ({ data: await prisma.report.findMany({ where: { status: c.query.get("status") ?? undefined }, orderBy: { createdAt: "desc" }, take: 100 }) }) },
  { method: "PATCH", path: "/admin/reports/:id", access: "admin", roles: ["support"], run: (c) => admin.patchReport(c.admin, c.params.id, z.object({ status: str }).parse(c.body).status, c.ip) },

  ...cmsRoutes,

  { method: "GET", path: "/admin/audit-logs", access: "admin", roles: [], run: (c) => admin.listAudit(cursorOf(c.query), c.query.get("actor"), c.query.get("action")) },

  { method: "GET", path: "/admin/admins", access: "admin", roles: [], run: async () => ({ data: (await prisma.adminUser.findMany()).map((a) => ({ id: a.id, email: a.email, role: a.role, status: a.status })) }) },
  { method: "POST", path: "/admin/admins", access: "admin", roles: [], run: (c) => { const b = z.object({ email: z.string().email(), role: str, password: z.string().min(12) }).parse(c.body); return admin.upsertAdmin(c.admin, b.email, b.role, b.password, c.ip); } },
  { method: "PATCH", path: "/admin/admins/:id", access: "admin", roles: [], run: (c) => { const b = z.object({ role: str, password: z.string().min(12).optional() }).parse(c.body); return admin.upsertAdmin(c.admin, "", b.role, b.password ?? null, c.ip, c.params.id); } },
];
