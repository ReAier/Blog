#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# != 2 && $# != 4 && ! ( $# == 5 && "${5:-}" == --init ) ]]; then
  echo "usage: $0 <release-id> <uploaded-archive> [public-host admin-host [--init]]" >&2
  exit 64
fi
[[ "$1" =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || exit 65
# Root owns the shared lock and private published snapshots. Preserve the inherited
# descriptor when invoking the release helper below (do not put sudo around it).
if [[ "$EUID" != 0 ]]; then
  exec sudo bash "$0" "$@"
fi
LOCK=/run/lock/aier-blog-deployment.lock
if [[ "$(readlink /proc/$$/fd/9 2>/dev/null || true)" != "$LOCK" ]]; then
  exec 9>"$LOCK"
fi
flock -n 9 || { echo 'Another system upgrade or content switch is in progress.' >&2; exit 75; }

RELEASE_ID="$1"
ARCHIVE="$2"
CODE_ROOT=/opt/aier-blog
NEW="$CODE_ROOT/releases/$RELEASE_ID"
CURRENT="$CODE_ROOT/current"
FIRST_INSTALL=0
if [[ "${5:-}" == --init ]]; then
  [[ ! -e "$CURRENT" && ! -L "$CURRENT" && ! -e /var/www/aier-blog/current && ! -L /var/www/aier-blog/current ]] \
    || { echo 'Initialization requires an empty server.' >&2; exit 65; }
  FIRST_INSTALL=1
elif [[ ! -L "$CURRENT" || ! -d "$CURRENT" ]]; then
  echo 'No current system. Use deploy:init for a new machine.' >&2
  exit 65
fi
CONTENT_ROOT=/var/lib/aier-blog/content
CONTENT_BACKUP="$NEW/.content-before-migration"
CONTENT_BACKUP_READY=0
HELPER_BACKUP="$NEW/.helper-backups"
HELPERS_CHANGED=0
PUBLISH_PATH_PAUSED=0
SYSTEM_RENDER_JOB=""
MAINTENANCE=/var/lib/aier-blog/system-upgrade
[[ ! -e /var/lib/aier-blog-publish-recovery ]] || { echo 'Unfinished public release recovery; inspect before upgrading.' >&2; exit 78; }
[[ ! -e "$MAINTENANCE" ]] || { echo 'Unfinished upgrade maintenance detected; inspect recovery state before retrying.' >&2; exit 78; }
PREVIOUS=""
if [[ -L "$CURRENT" ]]; then
  PREVIOUS="$(readlink -f -- "$CURRENT" 2>/dev/null || true)"
fi
[[ "$PREVIOUS" != "$NEW" ]] || { echo 'Cannot reinstall the active code release.' >&2; exit 65; }

rollback_code() {
  local status=$?
  # ERR is inherited by command substitutions; only the transaction owner may undo state.
  if (( BASH_SUBSHELL > 0 )); then exit "$status"; fi
  trap - ERR INT TERM
  set +e
  if [[ "$status" == 78 ]]; then
    echo 'CRITICAL: public rollback incomplete; preserving code, snapshots, backups and maintenance mode for manual recovery.' >&2
    exit 78
  fi
  local restored=1
  rm -f -- "$CURRENT.next"
  [[ -z "$SYSTEM_RENDER_JOB" ]] || rm -rf -- "$SYSTEM_RENDER_JOB"
  sudo systemctl stop aier-blog-admin.service
  if [[ "$CONTENT_BACKUP_READY" == 1 && -d "$CONTENT_BACKUP" ]]; then
    sudo rm -rf -- "$CONTENT_ROOT.restore"
    if sudo cp -a -- "$CONTENT_BACKUP" "$CONTENT_ROOT.restore"; then
      sudo rm -rf -- "$CONTENT_ROOT" && sudo mv -- "$CONTENT_ROOT.restore" "$CONTENT_ROOT" || restored=0
    else
      restored=0
    fi
  fi
  if [[ "$HELPERS_CHANGED" == 1 ]]; then
    for name in publish-release publish-worker; do
      if [[ -f "$HELPER_BACKUP/$name" ]]; then
        install -o root -g root -m 0755 "$HELPER_BACKUP/$name" "/usr/local/sbin/aier-blog-$name" || restored=0
      else
        rm -f -- "/usr/local/sbin/aier-blog-$name"
      fi
    done
  fi
  if [[ -n "$PREVIOUS" && "$PREVIOUS" != "$CURRENT" && -d "$PREVIOUS" ]]; then
    ln -sfn -- "$PREVIOUS" "$CURRENT.next" && mv -Tf -- "$CURRENT.next" "$CURRENT" || restored=0
    if [[ "$restored" == 1 ]]; then sudo systemctl restart aier-blog-admin.service || restored=0; fi
  elif [[ -L "$CURRENT" ]]; then
    rm -f -- "$CURRENT"
  fi
  if [[ "$restored" != 1 ]]; then
    echo 'CRITICAL: system rollback incomplete; preserve maintenance mode and backups for manual recovery.' >&2
    exit 78
  fi
  rm -f -- "$MAINTENANCE"
  if [[ "$FIRST_INSTALL" == 0 ]]; then
    flock -u 9
    if [[ "$PUBLISH_PATH_PAUSED" == 1 ]]; then systemctl start aier-blog-publish.path; fi
  fi
  exit "$status"
}
trap rollback_code ERR
trap 'false' INT TERM

cd "$NEW"
npm ci
node --import tsx admin/cli/deployment-origins.ts
BLOG_SITE_ORIGIN="$(cat .site-origin)"
ADMIN_PUBLIC_ORIGIN="$(cat .admin-origin)"
if [[ -n "${3:-}" && ( "$BLOG_SITE_ORIGIN" != "https://$3" || "$ADMIN_PUBLIC_ORIGIN" != "https://$4" ) ]]; then
  echo 'Destination domains do not match the installed site. Check the selected target.' >&2
  exit 65
fi
export BLOG_SITE_ORIGIN ADMIN_PUBLIC_ORIGIN
npm run admin:build
npm run renderer:build
chown -R root:root -- "$NEW/renderer"
chmod -R a+rX,go-w -- "$NEW/renderer"
# Freeze edits before legacy hash comparison, copying, or migration.
touch "$MAINTENANCE"
sudo systemctl stop aier-blog-admin.service
# First rollout may still have an old helper that does not honor our lock.
PUBLISH_PATH_PAUSED=1
systemctl stop aier-blog-publish.path
WORKER_IDLE=0
for attempt in {1..180}; do
  worker_state="$(systemctl show -p ActiveState --value aier-blog-publish.service)"
  case "$worker_state" in
    inactive|failed) WORKER_IDLE=1; break ;;
  esac
  sleep 1
done
[[ "$WORKER_IDLE" == 1 ]] || { echo 'Publish worker did not drain; retry after it finishes.' >&2; false; }
if [[ "$FIRST_INSTALL" == 1 ]]; then
  node --import tsx admin/cli/prepare-system-content.ts --empty
else
  node --import tsx admin/cli/prepare-system-content.ts
fi
printf '%s\n' "$RELEASE_ID" > "$NEW/.code-release"
chmod 0700 "$NEW/src/content"
BLOG_CONTENT_ROOT="$NEW/src/content" npm run admin:validate-content
# The private source remains root-only. Render a short-lived copy as the same
# unprivileged account used for content publishing, against the sealed artifact.
SYSTEM_RENDER_JOB="$(mktemp -d /tmp/aier-blog-system-render.XXXXXXXX)"
cp -a -- "$NEW/src/content" "$SYSTEM_RENDER_JOB/content"
chmod 0755 -- "$SYSTEM_RENDER_JOB"
chown -R root:root -- "$SYSTEM_RENDER_JOB/content"
find "$SYSTEM_RENDER_JOB/content" -type d -exec chmod 0555 {} +
find "$SYSTEM_RENDER_JOB/content" -type f -exec chmod 0444 {} +
install -d -o aier-blog -g aier-blog -m 0700 -- "$SYSTEM_RENDER_JOB/work"
sudo -u aier-blog -- env \
  HOME=/var/lib/aier-blog \
  BLOG_CONTENT_ROOT="$SYSTEM_RENDER_JOB/content" \
  BLOG_SITE_ORIGIN="$BLOG_SITE_ORIGIN" \
  BLOG_SYSTEM_RENDER_JOB="$SYSTEM_RENDER_JOB/work" \
  BLOG_SYSTEM_EXPECTED_HASH="$(cat .published-content-hash)" \
  node --import tsx admin/cli/render-system-content.ts
[[ -z "$(find "$SYSTEM_RENDER_JOB/work/dist" -type l -print -quit)" ]]
cp -a -- "$SYSTEM_RENDER_JOB/work/dist" "$NEW/dist"
# Read the renderer's sidecar without root privileges. The switch helper will
# independently validate and normalize it before the ordinary account can reuse it.
(umask 077; sudo -u aier-blog -- cat -- "$SYSTEM_RENDER_JOB/work/.render-summary.json" > "$NEW/.render-summary.json")
rm -rf -- "$SYSTEM_RENDER_JOB"
SYSTEM_RENDER_JOB=""

sudo rm -rf -- "$CONTENT_BACKUP"
sudo cp -a -- "$CONTENT_ROOT" "$CONTENT_BACKUP"
CONTENT_BACKUP_READY=1
sudo -u aier-blog -- env \
  HOME=/var/lib/aier-blog \
  BLOG_CONTENT_ROOT="$CONTENT_ROOT" \
  BLOG_ADMIN_DATA_ROOT=/var/lib/aier-blog \
  npm run admin:migrate-independent-assets
BLOG_CONTENT_ROOT="$CONTENT_ROOT" npm run admin:validate-content
# Editor validation must not replace the redirects belonging to the public snapshot.
BLOG_CONTENT_ROOT="$NEW/src/content" npm run admin:validate-content

# Keep the fixed, root-owned worker protocol compatible with existing requests.
mkdir -m 0700 -- "$HELPER_BACKUP"
for name in publish-release publish-worker; do
  if [[ -f "/usr/local/sbin/aier-blog-$name" ]]; then
    cp -a -- "/usr/local/sbin/aier-blog-$name" "$HELPER_BACKUP/$name"
  fi
done
HELPERS_CHANGED=1
for name in publish-release publish-worker; do
  install -o root -g root -m 0755 "deployment/$name.sh" "/usr/local/sbin/aier-blog-$name"
done
# Installed paths: /usr/local/sbin/aier-blog-publish-release and /usr/local/sbin/aier-blog-publish-worker.
ln -sfn -- "$NEW" "$CURRENT.next"
mv -Tf -- "$CURRENT.next" "$CURRENT"
sudo systemctl restart aier-blog-admin.service
ADMIN_HEALTHY=0
for attempt in {1..30}; do
  if curl -fsS --max-time 2 http://127.0.0.1:4310/api/health >/dev/null 2>&1; then
    ADMIN_HEALTHY=1
    break
  fi
  sleep 1
done
[[ "$ADMIN_HEALTHY" == 1 ]]

# The helper rolls the public link and redirects back on failure; ERR then
# restores the admin code, helpers and any migrated editor content above.
bash deployment/publish-release.sh "$NEW/dist" "$(cat .published-content-hash)" "system-$RELEASE_ID" "$NEW/.deploy-redirects.conf"
trap - ERR INT TERM
# The transaction is committed. Cleanup failures must not roll back only code.
rm -f -- "$MAINTENANCE" || echo 'WARNING: remove system-upgrade marker to re-enable editing.' >&2
sudo rm -rf -- "$CONTENT_BACKUP" "$HELPER_BACKUP" "$NEW/.published-migration" || true
rm -f -- "$ARCHIVE" || true
CURRENT_NAME="$(basename -- "$NEW")"
find "$CODE_ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' \
  | sort -r | awk 'NR>5' | while read -r old; do
      [[ "$old" == "$CURRENT_NAME" || "$CODE_ROOT/releases/$old" == "$PREVIOUS" ]] || rm -rf -- "$CODE_ROOT/releases/$old"
    done || true
flock -u 9
systemctl start aier-blog-publish.path || echo 'WARNING: restart aier-blog-publish.path to resume content publishing.' >&2
printf 'code-release=%s\n' "$RELEASE_ID"
