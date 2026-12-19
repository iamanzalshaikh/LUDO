import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { requireUser } from "./auth";
import { ApiError } from "./core";
import { onChatMessage, onMatchChanged } from "./live";
import { loadSnapshot, presentMatch } from "./matches";
import { assertChatMember } from "./social";

type Fallback = (req: IncomingMessage, socket: Duplex, head: Buffer) => unknown;

type Snapshot = Awaited<ReturnType<typeof loadSnapshot>>;
type Watcher = { ws: WebSocket; userId: string; sent: string };
type Room = { watchers: Set<Watcher>; refresh: () => void; close: () => void };

const rooms = new Map<string, Room>();

/**
 * One room per match: the database is read once per change, however many people are watching.
 * Between changes only the turn deadline is checked, in memory.
 */
function openRoom(id: string): Room {
  const watchers = new Set<Watcher>();
  let latest: Snapshot | null = null;
  let loadedAt = 0;
  let busy = false;
  let again = false;

  const send = async (watcher: Watcher) => {
    if (!latest) return;
    const signature = `${latest.stateVersion}:${latest.status}:${latest.settledAt?.getTime()}`;
    if (signature === watcher.sent || watcher.ws.readyState !== watcher.ws.OPEN) return;
    const match = await presentMatch(latest, watcher.userId);
    watcher.sent = signature;
    watcher.ws.send(JSON.stringify({ type: "match", match }));
  };

  const load = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        // Also plays out an expired turn timer, so the game moves on for everyone.
        latest = await loadSnapshot(id);
        loadedAt = Date.now();
        await Promise.all([...watchers].map(send));
      } while (again);
    } finally {
      busy = false;
    }
  };
  const refresh = () =>
    void load().catch((error) => {
      console.error(JSON.stringify({ level: "error", at: "socket", message: String(error) }));
      for (const watcher of watchers) watcher.ws.close(1011, "Try again");
    });

  const unsubscribe = onMatchChanged(id, refresh);
  const timer = setInterval(() => {
    const deadline = (latest?.stateJson as { deadline?: string } | null)?.deadline;
    const due = latest?.status === "running" && deadline && new Date(deadline).getTime() < Date.now();
    // The ten second reload catches anything changed outside this process.
    if (due || Date.now() - loadedAt > 10_000) refresh();
    else for (const watcher of watchers) void send(watcher).catch(() => undefined);
  }, 1000);

  return {
    watchers,
    refresh,
    close: () => {
      unsubscribe();
      clearInterval(timer);
      rooms.delete(id);
    },
  };
}

/** A client sends {type:"watch", token, match_id} and then receives every change to that match. */
function watch(ws: WebSocket) {
  let leave = () => {};
  const giveUp = setTimeout(() => ws.close(4408, "Nothing to watch"), 5000);

  ws.once("message", async (data) => {
    clearTimeout(giveUp);
    try {
      const { type, token, match_id: id, chat_id: chatId } = JSON.parse(String(data));
      const { user } = await requireUser(`Bearer ${token}`);
      if (type === "chat") {
        if (!/^[0-9a-f-]{36}$/i.test(chatId)) throw new ApiError("NOT_FOUND", "Chat not found");
        await assertChatMember(user.id, chatId);
        if (ws.readyState !== ws.OPEN) return;
        leave = onChatMessage(chatId, (message) => ws.send(JSON.stringify({ type: "message", message })));
        return;
      }
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError("NOT_FOUND", "Match not found");
      // Refuses anyone who is not playing in this match.
      await presentMatch(await loadSnapshot(id), user.id);
      if (ws.readyState !== ws.OPEN) return;

      let room = rooms.get(id);
      if (!room) rooms.set(id, (room = openRoom(id)));
      const watcher = { ws, userId: user.id, sent: "" };
      room.watchers.add(watcher);
      const joined = room;
      leave = () => {
        joined.watchers.delete(watcher);
        if (!joined.watchers.size) joined.close();
      };
      joined.refresh();
    } catch (error) {
      ws.close(error instanceof ApiError && error.code === "UNAUTHENTICATED" ? 4401 : 4404, "Cannot watch");
    }
  });

  ws.on("close", () => {
    clearTimeout(giveUp);
    leave();
  });
}

export function attachSockets(server: Server, fallback: Fallback) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();
  sockets.on("connection", (ws) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("error", () => ws.terminate());
    watch(ws);
  });
  // Drops phones that vanished without closing.
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.has(ws)) ws.terminate();
      else {
        alive.delete(ws);
        ws.ping();
      }
    }
  }, 25_000);
  heartbeat.unref();

  server.on("upgrade", (req, socket, head) => {
    if (new URL(req.url ?? "/", "http://localhost").pathname === "/ws") {
      sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws, req));
    } else {
      void fallback(req, socket, head);
    }
  });
}
