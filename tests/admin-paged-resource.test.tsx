// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePagedResource } from '../admin/client/src/hooks/usePagedResource';
import type { PageResult } from '../admin/client/src/types';

interface Options { status: string; query: string; page: number }

function resultPage(page: number, total = 51): PageResult<string> {
  return { items: [`entry-${page}`], page, pageSize: 50, total };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('admin paged lists and resource pickers', () => {
  it('debounces searches, returns to the first page and aborts stale work', async () => {
    vi.useFakeTimers();
    const load = vi.fn(async ({ page }: Options, _signal: AbortSignal) => resultPage(page));
    const { result, unmount } = renderHook(() => usePagedResource({ status: 'all' }, load));
    await act(async () => {});
    expect(result.current.pagination.pages).toBe(2);
    await act(async () => result.current.pagination.setPage(2));
    expect(result.current.data?.items).toEqual(['entry-2']);
    const pageTwo = load.mock.calls[1]![1];
    act(() => result.current.setQuery('s'));
    act(() => result.current.setQuery('  search  '));
    await act(async () => vi.advanceTimersByTimeAsync(180));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(load).toHaveBeenCalledTimes(3);
    expect(pageTwo.aborted).toBe(true);
    expect(load.mock.calls[2]![0]).toEqual({ status: 'all', page: 1, query: 'search' });
    await act(async () => result.current.setFilters({ status: 'draft' }));
    expect(load.mock.calls.at(-1)![0]).toEqual({ status: 'draft', page: 1, query: 'search' });
    unmount();
    expect(load.mock.calls.at(-1)![1].aborted).toBe(true);
  });

  it('ignores late arrivals and goes back a page after deleting the last item', async () => {
    const stale = Promise.withResolvers<PageResult<string>>();
    let total = 51;
    const load = vi.fn(async ({ status, page }: Options) => (
      status === 'old' ? stale.promise : resultPage(page, total)
    ));
    const { result } = renderHook(() => usePagedResource({ status: 'old' }, load));
    await act(async () => result.current.setFilters({ status: 'new' }));
    await act(async () => result.current.pagination.setPage(2));
    await act(async () => stale.resolve(resultPage(1, 99)));
    expect(result.current.data).toEqual(resultPage(2));
    total = 50;
    await act(async () => result.current.reload());
    expect(result.current.pagination).toMatchObject({ page: 1, pages: 1, total: 50 });
    expect(result.current.data).toEqual(resultPage(1, 50));
  });
});
