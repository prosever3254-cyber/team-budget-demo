# 진행 상황

마지막 갱신: 2026-12-14

## 현재 단계
**전체 완료 (v1.0.0)**
- 화면: https://prosever3254-cyber.github.io/team-budget-demo/
- 저장소: https://github.com/prosever3254-cyber/team-budget-demo
- 이후 코드 변경 시 [deploy-checklist.md](deploy-checklist.md) 순서를 따른다 (Code.gs 는 편집기에 붙여 넣고 새 버전 배포, docs/ 는 커밋·푸시하면 Pages 에 반영)

## 단계별 상태

| 단계 | 내용 | 상태 | 비고 |
|---|---|---|---|
| 0 | prd / plan / status / CLAUDE.md 작성 | 완료 | |
| 1 | 시트 초기화 | 완료 | 사용자 실행 확인 (2026-12-14). 개발팀·교육비 91.7%로 경고 시연 |
| 2 | 조회 API | 완료 | meta/list/summary + testRead. 로컬 모의 실행 통과 (전체 집행 12,545,000 / 24,200,000 = 51.8%) |
| 3 | 조회 화면 (+ 첫 웹앱 배포) | 완료 | docs/index.html·app.js·config.js. 로컬 가짜 API로 표·목록·필터 확인 |
| 4 | 등록 | 완료 | create API(검증·잠금·ID 발급·이력·초과 경고) + 등록 폼 + testWrite(검증 실패 12건, 시트 변경 없음). 로컬 모의 통과 |
| 5 | 수정 | 완료 | update API(바뀐 필드만 반영, 변경 없으면 저장·이력 없음, 삭제 건 거절, 동시 수정 충돌 시 CONFLICT) + 목록 [수정] 버튼·수정 모드 + testUpdate(시트 변경 없음). 로컬 모의 통과 |
| 6 | 삭제 | 완료 | delete API(상태만 '삭제', 중복 삭제·동시 변경 시 CONFLICT, 이력 기록) + 목록 [삭제] 버튼·확인 창 + testDelete(시트 변경 없음). 로컬 모의 통과 |
| 7 | 변경이력 확인 | 완료 | history API(최신순, ID별, 바뀐 필드 계산) + 화면 변경이력 영역·목록 [이력] 버튼 + testHistory(등록 이력 누락·시트 직접 수정·ID 중복 점검). 로컬 모의 통과 |
| 8 | Apps Script 배포 (최종 점검) | 완료 | APP_VERSION 1.0.0(doGet에 표시), testRead 검증을 데이터 무관하게 변경, testAll 추가, deploy-checklist.md 작성. 현재 배포(v1.0.0 이전) 익명 접근·CORS 헤더 확인 완료 |
| 9 | GitHub Pages 공개 | 완료 | 공개 저장소 team-budget-demo 생성·푸시, Pages(main /docs) built. 공개 주소에서 조회·등록·수정·삭제·이력 사용자 확인 |

상태 값: 대기 / 진행 중 / 사용자 확인 대기 / 완료

## 사용자 확인이 필요한 것
- [x] plan.md 승인 (2026-12-14)
- [x] prd.md 8장 미정 사항: 제안대로 확정 (연간예산 대비 집행률 / 초과 시 저장+경고 / 영업·개발·운영팀, 교육비·출장비·회의비·소모품비)
- [x] 1단계: setupSheets 실행 결과 (예산 12행, 지출 30행, 변경이력 30행)
- [x] 2단계: testRead 실행 로그 (통과)
- [x] 3단계: 웹앱 첫 배포, config.js API_URL 입력, 실제 화면 확인
- [x] 4단계: 배포 새 버전 + testWrite 통과 + 화면에서 정상·금액 0·예산 초과 등록 확인
- [x] 5단계: testUpdate 통과 + 배포 새 버전 + 화면에서 금액·부서 수정, 변경 없이 저장 확인
- [x] 6단계: testDelete 통과 + 배포 새 버전 + 화면에서 1건 삭제 → 시트 행 유지·상태 '삭제'·집계 제외·이력 확인
- [x] 7단계: testHistory 통과 + 배포 새 버전 + 화면 변경이력 확인 + 동시 등록 5건 ID 중복 없음
- [x] 8단계: testAll 통과 + 새 버전(v1.0.0) 배포 + 시크릿 창에서 version 1.0.0 확인 + config.js 주소 일치
- [x] 9단계: GitHub 저장소 생성·푸시, Settings → Pages(main /docs), 공개 주소에서 조회·등록·수정·삭제 확인

## 기록
- 2026-12-14: 문서 4종 작성.
- 2026-12-14: plan 승인, 미정 사항 확정. 1단계 Code.gs(setupSheets) 작성.
- 2026-12-14: 1단계 사용자 실행 완료. 2단계 조회 API(doPost/doGet, meta·list·summary, testRead) 작성.
- 2026-12-14: 2단계 testRead 통과. 3단계 조회 화면 작성 (Code.gs 변경 없음).
- 2026-12-14: 3단계 사용자 확인(웹앱 배포, config.js 주소 입력). 4단계 등록 작성. 메모·작성자가 =,+,-,@ 로 시작하면 수식이 되지 않게 ' 를 붙여 저장.
- 2026-12-14: 4단계 사용자 확인. 5단계 수정 작성. 동시 수정 감지는 수정일시(초 단위)만으로 부족해, 화면이 처음 본 값 전체(expected)를 서버에서 비교하도록 함.
- 2026-12-14: 5단계 사용자 확인. 6단계 삭제 작성.
- 2026-12-14: 6단계에서 'UNKNOWN_ACTION: delete' 발생 → 원인은 웹앱을 새 버전으로 배포하지 않은 것. doGet 응답에 actions(배포된 기능 목록)를 추가해 확인 가능하게 함. 사용자 재배포 후 삭제 정상.
- 2026-12-14: 7단계 변경이력 작성.
- 2026-12-14: 7단계 사용자 확인. 8단계 최종 배포 준비. 로그인 없이 웹앱 GET·POST(meta) 확인: 302 → 200, Access-Control-Allow-Origin: * (읽기 요청만 보냄).
- 2026-12-14: 8단계 사용자 확인, 로그인 없이 version 1.0.0 응답 확인. 9단계 README.md·.gitignore 작성, 올라갈 파일에 이메일·키 없음 확인.
- 2026-12-14: 사용자 결정에 따라 Claude가 공개 저장소 team-budget-demo 생성, 첫 커밋 푸시. Pages 설정은 사용자가 직접.
- 2026-12-14: 첫 Pages 설정이 저장되지 않아 404 → 사용자가 다시 Save. Pages 빌드 built, 공개 주소에서 index/app.js/config.js 200, 화면에 실제 데이터 표시(전체 51.9%) 확인. 전체 완료.
