type Anchor = Pick<DOMRect, 'top' | 'bottom' | 'right'>;
type Viewport = Pick<VisualViewport, 'offsetLeft' | 'offsetTop' | 'width' | 'height'>;

/** Keep the filter reachable above the mobile keyboard and below the fixed header. */
export function tagFilterPosition(anchor: Anchor, viewport: Viewport, headerBottom: number) {
  const margin = 12;
  const gap = 10;
  const width = Math.min(430, viewport.width - 2 * margin);
  const left = Math.max(viewport.offsetLeft + margin,
    Math.min(anchor.right, viewport.offsetLeft + viewport.width - margin) - width);
  const top = Math.max(headerBottom, viewport.offsetTop) + margin;
  const bottom = viewport.offsetTop + viewport.height - margin;
  const below = Math.max(top, anchor.bottom + gap);
  const above = Math.min(bottom, anchor.top - gap);

  if (Math.max(bottom - below, above - top) < 220) {
    return { left, width, top, maxHeight: Math.max(0, bottom - top) };
  }
  if (bottom - below >= 320 || bottom - below >= above - top) {
    return { left, width, top: below, maxHeight: bottom - below };
  }
  return { left, width, top: above, maxHeight: above - top, transform: 'translateY(-100%)' };
}
