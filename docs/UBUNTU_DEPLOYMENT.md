# ChartroomERP — GitHub Export & Private LAN/VPN Linux Server Guide

## 1. Architecture Separation

ChartroomERP strictly separates three layers so software upgrades never threaten business data:

1. **Application Code (`chartroom-app` container)**: Stateless Node.js + Express + React bundle rebuilt cleanly from Git source.
2. **Relational Database (`chartroom-postgres` container)**: PostgreSQL 16 persisted in the named volume `chartroom_postgres_data`, evolved via forward-only SQL migrations in `db/migrations/`.
3. **Document & Logo Storage (`chartroom_document_storage` volume)**: CAD files, drawings, PDFs, specifications, test reports, and custom workspace logos stored outside the database by SHA-256 content key at `/var/lib/chartroom/documents`.

---

## 2. Export From AI Studio to Your Business GitHub Repository

1. Open your ChartroomERP workspace in **Google AI Studio** and click the **GitHub / Export to GitHub** button in the top toolbar.
2. Sign in to GitHub when prompted and authorize repository access for your **business GitHub organization** (or personal account).
3. Choose or create a repository (for example: `your-business/chartroom-erp`), select **Public** (MIT License) or **Private**, and push the codebase.
4. Once pushed, `.gitignore` automatically excludes runtime files (`.env*`, `data/`, `backups/`, `node_modules/`, `dist/`) so your server secrets and business records never enter Git history.

---

## 3. Install Locally on Your Docker-Ready Linux Server (Private LAN / VPN)

Run these commands on your Linux server over SSH:

```bash
# 1. Clone your business repository
sudo mkdir -p /opt/chartroom-erp && sudo chown "$USER":"$USER" /opt/chartroom-erp
git clone https://github.com/<your-business>/chartroom-erp.git /opt/chartroom-erp
cd /opt/chartroom-erp

# 2. Run the guided installer (auto-generates strong secrets, sets LAN/VPN URL, starts containers)
chmod +x scripts/*.sh
./scripts/install.sh
```

When prompted by `./scripts/install.sh`:
- **LAN/VPN URL**: Press Enter to accept your detected server IP (e.g., `http://192.168.1.50:3000`) or enter your Tailscale/WireGuard IP or hostname.
- **Host IP to bind**: Press Enter for `0.0.0.0` (accessible on your LAN & VPN), or enter your VPN interface IP (e.g., `100.x.y.z`) to restrict binding strictly to your VPN.
- **Host port**: Press Enter for `3000`.

> **PostgreSQL stays private**: `docker-compose.yml` binds PostgreSQL strictly to `127.0.0.1:5432` inside the Linux host—it is never exposed to the LAN or internet.

### Optional: Restrict Port 3000 to Private LAN / VPN in UFW

```bash
# Example: allow RFC1918 LAN subnets or Tailscale interface (adjust subnet to match your network)
sudo ufw allow from 192.168.0.0/16 to any port 3000 proto tcp
sudo ufw allow from 10.0.0.0/8 to any port 3000 proto tcp
sudo ufw allow from 100.64.0.0/10 to any port 3000 proto tcp   # Tailscale CGNAT range
```

---

## 4. First-Run Setup in Your Browser

Open `http://<your-server-lan-or-vpn-ip>:3000` from any browser on your LAN or VPN:

1. Enter your **Company / Workspace Name**, **Business Tagline**, and optional **Company Logo** (`PNG`, `JPEG`, or `WebP`).
2. Create your primary administrator account.
3. Choose whether to load the sample ocean-engineering dataset or start with a blank workspace.

---

## 5. Zero-Data-Loss Upgrades From GitHub

Whenever you (or an AI coding tool like GitHub Copilot / Claude Code) push updates to your business repository, upgrade the server with one command:

```bash
cd /opt/chartroom-erp
./scripts/upgrade.sh
```

`upgrade.sh` automatically:
1. Runs `./scripts/backup.sh` (PostgreSQL dump + Document Storage tarball + `SHA256SUMS`).
2. Pulls the latest commits via `git pull --ff-only`.
3. Rebuilds and restarts only the stateless `app` container (`docker compose up -d --build app`).
4. Verifies `/api/health` after any new `db/migrations/*.sql` files apply automatically inside PostgreSQL transactions.

---

## 6. Automated Daily Backups & Disaster Recovery

Add a daily 02:30 UTC cron job (`crontab -e`):

```cron
30 2 * * * cd /opt/chartroom-erp && ./scripts/backup.sh /var/backups/chartroom-erp >> /var/log/chartroom-backup.log 2>&1
```

To restore a verified snapshot:

```bash
./scripts/restore.sh /var/backups/chartroom-erp/<TIMESTAMP>
```
