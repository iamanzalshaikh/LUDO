import { EventEmitter } from "events";

// In-process "this match changed" signal. Kept on globalThis because each route is bundled separately.
// With several server instances the stream's one-second database check still catches the change.
const store = globalThis as unknown as { matchBus?: EventEmitter };
const bus = (store.matchBus ??= new EventEmitter().setMaxListeners(0));

export const matchChanged = (matchId: string) => bus.emit(matchId);

export function onMatchChanged(matchId: string, listener: () => void) {
  bus.on(matchId, listener);
  return () => {
    bus.off(matchId, listener);
  };
}

export const chatSent = (chatId: string, message: unknown) => bus.emit(`chat:${chatId}`, message);

export function onChatMessage(chatId: string, listener: (message: unknown) => void) {
  bus.on(`chat:${chatId}`, listener);
  return () => {
    bus.off(`chat:${chatId}`, listener);
  };
}
