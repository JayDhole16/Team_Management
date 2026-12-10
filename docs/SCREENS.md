# Screens — every page of the website and the agent

Build the pages that exist in each phase; later phases fill in the rest. Status badges: Working (green), Idle (amber), On break (blue), Day ended (grey), Offline (grey), Agent not running (red outline, shown when a session is open but no agent heartbeat arrives).

## 0. Public pages (before login)
**Login page**, one page with three links: Login | Register as employee | Forgot password.
- Login: email, password. Owner and employee use the same form; the role decides where they land.
- Register as employee: the wizard in docs/ONBOARDING_FLOW.md.
- Forgot password: "Ask the owner for a reset code", then email + code + new password.

## 1. Owner dashboard (left menu) — lands on Overview
1. **Overview** — cards: employees Working / Idle / On break / Offline; team hours today; open idle alerts; tasks by status; unread updates. Below: recent alerts and recent updates. Quick buttons: Add new employee, New project.
2. **Live status** — one card per employee: name, role, status badge, running session timer, hours today, last seen, last idle reason. Top bar: "Enable alerts" (unlocks sound) and an alerts panel. Clicking a card opens the employee page.
3. **Projects** — list of projects. "New project": big text box for the Hinglish description, Generate. Result page: technical summary, clarifying questions (if vague), editable task table (title, description, role, priority). Each task has Assign: employee search with role filter (pre-set to the task's role), then Send with project summary. Project page: summary, tasks and their status.
4. **Tasks** — board with columns Pending, In progress, Blocked, Completed; filters by employee, role, project. Button "Direct task": pick employee, write in plain words, see the technical version, edit, send.
5. **Employees** — table: name, role, device mode, status, idle interval, hours today and this month. Buttons: Add new employee (code modal), Pending invites. **Employee page:** profile; hours (today, month, per-day chart, session list including breaks); tasks; updates; idle events with reasons; settings (job role, device mode, idle interval); actions (issue password-reset code, issue face re-scan code, deactivate); device info (OS, agent version, last seen, tamper events).
6. **Hours and reports** — month picker; per employee: days worked, total hours, average per day, idle minutes; click through to per-day detail. (R) CSV export.
7. **Updates** — inbox of employee updates in plain language, unread badge, original technical text expandable, mark as read.
8. **Alerts** — history of idle and security alerts (employee, reason, time, acknowledged), acknowledge button.
9. **Access rules** — for company MacBooks: allowed apps and websites (add, remove, enable), learn mode toggle, log of attempted blocked items, tamper events.
10. **Settings** — LLM health (Ollama online, model name, Test button), default idle interval, owner profile and password, agent download links.
11. **Departments** (Phase 13) — departments with their job roles; add, rename, archive (only when nobody is in it); move a job role to another department; add a job role to a department. Employee page gains a **Sub-admin access** card (one checkbox per department) and the action **Remove employee** (was Deactivate; history kept). Employees page: department filter and a **Removed employees** list with **Bring back**.
12. **Completion** (Phase 14; menu, under More on a phone) — filters kept in the address: month (default this month: tasks completed in it plus tasks still open by its end) or **All time**, department, employee, project, status (Completed, In progress, Pending, Blocked, Not sent yet), **Clear filters**. Tiles: tasks, completed, done %, average time to done. Project cards ("Projects (tasks in this view)": with a month, only that month's tasks count): title, sub-admin, progress bar ("3 of 4 done (75%)"), counts per status. Tasks: a table on desktop, cards on a phone: title, project (or Direct task), employee, department, status, sent, completed, time to done ("5h 12m", "2d 4h"). Projects (Phase 14): each project shows its progress bar and its sub-admin; a project page has a **Sub-admin** card (pick an employee with sub-admin access, or "Nobody (only you)"; says when the chosen one has lost their access). Tasks made by a sub-admin say "Sent by <name> (sub-admin)".
13. (Later phases, outline) **Field visits** (15): per field worker and day, the check-ins and km. **Holidays** (16): company holidays; paid leave on the employee page. **Salary** (17): month overview with the total, slips per employee (draft from the 10th, add bonus/deduction lines, published on the 12th), PDF download.

### Owner on a phone
Same pages, same address, from anywhere. Below 768 px wide: bottom tab bar (Overview, Live, Alerts, Tasks, More), tables turn into cards, buttons at least 44 px tall, forms single column. Overview, Live status, Alerts and Updates are designed phone-first. "Add new employee" works on a phone (code shown large with Copy).
Alerts: "Enable alerts" turns on the in-page beep (works only while the page is open and the phone is unlocked). (R) "Enable notifications" subscribes the phone to push alerts. iPhone shows an "Add to Home Screen" hint first because push works only for the installed web app.

## 2. Employee dashboard (left menu) — lands on My Day
1. **My Day** — large session timer. Nothing starts at login: Start day, then Stop session (break) / Resume and End day (with a confirm; shows "You ended your day at 18:42. Today you worked 7h 42m" and offers Start work again, with a confirm); today's hours; this month's hours; badges: "Agent running" or a warning "Desktop agent not running", and "Face enrolled". Shortcut to the next pending task.
2. **My tasks** — tabs Pending, In progress, Blocked, Completed. Task card: title, technical description, project summary, priority, date assigned. Actions: Start, Mark blocked (with reason), Complete.
3. **Send update** — technical text box, optional task link, Preview plain version, Send. List of past updates with Read/Unread.
4. **My hours** — today, month total, per-day list, session list with breaks.
5. **Profile** — name, role, change password, enter a face re-scan code, download the desktop agent, device info.
Toasts: new task assigned.

### Sub-admin (an employee with access to one or more departments, Phase 13)
Extra menu items, only while the owner has given access: **Team live** (the Live status cards for their departments), **Team alerts** (alerts for their departments' employees, with Acknowledge, beep and push), **Team hours** (hours per employee of their departments, click through to the month). Each team page has Live · Alerts · Hours buttons at the top. On a phone the tab bar becomes My Day, My tasks, Updates, **Team** (open-alert badge) and **More** (My hours, Profile, Team alerts, Team hours, Log out). No phone numbers, device mode, face data, profile photos, salaries or edits. When the owner removes the access, the team pages say "No team access" at once. Phase 14: **Team projects** and **Team tasks** (also as Projects · Tasks buttons on every team page): the owner's Projects and Tasks pages for their scope (projects given to them or made by them, shown whole; tasks they sent, tasks of their departments' employees, their own). They can make projects with the AI or by hand, send direct tasks, and send, reassign, edit and delete open tasks, choosing only among their departments' employees and themselves ("<name> (me)"). On a phone they are under More. **Completion** for every employee: a sub-admin sees their scope with department and employee filters, everyone else their own tasks (left menu; on a phone a button on My tasks and under More for sub-admins). My tasks says "Direct task from the owner" or "Direct task from <name>".

## 3. Desktop agent (no website; small native windows)
- **Tray icon and menu** — session timer, Start day / Stop session (break) / Resume work / End day / Start work again (End day and Start work again ask first), Open dashboard, status line (Connected / Offline, restricted mode on/off), version.
- **First run** — consent screen, login, camera test (so the OS permission prompt appears while the employee is present), then Start day (nothing starts by itself).
- **Start prompt** — when the agent opens by itself (start-up, wake) with no session: "Start your day?" or "Start work?". Never after End day.
- **Idle alert modal** — beeps, "Are you there?", dismiss to acknowledge.
- **Camera indicator** — visible whenever the camera is in use.
- **Block notice** (restricted mode) — "This app or site is not allowed by Leaders Key", with a warning period before an app is quit.
- **Signed-out screen** — shown if the owner deactivates the account.

## 4. States every page must handle
Loading, empty (with a helpful next step), error, and "LLM unavailable" (manual entry still works). All times shown in Asia/Kolkata.
