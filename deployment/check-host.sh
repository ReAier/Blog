#!/usr/bin/env bash
# Read-only. Used before upload and repeated by bootstrap under the deployment lock.
set -Eeuo pipefail
fail() { printf 'Cannot initialize this server: %s\n' "$*" >&2; exit 65; }
if [[ "$EUID" != 0 ]]; then fail 'run through sudo'; fi
[[ $# == 3 ]] || fail 'expected public domain, admin domain and optional certificate name'
[[ "$1" != "$2" ]] || fail 'the two domains must differ'
for host in "$1" "$2"; do
  [[ "$host" =~ ^[a-z0-9][a-z0-9.-]*\.[a-z][a-z0-9-]+$ && "$host" != *..* ]] || fail 'invalid domain'
done
[[ -z "$3" || "$3" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || fail 'invalid certificate name'
for tool in bash sudo tar flock systemctl curl nginx python3 node npm useradd userdel install openssl getent cmp; do
  command -v "$tool" >/dev/null || fail "install $tool first"
done
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major === 24 && minor >= 7 ? 0 : 1)' \
  || fail 'install Node.js 24.7 or a later 24.x release'
case "$(command -v node)" in
  /usr/bin/node|/usr/local/bin/node) ;;
  *) fail 'install Node.js system-wide for systemd and the service account' ;;
esac
systemctl is-active --quiet nginx || fail 'start the systemd nginx service'
# Inspect active includes and exact names locally. Never echo the Nginx dump into deployment logs.
nginx -T | python3 -c '
import re, sys
site, admin, pattern = sys.argv[1:]
config = re.sub(r"#[^\n]*", "", sys.stdin.read())
includes = set()
names = set()
for key, value in re.findall(r"(?:^|(?<=[;{}]))\s*(include|server_name)\s+([^;]+);", config, re.MULTILINE):
    tokens = [item.strip(chr(34) + chr(39)) for item in value.split()]
    if key == "include":
        includes.update(tokens)
    else:
        names.update(name.lower().rstrip(".") for name in tokens)
if not includes.intersection({pattern, "conf.d/*.conf"}):
    sys.exit("Nginx must load " + pattern + " in its http block.")
for host in (site, admin):
    if host in names:
        sys.exit("Nginx already has a server_name for " + host + ". Check existing virtual hosts.")
' "$1" "$2" '/etc/nginx/conf.d/*.conf'
for path in /opt/aier-blog/current /opt/aier-blog/current.next /var/lib/aier-blog /var/www/aier-blog \
    /var/lib/aier-blog-published /var/lib/aier-blog-public-summaries /var/lib/aier-blog-publish-recovery \
    /etc/aier-blog /etc/nginx/conf.d/aier-blog.conf /etc/nginx/snippets/aier-blog-redirects.conf \
    /etc/systemd/system/aier-blog-{admin.service,publish.path,publish.service} \
    /usr/local/sbin/aier-blog-{publish-worker,publish-release}; do
  [[ ! -e "$path" && ! -L "$path" ]] || fail "$path already exists. For an installed site use npm run upgrade."
done
if id -u aier-blog >/dev/null 2>&1 || getent group aier-blog >/dev/null; then
  fail 'the service user or group already exists. Check the previous installation.'
fi
python3 - <<'PY'
import socket
with socket.socket() as sock:
    try:
        sock.bind(("127.0.0.1", 4310))
    except OSError:
        raise SystemExit("Port 4310 must be free for the admin service.")
PY
for host in "$1" "$2"; do
  directory="/etc/letsencrypt/live/${3:-$host}"
  [[ -s "$directory/fullchain.pem" && -s "$directory/privkey.pem" ]] || fail "provide TLS files in $directory"
  openssl x509 -in "$directory/fullchain.pem" -noout -checkend 0 >/dev/null || fail "invalid or expired certificate for $host"
  openssl x509 -in "$directory/fullchain.pem" -noout -checkhost "$host" | grep -Fq 'does match certificate' \
    || fail "certificate does not cover $host"
done
printf 'Server prerequisites checked.\n'
