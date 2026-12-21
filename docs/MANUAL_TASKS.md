# Manual tasks — what only YOU can do, and when

Claude Code writes code and runs commands on the computer it is running on. It cannot use your other computers, create paid accounts, click OS permission prompts, test with real faces, or answer business questions. This is your list, phase by phase.

Tags: [DECISION] ask the client · [SETUP] install or configure · [TEST] check by hand on a real device · [PAID] needs a paid account · [LEGAL] needs legal input · [BLOCKER] the phase cannot finish without it

## How Claude Code tells you
- At the start of every `/phase n`, Claude reads this file and opens its reply with "Before we start, you need to:" listing the items for that phase. It stops if a [BLOCKER] is not done.
- At the end it lists "Your turn" items and copies them to docs/PROGRESS.md under "Manual checks pending".
- If it forgets, type: `What do I have to do myself for phase n? Use docs/MANUAL_TASKS.md.`
- Claude can only tell you; it cannot check that you did them. Tick them off in docs/PROGRESS.md.
- Development happens on YOUR laptop and MacBook (docs/DEV_ENVIRONMENT.md). You do not need Claude Code on the client's PC; Phase 11 produces a deploy/ folder and docs/DEPLOYMENT.md to follow on-site.

## Before Phase 0 (one time)
- [SETUP] Install Git, Node.js LTS, pnpm, Docker Desktop and Claude Code (START_HERE.md sections 1 and 2).
- [SETUP] Create a private GitHub or GitLab repo and push after every phase. That is your backup.
- [DECISION] Get the client's answers to docs/PRD.md section 5 (at least 1, 3, 5 and 11 to 18). Write them in docs/PROGRESS.md under Decisions.
- [SETUP] Read docs/DEV_ENVIRONMENT.md. Your laptop (RTX 4050, 6 GB) is the dev machine; the MacBook is for agent tests.
- [SETUP] Collect the CLIENT's GPU PC facts: GPU model and VRAM, operating system, RAM, free disk, internet provider and speed, whether it can stay on 24/7.
- [SETUP] Arrange test devices: a MacBook with a spare user account, a Windows laptop, and a second person for face tests.

## Phase 0 Bootstrap
- [SETUP] Start Docker Desktop before running commands.
- [SETUP] Copy .env.example to .env. Claude generates the secrets; never share .env anywhere.
- [TEST] Open the health page and confirm the database shows OK.

## Phase 1 Auth, invite codes
- [DECISION] Registration window, owner approval and extra profile fields (PRD questions 11 to 16).
- [SETUP] Put your real owner email and a strong password in .env (OWNER_EMAIL, OWNER_PASSWORD) before seeding.
- [TEST] Try a wrong code, an expired code (wait 10 minutes) and a revoked code, using the API tests or curl commands Claude gives you.

## Phase 2 Sessions and hours
- [DECISION] Are idle minutes deducted from working hours? Is there an expected daily-hours target? (PRD 1 and 9)
- [TEST] Start, stop, resume; leave a session open past midnight; check the totals look right.

## Phase 3 Web screens
- [TEST] Click through as owner (generate a code) and as a new employee in a private window (register).
- [LEGAL] Write the consent text (what is tracked, that no images are stored only one is stored while registeration for profile photo, who sees the data). Claude puts a placeholder; replace it before real use.
- [DECISION] Show the pages in docs/SCREENS.md to the client and note changes.
- [TEST] Open the owner pages on your phone (use the quick tunnel in docs/DEV_ENVIRONMENT.md) and check the layout at phone width.

## Phase 4 LLM
- [SETUP][BLOCKER] On your laptop: install Ollama from ollama.com. Claude gives the exact `ollama pull` commands. Start with a 4B-class model (qwen3.5:4b); a 6 GB GPU cannot hold 7 to 8B models comfortably.
- [TEST] Run `ollama ps` while a model answers; it must say 100% GPU. If not, close GPU-heavy apps or use a smaller model or context.
- [TEST] Run the eval script (scripts/llm-eval.ts; Claude gives the command) on 2 or 3 models and read every output. Ask a Hinglish speaker, ideally the owner, to judge quality. Record the results in docs/PROGRESS.md.
- [DECISION] Set a working OLLAMA_MODEL in .env. The FINAL model is chosen later on the client's GPU (it may be bigger); no code change is needed.

## Phase 5 Projects and tasks
- [TEST] Collect 3 to 5 REAL project descriptions from the owner and try them. Add any missing job roles in the UI.

## Phase 6 Updates
- [TEST] Write real technical updates and check the plain version makes sense to the owner.

## Phase 7 Realtime
- [SETUP] For phone push: run `pnpm env:setup --add-missing` (generates the VAPID keys), set `VAPID_SUBJECT=mailto:<owner email>` in `.env`, restart the server. Push needs https (the tunnel or the deployed site).
- [TEST] On the owner's real computer and browser: click "Enable alerts", set the volume, trigger a simulated idle event, confirm the beep with the employee's name. Browsers block sound until the page has been clicked.
- [TEST] On your phone: confirm the beep works only while the page is open. (R) Enable push notifications and confirm an alert arrives with the page closed. On iPhone, Add to Home Screen first.

## Phase 8 Agent core
- [SETUP] Install the dev build on the MacBook and on the Windows laptop (your dev laptop if it runs Windows).
- [TEST] Approve OS prompts. Test sleep and wake, Wi-Fi off for 5 minutes, shutdown, restart (autostart) and logout.

## Phase 9 Face and idle
- [BLOCKER][SETUP] Allow camera permission for the agent on macOS and Windows.
- [TEST] The five acceptance cases: your face, another person, empty chair, covered lens, no input. Also glasses, a dark room, a bright window behind the person, a second monitor. Tune FACE_MATCH_THRESHOLD from the results.
- [DECISION] What counts as background work for editors and designers (renders, exports); the exact idle policy.
- [LEGAL] Get the final consent wording approved and plan to collect signed consent from every employee.

## Phase 10 Restricted mode
- [SETUP][BLOCKER] Use the spare MacBook, with a separate STANDARD (non-admin) macOS user for the test employee and an admin account for you. NEVER your daily account.
- [SETUP] Run the one-time admin setup script (needs the Mac admin password). Claude explains each command and asks first.
- [TEST] Verify app bundle IDs on a real Mac, for example `osascript -e 'id of app "Visual Studio Code"'`. Confirm Antigravity's exact app name and domains.
- [DECISION] (answered 2026-12-08: no learn period; the mode starts On and blocks only during work sessions.) Watch "Blocked apps and websites" for the first days and allow what people need.
- [TEST] Run scripts/mac-unblock.sh and confirm the Mac returns to normal.
- [PAID][DECISION] Tell the client that without an MDM service the blocking is best-effort. MDM is a paid subscription if they want it stronger.

## Phase 10b Restricted mode on own laptops (work sessions only)
- [LEGAL] (done 2026-12-09: the client approved consent v2026-12-v5 and the consents are taken.) The paper form must say the same as the agent's text.
- [SETUP][BLOCKER before employees get the agent] A separate Windows test account (Settings > Accounts > Other users) and a spare Mac test user. NEVER your daily account (CLAUDE.md rule 6). A packaged agent is needed: the dev agent never touches the system. Quit your own dev agent while testing on the other Windows account (both use port 28100).
- [SETUP] After pulling: `pnpm db:migrate` (adds the Own laptops switch and the Windows apps list to the database), then `pnpm db:seed` (adds the default Windows apps and switches Own laptops On, only the first time). Done on the dev laptop's database on 2026-12-09.
- [TEST][BLOCKER before employees get the agent] Windows test account, Own laptops On: Start day → a non-allowed app closes after 30 s and a non-allowed site is refused; Stop and End day → everything works; quit the agent and end it from Task Manager during a session → internet back within a few seconds, the owner gets "agent closed"; restart the PC during a session → internet back after sign-in.
- [TEST] Spare Mac test user (not set up as a company MacBook): the same checks; note whether macOS lets the agent set the proxy for a standard user.
- [TEST] Emergency scripts: `scripts\win-unblock.ps1` (with `-Print` first) and `scripts/mac-unblock.sh --own`.
- [TEST] Check the default Windows apps' program files and publishers on a real laptop (Task Manager > Details > Properties > Digital Signatures) and add the missing publishers.
- [DECISION] (answered 2026-12-09: Own laptops starts On, all consents are taken.) Watch "Blocked apps and websites" for the first days and allow what people need; switch Own laptops to Log only if too much is blocked.

## Client change requests (Phases 13-17, built before Phase 11)
- [PAID][DECISION] Agree price and timeline with the client: salary slips (payroll) and field-worker location were outside the original quotation (PRD section 4).
- [DECISION] Optionally let Claude update docs/PRD.md and CLAUDE.md with the new roles (sub-admin, field worker, freelancer) and rules for location privacy and salary confidentiality. Claude does not edit them unless you ask.

## Phase 13 Departments, sub-admins, remove employee
- [DECISION] Check the starting departments: Development (frontend, backend, AI, full-stack), Graphics (graphic designer), Editing (editor). You can change them later on the Departments page.
- [SETUP] After pulling: `pnpm db:migrate`, then `pnpm db:seed` (adds the departments once).
- [TEST] As the owner, give a test employee sub-admin access to one department. Sign in as them (a private window): Team live, Team alerts and Team hours list only that department. Remove that access: the Team pages are gone at the next click.
- [TEST] Remove an employee: they disappear from the lists and cannot sign in; "Bring back" restores them (their face scan needs a re-scan code, as before).

## Phase 14 Projects and tasks for sub-admins, Completion tab
- [TEST] Give a project to a sub-admin; as the sub-admin assign its tasks to employees of their department; check the Completion page as owner, sub-admin and employee (desktop and phone).

## Phase 15 Work types: field workers and freelancers
- [LEGAL][BLOCKER for real use] Get consent v6 approved by the client (field workers' location at Start day, check-ins and End day, used for travelling allowance, kept 13 months). The paper form must say the same.
- [SETUP] Field workers need the HTTPS address (Cloudflare Tunnel, Phase 11 dry run) because phones allow location only over HTTPS.
- [TEST] On a real phone as a field worker: Start day, two check-ins at different places, End day; the owner sees the visits and km. Try once with location denied.
- [TEST] As a freelancer on the desktop agent: nothing is blocked; pick a task with "Working on"; the hours appear on that task.

## Phase 16 Breaks, holidays, paid leave, working-hours alerts
- [DECISION] Confirm the defaults: reminder when the break time is up, owner alert 5 minutes later; "day ended short" also checked at 00:05 for days never ended.
- [SETUP] Add this year's company holidays on the Holidays page.
- [TEST] On the agent and the web: take lunch, tea, tea; the next Break suggests End day; an extra break alerts the owner; overrun a tea break by 5 minutes; check the 8 h and 9 h notices (Claude gives a quick way to test without waiting 9 hours).

## Phase 17 Salary slips and freelancer statements
- [SETUP] Enter each employee's monthly salary and the rate per km in the app (owner only).
- [TEST] Check one slip by hand with a calculator (a full month, and one with holidays and paid leave). Download the PDF on a computer and on a phone.
- [DECISION] Tell employees that slips appear on the 12th for the previous month.

## Phase 11 Packaging and deployment (prepare on your laptop)
- [SETUP] Claude builds the Mac and Windows installers, install scripts and the deploy/ folder.
- [TEST] Dry-run production deployment on your laptop (production compose file plus a Cloudflare quick tunnel). Log in from the MacBook and your phone over HTTPS.
- [TEST] On the MacBook run the install script, then `xattr -l /Applications/<App>.app`: there should be no com.apple.quarantine entry. Confirm the app opens without a Gatekeeper warning, the camera prompt appears and the agent starts at login. If it is blocked, use the fallbacks in ARCHITECTURE section 11.
- [TEST] On Windows run the installer or the PowerShell script; note the SmartScreen steps (More info, Run anyway) for the guide.
- [DECISION] No Apple Developer account is needed. Optionally create a free self-signed code-signing certificate in Keychain Access so camera permission survives agent updates.

## On-site at the client's PC (after Phase 11)
- [SETUP] Always-on: disable sleep, set "restore power after outage" in BIOS, UPS if possible, auto-start Docker, Ollama and cloudflared at boot.
- [SETUP] Install Docker, Ollama and cloudflared. Pull the model and run the LLM eval on THEIR GPU; pick the best model that fits (OLLAMA_MODEL in .env).
- [SETUP] Create the Cloudflare account, add the client's domain and create the tunnel (steps in docs/DEPLOYMENT.md), or choose Tailscale if the client wants a private VPN.
- [SETUP] Firewall: block ports 11434 (Ollama) and 5432 (PostgreSQL) from the network.
- [SETUP] Backups: external disk or cloud folder for nightly dumps; do one restore test.
- [SETUP] Start with an empty database, create the owner account, set fresh secrets.
- [SETUP] Company MacBooks: create a standard (non-admin) account for each employee and keep the admin account with the owner; install the agent with the install script; run the one-time admin setup for restricted mode.
- [TEST] Log in from an employee's home internet over the public URL.
- If you use Claude Code on their PC at all, run /logout afterwards.

## Phase 12 Hardening and handover
- [TEST] Run docs/QA_CHECKLIST.md on real devices.
- [TEST] Pilot with 2 or 3 employees for about a week; fix what they report.
- [LEGAL] Collect signed employee consent.
- [SETUP] Change the seeded owner password, rotate every secret in .env, confirm .env is not in git, restore-test a backup.
- Hand over: source code, credentials, docs/DEPLOYMENT.md, owner and employee guides, a walkthrough session. Then request the final 50% payment per the quotation.

## Phase 18 Chat (client request 2026-12-15)
- [LEGAL] The client approves consent v8 (new paragraph: chat messages are stored, the owner can read every chat, also between employees; messages are never used by the AI).
- [SETUP] On the server PC: run `deploy\update.ps1` (or `update.sh`); it applies the migration. Rebuild and reinstall the desktop agents: every employee must accept v8 in the agent (or on the website) before the agent signs in again.
- [DECISION] Tell employees: they can message people of their own department and of their projects, the owner and their sub-admin; the owner can read every chat; there is no file sharing and no editing or deleting of messages.
- [TEST] On two phones: Rahul (Development) messages Priya (Development); Neha (Graphics) cannot message Rahul until they share a project; the owner sees both in All chats but cannot write in them; a push says "From Rahul Sharma" without the text.

## Phase 19 Clients (client request 2026-12-15)
- [LEGAL] The client approves the client terms (`client-2026-12-v1`, shown on the client registration form): the request and chat text is stored, only the owner of Leaders Key reads and answers it, it is never used by the AI, clients are never tracked, and how to close the account. Changing the text needs a new version.
- [SETUP] On the server PC: run `deploy\update.ps1` (or `update.sh`); it applies the `clients` migration. No agent rebuild is needed.
- [DECISION] Confirm my calls (docs/PROGRESS.md, Phase 19 decisions): no face scan for clients; Accept makes a project with no tasks from a name and summary the owner writes (the team never sees the client's text); a closed client account is kept until the client asks for it to be erased (since 2026-12-16: Erase data); the client's progress is completed tasks / all tasks; at most 10 waiting requests per client; a declined request's reason is optional and the client sees it.
- [TEST] On a phone: More > Clients > Add new client, register with the code in another browser, send a request, Accept it on the phone, add two tasks to the new project, complete one: the client sees "In progress" and 50%. The client's Chat lists only the owner; their address bar on /owner or /me pages lands back on My projects.

## Change 2026-12-16: erasing a client's data; deleting chats
- [LEGAL] The client approves client terms v2 (`client-2026-12-v2`): data is kept until the owner deletes it or the client asks for it to be erased; erasing deletes the name, email, phone, company, password, requests and chat messages for good, while projects made from requests stay.
- [LEGAL] Employee consent v8 says the owner can read every chat but not how long chats are kept or that the owner can delete a chat. If the client wants employees told, it needs consent v9 (every employee accepts it again). Not done yet: say if you want it.
- [SETUP] On the server PC: run `deploy\update.ps1` (or `update.sh`); it applies the `client_erasure` migration. No agent rebuild.
- [TEST] On a phone: delete a test chat (the other person's open chat says it is gone); Remove a test client, then Erase data: their card says Erased, they cannot log in, and their project stays on Projects.

## Change 2026-12-21: AI task suggestions for an accepted request; the request limit
- [SETUP] On the server PC: run `deploy\update.ps1` (or `update.sh`). No migration and no agent rebuild. It adds `CLIENT_PENDING_REQUESTS_MAX=10` to `deploy\.env`; change it there if a client needs more waiting requests.
- [TEST] Accept a client request, press **Generate tasks with AI** on the new project, change one suggestion, save, and send a task to an employee. Check the AI's suggestions with a real summary: the automatic tests use a fake AI.

## After delivery (tell the client)
- Keep the GPU PC updated and on UPS power; check backups monthly.
- After a macOS update, re-check the agent's permissions.
- Renew the domain and any certificates.
