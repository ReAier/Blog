"""Run with python3 tests/deployment-transactions.py on Linux (including WSL).

Runs the real deployment Bash scripts in temporary roots, with only external
services/Node/npm stubbed. Uses real flock, cp, chmod, symlinks and ERR traps.
No production paths, network, services or credentials are accessed.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]


class DeploymentTransactions(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='blog-deployment-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.code = self.root / 'code'
        self.public = self.root / 'public'
        self.data = self.root / 'data'
        self.private = self.root / 'private'
        self.helpers = self.root / 'helpers'
        self.lock = self.root / 'deployment.lock'
        self.redirects = self.root / 'nginx/redirects.conf'
        self.old = self.code / 'releases/old'
        self.new = self.code / 'releases/new'
        for path in [self.old, self.new, self.public / 'releases/old-public', self.data / 'content',
                     self.private / 'old-public', self.helpers, self.redirects.parent, self.root / 'bin']:
            path.mkdir(parents=True, exist_ok=True)
        (self.code / 'current').symlink_to(self.old)
        (self.old / '.site-origin').write_text('https://notes.example.org\n')
        (self.old / '.admin-origin').write_text('https://desk.example.org\n')
        (self.public / 'current').symlink_to(self.public / 'releases/old-public')
        (self.public / 'current/index.html').write_text('old site')
        self.hash = hashlib.sha256(b'published').hexdigest()
        (self.public / 'current/.content-hash').write_text(self.hash)
        (self.private / 'old-public/post.md').write_text('published')
        (self.data / 'content/post.md').write_text('pending edit')
        self.redirects.write_text('old redirects')
        for name in ['publish-release', 'publish-worker']:
            (self.helpers / f'aier-blog-{name}').write_text(f'old {name}')
        for script in ['install-code.sh', 'publish-release.sh', 'publish-worker.sh', 'check-host.sh',
                       'bootstrap.sh', 'nginx-site.conf', 'nginx-admin.conf', 'aier-blog-admin.service',
                       'aier-blog-publish.path', 'aier-blog-publish.service']:
            text = (REPO / 'deployment' / script).read_text()
            replacements = {
                '/var/lib/aier-blog-published': str(self.private),
                '/var/lib/aier-blog-publish-recovery': str(self.root / 'recovery'),
                '/var/lib/aier-blog-public-summaries': str(self.data / 'publish-summaries'),
                '/var/lib/aier-blog': str(self.data),
                '/var/www/aier-blog': str(self.public),
                'mkdir -p /var/www': 'mkdir -p ' + str(self.root),
                '/opt/aier-blog': str(self.code),
                '/etc/nginx/snippets/aier-blog-redirects.conf': str(self.redirects),
                '/etc/nginx/snippets': str(self.redirects.parent),
                '/etc/nginx/conf.d': str(self.root / 'nginx/sites'),
                '/etc/letsencrypt/live': str(self.root / 'certs'),
                '/etc/systemd/system': str(self.root / 'units'),
                '/etc/aier-blog': str(self.root / 'config'),
                '/usr/bin/node|/usr/local/bin/node': str(self.root / 'bin/node'),
                '/usr/local/sbin': str(self.helpers),
                '/run/lock/aier-blog-deployment.lock': str(self.lock),
            }
            for original, replacement in replacements.items():
                text = text.replace(original, replacement)
            # Root privileges are only needed for real service/file ownership changes.
            text = text.replace('if [[ "$EUID" != 0 ]]; then', 'if false; then')
            target = self.new / 'deployment' / script
            target.parent.mkdir(exist_ok=True)
            target.write_text(text)
        self.stub('sudo', '#!/bin/bash\nif [[ "$1" == -u ]]; then shift 3; fi\nexec "$@"\n')
        self.stub('chown', '#!/bin/bash\nexit 0\n')
        self.stub('sleep', '#!/bin/bash\nexit 0\n')
        self.stub('systemctl', '#!/bin/bash\nif [[ \"$1\" == show ]]; then echo inactive; exit 0; fi\nprintf "%s\\n" "$*" >> "$TEST_ROOT/services.log"\n')
        self.stub('install', '#!/bin/bash\nargs=(); while [[ $# -gt 0 ]]; do case "$1" in -o|-g) shift 2;; *) args+=("$1"); shift;; esac; done\nexec /usr/bin/install "${args[@]}"\n')
        self.stub('nginx', '''#!/bin/bash
[[ "${FAIL_STEP:-}" != nginx ]] || exit 1
if [[ "$1" == -T ]]; then
  echo "# server_name desk.example.org;"
  [[ "$FAIL_STEP" == no-include ]] || echo "include $TEST_ROOT/nginx/sites/*.conf;"
  if [[ "$FAIL_STEP" == duplicate ]]; then echo "server { server_name other.example.org DESK.EXAMPLE.ORG; }"; fi
fi
''')
        self.stub('curl', '''#!/bin/bash
echo "$*" >> "$TEST_ROOT/health.log"
target="$*"
output=/dev/null
while [[ "$#" -gt 0 ]]; do
  if [[ "$1" == --output ]]; then output="$2"; shift; fi
  shift
done
case "$target" in
  *4310*) [[ "${FAIL_STEP:-}" != admin-health ]]; exit $? ;;
  *desk.example.org*)
    [[ "$FAIL_STEP" != admin-tls ]] || exit 1
    if [[ "$FAIL_STEP" == wrong-admin ]]; then echo 'other site'; else echo '{"ok":true}'; fi > "$output" ;;
  *)
    [[ "$FAIL_STEP" != public-health ]] || exit 1
    if [[ "$FAIL_STEP" == wrong-site ]]; then echo 'unrelated'; else cat "$TEST_ROOT/public/current/index.html"; fi > "$output" ;;
esac
if [[ "$FAIL_STEP" == redirect ]]; then echo 302; else echo 200; fi
''')
        self.stub('useradd', '#!/bin/bash\ntouch "$TEST_ROOT/new-user"\n')
        self.stub('userdel', '#!/bin/bash\nrm -f "$TEST_ROOT/new-user"\n')
        self.stub('getent', '#!/bin/bash\nexit 2\n')
        self.stub('id', '#!/bin/bash\n[[ -f "$TEST_ROOT/new-user" ]]\n')
        self.stub('openssl', '#!/bin/bash\necho "does match certificate"\n')
        self.stub('npm', '''#!/bin/bash
set -e
[[ "$*" != "${FAIL_STEP:-}" ]] || exit 1
case "$*" in
  'run renderer:build') mkdir -p renderer/dist; printf 'sealed' > renderer/dist/artifact.json; chmod 0600 renderer/dist/artifact.json ;;
  'run admin:validate-content') if [[ -f "$BLOG_CONTENT_ROOT/post.md" ]]; then cat "$BLOG_CONTENT_ROOT/post.md" > .deploy-redirects.conf; else : > .deploy-redirects.conf; fi ;;
  'run admin:migrate-independent-assets') if [[ -f "$BLOG_CONTENT_ROOT/post.md" ]]; then printf ' migrated' >> "$BLOG_CONTENT_ROOT/post.md"; fi ;;
esac
''')
        self.stub('node', '''#!/usr/bin/env python3
import hashlib, json, os, pathlib, shutil, sys
root = pathlib.Path(os.environ['TEST_ROOT'])
def digest_for(source):
    post = source / 'post.md'
    return hashlib.sha256(post.read_bytes() if post.exists() else b'').hexdigest()
if '-e' in sys.argv:
    sys.exit(0)
elif sys.argv[-1].endswith('deployment-origins.ts'):
    pathlib.Path('.site-origin').write_text('https://notes.example.org')
    pathlib.Path('.admin-origin').write_text('https://desk.example.org')
elif sys.argv[-1].endswith('render-system-content.ts'):
    assert os.environ.get('BLOG_SITE_ORIGIN') == 'https://notes.example.org'
    source = pathlib.Path(os.environ['BLOG_CONTENT_ROOT'])
    job = pathlib.Path(os.environ['BLOG_SYSTEM_RENDER_JOB'])
    (job / 'dist').mkdir()
    if (source / 'post.md').exists():
        shutil.copyfile(source / 'post.md', job / 'dist/index.html')
    else:
        (job / 'dist/index.html').write_text('empty homepage')
    digest = digest_for(source)
    (job / '.render-summary.json').write_text(json.dumps(dict(
        version=1, codeRelease=pathlib.Path.cwd().name, contentHash=digest,
        rendererDigest=digest, renderContextHash=digest, outputs={})))
elif sys.argv[-1] == '--empty':
    (pathlib.Path('src/content/blog')).mkdir(parents=True)
    pathlib.Path('.published-content-hash').write_text(digest_for(pathlib.Path('src/content')))
elif sys.argv[-1].endswith('prepare-system-content.ts'):
    source = root / 'private' / (root / 'public/current').resolve().name
    shutil.copytree(source, pathlib.Path('src/content'))
    pathlib.Path('.published-content-hash').write_text(hashlib.sha256((source / 'post.md').read_bytes()).hexdigest())
else:
    print(digest_for(pathlib.Path(os.environ['BLOG_CONTENT_ROOT'])))
''')
        self.env = {**os.environ, 'PATH': f'{self.root}/bin:/usr/bin:/bin', 'TEST_ROOT': str(self.root)}
        self.workspace = self.data / 'jobs/job/workspace'
        (self.workspace / 'dist').mkdir(parents=True)
        (self.workspace / 'src/content').mkdir(parents=True)
        (self.workspace / 'dist/index.html').write_text('published')
        (self.workspace / 'src/content/post.md').write_text('published')
        (self.workspace / '.code-release').write_text('old')
        (self.workspace / '.base-release').write_text('old-public\n')
        (self.workspace / '.deploy-redirects.conf').write_text('published redirects')

    def stub(self, name, body):
        path = self.root / 'bin' / name
        path.write_text(body)
        path.chmod(0o755)

    def run_script(self, name, args, fail='', prefix=None):
        command = ['bash', str(self.new / 'deployment' / name), *map(str, args)]
        if prefix:
            command = prefix + command
        return subprocess.run(command, cwd=self.new, env={**self.env, 'FAIL_STEP': fail}, capture_output=True, text=True, timeout=15)

    def publish(self, **kwargs):
        return self.run_script('publish-release.sh', [self.workspace / 'dist', self.hash, 'content-new', self.workspace / '.deploy-redirects.conf'], **kwargs)

    def upgrade(self, fail=''):
        archive = self.root / 'archive.tar.gz'
        archive.write_text('test')
        return self.run_script('install-code.sh', ['new', archive], fail=fail)

    def assert_old_site(self):
        self.assertEqual((self.public / 'current').resolve().name, 'old-public')
        self.assertEqual(self.redirects.read_text(), 'old redirects')

    def fresh_host(self):
        (self.code / 'current').unlink()
        self.redirects.unlink()
        for path in [self.old, self.public, self.private, self.data, self.helpers]:
            shutil.rmtree(path)
        for path in [self.helpers, self.root / 'units', self.root / 'nginx/sites', self.root / 'certs/shared']:
            path.mkdir(parents=True, exist_ok=True)
        for name in ['fullchain.pem', 'privkey.pem']:
            (self.root / 'certs/shared' / name).write_text('fixture')

    def initialize(self, fail=''):
        return self.run_script('bootstrap.sh', ['new', self.root / 'archive', 'notes.example.org',
                                               'desk.example.org', 'shared'], fail=fail)

    def test_fresh_install_builds_empty_site_and_protects_it_from_reinitialization(self):
        self.fresh_host()
        result = self.initialize()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.public / 'current/index.html').read_text(), 'empty homepage')
        self.assertTrue((self.private / 'system-new/blog').is_dir())
        self.assertTrue((self.data / 'content/images').is_dir())
        self.assertTrue((self.data / 'publish-requests').is_dir())
        self.assertEqual(len(list((self.root / 'units').iterdir())), 3)
        config = (self.root / 'nginx/sites/aier-blog.conf').read_text()
        for host in ['notes.example.org', 'desk.example.org']:
            self.assertIn('server_name ' + host + ';', config)
            self.assertIn(host + ':443:127.0.0.1', (self.root / 'health.log').read_text())
            self.assertIn('https://' + host, (self.root / 'config/admin.env').read_text())
        self.assertIn('/shared/fullchain.pem', config)
        self.assertNotIn('__HOST__', config)
        self.assertIn('enable aier-blog-admin.service', (self.root / 'services.log').read_text())
        self.assertNotEqual(self.initialize().returncode, 0)
        self.assertEqual((self.public / 'current/index.html').read_text(), 'empty homepage')

    def test_setup_never_replaces_data_or_initializes_during_normal_upgrade(self):
        self.fresh_host()
        self.assertNotEqual(self.upgrade().returncode, 0)
        self.data.mkdir()
        (self.data / 'existing').write_text('leave intact')
        self.assertNotEqual(self.initialize().returncode, 0)
        self.assertEqual((self.data / 'existing').read_text(), 'leave intact')
        self.assertFalse((self.root / 'new-user').exists())

    def test_missing_tls_stops_first_install_before_provisioning(self):
        self.fresh_host()
        (self.root / 'certs/shared/fullchain.pem').unlink()
        self.assertNotEqual(self.initialize().returncode, 0)
        self.assertFalse(self.data.exists())
        self.assertFalse((self.root / 'new-user').exists())

    def test_preflight_requires_active_conf_directory_and_unused_domains(self):
        self.fresh_host()
        for failure in ['no-include', 'duplicate']:
            with self.subTest(failure=failure):
                result = self.run_script('check-host.sh', ['notes.example.org', 'desk.example.org', 'shared'], fail=failure)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.data.exists())
                self.assertFalse((self.root / 'new-user').exists())

    def test_system_health_rejects_unrelated_admin_response(self):
        self.assert_failed_upgrade('wrong-admin')

    def test_rejects_redirect_or_unrelated_homepage_after_switch(self):
        for failure in ['redirect', 'wrong-site']:
            with self.subTest(failure=failure):
                self.assertNotEqual(self.publish(fail=failure).returncode, 0)
                self.assert_old_site()
                self.assertFalse((self.private / 'content-new').exists())

    def test_first_install_restores_clean_host_on_failed_admin_tls_check(self):
        self.fresh_host()
        result = self.initialize('admin-tls')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / 'nginx/sites/aier-blog.conf').exists())
        self.assertFalse((self.root / 'new-user').exists())
        self.assertFalse((self.code / 'current').is_symlink())
        self.assertFalse(self.data.exists())
        self.assertFalse(self.redirects.exists())
        self.assertFalse((self.root / 'config/admin.env').exists())

    def test_upgrade_rejects_a_target_whose_installed_origin_does_not_match(self):
        result = self.run_script('install-code.sh', ['new', self.root / 'archive', 'wrong.example.org', 'desk.example.org'])
        self.assertNotEqual(result.returncode, 0)
        self.assert_old_site()
        self.assertFalse((self.data / 'system-upgrade').exists())
        self.assertEqual((self.data / 'content/post.md').read_text(), 'pending edit')

    def test_public_recovery_blocks_both_switch_and_upgrade(self):
        recovery = self.root / 'recovery'
        recovery.mkdir()
        (recovery / 'switch.txt').write_text('preserved recovery state')
        self.assertEqual(self.publish().returncode, 78)
        self.assertEqual(self.upgrade().returncode, 78)
        self.assert_old_site()
        self.assertTrue((recovery / 'switch.txt').exists())

    def test_worker_rejects_missing_baseline(self):
        (self.workspace / '.base-release').unlink(missing_ok=True)
        result = self.publish()
        self.assertEqual(result.returncode, 75, result.stderr)
        self.assert_old_site()

    def test_summary_export_does_not_follow_links(self):
        (self.workspace / '.render-summary.json').symlink_to(self.private / 'old-public/post.md')
        (self.workspace / '.base-release').write_text('old-public\n')
        result = self.publish()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((self.data / 'publish-summaries/content-new.json').exists())

    def test_baseline_change_is_rejected_under_lock(self):
        (self.workspace / '.base-release').write_text('obsolete\n')
        result = self.publish()
        self.assertEqual(result.returncode, 75, result.stderr)
        self.assert_old_site()

    def test_summary_is_not_public_and_is_discarded_on_rollback(self):
        summary = self.workspace / '.render-summary.json'
        summary.write_text(json.dumps(dict(version=1, codeRelease='old', contentHash=self.hash,
            rendererDigest=self.hash, renderContextHash=self.hash, outputs={})))
        (self.workspace / '.base-release').write_text('old-public\n')
        self.assertNotEqual(self.publish(fail='public-health').returncode, 0)
        self.assertFalse((self.data / 'publish-summaries/content-new.json').exists())
        result = self.publish()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.data / 'publish-summaries/content-new.json').is_file())
        self.assertFalse((self.public / 'current/.render-summary.json').exists())

    def test_publish_retains_private_snapshot_and_system_identity(self):
        result = self.publish()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.private / 'content-new/post.md').read_text(), 'published')
        self.assertEqual((self.public / 'current/.code-release').read_text().strip(), 'old')
        self.assertFalse((self.public / 'current/post.md').exists())
        self.assertEqual((self.private.stat().st_mode & 0o777), 0o700)

    def test_stale_build_cannot_replace_upgraded_site(self):
        (self.workspace / '.code-release').write_text('outdated')
        result = self.publish()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('stale system version', result.stderr)
        self.assert_old_site()

    def test_hash_mismatch_rolls_back_private_and_public_candidates(self):
        (self.workspace / 'src/content/post.md').write_text('changed after build')
        self.assertNotEqual(self.publish().returncode, 0)
        self.assert_old_site()
        self.assertFalse((self.private / 'content-new').exists())
        self.assertFalse((self.public / 'releases/content-new').exists())

    def test_public_copy_failure_does_not_switch_or_leave_candidates(self):
        self.stub('cp', "#!/bin/bash\nif [[ \"$*\" == *workspace/dist/.\\ * ]]; then exit 28; fi\nexec /usr/bin/cp \"$@\"\n")
        result = self.publish()
        self.assertEqual(result.returncode, 28, result.stderr)
        self.assert_old_site()
        self.assertFalse((self.public / 'releases/content-new').exists())
        self.assertFalse((self.private / 'content-new').exists())

    def test_invalid_nginx_config_does_not_replace_current(self):
        self.assertNotEqual(self.publish(fail='nginx').returncode, 0)
        self.assert_old_site()
        self.assertFalse((self.private / 'content-new').exists())
        self.assertFalse((self.public / 'releases/content-new').exists())
        self.assertFalse((self.root / 'recovery').exists())

    def test_invalid_candidate_redirects_restore_current_before_reloading_nginx(self):
        self.stub('nginx', "#!/bin/bash\n! grep -q '^published redirects$' \"$TEST_ROOT/nginx/redirects.conf\"\n")
        self.assertNotEqual(self.publish().returncode, 0)
        self.assert_old_site()
        self.assertFalse((self.private / 'content-new').exists())
        self.assertFalse((self.public / 'releases/content-new').exists())
        self.assertFalse((self.root / 'recovery').exists())

    def test_public_health_failure_restores_link_and_redirects(self):
        self.assertNotEqual(self.publish(fail='public-health').returncode, 0)
        self.assert_old_site()
        self.assertFalse((self.private / 'content-new').exists())

    def test_failed_link_rollback_preserves_still_live_release(self):
        self.stub('mv', '#!/bin/bash\nif [[ "$*" == *"current.next"* && "$(readlink "${@: -2:1}")" == *old-public ]]; then exit 1; fi\nexec /usr/bin/mv "$@"\n')
        result = self.publish(fail='public-health')
        self.assertEqual(result.returncode, 78, result.stderr)
        self.assertTrue((self.public / 'current/index.html').exists())
        self.assertTrue((self.private / 'content-new/post.md').exists())

    def test_first_publish_failure_removes_new_link_and_redirects(self):
        (self.public / 'current').unlink()
        (self.workspace / '.base-release').write_text('-\n')
        self.redirects.unlink()
        self.assertNotEqual(self.publish(fail='public-health').returncode, 0)
        self.assertFalse((self.public / 'current').is_symlink())
        self.assertFalse(self.redirects.exists())

    def test_retention_uses_age_not_system_release_prefix(self):
        for index in range(6):
            directory = self.public / f'releases/system-old-{index}'
            directory.mkdir()
            os.utime(directory, (index + 1, index + 1))
        recent = self.public / 'releases/20260920-content'
        recent.mkdir()
        os.utime(recent, (10000, 10000))
        result = self.publish()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(recent.exists())
        self.assertFalse((self.public / 'releases/system-old-0').exists())

    def test_incomplete_upgrade_rollback_keeps_maintenance_and_new_code(self):
        self.stub('mv', '#!/bin/bash\nif [[ "$*" == *"public/current.next"* && "$(readlink "${@: -2:1}")" == *old-public ]]; then exit 1; fi\nexec /usr/bin/mv "$@"\n')
        result = self.upgrade(fail='public-health')
        self.assertEqual(result.returncode, 78, result.stderr)
        self.assertTrue((self.public / 'current/index.html').exists())
        self.assertTrue((self.private / 'system-new/post.md').exists())
        self.assertEqual((self.code / 'current').resolve(), self.new)
        self.assertTrue((self.data / 'system-upgrade').exists())
        self.assertTrue((self.new / '.content-before-migration/post.md').exists())

    def test_existing_maintenance_requires_manual_recovery(self):
        (self.data / 'system-upgrade').touch()
        self.assertEqual(self.upgrade().returncode, 78)
        self.assertTrue((self.data / 'system-upgrade').exists())
        self.assert_old_site()

    def test_legacy_worker_is_drained_before_baseline_selection(self):
        self.stub('systemctl', '#!/bin/bash\nprintf "%s\n" "$*" >> "$TEST_ROOT/services.log"\nif [[ "$1" == show ]]; then if [[ ! -e "$TEST_ROOT/worker-drained" ]]; then touch "$TEST_ROOT/worker-drained"; echo active; else echo inactive; fi; fi\n')
        node = self.root / 'bin/node'
        selection = "elif sys.argv[-1].endswith('prepare-system-content.ts'):"
        node.write_text(node.read_text().replace(selection, selection + "\n    assert (root / 'worker-drained').exists()\n    assert 'stop aier-blog-publish.path' in (root / 'services.log').read_text()"))
        result = self.upgrade()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('start aier-blog-publish.path', (self.root / 'services.log').read_text())

    def test_duplicate_id_cannot_remove_current_release(self):
        self.assertEqual(self.publish().returncode, 0)
        self.assertNotEqual(self.publish().returncode, 0)
        self.assertTrue((self.public / 'current/index.html').exists())
        self.assertTrue((self.private / 'content-new/post.md').exists())

    def test_lock_excludes_publish_and_upgrade(self):
        with self.lock.open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertEqual(self.publish().returncode, 75)
            self.assertEqual(self.upgrade().returncode, 75)
        self.assert_old_site()

    def test_remote_staging_hands_its_existing_lock_to_installer(self):
        result = self.run_script('install-code.sh', ['new', self.root / 'archive'], prefix=[
            'bash', '-c', 'exec 9>"$1"; flock -n 9; shift; "$@"; status=$?; exit "$status"', 'staging', str(self.lock),
        ])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.code / 'current').resolve(), self.new)

    def test_subshell_failure_does_not_unlock_before_parent_rollback(self):
        self.stub('systemctl', '#!/bin/bash\nif [[ "$1" == show ]]; then exit 1; fi\nif [[ "$1" == stop ]]; then flock -n "$TEST_ROOT/deployment.lock" true && touch "$TEST_ROOT/rollback-without-lock"; fi\nexit 0\n')
        result = self.upgrade()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / 'rollback-without-lock').exists(), result.stderr)
        self.assert_old_site()
        self.assertFalse((self.data / 'system-upgrade').exists())

    def test_upgrade_updates_both_apps_without_publishing_edits(self):
        result = self.upgrade()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.code / 'current').resolve(), self.new)
        self.assertEqual((self.public / 'current/index.html').read_text(), 'published')
        self.assertEqual(self.redirects.read_text(), 'published')
        self.assertEqual((self.data / 'content/post.md').read_text(), 'pending edit migrated')
        self.assertEqual((self.private / 'system-new/post.md').read_text(), 'published')
        self.assertFalse((self.data / 'system-upgrade').exists())
        self.assertNotEqual((self.helpers / 'aier-blog-publish-release').read_text(), 'old publish-release')

    @unittest.skipUnless(os.geteuid() == 0 and shutil.which('runuser'), 'requires root and runuser in an isolated Linux environment')
    def test_unprivileged_account_can_read_sealed_renderer_and_summary_but_not_write_or_read_private_snapshot(self):
        self.root.chmod(0o755)
        self.env['TEST_RUNUSER'] = shutil.which('runuser')
        self.env['TEST_ACTOR_GROUP'] = subprocess.check_output(['id', '-gn', 'nobody'], text=True).strip()
        (self.root / 'bin/chown').unlink()
        subprocess.run(['chown', '-R', f"nobody:{self.env['TEST_ACTOR_GROUP']}", self.data / 'content'], check=True)
        self.stub('sudo', '''#!/bin/bash
if [[ "$1" == -u ]]; then shift 3; exec "$TEST_RUNUSER" -u nobody -- "$@"; fi
exec "$@"
''')
        self.stub('install', '''#!/bin/bash
args=()
while [[ $# -gt 0 ]]; do
  case "$1:$2" in
    -o:aier-blog) args+=(-o nobody); shift 2 ;;
    -g:aier-blog) args+=(-g "$TEST_ACTOR_GROUP"); shift 2 ;;
    *) args+=("$1"); shift ;;
  esac
done
exec /usr/bin/install "${args[@]}"
''')
        archive = self.root / 'archive.tar.gz'
        archive.write_text('test')
        result = self.run_script('install-code.sh', ['new', archive],
            prefix=['bash', '-c', 'umask 077; exec "$@"', 'strict-umask'])
        self.assertEqual(result.returncode, 0, result.stderr)
        artifact = self.code / 'current/renderer/dist/artifact.json'
        summary = self.data / 'publish-summaries/system-new.json'
        public = self.public / 'current'
        private = self.private / 'system-new/post.md'
        result = subprocess.run(['runuser', '-u', 'nobody', '--', 'bash', '-c',
            'set -e; [[ "$(cat "$1")" == sealed ]]; [[ ! -w "$1" && ! -w "$(dirname "$1")" ]]; '
            'cat "$2"; [[ ! -w "$2" && ! -w "$(dirname "$2")" ]]; '
            '[[ "$(cat "$4/.content-hash")" == "$5" && "$(cat "$4/.code-release")" == new ]]; ! cat "$3"',
            'verify-release-access', artifact, summary, private, public, self.hash], capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Permission denied', result.stderr)
        self.assertEqual(json.loads(result.stdout)['contentHash'], self.hash)

    def test_upgrade_build_failure_restores_old_system(self):
        result = self.upgrade(fail='run renderer:build')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.code / 'current').resolve(), self.old)
        self.assert_old_site()
        self.assertEqual((self.data / 'content/post.md').read_text(), 'pending edit')
        self.assertFalse((self.data / 'system-upgrade').exists())

    def test_admin_health_failure_restores_migration_and_helpers(self):
        self.assert_failed_upgrade('admin-health')

    def test_public_health_failure_restores_both_apps_and_migration(self):
        self.assert_failed_upgrade('public-health')

    def assert_failed_upgrade(self, fail):
        result = self.upgrade(fail=fail)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.code / 'current').resolve(), self.old, result.stderr)
        self.assert_old_site()
        self.assertEqual((self.data / 'content/post.md').read_text(), 'pending edit')
        self.assertEqual((self.helpers / 'aier-blog-publish-release').read_text(), 'old publish-release')
        self.assertFalse((self.data / 'system-upgrade').exists())


if __name__ == '__main__':
    unittest.main(verbosity=2)
