import { signToken } from "@lumen/auth";
import { MemoryStore } from "@lumen/domain/server";
import { close, listen } from "@lumen/http";
import type http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createActionsServer } from "./server.js";

const secret = "test-secret";
const desk = signToken(
  { id: "staff-mira", username: "mira", name: "Mira Ellison", role: "front_desk" },
  secret,
);
const manager = signToken(
  { id: "staff-helen", username: "helen", name: "Helen Ward", role: "manager" },
  secret,
);

let server: http.Server | undefined;

afterEach(async () => {
  if (server) await close(server);
  server = undefined;
});

describe("actions service", () => {
  it("checks a guest in for the signed-in desk and emits a house event", async () => {
    const store = new MemoryStore();
    server = createActionsServer(store, { secret });
    const port = await listen(server, 0);
    const base = `http://127.0.0.1:${port}`;

    const anonymous = await fetch(`${base}/state`);
    expect(anonymous.status).toBe(401);

    const stream = await fetch(`${base}/events`, {
      headers: { accept: "text/event-stream", authorization: `Bearer ${desk}` },
    });
    const reader = stream.body?.getReader();
    expect(reader).toBeTruthy();
    if (!reader) return;
    await readUntil(reader, (frame) => frame.includes(": connected"));

    const response = await fetch(`${base}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${desk}` },
      body: JSON.stringify({ name: "check_in", reservationId: "LH-1842" }),
    });
    const body = (await response.json()) as { ok: boolean; message: string; events: { type: string }[] };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.message).toMatch(/Amina Shah is in house in room 214/);
    expect(body.events.map((event) => event.type)).toEqual(["reservation.upserted", "room.updated"]);

    const frame = await readUntil(reader, (chunk) => chunk.includes("reservation.upserted"));
    expect(frame).toMatch(/"status":"in_house"/);
    await reader.cancel();

    const saved = store.read();
    expect(saved.reservations.find((item) => item.id === "LH-1842")?.status).toBe("in_house");
    expect(saved.rooms.find((room) => room.number === "214")?.status).toBe("occupied");
  });

  it("refuses a fee waiver from the front desk and allows it for a manager", async () => {
    const store = new MemoryStore();
    server = createActionsServer(store, { secret });
    const port = await listen(server, 0);
    const base = `http://127.0.0.1:${port}`;

    const denied = await post(base, desk, { name: "waive_fee", reservationId: "LH-1842" });
    expect(denied.status).toBe(403);
    expect(store.read().reservations.find((item) => item.id === "LH-1842")?.balanceCents).toBeGreaterThan(0);

    const waived = await post(base, manager, { name: "waive_fee", reservationId: "LH-1842" });
    const body = (await waived.json()) as { ok: boolean; message: string };
    expect(waived.status).toBe(200);
    expect(body.message).toMatch(/waived/i);
    expect(store.read().reservations.find((item) => item.id === "LH-1842")?.balanceCents).toBe(0);
  });
});

async function post(base: string, token: string, command: unknown): Promise<Response> {
  return fetch(`${base}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(command),
  });
}

async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  ready: (buffer: string) => boolean,
): Promise<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  const started = Date.now();
  while (Date.now() - started < 5000) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    if (ready(buffer)) return buffer;
  }
  throw new Error(`Timed out waiting for a server event. Saw: ${buffer}`);
}
