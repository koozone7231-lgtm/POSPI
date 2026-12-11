// 거래·주가 계산 (순수 함수). 공식의 허용 범위는 database.rules.json 에서도 서버가 다시 검사한다.

export const DEFAULT_SETTINGS = {
  market: { status: 'open', sellFeePercent: 0, tradeImpact: 0.4, live: false },
  ceo: { enabled: false, round: 1 },
  categories: ['IT/기술', '환경/에너지', '교육/문화', '기타'],
};

export const CARDS = [
  { id: 'CARD_HIRE', icon: 'users', title: '인재·개발자 대규모 채용', desc: '최고급 개발자와 유능한 인재를 적극 영입합니다.', cost: 1000000, stat: 'tech', effect: '기술력 +20' },
  { id: 'CARD_RD', icon: 'flask', title: '신기술 R&D 투자', desc: '차세대 핵심 기술 연구개발에 집중 투자합니다.', cost: 1500000, stat: 'tech', effect: '기술력 +20' },
  { id: 'CARD_MARKETING', icon: 'megaphone', title: '글로벌 마케팅', desc: 'TV 광고와 SNS 캠페인으로 브랜드를 알립니다.', cost: 800000, stat: 'brand', effect: '브랜드 인지도 +20' },
  { id: 'CARD_PARTNER', icon: 'link', title: '대기업 기술 제휴', desc: '업계 선두 기업과 파트너십을 추진합니다.', cost: 500000, stat: 'brand', effect: '브랜드 인지도 +20' },
  { id: 'CARD_RESTRUCTURE', icon: 'scissors', title: '비용 절감·구조조정', desc: '불필요한 지출을 줄이고 유보금을 확보합니다.', cost: -500000, stat: null, effect: '유보금 +500,000원' },
];

export const DEFAULT_CEO = { tech: 50, brand: 50, fund: 5000000 };

const sample = (name, category, price, desc) => ({ name, category, price, openPrice: price, desc });
export const SAMPLE_STOCKS = {
  ST_001: sample('에코에너지', '환경/에너지', 5000, '친환경 신재생 에너지 및 스마트 그리드 솔루션 개발 스타트업'),
  ST_002: sample('AI 테크랩', 'IT/기술', 12000, '인공지능 기반 맞춤형 데이터 분석 및 멀티모달 솔루션'),
  ST_003: sample('스마트에듀', '교육/문화', 8000, '학생 맞춤형 게이미피케이션 인공지능 교육 플랫폼'),
  ST_004: sample('퀀텀칩스', 'IT/기술', 25000, '차세대 양자 컴퓨팅 초고속 연산 반도체 소자 개발 전문기업'),
  ST_005: sample('메디헬스 바이오', '기타', 15500, 'AI 분자 탐색 기술을 활용한 디지털 표적 신약 개발 스타트업'),
  ST_006: sample('수소모빌리티', '환경/에너지', 9200, '고효율 수소 연료전지 및 도심 항공 모빌리티(UAM) 추진장치 개발'),
  ST_007: sample('로봇옵틱스', 'IT/기술', 18000, '자율주행 및 산업용 협동로봇 고정밀 라이다 센서 및 비전 모듈'),
  ST_008: sample('푸드테크 로보틱스', '기타', 6500, '스마트 키친 및 주방 조리 자동화 서비스 로봇 전문 제조업체'),
  ST_009: sample('메타컬처', '교육/문화', 4200, '가상현실 기반 실감형 디지털 박물관 및 문화유산 체험관'),
};

/** 거래 뒤의 새 주가. 1% + √수량 × 영향도, 최대 30%. 시작가의 20% 아래로는 내려가지 않는다. */
export function priceAfterTrade(stock, type, qty, impactPercent) {
  const rate = Math.min(0.01 + Math.sqrt(qty) * (impactPercent / 100), 0.3);
  if (type === 'buy') return Math.floor(stock.price * (1 + rate));
  const floor = Math.min(stock.price, Math.max(Math.floor(stock.openPrice * 0.2), 100));
  return Math.max(Math.floor(stock.price * (1 - rate)), floor);
}

/** 주문 내역 계산. 진행할 수 없으면 error 에 이유가 담긴다. */
export function quote({ stock, account, type, qty, market }) {
  const holding = account.portfolio?.[stock.id] || { qty: 0, invested: 0 };
  const gross = stock.price * qty;
  const fee = type === 'sell' ? Math.floor(gross * ((market.sellFeePercent || 0) / 100)) : 0;
  const cost = type === 'sell' && holding.qty ? Math.round((holding.invested / holding.qty) * Math.min(qty, holding.qty)) : 0;
  const net = type === 'buy' ? gross : gross - fee;
  let error = '';
  if (market.status !== 'open') error = '지금은 시장이 마감되어 거래할 수 없습니다.';
  else if (!Number.isInteger(qty) || qty < 1) error = '수량을 1주 이상 입력하세요.';
  else if (type === 'buy' && gross > account.balance) error = '잔액이 부족합니다.';
  else if (type === 'sell' && qty > holding.qty) error = '보유 수량이 부족합니다.';
  return { holding, gross, fee, net, cost, profit: net - cost, profitRate: cost ? ((net - cost) / cost) * 100 : 0, error };
}

/** 거래 한 건을 이루는 모든 변경. 한 번의 update 로 보내야 규칙을 통과한다. */
export function tradeChanges({ uid, stock, account, type, qty, market, ts, newKey }) {
  const q = quote({ stock, account, type, qty, market });
  const price = priceAfterTrade(stock, type, qty, market.tradeImpact);
  const left = type === 'buy' ? q.holding.qty + qty : q.holding.qty - qty;
  const invested = type === 'buy' ? q.holding.invested + q.gross : Math.max(0, q.holding.invested - q.cost);
  return {
    [`accounts/${uid}/balance`]: account.balance + (type === 'buy' ? -q.net : q.net),
    [`accounts/${uid}/portfolio/${stock.id}`]: left > 0 ? { qty: left, invested } : null,
    [`accounts/${uid}/lastTrade`]: { sid: stock.id, type, qty, price: stock.price, fee: q.fee, at: ts },
    [`transactions/${uid}/${newKey('transactions')}`]: {
      at: ts, type, sid: stock.id, name: stock.name, price: stock.price, qty, fee: q.fee, total: q.net,
    },
    [`stocks/${stock.id}/price`]: price,
    [`history/${stock.id}/${newKey('history')}`]: { p: price, t: ts },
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
