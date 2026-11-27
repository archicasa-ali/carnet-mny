// Accès « Money » à un fichier .mny : comptes, opérations, tiers, catégories, échéances, écriture.
// Traduction de MnyDb.java (version Android de Carnet MNY).
import { JetDb, BadPasswordError } from '../engine/jetwrite.js';
import { D } from './fmt.js';

export { BadPasswordError };

export const accountTypeLabel = at => ({ 0: 'Compte bancaire', 1: 'Carte de crédit', 2: 'Espèces', 3: 'Actif', 4: 'Passif', 5: 'Placements', 6: 'Prêt' }[at] || 'Compte');
export const clearedLabel = cs => (cs === 1 ? 'P' : cs === 2 ? 'R' : '');
export function frequencyLabel(frq, every) {
  if (frq === 0) return 'Une seule fois';
  const base = { 1: 'Quotidienne', 2: 'Hebdomadaire', 3: 'Mensuelle', 4: 'Trimestrielle', 5: 'Annuelle' }[frq];
  if (!base) return 'Autre';
  const n = Math.round(every);
  return n > 1 ? `${base} (tous les ${n})` : base;
}

const str = v => (v == null ? '' : String(v));
const int = (v, d) => (typeof v === 'number' ? v : d);
const money = v => (typeof v === 'bigint' ? v : 0n);

function displayNumber(raw) {
  if (!raw) return null;
  const c = raw[0];
  if (c === '1') return raw.slice(1);
  if (c === '0') return raw.slice(1).replace(/^0+(?=.)/, '');
  return raw;
}
const blankToNull = s => (s == null || String(s).trim() === '' ? null : String(s).trim());
const storedNumber = shown => { const s = blankToNull(shown); return s == null ? null : '1' + s; };
const newGuid = () => '{' + (crypto.randomUUID ? crypto.randomUUID() : fallbackUuid()).toUpperCase() + '}';
function fallbackUuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function step(base, frq, every, n) {
  const k = Math.round(every) * n;
  switch (frq) {
    case 1: return D.plusDays(base, k);
    case 2: return D.plusDays(base, 7 * k);
    case 3: return D.plusMonths(base, k);
    case 4: return D.plusMonths(base, 3 * k);
    case 5: return D.plusYears(base, k);
    default: return null;
  }
}

const txnOrder = (a, b) => (a.date - b.date) || (a.number || '').toLowerCase().localeCompare((b.number || '').toLowerCase()) || (a.id - b.id);

export class MnyDb {
  /** @param {Uint8Array} bytes contenu du fichier ; lève BadPasswordError si le mot de passe est refusé. */
  constructor(bytes, password, readOnly = false) {
    this.jet = new JetDb(bytes, password || '');
    this.readOnly = readOnly;
    this.load();
  }

  toFileBytes() { return this.jet.toFileBytes(); }

  load() {
    const db = this.jet;
    this.currencies = new Map();
    for (const r of db.table('CRNC').rows()) this.currencies.set(r.values.hcrnc, str(r.values.szIsoCode));
    this.accountMap = new Map();
    for (const r of db.table('ACCT').rows()) {
      const v = r.values;
      this.accountMap.set(v.hacct, {
        id: v.hacct, name: str(v.szFull), type: int(v.at, 0), currency: this.currencies.get(int(v.hcrnc, -1)) || '',
        openingBalance: money(v.amtOpen), closed: !!v.fClosed, favorite: !!v.fFavorite, balance: 0n, transactionCount: 0,
      });
    }
    this.payeeMap = new Map(); this.payLoc = new Map(); this.maxHpay = 0;
    for (const r of db.table('PAY').rows()) {
      const v = r.values;
      this.maxHpay = Math.max(this.maxHpay, v.hpay);
      this.payeeMap.set(v.hpay, { id: v.hpay, name: str(v.szFull), hidden: !!v.fHidden });
      this.payLoc.set(v.hpay, { page: r.page, row: r.row });
    }
    this.categoryMap = new Map();
    for (const r of db.table('CAT').rows()) {
      const v = r.values;
      this.categoryMap.set(v.hcat, { id: v.hcat, parentId: v.hcatParent, level: int(v.nLevel, 0), name: str(v.szFull), fullName: str(v.szFull), income: false, topId: v.hcat });
    }
    for (const c of this.categoryMap.values()) this._resolveCategory(c);
    const splitChildren = new Set();
    const split = db.table('TRN_SPLIT');
    if (split) for (const r of split.rows()) if (r.values.htrn != null) splitChildren.add(r.values.htrn);
    this.trnLoc = new Map(); this.trnRows = new Map(); this.maxHtrn = 0;
    this.txns = [];
    for (const r of db.table('TRN').rows()) {
      const v = r.values;
      this.maxHtrn = Math.max(this.maxHtrn, v.htrn);
      this.trnLoc.set(v.htrn, { page: r.page, row: r.row });
      this.trnRows.set(v.htrn, v);
      if (int(v.frq, -1) !== -1) continue;           // modèle d'échéance
      if ((int(v.grftt, 0) & 2) !== 0) continue;      // opération annulée
      if (v.hacct == null) continue;
      const t = this._toTxn(v);
      t.splitChild = splitChildren.has(v.htrn);
      this.txns.push(t);
    }
    this.txns.sort(txnOrder);
    for (const a of this.accountMap.values()) { a.balance = a.openingBalance; a.transactionCount = 0; }
    for (const t of this.txns) {
      if (t.splitChild) continue;
      const a = this.accountMap.get(t.accountId);
      if (a) { a.balance += t.amount; a.transactionCount++; }
    }
    this.billRows = null;
  }

  _resolveCategory(c) {
    const chain = [];
    let cur = c, guard = 0;
    while (cur && guard++ < 10) { chain.unshift(cur); cur = cur.parentId == null ? null : this.categoryMap.get(cur.parentId); }
    const root = chain[0];
    c.income = !!(root && root.name && root.name.toUpperCase().startsWith('REVENU'));
    const names = [];
    let top = c;
    for (const x of chain) {
      if (x.level <= 0) continue;
      if (x.level === 1) top = x;
      names.push(x.name);
    }
    c.fullName = names.length ? names.join(' : ') : c.name;
    c.topId = top.id;
  }

  _toTxn(v) {
    const t = {
      id: v.htrn, accountId: v.hacct, linkedAccountId: v.hacctLink,
      date: D.fromJet(v.dt) ?? D.fromYMD(1900, 1, 1),
      number: displayNumber(v.szId), payeeId: v.lHpay != null && v.lHpay >= 0 ? v.lHpay : null,
      categoryId: v.hcat, memo: v.mMemo, amount: money(v.amt), cleared: int(v.cs, 0), billHead: v.hbillHead,
    };
    const p = t.payeeId == null ? null : this.payeeMap.get(t.payeeId);
    t.payeeName = p ? p.name : '';
    if (t.linkedAccountId != null) {
      const other = this.accountMap.get(t.linkedAccountId);
      t.categoryName = (t.amount < 0n ? 'Virement vers ' : 'Virement de ') + (other ? other.name : '?');
      if (!t.payeeName) t.payeeName = t.categoryName;
    } else {
      const c = t.categoryId == null ? null : this.categoryMap.get(t.categoryId);
      t.categoryName = c ? c.fullName : '';
    }
    t.isDebit = t.amount < 0n;
    return t;
  }

  accounts() { return [...this.accountMap.values()]; }
  account(id) { return this.accountMap.get(id) || null; }
  isCash(a) { return a.type !== 5; }
  payees() { return [...this.payeeMap.values()].filter(p => !p.hidden && p.name).sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })); }
  payee(id) { return id == null ? null : this.payeeMap.get(id) || null; }
  categories() { return [...this.categoryMap.values()].filter(c => c.level >= 1).sort((a, b) => a.fullName.localeCompare(b.fullName, 'fr', { sensitivity: 'base' })); }
  category(id) { return id == null ? null : this.categoryMap.get(id) || null; }
  transactions() { return this.txns; }

  register(accountId) {
    const a = this.accountMap.get(accountId);
    let bal = a ? a.openingBalance : 0n;
    const out = [];
    for (const t of this.txns) {
      if (t.accountId !== accountId || t.splitChild) continue;
      bal += t.amount;
      out.push({ txn: t, balance: bal });
    }
    return out;
  }

  lastCategoryForPayee(payeeId) {
    for (let i = this.txns.length - 1; i >= 0; i--) {
      const t = this.txns[i];
      if (t.payeeId === payeeId && t.categoryId != null) return t.categoryId;
    }
    return null;
  }

  // ------------------------------------------------------------------ échéances
  _bills() {
    const l = [];
    this.billLoc = new Map();
    for (const r of this.jet.table('BILL').rows()) {
      const v = r.values;
      this.billLoc.set(v.hbill, { page: r.page, row: r.row });
      let every = typeof v.cFrqInst === 'number' ? v.cFrqInst : 1;
      if (every <= 0) every = 1;
      l.push({
        id: v.hbill, head: int(v.hbillHead, v.hbill), iinst: int(v.iinst, 0), nextUnpaid: int(v.iinstNextUnpaid, 0),
        instMax: int(v.cInstMax, -1), frq: int(v.frq, -1), every, templateTxn: int(v.lHtrn, -1),
        dt: D.fromJet(v.dt), dtMax: D.fromJet(v.dtMax), st: int(v.st, 0),
      });
    }
    return l;
  }

  static _templateFor(series, index) {
    let best = null;
    for (const b of series) if (b.iinst <= index && (!best || b.iinst > best.iinst)) best = b;
    return best;
  }

  schedules(today) {
    const all = this._bills();
    const series = new Map();
    for (const b of all) { if (!series.has(b.head)) series.set(b.head, []); series.get(b.head).push(b); }
    const out = [];
    for (const [headId, list] of [...series.entries()].sort((a, b) => a[0] - b[0])) {
      const head = list.find(b => b.id === headId);
      if (!head) continue;
      const n = head.nextUnpaid;
      if (head.instMax >= 0 && n >= head.instMax) continue;
      const tpl = MnyDb._templateFor(list, n);
      if (!tpl || tpl.dt == null) continue;
      let next = step(tpl.dt, tpl.frq, tpl.every, n - tpl.iinst);
      if (next == null) { if (tpl.frq === 0 && n === 0) next = tpl.dt; else continue; }
      if (head.dtMax != null && next > head.dtMax) continue;
      const tr = this.trnRows.get(tpl.templateTxn);
      if (!tr) continue;
      const t = this._toTxn(tr);
      const a = this.accountMap.get(t.accountId);
      const s = {
        headBillId: head.id, templateTxnId: tpl.templateTxn, accountId: t.accountId, accountName: a ? a.name : '',
        payeeId: t.payeeId, payeeName: t.payeeName, categoryId: t.categoryId, categoryName: t.categoryName,
        memo: t.memo, amount: t.amount, frequency: tpl.frq, every: tpl.every, nextIndex: n, nextDate: next,
        lateCount: 0, lateDays: 0,
      };
      if (next < today) {
        s.lateDays = today - next;
        let count = 0;
        for (let i = n; ; i++) {
          if (head.instMax >= 0 && i >= head.instMax) break;
          const ti = MnyDb._templateFor(list, i);
          const d = step(ti.dt, ti.frq, ti.every, i - ti.iinst);
          if (d == null || d >= today || (head.dtMax != null && d > head.dtMax)) break;
          if (++count > 10000) break;
        }
        s.lateCount = count;
      }
      out.push(s);
    }
    out.sort((a, b) => a.nextDate - b.nextDate);
    return out;
  }

  occurrences(s, from, to) {
    const series = []; let head = null;
    for (const b of this._bills()) if (b.head === s.headBillId) { series.push(b); if (b.id === b.head) head = b; }
    const out = [];
    if (!head) return out;
    for (let i = s.nextIndex; i < s.nextIndex + 2000; i++) {
      if (head.instMax >= 0 && i >= head.instMax) break;
      const t = MnyDb._templateFor(series, i);
      const d = step(t.dt, t.frq, t.every, i - t.iinst);
      if (d == null || d > to || (head.dtMax != null && d > head.dtMax)) break;
      if (d >= from) out.push({ schedule: s, index: i, date: d });
    }
    return out;
  }

  // ------------------------------------------------------------------ écriture
  _checkWritable() { if (this.readOnly) throw new Error('Fichier ouvert en lecture seule'); }

  _templateTxnRow(accountId) {
    let best = null, any = null;
    for (const v of this.trnRows.values()) {
      if (int(v.frq, -1) !== -1 || int(v.grftt, 0) !== 0 || v.hacctLink != null) continue;
      if (!any || v.htrn > any.htrn) any = v;
      if (v.hacct === accountId && (!best || v.htrn > best.htrn)) best = v;
    }
    const r = best || any;
    if (!r) throw new Error('Aucune opération modèle trouvée dans le fichier');
    return r;
  }

  _baseNewTxn(tpl, accountId) {
    const m = { ...tpl };
    const a = this.accountMap.get(accountId);
    Object.assign(m, {
      htrn: ++this.maxHtrn, hacct: accountId, hacctLink: null, hsec: null, frq: -1, grftt: 0, hbillHead: null,
      iinst: -1, instt: -1, grfstem: 0, cpmtsRemaining: -1, cFrqInst: null, htrnSrc: null, lHtxsrc: -1,
      mFiStmtId: null, hstmtRel: null, oltt: -1, olst: -1, act: -1, ps: 0, grfEntryMethods: 1,
      amtVat: 0n, amtVATUser: 0n, fDefPmt: false, fPrint: false, fDebtPlan: false, fRefund: false,
      fReimburse: false, fCCPmt: false, fDefBillAmt: false, fDefBillDate: false, szId: null, mMemo: null,
      dtSerial: D.nowJet(), fUpdated: true, sguid: newGuid(),
    });
    if (a) for (const [id, iso] of this.currencies) if (iso === a.currency) { m.lHcrncUser = id; break; }
    return m;
  }

  static _applyInput(m, inp) {
    const amt = BigInt(inp.amount);
    Object.assign(m, {
      hacct: inp.accountId, dt: inp.date, szId: storedNumber(inp.number), lHpay: inp.payeeId ?? null,
      hcat: inp.categoryId ?? null, mMemo: blankToNull(inp.memo), amt, amtUser: amt, cs: inp.cleared || 0,
      tef: amt >= 0n ? 1 : 0,
    });
  }

  addTransaction(inp) {
    this._checkWritable();
    const m = this._baseNewTxn(this._templateTxnRow(inp.accountId), inp.accountId);
    MnyDb._applyInput(m, inp);
    this.jet.table('TRN').insertRow(m);
    this._touchPayee(inp.payeeId, inp.date);
    this.load();
    return m.htrn;
  }

  updateTransaction(htrn, inp) {
    this._checkWritable();
    const loc = this.trnLoc.get(htrn);
    if (!loc) throw new Error('Opération introuvable : ' + htrn);
    const t = this.jet.table('TRN');
    const m = { ...t.readRow(loc.page, loc.row).values };
    MnyDb._applyInput(m, inp);
    m.dtSerial = D.nowJet(); m.fUpdated = true;
    t.updateRow(loc.page, loc.row, m);
    this._touchPayee(inp.payeeId, inp.date);
    this.load();
  }

  deleteTransaction(htrn) {
    this._checkWritable();
    const loc = this.trnLoc.get(htrn);
    if (!loc) return;
    this.jet.table('TRN').deleteRow(loc.page, loc.row);
    this.load();
  }

  setCleared(htrn, cs) {
    this._checkWritable();
    const loc = this.trnLoc.get(htrn);
    if (!loc) return;
    const t = this.jet.table('TRN');
    const m = { ...t.readRow(loc.page, loc.row).values, cs, dtSerial: D.nowJet() };
    t.updateRow(loc.page, loc.row, m);
    this.load();
  }

  _touchPayee(hpay, d) {
    if (hpay == null) return;
    const loc = this.payLoc.get(hpay);
    if (!loc) return;
    const t = this.jet.table('PAY');
    const v = t.readRow(loc.page, loc.row).values;
    const last = D.fromJet(v.dtLast);
    if (last == null || d > last) t.updateRow(loc.page, loc.row, { ...v, dtLast: d });
  }

  addPayee(name) {
    this._checkWritable();
    const n = String(name).trim();
    for (const p of this.payeeMap.values()) if (p.name && p.name.toLowerCase() === n.toLowerCase()) return p.id;
    const t = this.jet.table('PAY');
    let tpl = null;
    for (const r of t.rows()) {
      if (r.values.fHidden || r.values.hpayParent != null) continue;
      if (!tpl || r.values.hpay > tpl.hpay) tpl = r.values;
    }
    if (!tpl) throw new Error('Aucun tiers modèle trouvé dans le fichier');
    const id = ++this.maxHpay;
    const now = D.nowJet();
    t.insertRow({
      ...tpl, hpay: id, szFull: n, szAls: null, hpayParent: null, haddr: null, haddrBill: null, haddrShip: null,
      rgbMemos: null, fHidden: false, dtLast: D.today(), dtLastModified: now, dtSerial: now, fUpdated: true, sguid: newGuid(),
    });
    const x = this.jet.table('XPAY');
    if (x) x.insertRow({ hpay: id, amtBal: 0n });
    this.load();
    return id;
  }

  recordOccurrence(s, date, amount) {
    this._checkWritable();
    const tpl = this.trnRows.get(s.templateTxnId);
    if (!tpl) throw new Error("Modèle d'échéance introuvable");
    const m = this._baseNewTxn(tpl, s.accountId);
    const amt = BigInt(amount);
    Object.assign(m, {
      szId: tpl.szId, mMemo: tpl.mMemo, lHpay: tpl.lHpay, hcat: tpl.hcat, amt, amtUser: amt, tef: amt >= 0n ? 1 : 0,
      dt: date, cs: 0, hbillHead: s.headBillId, iinst: s.nextIndex, instt: 3,
    });
    this.jet.table('TRN').insertRow(m);
    this._advanceSchedule(s.headBillId, s.nextIndex, false);
    this._touchPayee(tpl.lHpay, date);
    this.load();
    return m.htrn;
  }

  skipOccurrence(s) {
    this._checkWritable();
    this._advanceSchedule(s.headBillId, s.nextIndex, true);
    this.load();
  }

  _advanceSchedule(headId, index, skipped) {
    this._bills();
    const loc = this.billLoc.get(headId);
    if (!loc) throw new Error('Échéance introuvable');
    const t = this.jet.table('BILL');
    const v = { ...t.readRow(loc.page, loc.row).values, iinstNextUnpaid: index + 1, dtSerial: D.nowJet() };
    if (skipped) v.iinstLastSkipped = index;
    t.updateRow(loc.page, loc.row, v);
  }
}
