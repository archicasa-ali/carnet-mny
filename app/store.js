// Stockage local sur l'iPhone (IndexedDB) : copie de travail du fichier, sauvegardes, réglages.

const DB_NAME = 'carnet-mny';
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('kv');
      d.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Stockage refusé'));
  }));
}
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const Store = {
  async get(key) { return tx('kv', 'readonly', s => req2p(s.get(key))); },
  async set(key, value) { return tx('kv', 'readwrite', s => { s.put(value, key); }); },
  async del(key) { return tx('kv', 'readwrite', s => { s.delete(key); }); },

  /** Fichier courant : { name, bytes, importedAt, savedAt, exportedAt, dirty } */
  async current() { return this.get('current'); },
  async saveCurrent(info) { return this.set('current', info); },

  async addBackup(name, bytes, reason) {
    await tx('backups', 'readwrite', s => { s.add({ name, bytes, date: Date.now(), reason, size: bytes.length }); });
    const all = await this.backups();
    for (const b of all.slice(15)) await this.deleteBackup(b.id);
  },
  async backups() {
    const all = await tx('backups', 'readonly', s => req2p(s.getAll()));
    return (all || []).sort((a, b) => b.date - a.date);
  },
  async backup(id) { return tx('backups', 'readonly', s => req2p(s.get(id))); },
  async deleteBackup(id) { return tx('backups', 'readwrite', s => { s.delete(id); }); },

  async persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* ignoré */ }
    return false;
  },
};
