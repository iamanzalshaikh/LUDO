Database Schema and API Reference - Ludo Gaming Platform
Dec 18, 2026 · @Edenza Tech
The PostgreSQL schema and the REST and socket APIs for the backend, derived from the Westmere PRD v1.0 and the Ludo match design.
Conventions
Every table and endpoint in this document follows these rules. A request that breaks them is refused.
• Versioning. All REST routes sit under /api/v1. The OpenAPI spec is served at /api/docs outside production.
• IDs. Primary keys are UUID v7, so they sort by time. The public player ID is a separate 8-digit code, unique across users.
• Time. Timestamps are timestamptz in UTC. Daily and streak logic uses server time only.
• Coins. Coins are whole numbers stored as bigint. Rupee amounts are stored as integer paise with a currency code.
• Auth. Requests send Authorization: Bearer <access token>. Access tokens last 15 minutes. Refresh tokens last 30 days, rotate on every use and are stored hashed. Admin tokens carry a role claim and require 2FA.
• Idempotency. Every money-moving POST requires an Idempotency-Key header. A repeat with the same key returns the stored response. Ledger rows keep their own unique key permanently.
• Errors. Every error returns { error: { code, message, details, request_id } }. Codes include UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, VALIDATION_FAILED, INSUFFICIENT_COINS, RATE_LIMITED, CONFLICT, IDEMPOTENCY_MISMATCH and PURCHASE_INVALID.
• Pagination. Lists use cursor and limit (maximum 100) and return { data, next_cursor }.
• Rate limits. Limits apply per user and per IP. Their values are read from config.
• Runtime. Route handlers run in Next.js. Prisma is the only data-access layer, and every money write runs in a database transaction.
Core schema
The identity and money tables. The wallet never stores a balance: a balance is the sum of its ledger rows.
Table	Purpose	Key columns	Constraints and indexes
users	Player account	id, player_code, display_name, avatar_key, language, country, status, created_at	player_code unique; status is active or blocked
auth_providers	Linked login identities	id, user_id, provider, provider_uid, linked_at	unique (provider, provider_uid); a guest upgrade moves the row, never copies it
sessions	Refresh-token sessions	id, user_id, device_id, refresh_token_hash, expires_at, revoked_at	index on refresh_token_hash; one live row per device when the session limit is 1
wallets	Lock point for debits	user_id, created_at	no balance column; one row per user
wallet_ledger	Append-only coin ledger	id, user_id, amount, reason, ref_type, ref_id, idempotency_key, created_at	amount is a non-zero bigint; unique idempotency_key; index (user_id, created_at); the app role has no UPDATE or DELETE grant
config	Editable values	key, value_json, version, updated_by, updated_at	every change writes an audit_logs row
purchases	Store and gateway purchases	id, user_id, provider, provider_txn_id, product_id, amount_minor, currency, status, coins_granted, created_at	unique (provider, provider_txn_id); status is pending, verified, refunded or failed
memberships	Ad-free and VIP periods	id, user_id, plan_id, starts_at, ends_at, source_purchase_id	index (user_id, ends_at)
daily_claims	Daily bonus history	id, user_id, claim_day, streak_day, claimed_at	unique (user_id, claim_day)
referrals	Referral links	id, inviter_id, invitee_id, status, rewarded_at, fraud_flag	unique invitee_id; inviter_id must differ from invitee_id
ad_rewards	Verified ad views	id, user_id, network_txn_id, coins, verified_at	unique network_txn_id
Game, social and admin schema
The tables for Ludo matches, tournaments, social features and admin control. Match results are written only by the server, and settlement runs once per match.
Table	Purpose	Key columns	Constraints and indexes
games	Game registry	id, code, name, min_players, max_players, rules_json, enabled	code unique; a game is switched off by flag, not by deploy
game_tables	Entry tables	id, game_id, entry_coins, player_cap, payout_rule_json, enabled	unique (game_id, entry_coins); values come from config
matches	One match	id, game_id, game_table_id, status, state_version, started_at, ended_at, settled_at, flagged	status is queued, running, finished or cancelled; settled_at is set once
match_players	Seats and results	match_id, user_id, seat, final_rank, entry_coins, payout_coins, timeouts	PK (match_id, user_id); unique (match_id, seat)
match_events	Ordered match actions	match_id, seq, actor_user_id, type, payload_json, server_time	PK (match_id, seq); dice results included; append-only
tournaments	Tournament setup	id, type, status, entry_coins, player_cap, starts_at, prize_pool_coins, approved_by	status moves only along the PRD state path
tournament_entries	Entries and results	id, tournament_id, user_id, status, rank, prize_coins	unique (tournament_id, user_id)
friendships	Friend graph	user_low, user_high, requested_by, status	check user_low < user_high; unique pair
blocks	Block list	blocker_id, blocked_id, created_at	PK (blocker_id, blocked_id); checked before every message, call and invite
chats	Conversations	id, type, created_at	one row per 1-to-1 pair
messages	Chat messages	id, chat_id, sender_id, body, created_at, read_at	index (chat_id, created_at); body length limit from config
reports	Abuse reports	id, reporter_id, target_user_id, reason, status, created_at	status is open, reviewed or actioned
notifications	Push history	id, user_id, category, title, status, created_at	category switch per user
admin_users	Admin accounts	id, email, role, totp_secret_encrypted, status	role is super_admin, finance, support or content
audit_logs	Immutable admin log	id, actor_id, action, target_type, target_id, before_json, after_json, ip, prev_hash, hash, created_at	no UPDATE or DELETE grant; each hash covers the previous hash
REST endpoints: accounts, wallet, rewards and payments
Each route below is under /api/v1. Money-moving POSTs need an Idempotency-Key header.
Method	Path	Purpose	Auth	Idempotency
POST	/auth/google	Sign in or sign up with a Google ID token	Public	No
POST	/auth/facebook	Sign in or sign up with a Facebook token	Public	No
POST	/auth/guest	Create or resume a guest by device ID	Public	No
POST	/auth/link	Link Google or Facebook to a guest, keeping coins	User	No
POST	/auth/refresh	Rotate the refresh token	Refresh token	No
POST	/auth/logout	End the current session	User	No
GET	/me	Read own profile	User	No
PATCH	/me	Update display name, avatar, language or country	User	No
GET	/wallet	Read the coin balance	User	No
GET	/wallet/ledger	Ledger history, cursor paged	User	No
GET	/config/public	Public values: coin packs, prices, entry tables	Public	No
GET	/games	Game list	User	No
GET	/games/:id/tables	Entry tables, each flagged as affordable or not	User	No
POST	/rewards/daily/claim	Claim the daily bonus, once per 24 hours of server time	User	Required
GET	/rewards/streak	Streak state and 7-day calendar	User	No
GET	/referral	Own referral code and link	User	No
POST	/referral/apply	Apply a referral code during signup	User	Required
POST	/ads/reward-callback	Ad network server-to-server callback	Network signature	Network transaction ID
GET	/store/packs	Coin packs and their store prices	User	No
POST	/purchases/verify	Verify a store receipt and credit coins	User	Required
POST	/webhooks/payment	Gateway webhook	Gateway signature	Event ID
GET	/purchases	Own purchases and invoices	User	No
GET	/subscriptions/me	Ad-free and VIP status	User	No
REST endpoints: matches, tournaments, social and admin
Admin routes need an admin token. The Auth column gives the minimum admin role, and super_admin always passes.
Method	Path	Purpose	Auth	Idempotency
GET	/matches/history	Own past matches and coin results	User	No
GET	/matches/:id	Match summary, result and player list	Player in match	No
GET	/tournaments	Tournament list by status	User	No
POST	/tournaments/:id/join	Join with coin entry, blocked if VIP-only or low balance	User	Required
POST	/tournaments/:id/leave	Leave before lock, full refund	User	Required
GET	/tournaments/:id/ranking	Ranking inside one tournament	User	No
GET	/leaderboard	Daily, weekly or all-time board, top 100 plus own rank. Query: scope, game	User	No
GET	/friends	Friends and pending requests	User	No
POST	/friends	Send a request by player code	User	No
POST	/friends/:id/accept	Accept a request	User	No
POST	/friends/:id/decline	Decline a request	User	No
DELETE	/friends/:id	Remove a friend	User	No
POST	/blocks/:userId	Block a user	User	No
DELETE	/blocks/:userId	Unblock a user	User	No
GET	/chats/:id/messages	Chat history, cursor paged	Chat member	No
POST	/reports	Report a user or a message	User	No
POST	/calls/token	Short-lived Agora token for friends or room members	User, plan checked	No
GET	/membership	VIP plans and own membership	User	No
GET	/notifications/settings	Push categories and their state	User	No
PATCH	/notifications/settings	Switch categories on or off	User	No
POST	/admin/auth/login	Admin sign-in with 2FA	Public	No
GET	/admin/dashboard	Live users, signups, revenue, active games	Any role	No
PATCH	/admin/config/:key	Change one config value, logged with before and after	Super admin	No
POST	/admin/coins/adjust	Manual bonus or deduction with a reason	Finance	Required
POST	/admin/tournaments/:id/approve	Approve results and credit prizes once	Super admin	Required
POST	/admin/users/:id/block	Block or unblock a user	Support	No
GET	/admin/wallet/ledger/export	Filtered ledger as CSV	Finance	No
POST	/admin/notifications	Send or schedule push by segment	Content	Required
GET	/admin/audit-logs	Search the audit log	Super admin	No
Realtime events
Clients send intent only. The server sends the full state after every accepted action, so a client never has to merge partial updates.
Direction	Event	Payload	Rules
Client to server	match:join	game_code, table_id	Queues the player. One queue entry per user per game
Client to server	match:leave	match_id	Leaves the queue. Allowed only before the match starts
Server to client	match:found	match_id, seat, players, turn_deadline	Sent once to each player when the match is created
Client to server	match:resume	match_id	Rejoins inside the reconnect window and returns the current state
Client to server	game:input	match_id, action, token_id, client_seq	Input only. Rate limited. The server checks turn, roll and legality
Server to client	game:state	match_id, state_version, state, turn, roll, deadline	Sent after each accepted action. Clients drop any state older than their version
Server to client	game:rejected	match_id, client_seq, reason	Sent for an illegal input. Nothing changes on the server
Server to client	game:end	match_id, ranks, payouts	Sent only after the settlement transaction commits
Client to server	chat:send	chat_id, body, client_msg_id	Deduplicated by client_msg_id. Block check before save
Server to client	chat:message	chat_id, message	Sent to online members. Offline members get a push
Both	presence	user_id, online	Shared with friends only. Heartbeat every 15 seconds
Reconnect window: 30 to 60 seconds, read from config. Every action increases state_version, so the server can reject duplicates and out-of-order inputs.
Admin panel API
All admin routes sit under /api/v1/admin and need an admin token. Every write creates an audit log row with the actor, the before and after values, and the IP address.
Module	Endpoints	Minimum role
Dashboard	GET /dashboard: live users, signups, revenue today and this month, active games, running tournaments	Any role
User management	GET /users?q= search, GET /users/:id profile, wallet and history, POST /users/:id/block, POST /users/:id/reset-guest-link, GET /users/:id/reports	Support
Game management	GET /games, POST /games, PATCH /games/:id for enable, player limits and payout rule, PUT /games/:id/tables for entry tables	Super Admin
Coin management	POST /coins/adjust for a bonus or deduction with a required reason, GET /economy/totals	Finance
Wallet	GET /wallet/ledger with filters, GET /wallet/ledger/export as CSV	Finance
Tournaments	GET /tournaments, POST /tournaments, PATCH /tournaments/:id, POST /tournaments/:id/approve, POST /tournaments/:id/cancel with refunds	Super Admin
VIP management	GET and POST /vip/plans, PATCH /vip/plans/:id, GET /vip/members	Finance
Ads management	GET and PATCH /ads/settings for network IDs, reward amount, daily cap and ad-free price, PATCH /ads/placements/:id to enable or disable	Super Admin
Referral	GET and PATCH /referral/settings for reward amount, GET /referral/tree, POST /referral/:id/flag	Support
Leaderboard	GET /leaderboards, POST /leaderboards/:scope/reset, POST /leaderboards/remove-user to strip a cheater from rankings	Super Admin
Notifications	POST /notifications to send or schedule by segment (all, VIP, inactive, language), GET /notifications	Content
Reports	GET /reports, PATCH /reports/:id to move a report between open, reviewed and actioned	Support
CMS	GET and PUT /cms/banners, /cms/announcements, /cms/translations/:lang, /cms/pages/:slug for terms and privacy, /cms/support-contacts	Content
Audit log	GET /audit-logs, search by actor, action and date	Super Admin
Admin accounts	POST /auth/login, POST /auth/2fa/verify, GET and POST /admins, PATCH /admins/:id for role changes	Super Admin
Role permissions
Role	Modules it can use
Super Admin	All modules
Finance	Dashboard, coin management, wallet, VIP management
Support	Dashboard, user management, referral, reports
Content	Dashboard, notifications, CMS
Admin accounts need a password and 2FA. Role changes and admin account changes are audited.