// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { imageDefaults } from './src/lib/markdown/image-defaults.mjs';
import { quoteSource } from './src/lib/markdown/quote-source.mjs';

const SITE_URL = process.env.SITE_URL ?? 'https://choijiho.com';
const PREVIEW = process.env.PREVIEW === '1';
const SAMPLES = process.env.SAMPLES === '1';

function postLastmod() {
  const dir = new URL('./src/content/posts/', import.meta.url);
  const dates = new Map();
  for (const name of readdirSync(dir)) {
    if (!/\.mdx?$/.test(name)) continue;
    const head = readFileSync(new URL(name, dir), 'utf8').split(/^---$/m)[1] ?? '';
    const pick = (/** @type {string} */ key) => head.match(new RegExp(`^${key}:\\s*['"]?([^'"\\s]+)`, 'm'))?.[1];
    const value = pick('updated') ?? pick('date');
    if (!value) continue;
    const seoul = new Date(new Date(value).getTime() + 9 * 60 * 60 * 1000);
    dates.set(name.replace(/\.mdx?$/, ''), seoul.toISOString().replace(/\.\d{3}Z$/, '+09:00'));
  }
  return dates;
}
const LASTMOD = postLastmod();
const IMAGE_SIZES = JSON.parse(readFileSync(new URL('./src/data/image-sizes.json', import.meta.url), 'utf8'));

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  build: { format: 'directory' },
  outDir: PREVIEW ? './dist-preview' : SAMPLES ? './dist-samples' : './dist',
  integrations: [
    sitemap({
      filter: (page) => !/\/(styleguide|review)\/$/.test(new URL(page).pathname),
      serialize(item) {
        const slug = new URL(item.url).pathname.match(/^\/posts\/([^/]+)\/$/)?.[1];
        if (slug && LASTMOD.has(slug)) item.lastmod = LASTMOD.get(slug);
        return item;
      },
    }),
  ],
  markdown: {
    shikiConfig: { theme: 'css-variables', wrap: false },
    processor: satteri({
      features: {
        smartPunctuation: { ellipses: false },
        gfm: { footnotes: { label: '출처', backLabel: '본문 {reference}번 각주로 돌아가기' } },
      },
      hastPlugins: [imageDefaults({ sizes: IMAGE_SIZES, publicDir: new URL('./public/', import.meta.url) }), quoteSource()],
    }),
  },
});
