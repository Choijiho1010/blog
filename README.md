<div align="center">
  <h1>choijiho.com</h1>
  <p>붙잡아 둔 기록</p>
  <p>
    <a href="https://choijiho.com">Blog</a> ·
    <a href="https://choijiho.com/styleguide/">Styleguide</a> ·
    <a href="https://choijiho.com/rss.xml">RSS</a>
  </p>
  <p>
    <a href="https://github.com/Choijiho1010/blog/actions/workflows/ci.yml"><img src="https://github.com/Choijiho1010/blog/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="https://github.com/Choijiho1010/blog/actions/workflows/deploy.yml"><img src="https://github.com/Choijiho1010/blog/actions/workflows/deploy.yml/badge.svg" alt="Deploy"></a>
    <img src="https://img.shields.io/badge/Astro-7-BC52EE?logo=astro&amp;logoColor=white" alt="Astro 7">
    <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&amp;logoColor=white" alt="Cloudflare Workers">
  </p>
</div>

[choijiho.com](https://choijiho.com) 블로그의 소스 코드입니다. Astro로 만든 정적 사이트이고, Cloudflare Workers에 배포합니다.

## 기술 스택

| 영역 | 사용 |
|---|---|
| 프레임워크 | [Astro](https://astro.build) 7 |
| 스타일 | CSS + 디자인 토큰, stylelint |
| 배포 | GitHub Actions → Cloudflare Workers(정적 파일) |
| 검토 사이트 | Cloudflare Workers + Cloudflare Access |
| 이미지 | Cloudflare R2 |
| 검사 | `astro check`, `node --test`, html-validate, audit 스크립트 |

디자인 토큰과 부품은 [`/styleguide/`](https://choijiho.com/styleguide/)에서 볼 수 있습니다.

## 로컬에서 실행

Node 24 이상이 필요합니다.

```bash
nvm use
npm ci
npm run dev
```

개발 서버에는 화면 확인용 샘플 글이 함께 나옵니다. 공개 빌드에는 들어가지 않습니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (샘플 글 포함) |
| `npm run build` | 공개 빌드 → `dist/` |
| `npm run build:samples` | 샘플 글을 넣은 빌드 → `dist-samples/` |
| `npm run verify` | lint → check → build → test → audit → audit:samples |
| `npm run audit` | 빌드 결과 검사: HTML 문법, 메타·공유 카드·구조화 데이터, 링크, sitemap·RSS, 페이지 무게 |
| `npm run audit:samples` | 샘플 글을 넣고 빌드해서 같은 검사(글 페이지 틀까지) |
| `npm run img -- --help` | 글 이미지를 R2에 올리고 관리 (크기 목록 `src/data/image-sizes.json`도 갱신) |
| `npm run brand` | 공유 카드 그림, 홈 화면 아이콘, favicon.ico 만들기 (이름을 바꾸면 다시 돌린다) |

## 구조

```
src/
  styles/tokens.css        디자인 토큰 (색은 light-dark()로 밝은·어두운 모드)
  components/base/         기본 부품
  components/composite/    조합 부품
  components/sections/     섹션
  pages/                   화면 (섹션 배치만)
  content/posts/           글 (Markdown)
  data/                    경력·프로젝트 등 About 페이지 데이터
worker/                    검토 사이트 Worker (Access 확인, Publish → PR)
scripts/audit/             빌드 결과 검사
scripts/img/               R2 이미지 스크립트
scripts/brand/             사이트 그림 만들기
.github/workflows/         PR 검사(verify), 배포(deploy)
```

## 배포 설정

`main`에 머지되면 GitHub Actions가 Cloudflare Workers로 배포합니다. 대시보드의 Git 연동은 켜지 않습니다.

| 위치 | 이름 | 값 |
|---|---|---|
| GitHub Secrets | `CLOUDFLARE_API_TOKEN` | Workers 편집 권한만 준 토큰 |
| GitHub Secrets | `CLOUDFLARE_ACCOUNT_ID` | |
| GitHub Variables | `SITE_URL` | `https://choijiho.com` (canonical, sitemap, RSS 주소). 없으면 배포를 멈춘다 |
| GitHub Variables | `PUBLIC_CF_BEACON_TOKEN` | Cloudflare Web Analytics 토큰(선택) |
| 브랜치 보호 | `main` | 필수 검사 `verify`, 자동 머지 허용 |

도메인은 `choijiho.com`(Cloudflare Registrar)입니다. 공개 사이트는 `choijiho.com`, 검토 사이트는 `preview.choijiho.com`에 연결합니다(`wrangler*.jsonc`의 `routes`). 글 이미지는 R2 버킷의 사용자 지정 도메인 `img.choijiho.com`으로 연결합니다.

검토 사이트(Cloudflare Access 뒤):

```bash
npm run build:preview && npx wrangler deploy -c wrangler.preview.jsonc
npx wrangler secret put GITHUB_TOKEN -c wrangler.preview.jsonc
```

- `GITHUB_TOKEN`은 이 저장소 하나에만 Contents·Pull requests 쓰기 권한을 준 fine-grained 토큰입니다.
- 글 이미지(`npm run img`)를 쓰려면 `.env.example`을 `.env`로 복사해 채웁니다. R2 API 토큰은 그 버킷의 Object Read & Write 권한만 줍니다.
- `CF_ANALYTICS_TOKEN`은 R2 사용량 조회용 토큰입니다. Cloudflare API 토큰의 Custom token에서 Account → Account Analytics → Read 권한만 줍니다. 그림을 올리거나 바꾸면 사용량을 무료 한도와 비교해 출력하고, `npm run img -- usage`로 따로 볼 수 있습니다.
- `npm run brand`는 이 컴퓨터의 한글 글꼴(macOS: Apple SD Gothic Neo)로 그립니다. CI에는 한글 글꼴이 없을 수 있어서 빌드 때 만들지 않고, 결과 PNG를 커밋합니다.

## 라이선스

정하지 않았습니다. 코드와 글의 권리는 작성자에게 있습니다.
