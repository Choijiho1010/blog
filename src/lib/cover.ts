/** 그림이 없는 글의 표지에 쓸 글자(제목의 첫 글자) */
export function coverGlyph(title: string): string {
  return title.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? '';
}
