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
worker/                    Worker (site.mjs: 운영 댓글, preview.mjs: 검토 사이트의 Access 확인, Publish → PR)
scripts/audit/             빌드 결과 검사
scripts/img/               R2 이미지 스크립트
scripts/brand/             사이트 그림 만들기
scripts/comments/          한 사람의 정보를 모두 지우는 SQL 만들기
scripts/notify/            브라우저 푸시용 VAPID 키 만들기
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

댓글(검토 사이트는 D1 `blog-comments-preview`, 운영 사이트는 `blog-comments`):

```bash
npx wrangler d1 migrations apply blog-comments-preview --remote -c wrangler.preview.jsonc
openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET -c wrangler.preview.jsonc
npx wrangler secret put NAVER_CLIENT_ID -c wrangler.preview.jsonc
npx wrangler secret put NAVER_CLIENT_SECRET -c wrangler.preview.jsonc
npx wrangler secret put GOOGLE_CLIENT_ID -c wrangler.preview.jsonc
npx wrangler secret put GOOGLE_CLIENT_SECRET -c wrangler.preview.jsonc
npx wrangler secret put GH_OAUTH_CLIENT_ID -c wrangler.preview.jsonc
npx wrangler secret put GH_OAUTH_CLIENT_SECRET -c wrangler.preview.jsonc
```

- 운영 사이트에는 같은 명령을 `-c wrangler.preview.jsonc` 없이, DB 이름은 `blog-comments`로 실행합니다. 지금 필요한 값은 `SESSION_SECRET`, `GH_OAUTH_CLIENT_ID`, `GH_OAUTH_CLIENT_SECRET`입니다. 검토 사이트와 다른 값을 씁니다.
- 새 댓글을 Slack으로 받으려면 Slack 앱의 Incoming Webhook 주소를 `npx wrangler secret put SLACK_WEBHOOK_URL`로 등록합니다. 값이 없으면 알림을 보내지 않습니다. 글 제목과 링크만 보내고, 쓴 사람과 내용은 보내지 않습니다.
- 댓글을 화면에서 숨기려면 `src/config/site.ts`의 `COMMENTS.enabled`를 `false`로 바꿉니다. 저장된 댓글은 그대로 남습니다.
- 저장하는 정보, 쿠키, 로그인 서비스, 맡기는 곳이 바뀌면 `/privacy/`(`src/components/sections/PrivacyPolicy.astro`)도 같이 고치고 시행일을 바꿉니다.
- 댓글을 삭제하면 본문과 좋아요를 DB에서 바로 지웁니다. 답글이 남아 있으면 쓴 사람 정보를 뗀 빈 자리만 남기고, 마지막 답글까지 지우면 그 줄도 지웁니다. D1 Time Travel에는 무료 요금제 7일, 유료 요금제 30일 동안 이전 상태가 남습니다.
- 정보를 모두 지워 달라는 요청을 받으면 `https://api.github.com/users/<이름>`의 `id`로 사용자 번호를 찾아 `node scripts/comments/erase-user.mjs github:<번호> > erase.sql`로 SQL을 만들고, 내용을 확인한 뒤 `npx wrangler d1 execute blog-comments --remote --file erase.sql`로 실행합니다. 되돌릴 수 없습니다.
- 로그인 콜백 주소는 `https://<도메인>/api/auth/<naver|google|github>/callback`입니다.
- 받는 정보: 네이버 별명·프로필 사진, 구글 `openid profile`(이름·사진), GitHub 공개 프로필(이름·사진). 이메일은 받지 않습니다. 사진은 주소만 저장하고, 방문자 브라우저가 각 서비스 서버에서 직접 받아 옵니다.
- 네이버 프로필 사진은 정보 제공에 동의한 회원만 받습니다. 네이버 개발자 센터 `내 애플리케이션`에서 프로필 사진 항목이 켜져 있는지 확인합니다.
- `COMMENT_OWNER_IDS`(쉼표로 구분, 예: `github:123`)에 넣은 사용자의 댓글에는 작성자 표시가 붙고, 그 사용자는 모든 댓글을 삭제할 수 있습니다.
- 로그인 버튼은 해당 서비스의 ID·Secret과 `SESSION_SECRET`이 모두 있을 때만 보입니다.
- 글 이미지(`npm run img`)를 쓰려면 `.env.example`을 `.env`로 복사해 채웁니다. R2 API 토큰은 그 버킷의 Object Read & Write 권한만 줍니다.
- `CF_ANALYTICS_TOKEN`은 R2 사용량 조회용 토큰입니다. Cloudflare API 토큰의 Custom token에서 Account → Account Analytics → Read 권한만 줍니다. 그림을 올리거나 바꾸면 사용량을 무료 한도와 비교해 출력하고, `npm run img -- usage`로 따로 볼 수 있습니다.
- `npm run brand`는 이 컴퓨터의 한글 글꼴(macOS: Apple SD Gothic Neo)로 그립니다. CI에는 한글 글꼴이 없을 수 있어서 빌드 때 만들지 않고, 결과 PNG를 커밋합니다.

새 글 알림(검토 사이트에서만 켜짐, 이메일은 Buttondown, 브라우저 푸시는 D1 `blog-comments-preview`):

```bash
npx wrangler d1 migrations apply blog-comments-preview --remote -c wrangler.preview.jsonc
node scripts/notify/vapid-key.mjs | npx wrangler secret put VAPID_PRIVATE_KEY -c wrangler.preview.jsonc
npx wrangler secret put BUTTONDOWN_API_KEY -c wrangler.preview.jsonc
```

- 글 아래 구독 칸은 `BUTTONDOWN_API_KEY`가 있으면 이메일 칸을, `VAPID_PRIVATE_KEY`와 `SITE_URL`이 있으면 알림 버튼을 보입니다(브라우저가 푸시를 지원할 때).
- 이메일 구독은 Buttondown의 확인 메일(double opt-in)을 거칩니다. 받는 정보: 이메일 주소. Buttondown 스팸 검사를 위해 방문자 IP를 함께 넘깁니다.
- 푸시 구독은 브라우저가 주는 푸시 주소와 암호화 키만 D1 `push_subscriptions`에 저장합니다. 알림을 끄거나 푸시 서비스가 404·410으로 답하면 지웁니다.
- 공개 버튼으로 새 글을 올리면(고친 글은 빼고) D1 `notify_queue`에 넣습니다. 5분마다 도는 cron이 `SITE_URL`의 글 주소가 열린 뒤 메일과 푸시를 한 번 보내고 결과를 `email_result`, `push_result`에 적습니다. 2일 안에 열리지 않으면 `expired_at`을 적고 보내지 않습니다.
- 메일은 Buttondown API(`status: about_to_send`)로 모든 구독자에게 바로 갑니다. 제목은 글 제목, 본문은 글 설명과 글 링크입니다.
- VAPID 키를 바꾸면 기존 푸시 구독은 모두 쓸 수 없게 됩니다. 구독자가 알림을 다시 켜야 합니다.

## 라이선스

정하지 않았습니다. 코드와 글의 권리는 작성자에게 있습니다.
