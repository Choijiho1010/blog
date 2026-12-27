# site/ 개발 규칙

Astro 7 정적 블로그. Cloudflare Workers(정적 파일)로 배포한다.

## 명령
- Node 24 이상(`.nvmrc`)
- `npm run dev`: 개발 서버(샘플 글 포함)
- `npm run verify`: lint → check → build → test → audit → audit:samples. 끝내기 전에 반드시 통과시킨다.
- `npm run audit`: 빌드 결과 검사(HTML 문법, 메타·공유 카드·JSON-LD, 링크, 영어 글자의 `lang`, sitemap·RSS, 무게 예산). 규칙은 `scripts/audit/lib.mjs`
- `npm run build:samples`: 샘플 글을 넣은 빌드(화면 확인용) → `dist-samples/`
- `npm run build:preview`: 초안(`../drafts`)을 넣은 검토용 빌드 → `dist-preview/`
- `npm run img -- --help`: 글 이미지를 R2에 올리고 관리한다. 올린 그림의 가로·세로를 `src/data/image-sizes.json`에 적어 본문 그림에 붙인다(CLS)
- `npm run brand`: 공유 카드·홈 화면 아이콘·favicon.ico를 만든다. `SITE.title`·`tagline`을 바꾸면 다시 돌리고 PNG를 커밋한다

## 층 (위층은 아래층만 쓴다)
1. 토큰: `src/styles/tokens.css`. 모든 색·크기·간격은 여기서 정한다.
2. 기본 부품: `src/components/base/`
3. 조합 부품: `src/components/composite/`
4. 섹션: `src/components/sections/`
5. 화면: `src/pages/`. 섹션을 배치만 한다. 화면 파일에 `<style>`을 쓰지 않는다.

## 스타일 규칙
- 색, 배경, 테두리 색, margin, padding, gap, 모서리, 글자 크기, 글꼴, z-index에는 `var(--…)`만 쓴다. stylelint가 막는다.
- 새 값이 필요하면 `tokens.css`에 토큰부터 만든다. 색은 `light-dark(밝은, 어두운)`으로 정의한다.
- `font` 한 줄 속성은 쓰지 않는다(글자 크기 검사를 피해 가므로 막아 두었다).
- 누르는 곳은 높이 44px(`--size-tap`)를 기본으로 한다. 글줄 안 링크는 예외다.
- 화면 글자(메뉴, 버튼, 섹션 제목)는 영어, 본문은 한국어. 영어 화면 글자에는 `lang="en"`을 붙인다(WCAG 3.1.2, audit가 잡는다).
- 새 부품을 만들면 `/styleguide`(`src/pages/styleguide.astro`)에 실제 부품으로 넣는다.

## 오류와 접근성
- WCAG 2.2 AA를 지킨다.
- 오류, 입력 안내, 빈 화면 안내는 `~요`로 쓴다. 글 본문의 말투와 다르다.
- 오류는 누른 자리 바로 옆에 `role="alert"`로 띄우고, 무엇이 안 됐는지와 할 일을 `~요`로 쓴다. 입력칸이면 `aria-describedby`로 잇는다. 쓰던 글은 지우지 않는다.
- 서버 문장과 상태 코드를 독자 화면에 내지 않는다. 콘솔에만 남긴다. 댓글 문구는 `src/lib/comment-errors.ts`에 있다.
- 여러 줄을 쓰는 칸은 Enter가 줄바꿈, ⌘/Ctrl+Enter가 게시다. 삭제 확인은 `window.confirm` 대신 `<dialog>`로 묻는다.
- Worker 오류는 맞는 상태 코드와 `{ error }`로 답한다. 비밀값과 내부 오류 내용을 넣지 않는다.

## 주석
- 파일 맨 위에 어떤 파일인지 한 줄만 쓴다. 그 밖의 주석은 쓰지 않는다.
- 결정 번호, 이유, 근거, 설정 방법은 주석에 쓰지 않는다. 이유와 근거는 이 저장소 밖 기록에, 설정 방법은 `README.md`에 둔다.
- 예외: 도구가 읽는 지시 주석(`@ts-check`, `@type`, `stylelint-disable`, `html-validate-disable-next`, 액션 SHA 옆 `# vX.Y.Z`)

## 글
- 공개 글: `src/content/posts/<slug>.md`. 머리말 규칙: `src/content.config.ts`
- 초안은 이 저장소에 넣지 않는다. 공개 저장소라 누구나 읽을 수 있다.
- 짧은 글은 머리말에 `format: note`를 넣는다. 홈의 Log와 `/log/`에 본문째 나오고, `/posts/` 목록에는 나오지 않는다. 이 칸의 이름, 글에 붙는 표시, 주소는 `src/config/site.ts`의 `NOTE_LANE`에 있고 목록 화면은 `src/pages/log/index.astro`다. 주소는 긴 글과 같은 `/posts/<slug>/`다.
  - 공백·코드를 뺀 본문이 700자(`src/lib/notes.ts`의 `NOTE_MAX_CHARS`)를 넘거나 제목 줄(`#`)·각주가 있으면 목록에는 요약만 나온다.
- `sample: true` 글은 화면 확인용이다. 공개 빌드에는 들어가지 않는다(`SAMPLES=1`일 때만).
- 글 이미지는 저장소에 넣지 않고 R2에 올린다(`npm run img`). 사이트 전체에 쓰는 작은 파일만 `public/`에 둔다.

## 주소
- 모든 주소는 끝에 `/`가 붙는다(`trailingSlash: 'always'`).
- 글 `/posts/<slug>/`, 짧은 글 목록 `/log/`, 카테고리 `/categories/<id>/`, 태그 `/tags/<태그>/`

## 비밀값
- `.env`(이미지 스크립트 키)와 Cloudflare·GitHub 토큰은 커밋하지 않는다. 값이 필요하면 `.env.example`을 본다.
