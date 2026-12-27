import { createFluidRenderer, type FluidUpdate } from './fluid-renderer';

let render: ReturnType<typeof createFluidRenderer> | undefined;

globalThis.onmessage = ({ data }: MessageEvent<OffscreenCanvas | FluidUpdate>) => {
  if (data instanceof OffscreenCanvas) {
    render = createFluidRenderer(data, (fallback) => globalThis.postMessage(fallback));
  } else {
    render?.(data);
  }
};
