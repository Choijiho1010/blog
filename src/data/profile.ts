/** 홈과 About의 소개 내용 */
import { INCLUDE_SAMPLES } from '~/config/site';
import { TBD } from '~/data/placeholder';

export const PROFILE = {
  homeLine: TBD,
  characterLine: TBD,
  nicknameNote: '메모하는 작은 수첩(jotter)에 J(지호)와 otter(수달)를 겹친 이름',
  nicknameAbout: 'Jotter는 메모하는 작은 수첩(jotter)이라는 영어 낱말에 J(지호)와 otter(수달)를 겹친 이름입니다. 블로그에서는 수달 캐릭터가 저를 대신합니다.',
  homeIntro: TBD,
  role: TBD,
  aboutIntro: [TBD],
  howIWrite: TBD,
  character: 'https://img.choijiho.com/posts/profile/jotter-otter-888d009133.webp',
  characterAlt: '수달 캐릭터 Jotter. 동그란 안경에 청록 후드티를 입고 노트북과 커피를 든 수달',
} as const;

export const CHARACTER: string = PROFILE.character || (INCLUDE_SAMPLES ? '/samples/character.svg' : '');
