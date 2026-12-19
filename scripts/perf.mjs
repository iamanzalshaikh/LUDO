// Times the API calls the app makes on opening. Run: node scripts/e2e-temp-db.mjs scripts/perf.mjs
const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const run = Date.now().toString(36);
let token;
async function time(label, method, path, body) {
  const start = performance.now();
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const data = await res.json();
  console.log("perf", label.padEnd(28), String(Math.round(performance.now() - start)).padStart(6), "ms", res.status === 200 ? "" : res.status);
  return data;
}
token = (await time("guest sign-in (first call)", "POST", "/auth/guest", { device_id: `perf-${run}` })).access_token;
const paths = ["/me", "/rewards/streak", "/notifications", "/friends", "/wallet", "/games/ludo/tables", "/leaderboard?scope=weekly&game=ludo", "/tournaments"];
for (const path of paths) await time(path.split("?")[0], "GET", path);
for (let round = 0; round < 2; round++) {
  const totals = [];
  for (const path of paths) {
    const start = performance.now();
    await fetch(`${BASE}/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } });
    totals.push(`${path.split("?")[0]} ${Math.round(performance.now() - start)}`);
  }
  console.log("perf warm:", totals.join(" | "));
}
const start = performance.now();
await Promise.all(["/me", "/rewards/streak", "/notifications", "/friends"].map((path) => fetch(`${BASE}/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })));
console.log("perf home screen, all calls together", Math.round(performance.now() - start), "ms");
