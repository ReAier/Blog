import type { AstroIntegration } from 'astro';

export function katexFontDisplayIntegration(): AstroIntegration {
  return {
    name: 'aier-katex-font-display',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [{
              name: 'aier:katex-font-display',
              enforce: 'pre',
              transform(css, id) {
                if (!/[/\\]katex[/\\]dist[/\\]katex\.min\.css$/.test(id)) return;
                // Leave the stylesheet in place so Vite still resolves its relative font URLs.
                return css.replace(/\bfont-display:\s*block\b/g, 'font-display:swap');
              },
            }],
          },
        });
      },
    },
  };
}
