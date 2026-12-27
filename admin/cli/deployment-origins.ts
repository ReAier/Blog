import { readFile, writeFile } from 'node:fs/promises';
import { deploymentOrigins } from '../server/config';

const origins = deploymentOrigins(await readFile('/etc/aier-blog/admin.env', 'utf8'));
for (const [name, origin] of Object.entries(origins)) {
  await writeFile(`.${name}-origin`, origin + '\n', { flag: 'wx', mode: 0o644 });
}
