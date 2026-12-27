import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('page background layer', () => {
  it('uses the same fixed layer on desktop and mobile without fixed body backgrounds', async () => {
    const css = await read('src/styles/global.css');
    expect(css).toMatch(/\.page-background\s*\{[^}]*position:\s*fixed;[^}]*height:\s*100lvh;/s);
    expect(css).toMatch(/\.page-background\s*\{[^}]*transform:\s*translate3d\(0,\s*0,\s*0\);[^}]*backface-visibility:\s*hidden;[^}]*will-change:\s*transform;[^}]*contain:\s*paint;/s);
    expect(css).not.toMatch(/body\s*\{[^}]*background-attachment:\s*fixed;/s);
  });

  it('fades in only the ready media layer and disables the fade for reduced motion', async () => {
    const css = await read('src/styles/global.css');
    expect(css).toMatch(/\.page-background-media\s*\{[^}]*opacity:\s*0;/s);
    expect(css).toMatch(/\.page-background-media\[data-ready\]\s*\{[^}]*opacity:\s*1;[^}]*transition:\s*opacity\s/s);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.page-background-media\[data-ready\]\s*\{[^}]*transition:\s*none;/s);
  });
});
