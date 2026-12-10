# Restricted mode (company MacBooks and own laptops)

Restricted mode lets only approved apps and websites work **during a work session** (PRD A-6, A-7, O-9). On a break, before Start day and after End day nothing is restricted. It works in two ways:

- **Company MacBooks** (sections 1 to 8): set up once by an admin; websites stop while the agent is closed (fail-closed).
- **Employees' own laptops, Windows and Mac** (section 9, Phase 10b, approved 2026-12-08, CLAUDE.md rule 5): no setup; the agent changes the laptop's proxy settings only during a session and always puts them back, so the laptop is never left without internet. Controlled by the **Own laptops** switch on Access rules, which starts **On** (decided 2026-12-09).

**Not for every work type (Phase 15):** a **freelancer** is never restricted, on any computer. The server sends them `mode: OFF, ownMode: OFF`; a company MacBook that was set up keeps its website filter running but lets everything through, and the agent says "Restricted mode: not used (freelancer)". A **field worker** has no desktop agent at all (the website on their phone), so nothing is ever restricted for them. Switching someone to Freelancer turns restricted mode off at their agent's next sync.

Read this whole page before running any script. **Never try either on your own daily account** (CLAUDE.md rule 6). Use a spare Mac with a test user, or a separate Windows test account, first.

## 1. How it works

```
Employee's macOS account (standard user) on the company MacBook
  Chrome, Safari … ──system web proxy──> 127.0.0.1:28100   the agent's website filter
                                                            (allow / log / refuse by host name)
  Agent app check, every 3 s:  ps + Info.plist bundle id → warn → close
  Agent tamper check, every 5 s: scutil --proxy, setup file present, port held

Root helper (LaunchDaemon, installed once by an admin, runs every 15 s)
  employee's account on screen  → web + secure web proxy = 127.0.0.1:28100
  any other account / login     → our proxy entries turned off
```

Blocking happens only when **all** of these are true:

1. the owner set the employee to **Company MacBook**;
2. the agent runs on **macOS**;
3. the admin setup file `/Library/Application Support/LeadersKey/machine.json` exists and is owned by root;
4. the logged-in macOS account is the one named in that file;
5. the owner's mode on the **Access rules** page is **On** (the default);
6. the Mac was set up with `--enforce` (not log-only);
7. the employee is in a **work session**: after Start day, not on a break, not after End day, and signed in to the agent (decided 2026-12-08). The tray then says "Restricted mode: on"; outside a session it says "Restricted mode: paused (no work session)".

If a Company MacBook employee signs in on any other computer, the owner gets a **device mismatch** alert ("Company MacBook setting does not match this computer"), and that computer follows the **Own laptops** switch (section 9). Someone who is not set to Company MacBook and signs in on the restricted account of a set-up Mac is restricted like the Mac's own employee (since Phase 10b everybody is restricted during a work session); the owner still gets the mismatch alert.

Other details:

- **Only during a work session.** Start day (on the agent or the web) turns blocking on within a few seconds; Stop (a break), End day and sign-out turn it off at once. An app that was about to be closed is left alone, and its warning disappears. Outside a session nothing is counted for the owner either.
- **Websites.** HTTPS is judged by the host name only. The agent never opens or reads the encrypted traffic: there is no certificate interception. A website entry also allows its sub-sites (`github.com` allows `api.github.com`, not `evilgithub.com`). The Leaders Key server and the Mac itself (localhost) are always allowed. Sites typed as an IP address are refused, except the server's.
- **Apps.** Allowed: apps on the list, macOS itself (Finder, Dock, menu bar …), System Settings, the agent, and helper programs inside an allowed app. An allowed app must run from `/Applications`: a copy in the home folder does not count. A disallowed app gets a notice ("… will close, save your work") and closes after 30 s (5 s if it is reopened within 10 minutes).
- **Own proxy settings.** An allowed app started with switches that skip the Mac's proxy (for example `open -a "Google Chrome" --args --no-proxy-server`) is closed the same way and reported as "website blocking settings were changed". In Learn mode it is only reported.
- **Agent closed → no websites.** The helper keeps the proxy pointing at the agent while the employee's account is on screen. If the agent is quit, websites stop working until it is opened again, also on a break or after End day (decided 2026-12-08). Your admin account and the login window are not affected.
- **What the owner sees.** The names of apps and websites that are not on the list, with counts per day, never page contents (consent v2026-12-v4). They are counted only during a work session, at most 300 different items per Mac per day. Tamper alerts beep, show a toast and push. Blocked attempts are only listed and kept 90 days.

## 2. Before you start

- An admin account on the Mac that only the owner knows.
- The employee's account must be a **Standard** account (System Settings > Users & Groups). A standard user cannot change network settings, delete the setup or install apps into `/Applications`.
- No other standard accounts the employee could use, and the **Guest user turned off** (System Settings > Users & Groups, or `sudo /usr/sbin/sysadminctl -guestAccount off`). Another account is not restricted. The setup script warns when Guest is on.
- The Leaders Key agent copied into `/Applications` by the admin (Phase 8/11 build).
- The Mac connected to the internet.

## 3. Set up a company MacBook

All commands run in **Terminal, logged in as the admin**. `sudo` asks for the admin password.

1. Copy the repo's `scripts` folder into the **admin's own home folder** on the Mac (or clone the repo there). The script refuses to install a helper that other accounts could change. Run the scripts with `/bin/bash` as below, so it does not matter whether the copy kept their "executable" flag.
2. Optional: see every step without changing anything:
   ```
   /bin/bash scripts/mac/restricted-setup.sh --user <employee short name> --print
   ```
   The short name is the account's folder name under `/Users`.
3. Run the setup. On the **spare test Mac**, first without `--enforce` (log-only, nothing is blocked) to check it. On **employees' Macs**, add `--enforce` straight away (no learn period, decided 2026-12-08):
   ```
   sudo /bin/bash scripts/mac/restricted-setup.sh --user <employee short name>            # log-only
   sudo /bin/bash scripts/mac/restricted-setup.sh --user <employee short name> --enforce  # blocking
   ```
   It refuses an admin account, the admin who runs it, and system accounts. It asks before each step:
   1. **Writes `/Library/Application Support/LeadersKey/machine.json`** (owned by root): the employee's account, the port (28100) and `dryRun` (true without `--enforce`).
   2. **Installs the helper** `proxy-guard.sh` next to it.
   3. **Installs `/Library/LaunchDaemons/com.leaderskey.proxyguard.plist`.** macOS runs the helper as root (with the port) every 15 seconds and when network settings change.
   4. **Starts the helper** (`launchctl bootstrap`).

   What the helper does, every 15 s:
   - **Employee's account on screen:** it runs `networksetup -setwebproxy` / `-setsecurewebproxy <service> 127.0.0.1 28100` on every enabled network service. It sets the bypass list `localhost 127.0.0.1` and turns off automatic proxy (PAC), proxy auto-discovery and SOCKS. These are Mac-wide settings: the Mac cannot use another proxy, a PAC file or SOCKS for anyone while it is set up.
   - **Any other account on screen:** it turns off only proxy entries pointing at `127.0.0.1:28100`.
   - **Setup file missing or broken** (deleted by hand, not owned by root): it turns our proxy entries off for everyone, so a broken setup never leaves the Mac without websites. The agent stops filtering too and reports "setup removed".
   - It logs changes only, to `/Library/Logs/LeadersKey/proxy-guard.log`.
4. Log in as the employee, open the agent from `/Applications` and sign in. Open it once so it starts by itself at login.

### Verify

As the employee, in Terminal:

| Check | Expected |
|---|---|
| `/usr/sbin/scutil --proxy` | `HTTPEnable : 1`, `HTTPProxy : 127.0.0.1`, `HTTPPort : 28100`, and the same for `HTTPS…` |
| `/usr/bin/curl -I -x http://127.0.0.1:28100 https://github.com` | `HTTP/1.1 200 Connection Established`, then GitHub's answer |
| Agent tray, before Start day | "Restricted mode: paused (no work session)" |
| Agent tray, after Start day | "Restricted mode: on" (with `--enforce`), or "log only (dry run)" |
| Owner's Employee page, Device info | "Restricted mode: On (blocking)" or "Paused (not in a work session)", company MacBook setup done |

Then log in as the admin: websites work normally, and `scutil --proxy` shows no proxy within 15 s.

## 4. Finding an app's bundle id

On the Mac, in Terminal:

```
/usr/bin/osascript -e 'id of app "Visual Studio Code"'
```

This prints `com.microsoft.VSCode`. Use the name exactly as the app is called in `/Applications`, without `.app`. Add it on **Access rules > Allowed apps** with a name and this id.

The default list is a starting point (PRD Q4). Check every id on the Mac:

| App | Bundle id |
|---|---|
| VS Code | `com.microsoft.VSCode` |
| Docker Desktop | `com.docker.docker` |
| Terminal | `com.apple.Terminal` |
| Google Chrome | `com.google.Chrome` |
| Microsoft Excel | `com.microsoft.Excel` |
| Microsoft PowerPoint | `com.microsoft.Powerpoint` |
| WhatsApp | `net.whatsapp.WhatsApp` |
| MongoDB Compass | `com.mongodb.compass` |
| Canva | `com.canva.CanvaDesktop` |
| GitHub Desktop | `com.github.GitHubClient` |
| ChatGPT | `com.openai.chat` |
| Claude | `com.anthropic.claudefordesktop` |

Antigravity is not on the list until its bundle id and websites are confirmed.

Default websites (Access rules > Allowed websites): GitHub, Docker, Render, MongoDB, Vercel, Hostinger, Railway, ChatGPT/OpenAI, Claude/Anthropic, Groq, Canva, the Apple certificate checks, and for daily tasks (added 2026-12-08):

- **Google search:** `www.google.com`, `www.google.co.in`, `gstatic.com`. Not `google.com`, which would open every Google service (Drive, Translate …). The same host also serves Google Images and Maps.
- **Excel and PowerPoint:** `office.com`, `microsoft365.com`, `office.net`, `officeapps.live.com`, `onedrive.live.com`, `sharepoint.com`, and the sign-in sites `microsoftonline.com`, `login.live.com`, `msauth.net`, `msftauth.net`.
- **WhatsApp:** `whatsapp.com` (WhatsApp Web) and `whatsapp.net` (messages and media).

These were chosen without a Mac to try them on: check on the spare Mac that signing in to Office and WhatsApp works, and **Allow** anything else they need.

## 5. Rolling it out

Decided 2026-12-08: **On from the start, no learn period.**

1. **Test on the spare Mac first** (section 3, log-only, then `--enforce`), with the checks in docs/PROGRESS.md.
2. **Set up each employee's Mac with `--enforce`.** A Mac set up log-only can be switched later by re-running the setup with `--enforce` (same steps, `dryRun: false`).
3. **Access rules starts On.** Company MacBooks pick up a change within about a minute. It cannot be switched On while no app or no website is enabled.
4. **Watch "Blocked apps and websites" closely for the first days** and tap **Allow** on what people need. Expect background sites too (for example Chrome's and Microsoft's update servers): allow them if they keep appearing. If too much is blocked, switch to **Learn (log only)** for a while: nothing is blocked and everything not on the list is still listed.

## 6. Emergencies

- **Fastest, from anywhere:** Access rules > **Off**. Every company MacBook passes everything within about a minute, as long as the agent is running and online.
- **On the Mac, remove everything** (agent broken, no internet, or giving the Mac back). As the admin:
  ```
  sudo /bin/bash scripts/mac-unblock.sh
  ```
  It asks once, then:
  - stops and deletes the helper;
  - turns off the web and secure web proxy and clears the bypass list on **every** network service;
  - deletes `/Library/Application Support/LeadersKey` and the helper's logs;
  - shows `scutil --proxy` before and after.

  It works with the agent broken or uninstalled. The agent stops all blocking within about 5 s and the owner gets a "setup removed" alert; that alert is expected. Add `--print` to only see the steps. It does not bring back a PAC file, auto-discovery or SOCKS proxy the Mac used before the setup; set those again by hand if needed.
- **Never delete only the helper script** and leave the LaunchDaemon: nothing would turn the proxy off. Always use the unblock script.
- **Agent quit and websites stopped:** open the agent again from `/Applications`, or run the unblock script.
- **Own laptops:** see section 9, "Emergencies on an own laptop".

## 7. Known limitations (tell the client)

Without MDM, an employee who knows the tricks below can get around parts of it. Most are reported; none needs the admin password.

- **No MDM, so this is best-effort.** Anyone with the admin password can switch it off (it is detected and reported). MDM is a paid option. A stronger setup (a firewall rule that only lets the filter reach the internet) needs the filter to run as its own system user: possible later, with MDM or a signed installer.
- **Outside a work session nothing is blocked.** An employee who does not press Start day can use any app or website (and no work time is counted). After a restart of the agent without a connection to the server, nothing is blocked until the agent reaches the server and learns that a session is open.
- **Programs that ignore the system proxy are not website-filtered.** Examples: many Terminal tools (`curl`, `git`, `npm` unless configured), Docker, some VPN apps, and browser extensions that set their own proxy. Terminal stays on the default list because developers need it (decided 2026-12-08): with Terminal, a developer can reach any website from the command line.
- **Docker and `localhost`.** Everything on `localhost` is allowed (developers need it). A program run in Docker and published on `localhost` (for example a browser or proxy in a container) is reachable.
- **Hosting domains on the list** serve anyone's sites: `vercel.app`, `railway.app` and `githubusercontent.com` can host a web proxy. They stay on the list (decided 2026-12-08); allow only your own sub-sites (for example `myapp.vercel.app`) if that ever matters. `sharepoint.com` and `whatsapp.com` likewise open anyone's shared files and chats.
- **Port takeover.** While the agent is quit, another program the employee starts on port 28100 gets the website traffic. This is reported when the agent starts again ("another program took the website blocking port"); meanwhile the owner sees "Agent not running".
- **The agent can be ended with Terminal or Activity Monitor.** The employee then has no websites, and the owner sees "Agent not running".
- **App names can be faked from Terminal.** The app check reads the program path that macOS reports for each process; a program started from Terminal with a borrowed name (`exec -a`) can look like an allowed app. Checking each program's code signature is planned for the packaged build.
- **Local network pages** (`printer.local`, router pages) go through the filter and are blocked unless added.
- **Agent files.** The agent's own files (saved rules) are in the employee's home folder. An employee who edits them could loosen the rules until the agent next hears from the server (within 30 s while online).
- **Switching accounts.** For up to 15 s after switching between accounts, the proxy can still be set for the previous one.
- **Apple services.** Software Update, iCloud and the App Store go through the proxy too. Add their domains (for example `apple.com`, `icloud.com`) if they are needed.
- **Apps without a window** (background helpers installed by the admin) are not closed. **Helper apps outside `/Applications`** (for example Microsoft AutoUpdate for Excel, under `/Library/Application Support`) are closed like any app that is not on the list during a work session; check this on the spare Mac.
- **Command-line programs** that are not inside an `.app` are not checked.
- **An app without an app id, or outside `/Applications`,** cannot be allowed from "Blocked apps and websites": the page says why. Install it in `/Applications` (admin) first.

## 8. Files and settings

| What | Where |
|---|---|
| Setup file (root) | `/Library/Application Support/LeadersKey/machine.json` |
| Helper (root) | `/Library/Application Support/LeadersKey/proxy-guard.sh` |
| LaunchDaemon | `/Library/LaunchDaemons/com.leaderskey.proxyguard.plist` |
| Helper log | `/Library/Logs/LeadersKey/proxy-guard.log` |
| Agent: saved rules and unsent reports | `~/Library/Application Support/Leaders Key Agent/restriction.json`, `restriction-outbox.json` |
| Port | 28100 (`--port` on the setup script) |

**Development only** (never in a packaged agent):

- `LK_AGENT_MACHINE_FILE=<path>` points the agent at a test setup file without the root-ownership check.
- `LK_AGENT_DEV_PRETEND_MAC=1` runs only the website filter on a non-Mac. It changes no system setting and closes no app; try it with `curl -x http://127.0.0.1:28100 …`.
- Own laptops: a development agent (`pnpm agent:dev`) never changes the proxy settings and never closes apps. With Own laptops On it runs only the filter and shows "log only (dry run)". `LK_AGENT_DEV_OWN_SYSTEM=1` lifts this, **on a separate test account only**.

## 9. Own laptops (Windows and personal Macs)

### How it works

```
Employee's own laptop, during a work session only
  Browsers ──per-user proxy setting──> 127.0.0.1:28100   the agent's website filter (same as on the Mac)
  Agent app check, every 3 s: running programs with a window → warn → close
  Agent tamper check, every 5 s: proxy setting still ours, port held
On Stop (break), End day, sign-out, Quit, Own laptops Off → the old proxy settings are put back
```

- **Who:** every employee, on any Windows or Mac computer that is not a set-up company MacBook (decided 2026-12-08: no per-employee setting).
- **Which rules:** the same lists as the company MacBooks: websites, Mac apps (bundle ids), and **Allowed Windows apps** (program file, for example `code.exe`, and optionally the publisher that signed it).
- **When it blocks:** during a work session, when the **Own laptops** switch is **On** (it starts On: decided 2026-12-09, consent v5 is approved), the main switch is On, and the employee has accepted consent **v2026-12-v5** in the agent (after the agent update it shows the consent again and asks them to sign in again). Until they accept, that laptop is Off. The owner can switch Own laptops to Log only or Off at any time. What applies is the stricter of the two switches: main **Off** turns own laptops off too, main **Learn** makes them log only.
- **Log only:** the proxy is pointed at the filter during the session, nothing is blocked, and what is not on the lists is listed under "Blocked apps and websites" as "Would be blocked".
- **Windows:** the proxy is the per-user Windows setting (the one under Settings > Network & internet > Proxy). No admin rights are needed. Browsers that follow it (Chrome, Edge, and Firefox with its default "Use system proxy settings") are filtered. Local addresses (`localhost`, `127.0.0.1`, names without a dot) are not sent to the filter.
- **Windows apps:** allowed are programs on the list (and signed by the listed publisher, when one is given), everything under `C:\Windows` (Explorer, Settings, Task Manager, Store apps' window host; not the folders there that any user can write to, such as `C:\Windows\Temp`) and the agent. Others get the same notice and are asked to close after 30 s (5 s if reopened within 10 minutes), then ended 5 s later if they are still running, also when they only hid in the tray.
- **Personal Mac:** the same app check as on a company MacBook (bundle ids). The agent sets the web and secure web proxy with `networksetup` as the employee. These settings are the whole Mac's, so while another macOS account is on screen (fast user switching) they are put back and nothing is checked or counted. macOS may refuse this for a standard account: then the owner gets "the website filter could not be turned on" once per session, and app checks still run.
- **Agent quit, crash or restart during a session:** the laptop gets its normal internet back and the owner gets "the desktop agent was closed during a work session" (decided 2026-12-08). On Windows a small guard process (one hidden Windows PowerShell, only while the proxy is set) puts the settings back within about 2 s after the agent ends, even if it crashed; if the computer restarts or the employee signs out during a session, a one-time sign-in entry ("RunOnce") does it at the next sign-in. The agent never sets the proxy unless both are in place. On a Mac a small background watcher does it. When the agent starts again it checks once more, puts them back if needed and reports the closing (with the time it was last seen).
- **Only our settings are touched.** Settings are put back only if they still point at `127.0.0.1:28100`; if someone changed them during the session, they are left alone (and the owner got a "settings were changed" alert).
- **Tamper:** if the proxy setting is changed during a session, the owner gets "website blocking settings were changed" and the agent sets it again (every 5 s until it works). An allowed browser started with its own proxy switches (for example `chrome.exe --no-proxy-server`) is closed and reported. If the filter itself stops (another program takes its port), the settings are put back at once and the owner is told.
- **Never without internet:** if putting the settings back fails (the helper does not answer), the filter keeps running and lets everything through until it works.

### Rolling it out on own laptops

**Own laptops** starts **On** (decided 2026-12-09: the client approved consent v2026-12-v5). The seed switches it On once, when it adds the default Windows apps, and only if the Mac app, Windows app and website lists each have an enabled entry. It never switches it On again, so an owner who chose Off or Log only keeps that.

1. **Test first** on a separate Windows test account and a spare Mac test user (section 9 checks in docs/PROGRESS.md), with a packaged agent, **before employees get the agent**. Never on your daily account.
2. Check the **Allowed Windows apps** list with the employees: the program file names and publishers (see below). Add the missing ones.
3. Hand out the agent. Each employee accepts consent v2026-12-v5 in it; from then on their laptop is restricted during work sessions.
4. **Watch "Blocked apps and websites" closely for the first days** and tap **Allow** on what people need. If too much is blocked, switch **Own laptops** to **Log only** for a while. On cannot be chosen while no Windows app, Mac app or website is enabled.

### Finding a Windows program's file and publisher

In **Task Manager > Details**, right-click the program > **Properties**. The name at the top (for example `Code.exe`) is the program file. The **Digital Signatures** tab shows who signed it (for example `Microsoft Corporation`). Or, in PowerShell:

```
Get-Process code | Select-Object -First 1 Path
(Get-AuthenticodeSignature "<that path>").SignerCertificate.GetNameInfo('SimpleName', $false)
```

With a publisher, a renamed copy of another program is not allowed. Without one (Store apps such as WhatsApp carry no signature on the program file), any program with that file name passes.

### Emergencies on an own laptop

- **Fastest, from anywhere:** Access rules > Own laptops > **Off** (or the main switch Off). Each laptop puts its settings back within about a minute, as long as the agent is running and online.
- **On the laptop, Windows** (no admin needed), in PowerShell as that employee, from the repo or from the agent's data folder:
  ```
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\win-unblock.ps1 -Print   # only shows what it would do
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\win-unblock.ps1
  ```
  It puts back the proxy settings from the agent's backup (or turns the proxy off if it still points at `127.0.0.1:28100` and there is no backup) and removes the RunOnce entry. A copy is at `%APPDATA%\Leaders Key Agent\win-unblock.ps1`. By hand: Settings > Network & internet > Proxy > Manual proxy setup > **Off**.
- **On the laptop, Mac** (no admin needed), in Terminal as the employee:
  ```
  /bin/bash scripts/mac-unblock.sh --own --print   # only shows what it would do
  /bin/bash scripts/mac-unblock.sh --own
  ```
  It turns off the web and secure web proxy on every network service where they point at `127.0.0.1:28100`. It does not turn an automatic proxy setup script or auto-discovery back on; the agent does that at its next start (from its saved copy). By hand: System Settings > Network > the connection > Details > Proxies > turn off Web proxy and Secure web proxy.

### Known limitations on own laptops (tell the client)

- **The employee owns the laptop and can switch it off.** Quitting the agent, changing the proxy setting or ending the agent from Task Manager is reported, not prevented. On their own laptop this is best-effort by design.
- **Programs that ignore the system proxy are not website-filtered** (many command-line tools, Docker, VPN apps, browsers set to their own proxy). The same as on a company MacBook.
- **Store apps on Windows** run inside a Windows window host, so they count as part of Windows and are not closed. Their websites still go through the filter.
- **Windows publishers** are read from the program's digital signature. The first check of a new program takes a few seconds.
- **Personal Mac:** the proxy is set as the employee, which macOS can refuse for a standard account; then only apps are checked (and the owner is told once per session).
- **Agent closed during a session:** time stops counting as before (the session closes after 3 minutes without the agent). Shutting down, restarting or signing out of Windows during a session also counts as the agent closing: the owner gets the alert when the agent starts again.
- **No server, no Stop:** Stop and End day need the server. If it cannot be reached, the laptop stays in the session (restricted) until it can; signing out of the agent always ends it on the laptop.
- **One filter port per computer:** two people signed in to Windows at once (fast user switching) with the agent running in a session share port 28100: the second one gets "another program took the website blocking port" and is not website-filtered. Remember this when you test with a second Windows account on your own laptop: quit your own development agent first.
- **A development build** of the agent (run from the source code, not installed) only logs on an own laptop and shows "log only (dry run)". Employees get the installed agent.
- **Antivirus:** the Windows helper is a hidden Windows PowerShell that reads the proxy settings and running programs. Check on the test account that Windows Defender (or another antivirus) does not block it.

### Files (own laptops)

| What | Where |
|---|---|
| Backup of the old proxy settings (only during a session) | `%APPDATA%\Leaders Key Agent\own-proxy.json` or `~/Library/Application Support/Leaders Key Agent/own-proxy.json` |
| Windows restore script (copy written by the agent) | `%APPDATA%\Leaders Key Agent\win-unblock.ps1` |
| Windows one-time restore at sign-in (only during a session) | `HKCU\Software\Microsoft\Windows\CurrentVersion\RunOnce`, value `LeadersKeyRestoreProxy` |
| Emergency scripts | `scripts\win-unblock.ps1`, `scripts/mac-unblock.sh --own` |
