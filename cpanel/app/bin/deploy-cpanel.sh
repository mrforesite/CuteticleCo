#!/usr/bin/env bash
# The Cuteticle Co. — Safe Scoped HostGator cPanel Deployment Script
# Strictly scoped ONLY to The Cuteticle Co. directories.
# Never modifies Biashara sites, other databases, email accounts, or Apache vhosts.
# Never overwrites /home/biashara/config/cuteticle/.env or /home/biashara/storage/cuteticle/.

set -euo pipefail

PUBLIC_DIR="/home/biashara/cuteticle.sellbiashara.com"
APP_DIR="/home/biashara/apps/cuteticle"
CONFIG_DIR="/home/biashara/config/cuteticle"
STORAGE_DIR="/home/biashara/storage/cuteticle"
BACKUP_DIR="/home/biashara/backups/cuteticle"
PHP_BIN="/usr/local/bin/ea-php82"
PACKAGE_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"

echo "=== The Cuteticle Co. Scoped cPanel Deployment ==="
mkdir -p "$PUBLIC_DIR" "$APP_DIR" "$CONFIG_DIR" "$STORAGE_DIR/public" "$BACKUP_DIR"

TS="$(date -u +%Y%m%d-%H%M%S)"
RELEASE_BACKUP="$BACKUP_DIR/pre-deploy-$TS"
mkdir -p "$RELEASE_BACKUP"

if [ -d "$APP_DIR/src" ]; then
  echo "[1/5] Backing up previous app release to $RELEASE_BACKUP ..."
  cp -a "$APP_DIR" "$RELEASE_BACKUP/app"
  cp -a "$PUBLIC_DIR" "$RELEASE_BACKUP/public"
fi

echo "[2/5] Syncing private PHP application -> $APP_DIR ..."
rsync -a --delete "$PACKAGE_DIR/app/" "$APP_DIR/"
rsync -a --delete "$PACKAGE_DIR/database/" "$APP_DIR/database/"
chmod +x "$APP_DIR/bin/worker.php" "$APP_DIR/bin/setup-admin.php"

echo "[3/5] Syncing compiled frontend & public entry points -> $PUBLIC_DIR ..."
rsync -a --delete --exclude='.well-known' "$PACKAGE_DIR/public/" "$PUBLIC_DIR/"

if [ ! -f "$CONFIG_DIR/.env" ]; then
  echo "[4/5] Copying initial .env template to $CONFIG_DIR/.env (please edit secrets!) ..."
  cp "$PACKAGE_DIR/config/.env.example" "$CONFIG_DIR/.env"
  chmod 600 "$CONFIG_DIR/.env"
else
  echo "[4/5] Preserving existing $CONFIG_DIR/.env (never overwritten)."
fi

if [ -x "$PHP_BIN" ]; then
  echo "[5/5] Running versioned non-destructive MySQL migrations ..."
  "$PHP_BIN" "$APP_DIR/database/migrate.php" --env="$CONFIG_DIR/.env"
else
  echo "[5/5] PHP 8.2 binary not found at $PHP_BIN; run migrate.php manually."
fi

echo "Deployment complete! Persistent uploads in $STORAGE_DIR were untouched."
