# Lumen Hotel

Lumen is the operations desk for Harbor House, a fictional 17-room hotel in Seacliff. The desk is for the people working a shift: it shows rooms, reservations, guests, and staff requests, and it takes the ordinary front-desk operations (check-in, check-out, room assignment, cancellation, and staff requests). A manager can also waive a balance or override a room that is not ready. A command palette on the shell accepts plain language, and a document service answers questions from the property's own procedures.

The guest records, stays, and procedure documents are synthetic. Lumen is not a client system and it is not connected to a hotel.

The pictures below are the seeded Harbor House desk on 26 November 2026. How the shell, the operations remote, and the four services fit together is in [docs/architecture.md](docs/architecture.md).

## The desk

<figure>
  <img src="docs/screenshots/login.png" alt="Harbor House sign-in, with the front desk and manager watches">
  <figcaption>Sign in. Mira Ellison is the front desk. Helen Ward is the manager.</figcaption>
</figure>

<figure>
  <img src="docs/screenshots/today.png" alt="Today at Harbor House, signed in as Mira Ellison, with occupancy and the room board">
  <figcaption>Today, on Mira's watch. Occupancy, the room board, and the arrivals still waiting on a room.</figcaption>
</figure>

<figure>
  <img src="docs/screenshots/reservations.png" alt="Reservations for the front desk, with check-in and room assignment">
  <figcaption>Reservations on the front desk. Check-in and room assignment are here. Fee waivers are not.</figcaption>
</figure>

<figure>
  <img src="docs/screenshots/command-palette.png" alt="Command palette after the query find room 214">
  <figcaption>Ask the desk. A clear lookup such as <code>find room 214</code> goes straight to Search.</figcaption>
</figure>

<figure>
  <img src="docs/screenshots/manager.png" alt="Reservations signed in as Helen Ward, with waive fee and override check-in">
  <figcaption>The same reservations screen on Helen's watch. Waive fee and override check-in are manager controls.</figcaption>
</figure>

## Run locally

Requires Node.js 22 and Docker. Docker is used for Postgres.

```bash
npm install
npm run dev
```

`npm run dev` starts Postgres if it is not already listening, then starts both micro-frontends and the four services:

| Process | URL |
| --- | --- |
| Shell | http://localhost:5173 |
| Operations remote | http://localhost:5174 |
| Search | http://localhost:4001 |
| Actions | http://localhost:4002 |
| Docs | http://localhost:4003 |
| Auth | http://localhost:4004 |

Open the shell and sign in. The operations screens are loaded from the remote at runtime. The same operations app can also be opened on its own port, with its own sign-in, which is how you can tell the two frontends are separate.

`docker compose up` runs Postgres and the same services inside a Node 22 container, and publishes the ports above.

The business date is fixed at 26 November 2026 so the sample board stays stable. The house is seeded into Postgres on first boot. To restore the sample house, drop the `lumen-pg` Docker volume and start again.

## Sign in

Two watches are seeded. Both passwords are for this local demo.

| Name | Username | Password | Watch |
| --- | --- | --- | --- |
| Mira Ellison | `mira` | `seacliff-desk` | Front desk. Check in, assign rooms, and the rest of the ordinary desk. |
| Helen Ward | `helen` | `seacliff-manager` | Manager. Everything on the front desk, plus fee waivers and a check-in override when a room is not clean. |

The login screen can enter either watch. Unsigned requests to Search, Actions, Docs, and Auth are refused. A front-desk token that tries to waive a fee is refused by Actions.

The local signing secret is `harbor-house-dev-secret` unless `LUMEN_JWT_SECRET` is set.

## Command palette

Press Ctrl+K or Cmd+K, or use Ask the desk. Clear lookups and clear orders run directly. Questions and anything that is not a clear command go to Docs.

- `find room 214` searches rooms, stays, guests, and requests.
- `check in LH-1842` checks in a ready arrival. The operations screens update from the actions service without a reload.
- `assign room 222 to LH-1860` puts a room on an unassigned arrival. The write is a transaction, so two desks cannot keep the same room.
- `what is the late checkout policy?` answers from the property procedures.
- `can I cancel LH-1871 without a fee?` reads the stay and the cancellation rule, and does not cancel it.
- `check in LH-1842 and quote the identification rule` performs the check-in and cites the procedure.
- `waive fee LH-1842` clears that stay's balance. It succeeds for Helen and is refused for Mira.

## House rules and the model

Docs answers from six short procedure documents. With no `OPENAI_API_KEY`, it ranks passages locally (BM25) and, when the sentence needs a record or an operation, calls Search and Actions itself. That path needs no network and no key.

When `OPENAI_API_KEY` is set, Docs embeds the procedures and asks a model to answer. The model can call Search and Actions as tools, still as the signed-in staff member. A failure on that path falls back to the local ranker. Copy `.env.example` if you want a place to put the key. Do not commit a real key.

## Architecture

The full note, including a diagram of the shell, the operations remote, Auth, Search, Actions, Docs, and Postgres, is [docs/architecture.md](docs/architecture.md).

The shell owns layout, navigation, sign-in, and the command palette. The operations micro-frontend owns the hotel screens and is composed at runtime with Module Federation. Four Node services sit behind the desk:

- **Auth** checks staff passwords and issues a signed token.
- **Search** reads rooms, stays, guests, and requests through its own database role and schema.
- **Actions** is the only writer. Room assignment runs in a transaction.
- **Docs** answers from the procedures. It calls Search and Actions when a question needs the live house. It does not open the database.

## Checks

```bash
npm run lint
npm run typecheck
npm test
```

GitHub Actions runs those three on push and pull request. The test job starts Postgres. The assignment conflict test and the local Docs path run there. The model path is covered with a stand-in client so the suite does not call out to a hosted model.
