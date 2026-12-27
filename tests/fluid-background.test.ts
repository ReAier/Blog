// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startFluidBackground } from '../src/scripts/fluid-background';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
  document.body.replaceChildren();
});

function start(reduced = false) {
  vi.useFakeTimers();
  const preferences = Object.assign(new EventTarget(), { matches: reduced });
  vi.stubGlobal('matchMedia', (query: string) => (
    query.includes('reduced-motion') ? preferences : Object.assign(new EventTarget(), { matches: false })
  ));
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('requestIdleCallback', undefined);
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: undefined as ((message: { data: boolean }) => void) | undefined,
    onerror: undefined as (() => void) | undefined,
  };
  vi.stubGlobal('Worker', class {
    constructor() { return worker; }
  });
  document.body.innerHTML = '<div data-motion-shell><canvas data-fluid-canvas></canvas></div>';
  document.documentElement.dataset.theme = 'dark';
  const canvas = document.querySelector('canvas')!;
  Object.defineProperties(canvas, {
    clientWidth: { value: 1440 },
    clientHeight: { value: 960 },
  });
  const target = {} as OffscreenCanvas;
  canvas.transferControlToOffscreen = vi.fn(() => target);
  dispose = startFluidBackground(canvas);
  return { worker, preferences, target, canvas };
}

describe('persistent background worker', () => {
  it('transfers a single canvas, updates the palette and releases the worker', async () => {
    const { canvas, worker, target } = start();
    await vi.advanceTimersByTimeAsync(150);
    expect(worker.postMessage).toHaveBeenNthCalledWith(1, target, [target]);
    expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'configure', dark: true, width: 793, height: 529,
    }));
    worker.onmessage?.({ data: false });
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 14, clientY: 25 }));
    expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'pointer' }));
    document.documentElement.dataset.theme = 'light';
    window.dispatchEvent(new Event('aier:preference-change'));
    document.dispatchEvent(new Event('astro:page-load'));
    expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'configure', dark: false }));
    expect(canvas.transferControlToOffscreen).toHaveBeenCalledTimes(1);
    dispose?.();
    dispose = undefined;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'dispose' });
    window.dispatchEvent(new Event('aier:preference-change'));
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'dispose' });
  });

  it('skips initialization for reduced motion and retains a CSS fallback when the worker fails', async () => {
    const { canvas, worker, preferences } = start(true);
    await vi.advanceTimersByTimeAsync(150);
    expect(canvas.transferControlToOffscreen).not.toHaveBeenCalled();
    preferences.matches = false;
    preferences.dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(150);
    expect(canvas.transferControlToOffscreen).toHaveBeenCalledOnce();
    worker.onerror?.();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(canvas.dataset.fluidFallback).toBe('true');
    document.dispatchEvent(new Event('astro:page-load'));
    await vi.advanceTimersByTimeAsync(150);
    expect(canvas.transferControlToOffscreen).toHaveBeenCalledOnce();
  });
});
