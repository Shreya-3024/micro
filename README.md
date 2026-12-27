# Mirro — Think together
A collaborative whiteboard for brainstorming, retrospectives and system diagrams. React + TypeScript, Express, Yjs CRDT, WebSockets, PostgreSQL and a separate Gemini worker.

This is an original implementation of the supplied hiring challenge, not a copy of an existing product. Local Gemini calls for all three facilitator tools have been verified; public deployment and final external/browser-scale evaluation remain. Read TEST_REPORT.md for evidence and known gaps.

## Quick start in VS Code (Windows)
1. Extract the ZIP and open the **mirro** folder (the folder containing package.json).
2. Install Node.js 22 LTS, Git, and Docker Desktop (or use your own PostgreSQL database).
3. Open a VS Code terminal, run:
   ```powershell
   npm ci
   Copy-Item .env.example .env
   docker compose up -d postgres
   ```
   macOS/Linux: use `cp .env.example .env` instead.
4. Edit .env. The local Docker database URL is prefilled. Generate a secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and replace JWT_SECRET. Get your own Gemini key from https://aistudio.google.com/apikey and set GEMINI_API_KEY. The AI worker makes real API calls; no key means AI jobs fail clearly. Configure GEMINI_MODEL to a model available in your account.
5. Run `npm run dev`. This starts the API on :3001, Vite on :5173 and the async worker. Database tables are created automatically on startup. Open http://localhost:5173.
6. Register, create a board and add several sticky notes; double-click text to edit. Open a second incognito window, register another user, generate an editor invite from Share and open it in that window. Check live synchronization.
7. Run `npm run build` and `npm test`. For a production-like local run use `npm start` (API serves dist on :3001) and `npm run worker` in a separate terminal. For a single-service demo deployment, `npm run start:all` runs the API and worker together.

Docker is optional: use an existing PostgreSQL instance and set DATABASE_URL. Docker Compose starts only PostgreSQL. Do not use the example local database password in production.

## Canvas guide
- Select (V), hand/pan (H), sticky (N), rectangle (R), ellipse (O), text (T), connector (C), frame (F).
- Click empty canvas with an object tool to create an object. Double-click to edit. Shift-click to multi-select; drag to move; drag bottom-right handle to resize.
- Select connector then click source and destination objects. Use mouse wheel to pan, Ctrl/wheel or zoom buttons to zoom. Fit button shows all objects.
- Ctrl+Z / Ctrl+Shift+Z undo and redo your own canvas transactions. Delete removes selected objects.
- Select two sticky notes for AI clustering, enter diagram prompt for diagrams, or summarize board. AI jobs are queued; active jobs auto-apply when completed. Previously completed jobs can be applied from activity.
- Version history saves named checkpoints; owners can restore. Comments panel uses selected object; use mention dropdown to notify a board member.

## Feature status
| Requirement | Implementation | Caveat |
|---|---|---|
| M1 Auth/workspaces/board roles/share links | Implemented | Server-side role checks on REST and inbound WebSocket; no password reset, workspace admin or owner transfer |
| M2 Infinite pan/zoom, all 6 object types, select/move/resize, undo/redo | Implemented | Connector endpoints are shape-linked; connectors aren't independently resizable; frames are visual containers, not nested groups |
| M3 CRDT presence/reconnect/offline | Implemented | Actual offline IndexedDB browser behavior and 6-browser concurrency require live verification; single API instance |
| M4 PostgreSQL updates/snapshots/compaction/versions | Implemented | Named versions manual; full browser load under two seconds not proven |
| M5 Comments/threads/mentions/notifications | Implemented | Polls every 2.4 seconds; one mention per UI comment; no edit/delete/resolve |
| M6 Async cluster/diagram/summary | Implemented | Real Gemini calls for all three tools verified locally; job status stages, not percentage; client applies validated worker result |
| G1 Export/templates | Partial | Retrospective template available; export and journey template not implemented |
| G2 Large-board smoothness | Partial | Viewport culling and batched render, no measured browser panning benchmark |
| Bonus | Not implemented | Prioritized core |

## Tester endpoints
Set ENABLE_EVAL_ENDPOINTS=true **on the API service only** for testing (disabled by default). Routes use Bearer JWTs. The isolated evaluation session creates four users and a board, with response exactly:
```json
{"board_id":"...","owner_token":"...","editor_token":"...","commenter_token":"...","viewer_token":"..."}
```
- POST /api/eval/session
- GET /api/boards/{board_id}/objects → {"objects":[...]}
- POST /api/boards/{board_id}/objects (owner/editor) → {"id":"..."}
- PATCH /api/boards/{board_id}/objects/{id} (owner/editor)
Example create body:
```json
{"type":"sticky","x":100,"y":50,"w":180,"h":140,"text":"Idea"}
```
Types: sticky, rect, ellipse, text, connector, frame. GET authorized for all four roles.
PowerShell test:
```powershell
$base = "http://localhost:3001"
$s = Invoke-RestMethod "$base/api/eval/session" -Method Post
$h = @{Authorization="Bearer $($s.owner_token)"}
$b = @{type="sticky";x=100;y=50;w=180;h=140;text="Test"} | ConvertTo-Json
Invoke-RestMethod "$base/api/boards/$($s.board_id)/objects" -Method Post -Headers $h -ContentType "application/json" -Body $b
Invoke-RestMethod "$base/api/boards/$($s.board_id)/objects" -Headers $h
```
Open browser board via `<LIVE_URL>/boards/<board_id>#token=<owner_token>` or editor/commenter/viewer token. The fragment is cleared after storing a per-tab session token. Do not share tokens or log them. Test logins can be generated this way, or register user accounts in the UI.

## Testing
`npm test` runs unit tests plus a skipped live integration suite by default. With an API running on a **disposable test database** and evaluation enabled:
```powershell
$env:MIRRO_TEST_URL="http://localhost:3001"
npm test
```
The live test creates test data; do not run on the production board. Node WebSocket clients are not equivalent to real browsers. If DATABASE_URL is also set to the same disposable DB, the suite includes a mock-provider AI job queue test (stop the real worker first).

Optional browser smoke: install `npm install --no-save --package-lock=false playwright-core`. Set MIRRO_TEST_URL to the running API, CHROMIUM_PATH to an installed Chrome/Chromium binary, and run `node tests/browser-smoke.mjs`. See TEST_REPORT.md.

## Free demo deployment — Render + Neon
This option uses one Render web service for the API, WebSockets, built frontend and AI worker, with Neon for PostgreSQL. Free services can sleep while idle; this is suitable for a portfolio/demo, not an always-on production service. Render free Postgres expires after 30 days, so use the Neon free database instead.

1. Push this repository to GitHub and confirm `.env` is ignored and absent from the repository. Never commit API keys or JWT secrets.
2. Create a free PostgreSQL project at [Neon](https://neon.com/). Copy its pooled connection string from the Neon dashboard; keep it private.
3. In [Render](https://render.com/), create a **Web Service** from the GitHub repository and select the **Free** instance. Use the repository Dockerfile to build; set the service's start command to `npm run start:all`. The API serves the built frontend and WebSockets on Render's assigned `PORT`; the same service runs the queued-job worker.
4. Add these Render environment variables: `DATABASE_URL` (Neon connection string), `JWT_SECRET` (generate a new random secret), `ENABLE_EVAL_ENDPOINTS=true` (for evaluator access), `GEMINI_API_KEY` (your private key), and `GEMINI_MODEL=gemini-3.5-flash-lite`. Do not configure an additional worker service on the free plan.
5. Deploy and open the Render service's public URL. Verify `/api/health`, register an account, create a board, then test sharing, WebSockets and all three AI tools. A sleeping free service may take about a minute to wake after inactivity.
6. Monitor Render and Neon free-tier quotas. Free services can restart or sleep, and Neon free compute scales to zero. Do not use this setup for data that needs production-grade uptime or backups.

## Railway deployment (paid/eligible plan)
For always-on services, the existing Railway topology serves the built frontend/API from one service and runs the AI worker in a second service. Add PostgreSQL, set `DATABASE_URL`, `JWT_SECRET`, `ENABLE_EVAL_ENDPOINTS=true` on the API service, and `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL` on the worker service. Use `railway.json` for the API and `railway-worker.json` for the worker. Keep the API at one replica.

Architecture: [ARCHITECTURE.md](ARCHITECTURE.md). AI use: [AI_USAGE.md](AI_USAGE.md). Test evidence: [TEST_REPORT.md](TEST_REPORT.md).

Interview preparation: [WALKTHROUGH.md](WALKTHROUGH.md).
