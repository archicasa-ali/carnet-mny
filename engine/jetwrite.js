// Écriture dans les tables Jet : ajout, modification, suppression de lignes,
// et mise à jour de tous les index (arbres B) de la table.
import { Table, JetDb, JetError, BadPasswordError, T, PAGE_SIZE, _internal as I } from './jet.js';

const { F, u16, i32, w16, w32, w24, concat, compareBytes, encodeValue, rowStart, rowEnd, rowsOnPage,
  MAX_PAGE_ENTRY_SIZE, PT_DATA, PT_INDEX_LEAF, PT_INDEX_NODE, DELETED_ROW_MASK, OVERFLOW_ROW_MASK, OFFSET_MASK,
  LV_THIS_PAGE, LV_OTHER_PAGE, readIndexPage } = I;

const cmpEntry = (a, b) => compareBytes(a.bytes, b.bytes) || (a.page - b.page) || (a.row - b.row);

// ------------------------------------------------------------------ pages de données
function rowFits(pg, size) {
  return (size + 2) <= i16s(pg, F.OFFSET_FREE_SPACE) && rowsOnPage(pg) < F.MAX_NUM_ROWS_ON_DATA_PAGE;
}
function i16s(b, o) { return (u16(b, o) << 16) >> 16; }

function addDataPageRow(pg, bytes, flags) {
  const free = u16(pg, F.OFFSET_FREE_SPACE);
  w16(pg, F.OFFSET_FREE_SPACE, free - (bytes.length + 2));
  const n = u16(pg, F.OFFSET_NUM_ROWS_ON_DATA_PAGE);
  w16(pg, F.OFFSET_NUM_ROWS_ON_DATA_PAGE, n + 1);
  const loc = rowEnd(pg, n) - bytes.length;
  w16(pg, F.OFFSET_ROW_START + 2 * n, loc | flags);
  pg.set(bytes, loc);
  return n;
}

Table.prototype._findFreeDataPage = function (size, owned, free, isLval) {
  const owns = owned.sorted();
  for (let i = owns.length - 1; i >= 0; i--) {
    const p = owns[i];
    if (!free.has(p) || p >= this.db.pageCount) continue;
    const pg = this.db.page(p);
    if (pg[0] !== PT_DATA) continue;
    if (!isLval && i32(pg, 4) !== this.pageNum) continue;
    if (rowFits(pg, size)) return p;
    // comme Jackcess : une page trop pleine pour la ligne sort de la liste des pages libres
    free.remove(p, true);
    break;
  }
  return -1;
};

Table.prototype._newDataPage = function (owned, free, isLval) {
  const p = this.db.allocatePage();
  const pg = this.db.page(p);
  pg.fill(0);
  pg[0] = PT_DATA; pg[1] = 1;
  w16(pg, 2, F.DATA_PAGE_INITIAL_FREE_SPACE);
  if (isLval) { pg[4] = 0x4c; pg[5] = 0x56; pg[6] = 0x41; pg[7] = 0x4c; }   // 'LVAL'
  else w32(pg, 4, this.pageNum);
  if (owned) owned.add(p);
  if (free) free.add(p);
  return p;
};

// ------------------------------------------------------------------ valeurs longues (mémo / OLE)
Table.prototype._writeLongValue = function (col, value, remaining) {
  let bytes;
  if (col.type === T.MEMO) bytes = I.encodeText(String(value), col.compressed);
  else bytes = Uint8Array.from(value);
  if (12 + bytes.length <= remaining && bytes.length <= F.MAX_INLINE_LONG_VALUE_SIZE) {
    const def = new Uint8Array(12 + bytes.length);
    w32(def, 0, bytes.length | (LV_THIS_PAGE << 24));
    def.set(bytes, 12);
    return def;
  }
  if (bytes.length > F.MAX_LONG_VALUE_ROW_SIZE) throw new JetError('Texte trop long pour le champ ' + col.name);
  const maps = this.colUsage.get(col.number);
  let p = -1;
  if (maps) p = this._findFreeDataPage(bytes.length, maps.owned, maps.free, true);
  if (p < 0) p = this._newDataPage(maps?.owned, maps?.free, true);
  const pg = this.db.page(p);
  const rn = addDataPageRow(pg, bytes, 0);
  const def = new Uint8Array(12);
  w32(def, 0, bytes.length | (LV_OTHER_PAGE << 24));
  def[4] = rn; w24(def, 5, p);
  return def;
};

// ------------------------------------------------------------------ construction d'une ligne
Table.prototype._createRow = function (values, minRowSize = 0, keepRaw = null) {
  const nmSize = (this.maxCols + 7) >> 3;
  const nm = new Uint8Array(nmSize);
  const mark = c => { nm[c.number >> 3] |= 1 << (c.number & 7); };
  const parts = new Uint8Array(F.MAX_ROW_SIZE + 64);
  w16(parts, 0, this.maxCols);
  let fixedEnd = 2;
  for (const c of this.columns) {
    if (c.variable) continue;
    const v = values[c.name];
    if (c.type === T.BOOLEAN) { if (v) mark(c); continue; }
    if (v !== null && v !== undefined) { mark(c); parts.set(encodeValue(c, v), 2 + c.fixedOffset); }
    fixedEnd = Math.max(fixedEnd, 2 + c.fixedOffset + c.fixedSize());
  }
  let pos = fixedEnd;
  if (this.maxVarCols > 0) {
    const trailer = nmSize + 4 + this.maxVarCols * 2;
    let maxRow = F.MAX_ROW_SIZE - pos - trailer;
    for (const c of this.varColumns) if (c.isLongValue() && values[c.name] != null) maxRow -= F.SIZE_LONG_VALUE_DEF;
    const offsets = new Array(this.maxVarCols).fill(0);
    let oi = 0;
    for (const c of this.varColumns) {
      const off = pos;
      const v = values[c.name];
      if (v !== null && v !== undefined) {
        mark(c);
        let data;
        const raw = keepRaw && keepRaw[c.name];
        if (raw && raw.length <= maxRow) data = raw;
        else if (c.isLongValue()) data = this._writeLongValue(c, v, maxRow);
        else data = encodeValue(c, v);
        if (c.type === T.TEXT && data.length > c.length) throw new JetError(`Texte trop long pour ${c.name}`);
        maxRow -= data.length;
        if (c.isLongValue()) maxRow += F.SIZE_LONG_VALUE_DEF;
        if (pos + data.length + trailer > F.MAX_ROW_SIZE) throw new JetError('Ligne trop grande');
        parts.set(data, pos); pos += data.length;
      }
      while (oi <= c.varIndex) offsets[oi++] = off;
    }
    while (oi < offsets.length) offsets[oi++] = pos;
    const eod = pos;
    if (pos + trailer < minRowSize) pos = minRowSize - trailer;   // remplissage par des zéros
    w16(parts, pos, eod); pos += 2;
    for (let i = this.maxVarCols - 1; i >= 0; i--) { w16(parts, pos, offsets[i]); pos += 2; }
    w16(parts, pos, this.maxVarCols); pos += 2;
  } else if (pos + nmSize < minRowSize) pos = minRowSize - nmSize;
  parts.set(nm, pos); pos += nmSize;
  return parts.slice(0, pos);
};

// ------------------------------------------------------------------ index
class IndexState {
  constructor(table, idx) {
    this.table = table; this.idx = idx; this.db = table.db;
    const { pages } = table.readIndexTree(idx);
    this.nodePages = pages.filter(p => !p.leaf).map(p => p.pageNum).filter(p => p !== idx.rootPage);
    const leaves = pages.filter(p => p.leaf);
    // feuilles dans l'ordre de l'arbre
    this.leaves = leaves.map(p => ({ pageNum: p.pageNum, prev: p.prev, next: p.next, entries: p.entries.map(e => ({ bytes: e.bytes, page: e.page, row: e.row })), dirty: false }));
    this.rootIsLeaf = pages[0].leaf;
    // au premier enregistrement les nœuds sont reconstruits : Money y laisse parfois des clés
    // qui ne sont pas exactement la dernière entrée de la page enfant
    this.structureDirty = !this.rootIsLeaf;
    for (let i = 1; i < this.leaves.length; i++) {
      const a = this.leaves[i - 1].entries, b = this.leaves[i].entries;
      if (a.length && b.length && cmpEntry(a[a.length - 1], b[0]) >= 0) throw new JetError('Index désordonné : ' + idx.names[0]);
    }
  }

  _findLeaf(e) {
    // première feuille dont la dernière entrée est >= e (sinon la dernière)
    let lo = 0, hi = this.leaves.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const ents = this.leaves[mid].entries;
      if (!ents.length || cmpEntry(ents[ents.length - 1], e) >= 0) hi = mid; else lo = mid + 1;
    }
    return lo;
  }

  _neighbours(li, pos) {
    const l = this.leaves[li].entries;
    let prev = pos > 0 ? l[pos - 1] : null, next = pos < l.length ? l[pos] : null;
    if (!prev) for (let k = li - 1; k >= 0 && !prev; k--) { const x = this.leaves[k].entries; if (x.length) prev = x[x.length - 1]; }
    if (!next) for (let k = li + 1; k < this.leaves.length && !next; k++) { const x = this.leaves[k].entries; if (x.length) next = x[0]; }
    return { prev, next };
  }

  add(e) {
    const li = this._findLeaf(e);
    const l = this.leaves[li].entries;
    let lo = 0, hi = l.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cmpEntry(l[m], e) < 0) lo = m + 1; else hi = m; }
    if (lo < l.length && cmpEntry(l[lo], e) === 0) return;
    const { prev, next } = this._neighbours(li, lo);
    const dupe = (prev && compareBytes(prev.bytes, e.bytes) === 0) || (next && compareBytes(next.bytes, e.bytes) === 0);
    if (dupe && this.idx.unique && !e.nullEntry) throw new JetError(`Valeur en double dans l'index unique ${this.idx.names[0]} de ${this.table.name}`);
    if (!dupe) this.idx.uniqueCount++;
    l.splice(lo, 0, e);
    this.leaves[li].dirty = true;
    if (lo === l.length - 1) this.structureDirty = true;
  }

  remove(e) {
    for (let li = this._findLeaf(e); li < this.leaves.length; li++) {
      const l = this.leaves[li].entries;
      const k = l.findIndex(x => cmpEntry(x, e) === 0);
      if (k >= 0) {
        l.splice(k, 1);
        this.leaves[li].dirty = true;
        if (k === l.length) this.structureDirty = true;
        return;
      }
      if (l.length && cmpEntry(l[l.length - 1], e) > 0) break;
    }
    throw new JetError(`Entrée introuvable dans l'index ${this.idx.names[0]} de ${this.table.name}`);
  }

  // --- écriture
  static leafSize(entries, prefixLen) {
    let s = prefixLen;
    for (const e of entries) s += e.bytes.length + 4 - prefixLen;
    return s;
  }

  flush() {
    const idx = this.idx;
    // 1. découper les feuilles trop pleines, retirer les feuilles vides
    const out = [];
    for (const leaf of this.leaves) {
      if (!leaf.entries.length && this.leaves.length > 1) { this.structureDirty = true; leaf.free = true; out.push(leaf); continue; }
      if (pageSizeOf(leaf.entries, true) <= MAX_PAGE_ENTRY_SIZE) { out.push(leaf); continue; }
      // découpage en morceaux d'environ la moitié d'une page
      this.structureDirty = true;
      const chunks = splitEntries(leaf.entries, true);
      chunks.forEach((c, i) => out.push({ pageNum: i === 0 ? leaf.pageNum : null, entries: c, dirty: true }));
    }
    const freed = out.filter(l => l.free).map(l => l.pageNum);
    let leaves = out.filter(l => !l.free);

    // 2. la racine reste à la même page : si c'était une feuille et qu'il en faut plusieurs, elle devient un nœud
    const root = idx.rootPage;
    if (this.rootIsLeaf && leaves.length > 1) {
      for (const l of leaves) if (l.pageNum === root) { l.pageNum = null; l.dirty = true; }
      this.rootIsLeaf = false;
      this.structureDirty = true;
    }
    const pool = [...freed, ...this.nodePages];
    const take = () => {
      if (pool.length) return pool.shift();
      const p = this.db.allocatePage();
      idx.owned.add(p, true);
      return p;
    };
    for (const l of leaves) if (l.pageNum === null) { l.pageNum = take(); l.dirty = true; }

    if (this.rootIsLeaf) {
      writeIndexPage(this.db, root, { leaf: true, level: 0, entries: leaves[0].entries, prev: 0, next: 0, tail: 0, tdef: this.table.pageNum });
      this.leaves = leaves;
      for (const p of pool) this._release(p);
      return;
    }
    // 3. chaînage des feuilles
    for (let i = 0; i < leaves.length; i++) {
      const prev = i > 0 ? leaves[i - 1].pageNum : 0, next = i < leaves.length - 1 ? leaves[i + 1].pageNum : 0;
      const l = leaves[i];
      if (l.dirty || this.structureDirty || l.prev !== prev || l.next !== next) {
        writeIndexPage(this.db, l.pageNum, { leaf: true, level: 0, entries: l.entries, prev, next, tail: 0, tdef: this.table.pageNum });
        l.prev = prev; l.next = next; l.dirty = false;
      }
    }
    // 4. niveaux de nœuds (reconstruits)
    if (this.structureDirty || this._nodesStale) {
      let level = 1;
      let children = leaves.map(l => ({ pageNum: l.pageNum, last: l.entries[l.entries.length - 1] }));
      const usedNodes = [];
      while (true) {
        // entrées de nœud pour tous les enfants sauf le dernier (porté par childTail)
        const fitsOne = nodeSize(children.slice(0, -1)) <= MAX_PAGE_ENTRY_SIZE;
        if (fitsOne) {
          writeNodePage(this.db, root, children, level, 0, 0, this.table.pageNum);
          break;
        }
        const groups = splitNodeChildren(children);
        const next = [];
        const pagesForLevel = groups.map(() => { const p = take(); usedNodes.push(p); return p; });
        groups.forEach((g, i) => {
          writeNodePage(this.db, pagesForLevel[i], g, level, i > 0 ? pagesForLevel[i - 1] : 0, i < groups.length - 1 ? pagesForLevel[i + 1] : 0, this.table.pageNum);
          next.push({ pageNum: pagesForLevel[i], last: g[g.length - 1].last });
        });
        children = next;
        level++;
      }
      this.nodePages = usedNodes;
      for (const p of pool) this._release(p);
      this.structureDirty = false;
    } else {
      // les nœuds sont inchangés ; seules les pages libérées doivent être rendues
      for (const p of pool) if (!this.nodePages.includes(p)) this._release(p);
    }
    this.leaves = leaves;
  }

  _release(p) {
    this.db.deallocatePage(p);
  }
}

function pageSizeOf(entries, leaf) {
  const pfx = entries.length ? commonPrefix(entries[0].bytes, entries[entries.length - 1].bytes).length : 0;
  let s = pfx;
  for (const e of entries) s += e.bytes.length + (leaf ? 4 : 8) - pfx;
  return s;
}
function nodeSize(children) {
  let s = 0;
  for (const c of children) s += c.last.bytes.length + 8;
  return s;
}

function splitEntries(entries, leaf) {
  // morceaux remplis à environ 60 % pour laisser de la place aux ajouts suivants
  const target = Math.floor(MAX_PAGE_ENTRY_SIZE * 0.6);
  const chunks = [];
  let cur = [];
  for (const e of entries) {
    cur.push(e);
    if (pageSizeOf(cur, leaf) > target) {
      if (cur.length > 1 && pageSizeOf(cur, leaf) > MAX_PAGE_ENTRY_SIZE) { cur.pop(); chunks.push(cur); cur = [e]; }
      else if (pageSizeOf(cur, leaf) > target) { chunks.push(cur); cur = []; }
    }
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

function splitNodeChildren(children) {
  const target = Math.floor(MAX_PAGE_ENTRY_SIZE * 0.6);
  const groups = [];
  let cur = [], size = 0;
  for (const c of children) {
    const s = c.last.bytes.length + 8;
    if (cur.length && size + s > target) { groups.push(cur); cur = []; size = 0; }
    cur.push(c); size += s;
  }
  if (cur.length) groups.push(cur);
  return groups;
}

function commonPrefix(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0; while (i < n && a[i] === b[i]) i++;
  return a.subarray(0, i);
}

function writeIndexPage(db, pn, { leaf, level, entries, prev, next, tail, tdef, prefix }) {
  const pg = db.page(pn);
  pg.fill(0);
  pg[0] = leaf ? PT_INDEX_LEAF : PT_INDEX_NODE; pg[1] = 1;
  w32(pg, 4, tdef);
  w32(pg, F.OFFSET_PREV_INDEX_PAGE, prev);
  w32(pg, F.OFFSET_NEXT_INDEX_PAGE, next);
  w32(pg, F.OFFSET_CHILD_TAIL_INDEX_PAGE, tail);
  if (prefix === undefined) prefix = (leaf && entries.length) ? commonPrefix(entries[0].bytes, entries[entries.length - 1].bytes) : new Uint8Array(0);
  w16(pg, F.OFFSET_INDEX_COMPRESSED_BYTE_COUNT, prefix.length);
  pg[F.OFFSET_INDEX_LEVEL] = level;
  const maskPos = F.OFFSET_INDEX_ENTRY_MASK;
  let pos = maskPos + F.SIZE_INDEX_ENTRY_MASK;
  pg.set(prefix, pos); pos += prefix.length;
  let total = prefix.length;
  for (const e of entries) {
    const full = new Uint8Array(e.bytes.length + (leaf ? 4 : 8));
    full.set(e.bytes);
    let o = e.bytes.length;
    full[o] = (e.page >> 16) & 0xff; full[o + 1] = (e.page >> 8) & 0xff; full[o + 2] = e.page & 0xff; full[o + 3] = e.row;
    if (!leaf) { o += 4; full[o] = (e.sub >>> 24) & 0xff; full[o + 1] = (e.sub >> 16) & 0xff; full[o + 2] = (e.sub >> 8) & 0xff; full[o + 3] = e.sub & 0xff; }
    const part = full.subarray(prefix.length);
    if (pos + part.length > PAGE_SIZE) throw new JetError("Page d'index trop pleine");
    pg.set(part, pos); pos += part.length;
    total += part.length;
    pg[maskPos + (total >> 3)] |= 1 << (total & 7);
  }
  if (total >= F.SIZE_INDEX_ENTRY_MASK * 8) throw new JetError("Page d'index trop pleine");
  w16(pg, 2, PAGE_SIZE - pos);
  db.dirty = true;
}

function writeNodePage(db, pn, children, level, prev, next, tdef) {
  const entries = children.slice(0, -1).map(c => ({ bytes: c.last.bytes, page: c.last.page, row: c.last.row, sub: c.pageNum }));
  const tail = children[children.length - 1].pageNum;
  writeIndexPage(db, pn, { leaf: false, level, entries, prev, next, tail, tdef, prefix: new Uint8Array(0) });
}

// ------------------------------------------------------------------ opérations sur les lignes
Table.prototype._indexStates = function () {
  if (!this._idxStates) this._idxStates = this.indexDatas.map(idx => new IndexState(this, idx));
  return this._idxStates;
};

Table.prototype._writeTdefCounts = function () {
  const pg = this.db.page(this.pageNum);
  w32(pg, F.OFFSET_NUM_ROWS, this.rowCount);
  for (const idx of this.indexDatas) w32(pg, idx.uniqueOffset, idx.uniqueCount);
  this.db.dirty = true;
};

Table.prototype._entriesFor = function (values, page, row) {
  return this.indexDatas.map(idx => {
    const b = idx.entryBytes(values);
    if (!b) return null;
    const nullEntry = idx.columns.every(({ col }) => col.type !== T.BOOLEAN && values[col.name] == null);
    return { bytes: b, page, row, nullEntry };
  });
};

Table.prototype._prepareValues = function (values) {
  const out = {};
  for (const c of this.columns) {
    let v = values[c.name];
    if (v === undefined) v = null;
    if (c.type === T.BOOLEAN) v = !!v;
    else if (v !== null) {
      switch (c.type) {
        case T.LONG: case T.INT: case T.BYTE: v = Number(v) | 0; break;
        case T.MONEY: v = BigInt(v); break;
        case T.DOUBLE: case T.DATE: case T.FLOAT: v = Number(v); break;
        case T.TEXT: case T.MEMO: v = String(v); break;
      }
    }
    out[c.name] = v;
  }
  return out;
};

/** Ajoute une ligne ; renvoie {page,row}. */
Table.prototype.insertRow = function (values) {
  const v = this._prepareValues(values);
  const states = this._indexStates();
  const bytes = this._createRow(v);
  let p = this._findFreeDataPage(bytes.length, this.ownedPages, this.freeSpacePages, false);
  if (p < 0) p = this._newDataPage(this.ownedPages, this.freeSpacePages, false);
  const pg = this.db.page(p);
  const rn = rowsOnPage(pg);
  const entries = this._entriesFor(v, p, rn);
  entries.forEach((e, i) => { if (e) states[i].add(e); });
  addDataPageRow(pg, bytes, 0);
  for (const s of states) s.flush();
  this.rowCount++;
  this._writeTdefCounts();
  this.db.dirty = true;
  return { page: p, row: rn };
};

/** Remplace les valeurs d'une ligne existante (toutes les colonnes). */
Table.prototype.updateRow = function (page, row, values) {
  const old = this.readRow(page, row);
  if (!old) throw new JetError('Ligne supprimée');
  const v = this._prepareValues(values);
  const states = this._indexStates();
  // garder les octets d'origine des colonnes variables inchangées (dont les pointeurs mémo/OLE)
  const keep = {};
  for (const c of this.varColumns) {
    if (!(c.name in old.rawVar)) continue;
    if (sameValue(old.values[c.name], v[c.name])) keep[c.name] = old.rawVar[c.name];
  }
  const loc = this._locate(page, row);
  const oldSize = loc.end - loc.start;
  const bytes = this._createRow(v, oldSize, keep);
  const oldE = this._entriesFor(old.values, page, row), newE = this._entriesFor(v, page, row);
  oldE.forEach((e, i) => {
    const n = newE[i];
    if (e && n && compareBytes(e.bytes, n.bytes) === 0) return;
    if (e) states[i].remove(e);
    if (n) states[i].add(n);
  });
  if (bytes.length <= oldSize) {
    this.db.page(loc.page).set(bytes, loc.start);
  } else {
    let p = this._findFreeDataPage(bytes.length, this.ownedPages, this.freeSpacePages, false);
    if (p < 0) p = this._newDataPage(this.ownedPages, this.freeSpacePages, false);
    const pg = this.db.page(p);
    const rn = addDataPageRow(pg, bytes, DELETED_ROW_MASK);
    const hp = this.db.page(page);
    const hs = rowStart(hp, row), he = rowEnd(hp, row);
    hp[hs] = rn; w24(hp, hs + 1, p);
    hp.fill(0, hs + 4, he);
    const so = F.OFFSET_ROW_START + 2 * row;
    w16(hp, so, u16(hp, so) | OVERFLOW_ROW_MASK);
  }
  for (const s of states) s.flush();
  this._writeTdefCounts();
  this.db.dirty = true;
};

Table.prototype.deleteRow = function (page, row) {
  const old = this.readRow(page, row);
  if (!old) return;
  const states = this._indexStates();
  const pg = this.db.page(page);
  const so = F.OFFSET_ROW_START + 2 * row;
  w16(pg, so, u16(pg, so) | DELETED_ROW_MASK | OVERFLOW_ROW_MASK);
  this._entriesFor(old.values, page, row).forEach((e, i) => { if (e) states[i].remove(e); });
  for (const s of states) s.flush();
  this.rowCount--;
  this._writeTdefCounts();
  this.db.dirty = true;
};

function sameValue(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (a instanceof Uint8Array && b instanceof Uint8Array) return a.length === b.length && a.every((x, i) => x === b[i]);
  return typeof a === typeof b && a === b;
}

/** Vérifie la cohérence des index d'une table (tests). */
Table.prototype.checkIndexes = function () {
  const rows = this.allRows();
  const problems = [];
  for (const idx of this.indexDatas) {
    const mine = rows.map(r => ({ bytes: idx.entryBytes(r.values), page: r.page, row: r.row })).filter(e => e.bytes).sort(cmpEntry);
    let tree;
    try { tree = this.readIndexTree(idx); } catch (e) { problems.push(idx.names[0] + ': ' + e.message); continue; }
    const leaves = tree.pages.filter(p => p.leaf);
    const theirs = leaves.flatMap(p => p.entries);
    if (mine.length !== theirs.length || mine.some((e, i) => cmpEntry(e, theirs[i]) !== 0)) { problems.push(`${idx.names[0]}: ${mine.length} lignes / ${theirs.length} entrées`); continue; }
    // chaînage et clés des nœuds
    for (let i = 0; i < leaves.length; i++) {
      const pv = i ? leaves[i - 1].pageNum : 0, nx = i < leaves.length - 1 ? leaves[i + 1].pageNum : 0;
      if (leaves.length > 1 && (leaves[i].prev !== pv || leaves[i].next !== nx)) problems.push(`${idx.names[0]}: chaînage page ${leaves[i].pageNum}`);
    }
    for (const p of tree.pages) {
      if (p.leaf) continue;
      for (const e of p.entries) {
        const child = tree.pages.find(x => x.pageNum === e.sub);
        const last = lastLeafEntry(tree, child);
        if (!last || cmpEntry(last, e) !== 0) problems.push(`${idx.names[0]}: clé du nœud ${p.pageNum} → ${e.sub}`);
      }
    }
    if (!idx.owned.has(idx.rootPage) && idx.owned.pages.size) { /* Money ne range pas toujours la racine dans la carte */ }
  }
  return problems;
};

function lastLeafEntry(tree, page) {
  while (page && !page.leaf) {
    const sub = page.childTail || page.entries[page.entries.length - 1]?.sub;
    page = tree.pages.find(x => x.pageNum === sub);
  }
  return page ? page.entries[page.entries.length - 1] : null;
}

export { JetDb, Table, T, JetError, BadPasswordError };
