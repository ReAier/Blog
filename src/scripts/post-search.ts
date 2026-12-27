function normalize(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('zh-CN').trim();
}

export function initializePostSearch() {
  const bar = document.querySelector<HTMLElement>('[data-post-search]');
  const list = document.querySelector<HTMLOListElement>('.post-list');
  const empty = document.querySelector<HTMLElement>('[data-no-results]');
  const input = bar?.querySelector('input');
  const count = bar?.querySelector('output');
  if (!bar || bar.dataset.ready !== undefined || !list || !empty || !input || !count) return;

  // Index only the rendered public rows, once per page. No second copy of post data.
  const rows = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li'), (item) => ({
    item,
    text: normalize(item.textContent ?? ''),
  }));
  const filter = () => {
    const terms = normalize(input.value).split(/\s+/);
    let matches = 0;
    for (const { item, text } of rows) {
      const visible = terms.every((term) => text.includes(term));
      if (item.hidden === visible) item.hidden = !visible;
      if (visible) matches++;
    }
    count.value = `${matches} 篇`;
    list.hidden = matches === 0;
    empty.hidden = matches !== 0;
  };

  bar.dataset.ready = '';
  input.addEventListener('input', filter);
  filter();
  if (location.hash === '#post-search') input.focus({ preventScroll: true });
}
