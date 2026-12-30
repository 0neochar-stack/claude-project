// Songs and audio, kept in this browser. Falls back to memory if storage is blocked.
const mem = { songs: new Map(), audio: new Map(), versions: new Map() };
let db = null, vdb = null; // versions live in a database of their own, so an old tab can never block an upgrade
export let durable = true;

const open = (name, stores) => new Promise((res, rej) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => { for (const s of stores) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
});

export async function init() {
  try { db = await open('spare-room', ['songs', 'audio']); vdb = await open('spare-room-versions', ['versions']).catch(() => null); navigator.storage?.persist?.().catch(() => {}); } catch { durable = false; }
}

function run(store, mode, fn) {
  const base = store === 'versions' ? vdb : db;
  if (!base) {
    const m = mem[store];
    return Promise.resolve(fn({ put: o => void m.set(o.id, o), get: k => m.get(k), getAll: () => [...m.values()], delete: k => void m.delete(k), getAllKeys: () => [...m.keys()] }));
  }
  return new Promise((res, rej) => {
    const tx = base.transaction(store, mode), rq = fn(tx.objectStore(store));
    tx.oncomplete = () => res(rq?.result); tx.onerror = tx.onabort = () => rej(tx.error || new Error('Storage is full'));
  });
}

export const putSong = p => run('songs', 'readwrite', s => s.put(p));
export const getSong = id => run('songs', 'readonly', s => s.get(id));
export const allSongs = async () => (await run('songs', 'readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
export const delSong = async id => { await run('songs', 'readwrite', s => s.delete(id)); for (const v of await versionsOf(id)) await delVersion(v.id); };

/* ---------- versions: earlier states of a song, newest first ---------- */
export const versionsOf = async id => (await run('versions', 'readonly', s => s.getAll())).filter(v => v.song === id).sort((a, b) => b.at - a.at);
export const delVersion = id => run('versions', 'readwrite', s => s.delete(id));
const gist = p => JSON.stringify({ ...p, updated: 0, loop: 0 });
// Skips a copy that matches the last one, and lets go of the oldest automatic ones
export async function addVersion(p, name = '') {
  const all = await versionsOf(p.id); if (!name && all[0] && gist(all[0].data) === gist(p)) return false;
  await run('versions', 'readwrite', s => s.put({ id: p.id + '-' + Date.now().toString(36), song: p.id, at: Date.now(), name, data: JSON.parse(JSON.stringify(p)) }));
  for (const v of all.filter(v => !v.name).slice(19)) await delVersion(v.id); return true;
}
export const putAudio = a => run('audio', 'readwrite', s => s.put(a));
export const getAudio = id => run('audio', 'readonly', s => s.get(id));

export const audioIds = p => new Set(p.tracks.flatMap(t => [t.sample?.id, ...Object.values(t.pads || {}), ...t.clips.flatMap(c => [c.audioId, c.dry, ...(c.takes || []).map(k => k.id)])]).filter(Boolean));

// Drops recordings that no saved song uses any more.
export async function sweep(keep = []) {
  const used = new Set(keep);
  for (const p of await allSongs()) for (const id of audioIds(p)) used.add(id);
  for (const v of await run('versions', 'readonly', s => s.getAll())) for (const id of audioIds(v.data)) used.add(id);
  for (const id of await run('audio', 'readonly', s => s.getAllKeys())) if (!used.has(id)) await run('audio', 'readwrite', s => s.delete(id));
}

export const pref = {
  get(k, d) { try { const v = localStorage.getItem('sr:' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
