// 경영 카드 계산 검사
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASPECTS, evaluate, scoresOf, CARDS, DEFAULT_COMPANY, cardOf, chanceOf, dayOf, offerOf, play, winnerOf } from '../js/company.js';
import { SAMPLE_STOCKS, assetsOf, grantShares, priceAfterTick } from '../js/market.js';

test('오늘의 카드는 서로 다른 3장이고, 같은 날 같은 기업이면 항상 같다', () => {
  const seen = new Set();
  for (let day = 20000; day < 20200; day += 1) {
    const offer = offerOf('ST_001', day);
    assert.equal(new Set(offer.map((c) => c.id)).size, 3);
    assert.equal(offer.filter((c) => c.cost === 0).length, 1);
    assert.deepEqual(offer, offerOf('ST_001', day));
    offer.forEach((c) => seen.add(c.id));
  }
  assert.equal(seen.size, CARDS.length);
});
test('하루는 한국 시각 자정에 바뀐다', () => {
  assert.equal(dayOf(Date.parse('2026-12-11T00:00:00+09:00')) - dayOf(Date.parse('2026-12-10T23:59:59+09:00')), 1);
});
test('다수결로 정하고 동점은 무작위, 무효표는 세지 않는다', () => {
  const offer = [cardOf('AD'), cardOf('GLOBAL'), cardOf('LAYOFF')];
  const members = { a: true, b: true, c: true };
  const run = (votes, fund = 1000000, random = () => 0) => winnerOf({ votes, members, offer, fund, random });
  assert.equal(run({ a: { cardId: 'AD' }, b: { cardId: 'LAYOFF' }, c: { cardId: 'LAYOFF' } }).card.id, 'LAYOFF');
  const tie = { a: { cardId: 'AD' }, b: { cardId: 'GLOBAL' } };
  assert.notEqual(run(tie).card.id, run(tie, 1000000, () => 0.99).card.id);
  assert.equal(run({ a: { cardId: 'SNS' }, x: { cardId: 'AD' } }), null);
  assert.equal(run({ a: { cardId: 'GLOBAL' } }, 100), null);
});
test('성공하면 오르고 실패하면 내리며, 비용은 항상 나간다', () => {
  for (const card of CARDS) {
    const win = play(card, DEFAULT_COMPANY, 10000, () => 0);
    const lose = play(card, DEFAULT_COMPANY, 10000, () => 0.95);
    assert.ok(win.ok && win.price > 10000 && win.cardRate >= card.up[0]);
    assert.ok(!lose.ok && lose.price < 10000 && lose.cardRate >= -card.down[1]);
    assert.equal(lose.company.fund, DEFAULT_COMPANY.fund - card.cost - (card.loss || 0));
  }
  assert.equal(play(cardOf('LAYOFF'), { tech: 50, brand: 50, fund: 0 }, 1, () => 0.95).company.fund, 0);
  assert.ok(chanceOf(cardOf('AD'), { brand: 100 }) > chanceOf(cardOf('AD'), { brand: 0 }));
});
test('기업 평가는 다섯 방면이고 주가에 반영된다', () => {
  assert.equal(Object.keys(ASPECTS).length, 5);
  assert.deepEqual(evaluate(DEFAULT_COMPANY), { scores: { tech: 50, brand: 50, people: 50, trust: 50, finance: 50 }, total: 50, effect: 0 });
  assert.deepEqual(scoresOf({ tech: 60, brand: 40, fund: 0 }), { tech: 60, brand: 40, people: 50, trust: 50, finance: 0 });
  const good = { tech: 90, brand: 90, people: 90, trust: 90, fund: 1800000 };
  const bad = { tech: 10, brand: 10, people: 10, trust: 10, fund: 200000 };
  assert.ok(evaluate(good).effect > 4 && evaluate(bad).effect < -4);
  const card = cardOf('SALE');
  assert.ok(play(card, good, 10000, () => 0).price > play(card, bad, 10000, () => 0).price);
  for (const c of CARDS) {
    assert.ok(c.stat in ASPECTS && c.fx.length === 2);
    c.fx.forEach((fx) => Object.keys(fx).forEach((k) => assert.ok(k in ASPECTS && k !== 'finance')));
  }
  const r = play(cardOf('LAYOFF'), DEFAULT_COMPANY, 10000, () => 0.95);
  assert.equal(r.company.people, 35);
  assert.equal(r.rate, Math.round((r.cardRate + r.evalRate) * 10) / 10);
});
test('임원은 회사 주식 10주를 받고, 시작 수익률은 0%다', () => {
  const stock = { id: 'ST_001', ...SAMPLE_STOCKS.ST_001 };
  assert.ok(Object.values(SAMPLE_STOCKS).every((s) => s.price === 5000));
  const g = grantShares({ balance: 1000000, initialBalance: 1000000 }, stock);
  assert.deepEqual(g, { holding: { qty: 10, invested: 50000 }, initialBalance: 1050000 });
  const a = assetsOf({ balance: 1000000, initialBalance: g.initialBalance, portfolio: { ST_001: g.holding } }, { ST_001: stock });
  assert.equal(a.profit, 0);
  assert.equal(grantShares({ initialBalance: 0, portfolio: { ST_001: { qty: 3, invested: 900 } } }, stock).holding.qty, 13);
});
test('기본 자본금으로 모든 카드를 한 번은 고를 수 있다', () => {
  assert.equal(DEFAULT_COMPANY.fund, 1000000);
  CARDS.forEach((c) => assert.ok(c.cost <= DEFAULT_COMPANY.fund));
});
test('실시간 변동은 위아래로 고르고, 평가가 좋으면 조금 더 오른다', () => {
  const mean = (total) => {
    let sum = 0;
    for (let i = 0; i < 20000; i += 1) {
      const p = priceAfterTick({ price: 1000000, seed: 8928, ceo: { total } }, 1796945748199 + i * 10037);
      assert.ok(Math.abs(p / 1000000 - 1) < 0.005);
      sum += p / 1000000 - 1;
    }
    return sum / 20000;
  };
  assert.ok(Math.abs(mean(50)) < 0.0001);
  assert.ok(mean(80) > 0.0003 && mean(20) < -0.0003);
});
