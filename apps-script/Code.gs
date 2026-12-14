/**
 * 팀 예산관리 - Apps Script (스프레드시트에 바인딩된 스크립트)
 *
 * ⚠ 가상 데이터 전용. 웹앱 주소를 아는 사람은 누구나 읽고 쓸 수 있다. (prd.md 7장)
 *
 * 1단계: setupSheets() - 시트 3개 생성 + 가상 데이터 입력
 * 2단계: doPost / doGet, 조회 API (meta, list, summary), testRead()
 * 4단계: 등록 API (create), 공통 검증·잠금·변경이력, testWrite()
 * 5단계: 수정 API (update), testUpdate()
 * 6단계: 삭제 API (delete: 상태만 '삭제'로), testDelete()
 * 7단계: 변경이력 API (history), testHistory() - 이력 누락 점검
 * 8단계: 버전 표시(doGet), testAll() - 배포 전 전체 점검
 * 10단계(v1.1): 공유 비밀번호 로그인 - 메뉴로 비밀번호 설정, login/logout, 모든 action 토큰 확인, testAuth()
 *
 * test* 함수는 편집기에서만 실행된다. 웹앱(doPost)은 ROUTES 에 있는 action 만 받는다.
 */

// ───────────────────────── 상수 ─────────────────────────

/** 배포할 때마다 올린다. 웹앱 주소를 열면 보이는 값으로 '지금 배포된 코드'를 확인한다. */
var APP_VERSION = '1.1.0';

var TZ = 'Asia/Seoul';

var SHEET = {
  BUDGET: '예산',
  EXPENSE: '지출',
  HISTORY: '변경이력'
};

var HEADERS = {
  BUDGET: ['부서', '항목', '연간예산'],
  EXPENSE: ['ID', '일자', '부서', '항목', '금액', '내용', '작성자', '상태', '수정일시'],
  HISTORY: ['일시', '작업', '대상ID', '이전값', '새값']
};

var STATUS = { ACTIVE: '정상', DELETED: '삭제' };
var ACTION = { CREATE: '등록', UPDATE: '수정', DELETE: '삭제' };

// ───────────────────────── 공통 도우미 ─────────────────────────

/** 현재 시각 'yyyy-MM-dd HH:mm:ss' (서울 시간) */
function now_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
}

/** 'E0001' 형식 ID */
function formatId_(n) {
  return 'E' + ('0000' + n).slice(-4);
}

/** 지출 배열 행 → 객체 */
function expenseRowToObj_(row) {
  return {
    id: String(row[0]),
    date: String(row[1]),
    dept: String(row[2]),
    item: String(row[3]),
    amount: Number(row[4]),
    memo: String(row[5]),
    author: String(row[6]),
    status: String(row[7]),
    updatedAt: String(row[8])
  };
}

/** 시트를 가져오거나 없으면 만든다. 헤더·서식도 지정한다. */
function ensureSheet_(ss, name, headers, textCols, numberCols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#eeeeee');
  sh.setFrozenRows(1);
  // 열 단위 서식: 텍스트 열은 '@' 로 지정해 시트가 날짜로 자동 변환하지 않게 한다.
  (textCols || []).forEach(function (c) {
    sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat('@');
  });
  (numberCols || []).forEach(function (c) {
    sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat('#,##0');
  });
  return sh;
}

// ───────────────────────── 1단계: 시트 초기화 ─────────────────────────

/** 가상 예산: [부서, 항목, 연간예산] */
var DEMO_BUDGET = [
  ['영업팀', '교육비', 2000000],
  ['영업팀', '출장비', 6000000],
  ['영업팀', '회의비', 1500000],
  ['영업팀', '소모품비', 1000000],
  ['개발팀', '교육비', 3000000],
  ['개발팀', '출장비', 2000000],
  ['개발팀', '회의비', 1000000],
  ['개발팀', '소모품비', 1500000],
  ['운영팀', '교육비', 1500000],
  ['운영팀', '출장비', 1500000],
  ['운영팀', '회의비', 1200000],
  ['운영팀', '소모품비', 2000000]
];

/**
 * 가상 지출 30건: [일자, 부서, 항목, 금액, 내용, 작성자]
 * 개발팀·교육비는 합계 2,750,000 / 예산 3,000,000 (91.7%) → 90% 경고 시연용
 */
var DEMO_EXPENSES = [
  ['2026-01-08', '영업팀', '출장비', 420000, '부산 고객사 방문 교통비', '김가상'],
  ['2026-01-15', '개발팀', '교육비', 1200000, '클라우드 아키텍처 교육', '이예시'],
  ['2026-01-22', '운영팀', '소모품비', 180000, '프린터 토너 구매', '박샘플'],
  ['2026-02-03', '영업팀', '회의비', 95000, '분기 영업회의 다과', '김가상'],
  ['2026-02-12', '개발팀', '소모품비', 350000, '키보드·마우스 교체', '최테스트'],
  ['2026-02-25', '운영팀', '회의비', 120000, '운영 점검회의 식대', '정더미'],
  ['2026-03-05', '영업팀', '교육비', 600000, '협상 스킬 워크숍', '김가상'],
  ['2026-03-18', '개발팀', '출장비', 380000, '대전 데이터센터 점검', '이예시'],
  ['2026-03-27', '운영팀', '교육비', 450000, '안전관리 교육', '박샘플'],
  ['2026-04-07', '영업팀', '출장비', 860000, '광주·전주 순회 영업', '김가상'],
  ['2026-04-16', '개발팀', '회의비', 140000, '스프린트 회고 식대', '최테스트'],
  ['2026-04-29', '운영팀', '출장비', 310000, '지방 물류센터 방문', '정더미'],
  ['2026-05-08', '영업팀', '소모품비', 220000, '명함 인쇄', '김가상'],
  ['2026-05-20', '개발팀', '교육비', 950000, '보안 코딩 온라인 강의', '이예시'],
  ['2026-05-28', '운영팀', '소모품비', 410000, '사무용품 일괄 구매', '박샘플'],
  ['2026-06-04', '영업팀', '회의비', 180000, '고객 초청 간담회 다과', '김가상'],
  ['2026-06-17', '개발팀', '출장비', 520000, '판교 협력사 미팅', '최테스트'],
  ['2026-06-26', '운영팀', '회의비', 90000, '월간 운영회의 다과', '정더미'],
  ['2026-07-09', '영업팀', '출장비', 1150000, '제주 전시회 참가', '김가상'],
  ['2026-07-21', '개발팀', '소모품비', 270000, '테스트용 USB 장비', '이예시'],
  ['2026-07-30', '운영팀', '교육비', 380000, '엑셀 실무 교육', '박샘플'],
  ['2026-08-11', '영업팀', '교육비', 420000, '제품 교육 외부강사', '김가상'],
  ['2026-08-24', '개발팀', '회의비', 160000, '기술 세미나 다과', '최테스트'],
  ['2026-09-03', '운영팀', '출장비', 260000, '창고 재고 실사', '정더미'],
  ['2026-09-15', '개발팀', '교육비', 600000, '데이터 분석 자격 과정', '이예시'],
  ['2026-09-25', '영업팀', '소모품비', 130000, '판촉물 포장재', '김가상'],
  ['2026-10-08', '운영팀', '소모품비', 520000, '청소용품·소모품', '박샘플'],
  ['2026-10-22', '영업팀', '출장비', 740000, '수도권 거래처 순회', '김가상'],
  ['2026-11-05', '개발팀', '출장비', 290000, '세종 기관 기술 협의', '최테스트'],
  ['2026-11-19', '운영팀', '회의비', 150000, '연말 계획 회의 식대', '정더미']
];

/**
 * 시트 3개를 만들고 가상 데이터를 넣는다.
 * 편집기에서 이 함수를 선택해 [실행] 한다.
 * 이미 데이터가 있으면 덮어쓰지 않고 멈춘다.
 */
function setupSheets() {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // 안전장치: 기존 데이터가 하나라도 있으면 중단
    [SHEET.BUDGET, SHEET.EXPENSE, SHEET.HISTORY].forEach(function (name) {
      var sh = ss.getSheetByName(name);
      if (sh && sh.getLastRow() > 1) {
        throw new Error("'" + name + "' 시트에 이미 데이터가 있습니다. " +
          '다시 만들려면 예산·지출·변경이력 시트를 직접 삭제한 뒤 실행하세요.');
      }
    });

    // 시트 생성 + 서식 (열 번호는 1부터)
    var budgetSh = ensureSheet_(ss, SHEET.BUDGET, HEADERS.BUDGET, [1, 2], [3]);
    var expenseSh = ensureSheet_(ss, SHEET.EXPENSE, HEADERS.EXPENSE, [1, 2, 3, 4, 6, 7, 8, 9], [5]);
    var historySh = ensureSheet_(ss, SHEET.HISTORY, HEADERS.HISTORY, [1, 2, 3, 4, 5], []);

    // 예산
    budgetSh.getRange(2, 1, DEMO_BUDGET.length, 3).setValues(DEMO_BUDGET);

    // 지출 + 변경이력('등록')
    var ts = now_();
    var expenseRows = [];
    var historyRows = [];
    DEMO_EXPENSES.forEach(function (e, i) {
      var row = [formatId_(i + 1), e[0], e[1], e[2], e[3], e[4], e[5], STATUS.ACTIVE, ts];
      expenseRows.push(row);
      historyRows.push([ts, ACTION.CREATE, row[0], '', JSON.stringify(expenseRowToObj_(row))]);
    });
    expenseSh.getRange(2, 1, expenseRows.length, HEADERS.EXPENSE.length).setValues(expenseRows);
    historySh.getRange(2, 1, historyRows.length, HEADERS.HISTORY.length).setValues(historyRows);

    // 기본으로 있던 빈 시트(시트1/Sheet1) 정리
    ['시트1', 'Sheet1'].forEach(function (name) {
      var sh = ss.getSheetByName(name);
      if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
    });

    // 열 너비
    budgetSh.autoResizeColumns(1, HEADERS.BUDGET.length);
    expenseSh.autoResizeColumns(1, HEADERS.EXPENSE.length);
    historySh.setColumnWidths(1, 3, 140);
    historySh.setColumnWidths(4, 2, 400);

    SpreadsheetApp.flush();
    Logger.log('완료: 예산 %s행, 지출 %s행, 변경이력 %s행',
      DEMO_BUDGET.length, expenseRows.length, historyRows.length);
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────── 2단계: 웹앱 진입점 ─────────────────────────

/**
 * 화면 → API 요청은 모두 POST (Content-Type: text/plain), 본문은 JSON 문자열.
 * 응답: { ok: true, data, warnings } / { ok: false, error: { code, message } }
 */
function doPost(e) {
  var res;
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    var req;
    try {
      req = JSON.parse(body);
    } catch (parseErr) {
      throw appError_('BAD_REQUEST', '요청 본문이 올바른 JSON이 아닙니다.');
    }
    if (!req || typeof req !== 'object' || typeof req.action !== 'string') {
      throw appError_('BAD_REQUEST', 'action 이 필요합니다.');
    }
    var handler = ROUTES[req.action];
    if (!handler) throw appError_('UNKNOWN_ACTION', '알 수 없는 action: ' + req.action);
    if (!PUBLIC_ACTIONS[req.action]) requireSession_(req.token);   // login/logout 외에는 모두 로그인 필요

    var ctx = { warnings: [] };
    var data = handler(req, ctx);
    res = { ok: true, data: data, warnings: ctx.warnings };
  } catch (err) {
    res = {
      ok: false,
      error: {
        code: err.code || 'SERVER_ERROR',
        message: err.code ? err.message : '서버 오류: ' + (err && err.message ? err.message : err)
      }
    };
  }
  return json_(res);
}

/**
 * 상태 확인용. 브라우저에서 웹앱 주소를 열면 이 응답이 보인다.
 * actions 로 지금 '배포된' 버전이 어떤 기능을 갖고 있는지 확인할 수 있다
 * (편집기에 저장만 하고 새 버전으로 배포하지 않으면 예전 목록이 보인다).
 */
function doGet() {
  return json_({ ok: true, service: 'team-budget', version: APP_VERSION, time: now_(), loginRequired: true, actions: Object.keys(ROUTES) });
}

/** action 이름 → 처리 함수. 여기에 없는 action 은 UNKNOWN_ACTION */
var ROUTES = {
  meta: apiMeta_,
  list: apiList_,
  summary: apiSummary_,
  create: apiCreate_,
  update: apiUpdate_,
  'delete': apiDelete_,
  history: apiHistory_,
  login: apiLogin_,
  logout: apiLogout_
};

/** 토큰 없이 부를 수 있는 action */
var PUBLIC_ACTIONS = { login: true, logout: true };

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 사용자에게 보여 줄 오류 (code 가 있으면 메시지를 그대로 전달) */
function appError_(code, message) {
  var err = new Error(message);
  err.code = code;
  return err;
}

// ───────────────────────── 2단계: 시트 읽기 ─────────────────────────

/** 예산 시트 → [{ dept, item, budget }] */
function readBudget_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.BUDGET);
  if (!sh) throw appError_('NOT_READY', "'" + SHEET.BUDGET + "' 시트가 없습니다. setupSheets 를 먼저 실행하세요.");
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS.BUDGET.length).getValues()
    .filter(function (r) { return String(r[0]).trim() && String(r[1]).trim(); })
    .map(function (r) {
      return { dept: String(r[0]).trim(), item: String(r[1]).trim(), budget: Number(r[2]) || 0 };
    });
}

/** 지출 시트 → [{ id, date, ..., _row }]  (_row: 시트 행 번호, 수정·삭제에 사용) */
function readExpenses_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.EXPENSE);
  if (!sh) throw appError_('NOT_READY', "'" + SHEET.EXPENSE + "' 시트가 없습니다. setupSheets 를 먼저 실행하세요.");
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS.EXPENSE.length).getValues()
    .map(function (r, i) {
      var o = expenseRowToObj_(r.map(cellToText_));
      o.amount = Number(r[4]) || 0;
      o._row = i + 2;
      return o;
    })
    .filter(function (o) { return o.id; });
}

/** 셀 값 → 문자열. 누군가 시트에서 직접 날짜를 입력해 Date 가 된 경우도 처리 */
function cellToText_(v) {
  if (v instanceof Date) {
    var hasTime = v.getHours() || v.getMinutes() || v.getSeconds();
    return Utilities.formatDate(v, TZ, hasTime ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd');
  }
  return v === null || v === undefined ? '' : String(v).trim();
}

/** 응답용으로 내부 필드(_row) 제거 */
function publicExpense_(o) {
  var c = {};
  Object.keys(o).forEach(function (k) { if (k.charAt(0) !== '_') c[k] = o[k]; });
  return c;
}

// ───────────────────────── 2단계: 필터 ─────────────────────────

/** 'yyyy-MM-dd' 이고 실제 존재하는 날짜인지 */
function isValidDate_(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var p = s.split('-').map(Number);
  var d = new Date(p[0], p[1] - 1, p[2]);
  return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
}

/** 요청의 필터 값을 검사·정리한다. 빈 값 = 전체 */
function parseFilter_(req, budget) {
  var f = {
    dept: req.dept ? String(req.dept).trim() : '',
    item: req.item ? String(req.item).trim() : '',
    from: req.from ? String(req.from).trim() : '',
    to: req.to ? String(req.to).trim() : '',
    includeDeleted: req.includeDeleted === true
  };
  if (f.dept && !budget.some(function (b) { return b.dept === f.dept; })) {
    throw appError_('VALIDATION', '등록되지 않은 부서입니다: ' + f.dept);
  }
  if (f.item && !budget.some(function (b) { return b.item === f.item; })) {
    throw appError_('VALIDATION', '등록되지 않은 항목입니다: ' + f.item);
  }
  if (f.from && !isValidDate_(f.from)) throw appError_('VALIDATION', '시작일 형식이 잘못되었습니다 (yyyy-MM-dd): ' + f.from);
  if (f.to && !isValidDate_(f.to)) throw appError_('VALIDATION', '종료일 형식이 잘못되었습니다 (yyyy-MM-dd): ' + f.to);
  if (f.from && f.to && f.from > f.to) throw appError_('VALIDATION', '시작일이 종료일보다 늦습니다.');
  return f;
}

/** 'yyyy-MM-dd' 는 문자열 비교로 날짜 순서가 맞다 */
function matchFilter_(e, f) {
  if (f.dept && e.dept !== f.dept) return false;
  if (f.item && e.item !== f.item) return false;
  if (f.from && e.date < f.from) return false;
  if (f.to && e.date > f.to) return false;
  return true;
}

// ───────────────────────── 2단계: 조회 API ─────────────────────────

/** meta: 부서·항목 목록과 예산 행 */
function apiMeta_() {
  var budget = readBudget_();
  var depts = [], items = [];
  budget.forEach(function (b) {
    if (depts.indexOf(b.dept) < 0) depts.push(b.dept);
    if (items.indexOf(b.item) < 0) items.push(b.item);
  });
  return { depts: depts, items: items, budget: budget };
}

/** list: 필터에 맞는 지출 (일자 내림차순, 같은 날은 ID 내림차순) */
function apiList_(req) {
  var f = parseFilter_(req, readBudget_());
  var rows = readExpenses_().filter(function (e) {
    if (!f.includeDeleted && e.status === STATUS.DELETED) return false;
    return matchFilter_(e, f);
  });
  rows.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
  return { filter: f, count: rows.length, rows: rows.map(publicExpense_) };
}

/**
 * summary: 부서·항목별 연간예산 / 집행액 / 잔액 / 집행률
 * - 집행액은 상태 '정상' 지출만, 필터(부서·항목·기간) 적용
 * - 집행률은 기간과 관계없이 연간예산 대비 (prd.md 8장)
 */
function apiSummary_(req) {
  var budget = readBudget_();
  var f = parseFilter_(req, budget);
  var expenses = readExpenses_().filter(function (e) {
    return e.status === STATUS.ACTIVE && matchFilter_(e, f);
  });

  var spentByKey = {};
  expenses.forEach(function (e) {
    var k = e.dept + '|' + e.item;
    spentByKey[k] = (spentByKey[k] || 0) + e.amount;
  });

  var rows = budget
    .filter(function (b) { return (!f.dept || b.dept === f.dept) && (!f.item || b.item === f.item); })
    .map(function (b) { return summaryRow_(b.dept, b.item, b.budget, spentByKey[b.dept + '|' + b.item] || 0); });

  var deptTotals = [];
  var deptIndex = {};
  rows.forEach(function (r) {
    if (!(r.dept in deptIndex)) {
      deptIndex[r.dept] = deptTotals.length;
      deptTotals.push({ dept: r.dept, budget: 0, spent: 0 });
    }
    var t = deptTotals[deptIndex[r.dept]];
    t.budget += r.budget;
    t.spent += r.spent;
  });
  deptTotals = deptTotals.map(function (t) { return summaryRow_(t.dept, '합계', t.budget, t.spent); });

  var total = rows.reduce(function (acc, r) {
    acc.budget += r.budget; acc.spent += r.spent; return acc;
  }, { budget: 0, spent: 0 });

  return {
    filter: f,
    rows: rows,
    deptTotals: deptTotals,
    total: summaryRow_('전체', '합계', total.budget, total.spent)
  };
}

/** level: over(100% 초과) / warn(90% 이상) / ok */
function summaryRow_(dept, item, budget, spent) {
  var rate = budget > 0 ? Math.round(spent / budget * 1000) / 10 : null;
  var level = 'ok';
  if (budget > 0 && spent > budget) level = 'over';
  else if (rate !== null && rate >= 90) level = 'warn';
  return { dept: dept, item: item, budget: budget, spent: spent, remain: budget - spent, rate: rate, level: level };
}

// ───────────────────────── 2단계: 편집기 테스트 ─────────────────────────

/** 가짜 POST 요청으로 doPost 를 호출해 JSON 응답 문자열을 돌려준다 */
function callApi_(req) {
  if (req && typeof req === 'object' && !('token' in req) && !PUBLIC_ACTIONS[req.action]) {
    req = Object.assign({ token: testToken_() }, req);
  }
  return callApiRaw_(req);
}

/** 토큰을 붙이지 않고 그대로 보낸다 (인증 테스트용) */
function callApiRaw_(req) {
  var body = typeof req === 'string' ? req : JSON.stringify(req);
  return doPost({ postData: { contents: body, type: 'text/plain' } }).getContent();
}

/**
 * 편집기에서 [실행] → 실행 로그 확인.
 * 성공 사례와 실패(검증 오류) 사례를 모두 출력한다.
 */
function testRead() {
  var cases = [
    ['상태 확인 doGet', null],
    ['meta', { action: 'meta' }],
    ['list 개발팀·교육비', { action: 'list', dept: '개발팀', item: '교육비' }],
    ['list 2026-03 영업팀', { action: 'list', dept: '영업팀', from: '2026-03-01', to: '2026-03-31' }],
    ['summary 전체', { action: 'summary' }],
    ['summary 개발팀', { action: 'summary', dept: '개발팀' }],
    ['summary 1분기', { action: 'summary', from: '2026-01-01', to: '2026-03-31' }],
    ['[실패 예상] 없는 부서', { action: 'list', dept: '없는팀' }],
    ['[실패 예상] 날짜 형식', { action: 'list', from: '2026/01/01' }],
    ['[실패 예상] 기간 역순', { action: 'summary', from: '2026-12-31', to: '2026-01-01' }],
    ['[실패 예상] 없는 action', { action: 'nope' }],
    ['[실패 예상] JSON 아님', 'not json']
  ];
  cases.forEach(function (c) {
    var out = c[1] === null ? doGet().getContent() : callApi_(c[1]);
    var obj = JSON.parse(out);
    var brief;
    if (!obj.ok) brief = 'ERROR ' + obj.error.code + ': ' + obj.error.message;
    else if (obj.data && obj.data.rows && obj.data.count !== undefined) brief = obj.data.count + '건 ' + JSON.stringify(obj.data.rows.map(function (r) { return r.id + ' ' + r.date + ' ' + r.amount; }));
    else if (obj.data && obj.data.total) brief = '전체 ' + JSON.stringify(obj.data.total) + ' / 부서합계 ' + JSON.stringify(obj.data.deptTotals.map(function (t) { return t.dept + ' ' + t.spent + '/' + t.budget + ' ' + t.rate + '% ' + t.level; }));
    else brief = out;
    Logger.log('■ %s → %s', c[0], brief);
  });

  // 검증: summary 의 부서·항목별 집행액이 지출 시트를 직접 합산한 값과 같은지 (데이터가 바뀌어도 성립)
  var direct = {};
  readExpenses_().forEach(function (e) {
    if (e.status !== STATUS.ACTIVE) return;
    var k = e.dept + '|' + e.item;
    direct[k] = (direct[k] || 0) + e.amount;
  });
  var sum = JSON.parse(callApi_({ action: 'summary' })).data;
  var bad = sum.rows.filter(function (r) { return r.spent !== (direct[r.dept + '|' + r.item] || 0); });
  var over = sum.rows.filter(function (r) { return r.level !== 'ok'; })
    .map(function (r) { return r.dept + '·' + r.item + ' ' + r.rate + '% ' + r.level; });
  Logger.log('■ 검증: summary 집행액 = 시트 직접 합산 %s / %s 항목 일치 %s', sum.rows.length - bad.length, sum.rows.length,
    bad.length ? '→ 확인 필요 ' + JSON.stringify(bad) : '→ 통과');
  Logger.log('■ 참고: 90%% 이상 항목 %s', over.length ? JSON.stringify(over) : '없음');
  return bad.length === 0;
}

// ───────────────────────── 4단계: 쓰기 공통 ─────────────────────────

var LIMIT = { MEMO: 200, AUTHOR: 30, AMOUNT_MAX: 1000000000 };

/**
 * 스크립트 잠금 안에서 fn 실행. 10초 안에 잠금을 못 얻으면 BUSY.
 * 지출 쓰기·ID 발급·변경이력·예산 초과 계산은 모두 이 안에서 한다.
 */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw appError_('BUSY', '다른 사용자가 저장 중입니다. 잠시 후 다시 시도하세요.');
  }
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** 시트에 쓰는 문자열이 수식(=, +, -, @ 로 시작)으로 해석되지 않게 막는다 */
function safeText_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/**
 * 지출 입력값 검증. 통과하면 정리된 값 { date, dept, item, amount, memo, author } 를 돌려준다.
 * 실패하면 VALIDATION 오류 (여러 문제를 한 번에 알려 준다).
 */
function validateExpense_(input, budget) {
  var errors = [];
  var v = {
    date: input.date === undefined || input.date === null ? '' : String(input.date).trim(),
    dept: input.dept === undefined || input.dept === null ? '' : String(input.dept).trim(),
    item: input.item === undefined || input.item === null ? '' : String(input.item).trim(),
    amount: input.amount,
    memo: input.memo === undefined || input.memo === null ? '' : String(input.memo).trim(),
    author: input.author === undefined || input.author === null ? '' : String(input.author).trim()
  };

  if (!isValidDate_(v.date)) errors.push('일자는 yyyy-MM-dd 형식의 실제 날짜여야 합니다.');

  if (!v.dept) errors.push('부서를 선택하세요.');
  else if (!budget.some(function (b) { return b.dept === v.dept; })) errors.push('등록되지 않은 부서입니다: ' + v.dept);
  if (!v.item) errors.push('항목을 선택하세요.');
  else if (!budget.some(function (b) { return b.item === v.item; })) errors.push('등록되지 않은 항목입니다: ' + v.item);
  if (v.dept && v.item && !findBudget_(budget, v.dept, v.item) &&
      budget.some(function (b) { return b.dept === v.dept; }) && budget.some(function (b) { return b.item === v.item; })) {
    errors.push('예산에 없는 부서·항목 조합입니다: ' + v.dept + ' / ' + v.item);
  }

  var amt = typeof v.amount === 'string' ? v.amount.replace(/,/g, '').trim() : v.amount;
  amt = (amt === '' || amt === null || amt === undefined) ? NaN : Number(amt);
  if (!isFinite(amt) || Math.floor(amt) !== amt) errors.push('금액은 정수(원)여야 합니다.');
  else if (amt <= 0) errors.push('금액은 0보다 커야 합니다.');
  else if (amt > LIMIT.AMOUNT_MAX) errors.push('금액이 너무 큽니다 (최대 ' + LIMIT.AMOUNT_MAX.toLocaleString() + '원).');
  v.amount = amt;

  if (!v.memo) errors.push('내용을 입력하세요.');
  else if (v.memo.length > LIMIT.MEMO) errors.push('내용은 ' + LIMIT.MEMO + '자 이하로 입력하세요.');
  if (!v.author) errors.push('작성자를 입력하세요.');
  else if (v.author.length > LIMIT.AUTHOR) errors.push('작성자는 ' + LIMIT.AUTHOR + '자 이하로 입력하세요.');

  if (errors.length) throw appError_('VALIDATION', errors.join(' '));
  return v;
}

function findBudget_(budget, dept, item) {
  for (var i = 0; i < budget.length; i++) {
    if (budget[i].dept === dept && budget[i].item === item) return budget[i];
  }
  return null;
}

/** 다음 지출 ID (기존 최대 번호 + 1). 잠금 안에서만 호출 */
function nextId_(expenses) {
  var max = 0;
  expenses.forEach(function (e) {
    var m = /^E(\d+)$/.exec(e.id);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return formatId_(max + 1);
}

/** 지출 객체 → 시트 행 배열 */
function expenseObjToRow_(o) {
  return [o.id, o.date, o.dept, o.item, o.amount, safeText_(o.memo), safeText_(o.author), o.status, o.updatedAt];
}

/** 지출 시트의 지정 행에 쓴다 (서식도 함께 지정해 1000행을 넘어도 텍스트로 저장) */
function writeExpenseRow_(rowNum, o) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.EXPENSE);
  var range = sh.getRange(rowNum, 1, 1, HEADERS.EXPENSE.length);
  range.setNumberFormats([['@', '@', '@', '@', '#,##0', '@', '@', '@', '@']]);
  range.setValues([expenseObjToRow_(o)]);
}

/** 변경이력 한 줄 추가. before/after 는 지출 객체 또는 null */
function appendHistory_(action, id, before, after) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.HISTORY);
  if (!sh) throw appError_('NOT_READY', "'" + SHEET.HISTORY + "' 시트가 없습니다.");
  var rowNum = sh.getLastRow() + 1;
  var range = sh.getRange(rowNum, 1, 1, HEADERS.HISTORY.length);
  range.setNumberFormats([['@', '@', '@', '@', '@']]);
  range.setValues([[
    now_(), action, id,
    before ? JSON.stringify(publicExpense_(before)) : '',
    after ? JSON.stringify(publicExpense_(after)) : ''
  ]]);
}

/**
 * 저장 후 (부서, 항목)의 그해 집행 상태를 계산하고, 예산을 넘으면 경고를 담는다.
 * 예산 초과는 저장을 막지 않는다 (prd.md 8장).
 */
function checkBudget_(expenses, budget, dept, item, date, ctx) {
  var year = date.slice(0, 4);
  var b = findBudget_(budget, dept, item);
  var spent = expenses
    .filter(function (e) {
      return e.status === STATUS.ACTIVE && e.dept === dept && e.item === item && e.date.slice(0, 4) === year;
    })
    .reduce(function (sum, e) { return sum + e.amount; }, 0);
  var s = summaryRow_(dept, item, b ? b.budget : 0, spent);
  s.year = year;
  if (s.level === 'over') {
    ctx.warnings.push('예산 초과: ' + dept + ' / ' + item + ' ' + year + '년 집행액 ' +
      spent.toLocaleString() + '원이 연간예산 ' + s.budget.toLocaleString() + '원을 ' +
      (spent - s.budget).toLocaleString() + '원 넘었습니다 (' + s.rate + '%).');
  }
  return s;
}

// ───────────────────────── 4단계: 등록 API ─────────────────────────

/** create: 새 지출 등록 → { row, budgetStatus } */
function apiCreate_(req, ctx) {
  return withLock_(function () {
    var budget = readBudget_();
    var v = validateExpense_(req, budget);
    var expenses = readExpenses_();

    var o = {
      id: nextId_(expenses),
      date: v.date, dept: v.dept, item: v.item, amount: v.amount,
      memo: v.memo, author: v.author,
      status: STATUS.ACTIVE,
      updatedAt: now_()
    };
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.EXPENSE);
    writeExpenseRow_(sh.getLastRow() + 1, o);
    appendHistory_(ACTION.CREATE, o.id, null, o);

    expenses.push(o);
    var status = checkBudget_(expenses, budget, o.dept, o.item, o.date, ctx);
    return { row: publicExpense_(o), budgetStatus: status };
  });
}

// ───────────────────────── 4단계: 편집기 테스트 ─────────────────────────

/**
 * 검증 실패 사례만 확인한다 (시트에 아무것도 쓰지 않음).
 * 정상 등록·예산 초과는 화면에서 직접 확인한다.
 */
function testWrite() {
  var ok = { action: 'create', date: '2026-12-01', dept: '개발팀', item: '교육비', amount: 10000, memo: '테스트', author: '김가상' };
  function withOverride(o) { return Object.assign({}, ok, o); }
  var cases = [
    ['금액 0', withOverride({ amount: 0 })],
    ['금액 음수', withOverride({ amount: -5000 })],
    ['금액 소수', withOverride({ amount: 1000.5 })],
    ['금액 문자', withOverride({ amount: 'abc' })],
    ['금액 비어 있음', withOverride({ amount: '' })],
    ['없는 부서', withOverride({ dept: '인사팀' })],
    ['없는 항목', withOverride({ item: '접대비' })],
    ['날짜 형식', withOverride({ date: '2026/12/01' })],
    ['없는 날짜', withOverride({ date: '2026-02-30' })],
    ['작성자 없음', withOverride({ author: '  ' })],
    ['내용 201자', withOverride({ memo: new Array(202).join('가') })],
    ['여러 오류 동시', { action: 'create', date: '', dept: '', item: '', amount: 0, memo: '', author: '' }]
  ];
  var before = readExpenses_().length;
  var pass = 0;
  cases.forEach(function (c) {
    var obj = JSON.parse(callApi_(c[1]));
    var good = !obj.ok && obj.error.code === 'VALIDATION';
    if (good) pass++;
    Logger.log('■ %s → %s %s', c[0], good ? '거절(정상)' : '⚠ 확인 필요', obj.ok ? JSON.stringify(obj.data) : obj.error.message);
  });
  var after = readExpenses_().length;
  Logger.log('■ 결과: %s / %s 거절, 지출 행 수 %s → %s %s',
    pass, cases.length, before, after, (pass === cases.length && before === after) ? '→ 통과' : '→ 확인 필요');
  return pass === cases.length && before === after;
}

// ───────────────────────── 5단계: 수정 API ─────────────────────────

var EDITABLE_FIELDS = ['date', 'dept', 'item', 'amount', 'memo', 'author'];

/** ID 로 지출 찾기. 없으면 NOT_FOUND */
function findExpense_(expenses, id) {
  var key = id === undefined || id === null ? '' : String(id).trim();
  if (!key) throw appError_('VALIDATION', '대상 ID가 필요합니다.');
  for (var i = 0; i < expenses.length; i++) {
    if (expenses[i].id === key) return expenses[i];
  }
  throw appError_('NOT_FOUND', '지출을 찾을 수 없습니다: ' + key);
}

/**
 * update: 기존 지출 수정 → { row, changed, changedFields, budgetStatus }
 * - 요청에 들어온 필드만 바꾸고, 합친 결과 전체를 다시 검증한다.
 * - 상태가 '삭제'인 건은 수정할 수 없다.
 * - expected(화면이 처음 본 값: 6개 필드 + updatedAt)를 보내면, 그사이 다른 사람이 바꿨을 때 CONFLICT 로 거절한다.
 *   수정일시는 초 단위라 같은 초 안의 변경을 놓칠 수 있으므로 값 전체를 비교한다.
 * - 실제로 바뀐 값이 없으면 저장하지 않고 이력도 남기지 않는다.
 */
function apiUpdate_(req, ctx) {
  return withLock_(function () {
    var budget = readBudget_();
    var expenses = readExpenses_();
    var cur = findExpense_(expenses, req.id);

    if (cur.status === STATUS.DELETED) {
      throw appError_('CONFLICT', '삭제된 지출은 수정할 수 없습니다: ' + cur.id);
    }
    if (req.expected && typeof req.expected === 'object' && !sameAsExpected_(cur, req.expected)) {
      throw appError_('CONFLICT', '다른 사람이 먼저 수정했습니다 (' + cur.updatedAt + '). 목록을 새로 고친 뒤 다시 시도하세요.');
    }

    var merged = {};
    EDITABLE_FIELDS.forEach(function (k) {
      merged[k] = req[k] !== undefined ? req[k] : cur[k];
    });
    var v = validateExpense_(merged, budget);

    var changedFields = EDITABLE_FIELDS.filter(function (k) { return v[k] !== cur[k]; });
    if (!changedFields.length) {
      return { row: publicExpense_(cur), changed: false, changedFields: [], budgetStatus: null };
    }

    var next = publicExpense_(cur);
    EDITABLE_FIELDS.forEach(function (k) { next[k] = v[k]; });
    next.updatedAt = now_();

    writeExpenseRow_(cur._row, next);
    appendHistory_(ACTION.UPDATE, cur.id, cur, next);

    // 바뀐 뒤의 (부서, 항목, 연도) 기준으로 예산 초과 확인
    var after = expenses.map(function (e) { return e.id === cur.id ? next : e; });
    var status = checkBudget_(after, budget, next.dept, next.item, next.date, ctx);
    return { row: next, changed: true, changedFields: changedFields, budgetStatus: status };
  });
}

/** 시트의 현재 값이 화면이 처음 본 값과 같은지 */
function sameAsExpected_(cur, exp) {
  return EDITABLE_FIELDS.concat(['updatedAt', 'status']).every(function (k) {
    if (exp[k] === undefined) return true;
    return k === 'amount' ? Number(exp[k]) === cur[k] : String(exp[k]) === cur[k];
  });
}

// ───────────────────────── 5단계: 편집기 테스트 ─────────────────────────

/**
 * 시트를 바꾸지 않는 사례만 확인한다 (거절되거나 '변경 없음'으로 끝나는 요청).
 * 실제 수정은 화면에서 확인한다.
 */
function testUpdate() {
  var first = readExpenses_().filter(function (e) { return e.status === STATUS.ACTIVE; })[0];
  var cases = [
    ['ID 없음', { action: 'update', amount: 1000 }, 'VALIDATION'],
    ['없는 ID', { action: 'update', id: 'E9999', amount: 1000 }, 'NOT_FOUND'],
    ['금액 0', { action: 'update', id: first.id, amount: 0 }, 'VALIDATION'],
    ['없는 부서', { action: 'update', id: first.id, dept: '인사팀' }, 'VALIDATION'],
    ['수정일시 불일치', { action: 'update', id: first.id, amount: first.amount + 1, expected: { updatedAt: '2000-01-01 00:00:00' } }, 'CONFLICT'],
    ['다른 사람이 금액을 바꾼 상황', { action: 'update', id: first.id, memo: '충돌 테스트', expected: { amount: first.amount + 1, updatedAt: first.updatedAt } }, 'CONFLICT'],
    ['같은 값으로 저장', { action: 'update', id: first.id, amount: first.amount, memo: first.memo, expected: publicExpense_(first) }, 'NO_CHANGE']
  ];
  var histSh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.HISTORY);
  var histBefore = histSh.getLastRow();
  var pass = 0;
  cases.forEach(function (c) {
    var obj = JSON.parse(callApi_(c[1]));
    var good = c[2] === 'NO_CHANGE'
      ? (obj.ok && obj.data.changed === false)
      : (!obj.ok && obj.error.code === c[2]);
    if (good) pass++;
    Logger.log('■ %s (%s) → %s %s', c[0], first.id, good ? '정상' : '⚠ 확인 필요',
      obj.ok ? 'changed=' + obj.data.changed : obj.error.code + ': ' + obj.error.message);
  });
  var histAfter = histSh.getLastRow();
  Logger.log('■ 결과: %s / %s, 변경이력 행 수 %s → %s %s',
    pass, cases.length, histBefore, histAfter, (pass === cases.length && histBefore === histAfter) ? '→ 통과' : '→ 확인 필요');
  return pass === cases.length && histBefore === histAfter;
}

// ───────────────────────── 6단계: 삭제 API ─────────────────────────

/**
 * delete: 행을 지우지 않고 상태를 '삭제'로 바꾼다 → { row }
 * - 이미 삭제된 건은 CONFLICT.
 * - expected(화면이 본 값)를 보내면 그사이 바뀐 건은 CONFLICT 로 거절한다.
 * - 삭제된 건은 집행액 합계에서 빠진다 (summary 는 '정상'만 합산).
 */
function apiDelete_(req, ctx) {
  return withLock_(function () {
    var expenses = readExpenses_();
    var cur = findExpense_(expenses, req.id);

    if (cur.status === STATUS.DELETED) {
      throw appError_('CONFLICT', '이미 삭제된 지출입니다: ' + cur.id);
    }
    if (req.expected && typeof req.expected === 'object' && !sameAsExpected_(cur, req.expected)) {
      throw appError_('CONFLICT', '다른 사람이 먼저 수정했습니다 (' + cur.updatedAt + '). 목록을 새로 고친 뒤 다시 확인하세요.');
    }

    var next = publicExpense_(cur);
    next.status = STATUS.DELETED;
    next.updatedAt = now_();

    writeExpenseRow_(cur._row, next);
    appendHistory_(ACTION.DELETE, cur.id, cur, next);
    return { row: next };
  });
}

// ───────────────────────── 6단계: 편집기 테스트 ─────────────────────────

/**
 * 시트를 바꾸지 않는 사례만 확인한다 (모두 거절되어야 함).
 * 실제 삭제는 화면에서 확인한다.
 */
function testDelete() {
  var all = readExpenses_();
  var active = all.filter(function (e) { return e.status === STATUS.ACTIVE; })[0];
  var deleted = all.filter(function (e) { return e.status === STATUS.DELETED; })[0];
  var cases = [
    ['ID 없음', { action: 'delete' }, 'VALIDATION'],
    ['없는 ID', { action: 'delete', id: 'E9999' }, 'NOT_FOUND'],
    ['수정일시 불일치 (' + active.id + ')', { action: 'delete', id: active.id, expected: { updatedAt: '2000-01-01 00:00:00' } }, 'CONFLICT']
  ];
  if (deleted) cases.push(['이미 삭제된 건 (' + deleted.id + ')', { action: 'delete', id: deleted.id }, 'CONFLICT']);
  else Logger.log('■ (이미 삭제된 건이 아직 없어 "중복 삭제" 사례는 건너뜀 — 화면에서 1건 삭제 후 다시 실행하면 확인됨)');

  var histSh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.HISTORY);
  var histBefore = histSh.getLastRow();
  var pass = 0;
  cases.forEach(function (c) {
    var obj = JSON.parse(callApi_(c[1]));
    var good = !obj.ok && obj.error.code === c[2];
    if (good) pass++;
    Logger.log('■ %s → %s %s', c[0], good ? '거절(정상)' : '⚠ 확인 필요',
      obj.ok ? JSON.stringify(obj.data) : obj.error.code + ': ' + obj.error.message);
  });
  var histAfter = histSh.getLastRow();
  Logger.log('■ 결과: %s / %s 거절, 변경이력 행 수 %s → %s %s',
    pass, cases.length, histBefore, histAfter, (pass === cases.length && histBefore === histAfter) ? '→ 통과' : '→ 확인 필요');
  return pass === cases.length && histBefore === histAfter;
}

// ───────────────────────── 7단계: 변경이력 API ─────────────────────────

var HISTORY_FIELDS = ['date', 'dept', 'item', 'amount', 'memo', 'author', 'status'];

/** 변경이력 시트 → [{ at, action, id, before, after, changes, _row }] (시트 순서 = 오래된 순) */
function readHistory_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.HISTORY);
  if (!sh) throw appError_('NOT_READY', "'" + SHEET.HISTORY + "' 시트가 없습니다. setupSheets 를 먼저 실행하세요.");
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS.HISTORY.length).getValues()
    .map(function (r, i) {
      var before = parseJsonCell_(r[3]);
      var after = parseJsonCell_(r[4]);
      return {
        at: cellToText_(r[0]),
        action: cellToText_(r[1]),
        id: cellToText_(r[2]),
        before: before,
        after: after,
        changes: diffExpense_(before, after),
        _row: i + 2
      };
    })
    .filter(function (h) { return h.id; });
}

/** JSON 칸 해석. 비었으면 null, 깨졌으면 { _raw: 원문 } */
function parseJsonCell_(v) {
  var s = cellToText_(v);
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return { _raw: s }; }
}

/** 이전값 → 새값에서 바뀐 필드 목록 [{ field, from, to }] (등록은 빈 목록) */
function diffExpense_(before, after) {
  if (!before || !after || before._raw || after._raw) return [];
  return HISTORY_FIELDS
    .filter(function (k) { return String(before[k]) !== String(after[k]); })
    .map(function (k) { return { field: k, from: before[k], to: after[k] }; });
}

/**
 * history: 변경이력 (최신순) → { total, count, rows }
 * - id 를 주면 그 지출의 이력만, 없으면 전체
 * - limit 기본 50, 최대 500
 */
function apiHistory_(req) {
  var id = req.id === undefined || req.id === null ? '' : String(req.id).trim();
  var limit = req.limit === undefined || req.limit === null || req.limit === '' ? 50 : Number(req.limit);
  if (!isFinite(limit) || Math.floor(limit) !== limit || limit < 1 || limit > 500) {
    throw appError_('VALIDATION', 'limit 은 1~500 사이의 정수여야 합니다.');
  }
  var rows = readHistory_().filter(function (h) { return !id || h.id === id; });
  rows.reverse();   // 시트에 쌓인 순서의 역순 = 최신순
  return {
    id: id,
    total: rows.length,
    count: Math.min(rows.length, limit),
    rows: rows.slice(0, limit).map(publicExpense_)
  };
}

// ───────────────────────── 7단계: 편집기 테스트 ─────────────────────────

/**
 * 변경이력 점검 (시트를 바꾸지 않음).
 * 1) history API 동작   2) 모든 지출에 '등록' 이력이 있는지
 * 3) 각 지출의 마지막 이력 '새값'이 지금 시트 값과 같은지 (이력 누락·시트 직접 수정 발견)
 * 4) 지출 ID 중복이 없는지 (동시 등록 점검)
 */
function testHistory() {
  // 1) API
  [
    ['최근 5건', { action: 'history', limit: 5 }],
    ['E0001 이력', { action: 'history', id: 'E0001' }],
    ['[실패 예상] limit 0', { action: 'history', limit: 0 }]
  ].forEach(function (c) {
    var obj = JSON.parse(callApi_(c[1]));
    Logger.log('■ %s → %s', c[0], obj.ok
      ? obj.data.count + '/' + obj.data.total + '건 ' + JSON.stringify(obj.data.rows.map(function (h) {
          return h.at + ' ' + h.action + ' ' + h.id + (h.changes.length ? ' (' + h.changes.map(function (x) { return x.field; }).join(',') + ')' : '');
        }))
      : 'ERROR ' + obj.error.code + ': ' + obj.error.message);
  });

  // 2)~4) 정합성
  var expenses = readExpenses_();
  var history = readHistory_();
  var lastById = {}, createdById = {};
  history.forEach(function (h) {
    lastById[h.id] = h;
    if (h.action === ACTION.CREATE) createdById[h.id] = true;
  });

  var problems = [];
  var seen = {};
  expenses.forEach(function (e) {
    if (seen[e.id]) problems.push(e.id + ': ID 중복 (행 ' + seen[e.id] + ', ' + e._row + ')');
    seen[e.id] = e._row;
    if (!createdById[e.id]) problems.push(e.id + ": '등록' 이력 없음");
    var last = lastById[e.id];
    if (!last || !last.after || last.after._raw) {
      problems.push(e.id + ': 마지막 이력의 새값을 읽을 수 없음');
    } else if (!sameAsExpected_(e, last.after)) {
      problems.push(e.id + ': 시트 값과 마지막 이력 새값이 다름 (이력 없이 시트를 직접 고쳤을 수 있음) ' +
        HISTORY_FIELDS.concat(['updatedAt']).filter(function (k) { return String(last.after[k]) !== String(e[k]); }).join(','));
    }
  });

  var counts = {};
  history.forEach(function (h) { counts[h.action] = (counts[h.action] || 0) + 1; });
  Logger.log('■ 지출 %s행 (정상 %s / 삭제 %s), 변경이력 %s행 %s',
    expenses.length,
    expenses.filter(function (e) { return e.status === STATUS.ACTIVE; }).length,
    expenses.filter(function (e) { return e.status === STATUS.DELETED; }).length,
    history.length, JSON.stringify(counts));
  problems.forEach(function (p) { Logger.log('  ⚠ %s', p); });
  Logger.log('■ 정합성 점검: 문제 %s건 → %s', problems.length, problems.length ? '확인 필요' : '통과');
  return problems.length === 0;
}

// ───────────────────────── 8단계: 배포 전 전체 점검 ─────────────────────────

/**
 * 모든 편집기 테스트를 차례로 실행한다 (시트를 바꾸지 않는 사례만 사용).
 * 배포 전에 이것 하나만 실행해서 '■ 전체 점검' 줄을 확인하면 된다.
 */
function testAll() {
  Logger.log('══════ 팀 예산관리 v%s 전체 점검 ══════', APP_VERSION);
  if (!authConfigured_()) {
    Logger.log('══════ 전체 점검: 중단 - 로그인 비밀번호가 아직 없습니다. 스프레드시트 메뉴 [예산관리] → [로그인 비밀번호 설정] 먼저 ══════');
    return;
  }
  var names = ['testAuth', 'testRead', 'testWrite', 'testUpdate', 'testDelete', 'testHistory'];
  var fns = { testAuth: testAuth, testRead: testRead, testWrite: testWrite, testUpdate: testUpdate, testDelete: testDelete, testHistory: testHistory };
  var failed = [];
  names.forEach(function (n) {
    Logger.log('────── %s ──────', n);
    try {
      var r = fns[n]();
      if (r === false) failed.push(n);
    } catch (e) {
      failed.push(n + ' (예외: ' + e.message + ')');
      Logger.log('  ⚠ 예외: %s', e.message);
    }
  });
  revokeTestToken_();
  Logger.log('══════ 전체 점검: %s ══════', failed.length
    ? '확인 필요 - ' + failed.join(', ') + ' (위 로그에서 "확인 필요"/⚠ 줄을 보세요)'
    : '통과 (' + names.length + '개 테스트)');
}

// ───────────────────────── 10단계(v1.1): 공유 비밀번호 로그인 ─────────────────────────
//
// - 비밀번호 원문은 어디에도 저장하지 않는다. 스크립트 속성에 솔트와 SHA-256 해시만 둔다.
// - 로그인하면 무작위 토큰을 발급하고 서버 캐시에 6시간 보관한다 (CacheService 최대치. 서버 사정으로 더 일찍 지워질 수 있음).
// - 비밀번호를 바꾸면 세대(AUTH_GEN)가 바뀌어 기존 토큰이 모두 무효가 된다.
// - Apps Script 는 요청자의 IP 를 모르므로 로그인 실패 잠금은 전체 공통이다 (prd.md 9.3).

var AUTH = {
  PROP_SALT: 'AUTH_SALT',
  PROP_HASH: 'AUTH_HASH',
  PROP_GEN: 'AUTH_GEN',
  SESSION_TTL: 21600,      // 6시간 (초)
  MIN_LENGTH: 8,
  FAIL_LIMIT: 5,           // 10분 안에 5회 실패하면
  FAIL_WINDOW: 600,        //   (초)
  LOCK_SECONDS: 600,       // 10분간 잠금
  FAIL_DELAY_MS: 1000      // 실패 시 지연
};

var testToken = null;      // 편집기 테스트 실행 중에만 쓰는 토큰

/** 스프레드시트를 열면 [예산관리] 메뉴를 만든다 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('예산관리')
    .addItem('로그인 비밀번호 설정', 'showPasswordDialog')
    .addItem('로그인 상태 보기', 'showAuthStatus')
    .addToUi();
}

/** 비밀번호 입력 창 (입력값이 화면에 보이지 않도록 HTML 창 사용) */
function showPasswordDialog() {
  var html = HtmlService.createHtmlOutput(
    '<style>body{font-family:sans-serif;font-size:14px}input{width:100%;padding:6px;margin:4px 0 10px;box-sizing:border-box}' +
    'button{padding:6px 14px}#msg{margin-top:10px;white-space:pre-line}</style>' +
    '<div>팀이 함께 쓸 로그인 비밀번호 (' + AUTH.MIN_LENGTH + '자 이상)</div>' +
    '<input type="password" id="p1" autocomplete="new-password">' +
    '<div>한 번 더 입력</div>' +
    '<input type="password" id="p2" autocomplete="new-password">' +
    '<button id="b" onclick="save()">저장</button>' +
    '<div id="msg"></div>' +
    '<script>' +
    'function save(){var a=document.getElementById("p1").value,b=document.getElementById("p2").value,m=document.getElementById("msg");' +
    'if(a!==b){m.textContent="두 입력이 다릅니다.";return;}' +
    'document.getElementById("b").disabled=true;m.textContent="저장 중…";' +
    'google.script.run.withSuccessHandler(function(r){m.textContent=r;setTimeout(function(){google.script.host.close()},2500);})' +
    '.withFailureHandler(function(e){m.textContent=e.message;document.getElementById("b").disabled=false;}).saveLoginPassword(a);}' +
    '</script>'
  ).setWidth(360).setHeight(260);
  SpreadsheetApp.getUi().showModalDialog(html, '로그인 비밀번호 설정');
}

/**
 * 비밀번호 저장 (위 창에서만 호출). 솔트+해시만 저장하고, 세대를 바꿔 기존 로그인을 모두 끊는다.
 * 웹앱(doPost)으로는 부를 수 없다 (ROUTES 에 없음).
 */
function saveLoginPassword(password) {
  password = String(password || '');
  if (password.length < AUTH.MIN_LENGTH) throw new Error('비밀번호는 ' + AUTH.MIN_LENGTH + '자 이상이어야 합니다.');
  var props = PropertiesService.getScriptProperties();
  var salt = Utilities.getUuid();
  props.setProperties({
    AUTH_SALT: salt,
    AUTH_HASH: hashPassword_(salt, password),
    AUTH_GEN: Utilities.getUuid()
  });
  CacheService.getScriptCache().removeAll(['auth:fails', 'auth:lockUntil']);
  return '저장했습니다. 기존 로그인은 모두 끊겼습니다.\n이 비밀번호를 팀에 안전하게 전달하세요.';
}

/** 메뉴: 비밀번호 설정 여부·잠금 상태 (비밀번호·해시는 보여 주지 않음) */
function showAuthStatus() {
  var cache = CacheService.getScriptCache();
  var lockUntil = Number(cache.get('auth:lockUntil') || 0);
  var msg = '비밀번호: ' + (authConfigured_() ? '설정됨' : '없음 (아무도 로그인할 수 없음)') +
    '\n최근 실패: ' + (cache.get('auth:fails') || 0) + '회' +
    '\n잠금: ' + (lockUntil > Date.now() ? Math.ceil((lockUntil - Date.now()) / 60000) + '분 남음' : '없음');
  SpreadsheetApp.getUi().alert('로그인 상태', msg, SpreadsheetApp.getUi().ButtonSet.OK);
}

function authConfigured_() {
  var p = PropertiesService.getScriptProperties();
  return !!(p.getProperty(AUTH.PROP_HASH) && p.getProperty(AUTH.PROP_SALT) && p.getProperty(AUTH.PROP_GEN));
}

function hashPassword_(salt, password) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

/** 길이가 같으면 끝까지 비교 (응답 시간으로 정답을 추측하기 어렵게) */
function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 세션 발급 → 토큰 */
function issueSession_() {
  var gen = PropertiesService.getScriptProperties().getProperty(AUTH.PROP_GEN);
  if (!gen) throw appError_('NOT_CONFIGURED', '로그인 비밀번호가 아직 설정되지 않았습니다. 관리자에게 문의하세요.');
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('sess:' + token, gen, AUTH.SESSION_TTL);
  return token;
}

/** 유효한 토큰인지 확인. 아니면 NOT_CONFIGURED 또는 UNAUTHORIZED */
function requireSession_(token) {
  var gen = PropertiesService.getScriptProperties().getProperty(AUTH.PROP_GEN);
  if (!gen) throw appError_('NOT_CONFIGURED', '로그인 비밀번호가 아직 설정되지 않았습니다. 관리자에게 문의하세요.');
  var t = typeof token === 'string' ? token : '';
  if (!/^[0-9a-f]{64}$/.test(t) || CacheService.getScriptCache().get('sess:' + t) !== gen) {
    throw appError_('UNAUTHORIZED', '로그인이 필요합니다. (로그인하지 않았거나 시간이 지나 만료되었습니다)');
  }
}

/** login: { password } → { token, expiresIn } */
function apiLogin_(req) {
  if (!authConfigured_()) throw appError_('NOT_CONFIGURED', '로그인 비밀번호가 아직 설정되지 않았습니다. 관리자에게 문의하세요.');
  var cache = CacheService.getScriptCache();
  var lockUntil = Number(cache.get('auth:lockUntil') || 0);
  if (lockUntil > Date.now()) {
    throw appError_('LOCKED', '로그인 실패가 많아 잠시 잠겼습니다. 약 ' + Math.ceil((lockUntil - Date.now()) / 60000) + '분 뒤 다시 시도하세요.');
  }
  var password = typeof req.password === 'string' ? req.password : '';
  if (!password) throw appError_('VALIDATION', '비밀번호를 입력하세요.');

  var props = PropertiesService.getScriptProperties();
  var ok = safeEqual_(hashPassword_(props.getProperty(AUTH.PROP_SALT), password), props.getProperty(AUTH.PROP_HASH));
  if (!ok) {
    var fails = Number(cache.get('auth:fails') || 0) + 1;
    if (fails >= AUTH.FAIL_LIMIT) {
      cache.put('auth:lockUntil', String(Date.now() + AUTH.LOCK_SECONDS * 1000), AUTH.LOCK_SECONDS);
      cache.remove('auth:fails');
    } else {
      cache.put('auth:fails', String(fails), AUTH.FAIL_WINDOW);
    }
    Utilities.sleep(AUTH.FAIL_DELAY_MS);
    throw appError_('LOGIN_FAILED', '비밀번호가 틀렸습니다.' +
      (fails >= AUTH.FAIL_LIMIT ? ' 실패가 많아 ' + (AUTH.LOCK_SECONDS / 60) + '분간 잠깁니다.' : ''));
  }
  cache.remove('auth:fails');
  return { token: issueSession_(), expiresIn: AUTH.SESSION_TTL };
}

/** logout: { token } → 서버에서 토큰 삭제 (없는 토큰이어도 성공 처리) */
function apiLogout_(req) {
  if (typeof req.token === 'string' && /^[0-9a-f]{64}$/.test(req.token)) {
    CacheService.getScriptCache().remove('sess:' + req.token);
  }
  return { loggedOut: true };
}

// ───────────────────────── 10단계: 편집기 테스트 ─────────────────────────

/** 편집기 테스트용 토큰 (한 번 실행하는 동안 재사용) */
function testToken_() {
  if (!testToken) testToken = issueSession_();
  return testToken;
}

function revokeTestToken_() {
  if (testToken) apiLogout_({ token: testToken });
  testToken = null;
}

/**
 * 인증 점검. 시트는 바꾸지 않는다.
 * '틀린 비밀번호' 1회가 실패 횟수에 잡히지만, 테스트 전에 실패 기록이 없었으면 끝나고 지운다.
 * (맞는 비밀번호 로그인은 화면에서 확인한다. 테스트는 비밀번호를 모른다.)
 */
function testAuth() {
  if (!authConfigured_()) {
    Logger.log('■ 로그인 비밀번호가 없습니다. 스프레드시트 메뉴 [예산관리] → [로그인 비밀번호 설정] 먼저 → 확인 필요');
    return false;
  }
  var cache = CacheService.getScriptCache();
  var hadFails = cache.get('auth:fails') !== null;
  var props = PropertiesService.getScriptProperties();
  var fake = new Array(65).join('a');

  var tmp = issueSession_();
  var cases = [
    ['토큰 없이 조회', { action: 'meta' }, 'UNAUTHORIZED'],
    ['가짜 토큰', { action: 'list', token: fake }, 'UNAUTHORIZED'],
    ['형식이 다른 토큰', { action: 'summary', token: '123' }, 'UNAUTHORIZED'],
    ['토큰 없이 등록', { action: 'create', date: '2026-12-01', dept: '개발팀', item: '교육비', amount: 1, memo: 'x', author: 'x' }, 'UNAUTHORIZED'],
    ['토큰 없이 이력', { action: 'history' }, 'UNAUTHORIZED'],
    ['빈 비밀번호', { action: 'login', password: '' }, 'VALIDATION'],
    ['틀린 비밀번호', { action: 'login', password: 'wrong-' + Utilities.getUuid() }, 'LOGIN_FAILED'],
    ['발급 토큰으로 조회', { action: 'meta', token: tmp }, 'OK'],
    ['로그아웃', { action: 'logout', token: tmp }, 'OK'],
    ['로그아웃한 토큰으로 조회', { action: 'meta', token: tmp }, 'UNAUTHORIZED']
  ];
  var pass = 0;
  cases.forEach(function (c) {
    var obj = JSON.parse(callApiRaw_(c[1]));
    var got = obj.ok ? 'OK' : obj.error.code;
    var good = got === c[2];
    if (good) pass++;
    Logger.log('■ %s → %s (%s)', c[0], good ? '정상' : '⚠ 확인 필요', got + (obj.ok ? '' : ': ' + obj.error.message));
  });
  if (!hadFails) cache.remove('auth:fails');

  var hash = props.getProperty(AUTH.PROP_HASH) || '';
  var stored = /^[0-9a-f]{64}$/.test(hash);
  Logger.log('■ 저장 형태: 해시 %s (원문은 저장하지 않음) %s', stored ? '64자리' : '이상함', stored ? '' : '⚠ 확인 필요');
  Logger.log('■ 결과: %s / %s %s', pass, cases.length, (pass === cases.length && stored) ? '→ 통과' : '→ 확인 필요');
  return pass === cases.length && stored;
}
