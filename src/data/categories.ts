/** 카테고리 목록 */
export const CATEGORIES = [
  { id: 'tech', label: 'Tech', description: '만든 것, 부딪힌 문제, 배운 것' },
  { id: 'diary', label: 'Diary', description: '하루하루의 기록' },
  { id: 'retrospective', label: 'Retrospective', description: '연말 회고, 프로젝트 회고, 전환점 회고' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}
