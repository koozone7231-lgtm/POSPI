// 경영 카드, 하루 카드 뽑기, 투표 집계, 결과 계산 (순수 함수)

export const DEFAULT_COMPANY = { tech: 50, brand: 50, people: 50, trust: 50, fund: 1000000 };

/* ---------- 기업 평가: 다섯 방면, 각 0~100점, 50점이 보통 ---------- */
export const ASPECTS = { tech: '기술력', brand: '브랜드', people: '직원 만족', trust: '사회 신뢰', finance: '재무' };
const limit = (n) => Math.min(100, Math.max(0, Math.round(n)));

/** 다섯 방면 점수. 재무는 자본금으로 계산한다(100만 원이 50점, 200만 원 이상이 100점). */
export const scoresOf = (company) => Object.fromEntries(Object.keys(ASPECTS).map((k) => [k, limit(k === 'finance' ? (company.fund / DEFAULT_COMPANY.fund) * 50 : company[k] ?? 50)]));

/** 종합 점수(평균)와, 경영 결과가 나올 때마다 주가에 더해지는 변동률(%). 50점은 0%, 100점은 +6%, 0점은 -6% */
export function evaluate(company) {
  const scores = scoresOf(company);
  const list = Object.values(scores);
  const total = Math.round(list.reduce((a, b) => a + b, 0) / list.length);
  return { scores, total, effect: Math.round((total - 50) * 1.2) / 10 };
}

/**
 * cost   실행하면 성공 여부와 관계없이 쓰는 돈
 * chance 기본 성공 확률. stat 점수가 높을수록 올라간다.
 * up/down 성공·실패 때 주가 변동 범위(%)
 * fx     [성공, 실패] 때 바뀌는 평가 점수
 * gain/loss 성공·실패 때 자본금에 더해지거나 빠지는 돈
 */
export const CARDS = [
  { id: 'PRODUCT', icon: 'flask', stat: 'tech', fx: [{ tech: 8, brand: 4 }, { tech: -3, trust: -6 }], title: '신제품 개발', desc: '시장을 바꿀 새 제품을 만듭니다.', cost: 300000, chance: 0.55, up: [10, 22], down: [8, 16], gain: 360000,
    win: ['신제품이 출시 첫날 매진됐습니다.', '신제품이 호평을 받으며 주문이 몰렸습니다.'], lose: ['신제품 개발이 실패해 출시가 취소됐습니다.', '신제품에서 결함이 발견돼 전량 회수했습니다.'] },
  { id: 'RESEARCH', icon: 'flask', stat: 'tech', fx: [{ tech: 10, trust: 2 }, { tech: -2, people: -3 }], title: '핵심 기술 연구', desc: '경쟁사가 따라오기 힘든 기술을 연구합니다.', cost: 200000, chance: 0.6, up: [7, 14], down: [4, 9],
    win: ['핵심 기술 특허를 따냈습니다.', '연구 성과가 학술지에 실려 주목받았습니다.'], lose: ['연구가 성과 없이 끝났습니다.', '경쟁사가 같은 기술을 먼저 발표했습니다.'] },
  { id: 'FACTORY', icon: 'building', stat: 'tech', fx: [{ tech: 4, people: 3 }, { people: -5, trust: -3 }], title: '공장 증설', desc: '생산량을 크게 늘립니다.', cost: 360000, chance: 0.55, up: [9, 18], down: [7, 14], gain: 440000,
    win: ['새 공장이 가동돼 매출이 크게 늘었습니다.'], lose: ['공사 지연으로 비용만 늘었습니다.', '수요가 줄어 새 공장이 멈췄습니다.'] },
  { id: 'HIRE', icon: 'users', stat: 'people', fx: [{ people: 6, tech: 5 }, { people: -6 }], title: '인재 대규모 채용', desc: '뛰어난 개발자와 기획자를 영입합니다.', cost: 200000, chance: 0.7, up: [4, 10], down: [3, 7],
    win: ['영입한 인재들이 빠르게 성과를 냈습니다.'], lose: ['새로 뽑은 직원들이 한 달 만에 떠났습니다.'] },
  { id: 'WELFARE', icon: 'users', stat: 'people', fx: [{ people: 10, trust: 3 }, { people: -2 }], title: '직원 복지 확대', desc: '일하기 좋은 회사를 만듭니다.', cost: 120000, chance: 0.75, up: [3, 7], down: [2, 4],
    win: ['직원 만족도가 올라 생산성이 높아졌습니다.'], lose: ['비용만 늘고 생산성은 그대로였습니다.'] },
  { id: 'AD', icon: 'megaphone', stat: 'brand', fx: [{ brand: 9 }, { brand: -6, trust: -5 }], title: '대규모 광고', desc: 'TV와 옥외 광고로 이름을 알립니다.', cost: 160000, chance: 0.6, up: [6, 13], down: [5, 10], gain: 140000,
    win: ['광고가 큰 화제가 되며 판매가 늘었습니다.'], lose: ['광고 문구가 논란이 돼 사과문을 냈습니다.', '광고 효과가 거의 없었습니다.'] },
  { id: 'SNS', icon: 'megaphone', stat: 'brand', fx: [{ brand: 7 }, { brand: -6 }], title: 'SNS 챌린지', desc: '적은 돈으로 입소문을 노립니다.', cost: 60000, chance: 0.6, up: [3, 9], down: [3, 7],
    win: ['챌린지가 유행하며 이름이 널리 알려졌습니다.'], lose: ['챌린지가 놀림거리가 됐습니다.', '아무도 챌린지에 참여하지 않았습니다.'] },
  { id: 'GLOBAL', icon: 'market', stat: 'brand', fx: [{ brand: 8, tech: 3 }, { brand: -4, people: -5 }], title: '해외 진출', desc: '위험하지만 성공하면 크게 성장합니다.', cost: 400000, chance: 0.45, up: [15, 28], down: [10, 18], gain: 560000,
    win: ['해외 시장에서 대형 계약을 따냈습니다.'], lose: ['현지 규제에 막혀 철수했습니다.', '환율이 급변해 큰 손실을 봤습니다.'] },
  { id: 'PARTNER', icon: 'link', stat: 'trust', fx: [{ trust: 6, brand: 4 }, { trust: -4, tech: -4 }], title: '대기업 제휴', desc: '업계 선두 기업과 손을 잡습니다.', cost: 100000, chance: 0.6, up: [5, 12], down: [4, 8], gain: 100000,
    win: ['대기업과 공동 사업 계약을 맺었습니다.'], lose: ['협상이 결렬되고 정보만 새어 나갔습니다.'] },
  { id: 'SALE', icon: 'wallet', stat: 'brand', fx: [{ brand: 4, people: -2 }, { brand: -7 }], title: '할인 행사', desc: '가격을 낮춰 고객을 모읍니다.', cost: 40000, chance: 0.65, up: [2, 6], down: [3, 6], gain: 180000,
    win: ['할인 행사에 손님이 몰렸습니다.'], lose: ['싸구려라는 인식이 생겼습니다.'] },
  { id: 'ECO', icon: 'leaf', stat: 'trust', fx: [{ trust: 10, brand: 3 }, { trust: -7 }], title: '친환경 전환', desc: '환경을 생각하는 생산 방식으로 바꿉니다.', cost: 180000, chance: 0.65, up: [4, 10], down: [3, 7],
    win: ['친환경 인증을 받아 소비자의 지지를 얻었습니다.'], lose: ['말뿐인 친환경이라는 비판을 받았습니다.'] },
  { id: 'DONATE', icon: 'users', stat: 'trust', fx: [{ trust: 9, people: 3 }, { trust: -3 }], title: '지역 사회 공헌', desc: '이익 일부를 지역 사회에 돌려줍니다.', cost: 80000, chance: 0.75, up: [2, 6], down: [1, 4],
    win: ['꾸준한 봉사가 뉴스에 소개됐습니다.'], lose: ['홍보용 행사라는 지적을 받았습니다.'] },
  // 비용이 없는 카드. 자본금이 바닥나도 고를 수 있도록 날마다 한 장은 여기서 나온다.
  { id: 'LAYOFF', icon: 'scissors', stat: 'people', fx: [{ people: -8, trust: -3 }, { people: -15, trust: -8 }], title: '직원 정리해고', desc: '인건비를 줄여 자본금을 확보합니다.', cost: 0, chance: 0.5, up: [5, 12], down: [10, 20], gain: 240000, loss: 100000,
    win: ['비용을 줄여 실적이 좋아졌습니다.'], lose: ['직원들이 파업에 들어가 생산이 멈췄습니다.', '핵심 인력까지 회사를 떠났습니다.'] },
  { id: 'FUNDING', icon: 'wallet', stat: 'finance', fx: [{ trust: 4 }, { trust: -5 }], title: '투자 유치', desc: '투자자를 설득해 자본금을 늘립니다.', cost: 0, chance: 0.55, up: [3, 8], down: [4, 9], gain: 400000,
    win: ['대형 투자사에서 투자를 받았습니다.'], lose: ['투자 유치가 무산됐다는 소식이 퍼졌습니다.'] },
  { id: 'PRICE', icon: 'market', stat: 'brand', fx: [{ brand: -2, trust: -2 }, { brand: -6, trust: -8 }], title: '가격 인상', desc: '제품 가격을 올려 이익을 늘립니다.', cost: 0, chance: 0.5, up: [4, 10], down: [6, 12], gain: 240000,
    win: ['가격을 올려도 판매가 줄지 않았습니다.'], lose: ['소비자 불매 운동이 일어났습니다.'] },
  { id: 'STEADY', icon: 'shield', stat: 'finance', fx: [{ people: 3, trust: 4 }, { brand: -3 }], title: '내실 다지기', desc: '큰 변화 없이 회사를 정비합니다.', cost: 0, chance: 0.85, up: [1, 3], down: [1, 2], gain: 60000,
    win: ['꾸준한 운영으로 안정적인 이익을 냈습니다.'], lose: ['성장이 멈췄다는 평가가 나왔습니다.'] },
];
export const cardOf = (id) => CARDS.find((c) => c.id === id);

/* ---------- 날짜: 한국 시각 자정에 하루가 바뀐다 ---------- */
const DAY = 86400000;
const KST = 9 * 3600000;
export const dayOf = (ms) => Math.floor((ms + KST) / DAY);
export const dayKey = (day) => `d${day}`;
export const dayLabel = (day) => new Date(day * DAY).toLocaleDateString('ko-KR', { timeZone: 'UTC', month: 'long', day: 'numeric' });

/** 날짜와 기업으로 정해지는 오늘의 카드 3장. 모든 임원의 화면에 같은 카드가 나온다. */
export function offerOf(sid, day) {
  let h = 2166136261;
  for (const ch of `${sid}:${day}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const next = (n) => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const draw = (pool) => pool.splice(next(pool.length), 1)[0];
  const paid = CARDS.filter((c) => c.cost > 0);
  return [draw(paid), draw(paid), draw(CARDS.filter((c) => !c.cost))];
}

export const chanceOf = (card, company) => Math.min(0.9, Math.max(0.2, card.chance + (scoresOf(company)[card.stat] - 50) * 0.004));

/** 가장 많은 표를 받은 카드. 동점이면 무작위. 오늘 카드가 아니거나 돈이 모자란 표는 세지 않는다. */
export function winnerOf({ votes, members, offer, fund, random = Math.random }) {
  const count = {};
  Object.entries(votes || {}).forEach(([uid, v]) => {
    const card = offer.find((c) => c.id === v.cardId);
    if (members?.[uid] && card && card.cost <= fund) count[card.id] = (count[card.id] || 0) + 1;
  });
  const top = Math.max(0, ...Object.values(count));
  const tied = Object.keys(count).filter((id) => count[id] === top);
  return tied.length ? { card: cardOf(tied[Math.floor(random() * tied.length)]), votes: top } : null;
}

/** 카드를 실행한 결과. 성공할 수도, 실패할 수도 있다. */
export function play(card, company, price, random = Math.random) {
  const ok = random() < chanceOf(card, company);
  const [lo, hi] = ok ? card.up : card.down;
  const rate = (ok ? 1 : -1) * (Math.round((lo + random() * (hi - lo)) * 10) / 10);
  const lines = ok ? card.win : card.lose;
  const money = (ok ? card.gain || 0 : -(card.loss || 0)) - card.cost;
  const next = { ...DEFAULT_COMPANY, ...company, fund: Math.max(0, company.fund + money) };
  Object.entries(card.fx[ok ? 0 : 1]).forEach(([k, v]) => { next[k] = limit(next[k] + v); });
  // 결정의 성패에 더해, 결정 뒤의 기업 평가가 주가에 반영된다.
  const { effect, total: score } = evaluate(next);
  next.total = score;
  const total = Math.round((rate + effect) * 10) / 10;
  return {
    ok,
    rate: total,
    cardRate: rate,
    evalRate: effect,
    scores: card.fx[ok ? 0 : 1],
    message: lines[Math.floor(random() * lines.length)],
    price: Math.max(1, Math.round(price * (1 + total / 100))),
    company: next,
  };
}
