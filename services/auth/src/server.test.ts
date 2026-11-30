import { hashPassword, signToken } from "@lumen/auth";
import { close, listen } from "@lumen/http";
import type http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createAuthServer, type CredentialStore } from "./server.js";

let server: http.Server | undefined;

afterEach(async () => {
  if (server) await close(server);
  server = undefined;
});

describe("auth service", () => {
  it("issues a token for a seeded watch and rejects everyone else", async () => {
    const passwordHash = await hashPassword("seacliff-desk");
    const directory: CredentialStore = {
      async findByUsername(username) {
        if (username.toLowerCase() !== "mira") return null;
        return {
          id: "staff-mira",
          username: "mira",
          name: "Mira Ellison",
          role: "front_desk",
          passwordHash,
        };
      },
    };
    server = createAuthServer(directory, { secret: "test-secret" });
    const port = await listen(server, 0);
    const base = `http://127.0.0.1:${port}`;

    const denied = await fetch(`${base}/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "mira", password: "wrong" }),
    });
    expect(denied.status).toBe(401);

    const signedIn = await fetch(`${base}/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "mira", password: "seacliff-desk" }),
    });
    const body = (await signedIn.json()) as { token: string; staff: { role: string; name: string } };
    expect(signedIn.status).toBe(200);
    expect(body.staff).toMatchObject({ name: "Mira Ellison", role: "front_desk" });

    const me = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${body.token}` } });
    expect(me.status).toBe(200);
    const anonymous = await fetch(`${base}/me`);
    expect(anonymous.status).toBe(401);

    const foreign = signToken(
      { id: "staff-mira", username: "mira", name: "Mira Ellison", role: "front_desk" },
      "other-secret",
    );
    const rejected = await fetch(`${base}/me`, { headers: { authorization: `Bearer ${foreign}` } });
    expect(rejected.status).toBe(401);
  });
});
