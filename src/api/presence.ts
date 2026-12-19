// Who has used the app in the last half minute. Kept in memory: the game runs as one server process.
const store = globalThis as unknown as { lastSeen?: Map<string, number> };
const seen = (store.lastSeen ??= new Map<string, number>());

export const markOnline = (userId: string) => void seen.set(userId, Date.now());
export const isOnline = (userId: string) => Date.now() - (seen.get(userId) ?? 0) < 30_000;
