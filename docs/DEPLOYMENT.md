# Deployment: installing Leaders Key on the server PC

This guide is for the person who installs Leaders Key on the client's GPU PC. You do not need Claude Code. Follow the sections in order. Each command is meant to be copied exactly.

The design behind it is in docs/ARCHITECTURE.md section 11.

## 1. What runs where

```
 Employees (office + home)                        Internet           SERVER PC (Windows, always on)
 Browser / phone / desktop agent ── https://work.<domain> ── Cloudflare ──┐
                                                                          │ outbound tunnel only
                                                     ┌────────────────────┴───────────────────────┐
                                                     │ Docker Desktop                              │
                                                     │   cloudflared ──> server (web app + API)    │
                                                     │                     ├──> PostgreSQL         │
                                                     │                     └──> Ollama (on the PC) │
                                                     │ Ollama (native, GPU)                        │
                                                     └─────────────────────────────────────────────┘
```

- **One address for everyone**, in the office or at home: `https://work.<client-domain>`. The browser camera and phone location only work over https.
- **No router changes.** The PC opens an outbound connection to Cloudflare. No port forwarding and no public IP are needed.
- **Cloudflare sees the traffic.** Traffic is decrypted at Cloudflare's edge, and the client agreed to this (PRD Q10 and Q18). The alternative is Tailscale (section 13).
- **Only the server can reach Ollama and PostgreSQL.** PostgreSQL has no port on the PC at all. Ollama listens on 127.0.0.1 only. The firewall also blocks 11434 and 5432.
- **The server port is open only on the PC itself:** `127.0.0.1:8080`, used for checks and backups.

The `deploy/` folder contains:

| File | Purpose |
|---|---|
| `docker-compose.prod.yml` | Database, server and Cloudflare tunnel |
| `.env.production.example` | Template for the settings (`deploy\.env`) |
| `install.ps1` | First installation |
| `update.ps1` | Update to a new version |
| `backup.ps1`, `restore.ps1` | Backups and restore |
| `downloads\` | Desktop agent installers shown on `/downloads` |
| `*.sh` versions | Linux / macOS server, see section 12 |

## 2. Server PC checklist (do this first)

Tick each item on-site.

- [ ] **Never sleeps.** Settings > System > Power: Screen "Never" is optional, **Sleep: Never**. Then turn hibernate off in an administrator PowerShell: `powercfg /hibernate off`.
- [ ] **Starts again after a power cut.** In the BIOS/UEFI, set "Restore on AC power loss" (or "AC back") to **Power On**. A UPS is strongly recommended.
- [ ] **Signs in by itself after a restart.** Docker Desktop and Ollama run in a user session, so they only start after someone signs in.
  - Create a dedicated Windows account for Leaders Key, e.g. `leaderskey`.
  - Turn on automatic sign-in for it with Microsoft's Sysinternals **Autologon** (download it from learn.microsoft.com, run it, enter the account and password).
  - Lock the screen afterwards (Windows key + L): the services keep running.
- [ ] **Windows Update does not restart it during work.** Settings > Windows Update > Advanced options > Active hours: for example 08:00 to 23:00.
- [ ] **Docker Desktop starts with Windows.** Docker Desktop > Settings > General > "Start Docker Desktop when you sign in". The containers come back by themselves (`restart: unless-stopped`).
- [ ] **Ollama starts with Windows.** The Ollama installer adds itself to Startup; check Task Manager > Startup apps > Ollama is Enabled.
- [ ] **cloudflared** runs as a container. It starts with Docker; nothing to install.
- [ ] **Nightly backups** to an external disk or a synced cloud folder (install.ps1 sets the task up; section 9).
- [ ] **Firewall** blocks ports 11434 and 5432 (install.ps1, as administrator).
- [ ] **An outside check that the site is up.** Use a free uptime monitor (e.g. UptimeRobot) on `https://work.<domain>/api/v1/health`. It emails the owner when the site is down.

> **The PC must stay on day and night, not only in office hours (PRD Q17).**
> - Field workers and late workers use it outside office hours.
> - The "day ended short" check runs at 00:05.
> - Salary slips are made at 00:00 on the 1st and published at 00:00 on the 12th.
> - While the PC is off, the desktop agents only queue their data. Nobody can log in.

## 3. Install the programs

1. **Docker Desktop**:
   - Get it from docker.com. Use the WSL 2 backend (the default) and restart when asked.
   - Open it once and accept the terms.
   - Docker Desktop is free for small businesses (fewer than 250 employees and less than $10 million revenue); check docker.com/pricing.
2. **Ollama** from ollama.com (Windows installer). Then, in PowerShell:
   ```powershell
   ollama pull qwen3.5:4b
   ollama run qwen3.5:4b "Say OK"
   ollama ps
   ```
   - `ollama ps` must say **100% GPU**.
   - The client's GPU (RTX 3050, 4 GB) may not hold the 4B model with its context. If it shows a CPU share, try `ollama pull qwen3.5:2b` and set `OLLAMA_MODEL=qwen3.5:2b` later in `deploy\.env`. Or keep 4b and set `OLLAMA_NUM_CTX=3072`.
   - Record the final model (PRD Q21). Model names change; check ollama.com/library.
   - **Do not** set `OLLAMA_HOST=0.0.0.0`. The default (127.0.0.1) is reachable from Docker Desktop through `host.docker.internal` and from nothing else on the network.
3. **Git** (git-scm.com) if you will get the code with `git clone`. Otherwise copy the project folder from a USB stick.

## 4. Cloudflare (the public address)

You need a domain the client owns. These steps use `work.leaderskey.example` as the example.

1. Create a free Cloudflare account and **add the domain** (Websites > Add a site, Free plan). At the registrar, change the nameservers to the two that Cloudflare shows. Wait until Cloudflare says "Active" (minutes to hours).
2. Go to Zero Trust > Networks > **Tunnels** > Create a tunnel > **Cloudflared** > name it `leaderskey`.
3. On the "Install connector" screen choose **Docker**. Copy only the long **token**, the part after `--token`. You will paste it into install.ps1. Do not run Cloudflare's own command.
4. **Public hostname**: subdomain `work`, domain the client's domain, service **HTTP** `server:4000`. Save.
   - `server` is the name of the Leaders Key container. cloudflared runs in the same Docker network.
5. Keep Cloudflare Access off at first: the app has its own login and rate limits.

The token is a secret: whoever has it can run the client's tunnel. It is stored only in `deploy\.env`.

## 5. Install Leaders Key

1. Put the project folder on the PC, e.g. `C:\LeadersKey`. Use either:
   - `git clone <private repo URL> C:\LeadersKey`, or
   - a copy of the folder without `node_modules`.
2. Open **PowerShell** (not as administrator) and run:
   ```powershell
   cd C:\LeadersKey
   powershell -ExecutionPolicy Bypass -File deploy\install.ps1
   ```
   It builds the server (5 to 15 minutes the first time) and creates `deploy\.env` with new random secrets. Then it asks for:
   - the **public address**: `https://work.<domain>`;
   - the **owner's email**: the owner logs in with it;
   - the **tunnel token** from section 4. You can press Enter and add it later.

   It then starts everything and waits until the server answers.
3. Then, in an **administrator** PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\install.ps1 -TasksOnly
   ```
   This adds the nightly backup task (02:00, or as soon as the PC is on) and the firewall rules.

### After installing

- [ ] Open `deploy\.env` in Notepad. Read `OWNER_PASSWORD`, log in at `https://work.<domain>` as the owner, then change the password. Do not change any other value in `deploy\.env` without a reason.
- [ ] Copy `deploy\.env` to a safe place, such as a password manager or an encrypted USB stick. **Without it, a backup's face scans and photos cannot be read** (they are encrypted with `FACE_ENCRYPTION_KEY`). It must not go in the same place as the backups.
- [ ] Owner > More > System status shows Server OK and Database OK.
- [ ] **AI check:** as the owner, Projects > New project > write a short brief > Generate. Tasks must appear.
  - If the AI shows as offline, check `ollama ps` and section 11.
  - Run the eval on this GPU from a developer laptop pointed at this Ollama, or on the PC if Node is installed: `pnpm llm:eval -- --model qwen3.5:4b`. Read the results (docs/PROGRESS.md, Phase 4).
- [ ] Add the company holidays (Holidays), check the departments, then invite employees (Add new employee). Start with an empty database: never copy test data or test faces here.
- [ ] Publish the agent installers (section 7) before employees register. The registration success screen links to `/downloads`.
- [ ] Phone push: VAPID keys were generated and `VAPID_SUBJECT` is the owner's email. Push works on the https address. On iPhone, add the site to the Home Screen first.

## 6. Settings (`deploy\.env`)

`install.ps1` fills this file. The values that matter on-site:

| Variable | What it is |
|---|---|
| `APP_BASE_URL` | The public address, `https://work.<domain>`. Used in the agent install commands. |
| `TUNNEL_TOKEN` | Cloudflare tunnel token. Empty = no tunnel (only this PC can use the app). |
| `CLIENT_IP_HEADER` | `cf-connecting-ip`, so login and code limits see each person's real address. Do not change. |
| `HTTP_PORT` | Port on this PC only (default 8080). |
| `OWNER_EMAIL`, `OWNER_NAME`, `OWNER_PASSWORD` | The first owner account, created at the first start. Changing them later does nothing. |
| `OLLAMA_MODEL`, `OLLAMA_NUM_CTX` | The AI model and its context size (section 3). |
| `OLLAMA_BASE_URL` | `http://host.docker.internal:11434`: Ollama on this PC, seen from Docker. |
| `PLAIN_LANGUAGE` | `english` (default) or `hinglish` for the owner's plain-language text. |
| `FACE_MATCH_THRESHOLD`, `FACE_DUPLICATE_THRESHOLD` | Face tuning (docs/PROGRESS.md, Phase 9). |
| `CLIENT_PENDING_REQUESTS_MAX` | How many project requests one client may have waiting for an answer (1 to 100, default 10). |
| `AGENT_MIN_VERSION` | Agents older than this must be reinstalled. |
| `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | Where nightly backups go, and how many days are kept. |
| `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `CODE_HASH_SECRET`, `FACE_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `VAPID_*` | Generated secrets. **Never change them** after the first start. A new `FACE_ENCRYPTION_KEY` makes every face scan and photo unreadable; new token secrets sign everyone out. |

After changing a value, apply it with:
```powershell
cd C:\LeadersKey\deploy
docker compose -f docker-compose.prod.yml --profile tunnel up -d
```

## 7. Desktop agent installers

The agent has the server address built in, so build the installers after the domain is known. Build them on your development computers, not on the server PC.

1. **Windows installer**, on a Windows computer with the project and `pnpm install` done:
   ```powershell
   $env:AGENT_SERVER_URL='https://work.<domain>'; pnpm --filter agent dist:win; Remove-Item Env:AGENT_SERVER_URL
   ```
2. **Mac installers**, on the MacBook (a Mac installer cannot be built on Windows). It builds Apple silicon and Intel:
   ```bash
   AGENT_SERVER_URL=https://work.<domain> pnpm --filter agent dist:mac
   ```
3. Collect them into one folder. `pnpm installers:collect` copies this computer's installers into `deploy/downloads` and adds them to `downloads.json` there, keeping entries for the other platform:
   1. On the Windows computer: `pnpm installers:collect`.
   2. Copy the resulting `deploy/downloads` folder to the MacBook's project, replacing its `deploy/downloads`.
   3. On the MacBook: `pnpm installers:collect`. The folder now has both.
   4. Copy that folder to `C:\LeadersKey\deploy\downloads` on the server PC. The `/downloads` page shows them at once; no restart is needed.
4. **How employees install** (also explained on the `/downloads` page):
   - **Windows:** in PowerShell run `irm https://work.<domain>/install-win.ps1 | iex`. It needs no administrator rights and Windows shows no SmartScreen warning.
     - Alternatively, download the `.exe`. Windows says "Windows protected your PC": click **More info**, then **Run anyway**. The installer is not signed with a paid certificate.
   - **Mac:** in Terminal run `curl -fsSL https://work.<domain>/install-mac.sh | bash`. It downloads with curl, checks the SHA-256, copies the app to /Applications, removes the quarantine flag and signs it on that Mac (ad-hoc). No Apple Developer account is needed.
     - Check it: `xattr -l "/Applications/Leaders Key Agent.app"` shows no `com.apple.quarantine`.
     - Fallback for a downloaded `.dmg`: `xattr -cr "/Applications/Leaders Key Agent.app"`, or open it once, then System Settings > Privacy & Security > **Open Anyway**.
5. **macOS permissions:**
   - **Camera:** allow it at the first presence check, or with "Test the camera" in the agent (System Settings > Privacy & Security > Camera).
   - **Notifications:** optional.
   - No screen recording or accessibility permission is needed.
   - An ad-hoc signature changes with every build, so macOS may ask for the camera again after an update. Optional: create a free self-signed "Code Signing" certificate in Keychain Access on the MacBook and build with `CSC_NAME="<certificate name>"`. macOS then keeps the camera permission across updates.
6. **Company MacBooks:**
   - The owner installs the agent with the Mac command above, as the Mac's admin, for each standard employee account.
   - Then do the one-time restricted-mode setup in docs/RESTRICTED_MODE.md. Copy the project's `scripts` folder onto the Mac for it.
   - Employees never see the warning screens.
7. After an agent update, raise `AGENT_MIN_VERSION` in `deploy\.env` only when the old version must stop working. Everyone then has to reinstall.

## 8. Updating

1. Get the new version:
   - with Git: `cd C:\LeadersKey` and `git pull`;
   - or copy the new project files over the old ones. Keep `deploy\.env` and `deploy\downloads`.
2. Run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\update.ps1
   ```
   It backs up the database first, then:
   - rebuilds the server;
   - adds any new settings to `deploy\.env` (existing values are never changed);
   - restarts everything and waits until the server answers.

   Database changes and new defaults are applied by the server when it starts. Running sessions continue; agents queue for the minute it is down.
3. If the agent changed, build and publish new installers (section 7).

## 9. Backups

- **Nightly:** the "Leaders Key backup" task (Task Scheduler) runs `deploy\backup.ps1` at 02:00, or at the next start if the PC was off.
  - It writes `BACKUP_DIR\leaderskey-<date>.dump`, checks that the file can be read, and keeps `BACKUP_KEEP_DAYS` days.
  - A log is kept in `BACKUP_DIR\backup.log`.
- **Put `BACKUP_DIR` on another disk**, such as an external USB disk or a folder synced to the cloud (OneDrive, Google Drive). Also keep a weekly copy away from the office.
- **By hand:** `powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\backup.ps1`
- **Restore test** (do it once after installing, then every few months). It changes nothing:
  ```powershell
  powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\restore.ps1 -File C:\LeadersKeyBackups\leaderskey-<date>.dump -Test
  ```
- **Real restore** replaces all data. It asks you to type RESTORE and needs the same `deploy\.env`:
  ```powershell
  powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\restore.ps1 -File C:\LeadersKeyBackups\leaderskey-<date>.dump
  ```
- **Moving to a new PC:**
  1. Install on the new PC with the old `deploy\.env` copied into its `deploy` folder before running install.ps1, so the secrets stay the same.
  2. Run `restore.ps1` with the last backup.
  3. Move the tunnel token. The address stays the same.

## 10. Day-to-day commands

Run these from `C:\LeadersKey\deploy`:

| What | Command |
|---|---|
| Status of the containers | `docker compose -f docker-compose.prod.yml ps` |
| Server log (last 100 lines) | `docker compose -f docker-compose.prod.yml logs --tail 100 server` |
| Restart everything | `docker compose -f docker-compose.prod.yml --profile tunnel restart` |
| Stop everything | `docker compose -f docker-compose.prod.yml --profile tunnel down` (data is kept) |
| Is the AI loaded on the GPU? | `ollama ps` |

Never run `docker compose down -v` or delete the `leaderskey_pgdata` volume: that deletes the database.

## 11. Troubleshooting

| Problem | What to check |
|---|---|
| The site does not open from outside | Is the PC on, signed in, and is Docker Desktop running? Check `docker compose ... ps` (cloudflared "Up"). In the Cloudflare dashboard the tunnel should be "Healthy". Is `TUNNEL_TOKEN` set in `deploy\.env`? |
| It works on the PC (`http://127.0.0.1:8080`) but not outside | It is the tunnel: check the token and the public hostname (`server:4000`, HTTP). |
| "AI assistant is offline" | Is Ollama running (`ollama ps`)? The model name in `OLLAMA_MODEL` must exist (`ollama list`). Tasks can still be written by hand. |
| The server keeps restarting | `docker compose ... logs server`. "Invalid environment configuration" names the setting to fix in `deploy\.env`. |
| Logins fail with "too many attempts" for everyone | `CLIENT_IP_HEADER=cf-connecting-ip` must be set (rate limits per person, not for the whole office). |
| A Mac says the agent "cannot be opened" | Use the install command, or the fallbacks in section 7. |
| Backups stopped | Read `BACKUP_DIR\backup.log`. Is the external disk connected? Task Scheduler > "Leaders Key backup" > Last run result. |

## 12. Linux server (not the client's setup)

The same files work on Linux with Docker Engine. Use `bash deploy/install.sh`, `deploy/update.sh`, `deploy/restore.sh` and `scripts/backup.sh` (cron line inside).

Moving the live system to AWS Lightsail, with the AI staying on the office PC: see docs/AWS_SETUP.md.

Ollama must listen where containers can reach it but the network cannot:
- `OLLAMA_HOST=172.17.0.1:11434` in Ollama's systemd service (`systemctl edit ollama`);
- keep `OLLAMA_BASE_URL=http://host.docker.internal:11434` (the compose file maps it to the host);
- block 11434 and 5432 with `ufw`.

## 13. Alternative: Tailscale instead of Cloudflare

Use this if the client does not want Cloudflare to see the traffic. Every employee device, including phones, must install Tailscale and sign in.

Business plans cost money per user: check tailscale.com/pricing.

1. Install Tailscale on the server PC.
2. Use `tailscale serve --bg 8080` for an https address inside the tailnet.
3. Set `APP_BASE_URL` to that address, leave `TUNNEL_TOKEN` empty and remove `CLIENT_IP_HEADER`.
4. Build the agent installers for that address.

## 14. Dry run on the developer laptop

This tests the production stack on the laptop before going on-site. It runs next to `pnpm dev` without touching the development database.

1. Start Docker Desktop and Ollama. Then, in PowerShell, from the project folder:
   ```powershell
   . .\deploy\lib.ps1
   docker compose -f deploy\docker-compose.prod.yml build server
   Invoke-SetupEnv @()
   ```
   This creates `deploy\.env` with fresh secrets. It is gitignored.
2. Start a quick tunnel in another window: `cloudflared tunnel --url http://localhost:8080`. It prints `https://<random>.trycloudflare.com`.
3. Put that address in `deploy\.env` as `APP_BASE_URL`. Leave `TUNNEL_TOKEN` empty. Then run `docker compose -f deploy\docker-compose.prod.yml up -d` and open `http://127.0.0.1:8080/status`.
4. Log in as the owner (password in `deploy\.env`) from the MacBook and the phone through the https address.
5. Build a Windows installer for that address (section 7) and collect it. `/downloads` shows it.
   - Install it only on the Windows **test account**, never your daily account (CLAUDE.md rule 6).
6. Afterwards: `docker compose -f deploy\docker-compose.prod.yml down`.
   - Add `-v` to delete the dry-run database too.
   - Delete `deploy\.env` when you no longer need it.
