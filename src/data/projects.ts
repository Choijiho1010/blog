/** 프로젝트 목록 */
import { TBD } from '~/data/placeholder';

export interface Project {
  name: string;
  mark: string;
  description: string;
  href: string;
  tone: 'solid' | 'mid';
  featured: boolean;
  stack: string[];
}

export const PROJECTS: Project[] = [
  {
    name: '이 블로그',
    mark: 'blog',
    description: TBD,
    href: '/styleguide/',
    tone: 'solid',
    featured: true,
    stack: ['Astro', 'CSS 변수', 'Cloudflare Workers'],
  },
];
