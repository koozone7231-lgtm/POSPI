// 관리자 화면. 실제 쓰기 권한은 database.rules.json 이 서버에서 검사한다.
import { state, backend, run, refresh } from './app.js';
import { DEFAULT_BALANCE } from './config.js';
import { CARDS, DEFAULT_CEO, SAMPLE_STOCKS, assetsOf } from './market.js';
import { $, $$, esc, won, time, setHTML, icon, toast, ask, openDialog, safeUrl } from './ui.js';

const SECTIONS = [['students', '학생'], ['stocks', '종목'], ['market', '시장 운영'], ['ceo', '경영 모드'], ['notice', '공지']];
const LIVE_MS = 10000;
const LIVE_RANGE = 0.004;
let section = 'students';
let liveTimer = null;

const personName = (uid) => state.profiles[uid]?.name || state.accounts[uid]?.nickname || '알 수 없음';
const idOf = (uid) => state.profiles[uid]?.studentId || '';
const sortedUids = () => Object.keys(state.accounts).sort((a, b) => idOf(a).localeCompare(idOf(b), 'ko', { numeric: true }));
const options = (selected) => state.settings.categories.map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');

const stockFields = (s = {}) => `<div class="grid2">
  <label class="field"><span>기업명</span><input name="name" required maxlength="30" value="${esc(s.name)}"></label>
  <label class="field"><span>카테고리</span><select name="category">${options(s.category)}</select></label>
  <label class="field"><span>${s.id ? '현재 주가' : '상장가'} (원)</span><input name="price" type="number" min="1" step="1" required value="${esc(s.price)}"></label>
  <label class="field"><span>포스터 이미지 주소</span><input name="poster" type="url" placeholder="https://" value="${esc(s.poster)}"></label></div>
  <label class="field"><span>발표 자료 이미지 주소 (한 줄에 하나)</span><textarea name="slides" rows="2">${esc(Object.values(s.slides || {}).join('\n'))}</textarea></label>
  <label class="field"><span>기업 소개</span><textarea name="desc" rows="3">${esc(s.desc)}</textarea></label>`;

/* ---------- 화면 ---------- */
// 입력란이 있는 틀은 탭을 열 때 한 번만 그리고, 실시간 값은 data-slot 안에서만 갱신한다.
const FRAMES = {
  students: () => `<section class="panel"><div class="head"><h2>가입 신청</h2><form data-form="approve-all" class="inline">
      <label>시작 투자금 <input id="grant" type="number" min="0" step="1" value="${DEFAULT_BALANCE}"></label><button class="btn small">모두 승인</button></form></div><div data-slot="joins"></div></section>
    <section class="panel" data-slot="nicks" hidden></section>
    <section class="panel"><div class="head"><h2>학생 계정</h2><span class="muted" data-slot="count"></span></div><div data-slot="users"></div></section>`,
  stocks: () => `<section class="panel"><div class="head"><h2>상장 종목</h2><div class="inline"><button class="btn small" data-admin="samples">예시 9종 추가</button><button class="btn small" data-admin="boost">전 종목 30% 올리기</button><button class="btn small" data-admin="reset-prices">시작가로 되돌리기</button></div></div><div data-slot="stocks"></div></section>
    <section class="panel"><h2>새 종목 상장</h2><form data-form="add-stock">${stockFields()}<div class="actions"><button class="btn primary">상장하기</button></div></form></section>
    <section class="panel"><h2>카테고리</h2><div data-slot="cats" class="tags"></div><form data-form="add-cat" class="inline"><input name="name" required maxlength="12" placeholder="새 카테고리" aria-label="새 카테고리"><button class="btn small">추가</button></form></section>`,
  market: () => `<section class="panel" data-slot="market"></section>
    <section class="panel"><h2>거래 조건</h2><form data-form="terms"><div class="grid2">
      <label class="field"><span>매도 수수료 (%)</span><input name="sellFeePercent" type="number" min="0" max="50" step="0.1" required value="${state.settings.market.sellFeePercent}"></label>
      <label class="field"><span>거래 영향도 (%)</span><input name="tradeImpact" type="number" min="0" max="5" step="0.1" required value="${state.settings.market.tradeImpact}"></label></div>
      <p class="muted">한 번 거래할 때마다 주가가 1% + √수량 × 영향도만큼 움직입니다. 최대 30%입니다.</p><div class="actions"><button class="btn primary">저장</button></div></form></section>
    <section class="panel"><h2>기록 정리와 초기화</h2><div>
      <div class="row"><div><b>주가 기록과 시장 소식 삭제</b><p class="muted">현재 주가가 새 시작가가 됩니다.</p></div><button class="btn" data-admin="cleanup">삭제</button></div>
      <div class="row"><div><b>학급 전체 자산 초기화</b><p class="muted">모든 학생의 현금, 보유 주식, 거래 내역을 처음으로 되돌립니다.</p></div><button class="btn danger" data-admin="reset-all">초기화</button></div></div></section>`,
  ceo: () => '<section class="panel" data-slot="ceo-top"></section><section class="panel"><h2>CEO 배정</h2><div data-slot="ceo-list"></div></section>',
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
    slot('joins', joins.map(([uid, j]) => `<div class="row"><div><b>${esc(j.studentId)} ${esc(j.name)}</b><p class="muted">${esc(j.email)}, ${time(j.at, true)}</p></div><div class="inline">${uidButton('reject', uid, '거절')}${uidButton('approve', uid, '승인', 'primary')}</div></div>`).join('')
      || '<p class="muted">대기 중인 신청이 없습니다.</p>');
    $('[data-form="approve-all"] button').disabled = !joins.length;

    const nicks = Object.entries(state.nicknameRequests);
    $('[data-slot="nicks"]').hidden = !nicks.length;
    slot('nicks', `<h2>닉네임 변경 신청</h2><div>${nicks.map(([uid, n]) => `<div class="row"><div><b>${esc(n)}</b><p class="muted">${esc(personName(uid))} 학생, 지금은 ${esc(state.accounts[uid]?.nickname)}</p></div><div class="inline">${uidButton('nick-no', uid, '거절')}${uidButton('nick-ok', uid, '승인', 'primary')}</div></div>`).join('')}</div>`);

    const uids = sortedUids();
    slot('count', `${uids.length}명`);
    slot('users', uids.length ? `<div class="table flat"><table><thead><tr><th>학번</th><th>이름</th><th>닉네임</th><th class="r">현금</th><th class="r">주식</th><th class="r">관리</th></tr></thead><tbody>${uids.map((uid) => {
      const a = state.accounts[uid];
      return `<tr><td>${esc(idOf(uid))}</td><td><b>${esc(personName(uid))}</b></td><td>${esc(a.nickname)}</td><td class="r">${won(a.balance)}</td><td class="r">${won(assetsOf(a, state.stocks).stockValue)}</td><td class="r"><span class="inline end">${uidButton('nick', uid, '닉네임')}${uidButton('cash', uid, '잔액')}${uidButton('shares', uid, '주식')}${uidButton('remove', uid, '삭제', 'quiet-danger')}</span></td></tr>`;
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
      <div class="row"><div><b>실시간 주가 변동</b><p class="muted">10초마다 모든 주가가 최대 0.4% 움직입니다. ${m.live && !liveTimer ? '다른 기기에서 실행 중입니다.' : '켠 기기에서 이 페이지를 열어 두어야 합니다.'}</p></div><button class="btn ${m.live ? '' : 'primary'}" data-admin="live">${m.live ? '끄기' : '켜기'}</button></div></div>`);
  },

  ceo() {
    const c = state.settings.ceo;
    const assigned = Object.keys(state.ceo.assignments).filter((sid) => state.stocks[sid]);
    const sent = assigned.filter((sid) => state.ceo.decisions[sid]);
    slot('ceo-top', `<h2>경영 시뮬레이션</h2><div>
      <div class="row"><div><b>경영 모드</b><p class="muted">켜면 배정된 학생에게 경영실 메뉴가 나타납니다.</p></div><div class="seg"><button data-admin="ceo-on" data-v="1" aria-selected="${c.enabled}">켜기</button><button data-admin="ceo-on" data-v="" aria-selected="${!c.enabled}">끄기</button></div></div>
      <div class="row"><div><b>${c.round}일차 집계</b><p class="muted">CEO ${assigned.length}명 중 ${sent.length}명이 제출했습니다. 제출한 기업의 주가가 10~19% 오르고 소식이 발표됩니다.</p></div><button class="btn primary" data-admin="round" ${sent.length ? '' : 'disabled'}>집계하고 반영</button></div></div>`);
    slot('ceo-list', Object.values(state.stocks).map((s) => `<div class="row"><label for="ceo-${esc(s.id)}"><b>${esc(s.name)}</b></label><select id="ceo-${esc(s.id)}" data-change="assign" data-sid="${esc(s.id)}"><option value="">배정 안 함</option>${sortedUids().map((u) => `<option value="${esc(u)}" ${state.ceo.assignments[s.id] === u ? 'selected' : ''}>${esc(idOf(u))} ${esc(personName(u))}</option>`).join('')}</select></div>`).join('')
      || '<p class="muted">먼저 종목을 상장하세요.</p>');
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
  out[`stocks/${id}`] = s;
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
  async remove(b) {
    const { uid } = b.dataset;
    if (!await ask({ title: `${personName(uid)} 학생 계정을 삭제할까요?`, message: '자산과 거래 내역이 모두 지워지며 되돌릴 수 없습니다.', ok: '삭제', danger: true })) return;
    const out = Object.fromEntries(['accounts', 'profiles', 'transactions', 'nicknameRequests'].map((k) => [`${k}/${uid}`, null]));
    Object.entries(state.ceo.assignments).forEach(([sid, u]) => {
      if (u === uid) { out[`ceo/assignments/${sid}`] = null; out[`ceo/decisions/${sid}`] = null; }
    });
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
    openDialog(`<form class="ask" data-form="edit-stock"><h2>종목 수정</h2><input type="hidden" name="id" value="${esc(s.id)}"><input type="hidden" name="was" value="${esc(s.price)}">${stockFields(s)}
      <div class="actions"><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`, { className: 'medium' });
  },
  async delist(b) {
    const s = state.stocks[b.dataset.sid];
    if (!await ask({ title: `${s.name} 종목을 상장 폐지할까요?`, message: '이 주식을 가진 학생은 보유분의 가치를 잃습니다. 되돌릴 수 없습니다.', ok: '상장 폐지', danger: true })) return;
    const out = Object.fromEntries(['stocks', 'history', 'ceo/assignments', 'ceo/decisions'].map((k) => [`${k}/${s.id}`, null]));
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
  async live() {
    if (state.settings.market.live) {
      clearInterval(liveTimer);
      liveTimer = null;
      await run({ 'settings/market/live': false }, '실시간 변동을 껐습니다.');
      return;
    }
    await backend.setOnDisconnect('settings/market/live', false);
    if (!await run({ 'settings/market/live': true }, '실시간 변동을 켰습니다.')) return;
    clearInterval(liveTimer);
    liveTimer = setInterval(tick, LIVE_MS);
    refresh();
  },
  async cleanup() {
    if (!await ask({ title: '주가 기록과 시장 소식을 삭제할까요?', message: '되돌릴 수 없습니다.', ok: '삭제', danger: true })) return;
    const out = { news: null, history: null };
    Object.values(state.stocks).forEach((s) => { out[`stocks/${s.id}/openPrice`] = s.price; });
    await run(out, '기록을 삭제했습니다.');
  },
  async 'reset-all'() {
    const v = await ask({ title: '학급 전체 자산을 초기화할까요?', message: '모든 학생의 주식과 거래 내역이 지워지며 되돌릴 수 없습니다.', label: '새 시작 투자금 (원)', type: 'number', value: DEFAULT_BALANCE, ok: '초기화', danger: true, attrs: 'min="0" step="1"' });
    if (v === null) return;
    const out = {};
    Object.keys(state.accounts).forEach((uid) => {
      out[`accounts/${uid}/balance`] = Number(v);
      out[`accounts/${uid}/initialBalance`] = Number(v);
      out[`accounts/${uid}/portfolio`] = null;
      out[`transactions/${uid}`] = null;
    });
    await run(out, '학급 전체 자산을 초기화했습니다.');
  },

  'ceo-on': (b) => run({ 'settings/ceo/enabled': !!b.dataset.v }, b.dataset.v ? '경영 모드를 켰습니다.' : '경영 모드를 껐습니다.'),
  async round() {
    const { round } = state.settings.ceo;
    if (!await ask({ title: `${round}일차를 집계할까요?`, message: '제출된 전략이 주가에 반영되고 다음 날로 넘어갑니다.', ok: '집계' })) return;
    const out = { 'settings/ceo/round': round + 1, 'ceo/decisions': null };
    Object.entries(state.ceo.decisions).forEach(([sid, d]) => {
      const s = state.stocks[sid];
      const card = CARDS.find((c) => c.id === d.cardId);
      if (!s || !card) return;
      const m = { ...DEFAULT_CEO, ...s.ceo };
      m.fund -= card.cost;
      if (card.stat) m[card.stat] += 20;
      const rate = 10 + Math.floor(Math.random() * 10);
      out[`stocks/${sid}/ceo`] = m;
      setPrice(out, sid, Math.floor(s.price * (1 + rate / 100)));
      out[`news/${backend.newKey('news')}`] = { at: backend.ts, sid, rate, message: `CEO ${state.accounts[d.uid]?.nickname || ''}의 '${card.title}' 전략이 시장에 반영됐습니다.` };
    });
    await run(out, `${round}일차 결과를 반영했습니다.`);
  },

  async 'clear-notice'() {
    if (await run({ 'settings/notice': null }, '공지를 내렸습니다.')) $$('[data-form="notice"] input, [data-form="notice"] textarea').forEach((i) => { i.value = ''; });
  },
};
export const adminAction = (b) => DO[b.dataset.admin]?.(b);

export function adminChange(el) {
  if (el.dataset.change !== 'assign') return;
  const { sid } = el.dataset;
  const uid = el.value;
  const out = { [`ceo/assignments/${sid}`]: uid || null, [`ceo/decisions/${sid}`]: null };
  // 한 학생은 한 기업만 맡는다.
  Object.entries(state.ceo.assignments).forEach(([s, u]) => {
    if (uid && u === uid && s !== sid) { out[`ceo/assignments/${s}`] = null; out[`ceo/decisions/${s}`] = null; }
  });
  el.blur();
  run(out, uid ? `${personName(uid)} 학생을 CEO로 배정했습니다.` : '배정을 해제했습니다.');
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
    listStock(out, `ST_${Date.now().toString(36).toUpperCase()}`, { ...stockFrom(v), price, openPrice: price });
    if (await run(out, `${v.name} 종목을 상장했습니다.`)) form.reset();
  },
  async 'edit-stock'(v, form) {
    const out = Object.fromEntries(Object.entries(stockFrom(v)).map(([k, x]) => [`stocks/${v.id}/${k}`, x]));
    // 창을 열어 둔 사이 주가가 움직였을 수 있으므로, 직접 고친 경우에만 주가를 덮어쓴다.
    if (v.price !== v.was) setPrice(out, v.id, Number(v.price));
    if (await run(out, '종목 정보를 저장했습니다.')) form.closest('dialog').close();
  },
  async 'add-cat'(v, form) {
    if (state.settings.categories.includes(v.name)) toast('이미 있는 카테고리입니다.', 'error');
    else if (await run({ 'settings/categories': [...state.settings.categories, v.name] })) form.reset();
  },
  terms: (v) => run({ 'settings/market/sellFeePercent': Number(v.sellFeePercent), 'settings/market/tradeImpact': Number(v.tradeImpact) }, '거래 조건을 저장했습니다.'),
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

/* 실시간 변동: 켠 관리자의 브라우저가 실행한다. 연결이 끊기면 서버가 자동으로 끈다. */
function tick() {
  const m = state.settings.market;
  if (!m.live) { clearInterval(liveTimer); liveTimer = null; refresh(); return; }
  if (m.status !== 'open' || !state.online) return;
  const move = (s) => Math.max(1, Math.round(s.price * (1 + (Math.random() * 2 - 1) * LIVE_RANGE)));
  backend.update(allPrices(move)).catch(console.error);
}
export function stopLive() {
  if (!liveTimer) return;
  clearInterval(liveTimer);
  liveTimer = null;
  backend.update({ 'settings/market/live': false }).catch(() => {});
}
