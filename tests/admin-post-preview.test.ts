// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePostPreview } from '../admin/client/src/hooks/usePostPreview';

const light = { theme: 'light', accent: 'rose', background: 'default' };
const dark = { ...light, theme: 'dark' };
const article = { html: '<html lang="zh-CN"><body>示例</body></html>' };

afterEach(() => vi.useRealTimers());

describe('article preview rendering', () => {
  it('loads only when visible and reuses the response on appearance changes', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(article);
    const { result, rerender } = renderHook(
      ({ visible, theme }) => usePostPreview(load, visible, 250, theme),
      { initialProps: { visible: false, theme: light } },
    );
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(load).not.toHaveBeenCalled();
    rerender({ visible: true, theme: light });
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(result.current.ready).toBe(true);
    expect(result.current.html).toContain('data-theme="light"');
    rerender({ visible: true, theme: dark });
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(result.current.html).toContain('data-theme="dark"');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('cancels stale work and keeps a failed preview available for deliberate retry', async () => {
    vi.useFakeTimers();
    let finish: (result: typeof article) => void;
    const old = vi.fn().mockImplementation(() => new Promise<typeof article>((resolve) => { finish = resolve; }));
    const next = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(article);
    const { result, rerender } = renderHook(
      (load) => usePostPreview(load, true, 250, dark),
      { initialProps: old },
    );
    await act(async () => vi.advanceTimersByTimeAsync(250));
    rerender(next);
    expect(old.mock.calls[0]?.[0].aborted).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(result.current.failed).toBe(true);
    await act(async () => finish({ html: '旧内容' }));
    expect(result.current.html).not.toContain('旧内容');
    expect(next).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(result.current.failed).toBe(false);
    expect(result.current.ready).toBe(true);
    expect(result.current.html).toContain('示例');
    expect(next).toHaveBeenCalledTimes(2);
  });
});
