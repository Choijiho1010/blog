/** 글 이미지를 R2(S3 호환 API)에 올리고, 목록을 보고, 지우는 함수. 명령 처리는 cli.mjs가 한다. */
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSize } from '../../src/lib/markdown/image-size.mjs';

export const DEFAULTS = Object.freeze({ maxWidth: 1600, quality: 80 });

export const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const RASTER = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.tif', '.tiff', '.heic', '.heif']);
const AS_IS = new Map([
  ['.svg', 'image/svg+xml'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
]);

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function safeBaseName(fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = base
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return cleaned || 'image';
}

export function contentHash(buffer, length = 10) {
  return createHash('sha256').update(buffer).digest('hex').slice(0, length);
}

export function objectKey(slug, baseName, hash, ext) {
  if (!SLUG_PATTERN.test(slug)) throw new Error(`slug는 영어 소문자 kebab-case여야 한다: ${slug}`);
  return `posts/${slug}/${baseName}-${hash}${ext}`;
}

export function publicUrl(base, key) {
  return `${base.replace(/\/+$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export function toKey(base, urlOrKey) {
  const prefix = `${base.replace(/\/+$/, '')}/`;
  if (urlOrKey.startsWith(prefix)) return decodeURIComponent(urlOrKey.slice(prefix.length));
  if (/^https?:\/\//.test(urlOrKey)) throw new Error(`이미지 주소가 아니다(R2_PUBLIC_URL과 다름): ${urlOrKey}`);
  return urlOrKey.replace(/^\/+/, '');
}

/**
 * @returns {{ body: Buffer, ext: string, contentType: string, width?: number, height?: number }}
 */
export async function prepareFile(input, fileName, { maxWidth = DEFAULTS.maxWidth, quality = DEFAULTS.quality } = {}) {
  const ext = path.extname(fileName).toLowerCase();
  if (AS_IS.has(ext)) {
    const size = ext === '.svg' ? imageSize(input) : undefined;
    return { body: input, ext, contentType: AS_IS.get(ext), ...(size ? { width: size[0], height: size[1] } : {}) };
  }
  if (!RASTER.has(ext)) throw new Error(`지원하지 않는 형식: ${fileName}`);
  const { default: sharp } = await import('sharp');
  const animated = ext === '.gif' || ext === '.webp';
  const { data, info } = await sharp(input, { animated })
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  return { body: data, ext: '.webp', contentType: 'image/webp', width: info.width, height: info.pageHeight ?? info.height };
}

export async function readSizes(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export async function writeSizes(file, sizes) {
  const sorted = Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`);
}

export async function readContent(dirs) {
  const files = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(md|mdx)$/.test(entry.name)) files.push({ file: full, text: await readFile(full, 'utf8') });
    }
  }
  for (const dir of dirs) await walk(dir);
  return files;
}

export function referencesTo(content, url) {
  return content.filter((c) => c.text.includes(url)).map((c) => c.file);
}

export async function rewriteReferences(content, fromUrl, toUrl, { dryRun = false } = {}) {
  const changed = [];
  for (const c of content) {
    if (!c.text.includes(fromUrl)) continue;
    c.text = c.text.split(fromUrl).join(toUrl);
    if (!dryRun) await writeFile(c.file, c.text);
    changed.push(c.file);
  }
  return changed;
}

export function markdownFor(url, contentType) {
  if (contentType.startsWith('video/')) return `<video src="${url}" controls preload="metadata"></video>`;
  return `![설명을 쓰세요](${url})`;
}

function xmlText(block, tag) {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&') : undefined;
}

export function parseListXml(xml) {
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    key: xmlText(m[1], 'Key'),
    size: Number(xmlText(m[1], 'Size') ?? 0),
    lastModified: xmlText(m[1], 'LastModified'),
  }));
  const truncated = xmlText(xml, 'IsTruncated') === 'true';
  return { objects, next: truncated ? xmlText(xml, 'NextContinuationToken') : undefined };
}

export class R2Store {
  /**
   * @param {{ accountId: string, accessKeyId: string, secretAccessKey: string, bucket: string, client?: { fetch: typeof fetch } }} options
   */
  constructor({ accountId, accessKeyId, secretAccessKey, bucket, client }) {
    this.endpoint = `https://${accountId}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}`;
    this.client = client;
    this.credentials = { accessKeyId, secretAccessKey };
  }

  async #fetch(url, init) {
    if (!this.client) {
      const { AwsClient } = await import('aws4fetch');
      this.client = new AwsClient({ ...this.credentials, service: 's3', region: 'auto' });
    }
    const res = await this.client.fetch(url, init);
    if (!res.ok) throw new Error(`R2 ${init?.method ?? 'GET'} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res;
  }

  #url(key) {
    return `${this.endpoint}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  async list(prefix = 'posts/') {
    const all = [];
    let token;
    do {
      const qs = new URLSearchParams({ 'list-type': '2', prefix });
      if (token) qs.set('continuation-token', token);
      const res = await this.#fetch(`${this.endpoint}?${qs}`);
      const { objects, next } = parseListXml(await res.text());
      all.push(...objects);
      token = next;
    } while (token);
    return all;
  }

  async put(key, body, contentType) {
    await this.#fetch(this.#url(key), {
      method: 'PUT',
      body,
      headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_CONTROL },
    });
  }

  async delete(key) {
    await this.#fetch(this.#url(key), { method: 'DELETE' });
  }
}

export class MemoryStore {
  constructor() {
    this.objects = new Map();
  }

  async list(prefix = 'posts/') {
    return [...this.objects.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, o]) => ({ key, size: o.body.length, lastModified: o.lastModified }));
  }

  async put(key, body, contentType) {
    this.objects.set(key, { body, contentType, lastModified: new Date().toISOString() });
  }

  async delete(key) {
    this.objects.delete(key);
  }
}
