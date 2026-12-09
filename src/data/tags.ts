/** 주제 태그의 화면 이름(따로 정할 태그만) */
const TAG_LABELS: Record<string, string> = {
  'ai-engineering': 'AI Engineering',
  'claude-code': 'Claude Code',
  astro: 'Astro',
};

export function tagLabel(tag: string): string {
  if (TAG_LABELS[tag]) return TAG_LABELS[tag];
  return tag
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
