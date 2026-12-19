Backend Implementation Plan - Ludo Gaming Platform
Dec 18, 2026 · @Edenza Tech
The NestJS backend that serves the mobile app, the Ludo game and the admin panel, built to the Westmere PRD v1.0 (17 December 2026).
Scope
The backend is the single source of truth for accounts, coins, Ludo matches, tournaments, chat, payments and admin actions. Every client (the mobile app, the Ludo screen built with PixiJS, and the admin panel) only sends inputs and displays what the server returns.
The PRD’s golden rules apply to every module:
• Non-cash only. No withdrawal, cash-out, coin-to-money conversion or real-money game. No endpoint for these exists.
• No concealment. Keep full payment records, invoices and audit logs. Nothing hides transactions from authorities.
• Server decides. Coin changes, match results, dice outcomes and rewards are computed on the server. Client balances and scores are never trusted.
• Ledger, not balance. Balance is the sum of append-only ledger rows. No code updates a balance directly.
• Idempotent money. Every reward, purchase, webhook and settlement carries a unique key.
• Configurable. Reward values, coin packs, entry tables and prices come from the config table.
• Client-owned accounts. Cloud, store, ad, Agora and payment keys belong to the client and live in a secrets manager.
First release scope for Ludo: 2 to 4 players per board, entry tables read from config, and automatic settlement when a match ends. Other games plug in through the same game-module interface later (PRD Q1 is open).
Out of scope for this plan: client UI code, admin screens (only their APIs are covered), and any rupee-denominated entry fee or prize.
Architecture
Clients never touch the database. Every state change passes through the Next.js server or the realtime service.
[widget]
The REST API handles requests and writes ledger rows to PostgreSQL. The realtime gateway keeps live match state in Redis. Workers settle matches and run expiry jobs in the background.
Build phases
Build in the PRD’s order. Do not start a phase until the previous gate passes.
1.  Phase 0, foundation. Repositories, dev, staging and production environments, PostgreSQL with Prisma migrations, Redis, config service, logging and CI/CD. Gate: GET /health works on dev and staging, a merged PR deploys to staging, and config values read from the database without a redeploy.
2.  Phase 1, identity and wallet. Google, Facebook and guest login, sessions with refresh rotation, profile, languages, wallet ledger and signup bonus. Gate: each account gets exactly one signup bonus after retries, and an automated test proves balance equals the sum of ledger rows.
3.  Phase 2, Ludo and multiplayer. Game registry, entry tables, matchmaking queue, escrow debit and refund, realtime match engine, server-side dice and moves, and settlement. Gate: two real phones finish a full Ludo match, entry is deducted once and refunded fully on cancel, and a killed app rejoins within the timeout.
4.  Phase 3, rewards, ads and payments. Daily bonus, streak, referral, verified rewarded ads, coin packs through store billing, purchase verification, ad-free plan, in-app items and purchase records. Gate: a fake or replayed receipt credits zero coins, and every money movement traces from the ledger to a record.
5.  Phase 4, tournaments and social. Tournament engine, join and leave with refunds, leaderboards, friends, chat, invitations, VIP plans, voice and video tokens and push notifications. Gate: a full tournament pays its prize once, and blocked users cannot contact the blocker.
6.  Phase 5, admin, hardening and launch. Admin APIs for all 13 modules, roles, audit log, tests, security review, production deployment, store release and handover. Gate: every admin action is audited, critical tests pass on staging, and production backups have a tested restore.
Ludo depends on the Phase 1 wallet, so its match settlement cannot be tested end to end before the Phase 1 gate passes.
Modules
The backend has 13 modules in the Next.js codebase. Each one has its own service layer, Prisma queries, validation schemas and tests. Modules call each other through services, never through another module’s tables. Only the wallet module writes ledger rows.
Module	Owns	Main tables
auth	Login, guest linking, JWT, refresh rotation, sessions	users, auth_providers, sessions
users	Profile, language, country, unique player ID	users
config	Key/value settings, cache, admin edits	config
wallet	Ledger credit and debit, balances, history, admin adjustments	wallets, wallet_ledger
games	Game registry, entry tables, Ludo registration	games, game_tables
match	Matchmaking queue, room lifecycle, realtime engine, settlement	matches, match_players
tournament	Tournament engine, entries, ranking, prize settlement	tournaments, tournament_entries
rewards	Daily bonus, streak, referral, rewarded ads	daily_claims, referrals, ad_rewards
payments	Store receipt checks, gateway webhooks, purchases, memberships	purchases, memberships
social	Friends, chat, blocks, reports, invitations	friendships, chats, messages, reports
notifications	FCM push, schedules, audience segments	notifications
calls	Agora token issuing with VIP and friend gating	memberships, friendships
admin	Admin users, roles, permissions, admin APIs, audit log	admin_users, audit_logs
Admin panel
The admin panel is a Next.js app that calls the same backend and has no direct database access. It covers all 13 PRD modules: dashboard, users, games, coins, wallet, tournaments, VIP, ads, referral, leaderboards, notifications, reports and CMS. Each module is gated by one of four roles: Super Admin, Finance, Support or Content.
• Access. Admins sign in with a password and 2FA. Sessions expire after a time read from config.
• Audit. Every write records the actor, the before and after values and the IP address. The audit table is append-only, and each row’s hash covers the previous row’s hash.
• Live config. Prices, reward amounts, caps and placements change from the panel and take effect without a deploy.
• Build order. Dashboard, users and wallet first. Then coins, tournaments and approvals, games, VIP, ads, referral, leaderboards, notifications, reports and CMS.
• Full detail. The endpoints and role matrix are in the Database Schema and API Reference document.
Ludo match engine
The server runs every Ludo match. The client sends only the token it wants to move. The server rolls the dice and decides which moves are legal.
1.  Queue. A player sends match:join for a Ludo table. The Redis queue is keyed by game and table.
2.  Match found. When 2 to 4 players are queued, the server creates the match and debits entry coins in one transaction (MATCH_ENTRY, key match_id:user_id). It then sends match:found.
3.  Start. The server shuffles turn order with a cryptographic random source and gives each player four tokens.
4.  Roll. On each turn the server rolls with a cryptographic random source and stores the roll with its turn number. It then sends game:state.
5.  Move. The client sends game:input with a token ID. The server checks the turn, the roll and the rules, then applies the move, captures and home entry.
6.  Turn timer. A timer, read from config, auto-plays the move when it expires. A player who times out repeatedly is removed from the match.
7.  Disconnect. The turn is held for a reconnect window of 30 to 60 seconds. If the player does not return, the server auto-plays until the match ends or the player is removed.
8.  End. When a player’s four tokens reach home, the server ranks the players and settles once, in one transaction. The winner gets MATCH_WIN with key match_id:win. The match is then marked settled.
9.  Cancel before start. Every entry is refunded with MATCH_REFUND, keyed match_id:refund.
The rules live in one pure TypeScript package. The server uses it to decide every move. The Pixi client uses the same package only to animate what the server already decided. Every action is written to match_events with a sequence number, so a match can be replayed and flagged matches can be reviewed in the admin panel.
The payout split, the house share, the timer length and the bot rule (PRD Q5) come from config. The rule variant, such as the six-to-start rule, must be confirmed with the client before Phase 2 starts.
Wallet and payments
No balance is ever edited in place. A wallet balance is the sum of its ledger rows.
• Ledger row. Holds user ID, a signed integer amount in coins, a reason code, a reference type and ID, a unique idempotency key and a timestamp. Rows are never updated or deleted. A correction is a new reversing row.
• Debit guard. A debit runs in a transaction that locks the wallet row. It fails if the result would go below zero.
• Reason codes. SIGNUP_BONUS, DAILY_BONUS, STREAK_BONUS, REFERRAL, AD_REWARD, PURCHASE, ITEM_PURCHASE, MATCH_ENTRY, MATCH_REFUND, MATCH_WIN, TOURNAMENT_ENTRY, TOURNAMENT_PRIZE and ADMIN_ADJUST.
• Store purchases. The app sends the Google Play or Apple receipt. The backend verifies it with the store, saves a purchases row with the provider transaction ID and credits coins with key purchase:{provider}:{transaction_id}. A replayed receipt returns the original result and credits nothing new.
• Store refunds. A refund event writes a reversing debit. If the balance is too low, the account is frozen and finance is alerted.
• Gateway webhooks. Razorpay or Stripe webhooks are checked against their signature on the raw body. Each event is stored by its event ID, so a retry changes nothing.
• Rewarded ads. The ad network’s server-side callback is verified before 2,000 coins are credited. The key is the network transaction ID. The daily cap is read from config.
• Ad-free and VIP. A memberships row holds start and end dates. A scheduled job expires rows. Each ad request checks the membership.
• Prices. Coin packs, prices and rewards live in config. Each purchase stores the price it was sold at, so later price edits never change old records.
• Records. Each purchase keeps amount, currency, provider, transaction ID, status and invoice number. Records are never deleted. An admin export covers them.
Production readiness
Nothing ships until every row below has a passing check on staging.
Area	Requirement	Verified by
Security	HTTPS only, JWT with rotation, hashed secrets, role checks, rate limits on login	OWASP checklist and penetration test of payment and wallet endpoints
Secrets	Secrets manager only, separate keys per environment, nothing in the repo	Secrets scan in CI
Data privacy	Minimal personal data, DPDP Act 2023 deletion flow, encrypted backups	Data map review and a deletion test
Performance	API p95 under 300 ms, match start under 10 s, socket latency under 150 ms in region	Load test of matchmaking and sockets
Scale	Stateless API behind a load balancer, Redis adapter for sockets	Scale-out test with two instances
Testing	Unit and integration tests for wallet, rewards, purchases and settlement	Blocking CI gate
Reliability	Daily backups, restore drill, health checks, auto restart	Monthly restore drill
Observability	Structured logs, Sentry, uptime checks, alerts	Alert fire drill
Audit	Every admin action logged with before and after values, logs not editable	Audit test in the admin module
Deployment	Docker images, auto scaling, managed PostgreSQL and Redis, CDN, TLS	Staging matches production configuration
Migrations only move forward. Every schema change ships with its rollback plan. Feature switches live in the config table, so a feature can be turned off without a deploy.
Open decisions
The first decision changes the stack, so it needs a written change request before any code is written.
Decision	Why it matters	Default until answered
Client stack for Ludo	The PRD specifies Flutter, Unity and NestJS. Next.js, Prisma, PostgreSQL and PixiJS is a change request.	Use the new stack once approved in writing
Ludo rule variant	Six-to-start, capture and home rules change the match code	Standard Ludo rules in the shared package
No opponent found (PRD Q5)	Bots need a bot player type and fairness rules	Cancel with full refund
Payout split	Sets winner credit and the house share	None. The client must set it
Referral reward receiver (PRD Q3)	Decides who is credited and which fraud checks apply	Inviter only, after the invitee’s first settled match
Launch languages (PRD Q4)	Localisation files and right-to-left layout	English only
Target concurrent users (PRD Q7)	Server sizing and load test targets	None. Needed before the load test
Ad network and payment gateway (PRD Q8)	Callback formats and webhook code	None. Needed before Phase 3
Minimum Android and iOS versions (PRD Q8)	Build targets and billing and push API support	Android 8 and iOS 13, as in the PRD
Tournament tiers (PRD Q2)	Confirms coin-only entry and prizes	Coin-price tiers only, no cash
The second document in this set, the database schema and API reference, follows these defaults where the table shows one.