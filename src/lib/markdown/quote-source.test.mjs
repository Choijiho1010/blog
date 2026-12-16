import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { markdownToHtml } from 'satteri';
import { quoteSource } from './quote-source.mjs';

const render = async (md) => {
  const out = await markdownToHtml(md, { hastPlugins: [quoteSource()] });
  return typeof out === 'string' ? out : out.html ?? out.value ?? String(out);
};

describe('quoteSource', () => {
  test('마지막 줄이 ― 로 시작하면 인용 밖 figcaption으로 옮긴다', async () => {
    const html = await render('> It multiplies what you bring.\n>\n> 가져온 것을 곱할 뿐이다.\n>\n> ― Jeremy Utley\n');
    assert.match(html, /<figure class="quote"><blockquote>/);
    assert.match(html, /<\/blockquote><figcaption>― Jeremy Utley<\/figcaption><\/figure>/);
    assert.doesNotMatch(html, /<blockquote>[\s\S]*Jeremy[\s\S]*<\/blockquote>/);
  });

  test('한글 없는 영어 문단에 lang="en"을 붙인다', async () => {
    const html = await render('> It multiplies what you bring.\n>\n> 가져온 것을 곱할 뿐이다.\n');
    assert.match(html, /<p lang="en">It multiplies what you bring.<\/p>/);
    assert.match(html, /<p>가져온 것을 곱할 뿐이다.<\/p>/);
  });

  test('출처 줄이 없거나 한 문단뿐이면 그대로 둔다', async () => {
    const one = await render('> ― 이것만 있다\n');
    assert.doesNotMatch(one, /figure/);
    const plain = await render('> 핵심 한 줄.\n');
    assert.match(plain, /^<blockquote>\s*<p>핵심 한 줄.<\/p>\s*<\/blockquote>\s*$/);
  });
});
