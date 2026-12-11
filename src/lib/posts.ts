import { getCollection, type CollectionEntry } from 'astro:content';
import { INCLUDE_SAMPLES, IS_PREVIEW } from '~/config/site';
import type { CategoryId } from '~/data/categories';

export type PostEntry = CollectionEntry<'posts'> | CollectionEntry<'drafts'>;

export type Hook = NonNullable<PostEntry['data']['hook']>;

export type PostFormat = PostEntry['data']['format'];

export interface Post {
  slug: string;
  entry: PostEntry;
  data: PostEntry['data'];
  isDraft: boolean;
  isNote: boolean;
}

export async function getPosts(): Promise<Post[]> {
  const published = await getCollection('posts');
  const bySlug = new Map<string, Post>();
  for (const entry of published) {
    const isDraft = entry.data.draft;
    if (isDraft && !IS_PREVIEW) continue;
    if (entry.data.sample && !INCLUDE_SAMPLES) continue;
    bySlug.set(entry.id, { slug: entry.id, entry, data: entry.data, isDraft, isNote: entry.data.format === 'note' });
  }
  if (IS_PREVIEW) {
    for (const entry of await getCollection('drafts')) {
      bySlug.set(entry.id, {
        slug: entry.id,
        entry,
        data: entry.data,
        isDraft: true,
        isNote: entry.data.format === 'note',
      });
    }
  }
  return [...bySlug.values()].sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

export function postsOfFormat(posts: Post[], format: PostFormat): Post[] {
  return posts.filter((p) => p.data.format === format);
}

export function postsInCategory(posts: Post[], category: CategoryId): Post[] {
  return posts.filter((p) => p.data.category === category);
}

export function postsWithTag(posts: Post[], tag: string): Post[] {
  return posts.filter((p) => p.data.tags.includes(tag));
}

export function tagCounts(posts: Post[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of posts) for (const t of p.data.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function postUrl(slug: string): string {
  return `/posts/${slug}/`;
}

export function transitionName(part: 'title' | 'hook', slug: string): string {
  return `${part}-${slug.replace(/[^\w-]/g, '_')}`;
}

export function repoUrl(repo: string): { href: string; name: string; path: string } {
  const [owner, name, ...rest] = repo.split('/');
  const path = rest.join('/');
  const base = `https://github.com/${owner}/${name}`;
  return { href: path ? `${base}/tree/main/${path}` : base, name: `${owner}/${name}`, path };
}
