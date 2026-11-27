// Moteur de lecture/écriture des bases Jet 4 / MSISAM (fichiers Microsoft Money .mny).
// Inspiré de la bibliothèque Java Jackcess (Apache 2.0), réécrit en JavaScript.

import { rc4, md5, sha1 } from './crypto.js';
import { encodeTextIndex } from './textindex.js';

export const PAGE_SIZE = 4096;

export const T = {
  BOOLEAN: 1, BYTE: 2, INT: 3, LONG: 4, MONEY: 5, FLOAT: 6, DOUBLE: 7, DATE: 8,
  BINARY: 9, TEXT: 10, OLE: 11, MEMO: 12, GUID: 15, NUMERIC: 16,
};
const FIXED_SIZE = { 1: 0, 2: 1, 3: 2, 4: 4, 5: 8, 6: 4, 7: 8, 8: 8, 15: 16, 16: 17 };

const PT_DATA = 0x01, PT_TDEF = 0x02, PT_INDEX_NODE = 0x03, PT_INDEX_LEAF = 0x04, PT_USAGE_MAP = 0x05;

// --- constantes du format Jet 4 -------------------------------------------------
const F = {
  OFFSET_MASKED_HEADER: 24, OFFSET_NEXT_TDEF: 4, OFFSET_NUM_ROWS: 16, OFFSET_NEXT_AUTO: 20,
  OFFSET_TABLE_TYPE: 40, OFFSET_MAX_COLS: 41, OFFSET_NUM_VAR_COLS: 43, OFFSET_NUM_COLS: 45,
  OFFSET_NUM_INDEX_SLOTS: 47, OFFSET_NUM_INDEXES: 51, OFFSET_OWNED_PAGES: 55, OFFSET_FREE_SPACE_PAGES: 59,
  OFFSET_INDEX_DEF_BLOCK: 63, SIZE_INDEX_DEFINITION: 12, SIZE_COLUMN_HEADER: 25,
  OFFSET_ROW_START: 14, OFFSET_USAGE_MAP_START: 5, OFFSET_USAGE_MAP_PAGE_DATA: 4,
  OFFSET_REFERENCE_MAP_PAGE_NUMBERS: 1, OFFSET_FREE_SPACE: 2, OFFSET_NUM_ROWS_ON_DATA_PAGE: 12,
  MAX_NUM_ROWS_ON_DATA_PAGE: 255, MAX_ROW_SIZE: 4060, DATA_PAGE_INITIAL_FREE_SPACE: PAGE_SIZE - 14,
  OFFSET_INDEX_COMPRESSED_BYTE_COUNT: 24, OFFSET_INDEX_LEVEL: 26, OFFSET_INDEX_ENTRY_MASK: 27,
  OFFSET_PREV_INDEX_PAGE: 12, OFFSET_NEXT_INDEX_PAGE: 16, OFFSET_CHILD_TAIL_INDEX_PAGE: 20,
  SIZE_INDEX_ENTRY_MASK: 453, SIZE_LONG_VALUE_DEF: 12, MAX_INLINE_LONG_VALUE_SIZE: 64,
  MAX_LONG_VALUE_ROW_SIZE: 4076, MAX_COMPRESSED_UNICODE_SIZE: 1024,
};
const MAX_PAGE_ENTRY_SIZE = Math.min(PAGE_SIZE - (F.OFFSET_INDEX_ENTRY_MASK + F.SIZE_INDEX_ENTRY_MASK), F.SIZE_INDEX_ENTRY_MASK * 8);

const HEADER_MASK = new Uint8Array([
  0xB5, 0x6F, 0x03, 0x62, 0x61, 0x08, 0xC2, 0x55, 0xEB, 0xA9, 0x67, 0x72, 0x43, 0x3F, 0x00, 0x9C, 0x7A, 0x9F,
  0x90, 0xFF, 0x80, 0x9A, 0x31, 0xC5, 0x79, 0xBA, 0xED, 0x30, 0xBC, 0xDF, 0xCC, 0x9D, 0x63, 0xD9, 0xE4, 0xC3,
  0x7B, 0x42, 0xFB, 0x8A, 0xBC, 0x4E, 0x86, 0xFB, 0xEC, 0x37, 0x5D, 0x44, 0x9C, 0xFA, 0xC6, 0x5E, 0x28, 0xE6,
  0x13, 0xB6, 0x8A, 0x60, 0x54, 0x94, 0x7B, 0x36, 0xF5, 0x72, 0xDF, 0xB1, 0x77, 0xF4, 0x13, 0x43, 0xCF, 0xAF,
  0xB1, 0x33, 0x34, 0x61, 0x79, 0x5B, 0x92, 0xB5, 0x7C, 0x2A, 0x05, 0xF1, 0x7C, 0x99, 0x01, 0x1B, 0x98, 0xFD,
  0x12, 0x4F, 0x4A, 0x94, 0x6C, 0x3E, 0x60, 0x26, 0x5F, 0x95, 0xF8, 0xD0, 0x89, 0x24, 0x85, 0x67, 0xC6, 0x1F,
  0x27, 0x44, 0xD2, 0xEE, 0xCF, 0x65, 0xED, 0xFF, 0x07, 0xC7, 0x46, 0xA1, 0x78, 0x16, 0x0C, 0xED, 0xE9, 0x2D,
  0x62, 0xD4]);

const DELETED_ROW_MASK = 0x8000, OVERFLOW_ROW_MASK = 0x4000, OFFSET_MASK = 0x1fff;
const LV_THIS_PAGE = 0x80, LV_OTHER_PAGE = 0x40, LV_OTHER_PAGES = 0x00;

export class JetError extends Error {}
export class BadPasswordError extends JetError {
  constructor() { super('Mot de passe incorrect'); }
}

// --- utilitaires octets ---------------------------------------------------------
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const i16 = (b, o) => (u16(b, o) << 16) >> 16;
const i32 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const w16 = (b, o, v) => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; };
const w32 = (b, o, v) => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; b[o + 2] = (v >> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff; };
const w24 = (b, o, v) => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; b[o + 2] = (v >> 16) & 0xff; };

function concat(...arrs) {
  let n = 0; for (const a of arrs) n += a.length;
  const out = new Uint8Array(n); let p = 0;
  for (const a of arrs) { out.set(a, p); p += a.length; }
  return out;
}

export function compareBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return a.length < b.length ? -1 : a.length > b.length ? 1 : 0;
}

function decodeUtf16(b, start = 0, end = b.length) {
  let s = '';
  for (let i = start; i + 1 < end; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
  return s;
}
function encodeUtf16(s) {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[i * 2] = c & 0xff; out[i * 2 + 1] = c >> 8; }
  return out;
}

export function decodeText(data) {
  if (data.length > 1 && data[0] === 0xff && data[1] === 0xfe) {
    let s = '', start = 2, compressed = true;
    const seg = (a, e) => {
      if (e <= a) return;
      if (compressed) for (let i = a; i < e; i++) s += String.fromCharCode(data[i]);
      else s += decodeUtf16(data, a, e);
    };
    let i = 2;
    for (; i < data.length; i++) {
      if (data[i] === 0) { seg(start, i); compressed = !compressed; start = i + 1; }
    }
    seg(start, i);
    return s;
  }
  return decodeUtf16(data);
}

function encodeText(s, compressible) {
  if (compressible && s.length > 2 && s.length <= F.MAX_COMPRESSED_UNICODE_SIZE) {
    let ok = true;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 1 || c > 0xff) { ok = false; break; } }
    if (ok) {
      const out = new Uint8Array(s.length + 2); out[0] = 0xff; out[1] = 0xfe;
      for (let i = 0; i < s.length; i++) out[i + 2] = s.charCodeAt(i);
      return out;
    }
  }
  return encodeUtf16(s);
}

function guidToBytes(g, littleEndian) {
  const m = /^\{?([0-9a-fA-F]{8})-([0-9a-fA-F]{4})-([0-9a-fA-F]{4})-([0-9a-fA-F]{4})-([0-9a-fA-F]{12})\}?$/.exec(g);
  if (!m) throw new JetError('GUID invalide : ' + g);
  const hex = m.slice(1).join('');
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = parseInt(hex.substr(i * 2, 2), 16);
  if (littleEndian) {
    b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse();
  }
  return b;
}
function bytesToGuid(src, littleEndian) {
  const b = Uint8Array.from(src);
  if (littleEndian) { b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse(); }
  const h = [...b].map(x => x.toString(16).padStart(2, '0').toUpperCase()).join('');
  return `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}}`;
}

const f64 = new DataView(new ArrayBuffer(8));
function readDouble(b, o) { for (let i = 0; i < 8; i++) f64.setUint8(i, b[o + i]); return f64.getFloat64(0, true); }
function doubleBytes(v, bigEndian) {
  f64.setFloat64(0, v, !bigEndian);
  const out = new Uint8Array(8); for (let i = 0; i < 8; i++) out[i] = f64.getUint8(i); return out;
}
function readInt64(b, o) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]);
  return BigInt.asIntN(64, v);
}
function int64Bytes(v, bigEndian) {
  let x = BigInt.asUintN(64, BigInt(v));
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) { out[bigEndian ? 7 - i : i] = Number(x & 0xffn); x >>= 8n; }
  return out;
}
function intBytes(v, n, bigEndian) {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) { out[bigEndian ? n - 1 - i : i] = (v >> (8 * i)) & 0xff; }
  return out;
}

// =================================================================================
export class JetDb {
  /** @param {Uint8Array} fileBytes contenu chiffré du fichier ; @param {string} password */
  constructor(fileBytes, password) {
    if (fileBytes.length % PAGE_SIZE !== 0) throw new JetError('Taille de fichier invalide');
    this.buf = Uint8Array.from(fileBytes);
    this.pageCount = this.buf.length / PAGE_SIZE;
    const engine = String.fromCharCode(...this.buf.subarray(4, 19));
    if (engine !== 'MSISAM Database') throw new JetError("Ce fichier n'est pas un fichier Money (MSISAM)");
    this._applyHeaderMask();
    this._initCodec(password);
    for (let p = 1; p <= Math.min(14, this.pageCount - 1); p++) this._cryptPage(p);
    this.dirty = false;
    this.tables = new Map();
    this.globalUsage = new UsageMap(this, 1, 0, true);
    this._loadCatalog();
  }

  page(n) {
    if (n <= 0 || n >= this.pageCount) throw new JetError('Numéro de page invalide ' + n);
    return this.buf.subarray(n * PAGE_SIZE, (n + 1) * PAGE_SIZE);
  }

  _applyHeaderMask() {
    for (let i = 0; i < HEADER_MASK.length; i++) this.buf[F.OFFSET_MASKED_HEADER + i] ^= HEADER_MASK[i];
  }

  _initCodec(password) {
    const h = this.buf;
    const flags = h[0x298];
    if ((flags & 0x6) === 0) throw new JetError('Ancien format de chiffrement Money non géré');
    const salt = h.slice(0x72, 0x72 + 8);
    const pwd = new Uint8Array(0x28);
    pwd.set(encodeUtf16((password || '').toUpperCase()).subarray(0, 0x28));
    let digest = (flags & 0x20) ? sha1(pwd) : md5(pwd);
    digest = digest.slice(0, 16);
    const check = h.slice(0x2e9 + h[0x72], 0x2e9 + h[0x72] + 4);
    if (check.some(x => x !== 0)) {
      const dec = rc4(concat(digest, salt), check);
      for (let i = 0; i < 4; i++) if (dec[i] !== salt[i]) throw new BadPasswordError();
    }
    this._baseHash = concat(digest, salt.slice(0, 4));
  }

  _cryptPage(p) {
    const key = Uint8Array.from(this._baseHash);
    const pn = intBytes(p, 4, false);
    for (let i = 0; i < 4; i++) key[16 + i] = pn[i] ^ this._baseHash[16 + i];
    const pg = this.page(p);
    pg.set(rc4(key, pg));
  }

  /** Contenu du fichier prêt à être enregistré (re-chiffré). */
  toFileBytes() {
    const saved = Uint8Array.from(this.buf);
    try {
      this._applyHeaderMask();
      for (let p = 1; p <= Math.min(14, this.pageCount - 1); p++) this._cryptPage(p);
      return this.buf.slice(0, this.pageCount * PAGE_SIZE);
    } finally {
      this.buf = saved;
    }
  }

  allocatePage() {
    const n = this.pageCount;
    if ((n + 1) * PAGE_SIZE > this.buf.length) {
      const nb = new Uint8Array(Math.max((n + 1) * PAGE_SIZE, this.buf.length + 64 * PAGE_SIZE));
      nb.set(this.buf);
      this.buf = nb;
    }
    this.buf.fill(0, n * PAGE_SIZE, (n + 1) * PAGE_SIZE);
    this.pageCount = n + 1;
    this.globalUsage.remove(n, true);
    this.dirty = true;
    return n;
  }

  deallocatePage(n) {
    const pg = this.page(n);
    pg.fill(0, 0, 4);
    this.globalUsage.add(n, true);
    this.dirty = true;
  }

  _loadCatalog() {
    const sys = new Table(this, 2, 'MSysObjects');
    this.sysObjects = sys;
    for (const r of sys.rows()) {
      const type = r.values.Type, name = r.values.Name, id = r.values.Id;
      if (type === 1 && name) this.tables.set(name, { page: id & 0xffffff, flags: r.values.Flags || 0 });
    }
  }

  tableNames() { return [...this.tables.keys()]; }

  table(name) {
    const e = this.tables.get(name);
    if (!e) return null;
    if (!e.table) e.table = new Table(this, e.page, name);
    return e.table;
  }
}

// =================================================================================
// Carte d'utilisation des pages (usage map)
class UsageMap {
  constructor(db, pageNum, rowNum, isGlobal) {
    this.db = db; this.pageNum = pageNum; this.rowNum = rowNum; this.isGlobal = isGlobal;
    const pg = db.page(pageNum);
    this.rowStart = rowStart(pg, rowNum);
    this.rowEnd = rowEnd(pg, rowNum);
    this.type = pg[this.rowStart];
    this.pages = new Set();
    if (this.type === 0) {
      this.startPage = i32(pg, this.rowStart + 1);
      this.maxInline = (this.rowEnd - (this.rowStart + F.OFFSET_USAGE_MAP_START)) * 8;
      this.endPage = this.startPage + this.maxInline;
      this._readBits(pg, this.rowStart + F.OFFSET_USAGE_MAP_START, this.rowEnd, this.startPage);
    } else if (this.type === 1) {
      this.perPage = (PAGE_SIZE - F.OFFSET_USAGE_MAP_PAGE_DATA) * 8;
      this.numUsagePages = Math.floor((this.rowEnd - this.rowStart - 1) / 4);
      this.startPage = 0;
      this.endPage = this.numUsagePages * this.perPage;
      for (let i = 0; i < this.numUsagePages; i++) {
        const mp = i32(pg, this.rowStart + F.OFFSET_REFERENCE_MAP_PAGE_NUMBERS + i * 4);
        if (mp > 0) {
          const mpg = db.page(mp);
          if (mpg[0] !== PT_USAGE_MAP) throw new JetError('Carte des pages invalide');
          this._readBits(mpg, F.OFFSET_USAGE_MAP_PAGE_DATA, PAGE_SIZE, this.perPage * i);
        }
      }
    } else throw new JetError('Type de carte des pages inconnu ' + this.type);
  }

  _readBits(b, from, to, base) {
    for (let o = from; o < to; o++) {
      const v = b[o];
      if (!v) continue;
      for (let i = 0; i < 8; i++) if (v & (1 << i)) this.pages.add(base + (o - from) * 8 + i);
    }
  }

  static fromRef(db, buf, off) {
    return new UsageMap(db, u24(buf, off + 1), buf[off], false);
  }

  has(p) { return this.pages.has(p); }
  sorted() { return [...this.pages].sort((a, b) => a - b); }

  add(p, force = false) { this._set(p, true, force); }
  remove(p, force = false) { this._set(p, false, force); }

  _set(p, on, force) {
    if (this.pages.has(p) === on && !force) throw new JetError(`Page ${p} déjà ${on ? 'ajoutée' : 'retirée'}`);
    if (p >= this.startPage && p < this.endPage) {
      let pg, base, idx;
      if (this.type === 0) {
        pg = this.db.page(this.pageNum); base = this.rowStart + F.OFFSET_USAGE_MAP_START; idx = p - this.startPage;
      } else {
        const i = Math.floor(p / this.perPage);
        const ptrOff = this.rowStart + F.OFFSET_REFERENCE_MAP_PAGE_NUMBERS + i * 4;
        let mp = i32(this.db.page(this.pageNum), ptrOff);
        if (mp <= 0) {
          if (!on && this.isGlobal && this._allocating) { (this._pending ||= []).push(p); return; }
          mp = this._newMapPage(i, ptrOff);
        }
        pg = this.db.page(mp); base = F.OFFSET_USAGE_MAP_PAGE_DATA; idx = p - i * this.perPage;
      }
      const o = base + (idx >> 3), m = 1 << (idx & 7);
      if (on) { pg[o] |= m; this.pages.add(p); } else { pg[o] &= ~m; this.pages.delete(p); }
      this.db.dirty = true;
      return;
    }
    // hors de la plage
    if (this.isGlobal) {
      if (on) return;              // une page libre hors carte est ignorée (comme Access)
      if (this.type === 0) { this._promoteGlobal(p); return; }
      return;                      // hors de la plage d'une carte globale par référence : rien à faire
    }
    if (!on) { if (force) return; throw new JetError('Page hors carte ' + p); }
    if (this.type === 0) {
      let first = p, last = p;
      if (this.pages.size) { const s = this.sorted(); first = Math.min(s[0], p); last = Math.max(s[s.length - 1], p); }
      first = Math.floor(first / 8) * 8;
      if (last - first + 1 < this.maxInline) { this._moveInline(first, p); return; }
      this._promoteInline(p);
      return;
    }
    throw new JetError('Page hors de la carte par référence ' + p);
  }

  _clearRow() {
    const pg = this.db.page(this.pageNum);
    pg.fill(0, this.rowStart + 1, this.rowEnd);
  }

  _moveInline(newStart, newPage) {
    const old = this.sorted();
    this._clearRow();
    const pg = this.db.page(this.pageNum);
    w32(pg, this.rowStart + 1, newStart);
    this.startPage = newStart; this.endPage = newStart + this.maxInline;
    this.pages.clear();
    for (const p of old) this._set(p, true, false);
    this._set(newPage, true, false);
  }

  _promoteInline(newPage) {
    const old = this.sorted();
    this._clearRow();
    const pg = this.db.page(this.pageNum);
    pg[this.rowStart] = 1;
    this.type = 1;
    this.perPage = (PAGE_SIZE - F.OFFSET_USAGE_MAP_PAGE_DATA) * 8;
    this.numUsagePages = Math.floor((this.rowEnd - this.rowStart - 1) / 4);
    this.startPage = 0; this.endPage = this.numUsagePages * this.perPage;
    this.pages.clear();
    for (const p of old) this._set(p, true, false);
    this._set(newPage, true, false);
  }

  _promoteGlobal(frontier) {
    // la carte globale (pages libres) passe en mode « référence »
    const free = this.sorted();
    this._clearRow();
    const pg = this.db.page(this.pageNum);
    pg[this.rowStart] = 1;
    this.type = 1;
    this.perPage = (PAGE_SIZE - F.OFFSET_USAGE_MAP_PAGE_DATA) * 8;
    this.numUsagePages = Math.floor((this.rowEnd - this.rowStart - 1) / 4);
    this.startPage = 0; this.endPage = this.numUsagePages * this.perPage;
    this.pages.clear();
    // les nouvelles pages de carte naissent « tout libre » : on marque utilisées toutes les pages
    // existantes jusqu'à la page en cours d'allocation, puis on remet les anciennes pages libres
    for (let p = 0; p <= frontier; p++) this._set(p, false, true);
    for (const p of free) if (p !== frontier) this._set(p, true, true);
  }

  _newMapPage(i, ptrOff) {
    this._allocating = true;
    let mp;
    try { mp = this.db.allocatePage(); } finally { this._allocating = false; }
    const pg = this.db.page(mp);
    pg[0] = PT_USAGE_MAP; pg[1] = 1;
    if (this.isGlobal) {
      pg.fill(0xff, F.OFFSET_USAGE_MAP_PAGE_DATA);
      for (let p = i * this.perPage; p < (i + 1) * this.perPage; p++) this.pages.add(p);
    }
    w32(this.db.page(this.pageNum), ptrOff, mp);
    const pending = this._pending || [];
    this._pending = null;
    for (const p of pending) this._set(p, false, true);
    return mp;
  }
}

function rowStart(pg, rowNum) { return u16(pg, F.OFFSET_ROW_START + 2 * rowNum) & OFFSET_MASK; }
function rowEnd(pg, rowNum) { return rowNum === 0 ? PAGE_SIZE : (u16(pg, F.OFFSET_ROW_START + 2 * (rowNum - 1)) & OFFSET_MASK); }
function rowsOnPage(pg) { return pg[0] === PT_DATA ? u16(pg, F.OFFSET_NUM_ROWS_ON_DATA_PAGE) : 0; }

// =================================================================================
class Column {
  constructor(table, buf, off, name) {
    this.table = table;
    this.name = name;
    this.type = buf[off];
    this.number = i16(buf, off + 5);
    this.varIndex = i16(buf, off + 7);
    this.id = i16(buf, off + 9);
    this.flags = buf[off + 15];
    this.extFlags = buf[off + 16];
    this.fixedOffset = i16(buf, off + 21);
    this.length = i16(buf, off + 23);
    this.variable = (this.flags & 0x01) === 0;
    this.autoNumber = (this.flags & (0x04 | 0x40)) !== 0;
    this.compressed = (this.extFlags & 0x01) !== 0;
    this.sortOrder = i16(buf, off + 11);
  }
  isLongValue() { return this.type === T.OLE || this.type === T.MEMO; }
  fixedSize() { return FIXED_SIZE[this.type] ?? this.length; }
}

// Encodage d'une valeur dans une ligne
function encodeValue(col, v, bigEndian = false) {
  switch (col.type) {
    case T.BYTE: return Uint8Array.of(v & 0xff);
    case T.INT: return intBytes(v, 2, bigEndian);
    case T.LONG: return intBytes(v, 4, bigEndian);
    case T.MONEY: return int64Bytes(v, bigEndian);
    case T.DOUBLE: case T.DATE: return doubleBytes(v, bigEndian);
    case T.FLOAT: { const dv = new DataView(new ArrayBuffer(4)); dv.setFloat32(0, v, !bigEndian); return new Uint8Array(dv.buffer); }
    case T.GUID: return guidToBytes(v, !bigEndian);
    case T.TEXT: return encodeText(String(v), col.compressed);
    case T.BINARY: return Uint8Array.from(v);
    default: throw new JetError('Type non géré en écriture : ' + col.type);
  }
}

function decodeValue(col, d) {
  switch (col.type) {
    case T.BYTE: return d[0];
    case T.INT: return i16(d, 0);
    case T.LONG: return i32(d, 0);
    case T.MONEY: return readInt64(d, 0);
    case T.DOUBLE: case T.DATE: return readDouble(d, 0);
    case T.FLOAT: { const dv = new DataView(d.buffer, d.byteOffset, 4); return dv.getFloat32(0, true); }
    case T.GUID: return bytesToGuid(d, true);
    case T.TEXT: return decodeText(d);
    case T.BINARY: case T.NUMERIC: return Uint8Array.from(d);
    default: return Uint8Array.from(d);
  }
}

// =================================================================================
class IndexData {
  constructor(table, number, uniqueCount, uniqueOffset) {
    this.table = table; this.number = number;
    this.uniqueCount = uniqueCount; this.uniqueOffset = uniqueOffset;
    this.columns = []; this.names = [];
  }
  read(buf, pos, columns) {
    pos += 4;
    for (let i = 0; i < 10; i++) {
      const cn = i16(buf, pos), fl = buf[pos + 2]; pos += 3;
      if (cn !== -1) {
        const col = columns.find(c => c.number === cn);
        if (!col) throw new JetError('Colonne d\'index introuvable');
        this.columns.push({ col, asc: (fl & 1) !== 0 });
      }
    }
    this.ownedRef = pos; pos += 4;
    this.rootPage = i32(buf, pos); pos += 4;
    pos += 4;
    this.flags = buf[pos]; pos += 1;
    pos += 5;
    return pos;
  }
  get unique() { return (this.flags & 0x01) !== 0; }
  get ignoreNulls() { return (this.flags & 0x02) !== 0; }

  /** Octets de clé d'index pour une ligne (null si ligne ignorée). */
  entryBytes(values) {
    const parts = [];
    let nulls = 0;
    for (const { col, asc } of this.columns) {
      const v = values[col.name];
      if (col.type === T.BOOLEAN) {
        parts.push(Uint8Array.of(0x7f), Uint8Array.of((v ? asc : !asc) ? 0x00 : 0xff));
        continue;
      }
      if (v === null || v === undefined) { nulls++; parts.push(Uint8Array.of(asc ? 0x00 : 0xff)); continue; }
      parts.push(Uint8Array.of(asc ? 0x7f : 0x80));
      parts.push(encodeIndexValue(col, v, asc));
    }
    if (this.ignoreNulls && nulls === this.columns.length) return null;
    let bytes = concat(...parts);
    if (bytes.length > 510) bytes = truncateEntry(bytes);
    return bytes;
  }
}

const KEY_DIGEST_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let reg = i << 8;
    for (let j = 0; j < 8; j++) reg = ((reg << 1) & 0xffff) ^ ((reg & 0x8000) ? 0x8005 : 0);
    t[i] = ((reg & 0xff) << 8) | (reg >>> 8);
  }
  return t;
})();
function truncateEntry(b) {
  let digest = 0;
  for (let i = 508; i < b.length - 1; i++) digest = ((digest >>> 8) ^ KEY_DIGEST_TABLE[digest & 0xff] ^ b[i]) & 0xffff;
  const t = b.slice(0, 510); t[508] = digest >>> 8; t[509] = digest & 0xff; return t;
}

function flip(b) { for (let i = 0; i < b.length; i++) b[i] = ~b[i] & 0xff; return b; }

function encodeIndexValue(col, v, asc) {
  switch (col.type) {
    case T.INT: case T.LONG: case T.MONEY: {
      const b = encodeValue(col, v, true);
      b[0] ^= 0x80;
      if (!asc) flip(b);
      return b;
    }
    case T.FLOAT: case T.DOUBLE: case T.DATE: {
      const b = encodeValue(col, v, true);
      const neg = (b[0] & 0x80) !== 0;
      if (!neg) b[0] ^= 0x80;
      if (neg === asc) flip(b);
      return b;
    }
    case T.BYTE: { const b = Uint8Array.of(v & 0xff); if (!asc) flip(b); return b; }
    case T.TEXT: case T.MEMO: return encodeTextIndex(String(v), asc);
    case T.GUID: return generalBinary(guidToBytes(v, false), asc);
    case T.BINARY: return generalBinary(Uint8Array.from(v), asc);
    default: throw new JetError('Index non géré pour le type ' + col.type);
  }
}

function generalBinary(val, asc) {
  const out = [];
  let pos = 0, seg = val.length;
  while (seg > 8) {
    const p = new Uint8Array(9); p.set(val.subarray(pos, pos + 8));
    if (!asc) flip(p.subarray(0, 8));
    p[8] = 9; out.push(p); pos += 8; seg -= 8;
  }
  if (seg > 0) {
    const p = new Uint8Array(9); p.set(val.subarray(pos, pos + seg)); p[8] = seg;
    if (!asc) flip(p);
    out.push(p);
  }
  return concat(...out);
}

// =================================================================================
export class Table {
  constructor(db, pageNum, name) {
    this.db = db; this.pageNum = pageNum; this.name = name;
    this._loadDef();
  }

  _loadDef() {
    const db = this.db;
    let first = db.page(this.pageNum);
    if (first[0] !== PT_TDEF) throw new JetError('Définition de table invalide : ' + this.name);
    this.tdefPages = [this.pageNum];
    let buf = Uint8Array.from(first);
    let next = i32(first, F.OFFSET_NEXT_TDEF);
    while (next !== 0) {
      this.tdefPages.push(next);
      const pg = db.page(next);
      buf = concat(buf, pg.subarray(8));
      next = i32(pg, F.OFFSET_NEXT_TDEF);
    }
    this.tdef = buf;
    this.rowCount = i32(buf, F.OFFSET_NUM_ROWS);
    this.maxCols = i16(buf, F.OFFSET_MAX_COLS);
    this.maxVarCols = i16(buf, F.OFFSET_NUM_VAR_COLS);
    const colCount = i16(buf, F.OFFSET_NUM_COLS);
    this.logicalIndexCount = i32(buf, F.OFFSET_NUM_INDEX_SLOTS);
    this.indexCount = i32(buf, F.OFFSET_NUM_INDEXES);
    this.ownedPages = UsageMap.fromRef(db, buf, F.OFFSET_OWNED_PAGES);
    this.freeSpacePages = UsageMap.fromRef(db, buf, F.OFFSET_FREE_SPACE_PAGES);
    this.indexDatas = [];
    for (let i = 0; i < this.indexCount; i++) {
      const off = F.OFFSET_INDEX_DEF_BLOCK + i * F.SIZE_INDEX_DEFINITION + 4;
      this.indexDatas.push(new IndexData(this, i, i32(buf, off), off));
    }
    const colOffset = F.OFFSET_INDEX_DEF_BLOCK + this.indexCount * F.SIZE_INDEX_DEFINITION;
    let pos = colOffset + colCount * F.SIZE_COLUMN_HEADER;
    const names = [];
    for (let i = 0; i < colCount; i++) { const n = u16(buf, pos); pos += 2; names.push(decodeUtf16(buf, pos, pos + n)); pos += n; }
    this.columns = [];
    for (let i = 0; i < colCount; i++) this.columns.push(new Column(this, buf, colOffset + i * F.SIZE_COLUMN_HEADER, names[i]));
    this.columns.sort((a, b) => a.number - b.number);
    this.columnsByName = new Map(this.columns.map(c => [c.name, c]));
    this.varColumns = this.columns.filter(c => c.variable).sort((a, b) => a.varIndex - b.varIndex);
    for (const idx of this.indexDatas) pos = idx.read(buf, pos, this.columns);
    this.indexes = [];
    for (let i = 0; i < this.logicalIndexCount; i++) {
      pos += 4;
      const number = i32(buf, pos), dataNum = i32(buf, pos + 4);
      const type = buf[pos + 4 + 4 + 1 + 4 + 4 + 2];
      this.indexes.push({ number, data: this.indexDatas[dataNum], type });
      pos += 4 + 4 + 1 + 4 + 4 + 1 + 1 + 1 + 4;
    }
    for (const ix of this.indexes) { const n = u16(buf, pos); pos += 2; ix.name = decodeUtf16(buf, pos, pos + n); pos += n; ix.data.names.push(ix.name); }
    // cartes de pages propres aux colonnes de type mémo/OLE
    this.colUsage = new Map();
    while (pos + 2 <= buf.length) {
      const cn = i16(buf, pos); pos += 2;
      if (cn === -1) break;
      try {
        const owned = UsageMap.fromRef(this.db, buf, pos), free = UsageMap.fromRef(this.db, buf, pos + 4);
        this.colUsage.set(cn, { owned, free });
      } catch (e) { /* carte illisible : on l'ignore */ }
      pos += 8;
    }
    for (const idx of this.indexDatas) idx.owned = UsageMap.fromRef(this.db, buf, idx.ownedRef);
  }

  column(name) { return this.columnsByName.get(name); }

  // ------------------------------------------------------------------ lecture
  *rows() {
    for (const p of this.ownedPages.sorted()) {
      if (p >= this.db.pageCount) continue;
      const pg = this.db.page(p);
      if (pg[0] !== PT_DATA || i32(pg, 4) !== this.pageNum) continue;
      const n = rowsOnPage(pg);
      for (let r = 0; r < n; r++) {
        const loc = u16(pg, F.OFFSET_ROW_START + 2 * r);
        if (loc & DELETED_ROW_MASK) continue;
        const row = this.readRow(p, r);
        if (row) yield row;
      }
    }
  }

  allRows() { return [...this.rows()]; }

  /** Position finale (après débordement) des données d'une ligne. */
  _locate(page, row) {
    let pg = this.db.page(page);
    let loc = u16(pg, F.OFFSET_ROW_START + 2 * row);
    if (loc & DELETED_ROW_MASK) return null;
    let guard = 0;
    while (loc & OVERFLOW_ROW_MASK) {
      const s = loc & OFFSET_MASK;
      const r2 = pg[s], p2 = u24(pg, s + 1);
      pg = this.db.page(p2);
      page = p2; row = r2;
      loc = u16(pg, F.OFFSET_ROW_START + 2 * row);
      if (++guard > 10) throw new JetError('Boucle de débordement');
    }
    return { page, row, start: loc & OFFSET_MASK, end: rowEnd(pg, row) };
  }

  readRow(page, row) {
    const loc = this._locate(page, row);
    if (!loc) return null;
    const pg = this.db.page(loc.page);
    const rb = pg.subarray(loc.start, loc.end);
    const values = {}, rawVar = {};
    const colCount = u16(rb, 0);
    const nmSize = (colCount + 7) >> 3;
    const nm = rb.subarray(rb.length - nmSize);
    const isNull = c => c.number >= colCount || (nm[c.number >> 3] & (1 << (c.number & 7))) === 0;
    for (const c of this.columns) {
      if (c.type === T.BOOLEAN) { values[c.name] = !isNull(c); continue; }
      if (isNull(c)) { values[c.name] = null; continue; }
      let data;
      if (!c.variable) {
        const s = 2 + c.fixedOffset;
        data = rb.subarray(s, s + c.fixedSize());
      } else {
        const op = rb.length - nmSize - 4 - c.varIndex * 2;
        const vs = i16(rb, op), ve = i16(rb, op - 2);
        data = rb.subarray(vs, ve);
        rawVar[c.name] = Uint8Array.from(data);
      }
      if (c.isLongValue()) {
        if (data.length === 0) { values[c.name] = null; continue; }
        const bytes = this._readLongValue(data);
        values[c.name] = c.type === T.MEMO ? (bytes.length ? decodeText(bytes) : '') : bytes;
      } else values[c.name] = decodeValue(c, data);
    }
    return { page, row, values, rawVar, size: loc.end - loc.start };
  }

  _readLongValue(def) {
    const lw = i32(def, 0);
    const length = lw & 0x3fffffff, type = (lw >>> 24) & 0xc0;
    if (type === LV_THIS_PAGE) return Uint8Array.from(def.subarray(12, 12 + length));
    let rn = def[4], pn = u24(def, 5);
    if (type === LV_OTHER_PAGE) {
      const pg = this.db.page(pn);
      const s = rowStart(pg, rn), e = rowEnd(pg, rn);
      return Uint8Array.from(pg.subarray(s, Math.min(e, s + length)));
    }
    const out = new Uint8Array(length);
    let rem = length, o = 0;
    while (rem > 0) {
      const pg = this.db.page(pn);
      const s = rowStart(pg, rn); let e = rowEnd(pg, rn);
      rn = pg[s]; pn = u24(pg, s + 1);
      let len = e - s - 4;
      if (len > rem) len = rem;
      out.set(pg.subarray(s + 4, s + 4 + len), o);
      o += len; rem -= len;
      if (len <= 0) break;
    }
    return out;
  }

  // ------------------------------------------------------------------ index (lecture)
  /** Lit toutes les entrées d'un index dans l'ordre, avec la structure des pages. */
  readIndexTree(idx) {
    const pages = [];
    const visit = (pn, level) => {
      const p = readIndexPage(this.db, pn);
      p.depth = level;
      pages.push(p);
      if (!p.leaf) {
        for (const e of p.entries) visit(e.sub, level + 1);
        if (p.childTail) visit(p.childTail, level + 1);
      }
      return p;
    };
    const root = visit(idx.rootPage, 0);
    return { root, pages };
  }

  indexEntries(idx) {
    const { pages } = this.readIndexTree(idx);
    // les pages feuilles dans l'ordre de l'arbre (parcours en profondeur)
    const out = [];
    for (const p of pages) if (p.leaf) for (const e of p.entries) out.push(e);
    return out;
  }
}

function readIndexPage(db, pn) {
  const b = db.page(pn);
  if (b[0] !== PT_INDEX_LEAF && b[0] !== PT_INDEX_NODE) throw new JetError(`Page ${pn} : page d'index attendue (type ${b[0]})`);
  const leaf = b[0] === PT_INDEX_LEAF;
  const prefixLen = u16(b, F.OFFSET_INDEX_COMPRESSED_BYTE_COUNT);
  const level = b[F.OFFSET_INDEX_LEVEL];
  const maskPos = F.OFFSET_INDEX_ENTRY_MASK, entryPos = maskPos + F.SIZE_INDEX_ENTRY_MASK;
  const entries = [];
  let lastStart = 0, prefix = null;
  for (let i = 0; i < F.SIZE_INDEX_ENTRY_MASK; i++) {
    const m = b[maskPos + i];
    if (!m) continue;
    for (let j = 0; j < 8; j++) {
      if (!(m & (1 << j))) continue;
      const len = i * 8 + j - lastStart;
      let raw = b.subarray(entryPos + lastStart, entryPos + lastStart + len);
      if (prefix) raw = concat(prefix, raw);
      const trail = leaf ? 4 : 8;
      const e = {
        bytes: Uint8Array.from(raw.subarray(0, raw.length - trail)),
        page: (raw[raw.length - trail] << 16) | (raw[raw.length - trail + 1] << 8) | raw[raw.length - trail + 2],
        row: raw[raw.length - trail + 3],
      };
      if (!leaf) { const o = raw.length - 4; e.sub = ((raw[o] << 24) | (raw[o + 1] << 16) | (raw[o + 2] << 8) | raw[o + 3]) >>> 0; }
      entries.push(e);
      if (entries.length === 1 && prefixLen > 0) prefix = Uint8Array.from(b.subarray(entryPos + lastStart, entryPos + lastStart + prefixLen));
      lastStart += len;
    }
  }
  return {
    pageNum: pn, leaf, level, prefixLen, entries,
    prev: i32(b, F.OFFSET_PREV_INDEX_PAGE), next: i32(b, F.OFFSET_NEXT_INDEX_PAGE), childTail: i32(b, F.OFFSET_CHILD_TAIL_INDEX_PAGE),
    freeSpace: u16(b, 2), tdef: i32(b, 4),
  };
}

export const _internal = { readIndexPage, encodeValue, decodeValue, rowStart, rowEnd, rowsOnPage, F, u16, i32, w16, w32, w24, concat, compareBytes, encodeText, MAX_PAGE_ENTRY_SIZE, PT_DATA, PT_INDEX_LEAF, PT_INDEX_NODE, DELETED_ROW_MASK, OVERFLOW_ROW_MASK, OFFSET_MASK, LV_THIS_PAGE, LV_OTHER_PAGE, encodeIndexValue };
