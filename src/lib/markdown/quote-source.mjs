/** 인용문 끝의 `― 이름` 줄을 인용 밖 출처로 옮기고, 한글 없는 영어 문단에 lang을 붙이는 Sätteri hast 플러그인 */
const SOURCE = /^\s*[―—–]\s*\S/;
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const LATIN = /[A-Za-z]/;

const isElement = (node, tag) => node?.type === 'element' && node.tagName === tag;

export function quoteSource() {
  return {
    name: 'quote-source',
    element: {
      filter: ['blockquote'],
      visit(node, ctx) {
        const kids = node.children ?? [];
        const paras = kids.map((child, index) => ({ child, index })).filter(({ child }) => isElement(child, 'p'));
        for (const { child } of paras) {
          const text = ctx.textContent(child);
          if (LATIN.test(text) && !HANGUL.test(text) && !SOURCE.test(text)) ctx.setProperty(child, 'lang', 'en');
        }
        const last = paras.at(-1);
        if (!last || paras.length < 2) return;
        const source = ctx.textContent(last.child).trim();
        if (!SOURCE.test(source)) return;
        ctx.removeChildAt(node, last.index);
        ctx.wrapNode(node, {
          type: 'element',
          tagName: 'figure',
          properties: { className: ['quote'] },
          children: [{ type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: source }] }],
        });
      },
    },
  };
}
