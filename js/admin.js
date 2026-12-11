// 관리자 화면. 실제 쓰기 권한은 database.rules.json 이 서버에서 검사한다.
import { state, backend, run, refresh, today } from './app.js';
import { DEFAULT_BALANCE } from './config.js';
import { SAMPLE_STOCKS, DEFAULT_PRICE, FOUNDER_SHARES, grantShares, assetsOf } from './market.js';
import { DEFAULT_COMPANY, ASPECTS, evaluate, offerOf, winnerOf, play, dayKey } from './company.js';
import { $, $$, esc, won, time, setHTML, icon, toast, ask, openDialog, safeUrl } from './ui.js';

const SECTIONS = [['students', '학생'], ['stocks', '종목'], ['market', '시장 운영'], ['ceo', '경영 모드'], ['notice', '공지']];
let section = 'students';

const personName = (uid) => state.profiles[uid]?.name || state.accounts[uid]?.nickname || '알 수 없음';
const idOf = (uid) => state.profiles[uid]?.studentId || '';
const sortedUids = () => Object.keys(state.accounts).sort((a, b) => idOf(a).localeCompare(idOf(b), 'ko', { numeric: true }));
const options = (selected) => state.settings.categories.map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');

const SCORED = Object.keys(ASPECTS).filter((k) => k !== 'finance');
const companyOf = (s) => ({ ...DEFAULT_COMPANY, ...s?.ceo });
const companyFrom = (v) => {
  const c = Object.fromEntries(['fund', ...SCORED].map((k) => [k, Number(v[k])]));
  return { ...c, total: evaluate(c).total };
};
const stockFields = (s = {}) => `<div class="grid2">
  <label class="field"><span>기업명</span><input name="name" required maxlength="30" value="${esc(s.name)}"></label>
  <label class="field"><span>카테고리</span><select name="category">${options(s.category)}</select></label>
  <label class="field"><span>${s.id ? '현재 주가' : '상장가'} (원)</span><input name="price" type="number" min="1" step="1" required value="${esc(s.price ?? DEFAULT_PRICE)}"></label>
  <label class="field"><span>자본금 (원)</span><input name="fund" type="number" min="0" step="1" required value="${esc(s.ceo?.fund ?? DEFAULT_COMPANY.fund)}"></label>
  <label class="field"><span>포스터 이미지 주소</span><input name="poster" type="url" placeholder="https://" value="${esc(s.poster)}"></label></div>
  <fieldset class="scores-in"><legend>기업 평가 (0~100점, 50점이 보통)</legend>${SCORED.map((k) => `<label class="field"><span>${ASPECTS[k]}</span><input name="${k}" type="number" min="0" max="100" step="1" required value="${esc(companyOf(s)[k])}"></label>`).join('')}<p class="muted">재무 점수는 자본금으로 자동 계산합니다.</p></fieldset>
  <label class="field"><span>발표 자료 이미지 주소 (한 줄에 하나)</span><textarea name="slides" rows="2">${esc(Object.values(s.slides || {}).join('\n'))}</textarea></label>
  <label class="field"><span>기업 소개</span><textarea name="desc" rows="3">${esc(s.desc)}</textarea></label>`;

/* ---------- 화면 ---------- */
// 입력란이 있는 틀은 탭을 열 때 한 번만 그리고, 실시간 값은 data-slot 안에서만 갱신한다.
const FRAMES = {
  students: () => `<section class="panel"><div class="head"><h2>가입 신청</h2><form data-form="approve-all" class="inline">
      <label>시작 투자금 <input id="grant" type="number" min="0" step="1" value="${DEFAULT_BALANCE}"></label><button class="btn small">모두 승인</button></form></div><div data-slot="joins"></div></section>
    <section class="panel" data-slot="nicks" hidden></section>
    <section class="panel"><div class="head"><h2>학생 계정</h2><span class="muted" data-slot="count"></span></div><div data-slot="users"></div></section>
    <section class="panel" data-slot="blocked" hidden></section>`,
  stocks: () => `<section class="panel"><div class="head"><h2>상장 종목</h2><div class="inline"><button class="btn small" data-admin="samples">예시 9종 추가</button><button class="btn small" data-admin="boost">전 종목 30% 올리기</button><button class="btn small" data-admin="reset-prices">시작가로 되돌리기</button></div></div><div data-slot="stocks"></div></section>
    <section class="panel"><h2>새 종목 상장</h2><form data-form="add-stock">${stockFields()}<div class="actions"><button class="btn primary">상장하기</button></div></form></section>
    <section class="panel"><h2>카테고리</h2><div data-slot="cats" class="tags"></div><form data-form="add-cat" class="inline"><input name="name" required maxlength="12" placeholder="새 카테고리" aria-label="새 카테고리"><button class="btn small">추가</button></form></section>`,
  market: () => `<section class="panel" data-slot="market"></section>
    <section class="panel"><h2>거래 조건</h2><form data-form="terms"><div class="grid2">
      <label class="field"><span>매도 수수료 (%)</span><input name="sellFeePercent" type="number" min="0" max="50" step="0.1" required value="${state.settings.market.sellFeePercent}"></label>
      <label class="field"><span>1주당 주가 변동 (시작가의 %)</span><input name="perShare" type="number" min="0.01" max="1" step="0.01" required value="${state.settings.market.perShare}"></label></div>
      <p class="muted">1주를 사면 주가가 이만큼 오르고, 1주를 팔면 이만큼 내립니다. 매도 수수료를 0.5%보다 낮추면 프로그램으로 실시간 변동을 예측해 이익을 낼 수 있습니다.</p><div class="actions"><button class="btn primary">저장</button></div></form></section>
    <section class="panel"><h2>기록 정리와 초기화</h2><div>
      <div class="row"><div><b>주가 기록과 시장 소식 삭제</b><p class="muted">현재 주가가 새 시작가가 됩니다.</p></div><button class="btn" data-admin="cleanup">삭제</button></div>
      <div class="row"><div><b>학급 전체 자산 초기화</b><p class="muted">모든 학생의 현금, 보유 주식, 거래 내역을 처음으로 되돌립니다.</p></div><button class="btn danger" data-admin="reset-all">초기화</button></div></div></section>`,
  ceo: () => `<section class="panel" data-slot="ceo-top"></section><section class="panel"><h2>임원진</h2><p class="muted">한 기업에 여러 명을 임명할 수 있습니다. 한 학생은 한 기업만 맡습니다. 처음 임명되면 그 회사 주식 ${FOUNDER_SHARES}주를 받습니다.</p><div data-slot="ceo-list"></div></section>`,
  notice: () => `<section class="panel"><h2>학급 공지</h2><form data-form="notice">
    <label class="field"><span>제목</span><input name="title" required maxlength="60" value="${esc(state.settings.notice?.title)}"></label>
    <label class="field"><span>내용</span><textarea name="content" rows="3" maxlength="300">${esc(state.settings.notice?.content)}</textarea></label>
    <div class="actions"><button type="button" class="btn" data-admin="clear-notice">공지 내리기</button><button class="btn primary">모든 학생에게 게시</button></div></form></section>`,
};

export function renderAdmin(view) {
  view.innerHTML = `<div class="head"><h1>관리자</h1></div>
    <div class="seg wide-seg" role="tablist">${SECTIONS.map(([k, l]) => `<button role="tab" data-admin="section" data-section="${k}" aria-selected="${k === section}">${l}</button>`).join('')}</div>
    <div class="admin">${FRAMES[section]()}</div>`;
}

const slot = (name, html) => setHTML($(`[data-slot="${name}"]`), html);
const uidButton = (action, uid, label, cls = '') => `<button class="btn small ${cls}" data-admin="${action}" data-uid="${esc(uid)}" data-key="${action}-${esc(uid)}">${label}</button>`;

const SLOTS = {
  students() {
    const joins = Object.entries(state.joinRequests).sort((a, b) => a[1].at - b[1].at);
    slot('joins', joins.map(([uid, j]) => `<div class="row"><div><b>${esc(j.studentId)} ${esc(j.name)}</b><p class="muted">${esc(j.email)}, ${time(j.at, true)}</p></div><div class="inline">${uidButton('block', uid, '차단', 'quiet-danger')}${uidButton('reject', uid, '거절')}${uidButton('approve', uid, '승인', 'primary')}</div></div>`).join('')
      || '<p class="muted">대기 중인 신청이 없습니다.</p>');
    $('[data-form="approve-all"] button').disabled = !joins.length;

    const nicks = Object.entries(state.nicknameRequests);
    $('[data-slot="nicks"]').hidden = !nicks.length;
    slot('nicks', `<h2>닉네임 변경 신청</h2><div>${nicks.map(([uid, n]) => `<div class="row"><div><b>${esc(n)}</b><p class="muted">${esc(personName(uid))} 학생, 지금은 ${esc(state.accounts[uid]?.nickname)}</p></div><div class="inline">${uidButton('nick-no', uid, '거절')}${uidButton('nick-ok', uid, '승인', 'primary')}</div></div>`).join('')}</div>`);

    const blocked = Object.entries(state.blockedUsers);
    $('[data-slot="blocked"]').hidden = !blocked.length;
    slot('blocked', `<h2>차단한 계정</h2><div>${blocked.map(([uid, x]) => `<div class="row"><div><b>${esc(x.studentId)} ${esc(x.name)}</b><p class="muted">${time(x.at, true)}에 차단</p></div>${uidButton('unblock', uid, '차단 해제')}</div>`).join('')}</div>`);

    const uids = sortedUids();
    slot('count', `${uids.length}명`);
    slot('users', uids.length ? `<div class="table flat"><table><thead><tr><th>학번</th><th>이름</th><th>닉네임</th><th class="r">현금</th><th class="r">주식</th><th class="r">관리</th></tr></thead><tbody>${uids.map((uid) => {
      const a = state.accounts[uid];
      return `<tr><td>${esc(idOf(uid))}</td><td><b>${esc(personName(uid))}</b></td><td>${esc(a.nickname)}</td><td class="r">${won(a.balance)}</td><td class="r">${won(assetsOf(a, state.stocks).stockValue)}</td><td class="r"><span class="inline end">${uidButton('nick', uid, '닉네임')}${uidButton('cash', uid, '잔액')}${uidButton('shares', uid, '주식')}${state.blockedUsers[uid] || uid === state.user.uid ? '' : uidButton('block', uid, '차단', 'quiet-danger')}${uidButton('remove', uid, '삭제', 'quiet-danger')}</span></td></tr>`;
    }).join('')}</tbody></table></div>` : '<p class="muted">가입한 학생이 없습니다. 학생이 Google 계정으로 로그인해 신청하면 위에 나타납니다.</p>');
  },

  stocks() {
    slot('stocks', Object.values(state.stocks).map((s) => `<div class="row"><div><b>${esc(s.name)}</b><p class="muted">${esc(s.category)}, 시작가 ${won(s.openPrice)}</p></div><div class="inline"><b>${won(s.price)}</b><button class="btn small" data-admin="edit" data-sid="${esc(s.id)}" data-key="edit-${esc(s.id)}">수정</button><button class="btn small quiet-danger" data-admin="delist" data-sid="${esc(s.id)}" data-key="delist-${esc(s.id)}">폐지</button></div></div>`).join('')
      || '<p class="muted">상장된 종목이 없습니다. 예시 종목을 추가하거나 새로 상장하세요.</p>');
    const select = $('[data-form="add-stock"] select');
    const list = options(select.value);
    if (select._html !== list && document.activeElement !== select) { select.innerHTML = list; select._html = list; }
    slot('cats', state.settings.categories.map((c, i) => `<span class="tag">${esc(c)}<button data-admin="del-cat" data-i="${i}" aria-label="${esc(c)} 삭제">${icon('close')}</button></span>`).join(''));
  },

  market() {
    const m = state.settings.market;
    slot('market', `<h2>시장 상태</h2><div>
      <div class="row"><div><b>개장과 마감</b><p class="muted">마감하면 학생들이 거래할 수 없습니다.</p></div><div class="seg"><button data-admin="status" data-v="open" aria-selected="${m.status === 'open'}">개장</button><button data-admin="status" data-v="closed" aria-selected="${m.status !== 'open'}">마감</button></div></div>
      <div class="row"><div><b>실시간 주가 변동</b><p class="muted">개장 중에 한 명이라도 접속해 있으면 10초마다 모든 주가가 0.4% 안팎으로 움직입니다. 평가가 좋은 기업일수록 조금 더 잘 오릅니다.</p></div><button class="btn ${m.live ? '' : 'primary'}" data-admin="live">${m.live ? '끄기' : '켜기'}</button></div></div>`);
  },

  ceo() {
    const on = state.settings.ceo.enabled;
    const key = dayKey(today());
    const sids = Object.keys(state.stocks).filter((sid) => Object.keys(state.board[sid] || {}).length);
    const voted = sids.filter((sid) => state.votes[key]?.[sid]);
    slot('ceo-top', `<h2>경영 모드</h2><div>
      <div class="row"><div><b>경영 모드</b><p class="muted">켜면 임원으로 임명된 학생에게 경영실 메뉴가 나타납니다.</p></div><div class="seg"><button data-admin="ceo-on" data-v="1" aria-selected="${on}">켜기</button><button data-admin="ceo-on" data-v="" aria-selected="${!on}">끄기</button></div></div>
      <div class="row"><div><b>오늘 투표 집계</b><p class="muted">투표가 들어온 기업 ${voted.length}곳의 결정을 실행합니다. 집계한 기업은 오늘 다시 투표할 수 없습니다. 집계하지 않은 투표는 다음 날 관리자가 접속할 때 자동으로 실행됩니다.</p></div><button class="btn primary" data-admin="settle" ${on && voted.length ? '' : 'disabled'}>집계하고 실행</button></div></div>`);
    const free = sortedUids().filter((u) => !Object.values(state.board).some((b) => b[u]));
    slot('ceo-list', Object.values(state.stocks).map((s) => {
      const members = Object.keys(state.board[s.id] || {});
      const votes = state.votes[key]?.[s.id] || {};
      const info = !members.length ? '임원 없음' : state.results[key]?.[s.id] ? '오늘 집계 완료' : `${members.length}명 중 ${members.filter((u) => votes[u]).length}명 투표`;
      return `<div class="row board"><div><b>${esc(s.name)}</b><p class="muted">평가 ${evaluate(companyOf(s)).total}점, 자본금 ${won(companyOf(s).fund)}, ${info}</p>
        ${members.length ? `<div class="tags">${members.map((u) => `<span class="tag">${esc(personName(u))}<button data-admin="board-out" data-sid="${esc(s.id)}" data-uid="${esc(u)}" aria-label="${esc(personName(u))} 임원 해임">${icon('close')}</button></span>`).join('')}</div>` : ''}</div>
        <select data-change="board-in" data-sid="${esc(s.id)}" aria-label="${esc(s.name)} 임원 추가" ${free.length ? '' : 'disabled'}><option value="">${free.length ? '임원 추가' : '추가할 학생 없음'}</option>${free.map((u) => `<option value="${esc(u)}">${esc(idOf(u))} ${esc(personName(u))}</option>`).join('')}</select></div>`;
    }).join('') || '<p class="muted">먼저 종목을 상장하세요.</p>');
  },
};
export const refreshAdmin = () => SLOTS[section]?.();

/* ---------- 동작 ---------- */
const approveChanges = (uid, balance) => {
  const j = state.joinRequests[uid];
  return {
    [`accounts/${uid}`]: { nickname: j.name, balance, initialBalance: balance },
    [`profiles/${uid}`]: { name: j.name, studentId: j.studentId, email: j.email },
    [`joinRequests/${uid}`]: null,
  };
};
const grant = () => {
  const n = Math.floor(Number($('#grant').value));
  return $('#grant').value !== '' && n >= 0 ? n : DEFAULT_BALANCE;
};
const setPrice = (out, sid, price) => {
  out[`stocks/${sid}/price`] = price;
  out[`history/${sid}/${backend.newKey('history')}`] = { p: price, t: backend.ts };
};
const allPrices = (fn) => {
  const out = {};
  Object.values(state.stocks).forEach((s) => setPrice(out, s.id, fn(s)));
  return out;
};
const listStock = (out, id, s) => {
  out[`stocks/${id}`] = { seed: 1000 + Math.floor(Math.random() * 90000), ...s };
  out[`history/${id}/${backend.newKey('history')}`] = { p: s.price, t: backend.ts };
};

const DO = {
  section(b) { section = b.dataset.section; renderAdmin($('#view')); refreshAdmin(); },

  approve: (b) => run(approveChanges(b.dataset.uid, grant()), `${state.joinRequests[b.dataset.uid].name} 학생을 승인했습니다.`),
  async reject(b) {
    const { uid } = b.dataset;
    if (await ask({ title: `${state.joinRequests[uid].name} 학생의 신청을 거절할까요?`, message: '학생은 다시 신청할 수 있습니다.', ok: '거절', danger: true })) await run({ [`joinRequests/${uid}`]: null });
  },
  'nick-ok': (b) => run({ [`accounts/${b.dataset.uid}/nickname`]: state.nicknameRequests[b.dataset.uid], [`nicknameRequests/${b.dataset.uid}`]: null }, '닉네임을 바꿨습니다.'),
  'nick-no': (b) => run({ [`nicknameRequests/${b.dataset.uid}`]: null }, '신청을 거절했습니다.'),
  async nick(b) {
    const { uid } = b.dataset;
    const v = await ask({ title: `${personName(uid)} 학생의 닉네임`, label: '새 닉네임', value: state.accounts[uid].nickname, ok: '저장', attrs: 'maxlength="12"' });
    if (v) await run({ [`accounts/${uid}/nickname`]: v, [`nicknameRequests/${uid}`]: null }, '닉네임을 바꿨습니다.');
  },
  async cash(b) {
    const { uid } = b.dataset;
    const v = await ask({ title: `${personName(uid)} 학생의 현금`, label: '새 잔액 (원)', type: 'number', value: state.accounts[uid].balance, ok: '저장', attrs: 'min="0" step="1"' });
    if (v !== null) await run({ [`accounts/${uid}/balance`]: Number(v) }, '잔액을 바꿨습니다.');
  },
  shares(b) {
    const { uid } = b.dataset;
    const port = state.accounts[uid].portfolio || {};
    openDialog(`<form class="ask" data-form="shares"><h2>${esc(personName(uid))} 학생의 보유 주식</h2><input type="hidden" name="uid" value="${esc(uid)}">
      <div class="scroll">${Object.values(state.stocks).map((s) => `<label class="row"><span><b>${esc(s.name)}</b><small>${won(s.price)}</small></span><input name="s:${esc(s.id)}" type="number" min="0" step="1" value="${port[s.id]?.qty || 0}"></label>`).join('') || '<p class="muted">상장된 종목이 없습니다.</p>'}</div>
      <div class="actions"><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`, { className: 'small' });
  },
  async block(b) {
    const { uid } = b.dataset;
    const who = state.profiles[uid] || state.joinRequests[uid];
    if (!who) return;
    if (!await ask({ title: `${who.name} 학생을 차단할까요?`, message: '이 계정으로는 앱을 볼 수도, 거래하거나 다시 가입을 신청할 수도 없습니다. 자산은 남아 있고, 나중에 해제할 수 있습니다.', ok: '차단', danger: true })) return;
    await run({ ...leaveBoards(uid), [`joinRequests/${uid}`]: null, [`blocked/${uid}`]: { name: who.name, studentId: who.studentId, at: backend.ts } }, `${who.name} 학생을 차단했습니다.`);
  },
  unblock: (b) => run({ [`blocked/${b.dataset.uid}`]: null }, '차단을 해제했습니다.'),
  async remove(b) {
    const { uid } = b.dataset;
    if (!await ask({ title: `${personName(uid)} 학생 계정을 삭제할까요?`, message: '자산과 거래 내역이 모두 지워지며 되돌릴 수 없습니다.', ok: '삭제', danger: true })) return;
    const out = Object.fromEntries(['accounts', 'profiles', 'transactions', 'nicknameRequests'].map((k) => [`${k}/${uid}`, null]));
    Object.assign(out, leaveBoards(uid));
    Object.values(state.stocks).filter((s) => s.founders?.[uid]).forEach((s) => { out[`stocks/${s.id}/founders/${uid}`] = null; });
    await run(out, '계정을 삭제했습니다.');
  },

  async samples() {
    const out = {};
    Object.entries(SAMPLE_STOCKS).filter(([id]) => !state.stocks[id]).forEach(([id, s]) => listStock(out, id, s));
    if (Object.keys(out).length) await run(out, '예시 종목을 추가했습니다.');
    else toast('예시 종목이 이미 모두 있습니다.');
  },
  async boost() {
    if (await ask({ title: '모든 주가를 30% 올릴까요?', ok: '올리기' })) await run(allPrices((s) => Math.floor(s.price * 1.3)), '모든 주가를 30% 올렸습니다.');
  },
  async 'reset-prices'() {
    if (await ask({ title: '모든 주가를 시작가로 되돌릴까요?', ok: '되돌리기' })) await run(allPrices((s) => s.openPrice), '시작가로 되돌렸습니다.');
  },
  edit(b) {
    const s = state.stocks[b.dataset.sid];
    openDialog(`<form class="ask" data-form="edit-stock"><h2>종목 수정</h2><input type="hidden" name="id" value="${esc(s.id)}"><input type="hidden" name="was" value="${esc(s.price)}"><input type="hidden" name="wasCompany" value="${esc(JSON.stringify(companyFrom(companyOf(s))))}">${stockFields(s)}
      <div class="actions"><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`, { className: 'medium' });
  },
  async delist(b) {
    const s = state.stocks[b.dataset.sid];
    if (!await ask({ title: `${s.name} 종목을 상장 폐지할까요?`, message: '이 주식을 가진 학생은 보유분의 가치를 잃습니다. 되돌릴 수 없습니다.', ok: '상장 폐지', danger: true })) return;
    const out = Object.fromEntries(['stocks', 'history', 'ticks', 'ceo/board'].map((k) => [`${k}/${s.id}`, null]));
    Object.entries(state.accounts).forEach(([uid, a]) => { if (a.portfolio?.[s.id]) out[`accounts/${uid}/portfolio/${s.id}`] = null; });
    await run(out, `${s.name} 종목을 상장 폐지했습니다.`);
  },
  async 'del-cat'(b) {
    const list = state.settings.categories;
    const c = list[b.dataset.i];
    if (list.length < 2) toast('카테고리는 하나 이상 있어야 합니다.', 'error');
    else if (Object.values(state.stocks).some((s) => s.category === c)) toast('이 카테고리를 쓰는 종목이 있습니다. 종목을 먼저 옮기세요.', 'error');
    else await run({ 'settings/categories': list.filter((x) => x !== c) });
  },

  status: (b) => run({ 'settings/market/status': b.dataset.v }, b.dataset.v === 'open' ? '시장을 열었습니다.' : '시장을 마감했습니다.'),
  live: () => run({ 'settings/market/live': !state.settings.market.live }, state.settings.market.live ? '실시간 변동을 껐습니다.' : '실시간 변동을 켰습니다.'),
  async cleanup() {
    if (!await ask({ title: '주가 기록과 시장 소식을 삭제할까요?', message: '되돌릴 수 없습니다.', ok: '삭제', danger: true })) return;
    const out = { news: null, history: null };
    Object.values(state.stocks).forEach((s) => { out[`stocks/${s.id}/openPrice`] = s.price; });
    await run(out, '기록을 삭제했습니다.');
  },
  async 'reset-all'() {
    const v = await ask({ title: '학급 전체 자산을 초기화할까요?', message: `모든 학생의 주식과 거래 내역이 지워지며 되돌릴 수 없습니다. 임원은 자기 회사 주식 ${FOUNDER_SHARES}주로 다시 시작합니다.`, label: '새 시작 투자금 (원)', type: 'number', value: DEFAULT_BALANCE, ok: '초기화', danger: true, attrs: 'min="0" step="1"' });
    if (v === null) return;
    const out = {};
    Object.keys(state.accounts).forEach((uid) => {
      const stock = Object.values(state.stocks).find((s) => state.board[s.id]?.[uid]);
      const g = stock && grantShares({ initialBalance: Number(v) }, stock);
      out[`accounts/${uid}/balance`] = Number(v);
      out[`accounts/${uid}/initialBalance`] = g ? g.initialBalance : Number(v);
      out[`accounts/${uid}/portfolio`] = g ? { [stock.id]: g.holding } : null;
      if (g) out[`stocks/${stock.id}/founders/${uid}`] = true;
      out[`transactions/${uid}`] = null;
    });
    await run(out, '학급 전체 자산을 초기화했습니다.');
  },

  'ceo-on': (b) => run({ 'settings/ceo/enabled': !!b.dataset.v }, b.dataset.v ? '경영 모드를 켰습니다.' : '경영 모드를 껐습니다.'),
  async settle() {
    if (!await ask({ title: '오늘 투표를 집계할까요?', message: '결정이 바로 실행되어 주가와 자본금이 바뀝니다. 되돌릴 수 없습니다.', ok: '집계' })) return;
    const n = await settleDay(today());
    if (n) toast(`기업 ${n}곳의 결정을 실행했습니다.`, 'success');
    else toast('실행할 수 있는 투표가 없습니다.');
  },
  'board-out': (b) => run(leaveBoards(b.dataset.uid), `${personName(b.dataset.uid)} 학생을 해임했습니다.`),

  async 'clear-notice'() {
    if (await run({ 'settings/notice': null }, '공지를 내렸습니다.')) $$('[data-form="notice"] input, [data-form="notice"] textarea').forEach((i) => { i.value = ''; });
  },
};
export const adminAction = (b) => DO[b.dataset.admin]?.(b);

/** 한 학생의 임원 자격과 오늘 투표를 지우는 변경 */
function leaveBoards(uid) {
  const out = {};
  const key = dayKey(today());
  Object.keys(state.board).filter((sid) => state.board[sid][uid]).forEach((sid) => {
    out[`ceo/board/${sid}/${uid}`] = null;
    if (state.votes[key]?.[sid]?.[uid]) out[`ceo/votes/${key}/${sid}/${uid}`] = null;
  });
  return out;
}

export function adminChange(el) {
  if (el.dataset.change !== 'board-in' || !el.value) return;
  const uid = el.value;
  const { sid } = el.dataset;
  el.blur();
  const s = state.stocks[sid];
  const out = { ...leaveBoards(uid), [`ceo/board/${sid}/${uid}`]: true };
  // 주식은 회사마다 한 번만 준다. 해임했다가 다시 임명해도 또 주지 않는다.
  const first = !s.founders?.[uid];
  if (first) {
    const g = grantShares(state.accounts[uid], s);
    out[`accounts/${uid}/portfolio/${sid}`] = g.holding;
    out[`accounts/${uid}/initialBalance`] = g.initialBalance;
    out[`stocks/${sid}/founders/${uid}`] = true;
  }
  run(out, `${personName(uid)} 학생을 ${s.name} 임원으로 임명했습니다.${first ? ` 주식 ${FOUNDER_SHARES}주를 지급했습니다.` : ''}`);
}

/* ---------- 투표 집계 ---------- */
const settling = new Set();

/** 하루치 투표를 실행한다. 결과 기록은 한 번만 쓸 수 있어 두 기기가 동시에 집계해도 한 번만 반영된다. */
async function settleDay(day) {
  const key = dayKey(day);
  let count = 0;
  for (const [sid, votes] of Object.entries(state.votes[key] || {})) {
    const s = state.stocks[sid];
    const id = `${key}/${sid}`;
    if (settling.has(id)) continue;
    settling.add(id);
    const company = companyOf(s);
    const win = s && !state.results[key]?.[sid] && winnerOf({ votes, members: state.board[sid], offer: offerOf(sid, day), fund: company.fund });
    const out = { [`ceo/votes/${id}`]: null };
    if (win) {
      const r = play(win.card, company, s.price);
      out[`ceo/results/${id}`] = { cardId: win.card.id, ok: r.ok, rate: r.rate, cardRate: r.cardRate, evalRate: r.evalRate, scores: r.scores, money: r.company.fund - company.fund, votes: win.votes, message: r.message, at: backend.ts };
      out[`stocks/${sid}/ceo`] = r.company;
      out[`news/${backend.newKey('news')}`] = { at: backend.ts, sid, rate: r.rate, message: `${win.card.title}: ${r.message}` };
      setPrice(out, sid, r.price);
    }
    try {
      await backend.update(out);
      if (win) count += 1;
    } catch (e) {
      console.warn(`집계하지 못함: ${id}`, e);
    }
    settling.delete(id);
  }
  return count;
}

/** 어제까지 집계하지 않은 투표를 관리자가 접속했을 때 실행한다. */
let settlingPast = false;
export async function settlePastDays() {
  if (settlingPast || !state.votesLoaded || !state.stocksLoaded || !state.settingsLoaded || !state.settings.ceo.enabled || !state.online) return;
  const days = Object.keys(state.votes).map((k) => Number(k.slice(1))).filter((d) => d < today()).sort((a, b) => a - b);
  if (!days.length) return;
  settlingPast = true;
  let n = 0;
  for (const d of days) n += await settleDay(d);
  if (n) toast(`지난 투표 ${n}건을 실행했습니다.`, 'success');
  // 실패한 투표가 남아 있으면 잠시 뒤 다시 시도한다.
  setTimeout(() => { settlingPast = false; refresh(); }, 5000);
}

const stockFrom = (v) => ({
  name: v.name,
  category: v.category,
  desc: v.desc,
  poster: safeUrl(v.poster),
  slides: v.slides.split(/[\n,]+/).map((x) => safeUrl(x.trim())).filter(Boolean),
});

const SUBMIT = {
  async 'approve-all'() {
    const uids = Object.keys(state.joinRequests);
    if (uids.length) await run(Object.assign({}, ...uids.map((u) => approveChanges(u, grant()))), `${uids.length}명을 승인했습니다.`);
  },
  async 'add-stock'(v, form) {
    const price = Number(v.price);
    const out = {};
    listStock(out, `ST_${Date.now().toString(36).toUpperCase()}`, { ...stockFrom(v), price, openPrice: price, ceo: companyFrom(v) });
    if (await run(out, `${v.name} 종목을 상장했습니다.`)) form.reset();
  },
  async 'edit-stock'(v, form) {
    const out = Object.fromEntries(Object.entries(stockFrom(v)).map(([k, x]) => [`stocks/${v.id}/${k}`, x]));
    // 창을 열어 둔 사이 주가가 움직였을 수 있으므로, 직접 고친 경우에만 주가를 덮어쓴다.
    const was = JSON.parse(v.wasCompany);
    Object.entries(companyFrom(v)).forEach(([k, x]) => { if (x !== was[k]) out[`stocks/${v.id}/ceo/${k}`] = x; });
    if (v.price !== v.was) setPrice(out, v.id, Number(v.price));
    if (await run(out, '종목 정보를 저장했습니다.')) form.closest('dialog').close();
  },
  async 'add-cat'(v, form) {
    if (state.settings.categories.includes(v.name)) toast('이미 있는 카테고리입니다.', 'error');
    else if (await run({ 'settings/categories': [...state.settings.categories, v.name] })) form.reset();
  },
  terms: (v) => run({ 'settings/market/sellFeePercent': Number(v.sellFeePercent), 'settings/market/perShare': Number(v.perShare) }, '거래 조건을 저장했습니다.'),
  notice: (v) => run({ 'settings/notice': { title: v.title, content: v.content, at: backend.ts } }, '공지를 게시했습니다.'),
  async shares(v, form) {
    const port = state.accounts[v.uid]?.portfolio || {};
    const out = {};
    Object.values(state.stocks).forEach((s) => {
      const qty = Math.floor(Number(v[`s:${s.id}`])) || 0;
      const had = port[s.id]?.qty || 0;
      if (qty === had) return;
      // 늘린 주식은 현재가로, 줄인 주식은 평균 매수가로 계산한다.
      const invested = qty > had ? (port[s.id]?.invested || 0) + (qty - had) * s.price : Math.round((port[s.id].invested / had) * qty);
      out[`accounts/${v.uid}/portfolio/${s.id}`] = qty > 0 ? { qty, invested } : null;
    });
    if (!Object.keys(out).length || await run(out, '보유 주식을 바꿨습니다.')) form.closest('dialog').close();
  },
};
export const adminSubmit = (kind, v, form) => SUBMIT[kind]?.(v, form);
