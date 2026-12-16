// img 스크립트 시험. 네트워크 없이 메모리 저장소와 임시 폴더로 돈다.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import { run } from './cli.mjs';
import {
  CACHE_CONTROL,
  MemoryStore,
  R2Store,
  objectKey,
  parseListXml,
  prepareFile,
  publicUrl,
  safeBaseName,
  toKey,
} from './lib.mjs';
import { FREE_TIER, WINDOW_DAYS, countOperations, latestStorage, readUsage, usageLines } from './usage.mjs';

const BASE = 'https://img.example.com';

describe('이름과 주소', () => {
  test('파일 이름을 주소용 이름으로 바꾼다', () => {
    assert.equal(safeBaseName('My Photo (1).PNG'), 'my-photo-1');
    assert.equal(safeBaseName('café.jpg'), 'cafe');
    assert.equal(safeBaseName('스크린샷.png'), 'image');
    assert.equal(safeBaseName('a'.repeat(80) + '.png').length, 48);
  });

  test('slug 규칙을 어기면 멈춘다', () => {
    assert.equal(objectKey('my-post', 'cat', 'abc123', '.webp'), 'posts/my-post/cat-abc123.webp');
    assert.throws(() => objectKey('My Post', 'cat', 'abc', '.webp'));
    assert.throws(() => objectKey('../etc', 'cat', 'abc', '.webp'));
  });

  test('주소와 키를 오간다', () => {
    const url = publicUrl(`${BASE}/`, 'posts/a/b-1.webp');
    assert.equal(url, `${BASE}/posts/a/b-1.webp`);
    assert.equal(toKey(BASE, url), 'posts/a/b-1.webp');
    assert.equal(toKey(BASE, '/posts/a/b-1.webp'), 'posts/a/b-1.webp');
    assert.throws(() => toKey(BASE, 'https://other.example.com/posts/a/b-1.webp'));
  });
});

describe('목록 응답 읽기', () => {
  test('쪽 나눔과 특수 문자를 처리한다', () => {
    const xml = `<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated>
      <Contents><Key>posts/a/x&amp;y-1.webp</Key><Size>2048</Size><LastModified>2026-12-08T00:00:00Z</LastModified></Contents>
      <Contents><Key>posts/b/z-2.webp</Key><Size>10</Size></Contents>
      <NextContinuationToken>tok/1=</NextContinuationToken></ListBucketResult>`;
    const { objects, next } = parseListXml(xml);
    assert.deepEqual(objects.map((o) => o.key), ['posts/a/x&y-1.webp', 'posts/b/z-2.webp']);
    assert.equal(objects[0].size, 2048);
    assert.equal(next, 'tok/1=');
    assert.equal(parseListXml('<IsTruncated>false</IsTruncated>').next, undefined);
  });
});

describe('파일 준비', () => {
  test('큰 사진은 가로 1600px WebP로 줄인다', async () => {
    const png = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#9BA685' } }).png().toBuffer();
    const out = await prepareFile(png, 'big.png');
    assert.equal(out.ext, '.webp');
    assert.equal(out.contentType, 'image/webp');
    assert.equal(out.width, 1600);
    assert.equal(out.height, 1067);
    const meta = await sharp(out.body).metadata();
    assert.equal(meta.format, 'webp');
  });

  test('작은 사진은 키우지 않는다', async () => {
    const jpg = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#455230' } }).jpeg().toBuffer();
    const out = await prepareFile(jpg, 'small.jpg', { maxWidth: 1600 });
    assert.equal(out.width, 400);
  });

  test('SVG는 그대로 두고(크기는 viewBox에서), 모르는 형식은 멈춘다', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"/>');
    const out = await prepareFile(svg, 'logo.svg');
    assert.equal(out.body, svg);
    assert.equal(out.contentType, 'image/svg+xml');
    assert.deepEqual([out.width, out.height], [600, 400]);
    await assert.rejects(() => prepareFile(svg, 'notes.txt'));
  });
});

describe('명령', () => {
  let dir;
  let postsDir;
  let draftsDir;
  let photo;
  const logs = [];
  let sizesFile;
  const ctx = () => ({ store, publicBase: BASE, contentDirs: [postsDir, draftsDir], sizesFile, log: (m) => logs.push(String(m)) });
  const sizes = async () => JSON.parse(await readFile(sizesFile, 'utf8'));
  let store;

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'img-test-'));
    postsDir = path.join(dir, 'posts');
    draftsDir = path.join(dir, 'drafts');
    sizesFile = path.join(dir, 'image-sizes.json');
    await mkdir(postsDir);
    await mkdir(draftsDir);
    photo = path.join(dir, 'Cat Photo.png');
    await writeFile(photo, await sharp({ create: { width: 800, height: 600, channels: 3, background: '#EBEBD8' } }).png().toBuffer());
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test('add --dry-run은 아무것도 올리지 않는다', async () => {
    store = new MemoryStore();
    logs.length = 0;
    assert.equal(await run(['add', 'my-post', photo, '--dry-run'], ctx()), 0);
    assert.equal(store.objects.size, 0);
    await assert.rejects(() => readFile(sizesFile), { code: 'ENOENT' });
    assert.match(logs.join('\n'), /\[dry-run\] 올림 posts\/my-post\/cat-photo-[0-9a-f]{10}\.webp/);
  });

  test('add는 올리고 Markdown을 출력한다', async () => {
    logs.length = 0;
    assert.equal(await run(['add', 'my-post', photo], ctx()), 0);
    const [key] = store.objects.keys();
    assert.match(key, /^posts\/my-post\/cat-photo-[0-9a-f]{10}\.webp$/);
    assert.equal(store.objects.get(key).contentType, 'image/webp');
    assert.ok(logs.includes(`![설명을 쓰세요](${BASE}/${key})`));
    assert.deepEqual(await sizes(), { [`${BASE}/${key}`]: [800, 600] });
  });

  test('ls는 쓰는 글을 표시한다', async () => {
    const [key] = store.objects.keys();
    await writeFile(path.join(postsDir, 'my-post.md'), `---\ntitle: t\n---\n![고양이](${BASE}/${key})\n`);
    logs.length = 0;
    assert.equal(await run(['ls', 'my-post'], ctx()), 0);
    assert.match(logs.join('\n'), /my-post\.md/);
  });

  test('rm은 쓰는 글이 있으면 멈춘다', async () => {
    const [key] = store.objects.keys();
    logs.length = 0;
    assert.equal(await run(['rm', `${BASE}/${key}`], ctx()), 2);
    assert.equal(store.objects.size, 1);
  });

  test('replace는 새 이름으로 올리고, 글 속 주소를 바꾸고, 옛 파일을 지운다', async () => {
    const [oldKey] = store.objects.keys();
    const newPhoto = path.join(dir, 'cat-v2.png');
    await writeFile(newPhoto, await sharp({ create: { width: 640, height: 480, channels: 3, background: '#637545' } }).png().toBuffer());
    logs.length = 0;
    assert.equal(await run(['replace', `${BASE}/${oldKey}`, newPhoto], ctx()), 0);
    assert.ok(!store.objects.has(oldKey));
    const [newKey] = store.objects.keys();
    assert.match(newKey, /^posts\/my-post\/cat-v2-[0-9a-f]{10}\.webp$/);
    const post = await readFile(path.join(postsDir, 'my-post.md'), 'utf8');
    assert.ok(post.includes(`${BASE}/${newKey}`));
    assert.ok(!post.includes(oldKey));
    assert.deepEqual(await sizes(), { [`${BASE}/${newKey}`]: [640, 480] });
  });

  test('orphans는 --yes가 있어야 지우고, 쓰는 이미지는 남긴다', async () => {
    await store.put('posts/old-post/unused-0000000000.webp', Buffer.from('x'), 'image/webp');
    logs.length = 0;
    assert.equal(await run(['orphans', '--delete'], ctx()), 2);
    assert.equal(store.objects.size, 2);
    assert.equal(await run(['orphans', '--delete', '--yes'], ctx()), 0);
    assert.deepEqual([...store.objects.keys()].map((k) => k.split('/')[1]), ['my-post']);
  });

  test('rm --force는 크기 목록에서도 뺀다', async () => {
    const [key] = store.objects.keys();
    logs.length = 0;
    assert.equal(await run(['rm', `${BASE}/${key}`, '--force'], ctx()), 0);
    assert.deepEqual(await sizes(), {});
  });

  test('초안 폴더의 글도 쓰는 글로 센다', async () => {
    await store.put('posts/draft-post/fig-1111111111.webp', Buffer.from('y'), 'image/webp');
    await writeFile(path.join(draftsDir, 'draft-post.md'), `![그림](${BASE}/posts/draft-post/fig-1111111111.webp)`);
    logs.length = 0;
    assert.equal(await run(['orphans'], ctx()), 0);
    assert.match(logs.join('\n'), /쓰지 않는 이미지가 없다/);
  });
});

describe('R2 저장소', () => {
  test('목록을 끝까지 넘기고, 올릴 때 캐시 헤더를 붙인다', async () => {
    const calls = [];
    const pages = [
      '<IsTruncated>true</IsTruncated><Contents><Key>posts/a/1.webp</Key><Size>1</Size></Contents><NextContinuationToken>T2</NextContinuationToken>',
      '<IsTruncated>false</IsTruncated><Contents><Key>posts/a/2.webp</Key><Size>2</Size></Contents>',
    ];
    const client = {
      async fetch(url, init = {}) {
        calls.push({ url: String(url), init });
        if ((init.method ?? 'GET') === 'GET') return new Response(pages.shift(), { status: 200 });
        return new Response('', { status: 200 });
      },
    };
    const r2 = new R2Store({ accountId: 'acc', accessKeyId: 'k', secretAccessKey: 's', bucket: 'blog-img', client });
    const objects = await r2.list('posts/');
    assert.deepEqual(objects.map((o) => o.key), ['posts/a/1.webp', 'posts/a/2.webp']);
    assert.match(calls[1].url, /continuation-token=T2/);
    await r2.put('posts/a/한글 이름.webp', Buffer.from('z'), 'image/webp');
    const put = calls.at(-1);
    assert.equal(put.url, 'https://acc.r2.cloudflarestorage.com/blog-img/posts/a/%ED%95%9C%EA%B8%80%20%EC%9D%B4%EB%A6%84.webp');
    assert.equal(put.init.headers['Cache-Control'], CACHE_CONTROL);
    assert.equal(put.init.headers['Content-Type'], 'image/webp');
  });

  test('R2 오류는 상태 코드와 함께 알린다', async () => {
    const client = { fetch: async () => new Response('<Error>AccessDenied</Error>', { status: 403 }) };
    const r2 = new R2Store({ accountId: 'acc', accessKeyId: 'k', secretAccessKey: 's', bucket: 'b', client });
    await assert.rejects(() => r2.delete('posts/a/1.webp'), /R2 DELETE 403/);
  });
});

describe('사용량', () => {
  const op = (actionType, requests) => ({ sum: { requests }, dimensions: { actionType } });
  const size = (bucketName, datetime, payloadSize, metadataSize = 0) => ({ max: { payloadSize, metadataSize }, dimensions: { bucketName, datetime } });
  const analytics = (operations, storage, calls = []) => ({
    async fetch(url, init) {
      calls.push({ url: String(url), init });
      return Response.json({ data: { viewer: { accounts: [{ r2OperationsAdaptiveGroups: operations, r2StorageAdaptiveGroups: storage }] } }, errors: null });
    },
  });
  const storeWith = async (bytes) => {
    const store = new MemoryStore();
    await store.put('posts/a/1.webp', Buffer.alloc(bytes), 'image/webp');
    return store;
  };

  test('요청을 Class A·B·무료로 나누고, 모르는 요청은 Class A로 센다', () => {
    const total = countOperations([op('PutObject', 3), op('ListObjects', 2), op('GetObject', 7), op('DeleteObject', 9), op('NewThing', 1)]);
    assert.deepEqual(total, { classA: 6, classB: 7, unknown: ['NewThing'] });
  });

  test('버킷마다 가장 최근 저장 용량을 쓴다', () => {
    const latest = latestStorage([size('a', '2026-12-02T00:00:00Z', 20, 1), size('a', '2026-12-01T00:00:00Z', 50), size('b', '2026-12-01T00:00:00Z', 5)]);
    assert.deepEqual([...latest], [['a', 21], ['b', 5]]);
  });

  test('이 버킷은 지금 목록으로, 다른 버킷은 집계로 더한다', async () => {
    const calls = [];
    const client = analytics([op('PutObject', 1)], [size('blog', '2026-12-01T00:00:00Z', 999), size('other', '2026-12-01T00:00:00Z', 30)], calls);
    const now = new Date('2026-12-14T00:00:00Z');
    const usage = await readUsage({ store: await storeWith(100), accountId: 'acc', bucket: 'blog', token: 'tok', client, now });
    assert.deepEqual(usage, { storage: 130, classA: 1, classB: 0, unknown: [] });
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
    const { variables } = JSON.parse(calls[0].init.body);
    assert.equal(variables.account, 'acc');
    assert.equal(new Date(variables.end).getTime() - new Date(variables.start).getTime(), WINDOW_DAYS * 86_400_000);
  });

  test('한도에 가까우면 주의, 넘으면 초과로 표시한다', () => {
    const text = usageLines({ storage: 1e6, classA: FREE_TIER.classA * 0.8, classB: FREE_TIER.classB + 1, unknown: [] }).join('\n');
    assert.match(text, /저장 용량: 1\.00MB \/ 10\.00GB \(0\.01%\)\n/);
    assert.match(text, /Class A.*800,000회 \/ 1,000,000회 \(80\.00%\)  \[주의\]/);
    assert.match(text, /Class B.*\[한도 초과\]/);
  });

  test('토큰이 없으면 횟수를 0으로 적지 않고 확인 못 했다고 알린다', async () => {
    const usage = await readUsage({ store: await storeWith(100), accountId: 'acc', bucket: 'blog' });
    const text = usageLines(usage).join('\n');
    assert.match(text, /이 버킷만/);
    assert.match(text, /확인 못 함/);
  });

  test('add 뒤에 사용량을 출력하고, 조회가 실패해도 올리기는 성공으로 끝난다', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'img-usage-'));
    try {
      const photo = path.join(dir, 'a.png');
      await writeFile(photo, await sharp({ create: { width: 10, height: 10, channels: 3, background: '#EBEBD8' } }).png().toBuffer());
      const logs = [];
      const base = { store: new MemoryStore(), publicBase: BASE, contentDirs: [], log: (m) => logs.push(String(m)) };
      const usage = { accountId: 'acc', bucket: 'blog', token: 'tok' };
      assert.equal(await run(['add', 'a', photo], { ...base, usage: { ...usage, client: analytics([op('PutObject', 1)], []) } }), 0);
      assert.match(logs.join('\n'), /Class A.*1회 \/ 1,000,000회/);
      logs.length = 0;
      const failing = { ...base, usage: { ...usage, client: { fetch: async () => new Response('', { status: 403 }) } } };
      assert.equal(await run(['add', 'a', photo], failing), 0);
      assert.match(logs.join('\n'), /사용량 확인 실패: Cloudflare Analytics 403/);
      assert.equal(await run(['usage'], failing), 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
