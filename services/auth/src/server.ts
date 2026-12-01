import { jwtSecret, signToken, staffFromAuthorization, verifyPassword, type StaffProfile } from "@lumen/auth";
import { createApp, readJson, sendJson, type RequestHandler } from "@lumen/http";
import type http from "node:http";

export interface CredentialRecord extends StaffProfile {
  passwordHash: string;
}

export interface CredentialStore {
  findByUsername(username: string): Promise<CredentialRecord | null>;
}

export function createAuthServer(directory: CredentialStore, options?: { secret?: string }): http.Server {
  const secret = options?.secret ?? jwtSecret();

  const handle: RequestHandler = async (req, res, url) => {
    if (url.pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "auth" });
      return;
    }
    if (url.pathname === "/login" && req.method === "POST") {
      const body = (await readJson(req)) as { username?: unknown; password?: unknown };
      const username = typeof body.username === "string" ? body.username.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!username || !password) {
        sendJson(res, 400, { ok: false, message: "A username and password are required." });
        return;
      }
      const record = await directory.findByUsername(username);
      const valid = record ? await verifyPassword(password, record.passwordHash) : false;
      if (!record || !valid) {
        sendJson(res, 401, { ok: false, message: "Those credentials are not on the watch list." });
        return;
      }
      const staff: StaffProfile = {
        id: record.id,
        username: record.username,
        name: record.name,
        role: record.role,
      };
      sendJson(res, 200, { ok: true, token: signToken(staff, secret), staff });
      return;
    }
    if (url.pathname === "/me" && req.method === "GET") {
      const staff = staffFromAuthorization(req.headers.authorization, secret);
      if (!staff) {
        sendJson(res, 401, { ok: false, message: "Sign in required." });
        return;
      }
      sendJson(res, 200, { ok: true, staff });
      return;
    }
    sendJson(res, 404, { ok: false, message: "Not found." });
  };

  return createApp(handle);
}
