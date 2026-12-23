/** 글 표지에 쓸 그림(본문 첫 그림)과 글자(제목의 첫 글자) */
export function coverGlyph(title: string): string {
  return title.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? '';
}

export function firstImage(markdown: string): string | undefined {
  const text = markdown.replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[`~]*[ \t]*$|$(?![\s\S]))/gm, '').replace(/(`+)[^`][\s\S]*?\1/g, '');
  return text.match(/!\[[^\]]*\]\(\s*<?((?:https:\/\/|\/)[^\s)>]+)/)?.[1];
}
