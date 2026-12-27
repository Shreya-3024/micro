# 20-minute walkthrough study guide
This is a starting point. Run and inspect the actual code yourself, then explain it in your own words. Do not memorize claims about unverified features.

## Two-minute overview
Mirro is an original realtime collaborative whiteboard. A user signs in, creates workspaces and boards, and shares board access through role-specific links. The board supports six object types. Changes go through Yjs, so separate clients converge even when reconnecting after offline edits. Express exposes both the app APIs and the evaluation API, and PostgreSQL stores binary updates, snapshots, versions, membership, comments and AI jobs. A separate worker calls Gemini to turn selected notes or a prompt into structured operations, and the requesting user's browser applies those operations to its Yjs doc in one undoable transaction.

## What to show in the live demo
1. Register and create a board. Show the top bar, tools, share modal and side panels.
2. Add two sticky notes, edit their text, add a rectangle and an ellipse, connect them, pan/zoom, drag/resize, undo/redo.
3. Generate an editor share link and use a second incognito session. Edit both simultaneously. Open a viewer session and show disabled edits. Test server authorization using evaluator endpoints, not just UI controls.
4. Disconnect one existing editor, make a local edit, reconnect. Verify both users see the same board.
5. Save a named version, edit the board, restore the version as owner.
6. Add a comment and mention the other user; check notifications.
7. With a working Gemini key and worker, test all three AI tools and undo an AI operation.
8. Explain actual test results and what is still missing.

## Likely questions and concise answers
**What is CRDT?** Conflict-free Replicated Data Type. It lets replicas apply updates in different orders and converge without a central lock on every client edit.

**Why nested Y.Map objects?** Each field is independently tracked. Two people can edit position and text without one overwriting the entire object.

**How do conflicts on the same field resolve?** Yjs uses its deterministic causal/identifier ordering. All replicas eventually agree. It is not simply the newest wall-clock timestamp.

**Why is WebSocket alone insufficient?** It transports updates, but does not by itself define offline merging, conflict resolution or state-vector synchronization.

**How does offline editing work?** Y-indexeddb caches the user-board Y.Doc. When the provider reconnects it exchanges state vectors with the server and sends updates missing on the other side.

**Where are my evaluator endpoints?** src/server/app.ts. They call roomFor from crdt.ts, then transact on the same Y.Doc that serves WebSocket clients.

**How do you prevent viewers from editing?** Server-side permit middleware validates board membership and role for REST. The WebSocket message handler queries current role and only applies document updates for owner/editor.

**What's persisted?** Users and business entities are relational. CRDT updates and snapshots are bytea. Presence is not stored.

**How do you compact?** Every 100 updates a full encoded state is captured. The serialized SQL write persists a new snapshot with sequence number and deletes older updates through that exact number in the same transaction. Later updates stay in the log.

**How does version restore work?** Decode historical state into a separate document and make a new transaction in the current document that restores the logical objects. Simply replaying old updates would not erase newer CRDT edits.

**Why an async AI worker?** Model requests can take seconds or fail. The API queues a job, responds immediately, and the worker claims it with a database transaction and SKIP LOCKED. The UI polls status and displays the result.

**How is AI undoable?** The browser applies validated operations in one transaction using its local origin. UndoManager tracks that origin on the objects map; remote edits are not tracked. Applied-job markers are separate.

**How do you handle stale AI output?** Clustering moves include captured x/y/text preconditions. The browser skips a move if that note changed while the worker was running.

**How is performance improved?** The canvas culls off-screen shapes, batches rendering, throttles awareness, and commits drag positions once. Binary incremental updates avoid sending full state on normal edits.

**What is a limitation?** The API uses one in-memory document manager per board and one server instance. Cross-instance coordination, hardening arbitrary editor binary updates, complete browser-scale benchmarks and real Gemini integration tests still need work.

## Files to read before the interview
- shared/board.ts: role helpers, nested maps, undoable AI application
- server/crdt.ts: state vectors, room cache, awareness, compaction
- server/app.ts: eval endpoints and authorizations
- server/jobs.ts / ai.ts: worker claim, validation, Gemini response layout
- web/main.tsx: canvas interactions, provider, UndoManager
- tests/crdt.test.ts, tests/live.test.ts, tests/ai-queue.test.ts: evidence

## Submission text (edit to match YOUR verified deployment)
Mirro is a collaborative whiteboard with an infinite canvas, role-based sharing, live CRDT updates, history, comments and an AI facilitator.
Built with React, TypeScript, Express, Yjs, PostgreSQL and a separate Gemini job worker.
Next I would strengthen multi-instance scaling, offline/browser testing and production security.
