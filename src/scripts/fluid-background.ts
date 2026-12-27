import { fluidCanvasSize, resolveMotionProfile, resolvePageKind, type MotionProfile } from '../lib/motion';
import type { FluidUpdate } from './fluid-renderer';

function parseAccent() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim();
  const channels = raw.split(/[ ,]+/).map(Number);
  if (channels.length < 3 || channels.some((channel) => !Number.isFinite(channel))) {
    return [0.77, 0.2, 0.38] as const;
  }
  return channels.slice(0, 3).map((channel) => Math.min(255, Math.max(0, channel)) / 255) as [
    number,
    number,
    number,
  ];
}

function prefersDark(colorScheme: MediaQueryList) {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' || (theme !== 'light' && colorScheme.matches);
}

export function startFluidBackground(canvas: HTMLCanvasElement): () => void {
  const shell = canvas.closest<HTMLElement>('[data-motion-shell]');
  const mobileQuery = matchMedia('(max-width: 720px)');
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const colorSchemeQuery = matchMedia('(prefers-color-scheme: dark)');
  const abort = new AbortController();
  const { signal } = abort;

  const connection = (navigator as Navigator & { connection?: Partial<EventTarget> & { saveData?: boolean } }).connection;
  let profile: MotionProfile;
  let dispatch: ((update: FluidUpdate) => void) | undefined;
  let worker: Worker | undefined;
  let cancelInit: (() => void) | undefined;
  let unavailable = false;
  let ready = false;

  const fallback = (enabled: boolean) => {
    ready = !enabled;
    if (enabled) canvas.setAttribute('data-fluid-fallback', 'true');
    else canvas.removeAttribute('data-fluid-fallback');
  };

  const configure = () => {
    if (!dispatch || !profile.fps || document.visibilityState === 'hidden') return;
    const dpr = Math.min(profile.dpr, window.devicePixelRatio || 1);
    dispatch({
      type: 'configure',
      ...fluidCanvasSize(canvas.clientWidth, canvas.clientHeight, dpr, mobileQuery.matches),
      fps: profile.fps,
      intensity: profile.intensity,
      accent: parseAccent(),
      dark: prefersDark(colorSchemeQuery),
    });
  };

  const fail = () => {
    worker?.terminate();
    worker = undefined;
    dispatch = undefined;
    unavailable = true;
    fallback(true);
  };

  const initialize = async () => {
    // Creating a GPU context can block input even from an idle callback. Transfer
    // the persistent canvas once, keeping both setup and drawing off the UI thread.
    if (typeof Worker !== 'undefined' && typeof canvas.transferControlToOffscreen === 'function') {
      let transferred = false;
      try {
        worker = new Worker(new URL('./fluid-worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<boolean>) => fallback(data);
        worker.onerror = fail;
        const target = canvas.transferControlToOffscreen();
        transferred = true;
        worker.postMessage(target, [target]);
        dispatch = (update) => worker?.postMessage(update);
      } catch {
        worker?.terminate();
        worker = undefined;
        if (transferred) return fail();
      }
    }
    if (!dispatch) {
      const { createFluidRenderer } = await import('./fluid-renderer');
      if (signal.aborted) return;
      dispatch = createFluidRenderer(canvas, fallback);
    }
    configure();
  };

  const start = () => {
    if (unavailable || signal.aborted || !profile.enabled || document.visibilityState === 'hidden') return;
    if (dispatch) return configure();
    if (cancelInit) return;
    const run = () => {
      void initialize().catch(fail).finally(() => { cancelInit = undefined; });
    };
    if (typeof window.requestIdleCallback === 'function') {
      const task = window.requestIdleCallback(run, { timeout: 1200 });
      cancelInit = () => window.cancelIdleCallback(task);
    } else {
      const task = window.setTimeout(run, 120);
      cancelInit = () => window.clearTimeout(task);
    }
  };

  const stop = (type: 'pause' | 'disable' | 'dispose') => {
    cancelInit?.();
    cancelInit = undefined;
    dispatch?.({ type });
  };

  const resync = () => {
    const pageKind = resolvePageKind(location.pathname);
    profile = resolveMotionProfile({
      mobile: mobileQuery.matches,
      reduced: reducedQuery.matches || Boolean(connection?.saveData),
      pageKind,
    });
    document.body.setAttribute('data-page-kind', pageKind);
    if (shell) {
      shell.setAttribute('data-page-kind', pageKind);
      shell.dataset.motionEnabled = String(profile.enabled);
      shell.dataset.motionFps = String(profile.fps);
      shell.dataset.motionDpr = String(profile.dpr);
      shell.dataset.motionIntensity = String(profile.intensity);
    }
    canvas.dataset.motionProfile = `${profile.fps}/${profile.dpr}/${profile.intensity}`;
    if (profile.enabled) start();
    else stop('disable');
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dispatch || !ready || !profile.enabled) return;
    dispatch({
      type: 'pointer',
      x: (event.clientX / Math.max(1, innerWidth) - 0.5) * 2,
      y: (0.5 - event.clientY / Math.max(1, innerHeight)) * 2,
    });
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') stop('pause');
    else start();
  };

  const resizeObserver = new ResizeObserver(configure);
  resizeObserver.observe(canvas);
  window.addEventListener('pointermove', onPointerMove, { passive: true, signal });
  document.addEventListener('visibilitychange', onVisibilityChange, { signal });
  document.addEventListener('astro:page-load', resync, { signal });
  window.addEventListener('aier:preference-change', configure, { signal });
  document.addEventListener('aier:preference-change', configure, { signal });
  mobileQuery.addEventListener('change', resync, { signal });
  reducedQuery.addEventListener('change', resync, { signal });
  colorSchemeQuery.addEventListener('change', configure, { signal });
  connection?.addEventListener?.('change', resync, { signal });

  resync();
  return () => {
    stop('dispose');
    worker?.terminate();
    abort.abort();
    resizeObserver.disconnect();
  };
}
