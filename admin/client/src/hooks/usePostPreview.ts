import { useEffect, useState } from 'react';
import { renderMermaidPreview } from '../../../../src/lib/mermaid-renderer';
import { applyPreviewTheme, type PreviewTheme } from '../lib/preview';

type LoadPreview = (signal: AbortSignal) => Promise<{ html: string }>;
type Source = { load: LoadPreview; html?: string };

/** The memoized loader changes only when the Markdown or saved revision changes. */
export function usePostPreview(load: LoadPreview, visible: boolean, delay: number, theme: PreviewTheme) {
  const [source, setSource] = useState<Source>();
  const [rendered, setRendered] = useState<{ source: Source; theme: PreviewTheme; html: string }>();
  const current = source?.load === load ? source : undefined;

  useEffect(() => {
    if (!visible || current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const { html } = await load(signal);
        if (!signal.aborted) setSource({ load, html });
      } catch {
        if (!signal.aborted) setSource({ load });
      }
    }, delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [current, delay, load, visible]);

  const ready = Boolean(rendered && rendered.source === current && rendered.theme === theme);
  useEffect(() => {
    if (!visible || !current?.html || ready) return;
    let active = true;
    const html = applyPreviewTheme(current.html, theme);
    void renderMermaidPreview(html, theme.theme, () => active)
      .catch(() => html)
      .then((result) => {
        if (active) setRendered({ source: current, theme, html: result });
      });
    return () => { active = false; };
  }, [current, ready, theme, visible]);

  return {
    html: rendered?.html ?? '',
    ready,
    failed: Boolean(current && !current.html),
    retry: () => setSource(undefined),
  };
}
