// End-to-end check against a running server. Creates data, so point it at a throwaway database.
// It expects a short turn timer in config (turn_timeout_seconds=10, match_gather_seconds=0).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;

async function call(method, path, { token, body, key } = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
}

async function ok(method, path, options) {
  const res = await call(method, path, options);
  assert.equal(res.status, 200, `${method} ${path} -> ${res.status} ${JSON.stringify(res.data)}`);
  return res.data;
}

async function step(name, fn) {
  await fn();
  passed += 1;
  console.log("ok -", name);
}

const run = Date.now().toString(36);
let a, b, admin;
const balance = async (p) => (await ok("GET", "/wallet", { token: p.access_token })).balance;

await step("health", async () => {
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
});

await step("guest sign-in gives the signup bonus exactly once", async () => {
  a = await ok("POST", "/auth/guest", { body: { device_id: `e2e-a-${run}` } });
  const again = await ok("POST", "/auth/guest", { body: { device_id: `e2e-a-${run}` } });
  b = await ok("POST", "/auth/guest", { body: { device_id: `e2e-b-${run}` } });
  assert.equal(a.balance, 5000);
  assert.equal(again.balance, 5000);
  assert.equal(again.user.id, a.user.id);
  a = again;
});

await step("auth is enforced and refresh rotates", async () => {
  assert.equal((await call("GET", "/wallet")).status, 401);
  assert.equal((await call("GET", "/admin/dashboard", { token: a.access_token })).status, 401);
  const next = await ok("POST", "/auth/refresh", { body: { refresh_token: b.refresh_token } });
  assert.equal((await call("POST", "/auth/refresh", { body: { refresh_token: b.refresh_token } })).status, 401);
  b = { ...b, ...next };
});

await step("daily bonus is idempotent and once per day", async () => {
  assert.equal((await call("POST", "/rewards/daily/claim", { token: a.access_token })).status, 400);
  const first = await ok("POST", "/rewards/daily/claim", { token: a.access_token, key: `d-${run}` });
  const replay = await ok("POST", "/rewards/daily/claim", { token: a.access_token, key: `d-${run}` });
  assert.deepEqual(replay, first);
  assert.equal((await call("POST", "/rewards/daily/claim", { token: a.access_token, key: `e-${run}` })).status, 409);
  assert.equal(await balance(a), 5200);
});

await step("match: entry debited once, timeout removes a player, winner settled once", async () => {
  const tables = await ok("GET", "/games/ludo/tables", { token: a.access_token });
  const table = tables.data.find((t) => t.player_cap === 2);
  const join = (p) => ok("POST", "/matchmaking/join", { token: p.access_token, body: { game_code: "ludo", table_id: table.id } });
  assert.equal((await join(a)).status, "queued");
  const second = await join(b);
  assert.equal(second.status, "matched");
  const id = second.match.id;
  assert.equal(await balance(a), 5100);
  assert.equal(await balance(b), 4900);

  const seatA = second.match.players.find((p) => p.user_id === a.user.id).seat;
  const onTurn = second.match.turn_seat === seatA ? a : b;
  const other = onTurn === a ? b : a;
  const wrong = await ok("POST", `/matches/${id}/input`, { token: other.access_token, body: { action: "roll", client_seq: 1 } });
  assert.equal(wrong.accepted, false);
  const rolled = await ok("POST", `/matches/${id}/input`, { token: onTurn.access_token, body: { action: "roll", client_seq: 1 } });
  assert.equal(rolled.accepted, true, JSON.stringify(rolled));
  assert.ok(rolled.roll >= 1 && rolled.roll <= 6);

  // The waiting player is told over the socket, without asking.
  const socket = new WebSocket(`${BASE.replace("http", "ws")}/ws`);
  const seen = [];
  socket.onopen = () => socket.send(JSON.stringify({ type: "watch", token: other.access_token, match_id: id }));
  socket.onmessage = (event) => seen.push({ at: Date.now(), ...JSON.parse(event.data) });
  for (let i = 0; i < 50 && !seen.length; i++) await sleep(100);
  assert.equal(seen[0]?.type, "match", JSON.stringify(seen[0]));
  const version = seen[0].match.state_version;
  let pushed;
  const from = Date.now();
  for (let i = 0; i < 150 && !pushed; i++) {
    await sleep(100);
    pushed = seen.find((m) => m.match.state_version > version);
  }
  assert.ok(pushed, "no push after the turn timer ran out");
  assert.ok(pushed.match.last, "push says what happened");
  console.log("   socket push arrived", pushed.at - from, "ms after subscribing");

  let match;
  for (let i = 0; i < 110; i++) {
    await sleep(1100);
    match = await ok("GET", `/matches/${id}`, { token: a.access_token });
    if (match.status === "finished") break;
  }
  assert.equal(match.status, "finished");
  assert.ok(match.settled_at);
  // The socket's final message can trail the poll above by a moment.
  for (let i = 0; i < 80 && seen.at(-1).match.status !== "finished"; i++) await sleep(100);
  assert.equal(seen.at(-1).match.status, "finished", "the socket never reported the result");
  socket.close();
  await ok("GET", `/matches/${id}`, { token: b.access_token });
  assert.equal((await balance(a)) + (await balance(b)), 10200);
  const history = await ok("GET", "/matches/history", { token: a.access_token });
  assert.equal(history.data.length, 1);
});

await step("balance equals the sum of ledger rows", async () => {
  for (const p of [a, b]) {
    const ledger = await ok("GET", "/wallet/ledger?limit=100", { token: p.access_token });
    assert.equal(ledger.data.reduce((sum, row) => sum + row.amount, 0), await balance(p));
  }
});

await step("unconfigured purchases, webhooks and social logins are refused", async () => {
  const buy = await call("POST", "/purchases/verify", { token: a.access_token, key: `p-${run}`, body: { provider: "google_play", product_id: "coins_small", provider_txn_id: run, receipt: "fake" } });
  assert.equal(buy.data.error.code, "PURCHASE_INVALID");
  assert.equal((await call("POST", "/webhooks/payment", { body: { event_id: "x" } })).status, 403);
  assert.equal((await call("POST", "/auth/google", { body: { id_token: "x", device_id: `e2e-a-${run}` } })).status, 403);
});

await step("email accounts: a guest keeps their coins, wrong passwords are refused", async () => {
  const device = `e2e-mail-${run}`;
  const guest = await ok("POST", "/auth/guest", { body: { device_id: device } });
  const account = { email: `p-${run}@ludo.test`, password: "e2e-password-1", display_name: "Mail Player", device_id: device };
  const made = await ok("POST", "/auth/register", { body: account });
  assert.equal(made.user.id, guest.user.id);
  assert.equal(made.balance, 5000);
  assert.equal((await call("POST", "/auth/register", { body: account })).status, 409);
  assert.equal((await call("POST", "/auth/login", { body: { ...account, password: "not-it-at-all" } })).status, 401);
  const back = await ok("POST", "/auth/login", { body: { email: account.email.toUpperCase(), password: account.password, device_id: "another-phone" } });
  assert.equal(back.user.id, guest.user.id);
  const after = await ok("POST", "/auth/guest", { body: { device_id: device } });
  assert.notEqual(after.user.id, guest.user.id);
  await ok("GET", "/notifications", { token: back.access_token });
});

await step("friends, chat and block", async () => {
  await ok("POST", "/friends", { token: a.access_token, body: { player_code: b.user.player_code } });
  const asked = await ok("GET", "/friends", { token: b.access_token });
  assert.equal(asked.data[0].incoming, true);
  assert.ok((await ok("GET", "/notifications", { token: b.access_token })).data.some((n) => n.title === "Friend request"));
  const accepted = await ok("POST", `/friends/${a.user.id}/accept`, { token: b.access_token });
  // The friend sees a new message over the socket, without asking.
  const chatSocket = new WebSocket(`${BASE.replace("http", "ws")}/ws`);
  const heard = [];
  chatSocket.onopen = () => chatSocket.send(JSON.stringify({ type: "chat", token: b.access_token, chat_id: accepted.chat_id }));
  chatSocket.onmessage = (event) => heard.push(JSON.parse(event.data));
  await sleep(1500);
  const sentAt = Date.now();
  await ok("POST", `/chats/${accepted.chat_id}/messages`, { token: a.access_token, body: { body: "live", client_msg_id: `live-${run}` } });
  for (let n = 0; n < 40 && !heard.length; n++) await sleep(50);
  assert.equal(heard[0]?.message?.body, "live", "no live chat message");
  console.log("   chat message arrived within", Date.now() - sentAt, "ms of sending");
  chatSocket.close();
  const send = () => ok("POST", `/chats/${accepted.chat_id}/messages`, { token: a.access_token, body: { body: "hi", client_msg_id: "m1" } });
  assert.equal((await send()).id, (await send()).id);
  await ok("POST", `/blocks/${a.user.id}`, { token: b.access_token });
  assert.equal((await call("POST", `/chats/${accepted.chat_id}/messages`, { token: a.access_token, body: { body: "again", client_msg_id: "m2" } })).status, 403);
});

await step("admin signs in with email and password, and a wrong password is refused", async () => {
  const creds = { email: process.env.SEED_SUPER_ADMIN_EMAIL, password: process.env.SEED_SUPER_ADMIN_PASSWORD };
  assert.equal((await call("POST", "/admin/auth/login", { body: { ...creds, password: "wrong-password" } })).status, 401);
  admin = await ok("POST", "/admin/auth/login", { body: creds });
  assert.ok(admin.access_token);
});

await step("admin coin adjustment is idempotent and audited", async () => {
  const before = await balance(a);
  const options = { token: admin.access_token, key: `adj-${run}`, body: { user_id: a.user.id, amount: 500, reason: "e2e" } };
  await ok("POST", "/admin/coins/adjust", options);
  await ok("POST", "/admin/coins/adjust", options);
  assert.equal(await balance(a), before + 500);
  const mismatch = await call("POST", "/admin/coins/adjust", { ...options, body: { ...options.body, amount: 900 } });
  assert.equal(mismatch.data.error.code, "IDEMPOTENCY_MISMATCH");
  const audit = await ok("GET", "/admin/audit-logs?action=COIN_ADJUST", { token: admin.access_token });
  assert.equal(audit.data.length, 1);
  await ok("GET", "/admin/dashboard", { token: admin.access_token });
});

await step("a tournament made by admin shows in the app and both sides count who joined", async () => {
  const made = await ok("POST", "/admin/tournaments", { token: admin.access_token, body: { type: "Sunday Cup", entry_coins: 0, player_cap: 4, starts_at: new Date(Date.now() + 3600e3).toISOString() } });
  const find = async () => (await ok("GET", "/tournaments", { token: a.access_token })).data.find((t) => t.id === made.id);
  assert.equal((await find()).type, "Sunday Cup");
  await ok("POST", `/tournaments/${made.id}/join`, { token: a.access_token, key: "join-count" + run, body: {} });
  const seen = await find();
  assert.equal(seen.players, 1);
  assert.equal(seen.joined, true);
  const listed = (await ok("GET", "/admin/tournaments", { token: admin.access_token })).data.find((t) => t.id === made.id);
  assert.equal(listed.players, 1);
  await ok("POST", `/admin/tournaments/${made.id}/cancel`, { token: admin.access_token, body: {} });
});

await step("tournament rejoin is charged again and the prize is paid once", async () => {
  const event = await ok("POST", "/admin/tournaments", { token: admin.access_token, body: { entry_coins: 100, player_cap: 4, starts_at: new Date(Date.now() + 3600e3).toISOString() } });
  const start = await balance(a);
  const act = (p, verb, key) => ok("POST", `/tournaments/${event.id}/${verb}`, { token: p.access_token, key, body: {} });
  await act(a, "join", "j1" + run);
  await act(a, "leave", "l1" + run);
  await act(a, "join", "j2" + run);
  assert.equal(await balance(a), start - 100);
  await act(b, "join", "j3" + run);
  const approve = { token: admin.access_token, body: { ranking: [{ user_id: a.user.id, rank: 1 }, { user_id: b.user.id, rank: 2 }] } };
  await ok("POST", `/admin/tournaments/${event.id}/approve`, { ...approve, key: "ap1" + run });
  await ok("POST", `/admin/tournaments/${event.id}/approve`, { ...approve, key: "ap2" + run });
  assert.equal(await balance(a), start - 100 + 140);
});


await step("razorpay: forged and unpaid payments give nothing, a paid order is granted exactly once", async () => {
  if (!process.env.RAZORPAY_KEY_SECRET) return console.log("   skipped: no Razorpay test keys");
  assert.ok(process.env.RAZORPAY_KEY_ID.startsWith("rzp_test_"), "refusing to test with live keys");
  const sign = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
  const before = await balance(a);
  const order = await ok("POST", "/payments/order", { token: a.access_token, body: { product_id: "coins_small" } });
  assert.equal(order.amount, 4900);
  const pay = (signature) => call("POST", "/payments/confirm", { token: a.access_token, body: { order_id: order.order_id, payment_id: "pay_e2e", signature } });
  assert.equal((await pay("0".repeat(64))).status, 400);
  const unpaid = await pay(sign(process.env.RAZORPAY_KEY_SECRET, `${order.order_id}|pay_e2e`));
  assert.equal(unpaid.data.status, "pending", JSON.stringify(unpaid.data));
  assert.equal((await ok("POST", "/payments/reconcile", { token: a.access_token, body: {} })).granted, 0);
  assert.equal(await balance(a), before);

  const event = JSON.stringify({ event: "order.paid", payload: { order: { entity: { id: order.order_id } } } });
  const hook = (signature) => fetch(`${BASE}/api/v1/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": signature }, body: event });
  assert.equal((await hook("0".repeat(64))).status, 401);
  assert.equal((await hook(sign("e2e-webhook-secret", event))).status, 200);
  assert.equal((await hook(sign("e2e-webhook-secret", event))).status, 200);
  assert.equal(await balance(a), before + 10000);
});

await step("signing out and blocking take effect at once", async () => {
  const p = await ok("POST", "/auth/guest", { body: { device_id: `e2e-out-${run}` } });
  await ok("GET", "/me", { token: p.access_token });
  await ok("POST", "/auth/logout", { token: p.access_token, body: {} });
  assert.equal((await call("GET", "/me", { token: p.access_token })).status, 401);
  const q = await ok("POST", "/auth/guest", { body: { device_id: `e2e-block-${run}` } });
  await ok("GET", "/me", { token: q.access_token });
  const boss = await ok("POST", "/admin/auth/login", { body: { email: process.env.SEED_SUPER_ADMIN_EMAIL, password: process.env.SEED_SUPER_ADMIN_PASSWORD } });
  await ok("POST", `/admin/users/${q.user.id}/block`, { token: boss.access_token, body: { blocked: true } });
  assert.notEqual((await call("GET", "/me", { token: q.access_token })).status, 200);
});

console.log(`\n${passed} checks passed`);
