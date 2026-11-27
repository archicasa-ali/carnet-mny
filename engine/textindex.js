// Encodage des textes dans les index Jet (ordre de tri « General » ancien format).
// Traduction de GeneralLegacyIndexCodes (Jackcess, Apache 2.0).
import { CODES, EXT_CODES } from './codes_genleg.js';

const END_TEXT = 0x01, END_EXTRA_TEXT = 0x00;
const UNPRINTABLE_COUNT_START = 7, UNPRINTABLE_COUNT_MULTIPLIER = 4, UNPRINTABLE_OFFSET_FLAGS = 0x8000;
const UNPRINTABLE_MIDFIX = 0x06, INTERNATIONAL_EXTRA_PLACEHOLDER = 0x02;
const CRAZY_CODE_START = 0x80, CRAZY_CODE_1 = 0x02, CRAZY_CODE_2 = 0x03;
const CRAZY_CODES_SUFFIX_START = 0xff, CRAZY_CODES_SUFFIX_MIDFIX = 0x02, CRAZY_CODES_SUFFIX_SEPARATOR = 0xff;
const CRAZY_CODES_SUFFIX_REPEAT = 0x80, CRAZY_CODES_PER_SUFFIX_REPEAT = 7, CRAZY_CODES_UNPRINT_SUFFIX = 0xff;
const MAX_TEXT_INDEX_CHAR_LENGTH = 255;

function hexBytes(s, required) {
  if (s.length === 0) { if (required) throw new Error('codes vides'); return null; }
  if (s.length % 2) s = '0' + s;
  const b = new Array(s.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16);
  return b;
}

function parse(line) {
  const t = line[0];
  const parts = line.length > 1 ? line.slice(1).split(',') : [''];
  switch (t) {
    case 'S': return { t: 'S', inline: hexBytes(parts[0], true) };
    case 'I': return { t: 'I', inline: hexBytes(parts[0], true), extra: hexBytes(parts[1], true) };
    case 'U': return { t: 'U', unprint: hexBytes(parts[0], true) };
    case 'P': return { t: 'P', mod: hexBytes(parts[0], true)[0] };
    case 'Z': return { t: 'Z', inline: hexBytes(parts[0], true), extra: hexBytes(parts[1], false), crazy: parts[2] === '1' ? CRAZY_CODE_1 : CRAZY_CODE_2 };
    case 'G': return { t: 'G', inline: hexBytes(parts[0], true) };
    case 'X': return { t: 'X' };
    default: throw new Error('code inconnu ' + t);
  }
}

let base = null, ext = null;
function handler(c) {
  if (c <= 0xff) {
    if (!base) base = CODES.split('\n');
    if (typeof base[c] === 'string') base[c] = parse(base[c]);
    return base[c];
  }
  if (c >= 0xd800 && c <= 0xdfff) return { t: 'X' };
  if (!ext) ext = EXT_CODES.split('\n');
  const i = c < 0xd800 ? c - 0x100 : c - 0x100 - 0x800;
  if (typeof ext[i] === 'string') ext[i] = parse(ext[i]);
  return ext[i];
}

function trimTrailing(arr, min, max) {
  let i = arr.length - 1;
  while (i >= 0 && arr[i] >= min && arr[i] <= max) i--;
  arr.length = i + 1;
}

export function encodeTextIndex(value, asc) {
  let str = String(value);
  if (str.length > MAX_TEXT_INDEX_CHAR_LENGTH) str = str.slice(0, MAX_TEXT_INDEX_CHAR_LENGTH);
  str = str.replace(/ +$/, '');
  const out = [];
  let extra = null, extraChars = 0, extraPrefix = 0;
  let unprint = null, crazy = null;
  let charOffset = 0;
  for (let i = 0; i < str.length; i++) {
    const h = handler(str.charCodeAt(i));
    const cur = charOffset;
    if (h.inline) { out.push(...h.inline); charOffset++; }
    if (h.t === 'S') continue;
    const bytes = h.extra || null;
    const mod = h.mod || 0;
    if (bytes || mod) {
      if (!extra) extra = [];
      if (extraChars < cur) {
        const fill = cur - extraChars;
        for (let k = 0; k < fill; k++) extra.push(INTERNATIONAL_EXTRA_PLACEHOLDER);
        extraChars += fill;
      }
      if (bytes) { extra.push(...bytes); extraChars++; }
      else if (extra.length) extra[extra.length - 1] = (extra[extra.length - 1] + mod) & 0xff;
      else { extra.push(mod); extraPrefix = 1; }
    }
    if (h.unprint) {
      if (!unprint) unprint = [];
      let uo = cur;
      if (extra) uo = extra.length + (cur - extraChars) - extraPrefix;
      const off = (UNPRINTABLE_COUNT_START + UNPRINTABLE_COUNT_MULTIPLIER * uo) | UNPRINTABLE_OFFSET_FLAGS;
      unprint.push((off >> 8) & 0xff, off & 0xff, UNPRINTABLE_MIDFIX, ...h.unprint);
    }
    if (h.crazy) { if (!crazy) crazy = []; crazy.push(h.crazy); }
  }
  out.push(END_TEXT);
  let hasExtra = false;
  if (extra) { trimTrailing(extra, 0, INTERNATIONAL_EXTRA_PLACEHOLDER); hasExtra = extra.length > 0; }
  const hasUnprint = unprint !== null, hasCrazy = crazy !== null;
  if (hasExtra || hasUnprint || hasCrazy) {
    if (hasExtra) out.push(...extra);
    if (hasCrazy || hasUnprint) {
      out.push(END_TEXT, END_TEXT);
      if (hasCrazy) {
        const num = crazy.length;
        trimTrailing(crazy, CRAZY_CODE_2, CRAZY_CODE_2);
        if (crazy.length) {
          let curByte = CRAZY_CODE_START, idx = 0;
          for (const cb of crazy) {
            curByte |= (cb << ((2 - idx) * 2)) & 0xff;
            if (++idx === 3) { out.push(curByte); curByte = CRAZY_CODE_START; idx = 0; }
          }
          if (idx > 0) out.push(curByte);
        }
        const reps = Math.floor((num + CRAZY_CODES_PER_SUFFIX_REPEAT - 1) / CRAZY_CODES_PER_SUFFIX_REPEAT);
        out.push(CRAZY_CODES_SUFFIX_START, CRAZY_CODES_SUFFIX_MIDFIX);
        for (let k = 0; k < reps; k++) out.push(CRAZY_CODES_SUFFIX_REPEAT);
        out.push(CRAZY_CODES_SUFFIX_SEPARATOR);
        for (let k = 0; k < reps; k++) out.push(CRAZY_CODES_SUFFIX_REPEAT);
        if (hasUnprint) out.push(CRAZY_CODES_UNPRINT_SUFFIX);
      }
      if (hasUnprint) { out.push(END_TEXT, ...unprint); }
    }
  }
  if (!asc) {
    out.push(END_EXTRA_TEXT);
    for (let i = 0; i < out.length; i++) out[i] = ~out[i] & 0xff;
  }
  out.push(END_EXTRA_TEXT);
  return Uint8Array.from(out);
}
