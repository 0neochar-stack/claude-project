// What is open right now, plus undo. Edits change S.p in place, then call commit().
import * as store from './store.js';
import { pref } from './store.js';
import { spb, clipBeats } from './model.js';

export const S = { p: null, tid: null, cid: null, tab: 'clip', panel: true, ppb: pref.get('ppb', 22), snap: pref.get('snap', 1), brush: 1, nlen: 0.5, oct: 4, undo: [], redo: [], last: '', saved: true };
export const $ = s => document.querySelector(s);
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const track = () => S.p.tracks.find(t => t.id === S.tid) || null;
export const clip = () => track()?.clips.find(c => c.id === S.cid) || null;
export const snapTo = (b, s = S.snap) => (s ? Math.round(b / (s === 'bar' ? S.p.meter : s)) * (s === 'bar' ? S.p.meter : s) : b);
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const lenText = c => clock(clipBeats(S.p, c) * spb(S.p));

const subs = [];
export const onChange = f => subs.push(f);
export const emit = () => subs.forEach(f => f());

let timer, failed = false;
export async function saveNow() {
  clearTimeout(timer);
  if (!S.p || S.saved) return;
  S.saved = true;
  try { await store.putSong(JSON.parse(JSON.stringify(S.p))); failed = false; } catch { S.saved = false; if (!failed) toast('This browser is out of storage, so new changes are not being saved. Save a backup from the menu now.', 9000); failed = true; }
  showSaved();
}
function showSaved() { const e = $('#saved'); if (e) e.textContent = !store.durable ? 'Not saved: this browser blocks storage' : S.saved ? 'Saved on this device' : failed ? 'Not saved' : 'Saving'; }

export function commit(quiet) {
  const now = JSON.stringify(S.p);
  if (now !== S.last) {
    S.undo.push(S.last); if (S.undo.length > 120) S.undo.shift();
    S.redo.length = 0; S.p.updated = Date.now(); S.last = JSON.stringify(S.p); S.saved = false;
    clearTimeout(timer); timer = setTimeout(saveNow, 350); showSaved();
  }
  if (!quiet) emit();
}
export function step(from, to) {
  if (!from.length) return false;
  to.push(S.last); S.last = from.pop(); S.p = JSON.parse(S.last); S.saved = false;
  clearTimeout(timer); timer = setTimeout(saveNow, 350); emit(); return true;
}
export function setSong(p) {
  S.p = p; S.last = JSON.stringify(p); S.undo = []; S.redo = []; S.cid = null; S.tid = p.tracks[0]?.id || null; S.tab = 'clip'; S.saved = false;
  pref.set('song', p.id); emit(); return saveNow();
}

let tt;
export function toast(msg, ms = 3600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }

const P = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', pause: '<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>', rec: '<circle cx="12" cy="12" r="7"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  start: '<path d="M5 5h2.6v14H5zM19 5v14L8.5 12z"/>', loop: '<path d="M17 3.5 21 7l-4 3.5V8H8a4 4 0 0 0-4 4H2a6 6 0 0 1 6-6h9zM7 20.500 3 17l4-3.500V16h9a4 4 0 0 0 4-4h2a6 6 0 0 1-6 6H7z"/>',
  metro: '<path d="M9 3h6l4 18H5zM10.600 5 8.700 14H11l5-6.500L15 5zM8.200 16.200 7.500 19h9l-.7-2.800z" fill-rule="evenodd"/>', undo: '<path d="M9 5 3.500 9.800 9 14.500v-3.300h5.500a3.400 3.400 0 0 1 0 6.800H8v2.400h6.500a5.800 5.800 0 0 0 0-11.600H9z"/>',
  redo: '<path d="m15 5 5.500 4.800L15 14.500v-3.300H9.500a3.400 3.400 0 0 0 0 6.800H16v2.400H9.500a5.800 5.800 0 0 1 0-11.600H15z"/>', menu: '<path d="M4 6h16v2.200H4zM4 11h16v2.200H4zM4 16h16v2.200H4z"/>',
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11h2a4.500 4.500 0 0 0 9 0h2a6.500 6.500 0 0 1-5.500 6.400V21h-2v-3.600A6.500 6.500 0 0 1 5.500 11z"/>', drum: '<path d="M12 7c5 0 9 1.600 9 3.500v6c0 2-4 3.500-9 3.500s-9-1.500-9-3.500v-6C3 8.600 7 7 12 7zm0 2c-3.800 0-6.500 1-6.500 1.700s2.700 1.700 6.500 1.700 6.500-1 6.500-1.700S15.800 9 12 9zM3.500 3l6 3.500-1 1L3 4zM20.500 3l-6 3.500 1 1L21 4z" fill-rule="evenodd"/>',
  keys: '<path d="M3 5h18v14H3zm2 2v10h3v-5H7V7zm5 0v5H9v5h3.500v-5h-1V7zm5 0v5h-1v5H19V7h-2v5h-1V7z" fill-rule="evenodd"/>', bass: '<path d="M4 9h2v6H4zM8 5h2v14H8zM12 8h2v8h-2zM16 3h2v18h-2zM20 10h2v4h-2z"/>', file: '<path d="M11 3h2v9l3.500-3.500 1.400 1.400L12 15.800 6.100 9.900l1.400-1.400L11 12zM4 18h16v2.400H4z"/>',
  save: '<path d="M11 15.800V7L7.500 10.400 6.100 9 12 3l5.900 6-1.400 1.400L13 7v8.800zM4 18h16v2.400H4z"/>', cut: '<path d="M11 2h2v20h-2zM8.500 7v10L3 12zM15.500 7v10l5.500-5z"/>', copy: '<path d="M8 3h13v13h-4v5H3V8h5zm2 2v9h9V5zM8 10H5v9h10v-3H8z" fill-rule="evenodd"/>',
  bin: '<path d="M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z"/>', down: '<path d="m5 8.500 7 7 7-7-1.600-1.600L12 12.300 6.600 6.900z"/>', plus: '<path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/>', minus: '<path d="M4 11h16v2H4z"/>',
};
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
