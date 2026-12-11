import { ALLOWED_DOMAIN, DEFAULT_BALANCE } from './config.js';
import { DEFAULT_SETTINGS, TICK_MS, maxBuy, priceAfterTick, quote, tradeChanges, changeRate, assetsOf } from './market.js';
import { DEFAULT_COMPANY, ASPECTS, evaluate, cardOf, chanceOf, offerOf, dayOf, dayKey, dayLabel } from './company.js';
import { $, $$, esc, won, num, signed, pct, tone, time, safeUrl, setHTML, icon, mark, toast, openDialog, priceChart, sparkline } from './ui.js';
import { renderAdmin, refreshAdmin, adminAction, adminSubmit, adminChange, settlePastDays } from './admin.js';

const isDemo = new URLSearchParams(location.search).has('demo');
const { backend } = await import(isDemo ? './demo-backend.js' : './firebase-backend.js');

const emptyData = () => ({
  stocks: {}, history: {}, accounts: {}, profiles: {}, nicknameRequests: {}, transactions: {}, news: {},
  settings: structuredClone(DEFAULT_SETTINGS), blockedUsers: {}, ticks: {}, ticksLoaded: false, board: {}, results: {}, votes: {}, votesLoaded: false,
  myNicknameRequest: null, settingsLoaded: false, stocksLoaded: false,
});
const freshSession = () => ({ blocked: undefined, admin: undefined, account: undefined, joining: false, autoTried: false, tab: 'market', category: 'ALL', card: null, dismissed: null });

export const state = { user: null, online: true, ...freshSession(), ...emptyData() };
export { backend };

let subs = []; // 로그인한 동안의 구독
let dataSubs = []; // 시장에 들어와 있는 동안의 구독
const historySubs = new Map();
let voteSub = { key: '', off: null };
let loginNotice = '';
let screen = '';
let queued = false;

/* ---------- 구독 ---------- */
function stopData() {
  dataSubs.forEach((off) => off());
  dataSubs = [];
  historySubs.forEach((off) => off());
  historySubs.clear();
  voteSub.off?.();
  voteSub = { key: '', off: null };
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
        historySubs.set(id, backend.on(`history/${id}`, (h) => { state.history[id] = Object.values(h || {}).sort((a, b) => a.t - b.t); refresh(); }, { limit: 60, orderBy: 't' }));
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
  on('ticks', (v) => { state.ticks = v || {}; state.ticksLoaded = true; });
  on('accounts', (v) => { state.accounts = v || {}; });
  on('news', (v) => { state.news = v || {}; }, { limit: 30 });
  on('ceo/board', (v) => { state.board = v || {}; });
  on('ceo/results', (v) => { state.results = v || {}; }, { limit: 14 });
  on(`transactions/${uid}`, (v) => { state.transactions = v || {}; }, { limit: 200 });
  on(`nicknameRequests/${uid}`, (v) => { state.myNicknameRequest = v; });
  if (state.admin) {
    on('ceo/votes', (v) => { state.votes = v || {}; state.votesLoaded = true; });
    on('blocked', (v) => { state.blockedUsers = v || {}; });
    on('profiles', (v) => { state.profiles = v || {}; });
    on('nicknameRequests', (v) => { state.nicknameRequests = v || {}; });
  }
}

backend.onConnection((ok) => { state.online = ok; refresh(); });
const isSchool = (user) => user.email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);

backend.onAuth((user) => {
  if (user && !isSchool(user)) {
    // 학교 계정이 아니면 바로 내보낸다. 보안 규칙도 같은 조건으로 모든 읽기와 쓰기를 막는다.
    loginNotice = `${user.email}은(는) 학교 계정이 아닙니다. @${ALLOWED_DOMAIN} 계정을 선택하세요.`;
    backend.signOut();
    return;
  }
  if (user) loginNotice = '';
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
    on(`blocked/${user.uid}`, 'blocked', (v) => !!v);
    on(`admins/${user.uid}`, 'admin', (v) => v === true);
    on(`accounts/${user.uid}`, 'account');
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
  if (state.blocked) return 'blocked';
  if ([state.admin, state.account, state.blocked].includes(undefined)) return 'loading';
  if (state.joining) return 'loading';
  return state.admin || state.account ? 'main' : 'join';
}

/* ---------- 가입 ---------- */
/** 학교 계정 이름은 보통 '10101홍길동'처럼 학번과 이름이 붙어 있다. */
function nameParts(text) {
  const m = /^\s*(\d{4,6})[\s_.-]*(\S.{0,11}?)\s*$/.exec(text || '');
  return m && { studentId: m[1], name: m[2] };
}

/** 승인 없이 바로 계정을 만든다. 시작 금액과 이메일은 보안 규칙이 검사한다. */
async function enroll({ studentId, name }) {
  const { uid, email } = state.user;
  state.joining = true;
  refresh();
  await run({
    [`accounts/${uid}`]: { nickname: name, balance: DEFAULT_BALANCE, initialBalance: DEFAULT_BALANCE },
    [`profiles/${uid}`]: { name, studentId, email },
  }, `${name} 학생, 환영합니다. 투자금 ${won(DEFAULT_BALANCE)}을 받았습니다.`);
  if (state.user?.uid !== uid) return;
  state.joining = false;
  refresh();
}

function draw() {
  if (currentScreen() === 'join' && !state.autoTried) {
    state.autoTried = true;
    const who = nameParts(state.user.name);
    if (who) enroll(who);
  }
  const next = currentScreen();
  if (next === 'login' && $('#login-notice')) $('#login-notice').textContent = loginNotice;
  if (next === screen) {
    if (next === 'main') refreshMain();
    return;
  }
  // 차단이 풀리면 끊긴 구독을 모두 새로 맺는다.
  if (screen === 'blocked' && next !== 'login') { location.reload(); return; }
  if (screen === 'main') stopData();
  if (next === 'blocked') $$('dialog').forEach((d) => d.close());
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
    <div class="brand">${mark}<span>POSPI103</span></div>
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
      <label class="check"><input type="checkbox" id="remember" checked> 이 기기에서 로그인 유지</label>
      <p id="login-notice" class="login-notice" role="alert">${esc(loginNotice)}</p>`),
  join: () => gate(`<h2>학번과 이름을 알려 주세요</h2><p>입력하면 투자금 ${won(DEFAULT_BALANCE)}을 받고 바로 시작합니다.</p>
    <form data-form="join">
      <label class="field"><span>학번</span><input name="studentId" required maxlength="12" inputmode="numeric" autocomplete="off" value="${esc(nameParts(state.user.name)?.studentId)}"></label>
      <label class="field"><span>이름</span><input name="name" required maxlength="12" autocomplete="name" value="${esc(nameParts(state.user.name)?.name)}"></label>
      <button class="btn primary wide">시작하기</button>
    </form>${signedIn()}`),
  blocked: () => gate(`<h2>이용이 제한된 계정입니다</h2><p>선생님이 이 계정의 이용을 막았습니다. 궁금한 점은 선생님께 문의하세요.</p>${signedIn()}`),
  main: () => `<header class="top"><div class="bar">
      <button class="brand" data-tab="${state.account ? 'market' : 'admin'}" aria-label="POSPI103 첫 화면">${mark}<span>POSPI103</span></button>
      <nav id="nav" aria-label="주 메뉴"></nav>
      <div class="tools"><div id="me"></div>
        ${state.admin ? `<button class="icon-btn" data-tab="admin" title="관리자 (Ctrl+E)" aria-label="관리자">${icon('shield')}</button>` : ''}
        <button class="icon-btn" data-act="settings" title="설정" aria-label="설정">${icon('settings')}</button>
        <button class="icon-btn" data-act="logout" title="로그아웃" aria-label="로그아웃">${icon('out')}</button>
      </div></div></header>
    <div id="banner"></div><main class="page" id="view"></main><footer>MADE BY H-STUDIO</footer>`,
};

const TABS = [['market', '시장', 'market'], ['portfolio', '내 자산', 'wallet'], ['ceo', '경영실', 'building'], ['history', '거래 내역', 'list'], ['ranking', '순위', 'trophy']];
const myStockId = () => Object.keys(state.board).find((sid) => state.board[sid]?.[state.user?.uid] && state.stocks[sid]);
export const today = () => dayOf(backend.now());

/** 임원은 자기 회사의 오늘 투표만 볼 수 있다. 회사나 날짜가 바뀌면 구독도 바꾼다. */
function watchVotes() {
  if (state.admin) return;
  const sid = myStockId();
  const day = dayKey(today());
  const key = sid && state.settings.ceo.enabled ? `ceo/votes/${day}/${sid}` : '';
  if (voteSub.key === key) return;
  voteSub.off?.();
  voteSub = { key, off: null };
  state.votes = {};
  if (key) voteSub.off = backend.on(key, (v) => { state.votes = { [day]: { [sid]: v || {} } }; refresh(); });
}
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
  watchVotes();
  if (state.admin) settlePastDays();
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
/** 그래프에 그릴 점. 기록은 1분 간격이라 마지막에 현재 주가를 붙인다. */
const points = (s) => {
  const list = state.history[s.id] || [];
  const last = list.at(-1);
  if (!last) return [{ p: s.price, t: 0 }];
  return last.p === s.price ? list : [...list, { p: s.price, t: Math.max(last.t, state.ticks[s.id] || 0) }];
};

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
    const day = today();
    const company = { ...DEFAULT_COMPANY, ...s.ceo };
    const members = Object.keys(state.board[sid]);
    const votes = state.votes[dayKey(day)]?.[sid] || {};
    const mine = votes[state.user.uid]?.cardId;
    const pick = state.card || mine;
    const done = state.results[dayKey(day)]?.[sid];
    const voted = members.filter((u) => votes[u]).length;
    const names = (id) => members.filter((u) => votes[u]?.cardId === id).map((u) => esc(state.accounts[u]?.nickname || '임원')).join(', ');
    const past = Object.keys(state.results).sort().reverse().filter((k) => state.results[k][sid] && !(done && k === dayKey(day)));

    const cards = () => `<p class="muted">임원이 한 표씩 투표하고, 가장 많은 표를 받은 방향을 실행합니다. 동점이면 무작위로 정합니다. 카드는 자정마다 바뀝니다.</p>
      <div class="cards" role="radiogroup" aria-label="오늘의 경영 카드">${offerOf(sid, day).map((c) => {
        const short = c.cost > company.fund;
        const who = names(c.id);
        return `<button class="card" role="radio" aria-checked="${pick === c.id}" data-card="${c.id}" data-key="${c.id}" ${short ? 'disabled' : ''}>${icon(c.icon)}<b>${c.title}</b><span>${c.desc}</span>
          <dl><div><dt>비용</dt><dd>${c.cost ? won(c.cost) : '없음'}</dd></div><div><dt>성공 확률</dt><dd>${Math.round(chanceOf(c, company) * 100)}%</dd></div><div><dt>성공하면</dt><dd><span class="up">+${c.up[0]}~${c.up[1]}%</span><small>${scoreText(c.fx[0])}</small></dd></div><div><dt>실패하면</dt><dd><span class="down">-${c.down[0]}~${c.down[1]}%</span><small>${scoreText(c.fx[1])}</small></dd></div></dl>
          <span class="voters">${short ? '자본금이 부족합니다' : who ? `<b>${who.split(', ').length}표</b> ${who}` : '아직 표가 없습니다'}</span></button>`;
      }).join('')}</div>
      <div class="actions"><button class="btn primary" data-act="submit-card" ${state.card && state.card !== mine ? '' : 'disabled'}>${mine ? '투표 바꾸기' : '이 방향에 투표'}</button></div>`;

    return `<section class="summary">
        <div class="lead"><span>${esc(s.name)} 경영실</span><strong>${won(s.price)}</strong><em class="${tone(changeRate(s))}">시작가 대비 ${pct(changeRate(s))}</em></div>
        <dl><div><dt>자본금</dt><dd>${won(company.fund)}</dd></div><div><dt>기업 평가</dt><dd>${evaluate(company).total}점</dd></div></dl></section>
      <section class="panel rating"><h2>기업 평가</h2>${rating(company)}</section>
      <div class="head"><h1>${dayLabel(day)} 경영 회의</h1><span class="status ${done || voted === members.length ? 'on' : ''}">${done ? '집계 완료' : `임원 ${members.length}명 중 ${voted}명 투표`}</span></div>
      ${done ? `${resultCard(done)}<p class="muted">내일 새로운 카드가 나옵니다.</p>` : cards()}
      ${past.length ? `<div class="head"><h1>지난 결정</h1></div><div class="stocks">${past.map((k) => resultRow(Number(k.slice(1)), state.results[k][sid])).join('')}</div>` : ''}`;
  },
};

const scoreText = (fx) => Object.entries(fx || {}).map(([k, v]) => `${ASPECTS[k]} ${v > 0 ? '+' : ''}${v}`).join(', ');
/** 다섯 방면 점수와 주가 반영 폭 */
function rating(company) {
  const { scores, total, effect } = evaluate(company);
  return `<p>종합 <b>${total}점</b>, 경영 결과가 나올 때 주가에 <b class="${tone(effect)}">${pct(effect)}</b> 반영</p>
    <dl class="meters">${Object.entries(scores).map(([k, v]) => `<div><dt>${ASPECTS[k]}</dt><dd><span class="meter" aria-hidden="true"><i style="width:${v}%"></i></span><b>${v}점</b></dd></div>`).join('')}</dl>
    <p class="muted">50점이 보통입니다. 점수가 높은 방면의 카드는 성공 확률이 올라갑니다.</p>`;
}

const resultCard = (r) => `<section class="outcome ${r.ok ? 'win' : 'lose'}"><span class="tag">${r.ok ? '성공' : '실패'}</span>
  <h2>${esc(cardOf(r.cardId)?.title)}</h2><p>${esc(r.message)}</p>
  <dl><div><dt>주가</dt><dd class="${tone(r.rate)}">${pct(r.rate)}</dd></div>${r.evalRate === undefined ? '' : `<div><dt>경영 결과</dt><dd>${pct(r.cardRate)}</dd></div><div><dt>기업 평가 반영</dt><dd>${pct(r.evalRate)}</dd></div>`}<div><dt>자본금</dt><dd>${signed(r.money)}</dd></div></dl>${r.scores ? `<p>평가 변화: ${scoreText(r.scores)}</p>` : ''}</section>`;
const resultRow = (day, r) => `<div class="decision"><div><b>${esc(cardOf(r.cardId)?.title)}</b> <span class="tag">${r.ok ? '성공' : '실패'}</span><p class="muted">${dayLabel(day)}, ${esc(r.message)}</p></div>
  <div class="r"><b class="${tone(r.rate)}">${pct(r.rate)}</b><small>자본금 ${signed(r.money)}</small></div></div>`;

/* ---------- 종목 상세와 거래 ---------- */
let detail = null; // 열려 있는 종목 창의 상태

function openStock(sid) {
  const s = state.stocks[sid];
  if (detail || !s) return;
  const el = openDialog(`<div class="sheet">
    <header><div><h2></h2><p class="muted"></p></div><div class="now"></div><button class="icon-btn" data-close aria-label="닫기">${icon('close')}</button></header>
    <div class="split"><section>
      <div class="seg panes" role="tablist">${[['chart', '주가'], ['rating', '평가'], ['desc', '기업 소개'], ['poster', '포스터'], ['ppt', '발표 자료']].map(([k, l]) => `<button role="tab" data-pane="${k}">${l}</button>`).join('')}</div>
      <div class="pane"></div></section>
    ${state.account ? `<section class="order">
      <div class="seg" role="tablist"><button role="tab" data-type="buy">매수</button><button role="tab" data-type="sell">매도</button></div>
      <label class="field"><span>수량</span><span class="qty"><input id="qty" type="number" min="1" step="1" value="1" inputmode="numeric"><button type="button" class="btn small" data-act="max">최대</button></span></label>
      <dl class="lines"></dl><p class="why" role="status"></p>
      <button class="btn wide go" data-act="order"></button></section>` : ''}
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
  if (detail.pane === 'rating') {
    p.innerHTML = `<div class="rating">${rating({ ...DEFAULT_COMPANY, ...s.ceo })}</div>`;
    return;
  }
  if (detail.pane === 'desc') {
    const c = { ...DEFAULT_COMPANY, ...s.ceo };
    const board = Object.keys(state.board[s.id] || {}).map((u) => esc(state.accounts[u]?.nickname)).filter(Boolean).join(', ');
    p.innerHTML = `<p class="desc">${esc(s.desc) || '등록된 기업 소개가 없습니다.'}</p>
      <dl class="lines facts"><div><dt>자본금</dt><dd>${won(c.fund)}</dd></div>${board ? `<div><dt>임원진</dt><dd>${board}</dd></div>` : ''}</dl>`;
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
  if (qty >= 1) lines.push(['체결 단가', `${won(q.unit)}<small>거래 뒤 주가 ${won(q.price)}</small>`]);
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
      const { error, unit } = quote({ stock, account: state.account, type: d.type, qty, market });
      if (error) throw new Error(error);
      try {
        await backend.update(tradeChanges({ uid: state.user.uid, stock, account: state.account, type: d.type, qty, market, ts: backend.ts, newKey: backend.newKey }));
        toast(`${stock.name} ${num(qty)}주를 1주당 ${won(unit)}에 ${d.type === 'buy' ? '매수' : '매도'}했습니다.`, 'success');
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
  logout: () => backend.signOut(),
  settings: openSettings,
  dismiss() { state.dismissed = state.settings.notice.at; refresh(); },
  order,
  max() {
    const s = state.stocks[detail.sid];
    const n = detail.type === 'buy' ? maxBuy(s, state.account.balance, state.settings.market) : state.account.portfolio?.[s.id]?.qty || 0;
    $('#qty', detail.el).value = Math.max(n, 1);
    detail.confirm = false;
    refreshDetail();
  },
  slide(b) { detail.slide += Number(b.dataset.step); drawPane(state.stocks[detail.sid]); },
  async 'submit-card'() {
    const sid = myStockId();
    if (!sid || !state.card) return;
    const day = today();
    if (await run({ [`ceo/votes/${dayKey(day)}/${sid}/${state.user.uid}`]: { cardId: state.card, day, at: backend.ts } }, '투표했습니다. 집계 전까지 바꿀 수 있습니다.')) state.card = null;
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
      else await enroll(v);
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

// 자정이 지나면 새 카드로 바꾼다.
let shownDay = today();
setInterval(() => {
  if (screen === 'main' && shownDay !== today()) { shownDay = today(); state.card = null; refresh(); }
}, 15000);

/* ---------- 실시간 변동 ----------
 * 서버 프로그램이 없으므로 접속한 사람 중 한 명의 브라우저가 10초마다 주가를 움직인다.
 * 방금 움직인 사람이 계속 맡고, 그 사람이 나가면 다른 사람이 몇 초 안에 이어받는다.
 */
const beat = { minute: 0, seen: 0, wait: 0, retryAt: 0, busy: false };
const lastTick = () => Math.max(0, ...Object.values(state.ticks));
const handOver = () => 1500 + Math.random() * 4000;

async function pulse() {
  const { live, status } = state.settings.market;
  if (beat.busy || detail?.busy || screen !== 'main' || !state.online || !live || status !== 'open') return;
  if (!state.ticksLoaded || !state.stocksLoaded || !state.settingsLoaded) return;
  const now = backend.now();
  const last = lastTick();
  if (last !== beat.seen) { beat.seen = last; beat.wait = handOver(); }
  if (now < last + TICK_MS + beat.wait || now < beat.retryAt) return;

  // 그래프 기록은 1분에 한 번만 남긴다. 서버와 분이 어긋날 수 있는 경계 시각은 피한다.
  const minute = Math.floor(now / 60000);
  const logged = minute !== beat.minute && now % 60000 > 1500 && now % 60000 < 57000;
  const out = {};
  Object.values(state.stocks).filter((s) => now - (state.ticks[s.id] || 0) >= TICK_MS - 500).forEach((s) => {
    const before = state.ticks[s.id] || 0;
    const price = priceAfterTick(s, before);
    out[`ticks/${s.id}`] = backend.ts;
    out[`stocks/${s.id}/price`] = price;
    if (logged) out[`history/${s.id}/m${minute % 60}`] = { p: price, t: backend.ts, m: minute % 60 };
  });
  if (!Object.keys(out).length) return;
  beat.busy = true;
  try {
    await backend.update(out);
    if (logged) beat.minute = minute;
    beat.seen = lastTick();
    beat.wait = 0;
  } catch {
    // 같은 순간 거래가 체결됐거나 다른 사람이 먼저 움직였다.
    beat.retryAt = backend.now() + handOver();
  }
  beat.busy = false;
}
setInterval(pulse, 1000);
