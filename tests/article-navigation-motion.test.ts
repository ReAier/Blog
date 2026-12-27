// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const root = document.documentElement;

function navigationEvent(name: string, from: string, to: string, details = {}) {
  return Object.assign(new Event(name), {
    from: new URL(from, document.baseURI),
    to: new URL(to, document.baseURI),
    ...details,
  });
}

beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  await import('../src/scripts/motion-controller');
});

beforeEach(() => {
  vi.useFakeTimers();
  document.dispatchEvent(new Event('astro:page-load'));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('article navigation motion', () => {
  it.each([
    ['/', '/posts/markdown-guide/'],
    ['/posts/', '/posts/markdown-guide/?source=list#examples'],
    ['/posts/markdown-guide/', '/posts/'],
    ['/posts/markdown-guide/', '/posts/welcome/'],
  ])('swaps %s → %s without the veil or a whole-page animation', (from, to) => {
    document.dispatchEvent(navigationEvent('astro:before-preparation', from, to));
    expect(root.dataset.transitioning).toBe('false');

    const skipTransition = vi.fn();
    const swap = navigationEvent('astro:before-swap', from, to, { viewTransition: { skipTransition } });
    document.dispatchEvent(swap);
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(swap.defaultPrevented).toBe(false);
  });

  it('clears the veil and skips the animation if a redirect resolves to an article', () => {
    document.dispatchEvent(navigationEvent('astro:before-preparation', '/posts/', '/legacy-article/'));
    expect(root.dataset.transitioning).toBe('true');

    const skipTransition = vi.fn();
    document.dispatchEvent(navigationEvent('astro:before-swap', '/posts/', '/posts/markdown-guide/', {
      viewTransition: { skipTransition },
    }));
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(root.dataset.transitioning).toBe('false');
  });

  it('keeps the existing transition when neither route is an article', () => {
    document.dispatchEvent(navigationEvent('astro:before-preparation', '/', '/posts/'));
    expect(root.dataset.transitioning).toBe('true');

    const skipTransition = vi.fn();
    document.dispatchEvent(navigationEvent('astro:before-swap', '/', '/posts/', { viewTransition: { skipTransition } }));
    expect(skipTransition).not.toHaveBeenCalled();
  });
});
