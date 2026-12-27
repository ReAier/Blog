import { sealArtifact } from '../admin/server/publish/artifact';
import { copyMermaidAssets } from '../src/lib/mermaid-assets';
import { resolve } from 'node:path';

await copyMermaidAssets(resolve('renderer/dist/client'));
await sealArtifact(process.cwd());
