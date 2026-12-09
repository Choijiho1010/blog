/** RSS */
import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { SITE } from '~/config/site';
import { categoryLabel } from '~/data/categories';
import { tagLabel } from '~/data/tags';
import { getPosts, postUrl } from '~/lib/posts';

export async function GET(context: APIContext) {
  const posts = (await getPosts()).filter((p) => !p.isDraft);
  const site = context.site ?? new URL('https://example.com');
  const self = new URL('/rss.xml', site).href;
  return rss({
    title: SITE.title,
    description: SITE.description,
    site,
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    trailingSlash: true,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: postUrl(p.slug),
      categories: [categoryLabel(p.data.category), ...p.data.tags.map(tagLabel)],
    })),
    customData: `<language>ko</language><atom:link href="${self}" rel="self" type="application/rss+xml"/>`,
  });
}
