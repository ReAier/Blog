// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accents,
  backgrounds,
  initializeAppearance,
  saveAppearance,
} from '../admin/client/src/lib/preferences';
import { ACCENTS, BACKGROUND_PRESETS } from '../src/lib/preferences';

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-theme-choice');
  document.documentElement.removeAttribute('data-accent');
  document.documentElement.removeAttribute('data-background');
  document.querySelector('meta[name="theme-color"]')?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('shared admin appearance configuration', () => {
  it('uses the exact public accent and background definitions', () => {
    expect(accents).toBe(ACCENTS);
    expect(backgrounds).toBe(BACKGROUND_PRESETS);
  });

  it('updates a system theme choice when the operating-system preference changes', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    let listener: ((event: MediaQueryListEvent) => void) | undefined;
    const media = {
      matches: false,
      addEventListener: vi.fn((_name: string, callback: (event: MediaQueryListEvent) => void) => {
        listener = callback;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', vi.fn(() => media));

    const dispose = initializeAppearance();
    expect(document.documentElement.dataset.theme).toBe('light');

    media.matches = true;
    listener?.({ matches: true } as MediaQueryListEvent);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(meta.content).toBe('#0d0f11');

    saveAppearance('light', 'rose', 'default');
    listener?.({ matches: true } as MediaQueryListEvent);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(meta.content).toBe('#f4f1eb');
    dispose();
  });

  it('keeps in-memory choices across system changes when storage is blocked', () => {
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('matchMedia', () => media);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled'); });
    const dispose = initializeAppearance();
    saveAppearance('system', 'amber', 'sage');
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    expect(document.documentElement.dataset).toMatchObject({
      theme: 'dark', themeChoice: 'system', accent: 'amber', background: 'sage',
    });
    saveAppearance('dark', 'teal', 'default');
    media.matches = false;
    media.dispatchEvent(new Event('change'));
    expect(document.documentElement.dataset.theme).toBe('dark');
    dispose();
  });
});
