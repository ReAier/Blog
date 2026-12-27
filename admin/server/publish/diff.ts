import type { PublishManifest } from './manifest';

export function planRender(previous: PublishManifest | undefined, next: PublishManifest) {
  const renderPaths: string[] = [];
  const reusePaths: string[] = [];
  const removePaths = Object.keys(previous?.outputs ?? {}).filter((path) => !Object.hasOwn(next.outputs, path));
  const compatible = previous && previous.version === next.version && previous.codeRelease === next.codeRelease
    && previous.rendererDigest === next.rendererDigest && previous.renderContextHash === next.renderContextHash;
  for (const [path, output] of Object.entries(next.outputs)) {
    if (compatible && Object.hasOwn(previous.outputs, path) && previous.outputs[path]?.dependencyDigest === output.dependencyDigest) reusePaths.push(path);
    else renderPaths.push(path);
  }
  return { mode: compatible ? 'delta' as const : 'all' as const, renderPaths, reusePaths, removePaths };
}
