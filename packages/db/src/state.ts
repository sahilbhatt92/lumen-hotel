import type { Guest, HotelState, Reservation, Room, StaffRequest } from "@lumen/domain";
import type { Queryable } from "./query.js";

type Schema = "ops" | "search";

interface PropertyRow {
  id: string;
  name: string;
  city: string;
  address: string;
}

interface HouseRow {
  business_date: string;
  revision: number;
  next_reservation: number;
  next_request: number;
  next_guest: number;
}

interface RoomRow {
  id: string;
  number: string;
  floor: number;
  type: Room["type"];
  status: Room["status"];
  features: string[];
}

interface GuestRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  loyalty_tier: Guest["loyaltyTier"];
  notes: string;
}

interface ReservationRow {
  id: string;
  guest_id: string;
  room_number: string | null;
  status: Reservation["status"];
  arrival: string;
  departure: string;
  adults: number;
  rate_plan: string;
  notes: string;
  balance_cents: number;
  fee_waived: boolean;
}

interface RequestRow {
  id: string;
  kind: StaffRequest["kind"];
  status: StaffRequest["status"];
  room_number: string | null;
  guest_id: string | null;
  summary: string;
  created_at: string;
}

export async function readState(db: Queryable, schema: Schema): Promise<HotelState> {
  const property = await db.query<PropertyRow>(`SELECT id, name, city, address FROM ${schema}.property LIMIT 1`);
  const house = await db.query<HouseRow>(
    `SELECT business_date, revision, next_reservation, next_request, next_guest FROM ${schema}.house WHERE id = 1`,
  );
  const rooms = await db.query<RoomRow>(
    `SELECT id, number, floor, type, status, features FROM ${schema}.rooms ORDER BY ordinal, number`,
  );
  const guests = await db.query<GuestRow>(
    `SELECT id, name, email, phone, loyalty_tier, notes FROM ${schema}.guests ORDER BY ordinal, id`,
  );
  const reservations = await db.query<ReservationRow>(
    `SELECT id, guest_id, room_number, status, arrival, departure, adults, rate_plan, notes, balance_cents, fee_waived
     FROM ${schema}.reservations ORDER BY ordinal, id`,
  );
  const staffRequests = await db.query<RequestRow>(
    `SELECT id, kind, status, room_number, guest_id, summary, created_at
     FROM ${schema}.staff_requests ORDER BY ordinal, id`,
  );
  const propertyRow = property.rows[0];
  const houseRow = house.rows[0];
  if (!propertyRow || !houseRow) throw new Error("Harbor House has not been seeded.");
  return {
    businessDate: houseRow.business_date,
    revision: houseRow.revision,
    nextReservation: houseRow.next_reservation,
    nextRequest: houseRow.next_request,
    nextGuest: houseRow.next_guest,
    property: propertyRow,
    rooms: rooms.rows.map((row) => ({
      id: row.id,
      number: row.number,
      floor: row.floor,
      type: row.type,
      status: row.status,
      features: row.features,
    })),
    guests: guests.rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      loyaltyTier: row.loyalty_tier,
      notes: row.notes,
    })),
    reservations: reservations.rows.map((row) => ({
      id: row.id,
      guestId: row.guest_id,
      roomNumber: row.room_number,
      status: row.status,
      arrival: row.arrival,
      departure: row.departure,
      adults: row.adults,
      ratePlan: row.rate_plan,
      notes: row.notes,
      balanceCents: row.balance_cents,
      feeWaived: row.fee_waived,
    })),
    staffRequests: staffRequests.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      roomNumber: row.room_number,
      guestId: row.guest_id,
      summary: row.summary,
      createdAt: row.created_at,
    })),
  };
}

export async function writeState(db: Queryable, state: HotelState): Promise<void> {
  await db.query(
    `INSERT INTO ops.property (id, name, city, address)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city, address = EXCLUDED.address`,
    [state.property.id, state.property.name, state.property.city, state.property.address],
  );
  await db.query(
    `INSERT INTO ops.house (id, business_date, revision, next_reservation, next_request, next_guest)
     VALUES (1, $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       business_date = EXCLUDED.business_date,
       revision = EXCLUDED.revision,
       next_reservation = EXCLUDED.next_reservation,
       next_request = EXCLUDED.next_request,
       next_guest = EXCLUDED.next_guest`,
    [state.businessDate, state.revision, state.nextReservation, state.nextRequest, state.nextGuest],
  );
  for (const [ordinal, room] of state.rooms.entries()) {
    await db.query(
      `INSERT INTO ops.rooms (id, number, floor, type, status, features, ordinal)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET
         number = EXCLUDED.number,
         floor = EXCLUDED.floor,
         type = EXCLUDED.type,
         status = EXCLUDED.status,
         features = EXCLUDED.features,
         ordinal = EXCLUDED.ordinal`,
      [room.id, room.number, room.floor, room.type, room.status, room.features, ordinal],
    );
  }
  for (const [ordinal, guest] of state.guests.entries()) {
    await db.query(
      `INSERT INTO ops.guests (id, name, email, phone, loyalty_tier, notes, ordinal)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         email = EXCLUDED.email,
         phone = EXCLUDED.phone,
         loyalty_tier = EXCLUDED.loyalty_tier,
         notes = EXCLUDED.notes,
         ordinal = EXCLUDED.ordinal`,
      [guest.id, guest.name, guest.email, guest.phone, guest.loyaltyTier, guest.notes, ordinal],
    );
  }
  for (const [ordinal, reservation] of state.reservations.entries()) {
    await db.query(
      `INSERT INTO ops.reservations (
         id, guest_id, room_number, status, arrival, departure, adults, rate_plan, notes, balance_cents, fee_waived, ordinal
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
         guest_id = EXCLUDED.guest_id,
         room_number = EXCLUDED.room_number,
         status = EXCLUDED.status,
         arrival = EXCLUDED.arrival,
         departure = EXCLUDED.departure,
         adults = EXCLUDED.adults,
         rate_plan = EXCLUDED.rate_plan,
         notes = EXCLUDED.notes,
         balance_cents = EXCLUDED.balance_cents,
         fee_waived = EXCLUDED.fee_waived,
         ordinal = EXCLUDED.ordinal`,
      [
        reservation.id,
        reservation.guestId,
        reservation.roomNumber,
        reservation.status,
        reservation.arrival,
        reservation.departure,
        reservation.adults,
        reservation.ratePlan,
        reservation.notes,
        reservation.balanceCents,
        Boolean(reservation.feeWaived),
        ordinal,
      ],
    );
  }
  for (const [ordinal, request] of state.staffRequests.entries()) {
    await db.query(
      `INSERT INTO ops.staff_requests (id, kind, status, room_number, guest_id, summary, created_at, ordinal)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         kind = EXCLUDED.kind,
         status = EXCLUDED.status,
         room_number = EXCLUDED.room_number,
         guest_id = EXCLUDED.guest_id,
         summary = EXCLUDED.summary,
         created_at = EXCLUDED.created_at,
         ordinal = EXCLUDED.ordinal`,
      [
        request.id,
        request.kind,
        request.status,
        request.roomNumber,
        request.guestId,
        request.summary,
        request.createdAt,
        ordinal,
      ],
    );
  }
}
