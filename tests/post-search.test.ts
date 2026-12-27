// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializePostSearch } from '../src/scripts/post-search';
import { readPreference, writePreference } from '../src/lib/preferences';

function renderSearch() {
  document.body.innerHTML = `
    <search data-post-search><input type="search"><output aria-live="polite"></output></search>
    <p data-no-results hidden>没有匹配的文章</p>
    <ol class="post-list">
      <li><h2>状态压缩</h2><span>旅行商</span><span>ＤＰ</span></li>
      <li><h2>Markdown</h2><span>写作</span></li>
    </ol>`;
  initializePostSearch();
  const input = document.querySelector('input')!;
  const filter = (value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  return {
    input, filter, count: document.querySelector('output')!,
    list: document.querySelector('ol')!, empty: document.querySelector<HTMLElement>('[data-no-results]')!,
  };
}

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('public post search', () => {
  it('finds terms in different fields, normalizes full-width text and clears empty results', () => {
    const { filter, count, empty, list } = renderSearch();
    expect(count.value).toBe('2 篇');
    filter('  旅行商   dp  ');
    expect(count.value).toBe('1 篇');
    expect(list.querySelector('li:not([hidden]) h2')?.textContent).toBe('状态压缩');
    filter('旅行商 写作');
    expect(list.hidden).toBe(true);
    expect(empty.hidden).toBe(false);
    expect(count.value).toBe('0 篇');
    filter('  ');
    expect(list.hidden).toBe(false);
    expect(empty.hidden).toBe(true);
    expect(list.querySelectorAll('li[hidden]')).toHaveLength(0);
  });

  it('initializes once per page, including an Astro swap to the search shortcut', () => {
    const first = renderSearch();
    const add = vi.spyOn(first.input, 'addEventListener');
    initializePostSearch();
    expect(add).not.toHaveBeenCalled();
    history.replaceState(null, '', '/posts/#post-search');
    const next = renderSearch();
    expect(document.activeElement).toBe(next.input);
    next.filter('MARKDOWN');
    expect(next.count.value).toBe('1 篇');
    expect(first.count.value).toBe('2 篇');
  });

  it('keeps appearance controls usable when local storage is disabled', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('Unavailable'); });
    expect(readPreference('aier-theme')).toBeNull();
    expect(() => writePreference('aier-theme', 'dark')).not.toThrow();
  });
});
