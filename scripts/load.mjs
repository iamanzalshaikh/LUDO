// Many players at once, behaving like the app does. Creates data, so only run it through
//   node scripts/e2e-temp-db.mjs scripts/load.mjs        (PLAYERS=120 by default)
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const PLAYERS = Number(process.env.PLAYERS ?? 120);
const PLAY_SECONDS = Number(process.env.PLAY_SECONDS ?? 60);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36);
const stats = {};
const failures = {};

async function call(who, label, method, path, body, key) {
  const start = performance.now();
  let status, data;
  try {
    const res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        "content-type": "application/json",
        // Each player on their own network, as real phones would be.
        "x-forwarded-for": who.ip,
        ...(who.token ? { authorization: `Bearer ${who.token}` } : {}),
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: body && JSON.stringify(body),
    });
    status = res.status;
    data = await res.json();
  } catch (error) {
    status = 0;
    data = { error: { message: error.message } };
  }
  (stats[label] ??= []).push(performance.now() - start);
  if (status !== 200) {
    const reason = `${label}: ${status} ${data.error?.message?.slice(0, 80)}`;
    failures[reason] = (failures[reason] ?? 0) + 1;
  }
  return { status, data };
}

function report(title) {
  console.log(`load --- ${title}`);
  for (const [label, times] of Object.entries(stats)) {
    times.sort((a, b) => a - b);
    const at = (q) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]);
    console.log(`load ${label.padEnd(14)} count ${String(times.length).padStart(5)}  median ${String(at(0.5)).padStart(6)} ms  95% ${String(at(0.95)).padStart(6)} ms  worst ${String(at(1)).padStart(6)} ms`);
    delete stats[label];
  }
  const failed = Object.entries(failures);
  for (const [reason, count] of failed) console.log(`load FAILED ${count}x ${reason}`);
  if (!failed.length) console.log("load no failed requests");
  for (const key of Object.keys(failures)) delete failures[key];
}

const players = Array.from({ length: PLAYERS }, (_, i) => ({ i, ip: `10.${(i >> 8) & 255}.${i & 255}.1`, seq: 0 }));

// 1. Everyone opens the app at the same moment.
await Promise.all(
  players.map(async (p) => {
    const res = await call(p, "sign in", "POST", "/auth/guest", { device_id: `load-${run}-${p.i}` });
    p.token = res.data.access_token;
    p.id = res.data.user?.id;
  }),
);
report(`${PLAYERS} players sign in together`);
const active = players.filter((p) => p.token);

// 2. Everyone taps Join: half on the 2-player table, half on a 4-player table.
const tables = (await call(active[0], "tables", "GET", "/games/ludo/tables")).data.data;
const two = tables.find((t) => t.player_cap === 2);
const four = tables.find((t) => t.player_cap === 4);
const joinStart = Date.now();
await Promise.all(
  active.map(async (p, n) => {
    let res = await call(p, "join", "POST", "/matchmaking/join", { game_code: "ludo", table_id: (n % 2 ? four : two).id });
    while (res.data.status !== "matched" && Date.now() - joinStart < 80_000) {
      await sleep(1500);
      res = await call(p, "waiting", "GET", "/matchmaking/current");
    }
    if (res.data.status === "matched") {
      p.match = res.data.match;
      p.matchedAfter = Date.now() - joinStart;
    }
  }),
);
const seated = active.filter((p) => p.match);
const matches = new Set(seated.map((p) => p.match.id));
const waits = seated.map((p) => p.matchedAfter).sort((a, b) => a - b);
report("everyone joins a table together");
console.log(`load seated ${seated.length}/${active.length} in ${matches.size} matches; half were in within ${waits[waits.length >> 1]} ms, the last after ${waits.at(-1)} ms`);

// 3. Everyone plays, with the live socket open, exactly like the match screen.
const delays = [];
const sentAt = new Map();
let playing = true;
function watch(p) {
  p.socket = new WebSocket(`${BASE.replace("http", "ws")}/ws`);
  p.socket.onopen = () => p.socket.send(JSON.stringify({ type: "watch", token: p.token, match_id: p.match.id }));
  p.socket.onmessage = (event) => {
    const { match } = JSON.parse(event.data);
    if (match.state_version < p.match.state_version) return;
    const sent = sentAt.get(`${match.id}:${match.state_version}`);
    if (sent && sent.by !== p.i) delays.push(Date.now() - sent.at);
    p.match = match;
  };
  p.socket.onclose = (event) => {
    if (playing && p.match.status === "running") failures[`socket closed: ${event.code}`] = (failures[`socket closed: ${event.code}`] ?? 0) + 1;
  };
}
async function play(p) {
  watch(p);
  await sleep(Math.random() * 1000);
  let lastPoll = Date.now() + Math.random() * 4000;
  while (playing && p.match.status === "running") {
    if (Date.now() - lastPoll > 4000) {
      lastPoll = Date.now();
      await call(p, "match refresh", "GET", `/matches/${p.match.id}`);
    }
    const m = p.match;
    if (m.your_turn) {
      await sleep(600 + Math.random() * 900); // thinking
      const fresh = p.match;
      if (!fresh.your_turn) continue;
      const action = fresh.phase === "roll" ? { action: "roll" } : { action: "move", token_id: fresh.legal_token_ids[0] };
      const version = fresh.state_version + 1;
      sentAt.set(`${fresh.id}:${version}`, { by: p.i, at: Date.now() });
      const res = await call(p, "roll or move", "POST", `/matches/${fresh.id}/input`, { ...action, client_seq: fresh.last_seq + 1 });
      if (res.data.match && res.data.match.state_version >= p.match.state_version) p.match = res.data.match;
    }
    await sleep(100);
  }
}
const games = seated.map(play);
await sleep(PLAY_SECONDS * 1000);
playing = false;
await Promise.all(games);
report(`${seated.length} players play for ${PLAY_SECONDS} seconds`);
delays.sort((a, b) => a - b);
console.log(`load opponent sees the move after: median ${delays[delays.length >> 1]} ms, 95% ${delays[Math.floor(delays.length * 0.95)]} ms (${delays.length} moves)`);

// 4. Everyone stops touching the phone: turn timers must finish every match and pay the winners.
const finishStart = Date.now();
const finished = new Set();
while (finished.size < matches.size && Date.now() - finishStart < 300_000) {
  await Promise.all(
    [...matches].filter((id) => !finished.has(id)).map(async (id) => {
      const p = seated.find((x) => x.match.id === id);
      const res = await call(p, "match refresh", "GET", `/matches/${id}`);
      if (res.data.status === "finished" && res.data.settled_at) finished.add(id);
    }),
  );
  await sleep(2000);
}
for (const p of seated) p.socket.close();
report("idle players are timed out");
console.log(`load matches finished ${finished.size}/${matches.size}`);

// 5. No coin was created or lost.
let total = 0;
for (let i = 0; i < active.length; i += 10) {
  const balances = await Promise.all(active.slice(i, i + 10).map((p) => call(p, "wallet", "GET", "/wallet")));
  total += balances.reduce((sum, res) => sum + res.data.balance, 0);
}
const expected = active.length * 5000;
console.log(`load coins: ${total} held, ${expected} issued -> ${total === expected ? "balanced" : "MISMATCH"}`);

// 6. A tournament that everyone rushes to join, then the admin pays it out.
const admin = { ip: "10.250.0.1" };
admin.token = (await call(admin, "admin", "POST", "/admin/auth/login", { email: process.env.SEED_SUPER_ADMIN_EMAIL, password: process.env.SEED_SUPER_ADMIN_PASSWORD })).data.access_token;
const cup = (await call(admin, "admin", "POST", "/admin/tournaments", { type: "load_cup", entry_coins: 100, player_cap: 100, starts_at: new Date(Date.now() + 3_600_000).toISOString() })).data;
const joins = await Promise.all(active.map((p) => call(p, "cup join", "POST", `/tournaments/${cup.id}/join`, {}, `cup-${run}-${p.i}`)));
const entered = active.filter((_, n) => joins[n].status === 200);
const row = (await call(active[0], "cup list", "GET", "/tournaments")).data.data.find((t) => t.id === cup.id);
console.log(`load tournament: ${entered.length} got in (cap ${row.player_cap}), ${active.length - entered.length} turned away, pool ${row.prize_pool_coins}`);
assert.equal(row.players, entered.length);
assert.equal(row.prize_pool_coins, entered.length * 100);
const ranking = entered.map((p, n) => ({ user_id: p.id, rank: n + 1 }));
const approved = await call(admin, "cup approve", "POST", `/admin/tournaments/${cup.id}/approve`, { ranking }, `approve-${run}`);
const first = (await call(entered[0], "wallet", "GET", "/wallet")).data.balance;
const second = (await call(entered[1], "wallet", "GET", "/wallet")).data.balance;
let after = 0;
for (let i = 0; i < active.length; i += 10) {
  const balances = await Promise.all(active.slice(i, i + 10).map((p) => call(p, "wallet", "GET", "/wallet")));
  after += balances.reduce((sum, res) => sum + res.data.balance, 0);
}
console.log(`load tournament payout: approve ${approved.status}, 1st now ${first}, 2nd now ${second}, total coins ${after === expected ? "balanced" : `MISMATCH ${after}`}`);
report("tournament");
