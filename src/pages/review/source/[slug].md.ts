/** 초안 원문(머리말 포함)을 내보내는 주소 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { APIContext, GetStaticPaths } from 'astro';
import { getReviewItems, type ReviewItem } from '~/lib/review';

export const getStaticPaths = (async () => {
  const items = await getReviewItems();
  return items.map((item) => ({ params: { slug: item.slug }, props: { item } }));
}) satisfies GetStaticPaths;

export async function GET({ props }: APIContext<{ item: ReviewItem }>) {
  const text = await readFile(path.resolve(props.item.filePath), 'utf8');
  return new Response(text, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
