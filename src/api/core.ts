import { Prisma, PrismaClient } from "@prisma/client";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { SignJWT, jwtVerify } from "jose";

const globalForPrisma = globalThis as { prisma?: PrismaClient };

/** Neon pauses an idle database; waking it can take longer than Prisma's 5 second default. */
function databaseUrl() {
  if (!process.env.DATABASE_URL) return undefined;
  const url = new URL(process.env.DATABASE_URL);
  if (!url.searchParams.has("connect_timeout")) url.searchParams.set("connect_timeout", "15");
  if (!url.searchParams.has("pool_timeout")) url.searchParams.set("pool_timeout", "30");
  // The default pool follows the CPU count, which is tiny on a small server.
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", process.env.VERCEL ? "10" : "30");
  return url.toString();
}

const READS = /^(find|count|aggregate|groupBy)/;

/** True when the database could not be reached or dropped the connection. */
export function isDbDown(error: unknown) {
  const code = (error as { code?: string; errorCode?: string } | null)?.code ?? (error as { errorCode?: string } | null)?.errorCode;
  return ["P1001", "P1002", "P1008", "P1017", "P2024", "P2028"].includes(code ?? "") || /Can't reach database server|Server has closed the connection/.test(String((error as Error | null)?.message));
}

function createClient() {
  const client = new PrismaClient({ datasourceUrl: databaseUrl(), log: ["error"], transactionOptions: { maxWait: 25_000, timeout: 30_000 } });
  return client.$extends({
    query: {
      async $allOperations({ operation, args, query }) {
        for (let attempt = 1; ; attempt++) {
          try {
            return await query(args);
          } catch (error) {
            // A write is repeated only if it never reached the server, so nothing is applied twice.
            const unsent = /Can't reach database server/.test(String((error as Error).message));
            if (attempt >= 3 || !(unsent || (READS.test(operation) && isDbDown(error)))) throw error;
            await new Promise((resolve) => setTimeout(resolve, attempt * 500));
          }
        }
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export function uuidv7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const ms = BigInt(Date.now());
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const ERROR_STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  INSUFFICIENT_COINS: 409,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
  CONFLICT: 409,
  IDEMPOTENCY_MISMATCH: 409,
  PURCHASE_INVALID: 400,
};

export class ApiError extends Error {
  constructor(
    public code: keyof typeof ERROR_STATUS | string,
    message: string,
    public details: unknown = null,
  ) {
    super(message);
  }
  get status() {
    return ERROR_STATUS[this.code] ?? 400;
  }
}

export class RawResponse {
  constructor(public response: Response) {}
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function requestId() {
  return uuidv7();
}

export function json(data: unknown, status = 200, rid = requestId()) {
  return Response.json(data, { status, headers: { "x-request-id": rid, "cache-control": "no-store" } });
}

export function errorResponse(error: unknown, rid: string) {
  if (error instanceof ApiError) {
    return json({ error: { code: error.code, message: error.message, details: error.details, request_id: rid } }, error.status, rid);
  }
  console.error(JSON.stringify({ level: "error", request_id: rid, message: error instanceof Error ? error.message : "unknown" }));
  if (isDbDown(error)) return errorResponse(new ApiError("UNAVAILABLE", "The server is busy. Try again in a moment."), rid);
  return json({ error: { code: "CONFLICT", message: "Something went wrong", details: null, request_id: rid } }, 500, rid);
}

const encoder = new TextEncoder();

function secret(name: string) {
  const value = process.env[name];
  if (!value || value.length < 16) throw new Error(`${name} is not set`);
  return encoder.encode(value);
}

export async function signAccess(claims: Record<string, unknown>, minutes = 15) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setJti(uuidv7())
    .setExpirationTime(`${minutes}m`)
    .sign(secret("JWT_ACCESS_SECRET"));
}

export async function signRefresh(claims: Record<string, unknown>) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setJti(uuidv7())
    .setExpirationTime("30d")
    .sign(secret("JWT_REFRESH_SECRET"));
}

export async function verifyAccess(token: string) {
  const { payload } = await jwtVerify(token, secret("JWT_ACCESS_SECRET"));
  return payload;
}

export async function verifyRefresh(token: string) {
  const { payload } = await jwtVerify(token, secret("JWT_REFRESH_SECRET"));
  return payload;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

function aesKey() {
  return createHash("sha256").update(process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || "").digest();
}

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSecret(payload: string) {
  const [iv, tag, enc] = payload.split(".");
  const decipher = createDecipheriv("aes-256-gcm", aesKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(enc, "base64url")), decipher.final()]).toString("utf8");
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer) {
  let bits = "";
  for (const byte of buf) bits += byte.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, "0");
    out += B32[parseInt(chunk, 2)];
  }
  return out;
}

export function hotp(secret: Buffer, counter: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 0xf;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

export function totpMatches(secret: Buffer, code: string, at = Date.now()) {
  const counter = Math.floor(at / 30_000);
  const normalized = code.replace(/\s/g, "");
  return [counter - 1, counter, counter + 1].some((c) => hotp(secret, c) === normalized);
}

export function coins(value: bigint | number | null | undefined) {
  if (value == null) return 0;
  return typeof value === "bigint" ? Number(value) : value;
}

export async function audit(
  tx: Prisma.TransactionClient,
  input: { actorId: string; action: string; targetType: string; targetId: string; before?: unknown; after?: unknown; ip?: string | null },
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(872361)`;
  const prev = await tx.auditLog.findFirst({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const prevHash = prev?.hash ?? "GENESIS";
  const body = JSON.stringify({ ...input, prevHash });
  const hash = sha256(prevHash + body);
  await tx.auditLog.create({
    data: {
      id: uuidv7(),
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      beforeJson: (input.before ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      afterJson: (input.after ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      ip: input.ip ?? null,
      prevHash,
      hash,
    },
  });
}

export function clientIp(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "local";
}

export function utcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) throw new ApiError("RATE_LIMITED", "Too many requests");
}

export async function readJson(req: Request) {
  const text = await req.text();
  if (!text) return { raw: "", json: {} as Record<string, unknown> };
  try {
    return { raw: text, json: JSON.parse(text) as Record<string, unknown> };
  } catch {
    throw new ApiError("VALIDATION_FAILED", "Body must be JSON");
  }
}

export function hmacHex(secretValue: string, raw: string) {
  return createHmac("sha256", secretValue).update(raw).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
