# Architecture

Lumen is a small hotel desk split the way a front office actually works. One surface is the room the staff stand in. Another is the board of rooms and stays. Behind those are sign-in, the lookup, the operation, and the house rules.

Pictures of this desk, signed in as the front desk and as the manager, are in the [repository README](../README.md#the-desk).

## How the pieces connect

The shell is the only page the staff open. It loads the operations board from a second frontend, and it sends every lookup, order, and question to a service as the signed-in person. Auth, Actions, and Search are the only processes that open Postgres, and they do not share a role.

```mermaid
flowchart LR
  Shell["Shell: sign-in, navigation, palette"]
  Ops["Operations: Today, rooms, stays"]
  Auth[Auth]
  Search[Search]
  Actions[Actions]
  Docs[Docs]
  PG[(Postgres)]

  Shell -->|loads the remote| Ops
  Shell --> Auth
  Shell --> Search
  Shell --> Actions
  Shell --> Docs
  Ops -->|live house| Actions
  Auth -->|staff rows| PG
  Actions -->|writes the ops schema| PG
  Search -->|reads the search schema| PG
  Docs -->|as the signed-in staff| Search
  Docs -->|as the signed-in staff| Actions
```

## Two frontends, composed at runtime

The shell and the operations desk are separate Vite applications.

The shell owns the frame: sign-in, the property rail, the section navigation, and the command palette. It does not render rooms or reservations itself. It loads `OperationsDesk` from the operations remote through Module Federation (`remoteEntry.js` on port 5174) and passes the current section, an optional focused record, and the signed-in staff session. React is shared as a singleton so the remote does not mount a second copy.

The operations app owns the screens and the live house. It can run alone on port 5174, with its own sign-in and section switcher. That standalone entry is the check that this is two applications and not one bundle with a lazy route. The shell fails clearly when the remote is down, and the remote does not import the palette.

The board subscribes to Actions with the staff token. A check-in from the palette, from a button, or from Docs publishes reservation and room events. The desk applies those events in place. The client also reads the house again when the stream opens, so an event published in the gap between the first read and the stream is not lost.

## Why the palette lives in the shell

The palette is not a feature of one screen. A check-in typed on the arrivals board, a room lookup typed from guests, and a procedure question typed from anywhere are the same gesture. Putting it in the shell means every section has it, and the operations remote does not need to know which service answers which sentence.

Routing stays deterministic for the sentences that are already clear. `find room 214` goes to Search. `check in LH-1842` goes to Actions. A question, or a sentence that is not a clear lookup or a clear order, goes to Docs. A sentence that both gives an order and asks for a rule also goes to Docs, which may call the other two. Questions are not executed: "can I cancel this stay?" is an assessment, not a cancellation.

The shell only decides where to send the sentence, and it sends the staff token with it. It does not own hotel rules. Check-in requirements, cancellation fees, and request transitions live in the domain module the Actions service uses.

## Four services, one database, separate roles

Auth, Search, Actions, and Docs are separate processes.

- **Auth** is the only service that reads password hashes. It checks the seeded staff rows and returns a signed token (HMAC SHA-256, twelve hours). Other services verify that token with the shared secret. They do not call Auth on every request, and they do not see the password table.
- **Actions** is the only writer of the house. It connects as `lumen_actions` and uses the `ops` schema. A command runs inside a transaction that locks the house row, applies the domain rule, and commits. A partial unique index on active room assignments is the backstop: two confirmed or in-house stays cannot hold the same room number. A refused command does not change the house. Each command is recorded on `ops.audit` with the staff member who sent it.
- **Search** connects as `lumen_search`. That role can `SELECT` from the `search` schema and nothing else. The `search` schema is a set of views over the operational tables. Search never writes, and it never opens `ops` directly. A check-in committed by Actions is visible to the next search because both are looking at the same Postgres database through different grants.
- **Docs** does not open the database. When an answer needs a record or an operation, it calls Search or Actions over HTTP and forwards the caller's token, so a tool runs as that person. A front-desk token cannot waive a fee just because the sentence was phrased as a question.

Postgres runs from Docker Compose. `npm run dev` starts it when port 5432 is closed, then starts the Node processes on the host. `docker compose up` starts Postgres and runs the Node processes in a container. The schema is applied on boot, and the Harbor House sample (17 rooms, business date 26 November 2026) is inserted when the house row is empty. The two staff accounts are upserted on boot so the documented passwords keep working.

A JSON file is the wrong place for this. Two desks assigning one room have to lose one of the writes, and a reader should not be a second writer of the same file. The domain rules are still ordinary functions. The store under Actions is what makes them transactional.

## Who can do what

| Command | Front desk | Manager |
| --- | --- | --- |
| Check in, check out, assign a room, cancel, book, log or advance a request | yes | yes |
| Assess a check-in or a cancellation | yes | yes |
| Waive a balance | no | yes |
| Override check-in when the room is dirty or the arrival is not today | no | yes |

The buttons follow the same split. The service is what enforces it. An occupied room and an out-of-order room stay blocked for both roles. The override does not create a second occupant.

## How Docs answers

The procedure set is six short synthetic documents: check-in, cancellation, housekeeping, late checkout, staff requests, and room assignment. Docs splits each file on its headings.

Without `OPENAI_API_KEY`, Docs ranks those passages with BM25 and composes an answer from the best passage. If the router already found an order or an assessment, Docs calls Actions. If the sentence names a stay, a request, or a room, it also calls Search. The answer quotes the passage. A test can assert which heading came back. This path does not require a network or a key, and it is what boots by default.

With `OPENAI_API_KEY` set, Docs embeds the passages and the question, ranks by cosine similarity, and asks the chat model to answer from those passages. The model is given two tools: `search_desk` and `perform_action`. Tool calls are executed against Search and Actions with the signed-in token, then sent back to the model. The model is told to assess a stay instead of mutating it when the person is only asking whether something is allowed, and it is told not to invent a rule. If embeddings or the chat call fail, Docs uses the local ranker instead.

The palette does not send a clear `find` or a clear `check in` through the model. Those stay on the direct path so the board updates without waiting on a completion.

## What this version leaves out

There is no second property and no production deploy. The services allow any local origin because they are a demo on a laptop. The seeded passwords and the default signing secret are for that demo. The palette understands a fixed set of clear sentences; everything else is handed to Docs.
