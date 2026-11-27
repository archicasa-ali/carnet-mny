// Calcul des « États » (traduction de Reports.java).
import { D, Fmt, absB } from './fmt.js';

export class Filter {
  constructor(from, to, accountIds = []) { this.from = from; this.to = to; this.accountIds = new Set(accountIds); }
  accept(db, t) {
    if (t.date < this.from || t.date > this.to) return false;
    if (this.accountIds.size) return this.accountIds.has(t.accountId);
    const a = db.account(t.accountId);
    return !!a && db.isCash(a);
  }
}

const isTransfer = t => t.linkedAccountId != null;
const byAmountDesc = (a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0);

export function byCategory(db, f, expenses, topLevel) {
  const sums = new Map();
  let none = 0n;
  for (const t of db.transactions()) {
    if (!f.accept(db, t) || isTransfer(t)) continue;
    const c = db.category(t.categoryId);
    const isExpense = c ? !c.income : t.amount < 0n;
    if (isExpense !== expenses) continue;
    if (!c) { none += t.amount; continue; }
    const key = topLevel ? c.topId : c.id;
    sums.set(key, (sums.get(key) || 0n) + t.amount);
  }
  const out = [];
  for (const [k, v] of sums) { const c = db.category(k); out.push({ label: c ? c.fullName : '?', amount: absB(v), key: k }); }
  if (none !== 0n) out.push({ label: '(Sans catégorie)', amount: absB(none), key: null });
  return out.sort(byAmountDesc);
}

export function byPayee(db, f, expenses) {
  const sums = new Map();
  for (const t of db.transactions()) {
    if (!f.accept(db, t) || isTransfer(t)) continue;
    if ((t.amount < 0n) !== expenses) continue;
    const k = t.payeeId == null ? -1 : t.payeeId;
    sums.set(k, (sums.get(k) || 0n) + t.amount);
  }
  const out = [];
  for (const [k, v] of sums) { const p = db.payee(k); out.push({ label: p ? p.name : '(Sans tiers)', amount: absB(v), key: k < 0 ? null : k }); }
  return out.sort(byAmountDesc);
}

export function monthly(db, f) {
  const m = new Map();
  for (let y = D.ym(f.from); y <= D.ym(f.to); y++) m.set(y, { month: y, income: 0n, expense: 0n });
  for (const t of db.transactions()) {
    if (!f.accept(db, t) || isTransfer(t)) continue;
    const v = m.get(D.ym(t.date));
    if (!v) continue;
    if (t.amount >= 0n) v.income += t.amount; else v.expense += t.amount;
  }
  return [...m.values()];
}

export function balanceHistory(db, accountId, from, to) {
  const a = db.account(accountId);
  let bal = a ? a.openingBalance : 0n;
  const l = db.transactions();
  let i = 0;
  const out = [];
  for (let y = D.ym(from); y <= D.ym(to); y++) {
    const end = D.ymEnd(y);
    while (i < l.length && l[i].date <= end) {
      const t = l[i++];
      if (t.accountId === accountId && !t.splitChild) bal += t.amount;
    }
    out.push({ label: Fmt.monthShort(y), amount: bal, key: null });
  }
  return out;
}

export function transactions(db, f, categoryTopId, categoryId, payeeId) {
  const out = [];
  for (const t of db.transactions()) {
    if (!f.accept(db, t)) continue;
    if (categoryId != null && categoryId !== t.categoryId) continue;
    if (categoryTopId != null) { const c = db.category(t.categoryId); if (!c || c.topId !== categoryTopId) continue; }
    if (payeeId != null && payeeId !== t.payeeId) continue;
    out.push(t);
  }
  return out;
}

export function upcoming(db, today, to) {
  const out = [];
  for (const s of db.schedules(today)) out.push(...db.occurrences(s, D.fromYMD(1900, 1, 1), to));
  return out.sort((a, b) => a.date - b.date);
}

export const sum = l => l.reduce((s, x) => s + x.amount, 0n);
