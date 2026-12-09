/** tokens.css에서 스타일가이드용 토큰 목록을 만든다 */
import tokensCss from '~/styles/tokens.css?raw';

export interface Token {
  name: string;
  value: string;
  light?: string;
  dark?: string;
  mobile?: string;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function blockBody(css: string, start: number): string {
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

function declarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) map.set(m[1], m[2].trim());
  return map;
}

function splitLightDark(value: string): [string, string] | undefined {
  const m = value.match(/^light-dark\((.*)\)$/);
  if (!m) return undefined;
  const inner = m[1];
  let depth = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const c = inner[i];
    if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (c === ',' && depth === 0) return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()];
  }
  return undefined;
}

function parse(): Token[] {
  const css = stripComments(tokensCss);
  const root = declarations(blockBody(css, css.indexOf(':root')));
  const mediaAt = css.indexOf('@media (max-width: 639px)');
  const mobile = mediaAt >= 0 ? declarations(blockBody(css, mediaAt)) : new Map<string, string>();
  return [...root.entries()].map(([name, value]) => {
    const pair = splitLightDark(value);
    return {
      name,
      value,
      ...(pair ? { light: pair[0], dark: pair[1] } : {}),
      ...(mobile.has(name) ? { mobile: mobile.get(name) } : {}),
    };
  });
}

export const TOKENS: Token[] = parse();

export function tokensWithPrefix(...prefixes: string[]): Token[] {
  return TOKENS.filter((t) => prefixes.some((p) => t.name.startsWith(p)));
}
