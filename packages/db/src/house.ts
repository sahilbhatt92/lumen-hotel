import type { ActionOutcome, HotelState } from "@lumen/domain";
import type { Actor, HotelStore } from "@lumen/domain/server";
import { Pool } from "pg";
import type { Queryable } from "./query.js";
import { readState, writeState } from "./state.js";

export interface WriteActor extends Actor {
  command?: string;
}

export class PostgresStore implements HotelStore {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 8 });
  }

  read(): Promise<HotelState> {
    return readState(this.pool, "ops");
  }

  async transact(fn: (state: HotelState) => ActionOutcome, actor?: WriteActor): Promise<ActionOutcome> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM ops.house WHERE id = 1 FOR UPDATE");
      const state = await readState(client, "ops");
      const outcome = fn(state);
      if (outcome.ok && outcome.changed) await writeState(client, outcome.state);
      if (actor) await insertAudit(client, actor, outcome);
      await client.query("COMMIT");
      return outcome;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (isUniqueViolation(error)) {
        return {
          ok: false,
          code: "room_unavailable",
          message: "That room was just assigned on another desk.",
        };
      }
      throw error;
    } finally {
      client.release();
    }
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}

export class SearchReader {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4 });
  }

  read(): Promise<HotelState> {
    return readState(this.pool, "search");
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}

export class StaffDirectory {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4 });
  }

  async findByUsername(username: string): Promise<{
    id: string;
    username: string;
    name: string;
    role: "front_desk" | "manager";
    passwordHash: string;
  } | null> {
    const result = await this.pool.query<{
      id: string;
      username: string;
      name: string;
      role: "front_desk" | "manager";
      password_hash: string;
    }>("SELECT id, username, name, role, password_hash FROM auth.staff WHERE lower(username) = lower($1)", [
      username.trim(),
    ]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      name: row.name,
      role: row.role,
      passwordHash: row.password_hash,
    };
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}

async function insertAudit(db: Queryable, actor: WriteActor, outcome: ActionOutcome): Promise<void> {
  await db.query(
    `INSERT INTO ops.audit (staff_id, staff_name, role, command, ok, message)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actor.id, actor.name, actor.role, actor.command ?? "operation", outcome.ok, outcome.message],
  );
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
}
