# The Cuteticle Co. — HostGator cPanel Production Deployment Guide

This guide deploys **The Cuteticle Co.** to `https://cuteticle.sellbiashara.com` using Apache, PHP 8.2, MySQL 8, and cPanel Cron Jobs — **with zero Node.js, PostgreSQL, Composer, Docker, or Clerk dependencies in production**.

All paths are strictly scoped to The Cuteticle Co. and never touch existing Biashara websites, MySQL databases, email accounts, or Apache virtual hosts.

---

## Directory Architecture

| Purpose | Path on HostGator VPS | Publicly Accessible? |
|---|---|---|
| Public website & SPA assets | `/home/biashara/cuteticle.sellbiashara.com/` | Yes (Apache DocumentRoot) |
| Private PHP 8.2 backend & migrations | `/home/biashara/apps/cuteticle/` | **No** |
| Private environment secrets (`.env`) | `/home/biashara/config/cuteticle/.env` | **No** (`chmod 600`) |
| Persistent uploaded media | `/home/biashara/storage/cuteticle/` | **No** (served safely via `/api/storage/objects/*`) |
| Backups & release snapshots | `/home/biashara/backups/cuteticle/` | **No** |

---

## Step 1 — Create the MySQL 8 Database & Restricted User
1. Open **cPanel → MySQL® Databases**.
2. Create a dedicated database: `biashara_cuteticle`.
3. Create a dedicated restricted database user: `biashara_cuteticle_user` with a strong random password.
4. Assign `biashara_cuteticle_user` to `biashara_cuteticle` with ONLY `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, LOCK TABLES` privileges. Do not grant access to any other Biashara database.

## Step 2 — Upload & Extract `cuteticle-cpanel.zip`
Upload `cuteticle-cpanel.zip` via **cPanel File Manager** or `scp` to `/home/biashara/tmp/cuteticle-cpanel.zip`, then via **cPanel Terminal / SSH**:
```bash
mkdir -p /home/biashara/tmp/cuteticle-release
unzip -o /home/biashara/tmp/cuteticle-cpanel.zip -d /home/biashara/tmp/cuteticle-release
```

## Step 3 — Separate Initial Installation & Legacy Git Archival
Run the initialization pass first. This validates the extracted package structure, safely copies any legacy `.git` repository into `/home/biashara/backups/cuteticle/legacy-public-git-<timestamp>/` (removing only `.git` from the public root so private source history is not exposed while **keeping your existing public website online** until the replacement is ready), and creates `/home/biashara/config/cuteticle/.env` (`chmod 600`) **without running migrations or switching public files yet**:
```bash
bash /home/biashara/tmp/cuteticle-release/app/bin/deploy-cpanel.sh --init
```

## Step 4 — Configure Private Environment Variables
Edit `/home/biashara/config/cuteticle/.env` (`chmod 600`):
```bash
nano /home/biashara/config/cuteticle/.env
```
Fill in `DB_NAME`, `DB_USER`, `DB_PASS`, `APP_BASE_URL=https://cuteticle.sellbiashara.com`, and generate `APP_SECRET`:
```bash
/usr/local/bin/ea-php82 -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
```

## Step 5 — Validate Configuration, Sync Files & Apply MySQL 8 Migrations
Now run the deployment script without `--init`. It validates `.env` (rejecting placeholder secrets), verifies live MySQL 8 PDO connectivity, runs non-destructive versioned migrations (`migrate.php`), and switches the compiled frontend and public entry points into `/home/biashara/cuteticle.sellbiashara.com/`:
```bash
bash /home/biashara/tmp/cuteticle-release/app/bin/deploy-cpanel.sh
```
Verify `/home/biashara/cuteticle.sellbiashara.com/` contains ONLY the compiled frontend (`index.html`, `assets/`, `images/`), `.htaccess`, and `api.php` (and `.well-known/` if present).

## Step 6 — Migrate Existing Customer Data & Images
From your Replit/dev environment (where PostgreSQL is reachable):
```bash
node cpanel/database/pg-to-mysql-migrate.mjs > cuteticle-data-export.sql
node cpanel/app/bin/migrate-media.mjs ./exported-media/public
```
Upload `cuteticle-data-export.sql` and import it on cPanel:
```bash
mysql -u biashara_cuteticle_user -p biashara_cuteticle < cuteticle-data-export.sql
```
Copy `exported-media/public/*` into `/home/biashara/storage/cuteticle/public/`.

## Step 7 — Create the First Administrator (CLI Only)
Public admin registration is disabled. Provision Diana's administrator account over SSH:
```bash
/usr/local/bin/ea-php82 /home/biashara/apps/cuteticle/bin/setup-admin.php \
  --email="thecuteticleco@dianssingh.com" \
  --name="Diana Singh"
```
(Optionally enable TOTP Two-Factor Authentication inside `/admin` after signing in.)

## Step 8 — Configure PayWise (Sandbox First, Then Production)
1. In `/home/biashara/config/cuteticle/.env`, set:
   - `PAYWISE_ENV=sandbox`
   - `PAYWISE_API_BASE_URL=https://sandbox-api.paywise.co`
   - `PAYWISE_SUBSCRIPTION_KEY=...`
   - `PAYWISE_API_KEY=...`
   - `PAYWISE_MERCHANT_MOBILE=+1868...`
   - `APP_BASE_URL=https://cuteticle.sellbiashara.com`
2. Complete a sandbox card test through `https://cuteticle.sellbiashara.com/book` and confirm automatic verification on `/book/payment-result` and in `/admin` → **Payments**.
3. Switch to `PAYWISE_ENV=production`, `PAYWISE_API_BASE_URL=https://api.paywise.co`, and your live PayWise keys only after sandbox verification passes.

## Step 9 — Configure Resend Transactional Email
Add your verified domain sender and API key to `/home/biashara/config/cuteticle/.env`:
- `RESEND_API_KEY=re_...`
- `BOOKING_FROM_EMAIL=bookings@cuteticle.sellbiashara.com`
- `BOOKING_REPLY_TO_EMAIL=thecuteticleco@dianssingh.com`

## Step 10 — Create the cPanel Cron Job
Open **cPanel → Cron Jobs** and add a **Once Per Minute (`* * * * *`)** job:
```bash
mkdir -p /home/biashara/logs
```
Cron command:
```
* * * * * /usr/local/bin/ea-php82 /home/biashara/apps/cuteticle/bin/worker.php >> /home/biashara/logs/cuteticle-worker.log 2>&1
```
The worker acquires a MySQL mutex (`cron_locks`) so concurrent executions never duplicate emails or payment reconciliations.

## Step 11 — Verify SSL & API Connectivity
```bash
curl -fsS https://cuteticle.sellbiashara.com/api/healthz
curl -fsS https://cuteticle.sellbiashara.com/api/services | head -c 300
curl -fsS https://cuteticle.sellbiashara.com/api/payments/config
```
Verify direct browser navigation works for `/services`, `/book`, `/book/payment-result`, `/gallery`, `/contact`, and `/admin`.

## Step 12 — Testing & Launch Checklist
- Confirm `GET /api/healthz` returns `{"status":"ok","db":"mysql"}`.
- Verify `/admin` login, CSRF protection, and service/gallery editing.
- Verify `/book` Step 1–4 and a PayWise card booking + receipt download.
- Confirm `.env`, `.git`, and `.sql` paths return HTTP 403/404 when requested publicly.

## Step 13 — Deploying Subsequent GitHub Updates
Build a fresh `cuteticle-cpanel.zip` from the `cpanel-php-mysql` branch (`bash cpanel/scripts/build-cpanel-zip.sh`), upload it, and re-run `deploy-cpanel.sh`. Uploaded images in `/home/biashara/storage/cuteticle/` and secrets in `/home/biashara/config/cuteticle/.env` are never overwritten.

## Step 14 — Backup & Rolling Back Unsuccessful Updates
Create a full backup before any major update:
```bash
bash /home/biashara/apps/cuteticle/bin/backup-restore.sh backup
```
To roll back to a previous backup:
```bash
bash /home/biashara/apps/cuteticle/bin/backup-restore.sh restore /home/biashara/backups/cuteticle/backup-YYYYMMDD-HHMMSS
```
