import { describe, expect, it } from 'vitest';
import { tagFilterPosition } from '../admin/client/src/lib/tagFilterPosition';

const phone = { width: 320, height: 844, offsetLeft: 0, offsetTop: 0 };

describe('admin tag filter placement', () => {
  it('opens above a low trigger on small screens without touching the navigation bar', () => {
    const position = tagFilterPosition({ top: 544, bottom: 588, right: 295 }, phone, 70);
    expect(position).toEqual({ top: 534, left: 12, width: 296, maxHeight: 452, transform: 'translateY(-100%)' });
  });

  it('keeps a right-aligned panel under a desktop trigger', () => {
    const viewport = { ...phone, width: 1440, height: 960 };
    expect(tagFilterPosition({ top: 268, bottom: 312, right: 1200 }, viewport, 80))
      .toEqual({ top: 322, left: 770, width: 430, maxHeight: 626 });
  });

  it('fits into the remaining visual viewport when the keyboard opens', () => {
    const viewport = { ...phone, offsetTop: 115, height: 332 };
    const position = tagFilterPosition({ top: 261, bottom: 305, right: 295 }, viewport, 70);
    expect(position).toEqual({ top: 127, left: 12, width: 296, maxHeight: 308 });
  });
});
