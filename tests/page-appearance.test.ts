// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const root = document.documentElement;
const media = document.createElement('div');
media.className = 'page-background-media';
const pending = new Map<HTMLImageElement, { resolve: () => void; reject: () => void }>();

function selectBackground(name: string) {
  root.dataset.background = name;
  window.dispatchEvent(new Event('aier:preference-change'));
}

function currentImage() {
  const image = media.querySelector('img');
  expect(image).not.toBeNull();
  return image!;
}

beforeAll(async () => {
  root.dataset.background = 'warm-rice';
  document.body.append(media);
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: vi.fn(function (this: HTMLImageElement) {
      return new Promise<void>((resolve, reject) => pending.set(this, { resolve, reject }));
    }),
  });
  await import('../src/scripts/page-appearance');
});

beforeEach(() => {
  selectBackground('warm-rice');
  pending.clear();
});

describe('public background image reveal', () => {
  it('uses the decoded image as the visible layer and does not reload it on unrelated preference changes', async () => {
    selectBackground('background-2');
    const image = currentImage();
    expect(image.getAttribute('src')).toBe('/site-background-2.webp');
    expect(media.hasAttribute('data-ready')).toBe(false);

    pending.get(image)!.resolve();
    await Promise.resolve();
    expect(media.hasAttribute('data-ready')).toBe(true);

    selectBackground('background-2');
    expect(currentImage()).toBe(image);
    expect(media.hasAttribute('data-ready')).toBe(true);
    expect(pending.size).toBe(1);
  });

  it('ignores a stale decode and keeps the fallback on a failed image or solid selection', async () => {
    selectBackground('default');
    const first = currentImage();
    selectBackground('background-3');
    const second = currentImage();

    pending.get(first)!.resolve();
    await Promise.resolve();
    expect(media.hasAttribute('data-ready')).toBe(false);
    expect(currentImage()).toBe(second);

    pending.get(second)!.reject();
    await Promise.resolve();
    expect(media.hasAttribute('data-ready')).toBe(false);

    selectBackground('default');
    const third = currentImage();
    selectBackground('sage');
    pending.get(third)!.resolve();
    await Promise.resolve();
    expect(media.querySelector('img')).toBeNull();
    expect(media.hasAttribute('data-ready')).toBe(false);
  });
});

describe('public appearance during Astro navigation', () => {
  it('sets the current appearance on the incoming root before Astro swaps it in', () => {
    Object.assign(root.dataset, { theme: 'dark', themeChoice: 'system', accent: 'teal', background: 'background-2' });
    const newDocument = new DOMParser().parseFromString(
      '<html lang="zh-CN" data-theme="light" data-accent="rose" data-background="default"></html>',
      'text/html',
    );
    document.dispatchEvent(Object.assign(new Event('astro:before-swap'), { newDocument }));

    expect({ ...newDocument.documentElement.dataset }).toEqual({
      theme: 'dark',
      themeChoice: 'system',
      accent: 'teal',
      background: 'background-2',
    });
    expect(newDocument.documentElement.lang).toBe('zh-CN');
  });
});
