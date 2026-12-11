#!/usr/bin/env bash
# Builds the production static React frontend (VITE_AUTH_MODE=session, zero Clerk/Replit deps)
# and packages the complete HostGator cPanel deployment archive: generated-artifacts/cuteticle-cpanel.zip

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
OUT_DIR="$ROOT_DIR/generated-artifacts"
STAGE_DIR="$OUT_DIR/cpanel-stage"
ZIP_PATH="$OUT_DIR/cuteticle-cpanel.zip"

echo "[1/4] Building static React frontend for cPanel (VITE_AUTH_MODE=session, BASE_PATH=/) ..."
rm -rf "$STAGE_DIR" "$ZIP_PATH"
mkdir -p "$STAGE_DIR/public" "$STAGE_DIR/app" "$STAGE_DIR/database" "$STAGE_DIR/config"

(
  cd "$ROOT_DIR"
  VITE_AUTH_MODE=session BASE_PATH=/ PORT=4173 pnpm --filter @workspace/cuteticle-co run build
)

echo "[2/4] Assembling public web root (static SPA + .htaccess + api.php) ..."
cp -a "$ROOT_DIR/artifacts/cuteticle-co/dist/public/." "$STAGE_DIR/public/"
cp "$ROOT_DIR/cpanel/public/.htaccess" "$STAGE_DIR/public/.htaccess"
cp "$ROOT_DIR/cpanel/public/api.php" "$STAGE_DIR/public/api.php"

echo "[3/4] Assembling private PHP 8.2 backend, MySQL 8 migrations, config & docs ..."
cp -a "$ROOT_DIR/cpanel/app/." "$STAGE_DIR/app/"
cp -a "$ROOT_DIR/cpanel/database/." "$STAGE_DIR/database/"
cp "$ROOT_DIR/cpanel/config/.env.example" "$STAGE_DIR/config/.env.example"
cp "$ROOT_DIR/cpanel/DEPLOYMENT-CPANEL.md" "$STAGE_DIR/DEPLOYMENT-CPANEL.md"
cp "$ROOT_DIR/cpanel/API-COMPATIBILITY-MATRIX.md" "$STAGE_DIR/API-COMPATIBILITY-MATRIX.md"
chmod +x "$STAGE_DIR/app/bin/worker.php" "$STAGE_DIR/app/bin/setup-admin.php" "$STAGE_DIR/app/bin/deploy-cpanel.sh" "$STAGE_DIR/app/bin/backup-restore.sh"

echo "[4/4] Creating $ZIP_PATH ..."
(cd "$STAGE_DIR" && zip -rq "$ZIP_PATH" .)
rm -rf "$STAGE_DIR"

ls -lh "$ZIP_PATH"
echo "Done! Ready-to-deploy cPanel package: $ZIP_PATH"
