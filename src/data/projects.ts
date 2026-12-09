/** 프로젝트 목록 */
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
    description: 'Astro로 처음부터 짜고, 디자인 시스템도 직접 만들었다.',
    href: '/styleguide/',
    tone: 'solid',
    featured: true,
    stack: ['Astro', 'CSS 변수', 'Cloudflare Workers'],
  },
];
