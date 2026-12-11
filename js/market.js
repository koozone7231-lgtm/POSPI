// 거래·주가 계산 (순수 함수). 공식의 허용 범위는 database.rules.json 에서도 서버가 다시 검사한다.

export const DEFAULT_SETTINGS = {
  market: { status: 'open', sellFeePercent: 0.5, perShare: 0.05, live: true },
  ceo: { enabled: false },
  categories: ['IT/기술', '환경/에너지', '교육/문화', '기타'],
};

/** 새 종목의 기본 상장가 */
export const DEFAULT_PRICE = 5000;
/** 임원이 되면 받는 자기 회사 주식 수 */
export const FOUNDER_SHARES = 10;

let samples = 0;
const sample = (name, category, desc) => ({ seed: 1009 + 7919 * ++samples, name, category, price: DEFAULT_PRICE, openPrice: DEFAULT_PRICE, desc });
export const SAMPLE_STOCKS = {
  ST_001: sample('에코에너지', '환경/에너지', '친환경 신재생 에너지 및 스마트 그리드 솔루션 개발 스타트업'),
  ST_002: sample('AI 테크랩', 'IT/기술', '인공지능 기반 맞춤형 데이터 분석 및 멀티모달 솔루션'),
  ST_003: sample('스마트에듀', '교육/문화', '학생 맞춤형 게이미피케이션 인공지능 교육 플랫폼'),
  ST_004: sample('퀀텀칩스', 'IT/기술', '차세대 양자 컴퓨팅 초고속 연산 반도체 소자 개발 전문기업'),
  ST_005: sample('메디헬스 바이오', '기타', 'AI 분자 탐색 기술을 활용한 디지털 표적 신약 개발 스타트업'),
  ST_006: sample('수소모빌리티', '환경/에너지', '고효율 수소 연료전지 및 도심 항공 모빌리티(UAM) 추진장치 개발'),
  ST_007: sample('로봇옵틱스', 'IT/기술', '자율주행 및 산업용 협동로봇 고정밀 라이다 센서 및 비전 모듈'),
  ST_008: sample('푸드테크 로보틱스', '기타', '스마트 키친 및 주방 조리 자동화 서비스 로봇 전문 제조업체'),
  ST_009: sample('메타컬처', '교육/문화', '가상현실 기반 실감형 디지털 박물관 및 문화유산 체험관'),
};

/** 실시간 변동 간격 */
export const TICK_MS = 10000;
/**
 * 실시간 변동 뒤의 새 주가. 최대 약 0.4%, 평가가 좋은 기업은 조금 더 자주 오른다.
 * 접속한 사람의 브라우저가 계산하므로, 원하는 값을 고를 수 없게 직전 변동 시각(last)으로만 정한다.
 * database.rules.json 의 ticks 규칙이 같은 식으로 검사한다. 한쪽을 고치면 다른 쪽도 고쳐야 한다.
 */
export function priceAfterTick(stock, last) {
  const random = (((last || 1) % 99991) * (stock.seed || 1009)) % 797;
  return Math.round(stock.price * (1 + (random - 398 + ((stock.ceo?.total ?? 50) - 50) * 1.6) / 100000));
}

/** 1주를 거래할 때마다 주가가 움직이는 금액(원) */
export const stepOf = (stock, market) => Math.max(1, Math.round((stock.openPrice * market.perShare) / 100));

/**
 * 체결 계산. 1주마다 주가가 step 원씩 움직이고, 움직인 값으로 1주씩 체결한 합계가 거래 금액이다.
 * 나눠서 거래하든 한 번에 거래하든 금액이 같아서, 사고팔기를 반복해도 돈이 늘지 않는다.
 * 매도로는 시작가의 20% 아래로 내려가지 않는다. database.rules.json 의 accounts 규칙이 같은 식으로 검사한다.
 */
export function execute(stock, type, qty, market) {
  const step = stepOf(stock, market);
  const base = stock.price * qty;
  const slip = (step * qty * (qty + 1)) / 2;
  if (type === 'buy') return { step, price: stock.price + step * qty, gross: base + slip };
  const low = stock.openPrice * 0.2;
  if (stock.price <= low) return { step, price: stock.price, gross: base };
  if (stock.price - step * qty >= low) return { step, price: stock.price - step * qty, gross: base - slip };
  const price = Math.max(1, Math.floor(low));
  return { step, price, gross: price * qty };
}

/** 현금으로 살 수 있는 최대 수량 */
export function maxBuy(stock, balance, market) {
  const step = stepOf(stock, market);
  const b = stock.price + step / 2;
  let n = Math.max(0, Math.floor((Math.sqrt(b * b + 2 * step * balance) - b) / step) + 1);
  while (n > 0 && execute(stock, 'buy', n, market).gross > balance) n -= 1;
  return n;
}

/** 주문 내역 계산. 진행할 수 없으면 error 에 이유가 담긴다. */
export function quote({ stock, account, type, qty, market }) {
  const holding = account.portfolio?.[stock.id] || { qty: 0, invested: 0 };
  const { gross, price, step } = execute(stock, type, qty, market);
  const fee = type === 'sell' ? Math.ceil((gross * (market.sellFeePercent || 0)) / 100) : 0;
  const cost = type === 'sell' && holding.qty ? Math.round((holding.invested / holding.qty) * Math.min(qty, holding.qty)) : 0;
  const net = type === 'buy' ? gross : gross - fee;
  let error = '';
  if (market.status !== 'open') error = '지금은 시장이 마감되어 거래할 수 없습니다.';
  else if (!Number.isInteger(qty) || qty < 1) error = '수량을 1주 이상 입력하세요.';
  else if (type === 'buy' && gross > account.balance) error = '잔액이 부족합니다.';
  else if (type === 'sell' && qty > holding.qty) error = '보유 수량이 부족합니다.';
  return { holding, gross, price, step, unit: gross / qty, fee, net, cost, profit: net - cost, profitRate: cost ? ((net - cost) / cost) * 100 : 0, error };
}

/** 거래 한 건을 이루는 모든 변경. 한 번의 update 로 보내야 규칙을 통과한다. */
export function tradeChanges({ uid, stock, account, type, qty, market, ts, newKey }) {
  const q = quote({ stock, account, type, qty, market });
  const { price, step, gross } = q;
  const tx = newKey('transactions');
  const left = type === 'buy' ? q.holding.qty + qty : q.holding.qty - qty;
  const invested = type === 'buy' ? q.holding.invested + q.gross : Math.max(0, q.holding.invested - q.cost);
  return {
    [`accounts/${uid}/balance`]: account.balance + (type === 'buy' ? -q.net : q.net),
    [`accounts/${uid}/portfolio/${stock.id}`]: left > 0 ? { qty: left, invested } : null,
    [`accounts/${uid}/lastTrade`]: { sid: stock.id, type, qty, price: stock.price, step, gross, fee: q.fee, tx, at: ts },
    [`transactions/${uid}/${tx}`]: {
      at: ts, type, sid: stock.id, name: stock.name, price: Math.round(q.unit), qty, fee: q.fee, total: q.net,
    },
    [`stocks/${stock.id}/price`]: price,
    [`history/${stock.id}/${tx}`]: { p: price, t: ts },
  };
}

export const changeRate = (s) => (s.openPrice > 0 ? ((s.price - s.openPrice) / s.openPrice) * 100 : 0);

export function assetsOf(account, stocks) {
  const held = Object.entries(account?.portfolio || {})
    .map(([sid, h]) => ({ stock: stocks[sid], ...h }))
    .filter((h) => h.stock && h.qty > 0)
    .map((h) => ({ ...h, value: h.stock.price * h.qty, rate: h.invested ? ((h.stock.price * h.qty - h.invested) / h.invested) * 100 : 0 }))
    .sort((a, b) => b.value - a.value);
  const stockValue = held.reduce((n, h) => n + h.value, 0);
  const total = (account?.balance || 0) + stockValue;
  const start = account?.initialBalance || 0;
  return { held, stockValue, total, profit: total - start, rate: start ? ((total - start) / start) * 100 : 0 };
}

/** 임원에게 회사 주식을 준 뒤의 보유분과 시작 자산. 공짜로 받은 주식이 수익률로 잡히지 않게 시작 자산도 늘린다. */
export function grantShares(account, stock) {
  const had = account.portfolio?.[stock.id] || { qty: 0, invested: 0 };
  const value = stock.price * FOUNDER_SHARES;
  return { holding: { qty: had.qty + FOUNDER_SHARES, invested: had.invested + value }, initialBalance: account.initialBalance + value };
}
