#!/usr/bin/env bash
# The Cuteticle Co. — Safe Scoped HostGator cPanel Installation & Deployment Script
# Strictly scoped ONLY to The Cuteticle Co. directories.
# Never modifies Biashara sites, other databases, email accounts, or Apache vhosts.
# Never overwrites /home/biashara/config/cuteticle/.env, /home/biashara/storage/cuteticle/,
# or /home/biashara/cuteticle.sellbiashara.com/.well-known/.
#
# Usage:
#   bash app/bin/deploy-cpanel.sh --init     # Initial setup: creates dirs, archives legacy .git, copies .env template & stops for configuration
#   bash app/bin/deploy-cpanel.sh            # Validated deploy: checks .env & DB connectivity, archives legacy .git, syncs files, runs migrations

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

echo "=== The Cuteticle Co. Scoped cPanel Deployment ($MODE) ==="
echo "Package root: $PACKAGE_DIR"

# 1. Validate all expected package directories BEFORE touching any production files
for req in "app/bootstrap.php" "database/migrate.php" "public/index.html" "public/api.php" "public/.htaccess" "config/.env.example"; do
  if [ ! -f "$PACKAGE_DIR/$req" ]; then
    echo "ERROR: Expected package file missing: $PACKAGE_DIR/$req" >&2
    echo "Ensure you extracted cuteticle-cpanel.zip cleanly before running this script." >&2
    exit 1
  fi
done

mkdir -p "$PUBLIC_DIR" "$APP_DIR" "$CONFIG_DIR" "$STORAGE_DIR/public" "$BACKUP_DIR"

# 2. Safe one-time relocation/archival of any legacy Git repository inside PUBLIC_DIR
if [ -d "$PUBLIC_DIR/.git" ]; then
  TS="$(date -u +%Y%m%d-%H%M%S)"
  LEGACY_ARCHIVE="$BACKUP_DIR/legacy-public-git-$TS"
  echo "[safety] Detected legacy Git repository in $PUBLIC_DIR."
  echo "[safety] Archiving full repository & history to $LEGACY_ARCHIVE (outside document root) ..."
  mkdir -p "$LEGACY_ARCHIVE"
  find "$PUBLIC_DIR" -mindepth 1 -maxdepth 1 ! -name '.well-known' -exec mv {} "$LEGACY_ARCHIVE/" \;
  chmod -R go-rwx "$LEGACY_ARCHIVE"
  echo "[safety] Legacy repository archived safely at $LEGACY_ARCHIVE."
fi

# 3. Handle initial installation (.env provisioning) separately from live deployment
ENV_FILE="$CONFIG_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  cp "$PACKAGE_DIR/config/.env.example" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "[init] Created initial configuration template at $ENV_FILE (chmod 600)."
  echo "[init] STOP: Edit $ENV_FILE with your real MySQL, PayWise, Resend, and APP_SECRET values,"
  echo "[init] then re-run: bash $PACKAGE_DIR/app/bin/deploy-cpanel.sh"
  exit 0
fi

if [ "$MODE" = "init" ]; then
  echo "[init] $ENV_FILE already exists and was preserved. Run without --init to deploy."
  exit 0
fi

# 4. Validate .env contains real credentials (not placeholders) BEFORE migrating or switching public files
if grep -Eq 'replace_with_strong_password|generate_64_char_random_hex_secret' "$ENV_FILE"; then
  echo "ERROR: $ENV_FILE still contains placeholder values." >&2
  echo "Update DB_PASS and APP_SECRET in $ENV_FILE before deploying." >&2
  exit 1
fi

echo "[validate] Testing MySQL 8 PDO connectivity using $ENV_FILE ..."
"$PHP_BIN" -r '
  $src = $argv[1] . "/app/src";
  require_once $src . "/Config.php";
  require_once $src . "/Database.php";
  Cuteticle\Config::load($argv[2]);
  Cuteticle\Database::pdo()->query("SELECT 1");
  echo "MySQL 8 connectivity verified.\n";
' "$PACKAGE_DIR" "$ENV_FILE"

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

TS="$(date -u +%Y%m%d-%H%M%S)"
RELEASE_BACKUP="$BACKUP_DIR/pre-deploy-$TS"
mkdir -p "$RELEASE_BACKUP"

if [ -d "$APP_DIR/src" ]; then
  echo "[1/4] Snapshotting previous app release to $RELEASE_BACKUP ..."
  sync_dir "$APP_DIR" "$RELEASE_BACKUP/app" 0
  sync_dir "$PUBLIC_DIR" "$RELEASE_BACKUP/public" 1
fi

echo "[2/4] Syncing private PHP application -> $APP_DIR ..."
sync_dir "$PACKAGE_DIR/app" "$APP_DIR" 0
sync_dir "$PACKAGE_DIR/database" "$APP_DIR/database" 0
chmod +x "$APP_DIR/bin/worker.php" "$APP_DIR/bin/setup-admin.php" \
  "$APP_DIR/bin/deploy-cpanel.sh" "$APP_DIR/bin/backup-restore.sh" 2>/dev/null || true

echo "[3/4] Running versioned non-destructive MySQL migrations ..."
"$PHP_BIN" "$APP_DIR/database/migrate.php" --env="$ENV_FILE"

echo "[4/4] Syncing compiled frontend & public entry points -> $PUBLIC_DIR ..."
sync_dir "$PACKAGE_DIR/public" "$PUBLIC_DIR" 1

echo "Deployment complete! Production .env, database records, and uploads in $STORAGE_DIR were preserved."
