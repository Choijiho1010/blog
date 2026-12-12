/** 검토 페이지에 보여 줄 초안 목록 */
import { getCollection } from 'astro:content';
import { IS_PREVIEW } from '~/config/site';
import type { CategoryId } from '~/data/categories';

export interface ReviewItem {
  slug: string;
  title: string;
  description: string;
  date: Date;
  category: CategoryId;
  isNote: boolean;
  mode: 'new' | 'update';
  filePath: string;
}

export async function getReviewItems(): Promise<ReviewItem[]> {
  if (!IS_PREVIEW) return [];
  const published = new Set((await getCollection('posts')).filter((p) => !p.data.draft).map((p) => p.id));
  const drafts = await getCollection('drafts');
  return drafts
    .filter((d): d is typeof d & { filePath: string } => Boolean(d.filePath))
    .map((d) => ({
      slug: d.id,
      title: d.data.title,
      description: d.data.description,
      date: d.data.date,
      category: d.data.category,
      isNote: d.data.format === 'note',
      mode: published.has(d.id) ? ('update' as const) : ('new' as const),
      filePath: d.filePath,
    }))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
}
