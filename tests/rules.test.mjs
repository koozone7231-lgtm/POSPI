// 실제 Realtime Database 에뮬레이터에서 보안 규칙을 검사한다. 실행: npm test
import test, { before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set, update, serverTimestamp } from 'firebase/database';
import { tradeChanges, SAMPLE_STOCKS, DEFAULT_SETTINGS } from '../js/market.js';

let env;
let n = 0;
const newKey = () => `k${++n}`;
const ts = serverTimestamp();
const school = { email: 's1@gclass.ice.go.kr', email_verified: true };
const dbOf = (uid, token) => (uid ? env.authenticatedContext(uid, token) : env.unauthenticatedContext()).database();
const s1 = { nickname: '학생1', balance: 1000000, initialBalance: 1000000, portfolio: { ST_002: { qty: 10, invested: 120000 } } };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-pospi',
    database: { host: '127.0.0.1', port: 9100, rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(() => env.withSecurityRulesDisabled((c) => set(ref(c.database(), 'pospi'), {
  admins: { teacher: true },
  accounts: { s1, s2: { nickname: '학생2', balance: 5000, initialBalance: 5000 } },
  profiles: { s1: { name: '가', studentId: '1', email: 'a' } },
  stocks: SAMPLE_STOCKS,
  settings: DEFAULT_SETTINGS,
  ceo: { assignments: { ST_001: 's1' } },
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
test('가입 신청은 학교 계정 본인만, 승인은 관리자만 한다', async () => {
  const req = (email) => ({ name: '홍길동', studentId: '10399', email, at: ts });
  await assertSucceeds(set(ref(dbOf('new', school), 'pospi/joinRequests/new'), req(school.email)));
  await assertFails(set(ref(dbOf('n2', { email: 'x@gmail.com', email_verified: true }), 'pospi/joinRequests/n2'), req('x@gmail.com')));
  await assertFails(set(ref(dbOf('n3', school), 'pospi/joinRequests/n3'), req('other@gclass.ice.go.kr')));
  await assertFails(set(ref(dbOf('new', school), 'pospi/accounts/new'), s1));
  await assertFails(get(ref(dbOf('new', school), 'pospi/stocks')));
  await assertSucceeds(send({ 'accounts/new': { nickname: '홍길동', balance: 1, initialBalance: 1 }, 'profiles/new': { name: '홍길동' }, 'joinRequests/new': null }, 'teacher'));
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
test('경영 카드는 배정된 CEO만, 켜져 있을 때만 낼 수 있다', async () => {
  const d = (uid) => ({ cardId: 'CARD_RD', uid, at: ts });
  await assertFails(set(ref(dbOf('s1'), 'pospi/ceo/decisions/ST_001'), d('s1')));
  await adminSet('settings/ceo/enabled', true);
  await assertSucceeds(set(ref(dbOf('s1'), 'pospi/ceo/decisions/ST_001'), d('s1')));
  await assertFails(set(ref(dbOf('s2'), 'pospi/ceo/decisions/ST_001'), d('s2')));
});
