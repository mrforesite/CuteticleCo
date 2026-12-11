# CI/CD Setup Guide — The Cuteticle Co. (GitHub Actions → HostGator cPanel)

This guide configures automated, zero-manual-upload deployments from GitHub (`https://github.com/mrforesite/CuteticleCo`, branch `cpanel-php-mysql`) to your HostGator cPanel VPS (`https://cuteticle.sellbiashara.com`).

Node.js, pnpm, TypeScript, and Vite run **only inside GitHub-hosted runners**. Nothing extra (no Node.js, npm, pnpm, PostgreSQL, Composer, or Docker) is installed on your HostGator VPS.

---

## Architecture & Safety Guarantees

| Guarantee | How It Is Enforced |
|---|---|
| **Production data preserved** | `/home/biashara/config/cuteticle/.env`, `/home/biashara/storage/cuteticle/`, `.well-known/`, previous recoverable releases, and MySQL tables are never overwritten. Any pre-existing `.git` repo in the document root is safely archived outside `public_html` before syncing. Only versioned, non-destructive SQL migrations run after validating `.env` and live MySQL PDO connectivity. |
| **Safe credential handling** | Neither `release-manager.sh` nor `backup-restore.sh` ever executes `.env` as shell code or passes MySQL passwords on the command line (`-p`); both use `chmod 600` temporary `--defaults-extra-file` configs with automatic `trap` cleanup. |
| **No root SSH access** | Workflow explicitly rejects `CPANEL_SSH_USER=root` and uses a dedicated restricted `biashara` SSH deploy key with strict host fingerprint verification (`StrictHostKeyChecking=yes`). |
| **No untrusted PR leaks** | Pull requests execute `build-and-test` only; the `deploy-production` job is gated to trusted commits on `cpanel-php-mysql` and protected by the `production` GitHub Environment. |
| **No broken releases** | Every push runs `pnpm run typecheck`, `php -l`, and the full PHP 8.2 + MySQL 8 test suite before building or deploying. |
| **No overlapping deploys** | GitHub Actions `concurrency` (`cancel-in-progress: false`) plus VPS `flock` lock prevent simultaneous deployments. |
| **Automatic rollback** | Every deploy snapshots live files and creates a pre-migration MySQL dump. If sync, migration, or live health checks fail, application files roll back automatically. |

---

## 1. One-Time HostGator cPanel Server Setup

Log into your VPS as the `biashara` account (not `root`) via **cPanel → Terminal** or SSH, and prepare the scoped directories:

```bash
mkdir -p \
  /home/biashara/cuteticle.sellbiashara.com \
  /home/biashara/apps/cuteticle \
  /home/biashara/config/cuteticle \
  /home/biashara/storage/cuteticle/public \
  /home/biashara/releases/cuteticle/incoming \
  /home/biashara/backups/cuteticle \
  /home/biashara/logs
```

Confirm PHP 8.2, `rsync`, `unzip`, `curl`, and `flock` are available:
```bash
/usr/local/bin/ea-php82 -v
which rsync unzip curl flock mysqldump
```

Make sure you have completed Steps 1, 4, 7, 8, 9, and 10 of `cpanel/DEPLOYMENT-CPANEL.md`:
- Created the MySQL 8 database `biashara_cuteticle` and restricted user.
- Created `/home/biashara/config/cuteticle/.env` (`chmod 600`) with MySQL, PayWise, Resend, and `APP_SECRET` values.
- Configured the once-per-minute Cron Job for `/home/biashara/apps/cuteticle/bin/worker.php`.

---

## 2. Generate a Dedicated Restricted SSH Deploy Key (Non-Root)

Do **not** reuse your personal SSH key or the VPS `root` account. Generate a dedicated Ed25519 key pair for GitHub Actions:

```bash
ssh-keygen -t ed25519 -C "github-actions-cuteticle-deploy" -f ~/.ssh/cuteticle_github_deploy -N ""
```

Authorize the public key on the `biashara` account with port-forwarding and agent-forwarding disabled, and restrict it via a forced-command wrapper so the deploy key can ONLY operate on Cuteticle release paths (and cannot touch any other Biashara website):
```bash
cat > /home/biashara/releases/cuteticle/ssh-deploy-gate.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
case "${SSH_ORIGINAL_COMMAND:-}" in
  "mkdir -p '/home/biashara/releases/cuteticle/incoming'")
    mkdir -p /home/biashara/releases/cuteticle/incoming ;;
  scp\ -t\ /home/biashara/releases/cuteticle/*)
    exec $SSH_ORIGINAL_COMMAND ;;
  "chmod +x '/home/biashara/releases/cuteticle/release-manager.sh' && '/home/biashara/releases/cuteticle/release-manager.sh' deploy "*)
    exec /bin/bash -c "$SSH_ORIGINAL_COMMAND" ;;
  "'/home/biashara/releases/cuteticle/release-manager.sh' rollback "*)
    exec /bin/bash -c "$SSH_ORIGINAL_COMMAND" ;;
  *)
    echo "Denied: restricted Cuteticle deploy key." >&2
    exit 1 ;;
esac
EOF
chmod 700 /home/biashara/releases/cuteticle/ssh-deploy-gate.sh

mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo "command=\"/home/biashara/releases/cuteticle/ssh-deploy-gate.sh\",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty $(cat ~/.ssh/cuteticle_github_deploy.pub)" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

Copy the **private key** (`cat ~/.ssh/cuteticle_github_deploy`) into GitHub Secrets (Step 4 below), then delete the private key file from the VPS (`rm -f ~/.ssh/cuteticle_github_deploy`).

---

## 3. Capture & Verify the Server's SSH Host Fingerprint

GitHub Actions enforces `StrictHostKeyChecking=yes` so deployments fail if the server identity ever changes unexpectedly. Capture your VPS host key fingerprint (replace `<your-vps-host>` and `<ssh-port>` — HostGator VPS commonly uses port `22` or `2222`):

```bash
ssh-keyscan -p <ssh-port> -t ed25519,rsa <your-vps-host>
```

Verify the fingerprint matches your HostGator VPS host key (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the server), then save the `ssh-keyscan` output for `CPANEL_SSH_KNOWN_HOSTS`.

---

## 4. Configure GitHub Actions Secrets & Environment

In GitHub, open **https://github.com/mrforesite/CuteticleCo → Settings → Environments**:
1. Create an environment named **`production`**.
2. Under **Deployment branches and tags**, select **Selected branches and tags** and add **`cpanel-php-mysql`** only.
3. Add these **Environment Secrets** inside **`production`**:

| Secret Name | Value |
|---|---|
| `CPANEL_SSH_HOST` | Your HostGator VPS hostname or IP (e.g. `cuteticle.sellbiashara.com` or server IP) |
| `CPANEL_SSH_PORT` | SSH port (`22` or `2222`) |
| `CPANEL_SSH_USER` | `biashara` (never `root`) |
| `CPANEL_SSH_PRIVATE_KEY` | Full contents of the dedicated Ed25519 private key (`-----BEGIN OPENSSH PRIVATE KEY----- ...`) |
| `CPANEL_SSH_KNOWN_HOSTS` | Verified `ssh-keyscan` output from Step 3 |

Never commit `.env`, private keys, or database passwords to the repository.

---

## 5. First Deployment

1. Confirm `/home/biashara/config/cuteticle/.env` exists on the VPS with valid `DB_*` credentials.
2. In GitHub, open **Actions → Build, Test & Deploy to HostGator cPanel → Run workflow**:
   - Branch: `cpanel-php-mysql`
   - Action: `deploy`
   - Dry run: `false` (or run with `true` first to verify build & MySQL 8 tests without touching the VPS)
3. Watch the workflow complete `build-and-test` → `deploy-production`.
4. After the first deploy succeeds, run the one-time CLI admin provisioning command on the VPS (if not already done):
   ```bash
   /usr/local/bin/ea-php82 /home/biashara/apps/cuteticle/bin/setup-admin.php \
     --email="thecuteticleco@dianssingh.com" \
     --name="Diana Singh"
   ```

---

## 6. Subsequent Automatic Updates from Replit

Every future update committed and pushed to `cpanel-php-mysql` automatically:
1. Installs dependencies with `pnpm install --frozen-lockfile`.
2. Runs `pnpm run typecheck`, PHP 8.2 syntax lint (`php -l`), and all PHP 8.2 + MySQL 8 automated tests.
3. Compiles the static React frontend (`VITE_AUTH_MODE=session`) and builds `cuteticle-cpanel.zip` + SHA-256 checksum.
4. Transfers the verified archive over SSH to `/home/biashara/releases/cuteticle/incoming/`.
5. Snapshots the live release and MySQL database, stages the new release, switches it into production, and runs non-destructive migrations.
6. Verifies `/api/healthz`, `/api/services`, `/api/payments/config`, and `/`.
7. Logs the deployed commit SHA and result in `/home/biashara/releases/cuteticle/deployments.log` and the GitHub Actions Job Summary.

---

## 7. Rollback & Database Recovery Strategy

### Option A — Roll Back via GitHub Actions UI
1. Go to **Actions → Build, Test & Deploy to HostGator cPanel → Run workflow**.
2. Select branch `cpanel-php-mysql`.
3. Set **Action** = `rollback`.
4. Set **Rollback release** = `previous` (or a specific release ID listed via `/home/biashara/releases/cuteticle/release-manager.sh list`).
5. Click **Run workflow**. Application files are restored immediately and verified with live health checks.

### Option B — Roll Back Directly on the VPS via SSH
```bash
/home/biashara/releases/cuteticle/release-manager.sh list
/home/biashara/releases/cuteticle/release-manager.sh rollback --release=previous --actor=manual
```

### Database Recovery Strategy
- **Automatic pre-migration backup**: Before switching any release, `release-manager.sh` creates a compressed MySQL snapshot at `/home/biashara/backups/cuteticle/pre-deploy-<release_id>.sql.gz`.
- **Why database rollback is explicit (never automatic)**: Automatically dropping/restoring a database after a deploy could erase new customer bookings or payments created during the window. Therefore, failed deployments roll back **application files automatically** while leaving database recovery intentional and auditable.
- **To restore a pre-migration MySQL backup**:
  ```bash
  # Put a maintenance notice if needed, then restore:
  gunzip -c /home/biashara/backups/cuteticle/pre-deploy-<release_id>.sql.gz \
    | mysql -u biashara_cuteticle_user -p biashara_cuteticle
  ```
  Or use `cpanel/app/bin/backup-restore.sh` for full DB + uploads snapshots.

---

## 8. Troubleshooting

| Symptom | Cause & Fix |
|---|---|
| `Host key verification failed` | Re-run `ssh-keyscan -p <port> <host>` and update `CPANEL_SSH_KNOWN_HOSTS`. |
| `Permission denied (publickey)` | Confirm `CPANEL_SSH_USER=biashara`, `~/.ssh/authorized_keys` is `chmod 600`, and `~/.ssh` is `chmod 700`. |
| `Another Cuteticle deployment is already in progress` | Wait for the active workflow run to finish, or check `ps aux \| grep release-manager` on the VPS. |
| Health check fails & auto-rolls back | Inspect `/home/biashara/releases/cuteticle/deployments.log`, Apache error logs, and `/home/biashara/config/cuteticle/.env`. |
| `migrate.php` fails | Check MySQL credentials in `/home/biashara/config/cuteticle/.env` and ensure `biashara_cuteticle_user` has `CREATE, ALTER, INDEX` privileges on `biashara_cuteticle`. |
