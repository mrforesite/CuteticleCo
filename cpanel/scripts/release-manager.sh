#!/usr/bin/env bash
# The Cuteticle Co. — Staged Production Release & Automatic Rollback Manager
# Runs on the HostGator cPanel VPS under the restricted `biashara` account.
# Zero Node.js, npm, pnpm, Composer, PostgreSQL, or root privileges required.
#
# Preserves:
#   - /home/biashara/config/cuteticle/.env
#   - /home/biashara/storage/cuteticle/
#   - /home/biashara/cuteticle.sellbiashara.com/.well-known/
#   - Previous recoverable releases in /home/biashara/releases/cuteticle/
#   - Production MySQL database records (only non-destructive migrations run)
#
# Usage:
#   release-manager.sh deploy   --archive=/path/to/cuteticle-cpanel.zip --sha=<git_sha> [--actor=<user>]
#   release-manager.sh rollback --release=<release_id|previous> [--actor=<user>]
#   release-manager.sh list

set -euo pipefail

PUBLIC_DIR="${CUTETICLE_PUBLIC_DIR:-/home/biashara/cuteticle.sellbiashara.com}"
APP_DIR="${CUTETICLE_APP_DIR:-/home/biashara/apps/cuteticle}"
CONFIG_DIR="${CUTETICLE_CONFIG_DIR:-/home/biashara/config/cuteticle}"
STORAGE_DIR="${CUTETICLE_STORAGE_DIR:-/home/biashara/storage/cuteticle}"
RELEASES_DIR="${CUTETICLE_RELEASES_DIR:-/home/biashara/releases/cuteticle}"
BACKUP_DIR="${CUTETICLE_BACKUP_DIR:-/home/biashara/backups/cuteticle}"
PHP_BIN="${CUTETICLE_PHP_BIN:-/usr/local/bin/ea-php82}"
SITE_URL="${CUTETICLE_SITE_URL:-https://cuteticle.sellbiashara.com}"
KEEP_RELEASES="${CUTETICLE_KEEP_RELEASES:-5}"

if [ ! -x "$PHP_BIN" ] && command -v php >/dev/null 2>&1; then
  PHP_BIN="$(command -v php)"
fi

LOCK_FILE="$RELEASES_DIR/.deploy.lock"
DEPLOY_LOG="$RELEASES_DIR/deployments.log"
CURRENT_FILE="$RELEASES_DIR/CURRENT_RELEASE"
PREVIOUS_FILE="$RELEASES_DIR/PREVIOUS_RELEASE"
MYSQL_CNF=""

cleanup() {
  if [ -n "$MYSQL_CNF" ] && [ -f "$MYSQL_CNF" ]; then
    rm -f "$MYSQL_CNF"
  fi
}
trap cleanup EXIT INT TERM

mkdir -p "$PUBLIC_DIR" "$APP_DIR" "$CONFIG_DIR" "$STORAGE_DIR/public" "$RELEASES_DIR" "$BACKUP_DIR"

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

log_entry() {
  local status="$1" release_id="$2" sha="$3" actor="$4" detail="$5"
  local ts
  ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf '%s | %-12s | release=%s | sha=%s | actor=%s | %s\n' \
    "$ts" "$status" "$release_id" "$sha" "$actor" "$detail" | tee -a "$DEPLOY_LOG"
}

run_health_checks() {
  local base="${SITE_URL%/}"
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
    echo "[health] FAILED: ${home_url} did not return HTML document" >&2
    return 1
  fi

  echo "[health] All post-deployment health checks PASSED."
  return 0
}

backup_database_if_configured() {
  local release_id="$1"
  local env_file="$CONFIG_DIR/.env"
  if [ ! -f "$env_file" ] || ! command -v mysqldump >/dev/null 2>&1; then
    echo "[backup] Skipping pre-migration mysqldump (.env or mysqldump unavailable)."
    return 0
  fi

  local db_host db_port db_socket db_name db_user db_pass
  db_host="$(read_env_key DB_HOST "$env_file")"
  db_port="$(read_env_key DB_PORT "$env_file")"
  db_socket="$(read_env_key DB_SOCKET "$env_file")"
  db_name="$(read_env_key DB_NAME "$env_file")"
  db_user="$(read_env_key DB_USER "$env_file")"
  db_pass="$(read_env_key DB_PASS "$env_file")"

  if [ -z "$db_name" ] || [ -z "$db_user" ]; then
    echo "[backup] DB_NAME/DB_USER not configured; skipping mysqldump."
    return 0
  fi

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

  local dump_path="$BACKUP_DIR/pre-deploy-${release_id}.sql.gz"
  echo "[backup] Creating pre-migration MySQL snapshot -> $dump_path ..."
  if mysqldump --defaults-extra-file="$MYSQL_CNF" --single-transaction --routines --triggers "$db_name" | gzip -c > "$dump_path"; then
    chmod 600 "$dump_path"
    echo "[backup] MySQL snapshot saved ($dump_path)."
  else
    rm -f "$dump_path"
    echo "[backup] WARNING: mysqldump failed; continuing (verify DB user privileges)." >&2
  fi
  rm -f "$MYSQL_CNF"
  MYSQL_CNF=""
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

sync_release_into_production() {
  local stage_dir="$1"
  sync_dir "$stage_dir/app" "$APP_DIR" 0
  sync_dir "$stage_dir/database" "$APP_DIR/database" 0
  chmod +x "$APP_DIR/bin/worker.php" "$APP_DIR/bin/setup-admin.php" \
    "$APP_DIR/bin/deploy-cpanel.sh" "$APP_DIR/bin/backup-restore.sh" 2>/dev/null || true

  sync_dir "$stage_dir/public" "$PUBLIC_DIR" 1
}

restore_snapshot() {
  local snapshot_dir="$1"
  echo "[rollback] Restoring previous application and public files from $snapshot_dir ..."
  if [ -d "$snapshot_dir/app" ]; then
    sync_dir "$snapshot_dir/app" "$APP_DIR" 0
  fi
  if [ -d "$snapshot_dir/public" ]; then
    sync_dir "$snapshot_dir/public" "$PUBLIC_DIR" 1
  fi
}

prune_old_releases() {
  local keep="$KEEP_RELEASES"
  local current_id="" prev_id=""
  [ -f "$CURRENT_FILE" ] && current_id="$(cat "$CURRENT_FILE")"
  [ -f "$PREVIOUS_FILE" ] && prev_id="$(cat "$PREVIOUS_FILE")"

  local dirs
  dirs="$(ls -1dt "$RELEASES_DIR"/rel-* 2>/dev/null || true)"
  local count=0
  for d in $dirs; do
    count=$((count + 1))
    local base
    base="$(basename "$d")"
    if [ "$count" -gt "$keep" ] && [ "$base" != "$current_id" ] && [ "$base" != "$prev_id" ]; then
      rm -rf "$d"
    fi
  done
}

# Acquire exclusive lock to prevent simultaneous deployments on the VPS
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "ERROR: Another Cuteticle deployment is already in progress on this server." >&2
  exit 1
fi

CMD="${1:-}"
shift || true

ARCHIVE=""
SHA="unknown"
ACTOR="github-actions"
TARGET_RELEASE=""

for arg in "$@"; do
  case "$arg" in
    --archive=*) ARCHIVE="${arg#*=}" ;;
    --sha=*) SHA="${arg#*=}" ;;
    --actor=*) ACTOR="${arg#*=}" ;;
    --release=*) TARGET_RELEASE="${arg#*=}" ;;
  esac
done

case "$CMD" in
  list)
    echo "Current release:  $(cat "$CURRENT_FILE" 2>/dev/null || echo 'none')"
    echo "Previous release: $(cat "$PREVIOUS_FILE" 2>/dev/null || echo 'none')"
    echo "Available releases:"
    ls -1dt "$RELEASES_DIR"/rel-* 2>/dev/null | xargs -r -n1 basename || echo "  (none)"
    ;;

  deploy)
    if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
      echo "ERROR: --archive=/path/to/cuteticle-cpanel.zip is required." >&2
      exit 1
    fi

    ENV_FILE="$CONFIG_DIR/.env"
    if [ ! -f "$ENV_FILE" ]; then
      echo "ERROR: Production configuration $ENV_FILE is missing. Complete one-time server setup first." >&2
      exit 1
    fi

    APP_SECRET_VAL="$(read_env_key APP_SECRET "$ENV_FILE")"
    DB_NAME_VAL="$(read_env_key DB_NAME "$ENV_FILE")"
    DB_USER_VAL="$(read_env_key DB_USER "$ENV_FILE")"
    DB_PASS_VAL="$(read_env_key DB_PASS "$ENV_FILE")"
    DB_HOST_VAL="$(read_env_key DB_HOST "$ENV_FILE")"
    DB_SOCKET_VAL="$(read_env_key DB_SOCKET "$ENV_FILE")"

    if [ -z "$APP_SECRET_VAL" ] || echo "$APP_SECRET_VAL" | grep -Eqi 'REPLACE_WITH|generate_64_char' || ! echo "$APP_SECRET_VAL" | grep -Eq '^[0-9a-fA-F]{64}$'; then
      echo "ERROR: APP_SECRET in $ENV_FILE must be a non-placeholder 64-character hexadecimal string." >&2
      exit 1
    fi
    if [ -z "$DB_NAME_VAL" ] || [ -z "$DB_USER_VAL" ] || echo "$DB_PASS_VAL" | grep -Eqi 'REPLACE_WITH_STRONG_DB_PASSWORD|replace_with_strong_password'; then
      echo "ERROR: Database credentials in $ENV_FILE are missing or still contain placeholder values." >&2
      exit 1
    fi
    if [ -z "$DB_SOCKET_VAL" ] && { [ -z "$DB_HOST_VAL" ] || [ -z "$DB_PASS_VAL" ]; }; then
      echo "ERROR: DB_HOST and DB_PASS must be configured in $ENV_FILE for TCP MySQL connections." >&2
      exit 1
    fi

    RELEASE_ID="rel-$(date -u +%Y%m%d-%H%M%S)-${SHA:0:7}"
    STAGE_DIR="$RELEASES_DIR/$RELEASE_ID"
    SNAPSHOT_DIR="$BACKUP_DIR/snapshot-before-$RELEASE_ID"

    echo "=== Staging Cuteticle Release $RELEASE_ID (commit $SHA) ==="
    mkdir -p "$STAGE_DIR"
    unzip -qo "$ARCHIVE" -d "$STAGE_DIR"

    for required in "public/index.html" "public/api.php" "public/.htaccess" "app/bootstrap.php" "database/migrate.php"; do
      if [ ! -f "$STAGE_DIR/$required" ]; then
        rm -rf "$STAGE_DIR"
        log_entry "STAGE_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "Missing required file: $required"
        exit 1
      fi
    done

    # Validate MySQL 8 PDO connectivity BEFORE touching live files or migrations
    echo "[validate] Verifying MySQL 8 PDO connectivity using $ENV_FILE ..."
    if ! "$PHP_BIN" -r '
      require_once $argv[1] . "/app/src/Config.php";
      require_once $argv[1] . "/app/src/Database.php";
      Cuteticle\Config::load($argv[2]);
      Cuteticle\Database::pdo()->query("SELECT 1");
    ' "$STAGE_DIR" "$ENV_FILE"; then
      rm -rf "$STAGE_DIR"
      log_entry "DB_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "Database connectivity check failed before switching files"
      exit 1
    fi

    # Safe one-time archival of any legacy Git repository inside PUBLIC_DIR
    if [ -d "$PUBLIC_DIR/.git" ]; then
      LEGACY_ARCHIVE="$BACKUP_DIR/legacy-public-git-$RELEASE_ID"
      echo "[safety] Archiving legacy Git repository from $PUBLIC_DIR -> $LEGACY_ARCHIVE ..."
      mkdir -p "$LEGACY_ARCHIVE"
      find "$PUBLIC_DIR" -mindepth 1 -maxdepth 1 ! -name '.well-known' -exec mv {} "$LEGACY_ARCHIVE/" \;
      chmod -R go-rwx "$LEGACY_ARCHIVE"
    fi

    # Snapshot current live files for instant automatic rollback
    mkdir -p "$SNAPSHOT_DIR/app" "$SNAPSHOT_DIR/public"
    if [ -d "$APP_DIR" ] && [ "$(ls -A "$APP_DIR" 2>/dev/null || true)" != "" ]; then
      sync_dir "$APP_DIR" "$SNAPSHOT_DIR/app" 0
    fi
    if [ -d "$PUBLIC_DIR" ] && [ "$(ls -A "$PUBLIC_DIR" 2>/dev/null || true)" != "" ]; then
      sync_dir "$PUBLIC_DIR" "$SNAPSHOT_DIR/public" 1
    fi

    # Pre-migration MySQL snapshot (non-destructive safety net)
    backup_database_if_configured "$RELEASE_ID"

    # Switch staged release into production
    echo "[deploy] Switching staged release $RELEASE_ID into production ..."
    if ! sync_release_into_production "$STAGE_DIR"; then
      restore_snapshot "$SNAPSHOT_DIR"
      log_entry "ROLLBACK" "$RELEASE_ID" "$SHA" "$ACTOR" "File sync failed; restored snapshot"
      exit 1
    fi

    # Apply validated, non-destructive MySQL migrations
    echo "[migrate] Running versioned non-destructive MySQL migrations ..."
    if ! "$PHP_BIN" "$APP_DIR/database/migrate.php" --env="$ENV_FILE"; then
      echo "[migrate] Migration FAILED! Rolling back application files ..." >&2
      restore_snapshot "$SNAPSHOT_DIR"
      log_entry "ROLLBACK" "$RELEASE_ID" "$SHA" "$ACTOR" "Migration failed; application files rolled back (see pre-deploy SQL dump for DB recovery)"
      exit 1
    fi

    # Execute post-deployment live health checks
    if ! run_health_checks; then
      echo "[health] Post-deployment health check FAILED! Automatically rolling back ..." >&2
      restore_snapshot "$SNAPSHOT_DIR"
      run_health_checks || true
      log_entry "ROLLBACK" "$RELEASE_ID" "$SHA" "$ACTOR" "Health check failed; automatically rolled back to previous release"
      exit 1
    fi

    if [ -f "$CURRENT_FILE" ]; then
      cp "$CURRENT_FILE" "$PREVIOUS_FILE"
    fi
    echo "$RELEASE_ID" > "$CURRENT_FILE"
    printf 'release_id=%s\ncommit_sha=%s\ndeployed_at=%s\nactor=%s\n' \
      "$RELEASE_ID" "$SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ACTOR" > "$STAGE_DIR/RELEASE_META"

    log_entry "SUCCESS" "$RELEASE_ID" "$SHA" "$ACTOR" "Deployed and passed all health checks"
    prune_old_releases
    rm -f "$ARCHIVE"
    echo "=== Release $RELEASE_ID is LIVE ==="
    ;;

  rollback)
    if [ -z "$TARGET_RELEASE" ] || [ "$TARGET_RELEASE" = "previous" ]; then
      if [ ! -f "$PREVIOUS_FILE" ]; then
        echo "ERROR: No previous release recorded to roll back to." >&2
        exit 1
      fi
      TARGET_RELEASE="$(cat "$PREVIOUS_FILE")"
    fi

    STAGE_DIR="$RELEASES_DIR/$TARGET_RELEASE"
    if [ ! -d "$STAGE_DIR" ] || [ ! -f "$STAGE_DIR/app/bootstrap.php" ]; then
      echo "ERROR: Release directory not found or incomplete: $STAGE_DIR" >&2
      exit 1
    fi

    ROLLBACK_SHA="$(grep -E '^commit_sha=' "$STAGE_DIR/RELEASE_META" 2>/dev/null | cut -d= -f2- || echo 'unknown')"
    echo "=== Rolling back production to $TARGET_RELEASE (commit $ROLLBACK_SHA) ==="
    sync_release_into_production "$STAGE_DIR"

    if ! run_health_checks; then
      log_entry "RB_WARN" "$TARGET_RELEASE" "$ROLLBACK_SHA" "$ACTOR" "Manual rollback files restored, but health check failed"
      exit 1
    fi

    if [ -f "$CURRENT_FILE" ]; then
      cp "$CURRENT_FILE" "$PREVIOUS_FILE"
    fi
    echo "$TARGET_RELEASE" > "$CURRENT_FILE"
    log_entry "ROLLED_BACK" "$TARGET_RELEASE" "$ROLLBACK_SHA" "$ACTOR" "Manual rollback completed and passed health checks"
    echo "=== Production rolled back to $TARGET_RELEASE ==="
    ;;

  *)
    echo "Usage: $0 {deploy --archive=... --sha=... | rollback --release=<id|previous> | list}" >&2
    exit 1
    ;;
esac
