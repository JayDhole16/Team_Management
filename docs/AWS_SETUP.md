# Moving Leaders Key to AWS Lightsail, with the AI on the office PC

This guide moves the live system from the office PC to an AWS Lightsail server in Mumbai. Only the AI (Ollama) stays on the office PC, joined to the server by a private WireGuard link. No code changes are needed: only settings.

Follow the parts in order and copy each command exactly. Words in `<angle brackets>` are placeholders for your own values. The office PC paths assume the project is in `C:\LeadersKey`. If it is somewhere else, use your path.

**Time:** about 3 to 5 hours, plus a short evening window for the switch (Part 6), when nobody is working.

## What runs where after the move

```
 Employees (office + home)                Internet              AWS LIGHTSAIL (Mumbai, always on)
 Browser / phone / desktop agent ── https://leaderskey.work ── Cloudflare ──┐
                                                                            │ outbound tunnel
                                               ┌────────────────────────────┴──────────────┐
                                               │ Docker                                    │
                                               │   cloudflared ──> server (web app + API)  │
                                               │                     └──> PostgreSQL       │
                                               │ WireGuard 10.8.0.1                        │
                                               └──────────────┬────────────────────────────┘
                                                              │ private link (UDP 51820)
                                               ┌──────────────┴────────────────────────────┐
                                               │ OFFICE PC: WireGuard 10.8.0.2             │
                                               │            Ollama on the GPU (AI only)    │
                                               └───────────────────────────────────────────┘
```

- **The address stays `https://leaderskey.work`.** The desktop agents have it built in, so they keep working without being reinstalled.
- **The office PC is needed only for the AI.** If it is off or offline, everything else keeps working: tasks can be written by hand, and screens show "AI offline". It only needs to be on during office hours.
- **Ollama is never open to the internet.** Only the AWS server can reach it, through the private link and the PC's firewall.
- **PostgreSQL has no open port.** Only the server container can reach it, as before.

## Part 0: before you start

- [ ] **The Leaders Key GitHub repository has the latest version.** The server is installed from it. Push `main` there first, and check that the latest commit shows on GitHub.
- [ ] **You can open the office PC** and run PowerShell as administrator.
- [ ] **A copy of `C:\LeadersKey\deploy\.env` is kept somewhere safe.** It holds the secrets and the face data encryption key: without it, backups of face scans and photos cannot be read. Never send it by email or chat.
- [ ] **Whose AWS account is this?** The server will hold salaries, hours and face data. It should be in Leaders Key's own AWS account. Moving it to another account later means repeating this guide.
- [ ] **Pick a quiet evening** for the switch (Part 6). While it runs, the site is down for about 30 to 60 minutes. The desktop agents keep their data and send it afterwards.

## Part 1: create the Lightsail server (15 minutes)

1. In the AWS console, open **Lightsail** and check the region is **Mumbai (ap-south-1)**.
2. **Create instance**:
   - Platform **Linux/Unix**, blueprint **OS Only > Ubuntu 24.04 LTS**.
   - SSH key: keep the default key, then **download it** (a `.pem` file). Keep it safe: whoever has it can open the server.
   - Plan: **4 GB RAM, 2 vCPU** (dual-stack). It can be resized later as more employees join.
   - Name: `leaderskey`.
3. **Static IP**: Networking > Create static IP > attach it to `leaderskey`. Write it down. This guide calls it `<STATIC_IP>`.
4. **Firewall**: Instance > Networking > IPv4 firewall:
   - Keep **SSH (TCP 22)**, and click "Restrict to IP address" with your own IP if possible.
   - **Delete HTTP (TCP 80)**. Nothing needs it: the website comes through the Cloudflare tunnel.
   - **Add a rule: Custom, UDP, port 51820**, for WireGuard. If the office has a fixed public IP, restrict the rule to it.
   - Do the same on the IPv6 firewall: delete HTTP, add UDP 51820.
5. **Automatic snapshots**: Instance > Snapshots > turn on **automatic snapshots** (daily). They let you rebuild the whole server if something goes wrong. They cost a little per GB a month.
6. **Budget alert**: in the AWS Billing console, create a monthly budget (for example $30) with an email alert, so the credit is never used up by surprise.

To open a terminal on the server, use the **Connect using SSH** button in Lightsail (it opens in the browser). Or, from the office PC's PowerShell:

```powershell
ssh -i <path-to-key.pem> ubuntu@<STATIC_IP>
```

## Part 2: prepare the server (20 minutes)

Run these on the server.

1. **Updates and swap.** Building the server needs more memory than 4 GB on its own, so add a 4 GB swap file:
   ```bash
   sudo apt-get update && sudo apt-get -y upgrade
   sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
   sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   sudo timedatectl set-timezone UTC
   ```
2. **Docker**, from Docker's own package source (docs.docker.com/engine/install/ubuntu):
   ```bash
   sudo apt-get install -y ca-certificates curl git
   sudo install -m 0755 -d /etc/apt/keyrings
   sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   sudo chmod a+r /etc/apt/keyrings/docker.asc
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
   sudo apt-get update
   sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   sudo usermod -aG docker ubuntu
   ```
   Then **close the terminal and connect again**, so the `docker` group applies. Check: `docker run --rm hello-world`.
3. **The project:**
   ```bash
   sudo mkdir -p /opt/leaderskey && sudo chown ubuntu:ubuntu /opt/leaderskey
   git clone https://github.com/leaderskey/Team-Management.git /opt/leaderskey
   ```
   If the repository is private, GitHub asks for a username and a **personal access token** (read-only access to that repository), not the account password.

## Part 3: the private link for the AI (WireGuard, 30 minutes)

### On the server

```bash
sudo apt-get install -y wireguard
sudo sh -c 'umask 077; wg genkey > /etc/wireguard/server.key'
sudo sh -c 'wg pubkey < /etc/wireguard/server.key > /etc/wireguard/server.pub'
sudo cat /etc/wireguard/server.pub
```

The last command prints the server's **public key**. Write it down: this guide calls it `<SERVER_PUBLIC_KEY>`. The public key is safe to share. The private key never leaves the server.

### On the office PC

1. Install **WireGuard for Windows** from wireguard.com/install.
2. Open it, then click **Add Tunnel > Add empty tunnel**. Name it `leaderskey`. WireGuard creates a key pair and shows the PC's **public key** at the top. Write it down: this guide calls it `<PC_PUBLIC_KEY>`.
3. Below the `PrivateKey` line it filled in, add these lines, then **Save**:
   ```ini
   Address = 10.8.0.2/32

   [Peer]
   PublicKey = <SERVER_PUBLIC_KEY>
   Endpoint = <STATIC_IP>:51820
   AllowedIPs = 10.8.0.1/32
   PersistentKeepalive = 25
   ```
   - `AllowedIPs = 10.8.0.1/32` means only traffic to the AWS server goes through the link. The PC's normal internet is not affected.
   - `PersistentKeepalive` keeps the link open through the office router. No router changes are needed.

### Back on the server

Create the server side of the link (replace `<PC_PUBLIC_KEY>`):

```bash
sudo tee /etc/wireguard/wg0.conf > /dev/null <<'EOF'
[Interface]
Address = 10.8.0.1/24
ListenPort = 51820
PostUp = wg set %i private-key /etc/wireguard/server.key

[Peer]
# Office PC: the AI (Ollama) only
PublicKey = <PC_PUBLIC_KEY>
AllowedIPs = 10.8.0.2/32
EOF
sudo chmod 600 /etc/wireguard/wg0.conf
sudo systemctl enable --now wg-quick@wg0
```

### Turn it on

On the office PC, click **Activate** on the `leaderskey` tunnel. An active tunnel starts again by itself after a restart, even before anyone signs in.

Check on the server: `sudo wg show`. It should show a **latest handshake** a few seconds ago. If not, check the Lightsail UDP 51820 rule, the two public keys and the static IP.

## Part 4: Ollama on the office PC (20 minutes)

The office PC already has Ollama and the model from the old setup.

1. **Which model?** In PowerShell, run `ollama list`. Use the model the system already uses, normally `qwen3.5:2b` on this PC's 4 GB graphics card. This guide calls it `<MODEL>`.
2. **Let Ollama accept connections from the link.** In PowerShell (not as administrator):
   ```powershell
   setx OLLAMA_HOST 0.0.0.0:11434
   ```
   Then quit Ollama from the system tray (right-click the icon > Quit) and start it again from the Start menu.
3. **Firewall: only the AWS server may reach Ollama.** The old setup has a rule blocking port 11434 for everyone, which would also block the AWS server. Replace it, in an **administrator** PowerShell:
   ```powershell
   Get-NetFirewallRule -DisplayName 'Leaders Key - block Ollama' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
   New-NetFirewallRule -DisplayName 'Leaders Key - Ollama from AWS only' -Direction Inbound -Protocol TCP -LocalPort 11434 -RemoteAddress 10.8.0.1 -Action Allow -Profile Any
   New-NetFirewallRule -DisplayName 'Leaders Key - block Ollama from others' -Direction Inbound -Protocol TCP -LocalPort 11434 -RemoteAddress @('0.0.0.0-10.8.0.0','10.8.0.2-255.255.255.255','::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff') -Action Block -Profile Any
   ```
   On Windows a block rule always wins over an allow rule. That is why the block rule covers every address **except** 10.8.0.1, the AWS server.
4. **Check from the server.** This should print the model list:
   ```bash
   curl -s http://10.8.0.2:11434/api/tags
   ```
5. **Check that the office network cannot reach it.** From another computer or phone on the office Wi-Fi, open `http://<PC's office IP>:11434`. It must **not** load. If it does, the firewall rules in step 3 did not apply: stop and fix them before going on.
6. **Keep it running in office hours.** These items from the old PC checklist still apply: automatic sign-in, Ollama in Startup apps, and no sleep during office hours. The PC no longer needs to be on at night. Docker Desktop is no longer needed on this PC after Part 6.

## Part 5: install Leaders Key on the server (45 to 60 minutes)

### 1. Copy the settings and the installers from the office PC

In PowerShell on the office PC:

```powershell
scp -i <path-to-key.pem> C:\LeadersKey\deploy\.env ubuntu@<STATIC_IP>:/opt/leaderskey/deploy/.env
scp -i <path-to-key.pem> -r C:\LeadersKey\deploy\downloads ubuntu@<STATIC_IP>:/opt/leaderskey/deploy/
```

`downloads` holds the desktop agent installers shown on the `/downloads` page.

### 2. Adjust the settings for the server

On the server:

```bash
cd /opt/leaderskey/deploy
chmod 600 .env
sed -i 's/\r$//' .env
grep -E '^TUNNEL_TOKEN=' .env > ~/tunnel-token.txt && chmod 600 ~/tunnel-token.txt
set_value() { grep -v -E "^$1=" .env > .env.tmp; printf '%s=%s\n' "$1" "$2" >> .env.tmp; cat .env.tmp > .env; rm .env.tmp; }
set_value TUNNEL_TOKEN ''
set_value BACKUP_DIR /opt/leaderskey/backups
set_value OLLAMA_BASE_URL http://10.8.0.2:11434
set_value OLLAMA_MODEL '<MODEL>'
```

What these do:
- `sed` removes Windows line endings from the copied file.
- The tunnel token is set aside in `~/tunnel-token.txt` and left empty for now. That way the new server does not take over the address before the switch in Part 6. **If both the PC and the server ran the tunnel at once, Cloudflare would split visitors between two different databases.**
- Everything else stays the same, especially the secrets and `FACE_ENCRYPTION_KEY`. Do not print the file or paste it anywhere.

### 3. Install

```bash
cd /opt/leaderskey
bash deploy/install.sh
```

This builds the server (10 to 20 minutes on this size), starts the database and the server, and waits until it answers. Because `deploy/.env` exists, it keeps it and asks no questions. The database is still empty: the data arrives in Part 6.

Check: `curl -s http://127.0.0.1:8080/api/v1/health` should answer.

### 4. Nightly backups

```bash
mkdir -p /opt/leaderskey/backups
( crontab -l 2>/dev/null; echo '0 2 * * * cd /opt/leaderskey && scripts/backup.sh >> /opt/leaderskey/backups/backup.log 2>&1' ) | crontab -
```

The server clock is UTC, so `0 2` runs at 07:30 India time. For 02:00 India time, use `30 20 * * *` instead.

## Part 6: the switch (one quiet evening, 30 to 60 minutes)

Do this when nobody is working. Visitors cannot open the site between step 1 and step 4.

1. **Stop the old system on the office PC**, keeping its database for the backup. In PowerShell:
   ```powershell
   cd C:\LeadersKey\deploy
   docker compose -f docker-compose.prod.yml --profile tunnel stop server cloudflared
   ```
2. **Take the final backup and copy it to the server:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\LeadersKey\deploy\backup.ps1
   scp -i <path-to-key.pem> <BACKUP_DIR>\leaderskey-<date>.dump ubuntu@<STATIC_IP>:/home/ubuntu/
   ```
   `<BACKUP_DIR>` is the backup folder in the PC's `deploy\.env`. Use the newest file.
3. **Restore it on the server.** First the test, which changes nothing, then the real restore:
   ```bash
   cd /opt/leaderskey
   bash deploy/restore.sh /home/ubuntu/leaderskey-<date>.dump --test
   bash deploy/restore.sh /home/ubuntu/leaderskey-<date>.dump
   ```
   The test prints counts of users, sessions and tasks: check that they look right. The real restore asks you to type `RESTORE`.
4. **Turn on the tunnel on the server:**
   ```bash
   cd /opt/leaderskey/deploy
   grep -v -E '^TUNNEL_TOKEN=' .env > .env.tmp && cat ~/tunnel-token.txt >> .env.tmp && cat .env.tmp > .env && rm .env.tmp
   docker compose -f docker-compose.prod.yml --profile tunnel up -d --force-recreate
   shred -u ~/tunnel-token.txt
   ```
   It is the same tunnel and the same token, so nothing changes in Cloudflare. In the Cloudflare dashboard (Zero Trust > Networks > Tunnels), the `leaderskey` tunnel should show **Healthy**, connected from the new server.
5. **Make sure the old system stays off.** On the office PC:
   ```powershell
   cd C:\LeadersKey\deploy
   docker compose -f docker-compose.prod.yml --profile tunnel down
   ```
   - **Never add `-v`**: the old database is your fallback for the next two weeks.
   - In Task Scheduler, **disable** the "Leaders Key backup" task, because there is no running database on the PC any more.
   - Docker Desktop can be set not to start with Windows.

## Part 7: checks (1 hour)

- [ ] `https://leaderskey.work` opens. The owner logs in with the usual password, not a new one.
- [ ] Owner > More > System status: **Server OK, Database OK, AI OK.**
- [ ] Today's employees, hours and tasks are there, the same as before the switch.
- [ ] One desktop agent: Start day, wait a minute, then the owner's live status shows it.
- [ ] **AI:** an employee writes a daily update and sees the plain-English preview. As the owner: Projects > New project > brief > Generate.
- [ ] **AI offline:** deactivate the WireGuard tunnel on the PC for a minute. The app should show "AI offline" and keep working. Then activate it again.
- [ ] A salary slip PDF downloads.
- [ ] Phone push notification and the alert sound work.
- [ ] `/downloads` lists the agent installers.
- [ ] Run one backup by hand: `cd /opt/leaderskey && scripts/backup.sh`. A file appears in `/opt/leaderskey/backups`.
- [ ] An uptime monitor (for example UptimeRobot, free) checks `https://leaderskey.work/api/v1/health` and emails the owner if it goes down.

## If something goes wrong: going back to the office PC

While the old database still exists (Part 6 step 5 kept it), you can switch back in 10 minutes:

1. On the server: `cd /opt/leaderskey/deploy && docker compose -f docker-compose.prod.yml --profile tunnel down`
2. On the office PC: `cd C:\LeadersKey\deploy`, then `docker compose -f docker-compose.prod.yml --profile tunnel up -d`
3. Put back the old Ollama setting (`setx OLLAMA_HOST 127.0.0.1:11434`, then restart Ollama) and the old firewall block rule (`install.ps1 -TasksOnly` as administrator).

Anything entered on the AWS server after the switch is not on the PC. Switch back only if the problem shows up quickly.

## Day-to-day on the server

Run these from `/opt/leaderskey/deploy`:

| What | Command |
|---|---|
| Status of the containers | `docker compose -f docker-compose.prod.yml ps` |
| Server log (last 100 lines) | `docker compose -f docker-compose.prod.yml logs --tail 100 server` |
| Restart everything | `docker compose -f docker-compose.prod.yml --profile tunnel restart` |
| Update to a new version | `cd /opt/leaderskey && git pull && bash deploy/update.sh` (it backs up first) |
| Is the AI link up? | `sudo wg show` (recent handshake) and `curl -s http://10.8.0.2:11434/api/tags` |
| Free disk space | `df -h /` |

Never run `docker compose down -v` or delete the `leaderskey_pgdata` volume: that deletes the database.

## Backups and money

- **Every night:** a database backup in `/opt/leaderskey/backups`, kept for `BACKUP_KEEP_DAYS` days (30 by default).
- **Every day:** a Lightsail automatic snapshot of the whole server, kept by AWS apart from the server's disk.
- **Every week:** copy the newest backup away from AWS, for example to the office:
  ```powershell
  scp -i <path-to-key.pem> ubuntu@<STATIC_IP>:/opt/leaderskey/backups/leaderskey-<date>.dump D:\LeadersKeyBackups\
  ```
  Keep the `.env` copy in a different place from the backups.
- **Restore test** every few months: `bash deploy/restore.sh <file.dump> --test`.
- **AWS free plan:** the credit ends after 6 months or when it is used up, whichever comes first. **Upgrade the account to a paid plan before then**, or AWS closes the account and the server stops. Any credit left over still counts after upgrading.
- **More employees:** when the server gets slow (check `docker stats` and `free -h`), take a snapshot and create a bigger instance from it (8 GB, then 16 GB for about 300 employees). Attach the same static IP to the new instance; nothing else changes.

## Limits of this setup

- **AI speed** depends on the office PC's graphics card (RTX 3050, 4 GB). It has not been measured with 300 people sending end-of-day updates at the same time. Test it before everyone joins. If it is too slow, a larger graphics card in the same PC is a one-time cost.
- **The AI is available only while the office PC is on** and its internet works. Outside those hours the app shows "AI offline", and everything else works.
- **The 300-employee load has not been tested** on any server. Start with the 4 GB plan and move up as more employees join.
