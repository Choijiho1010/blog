/** showsInFull, noteLength 검사 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOTE_MAX_CHARS, noteLength, showsInFull } from './notes.ts';

test('짧은 글은 본문째 보여 준다', () => {
  assert.equal(showsInFull('아침부터 비가 왔다.\n\n나가려던 계획을 접었다.'), true);
});

test('길이는 공백, 기호, 코드를 빼고 센다', () => {
  assert.equal(noteLength('가 나  다\n\n- 라'), 4);
  assert.equal(noteLength('가 `npm ci` 나\n\n```sh\nnpm ci\n```\n'), 2);
  assert.equal(noteLength('[글 목록](/posts/)을 본다'), 6);
});

test('기준 길이까지는 본문째, 넘으면 요약만 보여 준다', () => {
  assert.equal(showsInFull('가'.repeat(NOTE_MAX_CHARS)), true);
  assert.equal(showsInFull('가'.repeat(NOTE_MAX_CHARS + 1)), false);
});

test('코드는 길이에 넣지 않는다', () => {
  const code = `\`\`\`sh\n${'echo long\n'.repeat(200)}\`\`\``;
  assert.equal(showsInFull(`한 줄이다.\n\n${code}\n`), true);
});

test('제목 줄이나 각주가 있으면 요약만 보여 준다', () => {
  assert.equal(showsInFull('앞 문단\n\n## 소제목\n\n뒤 문단'), false);
  assert.equal(showsInFull('본문이다.[^1]\n\n[^1]: 각주'), false);
});

test('코드 안의 # 줄은 제목으로 보지 않는다', () => {
  assert.equal(showsInFull('설치한다.\n\n```sh\n# 주석\nnpm ci\n```\n'), true);
});
