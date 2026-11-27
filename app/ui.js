// Interface de Carnet MNY pour iPhone (Safari, appli web).
import { MnyDb, BadPasswordError, accountTypeLabel, clearedLabel, frequencyLabel } from './money.js';
import { D, Fmt, absB } from './fmt.js';
import * as R from './reports.js';
import { Store } from './store.js';

// ------------------------------------------------------------------ utilitaires
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);
const amt = (v, cur) => Fmt.amount(v, cur);
const cls = v => (v < 0n ? 'neg' : '');
const plural = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;
const norm = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const fmtSize = n => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.round(n / 1024) + ' Ko');
const fmtStamp = ms => { const d = new Date(ms); return `${Fmt.date(D.fromYMD(d.getFullYear(), d.getMonth() + 1, d.getDate()))} à ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const CHART = ['#e5622a', '#3f8fd8', '#f2b01e', '#34a24a', '#8e5cc2', '#d9473c', '#2bb3b1', '#b07a3c', '#6b8e23', '#999999'];

const ICON = {
  bank: '<svg viewBox="0 0 26 26"><path d="M13 1.6 24.4 7.3H1.6z" fill="#9aa8c0"/><rect x="2.6" y="7.8" width="20.8" height="2.1" fill="#7d8da8"/><g fill="#b8c3d6"><rect x="4.2" y="10.4" width="2.6" height="9.9"/><rect x="9.1" y="10.4" width="2.6" height="9.9"/><rect x="14.1" y="10.4" width="2.6" height="9.9"/><rect x="19" y="10.4" width="2.6" height="9.9"/></g><rect x="1.6" y="20.8" width="22.8" height="2.6" fill="#7d8da8"/></svg>',
  calendar: '<svg viewBox="0 0 26 26"><rect x="3.6" y="3.1" width="18.7" height="20.8" fill="#fff" stroke="#8899b5"/><rect x="3.6" y="3.1" width="18.7" height="5.2" fill="#d9473c"/><g fill="#9db9e3"><rect x="5.2" y="10.9" width="2.6" height="2.3"/><rect x="9.4" y="10.9" width="2.6" height="2.3"/><rect x="13.5" y="10.9" width="2.6" height="2.3"/><rect x="17.7" y="10.9" width="2.6" height="2.3"/><rect x="5.2" y="14.8" width="2.6" height="2.3"/><rect x="9.4" y="14.8" width="2.6" height="2.3"/><rect x="13.5" y="14.8" width="2.6" height="2.3"/><rect x="17.7" y="14.8" width="2.6" height="2.3"/><rect x="5.2" y="18.7" width="2.6" height="2.3"/><rect x="9.4" y="18.7" width="2.6" height="2.3"/></g></svg>',
  bars: '<svg viewBox="0 0 26 26"><rect x="2" y="2" width="22" height="22" fill="#fff"/><rect x="5.2" y="13" width="4.2" height="9.4" fill="#e0402e"/><rect x="10.9" y="7.8" width="4.2" height="14.6" fill="#f2a51e"/><rect x="16.6" y="4.2" width="4.2" height="18.2" fill="#34a24a"/></svg>',
  pie: '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="10.4" fill="#f7c948"/><path d="M13 13V2.6A10.4 10.4 0 0 1 23 15.8z" fill="#e5622a"/><path d="M13 13l10-2.8A10.4 10.4 0 0 1 16.6 22.8z" fill="#3f8fd8"/></svg>',
  categories: '<svg viewBox="0 0 26 26"><rect x="3.1" y="3.6" width="18.2" height="3.6" fill="#e0402e"/><rect x="4.2" y="8.3" width="18.2" height="3.6" fill="#3f8fd8"/><rect x="5.2" y="13" width="18.2" height="3.6" fill="#f2a51e"/><rect x="6.2" y="17.7" width="18.2" height="3.6" fill="#34a24a"/></svg>',
  person: '<svg viewBox="0 0 26 26"><circle cx="13" cy="7.8" r="4.4" fill="#e9b48a"/><path d="M4.7 22.4a8.3 9 0 0 1 16.6 0z" fill="#d24a3a"/><rect x="2.6" y="22.4" width="20.8" height="2.1" fill="#3a9a4a"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15.5 4 7.5 12l8 8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  file: '<svg viewBox="0 0 26 26"><path d="M6 2h10l5 5v17H6z" fill="#fff" stroke="#8899b5"/><path d="M16 2v5h5" fill="#dde8f8" stroke="#8899b5"/><rect x="8.5" y="12" width="10" height="1.6" fill="#9db9e3"/><rect x="8.5" y="15.5" width="10" height="1.6" fill="#9db9e3"/><rect x="8.5" y="19" width="7" height="1.6" fill="#9db9e3"/></svg>',
};

const REPORTS = {
  DEP_CATEGORIE: 'Dépenses par catégorie', DEP_TIERS: 'Dépenses par tiers', REV_CATEGORIE: 'Revenus par catégorie',
  REV_DEP_MENSUELS: 'Revenus et dépenses mensuels', OPS_CATEGORIE: 'Opérations par catégorie', OPS_TIERS: 'Opérations par tiers',
  OPS_COMPTES: 'Opérations sur les comptes', REV_DEP: 'Revenus et dépenses', SOLDE_COMPTES: 'Solde des comptes',
  HISTO_SOLDE: 'Historique du solde des comptes', A_VENIR: 'Débits/crédits à venir', MENSUEL: 'État mensuel',
};
const VIEWS = ['Toutes les opérations', '60 derniers jours', 'Année en cours', 'Opérations non rapprochées'];
const TABS = [['home', 'Accueil'], ['accounts', 'Comptes'], ['schedules', 'Échéances'], ['reports', 'États']];

// ------------------------------------------------------------------ état
const S = {
  db: null, file: null, password: '', readOnly: false, backupDone: false, busy: false,
  tab: 'home', accountId: null, showAccountList: true, report: null, extra: null, scheduleView: 0,
  regView: 0, regSel: null, schedSel: null, histoAcc: 0, menu: false, modal: null, toastTimer: 0,
  scrollKey: '', scrollToEnd: false,
};
const today = () => D.today();

// ------------------------------------------------------------------ rendu principal
function render() {
  const app = $('#app');
  const content = app.querySelector('.content');
  const key = screenKey();
  const keep = content && key === S.scrollKey ? content.scrollTop : null;
  app.innerHTML = S.db ? renderMain() : renderOpen();
  const c = app.querySelector('.content');
  if (c) {
    if (S.scrollToEnd) { c.scrollTop = c.scrollHeight; S.scrollToEnd = false; }
    else if (keep !== null) c.scrollTop = keep;
  }
  S.scrollKey = key;
  renderModal();
}
function screenKey() {
  return [S.tab, S.extra, S.accountId, S.showAccountList, S.scheduleView, S.regView, S.report && JSON.stringify(S.report)].join('|');
}

function renderOpen() {
  const f = S.file;
  return `<div class="open">
    <div class="logo">${ICON.bars}</div>
    <h1>Carnet MNY</h1>
    <p class="tag">Vos comptes Microsoft Money (.mny) sur iPhone</p>
    <div class="card">
      ${S.busy ? '<p style="text-align:center">Ouverture du fichier…</p>' : `
      ${f ? `<button class="xp primary" data-act="openStored">Ouvrir ${esc(f.name)}</button>
        <div class="file-info">Copie sur cet iPhone · ${fmtSize(f.bytes.length)} · ${f.savedAt ? 'modifiée le ' + fmtStamp(f.savedAt) : 'importée le ' + fmtStamp(f.importedAt)}${f.dirty ? '<br><b class="late">Modifications pas encore envoyées vers le PC</b>' : ''}</div>` : ''}
      <button class="xp" data-act="importFile">Importer un fichier .mny…</button>
      <ol class="steps">
        <li>Sur le PC, fermez Money et placez le fichier .mny dans iCloud Drive ou OneDrive.</li>
        <li>Ici, « Importer » : l'appli en garde une copie sur l'iPhone et l'ouvre avec le mot de passe Money.</li>
        <li>Après vos modifications, « Envoyer » (en haut) puis « Enregistrer dans Fichiers » au même endroit, en remplaçant l'ancien fichier.</li>
      </ol>`}
    </div>
  </div>`;
}

function renderMain() {
  const db = S.db;
  const fav = db.accounts().find(a => a.favorite && db.isCash(a)) || db.accounts().find(a => db.isCash(a));
  const canBack = !!(S.extra || S.report || S.tab !== 'home' || (S.tab === 'accounts' && !S.showAccountList));
  const tools = [
    fav && ['openAccount', fav.id, fav.name, ICON.bank],
    ['goSchedules', '', 'Échéancier', ICON.calendar],
    ['goTab', 'reports', 'États', ICON.bars],
    ['openReport', 'A_VENIR', 'Trésorerie', ICON.pie],
    ['openExtra', 'categories', 'Catégories', ICON.categories],
    ['openExtra', 'payees', 'Tiers', ICON.person],
    ['openExtra', 'file', 'Fichier', ICON.file],
  ].filter(Boolean);
  const title = `${esc(S.file.name.replace(/\.mny$/i, ''))} - Carnet MNY${S.readOnly ? ' (lecture seule)' : ''}`;
  return `<header class="head">
      <div class="head-row">
        <div class="head-title">${title}</div>
        ${S.file.dirty ? `<button class="export-btn" data-act="exportFile">${ICON.share}Envoyer</button>` : ''}
        <button class="icon-btn" data-act="toggleMenu" aria-label="Menu">${ICON.dots}</button>
      </div>
      <div class="tool-row">
        <button class="back-btn" data-act="back" ${canBack ? '' : 'disabled'} aria-label="Retour">${ICON.back}</button>
        <div class="location">${esc(locationLabel())}</div>
        ${tools.map(([a, arg, label, icon]) => `<button class="tool" data-act="${a}" data-arg="${esc(arg)}">${icon}<span>${esc(label)}</span></button>`).join('')}
      </div>
    </header>
    <nav class="tabs">${TABS.map(([k, l]) => `<button class="tab ${S.tab === k && !S.extra ? 'sel' : ''}" data-act="goTab" data-arg="${k}">${l}</button>`).join('')}</nav>
    ${S.busy ? '<div class="progress"></div>' : ''}
    ${renderScreen()}
    ${S.menu ? renderMenu() : ''}`;
}

function locationLabel() {
  if (S.extra === 'categories') return 'Catégories';
  if (S.extra === 'payees') return 'Tiers';
  if (S.extra === 'backups') return 'Sauvegardes';
  if (S.extra === 'file') return 'Fichier';
  if (S.report) return S.report.label || REPORTS[S.report.kind];
  if (S.tab === 'accounts') return S.showAccountList ? 'Liste des comptes' : 'Livre de comptes';
  if (S.tab === 'schedules') return 'Synthèse des échéances';
  if (S.tab === 'reports') return "Page d'accueil des états";
  return 'Accueil';
}

function renderMenu() {
  const items = [
    ['exportFile', 'Envoyer vers Fichiers (pour le PC)…'],
    ['importFile', 'Importer un autre fichier .mny…'],
    ['reload', 'Recharger le fichier'],
    ['openExtra:backups', 'Sauvegardes'],
    ['openExtra:file', 'Fichier et aide'],
    ['closeFile', 'Fermer le fichier'],
  ];
  return `<div class="menu-scrim" data-act="toggleMenu"></div><div class="menu">${items.map(([a, l]) => {
    const [act, arg] = a.split(':');
    return `<button data-act="${act}" data-arg="${arg || ''}">${l}</button>`;
  }).join('')}</div>`;
}

// panneau des tâches (affiché à gauche sur iPad / écran large)
function withPane(sections, inner, extraClass = '') {
  const pane = `<aside class="pane"><div class="date">${Fmt.longDate(today())}</div>${sections.map(s => `<h4>${esc(s.title)}</h4>${s.links.map(l => `<a class="link" data-act="${l.act}" data-arg="${esc(l.arg ?? '')}">${esc(l.label)}</a>`).join('')}`).join('')}</aside>`;
  return `<div class="main">${pane}<div class="content ${extraClass}">${inner}</div></div>`;
}
const homeTasks = () => [
  { title: 'Tâches courantes', links: [{ label: 'Liste des comptes', act: 'accountList' }, { label: 'Synthèse des échéances', act: 'goSchedules' }, { label: "Page d'accueil des états", act: 'goTab', arg: 'reports' }] },
  { title: 'Autres tâches', links: [{ label: 'Catégories', act: 'openExtra', arg: 'categories' }, { label: 'Tiers', act: 'openExtra', arg: 'payees' }, { label: 'Sauvegardes', act: 'openExtra', arg: 'backups' }, { label: 'Envoyer vers Fichiers', act: 'exportFile' }] },
];
const subnav = (items, sel, act) => `<div class="subnav">${items.map((s, i) => `<button class="${i === sel ? 'sel' : ''}" data-act="${act}" data-arg="${i}">${esc(s)}</button>`).join('')}</div>`;

function renderScreen() {
  if (S.extra === 'categories') return withPane(homeTasks(), screenCategories());
  if (S.extra === 'payees') return withPane(homeTasks(), screenPayees());
  if (S.extra === 'backups') return withPane(homeTasks(), screenBackups());
  if (S.extra === 'file') return withPane(homeTasks(), screenFile());
  if (S.tab === 'accounts') return screenAccounts();
  if (S.tab === 'schedules') return screenSchedules();
  if (S.tab === 'reports') return screenReports();
  return withPane(homeTasks(), screenHome());
}

// ------------------------------------------------------------------ Accueil
function screenHome() {
  const db = S.db;
  const accounts = db.accounts().filter(a => db.isCash(a) && !a.closed);
  const schedules = safe(() => db.schedules(today()), []);
  const from = D.monthStart(D.plusMonths(today(), -12));
  const top = R.byCategory(db, new R.Filter(from, today()), true, true).slice(0, 6);
  const max = top.reduce((m, l) => (l.amount > m ? l.amount : m), 1n);
  const byCur = {};
  for (const a of accounts) byCur[a.currency] = (byCur[a.currency] || 0n) + a.balance;
  const dirty = S.file.dirty ? `<div class="notice">Vous avez modifié ce fichier sur l'iPhone. Pensez à l'envoyer vers Fichiers pour le retrouver sur le PC.<br><button class="xp" data-act="exportFile">Envoyer vers Fichiers…</button></div>` : '';
  return `<h1 class="page">Accueil</h1>${dirty}<div class="cols2">
    <div class="stackv">
      <section class="panel"><h3>Comptes</h3><div class="body">
        ${accounts.map(a => `<div class="kv"><a class="link" data-act="openAccount" data-arg="${a.id}">${esc(a.name)}</a><span class="r ${cls(a.balance)}">${amt(a.balance, a.currency)}</span></div>`).join('')}
        ${Object.entries(byCur).map(([c, t]) => `<div class="kv total"><span>Total</span><span class="r ${cls(t)}">${amt(t, c)}</span></div>`).join('')}
      </div></section>
      <section class="panel"><h3>Échéances</h3><div class="body">
        ${schedules.length ? '' : '<p class="muted">Aucune opération planifiée active.</p>'}
        ${schedules.map(s => `<div class="kv" data-act="goSchedules"><span>${esc(s.payeeName)}<br><small class="${s.lateCount ? 'late' : 'muted'}">${s.lateCount ? `En retard depuis le ${Fmt.date(s.nextDate)} (${plural(s.lateCount, 'occurrence')})` : `Prochaine : ${Fmt.date(s.nextDate)}`}</small></span><span class="r ${cls(s.amount)}">${amt(s.amount)}</span></div>`).join('')}
        <a class="link" data-act="goSchedules">Afficher la synthèse des échéances</a>
      </div></section>
    </div>
    <section class="panel"><h3>Principales dépenses (12 derniers mois)</h3><div class="body">
      ${top.length ? '' : '<p class="muted">Aucune dépense sur la période.</p>'}
      ${top.map(l => `<div class="hbar" style="padding:3px 0"><span class="t">${esc(l.label)}</span><span class="b" style="width:${Math.max(2, Number(l.amount * 1000n / max) / 10)}%"></span><span class="num">${amt(l.amount)}</span></div>`).join('')}
      <a class="link" data-act="openReportRange" data-arg="DEP_CATEGORIE|${from}|${today()}">Dépenses par catégorie</a>
    </div></section>
    <section class="panel"><h3>Tâches</h3><div class="body">${homeTasks().flatMap(s => s.links).map(l => `<div class="bullet"><a class="link" data-act="${l.act}" data-arg="${esc(l.arg ?? '')}">${esc(l.label)}</a></div>`).join('')}</div></section>
  </div>`;
}

// ------------------------------------------------------------------ Comptes
function screenAccounts() {
  const db = S.db;
  const cur = S.accountId != null ? db.account(S.accountId) : null;
  const items = ['Liste des comptes', ...(cur ? [cur.name] : [])];
  const listMode = S.showAccountList || !cur;
  return subnav(items, listMode ? 0 : 1, 'accountsNav') + (listMode ? withPane(homeTasks(), screenAccountList()) : screenRegister(cur));
}

function screenAccountList() {
  const db = S.db;
  const groups = {};
  for (const a of db.accounts()) (groups[accountTypeLabel(a.type)] ||= []).push(a);
  return `<h1 class="page">Liste des comptes</h1>${Object.entries(groups).map(([type, list]) => `
    <div class="section-title">${esc(type)}</div>
    <div class="grid"><div class="gh" style="grid-template-columns:minmax(0,1fr) 120px"><span>Compte</span><span class="num">Solde</span></div>
    ${list.map(a => `<div class="gr" style="grid-template-columns:minmax(0,1fr) 120px" ${db.isCash(a) ? `data-act="openAccount" data-arg="${a.id}"` : ''}>
      <span class="cell ${db.isCash(a) ? 'link' : 'muted'}">${esc(a.name)}${a.closed ? ' (clôturé)' : ''}<div class="sub">${plural(a.transactionCount, 'opération')}</div></span>
      <span class="num ${cls(a.balance)}">${amt(a.balance, a.currency)}</span></div>`).join('')}</div>`).join('')}`;
}

function registerLines(accountId) {
  const all = S.db.register(accountId);
  const t = today();
  switch (S.regView) {
    case 1: return all.filter(l => l.txn.date >= t - 60);
    case 2: return all.filter(l => D.year(l.txn.date) === D.year(t));
    case 3: return all.filter(l => l.txn.cleared !== 2);
    default: return all;
  }
}

function screenRegister(account) {
  const db = S.db;
  const cash = db.accounts().filter(a => db.isCash(a));
  const lines = registerLines(account.id);
  const sel = lines.find(l => l.txn.id === S.regSel)?.txn || null;
  const ro = S.readOnly;
  const tasks = [
    { title: 'Tâches courantes', links: [{ label: 'Enregistrer ou payer des échéances', act: 'goSchedules' }, { label: 'Nouvelle opération au débit', act: 'newTxn', arg: 'debit' }, { label: 'Nouvelle opération au crédit', act: 'newTxn', arg: 'credit' }] },
    { title: 'Autres tâches', links: [{ label: 'Analyser les dépenses', act: 'openReportRange', arg: `DEP_CATEGORIE|${D.plusYears(today(), -1)}|${today()}` }, { label: 'Liste des comptes', act: 'accountList' }] },
    { title: 'Informations', links: cash.filter(a => a.id !== account.id).map(a => ({ label: `Le solde de votre compte ${a.name} est ${amt(a.balance)}.`, act: 'openAccount', arg: a.id })) },
  ];
  const wide = window.innerWidth >= 760;
  const rows = lines.map(l => {
    const t = l.txn;
    const s = t.id === S.regSel ? ' sel' : '';
    if (wide) return `<div class="gr${s}" data-act="selTxn" data-arg="${t.id}"><span class="cell">${esc(t.number || '')}</span><span>${Fmt.date(t.date)}</span><span class="cell">${esc(t.payeeName)}<div class="sub">${esc(t.categoryName)}${t.memo ? ' — ' + esc(t.memo) : ''}</div></span><span>${clearedLabel(t.cleared)}</span><span class="num">${t.isDebit ? amt(-t.amount) : ''}</span><span class="num">${t.isDebit ? '' : amt(t.amount)}</span><span class="num ${cls(l.balance)}">${amt(l.balance)}</span></div>`;
    return `<div class="gr${s}" data-act="selTxn" data-arg="${t.id}"><span>${Fmt.date(t.date).slice(0, 6) + Fmt.date(t.date).slice(8)}${t.number ? `<div class="sub">${esc(t.number)}</div>` : ''}</span><span class="cell">${esc(t.payeeName) || '&nbsp;'}<div class="sub">${esc(t.categoryName || t.memo || '')}</div></span><span>${clearedLabel(t.cleared)}</span><span class="num ${t.isDebit ? '' : 'pos'}">${t.isDebit ? '-' : '+'}${amt(absB(t.amount))}</span><span class="num ${cls(l.balance)}">${amt(l.balance)}</span></div>`;
  }).join('');
  const head = wide ? '<span>N°</span><span>Date</span><span>Tiers</span><span>P</span><span class="num">Débit</span><span class="num">Crédit</span><span class="num">Solde</span>'
    : '<span>Date</span><span>Tiers</span><span>P</span><span class="num">Montant</span><span class="num">Solde</span>';
  const inner = `<h1 class="page">Livre de comptes</h1>
    <div class="reg-tools">
      <select data-change="pickAccount" aria-label="Compte">${cash.map(a => `<option value="${a.id}" ${a.id === account.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      <select data-change="regView" aria-label="Affichage">${VIEWS.map((v, i) => `<option value="${i}" ${i === S.regView ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <p class="hint">${VIEWS[S.regView]}, tri par date — ${plural(lines.length, 'opération')}. Touchez une ligne pour la sélectionner, touchez-la à nouveau pour la modifier.</p>
    <div class="grid reg-grid"><div class="gh">${head}</div>${rows || '<div class="empty">Aucune opération.</div>'}</div>
    ${sel && !wide ? '' : ''}
    <div class="footer-bar" style="margin-top:8px"><span class="muted">${esc(accountTypeLabel(account.type))}</span><b class="${cls(account.balance)}">Solde final : ${amt(account.balance, account.currency)}</b></div>`;
  const pointLabel = sel ? ({ 1: 'Rapprocher', 2: 'Dépointer' }[sel.cleared] || 'Pointer') : 'Pointer';
  const actions = `<div class="actions">
      <button class="xp primary" data-act="newTxn" data-arg="debit" ${ro ? 'disabled' : ''}>Nouveau</button>
      <button class="xp" data-act="editTxn" ${sel && !ro ? '' : 'disabled'}>Modifier</button>
      <button class="xp" data-act="cycleCleared" ${sel && !ro ? '' : 'disabled'}>${pointLabel}</button>
      <button class="xp danger" data-act="askDelete" ${sel && !ro ? '' : 'disabled'}>Supprimer</button>
    </div>`;
  return withPane(tasks, inner, 'with-bar') + actions;
}

// ------------------------------------------------------------------ formulaire Débit / Crédit
function openTxnForm(mode) {
  const db = S.db;
  const editing = mode === 'edit' ? db.transactions().find(t => t.id === S.regSel) : null;
  S.modal = {
    kind: 'txn', editing, credit: editing ? !editing.isDebit : mode === 'credit',
    payeeId: editing?.payeeId ?? null, newPayee: null, categoryId: editing?.categoryId ?? null,
    memo: editing?.memo || '', number: editing?.number || '', date: editing?.date ?? today(),
    amount: editing ? Fmt.amount(absB(editing.amount)) : '', problem: null,
  };
  renderModal();
}

function txnFormHtml(m) {
  const db = S.db;
  const payeeLabel = m.newPayee ? `${m.newPayee} (nouveau)` : db.payee(m.payeeId)?.name || '';
  const catLabel = db.category(m.categoryId)?.fullName || '';
  const e = m.editing;
  return sheet(e ? "Modifier l'opération" : (m.credit ? 'Nouveau crédit' : 'Nouveau débit'), `
    <div class="formtabs">
      <button class="${!m.credit ? 'sel' : ''}" data-act="formTab" data-arg="0" ${e && m.credit ? 'disabled' : ''}>Débit</button>
      <button class="${m.credit ? 'sel' : ''}" data-act="formTab" data-arg="1" ${e && !m.credit ? 'disabled' : ''}>Crédit</button>
      <button disabled>Virement</button>
    </div>
    <div class="field"><label class="f">${m.credit ? 'Reçu de' : 'Payé à'}</label><button class="fieldbox" data-act="pickPayee">${payeeLabel ? esc(payeeLabel) : '<span class="ph">Choisir ou créer un tiers</span>'}<span>›</span></button></div>
    <div class="field"><label class="f">Catégorie</label><button class="fieldbox" data-act="pickCategory">${catLabel ? esc(catLabel) : '<span class="ph">Choisir une catégorie</span>'}<span>›</span></button></div>
    <div class="two">
      <div class="field"><label class="f" for="f-date">Date</label><input type="date" id="f-date" value="${Fmt.isoDate(m.date)}" data-bind="date"></div>
      <div class="field"><label class="f" for="f-amount">Montant</label><input id="f-amount" inputmode="decimal" autocomplete="off" value="${esc(m.amount)}" data-bind="amount" placeholder="0,00"></div>
    </div>
    <div class="two">
      <div class="field"><label class="f" for="f-num">Num.</label><input id="f-num" value="${esc(m.number)}" data-bind="number" autocomplete="off"></div>
      <div class="field"><label class="f" for="f-memo">Notes</label><input id="f-memo" value="${esc(m.memo)}" data-bind="memo" autocomplete="off"></div>
    </div>
    ${m.problem ? `<div class="error">${esc(m.problem)}</div>` : ''}`,
  `<button class="xp" data-act="closeModal">Annuler</button><button class="xp primary" data-act="saveTxn" ${S.readOnly ? 'disabled' : ''}>Enregistrer</button>`);
}

function saveTxn() {
  const m = S.modal;
  const value = Fmt.parseAmount(m.amount);
  if (value === null || value === 0n) { m.problem = 'Indiquez un montant.'; renderModal(); return; }
  if (m.date == null) { m.problem = 'Indiquez une date.'; renderModal(); return; }
  const signed = m.credit ? absB(value) : -absB(value);
  const acc = S.accountId;
  const editId = m.editing?.id;
  const cleared = m.editing?.cleared || 0;
  S.modal = null;
  write(editId ? 'Opération modifiée' : 'Opération enregistrée', db => {
    const hp = m.newPayee ? db.addPayee(m.newPayee) : m.payeeId;
    const input = { accountId: acc, date: m.date, number: m.number, payeeId: hp, categoryId: m.categoryId, memo: m.memo, amount: signed, cleared };
    if (editId) db.updateTransaction(editId, input); else S.regSel = db.addTransaction(input);
    S.scrollToEnd = !editId;
  });
}

// liste avec recherche (tiers, catégories)
function openPicker(kind) {
  S.modal.picker = { kind, q: '' };
  renderModal();
  setTimeout(() => $('#pick-q')?.focus(), 50);
}
function pickerItems(kind, q) {
  const db = S.db;
  const credit = S.modal.credit;
  let items = kind === 'payee'
    ? db.payees().map(p => ({ id: p.id, label: p.name }))
    : db.categories().sort((a, b) => (a.income === credit ? 0 : 1) - (b.income === credit ? 0 : 1)).map(c => ({ id: c.id, label: (c.income ? '↑ ' : '') + c.fullName }));
  if (q) items = items.filter(i => norm(i.label).includes(norm(q)));
  return items.slice(0, 300);
}
function pickerHtml() {
  const p = S.modal.picker;
  const items = pickerItems(p.kind, p.q);
  const create = p.kind === 'payee' && p.q.trim() && !S.db.payees().some(x => x.name.toLowerCase() === p.q.trim().toLowerCase());
  return sheet(p.kind === 'payee' ? (S.modal.credit ? 'Reçu de' : 'Payé à') : 'Catégorie', `
    <input type="search" id="pick-q" value="${esc(p.q)}" data-input="pickerQuery" placeholder="Rechercher" autocomplete="off">
    <div class="pick-list" id="pick-list">${pickerListHtml(items, create, p.q)}</div>`,
  `<button class="xp" data-act="pickerNone">Aucun</button><button class="xp" data-act="pickerBack">Retour</button>`);
}
function pickerListHtml(items, create, q) {
  return (create ? `<button class="create" data-act="pickerCreate">Créer le tiers « ${esc(q.trim())} »</button>` : '') +
    items.map(i => `<button data-act="pickerPick" data-arg="${i.id}">${esc(i.label)}</button>`).join('') +
    (items.length ? '' : '<div class="empty" style="padding:10px">Aucun résultat.</div>');
}

// ------------------------------------------------------------------ Échéances
function screenSchedules() {
  const tasks = [
    { title: 'Tâches courantes', links: [{ label: 'Afficher le calendrier', act: 'schedView', arg: 1 }, { label: "Afficher l'historique", act: 'schedView', arg: 2 }] },
    { title: 'Autres tâches', links: [{ label: 'Débits/crédits à venir', act: 'openReport', arg: 'A_VENIR' }, { label: 'Liste des comptes', act: 'accountList' }] },
  ];
  const body = S.scheduleView === 1 ? calendarView() : S.scheduleView === 2 ? historyView() : summaryView();
  return subnav(['Débits/crédits planifiés', 'Calendrier', 'Historique'], S.scheduleView, 'schedView') + withPane(tasks, body);
}

function summaryView() {
  const db = S.db;
  const list = safe(() => db.schedules(today()), []);
  const sel = list.find(s => s.headBillId === S.schedSel) || list[0];
  const wide = window.innerWidth >= 760;
  const gcols = wide ? 'minmax(0,1fr) 110px 100px 120px 90px' : 'minmax(0,1fr) 104px 84px';
  const byAcc = new Map();
  for (const s of list) { if (!byAcc.has(s.accountId)) byAcc.set(s.accountId, []); byAcc.get(s.accountId).push(s); }
  return `<h1 class="page">Synthèse des échéances</h1>
    <p class="hint">Sélectionnez une opération planifiée puis « Intégrer au Livre de comptes » pour l'enregistrer, ou « Ignorer occurrence » pour passer à la suivante.</p>
    <div class="grid"><div class="gh" style="grid-template-columns:${gcols}"><span>Tiers</span><span class="num">Montant</span><span>${wide ? 'Prochaine échéance' : 'Échéance'}</span>${wide ? '<span>Périodicité</span><span>Méthode</span>' : ''}</div>
    ${list.length ? '' : '<div class="empty">Aucune opération planifiée active.</div>'}
    ${list.map(s => `<div class="gr ${sel && s.headBillId === sel.headBillId ? 'sel' : ''}" style="grid-template-columns:${gcols}" data-act="selSchedule" data-arg="${s.headBillId}">
      <span class="cell">${esc(s.payeeName)}${wide ? '' : `<div class="sub">${esc(frequencyLabel(s.frequency, s.every))} · ${s.amount >= 0n ? 'Dépôt' : 'Retrait'} · ${esc(s.accountName)}</div>`}</span>
      <span class="num ${cls(s.amount)}">${amt(s.amount, db.account(s.accountId)?.currency)}</span><span>${Fmt.date(s.nextDate)}</span>
      ${wide ? `<span>${esc(frequencyLabel(s.frequency, s.every))}</span><span>${s.amount >= 0n ? 'Dépôt' : 'Retrait'}</span>` : ''}
      ${s.lateCount ? `<span class="late" style="grid-column:1/-1;font-size:13px;white-space:normal">Cette opération a ${s.lateDays} jours de retard (${plural(s.lateCount, 'occurrence')} en retard).</span>` : ''}
    </div>`).join('')}</div>
    ${[...byAcc.entries()].filter(([id]) => db.account(id)).map(([id, l]) => {
      const a = db.account(id);
      const late = l.reduce((x, s) => x + s.amount * BigInt(s.lateCount), 0n);
      return `<div class="footer-bar" style="margin-top:6px"><span>Solde de ${esc(a.name)} :</span><span>Actuellement : <b class="${cls(a.balance)}">${amt(a.balance, a.currency)}</b></span><span>Après : <b class="${cls(a.balance + late)}">${amt(a.balance + late, a.currency)}</b></span></div>`;
    }).join('')}
    <div class="btn-row">
      <button class="xp primary" data-act="recordSchedule" ${sel && !S.readOnly ? '' : 'disabled'}>Intégrer au Livre de comptes</button>
      <button class="xp" data-act="skipSchedule" ${sel && !S.readOnly ? '' : 'disabled'}>Ignorer occurrence</button>
    </div>
    ${calendarMonths(list, 3)}`;
}

function calendarView() {
  const list = safe(() => S.db.schedules(today()), []);
  return `<h1 class="page">Calendrier des échéances</h1><p class="hint">Les jours d'échéance sont surlignés ; touchez-en un pour le détail.</p>${calendarMonths(list, 12)}`;
}

function calendarMonths(list, months) {
  const db = S.db;
  const start = D.ym(today());
  const end = D.ymEnd(start + months - 1);
  const due = new Map();
  for (const s of list) for (const o of safe(() => db.occurrences(s, D.ymStart(start), end), [])) {
    if (!due.has(o.date)) due.set(o.date, []);
    due.get(o.date).push(o);
  }
  S.calDue = due;
  let html = '<div class="months">';
  for (let i = 0; i < months; i++) {
    const ym = start + i, first = D.ymStart(ym), days = D.daysInMonth(Math.floor(ym / 12), (ym % 12) + 1);
    const offset = D.dow(first) - 1;
    html += `<div class="month"><h5>${Fmt.monthLong(ym)}</h5><div class="days">${['l', 'm', 'm', 'j', 'v', 's', 'd'].map(d => `<span class="h">${d}</span>`).join('')}`;
    for (let k = 0; k < offset; k++) html += '<span></span>';
    for (let n = 1; n <= days; n++) {
      const d = first + n - 1, c = D.dow(d);
      const isDue = due.has(d);
      html += `<span class="${isDue ? 'due' : ''} ${c >= 6 ? 'we' : ''} ${d === today() ? 'today' : ''}" ${isDue ? `data-act="calDay" data-arg="${d}"` : ''}>${n}</span>`;
    }
    html += '</div></div>';
  }
  return html + '</div>';
}

function historyView() {
  const list = S.db.transactions().filter(t => t.billHead != null).sort((a, b) => b.date - a.date);
  const g = 'grid-template-columns:86px minmax(0,1fr) 110px';
  return `<h1 class="page">Historique des échéances</h1><div class="grid"><div class="gh" style="${g}"><span>Date</span><span>Tiers</span><span class="num">Montant</span></div>
    ${list.length ? '' : '<div class="empty">Aucune échéance enregistrée.</div>'}
    ${list.map(t => `<div class="gr" style="${g}"><span>${Fmt.date(t.date)}</span><span class="cell">${esc(t.payeeName)}</span><span class="num ${cls(t.amount)}">${amt(t.amount)}</span></div>`).join('')}</div>`;
}

// ------------------------------------------------------------------ États
function defaultRange() {
  const t = today();
  const txns = S.db.transactions();
  const last = txns.length ? txns[txns.length - 1].date : null;
  if (last == null || D.year(last) === D.year(t)) return [D.fromYMD(D.year(t), 1, 1), t];
  return [D.fromYMD(D.year(last), 1, 1), D.fromYMD(D.year(last), 12, 31)];
}

function screenReports() {
  const isMonthly = S.report?.kind === 'MENSUEL';
  const nav = subnav(['Panorama des états', 'États mensuels'], isMonthly ? 1 : 0, 'reportsNav');
  if (!S.report) return nav + withPane([{ title: 'Autres tâches', links: [{ label: 'Liste des comptes', act: 'accountList' }] }], reportsHome());
  return nav + withPane([{ title: 'Autres tâches', links: [{ label: "Page d'accueil des états", act: 'reportsNav', arg: 0 }, { label: 'Liste des comptes', act: 'accountList' }] }], reportView(S.report));
}

function reportsHome() {
  const [from, to] = defaultRange();
  const link = k => `<div class="bullet"><a class="link" data-act="openReportRange" data-arg="${k}|${from}|${to}">${REPORTS[k]}</a></div>`;
  const ym = D.ym(today());
  const months = Array.from({ length: 12 }, (_, i) => ym - i);
  return `<h1 class="page">Page d'accueil des états</h1><div class="cols2"><div class="stackv">
    <section class="panel"><h3>Revenus et dépenses</h3><div class="body">${['DEP_CATEGORIE', 'DEP_TIERS', 'REV_CATEGORIE', 'REV_DEP_MENSUELS'].map(link).join('')}<div style="height:6px"></div>${['OPS_CATEGORIE', 'OPS_TIERS', 'OPS_COMPTES', 'REV_DEP'].map(link).join('')}</div></section>
    <section class="panel"><h3>Actif et passif</h3><div class="body">${link('SOLDE_COMPTES')}
      <div class="bullet"><a class="link" data-act="openReportRange" data-arg="HISTO_SOLDE|${D.monthStart(D.plusYears(today(), -3))}|${today()}">${REPORTS.HISTO_SOLDE}</a></div>
      <div class="bullet"><a class="link" data-act="openReport" data-arg="A_VENIR">${REPORTS.A_VENIR}</a></div></div></section></div>
    <section class="panel"><h3>États mensuels</h3><div class="body">${months.map((m, i) => `<div class="bullet"><a class="link" data-act="openMonthly" data-arg="${m}">État pour ${Fmt.monthLong(m)}${i === 0 ? ' (en cours)' : ''}</a></div>`).join('')}</div></section>
  </div>`;
}

function periods() {
  const t = today(), ym = D.ym(t);
  const list = [
    ['Ce mois', D.ymStart(ym), t], ['Mois dernier', D.ymStart(ym - 1), D.ymEnd(ym - 1)],
    ['Année en cours', D.fromYMD(D.year(t), 1, 1), t], ['12 derniers mois', D.plusMonths(t, -12) + 1, t],
  ];
  const txns = S.db.transactions();
  const years = [...new Set(txns.map(x => D.year(x.date)).filter(y => y >= 1990 && y <= D.year(t)))].sort((a, b) => b - a);
  for (const y of years.filter(y => y !== D.year(t)).slice(0, 6)) list.push([String(y), D.fromYMD(y, 1, 1), D.fromYMD(y, 12, 31)]);
  list.push(['Tout', txns.length ? txns[0].date : t, t]);
  return list;
}

function reportView(r) {
  const db = S.db;
  const hasPeriod = !['SOLDE_COMPTES', 'A_VENIR', 'MENSUEL'].includes(r.kind);
  let html = `<h1 class="page">${esc(r.label || REPORTS[r.kind])}</h1>`;
  if (hasPeriod) {
    const ps = periods();
    html += `<div class="chips">${ps.map(([l, f, t], i) => `<button class="chip ${f === r.from && t === r.to ? 'sel' : ''}" data-act="reportPeriod" data-arg="${f}|${t}">${l}</button>`).join('')}</div>
      <p class="hint">Du ${Fmt.date(r.from)} au ${Fmt.date(r.to)}</p>`;
  }
  const f = new R.Filter(r.from, r.to);
  const drillCat = l => `OPS_CATEGORIE|${r.from}|${r.to}|cat:${l.key ?? ''}|${l.label}`;
  switch (r.kind) {
    case 'DEP_CATEGORIE': case 'REV_CATEGORIE': {
      const lines = R.byCategory(db, f, r.kind === 'DEP_CATEGORIE', true);
      if (lines.length) html += pieChart(lines);
      html += amountTable('Catégorie', lines, { drill: drillCat });
      break;
    }
    case 'DEP_TIERS': {
      const lines = R.byPayee(db, f, true);
      html += hbars(lines.slice(0, 10));
      html += amountTable('Tiers', lines, { drill: l => `OPS_TIERS|${r.from}|${r.to}|pay:${l.key ?? ''}|${l.label}` });
      break;
    }
    case 'REV_DEP_MENSUELS': {
      const months = R.monthly(db, f);
      html += monthBars(months) + monthTable(months);
      break;
    }
    case 'OPS_CATEGORIE': {
      const txns = R.transactions(db, f, r.categoryTopId ?? null, null, null);
      html += r.categoryTopId != null ? txnTable(txns) : groupedTxns(txns, t => { const c = db.category(t.categoryId); return c ? db.category(c.topId)?.fullName || c.fullName : '(Sans catégorie)'; });
      break;
    }
    case 'OPS_TIERS': {
      const txns = R.transactions(db, f, null, null, r.payeeId ?? null);
      html += r.payeeId != null ? txnTable(txns) : groupedTxns(txns, t => t.payeeName || '(Sans tiers)');
      break;
    }
    case 'OPS_COMPTES': html += groupedTxns(R.transactions(db, f, null, null, null), t => db.account(t.accountId)?.name || '?'); break;
    case 'REV_DEP': case 'MENSUEL': {
      const inc = R.byCategory(db, f, false, true), exp = R.byCategory(db, f, true, true);
      html += `<div class="section-title">Revenus</div>${amountTable('Catégorie', inc, { percent: false, drill: drillCat })}`;
      html += `<div class="section-title">Dépenses</div>${amountTable('Catégorie', exp, { percent: false, drill: drillCat })}`;
      const net = R.sum(inc) - R.sum(exp);
      html += `<div class="footer-bar" style="margin-top:8px"><b>Total revenus moins dépenses</b><b class="${cls(net)}">${amt(net)}</b></div>`;
      break;
    }
    case 'SOLDE_COMPTES': {
      const accounts = db.accounts().filter(a => db.isCash(a));
      const total = accounts.reduce((s, a) => s + a.balance, 0n);
      const g = 'grid-template-columns:minmax(0,1fr) 140px';
      html += `<div class="grid"><div class="gh" style="${g}"><span>Compte</span><span class="num">Solde</span></div>${accounts.map(a => `<div class="gr" style="${g}" data-act="openAccount" data-arg="${a.id}"><span class="cell link">${esc(a.name)}</span><span class="num ${cls(a.balance)}">${amt(a.balance, a.currency)}</span></div>`).join('')}</div><div class="footer-bar"><b>Total</b><b class="${cls(total)}">${amt(total)}</b></div>`;
      break;
    }
    case 'HISTO_SOLDE': {
      const accounts = db.accounts().filter(a => db.isCash(a) && a.transactionCount > 0);
      if (!accounts.length) { html += '<p class="hint">Aucun compte avec des opérations.</p>'; break; }
      const idx = Math.min(S.histoAcc, accounts.length - 1);
      if (accounts.length > 1) html += `<div class="chips">${accounts.map((a, i) => `<button class="chip ${i === idx ? 'sel' : ''}" data-act="histoAcc" data-arg="${i}">${esc(a.name)}</button>`).join('')}</div>`;
      const pts = R.balanceHistory(db, accounts[idx].id, r.from, r.to);
      html += lineChart(pts) + amountTable('Fin de mois', [...pts].reverse(), { percent: false, signed: true });
      break;
    }
    case 'A_VENIR': html += upcomingTable(safe(() => R.upcoming(db, today(), r.to), [])); break;
  }
  return html;
}

function amountTable(title, lines, { percent = true, signed = false, drill = null } = {}) {
  const total = R.sum(lines);
  const g = percent ? 'grid-template-columns:minmax(0,1fr) 120px 56px' : 'grid-template-columns:minmax(0,1fr) 130px';
  return `<div class="grid" style="margin-top:6px"><div class="gh" style="${g}"><span>${esc(title)}</span><span class="num">Montant</span>${percent ? '<span class="num">%</span>' : ''}</div>
    ${lines.length ? '' : '<div class="empty">Aucune donnée sur cette période.</div>'}
    ${lines.map(l => {
      const pct = total === 0n ? '0,0' : (Number((l.amount * 1000n + total / 2n) / total) / 10).toFixed(1).replace('.', ',');
      return `<div class="gr" style="${g}" ${drill ? `data-act="drill" data-arg="${esc(drill(l))}"` : ''}><span class="cell ${drill ? 'link' : ''}">${esc(l.label)}</span><span class="num ${signed ? cls(l.amount) : ''}">${amt(l.amount)}</span>${percent ? `<span class="num">${pct} %</span>` : ''}</div>`;
    }).join('')}</div>
    ${!signed && lines.length ? `<div class="footer-bar"><b>Total</b><b>${amt(total)}</b></div>` : ''}`;
}

function txnTable(txns) {
  const g = 'grid-template-columns:78px minmax(0,1fr) 108px';
  const total = txns.reduce((s, t) => s + t.amount, 0n);
  return `<div class="grid" style="margin-top:6px"><div class="gh" style="${g}"><span>Date</span><span>Tiers / Catégorie</span><span class="num">Montant</span></div>
    ${txns.length ? '' : '<div class="empty">Aucune opération sur cette période.</div>'}
    ${txns.map(t => `<div class="gr" style="${g}" data-act="gotoTxn" data-arg="${t.id}"><span>${Fmt.date(t.date)}</span><span class="cell">${esc(t.payeeName) || '&nbsp;'}<div class="sub">${esc(t.categoryName)}${t.memo ? ' — ' + esc(t.memo) : ''}</div></span><span class="num ${cls(t.amount)}">${amt(t.amount)}</span></div>`).join('')}</div>
    <div class="footer-bar"><b>${plural(txns.length, 'opération')}</b><b class="${cls(total)}">${amt(total)}</b></div>`;
}

function groupedTxns(txns, group) {
  const groups = new Map();
  for (const t of txns) { const k = group(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  if (!groups.size) return '<p class="hint">Aucune opération sur cette période.</p>';
  return [...groups.keys()].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })).map(k => `<div class="section-title">${esc(k)}</div>${txnTable(groups.get(k))}`).join('');
}

function monthTable(months) {
  const g = 'grid-template-columns:minmax(0,1fr) 96px 96px 100px';
  const inc = months.reduce((s, m) => s + m.income, 0n), exp = months.reduce((s, m) => s + m.expense, 0n);
  return `<div class="grid" style="margin-top:6px"><div class="gh" style="${g}"><span>Mois</span><span class="num">Revenus</span><span class="num">Dépenses</span><span class="num">Différence</span></div>
    ${months.map(m => `<div class="gr" style="${g}"><span class="cell">${Fmt.monthShort(m.month)}</span><span class="num">${amt(m.income)}</span><span class="num">${amt(-m.expense)}</span><span class="num ${cls(m.income + m.expense)}">${amt(m.income + m.expense)}</span></div>`).join('')}</div>
    <div class="footer-bar"><b>Total</b><span>${amt(inc)} / ${amt(-exp)} = <b class="${cls(inc + exp)}">${amt(inc + exp)}</b></span></div>`;
}

function upcomingTable(occ) {
  const db = S.db;
  if (!occ.length) return '<p class="hint">Aucune échéance à venir.</p>';
  const g = 'grid-template-columns:80px minmax(0,1fr) 100px 108px';
  const byAcc = new Map();
  for (const o of occ) { const k = o.schedule.accountId; if (!byAcc.has(k)) byAcc.set(k, []); byAcc.get(k).push(o); }
  return [...byAcc.entries()].filter(([id]) => db.account(id)).map(([id, list]) => {
    const a = db.account(id);
    let bal = a.balance;
    return `<div class="section-title">${esc(a.name)}</div><div class="grid"><div class="gh" style="${g}"><span>Date</span><span>Tiers</span><span class="num">Montant</span><span class="num">Solde prévu</span></div>
      ${list.map(o => { bal += o.schedule.amount; const late = o.date < today(); return `<div class="gr" style="${g}"><span class="${late ? 'late' : ''}">${Fmt.date(o.date)}</span><span class="cell ${late ? 'late' : ''}">${esc(o.schedule.payeeName)}${late ? ' (en retard)' : ''}</span><span class="num ${cls(o.schedule.amount)}">${amt(o.schedule.amount)}</span><span class="num ${cls(bal)}">${amt(bal)}</span></div>`; }).join('')}</div>`;
  }).join('');
}

// --- graphiques (SVG)
function pieChart(lines) {
  const top = lines.slice(0, 9);
  const rest = lines.slice(9).reduce((s, l) => s + l.amount, 0n);
  const parts = rest > 0n ? [...top, { label: 'Autres', amount: rest }] : top;
  const total = parts.reduce((s, l) => s + l.amount, 0n);
  if (total === 0n) return '';
  let a0 = -Math.PI / 2, paths = '';
  parts.forEach((l, i) => {
    const frac = Number(l.amount * 100000n / total) / 100000;
    const a1 = a0 + frac * 2 * Math.PI;
    const c = CHART[i % CHART.length];
    if (frac >= 0.9999) paths += `<circle cx="100" cy="100" r="90" fill="${c}"/>`;
    else {
      const x0 = 100 + 90 * Math.cos(a0), y0 = 100 + 90 * Math.sin(a0), x1 = 100 + 90 * Math.cos(a1), y1 = 100 + 90 * Math.sin(a1);
      paths += `<path d="M100 100L${x0.toFixed(2)} ${y0.toFixed(2)}A90 90 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" fill="${c}" stroke="#fff" stroke-width="1"/>`;
    }
    a0 = a1;
  });
  return `<div class="chart" style="max-width:210px;margin:0 auto"><svg viewBox="0 0 200 200" role="img" aria-label="Répartition">${paths}</svg></div>
    <div class="legend">${parts.map((l, i) => `<span><i style="background:${CHART[i % CHART.length]}"></i>${esc(l.label)}</span>`).join('')}</div>`;
}
function hbars(lines) {
  const max = lines.reduce((m, l) => (l.amount > m ? l.amount : m), 1n);
  return `<div style="padding:6px 0">${lines.map(l => `<div class="hbar"><span class="t">${esc(l.label)}</span><span class="b" style="width:${Math.max(2, Number(l.amount * 1000n / max) / 10)}%"></span><span class="num">${amt(l.amount)}</span></div>`).join('')}</div>`;
}
function monthBars(months) {
  if (!months.length) return '';
  const max = months.reduce((m, x) => { const a = x.income > -x.expense ? x.income : -x.expense; return a > m ? a : m; }, 1n);
  const W = Math.max(320, months.length * 28), H = 160, bw = W / months.length;
  let s = '';
  months.forEach((m, i) => {
    const hi = Number(m.income * 1000n / max) / 1000 * (H - 24), he = Number(-m.expense * 1000n / max) / 1000 * (H - 24);
    s += `<rect x="${(i * bw + bw * 0.12).toFixed(1)}" y="${(H - 18 - hi).toFixed(1)}" width="${(bw * 0.36).toFixed(1)}" height="${hi.toFixed(1)}" fill="#34a24a"/>`;
    s += `<rect x="${(i * bw + bw * 0.5).toFixed(1)}" y="${(H - 18 - he).toFixed(1)}" width="${(bw * 0.36).toFixed(1)}" height="${he.toFixed(1)}" fill="#e5622a"/>`;
    if (months.length <= 14 || i % 3 === 0) s += `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="#555">${esc(Fmt.monthShort(m.month))}</text>`;
  });
  return `<div class="chart" style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" style="min-width:${Math.min(W, 900)}px"><line x1="0" y1="${H - 18}" x2="${W}" y2="${H - 18}" stroke="#c9d6ea"/>${s}</svg></div>
    <div class="legend"><span><i style="background:#34a24a"></i>Revenus</span><span><i style="background:#e5622a"></i>Dépenses</span></div>`;
}
function lineChart(pts) {
  if (pts.length < 2) return '';
  const vals = pts.map(p => Number(p.amount) / 10000);
  let mn = Math.min(...vals, 0), mx = Math.max(...vals, 0);
  if (mx === mn) mx = mn + 1;
  const W = 360, H = 160, pad = 18;
  const x = i => pad + i * (W - 2 * pad) / (pts.length - 1), y = v => H - pad - (v - mn) / (mx - mn) * (H - 2 * pad);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}"><line x1="${pad}" x2="${W - pad}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#c9d6ea"/><path d="${d}" fill="none" stroke="#2b5bb5" stroke-width="2.2"/>
    <text x="${pad}" y="${H - 3}" font-size="10" fill="#555">${esc(pts[0].label)}</text><text x="${W - pad}" y="${H - 3}" font-size="10" fill="#555" text-anchor="end">${esc(pts[pts.length - 1].label)}</text></svg></div>`;
}

// ------------------------------------------------------------------ Catégories, Tiers, Sauvegardes, Fichier
function allTime() { const t = S.db.transactions(); return [t.length ? t[0].date : today(), today()]; }

function screenCategories() {
  const q = S.catQ || '';
  const cats = S.db.categories().filter(c => !q || norm(c.fullName).includes(norm(q)));
  const [f, t] = allTime();
  let html = `<h1 class="page">Catégories</h1><div class="pad"><input type="search" placeholder="Rechercher" value="${esc(q)}" data-input="catQuery" id="cat-q"></div>`;
  for (const income of [false, true]) {
    const part = cats.filter(c => c.income === income);
    if (!part.length) continue;
    html += `<div class="section-title">${income ? 'Revenus' : 'Dépenses'}</div><div class="grid">${part.map(c => `<div class="gr" style="grid-template-columns:1fr;min-height:40px" data-act="drill" data-arg="${esc(`OPS_CATEGORIE|${f}|${t}|cat:${c.topId}|${S.db.category(c.topId)?.fullName || c.fullName}`)}"><span class="cell link" style="padding-left:${c.level >= 2 ? 18 : 0}px;font-weight:${c.level <= 1 ? 600 : 400}">${esc(c.level >= 2 ? c.name : c.fullName)}</span></div>`).join('')}</div>`;
  }
  return html;
}

function screenPayees() {
  const db = S.db;
  const q = S.payQ || '';
  const stats = new Map();
  for (const t of db.transactions()) if (t.payeeId != null) { const s = stats.get(t.payeeId) || { n: 0, last: 0 }; s.n++; s.last = Math.max(s.last, t.date); stats.set(t.payeeId, s); }
  const list = db.payees().filter(p => !q || norm(p.name).includes(norm(q)));
  const [f, t] = allTime();
  const g = 'grid-template-columns:minmax(0,1fr) 52px 90px';
  return `<h1 class="page">Tiers</h1><div class="reg-tools"><input type="search" placeholder="Rechercher" value="${esc(q)}" data-input="payQuery" id="pay-q"><button class="xp" data-act="newPayee" ${S.readOnly ? 'disabled' : ''}>Nouveau tiers</button></div>
    <div class="grid"><div class="gh" style="${g}"><span>Tiers</span><span class="num">Opér.</span><span class="num">Dernière</span></div>
    ${list.map(p => { const s = stats.get(p.id); return `<div class="gr" style="${g}" data-act="drill" data-arg="${esc(`OPS_TIERS|${f}|${t}|pay:${p.id}|${p.name}`)}"><span class="cell link">${esc(p.name)}</span><span class="num">${s ? s.n : ''}</span><span class="num">${s ? Fmt.date(s.last) : ''}</span></div>`; }).join('')}</div>`;
}

function screenBackups() {
  const list = S.backupList || [];
  const g = 'grid-template-columns:minmax(0,1fr) auto';
  return `<h1 class="page">Sauvegardes</h1>
    <p class="hint">Avant la première modification de chaque session, une copie du fichier est conservée sur cet iPhone (15 dernières). « Restaurer » remet cette copie à la place de la copie de travail.</p>
    <div class="grid"><div class="gh" style="${g}"><span>Fichier</span><span></span></div>
    ${list.length ? '' : '<div class="empty">Aucune sauvegarde pour l\'instant.</div>'}
    ${list.map(b => `<div class="gr" style="${g};cursor:default"><span class="cell">${esc(b.name)}<div class="sub">${fmtStamp(b.date)} · ${fmtSize(b.size)}${b.reason ? ' · ' + esc(b.reason) : ''}</div></span><span style="display:flex;gap:6px"><button class="xp" data-act="exportBackup" data-arg="${b.id}">Envoyer</button><button class="xp" data-act="askRestore" data-arg="${b.id}">Restaurer</button></span></div>`).join('')}</div>`;
}

function screenFile() {
  const f = S.file;
  return `<h1 class="page">Fichier</h1><div class="cols2"><section class="panel"><h3>${esc(f.name)}</h3><div class="body">
      <div class="kv"><span>Taille</span><span class="r">${fmtSize(f.bytes.length)}</span></div>
      <div class="kv"><span>Importé le</span><span class="r">${fmtStamp(f.importedAt)}</span></div>
      ${f.savedAt ? `<div class="kv"><span>Dernière modification</span><span class="r">${fmtStamp(f.savedAt)}</span></div>` : ''}
      ${f.exportedAt ? `<div class="kv"><span>Dernier envoi</span><span class="r">${fmtStamp(f.exportedAt)}</span></div>` : ''}
      <div class="kv"><span>État</span><span class="r ${f.dirty ? 'late' : ''}">${f.dirty ? 'Modifié, pas encore envoyé' : 'À jour'}</span></div>
      <div class="btn-row" style="padding:8px 0 0"><button class="xp primary" data-act="exportFile">Envoyer vers Fichiers…</button><button class="xp" data-act="importFile">Importer un autre fichier…</button><button class="xp" data-act="closeFile">Fermer</button></div>
    </div></section>
    <section class="panel"><h3>Utiliser le même fichier sur le PC et l'iPhone</h3><div class="body" style="font-size:14px">
      <p><b>Sur l'iPhone, Safari ne peut pas réécrire directement le fichier d'origine.</b> L'appli travaille sur sa propre copie, enregistrée sur l'iPhone après chaque modification.</p>
      <ol class="steps" style="margin-top:4px">
        <li>Fermez Money sur le PC. Mettez le fichier .mny dans iCloud Drive ou OneDrive.</li>
        <li>Sur l'iPhone : menu ⋮ › Importer, choisissez le fichier, saisissez le mot de passe Money.</li>
        <li>Faites vos saisies. Le bouton jaune « Envoyer » apparaît.</li>
        <li>« Envoyer » › « Enregistrer dans Fichiers » › même dossier › « Remplacer ».</li>
        <li>Sur le PC, attendez la fin de la synchronisation, puis ouvrez le fichier dans Money.</li>
        <li>Si vous modifiez ensuite sur le PC, réimportez le fichier sur l'iPhone avant d'y saisir à nouveau.</li>
      </ol>
      <p class="muted">Pour installer l'appli : dans Safari, bouton Partager › « Sur l'écran d'accueil ». Elle fonctionne ensuite sans connexion.</p>
    </div></section></div>`;
}

// ------------------------------------------------------------------ fenêtres
function sheet(title, body, foot) {
  return `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-label="${esc(title)}"><div class="sh"><span>${esc(title)}</span><button class="icon-btn" data-act="closeModal" aria-label="Fermer">${ICON.close}</button></div><div class="sb">${body}</div>${foot ? `<div class="sf">${foot}</div>` : ''}</div></div>`;
}

function renderModal() {
  const root = $('#modal');
  const m = S.modal;
  if (!m) { root.innerHTML = ''; return; }
  let html = '';
  switch (m.kind) {
    case 'txn': html = m.picker ? pickerHtml() : txnFormHtml(m); break;
    case 'password': html = sheet(`Ouvrir ${m.name}`, `
        <div class="field"><label class="f" for="pwd">Mot de passe Money (vide si aucun)</label><input type="password" id="pwd" autocomplete="current-password" value="${esc(m.pwd || '')}" data-bind="pwd"></div>
        ${m.bad ? '<div class="error">Mot de passe incorrect</div>' : ''}
        <label class="check"><input type="checkbox" data-bind-check="remember" ${m.remember ? 'checked' : ''}> Mémoriser le mot de passe sur cet iPhone</label>
        <label class="check"><input type="checkbox" data-bind-check="ro" ${m.ro ? 'checked' : ''}> Lecture seule (aucune modification possible)</label>`,
      `<button class="xp" data-act="closeModal">Annuler</button><button class="xp primary" data-act="doOpen">Ouvrir</button>`); break;
    case 'confirm': html = sheet(m.title, `<p>${esc(m.text)}</p>`, `<button class="xp" data-act="closeModal">Annuler</button><button class="xp ${m.danger ? 'danger' : 'primary'}" data-act="confirmOk">${esc(m.ok)}</button>`); break;
    case 'info': html = sheet(m.title, m.html, `<button class="xp primary" data-act="closeModal">OK</button>`); break;
    case 'record': html = sheet('Intégrer au Livre de comptes', `
        <p><b>${esc(m.s.payeeName)}</b> — ${m.s.amount >= 0n ? 'Dépôt' : 'Retrait'} sur ${esc(m.s.accountName)}${m.s.categoryName ? `<br><span class="muted">${esc(m.s.categoryName)}</span>` : ''}</p>
        <div class="two"><div class="field"><label class="f" for="r-date">Date</label><input type="date" id="r-date" value="${Fmt.isoDate(m.date)}" data-bind="date"></div>
        <div class="field"><label class="f" for="r-amount">Montant</label><input id="r-amount" inputmode="decimal" value="${esc(m.amount)}" data-bind="amount"></div></div>
        ${m.problem ? `<div class="error">${esc(m.problem)}</div>` : ''}`,
      `<button class="xp" data-act="closeModal">Annuler</button><button class="xp primary" data-act="doRecord">Enregistrer</button>`); break;
    case 'newPayee': html = sheet('Nouveau tiers', `<div class="field"><label class="f" for="np">Nom</label><input id="np" value="${esc(m.name || '')}" data-bind="name" autocomplete="off"></div>`,
      `<button class="xp" data-act="closeModal">Annuler</button><button class="xp primary" data-act="doNewPayee">Créer</button>`); break;
    case 'export': html = sheet('Envoyer vers Fichiers', `
        <p>Le fichier <b>${esc(m.name)}</b> est prêt (${fmtSize(m.size)}).</p>
        ${m.fallback ? `<p>Le partage n'est pas disponible ici : le fichier sera téléchargé dans le dossier Téléchargements de l'app Fichiers. Déplacez-le ensuite dans le dossier iCloud Drive ou OneDrive du PC, en remplaçant l'ancien.</p>`
          : `<ol class="steps"><li>Touchez « Partager… » ci-dessous.</li><li>Choisissez « Enregistrer dans Fichiers ».</li><li>Allez dans le dossier iCloud Drive ou OneDrive où se trouve le fichier du PC, puis « Enregistrer » › « Remplacer ».</li></ol>`}`,
      `<button class="xp" data-act="closeModal">Fermer</button><button class="xp primary" data-act="doShare">${m.fallback ? 'Télécharger' : 'Partager…'}</button>`); break;
  }
  const again = !!root.firstElementChild;
  root.innerHTML = html;
  if (again && root.firstElementChild) root.firstElementChild.classList.add('noanim');
}

function confirmBox(title, text, ok, fn, danger = false) { S.modal = { kind: 'confirm', title, text, ok, fn, danger }; renderModal(); }
function info(title, text) { S.modal = { kind: 'info', title, html: `<p>${esc(text)}</p>` }; renderModal(); }
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d);
  clearTimeout(S.toastTimer); S.toastTimer = setTimeout(() => d.remove(), 2600);
}
function safe(fn, dflt) { try { return fn(); } catch (e) { console.error(e); return dflt; } }

// ------------------------------------------------------------------ fichier : ouverture, écriture, envoi
let fileInput = null;
function pickFile() {
  if (!fileInput) {
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      if (!/\.mny$/i.test(f.name) && !confirmLoose(f.name)) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const proceed = () => askPassword({ name: f.name, bytes, imported: true });
      if (S.file && S.file.dirty) confirmBox('Remplacer la copie de travail ?', `La copie de ${S.file.name} sur cet iPhone contient des modifications pas encore envoyées vers Fichiers. Elle sera gardée dans les sauvegardes.`, 'Importer', proceed);
      else proceed();
    });
  }
  fileInput.click();
}
function confirmLoose(name) { info('Fichier non reconnu', `« ${name} » n'est pas un fichier Money (.mny).`); return false; }

async function askPassword(src) {
  const saved = await Store.get('pwd:' + src.name).catch(() => null);
  S.modal = { kind: 'password', src, name: src.name, pwd: saved || '', remember: !!saved, ro: false, bad: false };
  renderModal();
  setTimeout(() => $('#pwd')?.focus(), 80);
}

async function doOpen() {
  const m = S.modal;
  S.busy = true; render();
  await new Promise(r => setTimeout(r, 30));
  let db;
  try {
    db = new MnyDb(m.src.bytes, m.pwd, m.ro);
  } catch (e) {
    S.busy = false;
    if (e instanceof BadPasswordError) { m.bad = true; S.modal = m; render(); return; }
    S.modal = null; render();
    info('Ouverture impossible', e.message || String(e));
    return;
  }
  try {
    if (m.src.imported) {
      if (S.file) await Store.addBackup(S.file.name, S.file.bytes, 'avant import');
      S.file = { name: m.src.name, bytes: m.src.bytes, importedAt: Date.now(), savedAt: null, exportedAt: null, dirty: false };
      await Store.saveCurrent(S.file);
    }
    if (m.remember) await Store.set('pwd:' + m.name, m.pwd); else await Store.del('pwd:' + m.name);
  } catch (e) { toast("Attention : impossible d'enregistrer la copie sur l'iPhone"); }
  Store.persist();
  Object.assign(S, { db, password: m.pwd, readOnly: m.ro, backupDone: false, busy: false, modal: null, tab: 'home', extra: null, report: null, showAccountList: true, regSel: null });
  const fav = db.accounts().find(a => a.favorite && db.isCash(a)) || db.accounts().find(a => db.isCash(a));
  S.accountId = fav ? fav.id : null;
  render();
}

async function write(successMsg, fn) {
  if (!S.db || S.readOnly) { info('Lecture seule', 'Fichier ouvert en lecture seule.'); return; }
  S.busy = true; render();
  await new Promise(r => setTimeout(r, 20));
  try {
    if (!S.backupDone) { await Store.addBackup(S.file.name, S.file.bytes, 'avant modification'); S.backupDone = true; }
    fn(S.db);
    const bytes = S.db.toFileBytes();
    S.file = { ...S.file, bytes, savedAt: Date.now(), dirty: true };
    await Store.saveCurrent(S.file);
    S.busy = false; render();
    if (successMsg) toast(successMsg);
  } catch (e) {
    console.error(e);
    // la copie enregistrée n'a pas changé : on la recharge
    try { S.db = new MnyDb(S.file.bytes, S.password, S.readOnly); } catch (e2) { /* ignoré */ }
    S.busy = false; render();
    info('Modification impossible', (e.message || String(e)) + "\n\nLe fichier n'a pas été modifié.");
  }
}

function exportFile(bytes = S.file?.bytes, name = S.file?.name, isBackup = false) {
  if (!bytes) return;
  S.menu = false;
  const file = new File([bytes], name, { type: 'application/octet-stream' });
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  S.modal = { kind: 'export', file, name, size: bytes.length, fallback: !canShare, isBackup };
  render();
}

async function doShare() {
  const m = S.modal;
  if (m.fallback) {
    const url = URL.createObjectURL(m.file);
    const a = document.createElement('a'); a.href = url; a.download = m.name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
    markExported(m);
    return;
  }
  try {
    await navigator.share({ files: [m.file], title: m.name });
    markExported(m);
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    info('Partage impossible', e.message || String(e));
  }
}
async function markExported(m) {
  S.modal = null;
  if (!m.isBackup && S.file) {
    S.file = { ...S.file, dirty: false, exportedAt: Date.now() };
    await Store.saveCurrent(S.file).catch(() => {});
  }
  render();
  toast('Fichier envoyé. Sur le PC, attendez la synchronisation avant d\'ouvrir Money.');
}

async function loadBackups() { S.backupList = await Store.backups().catch(() => []); render(); }

// ------------------------------------------------------------------ actions
const A = {
  importFile() { S.menu = false; render(); pickFile(); },
  openStored() { askPassword({ name: S.file.name, bytes: S.file.bytes, imported: false }); },
  doOpen,
  async reload() { S.menu = false; if (!S.file) return; try { S.db = new MnyDb(S.file.bytes, S.password, S.readOnly); toast('Fichier rechargé'); } catch (e) { info('Erreur', e.message); } render(); },
  closeFile() { S.menu = false; S.db = null; S.extra = null; S.report = null; render(); },
  toggleMenu() { S.menu = !S.menu; render(); },
  exportFile() { exportFile(); },
  doShare,
  back() {
    if (S.extra) S.extra = null;
    else if (S.report) S.report = null;
    else if (S.tab === 'accounts' && !S.showAccountList) S.showAccountList = true;
    else if (S.tab !== 'home') S.tab = 'home';
    render();
  },
  goTab(arg) { S.tab = arg; S.extra = null; S.report = null; S.menu = false; if (arg === 'accounts') { S.showAccountList = S.accountId == null; S.scrollToEnd = true; } render(); },
  goSchedules() { S.scheduleView = 0; A.goTab('schedules'); },
  accountList() { A.goTab('accounts'); S.showAccountList = true; render(); },
  accountsNav(arg) { S.showAccountList = arg === '0'; render(); },
  openAccount(arg) { Object.assign(S, { tab: 'accounts', extra: null, report: null, accountId: +arg, showAccountList: false, regSel: null, scrollToEnd: true }); render(); },
  pickAccount(el) { A.openAccount(el.value); },
  regView(el) { S.regView = +el.value; S.scrollToEnd = true; render(); },
  openExtra(arg) { S.extra = arg; S.menu = false; if (arg === 'backups') loadBackups(); render(); },
  openReport(arg) { S.extra = null; S.tab = 'reports'; S.report = { kind: arg, from: D.fromYMD(1900, 1, 1), to: D.plusMonths(today(), 3) }; render(); },
  openReportRange(arg) { const [k, f, t] = arg.split('|'); S.extra = null; S.tab = 'reports'; S.report = { kind: k, from: +f, to: +t }; render(); },
  openMonthly(arg) { const ym = +arg; S.tab = 'reports'; S.report = { kind: 'MENSUEL', from: D.ymStart(ym), to: D.ymEnd(ym), label: `État pour ${Fmt.monthLong(ym)}` }; render(); },
  reportsNav(arg) { if (arg === '0' || arg === 0) S.report = null; else A.openMonthly(D.ym(today())); render(); },
  reportPeriod(arg) { const [f, t] = arg.split('|'); S.report = { ...S.report, from: +f, to: +t }; render(); },
  histoAcc(arg) { S.histoAcc = +arg; render(); },
  drill(arg) {
    const [k, f, t, filt, ...label] = arg.split('|');
    const [type, id] = filt.split(':');
    const r = { kind: k, from: +f, to: +t, label: 'Opérations : ' + label.join('|') };
    if (type === 'cat') r.categoryTopId = id === '' ? null : +id;
    if (type === 'pay') r.payeeId = id === '' ? null : +id;
    if (id === '') r.label = 'Opérations : ' + (type === 'cat' ? '(Sans catégorie)' : '(Sans tiers)');
    S.extra = null; S.tab = 'reports'; S.report = r; render();
  },
  gotoTxn(arg) {
    const t = S.db.transactions().find(x => x.id === +arg);
    if (!t) return;
    Object.assign(S, { tab: 'accounts', extra: null, report: null, accountId: t.accountId, showAccountList: false, regSel: t.id, regView: 0 });
    render();
    document.querySelector('.gr.sel')?.scrollIntoView({ block: 'center' });
  },
  selTxn(arg) {
    const id = +arg;
    if (S.regSel === id && !S.readOnly) { openTxnForm('edit'); return; }
    S.regSel = id;
    document.querySelectorAll('.reg-grid .gr.sel').forEach(e => e.classList.remove('sel'));
    document.querySelector(`.reg-grid .gr[data-arg="${id}"]`)?.classList.add('sel');
    const t = S.db.transactions().find(x => x.id === id);
    const bar = document.querySelector('.actions');
    if (bar) {
      bar.querySelectorAll('button').forEach((b, i) => { if (i > 0) b.disabled = S.readOnly; });
      bar.children[2].textContent = ({ 1: 'Rapprocher', 2: 'Dépointer' }[t?.cleared] || 'Pointer');
    }
  },
  newTxn(arg) { if (S.readOnly) return; if (S.tab !== 'accounts' || S.showAccountList) { if (S.accountId == null) return; A.openAccount(S.accountId); } S.regSel = null; openTxnForm(arg || 'debit'); },
  editTxn() { if (S.regSel != null) openTxnForm('edit'); },
  cycleCleared() {
    const t = S.db.transactions().find(x => x.id === S.regSel);
    if (!t) return;
    const next = (t.cleared + 1) % 3;
    write(['Pointage retiré', 'Opération pointée', 'Opération rapprochée'][next], db => db.setCleared(t.id, next));
  },
  askDelete() {
    const t = S.db.transactions().find(x => x.id === S.regSel);
    if (!t) return;
    confirmBox("Supprimer l'opération ?", `${Fmt.date(t.date)} — ${t.payeeName || 'sans tiers'} — ${amt(t.amount)}`, 'Supprimer', () => { S.regSel = null; write('Opération supprimée', db => db.deleteTransaction(t.id)); }, true);
  },
  formTab(arg) { S.modal.credit = arg === '1'; renderModal(); },
  pickPayee() { openPicker('payee'); },
  pickCategory() { openPicker('category'); },
  pickerBack() { S.modal.picker = null; renderModal(); },
  pickerNone() { const k = S.modal.picker.kind; if (k === 'payee') { S.modal.payeeId = null; S.modal.newPayee = null; } else S.modal.categoryId = null; S.modal.picker = null; renderModal(); },
  pickerPick(arg) {
    const m = S.modal, id = +arg;
    if (m.picker.kind === 'payee') { m.payeeId = id; m.newPayee = null; if (m.categoryId == null) m.categoryId = S.db.lastCategoryForPayee(id); }
    else m.categoryId = id;
    m.picker = null; renderModal();
  },
  pickerCreate() { const m = S.modal; m.newPayee = m.picker.q.trim(); m.payeeId = null; m.picker = null; renderModal(); },
  saveTxn,
  closeModal() { S.modal = null; renderModal(); },
  scrim(arg, el, ev) { if (ev.target === el) A.closeModal(); },
  confirmOk() { const fn = S.modal.fn; S.modal = null; renderModal(); fn(); },
  schedView(arg) { S.scheduleView = +arg; if (S.tab !== 'schedules') A.goTab('schedules'); else render(); },
  selSchedule(arg) { S.schedSel = +arg; render(); },
  recordSchedule() {
    const list = S.db.schedules(today());
    const s = list.find(x => x.headBillId === S.schedSel) || list[0];
    if (!s) return;
    S.modal = { kind: 'record', s, date: s.nextDate, amount: Fmt.amount(absB(s.amount)) };
    renderModal();
  },
  doRecord() {
    const m = S.modal;
    const a = Fmt.parseAmount(m.amount);
    if (a === null || a === 0n) { m.problem = 'Indiquez un montant.'; renderModal(); return; }
    if (m.date == null) { m.problem = 'Indiquez une date.'; renderModal(); return; }
    const signed = m.s.amount < 0n ? -absB(a) : absB(a);
    S.modal = null;
    write('Échéance enregistrée dans le Livre de comptes', db => db.recordOccurrence(m.s, m.date, signed));
  },
  skipSchedule() {
    const list = S.db.schedules(today());
    const s = list.find(x => x.headBillId === S.schedSel) || list[0];
    if (!s) return;
    confirmBox('Ignorer cette occurrence ?', `${s.payeeName} du ${Fmt.date(s.nextDate)} (${amt(s.amount)}) ne sera pas enregistrée. La prochaine échéance passera à la date suivante.`, 'Ignorer', () => write('Occurrence ignorée', db => db.skipOccurrence(s)));
  },
  calDay(arg) {
    const d = +arg, list = S.calDue?.get(d) || [];
    S.modal = { kind: 'info', title: Fmt.longDate(d), html: list.map(o => `<div class="kv"><span>${esc(o.schedule.payeeName)}</span><span class="r ${cls(o.schedule.amount)}">${amt(o.schedule.amount)}</span></div>`).join('') || '<p>Aucune échéance ce jour-là.</p>' };
    renderModal();
  },
  newPayee() { S.modal = { kind: 'newPayee', name: '' }; renderModal(); setTimeout(() => $('#np')?.focus(), 80); },
  doNewPayee() { const n = (S.modal.name || '').trim(); S.modal = null; renderModal(); if (n) write(`Tiers « ${n} » créé`, db => db.addPayee(n)); },
  async exportBackup(arg) { const b = await Store.backup(+arg); if (b) exportFile(b.bytes, b.name.replace(/\.mny$/i, '') + '_sauvegarde.mny', true); },
  async askRestore(arg) {
    const b = await Store.backup(+arg);
    if (!b) return;
    confirmBox('Restaurer cette sauvegarde ?', `La copie de travail sera remplacée par la sauvegarde du ${fmtStamp(b.date)}. La copie actuelle est d'abord sauvegardée.`, 'Restaurer', async () => {
      try {
        const db = new MnyDb(b.bytes, S.password, S.readOnly);
        await Store.addBackup(S.file.name, S.file.bytes, 'avant restauration');
        S.file = { ...S.file, bytes: b.bytes, savedAt: Date.now(), dirty: true };
        await Store.saveCurrent(S.file);
        S.db = db; S.backupDone = true;
        await loadBackups();
        toast('Sauvegarde restaurée');
      } catch (e) { info('Restauration impossible', e.message); }
    });
  },
};

const CHANGE = { pickAccount: A.pickAccount, regView: A.regView };
const INPUT = {
  pickerQuery(el) {
    const p = S.modal.picker; p.q = el.value;
    const create = p.kind === 'payee' && p.q.trim() && !S.db.payees().some(x => x.name.toLowerCase() === p.q.trim().toLowerCase());
    $('#pick-list').innerHTML = pickerListHtml(pickerItems(p.kind, p.q), create, p.q);
  },
  catQuery(el) { S.catQ = el.value; render(); const i = $('#cat-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
  payQuery(el) { S.payQ = el.value; render(); const i = $('#pay-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
};

export function start() {
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = A[el.dataset.act];
    if (fn) fn(el.dataset.arg, el, ev);
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset.change && CHANGE[el.dataset.change]) CHANGE[el.dataset.change](el);
    if (el.dataset.bindCheck && S.modal) S.modal[el.dataset.bindCheck] = el.checked;
    if (el.dataset.bind && S.modal) S.modal[el.dataset.bind] = el.dataset.bind === 'date' ? Fmt.fromIso(el.value) : el.value;
  });
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (el.dataset.input && INPUT[el.dataset.input]) INPUT[el.dataset.input](el);
    if (el.dataset.bind && S.modal) S.modal[el.dataset.bind] = el.dataset.bind === 'date' ? Fmt.fromIso(el.value) : el.value;
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && S.modal) {
      if (S.modal.kind === 'password') { ev.preventDefault(); doOpen(); }
      else if (S.modal.kind === 'newPayee') { ev.preventDefault(); A.doNewPayee(); }
    }
    if (ev.key === 'Escape' && S.modal) A.closeModal();
  });
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => { if ((window.innerWidth >= 760) !== (lastW >= 760)) render(); lastW = window.innerWidth; });
  Store.current().then(f => { S.file = f || null; render(); }).catch(() => render());
  render();
}
