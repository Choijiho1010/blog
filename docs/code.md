# 코드 규칙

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
