// The arrangement: track heads, clips, ruler and playhead.
import { S, $, esc, icon, clip, commit, emit, snapTo, wide } from './state.js';
import { knob } from './knob.js';
import { pref } from './store.js';
import { autoAt, beatClip, clipBeats, collect, noteClip, songEnd, spb } from './model.js';
import { PEAK_RATE } from './dsp.js';
import * as audio from './audio.js';

let E; // engine
const tl = () => $('#tl');
export const headW = () => (innerWidth < 620 ? 116 : wide() ? 244 : 190);
export const badge = t => icon(t.icon || { audio: 'mic', drums: 'drum', synth: t.inst === 'sample' ? 'file' : ['sub', 'bass808', 'reese'].includes(t.inst) ? 'bass' : 'keys' }[t.type]);
export const panText = v => (Math.abs(v) < 0.02 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'left' : 'right'}`);
export const totalBeats = () => Math.max(16 * S.p.meter, Math.ceil((songEnd(S.p) + 8 * S.p.meter) / S.p.meter) * S.p.meter);

export function wavePath(pk, from, dur, max = 1400) {
  const a = from * PEAK_RATE, n = Math.max(1, dur * PEAK_RATE), cols = Math.max(2, Math.min(max, Math.ceil(n))), top = [], bot = [];
  for (let i = 0; i < cols; i++) {
    let m = 0; for (let j = Math.floor(a + (i * n) / cols), e = Math.max(j + 1, Math.floor(a + ((i + 1) * n) / cols)); j < e; j++) if (pk[j] > m) m = pk[j];
    const x = ((i / (cols - 1)) * 1000).toFixed(1), h = Math.max(0.6, Math.sqrt(Math.min(1, m)) * 47);
    top.push(`${x} ${(50 - h).toFixed(1)}`); bot.push(`${x} ${(50 + h).toFixed(1)}`);
  }
  return `M${top.join('L')}L${bot.reverse().join('L')}Z`;
}

function picture(t, c) {
  const svg = (d, k) => `<svg class="pic ${k}" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  if (c.audioId) { const pk = audio.peaksFor(c.audioId); return pk ? svg(wavePath(pk, c.offset, c.dur), 'wave') : '<em>Audio missing on this device</em>'; }
  const ev = collect({ ...S.p, tracks: [{ ...t, clips: [c] }] }, c.start, c.start + c.len, true), x = b => (((b - c.start) / c.len) * 1000).toFixed(1);
  if (t.type === 'drums') { const y = { open: 12, hat: 24, perc: 36, rim: 46, clap: 56, snare: 66, tom: 78, kick: 90 }; return svg(ev.map(e => `M${x(e.beat)} ${y[e.pad]}h${Math.max(1.5, 110 / c.len).toFixed(1)}`).join(''), 'hits'); }
  const ms = ev.map(e => e.m), lo = Math.min(...ms), hi = Math.max(...ms, lo + 8);
  return svg(ev.map(e => `M${x(e.beat)} ${(88 - ((e.m - lo) / (hi - lo)) * 76).toFixed(1)}h${Math.max(2, (e.dur / spb(S.p) / c.len) * 1000 - 2).toFixed(1)}`).join(''), 'hits');
}

// The drawn volume line over a track. 8% margins keep the top and bottom points easy to grab.
const ay = v => 8 + (1 - v) * 84;
function autoHtml(t) {
  const W = totalBeats(), pts = t.auto || [], line = pts.length ? [[0, pts[0].v], ...pts.map(q => [q.b, q.v]), [W, pts[pts.length - 1].v]] : [[0, 1], [W, 1]];
  return `<svg viewBox="0 0 ${W} 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${line.map(([b, v]) => `${b.toFixed(3)},${ay(v).toFixed(1)}`).join(' ')}"/></svg>${pts.map((q, i) => `<i data-p="${i}" style="left:${q.b * S.ppb}px;top:${ay(q.v)}%"></i>`).join('')}`;
}

const clipHtml = (t, c) => `<div class="clip${c.id === S.cid ? ' sel' : ''}" data-c="${c.id}" tabindex="0" role="button" aria-label="${esc(c.name || t.name)} clip, bar ${Math.floor(c.start / S.p.meter) + 1}" style="left:${c.start * S.ppb}px;width:${Math.max(6, clipBeats(S.p, c) * S.ppb)}px">${picture(t, c)}<b>${esc(c.name || (t.type === 'audio' ? '' : t.name))}${c.tune ? ' · tuned' : ''}</b><i class="l"></i><i class="r"></i></div>`;

export function draw() {
  const p = S.p, W = totalBeats() * S.ppb, H = headW(), barPx = p.meter * S.ppb, every = [1, 2, 4, 8, 16, 32].find(n => n * barPx >= 44) || 64, el = tl(), sx = el.scrollLeft, sy = el.scrollTop;
  el.style.setProperty('--head', H + 'px'); el.style.setProperty('--bar', barPx + 'px'); el.style.setProperty('--beat', (S.ppb < 9 ? barPx : S.ppb) + 'px');
  let nums = ''; for (let b = 0; b * barPx < W; b += every) nums += `<span style="left:${b * barPx}px">${b + 1}</span>`;
  el.innerHTML = `<div class="sheet" style="width:${H + W}px">
    <div class="ruler${p.markers.length ? ' tall' : ''}"><div class="corner">${wide() ? `<button id="addtop" data-act="addMenu">${icon('plus')}Add track</button>` : ''}<button id="zout" data-act="zoom" data-v="0.75" aria-label="Zoom out">${icon('minus')}</button><button id="zin" data-act="zoom" data-v="1.333" aria-label="Zoom in">${icon('plus')}</button></div>
      <div class="nums" id="ruler">${nums}${p.markers.map((m, i) => `<button class="mark" id="mm-${i}" data-act="goto" data-b="${m.b}" style="left:${m.b * S.ppb}px">${esc(m.name)}</button>`).join('')}${p.loop.on ? `<div class="loop" id="loopbar" style="left:${p.loop.a * S.ppb}px;width:${(p.loop.b - p.loop.a) * S.ppb}px"><i class="l"></i><i class="r"></i></div>` : ''}</div></div>
    ${p.tracks.map(t => `<div class="row${t.id === S.tid ? ' on' : ''}${t.mute ? ' muted' : ''}" data-t="${t.id}" style="--c:${t.color};--c2:${t.color}4d">
      <div class="head"><span class="tile">${badge(t)}</span><button class="name" id="n-${t.id}" data-act="pick" title="${esc(t.name)}"><span>${esc(t.name)}</span></button>
        <div class="mix"><button id="m-${t.id}" data-act="mute" aria-pressed="${t.mute}" aria-label="Mute ${esc(t.name)}">M</button><button id="s-${t.id}" data-act="solo" aria-pressed="${t.solo}" aria-label="Solo ${esc(t.name)}">S</button><input type="range" id="v-${t.id}" data-vol min="0" max="1" step="0.01" value="${t.vol}" aria-label="${esc(t.name)} volume"></div>${wide() ? knob('hp-' + t.id, 'Pan', t.pan, -1, 1, 0.02, panText, { cls: 'sm', attrs: `data-pan aria-label="${esc(t.name)} pan"` }) : ''}
        <div class="meter" data-m="${t.id}"><i></i></div></div>
      <div class="lane">${t.clips.map(c => clipHtml(t, c)).join('')}${!t.clips.length ? `<p>${{ audio: t.icon === 'guitar' || t.icon === 'bass' ? 'Plug in and press record' : 'Press record to sing or play here', drums: 'Double-tap to add a beat', synth: 'Double-tap to add notes' }[t.type]}</p>` : ''}${S.auto && t.id === S.tid ? `<div class="auto">${autoHtml(t)}</div>` : ''}</div></div>`).join('')}
    <div class="adds"><div><button id="add-audio" data-act="add" data-kind="audio">${icon('mic')}Voice or instrument</button><button id="add-drums" data-act="add" data-kind="drums">${icon('drum')}Drums</button><button id="add-keys" data-act="add" data-kind="keys">${icon('keys')}Keys</button><button id="add-bass" data-act="add" data-kind="bass">${icon('bass')}Bass</button><button id="add-file" data-act="pickAudio">${icon('file')}Audio file</button><button id="add-loop" data-act="loops">${icon('loops')}Loops</button></div></div>
    <div id="ph"></div></div>`;
  el.scrollLeft = sx; el.scrollTop = sy; place(E.position());
}

export function place(beat) { const ph = $('#ph'); if (ph) ph.style.transform = `translateX(${headW() + Math.max(0, beat) * S.ppb}px)`; }
export function follow(beat) {
  const el = tl(), x = beat * S.ppb - el.scrollLeft, w = el.clientWidth - headW();
  if (x > w * 0.92 || x < 0) el.scrollLeft = Math.max(0, beat * S.ppb - w * 0.12);
}
export function zoom(f, at = null) {
  const el = tl(), H = headW(), px = at === null ? Math.min(el.clientWidth - H, Math.max(0, E.position() * S.ppb - el.scrollLeft)) : at - H, b = (el.scrollLeft + px) / S.ppb;
  S.ppb = Math.min(160, Math.max(3, S.ppb * f)); pref.set('ppb', S.ppb); draw(); el.scrollLeft = b * S.ppb - px;
}

const beatAt = e => (e.clientX - tl().getBoundingClientRect().left - headW() + tl().scrollLeft) / S.ppb;
const rowOf = el => { const r = el.closest?.('.row'); return r && S.p.tracks.find(t => t.id === r.dataset.t); };

export function newClipAt(t, beat) {
  const m = S.p.meter, start = Math.max(0, Math.floor(beat / m + 1e-6) * m);
  const c = t.type === 'drums' ? beatClip(S.p, start, m * 4) : noteClip(start, m * 4, m * 4, []);
  t.clips.push(c); S.tid = t.id; S.cid = c.id; S.tab = 'clip'; S.mixer = false; S.panel = true; commit(); return c;
}

function drag(e, move, up) {
  const id = e.pointerId, x0 = e.clientX, y0 = e.clientY; let moved = false;
  const mv = q => { if (q.pointerId !== id) return; if (!moved && Math.hypot(q.clientX - x0, q.clientY - y0) < 4) return; moved = true; move((q.clientX - x0) / S.ppb, q); };
  const end = q => { if (q.pointerId !== id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); up(moved, q); };
  addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}

export function setup(engine, ondrop) {
  E = engine; const el = tl(); let last = [0, 0];
  el.addEventListener('pointerdown', e => {
    if (e.button || E.rec) return;
    if (e.target.closest('#loopbar')) {
      const L = S.p.loop, a = L.a, b = L.b, side = e.target.className, bar = $('#loopbar'); e.preventDefault();
      return drag(e, d => {
        const g = S.snap || 0.25;
        if (side !== 'r') L.a = Math.max(0, snapTo(a + d, g)); if (side !== 'l') L.b = snapTo(b + d, g);
        if (side === 'l') L.a = Math.min(L.a, L.b - 1); if (side === 'r') L.b = Math.max(L.b, L.a + 1); if (side !== 'l' && side !== 'r') L.b = L.a + b - a;
        bar.style.left = L.a * S.ppb + 'px'; bar.style.width = (L.b - L.a) * S.ppb + 'px';
      }, m => { if (m) { commit(); E.refresh(); } });
    }
    const au = e.target.closest('.auto');
    if (au) {
      e.preventDefault(); const t = rowOf(au), box = au.getBoundingClientRect(), v = q => Math.min(1, Math.max(0, 1 - (((q.clientY - box.top) / box.height) * 100 - 8) / 84)); t.auto ||= [];
      let q = t.auto.find(x => Math.hypot(x.b * S.ppb - (e.clientX - box.left), (ay(x.v) / 100) * box.height - (e.clientY - box.top)) < (e.pointerType === 'mouse' ? 11 : 20)); const had = !!q;
      if (!q) { q = { b: Math.max(0, snapTo(beatAt(e), S.snap && 0.25)), v: v(e) }; if (Math.abs(q.v - autoAt(t.auto, q.b)) < 0.07) q.v = autoAt(t.auto, q.b); t.auto.push(q); }
      const show = () => { t.auto.sort((a, b) => a.b - b.b); au.innerHTML = autoHtml(t); }; show(); const b0 = q.b;
      return drag(e, (d, m) => { q.b = Math.max(0, S.snap ? snapTo(b0 + d, 0.25) : b0 + d); q.v = v(m); show(); }, moved => { if (had && !moved) t.auto.splice(t.auto.indexOf(q), 1); if (!t.auto.length) delete t.auto; commit(); E.refresh(); });
    }
    if (e.target.closest('.mark')) return;
    if (e.target.closest('#ruler')) { E.seek(snapTo(Math.max(0, beatAt(e)), S.snap)); place(E.position()); return drag(e, (d, q) => { E.pos = Math.max(0, beatAt(q)); if (!E.playing) place(E.pos); }, (m, q) => { if (m) { E.seek(Math.max(0, snapTo(beatAt(q)))); place(E.position()); } }); }
    const ce = e.target.closest('.clip'); if (!ce) return;
    const t = rowOf(ce), c = t.clips.find(x => x.id === ce.dataset.c), was = S.cid === c.id;
    if (e.pointerType !== 'mouse' && !was) return; // first touch selects, so a swipe can still scroll
    if (!was) { S.tid = t.id; S.cid = c.id; S.tab = 'clip'; S.mixer = false; el.querySelectorAll('.clip.sel').forEach(x => x.classList.remove('sel')); ce.classList.add('sel'); }
    const o = { ...c }, side = e.target.tagName === 'I' ? e.target.className : '', sec = spb(S.p), len = clipBeats(S.p, c), buf = c.audioId && audio.buffer(c.audioId);
    drag(e, (d, q) => {
      ce.classList.add('dragging');
      if (side === 'l') {
        let s = Math.min(o.start + len - 0.1, Math.max(0, snapTo(o.start + d))); if (c.audioId) s = Math.max(s, o.start - o.offset / sec);
        const cut = s - o.start; c.start = s;
        if (c.audioId) { c.offset = o.offset + cut * sec; c.dur = o.dur - cut * sec; } else { c.len = o.len - cut; c.shift = ((((o.shift || 0) + cut) % c.plen) + c.plen) % c.plen; }
      } else if (side === 'r') {
        const end = Math.max(o.start + 0.1, snapTo(o.start + len + d));
        if (c.audioId) c.dur = Math.min((end - o.start) * sec, (buf ? buf.duration : 1e9) - o.offset); else c.len = end - o.start;
      } else {
        c.start = Math.max(0, S.snap ? o.start + snapTo(d) : o.start + d);
        const over = document.elementFromPoint(q.clientX, q.clientY), to = over && rowOf(over); el.querySelectorAll('.row.drop').forEach(r => r.classList.remove('drop'));
        if (to && to !== t && to.type === t.type) over.closest('.row').classList.add('drop');
      }
      ce.style.left = c.start * S.ppb + 'px'; ce.style.width = clipBeats(S.p, c) * S.ppb + 'px';
    }, (moved, q) => {
      if (moved && !side) {
        const over = document.elementFromPoint(q.clientX, q.clientY), to = over && rowOf(over);
        if (to && to !== t && to.type === t.type) { t.clips.splice(t.clips.indexOf(c), 1); to.clips.push(c); S.tid = to.id; }
      }
      if (moved) { commit(); E.refresh(); el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 60); } else if (!was) emit();
    });
  });
  el.addEventListener('click', e => {
    if (el.dataset.dragged || e.target.closest('button,input,.knob,.ruler,.adds,.auto')) return;
    const t = rowOf(e.target); if (!t) return;
    const ce = e.target.closest('.clip');
    if (ce) { if (S.cid !== ce.dataset.c) { S.tid = t.id; S.cid = ce.dataset.c; S.tab = 'clip'; S.mixer = false; S.panel = true; emit(); } return; }
    if (E.rec) return;
    const now = performance.now(), b = beatAt(e), lane = e.target.closest('.lane');
    if (lane && t.type !== 'audio' && now - last[0] < 380 && Math.abs(b - last[1]) * S.ppb < 24) { newClipAt(t, b); E.refresh(); return; }
    last = [now, b]; S.tid = t.id; S.cid = null;
    if (lane) E.seek(Math.max(0, snapTo(b)));
    emit();
  });
  el.addEventListener('keydown', e => { const c = e.target.closest('.clip'); if (c && e.key === 'Enter') { S.tid = rowOf(c).id; S.cid = c.dataset.c; S.panel = true; emit(); } });
  el.addEventListener('input', e => { if ('vol' in e.target.dataset) { rowOf(e.target).vol = +e.target.value; E.sync(); } if ('pan' in e.target.dataset) { rowOf(e.target).pan = +e.target.value; E.sync(); } });
  el.addEventListener('change', e => { if ('vol' in e.target.dataset || 'pan' in e.target.dataset) commit(); });
  // Loops can be dragged in from the side panel
  const loopOver = e => [...(e.dataTransfer?.types || [])].includes('text/loop');
  el.addEventListener('dragover', e => { if (!loopOver(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; place(Math.max(0, Math.floor(beatAt(e) / S.p.meter) * S.p.meter)); });
  el.addEventListener('drop', e => { if (!loopOver(e)) return; e.preventDefault(); ondrop?.(e.dataTransfer.getData('text/loop'), Math.max(0, Math.floor(beatAt(e) / S.p.meter) * S.p.meter), rowOf(e.target)); });
  el.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.004), e.clientX - el.getBoundingClientRect().left); } }, { passive: false });
  let pinch = 0;
  el.addEventListener('touchmove', e => {
    if (e.touches.length !== 2) return; e.preventDefault();
    const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), f = d / (pinch || d);
    if (!pinch) pinch = d; else if (Math.abs(f - 1) > 0.06) { zoom(f, (a.clientX + b.clientX) / 2 - el.getBoundingClientRect().left); pinch = d; }
  }, { passive: false });
  el.addEventListener('touchend', () => { pinch = 0; });
  return { selected: clip };
}
