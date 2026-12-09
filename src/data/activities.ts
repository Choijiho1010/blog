/** Activities, Education 내용 */
export interface Row {
  period: string;
  title: string;
  detail: string;
  href?: string;
}

export const ACTIVITIES: Row[] = [
  { period: '2026.12', title: '이 블로그를 직접 만들었습니다', detail: '디자인 시스템과 배포까지 직접 짰습니다' },
  { period: '2026.01 – 2026.06', title: 'SKALA 3기', detail: '수료' },
];

export const EDUCATION: Row[] = [
  { period: '2024.03 – 2026.02', title: '고려대학교 통계학과', detail: '석사' },
  { period: '2018.03 – 2024.02', title: '경희대학교 응용수학과', detail: '학사' },
];

export const OUTSIDE_WORK = '일 밖의 이야기는 Diary에 적습니다.';
