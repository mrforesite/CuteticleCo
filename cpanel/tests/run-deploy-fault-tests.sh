#!/usr/bin/env bash
# The Cuteticle Co. — Deployment fault-injection test suite.
#
# Runs the REAL release-manager.sh / deploy-cpanel.sh / SSH gate / release runner against:
#   * a real Apache 2.4 (mod_rewrite + .htaccess + SymLinksIfOwnerMatch + mod_proxy_fcgi)
#   * real PHP-FPM 8.2 (the same handler model cPanel EasyApache 4 uses)
#   * a real MySQL 8 server (mysqldump backups + versioned migrations)
# inside a throw-away /home/biashara replica. Faults are injected with fake binaries on PATH
# and deliberately broken release packages.
#
# Required environment (defaults suit the Replit dev container):
#   CTC_TEST_ZIP        built package (default generated-artifacts/cuteticle-cpanel.zip)
#   CTC_DB_HOST/PORT/USER/PASS   MySQL 8 account allowed to CREATE/DROP database CTC_DB_NAME
#   CTC_HTTPD_BIN, CTC_HTTPD_MODULES, CTC_MIME_TYPES, CTC_PHP_FPM_BIN

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ZIP="${CTC_TEST_ZIP:-$ROOT/generated-artifacts/cuteticle-cpanel.zip}"
DB_HOST="${CTC_DB_HOST:-127.0.0.1}"
DB_PORT="${CTC_DB_PORT:-3306}"
DB_USER="${CTC_DB_USER:-ctc}"
DB_PASS="${CTC_DB_PASS:-ctc_test_pass_2026}"
DB_NAME="${CTC_DB_NAME:-ctc_fault}"
HTTPD_BIN="${CTC_HTTPD_BIN:-$(command -v httpd || command -v apache2 || true)}"
HTTPD_MODULES="${CTC_HTTPD_MODULES:-$(dirname "$(dirname "$HTTPD_BIN")")/modules}"
MIME_TYPES="${CTC_MIME_TYPES:-$(dirname "$(dirname "$HTTPD_BIN")")/conf/mime.types}"
PHP_FPM_BIN="${CTC_PHP_FPM_BIN:-$(command -v php-fpm || true)}"
PORT_TLS="${CTC_PORT_TLS:-18471}"     # behaves like the HTTPS vhost (X-Forwarded-Proto: https)
PORT_HTTP="${CTC_PORT_HTTP:-18472}"   # plain HTTP vhost (redirects + ACME validation)

RM_SCRIPT="$ROOT/cpanel/app/bin/release-manager.sh"
GATE_SRC="$ROOT/cpanel/deploy-gateway/cuteticle-deploy-gate"
RUNNER_SRC="$ROOT/cpanel/deploy-gateway/cuteticle-release-runner"

for need in "$HTTPD_BIN" "$PHP_FPM_BIN"; do
  [ -n "$need" ] && [ -x "$need" ] || { echo "FATAL: httpd/php-fpm not found (set CTC_HTTPD_BIN / CTC_PHP_FPM_BIN)"; exit 2; }
done
[ -f "$ZIP" ] || { echo "FATAL: package $ZIP not found (run cpanel/scripts/build-cpanel-zip.sh)"; exit 2; }

T="$(mktemp -d /tmp/ctc-fault-XXXXXX)"
H="$T/home/biashara"
export CUTETICLE_HOME="$H"
export CUTETICLE_SITE_URL="http://127.0.0.1:$PORT_TLS"
export CUTETICLE_HEALTH_ATTEMPTS=6
export CUTETICLE_HEALTH_INTERVAL=1
PUB="$H/cuteticle.sellbiashara.com"
APPD="$H/apps/cuteticle"
ENVF="$H/config/cuteticle/.env"
REL="$H/releases/cuteticle"
BAK="$H/backups/cuteticle"
STO="$H/storage/cuteticle"
mkdir -p "$T/logs" "$T/variants" "$T/bin" "$H/config/cuteticle" "$STO/public" "$PUB" "$APPD"

MYSQL_CNF="$T/my.cnf"
printf '[client]\nuser="%s"\npassword="%s"\nhost="%s"\nport="%s"\n' "$DB_USER" "$DB_PASS" "$DB_HOST" "$DB_PORT" > "$MYSQL_CNF"
chmod 600 "$MYSQL_CNF"
sql() { mysql --defaults-extra-file="$MYSQL_CNF" -N -B "$@"; }

HTTPD_PID="" FPM_PID=""
teardown() {
  [ -n "$HTTPD_PID" ] && kill "$HTTPD_PID" 2>/dev/null
  [ -f "$T/httpd/httpd.pid" ] && kill "$(cat "$T/httpd/httpd.pid")" 2>/dev/null
  [ -n "$FPM_PID" ] && kill "$FPM_PID" 2>/dev/null
  sleep 0.5
  if [ "${CTC_KEEP_TMP:-0}" != "1" ]; then rm -rf "$T"; else echo "(kept $T)"; fi
}
trap teardown EXIT

# ---------------------------------------------------------------- environment
sql -e "DROP DATABASE IF EXISTS \`$DB_NAME\`; CREATE DATABASE \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" || { echo "FATAL: MySQL unavailable"; exit 2; }

cat > "$ENVF" <<EOF
APP_ENV=production
APP_BASE_URL=http://127.0.0.1:$PORT_TLS
APP_SECRET=$(php -r 'echo bin2hex(random_bytes(32));')
DB_HOST=$DB_HOST
DB_PORT=$DB_PORT
DB_NAME=$DB_NAME
DB_USER=$DB_USER
DB_PASS=$DB_PASS
STORAGE_ROOT=$STO
SESSION_COOKIE_SECURE=false
EOF
chmod 600 "$ENVF"
echo "persistent-upload" > "$STO/public/existing-upload.png"
ENV_SUM="$(sha256sum "$ENVF" | cut -d' ' -f1)"
UPLOAD_SUM="$(sha256sum "$STO/public/existing-upload.png" | cut -d' ' -f1)"

mkdir -p "$T/fpm"
cat > "$T/fpm/php-fpm.conf" <<EOF
[global]
pid = $T/fpm/fpm.pid
error_log = $T/fpm/error.log
daemonize = no
[www]
listen = $T/fpm/fpm.sock
pm = static
pm.max_children = 4
clear_env = no
env[CUTETICLE_ENV_FILE] = $ENVF
php_admin_value[realpath_cache_ttl] = 2
php_admin_value[error_log] = $T/fpm/php-error.log
EOF
"$PHP_FPM_BIN" -y "$T/fpm/php-fpm.conf" >"$T/fpm/stdout.log" 2>&1 &
FPM_PID=$!

mkdir -p "$T/httpd"
cat > "$T/httpd/httpd.conf" <<EOF
ServerRoot "$T/httpd"
ServerName 127.0.0.1
Listen 127.0.0.1:$PORT_TLS
Listen 127.0.0.1:$PORT_HTTP
LoadModule mpm_event_module $HTTPD_MODULES/mod_mpm_event.so
LoadModule unixd_module $HTTPD_MODULES/mod_unixd.so
LoadModule authz_core_module $HTTPD_MODULES/mod_authz_core.so
LoadModule mime_module $HTTPD_MODULES/mod_mime.so
LoadModule dir_module $HTTPD_MODULES/mod_dir.so
LoadModule rewrite_module $HTTPD_MODULES/mod_rewrite.so
LoadModule headers_module $HTTPD_MODULES/mod_headers.so
LoadModule proxy_module $HTTPD_MODULES/mod_proxy.so
LoadModule proxy_fcgi_module $HTTPD_MODULES/mod_proxy_fcgi.so
LoadModule log_config_module $HTTPD_MODULES/mod_log_config.so
PidFile "$T/httpd/httpd.pid"
ErrorLog "$T/httpd/error.log"
LogLevel warn
TypesConfig "$MIME_TYPES"
DirectoryIndex index.html
<Directory />
  AllowOverride None
  Require all denied
</Directory>
# cPanel EasyApache 4 default for /home: .htaccess overrides + SymLinksIfOwnerMatch
<Directory "$T/home">
  Options SymLinksIfOwnerMatch
  AllowOverride All
  Require all granted
</Directory>
<FilesMatch \.php$>
  SetHandler "proxy:unix:$T/fpm/fpm.sock|fcgi://localhost"
</FilesMatch>
<VirtualHost 127.0.0.1:$PORT_TLS>
  DocumentRoot "$PUB"
  RequestHeader set X-Forwarded-Proto "https" early
</VirtualHost>
<VirtualHost 127.0.0.1:$PORT_HTTP>
  DocumentRoot "$PUB"
</VirtualHost>
EOF
"$HTTPD_BIN" -f "$T/httpd/httpd.conf" -DFOREGROUND >"$T/httpd/stdout.log" 2>&1 &
HTTPD_PID=$!
sleep 1.5
kill -0 "$HTTPD_PID" 2>/dev/null || { echo "FATAL: Apache failed to start:"; cat "$T/httpd/stdout.log" "$T/httpd/error.log" 2>/dev/null; exit 2; }
kill -0 "$FPM_PID" 2>/dev/null || { echo "FATAL: PHP-FPM failed to start:"; cat "$T/fpm/error.log"; exit 2; }

echo "=== Cuteticle deployment fault-injection suite ==="
echo "    Apache: $("$HTTPD_BIN" -v | head -1 | sed 's/Server version: //')"
echo "    PHP-FPM: $("$PHP_FPM_BIN" -v | head -1 | cut -c1-20)   MySQL: $(sql -e 'SELECT VERSION()')"
echo "    Package: $ZIP"
echo "    Sandbox: $H"

# ---------------------------------------------------------------- helpers
PASS=0 FAIL=0 N=0
fail() { echo "      ASSERTION FAILED: $*"; exit 1; }
expect() { local desc="$1"; shift; "$@" >/dev/null 2>&1 || fail "$desc"; }
expect_not() { local desc="$1"; shift; ! "$@" >/dev/null 2>&1 || fail "$desc"; }
expect_eq() { [ "$1" = "$2" ] || fail "$3 (expected '$2', got '$1')"; }

run_test() {
  local name="$1" fn="$2" rc
  N=$((N + 1))
  # CTC_ONLY="11|12" runs a subset (tests 01-03 always run: they establish the live release).
  if [ -n "${CTC_ONLY:-}" ] && [ "$N" -gt 3 ] && ! [[ "$(printf '%02d' "$N")" =~ ^(${CTC_ONLY})$ ]]; then return 0; fi
  local log="$T/logs/$(printf '%02d' "$N").log"
  ( set -u; "$fn" ) > "$log" 2>&1
  rc=$?
  if [ "$rc" -eq 0 ]; then
    PASS=$((PASS + 1)); printf '  [PASS] %02d. %s\n' "$N" "$name"
  else
    FAIL=$((FAIL + 1)); printf '  [FAIL] %02d. %s\n' "$N" "$name"; sed 's/^/        | /' "$log" | tail -40
  fi
  if [ "${CTC_VERBOSE:-0}" = "1" ]; then sed 's/^/        > /' "$log"; fi
}

SHA_N=0
next_sha() { SHA_N=$((SHA_N + 1)); printf 'f%06x' "$SHA_N"; }
http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
http_body() { curl -s --max-time 10 "$@"; }
served_release() { http_body "http://127.0.0.1:$PORT_TLS/release.json" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["release"] ?? "none";'; }
php_release() { http_body "http://127.0.0.1:$PORT_TLS/api/healthz" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["release"] ?? "none";'; }
current() { cat "$REL/CURRENT_RELEASE" 2>/dev/null || echo none; }
link_of() { if [ -L "$1" ]; then readlink "$1"; elif [ -d "$1" ]; then echo "realdir"; else echo none; fi; }
count_releases() { ls -1d "$REL"/rel-* 2>/dev/null | wc -l; }
rm_deploy() { bash "$RM_SCRIPT" deploy "$@"; }

# Snapshot of production state; assert_untouched compares against it.
snap() { SNAP="$(link_of "$PUB")|$(link_of "$APPD")|$(current)|$(count_releases)"; SNAP_SERVED="$(served_release)"; }
assert_untouched() {
  expect_eq "$(link_of "$PUB")|$(link_of "$APPD")|$(current)|$(count_releases)" "$SNAP" "production links/current/release count changed"
  expect_eq "$(served_release)" "$SNAP_SERVED" "live site now serves a different release"
  expect_eq "$(sha256sum "$ENVF" | cut -d' ' -f1)" "$ENV_SUM" ".env was modified"
  expect_eq "$(sha256sum "$STO/public/existing-upload.png" | cut -d' ' -f1)" "$UPLOAD_SUM" "persistent upload was modified"
}
last_log() { tail -n1 "$REL/deployments.log"; }

variant() { # variant <name> <mutator-fn> -> prints zip path
  local name="$1" fn="$2" dir="$T/variants/$1"
  rm -rf "$dir"; mkdir -p "$dir"
  unzip -q "$ZIP" -d "$dir"
  ( cd "$dir" && "$fn" ) || { echo "FATAL: fault mutator $fn failed" >&2; return 1; }
  ( cd "$dir" && zip -qr "$T/variants/$name.zip" . )
  echo "$T/variants/$name.zip"
}
# Faults are injected into the release's private backend (app/bootstrap.php), like a real code bug.
inject_bootstrap() { # inject_bootstrap <php statement>
  php -r '$f="app/bootstrap.php"; $s=file_get_contents($f); $n=0; $s=preg_replace("/declare\(strict_types=1\);/", "declare(strict_types=1);\n".$argv[1], $s, 1, $n); if ($n !== 1) exit(1); file_put_contents($f,$s);' "$1"
}
mut_services_500() {
  inject_bootstrap 'if (str_starts_with($_SERVER["REQUEST_URI"] ?? "", "/api/services")) { http_response_code(500); header("Content-Type: application/json"); echo "{\"error\":\"injected\"}"; exit; }'
}
mut_bad_payconfig() {
  inject_bootstrap 'if (str_starts_with($_SERVER["REQUEST_URI"] ?? "", "/api/payments/config")) { header("Content-Type: application/json"); echo "{\"unexpected\":true}"; exit; }'
}
mut_broken_migration() { printf 'CREATE TABLE ctc_injected_probe (id INT) ENGINE=InnoDB;\nTHIS IS NOT VALID SQL;\n' > database/migrations/950_injected_failure.sql; }
mut_probe_migration() { printf 'CREATE TABLE ctc_backup_probe (id INT) ENGINE=InnoDB;\n' > database/migrations/960_backup_probe.sql; }
mut_php_syntax() { printf '<?php\nfunction broken( {\n' > app/src/InjectedBroken.php; }

fakebin() { # fakebin <dir> <name> <script body>
  mkdir -p "$1"; printf '#!/bin/bash\n%s\n' "$3" > "$1/$2"; chmod +x "$1/$2"
}
# PATH replica that contains every tool EXCEPT the named ones.
path_without() {
  local dir="$T/path-without-$1" d f
  if [ ! -d "$dir" ]; then
    mkdir -p "$dir"
    IFS=: read -r -a dirs <<< "$PATH"
    for d in "${dirs[@]}"; do
      [ -d "$d" ] || continue
      for f in "$d"/*; do
        local b; b="$(basename "$f")"
        [ -x "$f" ] && [ ! -e "$dir/$b" ] && [ "$b" != "$1" ] && ln -s "$f" "$dir/$b"
      done
    done
  fi
  echo "$dir"
}

# ---------------------------------------------------------------- tests
SERVICES_500_ZIP="$(variant services500 mut_services_500)" || exit 2
BAD_PAYCONFIG_ZIP="$(variant badpayconfig mut_bad_payconfig)" || exit 2
BROKEN_MIGRATION_ZIP="$(variant brokenmigration mut_broken_migration)" || exit 2
PROBE_MIGRATION_ZIP="$(variant probemigration mut_probe_migration)" || exit 2
PHP_SYNTAX_ZIP="$(variant phpsyntax mut_php_syntax)" || exit 2

t_empty_dir_rollback() {
  # Fresh install: docroot holds ONLY .well-known (ACME token) and APP_DIR is an empty directory.
  mkdir -p "$PUB/.well-known/acme-challenge"
  echo "acme-initial-token" > "$PUB/.well-known/acme-challenge/initial-token"
  expect_eq "$(ls -A "$APPD" | wc -l)" "0" "precondition: empty app dir"
  local rc=0; rm_deploy --archive="$SERVICES_500_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "deploy with failing health checks must exit non-zero"
  expect "public dir restored as a REAL directory" test -d "$PUB" -a ! -L "$PUB"
  expect "app dir restored as a REAL directory" test -d "$APPD" -a ! -L "$APPD"
  expect_eq "$(ls -A "$PUB")" ".well-known" "public dir must contain only its original .well-known"
  expect_eq "$(cat "$PUB/.well-known/acme-challenge/initial-token")" "acme-initial-token" "ACME token preserved"
  expect_eq "$(ls -A "$APPD" | wc -l)" "0" "app dir must be empty again (no new files left behind)"
  expect_eq "$(sha256sum "$ENVF" | cut -d' ' -f1)" "$ENV_SUM" ".env preserved"
  expect_eq "$(sha256sum "$STO/public/existing-upload.png" | cut -d' ' -f1)" "$UPLOAD_SUM" "uploads preserved"
  expect "no CURRENT_RELEASE recorded" test ! -f "$REL/CURRENT_RELEASE"
  last_log | grep -q 'ROLLBACK' || fail "ROLLBACK not logged: $(last_log)"
  echo "log: $(last_log)"
}

t_init_archives_git() {
  echo "<html><body>LEGACY LIVE SITE</body></html>" > "$PUB/index.html"
  mkdir -p "$PUB/.git"; echo "[core] secret-history" > "$PUB/.git/config"
  local pkg="$T/pkg"; rm -rf "$pkg"; mkdir -p "$pkg"; unzip -q "$ZIP" -d "$pkg"
  bash "$pkg/app/bin/deploy-cpanel.sh" --init || fail "--init failed"
  expect "public .git removed" test ! -e "$PUB/.git"
  expect_eq "$(cat "$PUB/index.html")" "<html><body>LEGACY LIVE SITE</body></html>" "legacy live site must stay online"
  ls -d "$BAK"/legacy-public-git-* >/dev/null 2>&1 || fail "legacy .git archive missing"
  grep -q secret-history "$BAK"/legacy-public-git-*/.git/config || fail ".git not archived"
  expect_eq "$(sha256sum "$ENVF" | cut -d' ' -f1)" "$ENV_SUM" ".env preserved by --init"
}

t_initial_deploy() {
  local pkg="$T/pkg"
  bash "$pkg/app/bin/deploy-cpanel.sh" || fail "initial staged deploy failed"
  expect "public dir is now a symlink to a release" test -L "$PUB"
  expect "app dir is now a symlink to a release" test -L "$APPD"
  readlink "$PUB" | grep -q "^$REL/rel-.*-manual/public$" || fail "unexpected public target $(readlink "$PUB")"
  expect_eq "$(served_release)" "$(current)" "static release.json must match CURRENT_RELEASE"
  expect_eq "$(php_release)" "$(current)" "PHP must serve the new release"
  ls -d "$BAK"/legacy-public-rel-* >/dev/null 2>&1 || fail "legacy docroot was not preserved"
  grep -q "LEGACY LIVE SITE" "$BAK"/legacy-public-rel-*/index.html || fail "legacy site content lost"
  grep -q "Dump completed" <(gzip -dc "$BAK/pre-deploy-$(current).sql.gz") || fail "verified backup missing"
  expect_eq "$(sha256sum "$ENVF" | cut -d' ' -f1)" "$ENV_SUM" ".env preserved"
  echo "current: $(current)"
}

t_htaccess_well_known() {
  local tok="acme-$(next_sha)"
  echo "$tok-content" > "$STO/well-known/acme-challenge/$tok"
  expect_eq "$(http_body "http://127.0.0.1:$PORT_HTTP/.well-known/acme-challenge/$tok")" "$tok-content" "ACME token over plain HTTP"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_HTTP/.well-known/acme-challenge/$tok")" "200" "ACME over HTTP must not redirect"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.well-known/acme-challenge/$tok")" "200" "ACME over HTTPS"
  expect_eq "$(http_body "http://127.0.0.1:$PORT_HTTP/.well-known/acme-challenge/initial-token")" "acme-initial-token" "pre-existing ACME token carried into shared .well-known"
  mkdir -p "$STO/well-known/pki-validation"; echo "cpanel-dcv" > "$STO/well-known/pki-validation/ABC123.txt"
  expect_eq "$(http_body "http://127.0.0.1:$PORT_HTTP/.well-known/pki-validation/ABC123.txt")" "cpanel-dcv" "cPanel AutoSSL DCV file"
  echo hidden > "$STO/well-known/.secret"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.well-known/.secret")" "403" "hidden file inside .well-known blocked"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.git/config")" "403" ".git blocked"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.env")" "403" ".env blocked"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.htaccess")" "403" ".htaccess blocked"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/.github/workflows/x.yml")" "403" ".github blocked"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_HTTP/")" "301" "plain HTTP site still redirects to HTTPS"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/services")" "200" "SPA deep link fallback"
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/api/healthz")" "200" "API routing"
}

t_failed_rsync() {
  snap
  fakebin "$T/bin-rsync" rsync 'echo "rsync: [injected] write failed: No space left on device (28)" >&2; exit 23'
  local rc=0; PATH="$T/bin-rsync:$PATH" rm_deploy --archive="$ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "rsync failure must fail the deployment"
  # Must be caught AT the copy step (not by some later side effect of a half-copied tree).
  grep -q '\[copy\] FAILED: rsync' "$T/logs/$(printf '%02d' "$N").log" || fail "rsync failure was not detected by the copy step"
  last_log | grep -q 'STAGE_FAIL.*copy app failed' || fail "STAGE_FAIL (copy app failed) not logged: $(last_log)"
  assert_untouched
  echo "log: $(last_log)"
}

t_failed_cp() {
  snap
  local p; p="$(path_without rsync)"
  fakebin "$T/bin-cp" cp 'echo "cp: [injected] cannot create regular file: Disk quota exceeded" >&2; exit 1'
  local rc=0; PATH="$T/bin-cp:$p" rm_deploy --archive="$ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "cp failure (no rsync) must fail the deployment"
  grep -q '\[copy\] FAILED: cp' "$T/logs/$(printf '%02d' "$N").log" || fail "cp failure was not detected by the copy step"
  last_log | grep -q 'STAGE_FAIL.*copy app failed' || fail "STAGE_FAIL (copy app failed) not logged: $(last_log)"
  assert_untouched
}

t_failed_find_lint() {
  snap
  local rc=0; rm_deploy --archive="$PHP_SYNTAX_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "PHP syntax error found via find|xargs php -l must fail"
  last_log | grep -q 'PHP syntax check failed' || fail "lint failure not logged: $(last_log)"
  assert_untouched
}

t_failed_backup() {
  snap
  fakebin "$T/bin-dump" mysqldump 'echo "mysqldump: [injected] Got error: 1044: Access denied" >&2; exit 2'
  local rc=0; PATH="$T/bin-dump:$PATH" rm_deploy --archive="$PROBE_MIGRATION_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "backup failure must fail closed"
  last_log | grep -q 'BACKUP_FAIL' || fail "BACKUP_FAIL not logged: $(last_log)"
  expect_eq "$(sql -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name='ctc_backup_probe'" )" "0" "migration must NOT run after failed backup"
  expect_eq "$(sql "$DB_NAME" -e "SELECT COUNT(*) FROM schema_migrations WHERE version='960_backup_probe.sql'")" "0" "migration must not be recorded"
  assert_untouched
}

t_incomplete_backup() {
  snap
  fakebin "$T/bin-dump2" mysqldump 'echo "-- MySQL dump (truncated by injected fault)"; echo "CREATE TABLE x ("; exit 0'
  local rc=0; PATH="$T/bin-dump2:$PATH" rm_deploy --archive="$PROBE_MIGRATION_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "truncated backup (exit 0) must still fail closed"
  last_log | grep -q 'BACKUP_FAIL' || fail "BACKUP_FAIL not logged"
  expect_eq "$(sql -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name='ctc_backup_probe'")" "0" "migration must NOT run"
  assert_untouched
}

t_failed_migration() {
  snap
  local sha; sha="$(next_sha)"
  local rc=0; rm_deploy --archive="$BROKEN_MIGRATION_ZIP" --sha="$sha" || rc=$?
  [ "$rc" -ne 0 ] || fail "failed migration must fail the deployment"
  last_log | grep -q 'MIGRATE_FAIL' || fail "MIGRATE_FAIL not logged: $(last_log)"
  expect_eq "$(sql "$DB_NAME" -e "SELECT COUNT(*) FROM schema_migrations WHERE version='950_injected_failure.sql'")" "0" "failed migration must not be recorded"
  ls "$BAK"/pre-deploy-rel-*-"$sha".sql.gz >/dev/null 2>&1 || fail "pre-migration backup for failed release missing"
  # Staged-but-unswitched release directory exists; production does not point at it.
  readlink "$PUB" | grep -q "$sha" && fail "production switched to a release whose migration failed"
  ls -d "$REL"/failed-rel-*-"$sha" >/dev/null 2>&1 || fail "failed staged release not kept for inspection"
  assert_untouched
  expect_eq "$(http_code "http://127.0.0.1:$PORT_TLS/api/services")" "200" "live site still serving"
  sql "$DB_NAME" -e "DROP TABLE IF EXISTS ctc_injected_probe"
}

t_failed_health_services() {
  snap
  local rc=0; rm_deploy --archive="$SERVICES_500_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "HTTP 500 from /api/services must fail the deployment"
  last_log | grep -q 'ROLLBACK.*restored+healthy' || fail "automatic rollback not logged as healthy: $(last_log)"
  assert_untouched
  expect_eq "$(php_release)" "$SNAP_SERVED" "PHP back on previous release"
  echo "log: $(last_log)"
}

t_failed_health_payconfig() {
  snap
  local rc=0; rm_deploy --archive="$BAD_PAYCONFIG_ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "malformed /api/payments/config JSON must fail the deployment"
  grep -q 'payments/config missing currency' "$T/logs/$(printf '%02d' "$N").log" || fail "JSON structure failure not reported"
  last_log | grep -q 'ROLLBACK' || fail "ROLLBACK not logged"
  assert_untouched
}

t_failed_health_unreachable() {
  snap
  # Point the health checks at a closed port: every curl exits non-zero (exit 7).
  local rc=0; CUTETICLE_SITE_URL="http://127.0.0.1:1" rm_deploy --archive="$ZIP" --sha="$(next_sha)" || rc=$?
  [ "$rc" -ne 0 ] || fail "curl connection failure must fail the deployment"
  grep -q 'curl exit 7' "$T/logs/$(printf '%02d' "$N").log" || fail "curl exit status not reported"
  assert_untouched
}

make_gate_and_runner() {
  fakebin "$T/gw" fake-sudo 'echo "$@" >> "'"$T"'/gw/sudo-calls.log"; [ "$1" = -n ] && [ "$2" = -u ] && [ "$3" = biashara ] && [ "$4" = -- ] || exit 99; shift 4; exec "$@"'
  sed -e "s|^readonly SUDO_BIN=.*|readonly SUDO_BIN=$T/gw/fake-sudo|" \
      -e "s|^readonly RUNNER=.*|readonly RUNNER=$T/gw/release-runner|" "$GATE_SRC" > "$T/gw/deploy-gate"
  sed -e "s|^readonly EXPECTED_USER=.*|readonly EXPECTED_USER=$(id -un)|" \
      -e "s|^readonly HOME_DIR=.*|readonly HOME_DIR=$H|" \
      -e "s|^readonly SAFE_PATH=.*|readonly SAFE_PATH=$PATH|" "$RUNNER_SRC" > "$T/gw/release-runner"
  chmod +x "$T/gw/deploy-gate" "$T/gw/release-runner"
  # Only the hard-coded constants differ from the shipped files:
  diff <(grep -v '^readonly \(SUDO_BIN\|RUNNER\)=' "$GATE_SRC") <(grep -v '^readonly \(SUDO_BIN\|RUNNER\)=' "$T/gw/deploy-gate") >/dev/null || fail "gate copy diverged"
}

t_gateway_deploy() {
  make_gate_and_runner
  local sha40 sum prev
  sha40="$(printf 'a%039x' "$RANDOM")"; sum="$(sha256sum "$ZIP" | cut -d' ' -f1)"
  prev="$(current)"
  # CUTETICLE_* vars are deliberately NOT trusted by the runner (env -i); paths come from constants.
  SSH_ORIGINAL_COMMAND="deploy $sha40 $sum octocat" CUTETICLE_PUBLIC_DIR=/tmp/evil \
    bash "$T/gw/deploy-gate" < "$ZIP" || fail "gateway deploy failed"
  local cur; cur="$(current)"
  [ "$cur" != "$prev" ] || fail "release did not change"
  expect_eq "${cur##*-}" "${sha40:0:7}" "release id carries commit sha"
  expect_eq "$(cat "$REL/PREVIOUS_RELEASE")" "$prev" "previous release recorded"
  expect_eq "$(php_release)" "$cur" "PHP serves gateway-deployed release"
  expect "evil env path never created" test ! -e /tmp/evil
  expect "uploaded archive cleaned from incoming" test ! -e "$REL/incoming/cuteticle-$sha40.zip"
  grep -q "actor=octocat" "$REL/deployments.log" || fail "actor not logged"
}

t_manual_rollback() {
  local prev cur
  prev="$(cat "$REL/PREVIOUS_RELEASE")"; cur="$(current)"
  SSH_ORIGINAL_COMMAND="rollback previous octocat" bash "$T/gw/deploy-gate" || fail "rollback via gateway failed"
  expect_eq "$(current)" "$prev" "CURRENT after rollback"
  expect_eq "$(served_release)" "$prev" "served release after rollback"
  expect_eq "$(php_release)" "$prev" "PHP release after rollback"
  bash "$RM_SCRIPT" rollback --release="$cur" --actor=tester || fail "roll forward failed"
  expect_eq "$(current)" "$cur" "roll forward"
  local out; out="$(SSH_ORIGINAL_COMMAND="list" bash "$T/gw/deploy-gate")" || fail "list via gateway failed"
  grep -q "Current release:  $cur" <<< "$out" || fail "list output: $out"
}

t_malicious_gate_inputs() {
  [ -x "$T/gw/deploy-gate" ] || make_gate_and_runner
  local sum sha40 marker="$T/PWNED" payloads=() p rc
  sum="$(sha256sum "$ZIP" | cut -d' ' -f1)"; sha40="$(printf 'b%039x' 7)"
  : > "$T/gw/sudo-calls.log"
  payloads=(
    ""
    "bash"
    "sh -c id"
    "list; touch $marker"
    "list && touch $marker"
    "list | touch $marker"
    'list $(touch '"$marker"')'
    'list `touch '"$marker"'`'
    "list
touch $marker"
    "deploy $sha40 $sum octocat; touch $marker"
    "deploy $sha40 $sum octo'cat"
    "deploy $sha40 $sum octo\"cat"
    "deploy $sha40 $sum ../../etc"
    "deploy $sha40 $sum"
    "deploy $sha40 $sum octocat extra"
    "deploy ${sha40^^} $sum octocat"
    "deploy ${sha40:0:39} $sum octocat"
    "deploy $sha40 ${sum:0:63} octocat"
    "deploy  $sha40 $sum octocat"
    "deploy	$sha40 $sum octocat"
    "deploy $sha40 $sum -octocat"
    "deploy $sha40 $sum --actor=root"
    "rollback ../../../etc/passwd octocat"
    "rollback rel-20261211-000000-abc/../../x octocat"
    "rollback previous octocat > $marker"
    "rollback * octocat"
    "rollback previous"
    "list --all"
    "LIST"
    "scp -t /home/biashara/releases/cuteticle/incoming"
    "chmod +x '/home/biashara/releases/cuteticle/release-manager.sh' && '/home/biashara/releases/cuteticle/release-manager.sh' deploy --archive=x"
    "'/home/biashara/releases/cuteticle/release-manager.sh' rollback --release=x; touch $marker #"
    "rsync --server -e.LsfxC . /home/biashara/public_html"
    "mkdir -p '/home/biashara/releases/cuteticle/incoming'"
    "$(printf 'deploy %s %s %s' "$sha40" "$sum" "$(printf 'a%.0s' {1..200})")"
  )
  local i=0
  for p in "${payloads[@]}"; do
    i=$((i + 1))
    rc=0; SSH_ORIGINAL_COMMAND="$p" bash "$T/gw/deploy-gate" </dev/null >/dev/null 2>"$T/gw/deny.err" || rc=$?
    [ "$rc" -ne 0 ] || fail "payload #$i was ACCEPTED: $(printf '%q' "$p")"
    grep -q '^DENIED' "$T/gw/deny.err" || fail "payload #$i not denied by gate: $(cat "$T/gw/deny.err")"
  done
  expect "no injected command ever executed" test ! -e "$marker"
  expect_eq "$(wc -c < "$T/gw/sudo-calls.log" | tr -d ' ')" "0" "privileged runner must never be invoked for malicious input"
  echo "rejected ${#payloads[@]} malicious payloads"
}

t_runner_rejections() {
  [ -x "$T/gw/release-runner" ] || make_gate_and_runner
  local sha40 good bad rc
  sha40="$(printf 'c%039x' 9)"; good="$(sha256sum "$ZIP" | cut -d' ' -f1)"; bad="$(printf '0%.0s' {1..64})"
  snap
  rc=0; bash "$T/gw/release-runner" deploy "$sha40" "$bad" octocat < "$ZIP" 2>"$T/gw/r.err" || rc=$?
  [ "$rc" -ne 0 ] && grep -q 'sha256 mismatch' "$T/gw/r.err" || fail "tampered archive accepted"
  rc=0; printf 'not a zip' | bash "$T/gw/release-runner" deploy "$sha40" "$(printf 'not a zip' | sha256sum | cut -d' ' -f1)" octocat 2>"$T/gw/r.err" || rc=$?
  [ "$rc" -ne 0 ] || fail "non-zip archive accepted"
  for args in "deploy x $good octocat" "deploy $sha40 $good a;b" "rollback ../x octocat" "list extra" "exec id"; do
    rc=0; read -r -a a <<< "$args"; bash "$T/gw/release-runner" "${a[@]}" </dev/null 2>/dev/null || rc=$?
    [ "$rc" -ne 0 ] || fail "runner accepted: $args"
  done
  sed -e "s|^readonly EXPECTED_USER=.*|readonly EXPECTED_USER=biashara-not-me|" "$T/gw/release-runner" > "$T/gw/runner-wronguser"
  rc=0; bash "$T/gw/runner-wronguser" list 2>/dev/null || rc=$?
  [ "$rc" -ne 0 ] || fail "runner must refuse to run as any user other than biashara"
  ls "$REL"/incoming/cuteticle-"$sha40".zip >/dev/null 2>&1 && fail "rejected archive left in incoming"
  assert_untouched
}

t_release_manager_args() {
  local marker="$T/PWNED2" rc
  for a in "--sha=\$(touch $marker)" "--sha=abc;id" "--actor=a b" "--release=../../etc" "--release=rel-1;id" "--bogus=1"; do
    rc=0; bash "$RM_SCRIPT" rollback "$a" >/dev/null 2>&1 || rc=$?
    [ "$rc" -ne 0 ] || fail "release-manager accepted $a"
  done
  expect "no command executed" test ! -e "$marker"
}

t_concurrent_lock() {
  snap
  ( exec 8>"$REL/.deploy.lock"; flock 8; sleep 5 ) &
  local holder=$! rc=0
  sleep 0.5
  rm_deploy --archive="$ZIP" --sha="$(next_sha)" 2>"$T/lock.err" || rc=$?
  wait "$holder"
  [ "$rc" -ne 0 ] && grep -q 'already in progress' "$T/lock.err" || fail "concurrent deployment not blocked"
  assert_untouched
}

t_final_api_suite() {
  # Run the genuine PHP + MySQL API suite against the deployed release through Apache + PHP-FPM.
  CUTETICLE_ENV_FILE="$ENVF" php "$APPD/bin/setup-admin.php" --email="diana-test@thecuteticleco.com" --name="Diana Singh" --password="SuperSecureStudioPass2026!" >/dev/null || fail "setup-admin failed"
  CUTETICLE_ENV_FILE="$ENVF" TEST_PHP_API_BASE="http://127.0.0.1:$PORT_TLS" php "$ROOT/cpanel/tests/run-php-mysql-tests.php" || fail "API suite failed"
}

run_test "Empty-directory rollback: failed first install restores empty app dir + .well-known-only docroot" t_empty_dir_rollback
run_test "deploy-cpanel.sh --init archives legacy public .git while live site stays online" t_init_archives_git
run_test "Initial staged deploy (package-dir) switches real dirs to release symlinks; legacy site preserved" t_initial_deploy
run_test "Apache .htaccess: ACME/AutoSSL .well-known reachable over HTTP; .git/.env/.htaccess/.github blocked" t_htaccess_well_known
run_test "Fault: rsync fails (exit 23) -> deploy aborts, production untouched" t_failed_rsync
run_test "Fault: cp fails with rsync absent -> deploy aborts, production untouched" t_failed_cp
run_test "Fault: find|xargs php -l finds syntax error -> deploy aborts, production untouched" t_failed_find_lint
run_test "Fault: mysqldump fails (exit 2) -> FAIL CLOSED before migrations" t_failed_backup
run_test "Fault: mysqldump truncated but exit 0 -> FAIL CLOSED before migrations" t_incomplete_backup
run_test "Fault: migration SQL error -> deploy aborts before switch, live release untouched" t_failed_migration
run_test "Fault: /api/services HTTP 500 -> automatic rollback to previous release" t_failed_health_services
run_test "Fault: /api/payments/config wrong JSON structure (HTTP 200) -> automatic rollback" t_failed_health_payconfig
run_test "Fault: health endpoint unreachable (curl exit 7) -> automatic rollback" t_failed_health_unreachable
run_test "SSH gate -> sudo -> runner -> release-manager end-to-end deploy (zip over stdin, sha256 verified)" t_gateway_deploy
run_test "Rollback via gate to previous release and roll forward; list" t_manual_rollback
run_test "Malicious SSH_ORIGINAL_COMMAND inputs are all denied; runner never invoked" t_malicious_gate_inputs
run_test "Release runner rejects tampered/invalid archives, bad args and wrong user" t_runner_rejections
run_test "release-manager.sh rejects injected/invalid arguments" t_release_manager_args
run_test "Concurrent deployment blocked by flock" t_concurrent_lock
run_test "Full PHP 8.2 + MySQL 8 API suite passes against the deployed release (Apache + PHP-FPM)" t_final_api_suite

echo
echo "=== Fault-injection results: $PASS passed, $FAIL failed ==="
[ "$FAIL" -eq 0 ]
