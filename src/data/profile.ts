/** 홈과 About의 소개 내용 */
import { INCLUDE_SAMPLES } from '~/config/site';

export const PROFILE = {
  homeLine: '코드를 쓰고, 그날 배운 걸 여기에 적어 둔다.',
  homeIntro:
    'AI로 코드를 짜는 개발자다. 문제가 생기면 끝까지 따라가 보는 편이고, 따라간 길은 잊어버리기 전에 여기에 글로 남겨 둔다. 가끔은 개발과 상관없는 하루도 적는다.',
  role: 'AI로 코드를 짜는 개발자입니다',
  aboutIntro: [
    '문제가 생기면 끝까지 따라가 보는 편입니다. 왜 느린지, 왜 깨졌는지를 숫자로 확인하기 전까지는 고쳤다고 생각하지 않습니다.',
    '응용수학을 전공하고 통계학 석사를 마쳤습니다. 지금은 AI와 함께 코드를 짜고, 일하면서 배운 건 이 블로그에 글로 남깁니다.',
  ],
  howIWrite:
    '이 블로그의 글은 제 경험과 메모에서 시작합니다. 그 내용을 바탕으로 AI(Claude)가 초안을 쓰고, 제가 읽고 고친 뒤 직접 공개합니다. 제가 겪지 않은 일은 쓰지 않습니다.',
  character: '',
  characterAlt: '내 캐릭터',
} as const;

export const CHARACTER: string = PROFILE.character || (INCLUDE_SAMPLES ? '/samples/character.svg' : '');
