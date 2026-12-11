#!/usr/bin/env bash
# The Cuteticle Co. — Safe Scoped HostGator cPanel Installation & Deployment Script
# Strictly scoped ONLY to The Cuteticle Co. directories.
# Never modifies Biashara sites, other databases, email accounts, or Apache vhosts.
# Never overwrites /home/biashara/config/cuteticle/.env, /home/biashara/storage/cuteticle/,
# or /home/biashara/cuteticle.sellbiashara.com/.well-known/.
#
# Usage:
#   bash app/bin/deploy-cpanel.sh --init     # Safe initial setup: creates dirs, copies .env template,
#                                            # archives any legacy .git WITHOUT removing the live site
#   bash app/bin/deploy-cpanel.sh            # Validated staged deploy with flock locking, DB backup,
#                                            # migrations, live health checks & automatic app rollback

set -euo pipefail

PUBLIC_DIR="${CUTETICLE_PUBLIC_DIR:-/home/biashara/cuteticle.sellbiashara.com}"
APP_DIR="${CUTETICLE_APP_DIR:-/home/biashara/apps/cuteticle}"
CONFIG_DIR="${CUTETICLE_CONFIG_DIR:-/home/biashara/config/cuteticle}"
STORAGE_DIR="${CUTETICLE_STORAGE_DIR:-/home/biashara/storage/cuteticle}"
BACKUP_DIR="${CUTETICLE_BACKUP_DIR:-/home/biashara/backups/cuteticle}"
PHP_BIN="${CUTETICLE_PHP_BIN:-/usr/local/bin/ea-php82}"

if [ ! -x "$PHP_BIN" ] && command -v php >/dev/null 2>&1; then
  PHP_BIN="$(command -v php)"
fi

# Resolve extracted ZIP package root: ../.. relative to app/bin
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

MODE="deploy"
if [ "${1:-}" = "--init" ]; then
  MODE="init"
fi

MYSQL_CNF=""
cleanup() {
  if [ -n "$MYSQL_CNF" ] && [ -f "$MYSQL_CNF" ]; then
    rm -f "$MYSQL_CNF"
  fi
}
trap cleanup EXIT INT TERM

read_env_key() {
  local key="$1" file="$2"
  local line
  line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n1 || true)"
  if [ -z "$line" ]; then
    return 0
  fi
  local val="${line#*=}"
  val="${val%\"}" ; val="${val#\"}"
  val="${val%\'}" ; val="${val#\'}"
  printf '%s' "$val"
}

sync_dir() {
  local src="$1" dst="$2" preserve_well_known="${3:-0}"
  mkdir -p "$dst"
  if command -v rsync >/dev/null 2>&1; then
    if [ "$preserve_well_known" = "1" ]; then
      rsync -a --delete --exclude='.well-known' "$src/" "$dst/"
    else
      rsync -a --delete "$src/" "$dst/"
    fi
    return 0
  fi
  if [ "$preserve_well_known" = "1" ]; then
    find "$dst" -mindepth 1 -maxdepth 1 ! -name '.well-known' -exec rm -rf {} +
  else
    find "$dst" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  fi
  cp -a "$src/." "$dst/"
}

restore_snapshot() {
  local snap="$1"
  echo "[rollback] Automatically restoring previous application & public files from $snap ..." >&2
  if [ -d "$snap/app" ] && [ "$(ls -A "$snap/app" 2>/dev/null || true)" != "" ]; then
    sync_dir "$snap/app" "$APP_DIR" 0
  fi
  if [ -d "$snap/public" ] && [ "$(ls -A "$snap/public" 2>/dev/null || true)" != "" ]; then
    sync_dir "$snap/public" "$PUBLIC_DIR" 1
  fi
}

run_health_checks() {
  local site_url="$1"
  local base="${site_url%/}"
  local health_url="${base}/api/healthz"
  local services_url="${base}/api/services"
  local pay_url="${base}/api/payments/config"
  local home_url="${base}/"

  echo "[health] Checking ${health_url} ..."
  local body=""
  for attempt in 1 2 3 4 5; do
    if body="$(curl -fsS --max-time 15 "$health_url" 2>/dev/null)"; then
      if echo "$body" | grep -q '"status":"ok"' && echo "$body" | grep -q '"db":"mysql"'; then
        break
      fi
    fi
    if [ "$attempt" -eq 5 ]; then
      echo "[health] FAILED: ${health_url} did not return healthy MySQL JSON (got: ${body:-empty})" >&2
      return 1
    fi
    sleep 2
  done

  echo "[health] Checking ${services_url} ..."
  curl -fsS --max-time 15 "$services_url" >/dev/null
  echo "[health] Checking ${pay_url} ..."
  curl -fsS --max-time 15 "$pay_url" >/dev/null
  echo "[health] Checking ${home_url} ..."
  local html
  html="$(curl -fsS --max-time 15 "$home_url")"
  if ! echo "$html" | grep -qi "<html"; then
    echo "[health] FAILED: ${home_url} did not return HTML" >&2
    return 1
  fi
  echo "[health] All post-deployment health checks PASSED."
  return 0
}

backup_database_snapshot() {
  local env_file="$1" out_gz="$2"
  if ! command -v mysqldump >/dev/null 2>&1; then
    return 0
  fi
  local db_host db_port db_socket db_name db_user db_pass
  db_host="$(read_env_key DB_HOST "$env_file")"
  db_port="$(read_env_key DB_PORT "$env_file")"
  db_socket="$(read_env_key DB_SOCKET "$env_file")"
  db_name="$(read_env_key DB_NAME "$env_file")"
  db_user="$(read_env_key DB_USER "$env_file")"
  db_pass="$(read_env_key DB_PASS "$env_file")"

  MYSQL_CNF="$(mktemp)"
  chmod 600 "$MYSQL_CNF"
  {
    echo "[client]"
    printf 'user="%s"\n' "${db_user//\"/\\\"}"
    printf 'password="%s"\n' "${db_pass//\"/\\\"}"
    if [ -n "$db_socket" ]; then
      printf 'socket="%s"\n' "${db_socket//\"/\\\"}"
    else
      printf 'host="%s"\n' "${db_host:-127.0.0.1}"
      printf 'port="%s"\n' "${db_port:-3306}"
    fi
  } > "$MYSQL_CNF"

  echo "[backup] Creating pre-migration MySQL snapshot -> $out_gz ..."
  if mysqldump --defaults-extra-file="$MYSQL_CNF" --single-transaction --routines --triggers "$db_name" | gzip -c > "$out_gz"; then
    chmod 600 "$out_gz"
    echo "[backup] Pre-migration MySQL snapshot saved (database rollback remains explicit to protect new bookings/payments)."
  else
    rm -f "$out_gz"
    echo "[backup] WARNING: mysqldump failed; verify DB user privileges." >&2
  fi
  rm -f "$MYSQL_CNF"
  MYSQL_CNF=""
}

echo "=== The Cuteticle Co. Scoped cPanel Deployment ($MODE) ==="
echo "Package root: $PACKAGE_DIR"

# 1. Validate all expected package files BEFORE touching any production directory
for req in "app/bootstrap.php" "database/migrate.php" "public/index.html" "public/api.php" "public/.htaccess" "config/.env.example"; do
  if [ ! -f "$PACKAGE_DIR/$req" ]; then
    echo "ERROR: Expected package file missing: $PACKAGE_DIR/$req" >&2
    exit 1
  fi
done

mkdir -p "$PUBLIC_DIR" "$APP_DIR" "$CONFIG_DIR" "$STORAGE_DIR/public" "$BACKUP_DIR"

# Acquire exclusive deployment lock to prevent simultaneous deployments
LOCK_FILE="$BACKUP_DIR/.deploy.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "ERROR: Another Cuteticle deployment is already in progress." >&2
  exit 1
fi

ENV_FILE="$CONFIG_DIR/.env"
DEPLOY_LOG="$BACKUP_DIR/deployments.log"

# 2. Initial setup mode (--init): NEVER removes the existing live public website!
if [ "$MODE" = "init" ] || [ ! -f "$ENV_FILE" ]; then
  if [ -d "$PUBLIC_DIR/.git" ]; then
    TS="$(date -u +%Y%m%d-%H%M%S)"
    LEGACY_ARCHIVE="$BACKUP_DIR/legacy-public-git-$TS"
    echo "[init] Detected legacy Git repository in $PUBLIC_DIR."
    echo "[init] Copying full Git repository safely to $LEGACY_ARCHIVE (existing live site remains online)."
    mkdir -p "$LEGACY_ARCHIVE"
    cp -a "$PUBLIC_DIR/." "$LEGACY_ARCHIVE/"
    chmod -R go-rwx "$LEGACY_ARCHIVE"
    # Remove only the exposed .git metadata from PUBLIC_DIR so private source history is not web-accessible,
    # while leaving the existing public website files intact until the replacement is ready.
    rm -rf "$PUBLIC_DIR/.git"
    echo "[init] Archived legacy Git repository to $LEGACY_ARCHIVE and removed public .git exposure."
  fi

  if [ ! -f "$ENV_FILE" ]; then
    cp "$PACKAGE_DIR/config/.env.example" "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "[init] Created initial configuration template at $ENV_FILE (chmod 600)."
    echo "[init] STOP: Edit $ENV_FILE with real MySQL credentials and a 64-char hex APP_SECRET,"
    echo "[init] then run: bash $PACKAGE_DIR/app/bin/deploy-cpanel.sh"
    exit 0
  fi

  if [ "$MODE" = "init" ]; then
    echo "[init] $ENV_FILE already exists and was preserved. Run without --init when ready to deploy."
    exit 0
  fi
fi

# 3. Validate .env placeholders, 64-char hex APP_SECRET, DB credentials, and live MySQL 8 connectivity
APP_SECRET_VAL="$(read_env_key APP_SECRET "$ENV_FILE")"
DB_NAME_VAL="$(read_env_key DB_NAME "$ENV_FILE")"
DB_USER_VAL="$(read_env_key DB_USER "$ENV_FILE")"
DB_PASS_VAL="$(read_env_key DB_PASS "$ENV_FILE")"
DB_HOST_VAL="$(read_env_key DB_HOST "$ENV_FILE")"
DB_SOCKET_VAL="$(read_env_key DB_SOCKET "$ENV_FILE")"
SITE_URL="${CUTETICLE_SITE_URL:-$(read_env_key APP_BASE_URL "$ENV_FILE")}"
SITE_URL="${SITE_URL:-https://cuteticle.sellbiashara.com}"

if [ -z "$APP_SECRET_VAL" ] || echo "$APP_SECRET_VAL" | grep -Eqi 'REPLACE_WITH|generate_64_char'; then
  echo "ERROR: APP_SECRET in $ENV_FILE is missing or still a placeholder." >&2
  exit 1
fi
if ! echo "$APP_SECRET_VAL" | grep -Eq '^[0-9a-fA-F]{64}$'; then
  echo "ERROR: APP_SECRET in $ENV_FILE must be exactly 64 hexadecimal characters (generate with: php -r 'echo bin2hex(random_bytes(32));')." >&2
  exit 1
fi
if [ -z "$DB_NAME_VAL" ] || [ -z "$DB_USER_VAL" ]; then
  echo "ERROR: DB_NAME and DB_USER must be configured in $ENV_FILE." >&2
  exit 1
fi
if echo "$DB_PASS_VAL" | grep -Eqi 'REPLACE_WITH_STRONG_DB_PASSWORD|replace_with_strong_password'; then
  echo "ERROR: DB_PASS in $ENV_FILE still contains a placeholder value." >&2
  exit 1
fi
if [ -z "$DB_SOCKET_VAL" ] && { [ -z "$DB_HOST_VAL" ] || [ -z "$DB_PASS_VAL" ]; }; then
  echo "ERROR: DB_HOST and DB_PASS must be configured in $ENV_FILE for TCP MySQL connections." >&2
  exit 1
fi

echo "[validate] Testing MySQL 8 PDO connectivity using $ENV_FILE ..."
"$PHP_BIN" -r '
  require_once $argv[1] . "/app/src/Config.php";
  require_once $argv[1] . "/app/src/Database.php";
  Cuteticle\Config::load($argv[2]);
  Cuteticle\Database::pdo()->query("SELECT 1");
  echo "MySQL 8 connectivity verified.\n";
' "$PACKAGE_DIR" "$ENV_FILE"

# 4. If a legacy .git repo still exists in PUBLIC_DIR at deploy time, archive it safely before switching
TS="$(date -u +%Y%m%d-%H%M%S)"
if [ -d "$PUBLIC_DIR/.git" ]; then
  LEGACY_ARCHIVE="$BACKUP_DIR/legacy-public-git-$TS"
  echo "[safety] Archiving legacy Git repository from $PUBLIC_DIR -> $LEGACY_ARCHIVE ..."
  mkdir -p "$LEGACY_ARCHIVE"
  cp -a "$PUBLIC_DIR/." "$LEGACY_ARCHIVE/"
  chmod -R go-rwx "$LEGACY_ARCHIVE"
fi

# 5. Snapshot current live app & public files for automatic rollback + create pre-migration DB dump
RELEASE_BACKUP="$BACKUP_DIR/pre-deploy-$TS"
mkdir -p "$RELEASE_BACKUP/app" "$RELEASE_BACKUP/public"
if [ -d "$APP_DIR" ] && [ "$(ls -A "$APP_DIR" 2>/dev/null || true)" != "" ]; then
  sync_dir "$APP_DIR" "$RELEASE_BACKUP/app" 0
fi
if [ -d "$PUBLIC_DIR" ] && [ "$(ls -A "$PUBLIC_DIR" 2>/dev/null || true)" != "" ]; then
  sync_dir "$PUBLIC_DIR" "$RELEASE_BACKUP/public" 1
fi

backup_database_snapshot "$ENV_FILE" "$BACKUP_DIR/pre-deploy-$TS.sql.gz"

# 6. Switch staged release into production with automatic application-file rollback on failure
echo "[1/3] Syncing private PHP application -> $APP_DIR ..."
if ! sync_dir "$PACKAGE_DIR/app" "$APP_DIR" 0 || ! sync_dir "$PACKAGE_DIR/database" "$APP_DIR/database" 0; then
  restore_snapshot "$RELEASE_BACKUP"
  printf '%s | ROLLBACK | App sync failed; restored %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RELEASE_BACKUP" >> "$DEPLOY_LOG"
  exit 1
fi
chmod +x "$APP_DIR/bin/worker.php" "$APP_DIR/bin/setup-admin.php" \
  "$APP_DIR/bin/deploy-cpanel.sh" "$APP_DIR/bin/backup-restore.sh" 2>/dev/null || true

echo "[2/3] Running versioned non-destructive MySQL migrations ..."
if ! "$PHP_BIN" "$APP_DIR/database/migrate.php" --env="$ENV_FILE"; then
  echo "[migrate] Migration FAILED! Rolling back application files ..." >&2
  restore_snapshot "$RELEASE_BACKUP"
  printf '%s | ROLLBACK | Migration failed; restored %s (DB backup at pre-deploy-%s.sql.gz)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RELEASE_BACKUP" "$TS" >> "$DEPLOY_LOG"
  exit 1
fi

echo "[3/3] Syncing compiled frontend & public entry points -> $PUBLIC_DIR ..."
if ! sync_dir "$PACKAGE_DIR/public" "$PUBLIC_DIR" 1; then
  restore_snapshot "$RELEASE_BACKUP"
  printf '%s | ROLLBACK | Public sync failed; restored %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$RELEASE_BACKUP" >> "$DEPLOY_LOG"
  exit 1
fi

# 7. Execute post-deployment HTTP health checks & automatically roll back on failure
if [ "${CUTETICLE_SKIP_HEALTHCHECK:-0}" != "1" ]; then
  if ! run_health_checks "$SITE_URL"; then
    echo "[health] Post-deployment health checks FAILED! Automatically rolling back application files ..." >&2
    restore_snapshot "$RELEASE_BACKUP"
    run_health_checks "$SITE_URL" || true
    printf '%s | ROLLBACK | Health check failed for %s; restored %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$SITE_URL" "$RELEASE_BACKUP" >> "$DEPLOY_LOG"
    exit 1
  fi
fi

printf '%s | SUCCESS  | Deployed from %s (backup %s)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$PACKAGE_DIR" "$RELEASE_BACKUP" >> "$DEPLOY_LOG"
echo "Deployment complete! Production .env, database records, and uploads in $STORAGE_DIR were preserved."
