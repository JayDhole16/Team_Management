# Leaders Key Workforce System

Internal tool for Leaders Key: the owner assigns and tracks work for employees, with a local LLM (Ollama) and a desktop agent. Specs live in [docs/](docs/); start with [START_HERE.md](START_HERE.md).

## Quick start

Prerequisites: Node.js 22+, pnpm 10, Docker Desktop (running), Git.

```bash
pnpm install              # installs everything and generates the Prisma client
pnpm env:setup            # creates .env from .env.example with random secrets (never commit .env)
docker compose up -d db   # PostgreSQL 16 on localhost:5434
pnpm db:migrate           # applies database migrations
# Set your real OWNER_EMAIL and a strong OWNER_PASSWORD in .env first (seed never changes them later)
pnpm db:seed              # six job roles + the owner account; safe to run again
pnpm dev                  # API on http://localhost:4000, web on http://localhost:5173
```

Open http://localhost:5173 and log in with your OWNER_EMAIL / OWNER_PASSWORD. http://localhost:5173/status shows **Server: OK** and **Database: OK**.

## Using the web app (Phase 3)

- **Owner:** Overview, Employees (role/status filter, hours today and this month, employee page with settings, reset and re-scan codes, deactivate) and Invites. "Add new employee" asks for the device type and shows a one-time code with a 10-minute countdown. The code is never shown again.
- **New employee:** on the login page, "Register as employee": code, details, consent, face scan (a placeholder until Phase 9), done.
- **Employee:** logging in does not start anything. My Day has **Start day**, then Stop session (break) / Resume and **End day** (asks first, then shows "Today you worked …" and **Start work again**, which also asks first), plus hours today and this month. The owner's Live status shows "Day ended" until India midnight. My hours has the per-day list.
- **Projects and tasks (Phase 5):** Projects -> New project: describe it in your own words, "Generate tasks with AI" (or "Write it by hand"), edit, Save, then Assign each task. Tasks is the board (filters by employee, role, project) with "Direct task". Employees see My tasks (Start, Mark blocked, Complete, Reopen) and a Next task shortcut on My Day.
- **Progress updates (Phase 6):** employees open Updates, write what they did (optionally pick a task), press "Preview plain version", then Send. When the AI is offline, "Send without plain version" appears. The owner's Updates page (with the unread count in the menu) shows the AI's plain summary first, blockers highlighted, and the original under "Show original (technical)"; "Mark as read" or "Mark all as read".
- **Live status and alerts (Phase 7):** Live status shows every employee as Working, Idle, On break or Offline (a red "Agent not running" outline when a session is open without desktop-agent heartbeats), the session timer, hours today and last seen; it updates by itself (Socket.IO). Press "Enable alerts" in the top bar once per page load: browsers play sound only after a click. An idle or security alert then beeps and pops up with the employee's name and reason, and stays under Alerts until you press Acknowledge. An idle event that arrives late (the agent was offline) or outside a work session is listed quietly, without a beep. Acknowledged alerts are deleted after 6 months. Employees get a pop-up when a task is sent to them; the owner when someone registers.
- **Phone notifications (Phase 7):** Alerts -> "Enable notifications" sends idle and security alerts to the phone even with the page closed. Needs the VAPID keys (below) and https (the tunnel or the deployed site). On iPhone: Share -> "Add to Home Screen" first, open the app from the icon, then enable.
- **Phone:** below 768 px the menu becomes a bottom tab bar (Overview, Live, Alerts, Tasks, More; Updates, Employees, Projects and Invites are under More). To try it on a real phone, start the dev server with `LK_TUNNEL=1 pnpm dev` (Git Bash), run `cloudflared tunnel --url http://localhost:5173` and open the https address it prints. This is for testing only: the address changes every run, anyone with it can reach your dev server, so close the tunnel afterwards. Never set `TRUST_PROXY=true` for a quick tunnel.

## Desktop agent (Phase 8)

The agent (apps/agent, Electron) tracks the work session from the tray. With `pnpm dev` running, start it with `pnpm agent:dev` (Git Bash or PowerShell). It talks to the API at `http://localhost:4000`; "Open dashboard" opens `http://localhost:5173`.

- **First run:** the consent text, then sign in with an employee's email and password (registered on the website). Nothing starts until the employee presses **Start day**; then the first heartbeat goes out.
- **Tray:** the timer (macOS menu bar; Windows tooltip), Connected/Offline, Start day / Stop session (break) / Resume work / End day / Start work again (End day and Start work again ask first), Show window, Open dashboard, Sign out, Quit. Closing the window keeps the agent in the tray; Quit asks first because time tracking stops.
- **Heartbeats** every 30 s (`HEARTBEAT_INTERVAL_SEC`). State AWAY while "Are you there?" waits for an answer; IDLE when the screen is locked, or there was no keyboard or mouse input for the employee's idle interval and no background work (a render or export); else ACTIVE. Offline, they wait in `queue.json` in the agent's data folder and are sent when the server answers again (up to 12 h).
- **After a restart or waking from sleep** with no open session, the agent asks "Start your day?" / "Start work?"; hours start only when the employee presses Start. After End day it stays quiet until tomorrow.
- **Sign-in is remembered** with the OS keychain (macOS Keychain, Windows DPAPI): a device token, never the password. Owner deactivation, a password reset or Sign out ends it; the agent then shows "You were signed out".
- **A test build** for another computer (Git Bash or macOS Terminal): `AGENT_SERVER_URL=http://<this laptop's LAN IP>:4000 AGENT_ALLOW_HTTP=1 pnpm --filter agent package`, then run the app in `apps/agent/release/` (`win-unpacked/Leaders Key Agent.exe`, or `mac*/Leaders Key Agent.app` built on the Mac). It refuses to build without `AGENT_SERVER_URL`. A packaged build talks https only unless built with `AGENT_ALLOW_HTTP=1`, and even then plain http works only for localhost and private LAN addresses. Only a packaged build registers itself to open at login (remove it again under Windows Settings > Apps > Startup, or macOS System Settings > General > Login Items). The packaged app has its Electron fuses set: it cannot be run as plain Node or with a debugger attached.
- The agent's data folder: `%APPDATA%\Leaders Key Agent` (Windows) or `~/Library/Application Support/Leaders Key Agent` (macOS). Deleting it resets the agent (consent and sign-in again).

## Production and installers (Phase 11)

Installing on the client's server PC (Docker, Ollama, Cloudflare Tunnel, backups, updates) and building the agent installers: **docs/DEPLOYMENT.md**. The `deploy/` folder has the production compose file, `.env.production.example` and the install, update, backup and restore scripts. Production serves the web app, the API and the installers (`/downloads`) from one port.

## Face scan and idle checks (Phase 9)

The face library is `@vladmandic/human` (chosen in the spike, docs/FACE_SPIKE.md), shared by the website and the agent through `packages/face`. Its model files (about 9 MB) are copied from the package by `pnpm --filter web models` / `pnpm --filter agent models` (run by `dev` and `build`); they are not in git.

- **Registration, step 4:** a guided scan (straight, slightly left, slightly right; 5 good frames with checks for one face, size, light and sharpness). "I sometimes wear glasses at work" scans twice and stores both looks. The employee sees the ONE profile photo and confirms it (or retakes it). Only the numbers and that photo are sent; frames are dropped at once. `FACE_ENROLLMENT_REQUIRED=true` makes the scan required.
- **Duplicate face:** a face within `FACE_DUPLICATE_THRESHOLD` of an active employee's is refused with one plain message; the invite code is cancelled and the owner gets a security alert naming the matched employee.
- **Re-scan:** Employee page > Issue face re-scan code; the employee enters it on Profile > Face re-scan and scans again (the old face and photo are replaced). Needed after reactivation, a new look or a face-library update.
- **Profile photo:** encrypted in the database (`profile_photos`), shown only on the owner's Employee page (`GET /employees/:id/photo`), deleted on deactivation.
- **Idle checks on the agent:** while working, every idle interval (the owner's setting, 5-120 min, applied at the next sync) a small "Camera on" window appears for a few seconds. The check passes only if (keyboard/mouse input within the interval OR background work) AND a face is there AND it matches (`FACE_MATCH_THRESHOLD`). Background work = average CPU of `IDLE_CPU_PERCENT` (40) or more over 2 minutes, or ffmpeg, Adobe Media Encoder, aerender, DaVinci Resolve, Blender or HandBrake running. A locked screen fails as "no activity (screen locked)" without the camera.
- **On a failed check** the agent beeps and shows "Are you there?" on top of other windows; the owner gets the alert (beep, toast, push). Until the employee presses **I'm here**, heartbeats say AWAY and no new check runs (one alert per absence); the next check is one full interval after the answer. Offline, the event and the answer wait in `idle-events.json` and are sent later.
- **First run:** after sign-in the agent offers a **camera test**, so the OS camera prompt appears while the employee is there. On macOS the prompt comes once (System Settings > Privacy & Security > Camera to change it later); on Windows, Settings > Privacy & security > Camera > "Let desktop apps access your camera" must be on.
- **Development:** the tray has "Run presence check now (dev)". The agent's console logs each check's result and distance (`[agent] idle check { ok, reason, score }`), never the template; use it to tune `FACE_MATCH_THRESHOLD`.

After pulling a change that adds new keys to `.env.example`, run `pnpm env:setup --add-missing`. It appends only the missing keys, generates random secrets for them and never prints values.

**Phone notifications setup:** `pnpm env:setup --add-missing` generates `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT=mailto:<owner email>` in `.env` yourself and restart the server. Until all three are set, push is off and the Alerts page says so (the beep still works). Never share the private key; changing the keys means every phone has to enable notifications again.

## Restricted mode on company MacBooks (Phase 10)

Only for employees the owner set to **Company MacBook**, only on the Mac an admin prepared with `scripts/mac/restricted-setup.sh`, and only during a work session (nothing is blocked on a break, before Start day or after End day). Personal laptops and Windows computers are not restricted (a later phase may change this; see docs/BUILD_PLAN.md, Phase 10b). Read [docs/RESTRICTED_MODE.md](docs/RESTRICTED_MODE.md) before running any script on a Mac, and never set it up on your own daily account.

- **Owner:** Access rules (menu, or More on a phone) has the mode (Off / Learn / On), the allowed apps and websites, "Blocked apps and websites" with one-tap Allow, and company MacBook alerts. It starts On (blocking during work sessions); Learn lists without blocking.
- **Emergency:** Access rules > Off, or on the Mac as the admin `sudo /bin/bash scripts/mac-unblock.sh`.
- **Development** (ignored in a packaged agent): `LK_AGENT_DEV_PRETEND_MAC=1 LK_AGENT_MACHINE_FILE=<test machine.json> pnpm agent:dev` runs only the website filter on Windows, without touching system settings or closing apps; try it with `curl -x http://127.0.0.1:28100 https://example.com`.

## Tests

`pnpm test` needs the Docker database running (`docker compose up -d db`). Server tests use a separate database `<POSTGRES_DB>_test` on the same server, created and migrated automatically. Your dev data is never touched.

End-to-end tests (Playwright, desktop and 390 px phone): `pnpm test:e2e`. Run `pnpm --filter web exec playwright install chromium` once first. They start their own API on port 4100 and web server on port 5174 against a fresh `<POSTGRES_DB>_e2e` database (re-created every run), so a running `pnpm dev` is not disturbed. `e2e/agent.spec.ts` builds and starts the real Electron agent too (quit a running `pnpm agent:dev` first: one agent per user). Failure traces go to `apps/web/test-results/`; the HTML report is in `apps/web/playwright-report/`.

## Trying the API with curl

The web app covers all of this; curl is handy for debugging. In Git Bash, from the repo root:

```bash
API=http://localhost:4000/api/v1
# 1. Owner login (use your OWNER_EMAIL / OWNER_PASSWORD from .env)
OWNER=$(curl -s -X POST $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"YOUR_OWNER_PASSWORD"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken')
# 2. Invite code (shown once, valid 10 minutes)
curl -s -X POST $API/codes/invite -H "authorization: Bearer $OWNER" -H 'content-type: application/json' \
  -d '{"deviceMode":"PERSONAL","note":"test employee"}'
# 3. Claim it (any wrong, expired, revoked or used code gives the same error)
curl -s -X POST $API/register/claim -H 'content-type: application/json' -d '{"code":"XXXX-XXXX"}'
# 4. Pending invites, and revoke one
curl -s $API/codes -H "authorization: Bearer $OWNER"
curl -s -X DELETE $API/codes/<id> -H "authorization: Bearer $OWNER"
# 5. Job roles (for jobRoleId) and consent version
curl -s $API/job-roles -H "authorization: Bearer $OWNER"
curl -s $API/register/consent
# 6. Finish registration with the registrationToken from step 3
curl -s -X POST $API/register/complete -H 'content-type: application/json' -d '{
  "token":"<registrationToken>","name":"Test Employee","email":"test.employee@example.com",
  "password":"Mango-River-Lamp-73","jobRoleId":"<id>","phone":"+91 98765 43210",
  "emergencyContactName":"Someone","emergencyContactPhone":"+91 91234 56789",
  "consentAccepted":true,"consentVersion":"2026-12-v5"}'
```

### Sessions and hours (Phase 2)

```bash
# Employee login (access tokens last 15 minutes; log in again if you get 401)
EMP=$(curl -s -X POST $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"test.employee@example.com","password":"Mango-River-Lamp-73"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.accessToken')
# Start (calling it twice returns the same session), current, stop (break), start again (resume)
curl -s -X POST $API/sessions/start -H "authorization: Bearer $EMP"
curl -s $API/sessions/current -H "authorization: Bearer $EMP"
curl -s -X POST $API/sessions/stop -H "authorization: Bearer $EMP"
# Agent heartbeat (the desktop agent sends these every 30 s with its device token)
curl -s -X POST $API/agent/heartbeat -H "authorization: Bearer $EMP" -H 'content-type: application/json' \
  -d "{\"heartbeats\":[{\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"state\":\"ACTIVE\"}]}"
# Hours: today + month for yourself; the owner must add ?userId=<employee id>
curl -s $API/reports/hours/today -H "authorization: Bearer $EMP"
curl -s "$API/reports/hours?month=2026-10" -H "authorization: Bearer $EMP"
curl -s "$API/reports/hours?userId=<employee id>&month=2026-10" -H "authorization: Bearer $OWNER"
```

Once a session has had a heartbeat, it closes itself 3 minutes (`SESSION_AUTOCLOSE_AFTER_SEC`) after the last one. A session with no heartbeat at all closes after 12 hours (`SESSION_NO_HEARTBEAT_MAX_HOURS`), and the report flags that day.

### AI assistant (Phase 4)

Needs Ollama running with `OLLAMA_MODEL` pulled (see "Local LLM" below). With Ollama stopped, every call returns a clean 503 (`LLM_UNAVAILABLE`), and tasks can still be written by hand.

```bash
curl -s $API/ai/health -H "authorization: Bearer $OWNER"
curl -s -X POST $API/ai/breakdown -H "authorization: Bearer $OWNER" -H 'content-type: application/json'   -d '{"brief":"Instagram ke liye 10 reels banane hain, saath me 3 logo options bhi chahiye."}'
curl -s -X POST $API/ai/translate-task -H "authorization: Bearer $OWNER" -H 'content-type: application/json'   -d '{"text":"Login page pe forgot password kaam nahi kar raha, theek kar do.","jobRoleId":"<job role id>"}'
# Owner only since Phase 6 (employees use POST /updates/preview, below)
curl -s -X POST $API/ai/translate-update -H "authorization: Bearer $OWNER" -H 'content-type: application/json'   -d '{"text":"Dockerized the API. Blocked on the SSL certificate from the client DNS."}'
```

### Projects and tasks (Phase 5)

Works with Ollama stopped: the owner sends the reviewed (or hand-written) text, the server never calls the AI here.

```bash
# Owner: add a missing job role (there is no screen for it yet)
curl -s -X POST $API/job-roles -H "authorization: Bearer $OWNER" -H 'content-type: application/json' -d '{"key":"video_editor","label":"Video Editor"}'
# Owner: save a project with unsent tasks (jobRoleId from GET $API/job-roles, or null)
curl -s -X POST $API/projects -H "authorization: Bearer $OWNER" -H 'content-type: application/json'   -d '{"title":"Footer fixes","summaryTechnical":"Small fixes in the footer.","tasks":[{"title":"Fix footer links","descriptionTechnical":"Three links go to 404.","jobRoleId":null,"priority":"MEDIUM","source":"MANUAL"}]}'
curl -s -X POST $API/tasks/<task id>/assign -H "authorization: Bearer $OWNER" -H 'content-type: application/json' -d '{"assigneeId":"<employee id>"}'
curl -s "$API/tasks?status=PENDING" -H "authorization: Bearer $OWNER"   # board; also assigneeId, jobRoleId, projectId
# Employee: own tasks, then Start / Mark blocked (reason required) / Complete
curl -s $API/tasks/mine -H "authorization: Bearer $EMP"
curl -s -X POST $API/tasks/<task id>/status -H "authorization: Bearer $EMP" -H 'content-type: application/json' -d '{"status":"BLOCKED","reason":"Waiting for the logo files"}'
```

### Progress updates (Phase 6)

The employee previews the plain version, then sends exactly that preview (the `preview` object from the answer, unchanged). If the text changes or the preview is older than an hour, sending gives 400 `PREVIEW_MISMATCH`: preview again. With Ollama stopped, leave `preview` out: the owner then sees the technical text with a note.

```bash
# Employee: preview (needs Ollama), then send with the preview, or without one
curl -s -X POST $API/updates/preview -H "authorization: Bearer $EMP" -H 'content-type: application/json' -d '{"textTechnical":"Fixed the JWT refresh race. Waiting for the staging DB password."}'
curl -s -X POST $API/updates -H "authorization: Bearer $EMP" -H 'content-type: application/json' -d '{"textTechnical":"Fixed the JWT refresh race. Waiting for the staging DB password.","taskId":null,"preview":{"plain":"<plain>","blockers":["<blocker>"],"previewToken":"<previewToken>"}}'
curl -s -X POST $API/updates -H "authorization: Bearer $EMP" -H 'content-type: application/json' -d '{"textTechnical":"Refactored the cart reducer."}'
curl -s $API/updates/mine -H "authorization: Bearer $EMP"
# Owner: inbox (also employeeId, unread=true, limit, cursor=<nextCursor>), unread count, mark read
curl -s "$API/updates?unread=true" -H "authorization: Bearer $OWNER"
curl -s $API/updates/unread-count -H "authorization: Bearer $OWNER"
curl -s -X PATCH $API/updates/<update id>/read -H "authorization: Bearer $OWNER"
curl -s -X POST $API/updates/read-all -H "authorization: Bearer $OWNER" -H 'content-type: application/json' -d '{"upTo":"<createdAt of the newest update you saw>"}'
```

### Live status, alerts and the agent simulator (Phase 7)

For quick tests without the desktop agent, `pnpm sim:agent` plays it for one employee: logs in, starts the session, sends heartbeats, reports an idle event and stops. It talks to a local API only and never prints the token. Open Live status as the owner, press "Enable alerts", then in Git Bash:

```bash
SIM_PASSWORD='<employee password>' pnpm sim:agent -- --email <employee email> --idle-after 20 --reason NO_FACE --stop-after 60
# --interval <sec> (15)  --away-after <sec>  --logout (ends the session at once)  --help
```

You should hear a beep and see "<name>: nobody at the camera"; the card turns Idle (amber). After `--stop-after` the heartbeats stop: "Agent not running" appears after about 90 s and the card turns Offline about 3 minutes after the last heartbeat (the session auto-closes). Reasons: `NO_ACTIVITY`, `NO_FACE`, `FACE_MISMATCH`, `CAMERA_UNAVAILABLE`.

```bash
# The same by hand: employee idle event (at most 20 per 15 min), owner alerts
curl -s -X POST $API/agent/idle-event -H "authorization: Bearer $EMP" -H 'content-type: application/json' -d "{\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"reason\":\"NO_FACE\"}"
curl -s $API/live -H "authorization: Bearer $OWNER"
curl -s "$API/alerts?status=open" -H "authorization: Bearer $OWNER"   # also employeeId, kind=IDLE|SECURITY, limit, cursor
curl -s $API/alerts/open-count -H "authorization: Bearer $OWNER"
curl -s -X PATCH $API/alerts/<alert id>/ack -H "authorization: Bearer $OWNER"
curl -s -X POST $API/alerts/ack-all -H "authorization: Bearer $OWNER" -H 'content-type: application/json' -d '{"upTo":"<at of the newest alert you saw>"}'
```

## Local LLM (Ollama)

1. Install Ollama from ollama.com, then pull the model set in `OLLAMA_MODEL` (default `qwen3.5:4b`): `ollama pull qwen3.5:4b`.
2. After a request, run `ollama ps`: PROCESSOR must say `100% GPU`. If it does not, close GPU-heavy apps or use a smaller model (`qwen3.5:2b`, `llama3.2:3b`).
3. Run the eval on the samples in docs/llm-eval-samples.md and read the report it writes to `llm-eval-results/`:
   `pnpm llm:eval -- --model qwen3.5:4b --runs 2` (other flags: `--only B1,U2`, `--out <file.md>`, `--language hinglish`).
4. Settings in `.env`: `OLLAMA_MODEL`, `OLLAMA_NUM_CTX` (4096), `OLLAMA_TIMEOUT_MS` (120000), `PLAIN_LANGUAGE` (`english`, or `hinglish`). Changing the model needs no code change; restart the server.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Server (auto-restarts on change) and web app together |
| `pnpm agent:dev` | Desktop agent (Electron) against the local API; needs `pnpm dev` running |
| `pnpm --filter agent package` | Unpacked agent test build in `apps/agent/release/` (needs `AGENT_SERVER_URL`) |
| `pnpm --filter agent dist:win` / `dist:mac` | Agent installers (.exe / .dmg + .zip) for the public https `AGENT_SERVER_URL` (Mac ones on a Mac) |
| `pnpm installers:collect` | Copies the built installers to `deploy/downloads` and writes `downloads.json` |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Checks. Run all three before calling a task done |
| `pnpm test:e2e` | Playwright end-to-end tests (needs the Docker db and the Chromium download) |
| `pnpm --filter server test` | Tests for one package |
| `pnpm db:migrate` / `pnpm db:seed` | Prisma migrations / seed data |
| `pnpm llm:eval -- --model <name>` | Runs the LLM eval samples against local Ollama and writes a report |
| `pnpm sim:agent -- --email <e>` | Dev only: pretends to be an employee's desktop agent (heartbeats, idle event) |
| `pnpm format` | Format all files with Prettier |

## Layout

```
apps/server     Fastify + Prisma API (routes -> services -> repositories)
apps/web        React + Vite + Tailwind (owner and employee dashboards)
apps/agent      Electron desktop agent (main, preload, renderer, sync, os, idle)
packages/shared Zod schemas and types shared by all apps
packages/face   Face scan for the website and the agent (browser code)
scripts/        Ops scripts (env setup, backup.sh, installers:collect, LLM eval, unblock)
deploy/         Production: compose file, settings template, install/update/backup scripts
Dockerfile      Production server image (API + built web app)
```

## Ports

| Port | Service |
|---|---|
| 4000 | API server (`GET /api/v1/health`) |
| 5173 | Web app (Vite dev server; proxies `/api` and `/socket.io` to 4000) |
| 5180 | Agent window dev server (`pnpm agent:dev` only) |
| 4100 / 4101 / 5174 | API / fake Ollama / web started by `pnpm test:e2e` only |
| 8080 | Production dry run (`deploy/`, 127.0.0.1 only) |
| 5434 | PostgreSQL in Docker (bound to 127.0.0.1 only). Change `DB_PORT` and the port in `DATABASE_URL` in `.env` if it is taken |

## Troubleshooting

- **Database: Down** on the status page: start Docker Desktop, then `docker compose up -d db`.
- **`ports are not available` / `port is already allocated`** when starting the db: another PostgreSQL uses that port. Pick a free one for `DB_PORT` in `.env` and use the same port in `DATABASE_URL`.
- **Port 4000 or 5173 already in use** after a crash: an old dev process is still running. Close the old terminal, or on Windows find it with `netstat -ano | findstr :4000` and stop it with `taskkill /PID <pid> /F`.
- **`Invalid environment configuration`** when the server starts: `.env` is missing or a value is wrong. The message names the variable. After an update, run `pnpm env:setup --add-missing`.
- **`Cannot reach PostgreSQL for tests`**: start the database with `docker compose up -d db`.
- **`Too many attempts`** (429) on claim or login: 5 wrong codes or 10 wrong logins from one address in 15 minutes. Wait 15 minutes, or restart the server in development (the counter is in memory).
