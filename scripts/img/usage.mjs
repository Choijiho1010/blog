/** R2 사용량을 조회해 무료 한도와 비교하는 함수. 명령 처리는 cli.mjs가 한다. */
export const FREE_TIER = Object.freeze({ storage: 10e9, classA: 1_000_000, classB: 10_000_000 });

export const WINDOW_DAYS = 30;

export const WARN_RATIO = 0.8;

const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';

const CLASS_A = new Set([
  'ListBuckets',
  'PutBucket',
  'ListObjects',
  'PutObject',
  'CopyObject',
  'CompleteMultipartUpload',
  'CreateMultipartUpload',
  'LifecycleStorageTierTransition',
  'ListMultipartUploads',
  'UploadPart',
  'UploadPartCopy',
  'ListParts',
  'PutBucketEncryption',
  'PutBucketCors',
  'PutBucketLifecycleConfiguration',
]);
const CLASS_B = new Set([
  'HeadBucket',
  'HeadObject',
  'GetObject',
  'UsageSummary',
  'GetBucketEncryption',
  'GetBucketLocation',
  'GetBucketCors',
  'GetBucketLifecycleConfiguration',
]);
const FREE = new Set(['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload']);

const QUERY = `query R2Usage($account: string!, $start: Time, $end: Time) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { requests }
        dimensions { actionType }
      }
      r2StorageAdaptiveGroups(limit: 10000, filter: { datetime_geq: $start, datetime_leq: $end }, orderBy: [datetime_DESC]) {
        max { payloadSize metadataSize }
        dimensions { bucketName datetime }
      }
    }
  }
}`;

/**
 * @param {{ accountId: string, token: string, client?: { fetch: typeof fetch }, now?: Date }} options
 */
export async function fetchAnalytics({ accountId, token, client = globalThis, now = new Date() }) {
  const start = new Date(now.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const res = await client.fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { account: accountId, start: start.toISOString(), end: now.toISOString() } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Cloudflare Analytics ${res.status}`);
  const { data, errors } = await res.json();
  if (errors?.length) throw new Error(`Cloudflare Analytics: ${errors.map((e) => e.message).join('; ').slice(0, 300)}`);
  const account = data?.viewer?.accounts?.[0];
  if (!account) throw new Error('Cloudflare Analytics: 계정을 찾지 못했다(계정 ID와 토큰 권한 확인)');
  return { operations: account.r2OperationsAdaptiveGroups, storage: account.r2StorageAdaptiveGroups };
}

export function countOperations(groups) {
  const total = { classA: 0, classB: 0, unknown: [] };
  for (const { sum, dimensions } of groups) {
    const { actionType } = dimensions;
    if (FREE.has(actionType)) continue;
    if (CLASS_B.has(actionType)) total.classB += sum.requests;
    else total.classA += sum.requests;
    if (!CLASS_A.has(actionType) && !CLASS_B.has(actionType)) total.unknown.push(actionType);
  }
  return total;
}

export function latestStorage(groups) {
  const latest = new Map();
  for (const { max, dimensions } of groups) {
    const seen = latest.get(dimensions.bucketName);
    if (seen && seen.datetime >= dimensions.datetime) continue;
    latest.set(dimensions.bucketName, { datetime: dimensions.datetime, bytes: max.payloadSize + max.metadataSize });
  }
  return new Map([...latest].map(([bucket, { bytes }]) => [bucket, bytes]));
}

/**
 * @param {{ store: { list: (prefix: string) => Promise<{ size: number }[]> }, accountId: string, bucket: string, token?: string, client?: { fetch: typeof fetch }, now?: Date }} options
 */
export async function readUsage({ store, accountId, bucket, token, client, now }) {
  const bucketBytes = (await store.list('')).reduce((sum, o) => sum + o.size, 0);
  if (!token) return { storage: bucketBytes };
  const analytics = await fetchAnalytics({ accountId, token, client, now });
  const buckets = latestStorage(analytics.storage).set(bucket, bucketBytes);
  return { storage: [...buckets.values()].reduce((sum, bytes) => sum + bytes, 0), ...countOperations(analytics.operations) };
}

function bytesText(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}MB`;
  return `${(n / 1e3).toFixed(1)}KB`;
}

const countText = (n) => `${n.toLocaleString('en-US')}회`;

function percentText(ratio) {
  if (ratio > 0 && ratio < 0.0001) return '0.01% 미만';
  return `${(ratio * 100).toFixed(2)}%`;
}

function line(label, used, limit, text) {
  const ratio = used / limit;
  const mark = ratio > 1 ? '  [한도 초과]' : ratio >= WARN_RATIO ? '  [주의]' : '';
  return `  ${label}: ${text(used)} / ${text(limit)} (${percentText(ratio)})${mark}`;
}

export function usageLines(usage) {
  if (usage.classA === undefined) {
    return [
      'R2 사용량(이 버킷만)',
      line('저장 용량', usage.storage, FREE_TIER.storage, bytesText),
      '  Class A·B 횟수: 확인 못 함(.env에 CF_ANALYTICS_TOKEN이 없다)',
    ];
  }
  const lines = [
    `R2 사용량(계정 전체, 횟수는 최근 ${WINDOW_DAYS}일)`,
    line('저장 용량', usage.storage, FREE_TIER.storage, bytesText),
    line('Class A(올리기·목록)', usage.classA, FREE_TIER.classA, countText),
    line('Class B(읽기)', usage.classB, FREE_TIER.classB, countText),
  ];
  if (usage.unknown.length) lines.push(`  분류를 모르는 요청은 Class A로 셌다: ${usage.unknown.join(', ')}`);
  lines.push('  횟수는 집계가 늦을 수 있어 방금 한 요청은 빠질 수 있다.');
  return lines;
}
