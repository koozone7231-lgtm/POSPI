// 화면 공통 도구: 이스케이프, 숫자 표기, 아이콘, 토스트, 대화상자, 차트

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const won = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
export const num = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
export const signed = (n) => `${n > 0 ? '+' : ''}${won(n)}`;
export const pct = (n) => `${n > 0 ? '+' : ''}${(Number(n) || 0).toFixed(2)}%`;
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
export const time = (t, full = false) => (t ? new Date(t).toLocaleString('ko-KR', full
  ? { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
  : { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
export const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

/** 내용이 달라졌을 때만 다시 그린다. 입력 중인 영역은 건드리지 않는다. */
export function setHTML(el, html) {
  if (!el || el._html === html) return;
  const a = document.activeElement;
  if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
  const focusKey = a && el.contains(a) ? a.dataset.key : null;
  el.innerHTML = html;
  el._html = html;
  if (focusKey) $(`[data-key="${CSS.escape(focusKey)}"]`, el)?.focus({ preventScroll: true });
}

const PATHS = {
  market: '<path d="M3 17l6-6 4 4 8-9"/><path d="M15 6h6v6"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 13.5h2"/>',
  building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4a4 4 0 0 0 4 4M16 6h4a4 4 0 0 1-4 4M12 14v4M8 20h8"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  megaphone: '<path d="M4 10v4h3l9 5V5L7 10zM19.5 9.5a4 4 0 0 1 0 5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  leaf: '<path d="M5 20c0-9 5-14 15-15 0 10-4 15-11 15-2 0-4-1-4-4M5 20c2-5 5-8 9-10"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8l11.5 9M8.5 16L20 7"/>',
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ''}</svg>`;
export const mark = '<svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14"/><path d="M22 48V17h12.5a9.5 9.5 0 0 1 0 19H22"/></svg>';

export function toast(message, type = 'info') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  // 대화상자 위에도 보이도록 최상위 레이어에 다시 올린다.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => { el.remove(); if (!box.children.length) box.hidePopover(); }, type === 'error' ? 5500 : 3500);
}

/** 대화상자를 연다. 닫히면 DOM 에서 제거된다. */
export function openDialog(html, { className = '', onClose } = {}) {
  const d = document.createElement('dialog');
  d.className = className;
  d.innerHTML = html;
  document.body.append(d);
  let downOnBackdrop = false;
  d.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === d; });
  d.addEventListener('click', (e) => { if ((e.target === d && downOnBackdrop) || e.target.closest('[data-close]')) d.close(); });
  d.addEventListener('close', () => { d.remove(); onClose?.(d.returnValue); });
  d.showModal();
  return d;
}

/** 확인 또는 입력 창. 취소하면 null, 확인하면 입력값(입력란이 없으면 true). */
export function ask({ title, message = '', label, value = '', type = 'text', ok = '확인', danger = false, attrs = '' }) {
  return new Promise((done) => {
    let result = null;
    const d = openDialog(`<form method="dialog" class="ask">
      <h2>${esc(title)}</h2>${message ? `<p>${esc(message)}</p>` : ''}
      ${label ? `<label class="field"><span>${esc(label)}</span><input name="v" type="${type}" value="${esc(value)}" required ${attrs}></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>취소</button><button class="btn ${danger ? 'danger' : 'primary'}">${esc(ok)}</button></div>
    </form>`, { className: 'small', onClose: () => done(result) });
    $('form', d).addEventListener('submit', () => { result = label ? $('input', d).value.trim() : true; });
    $('input', d)?.select();
  });
}

const scale = (pts, w, h, pad, extra = []) => {
  const ys = [...pts.map((p) => p.p), ...extra];
  let lo = Math.min(...ys); let hi = Math.max(...ys);
  if (lo === hi) { lo *= 0.99; hi *= 1.01; }
  return {
    lo, hi,
    x: (i) => (pts.length < 2 ? w : (i / (pts.length - 1)) * w),
    y: (v) => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2),
  };
};

/** 목록용 작은 추세선. 점선은 시작가. */
export function sparkline(pts, open, cls) {
  const W = 120; const H = 36;
  if (pts.length < 2) pts = [{ p: pts[0]?.p ?? open }, { p: pts[0]?.p ?? open }];
  const s = scale(pts, W, H, 3, [open]);
  const line = pts.map((p, i) => `${s.x(i).toFixed(1)},${s.y(p.p).toFixed(1)}`).join(' ');
  return `<svg class="spark ${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${s.y(open)}" y2="${s.y(open)}"/><polyline points="${line}"/></svg>`;
}

/** 상세 주가 차트. 마우스나 손가락을 올리면 그 시점의 가격을 보여 준다. */
export function priceChart(el, pts, open, cls) {
  const W = Math.max(280, el.clientWidth); const H = innerWidth < 600 ? 190 : 260; const R = 64; const B = 24;
  if (pts.length < 2) { el.innerHTML = '<div class="empty">아직 가격 변동이 없습니다. 첫 거래가 체결되면 차트가 그려집니다.</div>'; return; }
  const s = scale(pts, W - R, H - B, 12, [open]);
  const line = pts.map((p, i) => `${s.x(i).toFixed(1)},${s.y(p.p).toFixed(1)}`).join(' ');
  const ticks = [0, 1, 2, 3].map((i) => s.lo + ((s.hi - s.lo) * i) / 3);
  el.innerHTML = `<svg class="chart ${cls}" width="${W}" height="${H}" role="img" aria-label="주가 변동 차트, 최근 ${num(pts.at(-1).p)}원">
    ${ticks.map((v) => `<line class="grid" x1="0" x2="${W - R}" y1="${s.y(v)}" y2="${s.y(v)}"/><text x="${W - R + 8}" y="${s.y(v) + 4}">${num(v)}</text>`).join('')}
    <line class="open" x1="0" x2="${W - R}" y1="${s.y(open)}" y2="${s.y(open)}"/>
    <polygon points="0,${H - B} ${line} ${W - R},${H - B}"/><polyline points="${line}"/>
    <text x="0" y="${H - 4}">${time(pts[0].t)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${time(pts.at(-1).t)}</text>
    <g class="cursor" hidden><line y1="0" y2="${H - B}"/><circle r="4"/></g></svg><div class="tip" hidden></div>`;
  const cur = $('.cursor', el); const tip = $('.tip', el);
  const move = (e) => {
    const x = e.clientX - el.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((x / (W - R)) * (pts.length - 1))));
    const px = s.x(i);
    cur.removeAttribute('hidden'); tip.hidden = false;
    $('line', cur).setAttribute('x1', px); $('line', cur).setAttribute('x2', px);
    $('circle', cur).setAttribute('cx', px); $('circle', cur).setAttribute('cy', s.y(pts[i].p));
    tip.textContent = `${time(pts[i].t)}  ${won(pts[i].p)}`;
    tip.style.left = `${Math.min(Math.max(px, 62), W - R - 40)}px`;
  };
  el.onpointermove = move; el.onpointerdown = move;
  el.onpointerleave = () => { cur.setAttribute('hidden', ''); tip.hidden = true; };
}
