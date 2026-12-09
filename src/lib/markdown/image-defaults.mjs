/** 본문 Markdown 그림에 늦게 불러오기와 가로·세로를 붙이는 Sätteri hast 플러그인 */
import { existsSync, readFileSync } from 'node:fs';
import { imageSize } from './image-size.mjs';

/**
 * @param {{ sizes?: Record<string, [number, number]>, publicDir?: URL }} [options]
 */
export function imageDefaults({ sizes = {}, publicDir } = {}) {
  const local = new Map();
  const localSize = (src) => {
    if (!publicDir || !src.startsWith('/')) return undefined;
    if (!local.has(src)) {
      const file = new URL(`.${decodeURIComponent(src.split(/[?#]/)[0])}`, publicDir);
      local.set(src, existsSync(file) ? imageSize(readFileSync(file)) : undefined);
    }
    return local.get(src);
  };
  return {
    name: 'image-defaults',
    element: {
      filter: ['img'],
      visit(node, ctx) {
        const props = node.properties ?? {};
        if (!('loading' in props)) ctx.setProperty(node, 'loading', 'lazy');
        if (!('decoding' in props)) ctx.setProperty(node, 'decoding', 'async');
        if (!('width' in props) && !('height' in props)) {
          const src = String(props.src ?? '');
          const size = sizes[src] ?? localSize(src);
          if (size) {
            ctx.setProperty(node, 'width', String(size[0]));
            ctx.setProperty(node, 'height', String(size[1]));
          }
        }
      },
    },
  };
}
