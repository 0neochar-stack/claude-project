// What is open right now, plus undo. Edits change S.p in place, then call commit().
import * as store from './store.js';
import { pref } from './store.js';
import { spb, clipBeats } from './model.js';

export const S = { side: '', mixer: false, vg: '', speed: 100, semis: 0, lyrics: false, auto: false, chord: 1, pad: 'kick', busy: '', p: null, tid: null, cid: null, tab: 'clip', panel: true, ppb: pref.get('ppb', 22), snap: pref.get('snap', 1), brush: 1, nlen: 0.5, oct: 4, undo: [], redo: [], last: '', saved: true };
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

// Computers get a side panel next to the timeline. Phones get a dialog.
export const wide = () => innerWidth >= 1000;
export function openSide(key, title, html) { const s = $('#side'); s.innerHTML = `<div class="dtop"><h2>${title}</h2><button class="ico" id="sclose" data-act="sideClose" aria-label="Close ${title.toLowerCase()}">${icon('x')}</button></div>${html}`; const was = S.side; S.side = key; document.body.classList.add('side'); if (was !== key) { s.scrollTop = 0; rail(); } return s; }
export function closeSide() { if (!S.side) return; S.side = ''; document.body.classList.remove('side'); $('#side').innerHTML = ''; rail(); $('#side').dispatchEvent(new Event('close')); }
const rail = () => { for (const b of document.querySelectorAll('#rail button')) b.setAttribute('aria-pressed', b.dataset.act === S.side); };

let tt;
// Sits inside an open dialog, because a dialog covers everything outside it
const T = $('#toast');
export function toast(msg, ms = 3600) { const t = T, d = $('#dlg'); (d.open ? d : document.body).append(t); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }

// iPhones before iOS 15.4 have no <dialog>, so stand in for the parts used here
if (!window.HTMLDialogElement?.prototype.showModal) {
  const d = $('#dlg'); document.documentElement.classList.add('plain-dlg'); let up = false;
  Object.defineProperty(d, 'open', { get: () => up, configurable: true });
  d.showModal = () => { up = true; d.setAttribute('open', ''); }; d.close = () => { if (!up) return; up = false; d.removeAttribute('open'); d.dispatchEvent(new Event('close')); };
  addEventListener('keydown', e => { if (e.key === 'Escape') d.close(); });
}
export function openDlg(title, html) { const d = $('#dlg'); d.classList.remove('big', 'home'); d.innerHTML = `<div class="dtop"><h2>${title}</h2><button class="ico" id="dclose" data-act="close" aria-label="Close">${icon('x')}</button></div>${html}`; if (!d.open) d.showModal(); return d; }
export const item = (a, ic, name, note = '', extra = '') => `<button class="item" id="it-${a}${extra.replace(/\W/g, '')}" data-act="${a}" ${extra}>${icon(ic)}<span><b>${name}</b>${note ? `<small>${note}</small>` : ''}</span></button>`;
export const micProblem = e => ({ NotAllowedError: "The microphone isn't allowed here. Allow it for this page and try again. The Claude phone app can't record, so open the page in Chrome or Safari.", NotFoundError: 'No microphone was found. Plug one in and try again.', NotReadableError: 'Another app is using the microphone. Close it and try again.' }[e.name] || "This browser can't record from the microphone.");

const P = {
  guitar: '<path d="m20.300 2.300 1.400 1.400-2 2 .3 1.300-5.100 5c.7 1.800.2 3.500-.9 4.300-.7.500-1.200.8-1.400 1.900-.3 2-2 3.500-4.600 3.300-2.800-.200-5.300-2.700-5.500-5.500C2.300 13.400 3.800 11.700 5.800 11.400c1.100-.2 1.400-.7 1.900-1.400.8-1.100 2.500-1.600 4.300-.9l5-5.100 1.300.3zM9.200 12.800a2 2 0 1 0 2 2 2 2 0 0 0-2-2z" fill-rule="evenodd"/>',
  mixer: '<path d="M5 3h2v8H5zM3.500 12h5v3h-5zM5 16h2v5H5zM11 3h2v3h-2zM9.500 7h5v3h-5zM11 11h2v10h-2zM17 3h2v10h-2zM15.500 14h5v3h-5zM17 18h2v3h-2z"/>', wall: '<path d="M3 3h5v5H3zM9.500 3h5v5h-5zM16 3h5v5h-5zM3 9.500h5v5H3zM16 9.500h5v5h-5zM3 16h5v5H3zM9.500 16h5v5h-5zM16 16h5v5h-5z"/><path d="M9.500 9.500h5v5h-5z" opacity=".45"/>',
  dice: '<path d="M4 4h16v16H4zm4 2.500A1.500 1.500 0 1 0 9.500 8 1.500 1.500 0 0 0 8 6.500zm8 0A1.500 1.500 0 1 0 17.500 8 1.500 1.500 0 0 0 16 6.500zm-4 4a1.500 1.500 0 1 0 1.500 1.500 1.500 1.500 0 0 0-1.500-1.500zm-4 4A1.500 1.500 0 1 0 9.500 16 1.500 1.500 0 0 0 8 14.500zm8 0a1.500 1.500 0 1 0 1.500 1.500 1.500 1.500 0 0 0-1.500-1.500z" fill-rule="evenodd"/>',
  clock: '<path d="M12 3a9 9 0 1 1-9 9h2.200A6.800 6.800 0 1 0 7 7.300L9.500 10H3V3.500l2.400 2.300A9 9 0 0 1 12 3zm-1 4.500h2v4.200l3 1.800-1 1.700-4-2.400z"/>', roller: '<path d="M4 3h13v2h3v7h-7v2h1v7h-4v-7h1v-4h7V7h-1v2H4z"/>',  auto: '<path d="M3 17.500 8.500 9l6 5L20 5l1.700 1.100L15 17.200l-6-5-4.300 6.500z"/><circle cx="8.700" cy="10.400" r="2.400"/><circle cx="14.800" cy="15.300" r="2.400"/>', x: '<path d="m6.400 5 5.600 5.600L17.600 5 19 6.400 13.400 12l5.600 5.600-1.400 1.400-5.600-5.600L6.400 19 5 17.600l5.600-5.600L5 6.400z"/>', tools: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM15.500 13h2v2.500H20v2h-2.500V20h-2v-2.500H13v-2h2.500z"/>', loops: '<path d="M3 5h8v6H3zM13 5h8v6h-8zM3 13h5v6H3zM10 13h11v6H10z"/>',
  text: '<path d="M4 5h16v2.200H4zM4 10h11v2.200H4zM4 15h16v2.200H4zM4 20h8v2H4z"/>', star: '<path d="m12 3 2.600 5.900 6.400.6-4.800 4.300 1.400 6.300L12 16.800 6.400 20.100l1.400-6.300L3 9.500l6.400-.6z"/>', tuner: '<path d="M12 4a10 10 0 0 1 10 10v3h-3v-3a7 7 0 0 0-14 0v3H2v-3A10 10 0 0 1 12 4zm-1 5h2l1 9a2 2 0 1 1-4 0z"/>', flag: '<path d="M5 3h13l-3 5 3 5H7v8H5z"/>', ear: '<path d="M4 10h3v4H4zM9 6h3v12H9zM14 3h3v18h-3zM19 9h3v6h-3z"/>',  play: '<path d="M7 4.5v15l12-7.5z"/>', pause: '<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>', rec: '<circle cx="12" cy="12" r="7"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  start: '<path d="M5 5h2.6v14H5zM19 5v14L8.5 12z"/>', loop: '<path d="M17 3.5 21 7l-4 3.5V8H8a4 4 0 0 0-4 4H2a6 6 0 0 1 6-6h9zM7 20.500 3 17l4-3.500V16h9a4 4 0 0 0 4-4h2a6 6 0 0 1-6 6H7z"/>',
  metro: '<path d="M9 3h6l4 18H5zM10.600 5 8.700 14H11l5-6.500L15 5zM8.200 16.200 7.500 19h9l-.7-2.800z" fill-rule="evenodd"/>', undo: '<path d="M9 5 3.500 9.800 9 14.500v-3.300h5.500a3.400 3.400 0 0 1 0 6.800H8v2.400h6.500a5.800 5.800 0 0 0 0-11.600H9z"/>',
  redo: '<path d="m15 5 5.500 4.800L15 14.500v-3.300H9.500a3.400 3.400 0 0 0 0 6.800H16v2.400H9.500a5.800 5.800 0 0 1 0-11.600H15z"/>', menu: '<path d="M4 6h16v2.200H4zM4 11h16v2.200H4zM4 16h16v2.200H4z"/>',
  mic: '<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11h2a4.500 4.500 0 0 0 9 0h2a6.500 6.500 0 0 1-5.500 6.400V21h-2v-3.600A6.500 6.500 0 0 1 5.500 11z"/>', drum: '<path d="M12 7c5 0 9 1.600 9 3.500v6c0 2-4 3.500-9 3.500s-9-1.500-9-3.500v-6C3 8.600 7 7 12 7zm0 2c-3.800 0-6.500 1-6.500 1.700s2.700 1.700 6.500 1.700 6.500-1 6.500-1.700S15.800 9 12 9zM3.500 3l6 3.500-1 1L3 4zM20.500 3l-6 3.500 1 1L21 4z" fill-rule="evenodd"/>',
  keys: '<path d="M3 5h18v14H3zm2 2v10h3v-5H7V7zm5 0v5H9v5h3.500v-5h-1V7zm5 0v5h-1v5H19V7h-2v5h-1V7z" fill-rule="evenodd"/>', bass: '<path d="M4 9h2v6H4zM8 5h2v14H8zM12 8h2v8h-2zM16 3h2v18h-2zM20 10h2v4h-2z"/>', file: '<path d="M11 3h2v9l3.500-3.500 1.400 1.400L12 15.800 6.100 9.900l1.400-1.400L11 12zM4 18h16v2.400H4z"/>',
  save: '<path d="M11 15.800V7L7.500 10.400 6.100 9 12 3l5.900 6-1.400 1.400L13 7v8.800zM4 18h16v2.400H4z"/>', cut: '<path d="M11 2h2v20h-2zM8.500 7v10L3 12zM15.500 7v10l5.500-5z"/>', copy: '<path d="M8 3h13v13h-4v5H3V8h5zm2 2v9h9V5zM8 10H5v9h10v-3H8z" fill-rule="evenodd"/>',
  bin: '<path d="M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7z"/>', down: '<path d="m5 8.500 7 7 7-7-1.600-1.600L12 12.300 6.600 6.900z"/>', plus: '<path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/>', minus: '<path d="M4 11h16v2H4z"/>',
};
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
