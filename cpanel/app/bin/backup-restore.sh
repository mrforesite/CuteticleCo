#!/usr/bin/env bash
# The Cuteticle Co. — Backup & Rollback Utility (HostGator cPanel)
# Usage:
#   ./backup-restore.sh backup
#   ./backup-restore.sh restore /home/biashara/backups/cuteticle/backup-YYYYMMDD-HHMMSS

set -euo pipefail

CONFIG_ENV="/home/biashara/config/cuteticle/.env"
PUBLIC_DIR="/home/biashara/cuteticle.sellbiashara.com"
APP_DIR="/home/biashara/apps/cuteticle"
STORAGE_DIR="/home/biashara/storage/cuteticle"
BACKUP_ROOT="/home/biashara/backups/cuteticle"

if [ -f "$CONFIG_ENV" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$CONFIG_ENV"
  set +a
fi

CMD="${1:-}"
if [ "$CMD" = "backup" ]; then
  TS="$(date -u +%Y%m%d-%H%M%S)"
  DEST="$BACKUP_ROOT/backup-$TS"
  mkdir -p "$DEST"
  echo "Backing up MySQL database ${DB_NAME:-biashara_cuteticle} ..."
  mysqldump --single-transaction --routines --triggers \
    -h "${DB_HOST:-127.0.0.1}" -P "${DB_PORT:-3306}" \
    -u "${DB_USER}" -p"${DB_PASS}" "${DB_NAME}" > "$DEST/database.sql"
  echo "Backing up persistent uploads and app files ..."
  tar -czf "$DEST/storage.tar.gz" -C "$STORAGE_DIR" .
  tar -czf "$DEST/app-and-public.tar.gz" "$APP_DIR" "$PUBLIC_DIR"
  echo "Backup saved to: $DEST"
elif [ "$CMD" = "restore" ]; then
  SRC="${2:-}"
  if [ -z "$SRC" ] || [ ! -d "$SRC" ]; then
    echo "Usage: $0 restore /home/biashara/backups/cuteticle/backup-YYYYMMDD-HHMMSS"
    exit 1
  fi
  echo "Restoring MySQL database from $SRC/database.sql ..."
  mysql -h "${DB_HOST:-127.0.0.1}" -P "${DB_PORT:-3306}" \
    -u "${DB_USER}" -p"${DB_PASS}" "${DB_NAME}" < "$SRC/database.sql"
  if [ -f "$SRC/storage.tar.gz" ]; then
    echo "Restoring persistent uploads ..."
    tar -xzf "$SRC/storage.tar.gz" -C "$STORAGE_DIR"
  fi
  if [ -f "$SRC/app-and-public.tar.gz" ]; then
    echo "Restoring app and public directories ..."
    tar -xzf "$SRC/app-and-public.tar.gz" -C /
  fi
  echo "Restore completed from $SRC"
else
  echo "Usage: $0 {backup|restore <backup_dir>}"
  exit 1
fi
