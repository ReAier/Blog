import { BACKGROUND_PRESETS, DEFAULT_BACKGROUND } from '../lib/preferences';

const root = document.documentElement;
const preferenceAttributes = ['data-theme', 'data-theme-choice', 'data-accent', 'data-background'];

document.addEventListener('astro:before-swap', ({ newDocument }) => {
  // Astro copies attributes from the incoming root before page-load scripts run.
  for (const attribute of preferenceAttributes) {
    const value = root.getAttribute(attribute);
    if (value === null) newDocument.documentElement.removeAttribute(attribute);
    else newDocument.documentElement.setAttribute(attribute, value);
  }
  const color = document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
  if (color) newDocument.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
});

const media = document.querySelector<HTMLElement>('.page-background-media');
if (media) {
  let selected: string | undefined;
  const updateBackground = () => {
    const name = root.dataset.background ?? DEFAULT_BACKGROUND;
    if (name === selected) return;
    selected = name;
    delete media.dataset.ready;
    media.replaceChildren();

    const preset = BACKGROUND_PRESETS.find((background) => background.name === name);
    if (preset?.kind !== 'image') return;

    const image = new Image();
    image.alt = '';
    image.src = preset.src;
    media.append(image);
    // Decode the element we paint so the fade never races a second request.
    void image.decode().then(() => {
      if (media.firstElementChild === image) media.dataset.ready = '';
    }, () => {
      // Leave the theme's base color visible if the image could not be loaded.
    });
  };

  window.addEventListener('aier:preference-change', updateBackground);
  updateBackground();
}
