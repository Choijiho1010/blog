#!/usr/bin/env node
/** 사이트 그림(공유 카드, 홈 화면 아이콘, favicon.ico)을 만드는 명령: npm run brand */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const root = new URL('../../', import.meta.url);
const config = readFileSync(new URL('src/config/site.ts', root), 'utf8');
const pick = (key) => config.match(new RegExp(`\\b${key}: '([^']*)'`))?.[1] ?? '';
const title = pick('title');
const tagline = pick('tagline');

const C = { bg: '#F5F5EB', text: '#2A3120', muted: '#4F5445', accent: '#455230', onAccent: '#F5F5EB', soft: '#EBEBD8' };
const MARK = 'M20 18h24v6H35v20c0 5.5-4.5 10-10 10h-5v-6h5c2.2 0 4-1.8 4-4V24h-9z';
const FONT = "'Apple SD Gothic Neo', 'Noto Sans KR', 'Noto Sans CJK KR', sans-serif";
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${C.bg}"/>
  <g transform="translate(552 108) scale(1.5)">
    <rect width="64" height="64" rx="16" fill="${C.accent}"/>
    <path d="${MARK}" fill="${C.onAccent}"/>
  </g>
  <text x="600" y="380" text-anchor="middle" font-family="${FONT}" font-size="132" font-weight="800" fill="${C.text}" letter-spacing="-4">${esc(title)}</text>
  <text x="600" y="468" text-anchor="middle" font-family="${FONT}" font-size="48" font-weight="500" fill="${C.muted}">${esc(tagline)}</text>
  <rect x="0" y="582" width="1200" height="48" fill="${C.soft}"/>
</svg>`;

const touch = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="${C.accent}"/>
  <path d="${MARK}" fill="${C.onAccent}"/>
</svg>`;

const icon = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="${C.accent}"/>
  <path d="${MARK}" fill="${C.onAccent}"/>
</svg>`;

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

mkdirSync(new URL('public/og/', root), { recursive: true });
const ogPng = await sharp(Buffer.from(og)).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(new URL('public/og/default.png', root), ogPng);
const touchPng = await sharp(Buffer.from(touch)).flatten({ background: C.accent }).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(new URL('public/apple-touch-icon.png', root), touchPng);
const icoPngs = [];
for (const size of [32, 48]) icoPngs.push({ size, data: await sharp(Buffer.from(icon(size))).png({ compressionLevel: 9 }).toBuffer() });
const icoFile = ico(icoPngs);
writeFileSync(new URL('public/favicon.ico', root), icoFile);
console.log(`og/default.png ${ogPng.length}B (${title} · ${tagline}), apple-touch-icon.png ${touchPng.length}B, favicon.ico ${icoFile.length}B`);
