/** coverGlyph 검사 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverGlyph } from './cover.ts';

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
