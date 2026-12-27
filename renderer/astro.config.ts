import node from '@astrojs/node';
import { defineConfig, passthroughImageService } from 'astro/config';
import { fileURLToPath } from 'node:url';
import { SITE } from '../src/config';
import { katexFontDisplayIntegration } from '../src/integrations/katex-font-display';

export default defineConfig({
  root: fileURLToPath(new URL('../', import.meta.url)),
  site: SITE.url,
  srcDir: './renderer/src',
  outDir: './renderer/dist',
  cacheDir: './.astro/renderer',
  output: 'server',
  integrations: [katexFontDisplayIntegration()],
  adapter: node({ mode: 'middleware' }),
  session: false,
  image: { service: passthroughImageService() },
});
