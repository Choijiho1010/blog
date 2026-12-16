/** Activities, Education 내용 */
import { TBD } from '~/data/placeholder';

export interface Row {
  period: string;
  title: string;
  detail: string;
  href?: string;
}

export const ACTIVITIES: Row[] = [
  { period: '2026.12', title: TBD, detail: '' },
  { period: '2026.01 – 2026.06', title: 'SKALA 3기', detail: '수료' },
];

export const EDUCATION: Row[] = [
  { period: '2024.03 – 2026.02', title: '고려대학교 통계학과', detail: '석사' },
  { period: '2018.03 – 2024.02', title: '경희대학교 응용수학과', detail: '학사' },
];

export const OUTSIDE_WORK = TBD;
