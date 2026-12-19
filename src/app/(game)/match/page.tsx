"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Coins, Crown, Home, LogOut, Volume2, VolumeX } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { BoardToken } from "@/components/game/PixiBoard";
import { SEAT_HEX } from "@/components/game/colors";
import { api } from "../../lib/api";
import { useMatchSocket } from "../../lib/socket";
import { isMuted, play, setMuted, unlockSound } from "../../lib/sound";
import { Note, num } from "../../ui/shell";

// PixiJS needs a browser, so both canvases are loaded on the client only.
const PixiBoard = dynamic(() => import("@/components/game/PixiBoard"), { ssr: false, loading: () => <div className="aspect-square animate-pulse rounded-[26px] bg-white/5" /> });
const PixiDice = dynamic(() => import("@/components/game/PixiDice"), { ssr: false });

const TUMBLE_MS = 700;

type Player = { user_id: string; display_name: string; seat: number; removed: boolean; rank: number | null };
type Match = {
  id: string;
  status: string;
  state_version: number;
  seat: number | null;
  your_turn: boolean;
  turn_deadline: string | null;
  turn_seconds?: number;
  server_now: string;
  turn_seat: number;
  phase: "roll" | "move" | "ended";
  roll: number | null;
  settled_at: string | null;
  last_seq: number;
  last: { seat: number; kind: "roll" | "move" | "auto" | "removed"; roll: number | null; captured?: boolean } | null;
  legal_token_ids: string[];
  tokens: BoardToken[];
  players: Player[];
  results?: { seat: number; entry_coins: number; payout_coins: number }[];
  /** Set on arrival, so the countdown does not depend on this phone's clock. */
  received_at?: number;
};

/** Never replace a newer state with an older one; keep what only some replies carry. */
function newest(prev: Match | undefined, next: Match): Match {
  if (prev && next.state_version < prev.state_version) return prev;
  if (prev && next.state_version === prev.state_version && next.settled_at === prev.settled_at && (prev.results || !next.results)) return prev;
  return { ...next, results: next.results ?? prev?.results, turn_seconds: next.turn_seconds ?? prev?.turn_seconds, received_at: Date.now() };
}

/** Says what just happened, in the player's words. */
function describe(match: Match) {
  const last = match.last;
  if (!last) return "Game on. Roll a six to bring a pawn out.";
  const mine = last.seat === match.seat;
  const who = mine ? "You" : (match.players.find((p) => p.seat === last.seat)?.display_name ?? "Opponent");
  if (last.kind === "removed") return `${who} ran out of time and left the table`;
  if (last.kind === "move") return last.captured ? `💥 ${who} captured a pawn` : `${who} moved ${last.roll}`;
  const passed = last.kind === "roll" && match.phase === "roll" && match.turn_seat !== last.seat;
  if (last.kind === "auto") return `Time up. ${mine ? "Your" : `${who}'s`} ${last.roll} was played automatically`;
  return `${who} rolled ${last.roll}${passed ? " · no move" : ""}`;
}

function Plaque({ player, match, left }: { player: Player; match: Match; left: number }) {
  const turn = match.phase !== "ended" && match.turn_seat === player.seat;
  const color = SEAT_HEX[player.seat].css;
  const home = match.tokens.filter((t) => t.seat === player.seat && t.pos === 56).length;
  return (
    <motion.div animate={{ scale: turn ? 1.03 : 1 }} className={`panel relative overflow-hidden !rounded-2xl p-2.5 ${turn ? "!border-gold shadow-[0_0_24px_-6px_rgb(232_182_76/0.7)]" : ""} ${player.removed ? "opacity-40" : ""}`}>
      <div className="flex items-center gap-2.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full font-extrabold text-white ring-2 ring-white/30" style={{ background: color }}>
          {player.display_name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-extrabold">{player.seat === match.seat ? "You" : player.display_name}</span>
          <span className="mt-1 flex items-center gap-1" aria-label={`${home} of 4 pawns home`}>
            {player.removed ? null : <span className="order-last ml-1 text-[10px] font-bold tabular-nums text-sage">{home}/4</span>}
            {player.removed ? (
              <span className="text-[11px] text-sage">Left</span>
            ) : (
              [0, 1, 2, 3].map((i) => <Home key={i} className="h-3 w-3" style={{ color: i < home ? color : "rgb(255 255 255 / 0.2)" }} />)
            )}
          </span>
        </span>
      </div>
      {turn && <span className="absolute bottom-0 left-0 h-[3px] bg-gradient-to-r from-gold to-gold-2 transition-[width] duration-300 ease-linear" style={{ width: `${Math.min(100, (left / (match.turn_seconds || 20)) * 100)}%` }} />}
    </motion.div>
  );
}

function Confetti() {
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden motion-reduce:hidden" aria-hidden>
      {Array.from({ length: 70 }, (_, i) => (
        <motion.span
          key={i}
          className="absolute top-0 h-2.5 w-1.5 rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, background: i % 5 === 0 ? "#ffe1a0" : SEAT_HEX[i % 4].css }}
          initial={{ y: -40, rotate: 0, opacity: 1 }}
          animate={{ y: "105vh", rotate: (i % 2 ? 1 : -1) * 720, x: ((i % 7) - 3) * 18 }}
          transition={{ duration: 2.4 + (i % 6) * 0.3, delay: (i % 12) * 0.12, repeat: 1, ease: "easeIn" }}
        />
      ))}
    </div>
  );
}

/** A big word over the board when something worth cheering happens. */
function useMoments(match: Match | undefined) {
  const [moment, setMoment] = useState<{ key: number; text: string }>();
  const seen = useRef<Match>(undefined);
  useEffect(() => {
    const before = seen.current;
    seen.current = match;
    if (!match || !before || before.id !== match.id) return;
    const homes = (m: Match) => m.tokens.filter((t) => t.pos === 56).length;
    const newRoll = match.last?.kind === "roll" && match.state_version > before.state_version;
    let text = "";
    if (homes(match) > homes(before)) text = "🏠 Home!";
    else if (match.last?.captured && match.state_version > before.state_version) text = "💥 Captured!";
    else if (newRoll && match.last?.roll === 6 && match.turn_seat === match.last.seat) {
      text = "🎲 Six!";
      play("six");
    }
    if (text) setMoment({ key: match.state_version, text });
  }, [match]);
  useEffect(() => {
    if (!moment) return;
    const timer = setTimeout(() => setMoment(undefined), 1300);
    return () => clearTimeout(timer);
  }, [moment]);
  return moment;
}

export default function MatchScreen() {
  const [id, setId] = useState("");
  const [shown, setShown] = useState<Match>();
  const [die, setDie] = useState(6);
  const [rolling, setRolling] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const [now, setNow] = useState(0);
  const tumbleStart = useRef(0);
  const client = useQueryClient();
  const key = ["match", id];
  const receive = (next: Match) => client.setQueryData<Match>(key, (prev) => newest(prev, next));

  useEffect(() => {
    setId(new URLSearchParams(window.location.search).get("id") ?? "");
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);

  // The socket delivers changes instantly; this slow poll only covers a dropped connection.
  const [live, setLive] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => newest(client.getQueryData<Match>(key), await api<Match>("GET", `/matches/${id}`)),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data?.settled_at && q.state.data.results ? false : live ? 8000 : 1500),
  });
  const latest = query.data;
  const connected = useMatchSocket<Match>(id, Boolean(latest?.settled_at && latest.results), receive);
  useEffect(() => setLive(connected), [connected]);

  // What is on screen trails the server by one dice throw, so both players watch it land.
  useEffect(() => {
    if (!latest) return;
    const fresh = shown && latest.state_version > shown.state_version;
    const thrown = latest.last && (latest.last.kind === "roll" || latest.last.kind === "auto") ? latest.last.roll : null;
    if (!fresh || !thrown) {
      if (!shown && latest.roll) setDie(latest.roll);
      setShown(latest);
      return;
    }
    tumbleStart.current ||= Date.now();
    setRolling(true);
    const timer = setTimeout(
      () => {
        tumbleStart.current = 0;
        setRolling(false);
        setDie(thrown);
        setShown(latest);
      },
      Math.max(0, TUMBLE_MS - (Date.now() - tumbleStart.current)),
    );
    return () => clearTimeout(timer);
    // Runs once per server state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);

  async function input(action: "roll" | "move", tokenId?: string) {
    if (!latest || !shown || sending) return;
    setSending(true);
    setProblem("");
    if (action === "roll") {
      tumbleStart.current = Date.now();
      setRolling(true);
    } else if (shown.roll) {
      // Start walking the pawn now; the server's answer confirms it.
      setShown({ ...shown, legal_token_ids: [], tokens: shown.tokens.map((t) => (t.id === tokenId ? { ...t, pos: t.pos < 0 ? 0 : t.pos + shown.roll! } : t)) });
    }
    try {
      const result = await api<{ accepted: boolean; match: Match }>("POST", `/matches/${id}/input`, { action, token_id: tokenId, client_seq: latest.last_seq + 1 });
      receive(result.match);
      // Refused means the turn moved on (usually the timer): show the server's board again.
      if (!result.accepted) {
        tumbleStart.current = 0;
        setRolling(false);
        setShown(client.getQueryData<Match>(key));
      }
    } catch (error) {
      tumbleStart.current = 0;
      setRolling(false);
      setShown(client.getQueryData<Match>(key));
      setProblem(error instanceof Error ? error.message : "Could not reach the server");
    } finally {
      setSending(false);
    }
  }

  const moment = useMoments(shown);
  const [muted, setQuiet] = useState(false);
  useEffect(() => {
    setQuiet(isMuted());
    return unlockSound();
  }, []);

  const finished = Boolean(shown && shown.phase === "ended");
  const myTurn = Boolean(shown?.your_turn && !finished);
  const secondsLeft = shown?.turn_deadline ? Math.ceil((Date.parse(shown.turn_deadline) - Date.parse(shown.server_now) - (now - (shown.received_at ?? now))) / 1000) : 0;
  const iWon = shown?.players.find((p) => p.rank === 1)?.seat === shown?.seat;
  useEffect(() => {
    if (rolling) play("dice");
    else if (shown) play("land");
    // Only the start and end of a throw make a sound.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolling]);
  useEffect(() => {
    if (myTurn) play("turn");
  }, [myTurn]);
  useEffect(() => {
    if (myTurn && secondsLeft > 0 && secondsLeft <= 5) play("tick");
  }, [myTurn, secondsLeft]);
  useEffect(() => {
    if (finished) play(iWon ? "win" : "lose");
  }, [finished, iWon]);

  const match = shown;
  if (!match) return <p className="pt-20 text-center text-sm text-sage">{query.error?.message ?? "Setting up the table…"}</p>;

  const over = match.phase === "ended" || match.status === "finished" || match.status === "cancelled";
  const elapsed = now - (match.received_at ?? now);
  const left = match.turn_deadline ? Math.max(0, (Date.parse(match.turn_deadline) - Date.parse(match.server_now) - elapsed) / 1000) : 0;
  const winner = match.players.find((p) => p.rank === 1);
  const won = winner?.seat === match.seat;
  const prize = latest?.results?.find((r) => r.seat === winner?.seat)?.payout_coins;
  const pot = latest?.results?.reduce((sum, r) => sum + r.entry_coins, 0) ?? 0;
  const caughtUp = match.state_version === latest?.state_version;
  const mine = match.your_turn && caughtUp && !sending && !rolling && !over;
  const canRoll = mine && match.phase === "roll";
  const me = match.players.find((p) => p.seat === match.seat);
  const others = match.players.filter((p) => p.seat !== match.seat);

  return (
    <div className="flex min-h-full flex-col">
      <header className="mb-3 flex items-center justify-between gap-3">
        <Link href="/" aria-label="Leave table" className="btn-line !min-h-9 h-9 !px-3 text-xs">
          <LogOut className="h-4 w-4" /> Exit
        </Link>
        <p className="font-display text-sm font-semibold text-gold-2">Ludo Royale</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={muted ? "Turn sound on" : "Turn sound off"}
            className="panel grid h-9 w-9 place-items-center !rounded-full"
            onClick={() => {
              setMuted(!muted);
              setQuiet(!muted);
            }}
          >
            {muted ? <VolumeX className="h-4 w-4 text-sage" /> : <Volume2 className="h-4 w-4 text-gold" />}
          </button>
          <p className="panel flex items-center gap-1.5 !rounded-full px-3 py-1.5 text-xs font-extrabold tabular-nums">
            <Coins className="h-3.5 w-3.5 text-gold" /> {num(pot)}
          </p>
        </div>
      </header>

      <p className="mb-2 text-center text-[11px] font-bold text-sage">First to bring all 4 pawns home wins the pot. You need the exact number to finish.</p>

      <div className="mb-3 grid grid-cols-2 gap-2.5">
        {others.map((player) => (
          <Plaque key={player.user_id} player={player} match={match} left={left} />
        ))}
      </div>

      <div className="relative">
        <PixiBoard tokens={match.tokens} legal={mine ? match.legal_token_ids : []} turnSeat={over ? null : match.turn_seat} mySeat={match.seat} onPick={(tokenId) => input("move", tokenId)} />
        <AnimatePresence>
          {moment && (
            <motion.p key={moment.key} initial={{ opacity: 0, scale: 0.3, rotate: -8 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 1.4 }} transition={{ type: "spring", stiffness: 320, damping: 18 }} className="pointer-events-none absolute inset-0 m-auto h-fit w-fit rounded-3xl border-2 border-gold bg-black/75 px-7 py-3 font-display text-3xl font-extrabold text-gold-2">
              {moment.text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="relative my-3 h-9">
        <AnimatePresence mode="popLayout">
          <motion.p
            key={rolling ? "rolling" : match.state_version}
            role="status"
            initial={{ opacity: 0, y: 14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14 }}
            className="absolute inset-x-0 mx-auto w-fit max-w-full truncate rounded-full border border-gold/25 bg-black/40 px-4 py-2 text-xs font-bold text-gold-2"
          >
            {rolling ? "Rolling…" : describe(match)}
          </motion.p>
        </AnimatePresence>
      </div>

      <div className="mt-auto">
        {me && (
          <div className={`panel flex items-center gap-3 p-3 ${mine ? "!border-gold" : ""}`}>
            <div className="min-w-0 flex-1">
              <Plaque player={me} match={match} left={left} />
              <p className={`mt-2 px-1 font-display text-sm font-semibold ${mine ? "text-gold-2" : "text-sage"}`}>
                {over ? "Game over" : mine ? (match.phase === "move" ? "Tap a glowing pawn" : "Tap the dice") : match.your_turn ? "…" : "Opponent's turn"}
                {!over && <span className="ml-2 text-xs tabular-nums text-sage">{Math.ceil(left)}s</span>}
              </p>
            </div>
            <motion.button
              type="button"
              aria-label="Roll dice"
              disabled={!canRoll}
              onClick={() => input("roll")}
              whileTap={{ scale: 0.88 }}
              animate={canRoll ? { scale: [1, 1.07, 1] } : { scale: 1 }}
              transition={canRoll ? { repeat: Infinity, duration: 1.1 } : { duration: 0.2 }}
              className={`grid h-28 w-28 shrink-0 place-items-center rounded-[28px] ${canRoll ? "bg-gold/20 shadow-[0_0_34px_-4px_rgb(232_182_76/0.8)] ring-2 ring-gold" : "bg-black/30 ring-1 ring-white/10"}`}
            >
              <PixiDice value={die} rolling={rolling} size={100} />
            </motion.button>
          </div>
        )}
        <Note text={problem} />
      </div>

      <AnimatePresence>
        {over && caughtUp && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} className="fixed inset-0 z-30 grid place-items-center bg-black/75 px-6 backdrop-blur-sm">
            {won && <Confetti />}
            <motion.div initial={{ scale: 0.6, y: 60 }} animate={{ scale: 1, y: 0 }} transition={{ delay: 0.8, type: "spring", stiffness: 220, damping: 17 }} className="panel relative z-50 w-full max-w-[340px] !border-gold/50 !bg-felt-2 p-7 text-center">
              <motion.div animate={{ rotate: [0, -8, 8, 0] }} transition={{ delay: 1.3, duration: 0.7 }}>
                <Crown className={`mx-auto h-16 w-16 ${won ? "text-gold" : "text-sage"}`} />
              </motion.div>
              <p className="gold-text mt-3 font-display text-3xl font-extrabold">{won ? "Victory!" : winner ? "Good game" : "Match over"}</p>
              <p className="mt-2 text-sm text-sage">{!winner ? "The table was closed." : `${won ? "You" : winner.display_name} ${match.tokens.filter((t) => t.seat === winner.seat && t.pos === 56).length === 4 ? "brought all 4 pawns home." : "won: the other player left or ran out of time."}`}</p>
              {prize ? (
                <p className={`mt-4 flex items-center justify-center gap-2 text-2xl font-extrabold tabular-nums ${won ? "text-gold-2" : "text-sage"}`}>
                  <Coins className="h-6 w-6" /> {won ? "+" : ""}
                  {num(prize)}
                </p>
              ) : null}
              <Link href="/play" className="btn-gold mt-6 w-full">
                Play again
              </Link>
              <Link href="/" className="btn-line mt-3 w-full">
                Back to home
              </Link>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
