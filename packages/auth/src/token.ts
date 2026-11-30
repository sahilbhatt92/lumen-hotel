import { createHmac, timingSafeEqual } from "node:crypto";
import type { StaffProfile } from "./staff.js";

export const DEV_JWT_SECRET = "harbor-house-dev-secret";
const TOKEN_TTL_SECONDS = 60 * 60 * 12;

export function jwtSecret(): string {
  const configured = process.env.LUMEN_JWT_SECRET?.trim();
  return configured || DEV_JWT_SECRET;
}

export function signToken(staff: StaffProfile, secret: string, ttlSeconds = TOKEN_TTL_SECONDS): string {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    sub: staff.id,
    username: staff.username,
    name: staff.name,
    role: staff.role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
  return `${header}.${body}.${sign(header, body, secret)}`;
}

export function verifyToken(token: string, secret: string): StaffProfile | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts as [string, string, string];
  const expected = sign(header, body, secret);
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length) return null;
  if (!timingSafeEqual(actualBytes, expectedBytes)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      sub?: unknown;
      username?: unknown;
      name?: unknown;
      role?: unknown;
      exp?: unknown;
    };
    if (typeof payload.exp !== "number" || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.role !== "front_desk" && payload.role !== "manager") return null;
    if (typeof payload.sub !== "string" || typeof payload.username !== "string" || typeof payload.name !== "string") {
      return null;
    }
    return { id: payload.sub, username: payload.username, name: payload.name, role: payload.role };
  } catch {
    return null;
  }
}

export function staffFromAuthorization(header: string | string[] | undefined, secret: string): StaffProfile | null {
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)/i.exec(header.trim());
  if (!match?.[1]) return null;
  return verifyToken(match[1], secret);
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sign(header: string, body: string, secret: string): string {
  return createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
}
