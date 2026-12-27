let dispose: (() => void) | undefined;

function start() {
  if (dispose) return;
  const figures = [...document.querySelectorAll<HTMLElement>('[data-mermaid]')];
  if (!figures.length) return;

  const active = new Set<HTMLElement>();
  let generation = 0;
  let viewport: IntersectionObserver | undefined;
  const render = async (batch: HTMLElement[]) => {
    if (!batch.length) return;
    const current = generation;
    const theme = document.documentElement.dataset.theme ?? 'light';
    try {
      const { renderMermaidFigures } = await import('../lib/mermaid-renderer');
      await renderMermaidFigures(batch, theme, () => generation === current);
    } catch {
      // The original fenced source stays readable if the optional renderer cannot load.
    }
  };

  const themeObserver = new MutationObserver(() => {
    generation++;
    void render([...active]);
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if ('IntersectionObserver' in window) {
    viewport = new IntersectionObserver((entries) => {
      const batch: HTMLElement[] = [];
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        viewport?.unobserve(target);
        active.add(target as HTMLElement);
        batch.push(target as HTMLElement);
      }
      void render(batch);
    }, { rootMargin: '32px 0px' });
    figures.forEach((figure) => viewport?.observe(figure));
  } else {
    figures.forEach((figure) => active.add(figure));
    void render(figures);
  }

  dispose = () => {
    generation++;
    themeObserver.disconnect();
    viewport?.disconnect();
    dispose = undefined;
  };
}

document.addEventListener('astro:before-swap', () => dispose?.());
document.addEventListener('astro:page-load', start);
start();
