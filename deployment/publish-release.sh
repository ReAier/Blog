#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 4 ]]; then
  echo "usage: $0 <dist> <content-hash> <release-id> <redirects-include>" >&2
  exit 64
fi
LOCK=/run/lock/aier-blog-deployment.lock
# A system upgrade passes its locked descriptor; a worker opens a fresh one.
if [[ "$(readlink /proc/$$/fd/9 2>/dev/null || true)" != "$LOCK" ]]; then
  exec 9>"$LOCK"
fi
flock -n 9 || { echo 'Another system upgrade or content switch is in progress; retry publishing.' >&2; exit 75; }

DIST="$(realpath -e -- "$1")"
CONTENT_HASH="$2"
RELEASE_ID="$3"
REDIRECTS="$(realpath -e -- "$4")"
PUBLIC_ROOT=/var/www/aier-blog
RELEASES_ROOT="$PUBLIC_ROOT/releases"
CURRENT_LINK="$PUBLIC_ROOT/current"
SNAPSHOTS_ROOT=/var/lib/aier-blog-published
SUMMARIES_ROOT=/var/lib/aier-blog-public-summaries
RECOVERY=/var/lib/aier-blog-publish-recovery
[[ ! -e "$RECOVERY" ]] || { echo 'Unfinished public release recovery; inspect before publishing.' >&2; exit 78; }
REDIRECT_TARGET=/etc/nginx/snippets/aier-blog-redirects.conf

[[ "$CONTENT_HASH" =~ ^[a-f0-9]{64}$ ]] || { echo 'invalid content hash' >&2; exit 65; }
[[ "$RELEASE_ID" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || { echo 'invalid release id' >&2; exit 65; }
[[ -s "$DIST/index.html" ]] || { echo 'dist/index.html is missing' >&2; exit 66; }
case "$DIST" in
  /var/lib/aier-blog/jobs/*/workspace/dist) CONTENT_JOB=1 ;;
  /opt/aier-blog/releases/*/dist) CONTENT_JOB=0 ;;
  *) echo "dist path is outside the approved roots: $DIST" >&2; exit 65 ;;
esac
WORKSPACE="$(dirname -- "$DIST")"
[[ "$REDIRECTS" == "$WORKSPACE/.deploy-redirects.conf" ]] || { echo 'redirect path does not match workspace' >&2; exit 65; }
CODE_ROOT="$(realpath -e /opt/aier-blog/current)"
# Use only root-installed configuration, never a hostname from a content request.
SITE_ORIGIN="$(cat "$CODE_ROOT/.site-origin")"
ADMIN_ORIGIN="$(cat "$CODE_ROOT/.admin-origin")"
[[ "$SITE_ORIGIN" =~ ^https://[a-z0-9.-]+$ && "$ADMIN_ORIGIN" =~ ^https://[a-z0-9.-]+$ ]] || exit 65
CODE_RELEASE="$(cat "$WORKSPACE/.code-release")"
[[ "$CODE_RELEASE" == "$(basename -- "$CODE_ROOT")" ]] || { echo 'stale system version; retry publishing with the current system' >&2; exit 75; }
SOURCE="$(realpath -e -- "$WORKSPACE/src/content")"
[[ "$SOURCE" == "$WORKSPACE/src/content" ]] || { echo 'content path is outside workspace' >&2; exit 65; }
[[ -z "$(find "$SOURCE" "$DIST" -type l -print -quit)" ]] || { echo 'release trees cannot contain symbolic links' >&2; exit 65; }

DESTINATION="$RELEASES_ROOT/$RELEASE_ID"
SNAPSHOT="$SNAPSHOTS_ROOT/$RELEASE_ID"
[[ ! -e "$DESTINATION" && ! -L "$DESTINATION" && ! -e "$SNAPSHOT" && ! -L "$SNAPSHOT" ]] || { echo 'release id already exists' >&2; exit 65; }
SUMMARY="$SUMMARIES_ROOT/$RELEASE_ID.json"
SOURCE_SUMMARY="$WORKSPACE/.render-summary.json"
[[ ! -e "$SUMMARY" && ! -L "$SUMMARY" ]] || { echo 'release summary already exists' >&2; exit 65; }
PREVIOUS=""
if [[ -L "$CURRENT_LINK" ]]; then
  PREVIOUS="$(readlink -f -- "$CURRENT_LINK" 2>/dev/null || true)"
fi
# Never apply a job on top of a different public release, even when the system
# version did not change. A sidecar keeps the fixed four-field worker protocol.
if [[ "$CONTENT_JOB" == 1 ]]; then
  BASE_RELEASE="$(python3 - "$WORKSPACE/.base-release" <<'PY'
import os, re, stat, sys
try:
    with os.fdopen(os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError('not a regular file')
        value = source.read(258).decode('ascii').removesuffix('\n')
    if not re.fullmatch(r'(?:-|[A-Za-z0-9_-][A-Za-z0-9._-]{0,254})', value):
        raise ValueError('invalid baseline')
    print(value)
except (OSError, ValueError):
    sys.exit(1)
PY
  )" || { echo 'public baseline missing or invalid; retry publishing' >&2; exit 75; }
  LIVE_RELEASE="-"
  if [[ -n "$PREVIOUS" ]]; then LIVE_RELEASE="$(basename -- "$PREVIOUS")"; fi
  [[ "$BASE_RELEASE" == "$LIVE_RELEASE" ]] || { echo 'public baseline changed; retry publishing' >&2; exit 75; }
fi
PREVIOUS_REDIRECT=""
TEMP_REDIRECT="${REDIRECT_TARGET}.new.$$"
NEXT_LINK="${CURRENT_LINK}.next.$$"
SWITCHED=0
REDIRECT_CHANGED=0
RECOVERY_CREATED=0

rollback() {
  local exit_code=$?
  if (( BASH_SUBSHELL > 0 )); then exit "$exit_code"; fi
  trap - ERR INT TERM
  set +e
  local restored=1
  rm -f -- "$NEXT_LINK" "$TEMP_REDIRECT"
  if [[ "$SWITCHED" == 1 ]]; then
    if [[ -n "$PREVIOUS" && "$PREVIOUS" != "$CURRENT_LINK" && -d "$PREVIOUS" ]]; then
      ln -sfn -- "$PREVIOUS" "$NEXT_LINK" && mv -Tf -- "$NEXT_LINK" "$CURRENT_LINK" || restored=0
    else
      rm -f -- "$CURRENT_LINK" || restored=0
    fi
  fi
  if [[ "$REDIRECT_CHANGED" == 1 ]]; then
    if [[ -n "$PREVIOUS_REDIRECT" && -f "$PREVIOUS_REDIRECT" ]]; then
      install -o root -g root -m 0644 -- "$PREVIOUS_REDIRECT" "$REDIRECT_TARGET" || restored=0
    else
      rm -f -- "$REDIRECT_TARGET" || restored=0
    fi
  fi
  if [[ "$SWITCHED" == 1 || "$REDIRECT_CHANGED" == 1 ]]; then
    nginx -t >/dev/null 2>&1 && systemctl reload nginx || restored=0
  fi
  if [[ "$restored" != 1 || "$(readlink -f -- "$CURRENT_LINK" 2>/dev/null)" == "$DESTINATION" ]]; then
    echo "CRITICAL: rollback incomplete; preserve $DESTINATION, $SNAPSHOT and $RECOVERY for manual recovery." >&2
    exit 78
  fi
  rm -rf -- "$SNAPSHOT" "$DESTINATION"
  rm -f -- "$SUMMARY"
  [[ "$RECOVERY_CREATED" == 0 ]] || rm -rf -- "$RECOVERY"
  exit "$exit_code"
}
trap rollback ERR
trap 'false' INT TERM

mkdir -p -- "$RELEASES_ROOT" "$(dirname -- "$REDIRECT_TARGET")" "$SNAPSHOTS_ROOT"
chmod 0700 "$SNAPSHOTS_ROOT"
monotonic_ms() { awk '{ printf "%.0f\n", $1 * 1000 }' /proc/uptime; }
COPY_STARTED="$(monotonic_ms)"
mkdir -m 0700 -- "$SNAPSHOT"
cp -a -- "$SOURCE/." "$SNAPSHOT/"
chown -R root:root -- "$SNAPSHOT"
chmod 0700 "$SNAPSHOT"
# Execute only trusted installed code, never a script supplied by a job workspace.
ACTUAL_HASH="$(cd "$CODE_ROOT" && BLOG_CONTENT_ROOT="$SNAPSHOT" node --import tsx admin/cli/content-hash.ts)"
[[ "$ACTUAL_HASH" == "$CONTENT_HASH" ]] || { echo 'snapshot hash mismatch' >&2; false; }
mkdir -p -- "$DESTINATION"
cp -a -- "$DIST/." "$DESTINATION/"
chown -R root:root -- "$DESTINATION"
find "$DESTINATION" -type d -exec chmod 0755 {} +
find "$DESTINATION" -type f -exec chmod 0644 {} +
printf '%s\n' "$CONTENT_HASH" > "$DESTINATION/.content-hash"
printf '%s\n' "$CODE_RELEASE" > "$DESTINATION/.code-release"
# The unprivileged renderer checks both markers before reusing this release.
chmod 0644 -- "$DESTINATION/.content-hash" "$DESTINATION/.code-release"
# Open the unprivileged sidecar once, without following links, then accept only
# known digests and path names that already exist in the public candidate.
install -d -o root -g root -m 0755 -- "$SUMMARIES_ROOT"
python3 - "$SOURCE_SUMMARY" "$SUMMARY" "$CODE_RELEASE" "$CONTENT_HASH" "$DESTINATION" <<'PY'
import json, os, re, stat, sys
source, target, code, content, public = sys.argv[1:]
digest = re.compile(r'[a-f0-9]{64}\Z')
maximum = 32 * 1024 * 1024
try:
    with os.fdopen(os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > maximum:
            raise ValueError('invalid summary file')
        data = handle.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError('oversize summary')
    value = json.loads(data)
    if set(value) != {'version', 'codeRelease', 'contentHash', 'rendererDigest', 'renderContextHash', 'outputs'}:
        raise ValueError('invalid summary fields')
    if type(value['version']) is not int or value['version'] != 1 or value['codeRelease'] != code or value['contentHash'] != content:
        raise ValueError('unbound summary')
    if not digest.fullmatch(value['rendererDigest']) or not digest.fullmatch(value['renderContextHash']):
        raise ValueError('invalid renderer identity')
    for path, output in value['outputs'].items():
        if any(segment.startswith('.') or not segment for segment in path.split('/')) or '\\' in path:
            raise ValueError('invalid output path')
        if not os.path.isfile(os.path.join(public, path)) or set(output) != {'dependencyDigest', 'sha256'}:
            raise ValueError('invalid output entry')
        if not all(digest.fullmatch(item) for item in output.values()):
            raise ValueError('invalid output hash')
except FileNotFoundError:
    sys.exit(0)
except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
    print('Skipping an invalid render summary; future incremental publishes may render all.')
    sys.exit(0)
with os.fdopen(os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644), 'w', encoding='utf-8') as handle:
    json.dump(value, handle, ensure_ascii=True, separators=(',', ':'))
    handle.write('\n')
os.chmod(target, 0o644)
PY
printf 'release-copy-ms=%s\n' "$(( $(monotonic_ms) - COPY_STARTED ))"

mkdir -m 0700 -- "$RECOVERY"
RECOVERY_CREATED=1
if [[ -f "$REDIRECT_TARGET" ]]; then
  PREVIOUS_REDIRECT="$RECOVERY/redirects.conf"
  cp -- "$REDIRECT_TARGET" "$PREVIOUS_REDIRECT"
fi
printf 'previous=%s\ncandidate=%s\nsnapshot=%s\nredirect-backup=%s\n' \
  "$PREVIOUS" "$DESTINATION" "$SNAPSHOT" "$PREVIOUS_REDIRECT" > "$RECOVERY/switch.txt"
install -o root -g root -m 0644 -- "$REDIRECTS" "$TEMP_REDIRECT"
nginx -t
REDIRECT_CHANGED=1
mv -f -- "$TEMP_REDIRECT" "$REDIRECT_TARGET"
ln -sfn -- "$DESTINATION" "$NEXT_LINK"
SWITCHED=1
mv -Tf -- "$NEXT_LINK" "$CURRENT_LINK"
nginx -t
systemctl reload nginx
HEALTH_STARTED="$(monotonic_ms)"
check_response() {
  local origin="$1" path="$2" output="$3" status
  status="$(curl -fsS --max-time 15 --noproxy '*' --resolve "${origin#https://}:443:127.0.0.1" \
    --output "$output" --write-out '%{http_code}' "$origin$path")" || return 1
  [[ "$status" == 200 ]] || { echo "Unexpected HTTP $status from $origin$path" >&2; return 1; }
}
check_response "$SITE_ORIGIN" / "$RECOVERY/index.html"
cmp -s "$DESTINATION/index.html" "$RECOVERY/index.html" || { echo 'Nginx did not serve the candidate homepage.' >&2; false; }
if [[ "$CONTENT_JOB" == 0 ]]; then
  check_response "$ADMIN_ORIGIN" /api/health "$RECOVERY/health.json"
  python3 - "$RECOVERY/health.json" <<'PY'
import json, sys
try:
    with open(sys.argv[1], encoding="utf-8") as source:
        if json.load(source).get("ok") is True:
            sys.exit(0)
except (AttributeError, OSError, ValueError):
    pass
sys.exit("Nginx did not return a healthy admin response.")
PY
fi
printf 'release-health-ms=%s\n' "$(( $(monotonic_ms) - HEALTH_STARTED ))"

trap - ERR INT TERM
rm -rf -- "$RECOVERY" || true
# Keep the active and previous versions (and their private snapshots) for rollback.
CURRENT="$(basename -- "$DESTINATION")"
mapfile -t OLD_RELEASES < <(find "$RELEASES_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | sort -nr | tail -n +6 | cut -d ' ' -f 2-)
for old in "${OLD_RELEASES[@]}"; do
  [[ "$old" == "$CURRENT" || "$RELEASES_ROOT/$old" == "$PREVIOUS" ]] || rm -rf -- "$RELEASES_ROOT/$old" "$SNAPSHOTS_ROOT/$old" "$SUMMARIES_ROOT/$old.json" || true
done
printf 'release=%s current=%s\n' "$RELEASE_ID" "$CURRENT"
