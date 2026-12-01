import { verifyPassword } from "@lumen/auth";
import { assignRoom, createReservation } from "@lumen/domain";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresStore, SearchReader, StaffDirectory } from "./house.js";
import { ensureDatabase, resetHouse } from "./migrate.js";

const adminUrl = process.env.ADMIN_DATABASE_URL ?? "postgres://lumen:lumen@127.0.0.1:5432/lumen";
const ready = await probe(adminUrl);

describe("postgres house", () => {
  const storeBox: { store?: PostgresStore; search?: SearchReader; staff?: StaffDirectory; searchPool?: Pool } = {};

  afterAll(async () => {
    await storeBox.store?.end();
    await storeBox.search?.end();
    await storeBox.staff?.end();
    await storeBox.searchPool?.end();
  });

  it.skipIf(!ready && !process.env.CI)("keeps one room from being assigned twice", async () => {
    if (!ready) throw new Error("Postgres is not reachable.");
    const urls = await testDatabase(adminUrl);
    const store = new PostgresStore(urls.actions);
    const search = new SearchReader(urls.search);
    const staff = new StaffDirectory(urls.auth);
    const searchPool = new Pool({ connectionString: urls.search, max: 1 });
    storeBox.store = store;
    storeBox.search = search;
    storeBox.staff = staff;
    storeBox.searchPool = searchPool;

    await resetHouse(urls.admin);
    const created = await store.transact((state) =>
      createReservation(state, {
        name: "create_reservation",
        guestName: "Elena Voss",
        arrival: "2026-12-01",
        departure: "2026-12-03",
      }),
    );
    expect(created.ok).toBe(true);

    const [first, second] = await Promise.all([
      store.transact((state) => assignRoom(state, "LH-1860", "222"), {
        id: "staff-mira",
        name: "Mira Ellison",
        role: "front_desk",
        command: "assign_room",
      }),
      store.transact((state) => assignRoom(state, "LH-1900", "222"), {
        id: "staff-helen",
        name: "Helen Ward",
        role: "manager",
        command: "assign_room",
      }),
    ]);

    const succeeded = [first, second].filter((outcome) => outcome.ok);
    expect(succeeded).toHaveLength(1);
    const failed = [first, second].find((outcome) => !outcome.ok);
    expect(failed && !failed.ok ? failed.code : "").toMatch(/room_unavailable/);

    const visible = await search.read();
    const holders = visible.reservations.filter(
      (reservation) =>
        reservation.roomNumber === "222" &&
        (reservation.status === "confirmed" || reservation.status === "in_house"),
    );
    expect(holders).toHaveLength(1);
    expect(visible.rooms.find((room) => room.number === "214")?.status).toBe("inspected");

    await expect(searchPool.query("INSERT INTO ops.rooms (id) VALUES ('nope')")).rejects.toThrow(/permission denied/i);
    await expect(
      searchPool.query(
        "INSERT INTO search.rooms (id, number, floor, type, status, features, ordinal) VALUES ('x', '999', 1, 'harbor', 'vacant', '{}', 99)",
      ),
    ).rejects.toThrow(/permission denied/i);

    const mira = await staff.findByUsername("mira");
    const helen = await staff.findByUsername("helen");
    expect(mira?.role).toBe("front_desk");
    expect(helen?.role).toBe("manager");
    expect(await verifyPassword("seacliff-desk", mira?.passwordHash ?? "")).toBe(true);
    expect(await verifyPassword("seacliff-manager", helen?.passwordHash ?? "")).toBe(true);
  });
});

async function probe(connectionString: string): Promise<boolean> {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 1000, max: 1 });
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function testDatabase(sourceAdmin: string): Promise<{ admin: string; actions: string; search: string; auth: string }> {
  const pool = new Pool({ connectionString: sourceAdmin, max: 1 });
  try {
    const existing = await pool.query("SELECT 1 FROM pg_database WHERE datname = 'lumen_test'");
    if ((existing.rowCount ?? 0) === 0) await pool.query("CREATE DATABASE lumen_test");
  } finally {
    await pool.end();
  }
  const admin = new URL(sourceAdmin);
  admin.pathname = "/lumen_test";
  const adminUrl = admin.toString();
  await ensureDatabase(adminUrl);
  const roleUrl = (user: string) => {
    const url = new URL(adminUrl);
    url.username = user;
    url.password = "lumen";
    return url.toString();
  };
  return {
    admin: adminUrl,
    actions: roleUrl("lumen_actions"),
    search: roleUrl("lumen_search"),
    auth: roleUrl("lumen_auth"),
  };
}
