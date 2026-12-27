# 글, 주소, 명령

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

## 명령
- Node 24 이상(`.nvmrc`)
- `npm run dev`: 개발 서버(샘플 글 포함)
- `npm run verify`: lint → check → build → test → audit → audit:samples. 끝내기 전에 반드시 통과시킨다.
- `npm run audit`: 빌드 결과 검사(HTML 문법, 메타·공유 카드·JSON-LD, 링크, 영어 글자의 `lang`, sitemap·RSS, 무게 예산). 규칙은 `scripts/audit/lib.mjs`
- `npm run build:samples`: 샘플 글을 넣은 빌드(화면 확인용) → `dist-samples/`
- `npm run build:preview`: 초안(`../drafts`)을 넣은 검토용 빌드 → `dist-preview/`
- `npm run img -- --help`: 글 이미지를 R2에 올리고 관리한다. 올린 그림의 가로·세로를 `src/data/image-sizes.json`에 적어 본문 그림에 붙인다(CLS)
- `npm run brand`: 공유 카드·홈 화면 아이콘·favicon.ico를 만든다. `SITE.title`·`tagline`을 바꾸면 다시 돌리고 PNG를 커밋한다
