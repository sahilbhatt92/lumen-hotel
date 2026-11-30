import { signToken } from "@lumen/auth";
import { MemoryStore } from "@lumen/domain/server";
import { close, listen } from "@lumen/http";
import { afterEach, describe, expect, it } from "vitest";
import type http from "node:http";
import { createSearchServer } from "./server.js";

const secret = "test-secret";
const token = signToken(
  { id: "staff-mira", username: "mira", name: "Mira Ellison", role: "front_desk" },
  secret,
);

let server: http.Server | undefined;

afterEach(async () => {
  if (server) await close(server);
  server = undefined;
});

describe("search service", () => {
  it("returns a ranked room for a signed-in lookup and refuses an anonymous one", async () => {
    server = createSearchServer(new MemoryStore(), { secret });
    const port = await listen(server, 0);
    const base = `http://127.0.0.1:${port}`;

    const anonymous = await fetch(`${base}/search?q=${encodeURIComponent("find room 214")}`);
    expect(anonymous.status).toBe(401);

    const response = await fetch(`${base}/search?q=${encodeURIComponent("find room 214")}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await response.json()) as { hits: { id: string }[] };
    expect(response.status).toBe(200);
    expect(body.hits[0]?.id).toBe("room-214");
  });
});
