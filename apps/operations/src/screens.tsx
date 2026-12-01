import type { Role } from "@lumen/auth/staff";
import {
  formatMoney,
  guestName,
  requestKindLabel,
  roomReady,
  summarizeDay,
  type Command,
  type HotelState,
  type Reservation,
  type Room,
  type StaffRequest,
} from "@lumen/domain";
import { useMemo, useState, type ReactNode } from "react";

interface DeskActions {
  role?: Role;
  pending?: boolean;
  onCommand?: (command: Command) => void;
}

export function Today({ state, role = "front_desk", pending, onCommand }: { state: HotelState } & DeskActions) {
  const arrivals = state.reservations.filter(
    (reservation) => reservation.status === "confirmed" && reservation.arrival === state.businessDate,
  );
  const departures = state.reservations.filter(
    (reservation) => reservation.status === "in_house" && reservation.departure === state.businessDate,
  );
  const inHouse = state.reservations.filter((reservation) => reservation.status === "in_house");
  const requests = state.staffRequests.filter((request) => request.status !== "done");
  const occupied = state.rooms.filter((room) => room.status === "occupied").length;
  const clean = state.rooms.filter((room) => room.status === "vacant" || room.status === "inspected").length;
  const dirty = state.rooms.filter((room) => room.status === "dirty").length;
  const closed = state.rooms.filter((room) => room.status === "out_of_order").length;
  const occupancy = Math.round((occupied / state.rooms.length) * 100);

  return (
    <>
      <section className="pulse">
        <article className="occ">
          <p className="kicker">Today&apos;s occupancy</p>
          <div className="occ-row">
            <div className="occ-ring" style={{ ["--pct" as string]: String(occupancy) }}>
              <span>{occupancy}%</span>
            </div>
            <div>
              <strong>
                {occupied} of {state.rooms.length}
              </strong>
              <p className="quiet">rooms in house</p>
            </div>
          </div>
        </article>
        <dl className="figures">
          <div>
            <dt>In house</dt>
            <dd>{inHouse.length}</dd>
          </div>
          <div>
            <dt>Arrivals</dt>
            <dd>{arrivals.length}</dd>
          </div>
          <div>
            <dt>Departures</dt>
            <dd>{departures.length}</dd>
          </div>
          <div>
            <dt>Clean</dt>
            <dd>{clean}</dd>
          </div>
          <div>
            <dt>Dirty</dt>
            <dd>{dirty}</dd>
          </div>
          <div>
            <dt>Closed</dt>
            <dd>{closed}</dd>
          </div>
        </dl>
      </section>
      <p className="lede" data-testid="briefing">
        {summarizeDay(state)}
      </p>
      <p className={role === "manager" ? "role-note is-manager" : "role-note"} data-testid="role-note">
        {role === "manager"
          ? "Manager watch. You can waive a balance and check a guest into a room that is not yet clean."
          : "Front desk watch. Check-in and room assignment are on this shift. Fee waivers stay with the manager."}
      </p>
      <div className="today-layout">
        <section className="mini-board">
          <header>
            <h3>Room board</h3>
            <StatusLegend />
          </header>
          {[1, 2, 3, 4].map((floor) => (
            <div className="mini-floor" key={floor}>
              <span>0{floor}</span>
              <div className="mini-rooms">
                {state.rooms
                  .filter((room) => room.floor === floor)
                  .map((room) => (
                    <div key={room.id} className={`mini is-${room.status}`} data-testid={`today-room-${room.number}`}>
                      <strong>{room.number}</strong>
                      <em>{prettyStatus(room.status)}</em>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </section>
        <div className="queues">
          <Log title="Arrivals" empty="No arrivals left today.">
            {arrivals.map((reservation) => (
              <li key={reservation.id}>
                <StayLine state={state} reservation={reservation} />
                <StayActions state={state} reservation={reservation} role={role} pending={pending} onCommand={onCommand} />
              </li>
            ))}
          </Log>
          <Log title="Departures" empty="No departures left today.">
            {departures.map((reservation) => (
              <li key={reservation.id}>
                <StayLine state={state} reservation={reservation} />
              </li>
            ))}
          </Log>
          <Log title="Open requests" empty="The house is clear.">
            {requests.map((request) => (
              <li key={request.id}>
                <strong>{request.summary}</strong>
                <p className="quiet">
                  {request.id} · {requestKindLabel(request.kind)} · room {request.roomNumber ?? "—"}
                </p>
              </li>
            ))}
          </Log>
        </div>
      </div>
    </>
  );
}

export function Rooms({
  state,
  fresh,
  focusId,
}: {
  state: HotelState;
  fresh: ReadonlySet<string>;
  focusId?: string | null;
}) {
  const [query, setQuery] = useState("");
  const rooms = state.rooms.filter((room) => matches(query, room.number, room.type, room.status, room.features.join(" ")));
  const floors = [...new Set(rooms.map((room) => room.floor))];

  return (
    <>
      <div className="toolbar">
        <StatusLegend counts={state.rooms} />
        <input
          value={query}
          placeholder="Filter by room, type, or status"
          aria-label="Filter by room, type, or status"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="sheet">
        {floors.map((floor) => (
          <section className="floor" key={floor}>
            <h3>Floor {floor}</h3>
            <div className="rooms">
              {rooms
                .filter((room) => room.floor === floor)
                .map((room) => {
                  const holder = state.reservations.find(
                    (reservation) =>
                      reservation.roomNumber === room.number &&
                      (reservation.status === "in_house" || reservation.status === "confirmed"),
                  );
                  const focused = focusId === room.id;
                  const flashed = fresh.has(room.id) || fresh.has(room.number);
                  return (
                    <article
                      key={room.id}
                      id={`record-${room.id}`}
                      data-testid={`room-${room.number}`}
                      className={`room is-${room.status}${focused ? " is-focus" : ""}${flashed ? " is-fresh" : ""}`}
                    >
                      <p className="num">{room.number}</p>
                      <p className="meta">{room.type}</p>
                      <p className={`status-pill is-${room.status}`}>{prettyStatus(room.status)}</p>
                      <p className="quiet">{holder ? `${holder.id} · ${guestName(state, holder.guestId)}` : "Open"}</p>
                    </article>
                  );
                })}
            </div>
          </section>
        ))}
        {rooms.length === 0 ? <p className="empty">Nothing on the board matches.</p> : null}
      </div>
    </>
  );
}

export function Reservations({
  state,
  fresh,
  focusId,
  role = "front_desk",
  pending,
  onCommand,
}: {
  state: HotelState;
  fresh: ReadonlySet<string>;
  focusId?: string | null;
} & DeskActions) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "arriving" | "in_house" | "departing">("all");
  const rows = useMemo(
    () =>
      state.reservations.filter((reservation) => {
        if (!matchesFilter(state, reservation, filter)) return false;
        return matches(
          query,
          reservation.id,
          reservation.status,
          reservation.roomNumber ?? "",
          guestName(state, reservation.guestId),
          reservation.ratePlan,
        );
      }),
    [query, state, filter],
  );

  return (
    <>
      <div className="toolbar">
        <div className="chips" role="tablist" aria-label="Stay filter">
          {(
            [
              ["all", "All"],
              ["arriving", "Arriving"],
              ["in_house", "In house"],
              ["departing", "Departing"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className={filter === id ? "is-on" : ""} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <input
          value={query}
          placeholder="Filter by guest, stay, or room"
          aria-label="Filter by guest, stay, or room"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ReservationTable
        state={state}
        rows={rows}
        fresh={fresh}
        focusId={focusId}
        role={role}
        pending={pending}
        onCommand={onCommand}
      />
    </>
  );
}

export function ReservationTable({
  state,
  rows,
  fresh,
  focusId,
  role = "front_desk",
  pending,
  onCommand,
}: {
  state: HotelState;
  rows: Reservation[];
  fresh: ReadonlySet<string>;
  focusId?: string | null;
} & DeskActions) {
  return (
    <div className="sheet">
      <table>
        <thead>
          <tr>
            <th>Stay</th>
            <th>Guest</th>
            <th>Status</th>
            <th>Room</th>
            <th>Dates</th>
            <th>Balance</th>
            <th>Desk</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((reservation) => (
            <tr
              key={reservation.id}
              id={`record-${reservation.id}`}
              className={`${focusId === reservation.id ? "is-focus" : ""} ${fresh.has(reservation.id) ? "is-fresh" : ""}`}
            >
              <td>{reservation.id}</td>
              <td>
                {guestName(state, reservation.guestId)}
                {reservation.notes ? <div className="note">{reservation.notes}</div> : null}
              </td>
              <td>
                <span className={`status-pill is-${reservation.status}`} data-testid={`status-${reservation.id}`}>
                  {prettyStatus(reservation.status)}
                </span>
              </td>
              <td>{reservation.roomNumber ?? "—"}</td>
              <td>
                {reservation.arrival} → {reservation.departure}
              </td>
              <td>
                {formatMoney(reservation.balanceCents)}
                {reservation.feeWaived ? <div className="note">Waived</div> : null}
              </td>
              <td>
                <StayActions
                  state={state}
                  reservation={reservation}
                  role={role}
                  pending={pending}
                  onCommand={onCommand}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <p className="empty">Nothing on the board matches.</p> : null}
    </div>
  );
}

export function Guests({ state, focusId }: { state: HotelState; focusId?: string | null }) {
  const [query, setQuery] = useState("");
  const guests = state.guests.filter((guest) => matches(query, guest.name, guest.email, guest.loyaltyTier, guest.notes));
  return (
    <>
      <Filter value={query} onChange={setQuery} placeholder="Filter by name or tier" />
      <div className="guest-list">
        {guests.map((guest) => {
          const stays = state.reservations.filter((reservation) => reservation.guestId === guest.id);
          return (
            <article key={guest.id} id={`record-${guest.id}`} className={`guest${focusId === guest.id ? " is-focus" : ""}`}>
              <header>
                <strong>{guest.name}</strong>
                <span className="tier">{guest.loyaltyTier}</span>
              </header>
              <p className="quiet">{guest.email}</p>
              <p className="quiet">{guest.notes}</p>
              <p className="quiet">
                {stays.length
                  ? stays.map((stay) => `${stay.id} · ${stay.status.replaceAll("_", " ")}`).join("  ·  ")
                  : "No stay on this board."}
              </p>
            </article>
          );
        })}
        {guests.length === 0 ? <p className="empty">Nothing on the board matches.</p> : null}
      </div>
    </>
  );
}

export function Requests({
  state,
  fresh,
  focusId,
}: {
  state: HotelState;
  fresh: ReadonlySet<string>;
  focusId?: string | null;
}) {
  const [query, setQuery] = useState("");
  const rows = state.staffRequests.filter((request) =>
    matches(query, request.id, request.summary, request.kind, request.status, request.roomNumber ?? ""),
  );
  const groups: StaffRequest["status"][] = ["open", "in_progress", "done"];
  return (
    <>
      <Filter value={query} onChange={setQuery} placeholder="Filter requests" />
      <div className="request-groups">
        {groups.map((status) => (
          <section className={`group is-${status}`} key={status}>
            <h3>{status.replaceAll("_", " ")}</h3>
            <ul>
              {rows
                .filter((request) => request.status === status)
                .map((request) => (
                  <li
                    key={request.id}
                    id={`record-${request.id}`}
                    className={`${focusId === request.id ? "is-focus" : ""} ${fresh.has(request.id) ? "is-fresh" : ""}`}
                  >
                    <strong>{request.summary}</strong>
                    <span className="quiet">
                      {request.id} · {requestKindLabel(request.kind)} · room {request.roomNumber ?? "—"}
                    </span>
                  </li>
                ))}
            </ul>
            {rows.some((request) => request.status === status) ? null : <p className="empty">None.</p>}
          </section>
        ))}
      </div>
    </>
  );
}

function StayActions({
  state,
  reservation,
  role = "front_desk",
  pending,
  onCommand,
}: { state: HotelState; reservation: Reservation } & DeskActions) {
  const room = reservation.roomNumber ? state.rooms.find((item) => item.number === reservation.roomNumber) : undefined;
  const ready =
    reservation.status === "confirmed" &&
    reservation.arrival === state.businessDate &&
    Boolean(room && roomReady(room.status));
  const canOverride =
    role === "manager" &&
    reservation.status === "confirmed" &&
    Boolean(reservation.roomNumber) &&
    !ready &&
    room?.status !== "occupied" &&
    room?.status !== "out_of_order";
  const openRooms = assignableRooms(state);
  const canAssign = reservation.status === "confirmed" || reservation.status === "in_house";
  const canWaive = role === "manager" && reservation.balanceCents > 0 && !reservation.feeWaived;
  if (!ready && !canOverride && !(canAssign && openRooms.length && !reservation.roomNumber) && !canWaive) {
    return <span className="quiet">—</span>;
  }
  return (
    <div className="stay-actions">
      {ready ? (
        <button
          type="button"
          disabled={pending}
          aria-label={`Check in ${reservation.id}`}
          onClick={() => onCommand?.({ name: "check_in", reservationId: reservation.id })}
        >
          Check in
        </button>
      ) : null}
      {canOverride ? (
        <button
          type="button"
          className="is-manager"
          disabled={pending}
          onClick={() => onCommand?.({ name: "override_check_in", reservationId: reservation.id })}
        >
          Override check-in
        </button>
      ) : null}
      {canAssign && !reservation.roomNumber ? (
        <AssignRoom reservationId={reservation.id} rooms={openRooms} pending={pending} onCommand={onCommand} />
      ) : null}
      {canWaive ? (
        <button
          type="button"
          className="is-manager"
          disabled={pending}
          aria-label={`Waive fee for ${reservation.id}`}
          onClick={() => onCommand?.({ name: "waive_fee", reservationId: reservation.id })}
        >
          Waive fee
        </button>
      ) : null}
    </div>
  );
}

function AssignRoom({
  reservationId,
  rooms,
  pending,
  onCommand,
}: {
  reservationId: string;
  rooms: Room[];
  pending?: boolean;
  onCommand?: (command: Command) => void;
}) {
  return (
    <select
      aria-label={`Assign a room to ${reservationId}`}
      defaultValue=""
      disabled={pending}
      onChange={(event) => {
        const roomNumber = event.target.value;
        event.target.value = "";
        if (roomNumber) onCommand?.({ name: "assign_room", reservationId, roomNumber });
      }}
    >
      <option value="">Assign room</option>
      {rooms.map((room) => (
        <option key={room.id} value={room.number}>
          {room.number} · {prettyStatus(room.status)}
        </option>
      ))}
    </select>
  );
}

function assignableRooms(state: HotelState): Room[] {
  return state.rooms.filter((room) => {
    if (room.status !== "vacant" && room.status !== "inspected") return false;
    return !state.reservations.some(
      (reservation) =>
        reservation.roomNumber === room.number &&
        (reservation.status === "confirmed" || reservation.status === "in_house"),
    );
  });
}

function matchesFilter(state: HotelState, reservation: Reservation, filter: "all" | "arriving" | "in_house" | "departing"): boolean {
  if (filter === "arriving") return reservation.status === "confirmed" && reservation.arrival === state.businessDate;
  if (filter === "in_house") return reservation.status === "in_house";
  if (filter === "departing") return reservation.status === "in_house" && reservation.departure === state.businessDate;
  return true;
}

function StatusLegend({ counts }: { counts?: Room[] }) {
  const items = [
    ["vacant", "Vacant"],
    ["occupied", "Occupied"],
    ["dirty", "Dirty"],
    ["inspected", "Inspected"],
    ["out_of_order", "Out of order"],
  ] as const;
  return (
    <ul className="legend">
      {items.map(([status, label]) => (
        <li key={status}>
          <i className={`is-${status}`} />
          {label}
          {counts ? <span>{counts.filter((room) => room.status === status).length}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Log({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <section className="column">
      <h3>{title}</h3>
      {items.length ? <ul>{children}</ul> : <p className="empty">{empty}</p>}
    </section>
  );
}

function StayLine({ state, reservation }: { state: HotelState; reservation: Reservation }) {
  return (
    <div>
      <strong>{guestName(state, reservation.guestId)}</strong>
      <p className="quiet">
        {reservation.id} · room {reservation.roomNumber ?? "unassigned"} · {reservation.ratePlan}
      </p>
    </div>
  );
}

function Filter({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="toolbar">
      <input value={value} placeholder={placeholder} aria-label={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function prettyStatus(value: string): string {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function matches(query: string, ...fields: string[]): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return fields.join(" ").toLowerCase().includes(needle);
}
