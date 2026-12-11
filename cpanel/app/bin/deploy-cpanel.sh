#!/usr/bin/env bash
# The Cuteticle Co. — Scoped HostGator cPanel installation & manual deployment entry point.
# Strictly scoped ONLY to The Cuteticle Co. directories. Never modifies Biashara sites,
# other databases, email accounts, or Apache vhosts.
#
# Usage (from the extracted cuteticle-cpanel.zip package):
#   bash app/bin/deploy-cpanel.sh --init   # one-time: create scoped dirs + .env template, archive any
#                                          # legacy public .git (the live site stays online)
#   bash app/bin/deploy-cpanel.sh          # staged deploy via release-manager.sh (verified DB backup,
#                                          # migrations, atomic symlink switch, health checks, rollback)

set -euo pipefail
umask 022

BASE_HOME="${CUTETICLE_HOME:-/home/biashara}"
PUBLIC_DIR="${CUTETICLE_PUBLIC_DIR:-$BASE_HOME/cuteticle.sellbiashara.com}"
CONFIG_DIR="${CUTETICLE_CONFIG_DIR:-$BASE_HOME/config/cuteticle}"
STORAGE_DIR="${CUTETICLE_STORAGE_DIR:-$BASE_HOME/storage/cuteticle}"
RELEASES_DIR="${CUTETICLE_RELEASES_DIR:-$BASE_HOME/releases/cuteticle}"
BACKUP_DIR="${CUTETICLE_BACKUP_DIR:-$BASE_HOME/backups/cuteticle}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
ENV_FILE="$CONFIG_DIR/.env"

echo "=== The Cuteticle Co. Scoped cPanel Deployment ==="
echo "Package root: $PACKAGE_DIR"

for req in app/bootstrap.php app/bin/release-manager.sh database/migrate.php public/index.html public/api.php public/.htaccess config/.env.example; do
  if [ ! -f "$PACKAGE_DIR/$req" ]; then
    echo "ERROR: Expected package file missing: $PACKAGE_DIR/$req" >&2
    exit 1
  fi
done

if [ "${1:-}" = "--init" ] || [ ! -f "$ENV_FILE" ]; then
  mkdir -p "$CONFIG_DIR" "$STORAGE_DIR/public" "$STORAGE_DIR/well-known" "$RELEASES_DIR/incoming" "$BACKUP_DIR"
  chmod 700 "$CONFIG_DIR" "$BACKUP_DIR" "$RELEASES_DIR/incoming"

  exec 9>"$RELEASES_DIR/.deploy.lock"
  if ! flock -n 9; then
    echo "ERROR: Another Cuteticle deployment is already in progress." >&2
    exit 1
  fi

  if [ -d "$PUBLIC_DIR/.git" ] && [ ! -L "$PUBLIC_DIR" ]; then
    LEGACY_ARCHIVE="$BACKUP_DIR/legacy-public-git-$(date -u +%Y%m%d-%H%M%S)"
    echo "[init] Archiving legacy Git repository from $PUBLIC_DIR -> $LEGACY_ARCHIVE (live site stays online) ..."
    mkdir -p "$LEGACY_ARCHIVE"
    cp -a "$PUBLIC_DIR/." "$LEGACY_ARCHIVE/"
    chmod -R go-rwx "$LEGACY_ARCHIVE"
    rm -rf "$PUBLIC_DIR/.git"
    echo "[init] Removed public .git exposure; existing website files left untouched."
  fi

  if [ ! -f "$ENV_FILE" ]; then
    cp "$PACKAGE_DIR/config/.env.example" "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "[init] Created configuration template $ENV_FILE (chmod 600)."
    echo "[init] STOP: set real MySQL credentials and a 64-char hex APP_SECRET, then run:"
    echo "       bash $PACKAGE_DIR/app/bin/deploy-cpanel.sh"
    exit 0
  fi
  echo "[init] $ENV_FILE already exists and was preserved. Run without --init when ready to deploy."
  exit 0
fi

exec bash "$SCRIPT_DIR/release-manager.sh" deploy --package-dir="$PACKAGE_DIR" --sha=manual --actor="${USER:-manual}"
