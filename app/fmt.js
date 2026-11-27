// Dates (numéro de jour Jet : jours depuis le 30/12/1899) et montants (BigInt en 1/10 000).

const BASE = Date.UTC(1899, 11, 30);
const DAY = 86400000;

export const D = {
  fromYMD(y, m, d) { return Math.round((Date.UTC(y, m - 1, d) - BASE) / DAY); },
  toYMD(n) { const t = new Date(BASE + n * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; },
  today() { const t = new Date(); return D.fromYMD(t.getFullYear(), t.getMonth() + 1, t.getDate()); },
  /** Date Jet (double) → numéro de jour, ou null pour « pas de date » (an 10000). */
  fromJet(v) {
    if (v === null || v === undefined || !isFinite(v)) return null;
    const n = Math.trunc(v);
    if (D.toYMD(n).y >= 9999) return null;
    return n;
  },
  nowJet() {
    const t = new Date();
    const n = D.fromYMD(t.getFullYear(), t.getMonth() + 1, t.getDate());
    return n + (t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds()) / 86400;
  },
  plusDays(n, k) { return n + k; },
  plusMonths(n, k) {
    const { y, m, d } = D.toYMD(n);
    const total = y * 12 + (m - 1) + k;
    const ny = Math.floor(total / 12), nm = total - ny * 12 + 1;
    const last = D.daysInMonth(ny, nm);
    return D.fromYMD(ny, nm, Math.min(d, last));
  },
  plusYears(n, k) { return D.plusMonths(n, 12 * k); },
  daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); },
  monthStart(n) { const { y, m } = D.toYMD(n); return D.fromYMD(y, m, 1); },
  monthEnd(n) { const { y, m } = D.toYMD(n); return D.fromYMD(y, m, D.daysInMonth(y, m)); },
  ym(n) { const { y, m } = D.toYMD(n); return y * 12 + (m - 1); },
  ymStart(ym) { return D.fromYMD(Math.floor(ym / 12), (ym % 12) + 1, 1); },
  ymEnd(ym) { const y = Math.floor(ym / 12), m = (ym % 12) + 1; return D.fromYMD(y, m, D.daysInMonth(y, m)); },
  /** Jour de la semaine, lundi = 1 … dimanche = 7. */
  dow(n) { const w = new Date(BASE + n * DAY).getUTCDay(); return w === 0 ? 7 : w; },
  year(n) { return D.toYMD(n).y; },
};

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const p2 = x => String(x).padStart(2, '0');

export const Fmt = {
  date(n) { if (n === null || n === undefined) return ''; const { y, m, d } = D.toYMD(n); return `${p2(d)}/${p2(m)}/${y}`; },
  longDate(n) { const { y, m, d } = D.toYMD(n); return `${d} ${MONTHS_LONG[m - 1]} ${y}`; },
  monthShort(ym) { const y = Math.floor(ym / 12), m = ym % 12; return `${MONTHS[m]} ${p2(y % 100)}`; },
  monthLong(ym) { const y = Math.floor(ym / 12), m = ym % 12; return `${MONTHS_LONG[m]} ${y}`; },
  monthName(m) { return MONTHS_LONG[m - 1]; },
  isoDate(n) { const { y, m, d } = D.toYMD(n); return `${y}-${p2(m)}-${p2(d)}`; },
  fromIso(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? D.fromYMD(+m[1], +m[2], +m[3]) : null; },

  /** 1/10 000 → « 45 000,00 » (arrondi au centime, comme Money). */
  amount(v, currency) {
    if (v === null || v === undefined) return '';
    let x = BigInt(v);
    const neg = x < 0n; if (neg) x = -x;
    let cents = x / 100n; if (x % 100n >= 50n) cents += 1n;
    const ent = (cents / 100n).toString(), dec = (cents % 100n).toString().padStart(2, '0');
    const grouped = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const s = (neg && cents !== 0n ? '-' : '') + grouped + ',' + dec;
    return currency ? s + ' ' + currency : s;
  },
  /** « 45 000,50 », « 45000.5 », « -12 » → BigInt en 1/10 000, ou null. */
  parseAmount(s) {
    if (s === null || s === undefined) return null;
    const t = String(s).replace(/[\s  ]/g, '').replace(',', '.');
    if (!/^[-+]?\d*(\.\d{0,4})?$/.test(t) || !/\d/.test(t)) return null;
    const neg = t.startsWith('-');
    const [a, b = ''] = t.replace(/^[-+]/, '').split('.');
    const v = BigInt(a || '0') * 10000n + BigInt((b + '0000').slice(0, 4));
    return neg ? -v : v;
  },
};

export const absB = v => (v < 0n ? -v : v);
export const sign = v => (v < 0n ? -1 : v > 0n ? 1 : 0);
