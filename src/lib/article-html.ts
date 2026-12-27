import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';

const elements = new Set(`a abbr article aside b button bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p picture pre q rp rt ruby s samp small source span strong sub summary sup table tbody td th thead tfoot time tr u ul var wbr math annotation semantics mrow mi mo mn mtext mspace mfrac msqrt mroot mstyle msup msub msubsup mover munder munderover mtable mtr mtd mpadded mphantom menclose mmultiscripts mprescripts none svg path line rect circle polygon polyline g title`.split(' '));

export function visitHtml(html: string, visit: (element: DefaultTreeAdapterTypes.Element) => void): void {
  const walk = (node: DefaultTreeAdapterTypes.Node): void => {
    if ('tagName' in node) visit(node);
    if ('childNodes' in node) node.childNodes.forEach(walk);
  };
  walk(parseFragment(html));
}

export function assertSafeArticleHtml(html: string): void {
  visitHtml(html, ({ tagName, attrs }) => {
    const type = attrs.find(({ name }) => name === 'type')?.value;
    if (!elements.has(tagName) || (tagName === 'button' && type !== 'button') || (tagName === 'input' && (type !== 'checkbox' || !attrs.some(({ name }) => name === 'disabled')))) {
      throw new Error(`Unsafe element in article: ${tagName}.`);
    }
    for (const { name, value } of attrs) {
      const normalized = value.replace(/[\u0000-\u0020\u007f]+/g, '');
      if (name.startsWith('on') || ['srcdoc', 'is', 'form', 'autofocus', 'ping'].includes(name)
        || (['href', 'src', 'srcset', 'poster', 'action', 'formaction'].includes(name) && /(?:^|,)\s*(?!https?:|mailto:|tel:)[a-z][a-z0-9+.-]*:/i.test(normalized))
        || (name === 'srcset' && /(?:javascript|vbscript|data):/i.test(normalized))
        || (name === 'style' && /url\s*\(|expression\s*\(|[\\@]/i.test(value))) {
        throw new Error(`Unsafe attribute in article: ${name}.`);
      }
    }
  });
}
