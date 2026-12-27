# site/ 개발 규칙 (이 파일은 20줄 미만으로 둔다)

Astro 7 정적 블로그. Cloudflare Workers로 배포한다. Node 24 이상(`.nvmrc`).

## 꼭 지킨다
- 끝내기 전에 `npm run verify`를 통과시킨다.
- 공개 저장소다. 초안, 비밀값(`.env`, Cloudflare·GitHub 토큰), 글 이미지를 넣지 않는다. 필요한 값의 이름은 `.env.example`을 본다.
- 색·크기·간격은 `src/styles/tokens.css`의 토큰만 쓴다. 층은 토큰 → base → composite → sections → pages 순서고, 위층은 아래층만 쓴다.
- 화면 글자는 영어(`lang="en"`), 본문은 한국어다. 오류와 안내는 `~요`로 쓰고, WCAG 2.2 AA를 지킨다.
- 주석은 파일 맨 위에 어떤 파일인지 한 줄만 쓴다.

## 어떤 경우 무엇을 읽나
- 화면, 스타일, 오류 문구, 접근성, Worker 응답, 주석: [docs/code.md](docs/code.md)
- 글 머리말, 짧은 글, 글 이미지, 주소, 명령: [docs/content.md](docs/content.md)
- 배포, 댓글 서버, 로그인 키, 알림 설정: [README.md](README.md)
