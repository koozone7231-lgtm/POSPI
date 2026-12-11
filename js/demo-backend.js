// ?demo 로 열었을 때 쓰는 체험용 백엔드. 이 탭의 메모리에만 저장되고 새로고침하면 사라진다.
import { SAMPLE_STOCKS, DEFAULT_SETTINGS, grantShares } from './market.js';
import { DEFAULT_BALANCE } from './config.js';
import { dayOf, dayKey, offerOf } from './company.js';

const now = Date.now();
const today = dayOf(now);
const TS = { '.sv': 'timestamp' };
let seq = 0;
const key = () => `k${String(++seq).padStart(8, '0')}`;

// 예시 주가: 종목마다 고정된 난수로 만들어 새로고침해도 같은 모양이 나온다.
const stocks = structuredClone(SAMPLE_STOCKS);
const history = {};
Object.entries(stocks).forEach(([sid, s], i) => {
  let seed = 97 * (i + 3);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const drift = [0.004, 0.006, -0.003, 0.002, -0.005, 0.005, 0.001, -0.002, 0.003][i];
  let p = s.price;
  history[sid] = {};
  for (let k = 0; k < 40; k++) {
    history[sid][key()] = { p, t: now - (40 - k) * 240000 };
    p = Math.round(p * (1 + drift + (rnd() - 0.5) * 0.03));
  }
  s.price = p;
  history[sid][key()] = { p, t: now - 60000 };
});

const names = ['한서윤', '오도현', '임채아', '서지우', '문하린', '백시우', '남유진', '조은호'];
const accounts = {
  'demo-student': { nickname: '데모학생', balance: 735499, initialBalance: DEFAULT_BALANCE, portfolio: { ST_002: { qty: 20, invested: 100500 }, ST_006: { qty: 25, invested: 128000 }, ST_005: { qty: 7, invested: 36001 } } },
};
const profiles = { 'demo-student': { name: '김데모', studentId: '10300', email: 'demo@gclass.ice.go.kr' } };
const ids = Object.keys(stocks);
names.forEach((name, i) => {
  const sid = ids[(i * 2) % 9];
  const qty = 6 + i * 4;
  accounts[`u${i}`] = { nickname: name, balance: DEFAULT_BALANCE - SAMPLE_STOCKS[sid].price * qty, initialBalance: DEFAULT_BALANCE, portfolio: { [sid]: { qty, invested: SAMPLE_STOCKS[sid].price * qty } } };
  profiles[`u${i}`] = { name, studentId: `103${41 + i}`, email: `demo${i}@gclass.ice.go.kr` };
});

let tree = {
  admins: { 'demo-teacher': true },
  accounts, profiles, stocks, history,
  joinRequests: { new1: { name: '윤가람', studentId: '10351', email: 'demo-a@gclass.ice.go.kr', at: now - 300000 }, new2: { name: '차민서', studentId: '10352', email: 'demo-b@gclass.ice.go.kr', at: now - 200000 } },
  nicknameRequests: { u2: '투자의신' },
  transactions: { 'demo-student': {
    [key()]: { at: now - 7200000, type: 'buy', sid: 'ST_002', name: 'AI 테크랩', price: 5025, qty: 20, fee: 0, total: 100500 },
    [key()]: { at: now - 5400000, type: 'buy', sid: 'ST_006', name: '수소모빌리티', price: 5120, qty: 25, fee: 0, total: 128000 },
    [key()]: { at: now - 1800000, type: 'buy', sid: 'ST_005', name: '메디헬스 바이오', price: 5143, qty: 7, fee: 0, total: 36001 },
  } },
  news: {
    [key()]: { at: now - 5000000, sid: 'ST_006', rate: 14, message: '대기업 기술 제휴 전략으로 주가가 올랐습니다.' },
    [key()]: { at: now - 1500000, sid: 'ST_002', rate: 17, message: '신기술 R&D 투자 성과가 시장에 반영됐습니다.' },
  },
  settings: { ...structuredClone(DEFAULT_SETTINGS), ceo: { enabled: true }, notice: { title: '오늘 종가 기준 상위 3명을 발표합니다', content: '6교시가 끝나면 시장이 마감됩니다.', at: now - 900000 } },
  ceo: {
    board: { ST_007: { 'demo-student': true, u0: true, u3: true }, ST_002: { u1: true, u4: true } },
    votes: { [dayKey(today)]: { ST_007: { u0: { cardId: offerOf('ST_007', today)[0].id, day: today, at: now }, u3: { cardId: offerOf('ST_007', today)[2].id, day: today, at: now } } } },
    results: { [dayKey(today - 1)]: { ST_007: { cardId: 'SNS', ok: false, rate: -4.2, cardRate: -4.4, evalRate: 0.2, scores: { brand: -6 }, money: -60000, votes: 2, message: '챌린지가 놀림거리가 됐습니다.', at: now - 70000000 } }, [dayKey(today - 2)]: { ST_007: { cardId: 'PARTNER', ok: true, rate: 7.5, cardRate: 6.8, evalRate: 0.7, scores: { trust: 6, brand: 4 }, money: 0, votes: 3, message: '대기업과 공동 사업 계약을 맺었습니다.', at: now - 150000000 } } },
  },
};
Object.entries(tree.ceo.board).forEach(([sid, board]) => Object.keys(board).forEach((uid) => {
  const g = grantShares(accounts[uid], { id: sid, price: SAMPLE_STOCKS[sid].price });
  accounts[uid].portfolio = { ...accounts[uid].portfolio, [sid]: g.holding };
  accounts[uid].initialBalance = g.initialBalance;
  stocks[sid].founders = { ...stocks[sid].founders, [uid]: true };
}));

const parts = (p) => p.split('/').filter(Boolean);
const read = (p) => parts(p).reduce((n, k) => n?.[k], tree) ?? null;
const subs = new Set();
const emit = (s) => {
  let v = structuredClone(read(s.path));
  if (v && s.limit) v = Object.fromEntries((s.orderBy ? Object.entries(v).sort((a, b) => a[1][s.orderBy] - b[1][s.orderBy]) : Object.entries(v)).slice(-s.limit));
  const json = JSON.stringify(v);
  if (json !== s.last) { s.last = json; s.cb(v); }
};
const resolve = (v) => {
  if (v && typeof v === 'object') return v['.sv'] ? Date.now() : Array.isArray(v) ? v.map(resolve) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x)]));
  return v;
};
let authCb;

export const backend = {
  mode: 'demo',
  ts: TS,
  now: () => Date.now(),
  onAuth(cb) { authCb = cb; queueMicrotask(() => cb(null)); return () => {}; },
  async signIn({ as = 'student' } = {}) {
    authCb({ student: { uid: 'demo-student', email: 'demo@gclass.ice.go.kr', name: '김데모' }, teacher: { uid: 'demo-teacher', email: 'teacher@gclass.ice.go.kr', name: '데모 선생님' }, guest: { uid: `guest${Date.now()}`, email: 'new@gclass.ice.go.kr', name: '새 학생' } }[as]);
  },
  async signOut() { authCb(null); },
  on(path, cb, { limit, orderBy } = {}) {
    const s = { path, cb, limit, orderBy };
    subs.add(s);
    queueMicrotask(() => subs.has(s) && emit(s));
    return () => subs.delete(s);
  },
  async update(changes) {
    for (const [path, value] of Object.entries(changes)) {
      const ks = parts(path); const last = ks.pop();
      let node = tree;
      for (const k of ks) node = node[k] ??= {};
      if (value === null) delete node[last]; else node[last] = resolve(value);
    }
    [...subs].forEach((s) => subs.has(s) && emit(s));
  },
  newKey: key,
  onConnection: (cb) => { cb(true); return () => {}; },
};
