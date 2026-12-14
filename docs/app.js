/* 팀 예산관리 - 화면 로직 (빌드 도구·외부 라이브러리 없음)
 * 3단계: 조회 (필터, 집행률 표, 지출 목록)
 * 4단계: 등록 (입력 1차 검증, 예산 초과 경고)
 * 5단계: 수정 (목록 → 폼 채우기 → 저장, 동시 수정 충돌 안내)
 * 6단계: 삭제 (확인 후 상태만 '삭제'로, 삭제된 항목 보기)
 * 7단계: 변경이력 (최근 50건 / ID별, 바뀐 값 표시)
 * 11단계(v1.1): 로그인 (공용 비밀번호 → 서버가 준 토큰을 sessionStorage 에 보관, 모든 요청에 첨부)
 */
(function () {
  'use strict';

  var API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL || '').trim();

  // ───────── DOM ─────────
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    banner: $('banner'), loading: $('loading'),
    form: $('filterForm'), dept: $('fDept'), item: $('fItem'), from: $('fFrom'), to: $('fTo'),
    deleted: $('fDeleted'), btnSearch: $('btnSearch'), btnReset: $('btnReset'),
    summaryBody: $('summaryBody'), summaryPeriod: $('summaryPeriod'),
    listBody: $('listBody'), listCount: $('listCount'),
    entryForm: $('entryForm'), eDate: $('eDate'), eDept: $('eDept'), eItem: $('eItem'),
    eAmount: $('eAmount'), eAuthor: $('eAuthor'), eMemo: $('eMemo'),
    btnSave: $('btnSave'), btnClear: $('btnClear'),
    entryCard: $('entryCard'), entryTitle: $('entryTitle'),
    historyCard: $('historyCard'), historyForm: $('historyForm'), hId: $('hId'),
    btnHistAll: $('btnHistAll'), historyBody: $('historyBody'), historyInfo: $('historyInfo'),
    loginView: $('loginView'), loginForm: $('loginForm'), loginPw: $('loginPw'), btnLogin: $('btnLogin'),
    loginMsg: $('loginMsg'), appMain: $('appMain'), btnLogout: $('btnLogout')
  };

  // 토큰 없이 부르는 action (나머지는 모두 토큰 첨부)
  var PUBLIC_ACTIONS = { login: true, logout: true };
  // 로그인 토큰 보관 위치: 탭을 닫으면 지워지는 sessionStorage. 비밀번호는 어디에도 보관하지 않는다.
  var TOKEN_KEY = 'teamBudget.token';
  // 이 코드가 오면 로그인 화면으로 돌아간다
  var AUTH_ERRORS = { UNAUTHORIZED: true, NOT_CONFIGURED: true };

  var LIMIT = { MEMO: 200, AUTHOR: 30 };

  // editing: 수정 중인 지출 (null 이면 등록 모드), rows: 마지막으로 받은 목록
  // historyId: 변경이력을 볼 지출 ID ('' 이면 전체 최근 50건)
  // authLost: 로그인이 풀려 로그인 화면으로 돌아간 상태 (여러 요청이 동시에 실패해도 한 번만 처리)
  var state = { meta: null, reqSeq: 0, editing: null, rows: [], historyId: '', histSeq: 0, authLost: false };

  // ───────── API ─────────

  /**
   * Apps Script 호출. CORS 사전 요청을 피하려고 text/plain 으로 보낸다.
   * 성공 시 { data, warnings }, 실패 시 Error(code, message) 를 던진다.
   */
  function api(action, params) {
    var body = Object.assign({ action: action }, params || {});
    if (!PUBLIC_ACTIONS[action]) body.token = getToken();
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    })
      .then(function (res) {
        if (!res.ok) throw makeError('HTTP_' + res.status, '서버 응답 오류 (HTTP ' + res.status + ')');
        return res.text();
      })
      .then(function (text) {
        var json;
        try { json = JSON.parse(text); } catch (e) {
          throw makeError('BAD_RESPONSE', '응답이 JSON이 아닙니다. 웹앱 배포 설정(액세스: 모든 사용자)을 확인하세요.');
        }
        if (!json.ok) {
          var e = makeError(json.error && json.error.code, json.error && json.error.message);
          if (AUTH_ERRORS[e.code] && !PUBLIC_ACTIONS[action]) onAuthLost(e);
          throw e;
        }
        return { data: json.data, warnings: json.warnings || [] };
      }, function (err) {
        if (err && err.code) throw err;
        throw makeError('NETWORK', '서버에 연결하지 못했습니다. 웹앱 주소와 네트워크를 확인하세요.');
      });
  }

  function makeError(code, message) {
    var e = new Error(message || '알 수 없는 오류');
    e.code = code || 'UNKNOWN';
    return e;
  }

  // ───────── 표시 도우미 ─────────

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }

  /** msg 는 문자열 또는 문자열 배열(줄마다 표시) */
  function showBanner(type, msg) {
    var lines = Array.isArray(msg) ? msg : [msg];
    el.banner.className = 'banner show ' + type;
    el.banner.innerHTML = lines.map(function (m) { return '<div class="line">' + esc(m) + '</div>'; }).join('');
    el.banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function hideBanner() { el.banner.className = 'banner'; el.banner.textContent = ''; }

  function setLoading(on) {
    el.loading.classList.toggle('show', on);
    el.btnSearch.disabled = on;
  }

  function fillSelect(select, values, emptyLabel) {
    select.innerHTML = '<option value="">' + esc(emptyLabel || '전체') + '</option>' +
      values.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('');
  }

  function defaultPeriod() {
    var y = new Date().getFullYear();
    el.from.value = y + '-01-01';
    el.to.value = y + '-12-31';
  }

  function currentFilter() {
    return {
      dept: el.dept.value,
      item: el.item.value,
      from: el.from.value,
      to: el.to.value,
      includeDeleted: el.deleted.checked
    };
  }

  // ───────── 렌더링 ─────────

  function rateCell(r) {
    if (r.rate === null) return '<td class="num">-</td>';
    var w = Math.min(r.rate, 100);
    return '<td class="num"><div class="rate"><div class="bar"><span style="width:' + w + '%"></span></div>' +
      '<span class="rate-text">' + r.rate.toFixed(1) + '%</span></div></td>';
  }

  function summaryTr(r, cls) {
    return '<tr class="' + (cls || '') + ' lv-' + esc(r.level) + '">' +
      '<td>' + esc(r.dept) + '</td><td>' + esc(r.item) + '</td>' +
      '<td class="num">' + won(r.budget) + '</td>' +
      '<td class="num">' + won(r.spent) + '</td>' +
      '<td class="num remain">' + won(r.remain) + '</td>' +
      rateCell(r) + '</tr>';
  }

  function renderSummary(s) {
    if (!s.rows.length) {
      el.summaryBody.innerHTML = '<tr><td colspan="6" class="empty">해당하는 예산이 없습니다.</td></tr>';
      return;
    }
    var html = '';
    s.deptTotals.forEach(function (t) {
      s.rows.filter(function (r) { return r.dept === t.dept; })
        .forEach(function (r) { html += summaryTr(r); });
      html += summaryTr(t, 'dept-total');
    });
    if (s.deptTotals.length > 1) html += summaryTr(s.total, 'grand-total');
    el.summaryBody.innerHTML = html;

    var f = s.filter;
    el.summaryPeriod.textContent = (f.from || '처음') + ' ~ ' + (f.to || '끝') + ' 집행 기준';
  }

  function renderList(l) {
    state.rows = l.rows;
    el.listCount.textContent = l.count + '건';
    if (!l.rows.length) {
      el.listBody.innerHTML = '<tr><td colspan="10" class="empty">조건에 맞는 지출이 없습니다.</td></tr>';
      return;
    }
    el.listBody.innerHTML = l.rows.map(function (r) {
      var deleted = r.status === '삭제';
      var editing = state.editing && state.editing.id === r.id;
      return '<tr class="' + (deleted ? 'deleted' : '') + (editing ? ' editing' : '') + '">' +
        '<td>' + esc(r.date) + '</td>' +
        '<td>' + esc(r.id) + '</td>' +
        '<td>' + esc(r.dept) + '</td>' +
        '<td>' + esc(r.item) + '</td>' +
        '<td class="num">' + won(r.amount) + '</td>' +
        '<td class="memo">' + esc(r.memo) + '</td>' +
        '<td>' + esc(r.author) + '</td>' +
        '<td class="status"><span class="badge' + (deleted ? ' deleted' : '') + '">' + esc(r.status) + '</span></td>' +
        '<td>' + esc(r.updatedAt) + '</td>' +
        '<td class="actions">' + (deleted ? '' :
          '<button type="button" class="small secondary" data-act="edit" data-id="' + esc(r.id) + '">수정</button>' +
          '<button type="button" class="small danger" data-act="delete" data-id="' + esc(r.id) + '">삭제</button>') +
          '<button type="button" class="small ghost" data-act="history" data-id="' + esc(r.id) + '">이력</button>' +
        '</td>' +
        '</tr>';
    }).join('');
  }

  // ───────── 동작 ─────────

  /** 집행률 표와 목록을 함께 새로 고친다. 늦게 도착한 이전 응답은 버린다. */
  function refresh() {
    var f = currentFilter();
    if (f.from && f.to && f.from > f.to) {
      showBanner('error', '시작일이 종료일보다 늦습니다.');
      return Promise.resolve();
    }
    var seq = ++state.reqSeq;
    hideBanner();
    setLoading(true);
    return Promise.all([api('summary', f), api('list', f)])
      .then(function (res) {
        if (seq !== state.reqSeq) return;
        renderSummary(res[0].data);
        renderList(res[1].data);
        loadHistory(state.historyId);
      })
      .catch(function (err) {
        if (seq !== state.reqSeq || AUTH_ERRORS[err.code]) return;
        showBanner('error', err.message + ' [' + err.code + ']');
      })
      .then(function () {
        if (seq === state.reqSeq) setLoading(false);
      });
  }

  // ───────── 등록 ─────────

  function today() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function entryFields() {
    return [el.eDate, el.eDept, el.eItem, el.eAmount, el.eAuthor, el.eMemo];
  }

  /** 화면 1차 검증. 문제가 있는 칸을 표시하고 메시지 배열을 돌려준다 (최종 검증은 서버) */
  function validateEntry() {
    var errors = [];
    var bad = [];
    entryFields().forEach(function (x) { x.classList.remove('invalid'); });

    if (!/^\d{4}-\d{2}-\d{2}$/.test(el.eDate.value)) { errors.push('일자를 입력하세요.'); bad.push(el.eDate); }
    if (!el.eDept.value) { errors.push('부서를 선택하세요.'); bad.push(el.eDept); }
    if (!el.eItem.value) { errors.push('항목을 선택하세요.'); bad.push(el.eItem); }
    var amt = Number(el.eAmount.value);
    if (el.eAmount.value === '' || !isFinite(amt) || Math.floor(amt) !== amt || amt <= 0) {
      errors.push('금액은 0보다 큰 정수(원)여야 합니다.'); bad.push(el.eAmount);
    }
    var author = el.eAuthor.value.trim();
    if (!author || author.length > LIMIT.AUTHOR) { errors.push('작성자를 ' + LIMIT.AUTHOR + '자 이하로 입력하세요.'); bad.push(el.eAuthor); }
    var memo = el.eMemo.value.trim();
    if (!memo || memo.length > LIMIT.MEMO) { errors.push('내용을 ' + LIMIT.MEMO + '자 이하로 입력하세요.'); bad.push(el.eMemo); }

    bad.forEach(function (x) { x.classList.add('invalid'); });
    if (bad.length) bad[0].focus();
    return errors;
  }

  function entryValues() {
    return {
      date: el.eDate.value,
      dept: el.eDept.value,
      item: el.eItem.value,
      amount: Number(el.eAmount.value),
      memo: el.eMemo.value.trim(),
      author: el.eAuthor.value.trim()
    };
  }

  /** 금액·내용만 비운다 (일자·부서·항목·작성자는 연속 입력 편의를 위해 유지) */
  function clearEntry(all) {
    el.eAmount.value = '';
    el.eMemo.value = '';
    if (all) {
      el.eDate.value = today();
      el.eDept.value = '';
      el.eItem.value = '';
      el.eAuthor.value = '';
    }
    entryFields().forEach(function (x) { x.classList.remove('invalid'); });
  }

  function onSave(ev) {
    ev.preventDefault();
    if (el.btnSave.disabled) return;            // 중복 클릭 방지
    var errors = validateEntry();
    if (errors.length) { showBanner('error', errors); return; }

    if (state.editing) { saveUpdate(); return; }

    el.btnSave.disabled = true;
    el.btnSave.textContent = '저장 중…';
    api('create', entryValues())
      .then(function (res) {
        var r = res.data.row;
        var s = res.data.budgetStatus;
        var lines = ['등록했습니다: ' + r.id + ' (' + r.date + ' ' + r.dept + ' / ' + r.item + ' ' + won(r.amount) + '원)'];
        if (s) lines.push(budgetLine(s));
        if (res.warnings.length) showBanner('warn', res.warnings.concat(lines));
        else showBanner('success', lines);
        clearEntry(false);
        return refreshKeepBanner();
      })
      .catch(function (err) {
        showBanner('error', '등록하지 못했습니다: ' + err.message + ' [' + err.code + ']');
      })
      .then(function () {
        el.btnSave.disabled = false;
        el.btnSave.textContent = state.editing ? '수정 저장' : '등록';
      });
  }

  // ───────── 수정 ─────────

  var FIELD_LABEL = { date: '일자', dept: '부서', item: '항목', amount: '금액', memo: '내용', author: '작성자' };

  function budgetLine(s) {
    return s ? s.year + '년 ' + s.dept + ' / ' + s.item + ' 집행률 ' + (s.rate === null ? '-' : s.rate + '%') +
      ' (' + won(s.spent) + ' / ' + won(s.budget) + '원)' : null;
  }

  /** 목록의 [수정] → 폼에 값을 채우고 수정 모드로 바꾼다 */
  function startEdit(id) {
    var r = state.rows.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    if (r.status === '삭제') { showBanner('error', '삭제된 지출은 수정할 수 없습니다.'); return; }
    state.editing = r;
    el.eDate.value = r.date;
    el.eDept.value = r.dept;
    el.eItem.value = r.item;
    el.eAmount.value = r.amount;
    el.eAuthor.value = r.author;
    el.eMemo.value = r.memo;
    entryFields().forEach(function (x) { x.classList.remove('invalid'); });
    el.entryTitle.textContent = '지출 수정 (' + r.id + ')';
    el.btnSave.textContent = '수정 저장';
    el.btnClear.textContent = '취소';
    el.entryCard.classList.add('edit-mode');
    markEditingRow();
    el.entryCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.eAmount.focus();
  }

  function endEdit() {
    state.editing = null;
    el.entryTitle.textContent = '지출 등록';
    el.btnSave.textContent = '등록';
    el.btnClear.textContent = '비우기';
    el.entryCard.classList.remove('edit-mode');
    markEditingRow();
  }

  function markEditingRow() {
    Array.prototype.forEach.call(el.listBody.querySelectorAll('button[data-act="edit"]'), function (b) {
      b.closest('tr').classList.toggle('editing', !!state.editing && b.getAttribute('data-id') === state.editing.id);
    });
  }

  // ───────── 변경이력 ─────────

  var HIST_LABEL = { date: '일자', dept: '부서', item: '항목', amount: '금액', memo: '내용', author: '작성자', status: '상태' };

  function histValue(k, v) {
    return k === 'amount' ? won(v) + '원' : String(v === null || v === undefined ? '' : v);
  }

  function changesCell(h) {
    if (h.after && h.after._raw !== undefined) return '<span class="chg">' + esc(h.after._raw) + '</span>';
    if (h.action === '등록' && h.after) {
      var a = h.after;
      return '<span class="chg">' + esc(a.date + ' ' + a.dept + ' / ' + a.item + ' ' + won(a.amount) + '원 · ' + a.memo + ' · ' + a.author) + '</span>';
    }
    if (!h.changes || !h.changes.length) return '<span class="chg k">(바뀐 값 없음)</span>';
    return h.changes.map(function (c) {
      return '<span class="chg"><span class="k">' + esc(HIST_LABEL[c.field] || c.field) + ':</span> ' +
        '<span class="from">' + esc(histValue(c.field, c.from)) + '</span> → ' +
        '<span class="to">' + esc(histValue(c.field, c.to)) + '</span></span>';
    }).join('');
  }

  /** id 가 비었으면 전체 최근 50건, 있으면 그 지출의 이력 */
  function loadHistory(id) {
    state.historyId = id || '';
    var seq = ++state.histSeq;
    el.historyInfo.textContent = '불러오는 중…';
    return api('history', state.historyId ? { id: state.historyId, limit: 500 } : { limit: 50 })
      .then(function (res) {
        if (seq !== state.histSeq) return;
        var d = res.data;
        el.historyInfo.textContent = (d.id ? d.id + ' 이력 ' : '전체 최근 ') + d.count + '건' +
          (d.total > d.count ? ' (총 ' + d.total + '건)' : '');
        if (!d.rows.length) {
          el.historyBody.innerHTML = '<tr><td colspan="4" class="empty">' +
            (d.id ? esc(d.id) + ' 의 이력이 없습니다. ID를 확인하세요.' : '이력이 없습니다.') + '</td></tr>';
          return;
        }
        el.historyBody.innerHTML = d.rows.map(function (h) {
          return '<tr><td>' + esc(h.at) + '</td>' +
            '<td><span class="act act-' + esc(h.action) + '">' + esc(h.action) + '</span></td>' +
            '<td>' + esc(h.id) + '</td>' +
            '<td class="changes">' + changesCell(h) + '</td></tr>';
        }).join('');
      })
      .catch(function (err) {
        if (seq !== state.histSeq) return;
        el.historyInfo.textContent = '';
        el.historyBody.innerHTML = '<tr><td colspan="4" class="empty">이력을 불러오지 못했습니다: ' +
          esc(err.message) + ' [' + esc(err.code) + ']</td></tr>';
      });
  }

  // ───────── 삭제 ─────────

  /** 확인 후 상태를 '삭제'로 바꾼다. 실제 행은 시트에 남는다. */
  function deleteExpense(id, btn) {
    var r = state.rows.filter(function (x) { return x.id === id; })[0];
    if (!r || r.status === '삭제') return;
    var ok = window.confirm('다음 지출을 삭제할까요?\n\n' + r.id + '  ' + r.date + '  ' + r.dept + ' / ' + r.item +
      '  ' + won(r.amount) + '원\n' + r.memo + '\n\n시트의 행은 남고 상태만 \'삭제\'로 바뀝니다. 집행액에서 빠집니다.');
    if (!ok) return;

    btn.disabled = true;
    api('delete', {
      id: r.id,
      expected: {
        date: r.date, dept: r.dept, item: r.item, amount: r.amount,
        memo: r.memo, author: r.author, status: r.status, updatedAt: r.updatedAt
      }
    })
      .then(function (res) {
        if (state.editing && state.editing.id === r.id) { endEdit(); clearEntry(false); }
        showBanner('success', ['삭제했습니다: ' + r.id + ' (' + r.dept + ' / ' + r.item + ' ' + won(r.amount) + '원)',
          '삭제된 건은 [삭제된 항목 보기]를 켜면 회색으로 보입니다.']);
        return refreshKeepBanner();
      })
      .catch(function (err) {
        btn.disabled = false;
        showBanner('error', '삭제하지 못했습니다: ' + err.message + ' [' + err.code + ']');
        if (err.code === 'CONFLICT' || err.code === 'NOT_FOUND') return refreshKeepBanner();
      });
  }

  function saveUpdate() {
    var target = state.editing;
    var params = entryValues();
    params.id = target.id;
    // 처음 본 값을 함께 보낸다. 그사이 다른 사람이 바꿨으면 서버가 CONFLICT 로 거절
    params.expected = {
      date: target.date, dept: target.dept, item: target.item, amount: target.amount,
      memo: target.memo, author: target.author, status: target.status, updatedAt: target.updatedAt
    };

    el.btnSave.disabled = true;
    el.btnSave.textContent = '저장 중…';
    api('update', params)
      .then(function (res) {
        var d = res.data;
        if (!d.changed) {
          showBanner('info', '바뀐 내용이 없어 저장하지 않았습니다 (' + target.id + ').');
          endEdit();
          clearEntry(false);
          return;
        }
        var lines = ['수정했습니다: ' + d.row.id + ' — ' +
          d.changedFields.map(function (k) { return FIELD_LABEL[k] || k; }).join(', ') + ' 변경'];
        var bl = budgetLine(d.budgetStatus);
        if (bl) lines.push(bl);
        showBanner(res.warnings.length ? 'warn' : 'success', res.warnings.concat(lines));
        endEdit();
        clearEntry(false);
        return refreshKeepBanner();
      })
      .catch(function (err) {
        showBanner('error', '수정하지 못했습니다: ' + err.message + ' [' + err.code + ']');
        if (err.code === 'CONFLICT' || err.code === 'NOT_FOUND') {
          endEdit();
          clearEntry(false);
          return refreshKeepBanner();
        }
      })
      .then(function () {
        el.btnSave.disabled = false;
        el.btnSave.textContent = state.editing ? '수정 저장' : '등록';
      });
  }

  /** 등록 후 결과 배너를 지우지 않고 표·목록만 새로 고친다 */
  function refreshKeepBanner() {
    var saved = { cls: el.banner.className, html: el.banner.innerHTML };
    return refresh().then(function () {
      if (el.banner.className.indexOf('error') < 0) {
        el.banner.className = saved.cls;
        el.banner.innerHTML = saved.html;
      }
    });
  }

  // ───────── 로그인 (11단계) ─────────

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }
  function setToken(t) {
    try { sessionStorage.setItem(TOKEN_KEY, t); } catch (e) { /* 저장할 수 없는 환경: 새로고침하면 다시 로그인 */ }
  }
  function clearToken() {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* 무시 */ }
  }

  function showLogin(msg, type) {
    el.appMain.hidden = true;
    el.btnLogout.hidden = true;
    el.loginView.hidden = false;
    el.loginMsg.className = 'login-msg' + (type ? ' ' + type : '');
    el.loginMsg.textContent = msg || '';
    el.loginPw.value = '';
    el.loginPw.focus();
  }

  function showApp() {
    el.loginView.hidden = true;
    el.appMain.hidden = false;
    el.btnLogout.hidden = false;
  }

  /** 화면에 남은 데이터를 모두 지운다 (로그아웃·만료 시) */
  function resetAppData() {
    state.reqSeq++; state.histSeq++;          // 진행 중인 응답은 버린다
    state.meta = null; state.rows = [];
    if (state.editing) endEdit();
    clearEntry(true);
    hideBanner();
    setLoading(false);
    fillSelect(el.dept, []); fillSelect(el.item, []);
    fillSelect(el.eDept, [], '선택'); fillSelect(el.eItem, [], '선택');
    el.summaryBody.innerHTML = '<tr><td colspan="6" class="empty">-</td></tr>';
    el.summaryPeriod.textContent = '';
    el.listBody.innerHTML = '<tr><td colspan="10" class="empty">-</td></tr>';
    el.listCount.textContent = '';
    el.historyBody.innerHTML = '<tr><td colspan="4" class="empty">-</td></tr>';
    el.historyInfo.textContent = '';
    el.hId.value = '';
    state.historyId = '';
  }

  /** 서버가 '로그인 필요'라고 하면 한 번만 로그인 화면으로 돌린다 */
  function onAuthLost(err) {
    if (state.authLost) return;
    state.authLost = true;
    clearToken();
    resetAppData();
    if (err.code === 'NOT_CONFIGURED') showLogin(err.message, 'error');
    else showLogin('로그인이 만료되었습니다. 다시 로그인하세요.', 'info');
  }

  function onLogin(ev) {
    ev.preventDefault();
    if (el.btnLogin.disabled) return;
    var pw = el.loginPw.value;
    if (!pw) { showLogin('비밀번호를 입력하세요.', 'error'); return; }

    el.btnLogin.disabled = true;
    el.btnLogin.textContent = '확인 중…';
    el.loginMsg.className = 'login-msg';
    el.loginMsg.textContent = '';
    api('login', { password: pw })
      .then(function (res) {
        setToken(res.data.token);
        el.loginPw.value = '';
        startApp();
      })
      .catch(function (err) {
        el.loginPw.value = '';
        el.loginPw.focus();
        el.loginMsg.className = 'login-msg error';
        el.loginMsg.textContent = err.message + (err.code === 'LOGIN_FAILED' || err.code === 'LOCKED' ? '' : ' [' + err.code + ']');
      })
      .then(function () {
        el.btnLogin.disabled = false;
        el.btnLogin.textContent = '로그인';
      });
  }

  function onLogout() {
    var t = getToken();
    clearToken();
    state.authLost = true;
    resetAppData();
    showLogin('로그아웃했습니다.', 'info');
    if (t) api('logout', { token: t }).catch(function () { /* 서버 정리에 실패해도 화면은 이미 로그아웃 */ });
  }

  /** 로그인된 상태로 화면을 열고 데이터를 불러온다 */
  function startApp() {
    state.authLost = false;
    showApp();
    setLoading(true);
    return api('meta')
      .then(function (res) {
        state.meta = res.data;
        fillSelect(el.dept, res.data.depts);
        fillSelect(el.item, res.data.items);
        fillSelect(el.eDept, res.data.depts, '선택');
        fillSelect(el.eItem, res.data.items, '선택');
        return refresh();
      })
      .catch(function (err) {
        setLoading(false);
        if (AUTH_ERRORS[err.code]) return;   // 이미 로그인 화면으로 돌아감
        showBanner('error', '초기 데이터를 불러오지 못했습니다: ' + err.message + ' [' + err.code + ']');
      });
  }

  function init() {
    defaultPeriod();
    el.eDate.value = today();

    if (!API_URL) {
      el.appMain.hidden = false;
      showBanner('info', 'docs/config.js 의 API_URL 에 Apps Script 웹앱 주소를 넣어 주세요.');
      el.btnSearch.disabled = true;
      el.btnSave.disabled = true;
      return;
    }

    el.entryForm.addEventListener('submit', onSave);
    el.btnClear.addEventListener('click', function () {
      if (state.editing) { endEdit(); clearEntry(false); } else { clearEntry(true); }
    });
    el.historyForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      loadHistory(el.hId.value.trim().toUpperCase());
    });
    el.btnHistAll.addEventListener('click', function () { el.hId.value = ''; loadHistory(''); });
    el.listBody.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'edit') startEdit(btn.getAttribute('data-id'));
      else if (act === 'delete') deleteExpense(btn.getAttribute('data-id'), btn);
      else if (act === 'history') {
        el.hId.value = btn.getAttribute('data-id');
        loadHistory(btn.getAttribute('data-id'));
        el.historyCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    entryFields().forEach(function (x) {
      x.addEventListener('input', function () { x.classList.remove('invalid'); });
    });

    el.form.addEventListener('submit', function (ev) { ev.preventDefault(); refresh(); });
    [el.dept, el.item, el.deleted].forEach(function (x) { x.addEventListener('change', refresh); });
    el.btnReset.addEventListener('click', function () {
      el.dept.value = ''; el.item.value = ''; el.deleted.checked = false;
      defaultPeriod();
      refresh();
    });

    el.loginForm.addEventListener('submit', onLogin);
    el.btnLogout.addEventListener('click', onLogout);

    // 이 탭에 토큰이 남아 있으면 바로 시작 (만료됐으면 서버가 UNAUTHORIZED → 로그인 화면)
    if (getToken()) startApp();
    else showLogin('', '');
  }

  init();
})();
