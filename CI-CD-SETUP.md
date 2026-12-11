# CI/CD Setup Guide — The Cuteticle Co. (GitHub Actions → HostGator cPanel)

This guide configures automated, zero-manual-upload deployments from GitHub (`https://github.com/mrforesite/CuteticleCo`, branch `cpanel-php-mysql`) to your HostGator cPanel VPS (`https://cuteticle.sellbiashara.com`).

Node.js, pnpm, TypeScript, and Vite run **only inside GitHub-hosted runners**. Nothing extra (no Node.js, npm, pnpm, PostgreSQL, Composer, or Docker) is installed on your HostGator VPS.

---

## Architecture & Safety Guarantees

| Guarantee | How It Is Enforced |
|---|---|
| **Genuine staged deployment** | Each release is unpacked and validated in its own directory `/home/biashara/releases/cuteticle/rel-<time>-<sha>/`. Production switches by atomically renaming the `apps/cuteticle` and docroot symlinks; nothing is ever synced into a live directory (see `cpanel/DEPLOYMENT-CPANEL.md`). |
| **Production data preserved** | `/home/biashara/config/cuteticle/.env`, `/home/biashara/storage/cuteticle/` (uploads + shared `.well-known/`), previous releases, and MySQL data are never overwritten. |
| **Fail-closed database safety** | A verified `mysqldump` (exit codes, `gzip -t`, `-- Dump completed` trailer) is mandatory; if it fails, **no migration runs** and production is untouched. |
| **Automatic rollback** | Every `curl` exit status and the JSON structure of `/api/healthz`, `/api/services` and `/api/payments/config` are checked after the switch; any failure restores the previous release (or the original directories on a first install, including empty ones). |
| **Isolated deploy identity** | GitHub connects as the dedicated system user **`ctcdeploy`**, never as `root` or the shared `biashara` cPanel account. `ctcdeploy` owns no website files. Its key is locked to a root-owned gate that accepts only three fixed command shapes and hands them to a root-owned runner via a single `sudo` rule. No remote shell command is ever evaluated. |
| **Tamper-evident uploads** | The release zip streams over the SSH channel's stdin; the runner verifies its SHA-256 against the value sent by the workflow before using it. |
| **No untrusted PR leaks** | Pull requests run `build-and-test` only; deploy jobs are gated to `cpanel-php-mysql` and the `production` GitHub Environment. |
| **No broken releases** | Every push runs `pnpm run typecheck`, `php -l`, the PHP 8.2 + MySQL 8 API suite, and the deployment fault-injection suite (`cpanel/tests/run-deploy-fault-tests.sh`, real Apache + PHP-FPM + MySQL) before deploying. |
| **No overlapping deploys** | GitHub `concurrency` (`cancel-in-progress: false`) plus a server-side `flock`. |

---

## 1. One-Time HostGator cPanel Server Setup

Complete Steps 1–10 of `cpanel/DEPLOYMENT-CPANEL.md` first (MySQL database, `.env`, the first manual `deploy-cpanel.sh` run, admin, cron). After that first deployment, `/home/biashara/apps/cuteticle/bin/release-manager.sh` exists and the server is ready for CI/CD.

Confirm the tools the deployment uses are present:
```bash
/usr/local/bin/ea-php82 -v
which unzip curl flock mysqldump gzip sha256sum sudo   # rsync is optional (cp -a fallback)
```

---

## 2. Create the Isolated Deploy Identity & Restricted Gate (as `root`, one time)

The old approach (a forced-command script under the `biashara` account that matched command prefixes and then ran `bash -c "$SSH_ORIGINAL_COMMAND"`) was unsafe: anything appended after an allowed prefix was executed (e.g. `'.../release-manager.sh' rollback --release=x; <any command>` ran the injected command), and because the key logged in directly as `biashara`, anything that slipped through had full access to every Biashara website, email and database file. Now the SSH login identity owns nothing, never gets a shell, and the only code that runs as `biashara` is a fixed, root-owned runner that re-validates its arguments and executes the Cuteticle release manager (which only touches the Cuteticle paths). It is replaced by:

```
GitHub Actions --ssh--> ctcdeploy (forced command, no pty/forwarding)
                          └─ /usr/local/libexec/cuteticle/deploy-gate        (root-owned, whole-string allow-list)
                               └─ sudo -u biashara /usr/local/libexec/cuteticle/release-runner   (root-owned, re-validates, verifies sha256, env -i)
                                    └─ release-manager.sh (from the verified zip / installed release)
```

The gate accepts exactly these commands (whole-string regex `^[a-z]+( [A-Za-z0-9-]+){0,3}$`, then per-argument validation). Everything else, including `;`, `|`, `$( )`, quotes, `/`, `..`, extra spaces, tabs, newlines, `scp` and `rsync`, is rejected with `DENIED`:
```
deploy <40-hex commit sha> <64-hex sha256 of the zip on stdin> <actor>
rollback <previous|rel-YYYYMMDD-HHMMSS-xxxxxxx> <actor>
list
```

The gate, runner and sudoers files are in this repository under `cpanel/deploy-gateway/`. Copy them to the server (e.g. `/root/cuteticle-deploy-gateway/`) and, **as root**:

```bash
# 1. Dedicated system user: no password, not in the biashara group, not a cPanel account
useradd --create-home --home-dir /home/ctcdeploy --shell /bin/bash ctcdeploy
passwd -l ctcdeploy
id ctcdeploy            # must NOT list the biashara group

# 2. Root-owned gate + runner (neither ctcdeploy nor biashara can modify them)
install -d -o root -g root -m 0755 /usr/local/libexec/cuteticle
install -o root -g root -m 0755 /root/cuteticle-deploy-gateway/cuteticle-deploy-gate     /usr/local/libexec/cuteticle/deploy-gate
install -o root -g root -m 0755 /root/cuteticle-deploy-gateway/cuteticle-release-runner  /usr/local/libexec/cuteticle/release-runner

# 3. Single sudo rule: ctcdeploy may run ONLY the runner, ONLY as biashara
install -o root -g root -m 0440 /root/cuteticle-deploy-gateway/sudoers.cuteticle-deploy /etc/sudoers.d/cuteticle-deploy
visudo -cf /etc/sudoers.d/cuteticle-deploy

# 4. Deploy key for GitHub Actions, locked to the gate
ssh-keygen -t ed25519 -C "github-actions-cuteticle-deploy" -f /root/cuteticle_github_deploy -N ""
install -d -o ctcdeploy -g ctcdeploy -m 0700 /home/ctcdeploy/.ssh
echo "restrict,command=\"/usr/local/libexec/cuteticle/deploy-gate\" $(cat /root/cuteticle_github_deploy.pub)" > /home/ctcdeploy/.ssh/authorized_keys
chown root:ctcdeploy /home/ctcdeploy/.ssh/authorized_keys
chmod 0640 /home/ctcdeploy/.ssh/authorized_keys   # ctcdeploy cannot rewrite its own key restrictions
```

`restrict` disables port, agent and X11 forwarding, PTY allocation and `~/.ssh/rc`. Because `authorized_keys` is root-owned, `ctcdeploy` cannot remove the `command=` restriction.

If your sshd uses `StrictModes yes` (the default), a root-owned `authorized_keys` is accepted. If `AllowUsers`/`AllowGroups` is set in `/etc/ssh/sshd_config`, add `ctcdeploy` there and reload sshd.

Check the gate from your own machine (using the new key):
```bash
ssh -i cuteticle_github_deploy ctcdeploy@<your-vps-host> list               # shows releases
ssh -i cuteticle_github_deploy ctcdeploy@<your-vps-host> 'list; id'         # DENIED: invalid characters or format
ssh -i cuteticle_github_deploy ctcdeploy@<your-vps-host>                    # DENIED: interactive sessions are not permitted
```

Copy the **private key** (`cat /root/cuteticle_github_deploy`) into GitHub Secrets (Step 4), then delete it from the server: `shred -u /root/cuteticle_github_deploy`.

If you previously installed the old wrapper, remove it: delete the `command="/home/biashara/releases/cuteticle/ssh-deploy-gate.sh"` line from `/home/biashara/.ssh/authorized_keys` and run `rm -f /home/biashara/releases/cuteticle/ssh-deploy-gate.sh /home/biashara/releases/cuteticle/release-manager.sh`.

Whenever `cpanel/deploy-gateway/*` changes in the repository, re-run step 2 (and 3 if the sudoers file changed) as root. GitHub Actions cannot change these files.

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
| `CPANEL_SSH_USER` | `ctcdeploy` (the workflow refuses `root` and `biashara`) |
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
4. Runs the deployment fault-injection suite against the built zip (real Apache 2.4 + PHP-FPM 8.2 + MySQL 8).
5. Streams the zip to the `ctcdeploy` gate (`deploy <sha> <sha256> <actor>`); the runner verifies the SHA-256.
6. Stages the new release, takes a verified MySQL backup (fail closed), runs non-destructive migrations, and atomically switches the symlinks.
7. Verifies `/api/healthz` (new release id), `/api/services`, `/api/payments/config`, `/` and `/release.json`; rolls back automatically on any failure.
8. Logs the deployed commit SHA and result in `/home/biashara/releases/cuteticle/deployments.log` and the GitHub Actions Job Summary.

---

## 7. Rollback & Database Recovery Strategy

### Option A — Roll Back via GitHub Actions UI
1. Go to **Actions → Build, Test & Deploy to HostGator cPanel → Run workflow**.
2. Select branch `cpanel-php-mysql`.
3. Set **Action** = `rollback`.
4. Set **Rollback release** = `previous` (or a specific release ID such as `rel-20261211-071746-abc1234`, listed by `ssh ctcdeploy@<host> list`).
5. Click **Run workflow**. Application files are restored immediately and verified with live health checks.

### Option B — Roll Back Directly on the VPS via SSH
```bash
# as biashara (cPanel Terminal)
bash /home/biashara/apps/cuteticle/bin/release-manager.sh list
bash /home/biashara/apps/cuteticle/bin/release-manager.sh rollback --release=previous --actor=manual
```

### Database Recovery Strategy
- **Mandatory pre-migration backup**: Before running migrations, `release-manager.sh` creates a compressed, verified MySQL snapshot at `/home/biashara/backups/cuteticle/pre-deploy-<release_id>.sql.gz`. If it cannot be created and verified, the deployment stops before any migration.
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
| `Permission denied (publickey)` | Confirm `CPANEL_SSH_USER=ctcdeploy`, `/home/ctcdeploy/.ssh` is `0700`, and `authorized_keys` is `root:ctcdeploy 0640`. Check `AllowUsers` in `sshd_config`. |
| `DENIED: ...` | The gate rejected the command. Only `deploy <sha40> <sha256> <actor>`, `rollback <release> <actor>` and `list` are accepted. |
| `sudo: a password is required` | `/etc/sudoers.d/cuteticle-deploy` is missing or invalid; reinstall it and run `visudo -cf`. |
| `RUNNER ERROR: sha256 mismatch` | The zip was corrupted in transit; re-run the workflow. |
| `BACKUP_FAIL` in `deployments.log` | `mysqldump` failed; no migrations ran. Check DB credentials and that the user has `LOCK TABLES`, and that `/home/biashara/backups/cuteticle` has free space. |
| `Another Cuteticle deployment is already in progress` | Wait for the active workflow run to finish, or check `ps aux \| grep release-manager` on the VPS. |
| `/.well-known/...` returns 404 after the first deploy | ACME/AutoSSL files now live in `/home/biashara/storage/cuteticle/well-known/` (shared by all releases); re-run AutoSSL if needed. |
| Health check fails & auto-rolls back | Inspect `/home/biashara/releases/cuteticle/deployments.log`, Apache error logs, and `/home/biashara/config/cuteticle/.env`. |
| `migrate.php` fails | Check MySQL credentials in `/home/biashara/config/cuteticle/.env` and ensure `biashara_cuteticle_user` has `CREATE, ALTER, INDEX` privileges on `biashara_cuteticle`. |
