/** 사이트 전체 설정(공개해도 되는 값만) */
export const SITE = {
  name: '최지호',
  nickname: 'Jotter',
  title: '최지호',
  tagline: '붙잡아 둔 기록',
  description: '빠르게 흘러가는 세상에서 붙잡아 둘 것들을 남기는 저장소입니다.',
  lang: 'ko',
  locale: 'ko_KR',
  repo: 'Choijiho1010/blog',
} as const;

export const OG_IMAGE = {
  src: '/og/default.png',
  width: 1200,
  height: 630,
  alt: `${SITE.title} · ${SITE.tagline}`,
} as const;

export const NAV = [
  { label: 'Posts', href: '/posts/' },
  { label: 'Projects', href: '/projects/' },
  { label: 'About', href: '/about/' },
] as const;

export const NOTE_LANE = { label: 'Log', tag: 'Log', href: '/log/' } as const;

export const LINKS = {
  resume: '',
  github: 'https://github.com/Choijiho1010',
  email: 'hello@choijiho.com',
  linkedin: '',
  rss: '/rss.xml',
} as const;

export const GISCUS = {
  repo: 'Choijiho1010/blog',
  repoId: '',
  category: 'Comments',
  categoryId: '',
} as const;

export const ANALYTICS = {
  cloudflareToken: process.env.PUBLIC_CF_BEACON_TOKEN ?? '',
} as const;

export const IS_PREVIEW = process.env.PREVIEW === '1';

export const REVIEW_NAV = { label: 'Review', href: '/review/' } as const;

export const COMMENTS = {
  enabled: IS_PREVIEW,
  maxLength: 1000,
} as const;

export const NOTIFY = {
  enabled: IS_PREVIEW,
  maxEmail: 254,
} as const;

export const INCLUDE_SAMPLES = import.meta.env.DEV || process.env.SAMPLES === '1';
