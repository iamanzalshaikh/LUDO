# Why the app felt slow, and how it was fixed

Measured on the development PC against the Neon database in Singapore, using a production build.
Repeat with: `npm run build`, then `node scripts/e2e-temp-db.mjs scripts/perf.mjs`.

## Before and after

| Call | Before | After |
| --- | --- | --- |
| Profile (`/me`) | ~1300 ms | ~130 ms |
| Wallet | ~950 ms | ~130 ms |
| Friends | ~1600 ms | ~260 ms |
| Tables | ~1600 ms | ~260 ms |
| Leaderboard | ~1300 ms | ~200 ms |
| Home screen, all calls together | 2370 ms | 860 ms |
| Very first sign-in | 3600 ms | 2650 ms |

## Causes

1. **A database setting that made every query about 5 times slower.** `pgbouncer=true` had been added to the
   connection while fixing dropped connections. One query took 316 ms with it and 64 ms without it. Removed.
   Do not add it back to `DATABASE_URL`.
2. **Sign-in was checked with two database trips, one after the other,** on every request. They now run together.
3. **Game settings were reloaded every 5 seconds while a request waited.** They now reload in the background.
4. **An expired login cost a wasted request.** The app now renews it before sending.
5. **A cold server.** The server now connects to the database as it starts, not on the first visit.

## What can still be slow

| Symptom | Reason | Fix |
| --- | --- | --- |
| First request after a quiet period takes seconds | Neon pauses an idle database | Use a plan that does not pause, or set `DB_KEEP_ALIVE=1` (uses more compute hours) |
| First visit to each page is slow with `npm run dev` | Development mode builds the page when you open it | Normal. Judge speed with `npm run build` then `npm start` |
| Every call is slow once deployed | The server is far from the database | Host in Singapore, next to the database |
| First sign-in takes about 2 seconds | New account, wallet, bonus and session are saved | Happens once per player |

## Load test: 120 players at once

Run with `npm run build`, then `node scripts/e2e-temp-db.mjs scripts/load.mjs` (`PLAYERS=300` to go higher).
Measured with the server on a development PC and the database in Singapore.

| | First run | After fixes |
| --- | --- | --- |
| Everyone signs in together | every one failed | all succeeded, about 5 s |
| Everyone seated (45 matches) | 81 s | 10 s (half within 8 s) |
| Roll or move | 0.8 s | 0.47 s typical, 0.76 s for 95 in 100 |
| Opponent sees the move | 2.4 s | 0.66 s typical, 1.1 s for 95 in 100 |
| Join a tournament (120 rush for 100 places) | timed out | exactly 100 let in, about 9 s |
| Coins | balanced | balanced |

Fixed: a deadlock when creating accounts, matches being formed one at a time, the database being read once per
viewer per second, and a tournament-wide lock held for every joiner.

Not tested: more than 120 players, a hosted server, or real phones on mobile data.

## Before many players arrive

- The app polls some screens every 3 to 5 seconds. With thousands of players, push those updates through the
  existing WebSocket instead.
- The server must run as **one** instance. Online status, rate limits and live match updates are held in memory.
  Running two or more needs a shared store such as Redis.
