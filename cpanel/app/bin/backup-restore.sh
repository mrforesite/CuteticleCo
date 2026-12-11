#!/usr/bin/env bash
# The Cuteticle Co. — Secure Backup & Rollback Utility (HostGator cPanel)
#
# Security guarantees:
#   - Never executes .env as shell code (uses safe read-only key parsing).
#   - Never passes MySQL passwords via CLI arguments (-p...) visible in ps/proc.
#   - Uses a chmod 600 temporary --defaults-extra-file cleaned up automatically via trap.
#
# Usage:
#   ./backup-restore.sh backup
#   ./backup-restore.sh restore /home/biashara/backups/cuteticle/backup-YYYYMMDD-HHMMSS

set -euo pipefail

CONFIG_ENV="${CUTETICLE_ENV_FILE:-/home/biashara/config/cuteticle/.env}"
PUBLIC_DIR="${CUTETICLE_PUBLIC_DIR:-/home/biashara/cuteticle.sellbiashara.com}"
APP_DIR="${CUTETICLE_APP_DIR:-/home/biashara/apps/cuteticle}"
STORAGE_DIR="${CUTETICLE_STORAGE_DIR:-/home/biashara/storage/cuteticle}"
BACKUP_ROOT="${CUTETICLE_BACKUP_DIR:-/home/biashara/backups/cuteticle}"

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

MYSQL_CNF=""
cleanup() {
  if [ -n "$MYSQL_CNF" ] && [ -f "$MYSQL_CNF" ]; then
    rm -f "$MYSQL_CNF"
  fi
}
trap cleanup EXIT INT TERM

if [ ! -f "$CONFIG_ENV" ]; then
  echo "ERROR: Environment file not found: $CONFIG_ENV" >&2
  exit 1
fi

DB_HOST="$(read_env_key DB_HOST "$CONFIG_ENV")"
DB_PORT="$(read_env_key DB_PORT "$CONFIG_ENV")"
DB_SOCKET="$(read_env_key DB_SOCKET "$CONFIG_ENV")"
DB_NAME="$(read_env_key DB_NAME "$CONFIG_ENV")"
DB_USER="$(read_env_key DB_USER "$CONFIG_ENV")"
DB_PASS="$(read_env_key DB_PASS "$CONFIG_ENV")"

if [ -z "$DB_NAME" ] || [ -z "$DB_USER" ]; then
  echo "ERROR: DB_NAME and DB_USER must be configured in $CONFIG_ENV" >&2
  exit 1
fi

# Create chmod 600 temporary MySQL client config so password NEVER appears in process args
MYSQL_CNF="$(mktemp)"
chmod 600 "$MYSQL_CNF"
{
  echo "[client]"
  printf 'user="%s"\n' "${DB_USER//\"/\\\"}"
  printf 'password="%s"\n' "${DB_PASS//\"/\\\"}"
  if [ -n "$DB_SOCKET" ]; then
    printf 'socket="%s"\n' "${DB_SOCKET//\"/\\\"}"
  else
    printf 'host="%s"\n' "${DB_HOST:-127.0.0.1}"
    printf 'port="%s"\n' "${DB_PORT:-3306}"
  fi
} > "$MYSQL_CNF"

CMD="${1:-}"
if [ "$CMD" = "backup" ]; then
  TS="$(date -u +%Y%m%d-%H%M%S)"
  DEST="$BACKUP_ROOT/backup-$TS"
  mkdir -p "$DEST"
  chmod 700 "$DEST"

  echo "Backing up MySQL database ${DB_NAME} ..."
  mysqldump --defaults-extra-file="$MYSQL_CNF" --single-transaction --routines --triggers \
    --no-tablespaces "$DB_NAME" | gzip -c > "$DEST/database.sql.gz"
  if ! gzip -dc "$DEST/database.sql.gz" | tail -n 1 | grep -q '^-- Dump completed'; then
    echo "ERROR: database backup is incomplete" >&2
    exit 1
  fi
  chmod 600 "$DEST/database.sql.gz"

  echo "Backing up persistent uploads and app files ..."
  tar -czf "$DEST/storage.tar.gz" -C "$STORAGE_DIR" .
  tar -czf "$DEST/app.tar.gz" -C "$APP_DIR/" .
  tar -czf "$DEST/public.tar.gz" -C "$PUBLIC_DIR/" .
  echo "Backup saved securely to: $DEST"

elif [ "$CMD" = "restore" ]; then
  SRC="${2:-}"
  if [ -z "$SRC" ] || [ ! -d "$SRC" ]; then
    echo "Usage: $0 restore /home/biashara/backups/cuteticle/backup-YYYYMMDD-HHMMSS" >&2
    exit 1
  fi

  if [ -f "$SRC/database.sql.gz" ]; then
    echo "Restoring MySQL database from $SRC/database.sql.gz ..."
    gunzip -c "$SRC/database.sql.gz" | mysql --defaults-extra-file="$MYSQL_CNF" "$DB_NAME"
  elif [ -f "$SRC/database.sql" ]; then
    echo "Restoring MySQL database from $SRC/database.sql ..."
    mysql --defaults-extra-file="$MYSQL_CNF" "$DB_NAME" < "$SRC/database.sql"
  fi

  if [ -f "$SRC/storage.tar.gz" ]; then
    echo "Restoring persistent uploads -> $STORAGE_DIR ..."
    mkdir -p "$STORAGE_DIR"
    tar -xzf "$SRC/storage.tar.gz" -C "$STORAGE_DIR"
  fi
  if [ -L "$APP_DIR" ] || [ -L "$PUBLIC_DIR" ]; then
    echo "Application/public files are managed as staged releases; restore them with:"
    echo "  bash $APP_DIR/bin/release-manager.sh rollback --release=<release_id|previous>"
  else
    for pair in "app.tar.gz:$APP_DIR" "public.tar.gz:$PUBLIC_DIR"; do
      archive="$SRC/${pair%%:*}"; target="${pair#*:}"
      [ -f "$archive" ] || continue
      echo "Restoring $archive -> $target (clean replace, .well-known preserved) ..."
      tmp="$(mktemp -d "$(dirname "$target")/.restore-XXXXXX")"
      chmod 755 "$tmp"
      tar -xzf "$archive" -C "$tmp"
      if [ -d "$target/.well-known" ]; then rm -rf "$tmp/.well-known"; cp -a "$target/.well-known" "$tmp/.well-known"; fi
      if [ -d "$target" ]; then mv -T "$target" "$BACKUP_ROOT/pre-restore-$(basename "$target")-$(date -u +%Y%m%d-%H%M%S)"; fi
      mv -T "$tmp" "$target"
    done
  fi
  echo "Restore completed from $SRC"
else
  echo "Usage: $0 {backup|restore <backup_dir>}" >&2
  exit 1
fi
