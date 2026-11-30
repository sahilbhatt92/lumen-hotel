import { hashPassword, SEEDED_STAFF } from "@lumen/auth";
import { createSeedState } from "@lumen/domain";
import { Pool, type PoolClient } from "pg";
import { GRANTS_SQL, ROLE_NAMES, SCHEMA_SQL } from "./schema.js";
import { writeState } from "./state.js";

const LOCK_KEY = 482610;

export interface DatabaseUrls {
  admin: string;
  actions: string;
  search: string;
  auth: string;
}

export function databaseUrls(): DatabaseUrls {
  const host = process.env.POSTGRES_HOST ?? "127.0.0.1";
  const port = process.env.POSTGRES_PORT ?? "5432";
  return {
    admin: process.env.ADMIN_DATABASE_URL ?? `postgres://lumen:lumen@${host}:${port}/lumen`,
    actions: process.env.DATABASE_URL ?? `postgres://lumen_actions:lumen@${host}:${port}/lumen`,
    search: process.env.SEARCH_DATABASE_URL ?? `postgres://lumen_search:lumen@${host}:${port}/lumen`,
    auth: process.env.AUTH_DATABASE_URL ?? `postgres://lumen_auth:lumen@${host}:${port}/lumen`,
  };
}

export async function prepareDatabase(): Promise<DatabaseUrls> {
  const urls = databaseUrls();
  await ensureDatabase(urls.admin);
  return urls;
}

export async function ensureDatabase(adminUrl: string): Promise<void> {
  const pool = await connectWithRetry(adminUrl);
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    for (const role of ROLE_NAMES) {
      const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      if ((existing.rowCount ?? 0) === 0) {
        await client.query(`CREATE ROLE ${role} LOGIN PASSWORD 'lumen'`);
      }
    }
    await client.query(SCHEMA_SQL);
    await client.query(GRANTS_SQL);
    await seedHotelIfEmpty(client);
    await seedStaff(client);
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

export async function resetHouse(adminUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: adminUrl, max: 2 });
  try {
    await pool.query(
      "TRUNCATE ops.audit, ops.staff_requests, ops.reservations, ops.guests, ops.rooms, ops.house, ops.property",
    );
    await writeState(pool, createSeedState());
  } finally {
    await pool.end();
  }
}

async function seedHotelIfEmpty(client: PoolClient): Promise<void> {
  const existing = await client.query("SELECT 1 FROM ops.house WHERE id = 1");
  if ((existing.rowCount ?? 0) > 0) return;
  await writeState(client, createSeedState());
}

async function seedStaff(client: PoolClient): Promise<void> {
  for (const staff of SEEDED_STAFF) {
    const passwordHash = await hashPassword(staff.password);
    await client.query(
      `INSERT INTO auth.staff (id, username, name, role, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         username = EXCLUDED.username,
         name = EXCLUDED.name,
         role = EXCLUDED.role,
         password_hash = EXCLUDED.password_hash`,
      [staff.id, staff.username, staff.name, staff.role, passwordHash],
    );
  }
}

async function connectWithRetry(connectionString: string): Promise<Pool> {
  let last: unknown;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000, max: 2 });
    try {
      await pool.query("SELECT 1");
      return pool;
    } catch (error) {
      last = error;
      await pool.end().catch(() => undefined);
      await delay(500);
    }
  }
  const message = last instanceof Error ? last.message : "Postgres is not reachable.";
  throw new Error(`Postgres is not reachable. ${message}`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
