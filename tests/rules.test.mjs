// 실제 Realtime Database 에뮬레이터에서 보안 규칙을 검사한다. 실행: npm test
import test, { before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set, update, serverTimestamp } from 'firebase/database';
import { dayOf, dayKey } from '../js/company.js';
import { execute, maxBuy, priceAfterTick, tradeChanges, SAMPLE_STOCKS, DEFAULT_SETTINGS } from '../js/market.js';

let env;
const [host, port] = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9100').split(':');
let n = 0;
const newKey = () => `k${++n}`;
const ts = serverTimestamp();
const school = { email: 's1@gclass.ice.go.kr', email_verified: true };
const dbOf = (uid, token = school) => (uid ? env.authenticatedContext(uid, token) : env.unauthenticatedContext()).database();
const s1 = { nickname: '학생1', balance: 1000000, initialBalance: 1000000, portfolio: { ST_002: { qty: 10, invested: 120000 } } };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-pospi',
    database: { host, port: Number(port), rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(() => env.withSecurityRulesDisabled((c) => set(ref(c.database(), 'pospi'), {
  admins: { teacher: true },
  accounts: { s1, s2: { nickname: '학생2', balance: 5000, initialBalance: 5000 } },
  profiles: { s1: { name: '가', studentId: '1', email: 'a' } },
  stocks: SAMPLE_STOCKS,
  settings: DEFAULT_SETTINGS,
  ceo: { board: { ST_001: { s1: true, s3: true }, ST_002: { s2: true } } },
})));

const trade = (type, qty, { sid = 'ST_001', uid = 's1', account = s1, market = DEFAULT_SETTINGS.market } = {}) =>
  tradeChanges({ uid, account, type, qty, market, ts, newKey, stock: { id: sid, ...SAMPLE_STOCKS[sid] } });
const send = (changes, uid = 's1') => update(ref(dbOf(uid), 'pospi'), changes);
const adminSet = (path, v) => env.withSecurityRulesDisabled((c) => set(ref(c.database(), `pospi/${path}`), v));

test('정상 매수·매도는 성공한다', async () => {
  await assertSucceeds(send(trade('buy', 3)));
  await adminSet('accounts/s1', s1);
  await assertSucceeds(send(trade('sell', 4, { sid: 'ST_002' })));
  await adminSet('accounts/s1', s1);
  await adminSet('stocks/ST_002', SAMPLE_STOCKS.ST_002);
  await assertSucceeds(send(trade('sell', 10, { sid: 'ST_002' })));
});
test('여러 수량에서 주가 공식이 규칙 범위 안에 있다', async () => {
  for (const qty of [1, 2, 7, 30, 150]) {
    await adminSet('accounts/s1', { ...s1, balance: 1e9, initialBalance: 1e9 });
    await adminSet('stocks/ST_001', SAMPLE_STOCKS.ST_001);
    await assertSucceeds(send(trade('buy', qty, { account: { ...s1, balance: 1e9 } })));
    const rich = { ...s1, portfolio: { ST_001: { qty: 200, invested: 1000000 } } };
    await adminSet('accounts/s1', rich);
    await adminSet('stocks/ST_001', SAMPLE_STOCKS.ST_001);
    await assertSucceeds(send(trade('sell', qty, { account: rich })));
  }
});
test('잔액을 직접 고칠 수 없다', async () => {
  await assertFails(set(ref(dbOf('s1'), 'pospi/accounts/s1/balance'), 9e9));
  await assertFails(send({ ...trade('buy', 1), 'accounts/s1/balance': 9e9 }));
  await assertFails(set(ref(dbOf('s1'), 'pospi/accounts/s2/balance'), 0));
});
test('잔액·보유량을 넘는 거래는 거부된다', async () => {
  await assertFails(send(trade('buy', 1000)));
  await assertFails(send(trade('sell', 11, { sid: 'ST_002' })));
  await assertFails(send({ ...trade('buy', 1), 'accounts/s1/balance': 1005000, 'accounts/s1/portfolio/ST_001': { qty: -1, invested: 0 }, 'accounts/s1/lastTrade': { sid: 'ST_001', type: 'buy', qty: -1, price: 5000, fee: 0, at: ts } }));
  await assertFails(send(trade('buy', 1.5)));
});
test('거래에 다른 종목 수량이나 주가 조작을 끼워 넣을 수 없다', async () => {
  await assertFails(send({ ...trade('buy', 1), 'accounts/s1/portfolio/ST_003/qty': 99 }));
  await assertFails(send({ ...trade('buy', 1), 'stocks/ST_002/price': 99999 }));
  await assertFails(send({ ...trade('buy', 1), 'stocks/ST_001/price': 6400 }));
  await assertFails(set(ref(dbOf('s1'), 'pospi/stocks/ST_001/price'), 5001));
});
test('지난 가격으로는 거래할 수 없다', async () => {
  await adminSet('stocks/ST_001/price', 5600);
  await assertFails(send(trade('buy', 1)));
});
test('마감되면 거래할 수 없고 매도 수수료를 뺄 수 없다', async () => {
  await adminSet('settings/market/status', 'closed');
  await assertFails(send(trade('buy', 1)));
  await adminSet('settings/market', { ...DEFAULT_SETTINGS.market, sellFeePercent: 5 });
  await assertFails(send(trade('sell', 4, { sid: 'ST_002' })));
  await assertSucceeds(send(trade('sell', 4, { sid: 'ST_002', market: { ...DEFAULT_SETTINGS.market, sellFeePercent: 5 } })));
});
const joinAs = (uid, { email = school.email, account = {}, profile = {} } = {}) => ({
  [`accounts/${uid}`]: { nickname: '홍길동', balance: 1000000, initialBalance: 1000000, ...account },
  [`profiles/${uid}`]: { name: '홍길동', studentId: '10399', email, ...profile },
});
test('학교 계정은 승인 없이 정해진 투자금으로 한 번만 가입한다', async () => {
  await assertFails(get(ref(dbOf('new'), 'pospi/stocks')));
  await assertFails(send(joinAs('new', { account: { balance: 9e9 } }), 'new'));
  await assertFails(send(joinAs('new', { account: { initialBalance: 1 } }), 'new'));
  await assertFails(send(joinAs('new', { account: { portfolio: { ST_001: { qty: 5, invested: 0 } } } }), 'new'));
  await assertFails(send(joinAs('new', { email: 'other@gclass.ice.go.kr' }), 'new'));
  await assertFails(send(joinAs('new', { account: { nickname: '딴이름' } }), 'new'));
  await assertFails(send(joinAs('new', { profile: { junk: 'x' } }), 'new'));
  await assertFails(send(joinAs('new', { profile: { studentId: '1'.repeat(50) } }), 'new'));
  await assertFails(set(ref(dbOf('new'), 'pospi/accounts/new'), joinAs('new')['accounts/new']));
  await assertFails(set(ref(dbOf('new'), 'pospi/profiles/new'), joinAs('new')['profiles/new']));
  await assertFails(send(joinAs('other'), 'new'));
  const outside = { email: 'x@gmail.com', email_verified: true };
  await assertFails(update(ref(dbOf('out', outside), 'pospi'), joinAs('out', { email: outside.email })));
  await assertSucceeds(send(joinAs('new'), 'new'));
  await assertSucceeds(get(ref(dbOf('new'), 'pospi/stocks')));
  await assertSucceeds(send(trade('buy', 1, { uid: 'new', account: joinAs('new')['accounts/new'] }), 'new'));
  // 돈을 다 쓴 뒤 다시 가입해 처음으로 되돌리거나, 이름을 바꿀 수 없다.
  await assertFails(send(joinAs('new'), 'new'));
  await assertFails(set(ref(dbOf('new'), 'pospi/accounts/new'), null));
  await assertFails(set(ref(dbOf('new'), 'pospi/profiles/new/name'), '딴이름'));
  await assertSucceeds(send({ 'accounts/new': null, 'profiles/new': null }, 'teacher'));
  await assertSucceeds(send(joinAs('new'), 'new'));
});
test('관리자 권한과 개인정보는 보호된다', async () => {
  await assertFails(set(ref(dbOf('s1'), 'pospi/admins/s1'), true));
  await assertFails(set(ref(dbOf('teacher'), 'pospi/admins/s1'), true));
  await assertFails(get(ref(dbOf('s2'), 'pospi/profiles/s1')));
  await assertFails(get(ref(dbOf('s2'), 'pospi/transactions/s1')));
  await assertFails(get(ref(dbOf(null), 'pospi/stocks')));
  await assertFails(get(ref(dbOf('teacher'), 'users')));
  await assertSucceeds(get(ref(dbOf('teacher'), 'pospi/profiles')));
  await assertSucceeds(get(ref(dbOf('s2'), 'pospi/accounts')));
});
test('학교 계정이 아니면 가입자나 관리자로 등록돼 있어도 막힌다', async () => {
  for (const token of [{ email: 'x@gmail.com', email_verified: true }, { email: 's1@gclass.ice.go.kr', email_verified: false }, { email: 'a@gclass.ice.go.kr.evil.com', email_verified: true }]) {
    await assertFails(get(ref(dbOf('s1', token), 'pospi/stocks')));
    await assertFails(update(ref(dbOf('s1', token), 'pospi'), trade('buy', 1)));
    await assertFails(get(ref(dbOf('teacher', token), 'pospi/profiles')));
    await assertFails(set(ref(dbOf('teacher', token), 'pospi/stocks/ST_001/price'), 1));
  }
});

const day = dayOf(Date.now());
const key = dayKey(day);
const vote = (uid, sid = 'ST_001', d = day, as = uid) => set(ref(dbOf(uid), `pospi/ceo/votes/${dayKey(d)}/${sid}/${as}`), { cardId: 'AD', day: d, at: ts });
test('임원은 켜져 있을 때 자기 회사의 오늘 안건에만 본인 표를 낸다', async () => {
  await adminSet('settings/ceo/enabled', false);
  await assertFails(vote('s1'));
  await adminSet('settings/ceo/enabled', true);
  await assertSucceeds(vote('s1'));
  await assertSucceeds(vote('s1'));
  await assertSucceeds(vote('s3'));
  await assertFails(vote('s2'));
  await assertFails(vote('s1', 'ST_001', day, 's3'));
  await assertFails(vote('s1', 'ST_001', day - 1));
  await assertFails(vote('s1', 'ST_001', day + 1));
  await assertSucceeds(get(ref(dbOf('s3'), `pospi/ceo/votes/${key}/ST_001`)));
  await assertFails(get(ref(dbOf('s2'), `pospi/ceo/votes/${key}/ST_001`)));
});
test('집계는 관리자만, 기업마다 하루 한 번만 하고 그 뒤에는 투표할 수 없다', async () => {
  await adminSet('settings/ceo/enabled', true);
  await assertSucceeds(vote('s1'));
  const result = { [`ceo/votes/${key}/ST_001`]: null, [`ceo/results/${key}/ST_001`]: { cardId: 'AD', ok: false, rate: -5, at: ts }, 'stocks/ST_001/price': 4750, 'stocks/ST_001/ceo': { tech: 50, brand: 47, fund: 1 } };
  await assertFails(send(result));
  await assertSucceeds(send(result, 'teacher'));
  await assertFails(send({ ...result, 'stocks/ST_001/price': 4000 }, 'teacher'));
  await assertFails(vote('s3'));
  await assertSucceeds(get(ref(dbOf('s2'), 'pospi/ceo/results')));
});
test('임원진과 자본금은 관리자만 바꾼다', async () => {
  await assertFails(set(ref(dbOf('s1'), 'pospi/ceo/board/ST_002/s1'), true));
  await assertFails(set(ref(dbOf('s1'), 'pospi/stocks/ST_001/ceo/fund'), 9e9));
  await assertSucceeds(set(ref(dbOf('teacher'), 'pospi/ceo/board/ST_002/s1'), true));
});

const minuteNow = () => Math.floor(Date.now() / 60000) % 60;
const tickOf = (sid, last, extra = {}) => {
  const price = priceAfterTick({ ...SAMPLE_STOCKS[sid], ...extra }, last);
  return { [`ticks/${sid}`]: ts, [`stocks/${sid}/price`]: price, [`history/${sid}/m${minuteNow()}`]: { p: price, t: ts, m: minuteNow() } };
};
test('접속한 가입자는 누구나 정해진 만큼만 주가를 움직인다', async () => {
  await assertSucceeds(send({ ...tickOf('ST_001', 0), ...tickOf('ST_002', 0) }));
  await assertFails(send(tickOf('ST_001', 0)));
  for (let i = 0; i < 60; i += 1) {
    const last = Date.now() - 10000 - i * 1237;
    const extra = { price: 37 + i * 811, ceo: { total: (i * 7) % 101 } };
    await adminSet('stocks/ST_001', { ...SAMPLE_STOCKS.ST_001, ...extra });
    await adminSet('ticks/ST_001', last);
    await assertSucceeds(send(tickOf('ST_001', last, extra)));
  }
});
test('실시간 변동으로 주가를 조작할 수 없다', async () => {
  const last = Date.now() - 20000;
  await adminSet('ticks/ST_001', last);
  const good = tickOf('ST_001', last);
  const { price } = { price: good['stocks/ST_001/price'] };
  await assertFails(send({ ...good, 'stocks/ST_001/price': price + 1 }));
  await assertFails(send({ ...good, 'stocks/ST_001/price': price - 1 }));
  await assertFails(send({ 'ticks/ST_001': ts }));
  await assertFails(send({ 'stocks/ST_001/price': price }));
  await assertFails(send({ ...good, 'ticks/ST_001': Date.now() - 1000 }));
  await assertFails(send({ 'ticks/ST_001': null }));
  await assertFails(send({ ...good, 'stocks/ST_002/price': 5010 }));
  await assertFails(send({ ...good, 'stocks/ST_001/seed': 5 }));
  await assertFails(update(ref(dbOf('outsider'), 'pospi'), good));
  await adminSet('settings/market/status', 'closed');
  await assertFails(send(good));
  await adminSet('settings/market/status', 'open');
  await adminSet('settings/market/live', false);
  await assertFails(send(good));
  await adminSet('settings/market/live', true);
  await assertSucceeds(send(good));
  await assertSucceeds(send({ 'ticks/ST_001': null }, 'teacher'));
});

test('차단된 계정은 읽기, 거래, 투표, 가입을 할 수 없다', async () => {
  const entry = { name: '가', studentId: '1', at: ts };
  await assertFails(set(ref(dbOf('s2'), 'pospi/blocked/s1'), entry));
  await assertFails(set(ref(dbOf('teacher'), 'pospi/blocked/teacher'), entry));
  await assertSucceeds(set(ref(dbOf('teacher'), 'pospi/blocked/s1'), entry));
  await assertSucceeds(set(ref(dbOf('teacher'), 'pospi/blocked/new'), entry));
  await assertFails(get(ref(dbOf('s1'), 'pospi/stocks')));
  await assertFails(get(ref(dbOf('s1'), 'pospi/accounts/s1')));
  await assertFails(send(trade('buy', 1)));
  await assertFails(send(tickOf('ST_001', 0)));
  await adminSet('settings/ceo/enabled', true);
  await assertFails(vote('s1'));
  await assertFails(send(joinAs('new'), 'new'));
  await assertFails(set(ref(dbOf('s1'), 'pospi/blocked/s1'), null));
  await assertSucceeds(get(ref(dbOf('s1'), 'pospi/blocked/s1')));
  await assertFails(get(ref(dbOf('s2'), 'pospi/blocked')));
  await assertSucceeds(set(ref(dbOf('teacher'), 'pospi/blocked/s1'), null));
  await assertSucceeds(send(trade('buy', 1)));
});

// 점검에서 실제로 통했던 공격들
const without = (changes, re) => Object.fromEntries(Object.entries(changes).filter(([k]) => !re.test(k)));
const keyOf = (changes, prefix) => Object.keys(changes).find((k) => k.startsWith(prefix));
const readAll = async () => { let v; await env.withSecurityRulesDisabled(async (c) => { v = (await get(ref(c.database(), 'pospi'))).val(); }); return v; };

test('주가를 움직이지 않거나 다르게 움직이는 거래는 거부된다', async () => {
  for (const [type, sid] of [['buy', 'ST_001'], ['sell', 'ST_002']]) {
    await adminSet('accounts/s1', s1);
    const t = trade(type, 5, { sid });
    const price = t[`stocks/${sid}/price`];
    await assertFails(send(without(t, /^(stocks|history)/)));
    await assertFails(send({ ...t, [`stocks/${sid}/price`]: price + 1 }));
    await assertFails(send({ ...t, [`stocks/${sid}/price`]: price - 1 }));
    await assertFails(send({ ...t, 'accounts/s1/lastTrade': { ...t['accounts/s1/lastTrade'], step: 0 } }));
    await assertFails(send({ ...t, [`accounts/s1/balance`]: t['accounts/s1/balance'] + 1 }));
    await assertSucceeds(send(t));
  }
});
test('평균 매수가를 속일 수 없다', async () => {
  await assertFails(send({ ...trade('buy', 1), 'accounts/s1/portfolio/ST_001': { qty: 1, invested: 0 } }));
  await assertFails(send({ ...trade('sell', 4, { sid: 'ST_002' }), 'accounts/s1/portfolio/ST_002': { qty: 6, invested: 0 } }));
});
test('거래 내역을 빼거나 거짓으로 남기거나 덧붙일 수 없다', async () => {
  const t = trade('buy', 2);
  const k = keyOf(t, 'transactions');
  await assertFails(send(without(t, /^transactions/)));
  await assertFails(send({ ...t, [k]: { ...t[k], type: 'sell' } }));
  await assertFails(send({ ...t, [k]: { ...t[k], total: 9e9 } }));
  await assertFails(send({ ...t, [k]: { ...t[k], price: 1 } }));
  await assertFails(send({ ...t, [k]: { ...t[k], name: '다른 회사' } }));
  await assertFails(send({ ...t, [k]: { ...t[k], junk: 'x'.repeat(1000) } }));
  await assertFails(send({ ...t, 'transactions/s1/extra': t[k] }));
  await assertSucceeds(send(t));
});
test('그래프에 가짜 점을 넣을 수 없다', async () => {
  const t = trade('buy', 1);
  const point = t[keyOf(t, 'history')];
  await assertFails(send({ ...t, 'history/ST_001/zzz1': point }));
  await assertFails(send({ ...t, [`history/ST_001/m${minuteNow()}`]: { ...point, m: minuteNow() } }));
  await assertFails(send({ ...t, [keyOf(t, 'history')]: { ...point, p: 1 } }));
  await assertFails(send({ ...t, [keyOf(t, 'history')]: { ...point, junk: 1 } }));
  await assertSucceeds(send(t));
  const last = Date.now() - 20000;
  await adminSet('ticks/ST_002', last);
  const tick = tickOf('ST_002', last);
  const p = tick['stocks/ST_002/price'];
  const other = (minuteNow() + 30) % 60;
  await assertFails(send({ ...tick, 'history/ST_002/zzz1': { p, t: ts } }));
  await assertFails(send({ ...tick, [`history/ST_002/m${other}`]: { p, t: ts, m: other } }));
  await assertSucceeds(send(tick));
});
test('투표에 큰 데이터나 다른 항목을 넣을 수 없다', async () => {
  await adminSet('settings/ceo/enabled', true);
  const path = `pospi/ceo/votes/${key}/ST_001/s1`;
  await assertFails(set(ref(dbOf('s1'), path), { cardId: 'X'.repeat(2000), day, at: ts }));
  await assertFails(set(ref(dbOf('s1'), path), { cardId: 'AD', day, at: ts, junk: 'x' }));
  await assertSucceeds(vote('s1'));
});
test('바닥 가격 근처에서도 계산과 규칙이 맞는다', async () => {
  const acc = { ...s1, portfolio: { ST_001: { qty: 900, invested: 4500000 } } };
  const { openPrice } = SAMPLE_STOCKS.ST_001;
  for (const [price, qty] of [[openPrice * 0.2, 5], [openPrice * 0.2 + 3, 7], [openPrice * 0.2 - 40, 900], [openPrice, 900], [openPrice * 3, 33]]) {
    const stock = { ...SAMPLE_STOCKS.ST_001, price: Math.floor(price) };
    await adminSet('accounts/s1', acc);
    await adminSet('stocks/ST_001', stock);
    await assertSucceeds(send(tradeChanges({ uid: 's1', account: acc, type: 'sell', qty, market: DEFAULT_SETTINGS.market, ts, newKey, stock: { id: 'ST_001', ...stock } })));
  }
});
test('무작위 거래 120번이 모두 규칙을 통과하고, 거래만으로는 돈이 늘지 않는다', async () => {
  let seed = 7;
  const rnd = (m) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * m); };
  const start = { nickname: '학생1', balance: 1000000, initialBalance: 1000000 };
  await adminSet('accounts/s1', start);
  const { market } = DEFAULT_SETTINGS;
  for (let i = 0; i < 120; i += 1) {
    const all = await readAll();
    const stock = { id: 'ST_001', ...all.stocks.ST_001 };
    const account = all.accounts.s1;
    const have = account.portfolio?.ST_001?.qty || 0;
    const sell = have > 0 && rnd(2) === 0;
    const most = sell ? have : maxBuy(stock, account.balance, market);
    if (!most) continue;
    const qty = 1 + rnd(most);
    await assertSucceeds(send(tradeChanges({ uid: 's1', account, type: sell ? 'sell' : 'buy', qty, market, ts, newKey, stock })));
  }
  const all = await readAll();
  const have = all.accounts.s1.portfolio?.ST_001?.qty || 0;
  const cash = all.accounts.s1.balance + (have ? execute({ ...all.stocks.ST_001 }, 'sell', have, market).gross : 0);
  if (cash > 1000000) throw new Error(`거래만으로 ${cash}원이 됐다`);
});
