# Test report — 27 December 2026
## Verified in the execution environment
- Node 22.16.0, npm 10.9.2; dependencies installed successfully.
- Production Vite build and standalone TypeScript checks succeeded.
- Automated suite: **12 passed, 0 failed, 0 skipped** against the local PostgreSQL 16 Docker service. The API was local; test accounts/boards remain in the local database volume.
- Test command: `node --import tsx --test tests/*.test.ts` with MIRRO_TEST_URL, DATABASE_URL, JWT_SECRET, ENABLE_EVAL_ENDPOINTS and PORT configured for disposable test services.
- Initial standalone unit run: 9 passed, 1 skipped (before additional integration tests), no failures. A first attempt using the tsx CLI was blocked by the environment's Unix IPC restriction; the scripts now use node --import tsx instead.

### Test coverage
| Test | Result |
|---|---|
| Ten independent Yjs documents converge, independent fields preserved | PASS |
| Offline Yjs update merges and conflicting field writes converge | PASS |
| Per-client undo/redo preserves remote edit | PASS |
| Restore creates new convergent edits | PASS |
| AI diagram editable operations and single undo/redo | PASS |
| AI clustering preserves original notes and skips stale moves | PASS |
| AI summary/action notes and invalid diagram edge validation | PASS |
| Role rules and schema validation | PASS |
| 2,000-object in-memory hydrate and enumerate | PASS |
| Live PostgreSQL + API + ten WebSocket clients; concurrent REST/CRDT; viewer/commenter REST denied; viewer binary write denied; reconnect offline edit merge; history restore; threaded comments, mention notification; 105 updates | PASS |
| Register, login, workspace/board creation, private board denial, share link join, member role escalation denial, owner role change | PASS |
| Real PostgreSQL AI queue, queued/completed lifecycle, all 3 tools using injected mock provider, CRDT application to two live clients and undo, duplicate job guard | PASS |

### Additional recovery check
Confirmed in PostgreSQL that after a create plus 105 patches there was a compacted snapshot and six remaining incremental updates. Stopped and restarted the API, then fetched the board via the same authenticated REST endpoint: final x=104 and text survived. PASS.

### Performance measurement
2,000 objects encoded to 239,134 bytes. In-memory Yjs hydrate + enumerate took approximately 100.2 ms during the standalone run, 234.1 ms during the first live suite, and 1,003.6 ms during the final concurrently running suite. These measure CRDT-only hydration and enumeration, not end-to-end browser load time, network, authentication or panning performance. Do not claim the full two-second browser target as verified.

### Warnings and limitations
- The ten-client test emitted Node MaxListenersExceededWarning because y-websocket providers register process exit listeners. Tests destroyed provider/document instances on completion; warning was not treated as an application pass/fail.
- Integrated-browser checks verified registration, workspace/board creation, all six canvas object types, two-tab editor collaboration, presence/cursors, undo/redo, offline edit/reconnect, and a comment mention notification. The optional standalone `tests/browser-smoke.mjs` was not run.
- Real Gemini jobs for summary, clustering, and diagram generation completed using synthetic board content and `gemini-3.5-flash-lite`. The key remains only in the local ignored `.env`; it is not included in this report or source.
- No public deployment attempted; this workspace has no Git repository and no GitHub/Railway production credentials were supplied.
- Offline browser edits were synchronized after reconnection and reloaded successfully. The live suite used 10 simulated WebSocket clients, not six independent browser sessions.
- Full production security, workspace admin/owner transfer, multi-instance Redis scaling, exports, journey template and bonus features remain unimplemented. Connectors are linked lines; frames visual containers. Comments/notifications poll rather than push and comment editing/resolution is not supported.
- AI application is client-side authorized editor transaction with a CRDT marker; same-user simultaneous application across multiple tabs is not transactionally serialized. Binary CRDT schema validation and rate limiting need hardening. See ARCHITECTURE.md for trade-offs.
