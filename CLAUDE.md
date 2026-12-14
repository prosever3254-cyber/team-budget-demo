# CLAUDE.md

팀 예산관리: 구글 시트(DB) + Apps Script 웹앱(API) + GitHub Pages(화면). 자세한 내용은 `prd.md`.

## 작업 규칙

1. **작업을 시작하면 `prd.md` → `plan.md` → `status.md` 를 먼저 읽는다.** 지금 몇 단계인지 status.md로 확인하고 시작한다.
2. **구현 전에 plan 확인을 받는다.** plan.md가 승인되지 않았거나, 계획과 다르게 구현해야 하면 먼저 plan.md를 고치고 사용자 확인을 받는다.
3. **단계가 끝나면 `status.md`를 갱신한다.** 상태, 날짜, 남은 사용자 할 일을 적는다. 사용자가 직접 확인해야 끝나는 단계는 '사용자 확인 대기'로 둔다.
4. **가상 데이터만 쓴다.** 실제 부서명·예산·금액·사람 이름·회사 정보를 코드, 시트 초기 데이터, 문서, 커밋에 넣지 않는다. 사용자가 실제 데이터를 주면 쓰지 말고 이유(prd.md 7장)를 설명한다.
5. **비밀값을 파일에 쓰지 않는다.** 비밀번호, API 키, 토큰, 개인 이메일, 시트 ID를 저장소 파일에 넣지 않는다.
   - 예외: `docs/config.js`의 웹앱 주소. 이 주소는 공개될 수밖에 없고 비밀이 아니다(그래서 가상 데이터만 쓴다).
   - "비밀번호로 화면 잠그기" 요청을 받으면 그것이 보안이 아님을 먼저 알린다.
6. **모르면 묻는다.** 요구사항이 모호하거나 prd.md와 다르거나, 사용자 화면(Apps Script 편집기, GitHub 설정)의 결과를 알아야 할 때는 추측하지 말고 묻는다.

## 기술 규칙

- 파일 위치: `apps-script/Code.gs`, `docs/index.html`, `docs/app.js`, `docs/config.js`. 빌드 도구·외부 라이브러리 없이 순수 HTML/JS.
- 요청: `fetch(API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, ... }) })`. `application/json`을 쓰지 않는다(CORS 사전 요청 발생).
- 응답: `{ ok, data, warnings }` / `{ ok: false, error: { code, message } }`.
- 검증은 서버(Code.gs)가 최종 판단한다. 화면 검증은 안내용.
- 모든 쓰기는 `LockService.getScriptLock()` 안에서 하고, 같은 잠금 안에서 변경이력을 남긴다.
- 삭제는 상태를 `삭제`로 바꾸는 것뿐, 행을 지우지 않는다.
- 날짜·시간은 `Asia/Seoul`, 텍스트(`yyyy-MM-dd`, `yyyy-MM-dd HH:mm:ss`)로 저장.

## 사용자가 직접 하는 일

Claude는 Apps Script 편집기나 GitHub 설정 화면을 조작하지 않는다. 코드를 고친 뒤에는 plan.md의 "👤 직접 할 일"을 그대로 안내한다.
특히 웹앱 코드를 바꾸면 **배포 관리 → 기존 배포 수정 → 새 버전**이 필요하다는 것을 매번 알린다('새 배포'는 주소가 바뀜).
