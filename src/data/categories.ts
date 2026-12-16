/** 카테고리 목록 */
import { TBD } from '~/data/placeholder';

export const CATEGORIES = [
  { id: 'tech', label: 'Tech', description: `${TBD} · Tech` },
  { id: 'diary', label: 'Diary', description: `${TBD} · Diary` },
  { id: 'retrospective', label: 'Retrospective', description: `${TBD} · Retrospective` },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}
