#!/usr/bin/env node
/** 글 이미지 관리 명령: npm run img (사용법은 --help) */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  DEFAULTS,
  R2Store,
  contentHash,
  markdownFor,
  objectKey,
  prepareFile,
  publicUrl,
  readContent,
  readSizes,
  referencesTo,
  rewriteReferences,
  safeBaseName,
  toKey,
  writeSizes,
} from './lib.mjs';
import { readUsage, usageLines } from './usage.mjs';

const USAGE = `사용법:
  img add <slug> <파일…> [--max-width ${DEFAULTS.maxWidth}] [--quality ${DEFAULTS.quality}] [--dry-run]
  img ls [slug]
  img replace <주소|키> <파일> [--dry-run]
  img rm <주소|키> [--force] [--dry-run]
  img orphans [--delete --yes] [--dry-run]
  img usage`;

const ENV_KEYS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL'];

export function contextFromEnv(env = process.env, { needStore = true } = {}) {
  const missing = needStore ? ENV_KEYS.filter((k) => !env[k]) : [];
  if (missing.length) throw new Error(`.env에 값이 없다: ${missing.join(', ')} (.env.example 참고)`);
  return {
    publicBase: env.R2_PUBLIC_URL || 'https://img.choijiho.com',
    store: needStore
      ? new R2Store({
          accountId: env.R2_ACCOUNT_ID,
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
          bucket: env.R2_BUCKET,
        })
      : undefined,
    contentDirs: ['src/content/posts', env.DRAFTS_DIR ?? '../drafts'],
    sizesFile: 'src/data/image-sizes.json',
    usage: needStore ? { accountId: env.R2_ACCOUNT_ID, bucket: env.R2_BUCKET, token: env.CF_ANALYTICS_TOKEN } : undefined,
  };
}

const kb = (n) => `${(n / 1024).toFixed(1)}KB`;

/**
 * @returns {Promise<number>}
 */
export async function run(argv, ctx) {
  const log = ctx.log ?? console.log;
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      delete: { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false },
      'max-width': { type: 'string' },
      quality: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command, ...args] = positionals;
  const dryRun = values['dry-run'];
  const tag = dryRun ? '[dry-run] ' : '';
  if (values.help || !command) {
    log(USAGE);
    return command ? 0 : 1;
  }
  const options = {
    maxWidth: values['max-width'] ? Number(values['max-width']) : DEFAULTS.maxWidth,
    quality: values.quality ? Number(values.quality) : DEFAULTS.quality,
  };
  const content = () => readContent(ctx.contentDirs);
  const sizes = ctx.sizesFile ? await readSizes(ctx.sizesFile) : {};
  let sizesChanged = false;
  const setSize = (url, width, height) => {
    if (dryRun || !width || !height) return;
    sizes[url] = [width, height];
    sizesChanged = true;
  };
  const dropSize = (url) => {
    if (dryRun || !(url in sizes)) return;
    delete sizes[url];
    sizesChanged = true;
  };
  async function upload(slug, file) {
    const input = await readFile(file);
    const prepared = await prepareFile(input, file, options);
    const key = objectKey(slug, safeBaseName(file), contentHash(prepared.body), prepared.ext);
    const url = publicUrl(ctx.publicBase, key);
    if (!dryRun) await ctx.store.put(key, prepared.body, prepared.contentType);
    setSize(url, prepared.width, prepared.height);
    const size = prepared.width ? ` ${prepared.width}x${prepared.height}` : '';
    log(`${tag}올림 ${key} (${kb(input.length)} → ${kb(prepared.body.length)}${size})`);
    return { key, url, contentType: prepared.contentType };
  }

  async function reportUsage() {
    if (dryRun || !ctx.usage) return true;
    try {
      const usage = await readUsage({ store: ctx.store, ...ctx.usage });
      log(`\n${usageLines(usage).join('\n')}`);
      return true;
    } catch (error) {
      log(`\nR2 사용량 확인 실패: ${error.message}`);
      return false;
    }
  }

  try {
    switch (command) {
      case 'add': {
        const [slug, ...files] = args;
        if (!slug || files.length === 0) throw new Error('img add <slug> <파일…>');
        const lines = [];
        for (const file of files) {
          const { url, contentType } = await upload(slug, file);
          lines.push(markdownFor(url, contentType));
        }
        log('\n글에 붙일 Markdown:');
        for (const line of lines) log(line);
        await reportUsage();
        return 0;
      }
      case 'ls': {
        const [slug] = args;
        const objects = await ctx.store.list(slug ? `posts/${slug}/` : 'posts/');
        const posts = await content();
        if (objects.length === 0) log('올라간 이미지가 없다.');
        for (const o of objects) {
          const url = publicUrl(ctx.publicBase, o.key);
          const refs = referencesTo(posts, url).map((f) => path.basename(f));
          log(`${url}  ${kb(o.size)}  ${refs.length ? refs.join(', ') : '(쓰는 글 없음)'}`);
        }
        return 0;
      }
      case 'replace': {
        const [target, file] = args;
        if (!target || !file) throw new Error('img replace <주소|키> <파일>');
        const oldKey = toKey(ctx.publicBase, target);
        const slug = oldKey.split('/')[1];
        const oldUrl = publicUrl(ctx.publicBase, oldKey);
        const { key, url } = await upload(slug, file);
        if (key === oldKey) {
          log('내용이 같아서 바꿀 것이 없다.');
          return 0;
        }
        const changed = await rewriteReferences(await content(), oldUrl, url, { dryRun });
        for (const f of changed) log(`${tag}글 수정 ${f}`);
        if (!dryRun) await ctx.store.delete(oldKey);
        dropSize(oldUrl);
        log(`${tag}지움 ${oldKey}`);
        await reportUsage();
        return 0;
      }
      case 'rm': {
        const [target] = args;
        if (!target) throw new Error('img rm <주소|키>');
        const key = toKey(ctx.publicBase, target);
        const refs = referencesTo(await content(), publicUrl(ctx.publicBase, key));
        if (refs.length && !values.force) {
          log(`아직 쓰는 글이 있어서 멈췄다(지우려면 --force):\n${refs.map((f) => `  ${f}`).join('\n')}`);
          return 2;
        }
        if (!dryRun) await ctx.store.delete(key);
        dropSize(publicUrl(ctx.publicBase, key));
        log(`${tag}지움 ${key}`);
        return 0;
      }
      case 'orphans': {
        const posts = await content();
        const orphans = (await ctx.store.list('posts/')).filter((o) => referencesTo(posts, publicUrl(ctx.publicBase, o.key)).length === 0);
        if (orphans.length === 0) {
          log('어느 글에서도 쓰지 않는 이미지가 없다.');
          return 0;
        }
        for (const o of orphans) log(`${publicUrl(ctx.publicBase, o.key)}  ${kb(o.size)}`);
        if (!values.delete) return 0;
        if (!values.yes) {
          log('\n지우려면 --delete --yes 를 함께 쓴다.');
          return 2;
        }
        for (const o of orphans) {
          if (!dryRun) await ctx.store.delete(o.key);
          dropSize(publicUrl(ctx.publicBase, o.key));
          log(`${tag}지움 ${o.key}`);
        }
        return 0;
      }
      case 'usage':
        return (await reportUsage()) ? 0 : 1;
      default:
        log(`모르는 명령: ${command}\n${USAGE}`);
        return 1;
    }
  } finally {
    if (sizesChanged && ctx.sizesFile) {
      await writeSizes(ctx.sizesFile, sizes);
      log(`크기 목록 저장 ${ctx.sizesFile}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const [command] = argv.filter((a) => !a.startsWith('-'));
  const needStore = !(command === 'add' && argv.includes('--dry-run')) && Boolean(command) && !argv.includes('--help') && !argv.includes('-h');
  try {
    const ctx = command && !argv.includes('--help') ? contextFromEnv(process.env, { needStore }) : { contentDirs: [] };
    process.exitCode = await run(argv, ctx);
  } catch (error) {
    console.error(`오류: ${error.message}`);
    process.exitCode = 1;
  }
}
