import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { SITE } from '../../src/config';
import { ADMIN_COPY } from './src/copy';
import { adminDevPort } from '../server/config';
import { copyMermaidAssets, serveMermaidAssets } from '../../src/lib/mermaid-assets';

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: '/',
  define: { __BLOG_SITE_ORIGIN__: JSON.stringify(SITE.url) },
  plugins: [{
    name: 'admin-page-copy',
    transformIndexHtml(html) {
      return html.replace('__ADMIN_TITLE__', () => escapeHtml(ADMIN_COPY.startTitle))
        .replace('__ADMIN_DESCRIPTION__', () => escapeHtml(ADMIN_COPY.description));
    },
  }, {
    name: 'aier-mermaid-assets',
    async configureServer(server) { await serveMermaidAssets(server.middlewares); },
    async writeBundle() { await copyMermaidAssets(fileURLToPath(new URL('./dist', import.meta.url))); },
  }],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      onwarn(warning, warn) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE'
          && /node_modules[\\/]react-router/.test(warning.id ?? '')
        ) return;
        warn(warning);
      },
      output: {
        manualChunks: {
          editor: ['@codemirror/view', '@codemirror/commands', '@codemirror/lang-markdown'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
  server: {
    port: adminDevPort,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:4310',
      '/media': 'http://127.0.0.1:4310',
      '/preview-assets': 'http://127.0.0.1:4310',
    },
  },
});
