---
title: 블로그를 테마 없이 처음부터 짜기로 했다
description: 테마로 시작하면 빨랐겠지만, 그러면 결국 남의 블로그처럼 보일 것 같았다. 디자인 토큰부터 직접 정한 이야기다.
date: 2026-12-08
category: tech
tags: [astro, ai-engineering]
repo: Choijiho1010/blog/src/styles
hook:
  type: comic
  title: TTL 0초 사건을 8컷으로
  panels:
    - { src: /samples/comic-1.svg, alt: 배포 뒤에 알람이 울린다 }
    - { src: /samples/comic-2.svg, alt: DB부터 의심한다 }
    - { src: /samples/comic-3.svg, alt: 쿼리 로그를 뒤진다 }
    - { src: /samples/comic-4.svg, alt: 느린 쿼리는 하나도 없다 }
    - { src: /samples/comic-5.svg, alt: 캐시 설정을 연다 }
    - { src: /samples/comic-6.svg, alt: ttl이 0으로 들어가 있다 }
    - { src: /samples/comic-7.svg, alt: 이름에 단위를 붙이기로 한다 }
    - { src: /samples/comic-8.svg, alt: ttlSeconds 30으로 고친다 }
sample: true
---

> 화면 확인용 샘플 글이다. 공개하기 전에 지운다.

테마로 시작하면 하루 만에 블로그를 열 수 있었다. 그런데 테마로 시작한 블로그는 결국 남의 블로그처럼 보였고, 고칠수록 테마와 내 코드가 섞여서 어디까지가 내 것인지 알 수 없게 됐다.

## 토큰부터 정했다

색, 글자 크기, 간격을 먼저 정하고 부품은 그 이름으로만 스타일을 쓰게 했다. 예를 들어 버튼은 `padding: 14px`가 아니라 `padding: var(--space-4)`를 쓴다.

```css
/* tokens.css */
:root {
  --color-bg: light-dark(#F5F5EB, #171A12);
  --space-4: 16px;
  --radius-md: 14px;
}
```

토큰 밖의 값을 쓰면 검사에서 막힌다. AI가 그럴듯한 숫자를 바로 넣는 실수를 자주 하기 때문이다.

```ts
// stylelint.config.mjs 일부
export default {
  plugins: ['stylelint-declaration-strict-value'],
  rules: {
    'scale-unlimited/declaration-strict-value': [['/color$/', '/^padding/'], { expandShorthand: true }],
  },
};
```

### 정한 것들

| 항목 | 값 |
|---|---|
| 본문 글꼴 | Noto Sans KR |
| 코드 글꼴 | JetBrains Mono |
| 팔레트 | 올리브 4색 |

- 밝은 모드와 어두운 모드를 `light-dark()` 하나로 정의한다
- 부품은 토큰만 쓴다
  - 화면은 부품을 배치만 한다

![샘플 그림: ttl이 0으로 들어가 있다](/samples/comic-6.svg)

## 다음에 할 일

검사를 PR 필수 단계로 걸고, 규칙을 어긴 코드는 배포되지 않게 할 생각이다. 자세한 결정은 [스타일가이드](/styleguide/)에 모아 두었다.
