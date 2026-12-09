/** 구조화 데이터(JSON-LD) */
import { LINKS, OG_IMAGE, SITE } from '~/config/site';
import { categoryLabel, type CategoryId } from '~/data/categories';
import { tagLabel } from '~/data/tags';
import { isoDateTime } from '~/lib/format';

type Ld = Record<string, unknown>;

const abs = (path: string, site: URL) => new URL(path, site).href;

export function personLd(site: URL): Ld {
  const sameAs = [LINKS.github, LINKS.linkedin].filter(Boolean);
  return {
    '@type': 'Person',
    name: SITE.name,
    url: abs('/about/', site),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function websiteLd(site: URL): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE.title,
    url: abs('/', site),
    inLanguage: SITE.lang,
    description: SITE.description,
    author: personLd(site),
  };
}

export function profilePageLd(site: URL): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: abs('/about/', site),
    inLanguage: SITE.lang,
    mainEntity: personLd(site),
  };
}

interface PostLdInput {
  title: string;
  description: string;
  date: Date;
  updated?: Date;
  category: CategoryId;
  tags: string[];
  canonical: URL;
  image?: string;
}

export function blogPostingLd(post: PostLdInput, site: URL): Ld {
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: isoDateTime(post.date),
    dateModified: isoDateTime(post.updated ?? post.date),
    author: personLd(site),
    image: [abs(post.image ?? OG_IMAGE.src, site)],
    mainEntityOfPage: { '@type': 'WebPage', '@id': post.canonical.href },
    url: post.canonical.href,
    inLanguage: SITE.lang,
    articleSection: categoryLabel(post.category),
    ...(post.tags.length ? { keywords: post.tags.map(tagLabel) } : {}),
  };
}

export function ldJson(data: Ld | Ld[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
