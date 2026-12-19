import { cfg } from "./config";
import {
  ApiError,
  coins,
  hashPassword,
  isDbDown,
  prisma,
  rateLimit,
  sha256,
  signAccess,
  signRefresh,
  uuidv7,
  verifyPassword,
  verifyRefresh,
} from "./core";
import { markOnline } from "./presence";
import { balanceOf, postLedger } from "./wallet";

const NAMES = ["Asha", "Dev", "Meera", "Kabir", "Noor", "Ira", "Vivaan", "Zara"];

async function playerCode() {
  for (let i = 0; i < 8; i++) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 90_000_000 + 10_000_000);
    const taken = await prisma.user.findUnique({ where: { playerCode: code } });
    if (!taken) return code;
  }
  throw new ApiError("CONFLICT", "Could not allocate a player code");
}

function publicUser(user: { id: string; playerCode: string; displayName: string; avatarKey: string; language: string; country: string; status: string; createdAt: Date }) {
  return {
    id: user.id,
    player_code: user.playerCode,
    display_name: user.displayName,
    avatar_key: user.avatarKey,
    language: user.language,
    country: user.country,
    status: user.status,
    created_at: user.createdAt.toISOString(),
  };
}

async function issueSession(userId: string, deviceId: string) {
  const limit = await cfg<number>("session_limit");
  const refresh = await signRefresh({ sub: userId, typ: "refresh" });
  const hash = sha256(refresh);
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const id = uuidv7();
  const [session] = await Promise.all([
    prisma.session.create({ data: { id, userId, deviceId, refreshTokenHash: hash, expiresAt: expires } }),
    limit <= 1 ? prisma.session.updateMany({ where: { userId, deviceId, revokedAt: null, id: { not: id } }, data: { revokedAt: new Date() } }) : null,
  ]);
  forgetSessions();
  const access = await signAccess({ sub: userId, sid: session.id, typ: "access" }, 15);
  return { access_token: access, refresh_token: refresh, expires_in: 900, token_type: "Bearer" };
}

/**
 * Creates the account, wallet, signup bonus and sign-in method in one write.
 * No interactive transaction, so a rush of new players cannot exhaust the connection pool.
 */
async function createPlayer(displayName: string, provider: { provider: string; providerUid: string; passwordHash?: string }) {
  const bonus = BigInt(await cfg<number>("signup_bonus"));
  const id = uuidv7();
  return prisma.user.create({
    data: {
      id,
      playerCode: await playerCode(),
      displayName,
      wallet: { create: {} },
      ledger: { create: { id: uuidv7(), amount: bonus, reason: "SIGNUP_BONUS", refType: "user", refId: id, idempotencyKey: `signup:${id}` } },
      providers: { create: { id: uuidv7(), ...provider } },
    },
  });
}

export async function guestAuth(deviceId: string, ip: string) {
  const limits = await cfg<{ auth_per_minute: number }>("rate_limit");
  rateLimit(`guest:${ip}`, limits.auth_per_minute * 10);
  if (!deviceId || deviceId.length < 8 || deviceId.length > 80) {
    throw new ApiError("VALIDATION_FAILED", "device_id is required");
  }
  let provider = await prisma.authProvider.findUnique({
    where: { provider_providerUid: { provider: "guest", providerUid: deviceId } },
    include: { user: true },
  });
  if (!provider) {
    const name = `${NAMES[Math.floor(Math.random() * NAMES.length)]} ${deviceId.slice(-3)}`;
    const user = await createPlayer(name, { provider: "guest", providerUid: deviceId });
    provider = { id: "", userId: user.id, provider: "guest", providerUid: deviceId, passwordHash: null, linkedAt: new Date(), user };
  }
  if (provider.user.status === "blocked") throw new ApiError("FORBIDDEN", "Account is blocked");
  const tokens = await issueSession(provider.user.id, deviceId);
  const balance = await balanceOf(prisma, provider.user.id);
  return { user: publicUser(provider.user), balance: coins(balance), ...tokens };
}

/** Email accounts. A guest who registers on the same device keeps their coins and history. */
export async function emailRegister(email: string, password: string, displayName: string, deviceId: string, ip: string) {
  const limits = await cfg<{ auth_per_minute: number }>("rate_limit");
  rateLimit(`auth:${ip}`, limits.auth_per_minute);
  const address = email.trim().toLowerCase();
  const name = displayName.trim();
  const where = { provider_providerUid: { provider: "email", providerUid: address } };
  if (await prisma.authProvider.findUnique({ where })) throw new ApiError("CONFLICT", "That email already has an account. Sign in instead.");
  const passwordHash = await hashPassword(password);
  const guest = await prisma.authProvider.findUnique({
    where: { provider_providerUid: { provider: "guest", providerUid: deviceId } },
    include: { user: true },
  });
  if (guest?.user.status === "blocked") throw new ApiError("FORBIDDEN", "Account is blocked");
  let user;
  if (guest) {
    [, user] = await prisma.$transaction([
      prisma.authProvider.update({ where: { id: guest.id }, data: { provider: "email", providerUid: address, passwordHash, linkedAt: new Date() } }),
      prisma.user.update({ where: { id: guest.userId }, data: { displayName: name } }),
    ]);
  } else {
    user = await createPlayer(name, { provider: "email", providerUid: address, passwordHash });
  }
  const tokens = await issueSession(user.id, deviceId);
  return { user: publicUser(user), balance: coins(await balanceOf(prisma, user.id)), ...tokens };
}

export async function emailLogin(email: string, password: string, deviceId: string, ip: string) {
  const limits = await cfg<{ auth_per_minute: number }>("rate_limit");
  rateLimit(`auth:${ip}`, limits.auth_per_minute);
  const row = await prisma.authProvider.findUnique({
    where: { provider_providerUid: { provider: "email", providerUid: email.trim().toLowerCase() } },
    include: { user: true },
  });
  if (!row?.passwordHash || !verifyPassword(password, row.passwordHash)) throw new ApiError("UNAUTHENTICATED", "Email or password is wrong");
  if (row.user.status === "blocked") throw new ApiError("FORBIDDEN", "Account is blocked");
  const [tokens, balance] = await Promise.all([issueSession(row.userId, deviceId), balanceOf(prisma, row.userId)]);
  return { user: publicUser(row.user), balance: coins(balance), ...tokens };
}

async function googleProfile(idToken: string) {
  if (!process.env.GOOGLE_CLIENT_ID) throw new ApiError("FORBIDDEN", "Google sign-in is not configured");
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!response.ok) throw new ApiError("UNAUTHENTICATED", "Google token was rejected");
  const profile = (await response.json()) as { sub?: string; aud?: string; name?: string; email?: string };
  if (!profile.sub) throw new ApiError("UNAUTHENTICATED", "Google token was rejected");
  if (profile.aud !== process.env.GOOGLE_CLIENT_ID) {
    throw new ApiError("UNAUTHENTICATED", "Google token audience does not match");
  }
  return { uid: profile.sub, name: profile.name || profile.email || "Player" };
}

async function facebookProfile(token: string) {
  if (!process.env.FACEBOOK_APP_ID || !process.env.FACEBOOK_APP_SECRET) throw new ApiError("FORBIDDEN", "Facebook sign-in is not configured");
  const response = await fetch(`https://graph.facebook.com/me?fields=id,name&access_token=${encodeURIComponent(token)}`);
  if (!response.ok) throw new ApiError("UNAUTHENTICATED", "Facebook token was rejected");
  const profile = (await response.json()) as { id?: string; name?: string };
  if (!profile.id) throw new ApiError("UNAUTHENTICATED", "Facebook token was rejected");
  if (process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) {
    const appToken = `${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`;
    const debug = await fetch(`https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appToken)}`);
    const body = (await debug.json()) as { data?: { app_id?: string; is_valid?: boolean } };
    if (!body.data?.is_valid || body.data.app_id !== process.env.FACEBOOK_APP_ID) {
      throw new ApiError("UNAUTHENTICATED", "Facebook token was rejected");
    }
  }
  return { uid: profile.id, name: profile.name || "Player" };
}

async function oauthLogin(provider: "google" | "facebook", token: string, deviceId: string, ip: string) {
  const limits = await cfg<{ auth_per_minute: number }>("rate_limit");
  rateLimit(`auth:${ip}`, limits.auth_per_minute);
  const profile = provider === "google" ? await googleProfile(token) : await facebookProfile(token);
  let row = await prisma.authProvider.findUnique({
    where: { provider_providerUid: { provider, providerUid: profile.uid } },
    include: { user: true },
  });
  if (!row) {
    const user = await createPlayer(profile.name.slice(0, 24), { provider, providerUid: profile.uid });
    row = await prisma.authProvider.findFirst({ where: { userId: user.id, provider }, include: { user: true } });
  }
  if (!row) throw new ApiError("CONFLICT", "Could not create the account");
  if (row.user.status === "blocked") throw new ApiError("FORBIDDEN", "Account is blocked");
  const tokens = await issueSession(row.user.id, deviceId || profile.uid);
  const balance = await balanceOf(prisma, row.user.id);
  return { user: publicUser(row.user), balance: coins(balance), ...tokens };
}

export const googleAuth = (token: string, deviceId: string, ip: string) => oauthLogin("google", token, deviceId, ip);
export const facebookAuth = (token: string, deviceId: string, ip: string) => oauthLogin("facebook", token, deviceId, ip);

export async function linkProvider(userId: string, provider: "google" | "facebook", token: string) {
  const profile = provider === "google" ? await googleProfile(token) : await facebookProfile(token);
  const taken = await prisma.authProvider.findUnique({
    where: { provider_providerUid: { provider, providerUid: profile.uid } },
  });
  if (taken && taken.userId !== userId) throw new ApiError("CONFLICT", "That login is already linked to another player");
  const guest = await prisma.authProvider.findFirst({ where: { userId, provider: "guest" } });
  if (!guest && !taken) throw new ApiError("CONFLICT", "Only a guest account can be linked");
  if (taken?.userId === userId) return { linked: true, provider };
  await prisma.authProvider.update({
    where: { id: guest!.id },
    data: { provider, providerUid: profile.uid, linkedAt: new Date() },
  });
  return { linked: true, provider };
}

export async function refreshSession(refreshToken: string) {
  let payload: { sub?: string };
  try {
    payload = await verifyRefresh(refreshToken);
  } catch {
    throw new ApiError("UNAUTHENTICATED", "Refresh token is invalid");
  }
  const hash = sha256(refreshToken);
  const session = await prisma.session.findFirst({ where: { refreshTokenHash: hash, revokedAt: null } });
  if (!session || session.expiresAt < new Date() || session.userId !== payload.sub) {
    throw new ApiError("UNAUTHENTICATED", "Refresh token is invalid");
  }
  const next = await signRefresh({ sub: session.userId, typ: "refresh" });
  await prisma.session.update({
    where: { id: session.id },
    data: { refreshTokenHash: sha256(next), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
  });
  const access = await signAccess({ sub: session.userId, sid: session.id, typ: "access" }, 15);
  return { access_token: access, refresh_token: next, expires_in: 900, token_type: "Bearer" };
}

export async function logout(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  forgetSessions();
  return { logged_out: true };
}

export async function getMe(userId: string) {
  const [user, balance] = await Promise.all([prisma.user.findUnique({ where: { id: userId } }), balanceOf(prisma, userId)]);
  if (!user) throw new ApiError("NOT_FOUND", "User not found");
  return { ...publicUser(user), balance: coins(balance) };
}

export async function updateMe(userId: string, patch: { display_name?: string; avatar_key?: string; language?: string; country?: string }) {
  const languages = await cfg<string[]>("languages");
  if (patch.language && !languages.includes(patch.language)) throw new ApiError("VALIDATION_FAILED", "Language is not available");
  if (patch.display_name && (patch.display_name.trim().length < 2 || patch.display_name.trim().length > 24)) {
    throw new ApiError("VALIDATION_FAILED", "Display name must be 2 to 24 characters");
  }
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      displayName: patch.display_name?.trim(),
      avatarKey: patch.avatar_key?.slice(0, 40),
      language: patch.language,
      country: patch.country?.slice(0, 2).toUpperCase(),
    },
  });
  return publicUser(user);
}

/** Remembered for five seconds. Signing out or blocking clears it at once. */
const signedIn = new Map<string, { user: NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>; until: number }>();
export const forgetSessions = () => signedIn.clear();

export async function requireUser(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) throw new ApiError("UNAUTHENTICATED", "Sign in required");
  try {
    const { verifyAccess } = await import("./core");
    const payload = await verifyAccess(authHeader.slice(7));
    if (payload.typ !== "access" || typeof payload.sub !== "string" || typeof payload.sid !== "string") {
      throw new ApiError("UNAUTHENTICATED", "Sign in required");
    }
    const cached = signedIn.get(payload.sid);
    if (cached && cached.until > Date.now() && cached.user.id === payload.sub) {
      markOnline(cached.user.id);
      return { user: cached.user, sessionId: payload.sid };
    }
    // Both at once: one round trip to the database instead of two.
    const [session, user] = await Promise.all([
      prisma.session.findUnique({ where: { id: payload.sid } }),
      prisma.user.findUnique({ where: { id: payload.sub } }),
    ]);
    if (!session || session.revokedAt || session.expiresAt < new Date()) throw new ApiError("UNAUTHENTICATED", "Session ended");
    if (!user || user.status === "blocked") throw new ApiError("FORBIDDEN", "Account is blocked");
    if (signedIn.size > 10_000) signedIn.clear();
    signedIn.set(session.id, { user, until: Date.now() + 5000 });
    markOnline(user.id);
    return { user, sessionId: session.id };
  } catch (error) {
    // A database outage must not look like a signed-out player.
    if (error instanceof ApiError || isDbDown(error)) throw error;
    throw new ApiError("UNAUTHENTICATED", "Sign in required");
  }
}

export async function adminLogin(email: string, password: string, ip: string) {
  const limits = await cfg<{ auth_per_minute: number }>("rate_limit");
  rateLimit(`admin:${ip}`, limits.auth_per_minute);
  const admin = await prisma.adminUser.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin || admin.status !== "active" || !verifyPassword(password, admin.passwordHash)) {
    throw new ApiError("UNAUTHENTICATED", "Email or password is wrong");
  }
  const minutes = await cfg<number>("admin_session_minutes");
  const token = await signAccess({ sub: admin.id, typ: "admin", role: admin.role }, minutes);
  const hash = sha256(token);
  await prisma.adminSession.create({
    data: { id: uuidv7(), adminId: admin.id, tokenHash: hash, expiresAt: new Date(Date.now() + minutes * 60_000) },
  });
  return { access_token: token, expires_in: minutes * 60, token_type: "Bearer", role: admin.role };
}

export async function requireAdmin(authHeader: string | null) {
  if (!authHeader?.startsWith("Bearer ")) throw new ApiError("UNAUTHENTICATED", "Admin sign in required");
  try {
    const { verifyAccess } = await import("./core");
    const payload = await verifyAccess(authHeader.slice(7));
    if (payload.typ !== "admin" || typeof payload.sub !== "string" || typeof payload.role !== "string") {
      throw new ApiError("UNAUTHENTICATED", "Admin sign in required");
    }
    const session = await prisma.adminSession.findUnique({ where: { tokenHash: sha256(authHeader.slice(7)) } });
    if (!session || session.revokedAt || session.expiresAt < new Date()) throw new ApiError("UNAUTHENTICATED", "Admin session ended");
    const admin = await prisma.adminUser.findUnique({ where: { id: payload.sub } });
    if (!admin || admin.status !== "active") throw new ApiError("FORBIDDEN", "Admin is disabled");
    return admin;
  } catch (error) {
    if (error instanceof ApiError || isDbDown(error)) throw error;
    throw new ApiError("UNAUTHENTICATED", "Admin sign in required");
  }
}

export async function hashAdminPassword(password: string) {
  return hashPassword(password);
}
