// @vitest-environment jsdom

import React, { useState } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutosave } from '../admin/client/src/hooks/useAutosave';

afterEach(() => vi.useRealTimers());

function Harness({ save }: { save: () => Promise<string> }) {
  const [value, setValue] = useState('initial');
  const persist = async () => {
    const normalized = await save();
    setValue('normalized');
    return normalized;
  };
  const { state } = useAutosave(persist, [value], 800, true, () => value);
  return <button type="button" onClick={() => { setValue('changed'); }} data-state={state}>change</button>;
}


function ManualSaveHarness({ save }: { save: () => Promise<string> }) {
  const [value, setValue] = useState('initial');
  const { saveNow } = useAutosave(save, [value], 800, true, () => value);
  return (
    <div>
      <button type="button" onClick={() => setValue('changed')}>change for manual</button>
      <button type="button" onClick={() => void saveNow()}>manual save</button>
    </div>
  );
}
describe('useAutosave', () => {
  it('only fingerprints content changes and clears the pending save when an edit is undone', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue('changed');
    const fingerprint = vi.fn((value: string) => value);
    const { result, rerender } = renderHook(
      (value: string) => useAutosave(save, [value], 800, true, () => fingerprint(value)),
      { initialProps: 'initial' },
    );
    rerender('initial');
    rerender('changed');
    expect(result.current.state).toBe('dirty');
    rerender('changed');
    expect(fingerprint).toHaveBeenCalledTimes(2);
    rerender('initial');
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(save).not.toHaveBeenCalled();
    expect(result.current.state).toBe('idle');
  });

  it('persists an undo made while the previous edit is still being saved', async () => {
    vi.useFakeTimers();
    let finish: (value: string) => void;
    const save = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce('initial');
    const { result, rerender } = renderHook(
      (value: string) => useAutosave(() => save(value), [value], 800, true, () => value),
      { initialProps: 'initial' },
    );
    rerender('changed');
    await act(async () => vi.advanceTimersByTimeAsync(800));
    expect(result.current.state).toBe('saving');
    rerender('initial');
    await act(async () => finish('changed'));
    expect(result.current.state).toBe('dirty');
    await act(async () => vi.advanceTimersByTimeAsync(800));
    expect(save.mock.calls).toEqual([['changed'], ['initial']]);
    expect(result.current.state).toBe('saved');
  });

  it('does not let an earlier request overwrite the baseline of another document', async () => {
    vi.useFakeTimers();
    let finish: (value: string) => void;
    const save = vi.fn().mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
    const { result, rerender } = renderHook(
      ({ value, key }) => useAutosave(save, [value], 800, true, () => value, key),
      { initialProps: { value: 'initial', key: 'a' } },
    );
    rerender({ value: 'changed', key: 'a' });
    await act(async () => vi.advanceTimersByTimeAsync(800));
    rerender({ value: 'new post', key: 'b' });
    await act(async () => finish('changed'));
    expect(result.current.state).toBe('idle');
    rerender({ value: 'edit new post', key: 'b' });
    rerender({ value: 'new post', key: 'b' });
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('debounces user changes and does not save again when the server normalizes the draft', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue('normalized');
    render(<Harness save={save} />);

    await act(async () => {
      screen.getByRole('button', { name: 'change' }).click();
      await vi.advanceTimersByTimeAsync(799);
    });
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('forces a queued manual save even when an automatic save already persisted the same fingerprint', async () => {
    vi.useFakeTimers();
    let finishAutomatic: ((value: string) => void) | undefined;
    const save = vi.fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => { finishAutomatic = resolve; }))
      .mockResolvedValueOnce('changed');
    render(<ManualSaveHarness save={save} />);

    await act(async () => {
      screen.getByRole('button', { name: 'change for manual' }).click();
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => {
      screen.getByRole('button', { name: 'manual save' }).click();
      finishAutomatic?.('changed');
      await Promise.resolve();
    });

    expect(save).toHaveBeenCalledTimes(2);
  });
});
