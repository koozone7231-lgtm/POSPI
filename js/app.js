import { ALLOWED_DOMAIN } from './config.js';
import { DEFAULT_SETTINGS, DEFAULT_CEO, CARDS, quote, tradeChanges, changeRate, assetsOf } from './market.js';
import { $, $$, esc, won, num, signed, pct, tone, time, safeUrl, setHTML, icon, mark, toast, openDialog, priceChart, sparkline } from './ui.js';
import { renderAdmin, refreshAdmin, adminAction, adminSubmit, adminChange, stopLive } from './admin.js';

const isDemo = new URLSearchParams(location.search).has('demo');
const { backend } = await import(isDemo ? './demo-backend.js' : './firebase-backend.js');

const emptyData = () => ({
  stocks: {}, history: {}, accounts: {}, profiles: {}, joinRequests: {}, nicknameRequests: {}, transactions: {}, news: {},
  settings: structuredClone(DEFAULT_SETTINGS), ceo: { assignments: {}, decisions: {} },
  myNicknameRequest: null, settingsLoaded: false, stocksLoaded: false,
});
const freshSession = () => ({ admin: undefined, account: undefined, request: undefined, tab: 'market', category: 'ALL', card: null, dismissed: null });

export const state = { user: null, online: true, ...freshSession(), ...emptyData() };
export { backend };

let subs = []; // 로그인한 동안의 구독
let dataSubs = []; // 시장에 들어와 있는 동안의 구독
const historySubs = new Map();
let screen = '';
let queued = false;

/* ---------- 구독 ---------- */
function stopData() {
  stopLive();
  dataSubs.forEach((off) => off());
  dataSubs = [];
  historySubs.forEach((off) => off());
  historySubs.clear();
  Object.assign(state, emptyData());
}

function startData() {
  const { uid } = state.user;
  const on = (path, fn, opt) => dataSubs.push(backend.on(path, (v) => { fn(v); refresh(); }, opt));

  on('stocks', (v) => {
    state.stocks = Object.fromEntries(Object.entries(v || {}).map(([id, s]) => [id, { id, ...s }]));
    state.stocksLoaded = true;
    for (const id of Object.keys(state.stocks)) {
      if (!historySubs.has(id)) {
        historySubs.set(id, backend.on(`history/${id}`, (h) => { state.history[id] = Object.values(h || {}); refresh(); }, { limit: 60 }));
      }
    }
    for (const [id, off] of historySubs) {
      if (!state.stocks[id]) { off(); historySubs.delete(id); delete state.history[id]; }
    }
  }, { onError: () => toast('시장 정보를 불러오지 못했습니다. 새로고침해 주세요.', 'error') });

  on('settings', (v) => {
    const s = v || {};
    state.settings = {
      market: { ...DEFAULT_SETTINGS.market, ...s.market },
      ceo: { ...DEFAULT_SETTINGS.ceo, ...s.ceo },
      categories: s.categories ? Object.values(s.categories) : DEFAULT_SETTINGS.categories,
      notice: s.notice || null,
    };
    state.settingsLoaded = true;
    // 첫 관리자 접속 때 기본 설정을 만든다. 보안 규칙이 이 값을 기준으로 거래를 검사한다.
    if (state.admin && !s.market) {
      run({ 'settings/market': DEFAULT_SETTINGS.market, 'settings/ceo': DEFAULT_SETTINGS.ceo, 'settings/categories': DEFAULT_SETTINGS.categories });
    }
  });
  on('accounts', (v) => { state.accounts = v || {}; });
  on('news', (v) => { state.news = v || {}; }, { limit: 30 });
  on('ceo', (v) => { state.ceo = { assignments: v?.assignments || {}, decisions: v?.decisions || {} }; });
  on(`transactions/${uid}`, (v) => { state.transactions = v || {}; }, { limit: 200 });
  on(`nicknameRequests/${uid}`, (v) => { state.myNicknameRequest = v; });
  if (state.admin) {
    on('joinRequests', (v) => { state.joinRequests = v || {}; });
    on('profiles', (v) => { state.profiles = v || {}; });
    on('nicknameRequests', (v) => { state.nicknameRequests = v || {}; });
  }
}

backend.onConnection((ok) => { state.online = ok; refresh(); });
backend.onAuth((user) => {
  subs.forEach((off) => off());
  subs = [];
  stopData();
  $$('dialog').forEach((d) => d.close());
  Object.assign(state, { user }, freshSession());
  if (user) {
    const on = (path, key, map = (v) => v) => {
      const apply = (v) => { state[key] = map(v); refresh(); };
      subs.push(backend.on(path, apply, { onError: () => apply(null) }));
    };
    on(`admins/${user.uid}`, 'admin', (v) => v === true);
    on(`accounts/${user.uid}`, 'account');
    on(`joinRequests/${user.uid}`, 'request');
  }
  refresh();
});

/* ---------- 화면 전환 ---------- */
export function refresh() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; draw(); });
}

function currentScreen() {
  if (!state.user) return 'login';
  if ([state.admin, state.account, state.request].includes(undefined)) return 'loading';
  if (state.admin || state.account) return 'main';
  if (state.request) return 'waiting';
  return state.user.email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`) ? 'join' : 'blocked';
}

function draw() {
  const next = currentScreen();
  if (next === screen) {
    if (next === 'main') refreshMain();
    return;
  }
  if (screen === 'main') stopData();
  screen = next;
  if (next === 'main') {
    if (!state.account) state.tab = 'admin';
    startData();
  }
  $('#app').innerHTML = SCREENS[next]();
  if (next === 'main') drawTab();
}

const gate = (inner) => `<main class="gate">
  <section class="gate-hero">
    <div class="brand">${mark}<span>POSPI</span></div>
    <div><h1>우리 반 스타트업에<br>투자하세요</h1><p>친구들이 만든 회사의 가치를 읽고 사고파는 실시간 모의 주식 시장</p></div>
    <svg class="hero-line" viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true"><path d="M0 168L38 160 70 172 112 140 150 148 196 112 232 126 270 118 318 78 352 96 398 88 440 52 482 66 530 34 566 42 600 14"/></svg>
  </section>
  <section class="gate-body"><div class="gate-card">${inner}</div></section></main>`;

const googleLogo = `<svg viewBox="0 0 18 18" aria-hidden="true">
  <path fill="#4285F4" d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/>
  <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/>
  <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042z"/>
  <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/></svg>`;

const signedIn = () => `<p class="signed">${esc(state.user.email)} <button class="text" data-act="logout">다른 계정 사용</button></p>`;

const SCREENS = {
  loading: () => '<div class="boot">계정을 확인하고 있습니다</div>',
  login: () => gate(isDemo
    ? `<h2>체험 모드</h2><p>예시 데이터로 둘러봅니다. 바꾼 내용은 저장되지 않습니다.</p>
      <button class="btn primary wide" data-act="login" data-as="student">학생으로 보기</button>
      <button class="btn wide" data-act="login" data-as="teacher">선생님으로 보기</button>
      <button class="btn wide" data-act="login" data-as="guest">처음 가입하는 학생으로 보기</button>`
    : `<h2>로그인</h2><p>학교 Google 계정(@${ALLOWED_DOMAIN})을 사용하세요.</p>
      <button class="google" data-act="login">${googleLogo}<span>Google 계정으로 로그인</span></button>
      <label class="check"><input type="checkbox" id="remember" checked> 이 기기에서 로그인 유지</label>`),
  join: () => gate(`<h2>가입 신청</h2><p>선생님이 확인하면 투자금을 받고 시작할 수 있습니다.</p>
    <form data-form="join">
      <label class="field"><span>학번</span><input name="studentId" required maxlength="12" inputmode="numeric" autocomplete="off"></label>
      <label class="field"><span>이름</span><input name="name" required maxlength="12" autocomplete="name"></label>
      <button class="btn primary wide">가입 신청</button>
    </form>${signedIn()}`),
  waiting: () => gate(`<h2>승인을 기다리고 있습니다</h2>
    <p>${esc(state.request.studentId)} ${esc(state.request.name)} 학생의 신청이 접수됐습니다. 선생님이 승인하면 이 화면이 자동으로 바뀝니다.</p>
    <button class="btn wide" data-act="cancel-join">신청 내용 고치기</button>${signedIn()}`),
  blocked: () => gate(`<h2>학교 계정이 아닙니다</h2><p>@${ALLOWED_DOMAIN} 계정으로 다시 로그인하세요.</p>${signedIn()}
    <details><summary>선생님이신가요?</summary><p>아래 UID를 Firebase의 관리자 목록에 등록하면 이 계정으로 관리할 수 있습니다.</p>
    <div class="uid"><code>${esc(state.user.uid)}</code><button class="btn small" data-act="copy-uid">복사</button></div></details>`),
  main: () => `<header class="top"><div class="bar">
      <button class="brand" data-tab="${state.account ? 'market' : 'admin'}" aria-label="POSPI 첫 화면">${mark}<span>POSPI</span></button>
      <nav id="nav" aria-label="주 메뉴"></nav>
      <div class="tools"><div id="me"></div>
        ${state.admin ? `<button class="icon-btn" data-tab="admin" title="관리자 (Ctrl+E)" aria-label="관리자">${icon('shield')}</button>` : ''}
        <button class="icon-btn" data-act="settings" title="설정" aria-label="설정">${icon('settings')}</button>
        <button class="icon-btn" data-act="logout" title="로그아웃" aria-label="로그아웃">${icon('out')}</button>
      </div></div></header>
    <div id="banner"></div><main class="page" id="view"></main><footer>MADE BY H-STUDIO</footer>`,
};

const TABS = [['market', '시장', 'market'], ['portfolio', '내 자산', 'wallet'], ['ceo', '경영실', 'building'], ['history', '거래 내역', 'list'], ['ranking', '순위', 'trophy']];
const myStockId = () => Object.keys(state.ceo.assignments).find((sid) => state.ceo.assignments[sid] === state.user?.uid && state.stocks[sid]);
const canManage = () => state.settings.ceo.enabled && !!myStockId();

function drawChrome() {
  const tabs = state.account ? TABS.filter(([id]) => id !== 'ceo' || canManage()) : [];
  setHTML($('#nav'), tabs.map(([id, label, ic]) => `<button data-tab="${id}" data-key="nav-${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></button>`).join(''));
  setHTML($('#me'), state.account ? `<b>${esc(state.account.nickname)}</b><span>${won(state.account.balance)}</span>` : '<b>관리자</b>');
  const n = state.settings.notice;
  setHTML($('#banner'), [
    state.online ? '' : '<div class="notice offline" role="alert"><p>서버와 연결이 끊겼습니다. 다시 연결하는 중입니다.</p></div>',
    isDemo ? '<div class="notice demo"><p>체험 모드입니다. 바꾼 내용은 저장되지 않습니다.</p></div>' : '',
    n && state.dismissed !== n.at ? `<div class="notice">${icon('megaphone')}<p><b>${esc(n.title)}</b>${esc(n.content)}</p><button class="icon-btn" data-act="dismiss" aria-label="공지 닫기">${icon('close')}</button></div>` : '',
  ].join(''));
}

function drawTab() {
  const view = $('#view');
  view._html = null;
  if (state.tab === 'admin') renderAdmin(view);
  refreshMain();
}

function refreshMain() {
  if (state.tab === 'ceo' && state.settingsLoaded && !canManage()) { state.tab = 'market'; drawTab(); return; }
  drawChrome();
  if (state.tab === 'admin') refreshAdmin();
  else setHTML($('#view'), VIEWS[state.tab]());
  refreshDetail();
}

function go(tab) {
  state.tab = tab;
  drawTab();
  scrollTo(0, 0);
}

/* ---------- 학생 화면 ---------- */
const rateTag = (r) => `<span class="rate ${tone(r)}">${pct(r)}</span>`;
const stockName = (sid) => state.stocks[sid]?.name || '상장 폐지 종목';
const points = (s) => (state.history[s.id]?.length ? state.history[s.id] : [{ p: s.price, t: 0 }]);

const assetSummary = (a) => `<section class="summary">
  <div class="lead"><span>총 자산</span><strong>${won(a.total)}</strong><em class="${tone(a.profit)}">${signed(a.profit)} (${pct(a.rate)})</em></div>
  <dl><div><dt>투자 가능 현금</dt><dd>${won(state.account.balance)}</dd></div><div><dt>주식 평가액</dt><dd>${won(a.stockValue)}</dd></div></dl></section>`;

function stockRow(s) {
  const r = changeRate(s);
  const qty = state.account?.portfolio?.[s.id]?.qty || 0;
  return `<button class="stock" data-stock="${esc(s.id)}" data-key="s-${esc(s.id)}">
    <span class="name"><b>${esc(s.name)}</b><small>${esc(s.category)}${qty ? `<i>${num(qty)}주 보유</i>` : ''}</small></span>
    ${sparkline(points(s), s.openPrice, tone(r))}<span class="price"><b>${won(s.price)}</b>${rateTag(r)}</span></button>`;
}

const VIEWS = {
  market() {
    if (!state.stocksLoaded) return '<div class="boot">시장 정보를 불러오는 중입니다</div>';
    const all = Object.values(state.stocks);
    const list = all.filter((s) => state.category === 'ALL' || s.category === state.category);
    const { status, live } = state.settings.market;
    const open = status === 'open';
    const news = Object.values(state.news).sort((x, y) => y.at - x.at).slice(0, 5);
    return `${assetSummary(assetsOf(state.account, state.stocks))}
      <div class="columns"><section>
        <div class="head"><h1>상장 스타트업</h1><span class="status ${open ? 'on' : ''}">${open ? `개장 중${live ? ', 실시간 변동' : ''}` : '마감'}</span></div>
        <div class="chips" role="group" aria-label="카테고리">${['ALL', ...state.settings.categories].map((c) => `<button data-cat="${esc(c)}" data-key="cat-${esc(c)}" aria-pressed="${state.category === c}">${c === 'ALL' ? '전체' : esc(c)}</button>`).join('')}</div>
        <div class="stocks">${list.map(stockRow).join('') || `<div class="empty">${all.length ? '이 카테고리에는 상장된 종목이 없습니다.' : '아직 상장된 종목이 없습니다. 선생님이 종목을 등록하면 여기에 나타납니다.'}</div>`}</div>
      </section><aside><h2>시장 소식</h2>${news.length
        ? `<ul class="news">${news.map((n) => `<li><div><b>${esc(stockName(n.sid))}</b><span class="${tone(n.rate)}">${pct(n.rate)}</span></div><p>${esc(n.message)}</p><time>${time(n.at, true)}</time></li>`).join('')}</ul>`
        : '<p class="muted">아직 발표된 소식이 없습니다.</p>'}</aside></div>`;
  },

  portfolio() {
    const a = assetsOf(state.account, state.stocks);
    return `${assetSummary(a)}<div class="head"><h1>보유 주식</h1></div>
      ${a.held.length ? `<div class="table"><table><thead><tr><th>종목</th><th class="r">수량</th><th class="r">평균 매수가</th><th class="r">현재가</th><th class="r">평가 금액</th><th class="r">수익률</th></tr></thead><tbody>
        ${a.held.map((h) => `<tr data-stock="${esc(h.stock.id)}"><td><button class="text strong" data-key="p-${esc(h.stock.id)}">${esc(h.stock.name)}</button></td><td class="r">${num(h.qty)}주</td><td class="r">${won(h.invested / h.qty)}</td><td class="r">${won(h.stock.price)}</td><td class="r"><b>${won(h.value)}</b></td><td class="r ${tone(h.rate)}"><b>${pct(h.rate)}</b></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty panel">보유한 주식이 없습니다.<button class="btn primary" data-tab="market">시장 둘러보기</button></div>'}`;
  },

  history() {
    const list = Object.values(state.transactions).sort((x, y) => y.at - x.at);
    return `<div class="head"><h1>거래 내역</h1></div>
      ${list.length ? `<div class="table"><table><thead><tr><th>일시</th><th>구분</th><th>종목</th><th class="r">체결가</th><th class="r">수량</th><th class="r">정산 금액</th></tr></thead><tbody>
        ${list.map((t) => `<tr><td class="muted">${time(t.at, true)}</td><td><b class="${t.type === 'buy' ? 'up' : 'down'}">${t.type === 'buy' ? '매수' : '매도'}</b></td><td>${esc(t.name)}</td><td class="r">${won(t.price)}</td><td class="r">${num(t.qty)}주</td><td class="r"><b>${t.type === 'buy' ? '-' : '+'}${won(t.total)}</b>${t.fee ? `<small>수수료 ${won(t.fee)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty panel">아직 거래 내역이 없습니다.<button class="btn primary" data-tab="market">첫 투자 시작하기</button></div>'}`;
  },

  ranking() {
    const list = Object.entries(state.accounts)
      .map(([uid, u]) => ({ uid, name: u.nickname, ...assetsOf(u, state.stocks) }))
      .sort((x, y) => y.total - x.total);
    return `<div class="head"><h1>자산 순위</h1><button class="btn small" data-act="settings">닉네임 바꾸기</button></div>
      <div class="table"><table><thead><tr><th>순위</th><th>닉네임</th><th class="r">총 자산</th><th class="r">수익률</th></tr></thead><tbody>
      ${list.map((u, i) => {
        const me = u.uid === state.user.uid;
        return `<tr class="${me ? 'mine' : ''}"><td><span class="rank r${i + 1}">${i + 1}</span></td><td><b>${esc(u.name)}</b>${me ? ' <span class="tag">나</span>' : ''}</td><td class="r"><b>${won(u.total)}</b></td><td class="r ${tone(u.rate)}">${pct(u.rate)}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  },

  ceo() {
    const sid = myStockId();
    const s = state.stocks[sid];
    if (!s) return '<div class="boot">기업 정보를 불러오는 중입니다</div>';
    const m = { ...DEFAULT_CEO, ...s.ceo };
    const sent = state.ceo.decisions[sid];
    const pick = state.card || sent?.cardId;
    return `<section class="summary">
        <div class="lead"><span>${esc(s.name)} 경영실, ${state.settings.ceo.round}일차</span><strong>${won(s.price)}</strong><em class="${tone(changeRate(s))}">시작가 대비 ${pct(changeRate(s))}</em></div>
        <dl><div><dt>기술력</dt><dd>${num(m.tech)}점</dd></div><div><dt>브랜드 인지도</dt><dd>${num(m.brand)}점</dd></div><div><dt>유보금</dt><dd>${won(m.fund)}</dd></div></dl></section>
      <div class="head"><h1>오늘의 경영 전략</h1><span class="status ${sent ? 'on' : ''}">${sent ? '제출 완료' : '선택 전'}</span></div>
      <p class="muted">카드 한 장을 골라 제출하세요. 선생님이 집계하면 주가에 반영됩니다. 집계 전에는 바꿔 낼 수 있습니다.</p>
      <div class="cards" role="radiogroup" aria-label="경영 전략">${CARDS.map((c) => `<button class="card" role="radio" aria-checked="${pick === c.id}" data-card="${c.id}" data-key="${c.id}" ${c.cost > m.fund ? 'disabled' : ''}>${icon(c.icon)}<b>${c.title}</b><span>${c.desc}</span><span class="foot"><em>${c.effect}</em><em>${c.cost > 0 ? `비용 ${won(c.cost)}` : '비용 없음'}</em></span></button>`).join('')}</div>
      <div class="actions"><button class="btn primary" data-act="submit-card" ${pick && pick !== sent?.cardId ? '' : 'disabled'}>${sent ? '선택 바꿔 제출' : '선택한 전략 제출'}</button></div>`;
  },
};

/* ---------- 종목 상세와 거래 ---------- */
let detail = null; // 열려 있는 종목 창의 상태

function openStock(sid) {
  const s = state.stocks[sid];
  if (detail || !s) return;
  const el = openDialog(`<div class="sheet">
    <header><div><h2></h2><p class="muted"></p></div><div class="now"></div><button class="icon-btn" data-close aria-label="닫기">${icon('close')}</button></header>
    <div class="split"><section>
      <div class="seg panes" role="tablist">${[['chart', '주가'], ['desc', '기업 소개'], ['poster', '포스터'], ['ppt', '발표 자료']].map(([k, l]) => `<button role="tab" data-pane="${k}">${l}</button>`).join('')}</div>
      <div class="pane"></div></section>
    ${state.account ? `<section class="order">
      <div class="seg" role="tablist"><button role="tab" data-type="buy">매수</button><button role="tab" data-type="sell">매도</button></div>
      <label class="field"><span>수량</span><span class="qty"><input id="qty" type="number" min="1" step="1" value="1" inputmode="numeric"><button type="button" class="btn small" data-act="max">최대</button></span></label>
      <dl class="lines"></dl><p class="why" role="status"></p>
      <button class="btn wide go" data-act="order"></button><button class="btn wide" data-act="order-back" hidden>수정</button></section>` : ''}
    </div></div>`, { className: 'detail', onClose: () => { detail = null; } });
  detail = { sid, el, pane: 'chart', type: 'buy', slide: 0, confirm: false, busy: false, chartKey: '' };
  $('#qty', el)?.addEventListener('input', () => { detail.confirm = false; refreshDetail(); });
  drawPane(s);
  refreshDetail();
}

function drawPane(s) {
  const p = $('.pane', detail.el);
  $$('[data-pane]', detail.el).forEach((b) => b.setAttribute('aria-selected', b.dataset.pane === detail.pane));
  if (detail.pane === 'chart') {
    p.innerHTML = '<div class="chart-box"></div>';
    detail.chartKey = '';
    drawChart(s);
    return;
  }
  if (detail.pane === 'desc') {
    p.innerHTML = `<p class="desc">${esc(s.desc) || '등록된 기업 소개가 없습니다.'}</p>`;
    return;
  }
  const isPpt = detail.pane === 'ppt';
  const images = (isPpt ? Object.values(s.slides || {}) : [s.poster]).map(safeUrl).filter(Boolean);
  if (!images.length) {
    p.innerHTML = `<div class="empty">등록된 ${isPpt ? '발표 자료가' : '포스터가'} 없습니다.</div>`;
    return;
  }
  detail.slide = (detail.slide + images.length) % images.length;
  p.innerHTML = `<figure><img src="${esc(images[detail.slide])}" alt="${esc(s.name)} ${isPpt ? `발표 자료 ${detail.slide + 1}쪽` : '포스터'}" referrerpolicy="no-referrer">
    ${images.length > 1 ? `<figcaption><button class="icon-btn" data-act="slide" data-step="-1" aria-label="이전">${icon('left')}</button>${detail.slide + 1} / ${images.length}<button class="icon-btn" data-act="slide" data-step="1" aria-label="다음">${icon('right')}</button></figcaption>` : ''}</figure>`;
}

function drawChart(s) {
  const pts = points(s);
  const key = `${pts.length}:${pts.at(-1).t}:${pts.at(-1).p}:${s.openPrice}`;
  if (detail.pane !== 'chart' || detail.chartKey === key) return;
  detail.chartKey = key;
  priceChart($('.chart-box', detail.el), pts, s.openPrice, tone(changeRate(s)));
}

function refreshDetail() {
  if (!detail) return;
  const { el } = detail;
  const s = state.stocks[detail.sid];
  if (!s) { el.close(); toast('상장 폐지된 종목입니다.'); return; }
  $('h2', el).textContent = s.name;
  $('header p', el).textContent = s.category;
  setHTML($('.now', el), `<strong>${won(s.price)}</strong>${rateTag(changeRate(s))}`);
  drawChart(s);
  if (!state.account || !$('.order', el)) return;

  const buy = detail.type === 'buy';
  const qty = Number($('#qty', el).value);
  const q = quote({ stock: s, account: state.account, type: detail.type, qty, market: state.settings.market });
  if (q.error) detail.confirm = false;
  $$('[data-type]', el).forEach((b) => b.setAttribute('aria-selected', b.dataset.type === detail.type));
  const lines = [
    ['투자 가능 현금', won(state.account.balance)],
    ['보유 수량', `${num(q.holding.qty)}주${q.holding.qty ? `<small>평균 ${won(q.holding.invested / q.holding.qty)}</small>` : ''}`],
  ];
  if (!buy && state.settings.market.sellFeePercent) lines.push(['수수료', won(q.fee)]);
  if (!buy && q.cost) lines.push(['예상 손익', `<span class="${tone(q.profit)}">${signed(q.profit)} (${pct(q.profitRate)})</span>`]);
  lines.push([buy ? '결제 금액' : '받을 금액', `<b>${won(q.net)}</b>`, 'total']);
  setHTML($('.lines', el), lines.map(([k, v, c]) => `<div class="${c || ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join(''));

  $('.why', el).textContent = q.error || (detail.confirm ? '내용을 확인하고 체결하세요. 체결 순간의 가격으로 거래됩니다.' : '');
  const button = $('.go', el);
  const word = buy ? '매수' : '매도';
  button.disabled = !!q.error || detail.busy || !state.online;
  button.className = `btn wide go ${buy ? 'buy' : 'sell'}`;
  button.textContent = detail.busy ? '처리 중' : detail.confirm ? `${num(qty)}주 ${word} 체결` : `${word}하기`;
  $('[data-act="order-back"]', el).hidden = !detail.confirm || detail.busy;
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function order() {
  if (!detail.confirm) { detail.confirm = true; refreshDetail(); return; }
  const d = detail;
  const qty = Number($('#qty', d.el).value);
  d.busy = true;
  refreshDetail();
  try {
    // 같은 순간 다른 학생이 거래해 주가가 바뀌면 서버가 거부한다. 새 가격으로 다시 시도한다.
    for (let attempt = 0; ; attempt++) {
      const stock = state.stocks[d.sid];
      const { market } = state.settings;
      if (!stock) throw new Error('상장 폐지된 종목입니다.');
      const { error } = quote({ stock, account: state.account, type: d.type, qty, market });
      if (error) throw new Error(error);
      try {
        await backend.update(tradeChanges({ uid: state.user.uid, stock, account: state.account, type: d.type, qty, market, ts: backend.ts, newKey: backend.newKey }));
        toast(`${stock.name} ${num(qty)}주를 ${won(stock.price)}에 ${d.type === 'buy' ? '매수' : '매도'}했습니다.`, 'success');
        break;
      } catch (e) {
        console.warn(e);
        if (attempt >= 3) throw new Error('거래가 몰려 체결하지 못했습니다. 잠시 뒤 다시 시도하세요.');
        await sleep(250 + Math.random() * 500);
      }
    }
    $('#qty', d.el).value = 1;
  } catch (e) {
    toast(e.message, 'error');
  }
  d.busy = false;
  d.confirm = false;
  refreshDetail();
}

/* ---------- 설정 ---------- */
function openSettings() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const pending = state.myNicknameRequest;
  openDialog(`<div class="ask"><div class="head"><h2>설정</h2><button class="icon-btn" data-close aria-label="닫기">${icon('close')}</button></div>
    <div class="row"><span>화면 테마</span><div class="seg"><button data-theme-set="light" aria-selected="${!dark}">밝게</button><button data-theme-set="dark" aria-selected="${dark}">어둡게</button></div></div>
    ${state.account ? `<form data-form="nickname"><label class="field"><span>닉네임</span><span class="qty"><input name="nickname" required maxlength="12" value="${esc(pending || state.account.nickname)}"><button class="btn small">변경 신청</button></span></label>
      <p class="muted">${pending ? `'${esc(pending)}' 승인을 기다리고 있습니다.` : '선생님이 승인하면 순위표에 새 닉네임이 표시됩니다.'}</p></form>` : ''}
    <p class="signed">${esc(state.user.email)}</p></div>`, { className: 'small' });
}

/* ---------- 이벤트 ---------- */
/** 저장하고 결과를 알린다. 성공하면 true. */
export async function run(changes, message) {
  try {
    await backend.update(changes);
    if (message) toast(message, 'success');
    return true;
  } catch (e) {
    console.error(e);
    toast('저장하지 못했습니다. 권한과 연결 상태를 확인하세요.', 'error');
    return false;
  }
}

const SIGN_IN_ERRORS = {
  'auth/popup-blocked': '팝업이 차단됐습니다. 브라우저에서 팝업을 허용한 뒤 다시 시도하세요.',
  'auth/unauthorized-domain': '이 주소는 Firebase 승인 도메인에 없습니다. 선생님에게 알려 주세요.',
  'auth/network-request-failed': '네트워크에 연결할 수 없습니다.',
  'auth/operation-not-allowed': 'Firebase에서 Google 로그인이 꺼져 있습니다.',
};

const ACTIONS = {
  async login(b) {
    b.disabled = true;
    try {
      await backend.signIn({ remember: $('#remember')?.checked ?? true, as: b.dataset.as });
    } catch (e) {
      if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) {
        console.error(e);
        toast(SIGN_IN_ERRORS[e.code] || '로그인하지 못했습니다. 잠시 뒤 다시 시도하세요.', 'error');
      }
    } finally { b.disabled = false; }
  },
  async logout() { stopLive(); await backend.signOut(); },
  settings: openSettings,
  dismiss() { state.dismissed = state.settings.notice.at; refresh(); },
  async 'copy-uid'() { await navigator.clipboard.writeText(state.user.uid); toast('UID를 복사했습니다.', 'success'); },
  'cancel-join': () => run({ [`joinRequests/${state.user.uid}`]: null }),
  order,
  'order-back'() { detail.confirm = false; refreshDetail(); },
  max() {
    const s = state.stocks[detail.sid];
    const n = detail.type === 'buy' ? Math.floor(state.account.balance / s.price) : state.account.portfolio?.[s.id]?.qty || 0;
    $('#qty', detail.el).value = Math.max(n, 1);
    detail.confirm = false;
    refreshDetail();
  },
  slide(b) { detail.slide += Number(b.dataset.step); drawPane(state.stocks[detail.sid]); },
  async 'submit-card'() {
    const sid = myStockId();
    if (!sid || !state.card) return;
    if (await run({ [`ceo/decisions/${sid}`]: { cardId: state.card, uid: state.user.uid, at: backend.ts } }, '경영 전략을 제출했습니다.')) state.card = null;
    refresh();
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('button, [data-stock]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  const row = e.target.closest('[data-stock]');
  if (d.tab) go(d.tab);
  else if (d.cat) { state.category = d.cat; refresh(); }
  else if (d.card) { state.card = d.card; refresh(); }
  else if (d.pane) { detail.pane = d.pane; detail.slide = 0; drawPane(state.stocks[detail.sid]); }
  else if (d.type) { if (!detail.busy) { detail.type = d.type; detail.confirm = false; refreshDetail(); } }
  else if (d.themeSet) {
    document.documentElement.dataset.theme = d.themeSet;
    localStorage.setItem('pospi_theme', d.themeSet);
    $$('[data-theme-set]').forEach((x) => x.setAttribute('aria-selected', x === b));
  } else if (d.act) ACTIONS[d.act](b);
  else if (d.admin) { if (state.admin) adminAction(b); }
  else if (row) openStock(row.dataset.stock);
});

document.addEventListener('change', (e) => { if (e.target.dataset.change && state.admin) adminChange(e.target); });

document.addEventListener('submit', async (e) => {
  const form = e.target;
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, String(x).trim()]));
  const button = $('button:not([type="button"])', form);
  button.disabled = true;
  try {
    if (kind === 'join') {
      if (!v.name || !v.studentId) toast('학번과 이름을 입력하세요.', 'error');
      else await run({ [`joinRequests/${state.user.uid}`]: { ...v, email: state.user.email, at: backend.ts } });
    } else if (kind === 'nickname') {
      if (!v.nickname || v.nickname === state.account.nickname) toast('새 닉네임을 입력하세요.', 'error');
      else if (await run({ [`nicknameRequests/${state.user.uid}`]: v.nickname }, '닉네임 변경을 신청했습니다.')) form.closest('dialog').close();
    } else if (state.admin) await adminSubmit(kind, v, form);
  } finally {
    button.disabled = false;
    refresh();
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && state.admin && screen === 'main') {
    e.preventDefault();
    go(state.tab === 'admin' && state.account ? 'market' : 'admin');
  }
});

addEventListener('resize', () => {
  if (!detail || !state.stocks[detail.sid]) return;
  detail.chartKey = '';
  drawChart(state.stocks[detail.sid]);
});
