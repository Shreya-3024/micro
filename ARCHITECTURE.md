# Architecture
## Deployment topology
```mermaid
flowchart LR
  Browser["React canvas + Y.Doc + IndexedDB"]
  API["Express API + WebSocket server"]
  DB[("PostgreSQL")]
  Worker["Async AI worker"]
  Gemini["Gemini API"]
  Browser <-->|"Yjs sync + awareness"| API
  Browser <-->|"REST + JWT"| API
  API <-->|"updates, snapshots, users, jobs"| DB
  DB <-->|"claim jobs / store result"| Worker
  Worker <-->|"structured JSON"| Gemini
```
The frontend is served by the same origin in production. The API process hosts one in-memory Y.Doc per board. The separate worker never manages a Y.Doc: it produces validated structured operations. PostgreSQL is durable storage and the job queue. Single API replica is required; distributed scaling is intentionally omitted.

## Source map
- src/web/main.tsx: React authentication, dashboard, native DOM canvas, collaboration provider, presence, UI and job application.
- src/web/style.css: original interface, viewport and canvas styling.
- src/shared/board.ts: object schema, nested Y.Map helpers, role rules, restoration and AI operation application.
- src/server/app.ts: auth, workspaces, boards, exact evaluator routes, comments, versions and jobs.
- src/server/crdt.ts: board room manager, standard Yjs binary synchronization, awareness, write authorization and serialized persistence.
- src/server/auth.ts: JWT and role lookup.
- src/server/db.ts + schema.sql: PostgreSQL connection and transactional schema.
- src/server/worker.ts + jobs.ts + ai.ts: asynchronous Gemini job queue, schema validation, canvas layout.

## Data model
```mermaid
erDiagram
 USERS ||--o{ WORKSPACE_MEMBERS : joins
 WORKSPACES ||--o{ WORKSPACE_MEMBERS : contains
 WORKSPACES ||--o{ BOARDS : contains
 USERS ||--o{ BOARD_MEMBERS : assigned
 BOARDS ||--o{ BOARD_MEMBERS : authorizes
 BOARDS ||--o{ BOARD_UPDATES : persists
 BOARDS ||--o| BOARD_SNAPSHOTS : compacts
 BOARDS ||--o{ BOARD_VERSIONS : checkpoints
 BOARDS ||--o{ SHARE_LINKS : invites
 BOARDS ||--o{ COMMENTS : discusses
 USERS ||--o{ NOTIFICATIONS : receives
 BOARDS ||--o{ AI_JOBS : queues
```
The authoritative objects are not stored in a second SQL objects table:
```
Y.Doc
  objects: Y.Map<objectId, Y.Map<field, value>>
    noteId -> type, x, y, w, h, text, fill, from?, to?
  appliedJobs: Y.Map<jobId, boolean>
```
REST and WebSocket edits share the same room. REST GET enumerates the Y.Map; POST and PATCH transact against nested maps and broadcast Yjs updates. The board receives updates over standard sync messages (state-vector request, response, incremental update). Viewers/commenters can read and update awareness but inbound document updates are ignored; current role is checked against DB on each inbound message.

## Conflict resolution and offline
Yjs uses unique CRDT identifiers and causal ordering, not arrival-time last-write-wins. Independent property changes on an existing object merge. Competing writes to the same map key resolve deterministically according to Yjs ordering, and all replicas converge. A whole text string is one property (not character-level collaborative text). IndexedDB stores an editor's local document under user+board namespace. Reconnect uses state vectors to send missing updates; server rechecks role. A previously authorized user's cached offline data remains on their device; revocation prevents server writes but cannot erase cached data. Presence is ephemeral and throttled, never persisted.

## Persistence and restore
Every Yjs update is queued in order for PostgreSQL BYTEA storage. Every 100 updates, capture the full binary CRDT state at that transaction boundary. In a SQL transaction, insert the update, save the snapshot with sequence number and delete only updates through that sequence. Later updates are persisted behind this operation. On first open, load snapshot plus subsequent updates, then cache room. REST writes await the queue; WebSocket updates broadcast optimistically before durable commit, so crash-before-flush may lose in-flight updates. A persistence failure closes live clients and requires restart/operator recovery. Loaded rooms are not evicted in this MVP.
Named versions store immutable full Yjs state independently of compaction. Restore reconstructs a separate historical doc, reads its logical objects, and creates a new transaction that deletes extra objects and restores field values. Applying an old update alone cannot undo later CRDT operations.

## AI lifecycle and undo
The API takes a bounded snapshot of relevant board content and inserts a queued job. Worker atomically claims via SELECT FOR UPDATE SKIP LOCKED and marks processing. It calls Gemini with constrained JSON output and validates using Zod. Clustering creates frames and positions existing sticky IDs; diagrams create editable native shapes and connectors; summaries create editable text and action notes. Completed jobs retain operations in PostgreSQL. The requesting client polls, then applies the result in a single local Yjs transaction with the same undo-tracked origin as normal edits. Y.UndoManager tracks only the objects map, so the appliedJobs marker is not undone. This prevents automatic reapplication after undo. Edits are broadcast across all clients. For moves, compare captured x/y/text to present values and skip stale objects. The worker does not modify the board directly. If the requester leaves, they can apply completed results after reconnect. The client is the trusted editor for application; there is no separate server-side exact-operation enforcement or transactional job-state acknowledgement, and simultaneous same-user application in multiple tabs is not fully serialized. A job may be re-submitted if failed; no automatic retry. Job progress is queued/processing/completed/failed plus client-applied marker.

## Performance and trade-offs
- Viewport-cull DOM objects, group drag preview in local React state and commit once, batch render via requestAnimationFrame, throttle cursors.
- Read role on each WebSocket packet for revocation, which adds DB overhead; cache with invalidation for production.
- JWT bearer token stored per tab; auth is password bcrypt with expiry. Token is sent in WebSocket query (avoid logging URLs; use TLS). The evaluator fragment is cleared.
- Read-only writes rejected by server, but malicious editors are not yet fully schema/rate-limited at binary CRDT layer; presence can be spoofed. Harden before public-scale use.
- A single API instance simplifies compaction and authoritative document consistency. Add coordinated Redis fanout and distributed room ownership for horizontal scaling.
- Polling comments, jobs and notifications is simple and reliable but less efficient than server events.
- Full visual benchmark, restart recovery under crash, security hardening and browser end-to-end suite remain follow-up work.
