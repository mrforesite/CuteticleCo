#!/usr/bin/env bash
# The Cuteticle Co. — Staged Release Manager (HostGator cPanel, PHP 8.2 + MySQL 8)
#
# Genuine staged deployment:
#   1. Every release is unpacked, validated (required files + `php -l`) and finalized in its own
#      directory  /home/biashara/releases/cuteticle/<release_id>/{app,public}  while the live site
#      keeps serving the previous release untouched.
#   2. A mandatory, verified MySQL backup is taken (deployment FAILS CLOSED if it cannot be created).
#   3. Additive (expand-only) migrations run from the staged release before any switch.
#   4. Production is switched by atomically renaming symlinks:
#        /home/biashara/apps/cuteticle              -> releases/<id>/app
#        /home/biashara/cuteticle.sellbiashara.com  -> releases/<id>/public
#      Nothing is ever synchronized into an active production directory.
#   5. Strict live HTTP health checks (curl exit status + JSON structure + served release id).
#      On failure the previous symlink targets (or the original real directories, on the very
#      first deployment, including empty ones) are restored by rename.
#
# Always preserved: /home/biashara/config/cuteticle/.env, /home/biashara/storage/cuteticle/
# (uploads + shared .well-known), previous releases, and MySQL data.
#
# Usage:
#   release-manager.sh deploy   (--archive=/path/cuteticle-cpanel.zip | --package-dir=/path/extracted) [--sha=<git sha>|manual] [--actor=<name>]
#   release-manager.sh rollback --release=<release_id|previous> [--actor=<name>]
#   release-manager.sh list

set -euo pipefail
umask 022

BASE_HOME="${CUTETICLE_HOME:-/home/biashara}"
PUBLIC_DIR="${CUTETICLE_PUBLIC_DIR:-$BASE_HOME/cuteticle.sellbiashara.com}"
APP_DIR="${CUTETICLE_APP_DIR:-$BASE_HOME/apps/cuteticle}"
CONFIG_DIR="${CUTETICLE_CONFIG_DIR:-$BASE_HOME/config/cuteticle}"
STORAGE_DIR="${CUTETICLE_STORAGE_DIR:-$BASE_HOME/storage/cuteticle}"
RELEASES_DIR="${CUTETICLE_RELEASES_DIR:-$BASE_HOME/releases/cuteticle}"
BACKUP_DIR="${CUTETICLE_BACKUP_DIR:-$BASE_HOME/backups/cuteticle}"
PHP_BIN="${CUTETICLE_PHP_BIN:-/usr/local/bin/ea-php82}"
KEEP_RELEASES="${CUTETICLE_KEEP_RELEASES:-5}"
# 50 x 3s = 150s: longer than PHP's default realpath_cache_ttl (120s) so PHP-FPM workers
# are guaranteed to have picked up the new symlink target before we declare failure.
HEALTH_ATTEMPTS="${CUTETICLE_HEALTH_ATTEMPTS:-50}"
HEALTH_INTERVAL="${CUTETICLE_HEALTH_INTERVAL:-3}"

if [ ! -x "$PHP_BIN" ]; then
  if command -v php >/dev/null 2>&1; then
    PHP_BIN="$(command -v php)"
  else
    echo "ERROR: PHP 8.2 CLI not found (looked for $PHP_BIN and php in PATH)." >&2
    exit 1
  fi
fi

ENV_FILE="$CONFIG_DIR/.env"
WELL_KNOWN_DIR="$STORAGE_DIR/well-known"
INCOMING_DIR="$RELEASES_DIR/incoming"
LOCK_FILE="$RELEASES_DIR/.deploy.lock"
DEPLOY_LOG="$RELEASES_DIR/deployments.log"
CURRENT_FILE="$RELEASES_DIR/CURRENT_RELEASE"
PREVIOUS_FILE="$RELEASES_DIR/PREVIOUS_RELEASE"
MYSQL_CNF=""
WORK_TMP=""

cleanup() {
  if [ -n "$MYSQL_CNF" ] && [ -f "$MYSQL_CNF" ]; then rm -f "$MYSQL_CNF"; fi
  if [ -n "$WORK_TMP" ] && [ -d "$WORK_TMP" ]; then rm -rf "$WORK_TMP"; fi
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------------------
# Helpers — every helper explicitly propagates failures with `|| return 1`
# because `set -e` is suspended inside functions invoked from conditionals.
# ---------------------------------------------------------------------------

read_env_key() {
  local key="$1" file="$2" line val
  line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n1 || true)"
  [ -n "$line" ] || return 0
  val="${line#*=}"
  val="${val%\"}"; val="${val#\"}"
  val="${val%\'}"; val="${val#\'}"
  printf '%s' "$val"
}

log_entry() {
  local status="$1" release_id="$2" sha="$3" actor="$4" detail="$5" line
  line="$(printf '%s | %-11s | release=%s | sha=%s | actor=%s | %s' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$status" "$release_id" "$sha" "$actor" "$detail")"
  echo "$line"
  printf '%s\n' "$line" >> "$DEPLOY_LOG" || echo "WARNING: could not append to $DEPLOY_LOG" >&2
}

# Copy a directory tree into a NEW (staging) location. Never used on live directories.
copy_tree() {
  local src="$1" dst="$2"
  if [ ! -d "$src" ]; then
    echo "[copy] FAILED: source directory missing: $src" >&2
    return 1
  fi
  if ! mkdir -p "$dst"; then
    echo "[copy] FAILED: mkdir $dst" >&2
    return 1
  fi
  if command -v rsync >/dev/null 2>&1; then
    if ! rsync -a "$src/" "$dst/"; then
      echo "[copy] FAILED: rsync $src -> $dst" >&2
      return 1
    fi
  else
    if ! cp -a "$src/." "$dst/"; then
      echo "[copy] FAILED: cp $src -> $dst" >&2
      return 1
    fi
  fi
  return 0
}

write_mysql_cnf() {
  local db_host db_port db_socket db_user db_pass
  db_host="$(read_env_key DB_HOST "$ENV_FILE")"
  db_port="$(read_env_key DB_PORT "$ENV_FILE")"
  db_socket="$(read_env_key DB_SOCKET "$ENV_FILE")"
  db_user="$(read_env_key DB_USER "$ENV_FILE")"
  db_pass="$(read_env_key DB_PASS "$ENV_FILE")"
  MYSQL_CNF="$(mktemp)" || return 1
  chmod 600 "$MYSQL_CNF" || return 1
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
  } > "$MYSQL_CNF" || return 1
}

# Mandatory verified database backup. Returns non-zero (=> deployment aborts) on ANY problem.
backup_database() {
  local release_id="$1"
  local out="$BACKUP_DIR/pre-deploy-${release_id}.sql.gz"
  local part="${out}.part" err="${out}.err"
  local db_name
  db_name="$(read_env_key DB_NAME "$ENV_FILE")"

  if ! command -v mysqldump >/dev/null 2>&1; then
    echo "[backup] FAILED: mysqldump is not installed; refusing to migrate without a backup." >&2
    return 1
  fi
  write_mysql_cnf || { echo "[backup] FAILED: could not create MySQL client config." >&2; return 1; }

  echo "[backup] Creating mandatory pre-migration MySQL backup -> $out ..."
  local st_dump st_gzip
  local -a st
  set +e
  mysqldump --defaults-extra-file="$MYSQL_CNF" --single-transaction --routines --triggers \
    --no-tablespaces "$db_name" 2>"$err" | gzip -c > "$part"
  st=("${PIPESTATUS[@]}")
  st_dump="${st[0]}"; st_gzip="${st[1]:-1}"
  set -e
  rm -f "$MYSQL_CNF"; MYSQL_CNF=""

  if [ "$st_dump" -ne 0 ] || [ "$st_gzip" -ne 0 ]; then
    echo "[backup] FAILED: mysqldump exit=$st_dump gzip exit=$st_gzip: $(head -c 500 "$err" 2>/dev/null)" >&2
    rm -f "$part" "$err"
    return 1
  fi
  if ! gzip -t "$part" 2>/dev/null; then
    echo "[backup] FAILED: backup archive is corrupt." >&2
    rm -f "$part" "$err"
    return 1
  fi
  # mysqldump writes "-- Dump completed" as its final line only after a complete dump.
  if ! gzip -dc "$part" | tail -n 1 | grep -q '^-- Dump completed'; then
    echo "[backup] FAILED: backup is incomplete (missing '-- Dump completed' trailer)." >&2
    rm -f "$part" "$err"
    return 1
  fi
  mv -f "$part" "$out" || return 1
  chmod 600 "$out" || return 1
  rm -f "$err"
  echo "[backup] Verified MySQL backup saved: $out"
  return 0
}

# Validate a JSON body with PHP (always present on the server; no jq dependency).
json_expect() {
  local kind="$1" body="$2" expected="${3:-}"
  printf '%s' "$body" | "$PHP_BIN" -r '
    $d = json_decode(stream_get_contents(STDIN), true);
    $kind = $argv[1]; $exp = $argv[2] ?? "";
    $ok = false;
    if ($kind === "health") {
        $ok = is_array($d) && ($d["status"] ?? null) === "ok" && ($d["db"] ?? null) === "mysql"
            && ($exp === "" || ($d["release"] ?? null) === $exp);
    } elseif ($kind === "services") {
        $ok = is_array($d) && array_is_list($d);
        foreach (($ok ? $d : []) as $s) { if (!is_array($s) || !isset($s["id"], $s["name"])) { $ok = false; break; } }
    } elseif ($kind === "payconfig") {
        $ok = is_array($d) && ($d === [] ? false : !array_is_list($d))
            && is_string($d["currency"] ?? null) && $d["currency"] !== ""
            && is_int($d["reservationHoldMinutes"] ?? null);
    } elseif ($kind === "release") {
        $ok = is_array($d) && ($d["release"] ?? null) === $exp;
    }
    exit($ok ? 0 : 1);
  ' "$kind" "$expected"
}

HTTP_BODY=""
http_get() {
  local url="$1" rc=0
  HTTP_BODY="$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' "$url" 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "[health] FAILED: GET $url (curl exit $rc: ${HTTP_BODY:0:200})" >&2
    return 1
  fi
  return 0
}

health_check_once() {
  local base="$1" release_id="$2"
  http_get "$base/api/healthz" || return 1
  json_expect health "$HTTP_BODY" "$release_id" || { echo "[health] FAILED: /api/healthz unexpected JSON (want status=ok, db=mysql, release=${release_id:-any}): ${HTTP_BODY:0:200}" >&2; return 1; }
  http_get "$base/api/services" || return 1
  json_expect services "$HTTP_BODY" || { echo "[health] FAILED: /api/services is not a JSON list of services: ${HTTP_BODY:0:200}" >&2; return 1; }
  http_get "$base/api/payments/config" || return 1
  json_expect payconfig "$HTTP_BODY" || { echo "[health] FAILED: /api/payments/config missing currency/reservationHoldMinutes: ${HTTP_BODY:0:200}" >&2; return 1; }
  http_get "$base/" || return 1
  if ! printf '%s' "$HTTP_BODY" | grep -qi '<div id="root"'; then
    echo "[health] FAILED: / did not return the SPA HTML document" >&2
    return 1
  fi
  if [ -n "$release_id" ]; then
    http_get "$base/release.json" || return 1
    json_expect release "$HTTP_BODY" "$release_id" || { echo "[health] FAILED: /release.json is not $release_id: ${HTTP_BODY:0:200}" >&2; return 1; }
  fi
  return 0
}

# run_health_checks <release_id or empty> — retries to absorb PHP-FPM realpath cache lag.
run_health_checks() {
  local release_id="$1" base attempt
  base="$(site_url)"; base="${base%/}"
  echo "[health] Verifying $base (release=${release_id:-any}) ..."
  for ((attempt = 1; attempt <= HEALTH_ATTEMPTS; attempt++)); do
    if health_check_once "$base" "$release_id"; then
      echo "[health] All post-deployment health checks PASSED (attempt $attempt)."
      return 0
    fi
    if [ "$attempt" -lt "$HEALTH_ATTEMPTS" ]; then sleep "$HEALTH_INTERVAL"; fi
  done
  echo "[health] Health checks FAILED after $HEALTH_ATTEMPTS attempts." >&2
  return 1
}

site_url() {
  local u="${CUTETICLE_SITE_URL:-}"
  if [ -z "$u" ] && [ -f "$ENV_FILE" ]; then u="$(read_env_key APP_BASE_URL "$ENV_FILE")"; fi
  printf '%s' "${u:-https://cuteticle.sellbiashara.com}"
}

validate_env() {
  if [ ! -f "$ENV_FILE" ]; then
    echo "ERROR: Production configuration $ENV_FILE is missing. Run app/bin/deploy-cpanel.sh --init first." >&2
    return 1
  fi
  local secret db_name db_user db_pass db_host db_socket
  secret="$(read_env_key APP_SECRET "$ENV_FILE")"
  db_name="$(read_env_key DB_NAME "$ENV_FILE")"
  db_user="$(read_env_key DB_USER "$ENV_FILE")"
  db_pass="$(read_env_key DB_PASS "$ENV_FILE")"
  db_host="$(read_env_key DB_HOST "$ENV_FILE")"
  db_socket="$(read_env_key DB_SOCKET "$ENV_FILE")"
  if ! printf '%s' "$secret" | grep -Eq '^[0-9a-fA-F]{64}$'; then
    echo "ERROR: APP_SECRET in $ENV_FILE must be a non-placeholder 64-character hexadecimal string." >&2
    return 1
  fi
  if [ -z "$db_name" ] || [ -z "$db_user" ] || printf '%s' "$db_pass" | grep -Eqi 'REPLACE_WITH|replace_with_strong_password'; then
    echo "ERROR: DB_NAME/DB_USER missing or DB_PASS still a placeholder in $ENV_FILE." >&2
    return 1
  fi
  if [ -z "$db_socket" ] && { [ -z "$db_host" ] || [ -z "$db_pass" ]; }; then
    echo "ERROR: DB_HOST and DB_PASS must be configured in $ENV_FILE for TCP MySQL connections." >&2
    return 1
  fi
  return 0
}

# Describe what currently occupies a production path: "link <target>", "dir", or "none".
path_state() {
  local p="$1"
  if [ -L "$p" ]; then printf 'link %s' "$(readlink "$p")"
  elif [ -d "$p" ]; then printf 'dir'
  elif [ -e "$p" ]; then printf 'other'
  else printf 'none'; fi
}

# Atomically point symlink $1 at $2 (rename(2) of a temporary symlink over the old one).
switch_link() {
  local link="$1" target="$2" tmp
  tmp="$(dirname "$link")/.$(basename "$link").swap-$$"
  rm -f "$tmp" || return 1
  ln -s "$target" "$tmp" || return 1
  if ! mv -Tf "$tmp" "$link"; then rm -f "$tmp"; return 1; fi
  return 0
}

# Point production path $1 at release subdir $2. Records how to undo it into state file $3.
# kind: app|public ; legacy real directories are moved (renamed) aside, never deleted.
activate_path() {
  local path="$1" target="$2" state_file="$3" kind="$4" release_id="$5" state legacy tmp
  state="$(path_state "$path")"
  case "$state" in
    link\ *)
      printf '%s_kind=link\n%s_prev=%s\n' "$kind" "$kind" "${state#link }" >> "$state_file" || return 1
      switch_link "$path" "$target" || return 1
      ;;
    dir)
      legacy="$BACKUP_DIR/legacy-$kind-$release_id"
      printf '%s_kind=dir\n%s_prev=%s\n' "$kind" "$kind" "$legacy" >> "$state_file" || return 1
      tmp="$(dirname "$path")/.$(basename "$path").swap-$$"
      rm -f "$tmp" || return 1
      ln -s "$target" "$tmp" || return 1
      if ! mv -T "$path" "$legacy"; then rm -f "$tmp"; return 1; fi
      if ! mv -T "$tmp" "$path"; then
        rm -f "$tmp"; mv -T "$legacy" "$path" || true
        return 1
      fi
      ;;
    none)
      printf '%s_kind=none\n%s_prev=\n' "$kind" "$kind" >> "$state_file" || return 1
      mkdir -p "$(dirname "$path")" || return 1
      switch_link "$path" "$target" || return 1
      ;;
    *)
      echo "ERROR: $path exists but is neither a directory nor a symlink; refusing to touch it." >&2
      return 1
      ;;
  esac
}

# Undo activate_path for one kind using the recorded state file.
restore_path() {
  local path="$1" state_file="$2" kind="$3" pkind pprev
  pkind="$(grep -E "^${kind}_kind=" "$state_file" | tail -n1 | cut -d= -f2-)"
  pprev="$(grep -E "^${kind}_prev=" "$state_file" | tail -n1 | cut -d= -f2-)"
  case "$pkind" in
    link) switch_link "$path" "$pprev" || return 1 ;;
    dir)
      # Restore the original real directory (even if it was empty) by rename.
      if [ -L "$path" ]; then rm -f "$path" || return 1; fi
      if [ -e "$path" ]; then echo "[rollback] FAILED: $path unexpectedly exists" >&2; return 1; fi
      mv -T "$pprev" "$path" || return 1
      ;;
    none) if [ -L "$path" ]; then rm -f "$path" || return 1; fi ;;
    "") return 0 ;;  # this path was never switched
    *) return 1 ;;
  esac
  return 0
}

restore_previous_state() {
  local state_file="$1" rc=0
  echo "[rollback] Restoring previous production state recorded in $state_file ..." >&2
  restore_path "$PUBLIC_DIR" "$state_file" public || rc=1
  restore_path "$APP_DIR" "$state_file" app || rc=1
  return $rc
}

prune_old_releases() {
  local current_id="" prev_id="" count=0 d base
  [ -f "$CURRENT_FILE" ] && current_id="$(cat "$CURRENT_FILE")"
  [ -f "$PREVIOUS_FILE" ] && prev_id="$(cat "$PREVIOUS_FILE")"
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    count=$((count + 1))
    base="$(basename "$d")"
    if [ "$count" -gt "$KEEP_RELEASES" ] && [ "$base" != "$current_id" ] && [ "$base" != "$prev_id" ]; then
      rm -rf -- "$d" || echo "WARNING: could not prune $d" >&2
    fi
  done < <(ls -1dt "$RELEASES_DIR"/rel-* 2>/dev/null || true)
}

usage() {
  echo "Usage: $0 {deploy (--archive=<zip>|--package-dir=<dir>) [--sha=<sha>] [--actor=<name>] | rollback --release=<id|previous> [--actor=<name>] | list}" >&2
  exit 2
}

# ---------------------------------------------------------------------------
# Strict argument parsing (no free-form values reach a shell)
# ---------------------------------------------------------------------------
CMD="${1:-}"
[ $# -gt 0 ] && shift
ARCHIVE="" PACKAGE_SRC="" SHA="manual" ACTOR="manual" TARGET_RELEASE=""
for arg in "$@"; do
  case "$arg" in
    --archive=*) ARCHIVE="${arg#*=}" ;;
    --package-dir=*) PACKAGE_SRC="${arg#*=}" ;;
    --sha=*) SHA="${arg#*=}" ;;
    --actor=*) ACTOR="${arg#*=}" ;;
    --release=*) TARGET_RELEASE="${arg#*=}" ;;
    *) echo "ERROR: unknown argument: $arg" >&2; usage ;;
  esac
done
[[ "$SHA" =~ ^([0-9a-f]{7,40}|manual)$ ]] || { echo "ERROR: invalid --sha" >&2; exit 2; }
[[ "$ACTOR" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || { echo "ERROR: invalid --actor" >&2; exit 2; }
if [ -n "$TARGET_RELEASE" ] && ! [[ "$TARGET_RELEASE" =~ ^(previous|rel-[0-9]{8}-[0-9]{6}-[0-9a-z]{1,40})$ ]]; then
  echo "ERROR: invalid --release" >&2; exit 2
fi

mkdir -p "$RELEASES_DIR" "$BACKUP_DIR" "$STORAGE_DIR/public" "$WELL_KNOWN_DIR"
chmod 700 "$BACKUP_DIR"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "ERROR: Another Cuteticle deployment is already in progress on this server." >&2
  exit 1
fi

case "$CMD" in
  list)
    echo "Current release:  $(cat "$CURRENT_FILE" 2>/dev/null || echo 'none')"
    echo "Previous release: $(cat "$PREVIOUS_FILE" 2>/dev/null || echo 'none')"
    echo "Available releases:"
    ls -1dt "$RELEASES_DIR"/rel-* 2>/dev/null | xargs -r -n1 basename || echo "  (none)"
    ;;

  deploy)
    if [ -n "$ARCHIVE" ] && [ -n "$PACKAGE_SRC" ]; then echo "ERROR: use either --archive or --package-dir" >&2; exit 2; fi
    if [ -n "$ARCHIVE" ] && { [ ! -f "$ARCHIVE" ] || [[ "$ARCHIVE" != *.zip ]]; }; then echo "ERROR: --archive must be an existing .zip file" >&2; exit 2; fi
    if [ -n "$PACKAGE_SRC" ] && [ ! -d "$PACKAGE_SRC" ]; then echo "ERROR: --package-dir must be a directory" >&2; exit 2; fi
    [ -n "$ARCHIVE$PACKAGE_SRC" ] || usage

    validate_env || exit 1

    RELEASE_ID="rel-$(date -u +%Y%m%d-%H%M%S)-${SHA:0:7}"
    RELEASE_DIR="$RELEASES_DIR/$RELEASE_ID"
    if [ -e "$RELEASE_DIR" ]; then echo "ERROR: release $RELEASE_ID already exists" >&2; exit 1; fi
    WORK_TMP="$(mktemp -d "$RELEASES_DIR/.staging-XXXXXX")"
    STAGE="$WORK_TMP/release"

    stage_fail() { log_entry "STAGE_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "$1 (production untouched)"; exit 1; }

    # --- 1. Stage (production untouched) -------------------------------------
    echo "=== Staging Cuteticle release $RELEASE_ID (commit $SHA) ==="
    PKG="$WORK_TMP/package"
    if [ -n "$ARCHIVE" ]; then
      mkdir -p "$PKG" || stage_fail "mkdir failed"
      unzip -q "$ARCHIVE" -d "$PKG" || stage_fail "unzip failed"
    else
      copy_tree "$PACKAGE_SRC" "$PKG" || stage_fail "package copy failed"
    fi
    for required in app/bootstrap.php app/bin/release-manager.sh database/migrate.php public/index.html public/api.php public/.htaccess; do
      [ -f "$PKG/$required" ] || stage_fail "missing required file: $required"
    done
    copy_tree "$PKG/app" "$STAGE/app" || stage_fail "copy app failed"
    copy_tree "$PKG/database" "$STAGE/app/database" || stage_fail "copy database failed"
    copy_tree "$PKG/public" "$STAGE/public" || stage_fail "copy public failed"

    if ! find "$STAGE" -name '*.php' -type f -print0 | xargs -0 -r -n1 "$PHP_BIN" -l >/dev/null; then
      stage_fail "PHP syntax check failed"
    fi
    chmod +x "$STAGE/app/bin/"*.sh "$STAGE/app/bin/"*.php || stage_fail "chmod failed"
    printf '%s\n' "$RELEASE_ID" > "$STAGE/app/RELEASE_ID" || stage_fail "write RELEASE_ID failed"
    printf '{"release":"%s"}\n' "$RELEASE_ID" > "$STAGE/public/release.json" || stage_fail "write release.json failed"
    printf 'release_id=%s\ncommit_sha=%s\nstaged_at=%s\nactor=%s\n' "$RELEASE_ID" "$SHA" \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ACTOR" > "$STAGE/RELEASE_META" || stage_fail "write RELEASE_META failed"

    # Shared, persistent ACME/AutoSSL validation directory (survives every release switch).
    if [ ! -L "$PUBLIC_DIR" ] && [ -d "$PUBLIC_DIR/.well-known" ] && [ ! -L "$PUBLIC_DIR/.well-known" ]; then
      copy_tree "$PUBLIC_DIR/.well-known" "$WELL_KNOWN_DIR" || stage_fail "preserving .well-known failed"
    fi
    # Per-site PHP overrides (cPanel MultiPHP INI Editor writes <docroot>/.user.ini). Keep them in
    # shared config so every release carries them; capture an existing one on the first deploy.
    SHARED_USER_INI="$CONFIG_DIR/public.user.ini"
    if [ ! -f "$SHARED_USER_INI" ] && [ ! -L "$PUBLIC_DIR" ] && [ -f "$PUBLIC_DIR/.user.ini" ]; then
      cp -p "$PUBLIC_DIR/.user.ini" "$SHARED_USER_INI" || stage_fail "preserving .user.ini failed"
    fi
    if [ -f "$SHARED_USER_INI" ]; then
      cp "$SHARED_USER_INI" "$STAGE/public/.user.ini" || stage_fail "installing .user.ini failed"
    fi

    rm -rf "$STAGE/public/.well-known" || stage_fail "rm failed"
    ln -s "$WELL_KNOWN_DIR" "$STAGE/public/.well-known" || stage_fail "linking .well-known failed"

    # Give every file of this release a release-unique mtime. Releases unpacked from identical
    # archives otherwise share mtimes, and PHP OPcache (validate_timestamps) would keep serving
    # code compiled from the PREVIOUS symlink target after a switch or rollback.
    find "$STAGE" -exec touch -h -d "@$(date +%s)" {} + || stage_fail "timestamping staged files failed"

    mv -T "$STAGE" "$RELEASE_DIR" || stage_fail "finalizing release directory failed"
    # Releases that never went live are renamed failed-* (kept for inspection, never pruned as rel-*).
    discard_release() { mv -T "$RELEASE_DIR" "$RELEASES_DIR/failed-$RELEASE_ID" 2>/dev/null || rm -rf "$RELEASE_DIR"; }
    echo "[stage] Release finalized at $RELEASE_DIR"

    # --- 2. Validate DB connectivity with the staged code ---------------------
    if ! "$PHP_BIN" -r '
        require_once $argv[1] . "/app/src/Config.php";
        require_once $argv[1] . "/app/src/Database.php";
        Cuteticle\Config::load($argv[2]);
        Cuteticle\Database::pdo()->query("SELECT 1");
      ' "$RELEASE_DIR" "$ENV_FILE"; then
      discard_release
      log_entry "DB_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "MySQL connectivity check failed (production untouched)"
      exit 1
    fi

    # --- 3. Mandatory verified backup (fail closed) ----------------------------
    if ! backup_database "$RELEASE_ID"; then
      discard_release
      log_entry "BACKUP_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "Database backup failed; migrations NOT applied (production untouched)"
      exit 1
    fi

    # --- 4. Additive migrations from the staged release (old code keeps serving)
    echo "[migrate] Running versioned non-destructive MySQL migrations from staged release ..."
    if ! "$PHP_BIN" "$RELEASE_DIR/app/database/migrate.php" --env="$ENV_FILE"; then
      discard_release
      log_entry "MIGRATE_FAIL" "$RELEASE_ID" "$SHA" "$ACTOR" "Migration failed; live files untouched; backup pre-deploy-$RELEASE_ID.sql.gz; staged files kept as failed-$RELEASE_ID"
      exit 1
    fi

    # --- 5. Atomic switch -------------------------------------------------------
    STATE_FILE="$RELEASE_DIR/.switch-state"
    : > "$STATE_FILE"
    PREV_RELEASE="$(cat "$CURRENT_FILE" 2>/dev/null || true)"
    echo "[switch] Activating $RELEASE_ID ..."
    if ! activate_path "$APP_DIR" "$RELEASE_DIR/app" "$STATE_FILE" app "$RELEASE_ID" \
       || ! activate_path "$PUBLIC_DIR" "$RELEASE_DIR/public" "$STATE_FILE" public "$RELEASE_ID"; then
      restore_previous_state "$STATE_FILE" || true
      log_entry "ROLLBACK" "$RELEASE_ID" "$SHA" "$ACTOR" "Symlink switch failed; previous state restored"
      exit 1
    fi

    # --- 6. Live health checks; automatic rollback ------------------------------
    if ! run_health_checks "$RELEASE_ID"; then
      echo "[health] Rolling back to the previous production state ..." >&2
      if restore_previous_state "$STATE_FILE"; then
        post="restored"
        HEALTH_ATTEMPTS=10 run_health_checks "$PREV_RELEASE" && post="restored+healthy" || post="restored (previous state also unhealthy)"
      else
        post="RESTORE FAILED - manual intervention required"
      fi
      discard_release
      log_entry "ROLLBACK" "$RELEASE_ID" "$SHA" "$ACTOR" "Health check failed; $post"
      exit 1
    fi

    if [ -n "$PREV_RELEASE" ]; then printf '%s\n' "$PREV_RELEASE" > "$PREVIOUS_FILE"; fi
    printf '%s\n' "$RELEASE_ID" > "$CURRENT_FILE"
    log_entry "SUCCESS" "$RELEASE_ID" "$SHA" "$ACTOR" "Staged, migrated, switched and passed all health checks"
    prune_old_releases
    if [ -n "$ARCHIVE" ] && [[ "$ARCHIVE" == "$INCOMING_DIR"/* ]]; then rm -f "$ARCHIVE"; fi
    echo "=== Release $RELEASE_ID is LIVE ==="
    ;;

  rollback)
    if [ -z "$TARGET_RELEASE" ] || [ "$TARGET_RELEASE" = "previous" ]; then
      [ -f "$PREVIOUS_FILE" ] || { echo "ERROR: No previous release recorded to roll back to." >&2; exit 1; }
      TARGET_RELEASE="$(cat "$PREVIOUS_FILE")"
      [[ "$TARGET_RELEASE" =~ ^rel-[0-9]{8}-[0-9]{6}-[0-9a-z]{1,40}$ ]] || { echo "ERROR: corrupt PREVIOUS_RELEASE" >&2; exit 1; }
    fi
    TARGET_DIR="$RELEASES_DIR/$TARGET_RELEASE"
    if [ ! -f "$TARGET_DIR/app/bootstrap.php" ] || [ ! -f "$TARGET_DIR/public/index.html" ]; then
      echo "ERROR: Release directory not found or incomplete: $TARGET_DIR" >&2
      exit 1
    fi
    validate_env || exit 1
    FROM_RELEASE="$(cat "$CURRENT_FILE" 2>/dev/null || true)"
    ROLLBACK_SHA="$(grep -E '^commit_sha=' "$TARGET_DIR/RELEASE_META" 2>/dev/null | cut -d= -f2- || echo unknown)"
    WORK_TMP="$(mktemp -d "$RELEASES_DIR/.rollback-XXXXXX")"
    STATE_FILE="$WORK_TMP/.switch-state"
    : > "$STATE_FILE"
    echo "=== Rolling back production to $TARGET_RELEASE (commit $ROLLBACK_SHA) ==="
    if ! activate_path "$APP_DIR" "$TARGET_DIR/app" "$STATE_FILE" app "$TARGET_RELEASE" \
       || ! activate_path "$PUBLIC_DIR" "$TARGET_DIR/public" "$STATE_FILE" public "$TARGET_RELEASE"; then
      restore_previous_state "$STATE_FILE" || true
      log_entry "RB_FAIL" "$TARGET_RELEASE" "$ROLLBACK_SHA" "$ACTOR" "Symlink switch failed; state restored"
      exit 1
    fi
    if ! run_health_checks "$TARGET_RELEASE"; then
      restore_previous_state "$STATE_FILE" || true
      log_entry "RB_FAIL" "$TARGET_RELEASE" "$ROLLBACK_SHA" "$ACTOR" "Rollback target unhealthy; returned to ${FROM_RELEASE:-previous state}"
      exit 1
    fi
    if [ -n "$FROM_RELEASE" ]; then printf '%s\n' "$FROM_RELEASE" > "$PREVIOUS_FILE"; fi
    printf '%s\n' "$TARGET_RELEASE" > "$CURRENT_FILE"
    log_entry "ROLLED_BACK" "$TARGET_RELEASE" "$ROLLBACK_SHA" "$ACTOR" "Manual rollback from ${FROM_RELEASE:-none} passed health checks"
    ;;

  *) usage ;;
esac
