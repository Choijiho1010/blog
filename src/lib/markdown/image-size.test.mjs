import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { imageDefaults } from './image-defaults.mjs';
import { imageSize } from './image-size.mjs';

const make = (format, width = 37, height = 23) =>
  sharp({ create: { width, height, channels: 3, background: '#9BA685' } })[format]().toBuffer();

describe('imageSize', () => {
  for (const format of ['png', 'jpeg', 'gif', 'webp']) {
    test(`${format} 머리에서 크기를 읽는다`, async () => {
      assert.deepEqual(imageSize(await make(format)), [37, 23]);
    });
  }

  test('무손실 WebP(VP8L)도 읽는다', async () => {
    const buf = await sharp({ create: { width: 301, height: 17, channels: 4, background: '#0000' } }).webp({ lossless: true }).toBuffer();
    assert.deepEqual(imageSize(buf), [301, 17]);
  });

  test('SVG는 width·height, 없으면 viewBox', () => {
    assert.deepEqual(imageSize(Buffer.from('<svg width="120" height="80" viewBox="0 0 12 8"></svg>')), [120, 80]);
    assert.deepEqual(imageSize(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350">')), [1080, 1350]);
  });

  test('모르는 파일은 undefined', () => {
    assert.equal(imageSize(Buffer.from('hello world, not an image')), undefined);
  });
});

describe('imageDefaults (본문 그림 플러그인)', () => {
  const visit = (props, options) => {
    const node = { properties: { ...props } };
    const ctx = { setProperty: (n, k, v) => (n.properties[k] = v) };
    imageDefaults(options).element.visit(node, ctx);
    return node.properties;
  };

  test('늦게 불러오기와 크기 목록의 가로·세로를 붙인다', () => {
    const src = 'https://img.example.com/posts/a/cat-0123456789.webp';
    const props = visit({ src }, { sizes: { [src]: [1600, 900] } });
    assert.deepEqual(props, { src, loading: 'lazy', decoding: 'async', width: '1600', height: '900' });
  });

  test('public/ 그림은 파일에서 크기를 읽고, 이미 있는 값은 두고, 모르면 비워 둔다', () => {
    const publicDir = new URL('../../../public/', import.meta.url);
    assert.equal(visit({ src: '/og/default.png' }, { publicDir }).width, '1200');
    assert.equal(visit({ src: '/x.png', loading: 'eager', width: '10', height: '10' }, { publicDir }).loading, 'eager');
    assert.equal(visit({ src: 'https://elsewhere.example/a.png' }, { publicDir }).width, undefined);
  });
});
