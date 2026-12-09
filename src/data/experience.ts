/** 경력 내용 */
export interface Job {
  company: string;
  period: string;
  team: string;
  summary: string;
  highlights: string[];
  stack: string[];
}

export const EXPERIENCE: Job[] = [
  {
    company: 'Ackerton Technology Services',
    period: '2026.07 – 현재',
    team: 'SK AX Enterprise AX팀 파견 근무 · AI Dev Tool 개발',
    summary: 'AI Dev Tool을 개발한다.',
    highlights: [],
    stack: [],
  },
];
