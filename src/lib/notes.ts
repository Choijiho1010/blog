/** 짧은 글(노트)을 목록에서 본문째 보여 줄지 가린다 */
export const NOTE_MAX_CHARS = 700;

function withoutCode(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
}

export function noteLength(markdown: string): number {
  return withoutCode(markdown)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_\-|]/g, ' ')
    .replace(/\s+/g, '').length;
}

export function showsInFull(markdown: string): boolean {
  const text = withoutCode(markdown);
  if (/^ {0,3}#{1,6}\s/m.test(text)) return false;
  if (/\[\^[^\]]+\]/.test(text)) return false;
  return noteLength(markdown) <= NOTE_MAX_CHARS;
}
