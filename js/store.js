// Songs and audio, kept in this browser. Falls back to memory if storage is blocked.
const mem = { songs: new Map(), audio: new Map() };
let db = null;
export let durable = true;

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('spare-room', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('audio', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
});

export async function init() {
  try { db = await open(); navigator.storage?.persist?.().catch(() => {}); } catch { durable = false; }
}

function run(store, mode, fn) {
  if (!db) {
    const m = mem[store];
    return Promise.resolve(fn({ put: o => void m.set(o.id, o), get: k => m.get(k), getAll: () => [...m.values()], delete: k => void m.delete(k), getAllKeys: () => [...m.keys()] }));
  }
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode), rq = fn(tx.objectStore(store));
    tx.oncomplete = () => res(rq?.result); tx.onerror = tx.onabort = () => rej(tx.error || new Error('Storage is full'));
  });
}

export const putSong = p => run('songs', 'readwrite', s => s.put(p));
export const getSong = id => run('songs', 'readonly', s => s.get(id));
export const allSongs = async () => (await run('songs', 'readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
export const delSong = id => run('songs', 'readwrite', s => s.delete(id));
export const putAudio = a => run('audio', 'readwrite', s => s.put(a));
export const getAudio = id => run('audio', 'readonly', s => s.get(id));

export const audioIds = p => new Set(p.tracks.flatMap(t => [t.sample?.id, ...Object.values(t.pads || {}), ...t.clips.flatMap(c => [c.audioId, c.dry])]).filter(Boolean));

// Drops recordings that no saved song uses any more.
export async function sweep(keep = []) {
  const used = new Set(keep);
  for (const p of await allSongs()) for (const id of audioIds(p)) used.add(id);
  for (const id of await run('audio', 'readonly', s => s.getAllKeys())) if (!used.has(id)) await run('audio', 'readwrite', s => s.delete(id));
}

export const pref = {
  get(k, d) { try { const v = localStorage.getItem('sr:' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
