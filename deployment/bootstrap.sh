#!/usr/bin/env bash
set -Eeuo pipefail

[[ $# == 5 && "$1" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 64
if [[ "$EUID" != 0 ]]; then exec sudo bash "$0" "$@"; fi
LOCK=/run/lock/aier-blog-deployment.lock
if [[ "$(readlink /proc/$$/fd/9 2>/dev/null || true)" != "$LOCK" ]]; then
  exec 9>"$LOCK"
fi
flock -n 9 || { echo 'Another deployment is in progress.' >&2; exit 75; }

cd "/opt/aier-blog/releases/$1"
site="$3"
admin="$4"
certificate="$5"
bash deployment/check-host.sh "$site" "$admin" "$certificate"

# Only resources absent at preflight and created by this invocation can be rolled back.
created_user=0
created_data=0
created_public=0
created_config=0
created_units=()
nginx_site=/etc/nginx/conf.d/aier-blog.conf
redirects=/etc/nginx/snippets/aier-blog-redirects.conf
configured_nginx=0
units_enabled=0
rollback_setup() {
  local status=$?
  if (( BASH_SUBSHELL > 0 )); then exit "$status"; fi
  trap - ERR INT TERM
  if [[ "$status" == 78 || -L /opt/aier-blog/current || -L /var/www/aier-blog/current \
        || -e /var/lib/aier-blog/system-upgrade || -e /var/lib/aier-blog-publish-recovery ]]; then
    echo 'Recovery required. Preserving installation state for inspection.' >&2
    exit 78
  fi
  if (( units_enabled )); then
    systemctl disable --now aier-blog-publish.path aier-blog-admin.service || exit 78
  fi
  if (( configured_nginx )); then
    rm -f -- "$nginx_site" "$redirects"
    nginx -t && systemctl reload nginx || exit 78
  fi
  if (( ${#created_units[@]} )); then
    rm -f -- "${created_units[@]}"
    systemctl daemon-reload
  fi
  if (( created_config )); then
    rm -f -- /etc/aier-blog/admin.env
    rmdir /etc/aier-blog
  fi
  if (( created_user )); then userdel aier-blog; fi
  # Preserve first-boot data under the failed, private release for inspection.
  if (( created_data )); then
    mkdir -m 0700 .failed-init
    mv -- /var/lib/aier-blog .failed-init/data
  fi
  if (( created_public )); then
    rmdir /var/www/aier-blog/releases /var/www/aier-blog /var/lib/aier-blog-published /var/lib/aier-blog-public-summaries 2>/dev/null || true
  fi
  exit "$status"
}
trap rollback_setup ERR
trap 'false' INT TERM

useradd --system --user-group --no-create-home --home-dir /var/lib/aier-blog --shell /usr/sbin/nologin aier-blog
created_user=1
mkdir -m 0700 /var/lib/aier-blog
created_data=1
install -d -o aier-blog -g aier-blog -m 0700 /var/lib/aier-blog/{content,content/blog,content/clips,content/images,publish-requests}
chown aier-blog:aier-blog /var/lib/aier-blog
mkdir -p /var/www
mkdir -m 0755 /var/www/aier-blog
created_public=1
mkdir -m 0700 /etc/aier-blog
created_config=1
(umask 077; printf 'BLOG_SITE_ORIGIN=https://%s\nADMIN_PUBLIC_ORIGIN=https://%s\n' "$site" "$admin" > /etc/aier-blog/admin.env)

mkdir -p /etc/nginx/conf.d /etc/nginx/snippets /usr/local/sbin
configured_nginx=1
install -m 0644 /dev/null "$redirects"
{
  sed -e "s/__HOST__/$site/g" -e "s/__CERT__/${certificate:-$site}/g" deployment/nginx-site.conf
  sed -e "s/__HOST__/$admin/g" -e "s/__CERT__/${certificate:-$admin}/g" deployment/nginx-admin.conf
} > "$nginx_site"
chmod 0644 "$nginx_site"
nginx -t
for unit in aier-blog-admin.service aier-blog-publish.service aier-blog-publish.path; do
  target="/etc/systemd/system/$unit"
  install -m 0644 "deployment/$unit" "$target"
  created_units+=("$target")
done
systemctl daemon-reload
units_enabled=1
systemctl enable aier-blog-admin.service aier-blog-publish.path

# Use the normal render, validation, switch and health transaction for the empty baseline.
bash deployment/install-code.sh "$1" "$2" "$site" "$admin" --init
trap - ERR INT TERM
