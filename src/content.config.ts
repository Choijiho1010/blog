import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { CATEGORY_IDS } from './data/categories';
import { TAG_PATTERN } from './data/tags';

const postSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  date: z.coerce.date(),
  updated: z.coerce.date().optional(),
  category: z.enum(CATEGORY_IDS),
  format: z.enum(['post', 'note']).default('post'),
  tags: z.array(z.string().regex(TAG_PATTERN, '태그는 영어 소문자 kebab-case로 쓴다')).default([]),
  repo: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?$/, 'repo는 owner/repo 또는 owner/repo/폴더 형식이다')
    .optional(),
  hook: z
    .discriminatedUnion('type', [
      z.object({ type: z.literal('shorts'), youtubeId: z.string().min(1), title: z.string().min(1) }),
      z.object({ type: z.literal('longform'), youtubeId: z.string().min(1), title: z.string().min(1) }),
      z.object({
        type: z.literal('comic'),
        title: z.string().min(1).optional(),
        panels: z.array(z.object({ src: z.string().min(1), alt: z.string().min(1) })).min(1).max(12),
      }),
    ])
    .optional(),
  pinned: z.boolean().default(false),
  draft: z.boolean().default(false),
  sample: z.boolean().default(false),
});

const posts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
  schema: postSchema,
});

const drafts = defineCollection({
  loader:
    process.env.PREVIEW === '1'
      ? glob({ pattern: '[!_]*.md', base: process.env.DRAFTS_DIR ?? '../drafts' })
      : { name: 'no-drafts', load: async () => {} },
  schema: postSchema,
});

export const collections = { posts, drafts };
