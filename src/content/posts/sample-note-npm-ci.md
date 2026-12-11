---
title: npm ci가 느릴 때
description: CI에서 설치가 2분씩 걸려서 캐시 설정부터 다시 봤다. 캐시 키에 잠금 파일 해시가 빠져 있었다.
date: 2026-12-05T21:40:00+09:00
category: tech
format: note
tags: []
sample: true
---

> 화면 확인용 샘플 글이다. 공개하기 전에 지운다.

CI에서 `npm ci`가 2분씩 걸려서 캐시 설정부터 다시 봤는데, 캐시 키에 잠금 파일 해시가 빠져 있어서 매번 새로 받고 있었다.

```yaml
key: npm-${{ hashFiles('package-lock.json') }}
```

키를 고치고 나니 20초로 줄었다. 다음부터는 느려지면 캐시가 실제로 맞았는지부터 로그에서 확인해야겠다.
