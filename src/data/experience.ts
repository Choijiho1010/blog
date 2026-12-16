/** 경력 내용 */
export interface Job {
  company: string;
  period: string;
  team: string;
  summary: string;
  highlights: string[];
  stack: string[];
}

export const EXPERIENCE: Job[] = [];
