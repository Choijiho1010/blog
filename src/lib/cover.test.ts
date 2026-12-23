/** 표지 그림과 글자 검사 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverGlyph, firstImage } from './cover.ts';

test('제목의 첫 글자를 고른다', () => {
  assert.equal(coverGlyph('비 오는 날, 읽다 만 책'), '비');
  assert.equal(coverGlyph('올해 세운 목표 세 개를 채점했다'), '올');
});

test('기호와 공백은 건너뛴다', () => {
  assert.equal(coverGlyph('  "따옴표"로 시작하는 제목'), '따');
  assert.equal(coverGlyph('`npm ci`가 느릴 때'), 'N');
  assert.equal(coverGlyph('3년 회고'), '3');
});

test('글자가 없으면 빈 문자열이다', () => {
  assert.equal(coverGlyph('…'), '');
  assert.equal(coverGlyph(''), '');
});

test('본문의 첫 그림을 고른다', () => {
  assert.equal(firstImage('글\n\n![가](https://img.example.com/a.webp)\n\n![나](https://img.example.com/b.webp)'), 'https://img.example.com/a.webp');
  assert.equal(firstImage('![가](/a.png "제목")'), '/a.png');
});

test('코드 안의 그림 문법은 건너뛴다', () => {
  assert.equal(firstImage('```md\n![가](https://img.example.com/a.webp)\n```\n\n![나](https://img.example.com/b.webp)'), 'https://img.example.com/b.webp');
  assert.equal(firstImage('`![가](https://img.example.com/a.webp)`처럼 쓴다'), undefined);
});

test('그림이 없으면 undefined다', () => {
  assert.equal(firstImage('[링크](https://example.com)만 있다'), undefined);
  assert.equal(firstImage(''), undefined);
});
