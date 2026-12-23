# Progress Log

Update this at the end of every phase (the `/phase` command does it).

| Phase | Title | Status | Date | Notes |
|---|---|---|---|---|
| 0 | Bootstrap monorepo | done | 2026-10-18 | pnpm monorepo, Postgres 16 in Docker, Prisma empty migration, /api/v1/health + status page. See "Phase 0" below. |
| 1 | Auth, invite codes, registration API | done | 2026-10-18 | Login/refresh/RBAC, access codes, atomic registration, employee admin, recovery codes. See "Phase 1" below. |
| 2 | Work sessions and hours | done | 2026-10-18 | Sessions (idempotent start, DB-enforced one open per user), heartbeats with offline replay, auto-close job, IST hours service, hours reports. See "Phase 2" below. |
| 3 | Web shell, invite UI, registration wizard, timer | done | 2026-10-19 | Login, role-guarded owner/employee layouts, invite code UI, 5-step registration wizard, forgot password, employee timer; Playwright on desktop and 390 px. See "Phase 3" below. |
| 4 | LLM service | done | 2026-10-19 | Ollama client, P1/P2/P3 pipelines with one retry, /ai endpoints (503 when Ollama is down), eval script; qwen3.5:4b passes 24/24 at 100% GPU. See "Phase 4" below. |
| 5 | Projects and tasks | done | 2026-10-20 | Projects (AI breakdown or by hand), assign/reassign, direct tasks, owner board, employee My tasks; Playwright on desktop and phone with a fake Ollama. See "Phase 5" below. |
| 6 | Progress updates | done | 2026-10-20 | Employee Updates page (write, AI preview, send; send without plain text when the AI is offline), owner Updates inbox with unread badge, signed previews. See "Phase 6" below. |
| 7 | Realtime status and alerts | done | 2026-10-20 | Socket.IO (token auth, owner/user rooms), live status board, beep + toasts, alerts list with acknowledge, PWA + Web Push, agent simulator. See "Phase 7" below. |
| 8 | Desktop agent core | done | 2026-10-20 | Electron agent (consent, sign-in, tray timer, Stop/Start, 30 s heartbeats with a disk queue, config sync, OS layer), device tokens, sign-in version, owner Device info; Playwright drives the real agent. See "Phase 8" below. |
| 9 | Face scan, idle detection and verification | done | 2026-10-23 | Human face library (spike), guided face scan with photo confirm and glasses option, duplicate check, re-scan, encrypted photo; agent idle checks with camera window, "Are you there?", offline event queue. See "Phase 9" below. |
| 10 | Restricted mode | done (Mac checks pending) | 2026-12-08 | Access rules page (Off / Learn / On, apps, websites, blocked attempts), agent website filter and app guard on company MacBooks, admin setup and emergency unblock scripts, tamper and device-mismatch alerts, consent v3. Built and tested on Windows; the real Mac checks are manual. Follow-up the same day: blocking only during work sessions, mode On from the start, Google search / PowerPoint / WhatsApp on the default list, consent v4, rule 5 changed for a later personal-laptop phase (10b). See "Phase 10" below and docs/RESTRICTED_MODE.md. |
| 10b | Restricted mode on own laptops | done (test-account checks pending) | 2026-12-09 | "Own laptops: Off / Log only / On" switch (starts On since 2026-12-09; the stricter of it and the main mode; Off until the employee accepts consent v5), shared lists plus Allowed Windows apps (program file and publisher), Windows WinINET proxy through a PowerShell helper with a crash guard and RunOnce, personal-Mac networksetup with a watcher, AGENT_CLOSED and PROXY_NOT_SET alerts, `scripts/win-unblock.ps1`, `mac-unblock.sh --own`, consent v5. Built and checked read-only on this laptop; blocking on a Windows test account and a spare Mac user is manual. See "Phase 10b" below and docs/RESTRICTED_MODE.md section 9. |
| 13 | Departments, sub-admins, remove employee | done | 2026-12-10 | Departments page (add, rename, archive, move and add job roles), sub-admin access per department (Team live, alerts, hours; scoped on the server, 404 outside, 403 without access), Remove employee and Removed employees with Bring back. See "Phase 13" below. |
| 14 | Projects and tasks for sub-admins, Completion tab | done | 2026-12-10 | The owner gives a project to a sub-admin (`projects.manager_id`); sub-admins get Team projects and Team tasks (AI breakdown, direct tasks, send and reassign only to their departments' employees and themselves, checked on the server); new Completion page for the owner (everything), sub-admins (their scope) and employees (their own tasks) with month, department, employee, project and status filters. See "Phase 14" below. |
| 15 | Work types: field workers and freelancers | done | 2026-12-10 | The owner sets each employee's work type: Office (as before), Field (website on the phone, hours from Start day without the agent, no idle checks or blocking, location only at Start day, "Check in here" and End day; owner-only Field visits page with straight-line km per day) or Freelancer (desktop agent, never restricted, "Working on" gives hours per task, owner-only task prices). Consent v6. See "Phase 15" below. |
| 16 | Breaks, holidays, paid leave, working-hours alerts | done | 2026-12-10 (follow-up 2026-12-11) | Follow-up: quit, sign-out and a silent agent count as breaks; a holiday removes paid leave on its day; End day pauses the 9-hour clock. Office and Field workers pick Lunch (30 min, once) or Tea (15 min, twice) within 1 hour a day (web and agent); when none fits, "Your breaks for today are over": End day or ask the owner for an extra break (minutes typed; owner approves or rejects). Reminder when the break time is up, BREAK_OVERRUN 5 min later, "8 hours done", DAY_SHORT, DAY_OVER_9H (WORKDAY alerts with beep, toast, push). Owner Holidays page and Paid leave per employee; no rules on Sundays, holidays, paid leave or for freelancers. See "Phase 16" below. |
| 17 | Salary slips and freelancer statements | done | 2026-12-11 | Owner sets each Office or Field worker's monthly salary, and each field worker's own rate per km with it. Slips are made as drafts on the 10th (owner only) and published to employees on the 12th, then locked. Pay = salary for Mon-Sat working days minus holidays, paid leave in full, the other days by the share of 8 h a day worked (capped), plus km x rate for field workers. Freelancers get a statement of tasks completed in the month. Bonus and deduction lines, unlock to correct, PDF download (pdf-lib). Owner Salary page and slip page, a Salary card on the Employee page, employee My salary. See "Phase 17" below. |
| 11 | Packaging and deployment | done (on-site and device checks pending) | 2026-12-11 | Production Docker image (API + web app on one port) and `deploy/` (compose with PostgreSQL and a cloudflared container, `.env.production.example`, install/update/backup/restore scripts for Windows, `.sh` for Linux), docs/DEPLOYMENT.md with the server-PC checklist, public `/downloads` page with one-line install scripts (Mac ad-hoc signing, Windows per-user), agent installers 1.0.0 (`dist:win`, `dist:mac`, `installers:collect`), real client IP behind the tunnel (`CLIENT_IP_HEADER`). Dry run on this laptop passed. See "Phase 11" below. |
| 18 | Chat | done | 2026-12-16 | One-to-one chats and one group per project, in the website (owner and employees). Who may write to whom is checked on the server: the owner with anyone, same department, a shared project, a sub-admin and their departments' employees; when that stops holding, the old chat is read-only. Text only (2,000 characters), unread badges, live refresh (ids only on the socket), push "From X" without the text, rate limit. The owner reads every chat (All chats, read-only). Consent v8. See "Phase 18" below. |
| 19 | Clients | done | 2026-12-16 | Client accounts: the owner adds a client with the same 10-minute code (Add new employee asks Employee or Client, or Clients > Add new client); the client registers with name, company, email, password and the client terms (no face scan, never tracked). A client sends project requests, sees their status and, once accepted, the project's progress; chats only with the owner; never sees employees. The owner's Clients page: requests (Accept makes a project, Decline with an optional reason) and clients (Message, reset code, Remove / Bring back). See "Phase 19" below. |
| 12 | Hardening and handover | todo | | |

## Phase 0 — Bootstrap monorepo (done 2026-10-18)
**Built**
- pnpm workspace: `apps/server`, `apps/web`, `apps/agent` (placeholder), `packages/shared` (`@lk/shared`, consumed as TS source, no build step).
- TypeScript strict (`tsconfig.base.json`, plus `noUncheckedIndexedAccess`), ESLint 10 flat config (typescript-eslint strict, react-hooks for web), Prettier, Vitest in every package.
- `docker-compose.yml`: PostgreSQL 16 only, bound to 127.0.0.1, healthcheck, credentials from `.env`.
- Prisma 7.10 in `apps/server`: no models yet, `prisma.config.ts` loads the root `.env`, empty migration `0_init`, no-op seed.
- Server: `config/env.ts` (Zod-validated env, errors name the variable but never its value), `repositories/` (Prisma + `PrismaPg` adapter, `pingDb`), `services/health.service.ts` (3 s timeout), `routes/health.ts`. `GET /api/v1/health` returns 200 `{data:{status:'ok',db:'ok',time}}`, or 503 `{data:{status:'degraded',db:'down',time}}` when the DB is down. 404/500 come back as `{error:{code,message}}`; a 500 never leaks internals. Logger redacts authorization/cookie headers.
- Web: Vite 8 + React 19 + Tailwind 4 + TanStack Query. `api/client.ts` validates the envelope with Zod. The status page (mobile-first, 44 px targets) refetches every 10 s and gives plain-English hints.
- `scripts/setup-env.mjs` (`pnpm env:setup`): creates `.env` from `.env.example` with random secrets and keeps `DATABASE_URL` in sync. Never prints values.
- README with quick start, ports and troubleshooting.
- Tests (21): shared schemas (4), server env/service/route+error envelope (11), web API client (5), agent placeholder (1).

**Deviations from the plan**
- Versions: Prisma pinned to 7.10.1 (npm `latest` is an 8.0 RC). TypeScript 6.0.3, not 7.0 (typescript-eslint supports <6.1).
- Dev server uses `node --watch --import tsx`, not `tsx watch`. `tsx watch` hangs on Windows when pnpm `--parallel` pipes its output (reproduced 3 times); the Node built-in watcher works. `tsx` is the one tool outside ARCHITECTURE.md (dev-time TS runner).
- No server `build` script yet: `start` runs via tsx. A production build/bundle is part of Phase 11 packaging.
- DB host port is `DB_PORT=5434`, not 5432. On the dev laptop, 5432 is taken by a native PostgreSQL 18 service and 5433 by another project's container. `.env.example` gained `HOST`, `LOG_LEVEL`, `POSTGRES_USER/PASSWORD/DB` and `DB_PORT`.
- `.claude/settings.json`: replaced deny `Read(./.env.*)` with specific files (`.env`, `.env.local`, `.env.development`, `.env.production`, `.env.test`, `**/.env`), so `.env.example` is readable. Deny rules beat allow rules, so an allow entry would not have worked.
- Cosmetic: every pnpm command here prints `No projects matched the filters "C:\New folder (2)\..."`. Commands still work. It seems to be a pnpm quirk with the `(2)` in the folder path; it goes away in a path without parentheses (see the fresh-clone check).

## Phase 1 — Auth, invite codes, registration API (done 2026-10-18)
**Built**
- Prisma models (migration `20261018131815_auth_registration`): users, job_roles, devices (table only), access_codes, refresh_tokens, consent_records, audit_log.
- Auth: argon2id (OWASP params), 15-min HS256 access token (`jose`), 30-day rotating refresh token in an httpOnly, SameSite=Strict cookie scoped to `/api/v1/auth`, stored only as an HMAC. Reusing a revoked refresh token ends all of that user's sessions. Login: same error for unknown email and wrong password (with timing equalised); 10 failures per IP in 15 min gives 429.
- RBAC (`plugins/auth.ts`): every route must declare `config.auth` (startup fails otherwise). The user is re-read on every request, so deactivation and role changes apply immediately.
- Access codes: 8 chars from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, rejection-sampled `crypto.randomBytes`, stored as HMAC-SHA256 (`CODE_HASH_SECRET`), shown once as `XXXX-XXXX`. INVITE (device mode required, optional preset role and note), PASSWORD_RESET and FACE_RESCAN (tied to one active employee). List (open codes plus the last 24 h, status computed from time), revoke, and an expiry job every 60 s.
- Claim: an atomic ACTIVE→CLAIMED update (two tabs: exactly one wins), registration token valid for `REGISTRATION_WINDOW_MIN` (30). One generic `INVALID_CODE` response for every failure. 5 failures per IP in 15 min gives 429; a global cap (`CLAIM_GLOBAL_FAILURE_CAP`, 50) pauses claims for everyone. Hitting either limit writes one aggregated audit row and emits `security:alert`.
- `POST /register/complete`: strict Zod (rejects `deviceMode` and any unknown field), one transaction (CLAIMED→USED guard, user, encrypted face template if sent, consent, audit), device mode always taken from the code, idempotent retry, 409 EMAIL_TAKEN. It emits `employee:registered` with the new employee's details.
- Employees (owner): list (role/status filter), get, PATCH (job role, device mode, idle interval 5-120, joining date; changes audited before→after), deactivate (blocks login, revokes refresh tokens and open codes, deletes the face template), reactivate. Job roles: GET (signed in), POST (owner).
- Recovery: `POST /auth/password-reset/complete` (email + code + new password; revokes all sessions), `POST /me/face-template` (FACE_RESCAN code). Both use the same generic error and limiter as claim.
- Shared: schemas for auth, codes, register, employees, password policy (10-128 chars, common-password list, must not contain the email name), and the consent text and version (draft).
- Seed: six job roles (upsert) plus the owner from `.env`. Never overwrites an existing owner's password, never creates a second owner, refuses placeholder or weak passwords without echoing them.
- `pnpm env:setup --add-missing` appends new `.env.example` keys to an existing `.env` (secrets generated, values never printed).
- Tests: 123 server (15 files: lib units, RBAC on every owner route, code lifecycle, rate limits, atomic/idempotent/racing registration, auth, employees, recovery, seed, no secrets in logs/responses), 22 shared, plus the existing web/agent tests.
- Security review (security-reviewer agent) found no Critical or High issues. Fixed: per-account login lock (10 failures per email in 15 min, audit + alert); separate limiters for invite claims and recovery codes (the global cap applies to claims only); invalid JSON or a wrong content type on claim now gets the generic error and counts as a failure; refresh-token reuse is audited and alerted; the refresh cookie is Secure in production or whenever the request is HTTPS; Prisma errors are logged by name/code only; face templates use the user id as AES-GCM associated data; the unknown-email path of password reset does equal work.

**Deviations from the plan**
- Migration folder is the Prisma default `20261018131815_auth_registration`, not `1_auth_registration`.
- New, not in ARCHITECTURE §4: `refresh_tokens` table; `access_codes.registered_user_id` (idempotent complete); user columns `emergency_contact_name`, `emergency_contact_phone`, `joining_date`, `updated_at` (PRD Q15). `phone` and the emergency contact are nullable in the DB (the owner has none) but required by the register API.
- Events go to an in-process bus (`lib/events.ts`), only logged for now. Socket.IO delivery to the owner (toast, security alert) comes in Phase 3/7.
- Deactivation cannot close work sessions yet (they arrive in Phase 2); Phase 2 must add that to `deactivateEmployee`.
- Duplicate-face check is a marked placeholder in `registration.service.ts` and `face-template.service.ts` (Phase 9).
- Helmet/CORS not added (web uses the Vite proxy, same origin); revisit in Phase 12.
- Rate-limit counters are in memory (single server process); they reset on restart. The per-account login lock means someone could keep the owner locked out by guessing wrong (alerted). Acceptable for now; revisit in Phase 12 if it happens.
- Open from the security review (later phases): access tokens stay valid up to 15 min after logout or password reset (add `sessions_valid_after` with the agent device tokens in Phase 8); `TRUST_PROXY` should become a hop count / proxy IP list and the server should bind to 127.0.0.1 behind the tunnel (Phase 11).
- `pnpm test` now needs the Docker DB running (decided 2026-10-18).
- New dependencies: `argon2`, `jose`, `@fastify/cookie` (server).

## Phase 2 — Work sessions and hours (done 2026-10-18)
**Built**
- Migration `20261018141724_work_sessions_heartbeats`: `work_sessions` (with `last_heartbeat_at`), `heartbeats` (with `received_at`), `work_session_gaps`. One open session per user is enforced by a partial unique index (`work_sessions_one_open_per_user ... WHERE ended_at IS NULL`, Prisma `partialIndexes` preview feature; `prisma migrate diff` shows no drift).
- `services/hours.ts`: the only place hours are calculated. Pure functions for IST day/month ranges (fixed +05:30), worked time clipped to day/month boundaries, idle time (an IDLE/AWAY heartbeat covers until the next heartbeat, capped at the auto-close threshold and the session end), per-day breakdown with flags, month totals (the total is the sum of the day values), today totals. An open session counts up to "now". Idle time is never deducted (PRD Q1).
- `services/heartbeat-merge.ts`: pure function that places each heartbeat:
  - Inside a session: attached.
  - After an AUTO_CLOSED session, with no silence longer than the threshold: the session is reopened if it is the latest one, otherwise extended. The covered stretch is stored as a gap.
  - More than 12 h old, or more than 60 s in the future: ignored. Smaller clock skew is clamped to "now".
  - Sessions ended by stop, logout, deactivation or the no-agent cap are never reopened.
- Sessions API (EMPLOYEE only; the owner gets 403):
  - `POST /sessions/start`: idempotent. A per-user advisory lock serialises it, and the unique index is the backstop.
  - `POST /sessions/stop`: returns null when nothing is open.
  - `GET /sessions/current`: includes `serverTime` for the timer.
  - `POST /agent/heartbeat`: batch of 1-1500, returns `{accepted, ignored, session}`.
- Reports: `GET /reports/hours?userId&month` (total, idle, work days, per-day breakdown with `OFFLINE_GAP` / `MAX_DURATION_CLOSE` flags, sessions with gaps) and `GET /reports/hours/today?userId` (today and month totals, open session). Access rules:
  - Owner: may read any employee; `userId` is required (400 without it, 404 if it is not an employee).
  - Employee: may read only their own hours (403 for another id).
- Job `jobs/sessions.ts` (every 30 s):
  - A session whose agent is silent for `SESSION_AUTOCLOSE_AFTER_SEC` (180) is closed at its last heartbeat. The update is guarded, so a newer heartbeat wins.
  - A session that never got a heartbeat is closed `SESSION_NO_HEARTBEAT_MAX_HOURS` (12) after it started, with reason MAX_DURATION.
  - Hourly: deletes heartbeats older than 90 days.
- Deactivation now closes the open session (DEACTIVATED). Logout with a valid refresh token closes it (LOGOUT).
- Shared: `schemas/sessions.ts`, `schemas/reports.ts`. New env keys in `.env.example` (added to the local `.env` with `pnpm env:setup --add-missing`).
- Tests: 169 server in 19 files, 26 shared, 5 web, 1 agent.
  - hours unit (15): midnight split, UTC→IST day, month boundary, open session, overnight open session, idle caps and midnight split, flags.
  - merge unit (12).
  - sessions integration (14): duplicate and parallel start, the DB refuses a 2nd open session, stop/resume, owner 403, heartbeats, auto-close at the threshold, the guarded close, the 12 h cap, offline replay reopen with gap and report flag, no reopen after stop, deactivation, logout.
  - reports integration (5).
  - RBAC: the owner gets 403 on every employee-only route.

**Deviations from the plan**
- New beyond ARCHITECTURE §4:
  - end reasons `DEACTIVATED` and `MAX_DURATION`
  - columns `work_sessions.last_heartbeat_at` and `heartbeats.received_at`
  - table `work_session_gaps`
- Decided with the user (2026-10-18): a session that never got an agent heartbeat (web-only, Phases 3-7) stays open until Stop/Logout but is closed after 12 h and flagged.
- The server does not start a session on login. E-1 is done by the client calling `POST /sessions/start` right after login (web in Phase 3, agent in Phase 8).
- The heartbeat uses the normal access token until device tokens arrive (Phase 8). It does not record `device_id` yet.
- Per-day breakdown lists only days with logged time; the UI fills empty days.
- Heartbeats older than 90 days are deleted, so idle time for months older than ~90 days reads as 0 (worked time is kept).
- Prisma's generated types list `userId` as a unique key of WorkSession because of the partial index. The code never uses `findUnique` by userId (`findOpen` uses `findFirst`).
- If the server is down past the 3 min / 12 h limits, a session stays open until the job runs at the next start (it runs immediately on boot); a Stop in that window ends it at the Stop time.

## Phase 3 — Web shell, invite UI, registration wizard, timer (done 2026-10-19)
**Built**
- React Router 8 (`createBrowserRouter`) with role guards (`auth/access.ts` `decideAccess`, `auth/guards.tsx`). Nothing renders while the user is unknown, so owner pages never flash for an employee (checked in e2e with a MutationObserver). The server stays the real enforcement.
- Auth in the browser (`auth/session.ts`):
  - The access token is kept in memory only. Page load restores it with `POST /auth/refresh` (httpOnly cookie). Nothing goes to localStorage or sessionStorage (e2e asserts no password and no JWT in storage).
  - Refreshes never overlap: one in-flight promise per tab, plus a Web Lock (`lk-auth-refresh`) across tabs. The server signs out every device when a refresh token is reused.
  - A 401 refreshes once and retries once.
  - Logout runs under the same lock and waits for any running refresh. A sign-out bumps an epoch, so a refresh that finishes later cannot sign the tab back in. A BroadcastChannel signs out the other tabs. If the server cannot be reached, logout fails visibly instead of leaving the cookie behind.
  - The query cache is cleared whenever the user changes.
- API client: `apiRequest` (GET/POST/PATCH/DELETE), Zod-validated envelopes, one module per resource, and a server clock offset from the `Date` header (used by code countdowns).
- Public pages: Login | Register as employee | Forgot password (reset code + new password).
- Registration wizard (`pages/register/`), one step per screen:
  - Steps: code, details, consent, face scan placeholder, done.
  - It uses a pure reducer. The password and token live in React state only and are wiped on success.
  - Every invalid code shows the one generic message, `INVALID_CODE_MESSAGE`, now exported from `@lk/shared` and used by the server too.
  - The device type is read-only, with a confirm tick that is never sent.
  - The role is locked when the owner preset it.
  - `EMAIL_TAKEN` returns to details; an expired registration restarts at the code step; `CONSENT_OUTDATED` reloads the consent text.
  - Leaving mid-way (reload, tab close, in-app navigation, Back) asks first.
- Owner:
  - Overview: active employees, invites waiting, Add new employee.
  - Employees: role/status filter, hours today and this month; a table on desktop, cards on phones.
  - Employee page: profile; hours (today, month, per-day list with plain-English flags, sessions); settings that PATCH only the changed fields (`employeePatch.ts`); password-reset code; deactivate/reactivate with confirm.
  - Invites: status, time left and Revoke; refreshes every 10 s; never shows codes.
  - More: phone tab.
  - Below 768 px a bottom tab bar replaces the left menu (Overview, Employees, Invites, More).
- "Add new employee" modal:
  - Device type is required with no default; the role (locked for the employee) and the note are optional.
  - Shows the code once, with a 10:00 countdown, Copy and Revoke.
  - The code lives only in a `gcTime: 0` mutation and is cleared when the modal closes.
  - The modal cannot close while the code is still being created.
- Employee:
  - My Day:
    - The timer comes from the server's `startedAt`/`serverTime`, so a reload keeps it.
    - Stop session (break) / Resume.
    - Today and month totals stop growing at India midnight and at month end, then refetch.
    - Badges: Working / On break, agent running / not running, face enrolled.
  - My hours: month picker, per-day list, sessions.
  - Profile.
  - Login starts the session (E-1).
- All dates and times are shown in Asia/Kolkata.
- Tests:
  - Web unit tests: 64 in 5 files (api client, auth session including the logout/refresh races, timer and time, wizard and validation, employee patch).
  - Playwright `pnpm test:e2e`: 12 tests on desktop and a 390×844 phone. Runs on its own API (port 4100), its own web server (5174) and a fresh `<db>_e2e` database. Covers:
    - owner code → employee registers → logs in → timer runs → reload → stop → resume;
    - wrong and revoked codes give the generic message;
    - guards and logout;
    - no side-scroll on a phone, and 44 px buttons.
- Reviews:
  - security-reviewer: 1 High (logout could race a token refresh, which the server treats as token reuse), plus M1 (failed logout), M2 (tunnel host now needs `LK_TUNNEL=1`), L1, L3 and L4. All fixed.
  - code-reviewer: no Must-fix; Should-fix items fixed.

**Deviations from the plan**
- React Router is v8 (current major), not v7. `RouterProvider` comes from `react-router/dom`.
- New dev dependencies: `@playwright/test` (in the stack) and `@types/node` (types for the Playwright config). No jsdom or Testing Library: UI behaviour is covered by Playwright and pure logic by Vitest.
- No server API changes. Server-side additions:
  - `INVALID_CODE_MESSAGE` moved to `@lk/shared`;
  - `apps/server/src/test/e2e-server.ts` (`pnpm --filter server e2e:serve`), which only ever drops or creates a database named `*_e2e`.
- Per-day hours list only the days with logged time; empty days are not filled in.
- The Employees list makes one `/reports/hours/today` request per employee and does not poll. Add a batched endpoint, or put the totals in `GET /employees`, by Phase 7 when live status arrives.
- "Issue face re-scan code" is shown but disabled until Phase 9, because no screen accepts that code yet.
- Deferred:
  - owner toast on registration (needs Socket.IO, Phase 7);
  - change password while logged in (no endpoint; use a reset code);
  - agent download links (Phase 11);
  - "enter a face re-scan code" on the Profile page (Phase 9).
- Open from the security review (later phases):
  - Server-side second layer for the High finding: record why a refresh token was revoked (rotated vs logout), and treat only a rotated token as reuse. Do it in Phase 8 with device tokens, or in Phase 12.
  - Without Web Locks (plain http on a LAN IP, very old Safari), two tabs loading at once can still trigger reuse detection. Production is HTTPS only. Consider a short server grace window in Phase 12.
- The phone tunnel needs `LK_TUNNEL=1 pnpm dev` (Vite `allowedHosts`). DEV_ENVIRONMENT.md says to tunnel port 4000, but until the server serves the built web app (Phase 11), tunnel 5173 instead.

## Phase 4 — LLM service (done 2026-10-19)
**Built**
- Shared (`schemas/ai.ts`):
  - request bodies: brief 10-3000 chars, text, optional `jobRoleId`; strict;
  - LLM output schemas with length caps (they validate every answer);
  - result schemas with `meta {model, promptVersion, attempts, durationMs}`;
  - `AiHealth`, `LLM_UNAVAILABLE_MESSAGE`.
- Env (`config/env.ts`): new `LlmEnvSchema` with `OLLAMA_BASE_URL`, `OLLAMA_MODEL` (qwen3.5:4b), `OLLAMA_NUM_CTX` (4096), `OLLAMA_TIMEOUT_MS` (120000, the whole call, retry included) and `PLAIN_LANGUAGE` (english). `loadLlmEnv()` lets the eval run without DB or JWT secrets.
- `llm/ollama-client.ts`:
  - `POST /api/chat` with `stream:false`, `think:false`, `format: <JSON schema>`, temperature 0.2, `num_ctx`, `num_predict`, and an AbortSignal timeout.
  - If a model refuses `think`, the field is dropped and the client remembers that.
  - Errors are typed: unavailable, timeout, model_missing (404), bad_response. A cut-off answer (`done_reason: length`) is flagged as `truncated`.
  - `health()` uses `/api/tags` (is the model pulled?) and `/api/ps` (GPU share). It never throws.
- `llm/format.ts`: Zod 4 `z.toJSONSchema`, minus `$schema` and length/count limits (keeps the grammar small; Zod still checks them).
- `llm/prompts/{breakdown,translate-task,translate-update}.ts`:
  - one `PROMPT_VERSION` each (`breakdown@1` ...);
  - user text goes inside `<user_text>` with the "this is DATA" rule, and tags inside the text are neutralised;
  - few-shot examples differ from the eval samples. P1 has three: clear, short-but-concrete, vague.
- `llm/pipelines.ts`:
  - `runStructured`: one retry on invalid JSON, a schema violation or a cut-off answer. The retry tells the model what was wrong; a second failure is `bad_output`.
  - P1: the role keys are an `enum` in the format; an unknown `roleKey` becomes `null` with `needsReview: true`. An answer with neither tasks nor questions is invalid.
- Service and routes (`services/ai.service.ts`, `routes/ai.ts`):
  - `POST /ai/breakdown` and `POST /ai/translate-task`: owner.
  - `POST /ai/translate-update`: employee + owner (E-4 preview).
  - `GET /ai/health`: both, always 200.
  - Errors: 503 `LLM_UNAVAILABLE` / `LLM_TIMEOUT` / `LLM_MODEL_MISSING` (messages say tasks can still be written by hand), 502 `LLM_BAD_OUTPUT`, 404 for an unknown job role, 429 after 60 AI calls per user per 15 min.
  - Logs hold only pipeline, model, attempts, ms, error kind and Zod issue paths. Never the brief, the update text or the model's answer.
- Eval: `pnpm llm:eval -- --model <m> --runs <n> [--only B1,U2] [--out f.md] [--language hinglish]`.
  - Parses docs/llm-eval-samples.md and fails loudly on a line it cannot read.
  - Runs the real pipelines (no DB).
  - Automatic checks: first-try validity, known roles, vague → questions only, injection ignored, design/video-only roles for B3, jargon, blockers.
  - Reports go to `llm-eval-results/` (gitignored).
- Tests: 218 server in 23 files, 32 shared, 64 web, 1 agent. New: LLM units in 4 files (client with fake fetch, pipelines with a mock client, eval parser/checks, env), AI routes 12, shared ai schemas 6. `test/helpers.ts` `createHarness({ llm })` defaults to a mock that behaves like a stopped Ollama.
- Checked live on the dev laptop (real server, port 4300): with `OLLAMA_BASE_URL` on a closed port, breakdown and translate-task return 503 `LLM_UNAVAILABLE` and health says `down`; against the real qwen3.5:4b, breakdown returns tasks with the seeded job role ids in 12.7 s, and the server log holds metadata only.

**Model comparison (dev laptop, RTX 4050 6 GB, num_ctx 4096, English, 12 samples × 2 runs)**

| Model | Valid 1st try | Failed | Checks | Avg / max latency | GPU |
|---|---|---|---|---|---|
| qwen3.5:4b (4B) | 24/24 | 0 | 62/62 | 3.2 s / 18.5 s | 100% |
| llama3.2:3b (3B) | 14/24 | 8 (P1 answers loop until the token cap, even after the retry) | 32/44 | 4.6 s / 23.7 s | 100% |
| qwen3:8b (8B Q4) | 24/24 | 0 | 60/62 (U2 jargon) | 10.0 s / 58.7 s | 70% (30% CPU) |

- Working model: **qwen3.5:4b**, already the value in `.env`. llama3.2:3b is not usable for P1. qwen3:8b gives similar quality but does not fit 6 GB, so it is 3x slower.
- The very first call after a pull or restart took ~113 s (cold load); afterwards a few seconds.
- The Hinglish quality judgement by the owner is still pending (see Manual checks). Reports: `llm-eval-results/*.md`.
- The client's GPU is an RTX 3050 with **4 GB**. qwen3.5:4b used 3.1 GB of VRAM here at num_ctx 4096, which is tight on 4 GB. Re-run the eval there; if `ollama ps` is not 100% GPU, try `qwen3.5:2b` or `OLLAMA_NUM_CTX=3072`.

**Deviations from the plan**
- `PLAIN_LANGUAGE` defaults to `english` (PRD Q8), not Hinglish as in ARCHITECTURE §7. The eval inputs stay Hinglish; `--language hinglish` tests the other mode.
- `GET /ai/health` always answers 200 with `status: ok | down | model_missing` (plus `gpuPercent`), so the Settings page can show "AI offline". `/api/v1/health` uses 503 for a down DB.
- A cut-off answer is retried like invalid JSON (added after llama3.2:3b hit the token cap).
- Prompt tuning during the eval: P1 got the short-but-concrete rule and example, because qwen3.5:4b first answered B6 ("Ek landing page banao ...") with questions only.
- `DEFAULT_JOB_ROLES` moved to `lib/default-job-roles.ts` (re-exported from `job-role.service.ts`), so the eval does not load Prisma.
- New env keys `OLLAMA_TIMEOUT_MS` and `PLAIN_LANGUAGE`; the defaults apply until you add them (`pnpm env:setup --add-missing`).
- No new dependencies; no web changes (the UI comes in Phase 5).

## Phase 5 — Projects and tasks (done 2026-10-20)
**Built**
- Migration `20261019183928_tasks_projects`:
  - `projects`: title, brief_original?, summary_technical, created_by.
  - `tasks`: project_id?, title, description_technical, description_original?, job_role_id?, assignee_id?, status, priority, source, blocked_reason?, created_by, assigned_at?, completed_at?.
  - `task_status_events`: from_status?, to_status, by_user_id, note?, at.
- Shared (`schemas/tasks.ts`):
  - Strict bodies with length caps. Text with control characters or bidi overrides is refused.
  - Employee view `MyTask` vs owner view `Task`.
  - The status action table `employeeTaskActions` / `canEmployeeSetStatus`, used by both the server and the buttons.
- Business rules decided with the user (2026-10-20):
  - While a task is not completed, the owner can edit it and send it to someone else. Reassigning sets it back to Pending and is logged as "Reassigned". Only unsent tasks can be deleted.
  - Only the assigned employee changes the status: Start, Mark blocked (a reason of 3-500 characters is required), Resume, Complete, Reopen. Every change is a `task_status_events` row.
- Server (routes → services → repositories):
  - Owner: `GET/POST /projects`, `GET/PATCH /projects/:id`, `POST /projects/:id/tasks`, `GET /tasks` (filters assigneeId, status, jobRoleId, projectId), `POST /tasks/direct`, `PATCH/DELETE /tasks/:id`, `POST /tasks/:id/assign`.
  - Employee: `GET /tasks/mine`, `POST /tasks/:id/status`.
  - Creating a project with its tasks is one transaction.
  - Assign and status changes use a guarded update (expected status and assignee) inside a transaction with the event row, so two concurrent changes cannot both win (409 `TASK_CHANGED`).
  - Someone else's task answers 404.
  - Only active employees can be assigned; the check runs inside the transaction.
  - An owner edit to a task already sent writes an audit row with the changed field names, never the text.
  - Events `task:assigned` and `task:status-changed` go on the bus. `server.ts` logs ids only.
- Web:
  - **Projects**: list with status counts.
  - **New project**:
    - Brief, then "Generate tasks with AI" or "Write it by hand".
    - A vague brief shows the AI's clarifying questions. An unknown role shows "Check the role".
    - The summary and tasks can be edited, removed and added. "Generate again" asks before replacing the edits. Save project.
    - Leaving with unsaved work asks first. The logic is a pure reducer, `projectDraft.ts`.
  - **Project page**: editable summary; tasks with status, assignee and blocked reason; Assign or "Send to someone else"; Edit; Delete (unsent only); Add task.
  - **Assign modal**: the role filter starts at the task's role, plus a name search over active employees, then "Send with project summary".
  - **Tasks board**:
    - Four columns from 768 px; on a phone, a status picker.
    - Filters by employee, role and project. Refetches every 30 s.
    - Card details hold the description, the owner's wording, Edit and "Send to someone else".
  - **Direct task modal**: employee, plain words, "Make technical version" (P2) or "Write it myself", edit, Send.
  - **Employee My tasks**: tabs Pending / In progress / Blocked / Completed. Each card shows the project summary. Mark blocked asks for the reason.
  - **My Day**: a "Next task" shortcut.
  - **Overview**: task counts by status and "New project". **Employee page**: a Tasks section.
  - LLM and user text is always rendered as plain text (`PlainText`). When the AI is offline (`/ai/health`) or a call fails (502/503/429), the page says so and offers manual entry.
  - Navigation: the owner menu adds Projects and Tasks. The phone tabs are Overview, Tasks, Employees, More; Projects and Invites are under More. The employee menu adds My tasks.
- E2E:
  - `apps/server/src/test/fake-ollama.ts` is a tiny Ollama stand-in on 127.0.0.1:4101, started only by `e2e-server.ts`, which now refuses to run with `NODE_ENV=production`.
  - It gives fixed answers, plus a vague-brief path. `POST /__e2e/state {down}` drops connections, so the real client sees a stopped Ollama.
  - `e2e/tasks.spec.ts` runs on desktop and phone:
    1. vague brief → questions; brief → tasks → edit, remove, add → Save → Assign (role pre-selected) → the employee sees the project summary, Starts and Completes → the owner's board shows it under Completed;
    2. with Ollama "stopped": a project by hand and a direct task by hand, both reach the employee.
  - No side-scroll at 390 px on the new pages.
- Tests: 234 server in 25 files (new: `projects.test.ts` 6, `tasks.test.ts` 10, RBAC lists extended), 41 shared, 76 web (new: `projectDraft` 7, `lib/tasks` 5), 1 agent. Playwright 16 tests (4 new).
- Security review (security-reviewer agent): no Critical, High or Medium findings. Six Low findings:
  - Fixed: assignee re-checked inside the transaction (L1); audit of edits to sent tasks (L3); control and bidi characters refused (L4); open tasks are never cut off the board (L5); the e2e server refuses production and the fake Ollama caps request bodies (L6).
  - Both test gaps are closed: the exact key list of the employee view, and the previous assignee gets 404 after a reassign.

**Deviations from the plan**
- New beyond ARCHITECTURE §4:
  - task source `MANUAL` (a project task typed by the owner);
  - columns `tasks.blocked_reason`, `description_original` on direct tasks only, `created_by`, `created_at`, `updated_at`;
  - `task_status_events.note` (blocked reason or "Reassigned");
  - `projects.updated_at`; `brief_original` is nullable (a project typed by hand).
- "Employee is notified" (O-2): for now the employee sees the task in My tasks and on My Day, which refresh every 30 s. The toast needs Socket.IO (Phase 7), which must forward only `{taskId, at}` of `task:assigned` to the employee, not `previousAssigneeId`.
- `GET /tasks` returns every open task plus at most 500 completed ones (newest first). The Overview "Completed" count therefore stops at 500. `GET /tasks/mine` is not capped yet. Revisit both in Phase 12 if the lists grow.
- Deferred to Phase 12: a rate limit on employee status changes (security L2). Each change writes an event, so a loop could flood the owner's alerts once Phase 7 forwards them.
- Tasks of a project are ordered by `created_at`, set by the app (1 ms apart inside the create transaction), because the database `now()` is the same for the whole transaction.
- No new dependencies.

## Phase 6 — Progress updates (done 2026-10-20)
**Built**
- Migrations `20261019230117_progress_updates` and `20261019233000_progress_updates_preview_mac`:
  - `progress_updates`: employee_id, task_id?, text_technical, text_plain?, blockers text[], preview_mac? (unique), created_at, read_by_owner_at?.
- Business rules decided with the user (2026-10-20):
  1. What is saved is exactly the AI preview the employee saw; it cannot be edited. To change it, the employee edits the technical text and previews again.
  2. AI offline (or failing): the employee can send the technical text only. The owner sees "Plain version not available (the AI was offline)" and the original directly.
  3. Read state: a "Mark as read" button per update, plus "Mark all as read". Opening the original changes nothing.
- Signed preview (`lib/preview-token.ts`):
  - HMAC-SHA256 over `['v1', userId, expiry, technical text, plain, blockers]`, valid 60 min.
  - The key is derived with HKDF from `CODE_HASH_SECRET` (label `lk:progress-update-preview:v1`), so no new env key.
  - A changed text, plain text, blocker list, another employee or an old preview gives 400 `PREVIEW_MISMATCH`.
  - The MAC is stored unique: sending the same preview twice saves one update.
- LLM output is cleaned before signing (`stripUnsafeChars`): control and bidi characters, invisible marks (U+200B/E/F, U+061C, U+2028/9, BOM, U+FFF9-B) and lone surrogates are dropped. ZWJ/ZWNJ stay (Hindi script, emoji). An answer that is empty afterwards is 502 `LLM_BAD_OUTPUT`.
- API (routes → services → repositories):
  - Employee: `POST /updates/preview` (P3, same AI rate limit), `POST /updates` (201), `GET /updates/mine`.
  - Owner: `GET /updates` (filters employeeId, unread=true; keyset paging with `cursor`, newest first), `GET /updates/unread-count`, `PATCH /updates/:id/read` (idempotent, keeps the first read time), `POST /updates/read-all {upTo, employeeId?}` (only up to the newest update on screen, so newer ones stay unread).
  - A linked task must be assigned to the employee now (404 otherwise). After a reassign the employee no longer sees that task's title on their old update; the owner still does.
  - Paging cursors are checked against what the caller may see (an employee cannot page from another employee's update id), not against the unread filter.
  - 30 updates per employee per 15 min (counted before any await).
  - Event `update:sent` with ids only. Update text is never logged (tested).
  - `POST /ai/translate-update` is now owner only; employees use the signed `/updates/preview`.
- Web:
  - **Employee Updates page** (`/me/updates`):
    - Text box, optional task, "Preview plain version" shows "What the owner will read" with blockers highlighted, then Send.
    - Editing the text drops the preview. A refused (old) preview shows the Preview button again. Fields are locked while sending.
    - AI offline or the preview failed: a notice and "Send without plain version".
    - Past updates with Read/Unread and "Show what I wrote".
    - Logic in a pure reducer, `updateDraft.ts`.
  - **Owner Updates inbox** (`/owner/updates`):
    - Unread count in the title and as a badge in the menu and the phone tab bar (Overview, Tasks, Updates, Employees, More).
    - Filters: employee (also `?employeeId=`) and Unread only. "Show older updates" pages back.
    - Each card: name, time, linked task with its status, "AI summary in plain words", blockers as amber "Blocker:" lines, "Show original (technical)" (closed), Mark as read.
  - Overview: "Unread updates" count and Recent updates. Employee page: an Updates section with "See all updates".
  - Counts and lists refresh every 30 s (live with Socket.IO in Phase 7).
- Tests: 257 server in 27 files (new: `updates.test.ts` 16, `preview-token.test.ts` 7; RBAC lists extended), 49 shared, 84 web (new: `updateDraft` 8), 1 agent. Playwright 20 tests (4 new in `e2e/updates.spec.ts`, desktop and phone): preview with a blocker → send → owner sees plain text with the original collapsed → Mark as read lowers the count → employee sees Read; and with the AI stopped, send without a plain version → owner sees the note and the original. The fake Ollama returns a blocker when the update says "waiting".
- Reviews:
  - security-reviewer: no Critical, High or Medium. Seven Low:
    - Fixed: L2 (HKDF key instead of a keyed hash), L3 (a preview is saved once), L4 (rate limit counted before any await), L5 (more invisible characters stripped), L6 (`/ai/translate-update` owner only), L7 (paging an unread inbox after Mark as read).
    - L1 partly: the plain text is labelled "AI summary". An employee can still steer the AI wording through their own text; the original is always one tap away.
  - code-reviewer: the Must-fix (stuck after an expired preview) and all Should-fix items are fixed; also separate query keys, the unread error on Overview, a simpler mark-read.

**Deviations from the plan**
- New beyond ARCHITECTURE §4: `progress_updates.blockers`, `preview_mac`, and `text_plain` is nullable.
- Endpoints beyond ARCHITECTURE §5: `/updates/preview`, `/updates/mine`, `/updates/unread-count`, `/updates/read-all`.
- `/ai/translate-update` changed from employee+owner to owner only (security review L6).
- The More page has no Updates link: Updates is already in the phone tab bar. Phase 7 reshuffles the tabs when Live and Alerts arrive.
- Confirmed with the user (2026-10-20): "Send without plain version" stays a fallback, never always visible. It appears when the AI is offline, when a preview fails (timeout, model missing, unusable answer), and when the AI rate limit is hit (429).
- No new dependencies.

## Phase 7 — Realtime status and alerts (done 2026-10-20)
**Built**
- Migration `20261020093204_alerts_push`: `alerts` (kind IDLE | SECURITY, user_id?, idle_reason?, score?, security_kind?, message?, at, received_at, employee_ack_at?, owner_ack_at?, owner_ack_by?) and `push_subscriptions` (user_id, endpoint unique, p256dh, auth, last_used_at?).
- Decided with the user (2026-10-20):
  - **On break** = the last session ended with Stop today (IST). Logout, auto-close, the 12 h cap, deactivation or a new IST day is Offline.
  - Web Push is built in this phase with the new server library `web-push`.
- **Live status** (`services/live-status.ts`, pure, 11 unit tests):
  - Open session:
    - IDLE when the newest heartbeat is IDLE/AWAY, or when an idle alert in this session is newer than the last ACTIVE heartbeat. Otherwise WORKING.
    - "Agent running" means the server received a heartbeat in the last 90 s. Server time is used, so a slow laptop clock does not matter.
  - No open session: ON_BREAK or OFFLINE as decided above.
  - `GET /live` (owner): every active employee's status, agent flag, timer start, last seen, last idle reason, and hours today/this month. One batch request; hours come from `hours.ts` (worked time only).
  - The live tracker remembers each employee's last status and sends `status:changed` only when it changes:
    - Sessions, heartbeats, auto-close, logout, deactivation and idle events queue a refresh for that employee; a burst is folded into one refresh.
    - A 15 s job catches time-based changes (agent goes quiet, a break ends at midnight).
- **Alerts:**
  - `POST /agent/idle-event` (employee, normal access token until Phase 8): reason NO_ACTIVITY / NO_FACE / FACE_MISMATCH / CAMERA_UNAVAILABLE, optional score. Same time window as heartbeats; 20 per employee per 15 min.
  - Security alerts from the bus are stored too. While one of the same kind is open and less than 15 min old, repeats are not stored, announced or pushed; every occurrence is still in the audit log. The kinds anyone can trigger (wrong codes) are folded by kind; locked accounts and reused logins are folded only when the text is identical.
  - Owner: `GET /alerts` (open/all, employeeId, kind, keyset paging), `GET /alerts/open-count`, `PATCH /alerts/:id/ack` (idempotent, keeps the first time and who), `POST /alerts/ack-all {upTo}`. Ack-all compares `upTo` with the server's receive time, so a back-dated event that arrives later stays open.
- **Socket.IO** (`realtime/socket.ts`, on the API server, path `/socket.io`):
  - Login and rooms:
    - The access token goes in the handshake; the user is re-read and must be ACTIVE (re-checked after joining the room). Every failure gives the same `UNAUTHORIZED`.
    - Rooms: `owner` and `user:<id>`.
  - Disconnects: a socket closes when its token expires (the web reconnects with a fresh token) and at once on deactivation.
  - Connection limits: a page on another site is refused (Origin vs Host, or X-Forwarded-Host with TRUST_PROXY), 4 KB message cap, 10 s connect timeout.
  - Owner events: `status:changed`, `idle:alert` (name + reason), `security:alert`, `employee:registered` (name, role, device type; no email or phone), `update:new`, `task:status-changed`, `alert:acked`. The employee gets only `task:assigned` `{taskId, at}`.
- **Web Push:**
  - Optional `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (generated by `pnpm env:setup`) and `VAPID_SUBJECT`. Without all three, push is off and the Alerts page says so.
  - Owner only: `GET /push/config`, `POST`/`DELETE /push/subscribe`, at most 10 devices.
  - Only real browser push services are accepted (FCM, Mozilla, Windows, Apple; https, no port or user info). A 404/410 reply deletes the subscription.
  - Idle pushes carry the name and reason; security pushes a generic line only (no names or addresses on a lock screen).
  - Owner logout unsubscribes that browser.
- **Web:**
  - Every socket payload is Zod-checked. The pure mapping `realtime/effects.ts` turns events into refreshed queries, toasts and the beep; queries refresh again after every reconnect. Polling stays as a fallback.
  - **Live status** page: count cards; one card per employee, Idle first, with the SCREENS colours and a red outline for "Agent not running"; timer from server time; open-alerts panel; sound panel.
  - **Alerts** page: Open / All, employee filter, Acknowledge, Acknowledge all, Show older, sound panel, "Enable notifications" (with the iPhone "Add to Home Screen" hint).
  - "Enable alerts" in the owner top bar unlocks Web Audio and plays a test beep. After a reload it says "Tap to turn sound back on". If the phone suspends audio, the next alert switches it back to that.
  - Toasts: alert toasts stay until closed, info toasts 8 s.
  - Overview: Working/Idle/On break/Offline counts, team hours today, open alerts, recent alerts. The Employees list takes status and hours from `/live` (no more one request per employee). The Employee page has Idle events.
  - Employee: "New task assigned" toast.
  - PWA: `manifest.webmanifest`, icons (made from the Leaders Key logo, `public/icon-*.png`; the old `scripts/generate-icons.mjs` was removed 2026-12-23), `sw.js` (notifications only, no caching).
  - Navigation: phone tabs are Overview, Live, Alerts, Tasks, More (Updates, Employees, Projects, Invites under More; More shows the unread-updates badge).
- **Dev simulator:** `pnpm sim:agent -- --email <e> [--idle-after 20 --reason NO_FACE --stop-after 60 --logout]` (password from `SIM_PASSWORD`). Local API only, refuses `NODE_ENV=production`, never prints the token. After an idle event it sends AWAY heartbeats, like the real agent while its prompt is open.
- **Tests:**
  - 325 server in 33 files. New: `live-status` 11, `live` 5, `alerts` 14, `realtime/socket` 12, `push` 10 (two run over a list of 12 endpoints), `background` 3; env and RBAC lists extended.
  - 59 shared (new `alerts.test.ts` covering alerts/push/realtime schemas), 106 web (new: `liveStatus` 6, `effects` 6, `push` 6, toasts/sound 4), 1 agent.
  - Playwright 24 (4 new in `e2e/realtime.spec.ts`, desktop and phone):
    - The owner enables alerts → session + heartbeat → card Working → idle event → beep (stubbed AudioContext) + toast "<name>: nobody at the camera" → card Idle → alert stays after reload → Acknowledge → gone from Open, "Acknowledged" under All → Stop gives On break, Start without agent shows "Agent not running", Logout gives Offline, all live.
    - Registration toast for the owner, "New task assigned" toast for the employee.
  - `phone.spec` and `onboarding.spec` follow the new tab bar.
- **Checked by hand on a real server** (port 4300, throwaway `_e2e` database):
  - `pnpm sim:agent` with heartbeats every 5 s, an idle event, then silence: Working; "agent not running" about 95 s after the last heartbeat; Offline about 3 min after it (auto-close + 30 s job).
  - A second run showed IDLE (FACE_MISMATCH) and, after `--logout`, Offline.
- **Reviews:**
  - security-reviewer: no Critical or High. Fixed:
    - M1: repeated security alerts are folded.
    - M2: an address goes into alert text only if it is a real IP.
    - M3: no email in alert text, kind-only log line, generic security push.
    - M4: refreshes coalesced, the 15 s job skips while busy, security alerts in their own lane.
    - L1: logout unsubscribes push.
    - L2: service-worker URL check.
    - L3: Origin check.
    - L4: deactivation re-check after joining a room.
    - L6: connect timeout.
    - L9: `env:setup` never writes half a VAPID pair.
    - Length caps on socket payloads.
  - code-reviewer: fixed the Must-fix (folding race; security alerts now run one at a time in their own queue lane) and the Should-fix items:
    - fold by text for per-person kinds;
    - ack-all by receive time;
    - "agent running" by server time;
    - refetch after reconnect;
    - suspended audio;
    - plus the Nice-to-haves: queue error safety, shutdown drain, reconnect back-off, notification tap fallback, toast eviction and timers, test gaps.

**Deviations from the plan**
- ARCHITECTURE §4 `idle_events` is stored as `alerts` rows with kind IDLE: one list, one acknowledge, one paging cursor for idle and security alerts. `owner_ack_by` and `received_at` are new.
- Endpoints beyond ARCHITECTURE §8: `GET /live`, `GET /alerts/open-count`, `POST /alerts/ack-all`, `GET /push/config`.
- `alert:acked` carries `{at}` (the pages just refresh), not an alert id. `task:status-changed` is also forwarded to the owner (board refresh, no toast).
- `employee:registered` (Q12) is a toast only, not a stored alert.
- New dependencies: `socket.io`, `socket.io-client` (in the stack), `web-push` (+ `@types/web-push`), approved by the user.
- `verifyAccessToken` now also returns `expiresAt` (used to close sockets).
- Deferred:
  - Sockets of a user signed out elsewhere (logout on another device, token reuse, password reset) stay open until their access token expires (≤ 15 min). This matches REST access tokens; fix with the `sessions_valid_after` work in Phase 8/12 (security L5).
  - The 10-device push limit can be exceeded by parallel requests from the owner (L8, accepted).
  - No per-user rate limit on heartbeats/start/stop yet (status refreshes are coalesced); add in Phase 12 with the Phase 5 L2 item.
- Follow-up after the user's decisions (2026-10-20), migration `20261020105634_alerts_notified` (`alerts.notified`):
  - **Retention:** acknowledged alerts are deleted 6 months after they happened (hourly, with the heartbeat clean-up). Open alerts stay until acknowledged.
  - **Push lifetime:** an alert push waits up to 24 hours for a device that is off or offline (was 1 hour), and its text carries the alert's time in India, e.g. "Rahul: nobody at the camera (18 Oct, 10:30)".
  - **Quiet idle events:** an idle event beeps, pops up and pushes only when it is happening now: it reached the server within 5 minutes and a work session is open. A late one (agent offline queue) or one outside a session is stored and listed until acknowledged, but quietly, labelled "Reported late by the desktop agent…" or "Reported outside a work session…". The owner's lists refresh through a new socket event `alert:stored`.
- The real agent (Phase 9) should send AWAY heartbeats while its "Are you there?" prompt is open. An ACTIVE heartbeat after an idle alert shows the employee as Working again.

## Phase 8 — Desktop agent core (done 2026-10-20)
**Decided with the user (2026-10-20)**
1. The agent opens by itself (computer start-up, waking from sleep) with no open session: it asks "Start work?" with a Start button. Hours start only on Start. An open session simply continues. Signing in on the agent starts the session (E-1).
2. Until the Phase 9 idle check, heartbeats say IDLE when there was no keyboard or mouse input for the employee's idle interval, or the screen is locked; otherwise ACTIVE. No beep.
3. Quitting the agent raises no alert. The owner sees "Agent not running" (~90 s), then Offline when the session auto-closes (~3 min). Tray Quit asks first ("Quitting stops time tracking").

**Built**
- **Server**
  - Migrations `20261020140000_agent_devices` and `20261020150000_token_version`:
    - `devices`: install_id (unique per user), os_version, token_hash, token_version, revoked_at;
    - `users.token_version` and `refresh_tokens.token_version`.
  - **Device tokens** (`services/agent.service.ts`, `repositories/device.repository.ts`):
    - `POST /agent/login` (email, password, consent version, device facts). It uses the web login's limiters and generic error (`verifyCredentials`). Old agents get 426; the owner gets 403 `AGENT_EMPLOYEE_ONLY`. It records the agent's consent if that version is new and is audited.
    - It returns an `lkd_…` token, stored only as an HMAC. One device row per install; signing in again replaces the token. Sliding expiry: `DEVICE_TOKEN_TTL_DAYS` (30) since last seen.
  - **Auth plugin:**
    - A device token works only on routes marked `config.device` (sessions start/stop/current, agent heartbeat/idle-event/config/logout), for an active employee. Startup fails if an owner or public route is marked.
    - Agents send `x-lk-agent-version`; below `AGENT_MIN_VERSION` they get 426.
    - Sessions started by the agent record `work_sessions.device_id`; `devices.last_seen_at` is updated at most once a minute.
  - **Sign-in version (sign out everywhere):** every access, refresh and device token carries the user's `token_version`. A password reset, refresh-token reuse or deactivation adds 1 and revokes the rows, so every older token, including one issued while the reset was running, is refused at once (REST and Socket.IO). Sockets of that user, owner included, are closed (`user:signed-out`). This closes the Phase 1/7 items (access tokens valid 15 min after a reset; security L5).
  - `GET /agent/config`: name, device mode, idle interval, heartbeat interval (`HEARTBEAT_INTERVAL_SEC`, 30), min version, `configRev`, the open session, server time. Every heartbeat reply carries `configRev`, so an owner change reaches the agent at the next sync (O-7).
  - `POST /agent/logout` revokes this device and ends the session (LOGOUT).
  - `GET /employees/:id/devices` (owner).
  - **`session:changed`** goes to the employee's own sockets when their session really starts or ends: start that created one, stop, logout, agent sign-out, auto-close, replayed heartbeats that reopen one. The web My Day refreshes at once.
  - Heartbeat merge: an open session silent for longer than the auto-close time (the 30 s job had not closed it yet) is closed at its last heartbeat before a later heartbeat is placed, so a sleep never counts as work.
- **Agent** (apps/agent, Electron 44, built with Vite into three bundles; no node_modules shipped):
  - `sync/agent-core.ts`, the controller with no Electron imports (tested with fakes):
    - first run: consent, then sign-in, then start session and first heartbeat;
    - later runs and wake: an open session continues, otherwise "Start work?";
    - every 30 s while working, a heartbeat stamped with the server's clock goes into `queue.json`, then the queue is sent oldest first;
    - on break, the config is fetched instead, so a Resume on the web shows within 30 s;
    - a new `configRev` loads the config;
    - a refused token shows "You were signed out"; 426 shows "Update needed";
    - Start/Stop need the connection and say so;
    - all actions run one at a time.
  - `sync/queue.ts`: disk queue, keeps 12 h minus 5 min, cap 1440, batches of up to 1500, removed only after the server accepted them. A failed disk write keeps it in memory.
  - `sync/api-client.ts`: no answer, 5xx, 408 and 429 count as "offline": retry, keep the queue. Redirects are refused.
  - `sync/stores.ts`: the device token via Electron `safeStorage` (Keychain / DPAPI); memory only if the OS cannot encrypt. The random install id and the accepted consent version go to `agent.json`.
  - `os/`: `OsAdapter` (idle seconds, screen locked, running apps, beep) with macOS, Windows and fake versions.
    - Idle time and lock state from `powerMonitor`.
    - Running apps: `/bin/ps` (.app bundles) or `System32\tasklist.exe /v` (windowed processes; window titles are dropped by the parser).
    - Beep: `/usr/bin/afplay` or PowerShell `SystemSounds`, falling back to `shell.beep()`.
    - Full program paths only. Running apps and beep are used from Phase 9/10 (a dev-only tray item "Test beep").
  - `main/`: single-instance lock, tray with timer and menu (`tray-model.ts`, pure), window (React + Tailwind: consent, sign-in, home with timer, Start prompt, signed-out, update needed).
    - Start at OS login: packaged builds only, hidden in the tray.
    - Sleep/wake from `powerMonitor`.
    - macOS: no Dock icon (menu-bar app).
  - **Security:**
    - contextIsolation, sandbox and nodeIntegration off.
    - Typed preload bridge; IPC checks the sender page and Zod-validates every payload.
    - All permissions denied; navigation, `window.open` and `<webview>` blocked; CSP with own files only (relaxed only for `vite serve`).
    - The server address is fixed at build time and https-only, except in development and in test builds made with `AGENT_ALLOW_HTTP=1` (localhost or private LAN only).
    - Packaged builds set Electron fuses: no RunAsNode, no NODE_OPTIONS or inspector, asar only with an integrity check.
  - Scripts: `pnpm agent:dev` (renderer on :5180, main and preload rebuilt on change, Electron restarted), `pnpm --filter agent package` (unpacked, unsigned test build in `release/`; refuses without `AGENT_SERVER_URL`), `build`, `typecheck`, `test`.
  - Icons from the Leaders Key logo (since 2026-12-23; `scripts/generate-icons.mjs` removed): app icon, tray icon, black macOS menu-bar template.
- **Web:** `session:changed` refreshes My Day and My hours; reconnect refreshes them too. The owner's Employee page has "Device info" (computer, OS, agent version, last seen, signed in/out). Updated My Day text when the agent is not running.
- **Tests**
  - 358 server in 34 files:
    - new `agent.test.ts` (20: sign-in, generic error and shared limiter, owner refused, 426, consent, device token only on agent routes, config/configRev after an owner change, logout, sliding expiry, deactivation, password reset, token reuse, sign-in version race, devices list);
    - heartbeat-merge +2; sessions +1 (`session:changed` emission points); socket +3; env +1; RBAC lists.
  - 64 shared (new `agent.test.ts`), 108 web (`session:changed` effect).
  - 59 agent in 9 files: agent-core 22, queue 5, api-client 5, stores 6, tray/timer 6, server URL 5, OS parsers and adapters 5, IPC 3, heartbeat state 2.
  - Playwright 25 (all pass): new `e2e/agent.spec.ts` (desktop project) builds and starts the real Electron agent against the e2e API:
    1. consent, sign-in, "Working" and "Agent running" on the web;
    2. agent Stop → web On break live;
    3. agent Resume → web Working;
    4. web Stop → agent On break and web Resume → agent Working, each within one sync;
    5. agent Sign out → web On break.
- **Checked live on this Windows laptop** (real agent and API on :4100, throwaway `_e2e` database; run before and again after the review fixes, same result; final run):
  - API stopped 12:54:10–12:56:12 UTC. The agent showed "Offline · 1…4 waiting", then sent the 4 queued heartbeats with that tick's live one in one batch (same `received_at`).
  - The database holds 9 heartbeats over 4 minutes, largest step 30.01 s, session still open, no gap flagged.
  - Agent closed at 12:57:46: Live status showed Working + "Agent not running" 100 s later and OFFLINE 250 s later, with the session AUTO_CLOSED at its last heartbeat (12:57:25.080).
  - A Windows test build was made with `package` (fuses read back as set). It was not started here: it would register itself at login on this laptop.
- **Reviews**
  - security-reviewer: no Critical or High.
    - Fixed: M1 (second-granular `sessions_valid_after` and refresh/agent-login races → integer sign-in version); L1 (`127.evil.com` counted as localhost); L2 (packaged http, and a test build without a server address); L3 (full program paths); L4 (Electron fuses).
    - Open: M2, L5, L6, L7 (below).
  - code-reviewer:
    - Fixed all three Must-fix: no config after a restart with a queue; no sync timer if the start after sign-in failed; a 500 deleted the queue.
    - Fixed the Should-fix: server-clock heartbeats; a wake-up heartbeat stretching a session over a sleep; `session:changed` tests; emit only for a new session.
    - Fixed the Nice-to-haves: empty batch; consent version checked in main; packaged https; My Day text; one socket close on deactivation; queue save errors.

**Deviations from the plan**
- New beyond ARCHITECTURE §4/§8:
  - devices `install_id`, `os_version`, `token_hash`, `token_version`, `revoked_at`;
  - `token_version` on users and refresh tokens (instead of the planned `sessions_valid_after`, which the security review showed was racy);
  - endpoints `POST /agent/login`, `POST /agent/logout`, `GET /employees/:id/devices`;
  - socket event `session:changed`;
  - env `HEARTBEAT_INTERVAL_SEC`, `DEVICE_TOKEN_TTL_DAYS`, `AGENT_MIN_VERSION` (defaults apply; `pnpm env:setup --add-missing` adds them to `.env`).
- `employee:deactivated` bus event removed; `user:signed-out` does the socket closing.
- The heartbeat route also still accepts the web access token (used by `pnpm sim:agent`).
- No camera test on first run (ARCHITECTURE §13.2): the camera arrives in Phase 9, which adds that step.
- "Agent stopped" event (§13.9) is the status change only (decision 3).
- The agent's script is `pnpm --filter agent package`, not `pack` (`pnpm pack` is a built-in pnpm command).
- Dev-only env for an unpackaged run: `LK_AGENT_SERVER_URL`, `LK_AGENT_WEB_URL`, `LK_AGENT_USER_DATA` (the e2e test uses them; packaged builds ignore them).
- Open for later phases (from the security review):
  - M2 (before Phase 10): device mode is per employee, not per computer. An employee marked COMPANY_MACBOOK who also signs in on a personal computer gets COMPANY_MACBOOK there too. Phase 10 must only restrict when the mode is COMPANY_MACBOOK and the agent runs on macOS (ARCHITECTURE §9), and should consider an owner-set mode per device. Needs a decision then.
  - L5 (Phase 12): the owner cannot sign out one lost laptop (only deactivate or reset the password), and there is no cap on devices per employee.
  - L6 (accepted): the agent reports its own version, and an employee could pull their own token out of the keychain and script heartbeats. Neither is a security control.
  - L7 (Phase 10): Windows `tasklist /v` reads window titles to know which processes have a window. The parser drops them; keep it that way.
- Seen while testing: Electron must not inherit `ELECTRON_RUN_AS_NODE`, which VS Code's terminal sets; the dev script and the e2e test remove it.

**Added 2026-10-21: Start day / End day** (asked by the user after Phase 8)
- Decided with the user:
  1. **Start day:** logging in (web or agent) no longer starts the work session; the timer starts only when the employee presses Start day. This replaces PRD E-1 ("Login starts the session automatically"); docs/PRD.md was not edited (CLAUDE.md), so update E-1 there when you want.
  2. **End day** stops work, shows "You ended your day at … Today you worked …", and the agent stops asking "Start work?" until tomorrow. It stays running and signed in.
  3. After End day the employee may **Start work again** (with a confirm).
  4. The owner sees a new status **Day ended** (grey) until India midnight; no beep or alert.
  5. Buttons in the agent (tray + window) and on the web My Day page.
- Server:
  - Migration `20261021090000_work_day_end`: session end reason `END_OF_DAY` and table `work_day_ends` (user, IST day, ended_at; unique per user and day). No past session is rewritten.
  - `POST /sessions/end-day` (employee, also with the agent's device token) closes the open session as END_OF_DAY and records the mark. It also works on a break, refuses before any work today (409 `DAY_NOT_STARTED`), and changes nothing when already ended.
  - `services/day-status.ts` (pure): NOT_STARTED / WORKING / PAUSED / ENDED.
  - `day` is in `GET /reports/hours/today` and `GET /agent/config`.
  - Live status `DAY_ENDED` (`live-status.ts`): End day today and nothing ran after it.
  - `session:changed` is sent on End day too.
- Web:
  - My Day buttons by day state, with confirm dialogs for End day and Start work again and the day summary.
  - Login no longer calls `/sessions/start`.
  - Live/Overview: a "Day ended" count card and badge; "Ended the day" in session lists.
- Agent:
  - Sign-in starts nothing.
  - Home screen and tray by day state: Start day, Stop/Resume, End day and Start work again (both ask first), the summary after End day.
  - The start prompt reads "Start your day?" or "Start work?" and never appears after End day.
  - A Stop/End day on the web shows up at the next sync.
  - Heartbeats are never stamped before the session's start. This fixes a first heartbeat being ignored because the server-clock offset is measured a few ms low.
- Tests:
  - server 368: `day-status.test.ts` 4, live-status +2, sessions +4 for End day, RBAC/device route lists;
  - agent 65: End day, web End day, refused before start, "Start your day?" prompt, beat time not before start;
  - web 108; Playwright 25: onboarding now does Start day → … → End day → owner Live "Day ended" → Start work again; agent spec adds Start day, End day and Start work again on the agent, mirrored on the web.

## Phase 9 — Face scan, idle detection and verification (done 2026-10-23)
**Decided with the user**
1. (2026-10-22) **Background work** (PRD Q7): average CPU of 40% or more over the last 2 minutes, or a render/export program running (ffmpeg, Adobe Media Encoder, aerender, DaVinci Resolve, Blender, HandBrake). Dev tools are not on the list.
2. (2026-10-22) **Screen locked** at check time: NO_ACTIVITY ("screen locked") without opening the camera.
3. (2026-10-22) **One alert per absence:** after a failed check no new check runs until the employee answers "Are you there?". Heartbeats say AWAY meanwhile; the next check is one full interval after the answer.
4. (2026-10-23) **Face library: @vladmandic/human** (spike: docs/FACE_SPIKE.md). Starting thresholds 0.75 for match and for duplicates (normalised distance; webcam: the same person 0.47-0.65, another person 0.89+).
5. (2026-10-23) **Glasses:** "I sometimes wear glasses at work" scans twice and stores both looks; a check passes when either matches.
6. Defaults in the approved plan:
   - A duplicate face cancels the invite code (generic message; the owner's security alert names the matched employee).
   - Re-scan codes are entered on the web Profile page; the agent links there.
   - The activity window is the employee's idle interval.

**Built**
- **Spike** (`spike/face/`, gitignored): Human vs face-api in Chrome and Electron 44, with a fake camera and the user's webcam. Results and the decision are in docs/FACE_SPIKE.md.
- **packages/face** (`@lk/face`, new; dependency `@vladmandic/human` 3.3.6, a candidate listed in ARCHITECTURE §1):
  - `FaceEngine` with the Human engine. It is lazily imported; warm-up runs on a blank canvas because the built-in warm-up fetches a `data:` URL that the CSP blocks.
  - A stand-in engine for e2e builds only.
  - Frame quality (one face, size, brightness, sharpness), building a look (5 frames, averaged, consistency check), the profile photo (square crop, at most 512 px, JPEG quality stepped down until under 200 KB), camera open/stop with plain error messages, presence summary.
  - `scripts/copy-models.mjs` copies the 9 MB of models into `public/models` of the web and agent (gitignored; run by `dev`/`build`).
- **Shared:** `schemas/face.ts`:
  - `FACE_MODEL_VERSION`, 1024-number descriptors, 1-2 looks, `ProfilePhotoSchema`;
  - the distance maths shared by browser, agent and server.
  The register and re-scan bodies carry `profilePhoto` (template and photo together or neither). Agent config gains `face` (`enrolled`, `needsRescan`, `matchThreshold`, `templateRev`) and `backgroundWork`. The idle event takes `screenLocked` and `employeeAckAt`; `Alert` has `employeeAckAt`; `Employee` has `faceEnrolledAt`, `faceModelCurrent`, `hasProfilePhoto`.
- **Server:**
  - Migration `20261023164653_face_photo`: `users.profile_photo_at` and the table `profile_photos` (AES-256-GCM, associated data `photo:<user id>`).
  - `lib/jpeg.ts` checks the photo (JPEG markers, at most 512x512 and 200 KB) and strips EXIF/APPn/comment segments.
  - Templates hold up to 2 looks (encrypted, user id as associated data).
  - Duplicate-face check against active employees of the same model version, inside the enrolment transaction under an advisory lock:
    - registration: the code is revoked, audit row, generic 409 `FACE_REJECTED`, owner `security:alert` DUPLICATE_FACE;
    - re-scan: the code is used up, the same alert.
  - `GET /employees/:id/photo` (owner, `no-store`).
  - `GET /agent/face-template` (the agent's device token only; null for another model version or a template that does not decrypt).
  - `POST /agent/idle-events/:id/ack` (own alerts only; the answer time is kept between the alert time and now).
  - Deactivation deletes the photo.
  - `configRev` covers the face settings, so a re-scan reaches the agent at the next sync.
  - Env: `FACE_ENROLLMENT_REQUIRED` now defaults to true, plus `FACE_MATCH_THRESHOLD`, `FACE_DUPLICATE_THRESHOLD`, `IDLE_CPU_PERCENT`.
- **Web:**
  - `FaceCapture`: models load first, then the camera, with a "Camera on" label. Guided poses with live hints, the glasses option, photo review with Use/Retake (a retaken photo must match the scanned face), clear messages for a blocked or busy camera or no camera. The camera is stopped on every exit.
  - The logic is a pure reducer, `faceCaptureState.ts`.
  - Registration step 4 uses it, and Finish stays disabled until the scan is done when the scan is required.
  - Profile: "Face re-scan" card (code → scan → upload).
  - Owner Employee page:
    - the profile photo (fetched with the owner's token, shown from a temporary URL);
    - face status with the date, and a re-scan hint for an older model;
    - "Issue face re-scan code" enabled.
  - Alerts show "(screen locked)" and "… answered 'Are you there?' at …".
- **Agent:**
  - `idle/decide.ts`: `decideIdleCheck` as in ARCHITECTURE §5, plus the screen-locked rule.
  - `idle/background.ts`: CPU window from `os.cpus()` and the program list. No `systeminformation` dependency was needed.
  - `idle/schedule.ts`.
  - OS adapters: `processNames()` (`ps -axco comm=` / `tasklist /fo csv /nh`, names only) and `cpuTimes()`.
  - `main/camera-check.ts` is the check window. It is small, frameless, always on top (also over full-screen apps) and shown before the camera opens; it is the indicator. It loads the models first, takes 5 frames in about 3 s, reports only {cameraAvailable, facePresent, score} and is destroyed. Timeout 50 s.
  - On macOS the camera permission is asked only from the camera test, never during a scheduled check.
  - The permission handler allows media (video only) only for the check page.
  - Agent core:
    - checks every interval while working;
    - beep plus "Are you there?" on top, AWAY heartbeats until answered (Stop and End day answer it too);
    - `idle-events.json` queue (offline-safe; an answer given offline travels with its event);
    - the template is cached with safeStorage and deleted on sign-out;
    - the last check time and an unanswered prompt survive a restart.
  - First-run "Camera test" card. Face notices ("not enrolled" / "needs a re-scan" with "Open my profile").
  - Tray: "Camera on: presence check", "Are you there? I'm here", and the dev-only "Run presence check now (dev)".
  - macOS `NSCameraUsageDescription`.
- **Build guard:** `scripts/check-no-fake-face.mjs` runs after the web and agent builds. It fails if `VITE_LK_E2E` is set or the e2e stand-in engine is in the output.
- **Tests:** 725 unit tests (shared 77, face 14, server 391, web 125, agent 118), all passing.
  - server `routes/face.test.ts` 16 (duplicate on both looks, deactivated employee not a duplicate, bad photo, model version, photo endpoint RBAC and deletion, device-only template, ack own-only and clamped, configRev after re-scan), `lib/jpeg.test.ts` 6, the log-leak test for face data, RBAC lists;
  - agent: `decide.test.ts` (all 320 input combinations), background 6, schedule 3, event queue 5, pages 3, core +20 idle-check flows;
  - web: capture reducer 10, wizard face 5, `apiGetBlob` 2.
- **Playwright:** 33 passed, 1 skipped by design.
  - `face.spec`: duplicate refused, owner alert acknowledged, owner sees the photo; blocked camera; Profile re-scan and a used code; a production build has the real library and no stand-in.
  - `onboarding.spec` does the face step.
  - `agent.spec` has a new test with the **real face library in Electron** and Chromium's test camera: Run check → "Are you there? Nobody could be seen at the camera" → owner alert → I'm here → the owner sees the answer.
  - The e2e server now requires the face scan; API-made employees send a stand-in face.
- **Reviews:**
  - security-reviewer: no Critical or High. Fixed: M1 (a retaken photo must match the scan), M2 (build guard), M3 (indicator over full-screen apps and shown before the camera opens), L2 (template for device tokens only), L3 (EXIF stripped), L4 (answer time clamped), L5 (duplicate check under a lock in the transaction), L6 (web "Camera on" while loading), L10 (old-model template not served; empty media-types refused).
  - code-reviewer fixed:
    - Must-fix: lint; a scheduled check that could wait forever for the macOS permission dialog.
    - Should-fix: check timeout under the "agent not running" limit; model version from the agent's own constant and an explicit `needsRescan`; a template download error never shows Offline; the re-scan card after a refusal; the duplicate check in the transaction; a stale photo flag; prompt and schedule survive a restart; the check page's error handling.
    - Nice-to-haves: Stop/End day answer the prompt; the clock restarts with a new session; the program list cached 60 s; the offline wording on the prompt; the photo URL made and dropped in one effect.

**Deviations from the plan**
- The photo bytes are in their own table `profile_photos`, not in a `users.profile_photo` column (ARCHITECTURE §4): the user row is read on every request and must stay small.
- Two looks per employee (glasses decision), so `FaceTemplateSchema` is `{ modelVersion, descriptors[1..2] }`, not one descriptor.
- The duplicate check returns 409 `FACE_REJECTED` with "Registration could not be completed. Please ask the owner for help.", not the invalid-code message.
- The first-run camera test is a card on the agent's home screen, not a separate screen; it can be skipped.
- The agent has no capture UI: re-scan happens on the web Profile page (approved default).
- New endpoint and config fields: listed above under Built (Shared and Server).
- `.env`: your local `FACE_ENROLLMENT_REQUIRED` was changed from false to true (no other value touched). New keys `FACE_MATCH_THRESHOLD`, `FACE_DUPLICATE_THRESHOLD` and `IDLE_CPU_PERCENT` use their defaults until you run `pnpm env:setup --add-missing`.
- One agent e2e assertion ("Agent running" on the web) now allows 40 s: if the page loads just before the first heartbeat lands, the badge appears at the next refresh. This race predates Phase 9.
- Known limitations (see docs/FACE_SPIKE.md and ARCHITECTURE §12):
  - a printed photo can pass;
  - the second (glasses) look is not tied to the first, so someone could enrol another person as their second look; the owner sees only one photo.
- Open for later:
  - security L7: checks run exactly every interval and a renamed program can count as background work. Random timing (±25%) and showing why a heartbeat counted as active need your decision.
  - L8: the owner is not notified of a successful re-scan (audit only).
  - L9: the check window shares the main preload (main-process sender checks refuse it); a separate preload in Phase 12.
  - Code-review nice-to-haves: cancel a check when the laptop sleeps; the CPU sample right after a check includes the model load.
- `spike/face/` (demo photos, test clips, ~100 MB) stays on this laptop only; delete it when you no longer need to re-run the spike.

## Phase 10 — Restricted mode (done 2026-12-08, Mac checks pending)
Guide for setup, rollout and emergencies: docs/RESTRICTED_MODE.md.

**Decided with the user (2026-12-08)**
1. **No spare Mac yet:** built and tested on Windows; every real Mac check is under "Manual checks pending".
2. **Which Mac is restricted (closes Phase 8 security M2):** the admin setup script writes a root-owned marker naming the employee's macOS account. Blocking needs all of these:
   - the employee set to COMPANY_MACBOOK;
   - macOS;
   - a valid marker;
   - the logged-in macOS account is the one in the marker;
   - the owner's mode On;
   - the Mac set up with `--enforce`.

   On any other computer nothing is restricted and the owner gets a device-mismatch alert.
3. **Agent not running → no websites** for the employee's macOS account (fail-closed). The admin account and the login window are not affected.
4. **Consent v3** (`2026-12-v3`) adds: "On a company MacBook, while you are signed in to the desktop agent, the names of apps and websites that are not on the allowed list (never what you do in them) are reported to the owner, also while the list is only being tested and nothing is blocked." (wording made exact after the security review: learn mode reports items that are not on the list, and only while signed in.)
5. Defaults in the approved plan:
   - one mode for all company MacBooks (Off / Learn / On), starting at Learn; On is refused while no app or no website is enabled (409 `ALLOWLIST_EMPTY`), and the last enabled one cannot be removed while On;
   - a disallowed app gets a notice, SIGTERM after 30 s and SIGKILL 5 s later (5 s if reopened within 10 min);
   - always allowed: the agent, macOS internals, System Settings, helpers inside an allowed app, the server and web hosts, localhost;
   - allowed apps must run from `/Applications` or a system folder;
   - IP-address sites refused unless they are the server's;
   - tamper and mismatch alerts beep, toast and push; blocked attempts are only listed and kept 90 days;
   - the setup script defaults to log-only; port 28100;
   - Antigravity is not in the default list until its bundle id and websites are confirmed.

**Built**
- **Shared** (`schemas/restriction.ts`):
  - modes, allowlist entries and bodies, the bundle-id check;
  - `normalizeDomain()` (scheme, path, port, `*.` and trailing dot removed; IDN to punycode; at least one dot);
  - agent policy `{ mode, apps, domains }` in `AgentConfig.restriction` (null for everyone else, and for an older server's config); the always-allowed server and dashboard hosts come from the agent's build config;
  - the agent report (status, ≤ 20 tamper events with a local id, ≤ 200 attempt counters per IST day);
  - tamper kinds and labels, `RESTRICTION_STATE_LABELS`;
  - `Alert` kind `TAMPER` with `tamperKind` and `deviceId`; `DeviceView` gains `companySetup`, `restrictionState`, `restrictionReportedAt`;
  - the owner socket event `tamper:alert`;
  - consent v3.
- **Server:**
  - Migration `20261208093229_restricted_mode`:
    - `restriction_settings` (one row, check `id = 1`);
    - `allowlist_entries` (unique kind + value);
    - `blocked_attempts` (unique device, kind, value, IST day, blocked);
    - `tamper_events` (unique device + local id);
    - `alerts.tamper_kind`, `alerts.device_id` and the `TAMPER` alert kind;
    - `devices.company_setup`, `restriction_state` and `restriction_reported_at`.
  - Seed: the settings row (Learn; On since the follow-up below) and the default list (`lib/default-allowlist.ts`), only when the settings row is missing, so deleted entries are never re-added.
  - Owner endpoints, each change audited:
    - `GET/PATCH /restriction`: mode, lists, always-allowed items and the company-MacBook device summary;
    - `POST /allowlist` (409 `ALLOWLIST_EXISTS`), `PATCH/DELETE /allowlist/:id`;
    - `GET /blocked-attempts?days=7|30&employeeId=`, grouped by item with the employees, count, last seen, blocked or would-be-blocked, and whether it is allowed now.
  - Agent config: `restriction` only for COMPANY_MACBOOK on a macOS device (rule 5 on the server). The policy is in `configRev`, so an owner change reaches agents at the next sync.
  - `POST /agent/restriction-report` (device token only):
    - limited to 60 per device per 15 min, counted before any await;
    - status saved on the device row;
    - device mismatch (Windows or another OS, no setup, another macOS account) alerts at most once a day per computer;
    - tamper events are stored once per local id; an open alert of the same kind on the same computer within 15 min absorbs repeats;
    - attempt counters are upserted with the larger count, so a retried report never double counts;
    - app and host names are never logged (tested).
  - TAMPER alerts go to the owner as `tamper:alert` and push ("Rahul: website blocking settings were changed …"); the Alerts list filters by kind.
  - Retention: blocked attempts after 90 days and tamper events after 6 months, in the hourly prune.
- **Web:**
  - New owner page **Access rules** (`/owner/access-rules`, in the menu and on More):
    - mode switch with a confirm for On, plus the device summary;
    - apps (name + bundle id, with the `osascript` hint) and websites: add, turn off/on, remove;
    - the always-allowed list;
    - blocked apps and websites (7/30 days, employee filter, "Blocked" / "Would be blocked" / "Allowed now", one-tap **Allow**);
    - the last company-MacBook alerts with Acknowledge.
  - Employee page: "Restricted mode: …" line per device, and company-MacBook alerts when the employee is COMPANY_MACBOOK.
  - Alerts page: "Type" filter; TAMPER alerts labelled "Company MacBook".
  - `tamper:alert`: sticky toast with a beep and a link to Access rules.
- **Agent** (`src/enforcement/`):
  - `decide.ts`: pure `decideRestriction()`.
  - `machine.ts`: reads the marker; the folder and file must be owned by root, not group/world-writable and not links.
  - `site-rules.ts`: domain and subdomain matching.
  - `proxy.ts`: local HTTP/CONNECT proxy on 127.0.0.1 with Node `http`/`net`, no new dependency, no certificate interception:
    - loopback clients only, refuses loops back to itself;
    - connection cap and idle timeouts;
    - escaped 403 page;
    - hop-by-hop headers removed.
  - `app-guard.ts`: warn → SIGTERM → SIGKILL state machine (essentials, nested bundles, path rule, reopen window, list changes during the grace period).
  - `tamper.ts`: two `scutil --proxy` misses in a row → one PROXY_CHANGED per incident.
  - `outbox.ts`: disk queue `restriction-outbox.json` (latest status, ≤ 100 tamper events, ≤ 500 counters).
  - `os.ts`: macOS adapter (`ps`, `plutil`, `scutil`, `stat /dev/console`) and a fake.
  - `controller.ts`: own timers (evaluate every 5 s, app check every 3 s), outside AgentCore's queue. It starts at app start with the cached rules (`restriction.json`) and reports SETUP_REMOVED, PROXY_PORT_TAKEN (retries every 10 s), PROXY_CHANGED and APP_NOT_CLOSED.
  - Block notice window (`main/block-notice.ts`, `renderer/notice.html`): not focusable, own CSP, sender checks; at most one website notice per 30 s.
  - AgentCore passes `config.restriction` to the controller and sends the report on sync, at sign-in and before sign-out. A refused report is dropped; an offline one waits.
  - Tray and home screen: "Restricted mode: on / log only / log only (dry run) / off / waiting for the rules / not used on this computer". Quit asks first while the website filter runs.
- **Mac scripts** (bash 3.2, full program paths, `--print` changes nothing, each step asks y/N; never run by Claude):
  - `scripts/mac/restricted-setup.sh --user <name> [--port] [--enforce]`: refuses admins, the admin running it and system accounts; writes the marker, installs the helper and the LaunchDaemon `com.leaderskey.proxyguard`.
  - `scripts/mac/proxy-guard.sh` (root, every 15 s and on network changes): sets the web and secure web proxy to 127.0.0.1:28100 only while the employee's account is on screen; otherwise turns off only its own entries; logs changes only.
  - `scripts/mac-unblock.sh`: removes the helper and the setup and turns the proxies off on every network service. It works without the agent.
- **Tests:** 930 unit tests (shared 120, face 14, server 416, web 138, agent 242), all passing.
  - shared `restriction.test.ts` 43;
  - server `routes/restriction.test.ts` 22 (CRUD, audit, mode guard, policy only for COMPANY_MACBOOK on macOS, configRev after an edit, device-only report, rate limit, folding, local-id retry, larger count wins, mismatch cases incl. a non-company employee on a set-up Mac, attempts only from a restricted Mac, the 300-item cap, late tamper events, grouped attempts, prune, no names in logs), seed +1, plus RBAC lists;
  - agent: decide 7 (every input combination plus the block invariant), proxy over real loopback sockets 13, app guard 18, controller 22, outbox 9, machine 6, site rules 6, tamper 5, parsers 7, scripts 19 (`bash -n`, full paths, `--print`, bash 3.2, admin refused, log-only default, safe install, a broken setup releases the proxy, unblock steps), notice text 3, core +8;
  - web: Access-rules helpers 11, `tamper:alert` effects 2.
- **Playwright:** 38 passed, 1 skipped by design (the production-build check runs once, on desktop).
- **Live check on this laptop** (`LK_AGENT_DEV_PRETEND_MAC=1` with a test setup file, no system settings touched): the real Electron agent's filter listened on 127.0.0.1:28100, passed `curl -x` traffic while waiting for rules (200), and refused a plain request and a loop via `127.1` (400).
  - `access-rules.spec` (desktop and phone): add an app and a site, Learn → On with the confirm, a device-token report with a tamper event and a blocked site, toast and beep, employee filter, Allow, Acknowledge, back to Learn; a Windows device's mismatch alert under Alerts > Company MacBook.
  - `agent.spec`: a COMPANY_MACBOOK employee on the Windows agent sees "Restricted mode: not used on this computer" and the owner gets the mismatch alert.
- **Reviews:**
  - security-reviewer: no Critical. Fixed:
    - H1, partly: an allowed app started with its own proxy switches (`--no-proxy-server` …) is closed when On and reported as PROXY_CHANGED; `*.local` and `169.254/16` were taken off the bypass list. The rest is listed under Known limitations.
    - M1: a missing or broken setup file turns our proxy entries off instead of leaving every account without websites (the port now comes from the LaunchDaemon).
    - M3: allowed apps must run from `/Applications`, `/System/Applications`, `/System/Library` or the Cryptexes volume (not `/System/Volumes/Data/…`); macOS internals no longer include `/usr/local`.
    - M4: a non-company employee on a set-up Mac's restricted account raises a device-mismatch alert.
    - M5: each tamper event and its alert are written in one transaction.
    - M6: with a dev test marker the agent never reads apps or closes them, even on a real Mac.
    - M7: attempts are counted only while an employee is signed in with the current consent; the consent sentence now says items not on the list are reported, also in Learn mode.
    - M8: attempts are stored only from a really restricted company Mac, at most 300 different items per Mac per day.
    - L1: sign-out keeps unsent tamper events. L2: the forwarded Host is the judged host, `*.localhost` goes to 127.0.0.1, loops by any spelling are refused, an odd upstream answer cannot crash the agent. L4: the helper is installed by rename, only from a folder nobody else can change; the user name is made exact; a Guest account warning.
  - code-reviewer fixed:
    - Must-fix: an unreadable Info.plist (plutil timeout) no longer closes allowed apps; the report transaction; `sudo /bin/bash` in docs and scripts (and the scripts are committed executable).
    - Should-fix: helper and agent agree on a broken setup (M1 above); no false PROXY_CHANGED without a network or after sleep; a website notice never hides an app's countdown and shows once per site per 10 minutes; no Allow button for apps without an app id or outside `/Applications` (the page says why); the invalid UTF-8 byte; these PROGRESS corrections.
    - Nice-to-haves: tamper events kept 30 days back instead of 12 h, folding by server time; `.APP` bundles; the "Restricted mode" line hidden on personal employees' laptops; `stop()` waits for a running check; `restriction` defaults to null; seed test for the default list.
  - Not done (open): a 400 on a report still drops the whole report (the agent builds reports from its own checked data); `proxyOk` is reported but not stored or shown; CONNECT to any port of an allowed site; one-tap Allow trusts the app name the agent sent (the app id is shown under it).

**Deviations from the plan**
- Tamper events have their own table `tamper_events` (raw log, idempotent by the agent's local id, kept 6 months) in addition to TAMPER alerts. Without it a folded repeat or a retried report could not be told apart.
- The root helper (LaunchDaemon) keeps the proxy set; the agent never runs `networksetup` (a standard user cannot).
- The agent keeps the server's rules in `restriction.json` next to the outbox, not in `agent.json` prefs.
- WAITING (a company Mac that has never received rules) passes everything through: nothing is blocked before the server has confirmed the employee is COMPANY_MACBOOK.
- The report is also sent at sign-in, so a mismatch shows within seconds.
- The plan's in-memory cache of the policy was not built: a company-Mac heartbeat reads it from the database (3 small queries), which is fine for 16 employees.
- Tamper events are taken up to 30 days late (listed quietly), not only 12 h like heartbeats: evidence from a laptop that was offline over a weekend is kept.
- Blocked attempts are stored only from a company Mac that is really restricted (COMPANY_MACBOOK, macOS, setup marker, the listed account) and capped at 300 items per Mac per day.
- The device-mismatch label is "Company MacBook setting does not match this computer"; it also covers a non-company employee on a set-up Mac.
- Dev-only `LK_AGENT_DEV_PRETEND_MAC=1` runs only the website filter on Windows (no system settings, no app closing), and `LK_AGENT_MACHINE_FILE` points at a test marker. Both are ignored in a packaged agent.
- Known limitations (docs/RESTRICTED_MODE.md §7):
  - without MDM an admin can switch it off (detected and reported);
  - programs that ignore the system proxy (most Terminal tools, Docker, VPNs) are not website-filtered;
  - while signed out the employee could edit the agent's own rule files until the next sign-in;
  - up to 15 s after switching macOS accounts;
  - Apple services need their domains added;
  - plutil reading the JSON marker and Node `fetch` ignoring the system proxy must be confirmed on a Mac.

**Follow-up (2026-12-08, after commit f488af8): decided with the user**
1. **Only during a work session**, on company MacBooks too: apps are closed and websites refused only between Start day and Stop / End day. On a break, before Start day, after End day and while signed out nothing is restricted, counted or watched. If the agent is quit, websites still stop on that Mac (decision 3 above stands).
2. **On from the start, no learn period.** The seed creates the mode as On. Learn stays available on Access rules, and the setup script still defaults to log-only (rule 6: dry-run); employees' Macs are set up with `--enforce`.
3. **Default list:** the hosting domains (`vercel.app`, `railway.app`, `githubusercontent.com`) and Terminal stay. Added Google search (`www.google.com`, `www.google.co.in`, `gstatic.com`; not `google.com`), PowerPoint (`com.microsoft.Powerpoint`), WhatsApp (`net.whatsapp.WhatsApp`, `whatsapp.com`, `whatsapp.net`) and the Microsoft sign-in and Office web sites (`microsoft365.com`, `office.net`, `officeapps.live.com`, `onedrive.live.com`, `sharepoint.com`, `login.live.com`, `msauth.net`, `msftauth.net`). Excel was already on it.
4. **Employees' own laptops (Windows and macOS)** will be restricted during work sessions too, as its own phase: CLAUDE.md rule 5 and PRD A-6/A-7 updated with the user's approval; Phase 10b added to docs/BUILD_PLAN.md. Not built: nothing is restricted on personal laptops until that phase and new consent terms.
5. **Consent v4** (`2026-12-v4`): restriction and reporting only during a work session; "your own laptop is not restricted; if that changes you will be asked to accept new terms first" replaces "never restricted".

**Built**
- Agent: `decideRestriction` takes `working` and returns the new state `PAUSED` (filter passes everything; no logging, blocking or tamper watch). AgentCore tells the controller from its one state setter (screen `home` and an open session), so Start, Stop, End day, a session ended on the web, sign-out and restart are all covered. A break cancels an app countdown and closes its notice; after the break the app gets the full 30 s again. Tray: "Restricted mode: paused (no work session)".
- Shared and server: `PAUSED` state and label; the Access rules device summary counts "not in a work session"; the owner page's help text says "during a work session".
- Seed starts On; default list extended (with a test that every default is valid and `google.com` is not on it).
- Tests: unit 937 (shared 120, face 14, server 419, agent 246, web 138). New: decide (working in every combination; never logs or blocks outside a session), controller (paused: nothing blocked, closed or counted; a break cancels a countdown), AgentCore (Start, break, Resume, End day, sign-out; a session stopped on the web; restart), default list, server summary; e2e access-rules starts On.

## Phase 10b — Restricted mode on own laptops (done 2026-12-09, test-account checks pending)
Guide: docs/RESTRICTED_MODE.md section 9.

**Decided with the user (2026-12-08)**
1. **Build now, everything Off.** A new owner switch "Own laptops: Off / Log only / On" starts Off; nothing on an own laptop changes until the owner switches it and the employee accepted consent v5.
2. **All employees, no per-employee setting** (replaces BUILD_PLAN's "a new owner-only setting per employee"): every Windows or macOS computer that is not a set-up company MacBook takes the own-laptop path. The user said the consent form is accepted.
3. **One shared list:** websites and Mac bundle ids are shared with the company MacBooks; a new "Allowed Windows apps" list (program file and optional publisher). The main Off / Learn / On switch also caps own laptops.
4. **Agent quit or crash during a session:** normal internet comes back and the owner gets an alert (AGENT_CLOSED).
5. Defaults in the approved plan:
   - what applies on an own laptop is the stricter of the main switch and the Own laptops switch, and Off until the employee accepted the current consent (`2026-12-v5`);
   - COMPANY_MACBOOK keeps its meaning (a set-up Mac, fail-closed); device-mismatch alerts unchanged;
   - the proxy is put back at Stop, End day, sign-out, Quit and Off, only if it still points at the filter;
   - a development agent never changes the system proxy or closes apps unless `LK_AGENT_DEV_OWN_SYSTEM=1` (test accounts only).

**Built**
- Shared: allow-list kind `WIN_APP` (lowercase `.exe` name, optional publisher), `effectiveOwnMode`, policy `ownMode` and `windowsApps`, status `scope` (COMPANY / OWN), tamper kinds `AGENT_CLOSED` and `PROXY_NOT_SET`, attempt `publisher`, own-laptop device summary, consent v5.
- Server: migration `20261208210000_own_laptops` (`own_mode` default OFF, `windows_defaults_added`, `WIN_APP`, `publisher` on entries and attempts, `devices.restriction_scope`). The policy goes to every employee's agent on macOS or Windows; PATCH `/restriction` takes `ownMode` (On refused while a list is empty; audited); WIN_APP entries; own-laptop attempts stored only while their own mode is not Off; AGENT_CLOSED / PROXY_NOT_SET alerts beep, toast and push; the seed adds 12 default Windows apps once (publishers read on this laptop where available).
- Agent:
  - `decide.ts`: company path (marker names this macOS account) or own path (`ownMode`, work session, dev lock → DRY_RUN, `systemProxy`).
  - Windows: a long-running PowerShell helper (`win-helper.ps1`, script sent on stdin, JSON lines) lists windowed programs with path, reads Authenticode signers (cached), checks allowed browsers for proxy switches, and reads, sets and restores the per-user WinINET proxy (`InternetSetOption`, no admin). Apps are closed with `taskkill /PID`, then `/F /T`.
  - Crash safety on Windows: the helper starts a guard (`win-unblock.ps1 -WaitForPid`) that puts the proxy back about 2 s after the agent ends, a HKCU RunOnce entry covers a restart, and the agent restores again at its next start and reports AGENT_CLOSED at the last time it was alive.
  - Personal Mac: the Phase 10 app guard and `networksetup` as the employee on every enabled service, with a detached `/bin/sh` watcher; a refusal raises PROXY_NOT_SET once per session.
  - `own-proxy.ts` (state file, backup, recovery), `system-proxy.ts`, `app-source.ts`, the controller on both platforms (PROXY_CHANGED after two misses then reapply, PROXY_PORT_TAKEN, apps closed only while still blocking), Quit flow (AGENT_CLOSED, report sent within 3 s, proxy restored, then exit).
  - Window and tray say "… on this laptop"; the Quit question says the owner is told.
- Web: Access rules has the Own laptops card, "Allowed Windows apps" with an add form (program file, publisher, how to find both), Allow for Windows apps (with the publisher), kind and publisher in blocked attempts, new texts; the Employee page shows the restricted-mode line and alerts for every employee ("company MacBook" or "own laptop"); device-type hints and "Restricted mode" labels updated.
- Scripts: `scripts/win-unblock.ps1 [-Print]` (no admin; restores from the agent's backup or turns our proxy off; removes RunOnce), `scripts/mac-unblock.sh --own`.
- Docs: RESTRICTED_MODE.md section 9, ARCHITECTURE §9, MANUAL_TASKS Phase 10b, `.claude/rules/agent.md`, README consent version.
- Tests: unit 1084 (shared 140, face 14, server 440, agent 343, web 147). New: shared (exe names and publishers, `effectiveOwnMode`, policy, status scope, new tamper kinds, consent v5), server (own switch and its guards, policy per device mode × OS × consent, `configRev`, WIN_APP entries, own-laptop attempts with publisher, AGENT_CLOSED alert and push, summary, seed twice), agent (decide in every combination, Windows verdict and parsers, helper client with a fake child, OwnProxy, controller on Windows and a personal Mac with fakes, quit report, the Windows scripts parsed and `-Print` run on Windows, a live guard that leaves when the settings file is removed), web (`accessRules` helpers). Playwright: 41 passed, 1 skipped (a face check that runs on desktop only). New: Access rules with the Own laptops switch, a Windows app with publisher, an own-laptop report with Allow and the agent-closed alert (desktop and phone); a Windows sign-in gets own-laptop rules Off; the real development agent with Own laptops On only logs during a session and leaves the Windows proxy registry values unchanged.

**Reviews (security-reviewer and code-reviewer, 2026-12-09), fixed**
- The filter could stop while the laptop's proxy still pointed at it (putting the settings back failed at a break): it now keeps running, passing everything, until they are put back; a filter that stops listening during a session puts the settings back at once.
- Hidden guard processes piled up (one per helper restart): one guard per agent process (named mutex), it waits before compiling anything and leaves as soon as the agent put the settings back; it is started like the helper (`-Command`, so a script execution policy cannot stop it), the helper waits for its "watching" signal, and the agent re-checks it every minute.
- RunOnce is required before the proxy is set (restart or sign-out during a session).
- A failed re-apply after PROXY_CHANGED is retried at every check; a failed turn-on whose put-back also failed is no longer taken for tampering and is retried (with the safety nets armed again).
- A damaged `own-proxy.json` (cut short) now turns the proxy off if it still points at the filter.
- Personal Mac: the proxy is the whole Mac's, so it is put back while another account is on screen; the watcher also handles "no saved copy" and turns the setup script and auto-discovery back on, and so does the agent's next start.
- Windows: a program that hides in the tray when asked to close is ended 5 s later (`taskkill /F` with a name filter); `/T` is no longer used; folders under `C:\Windows` that any user can write to are not "part of Windows"; a signature check without an answer is retried after a minute, alone, and counts as not signed after two misses.
- The Mac setup marker is no longer read on Windows (every file looks root-owned there); quitting holds up the quit only when an own laptop needs it (never a macOS logout otherwise); start and stop no longer race at quit; a new session tries the proxy at once; AGENT_CLOSED says when the agent was last seen; block page and notices say "during work sessions" instead of "on this company MacBook".

**Reviews, left as documented limitations** (docs/RESTRICTED_MODE.md section 9): Stop / End day need the server; Windows shutdown or sign-out during a session raises AGENT_CLOSED at the next start; one filter port per computer; a development build only logs; antivirus may flag the hidden PowerShell helper; the server trusts the agent that attempts were in a session. (Consent v5 was approved on 2026-12-09, and the switch now starts On: see the change below.)

**Deviations from the plan**
- No per-employee setting (decision 2 above), so BUILD_PLAN's "an employee without the setting is never restricted" is covered by the Own laptops switch: Off (the default) restricts nobody's own laptop.
- An employee who is not set to Company MacBook and signs in on the restricted account of a set-up Mac is now restricted like that Mac's employee (before: nothing, plus a mismatch alert). The mismatch alert still comes.
- Phase 8's "quitting the agent raises no alert" no longer holds on own laptops while restricted mode logs or blocks in a session (AGENT_CLOSED, decision 4). Company MacBooks still raise none.
- The PowerShell helper is not detached as planned: Windows PowerShell does not run detached (no console). It is a normal child process, and crash safety comes from the guard process it starts (checked live: it outlives the agent's job and exits when the agent ends cleanly).
- Store apps (UWP) show up as Windows' window host (`ApplicationFrameHost.exe` under `C:\Windows`), so they count as Windows and are not closed; their websites are still filtered.
- Antigravity is left out of the Windows list too (not confirmed).
- Live check on this laptop (developer's own account, so read-only): the helper started in about 2 s, listed programs with paths and signers (Google LLC, Microsoft Corporation, Docker Inc), read the proxy, and started the guard; an end-to-end test runs the development agent with Own laptops On and checks that the proxy registry values are unchanged. Setting and restoring the proxy, closing apps and the guard's restore were not run here (rule 6): manual checks below.

**Change 2026-12-09: Own laptops start On.** Asked by the user: "If there is anything Off then turn it on ... as all the consents are taken."
- The seed switches Own laptops On in the same once-only step that adds the default Windows apps, and only when the Mac app, Windows app and website lists each have an enabled entry (the switch itself refuses On otherwise). It never switches it On again, so an owner's later Off or Log only stays. The database column and the server's fallback for a missing settings row stay Off: without a settings row the lists are empty, and On would close every program.
- The seed now prints whether it added the Windows apps and switched Own laptops On.
- Applied to the dev database (migration `20261208210000_own_laptops`, then `pnpm db:seed`): main mode On, Own laptops On, 12 Windows apps.
- Still in force: an employee's own laptop is restricted only during a work session and only after they accept consent v5 in the agent; a development agent only logs (rule 6).
- Consent text comment updated to "approved"; texts that said the switch starts Off changed (Access rules comment, the device-type hint on the Employee page, RESTRICTED_MODE section 9, ARCHITECTURE §9, MANUAL_TASKS, BUILD_PLAN).
- Nothing else was Off: the main switch was already On; the company Mac setup script's log-only default without `--enforce` and the development agent's lock are safety rules (CLAUDE.md rule 6) and stay.
- Tests: unit 1086 (shared 140, face 14, server 442, agent 343, web 147); Playwright 41 passed, 1 skipped. Changed: seed (On after the first seed; an owner's Off survives later seeds; an install with an empty website list stays Off), restriction routes, e2e (Access rules starts On, a Windows sign-in gets own-laptop rules On, the agent shows "paused (no work session)"; the presence test now signs out before the agent closes, because closing it in a session alerts the owner now that own laptops are On).

## Phase 13 — Departments, sub-admins, remove employee (done 2026-12-10)
Client change request of 2026-12-09 (see Decisions); built before Phases 11 and 12.

**Built**
- Data: migration `20261209183158_departments_subadmins`: `departments` (name unique, archived_at), `job_roles.department_id`, `department_managers` (user, department, granted_by, granted_at). Seed (once, safe to run again): Development (frontend, backend, AI, full-stack developer), Graphics (graphic designer), Editing (editor). The seed no longer overwrites a job role's label, so an owner's rename stays.
- Shared: `departments.ts` (department, create/rename/archive, job role move, sub-admin grant, team access, team member); `managedDepartmentIds` on the owner's employee view; `departmentId` on live and alert views; the employee socket events gain the team events and `team:access-changed`.
- Server:
  - Owner: `GET/POST /departments`, `PATCH /departments/:id` (rename, archive only when no active employee is in it, bring back), `PATCH /job-roles/:id` (label, department), `POST /job-roles` with a department, `PUT /employees/:id/sub-admin` (the full list; active employees only; audited `employee.sub_admin_changed` with added and removed). The employee list filters by department.
  - Auth level `'MANAGER'`: an employee with a grant on a non-archived department, read from the database on every request (`request.teamDepartmentIds`). Device routes can never be MANAGER.
  - Team routes (`routes/team.ts`, `services/team.service.ts`): `GET /me/team` for every employee; for sub-admins members (no phone, device mode, face or photo), live board, alerts (idle and restricted mode only; security alerts stay with the owner), open count, acknowledge and acknowledge all. Hours use `/reports/hours?userId`, which now lets a sub-admin read their departments' employees. Anything outside their departments answers 404; an employee without a grant gets 403.
  - "Remove employee" (deactivate) also removes every grant in the same transaction (audit meta `subAdminAccessRemoved`).
  - Realtime: rooms `dept:<id>` and `managers`; live status and idle / restricted mode alerts go to the owner and the department's sub-admins; `team:access-changed` moves the user's open sockets at once (grant, revoke, archive, bring back).
  - Push: sub-admins may subscribe; idle and restricted mode alerts of a department are also pushed to its sub-admins and open `/me/team/alerts`.
- Web:
  - Owner: **Departments** page (menu; under More on a phone): add, rename, archive and bring back, move a job role with a select, add a job role to a department, employee count and sub-admin names per department.
  - Owner, employee page: Department row, **Sub-admin access** card (one checkbox per department; an archived one stays listed while held), **Remove employee** (was Deactivate) and **Bring back** (was Reactivate), confirm text says history is kept.
  - Owner, Employees: department filter and column, status "Removed", a **Removed employees** button and list with **Bring back** (and a reminder to issue a face re-scan code).
  - Sub-admin: **Team live**, **Team alerts** (badge) and **Team hours** in the menu, only while they have access; each page has Live · Alerts · Hours buttons; a member page with their month hours. On a phone the tabs become My Day, My tasks, Updates, Team, More. Beep with "Enable alerts", sticky toasts linking to Team alerts, phone notifications. A revoke shows "No team access" without a reload.
  - Reuse: `components/LiveBoard.tsx` (taken out of the owner's Live page), `UserHoursCard` (taken out of the employee page), `AlertCard`, `SoundPanel` and `PushControls` take a team scope.
- Docs: ARCHITECTURE (data model, API, rooms, RBAC, push), SCREENS (sub-admin phone tabs).
- Applied to the dev database: migration, then `pnpm db:seed` (twice: the second run says "already exist").

**Tests**
- Unit 1115 (shared 140, face 14, server 458, agent 343, web 160). New server tests (`routes/team.test.ts`, `plugins/auth.test.ts`, seed): 403 for an employee without a grant on every team route; a sub-admin sees only their departments' members, live board, alerts and hours, and another department's employee or alert is 404; revoke, archive and removal take effect at the next request; no phone, device mode, face or photo fields; security alerts never reach sub-admins; department CRUD, case-insensitive names, the archive guard, the role move, grants only for active employees; seed twice. Web: department helpers (`lib/departments.test.ts`) and the sub-admin realtime effects.
- Playwright (desktop and 390 px phone), `e2e/departments.spec.ts`: the owner adds a department, adds a job role to it, moves the role to Development and archives the empty department, then grants Development; the sub-admin sees only Development on Team live, gets the idle alert toast, acknowledges it on Team alerts, opens a member's hours; a revoke removes the Team pages at once. Remove → hidden and cannot sign in → Removed employees → Bring back. `phone.spec.ts` opens Departments from More. Full run: 45 passed, 1 skipped (a face check that runs on desktop only).

**Reviews (security-reviewer and code-reviewer, 2026-12-10), fixed**
- A sub-admin in their own department could see and acknowledge their own idle and restricted mode alerts, which closed them for the owner. Team alerts now leave out the sub-admin's own alerts (list, count, acknowledge: 404, acknowledge all), and their own alerts are not sent to them by socket or push. Only idle and restricted mode alerts are in a team's scope.
- A sub-admin's acknowledge still closes the alert for everyone, but it is audited (`alert.acked_by_sub_admin`) and the owner's alert card says "Acknowledged by <name> at <time>" (new `ackByName` on alerts).
- Team alerts no longer carry the face-match score or the device id.
- Socket rooms: a grant or revoke right while a page connects, or two quick changes, could leave a socket in the wrong rooms until its token ended. The rooms are now checked again after joining, and room changes run one after another.
- A grant and a Remove at the same moment could leave access on a removed employee: both lock the employee's row; Bring back also clears any grant (it never gives access back).
- A department can be archived only when it has no job roles (otherwise new employees could still join it); the Archive button shows only then.
- Push subscriptions are deleted when a sub-admin's last access goes and when an employee is removed; any employee may unsubscribe. (Since Phase 18 they stay when the last access goes: every employee may have them, for chat.)
- A department rename refreshes its sub-admins' pages; Remove and Bring back refresh the department counts; a reconnect refreshes the team member lists.
- Tests added: own alerts, score hidden, "acknowledged by" and the audit, the archive guard, rename event, Bring back clearing a grant, push clean-up, unsubscribe without access, a socket test for department rooms (own and other departments' alerts never arrive; a revoke stops live status at once), and the e2e now adds a job role, moves it and archives the empty department on desktop and phone.

**Reviews, left as they are**
- Department names are unique ignoring case in the app only; the database index is case-sensitive (Prisma cannot describe a `lower(name)` index). Only the owner creates departments, so two at the same moment are not expected.
- When a job role moves to another department, the new department's board updates at the next live event and the old one within 30 s (its poll).
- A sub-admin sees the whole history (alerts, hours) of an employee who joins their department, including the time before the move; the old department's sub-admin loses it. This follows "department follows the job role"; see Manual checks.
- Logging out does not remove a phone's push subscription (as for the owner before); a removed employee's subscriptions are deleted.

**Deviations from the plan**
- The plan put sub-admin access on `employees`, `live` and `alerts` routes with a scope; it is built as separate `/team/*` routes instead, so the owner-only routes stay owner-only and a sub-admin's answers have their own smaller shape (no phone numbers, device mode or photo).
- On a phone the sub-admin gets one **Team** tab (with Live · Alerts · Hours inside) plus **More**, instead of three items under More: the team pages are what a sub-admin opens most.

## Phase 14 — Projects and tasks for sub-admins, Completion tab (done 2026-12-10)
Client change request of 2026-12-09; the user's answers of 2026-12-10 are under Decisions.

**Built**
- Data: migration `20261210010708_projects_manager`: `projects.manager_id` (nullable, foreign key to users, ON DELETE SET NULL, indexed).
- Shared: `ProjectSchema` gains `managerId` and `managerName`; tasks gain `createdBy { name, owner }`; `ProjectManagerBodySchema`; new `schemas/completion.ts` (query, result, statuses incl. `UNASSIGNED`); socket event `task:changed`.
- Server:
  - `services/viewer.ts`: who is asking (owner, sub-admin with their departments, employee). One scope filter per table (`taskScopeWhere`, `projectScopeWhere`) is part of every query. A sub-admin's tasks: their direct tasks, those assigned to them, those of their departments' employees, every task of a project they run (tasks they wrote in a project follow the project). Their projects: those they run. Anything outside answers 404.
  - `GET/POST /projects`, `GET/PATCH /projects/:id`, `POST /projects/:id/tasks`, `GET /tasks`, `POST /tasks/direct`, `PATCH/DELETE /tasks/:id`, `POST /tasks/:id/assign`, `POST /ai/breakdown` and `POST /ai/translate-task` are open to sub-admins (same per-user AI rate limit). A project a sub-admin creates is theirs (`manager_id`). Sending to anyone but themselves or an active employee of their departments answers 400 `INVALID_ASSIGNEE` (checked inside the transaction). A sub-admin gets the owner's own words (brief, original task wording) only for what they wrote.
  - `PUT /projects/:id/manager` (owner): an active employee with sub-admin access, or nobody; audited `project.manager_changed`; the old and new sub-admin's pages refresh (`team:access-changed`). Remove employee clears their projects' sub-admin in the same transaction (audit meta `projectsUnmanaged`).
  - `GET /completion` (owner, sub-admin, employee; the service decides the scope): pure rules in `services/completion.ts` (`buildCompletion`: month rule, counts per status, percent done, time to done, per-project rows, options from the whole scope); filters only narrow the scope.
  - Audits for sub-admins: `task.edited_by_sub_admin`, `task.deleted_by_sub_admin`, `project.edited_by_sub_admin` (field names or the title, never the text).
  - Realtime: `task:changed { taskId | null, at }` on every send, status change, task edit, add and delete, and project create and edit, to the owner, the task's writer, the project's sub-admin, the assignee (and the one it was taken from) and their departments' sub-admins.
- Web:
  - Shared pages with a scope (`lib/workScope.ts`): Projects, New project, Project page, Tasks board, Assign and Direct task modals serve the owner (`/owner/...`) and sub-admins (`/me/team/...`). `components/useAssignees.ts`: all active employees for the owner; the department members plus "<name> (me)" for a sub-admin.
  - Owner: progress bar and sub-admin on project cards, a **Sub-admin** card on the project page, "Sent by <name> (sub-admin)" on task cards, **Completion** in the menu (under More on a phone).
  - Sub-admin: **Team projects** and **Team tasks** (menu, More on a phone, and Projects · Tasks buttons on the team pages).
  - Everyone: **Completion** page (`pages/CompletionPage.tsx`): filters in the address (month or All time, department, employee, project, status), tiles, project cards with a progress bar, tasks as a table on desktop and cards on a phone. Employees open it from the menu, or on a phone from a button on My tasks. My tasks says who sent a direct task.
  - Realtime effects: `task:changed`, `task:assigned` and `team:access-changed` refresh projects, tasks and completion (and My tasks for the assignee).
- Docs: ARCHITECTURE (data model, API, socket event, security), SCREENS (Completion, sub-admin pages).
- Applied to the dev database: the migration.

**Tests**
- Unit 1163 (shared 143, face 14, server 488, agent 343, web 175). New: `routes/subadmin-tasks.test.ts` (scope, 404 outside, the whole managed project, sending inside the departments and to themselves, 400 outside even with a real employee id, direct tasks, edit, add and delete, their own projects, the owner-only manager route with `INVALID_MANAGER`, revoke gives 403, Remove clears the manager, the owner's words hidden, AI routes), `routes/completion.test.ts` (owner, sub-admin and employee scopes, numbers match the statuses, every filter, out-of-scope filters 404, the month rule), `services/completion.test.ts` (IST month edges, percent, time to done), `plugins/auth.test.ts` (roles of the new routes), `realtime/socket.test.ts` (`task:changed`), shared schemas, web helpers (`lib/completion.test.ts`, `lib/workScope.test.ts`, `filterAssignees`) and effects.
- Playwright (desktop and 390 px phone), `e2e/subadmin-tasks.spec.ts`: the owner grants Development, writes a project by hand with a Development and a Graphics task and gives it to the sub-admin; the sub-admin sees the whole project and the picker lists only Development people and "(me)"; the employee completes the task; Completion shows 1/1 (100%) to the employee, 2 tasks / 50% for the project to the sub-admin (with Department = Development only and an employee filter) and to the owner (with the sub-admin's name); no side-scroll. `phone.spec.ts` opens Completion from More. Full run: 47 passed, 1 skipped (a face check that runs on desktop only).

**Reviews (security-reviewer and code-reviewer, 2026-12-10), fixed**
- After the owner took a project back (or gave it to someone else), a sub-admin could still edit, send or delete the tasks they had written in it, through ids from their Completion page. Decided with the user: tasks they wrote in a project follow the project; "tasks they created" now means their direct tasks. Test: the takeback makes those tasks 404 and drops them from their board and Completion.
- A sub-admin's edits of unsent tasks, their deletes and their project edits had no audit record; now `task.edited_by_sub_admin`, `task.deleted_by_sub_admin`, `project.edited_by_sub_admin` (field names or the title, never the text).
- `task:changed` went to every sub-admin for every task in the company (and made all their pages refetch). It now goes to the owner, the task's writer, the project's sub-admin, the assignee (and the one it was taken from) and their departments' sub-admins; a sub-admin of another department hears nothing (socket test).
- Edits, deletes, added tasks and new or edited projects had no live event (two writers waited up to 30 s, the Projects list until a reload). They now announce `task:changed` too (`work:changed` on the server bus); an employee's My tasks refreshes when their task is edited.
- The owner refetched every page twice per status change (`task:status-changed` and `task:changed`); the first now refreshes nothing.
- A sub-admin's project page kept the old copy and its buttons after the project was taken back (404 on refetch); the error now replaces the page, with a link back. The Completion page no longer shows the previous answer under an error.
- Completion filters: a department of a managed project (e.g. Graphics) was in the rows but not in the choices, and choosing it was 404. Choices now come from the whole scope for everyone, and filters only narrow it (an id outside matches nothing); broken ids in the address are ignored.
- Project cards on the Completion page count only the tasks in the view; decided with the user to keep that and say so: "Projects (tasks in this view)", with "Only this month’s tasks count here. Choose “All time” for whole projects."
- The Sub-admin card offered employees whose only grants are on archived departments (the server refuses them) and kept its own copy of the choice after a change elsewhere; both fixed (`subAdminChoices`, follows the saved value).
- Pure logic moved out of components and tested: `buildCompletion` (counts past the 500-task list cut, out-of-scope filters, choices), `percentOf` and `countsText` (`lib/completion.ts`), `subAdminChoices`. The viewer types moved to `lib/viewer.ts` (repositories no longer import from services).
- `pnpm lint` failed on line endings of files edited mid-review; reformatted.

**Reviews, left as they are**
- (Changed 2026-12-21: no longer allowed.) A sub-admin may edit (not only pass on) a task the owner sent to them; it follows "a sub-admin may change everything they see" and edits of sent tasks are audited. See Manual checks.
- Revoking all of a sub-admin's grants keeps `manager_id` (they get 403 until access returns; the owner's project page says "no sub-admin access now"); a later grant to any department brings the project back. Remove clears it.
- The AI limit is per user (60 calls / 15 min); several sub-admins can now queue work on the one GPU at once. A global cap belongs with Phase 12 hardening.
- A revoke, takeback or job-role move that commits during an in-flight request can still let that one request through (the scope is read at its start).
- `/completion` reads every task in scope and filters in memory (and refetches on `task:changed` and every 60 s). Fine at about 50 people; push the month filter into SQL if the task history grows large.

**Deviations from the plan**
- `/completion` is an owner-and-employee route and the service works out the sub-admin scope from the database grants: a route test forbids listing both `'MANAGER'` and `'EMPLOYEE'` on one route.
- The Completion page is one page (`pages/CompletionPage.tsx`), not a separate `components/CompletionView.tsx`.
- A sub-admin's own entry in the picker is always "<name> (me)", also when they are in their own department.
- The plan had out-of-scope Completion filters answer 404; after the review they match nothing instead (they only ever narrowed the scope, and a 404 broke stale links).
- "Tasks they created" (BUILD_PLAN) became "their direct tasks"; tasks they wrote in a project follow the project (the user's answer after the security review).

## Phase 11 — Packaging and deployment (done 2026-12-11)
The user's answers (2026-12-11): the GPU PC runs Windows with Docker Desktop (PRD Q17 confirmed); cloudflared runs as a container; the image is built on the client PC from the source.

**Built**
- Production image (`Dockerfile`, multi-stage, `node:22-bookworm-slim`):
  - the web app is built with Vite; the server runs from TypeScript through tsx (the shared package has no build step);
  - the agent and Electron are not in the image; it runs as the `node` user.
  - Start (`deploy/docker/entrypoint.sh`): `prisma migrate deploy`, the idempotent seed (defaults and the first owner), then the server. A health check is built in.
  - `.dockerignore` keeps secrets and build output out.
- Server:
  - `WEB_DIST_DIR` makes it serve the built web app from the same origin (`routes/web-static.ts`): a small handler instead of a plugin, so no new dependency, and it declares `config.auth` like every route. It resolves files only inside the folder, `/assets` are immutable, everything else is revalidated with Last-Modified, app pages get `index.html`, unknown `/api` paths keep the JSON 404.
  - Every response now has `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` (full CSP/HSTS left for Phase 12).
  - Public downloads (`routes/downloads.ts`, `services/downloads.service.ts`):
    - `GET /api/v1/downloads` lists `downloads.json` from `DOWNLOADS_DIR`, checked with the shared `DownloadsManifestSchema`; `GET /downloads/files/:name` streams only listed files whose size matches (and `:name.sha256`);
    - `GET /install-mac.sh` and `/install-win.ps1` are templates filled with `APP_BASE_URL`, 404 until it is set.
  - `APP_BASE_URL` is now parsed: scheme, host and port only; https in production.
  - `CLIENT_IP_HEADER` (production: `cf-connecting-ip`): `lib/client-ip.ts` gives the real client address to login, agent login, claim, register, password reset and re-scan (the 8 former `request.ip` uses). Behind the tunnel every request comes from cloudflared, so the per-IP limits would otherwise act for the whole office. `TRUST_PROXY` stays false: X-Forwarded-For can carry client-supplied values.
  - `db:deploy` script (`prisma migrate deploy`).
- Install scripts (served by the server, ASCII, LF):
  - Mac: `curl -fsSL https://<host>/install-mac.sh | bash`. It picks arm64 or x64, downloads the zip with curl, checks the SHA-256, closes a running agent, copies to /Applications (sudo only if needed), removes quarantine, signs ad-hoc and opens the app.
  - Windows: `irm https://<host>/install-win.ps1 | iex`. It downloads with PowerShell (no SmartScreen), checks the SHA-256 and runs the installer `/S --force-run` (per-user, closes a running agent, starts the new one).
- Agent:
  - version 1.0.0;
  - `electron-builder.yml`:
    - mac dmg + zip for arm64 and x64, `identity: '-'` (ad-hoc), hardened runtime off (only needed for notarization);
    - win one-click per-user NSIS;
    - `artifactName` `Leaders-Key-Agent-<version>-<mac|win>-<arch>.<ext>` (the shared file-name pattern).
  - `dist:mac` and `dist:win` refuse a non-https `AGENT_SERVER_URL` (`check-pack-env.mjs --release`). `package` (unpacked test build) is unchanged.
  - `pnpm installers:collect` (`scripts/collect-installers.mjs`) copies this version's installers to `deploy/downloads`, writes or merges `downloads.json` (size, SHA-256) and removes older files of the same platform, processor and kind.
- Web:
  - public `/downloads` page (no login, phone-friendly): the one-line commands with Copy, the files with size and SHA-256, SmartScreen and Gatekeeper fallbacks, "not published yet".
  - Linked from:
    - the registration success step (company MacBook: "already installed by the owner"; field workers: unchanged);
    - Profile (not for field workers);
    - the owner's menu and More.
- `deploy/`:
  - `docker-compose.prod.yml` (project `leaderskey`):
    - `db`: PostgreSQL 16, no published port;
    - `server`: `127.0.0.1:${HTTP_PORT:-8080}`, `host.docker.internal` for Ollama, `downloads` mounted read-only;
    - `cloudflared` 2026.12.0: profile `tunnel`, only `TUNNEL_TOKEN` passed;
    - db and cloudflared get only their own variables; log rotation.
  - `.env.production.example`. `scripts/setup-env.mjs` gained `--example`, `--out` and `--db-host`, and runs inside the image so the PC needs no Node.
  - Windows: `install.ps1`, `update.ps1`, `backup.ps1`, `restore.ps1` (`-Test` restores into a scratch database), shared `lib.ps1`.
    - install: builds, generates the secrets, asks for the address, the owner email and the tunnel token, starts, waits for health;
    - `-TasksOnly` as administrator: nightly backup task at 02:00 (runs later if missed) and firewall blocks on 11434 and 5432;
    - update: backup, build, add new settings, restart.
  - Linux/macOS: `install.sh`, `update.sh`, `restore.sh`, `scripts/backup.sh`.
  - `deploy/downloads/` (installers gitignored).
- Docs:
  - docs/DEPLOYMENT.md: checklist; Ollama; Cloudflare; install and after install; settings; installers and macOS permissions; updating; backups and moving PCs; commands; troubleshooting; Linux; Tailscale; dry run.
  - ARCHITECTURE section 11 updated; README section and commands.
- Housekeeping:
  - every `pnpm db:migrate` wrote a new empty migration because PostgreSQL stores `IN (...)` as `= ANY (ARRAY[...])`. `schema.prisma` now uses the stored form; `prisma migrate diff` against the dev database is empty.
  - The two such migrations already applied to the dev database (`20261211070152_team_ops`, `20261211160839_t`) are committed as they are (they drop and re-create the same index).

**Tests**
- `routes/downloads.test.ts` (7): manifest list without login, empty or invalid manifest, streamed attachment, checksum line, nothing unlisted and no path outside the folder, size mismatch 404, install scripts filled in (LF, no placeholder) and 404 without `APP_BASE_URL`.
- `routes/web-static.test.ts` (6): index.html for app pages, caching and 304, JSON 404s kept, traversal attempts (encoded `..`, backslash, NUL, bad encoding), off without `WEB_DIST_DIR`, API untouched.
- `lib/client-ip.test.ts` (3), `config/env.test.ts` (4 new: optional, normalised, refused values, https in production).

**Dry run on this laptop (2026-12-11, Docker Desktop + native Ollama, the client's setup)**
- `docker compose build` of the image; `deploy\.env` made by `Invoke-SetupEnv` (no BOM, `db` host, 8 secrets generated); `up -d`; healthy.
  - On the empty database: 26 migrations, seed (job roles, departments, restricted-mode lists, owner).
- Quick tunnel `https://<random>.trycloudflare.com` to port 8080:
  - owner login 200 with a Secure HttpOnly refresh cookie;
  - `/ai/health` ok, qwen3.5:4b, 100% GPU through `host.docker.internal`;
  - `/employees` 200; Socket.IO handshake 200 with the tunnel's Origin (cloudflared keeps the public Host header).
- Rate limit per client: 5 wrong codes through the tunnel gave 400, the 6th 429; a request from the PC itself (no Cloudflare header) still got 400.
- Network: 11434 and 8080 not reachable on the LAN address; the Leaders Key database publishes no port. Port 5432 on this laptop is open, but from another project's container (`ajaia_assessment-db-1`, 0.0.0.0:5432) and a native PostgreSQL, not from Leaders Key.
- `backup.ps1` (dump checked with `pg_restore --list`) and `restore.ps1 -Test` (restored copy: 1 user) passed; `update.ps1` ran end to end (backup, cached build, settings, restart, health).
- `dist:win` built `Leaders-Key-Agent-1.0.0-win-x64.exe` (114 MB) for the tunnel address; `installers:collect`; downloaded through the tunnel with a matching SHA-256; both install scripts carry the address. All `.ps1` parse (and are ASCII), all `.sh` pass `bash -n`.
- Not done by me:
  - installing or running the packaged agent (this laptop's daily account; own-laptop blocking is On, CLAUDE.md rule 6);
  - the Mac build (needs the MacBook);
  - a look at `/downloads` in a browser (the Chrome extension was not connected).
- Afterwards the stack was stopped (`down`, volume kept) and the quick tunnel closed. The dry-run installer was removed from `deploy/downloads` (it pointed at that tunnel). `deploy\.env` stays on this laptop (gitignored) for the next dry run.

**Deviations from the plan**
- The seed runs at every container start (it is idempotent), so install and update need no separate seed step.
- `docker compose run` has no `--mount`, so the env generator mounts the deploy folder with `-v`.
- PowerShell helpers live in `deploy/lib.ps1`.
- Backups are dumped inside the database container and copied out, because PowerShell 5.1 damages binary output piped through `>`.

**Known limits**
- The packaged agent's server address is fixed at build time, so installers are built after the domain is known and rebuilt if it changes.
- Ad-hoc signatures change with every Mac build: macOS may ask for the camera again after an agent update (optional free self-signed certificate, DEPLOYMENT.md section 7).
- Docker Desktop and Ollama start only after a Windows sign-in: the PC needs automatic sign-in of a dedicated account (checklist).
- The server logs every request at info level (as in development), including the 30 s health checks; logs are rotated (5 x 10 MB).

## Phase 17 — Salary slips and freelancer statements (done 2026-12-11)
Client change request of 2026-12-09; the user's answers of 2026-12-11 are under Decisions.

**Built**
- Data: migration `20261211230000_salary`:
  - `salaries` (one row per employee, whole rupees). It is its own table, so a salary never rides along in employee data that sub-admins can read.
  - Migration `20261212000000_field_km_rate` (change the same day, below): `salaries.km_rate_paise`, a field worker's own rate per km in paise (Rs. 3.50 works); the company-wide `pay_settings` table is gone.
  - `pay_months` (when the 10th's and the 12th's steps ran, so each runs once).
  - `pay_slips`: kind SALARY or STATEMENT, DRAFT or PUBLISHED, a `details` snapshot of every input checked by a shared Zod schema, the total, and `first_published_at` / `reopened_at`. One per employee and month; the total is never below 0 (database check).
  - `pay_slip_lines`: BONUS or DEDUCTION, label, amount; at most 20 per slip.
- Shared `schemas/salary.ts`: bodies, views, limits (salary up to 1 crore, rate up to Rs. 1,000 a km, a total up to Rs. 100 crore), `salaryPdfFileName`, the `salary:published` and `salary:changed` events (month only, never amounts).
- Formula, pure and unit-tested (`services/salary-calc.ts`):
  - Working days = Mon-Sat of the month minus holidays. Day rate = salary / working days.
  - Employed range: from the joining date (or the 1st) to the removal day (or the last day), all in IST.
  - Leave pay = day rate x paid-leave days inside the employed range.
  - Work pay = day rate x the other employed working days x min(1, hours worked / (those days x 8 h)). Hours come only from `services/hours.ts`, include Sundays and holidays, and are split at midnight IST.
  - Leave pay and work pay are rounded as one sum, so a full month pays exactly the salary. Travel = km (the same per-day km as Field visits) x rate, rounded on its own.
  - Statement: the freelancer's tasks completed in the IST month, with price ("No price set" = Rs. 0) and their own tracked hours per task.
- Server:
  - `salary.service.ts`, `salary.repository.ts`, `routes/salary.ts`; 17 owner-only routes and 3 employee routes (`/me/salary-slips`, its detail and PDF; only their own published slips, anything else is 404).
  - The job `jobs/salary.ts` checks every minute: from 00:00 IST on the 10th it makes last month's drafts, from 00:00 IST on the 12th it publishes them; each step once (claimed in `pay_months`), and a server that was off catches up.
  - Owner actions: Make draft slips (any month that has ended), Recalculate all drafts (keeps the lines; also makes missing slips), Publish all new drafts, and per slip Recalculate, bonus or deduction lines, Delete draft, Publish, Unlock to correct, PDF.
  - PDF made on the server with pdf-lib (A4, Helvetica, dates in IST, "DRAFT - not final" on drafts). Text the font cannot show becomes "?". Sent as an attachment with `no-store` and `nosniff`; all salary responses are `no-store`.
  - Audit rows for every change, never with an amount (`salary.changed` with `hadSalary` / `hasSalary` / `hasKmRate`, `pay_month.*`, `pay_slip.*`). Logs never hold amounts; the job logs only the error name and code, or the ids of employees whose slip failed.
  - `report.service.monthDayTotals` and `field.service.monthKmDays` were taken out so the slip uses the same numbers as My hours and Field visits.
- Web:
  - Owner **Salary** page (menu, More on a phone): month picker (default last month), the month's total and status, the buttons above, who has no salary entered, and the list of slips. After an action it lists anyone left out and why.
  - Owner slip page `/owner/salary/slips/:id`: the breakdown, lines, the actions and Download PDF.
  - **Salary** card on the Employee page: monthly salary for Office and Field, a field worker's travelling allowance per km saved with it, and the person's slips or statements.
  - Employee **My salary** (`/me/salary`; menu, the sub-admin More page and a button on My hours): published slips, the breakdown and Download PDF. A slip being corrected shows "Being corrected" without amounts.
  - Realtime: a published slip refreshes My salary with a toast "Salary slip ready"; an unlocked slip disappears from an open page at once.

**Tests**
- `salary-calc.test.ts` (20): full month, short hours, the cap, Sunday make-up, mid-month joining, removal, removal with paid leave, not employed, no working day, holidays, paid leave, leave outside the employed days, rounding, field km, statement, total never below 0, schedule boundaries (18:29 and 18:30 UTC on the 9th), January.
- `routes/salary.test.ts` (10): the 10th/12th/lock flow and the job run twice; unlock and publish again; own slips only and sub-admin 403; joining, holiday, leave and short hours; removal; field km and a freelancer statement; owner actions; "Publish all" before the 10th; out-of-date drafts reported, no empty statements, sessions across midnight IST at both month edges; amounts never in logs or audit.
- `salary-pdf.test.ts`, `jobs/salary.test.ts`, the salary routes in `auth.test.ts` (owner-only and employee-only lists), web `lib/salary.test.ts` and `realtime/effects.test.ts`.
- Playwright `e2e/salary.spec.ts` (desktop and phone): the owner sets the salary and rate, makes drafts, adds a bonus, publishes and downloads the PDF; the employee opens My salary from My hours and downloads it. `phone.spec.ts` checks the Salary link.

**Reviews**
- The security review asked for, and got: amounts kept out of the job's error log; "Publish all" and the 12th publish only never-published drafts; the 12th's step is closed by a manual publish only after the 10th ran; `salary:changed` on unlock; the total limit; the stored snapshot checked on read; removing a bonus cannot take the total below 0; `no-store` on every salary response.
- The code review asked for, and got: the publish button counts only slips it will publish; My salary never keeps showing a slip after it is unlocked; Recalculate all lists drafts it could not recalculate (salary cleared, joining date moved, deductions now above the pay) instead of skipping them silently; a single slip's Recalculate refuses when the deductions are above the new pay; one failing employee no longer stops the month (the job retries them and logs their ids); no Rs. 0 statement for a freelancer with no completed task; Make draft slips is always shown for an ended month; a salary field limited to 1 crore; unused code removed.
- Left as is:
  - Make draft slips writes the slips and its audit row in separate steps (each slip is created on its own; nothing is half-written).
  - If the server is off from the 10th to the end of the month, the job does not go back to that month on its own; the owner presses Make draft slips and Publish.

**Deviations from the plan**
- The owner can publish all drafts by hand any time after the month has ended (needed for the e2e test, and useful for an early payday); the 12th then publishes only what is left.
- Slips made or unlocked after the 12th are published only by the owner.
- `firstPublishedAt` was added so an unlocked slip cannot be deleted and is not picked up by "Publish all".
- `salaryPdfFileName` lives in shared so the owner's and the employee's downloads have the same name.
- The Salary card also shows on a removed employee's page (their old slips stay readable).

**Known limits**
- "Bring back" clears the removal date, so someone removed and brought back counts as employed for the whole time in between (see Manual checks, a decision for you).
- Hours worked on a paid-leave day also count toward hours worked, as the formula says (see Manual checks).
- Location can still be faked; km now affects pay (km rules of 2026-12-10, no daily cap).

## Change 2026-12-15: full time / part time, salary on the invite, salary drafts on the 1st

Client request: "while adding employee ask for full time and part time; part time: working hours without break; salary option while adding; salary slip visible to owner on the 1st, not the 10th". Answers 2026-12-15: hours per day; the owner sets the count of Lunch and Tea breaks; alerts scaled to their hours; publishing stays on the 12th.

- **Data:** migration `20261215160515_part_time_and_invite_salary`. `users.employment_type` (FULL_TIME default), `part_time_day_minutes`, `lunch_breaks`, `tea_breaks`; the same plus `monthly_salary`, `km_rate_paise` on `access_codes`; `alerts.workday_target_minutes`. CHECK constraints: full time has no part-time values; part time has 60-465 minutes, Lunch 0-2, Tea 0-4; code salary not negative.
- **Shared:** `WorkScheduleSchema` (discriminated union, strict), `dayPlanFor` (full time 8 h / 9 h / 1 Lunch / 2 Tea / 60 min, part time: their hours / hours + 1 h / their breaks, 30 and 15 min each), `scheduleLabel`, `hoursWords`, `workdayAlertTitle`; alert and notice texts take the target (null = full time, so old rows read as before). `InviteBody` gains `schedule`, `monthlySalary`, `kmRatePaise` (no part-time or salaried freelancer; the rate only for field workers and required with their salary). `SALARY_DRAFT_DAY = 1`. Slip details gain `dayMinutes` (default 480 for older slips).
- **Server:** `services/schedule.ts` (columns <-> schedule; an incomplete part-time row reads as full time). Registration copies the schedule and salary from the code in the account's transaction (`salary.changed` audit with `fromInvite`, never the amount). `PATCH /employees/:id` takes `schedule` (owner only; `PART_TIME_FREELANCER`; becoming a freelancer resets to full time; audited as labels). Day rules (`breakSummary`, `dueDayChecks`, `isShortDay`) take the employee's plan; notices carry their target / max minutes; alerts store `workday_target_minutes`; `WorkdayState.breakAllowanceSec`. Salary expected hours = days x their hours a day. Drafts at 00:00 IST on the 1st.
- **Web:** `ScheduleFields` (Full time / Part time radios, Hours, Minutes, Lunch and Tea counts) on Add new employee (with Monthly salary and, for a field worker, the rate per km) and in the employee Settings; "Hours" profile row; invites list shows schedule and salary; break and slip texts use the person's own hours; alert titles and toasts use the target.
- **Tests:** shared `schedule.test.ts` (14); server `schedule.test.ts` (4), part-time cases in `workday-rules.test.ts` and `salary-calc.test.ts`, `routes/part-time.test.ts` (invite -> registration copy, strict complete body, owner-only 403s, freelancer refusals, notices/alerts at their hours, short day), `routes/salary.test.ts` moved to the 1st; web `employeePatch`, `salary`, `workday` cases.
- **Security review** (2026-12-15): nothing critical or high; rules 8 and 9 hold, amounts are in no log, audit, socket or push. Fixed: (1) Medium: a part-timer's time-at-work limit is their hours + 1 hour, or + their break time if longer (2 Lunch + 4 Tea is 2 hours), and DAY_OVER_9H alerts store that limit in `workday_target_minutes`; (2) a finished code (used, revoked, expired) keeps no salary or rate (cleared in the same UPDATE; migration `20261215190000_part_time_checks` adds the check and clears old rows); (3) more database checks: 15-minute steps, terms only on invites, salary and rate limits, a rate only with a salary, a freelancer is always full time; (4) `planBreak` reads the work type and schedule again under the lock; (5) tests that sub-admins get 403 on the code list, invites, the schedule and the salary.
- **Note:** the desktop agent builds its notice texts from the shared package: rebuild and reinstall the agents, or a part-timer's agent shows "Your 8 hours are done" at their own target time.

## Change 2026-12-23: Leaders Key logo, Team members, search, numbered departments

- The Leaders Key logo everywhere: top bar, login pages, app and phone icons, the desktop agent's icon and tray icons, and the salary slip PDF heading (`apps/server/assets/logo.png`; the old drawn key icons and `scripts/generate-icons.mjs` are gone).
- New look like the reference: navy top bar and side menu with icons, coloured tiles with icons. Status colours: Working green, Idle yellow, On break blue, Day ended red, Offline red, alerts red; Pending tasks yellow.
- Every word starts with a capital (one CSS rule); form fields, emails, codes and website/app rules keep their exact text.
- "Employee" is "Team member" on every screen and in server messages (not in the consent or client terms text; URLs, API fields and the role value stay).
- Owner search box in the top bar (Ctrl+K / ⌘K): team members, clients, projects, tasks. `GET /api/v1/search`, owner-only.
- Departments: a numbered list; tap one to see its job roles; **Remove department** (archives it; only without job roles; can be brought back). Team members: a No. column.
- Tests: `routes/search.test.ts` (3), the owner-only route list, the salary PDF checks the logo image, text expectations updated (unit and e2e).

## Change 2026-12-21: dependency security update before the handover
`pnpm audit --prod` listed 18 advisories (1 critical, 8 high), among them denial of service in Socket.IO's engine.io and ws, which face the public site. Updated react-router, socket.io (engine.io) and Vite; `overrides` in `pnpm-workspace.yaml` move packages we only get through others to their patched versions. Now `pnpm audit --prod` finds none. Still open: `tar`, `glob` and `minimatch`, used only by electron-builder (making installers) and ESLint on a developer's computer; their fixes are new major versions that those tools do not accept yet.

## Change 2026-12-21: a sub-admin cannot edit a task the owner sent
The user's request: "sub admin can't edit tasks assigned by owner". It settles the open Phase 14 question and changes answer (1) of Phase 14. No migration.

**Built**
- Server: `mayEditSentTask` (`lib/viewer.ts`). "Sent by the owner" is read from the task's history (`task_status_events` by an OWNER user), so it also covers older tasks and stays true after a sub-admin passes the task on. `PATCH /tasks/:id` answers 403 `OWNER_TASK`; tasks carry `canEdit`.
- Web: no **Edit** on those tasks for a sub-admin (project page and Team tasks), with "Only the owner can edit this task."
- Unchanged for a sub-admin: passing the task on, editing tasks they sent themselves, and editing or deleting tasks not sent yet in a project they run.

**Tests**: `routes/subadmin-tasks.test.ts` +1 (direct, passed on, and a project task before and after the owner sends it; the owner still edits), `e2e/subadmin-tasks.spec.ts` on desktop and phone.

## Change 2026-12-21: AI task suggestions for an accepted request; the request limit shown first
Two rough edges in Phase 19: Accept left the owner with an empty project, and a client learned about the limit of 10 waiting requests only after writing a whole request. No migration.

**Built**
- Server: `POST /projects/:id/tasks/bulk` (owner and sub-admins in their scope; 1 to 40 tasks, one transaction, in order). `GET /client/requests/limit` (client only). The limit is the setting `CLIENT_PENDING_REQUESTS_MAX` (1 to 100, default 10).
- Web: `GenerateTasksCard` on a project with no tasks, using the existing AI breakdown on the owner's own summary, which can be edited first. The client's request text is never put there. `DraftTaskCard` and `useLeaveWarning` are shared with New project. New request shows the limit at the top and turns Send off. The Accept dialog says what comes next.

**Tests**: `routes/projects.test.ts` +2 (order, all or none, employee 403), `routes/subadmin-tasks.test.ts` (404 outside their projects), `routes/clients.test.ts` +1 (the limit as a setting), `plugins/auth.test.ts` (both routes), shared and web unit cases, and `e2e/client-requests.spec.ts` on desktop and phone with a fake Ollama.

## Change 2026-12-16: erase a removed client's data on request; the owner deletes chats
The user's answers to two open decisions: "YES it should be erased on request, and how long chats are kept until the client wants". "The client" is Leaders Key (the owner), so chats are kept until the owner deletes one; a client or an employee who wants a chat gone asks the owner.

**Built**
- Data: migration `20261216050043_client_erasure`: `users.erased_at` and a CHECK (an erased user is a DEACTIVATED CLIENT with no phone or company).
- Shared: client terms `client-2026-12-v2` (how long data is kept; closing and erasing), `CLIENT_TERMS_HISTORY` keeps v1 working; `ClientSchema.erasedAt`; `EraseClientBodySchema` `{ confirm: true }`; `ChatDeletedEventSchema` and `chat:deleted` in the owner, employee and client socket maps.
- Server: `POST /clients/:id/erase` (owner only; removed clients only, 409 `CLIENT_NOT_REMOVED`): in one transaction deletes the client's requests, chats and messages and push subscriptions, clears invite notes, replaces name, email and password, nulls phone and company, signs out, audit `client.erased` with counts only; repeat is a no-op; Bring back gives 409 `CLIENT_ERASED`; projects stay. `DELETE /chats/:id` (owner only): deletes the chat, messages and read marks, audit `chat.deleted`, event `chat:deleted` to the owner and the members.
- Web: Clients page **Erase data** for removed clients (a dialog listing what goes; "cannot be undone"), an **Erased** badge; Chats **Delete chat** for the owner with a confirm dialog; members' open chat says it is gone; `chat:deleted` refreshes chats for every role.

**Tests**
- `routes/clients.test.ts` +3: erase (strict body; employee and client 403; 409 before Remove; everything wiped, the project kept, login refused, no Bring back, no reset code, repeat is a no-op, audit without personal data, the email free again); the database CHECK; a v1 client keeps working.
- `routes/chats.test.ts` +2: the owner deletes a DM (members and a sub-admin 403; messages and chat gone; event; 404 afterwards; a new chat starts empty; audit and logs without the text) and a project group.
- `plugins/auth.test.ts`: the 2 new owner-only routes. Web `effects.test.ts` +1.

## Change 2026-12-16: colours with one meaning, grouped menus, Overview "Needs your attention"
The user asked for alerts in red until acknowledged, green for updates and messages, and a clearer layout. Rules in docs/SCREENS.md, "Colours and layout".

**Built** (web only, no server change)
- `components/ui.tsx`: the colour rules (`Tone`, `TONE_FOR`), `CountBadge` (solid, contrast-safe counts), `StatTile` (tinted number tiles, optionally a link), `PageHeader` with a one-line description. `Stat` uses `StatTile`.
- Alerts: open cards red with "Not acknowledged" / "Waiting for your answer", acknowledged cards green "✓ Acknowledged"; Acknowledge is now a blue main button. `AttentionBar`: the red bar under the top bar while alerts are open (owner, and sub-admins for team alerts), hidden on the alerts page.
- Updates and chats: unread updates green in the owner's inbox, Overview and employee page; unread chats green with a green count; a green "New update" pop-up for the owner (ids only on the socket, so no name or text); pop-ups have a coloured edge (red alert, green message, blue info).
- Layout: `AppShell` top bar with the LK mark, name and role; grouped, scrolling side menu with coloured badges and an active edge; phone tabs with an active bar. `layouts/ownerMenu.ts` holds the owner's menu once, for the side menu, the tabs and More (`MenuList`, also on the employee More). Overview rebuilt around "Needs your attention"; Live status tiles and cards tinted by status; task tiles by status; descriptions on Overview, Live status, Alerts, Updates, Chats, Tasks, Employees and Clients.

**Follow-up the same day** (the user: "more colourful and ambient", bold group names, a better colour scheme, and a salary slip PDF like a payslip they supplied):
- Theme: brand indigo-violet (the `blue-*` palette remapped in `index.css`), an ambient background wash, frosted top bar and menus with a brand stripe, gradient LK mark, buttons and active tab, bold group headings and section titles with a brand bar, gradient-tinted tiles with a coloured dot, softer cards and dialogs; login pages restyled. Colour meanings unchanged.
- Salary slip PDF (`services/salary-pdf.ts`) laid out like a standard payslip: details box, Earnings (Master / Actual) beside Deductions, totals, net pay in figures and words (Indian system, `rupeesInWords`), small-print workings, "system generated" and the print date. `slipTables` builds the columns (pure, tested); the employee's department is read when the PDF is made (`users.departmentNameOf`). Bank account, PAN and UAN are not shown: the app does not store them.
- Tests: `salary-pdf.test.ts` +3 (amount in words and print date, Master / Actual columns adding up to the net pay, a statement's task rows).

**Tests**: `layouts/ownerMenu.test.ts` (3: badge colours, groups, grouping), `effects.test.ts` (green update and accepted-request pop-ups). The browser tests keep their hooks (`nav-badge`, `tab-bar`, `toast`, `count-*`); one link name changed (More: "Access rules").

## Phase 19 — Clients (done 2026-12-16)
Client request of 2026-12-15: "add one more option client so client can be added and client can only chat with the admin and give project to the admin". The user chose "Request + status" and approved the plan: clients see no employee names, a client can never become an employee, only the owner handles client requests.

**Built**
- Data: migration `20261216024047_clients`: role CLIENT, code purpose CLIENT_INVITE, `users.company_name`, table `project_requests` (PENDING / ACCEPTED / DECLINED, link to the project made, ON DELETE RESTRICT). CHECKs: a client has no job role, device mode, face template or photo; company name only for clients; a client code carries no employee terms or target; request lengths and per-status columns.
- Shared `schemas/clients.ts`: strict bodies (invite, registration, request, decline), client terms `client-2026-12-v1` with its text, views for the owner and the client, limits, events, `clientProgress` (completed / all tasks, rounded down so 100% only when all are done) and `clientRequestStatusText`. `/register/claim` answers a union `{ kind: 'EMPLOYEE' | 'CLIENT' }`.
- Server:
  - Codes: `POST /codes/client-invite` (the same random, hashed, single-use, 10-minute code and the same generic error); a client code works only with `POST /register/client`, an employee code only with `/register/complete`. A client gets a password-reset code, never a face re-scan code.
  - `registration.service.completeClient`: one transaction (code used, user, consent record with the terms version, audit), replay-safe.
  - `client.service.ts`, `client.repository.ts`, `routes/clients.ts`: owner list, Remove (signs out everywhere, revokes open codes, deletes push subscriptions) and Bring back; requests (at most 10 waiting, 20 per 15 minutes); Accept makes the project from the owner's name and summary and decides the request in one transaction (409 when already decided); Decline with an optional reason.
  - Chat: `mayDirect` lets a client talk only with the owner; a client is never in a project group; the owner sees "Client · Company". Chat and push routes accept CLIENT; every other route refuses it (deny-by-default), including the agent login.
  - Socket and push: `request:new` and `client:registered` to `owner`; `request:changed` to the client; pushes never carry the request text.
- Web:
  - Registration: the code step switches to `ClientRegistration` (details, terms, done) on a client code. The login link is now "Register with a code".
  - Owner: Add new employee asks "Who are you adding?" Employee / Client; **Clients** page (Requests and Clients tabs, Accept, Decline with reason, Message, reset code, Remove, Bring back, Add new client); a menu badge for waiting requests (also on More on a phone).
  - Client: `ClientLayout` with **My projects**, **New request** and **Chat**; realtime toasts and refetches; `/client` routes behind `RequireAccess role CLIENT`, `homeFor` sends a client there.

**Tests**
- `routes/clients.test.ts` (12): registration; code swap refused both ways; strict validation; a client refused on every other route and by the agent login; owner-only and client-only routes (employee 403); accept, project and progress (33%, then 100%); decline with reason and clients isolated from each other; validation, cap and rate limit; chat with the owner only; Remove, Bring back and reset code; pushes without the text; DB CHECKs.
- `plugins/auth.test.ts`: the 8 owner-only client routes and the exact list of 14 routes a client may call. `chat-rules.test.ts` (client case), `register.test.ts` (union).
- Web: `clientDetails.test.ts`, `effects.test.ts` (client and owner events), `session.test.ts` (home for a client). Shared `clients.test.ts` (3).

- Review fixes: `clients.test.ts` +1 (a client code cannot test many emails) and more checks (accept body, the employee never sees the client's text, emoji minimums, unsafe names, the role and tracking triggers); shared `clients.test.ts` +3.

**Security review** (2026-12-16): nothing Critical or High. Fixed:
- Medium: Accept copied the client's title and description into the project, so employees with a task in it (and its sub-admin) read the client's own words, while the client terms say only the owner reads them. Accept now takes a name and summary the owner writes in an Accept dialog; the client's text stays in `project_requests` (owner only).
- Names (employees and clients) refuse unsafe direction characters, like other user text, since a client's name shows in the owner's pushes and lists.
- Request minimums count characters as PostgreSQL does, so two emoji no longer pass Zod and then hit the database CHECK (a 500).
- `/register/client`: 10 refused attempts (email taken, weak password) per claim token, then 429, so a client code cannot be used to test which emails have accounts.
- Database triggers (migration `20261216031358_client_role_locked`): a role never changes to or from CLIENT; no device, work session or profile photo can belong to a client.
- Decided 2026-12-16: a removed client's data is erased on request (see the change of that date).

**Not included (agreed)**: files on requests, clients seeing tasks or employees, a client e2e test in Playwright (the API flow is covered by `clients.test.ts`).

## Phase 18 — Chat (done 2026-12-16)
Client request of 2026-12-15: "employees from the same department and working on the same project can chat with each other, not only with the admin and sub-admin". The user's answers of 2026-12-16 are under Decisions.

**Built**
- Data: migration `20261215190552_chat`: `chats` (DIRECT with an ordered user pair, unique; PROJECT with a unique project; CHECK `chats_shape`), `chat_messages` (body 1-2,000 characters, CHECK), `chat_reads` (last read per person and chat).
- Shared `schemas/chat.ts`: summaries, messages, a page (50, oldest first, `nextBefore`), contacts, strict bodies, `chatPreview` (80 characters), the `chat:message` socket event (ids and time only). Consent **v8** with a chat paragraph; `CHAT_MIN_CONSENT`.
- Server:
  - Rules, pure and unit-tested (`services/chat-rules.ts`): `mayDirect` (not yourself, both active; the owner; the same non-archived department; a shared project; one manages the other's department), the read-only reasons, the stored pair order.
  - `chat.service.ts`, `chat.repository.ts`, `routes/chats.ts` (9 routes; `/chats/all` owner only). The rules are checked on every send, so a chat made when it was allowed becomes read-only after a department or project change or a removal. A chat you may not read answers 404, the same as one that does not exist; an unknown person gives the same `CHAT_NOT_ALLOWED` as a refused one.
  - Sending: consent, readable, may send, then the rate limit (150 per person per 15 minutes); the message, the chat's time and the sender's read mark in one transaction.
  - Socket `chat:message` to `owner` and each member's room; push through `pushChatMessage` (members other than the sender; the owner only for their own chats and the project groups; one per chat and person a minute; gone subscriptions deleted). Push subscribe and config are now open to every employee.
- Web:
  - `ChatsPage` for `/owner/chats` and `/me/chats` (`/:id` opens a chat): list and conversation side by side from 768 px, separate screens on a phone; New chat with search; Show older messages; Ctrl+Enter sends; read-only notice; consent card on `CHAT_CONSENT_NEEDED`; Enable notifications.
  - Owner: **Chats** in the menu with an unread badge and as a phone tab (Tasks moved to More); **All chats** tab. Employees: **Chats** in the menu and the tab bar (Updates and team pages for sub-admins moved accordingly); the employee More page shows team links only to sub-admins.
  - The project page has **Open group chat** (owner, and the project's sub-admin).
  - Realtime: `chat:message` refetches the `chats` queries quietly; reconnect refetches them.

**Tests**
- `chat-rules.test.ts` (7).
- `routes/chats.test.ts` (13): contacts by department and project; a DM with unread and read, refused across departments, unknown person; project group for members, 404 for others; another employee 404 on a DM; the owner reads all, cannot write in others' chats, reading marks nothing; All chats 403 for an employee and a sub-admin; a sub-admin and their department; read-only after a department move and after deactivation; validation 400s and 401; paging 50 + 5; the rate limit; consent v7 gives `CHAT_CONSENT_NEEDED` and no unread; text in no log and no bus event; employees subscribe to push and the push has the name without the text, throttled.
- Web `lib/chat.test.ts` (4), `realtime/effects.test.ts` (chat), shared `field.test.ts` (consent v8).

- Review fixes (below): `routes/chats.test.ts` +5 (a sub-admin without departments leaves their project groups; members without v8 hear nothing; the owner's read is audited once a day; paging in the same millisecond and a foreign cursor; the owner's push endpoint cannot be taken over); `team.test.ts` and `auth.test.ts` updated for push open to every employee and `GET /chats/all`.

**Security review** (2026-12-16): nothing Critical or High. Fixed:
- Medium: a sub-admin whose last department was taken away stayed in the group chats of the projects they ran (`projects.manager_id` is cleared only on Remove) and could message those people. A project's sub-admin now counts as a member only while they have a non-archived department grant.
- Members who have not accepted v8 get no socket event or push for a group message.
- Taking away a sub-admin's last department no longer deletes their push subscriptions (they now carry chat pushes; team alerts stop on their own). The audit row no longer has `pushSubscriptionsRemoved`.
- An employee can no longer move the owner's push endpoint to themselves on a shared browser (409 `PUSH_ENDPOINT_TAKEN`).
- The owner opening a chat between two others writes an audit row `chat.read_by_owner` (ids and the day, once per chat a day; never text).
- The web page uses a chat id from the address only when it is a UUID, and the API paths encode it.
- The chat list loads only the two people of each chat and the viewer's projects once (it loaded every active person per chat).
- Also fixed: paging used a time cursor that skipped messages in the same millisecond; `before` / `nextBefore` are now message ids.
- Decided 2026-12-16: chats are kept until the owner deletes them (Delete chat; see the change of that date).

**Not included (agreed)**: files and pictures, editing or deleting messages, chat in the desktop agent, auto-delete.

## Change 2026-12-11: field workers' km measured automatically while working
The user asked for km to be measured like Strava, without check-ins; a check-in now only names a place. The worker, their sub-admin and the owner see the km per day and month.

**Built**
- Data: migration `20261212010000_field_tracking`: point kind `TRACK`, index `(session_id, at)`.
- Shared:
  - `TrackBodySchema` (1 to 60 points: at, lat, lng, accuracy);
  - limits `TRACK_*`, `KM_TRACK_MAX_ACCURACY_M` (100 m);
  - views `MyTravel` and `FieldWorkerOption`;
  - `FieldVisitDay.trackedPoints` and `routeUrl`, and `MyFieldDay.km`;
  - the Google Maps link builder moved to shared (`schemas/map-links.ts`); it now spreads the stops evenly along a long route instead of taking the first 8.
- Consent **v7**: the location paragraph describes the tracking (while working with My Day open, about every 50 m, paused on breaks, never in the background), that the worker sees their own km and route, and that the sub-admin of their department sees their visits. `TRACKING_MIN_CONSENT`.
- **km rules** (`field-distance.ts`):
  - a trip counts only between two points of the same work session (a break ends a session);
  - a tracked point less accurate than 100 m is not used; Start, check-in and End keep 750 m.
- **Server:**
  - `POST /field/track` keeps only points that:
    - lie inside one of the worker's own work sessions (never before Start day, on a break or after End day);
    - are at most 2 h old and at most 60 s ahead;
    - are newer than the session's last tracked point;
    - fit under 3,000 a day.
  - `GET /field/today` adds today's km; `GET /me/field/travel?month`.
  - `GET /field/visits` is open to the sub-admin of the worker's department (404 otherwise); `GET /team/field-workers`.
  - The salary slip picks the tracked km up with no change.
- **Web:**
  - `lib/tracker.ts`: keeps a fix after 50 m (and its accuracy) and 10 s; memory-only queue.
  - `FieldTracker.tsx`: `watchPosition` while the day is WORKING and consent v7 is accepted; Screen Wake Lock; batches every 30 s; what is queued is sent when work stops.
  - Start day, Check in and End day reuse the tracker's position when it is under 15 s old.
  - My Day: a **Travel today** card (km, "Measuring your route…", paused on a break, location blocked).
  - **My travel** page.
  - Sub-admins: **Team field visits** (the owner's page for their departments).
  - The owner's Field visits shows "Route measured while working: N points" and a route link.
- **Tests:**
  - `field-distance.test.ts`: session rule, tracked accuracy;
  - `routes/field.test.ts`: tracking inside sessions only, dropped points, retries, consent v7, batch limit, daily cap, the worker's travel, sub-admin scope 200/404/403;
  - `auth.test.ts`;
  - `salary.test.ts`: a field slip from tracked points;
  - web `tracker.test.ts`, `geo.test.ts`;
  - e2e `field.spec.ts` (tracking indicator, km, My travel, route links; desktop and phone).

**Security review (fixed)**
- A sub-admin sees a worker's locations only after the worker accepted v7, and only points from that moment; workers with only v6 are not listed and answer 404 (v6 said only the owner sees locations).
- `/field/track` has a per-worker limit (90 calls in 15 min, then 429).
- The server enforces the phone's own spacing rules too: at least 10 s and 50 m after the last kept point; accuracy over 100 m is not stored.
- Tracking stops while the page is hidden, even where the browser would keep giving positions to a hidden tab; the queue is sent then.
- A batch refused for good (403, 409, 400) is dropped; only network errors, 429 and 5xx are retried.
- An open session accepts the 60 s clock skew.
- The 12-hour close deletes tracked points after the end it sets.
- Route links must be Google Maps URLs.
- The v7 text says plainly that sub-admins see locations, visits and route.

**Open (for the user)**
- Consent v7 needs the client's approval; tracking starts for a worker as soon as they accept it.
- km can still be inflated with a faked GPS or a script (inside the speed and spacing rules, no daily cap). A business rule to flag unusual days for the owner before salary would need the user's decision.

**Limits**
- A browser measures only while My Day is open and the phone unlocked. A gap counts as a straight line between the last point before it and the first after it (same session).
- An Android background app would remove this limit; not planned (the user chose the website).
- Old test days with a break between Start day and a check-in lose that leg (the new session rule).

## Change 2026-12-11: the AI model stays loaded ("Generate tasks" timed out)
The user saw "The AI assistant took too long to answer" on New project.
- **Cause.** Ollama unloads a model after 5 idle minutes. The next request waited for a cold load: Ollama's log showed `llama-server started in 100.00 seconds`, then the 120 s timeout ran out while the prompt was read. A warm model answers the same brief in about 4 to 6 s (measured with the real prompt: 1,270 prompt tokens in 1.1 s, about 50 tokens/s out).
- **Fix.**
  - Every chat request sends `keep_alive` (new `OLLAMA_KEEP_ALIVE`, default -1 = keep the model loaded until Ollama stops; a duration such as 8h also works).
  - `LlmClient.warmUp()` loads the model with an empty chat when `/api/ps` does not list it.
  - The `jobs/llm-warm.ts` job runs it at start-up and every 2 minutes, so an Ollama restart is covered too. It logs only when the state changes, never prompts.
- Tests: the client sends `keep_alive` (number or duration) and warms up only when needed, never throwing; the job loads at start, checks every 2 minutes and logs only changes.

## Change 2026-12-11 (after Phase 17): each field worker's own rate per km
The user asked for a field worker's pay to be their monthly salary plus their own travelling allowance per km, both entered by the owner.
- Data: migration `20261212000000_field_km_rate` adds `salaries.km_rate_paise` (null for Office workers), copies the old company rate to every field worker who already had a salary, adds a check that amounts are not negative, and drops `pay_settings`.
- Server:
  - `PUT /employees/:id/salary` takes `{ monthlySalary, kmRatePaise }`. A field worker's salary needs a rate (0 allowed): 409 `KM_RATE_REQUIRED`; a rate for someone who is not a field worker: 409 `KM_RATE_FIELD_ONLY`.
  - `GET/PUT /salary/settings` are removed.
  - A slip uses the worker's own rate. A field worker with a salary but no rate (switched to Field later) gets no slip and is listed under "No salary entered" until the owner adds it.
  - The audit row says only whether a rate is set (`hasKmRate`), never the amount.
- Web: the Salary card of a field worker has "Travelling allowance per km (₹)" next to the monthly salary, saved with one button. The Travelling allowance card on the Salary page is gone.
- Tests: route tests for both 409s, the worker's own rate on the slip (10 km × Rs. 3.50 = Rs. 35), a field worker without a rate (no slip, listed), the rate never in logs or audit; `e2e/salary.spec.ts` now uses a field worker and checks the rate is needed, saved and shown on the slip.

## Phase 16 follow-up — leaving work counts as a break, holiday over leave, the 9-hour clock (done 2026-12-11)
The three open decisions of Phase 16; the user's answers of 2026-12-11 are under Decisions.

**Built**
- Data: migration `20261211190000_away_breaks`:
  - `BreakKind` AWAY;
  - `work_breaks.away_reason` (QUIT, SIGN_OUT, AGENT_SILENT);
  - `work_breaks.overrun_alert_id`, so a removed break closes its overrun alert.
- Shared:
  - Stop takes `breakKind: AWAY` with `awayReason` (QUIT or SIGN_OUT).
  - `AWAY_BREAK_MIN` (15), `QUIT_ANSWER_MIN` (3), `QUIT_BREAKS_OVER_ANSWER_MIN` (5).
  - `breakLabel` ("Tea break (agent closed)").
  - `WorkdayState.quitAnswerSec` and `quitBreaksOverAnswerSec`, divided by the test scale; `currentBreak.awayReason`.
  - The new WORKDAY alert kind BREAK_UNAPPROVED, which goes to the owner and the department sub-admins.
  - `HolidayAddResultSchema`.
- Server:
  - `planBreak('AWAY')` is never refused. It picks the approved extra break, else a Tea while one is offered, else a 15-min Away break, unapproved when the breaks are over (BREAK_UNAPPROVED after the commit).
  - Web and agent sign-out start a SIGN_OUT break (`closeSessionAtSignOut`).
  - The auto-close job starts an AGENT_SILENT break from the last heartbeat.
  - Replayed heartbeats that reopen or extend an auto-closed session remove or shorten that break and close its overrun alert (`reconcileSilentBreaks`).
  - The 9-hour clock is `atWorkMs`: working and breaks from the first Start day, so the time after End day does not count.
  - `addHoliday` removes paid leave on that day (audited `paid_leave.removed_for_holiday`) and says for how many employees.
- Agent: one Quit / Sign out question (`shared/quit-text.ts`), from the tray and the window's Sign out:
  - **Continue / Cancel**: the break starts on its own after `quitAnswerSec`, and the question stays open.
  - With the breaks over: **Ask for a 15-min break / End day and quit (sign out) / Cancel**. After `quitBreaksOverAnswerSec` the question closes (`showMessageBox` `signal`), the AWAY stop runs and the window shows the break.
  - The old "session ends about 3 minutes after you quit" line is gone.
- Web:
  - The employee's Log out reads the session and the day first and says the time away is a break (breaks over: Log out anyway or Cancel).
  - Break titles say why ("Away (signed out)").
  - Holidays says how much paid leave a new holiday removed.

**Tests**
- `pnpm typecheck`, `pnpm lint` and `pnpm test` pass after the review fixes. Unit 1379: shared 166, face 14, server 614, web 210, agent 375.
- Playwright: `workday`, `guards` and `realtime` on desktop and phone (18 passed), and `agent` (5 passed); `agent` and `workday` again after the review fixes (9 passed). The holidays test adds a holiday over a paid-leave day. The agent spec answers the native Sign out question in the main process and checks its words.
- Server (`routes/workday.test.ts`):
  - Stop AWAY: Tea, then Away when only Lunch fits; with the breaks over BREAK_UNAPPROVED once, to the owner and the sub-admin; an approved extra break is used.
  - Web and agent sign-out start the break.
  - A silent agent: a break from its last heartbeat, with no BREAK_UNAPPROVED; when its saved heartbeats come in, the break is removed and the overrun alert closed.
  - No break on a day without rules.
  - The 9-hour clock after End day and Start work again.
  - After the reviews:
    - the second BREAK_UNAPPROVED of the day is quiet;
    - a silent break taken with the breaks over is reported at Start;
    - a silent break moved by saved heartbeats is due again from its new start, and its old overrun alert is closed;
    - the removal is audited.
- Other tests:
  - `routes/holidays.test.ts`: a holiday removes the leave on its day only, audited, with the count.
  - `workday-rules.test.ts`: `atWorkMs`.
  - Agent `quit-text.test.ts`, and `agent-core` (the AWAY stop body).
  - Web `lib/workday.test.ts`: the Log out words, the holiday text, break titles.

**Reviews (security-reviewer and code-reviewer, 2026-12-11), fixed**
- **BREAK_UNAPPROVED flood.** A Start / Stop AWAY loop raised one alert per cycle. Each one is still stored, but only the first of the IST day beeps and pushes; later ones are quiet.
- **Force quit avoided the alert.** A silent agent's Away break taken with the breaks over is now reported when the employee presses Start or End day and the break is still there (a real absence, not a Wi-Fi drop).
- **Removed silent breaks left no trace.** The removal is audited (`work_break.removed_agent_offline`, with the break, its overrun alert and whether that was closed), and the closed-alert count is exact.
- **Sign-out could fail.** If the approved extra break expired at the same moment, the logout failed, and the agent's device token stayed valid. Leaving now falls back to a plain Away break and never fails.
- **A moved silent break kept its old marks.** Saved heartbeats that move the break's start now reset its reminder and overrun, and close the overrun alert raised from the old start.
- **Overrun job against the heartbeat replay.** The overrun claim now takes the user's lock and re-reads the break, so a break removed or moved meanwhile gets no alert.
- **A silent break cut at midnight and then removed was not replaced** when the session closed again later. It is now.
- **Other fixes:**
  - The quit and sign-out question shows the agent window first (on macOS it is a sheet on that window).
  - Paid-leave cards refresh after a holiday removed leave.

**Reviews, left as they are**
- Saved heartbeats remove a silent break even when they are IDLE: the session ran, as it does online, and idle time is not counted as work. Idle alerts that arrive late are stored without a beep, as before.
- A holiday and paid leave added for the same day at the same instant (two owner requests) can still leave both. Owner-only and very unlikely.
- A Sign out pressed while the quit question is open brings the window forward and does nothing else.

**Deviations from the plan**
- The agent sends Stop AWAY (SIGN_OUT) before signing out. The server's logout also starts the SIGN_OUT break, for the web and for an agent that could not send the stop.
- Web Log out uses the browser's confirm (OK / Cancel), so "Ask for an extra break" and "End day" are a hint to use My Day instead of buttons.
- "End day" in the breaks-over question ends the day, then quits or signs out (labelled so).

## Phase 16 — Breaks, holidays, paid leave, working-hours alerts (done 2026-12-10)
Client change request of 2026-12-09; the user's answers of 2026-12-10 (including the change at plan approval: two choices and an approval flow for extra breaks) are under Decisions.

**Built**
- Data: migration `20261210151119_workday_rules`:
  - `work_breaks` (kind LUNCH, TEA, EXTRA or UNSPECIFIED; planned length; reminder and overrun marks; one open break per user).
  - `break_requests` (minutes, status PENDING, APPROVED, REJECTED, CANCELLED, EXPIRED or USED; one open request per user; linked to its alert and to the break that used it).
  - `work_day_marks` (8 hours, over 9 hours, short day: once a day).
  - `holidays` and `paid_leaves`.
  - `AlertKind` WORKDAY with `workday_kind` and `workday_minutes`.
- Shared: `schemas/workday.ts`:
  - Rule constants, the stop body `{ breakKind? }`, request bodies and views.
  - `WorkdayStateSchema` (also in the agent config and heartbeat answers).
  - Notice and alert texts (`workdayNoticeText`, `workdayAlertText`).
  - Holiday and paid-leave schemas, with dates from 2020 to 2100.
  - `alertGoesToTeam`, and the realtime events `workday:alert` and `workday:notice`.
- Server:
  - Pure rules in `services/workday-rules.ts`:
    - choices that fit (real lengths count), the planned end, due checks, the day's first start, the short day;
    - every duration goes through `WORKDAY_TEST_SCALE` (development only; refused in production, with a warning at start).
  - `services/workday.service.ts`: the day state, break planning under the session lock, requests (create, cancel, approve, reject; all audited), the 30 s job and the 00:05 sweep.
  - `services/calendar.service.ts`: holidays and paid leave (audited). A range skips Sundays, holidays and days already there. Freelancers and removed employees get no paid leave.
  - Stop takes the break kind. Start and End day close the break. End day and Remove employee expire open requests. Counted time comes from `services/hours.ts` (`countedOnDay`, one IST day).
  - Alert routing: owner always. Sub-admins of the department get every kind but BREAK_REQUEST (socket, push, Team alerts). Never the employee it is about. A waiting request cannot be acknowledged and is skipped by "Acknowledge all".
- Web:
  - My Day:
    - **Take a break** picker with the time left.
    - "Your breaks for today are over" with **Ask for an extra break** (5-60 minutes), **End day** and Cancel.
    - The waiting line with **Cancel request**; **Start approved break**.
    - On a break, the countdown, then "Over by N min".
    - The rules-off note, and a **Today's reminders** card.
  - Toasts: a sticky one with a beep for "break time is up"; the owner's answer.
  - Alerts: WORKDAY cards in plain words. **Approve N min** and **Reject** for a request (owner only), then the outcome. A "Working hours" kind in the filter.
  - New owner **Holidays** page (menu, More on a phone, year picker, add, rename, remove).
  - **Paid leave** card on an Office or Field worker's employee page.
- Agent:
  - The tray shows the choices, "Take a break…" (when the breaks are over: a dialog for an extra break, End day with a confirm, or Cancel), **Start approved break (N min)**, the waiting line, and "Lunch break · back by 13:30".
  - The window has the same picker, the minutes field, **Cancel request**, and the break countdown.
  - Notices (break time up, 8 hours, past 9 hours, the owner's answer) pop up once each in the notice window with a beep. The keys are kept per day in prefs; notices older than 15 min when first seen do not pop up.
  - IPC: `stopSession({ breakKind? })`, `requestExtraBreak({ minutes })` and `cancelBreakRequest()`, all checked with Zod. The device token may call `POST`/`DELETE /me/break-requests` only.

**Tests**
- `pnpm typecheck && pnpm lint && pnpm test`: all pass. Unit 1349: shared 163, face 14, server 597, web 207, agent 368.
- Playwright, full run after the review fixes: 58 passed, 2 failed, 1 skipped (the desktop-only face check).
  - The two failures were both on the phone project: `guards.spec` (signed-out redirect) and `realtime.spec` (idle alert). That run took 1.2 h instead of about 8 min (the laptop was busy or asleep), and only its summary was kept.
  - Run again on their own, guards and realtime pass on desktop and phone, as do updates and workday. Both had also passed in the full run before the fixes (58 passed, 2 failed in updates.spec, fixed since).
- Unit and integration:
  - `workday-rules.test.ts`
  - `routes/workday.test.ts`:
    - choices and real lengths;
    - the old agent's plain Stop;
    - the request flow, cancel, End day and midnight expiry, and yesterday's request after midnight;
    - reminders and overrun once;
    - 8 h and 9 h once;
    - DAY_SHORT at End day and in the sweep;
    - work past midnight;
    - rules off on Sunday, holiday, paid leave and for freelancers;
    - routing to the owner and sub-admins, never the employee;
    - the agent config and heartbeat.
  - `routes/holidays.test.ts` (403 for employees and sub-admins on every route), `config/env.test.ts` (scale refused in production), the device-route table in `plugins/auth.test.ts`.
  - Shared `schemas/workday.test.ts`.
  - Web: `lib/workday.test.ts`, `PaidLeaveCard.test.ts` and the effects.
  - Agent: `workday-notices`, `break-text`, the tray model, the IPC contract, `agent-core` (stop with a choice, refused stop, request and cancel, notices once, sign-out) and the notice text.
- Playwright (desktop and 390 px): new `e2e/workday.spec.ts`:
  - Lunch, Tea and Tea; "Your breaks for today are over".
  - Minutes outside 5-60 are refused. The 20 min request is approved by the owner on Alerts. The employee gets the toast and starts the approved break.
  - Holidays add, rename and remove. A paid-leave range shows the holiday and the Sunday it skipped.

  `phone.spec.ts` opens Holidays from More. Specs that pressed "Stop session (break)" now use a helper (`takeBreakOnWeb`, `takeBreakInAgent`) that picks a break, or the plain Stop on a Sunday. `updates.spec.ts` checks the Updates badge only (an earlier test's short day now gives Alerts a badge too).

**Reviews (security-reviewer and code-reviewer, 2026-12-10), fixed**
- **Plain Stop had no limit.** A Stop with no break kind (an older agent, or a hand-made request) was a break with no reminder and no overrun alert. It is now planned as the longest choice that fits.
- **The 30 s job reloaded a month of heartbeats per employee.** It now skips days that ended or never started, reads heartbeats only when a check may fire, and loads one IST day (`countedOnDay` → `loadRange`).
- **Past 9 hours the morning after.** A session that crossed midnight raised "past 9 hours" the next morning. The day's first start now counts only sessions started that day.
- **End day after midnight.** It raised a false short day for the new day and hid the real one; it no longer does. The 00:05 sweep skips someone still working in that day's session.
- **End day returned a 500.** If the short-day check failed after End day had committed, the request failed. It now runs in the background.
- **Mark and alert in two steps.** The once-only mark and the alert now commit together.
- **Yesterday's request.** It could be approved after midnight. It now expires with 409.
- **Missing audits and checks:**
  - Cancel and expiry are now audited.
  - Approve and reject take no body.
  - Holiday and leave dates are limited to 2020-2100.
  - Paid leave is refused for removed employees (409 `EMPLOYEE_NOT_ACTIVE`).
  - The year pickers stay in range and use the server clock.
- **Other fixes:**
  - The agent's "breaks over" End day asks first.
  - Breaks the job closes at midnight refresh the employee's pages.
  - The test scale logs a warning at start.

**Reviews, left as they are**
- An approved extra break can be started at any time that day (until End day or midnight), as decided.
- Up to 10 requests a day; a cancel-and-ask-again loop can beep the owner up to 10 times. No extra cooldown.
- Adding paid leave or a holiday for today while a break or request is open: the rules turn off for the rest of the day, and an open request stays until End day or midnight.
- The midnight sweep covers only yesterday; after more than a day of server downtime, earlier unended days get no DAY_SHORT.
- A break running over midnight is cut at midnight. A Tea started at 23:55 gets no reminder, and its minutes after midnight count toward neither day.
- Open questions for the user are under Manual checks (holiday over existing paid leave; agent quit or sign-out not counted as a break; the 9 h clock after End day and Start work again).

**Deviations from the plan**
- Two choices only (Lunch, Tea); "Whole hour" was dropped (user, at plan approval).
- BREAK_LIMIT is replaced by **BREAK_REQUEST**. An extra break is no longer free with an alert: the employee asks, the owner approves or rejects, and only an approved break can be taken. This adds the `break_requests` table and its routes.
- The "hour used" question is now "Your breaks for today are over" with Ask for an extra break / End day / Cancel.
- The plain Stop (UNSPECIFIED) is planned as the longest choice that fits (after the security review), not "no reminder".
- `holiday.service.ts` became `calendar.service.ts` (holidays and paid leave together, `routes/holidays.ts`). Paid leave lives there, not in `routes/employees.ts`.
- BUILD_PLAN's Phase 16 text still describes Whole hour and BREAK_LIMIT; PROGRESS and SCREENS describe what was built.
- No e2e waits for the reminder or the overrun (real time). The server tests cover them with the test clock, and `WORKDAY_TEST_SCALE` is the manual recipe below.

## Phase 15 — Work types: field workers and freelancers (done 2026-12-10)
Client change request of 2026-12-09; the user's answers of 2026-12-10 and the defaults are under Decisions.

**Built**
- Data: migration `20261210055810_work_types`:
  - `users.work_type` (OFFICE, FIELD or FREELANCER; default OFFICE) and `access_codes.work_type`.
  - `tasks.price` (whole rupees).
  - `task_time_entries`: one open entry per user, partial unique index.
  - `field_points`: kind, IST day, location status, coordinates, accuracy, place name.
- Shared:
  - `WorkTypeSchema`; the invite refine (a device type is required unless FIELD, and absent for FIELD); `workType` on the employee, me, live, agent config and registration answers.
  - `schemas/field.ts`: the location union, Start day, End day and check-in bodies, the worker's own day without coordinates, the owner's visits, the limits.
  - Task `price` and `trackedMs`; `TaskPriceBodySchema`; `WorkingOnSchema` and `WorkingOnBodySchema`.
  - Consent v2026-12-v6, with `CONSENT_HISTORY` and `consentAtLeast`. Own laptops stay On for people who accepted v5.
- Server:
  - Invite and registration carry the work type. A Field invite stores PERSONAL, which is not used. The employee can never set the work type.
  - The owner's PATCH changes the work type. It is audited. While the person is working it is refused with 409 `EMPLOYEE_WORKING`. Switching to Field signs out their desktop agents. Leaving Freelancer closes the open entry.
  - Field workers' sessions count from Start day, with no agent.
  - START points are taken at Start day and "Start work again"; END points at End day.
  - `POST /field/check-in`: 1 a minute, 50 a day, only between Start day and End day.
  - `GET /field/today`: times and place names only.
  - `GET /field/visits` (owner only): coordinates and the straight-line km per IST day.
  - `GET` and `POST /me/consent`: the website consent. Start day and check-in need v6 (409 `CONSENT_REQUIRED`).
  - Agent sign-in, heartbeats and idle events are refused for field workers.
  - Points are deleted after 13 months.
  - Coordinates are never logged.
  - Freelancers:
    - Restriction policy Off/Off; restriction reports are dropped.
    - `GET`/`PUT /me/working-on`, for the web and the agent's device token. Picking a Pending task starts it.
    - Time per task: `taskTrackedMs` in `services/hours.ts`, counted only inside the session's counted time.
    - `PUT /tasks/:id/price` (owner only, audited without the amount).
- Web:
  - Add new employee: Work type radios; no device type for Field.
  - Invites, Employees and the Employee page:
    - The work type is shown on all three.
    - The Employee page gets a Settings select, the "agent signs out" confirm and a Field visits card.
  - **Field visits** page (menu; under More on a phone): one card per day with km, points, "±25 m", "Open in map" (Google Maps, built in the browser) and "Open route in map".
  - Registration: a read-only work type line, no device tick for Field, and a Done step per work type.
  - My Day for a field worker:
    - The consent card comes first when needed.
    - The location is read at Start day, "Start work again" and End day ("Getting your location…", gives up after 15 s).
    - **Check in here** with an optional place name, and today's points.
    - The blocked-location help text.
    - No agent texts.
  - Freelancers: a **Working on** card, "Working on now" on My tasks, and price and time on task cards.
  - Owner task cards (board, project page, Employee page) and Completion show price and time, with **Set price** for the owner only.
  - The Live board shows Field and Freelancer badges. Field workers never show as "Agent not running".
- Agent:
  - Freelancer: "Restricted mode: not used (freelancer)".
  - A **Working on** select on the home screen.
  - A "Working on: …" line and a "Change task" submenu in the tray.
  - New IPC `agent:set-working-on`.
  - Field accounts see the server's message at sign-in.
- Docs: ARCHITECTURE, SCREENS, ONBOARDING_FLOW and RESTRICTED_MODE.
- Applied to the dev database: the migration.

**Tests**
- Unit: 1243 (shared 155, face 14, server 535, agent 350, web 189). New server tests:
  - `routes/field.test.ts`:
    - A field day without the agent, and the three moments.
    - Denied location and NOT_SENT.
    - Check-in limits, and coordinates hidden from everyone but the owner.
    - No desktop agent for field workers, and the agent signs out on a switch.
    - Consent v6, the live board, the 12 h cap and the 13-month prune.
    - A double End day, the Start/End point cap, and the work type read under the lock.
  - `routes/work-type.test.ts`: the invite refine, claim and complete, the owner-only PATCH with its audit, 409 while working.
  - `routes/working-on.test.ts`:
    - Pick, switch and start.
    - Complete, Blocked and reassign close the entry.
    - Only your own time after a reassign; the stored end after a break.
    - The device token works.
    - Prices: owner only, never for sub-admins, cleared on reassign, audited without the amount.
  - `services/field-distance.test.ts`, the `taskTrackedMs` cases in `services/hours.test.ts`, `lib/clock.test.ts`, the restriction tests (freelancer Off/Off; v5 consent keeps Own laptops On) and the RBAC route lists.
- New shared, web and agent tests:
  - Shared: `schemas/field.test.ts`.
  - Web: `lib/geo.test.ts` (with map links), `app/queryClient.test.ts`, and updates to the work-type tests (`employeePatch`, `wizardState`, `liveStatus`, `lib/tasks`, effects).
  - Agent: `agent-core` working on, the tray model and the IPC contract.
- Playwright (desktop and 390 px phone): full run 53 passed, 1 failed, 1 skipped (a face check that runs on desktop only). The failure was the face re-scan test: it reloaded the page while the session refresh the page had just started was still running (older than this phase; see the Phase 12 note under Manual checks). The test now waits for that refresh, and `face.spec.ts` then passed on desktop and phone (7 passed, 1 skipped).
  - `e2e/field.spec.ts`:
    - The owner invites a field worker through the UI. The worker registers, then Start day, a check-in at "Sharma Traders" and End day.
    - The owner's Field visits shows 3 points, 3 map links, a route link and about 25 km, with no side-scroll.
    - A worker without location permission still starts the day; the owner sees "Location not available (blocked on the phone)".
  - `e2e/freelancer.spec.ts`: the owner prices a task; the freelancer picks it in Working on and sees "Working on now" and the price; a break clears it.
  - `e2e/agent.spec.ts`: a field account is refused by the real agent with the message; a freelancer sees "Restricted mode: not used (freelancer)" and picks a task in Working on.

**Reviews (security-reviewer and code-reviewer, 2026-12-10), fixed**
- **Work type read at sign-in.** Start day, End day, check-in and Working on decided field or not from the user read at sign-in. They now read it again under the session lock, which the owner's change takes too. An agent start in flight for someone just made a field worker is refused.
- **Duplicate END point.** A double End day (two tabs, or phone and laptop) could store two END points and a false km leg. The day state is now read under the lock.
- **Unbounded Start/End points.** Rounds of End day and "Start work again" could add any number of points. Now at most 10 Start and End points a day; later rounds work without a point.
- **Other people's time.** Hours per task included other people's time: after a reassign, the new freelancer saw the earlier one's time. My tasks, Working on and an employee's Completion now show only their own time. The owner and sub-admins see the total.
- **Working on race.** Working on could race with a reassign, Complete or Blocked. Those now take the assignee's session lock first, the same lock Working on takes.
- **Price followed the task.** The price stayed on a task sent to someone else. It is now cleared, and audited `task.price_changed` with reason `reassigned` (no amount). The owner sets it again.
- **Stored end time.** An entry ended at Complete after a break stored the Complete time. It now stores the session's end. The count was already right.
- **Unit tests for `taskTrackedMs`.** It had none; 9 cases added.
- **Stale web cards.** After a break taken in the agent, the web Working on card and the field points went stale. Socket events and a reconnect now refresh them.
- **Missing hours.** Time per task was missing on the Employee page's Tasks card and on Completion; both added.
- **Retention date.** The 13-month and 6-month prunes ran into the next month on the 29th to 31st (also for alerts and tamper events). `monthsBefore` now clamps the day, with unit tests. Field points are deleted by time (indexed), whole IST days.
- **Page left open.** A page left open after a work-type change kept the old work type. The answers `LOCATION_NOT_ALLOWED`, `NOT_FIELD_WORKER` and `NOT_FREELANCER` now read the user again (a token refresh).
- **Google Maps in the consent.** Consent v6 now says Google receives a point when the owner opens it in Google Maps.
- **Clean-ups:** the tray type is now `TrayTaskChoice`; a misplaced comment moved; the `AssignBody` type is next to its schema; one rounded tracked-time lookup replaces four.
- **E2E sign-out.** The field e2e opened Field visits with a full page load right after sign-in. That cut off the first token refresh and signed the owner out (refresh-token reuse, plus a SECURITY alert that broke `updates.spec`). It now navigates in the app.

**Reviews, left as they are**
- **Spoofed location.** Location can be faked (fake-GPS apps, scripts), and km has no plausibility check (accuracy, impossible speed, a daily cap). It is a known limitation in ARCHITECTURE and must be decided before Phase 17 pays km (see Manual checks).
- **km per calendar day.** km is per IST calendar day, so a day that crosses midnight loses the leg across it. After a 12 h automatic close that ends the next morning, the next Start day stores no START point (the day reads as a break). Business rule, so it is asked under Manual checks.
- **Consent approval.** Location is collected once a field worker accepts v6, but the client has not approved v6 yet. There is no feature switch; don't invite real field workers until v6 is approved (MANUAL_TASKS marks it as a blocker for real use).
- **Set price on every task.** Set price shows on every task, not only freelancers' (a price may be agreed before the task is sent). Only freelancers and the owner ever see it.
- **Consent routes.** `GET`/`POST /me/consent` live in `routes/field.ts`; only field workers use them today.

**Deviations from the plan**
- `taskTrackedMs(entries, now)`: each entry carries its session's span, instead of a separate sessions list.
- The consent repository method is `versionsOf`, not `latestVersions`.
- The map-link tests are in `lib/geo.test.ts`, not a separate `mapLinks.test.ts`.
- No e2e for the website consent card. New employees accept v6 at registration, so the card shows only for people who registered before v6. It is covered by the server tests (`CONSENT_REQUIRED`, `POST /me/consent`).
- The 12 h automatic-close texts no longer mention the agent ("A session was not ended and was closed automatically after 12 hours"), because field sessions have no agent.
- Added after the reviews (not in the plan):
  - The Start/End point cap.
  - Clearing the price on reassign.
  - Own time only on an employee's views.
  - `trackedMs` on Completion.
  - Re-reading the user on a work-type answer.

## Change 2026-12-10 (after Phase 15): km rules, price notice, refresh-token grace
The user's answers to the Phase 15 open questions and the Phase 12 note, the same day.
- **km rules.** In `services/field-distance.ts`, which Phase 17 reuses for travelling allowance.
  - A point less accurate than 750 m is not used.
  - A trip faster than 150 km/h is not counted; the next trip starts from where that one ended.
  - No daily cap.
  - Days split at midnight IST. A trip across midnight inside one work session counts on the new day. Before, it was lost.
  - The owner's Field visits page says why a point adds no km: "Not counted in km: less accurate than 750 m" or "Trip to here not counted in km: faster than 150 km/h".
  - Shared constants: `KM_MAX_ACCURACY_M` and `KM_MAX_SPEED_KMH`. Each point carries `kmNote`.
- **Price on reassign.** Left to me, so I kept the rule: a task sent to someone else loses its price.
  - A price is agreed with one freelancer, so the next person should not see that deal, and nobody should be paid an amount nobody agreed with them.
  - The owner's Send to someone else dialog now says so before sending, naming the price and the person it was agreed with.
- **Refresh-token grace.** Previously a token sent again after it had been replaced always counted as theft. A page reload during a refresh could cut off the answer that carried the new token, which signed the user out everywhere and raised a SECURITY alert. That was the cause of the flaky e2e runs.
  - Now, within 30 s of its rotation (`REFRESH_ROTATION_GRACE_SEC`), while that sign-in still has a usable token, the old token gets another new token. The same applies to two refreshes with one token at the same time. Later reuse is treated as theft, as before.
  - Migration `20261210080000_refresh_token_grace`: `refresh_tokens.family_id` (the tokens of one sign-in; existing rows start their own family) and `rotated_at`.
  - Logout now revokes the whole family, so the grace never brings back a logged-out or signed-out-everywhere login.
  - Trade-off, written in ARCHITECTURE: a token stolen and used within those 30 s is not detected.
  - Applied to the dev database with `prisma migrate deploy`; `prisma migrate diff` shows no drift.
- **Tests.** Unit 1253 (shared 155, face 14, server 545, agent 350, web 189). Playwright full run: 54 passed, 1 skipped (a face check that runs on desktop only), 2 failed. The failures were the field-day test on desktop and phone: it expected about 25 km for trips the browser makes within seconds, which the 150 km/h rule now rightly leaves out. That test now checks "0.0 km" and the two "faster than 150 km/h" notes, and `field.spec.ts` passed on desktop and phone (4 passed). The 25 km sum is covered by the server tests, which can move the clock.
  - While writing this, a new server test found a real race: a refresh running in parallel with the same token could see the sign-in without any usable token between the rotation and the new token. The rotation and the new token are now one transaction; four refreshes at once all succeed, 5 runs out of 5.
  - New:
    - `field-distance.test.ts`: accuracy, speed (including exactly 150 km/h), no cap, the trip across midnight in one session, a new session the next day.
    - `field.test.ts`: the rules through the API.
    - `auth.test.ts`: a lost answer within the grace, two refreshes at once, no comeback after logout or a sign-out everywhere.
    - `e2e/guards.spec.ts`: the browser keeps the old cookie after a refresh and reloads, and stays signed in.
  - The reuse tests in `auth.test.ts` and `agent.test.ts` now wait past the grace.

## Change 2026-12-08: work time counts only while the desktop agent runs
Asked by the user: "If website is on but agent is not then don't count the time till agent gets on."
- **Rule:** a session started on the web counts from its start if the agent's first heartbeat arrives within `SESSION_AUTOCLOSE_AFTER_SEC` (3 min, the same silence the auto-close already allows in the middle of a session); otherwise it counts from that first heartbeat. A session the agent never joins counts nothing (it is still closed after 12 h as before). An agent stopped in the middle of a session was already handled: the session closes at its last heartbeat after 3 min.
- **Server:** new column `work_sessions.counted_from` (migration `20261208180000_session_counted_from`; existing sessions are set to their start, so past hours do not change). `heartbeat-merge.ts` sets it at the first heartbeat (and moves it back for a replayed older one); `hours.ts` counts from it. A new day flag `AGENT_NOT_RUNNING` marks days with uncounted time, and such a day is listed in the month even with 0 h; `workDays` counts only days with time. The first heartbeat announces `session:changed`, so open web pages refresh their timer.
- **Web:** My Day shows 00:00:00 and "Your time is not counted yet. Open Leaders Key Agent…" until the agent joins; the session timer counts from `countedFrom`. The owner's Live board shows "Not counted" and "Agent not running: time not counted", and team hours grow only for counting sessions. The month's session list says "counted from 10:10 (desktop agent started)" or "not counted (desktop agent not running)".
- **Agent:** its timer counts from `countedFrom` too (0 until the server has its first heartbeat, a few seconds after Start day on the agent).
- **Tests:** unit 953 (shared 120, face 14, server 429, agent 247, web 143). New: merge (late agent, within 3 min, replayed older heartbeat, no heartbeat), hours (late agent, never joined, waiting with grace, no flag), live board route (web start without agent, then the agent), web timer and session note, agent timer; e2e onboarding now plays the agent's heartbeat after Start day.

## Decisions
- 2026-12-21, confirmed by the user for the handover: Leaders Key approved employee consent v6, v7 and v8 and client terms v2; on the office PC a backup restore was tested and backups are kept off the PC; app and website blocking was tested on a company MacBook; leaderskey.work was bought by Leaders Key at GoDaddy; the Leaders Key repository is github.com/leaderskey/Team-Management.
- 2026-12-21, the user: a sub-admin cannot edit a task the owner assigned. My calls: "assigned" means sent by the owner at any time; passing it on stays allowed; an unsent task in a project given to a sub-admin stays theirs to prepare, also when the owner wrote it.
- 2026-12-21: the user approved AI task suggestions on an empty project and the waiting-request limit as a setting. My calls: the AI reads only the owner's summary, never the client's request; sub-admins get the card on projects they run; the limit is one number for all clients.
- 2026-12-16, the user's answers: a removed client's data is erased on request (the owner presses Erase data; it cannot be undone; projects stay); chats are kept until the owner deletes them (no automatic clean-up). My calls: erase only after Remove; the erased account stays as "Erased client" so projects and audit rows still point at something; client terms v2 say this and v1 clients keep working; employee consent v8 is not changed (ask the client whether employees need a v9).
- Phase 19 (2026-12-16), the user's answers: "Request + status"; clients see no employee names; a client can never become an employee; only the owner handles client requests. My calls: the same 10-minute single-use code for clients; client registration asks name, company (optional), email, password, phone (optional) and the client terms, with no face scan, job role, device or agent; Accept makes a project (no tasks) with a name and summary the owner writes for the team, since the client terms promise that only the owner reads the client's text (security review); Decline has an optional reason the client sees; progress = completed / all tasks, rounded down; at most 10 waiting requests and 20 requests per 15 minutes per client; the owner can give a client a password-reset code and Remove / Bring back a client.
(Record decisions made with the client, e.g. answers to PRD open questions.)
Answers are recorded inline in docs/PRD.md section 5 (committed 2026-10-18). The ones that affect the build:
- Q1: idle time is not deducted; show total logged hours and idle time separately.
- Q2: 16 employees now.
- Q3: client GPU is an RTX 3050 with 4 GB VRAM.
- Q4: initial allowlist: Antigravity, Docker, GitHub, VS Code, Render, MongoDB, ChatGPT, Claude, Groq, Vercel, Hostinger, Railway, Excel.
- Q5: no MDM.
- Q6: employees also sign a paper consent form. The draft in-app consent text (`packages/shared/src/schemas/consent.ts`, version 2026-10-v1) was sent to the client (2026-10-18). It said images are never stored, which Q13 contradicts, so the text is now version 2026-10-v2 with a profile-photo paragraph; the client must approve v2.
- Q7: renders, exports and similar work count as background activity.
- Q8 (answered): plain-language output is English. `PLAIN_LANGUAGE=english` is the default; `hinglish` is a setting (ARCHITECTURE §7 said Hinglish; the PRD answer wins).
- Q9: no target hours; show work days/hours.
- Q10, Q18: Cloudflare Tunnel; client is OK with Cloudflare's edge.
- Q11: registration window is 30 min.
- Q12: no owner approval. The owner gets a notification with the new employee's details.
- Q13 (decided 2026-10-18): store ONE profile photo per employee. This is an exception to CLAUDE.md rule 1 (never store images). Safeguards (CLAUDE.md rule 1, ARCHITECTURE §6, updated 2026-10-18): the employee sees and confirms the photo; small JPEG (max 512x512, under 200 KB); AES-256-GCM in the DB, never a file; owner-only `GET /employees/:id/photo`; never logged; replaced on re-scan; deleted on deactivation. Built in Phase 9.
- Q14: not answered; default: the employee picks a role unless the owner preset one (then it is locked).
- Q15 (detail decided 2026-10-18): phone and emergency contact (name + phone) are required at registration. Joining date is owner-only and defaults to the registration date.
- Q16: (R) items in scope: password-reset and face-rescan codes, duplicate-face check, audit log.
- Q17: GPU PC runs Windows, on during office hours only.
- Q19: phone push alerts wanted.
- Q20: "do whatever is best": standard (non-admin) macOS accounts for company MacBook users.
- 2026-12-08: work time counts only while the desktop agent runs; a web start counts from the start if the agent joins within 3 minutes, otherwise from the agent's first heartbeat (PRD not edited).
- 2026-12-09, client change requests (Phases 13-17, docs/BUILD_PLAN.md), the user's answers:
  - Departments group job roles; an employee's department follows from their job role. Sub-admins (owner grants per department, several allowed) give tasks and projects in their departments and see completion, live status, alerts and working hours there; not salaries, not adding or removing employees.
  - Remove employee = deactivate and hide, history kept, with a "Removed employees" list and "Bring back".
  - Salary = monthly salary x share of expected hours (Mon-Sat, 8 h a day), no overtime pay; holidays and per-employee paid leave set by the owner; owner bonus and deduction lines; slips visible to the owner on the 10th and to the employee on the 12th; real PDF download (pdf-lib, new dependency approved).
  - Breaks: 1 hour a day (lunch 30, tea 15, tea 15, or all at once); after the hour, Break suggests End day, an extra break is allowed and alerts the owner. Alerts: employee "8 h done"; owner "day ended short"; owner "break ran over" plus an employee reminder; employee and owner "day past 9 h".
  - Field workers: phone only, no agent, hours from Start day, location at Start day, check-ins and End day; travelling allowance = straight-line km x rate.
  - Freelancers: fixed price per task, hours per task shown, desktop agent without blocking, monthly statement.
- 2026-12-09: all consents are taken (client approved consent v2026-12-v5); the Own laptops switch starts On.
- Phase 18 chat (2026-12-16), the user's answers: (1) an employee chats with employees of the same department OR of a shared project, as well as with the owner and their sub-admin; (2) one-to-one chats plus one group per project; (3) the owner can read every chat (said in consent v8); (4) for Phase 19, clients see their request's status and %. My calls in the plan the user approved: chats are kept (no auto-delete); a chat whose rule no longer holds stays readable but read-only; text only, 2,000 characters; no chat in the desktop agent.
- Field route tracking (2026-12-11), the user's answers:
  - km is measured on the website while My Day is open (an Android background app was not chosen).
  - Sub-admins see the full Field visits of their departments' field workers.
  - Tracking pauses on breaks; travel during a break is not counted.
  - Field workers see their own km (today, past days, months) and a route map link.
  - Check-ins stay, only to name a place.
- Phase 17 (2026-12-11), the user's answers:
  - Hours worked on Sundays and holidays count toward hours worked (still capped at 100% of the salary).
  - Slips for any month with data; a month runs from the 1st to its last day (28 to 31 days). Day rate = salary / working days (Mon-Sat minus holidays), as in the spec.
  - Freelancer statements get bonus and deduction lines; unpriced tasks are listed as "No price set".
  - The owner can unlock a published slip, correct it and publish it again (audited).
  - (Later the same day) A field worker is paid their monthly salary plus their own travelling allowance per km; the owner enters both on the worker's page. No company-wide rate.
- Phase 16 follow-up (2026-12-11), the user's answers:
  - A holiday added on a day someone already has paid leave removes that leave (the day counts once, as the holiday). Removing the holiday later does not bring it back.
  - Quitting the agent or signing out while working counts as break time:
    - with breaks left, the question says so; Continue starts a 15-min break that counts as a Tea while one is left. With no answer it starts on its own after 3 min (the question does not say so) and stays open; the agent stays open on the break;
    - with the breaks over, the question offers asking the owner for an extra break (or End day); with no answer for 5 min the owner is told (BREAK_UNAPPROVED) and the break starts.
  - When no question can be shown (crash, force quit, shutdown, sleep), the auto-closed time is a break too.
  - "Past 9 hours" after End day and Start work again: left to me. End day pauses the 9-hour clock: it counts time at work today (working and breaks) from the first Start day.
  - My calls:
    - a silent agent's break is removed again when its saved heartbeats show it was only offline, and it never raises BREAK_UNAPPROVED (a Wi-Fi drop must not alert; BREAK_OVERRUN still comes);
    - a silent agent never uses an approved extra break;
    - the web Log out uses the browser's confirm, with "Log out anyway" in place of the agent's timers.
- Phase 16 (2026-12-10), the user's answers:
  - When less of the hour is left than any choice needs, the hour counts as used (the breaks are over).
  - No day rules on Sundays.
  - Department sub-admins get the working-hours alerts (overrun, day short, past 9 h).
  - Defaults kept: a reminder when the break time is up, the owner alert 5 minutes later, and "day ended short" also at 00:05 IST for days never ended.
  - At plan approval:
    - only Lunch 30 min (once) and Tea 15 min (up to twice);
    - when they are used, Break says the breaks are over and offers End day or an extra break that the **owner only** must approve (the employee types the minutes, the owner sees them and approves or rejects);
    - the employee starts an approved break with "Start approved break", once, until End day or midnight;
    - an unanswered request waits until End day or midnight, then expires, and the employee may cancel it.
  - My calls:
    - work past midnight belongs to the day it started: no 9 h alert the next morning and no short day for the new day;
    - a request from yesterday cannot be approved after midnight.
- After Phase 15 (2026-12-10), the user's answers: km skips points less accurate than 750 m and trips faster than 150 km/h, no daily cap; a day splits at midnight (after midnight is the next day); clearing a price on reassign left to me (kept, with a notice in the dialog); fix the refresh-token reuse on reload now (30 s grace).
- Phase 15 (2026-12-10), the user's answers: (1) field workers keep the one-time face scan at registration (photo and duplicate-face check); (2) consent v6 is one text for everyone: the field-worker location paragraph, freelancers not restricted, sub-admins in "Who sees this data"; the agent asks everyone again, field workers accept on the website before their next Start day; (3) "Working on" is optional (time without a task counts as normal), picking a Pending task starts it, it clears at a break, End day, Complete or Blocked; (4) a task's price is shown only to the owner and the freelancer, never to sub-admins; hours per task show wherever the task is visible. Defaults chosen: no device type for a Field invite (PERSONAL stored, unused); no work-type change while the employee is working (409 `EMPLOYEE_WORKING`); switching to Field signs out their desktop agents; a START point only at Start day and "Start work again" (not at Resume); "Check in here" while working or on a break; location that is denied, unavailable or times out never blocks the day (stored as DENIED, UNAVAILABLE or TIMEOUT; NOT_SENT when the request had none); field sessions keep the 12 h cap; the field worker sees times and place names only; "Open in map" uses Google Maps links built in the browser; prices are whole rupees 0 to 1 crore on an owner-only route, any status, audited without the amount. After the reviews: a priced task sent to someone else loses its price; at most 10 Start/End points a day; an employee sees only their own time on a task.
- Phase 14 (2026-12-10), the user's answers: (1) a sub-admin may send, reassign, edit and delete (unsent only) every open task they can see, only to their departments' employees or themselves; completed tasks stay locked; (2) a project given to a sub-admin is visible whole (every task, any department); (3) the Completion month = tasks completed in that month plus tasks not completed yet that were created by its end; default this month, with "All time". Defaults chosen: a project a sub-admin creates is theirs, only the owner changes it; percent done = completed / all tasks, unsent count as not done, rounded down; time to done = completed minus the last send (a reassign restarts it); a task's department is its assignee's, or its job role's while unsent; filters only narrow the viewer's scope; an employee's Completion shows only their own tasks; revoking access keeps `manager_id` (403 until access returns; the owner's project page says so), Remove clears it; edits, deletes and new projects have no live event (pages refresh every 30 s); on a sub-admin's task cards the project link shows only for projects they run. After the reviews (2026-12-10), the user's answers: tasks a sub-admin wrote in a project follow the project (taken back with it); Completion project cards count only the tasks in the view, labelled so.
- Phase 10b (2026-12-08): own laptops restricted during work sessions for all employees (no per-employee setting), built with an "Own laptops" switch that starts Off; one shared list plus Windows apps; agent quit or crash in a session gives the internet back and alerts the owner; consent v2026-12-v5.
- Phase 10 follow-up (2026-12-08): blocking only during work sessions (company Macs too); mode On from the start, no learn period; hosting domains and Terminal stay; Google search, PowerPoint, Excel and WhatsApp on the default list; employees' own laptops to be restricted during work sessions in a later phase 10b (CLAUDE.md rule 5 changed); consent v2026-12-v4.
- Phase 10 (2026-12-08): the admin setup script marks which macOS account on which Mac is restricted (M2); no websites for that account while the agent is not running; consent v2026-12-v3 adds the sentence about reporting blocked app and website names; build on Windows now, test on a spare Mac later.
- Phase 9 (2026-10-22/23): background work = CPU 40% over 2 min or a render/export program; screen locked = NO_ACTIVITY without the camera; one alert per absence; face library @vladmandic/human; optional second (glasses) look; duplicate face cancels the invite code.
- 2026-10-21: no auto-start at login; Start day and End day buttons (web and agent); Start work again after End day with a confirm; owner sees "Day ended" until midnight. Replaces PRD E-1 (PRD not edited).
- Phase 8 (2026-10-20): agent opened by itself without an open session asks "Start work?"; heartbeats IDLE after the idle interval without input or when locked; quitting the agent raises no alert.
- Phase 7 (2026-10-20): "On break" lasts until midnight IST. Acknowledged alerts are deleted after 6 months. Idle events beep and push only when received within 5 minutes with a work session open; others are stored quietly ("do whichever is best").

## Manual checks pending
(Things a human must verify on real devices.)
- [ ] Change 2026-12-21 [TEST]: with the real AI model, accept a client request, Generate tasks, edit, save, send one.
- [ ] Phase 19 [SETUP]: run `pnpm db:migrate` (clients, project requests), then restart `pnpm dev`.
- [x] Phase 19 [LEGAL]: send the client terms (`client-2026-12-v1`) to the client for approval. (Approved, the user, 2026-12-21.)
- [ ] Phase 19 [DECISION]: confirm my calls above (no face scan for clients, Accept makes a project with no tasks from the owner's own name and summary, progress by tasks, 10 waiting requests).
- [ ] Change 2026-12-16 [SETUP]: run `pnpm db:migrate` (client erasure), then restart `pnpm dev`.
- [x] Change 2026-12-16 [LEGAL]: send client terms v2 (`client-2026-12-v2`) to the client for approval; ask whether employee consent needs a v9 about keeping and deleting chats. (Approved, the user, 2026-12-21. Consent v9 is still open.)
- [ ] Change 2026-12-16 [TEST] on a phone: delete a test chat; Remove and then Erase data for a test client.
- [ ] Phase 19 [TEST] on a phone through the tunnel: Add new client, register in another browser, send a request, Accept, add two tasks and complete one (client sees 50%), chat both ways, Decline another with a reason, Remove the client (signed out at once).
- [ ] Phase 18 [SETUP]: run `pnpm db:migrate` (chats, messages, read marks), then restart `pnpm dev`.
- [x] Phase 18 [LEGAL]: send consent v8 (chat; the owner can read every chat) to the client for approval. Every employee accepts it on the website or in the agent (the agent asks before signing in). (Approved, the user, 2026-12-21.)
- [ ] Phase 18 [TEST] on two phones through the tunnel: a same-department DM, a project group, a refused cross-department chat, All chats read-only for the owner, a push with the name and no text.
- [ ] Field tracking [SETUP]: run `pnpm db:migrate` (point kind TRACK), then restart `pnpm dev`.
- [x] Field tracking [DECISION]: send consent v7 (field workers' route tracking, sub-admins see visits) to the client for approval; every employee accepts it again (field workers on My Day, others in the agent). (Approved, the user, 2026-12-21.)
- [ ] Field tracking [TEST] on a real Android phone and an iPhone through the tunnel: accept v7, Start day, walk or ride about 500 m with My Day open and watch "km today" rise; lock the phone for a minute (the gap is a straight line); take a break and move (not counted); End day. Then My travel, the owner's Field visits and a sub-admin's Team field visits.
- [ ] Phase 17 [SETUP]: run `pnpm db:migrate` (adds salaries, pay settings, pay months, slips and lines), then restart `pnpm dev`.
- [ ] Phase 17 [SETUP]: enter each Office and Field worker's monthly salary (Employees, the person, Salary); for each field worker also their travelling allowance per km in the same card.
- [ ] Phase 17 [TEST]: Salary, pick last month, Make draft slips. Check one slip with a calculator: a full month, and one with a holiday and paid leave. Add a bonus, publish, download the PDF on a computer and on a phone (through the tunnel). As the employee, open My salary (or the button on My hours) and download it.
- [ ] Phase 17 [DECISION]: tell employees that slips appear on the 12th for the previous month.
- [ ] Phase 17 [DECISION]: someone removed and later brought back is counted as employed for the months in between (the app keeps no removal history). Should those months give no slip (needs a small history of removals), or is that fine?
- [ ] Phase 17 [DECISION]: hours worked on a paid-leave day count toward that month's hours (the formula as written). Keep it, or leave them out?
- [ ] Phase 17 [SETUP] (suggestion): the lockfile warns that argon2 0.45.1 is deprecated; bump it to ^0.45.2 in a small separate change.
- [ ] Phase 16 [SETUP]: run `pnpm db:migrate` (adds breaks, break requests, day marks, holidays, paid leave), then restart `pnpm dev`.
- [ ] Phase 16 [SETUP]: add this year's company holidays on Holidays (menu, or More on a phone).
- [ ] Phase 16 [TEST] quick test without waiting hours: put `WORKDAY_TEST_SCALE=60` in `.env` and restart `pnpm dev`. Every rule then runs 60 times faster: Lunch 30 s, Tea 15 s, overrun alert 5 s after the break time, "8 hours done" after 8 min, past 9 h after 9 min. Remove the line, or set it to 1, when done; the server refuses any other value in production.
  - On the web as a test office worker (not on a Sunday): Start day, then Take a break: Lunch, Resume, Tea, Resume, Tea, Resume. The next Take a break says "Your breaks for today are over".
  - Ask for an extra break of 10 minutes. As the owner (with sound on): toast and beep; on Alerts, Approve 10 min. The employee gets "Extra break approved" and Start approved break works once.
  - Stay on a Tea break past its time: the employee gets "Your break time is up" with a beep; 5 s (scaled) later the owner and the Development sub-admin get "Break ran over".
  - Keep working 8 min: "Your 8 hours are done". 9 min after Start day without End day: "Your day has passed 9 hours" for the employee and an alert for the owner.
  - End day early on another test employee: "Day ended short".
  - Do the same breaks in the desktop agent on your Windows test account (never your daily one). Check the tray items, the "Take a break…" dialog, and the notice window with a beep for the reminder and the owner's answer.
  - On a holiday or a paid-leave day you add for today, My Day says so and Break is the plain Stop.
- [x] Phase 16 [DECISION] (answered 2026-12-11, built in the follow-up): a holiday removes paid leave on its day; quit, sign-out and a silent agent count as breaks; End day pauses the 9-hour clock.
- [ ] Phase 16 follow-up [SETUP]: run `pnpm db:migrate` (adds the Away break kind, `away_reason`, the overrun alert link), then restart `pnpm dev` and the agent.
- [ ] Phase 16 follow-up [TEST] with `WORKDAY_TEST_SCALE=60` (the quit timers become 3 s and 5 s), on your Windows test account (never your daily one):
  - Start day, then Quit from the tray. The question says the break counts as a Tea; leave it unanswered: after about 3 s My Day shows "Tea break (agent closed)" and the question is still there. Cancel keeps the agent open on the break.
  - Use up the breaks, then Quit and leave the question: after about 5 s it closes, the window shows the break, and the owner gets "Break without approval". Again with "Ask for a 15-min break": the owner gets the request and the agent stays open.
  - Sign out from the window while working: the same questions.
  - Start day and end the agent's process in Task Manager: about 3 min later (not scaled) My Day shows "Away (agent offline)" or "Tea break (agent offline)".
  - On the web, Log out while working: the question says the time away is a break.
  - Holidays: add a holiday on a day a test employee has paid leave; the page says the leave was removed.
- [x] Phase 16 [DECISION] defaults (answered 2026-12-10): reminder when the break time is up, owner alert 5 min later, short day also at 00:05.
- [ ] Phase 0: open http://localhost:5173 after `pnpm dev`. The page shows Server: OK and Database: OK. Then run `docker compose stop db`; within 10 s it should show Database: Down with the Docker hint. Run `docker compose start db` afterwards.
- [ ] Phase 0: open `.env` yourself and note OWNER_PASSWORD (generated; used by the Phase 1 seed). Never share `.env`.
- [ ] Phase 0: create the private GitHub/GitLab repo and `git push -u origin main`.
- [ ] Before Phase 1: get the client's answers to docs/PRD.md section 5 (at least 1, 3, 5, 11-18) and write them under Decisions.
- [ ] Phase 1: put your real OWNER_EMAIL and a strong OWNER_PASSWORD (10+ chars, not common, must not contain the email name) in `.env`, THEN run `pnpm db:seed` twice. The second run must say "Owner account already exists". Seed never changes the owner later, so get the email right first.
- [ ] Phase 1: by hand with curl (README "Trying the API with curl"): a wrong code, an expired code (wait 10 min), a revoked code and a reused code all return the same "This code is invalid or has expired" message; complete a registration and log in as that employee; `GET /api/v1/employees` with the employee token returns 403.
- [ ] Phase 1: decide PRD Q13 (profile photo) vs CLAUDE.md rule 1 before Phase 9. Decided: store one profile photo.
- [ ] Q13 follow-up: CLAUDE.md rule 1, ARCHITECTURE, ONBOARDING_FLOW, BUILD_PLAN Phase 9, security-reviewer and the consent text updated for the profile-photo exception (2026-10-18).
- [x] Send the client the revised consent text v2026-10-v2 (`packages/shared/src/schemas/consent.ts`, new profile-photo paragraph) and get approval; the paper consent form should say the same.
- [x] Phase 1: send the client the draft consent text (`packages/shared/src/schemas/consent.ts`) for approval (PRD Q6). Sent 2026-10-18.
- [ ] Phase 2: with `pnpm dev` running, use the README "Sessions and hours" curl commands as a registered employee: start twice (same id), stop, start again (new id), then `reports/hours/today`, and check that the totals match the time on your watch.
- [ ] Phase 2: leave a session open past midnight IST (start around 23:50, check after 00:10). `reports/hours?month=...` must show the time split between the two dates, and `reports/hours/today` must count only the time after midnight.
- [ ] Phase 2: as the owner, `reports/hours?userId=<employee id>` works; with the employee token and another employee's id you get 403.
- [ ] Phase 3: with `pnpm dev` running, click through as the owner:
  - Add new employee, copy the code, watch the countdown, revoke one, check Invites.
  - In a private window: register with a code, log in, check the timer, Stop and Resume.
  - Try a wrong code: it must say "This code is invalid or has expired".
- [ ] Phase 3: open the owner pages on your phone. In Git Bash run `LK_TUNNEL=1 pnpm dev`, then `cloudflared tunnel --url http://localhost:5173`, and open the https address. Check the bottom tab bar and the Add new employee modal. Close the tunnel afterwards.
- [ ] Phase 3: show the built pages (and docs/SCREENS.md) to the client and note changes.
- [x] Phase 3 [LEGAL]: the wizard still shows the draft consent text v2026-10-v2 (`packages/shared/src/schemas/consent.ts`). Replace it with the approved wording before real use. (done 2026-12-09: the user confirmed the client approved the consent and all consents are taken; v2026-12-v5 replaces the earlier versions.)
- [ ] Phase 3: with the Docker db running, `pnpm test:e2e` should pass. Chromium is already installed on this laptop; on another machine run `pnpm --filter web exec playwright install chromium` once first.
- [ ] Phase 4: read `llm-eval-results/qwen3.5-4b.md` (and the 8B report) with the owner and judge whether tasks and plain text make sense; run `pnpm llm:eval -- --model qwen3.5:4b --language hinglish` too and let a Hinglish speaker judge it. Write the verdict under Phase 4 above.
- [ ] Phase 4: with `pnpm dev` running, quit Ollama and call the AI endpoints (README "AI assistant"). Done by Claude on 2026-10-19: with Ollama running all four answered (health `gpuPercent: 100`); with Ollama quit, breakdown, translate-task and translate-update gave 503 `LLM_UNAVAILABLE` in 0.2 s, health said `down`, and `/employees` and `/job-roles` still worked; after restarting Ollama the next call worked with no server restart (11 s cold load).
- [ ] Phase 4: optional, `pnpm env:setup --add-missing` to add `OLLAMA_TIMEOUT_MS` and `PLAIN_LANGUAGE` to `.env` (the defaults apply without them).
- [ ] Phase 5 [TEST]: collect 3-5 REAL project descriptions from the owner. With `pnpm dev` and Ollama running, try each one:
  - Projects → New project → Generate. Check the summary, the tasks and the roles.
  - Edit, Save, Assign to a test employee.
  - In a private window, as that employee, Start → Mark blocked → Resume → Complete.
  - Check the board.

  Add any missing job roles. There is no screen for that yet, so use `POST /api/v1/job-roles` (README "Trying the API with curl"), or ask me to add a page.
- [ ] Phase 5: quit Ollama and repeat once by hand: "Write it by hand" for a project, and a Direct task with "Write it myself". Both must reach the employee.
- [ ] Phase 5: open Projects and Tasks on your phone through the tunnel (see Phase 3). Check the board's status picker and the Assign modal.
- [ ] Phase 6 [TEST]: with `pnpm dev` and Ollama running, write 3-5 REAL technical updates as a test employee (Updates → Preview plain version → Send), some mentioning something you are waiting for. As the owner (Updates), check with the owner that the plain version makes sense and that blockers show up. Try one in Hinglish too.
- [ ] Phase 6: quit Ollama, send an update with "Send without plain version", and check the owner sees the note and the original. Start Ollama again.
- [ ] Phase 6: open Updates on your phone through the tunnel (see Phase 3): badge in the tab bar, Show original, Mark as read.
- [ ] Phase 7 [TEST]: on the owner's real computer and browser, with `pnpm dev` running: open Live status, press "Enable alerts", use "Test sound" to set the volume, then in Git Bash `SIM_PASSWORD='<employee password>' pnpm sim:agent -- --email <employee email> --idle-after 20 --reason NO_FACE --stop-after 60`. You should hear the beep and see the employee's name with "nobody at the camera"; the card turns Idle, then about 3 minutes after the heartbeats stop, Offline. Acknowledge the alert on the Alerts page.
- [ ] Phase 7 [SETUP]: for phone push run `pnpm env:setup --add-missing`, set `VAPID_SUBJECT=mailto:<owner email>` in `.env`, restart `pnpm dev`.
- [ ] Phase 7 [TEST]: on your phone through the tunnel (`LK_TUNNEL=1 pnpm dev`, `cloudflared tunnel --url http://localhost:5173`): the beep works only while the page is open and the phone unlocked; Alerts → "Enable notifications", then close the page and trigger an idle event with the simulator: a notification must arrive. On iPhone: Share → Add to Home Screen first and open the app from the icon. A quick tunnel address changes every run, so a phone subscription only lasts while that tunnel runs; repeat the final check on the deployed site (Phase 11).
- [x] Phase 7 [DECISION]: acknowledged alerts are deleted 6 months after they happened; late or out-of-session idle events are stored quietly (decided 2026-10-20, see Phase 7).
- [ ] Phase 8 [SETUP]: optional, `pnpm env:setup --add-missing` adds `HEARTBEAT_INTERVAL_SEC`, `DEVICE_TOKEN_TTL_DAYS`, `AGENT_MIN_VERSION` to `.env` (the defaults apply without them). Restart `pnpm dev` once so it loads the new code (the migrations are already applied to the dev database).
- [ ] Phase 8 [TEST] on this Windows laptop: `pnpm dev`, then `pnpm agent:dev`. Consent → sign in as a test employee → tray timer. Stop/Resume in the tray and on My Day (same employee in the browser) must match. Close the window (agent stays in the tray), Quit (asks first).
- [ ] Phase 8 [SETUP] MacBook: clone the repo, `pnpm install`, then on the MacBook `AGENT_SERVER_URL=http://<laptop LAN IP>:4000 AGENT_ALLOW_HTTP=1 pnpm --filter agent package` and open `apps/agent/release/mac*/Leaders Key Agent.app` (right-click → Open the first time; it is unsigned). The laptop's `pnpm dev` must be reachable: allow port 4000 for Private networks in the Windows firewall. Same for a Windows test build (`release/win-unpacked/Leaders Key Agent.exe`).
- [ ] Phase 8 [TEST] on the MacBook and Windows test builds: approve OS prompts; sleep and wake (the agent must ask "Start work?" if the session ended while asleep); Wi-Fi off for 5 minutes while working (tray says Offline with heartbeats waiting, then Connected; the owner's hours show no hole); shutdown and restart (the agent opens hidden at login and asks "Start work?"); log out of the OS. Check the menu-bar timer and "Device info" on the owner's Employee page.
- [ ] Start day / End day [TEST]: as a test employee on the web and on the agent, check Start day, Stop/Resume, End day (summary), Start work again, and "Day ended" on the owner's Live status. Decide whether to update PRD E-1 (login no longer starts the session).
- [ ] Phase 8: when done testing, remove the test build from login items (Windows Settings > Apps > Startup; macOS System Settings > General > Login Items) and delete it.
- [ ] Phase 9 [SETUP]: optional, `pnpm env:setup --add-missing` adds `FACE_MATCH_THRESHOLD`, `FACE_DUPLICATE_THRESHOLD`, `IDLE_CPU_PERCENT` to `.env` (defaults apply without them). `FACE_ENROLLMENT_REQUIRED` in your `.env` is now `true`. Restart `pnpm dev`.
- [ ] Phase 9 [TEST] registration with your real webcam: `pnpm dev`, issue an invite, register in a private window, do the face scan (try "I sometimes wear glasses" too), check the photo preview, finish. As the owner, open the employee page and check the photo. Then try to register the SAME face with a second invite: it must say "Registration could not be completed…" and the owner must get a security alert.
- [ ] Phase 9 [TEST] the five acceptance cases on the agent (`pnpm agent:dev`, signed in as that employee, Start day; tray "Run presence check now (dev)" runs a check at once, or set the idle interval to 5 min on the owner's Employee page):
  1. your face, typing now and then: no alert;
  2. another person at the camera: FACE_MISMATCH ("a different person at the camera");
  3. empty chair: NO_FACE;
  4. lens covered (tape or a finger): CAMERA_UNAVAILABLE;
  5. no keyboard/mouse for the whole interval while sitting there: NO_ACTIVITY.
  Each failure must beep, show "Are you there?" on top, alert the owner (beep + name), and "I'm here" must show as answered on the Alerts page.
- [ ] Phase 9 [TEST] glasses, a dark room, a bright window behind you, a second monitor. Read the `[agent] idle check { score }` lines in the `pnpm agent:dev` console and tune `FACE_MATCH_THRESHOLD` (and `FACE_DUPLICATE_THRESHOLD`) in `.env`: your own scores must stay below it, other people's above it. Record the values here.
- [ ] Phase 9 [TEST] background work: with no input for the interval, run an ffmpeg export (or any render): the check must pass and Live status must stay Working.
- [ ] Phase 9 [TEST] the owner changes the idle interval on the Employee page: the agent follows at its next sync (within 30 s).
- [ ] Phase 9 [TEST] re-scan: Employee page > Issue face re-scan code; as the employee, Profile > Face re-scan > code > scan. The new photo shows on the owner's page; the agent recognises the new scan after its next sync.
- [ ] Phase 9 [TEST] deactivate a test employee: the photo disappears from their page. In the database, `select count(*) from profile_photos` drops; the only image anywhere is that table (nothing in the server or agent data folders).
- [ ] Phase 9 [SETUP][TEST] MacBook: package a test build (Phase 8 steps), sign in, press "Test the camera" and allow the macOS camera prompt; repeat the five cases. Check the indicator window appears above a full-screen app.
- [ ] Phase 9 [DECISION]: random check timing (±25%) and showing why a heartbeat counted as active (security review L7)? And should the owner be notified of every successful re-scan (L8)?
- [x] Phase 9 [LEGAL]: get the final consent wording (v2026-10-v2) approved and collect signed paper consent from every employee before real use. (done 2026-12-09: the user confirmed the client approved the consent and all consents are taken; v2026-12-v5 replaces the earlier versions.)
- [ ] Phase 10 [SETUP][BLOCKER for the real test]: a spare Mac with a STANDARD test user and your admin account. Never your daily account (CLAUDE.md rule 6).
- [ ] 2026-12-08 [SETUP]: run `pnpm db:migrate` on every install (new migration `session_counted_from`; past sessions keep their hours). [TEST] With the real agent: press Start day on the web with the agent closed → My Day shows 00:00:00 and "not counted yet"; open the agent → within about a minute the timer runs (from the start if within 3 minutes, else from when the agent opened); the owner's month report shows the warning for that day.
- [ ] Phase 10 [SETUP]: after pulling, run `pnpm db:migrate` and then `pnpm db:seed` once on every existing install (dev and the client's server): the seed adds the mode (On) and the default list. Your dev database has no restriction settings yet (checked 2026-12-08), so the seed adds the whole new list. If the mode is changed on Access rules before the seed runs, the default list is never added (add entries by hand then).
- [ ] Phase 10 [SETUP]: package a test build (Phase 8 steps) and copy it to `/Applications` as the admin. Read docs/RESTRICTED_MODE.md, copy the `scripts` folder into the admin's home folder, then as the admin run `/bin/bash scripts/mac/restricted-setup.sh --user <test user> --print`, then `sudo /bin/bash scripts/mac/restricted-setup.sh --user <test user>` (log-only).
- [ ] Phase 10 [TEST] bundle ids: check every default app with `/usr/bin/osascript -e 'id of app "…"'` and fix wrong ones on Access rules. Confirm Antigravity's app name, bundle id and websites, and add them.
- [ ] Phase 10 [TEST] log-only: as the test user, `scutil --proxy` shows 127.0.0.1:28100; press Start day, open a disallowed app and site → nothing is blocked; Access rules lists them as "Would be blocked". As the admin, browsing works and no proxy is set within 15 s.
- [ ] Phase 10 [TEST] blocking: `sudo /bin/bash scripts/mac/restricted-setup.sh --user <test user> --enforce`, Access rules → On (the default), then Start day on the agent. A disallowed app gets the notice and closes after 30 s (5 s when reopened); a disallowed site is refused with a notice; allowed apps and sites (Chrome, VS Code, github.com …) still work. Check Safari and Chrome.
- [ ] Phase 10 [TEST] tamper: as the admin (System Settings > Network > Proxies, while the test user is logged in via fast user switching) turn the proxy off → the owner gets "website blocking settings were changed" within about 10 s, and the helper sets it back within 15 s.
- [ ] Phase 10 [TEST] agent quit: quit the agent → no websites for the test user; open it again → websites back. Also end it from Activity Monitor → the owner sees "Agent not running".
- [ ] Phase 10 [TEST] emergency: Access rules → Off → everything works within about a minute. Then `sudo /bin/bash scripts/mac-unblock.sh` → `scutil --proxy` shows no proxy, the web works, the agent says "not used on this computer", and the owner gets "setup removed" (expected).
- [ ] Phase 10 [TEST] bypass checks on the Mac, while On: `open -a "Google Chrome" --args --no-proxy-server` → Chrome is closed after 30 s and the owner gets "website blocking settings were changed"; Chrome opened normally still works. Check Chrome's helper processes do NOT carry proxy switches on their own (`ps -xww -o pid=,args= | grep -i proxy` as the test user) so normal Chrome is never closed.
- [ ] Phase 10 [TEST] on the Mac: Safari's program path (`ps -xo pid=,comm= | grep Safari`): if it is under `/System/Volumes/Preboot/Cryptexes/`, add Safari to the list and check it is allowed. Also check whether `ps -o comm` shows a name faked with `exec -a` (security review M3) and report back.
- [ ] Phase 10 [TEST] no false alerts: sleep and wake the Mac, and turn Wi-Fi off and on, while the test user is logged in and the mode is Learn or On → no "settings were changed" alert. Note any helper app (Microsoft AutoUpdate, Google Updater) that gets closed and decide whether to allow it.
- [ ] Phase 10 [TEST] broken setup: as the admin, `sudo /bin/mv "/Library/Application Support/LeadersKey/machine.json" /tmp/` → within 15 s `scutil --proxy` shows no proxy for both accounts and the owner gets "setup removed"; move it back (`sudo /bin/mv /tmp/machine.json "/Library/Application Support/LeadersKey/"`) → the proxy returns for the test user.
- [ ] Phase 10 [TEST] mismatch: a COMPANY_MACBOOK employee signs in on a personal Mac (no setup) and on Windows → mismatch alert, nothing blocked.
- [ ] Phase 10 [TEST] on the Mac: confirm the agent's own server calls still work while blocking is On with an empty-ish list (they should not go through the proxy), and that `plutil` reads `machine.json` (the helper logs "not set up" otherwise).
- [x] Phase 10 [DECISION] (2026-12-08): no learn period; the mode starts On.
- [x] Phase 10 [DECISION] (2026-12-08): restrict and count only during a work session, on company Macs too; nothing on a break.
- [x] Phase 10 [DECISION] (2026-12-08): keep `vercel.app`, `railway.app` and `githubusercontent.com`; add Google search, PowerPoint, Excel and WhatsApp.
- [x] Phase 10 [DECISION] (2026-12-08): Terminal stays allowed (developers need it).
- [ ] Phase 10 [TEST] work sessions: before Start day the tray says "Restricted mode: paused (no work session)" and everything opens; Start day → a disallowed site is refused within a few seconds and a disallowed app gets the 30 s notice; Stop (break) during the countdown → the notice disappears and the app stays open; End day → everything opens. Quit the agent on a break → websites stop (expected).
- [ ] Phase 10 [TEST] daily tools with the default list, during a session: Google search (results, images), Excel and PowerPoint (sign in, open and save a file, OneDrive), WhatsApp app and web.whatsapp.com (send a message and a photo). Allow anything else they need on Access rules (expect background update sites too) and tell me which, so the default list can be fixed.
- [ ] Phase 10 [TEST] bundle ids of the new apps: `osascript -e 'id of app "Microsoft PowerPoint"'` and `'id of app "WhatsApp"'` (expected `com.microsoft.Powerpoint`, `net.whatsapp.WhatsApp`).
- [ ] Phase 10 [PAID][DECISION]: tell the client that without MDM blocking is best-effort (an admin can switch it off; it is reported). MDM is a paid option.
- [x] Phase 10 [LEGAL]: get consent v2026-12-v4 approved (replaces v2 and v3: on a company MacBook only approved apps and websites during a work session, nothing restricted on a break, websites stop while the agent is closed; names of apps and websites not on the list are reported during a work session, also in Learn mode, never what is done in them; the employee's own laptop is not restricted, and new terms will be asked first if that changes). The desktop agent asks every employee to accept it again at its next start; the web asks only new employees at registration, so existing employees should sign the updated paper form too.
- [x] Phase 10b [DECISION] (2026-12-08): all employees, no per-employee setting; one shared list plus Windows apps; agent quit in a session → internet back and an owner alert; built with everything Off.
- [x] Phase 10b [LEGAL]: get consent v2026-12-v5 approved (replaces v4: own laptops are restricted during work sessions too; the agent changes the proxy settings only during a session and puts them back; the owner is told when the agent is closed during a session or the settings are changed). Employees accept it in the agent after the update (consent screen, then sign in again); until then their own laptop stays Off. (done 2026-12-09: the user confirmed the client approved the consent and all consents are taken; v2026-12-v5 replaces the earlier versions.)
- [x] Phase 10b [SETUP]: after pulling, `pnpm db:migrate` (adds the Own laptops switch and the Windows apps list) and `pnpm db:seed` (adds the default Windows apps and switches Own laptops On, the first time only). Done on the dev database 2026-12-09; repeat on any other database (the client's PC starts empty, so its first `pnpm db:seed` does it).
- [ ] Phase 10b [SETUP][BLOCKER before employees get the agent]: a separate Windows test account (Settings > Accounts > Other users) and a packaged agent (Phase 8 steps) installed for it. Never your daily account (rule 6): the development agent only logs. Quit your own development agent while you test on the other account (both use port 28100).
- [ ] Phase 10b [TEST] Windows, Own laptops **Log only**: Start day → Settings > Network & internet > Proxy shows 127.0.0.1:28100; open a program and a site not on the lists → nothing is blocked, both appear as "Would be blocked" on Access rules; Stop (break) → the proxy is off again within a few seconds.
- [ ] Phase 10b [TEST] Windows, Own laptops **On**: during a session a program not on the list gets the notice and closes after 30 s (5 s when reopened); a site not on the list is refused; Chrome, Edge, VS Code and github.com work. A program that hides in the tray when closed (for example Discord or Steam) is ended about 5 s after the close request. On a break and after End day everything works. Check Firefox (default "Use system proxy settings") too. In Task Manager > Details, at most one hidden `powershell.exe` guard runs per agent while the proxy is set, and none after End day.
- [ ] Phase 10b [TEST] Windows, quit and crash: Quit from the tray during a session → internet works at once, the owner gets "the desktop agent was closed during a work session"; end `Leaders Key Agent` in Task Manager during a session → internet back within about 5 s (the guard), and the alert comes when the agent is opened again; restart the PC during a session (agent not set to start) → internet works after sign-in (RunOnce).
- [ ] Phase 10b [TEST] Windows tamper: during a session turn the proxy off in Settings → the owner gets "website blocking settings were changed" within about 10 s and the proxy comes back; start `chrome.exe --no-proxy-server` → closed and reported.
- [ ] Phase 10b [TEST] Windows publishers: on the test account check each default program (Task Manager > Details > Properties > Digital Signatures) and add the missing publishers on Access rules (WhatsApp, MongoDB Compass, Canva, GitHub Desktop, ChatGPT, Claude have none yet). Note whether Windows Defender or SmartScreen complains about the PowerShell helper.
- [ ] Phase 10b [TEST] emergency on Windows: during a session, run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\win-unblock.ps1 -Print` (changes nothing), then without `-Print` → the proxy is back to what it was and the RunOnce entry is gone.
- [ ] Phase 10b [TEST] personal Mac (a spare Mac test user, not set up as a company MacBook, packaged agent): the same Log only / On / break / quit / crash checks. Note whether macOS lets the agent set the proxy for a standard user (otherwise the owner gets "the website filter could not be turned on" once per session and only apps are checked). Then `/bin/bash scripts/mac-unblock.sh --own --print` and `--own`.
- [x] Phase 10b [DECISION]: when to switch Own laptops to Log only, then On. Answered 2026-12-09: it starts On (all consents taken). The Windows test-account checks above should pass before employees get the agent.
- [ ] Phase 10b [DECISION]: CLAUDE.md rule 5 still says blocking "today runs ONLY on devices with device_type = company_macbook" and that personal devices are never restricted until this phase is built and new consent is approved. The phase is built, the switch starts On and consent v5 is approved (2026-12-09), and a set-up company Mac now restricts whoever signs in on its account. Update the rule's wording when you are ready (I did not edit CLAUDE.md).
- [ ] Phase 13 [SETUP]: restart `pnpm dev` so it loads the new code (the migration and seed are already applied to the dev database). On another machine: `pnpm db:migrate`, then `pnpm db:seed`.
- [ ] Phase 13 [DECISION]: check the starting departments (Development, Graphics, Editing) with the client; change them on the Departments page.
- [ ] Phase 13 [TEST]: as the owner (Departments), add a department, rename it, move a job role into it and back, archive it. On a test employee's page tick one department under Sub-admin access. In a private window, as that employee: Team live, Team alerts and Team hours list only that department; open another department's employee by changing the address: "not found". Untick the department: the Team pages say "No team access" without a reload.
- [ ] Phase 13 [TEST]: with the sub-admin signed in on your phone through the tunnel: the Team tab, "Enable alerts" and "Enable notifications" on Team alerts; trigger an idle event for an employee of that department (`pnpm sim:agent`): beep, toast and push reach the sub-admin and the owner; another department's alert reaches only the owner.
- [ ] Phase 13 [DECISION]: confirm with the client: (a) a sub-admin's Acknowledge closes the alert for the owner too (the owner sees who did it); (b) after a job-role move, the new department's sub-admin sees the employee's earlier history too.
- [ ] Phase 13 [TEST]: Remove a test employee: gone from Employees and Live, cannot sign in; Employees → Removed employees → Bring back; issue a face re-scan code for them.
- [ ] Phase 14 [SETUP]: restart `pnpm dev` so it loads the new code (the migration is already applied to the dev database). On another machine: `pnpm db:migrate`.
- [x] Phase 14 [DECISION]: may a sub-admin edit a task the owner sent to them? No (the user, 2026-12-21): only pass it on.
- [ ] Phase 14 [TEST]: give a project to a sub-admin (project page → Sub-admin); as the sub-admin (Team projects) assign its tasks to employees of their department (the list shows only them and "(me)"); check the Completion page as owner, sub-admin and employee, on desktop and on a phone.
- [x] Phase 15 [LEGAL][BLOCKER for real use]: get consent v2026-12-v6 approved (`packages/shared/src/schemas/consent.ts`): field workers' location only at Start day, "Check in here" and End day, used for visits and travelling allowance, only the owner sees it, kept 13 months, Google receives a point when the owner opens it in Google Maps; freelancers' computers are not restricted; sub-admins in "Who sees this data". The agent asks every employee to accept it at its next start; field workers accept it on the website before their next Start day. The paper form must say the same. Do not invite real field workers before it is approved. (Approved, the user, 2026-12-21.)
- [ ] Phase 15 [SETUP]: restart `pnpm dev` so it loads the new code (the migration is already applied to the dev database). On another machine: `pnpm db:migrate`.
- [ ] Phase 15 [SETUP]: phones only give the location to an https page: `LK_TUNNEL=1 pnpm dev`, then `cloudflared tunnel --url http://localhost:5173`, and open the https address on the phone.
- [ ] Phase 15 [TEST] real phone, field worker: invite a test Field worker (Add new employee → Field worker), register on the phone (face scan), accept the terms, Start day (allow location), check in at two places with names, End day. As the owner, Field visits shows 3 points and the km; "Open in map" opens the right places. Then block location for the site in the phone browser's settings, Start work again and End day: the day still counts and the points say "Location not available (blocked on the phone)".
- [ ] Phase 15 [TEST] freelancer on the agent (your Windows test account, never your daily one): make a test employee a Freelancer, sign in to the agent: it says "Restricted mode: not used (freelancer)" and nothing is blocked with Own laptops On; pick a task in the tray's "Change task" and on the home screen; a break clears it. Set a price on the Tasks board: the freelancer sees it on My tasks.
- [ ] Phase 15 [TEST]: on an office worker's Employee page choose Work type → Field worker while their agent is signed in: the agent signs out and signing in again says "Field workers use the Leaders Key website on their phone, not the desktop agent."
- [x] Phase 15 [DECISION] km rules (answered 2026-12-10): skip points less accurate than 750 m, ignore trips faster than 150 km/h, no daily cap; after midnight is the next day. Built the same day.
- [x] Phase 15 [DECISION] a priced task sent to someone else (answered 2026-12-10: my call): it loses its price, and the dialog says so first.
- [x] Phase 12 note: a page reload during a token refresh signed the user out and raised a SECURITY alert. Fixed 2026-12-10 with a 30 s grace for the just-replaced token (see "Change 2026-12-10").
- [ ] [SETUP] after pulling the 2026-12-10 change: restart `pnpm dev`; on another machine `pnpm db:migrate` (adds the refresh-token family).
- [ ] Phase 11 / on-site: on the client's 4 GB RTX 3050, pull qwen3.5:4b, run the eval and check `ollama ps` says 100% GPU. If not, try `ollama pull qwen3.5:2b` (or `OLLAMA_NUM_CTX=3072`) and re-run. Record the final model (PRD Q21).
- [x] Phase 11: behind Cloudflare Tunnel, set `TRUST_PROXY=true` and use the real client IP (CF-Connecting-IP); otherwise every request looks like one IP and the per-IP limits act globally. (Done 2026-12-11 differently: `CLIENT_IP_HEADER=cf-connecting-ip` in `deploy/.env.production.example`; `TRUST_PROXY` stays false. Checked in the dry run.)
- [ ] Phase 11 [SETUP]: after pulling, restart `pnpm dev`. Nothing to migrate (the schema change only stops empty migrations; `pnpm db:migrate` should now say the database is in sync).
- [ ] Phase 11 [DECISION]: PRD Q17 says the GPU PC is on during office hours only. It must run day and night: field workers and late workers, the 00:05 "day ended short" check, the salary steps at 00:00 on the 1st and 12th; while it is off agents only queue and nobody can log in. Tell the client (DEPLOYMENT.md section 2).
- [ ] Phase 11 [TEST] dry run with your devices (DEPLOYMENT.md section 14): `docker compose -f deploy\docker-compose.prod.yml up -d`, `cloudflared tunnel --url http://localhost:8080`, put the https address in `deploy\.env` as `APP_BASE_URL` and `up -d` again. Log in as the owner (OWNER_PASSWORD in `deploy\.env`) from the MacBook and your phone; open `/downloads` on both and check the page.
- [ ] Phase 11 [TEST] Windows installer on your Windows **test account** (never the daily one): `$env:AGENT_SERVER_URL='https://<tunnel>'; pnpm --filter agent dist:win`, `pnpm installers:collect`, then on the test account run `irm https://<tunnel>/install-win.ps1 | iex`. It must install without a SmartScreen warning, start, sign in as a test employee and appear on Live status. Also download the .exe in a browser once and note the SmartScreen steps (More info, Run anyway).
- [ ] Phase 11 [TEST] Mac on the MacBook: `AGENT_SERVER_URL=https://<tunnel> pnpm --filter agent dist:mac`, `pnpm installers:collect`, copy `deploy/downloads` (with the Windows files) back to the laptop, then on the Mac `curl -fsSL https://<tunnel>/install-mac.sh | bash`. Check `xattr -l "/Applications/Leaders Key Agent.app"` shows no `com.apple.quarantine`, it opens without a Gatekeeper warning, the camera prompt appears ("Test the camera"), it signs in, and it opens at login after a restart. If blocked, use the fallbacks in DEPLOYMENT.md section 7 and tell me.
- [ ] Phase 11 [DECISION] (optional): a free self-signed code-signing certificate on the MacBook so camera permission survives agent updates (DEPLOYMENT.md section 7).
- [ ] Phase 11 [SETUP] on-site at the client's PC, in DEPLOYMENT.md order: checklist (sleep off, BIOS power-on, auto sign-in, active hours, UPS), Docker Desktop, Ollama (`ollama ps` 100% GPU, eval), Cloudflare domain and tunnel, `deploy\install.ps1`, `install.ps1 -TasksOnly` as administrator, change the owner password, save `deploy\.env` safely, restore test, uptime monitor, installers for the real address, log in from an employee's home internet.
- [ ] [SETUP] after pulling the 2026-12-15 change: restart `pnpm dev`; on another machine (and the client's PC) `pnpm db:migrate` (or redeploy, which migrates). Rebuild the agents (`dist:win`, `dist:mac`, `installers:collect`) so part-timers get their own hours in notices.
- [ ] [TEST] 2026-12-15: Add new employee → Part time 4h, 0 Lunch, 1 Tea, salary 20,000 → register a test employee: the Employee page shows "Hours: Part time, 4h a day · 1 Tea break" and the Salary card 20,000; My day offers only Tea ("15m of your 15m break left"). Try it at 390 px on your phone.
- [ ] [DECISION] 2026-12-15: tell the client the 1st-of-month drafts use hours up to midnight; publishing stays on the 12th, so the owner has the 1st to the 11th to check.
- [ ] Phase 11 note for you: port 5432 on this laptop is open to your network from another project (`ajaia_assessment-db-1` publishes 0.0.0.0:5432, plus a native PostgreSQL). Not Leaders Key; close it if you did not mean to.
