// The looper: a wall of pads that always change on the bar, and the "surprise me" song starter.
import { S, $, esc, openDlg, commit, toast } from './state.js';
import { LOOPS, PACKS, PROGS, chordName, progOf } from './loops.js';
import { KITS } from './drums.js';
import { INSTRUMENTS } from './instruments.js';
import { NOTES } from './theory.js';
import { beatClip, clone, newProject, newTrack, songEnd, uid } from './model.js';

const COLS = [['Drums', '#ffc93c'], ['Bass', '#4fd0b3'], ['Chords', '#8fa6ff'], ['Melody', '#ff9cc7']], VOL = [0.8, 0.77, 0.68, 0.68];
const loop = id => LOOPS.find(l => l.id === id), KEYS = ['1234', 'qwer', 'asdf', 'zxcv'], LONG = 1e5;
const makeTrack = (p, l, col, over = {}) => newTrack(p, l.type, { name: l.name, vol: VOL[col], ...(l.kit ? { kit: l.kit } : { inst: l.inst }), ...over });

export function setup(E) {
  let L = null, pack = 0, raf = 0, lastIdea = null; const live = () => L && E.alt === L.p, bars = b => b / S.p.meter;
  const base = () => { const empty = !songEnd(S.p); return { ...clone(S.p), tracks: [], markers: [], bpm: empty ? PACKS[pack][1] : S.p.bpm, loop: { on: false, a: 0, b: 16 } }; };

  function draw() {
    const p = live() ? L.p : base(), P = PACKS[pack];
    openDlg('Looper', `<div class="chips" role="group" aria-label="Looper set">${PACKS.map((x, i) => `<button id="lk-pack${i}" data-act="pack" data-v="${i}" aria-pressed="${i === pack}">${x[0]}</button>`).join('')}</div>
      <div class="wall">${COLS.map(([n, c], i) => `<div style="--c:${c}"><h3>${n}</h3>${P[i + 2].map((id, r) => { const l = loop(id); return `<button class="lpad" id="pd-${id}" data-act="launch" data-v="${id}" data-col="${i}" aria-pressed="false"><b>${esc(l.name)}</b><small>${esc(l.kit ? KITS[l.kit].name : INSTRUMENTS[l.inst].name)}</small><kbd>${KEYS[r][i].toUpperCase()}</kbd><i></i></button>`; }).join('')}</div>`).join('')}</div>
      <div class="acts"><button class="btn main" id="lo-keep" data-act="keepLoops">Keep it in my song</button><button class="btn" id="lo-stop" data-act="hushLoops">Stop all</button><span class="lcount" id="lo-at">Tap a pad to start</span></div>
      <p class="tip">Pads come in on the next bar. Everything you play is remembered, so Keep it lays the whole jam out as tracks. ${NOTES[p.root]} ${esc(p.scale)}, ${p.bpm} BPM, ${progOf(p).map(d => chordName(p, d)).join(' ')}.</p>`).classList.add('big');
    cancelAnimationFrame(raf); tick();
  }
  function tick() {
    if (!$('#lo-at')) return; raf = requestAnimationFrame(tick);
    const on = live(), b = on ? Math.max(0, E.position()) : 0, m = S.p.meter; if (on) $('#lo-at').textContent = `Bar ${Math.floor(b / m) + 1}, beat ${Math.floor(b % m) + 1}`;
    for (const e of document.querySelectorAll('.lpad')) {
      const c = on && L.cols[e.dataset.col], cur = c && c.find(x => x.id === e.dataset.v && x.c.start + x.c.len > b), wait = cur && cur.c.start > b + 0.05, end = cur && !wait && cur.c.len < LONG / 2;
      e.classList.toggle('on', !!cur && !wait); e.classList.toggle('wait', !!wait || !!end); e.setAttribute('aria-pressed', !!cur && !end); e.lastElementChild.style.transform = `scaleX(${cur && !wait ? (((b - cur.c.start + cur.c.shift) % cur.c.plen) / cur.c.plen).toFixed(3) : 0})`;
    }
  }
  function launch(id, col) {
    const l = loop(id), m = S.p.meter; let at = 0;
    if (!live()) { L = { p: base(), cols: [[], [], [], []] }; E.audition(L.p); } else at = Math.max(0, Math.ceil(E.cursor / m - 1e-6)) * m;
    const run = L.cols[col], last = run[run.length - 1], playing = last && last.c.start + last.c.len > at; let stop = false;
    if (playing) {
      stop = last.id === id;
      if (last.c.start >= at) { last.t.clips.splice(last.t.clips.indexOf(last.c), 1); run.pop(); const was = run[run.length - 1]; if (stop && was && was.c.start + was.c.len === at) was.c.len = LONG; } // changed your mind before it came in
      else last.c.len = at - last.c.start;
    }
    if (stop) return;
    let t = L.p.tracks.find(x => x.loop === id); if (!t) { t = makeTrack(L.p, l, col); t.loop = id; L.p.tracks.push(t); E.mix.sync(L.p); }
    const c = l.make(L.p); c.start = at; c.shift = at % c.plen; c.len = LONG; t.clips.push(c); run.push({ id, c, t });
  }
  addEventListener('keydown', e => { if (!$('#lo-at') || e.repeat || e.ctrlKey || e.metaKey) return; const r = KEYS.findIndex(k => k.includes(e.key.toLowerCase())); if (r >= 0 && e.key.length === 1) { e.preventDefault(); const c = KEYS[r].indexOf(e.key.toLowerCase()); launch(PACKS[pack][c + 2][r], c); } });

  /* ---------- a whole starting point, made up on the spot ---------- */
  function idea() {
    const pickOf = a => a[Math.floor(Math.random() * a.length)], P = pickOf(PACKS.filter(x => x !== lastIdea)), p = newProject(), one = i => loop(P[i + 2][Math.floor(Math.random() * 3)]);
    lastIdea = P; p.bpm = P[1] + Math.floor(Math.random() * 9) - 4; p.root = Math.floor(Math.random() * 12); p.scale = Math.random() < 0.68 ? 'minor' : 'major'; p.prog = pickOf(PROGS[p.scale]); p.name = `${P[0]} idea in ${NOTES[p.root]}`;
    const m = p.meter, plan = [['Intro', 4, [2, 3]], ['Verse', 8, [0, 1, 2]], ['Chorus', 8, [0, 1, 2, 3]], ['Break', 4, [2, 3]], ['Chorus 2', 8, [0, 1, 2, 3]], ['Outro', 4, [1, 2]]], picks = [0, 1, 2, 3].map(one), tracks = picks.map((l, i) => makeTrack(p, l, i, { name: COLS[i][0], color: COLS[i][1] }));
    let at = 0; for (const [name, n, who] of plan) { p.markers.push({ id: uid(), b: at * m, name }); for (const i of who) { const c = picks[i].make(p); c.start = at * m; c.len = n * m; if (!i && name === 'Verse') { const f = beatClip(p, 0, m); f.rows = clone(c.rows); f.rows.snare = f.rows.snare.map((v, k) => (k >= 12 ? [1, 2, 1, 3][k - 12] : v)); f.start = (at + n - 1) * m; f.len = m; f.swing = c.swing; c.len = (n - 1) * m; tracks[0].clips.push(f); } tracks[i].clips.push(c); } at += n; }
    tracks[2].fx.reverb = 0.25; tracks[3].fx.reverb = 0.3; tracks[3].fx.delay = 0.2; tracks[3].pan = 0.15;
    p.tracks.push(newTrack(p, 'audio', { fx: { ...newTrack(p, 'audio').fx, lowcut: 90, mid: 1, high: 3, comp: 0.45, reverb: 0.14 } }), ...tracks); p.master = { look: 'clean', push: 0.5 }; return p;
  }

  return {
    idea, quiet: () => { L = null; cancelAnimationFrame(raf); },
    acts: {
      looper() { E.stop(); draw(); }, pack(b) { pack = +b.dataset.v; draw(); }, launch: b => launch(b.dataset.v, +b.dataset.col), hushLoops() { E.endAudition(); L = null; $('#lo-at').textContent = 'Tap a pad to start'; tick(); },
      keepLoops() {
        if (!live()) return toast('Play some pads first.'); const m = S.p.meter, end = Math.max(m, Math.ceil(bars(E.position()) - 0.12) * m), src = L.p, p = S.p, empty = !songEnd(p); E.endAudition(); L = null; $('#dlg').close();
        const at = empty ? 0 : Math.floor(E.pos / m + 1e-6) * m; if (empty) { p.bpm = src.bpm; p.tracks = p.tracks.filter(t => t.type === 'audio' || t.clips.length); } let n = 0;
        for (const t of src.tracks) { const clips = t.clips.filter(c => c.start < end).map(c => ({ ...c, len: Math.min(c.len, end - c.start) })).filter(c => c.len > 0.01).map(c => ({ ...c, id: uid(), start: c.start + at })); if (!clips.length) continue; const { id, color, loop: _, ...rest } = t; const k = newTrack(p, t.type, rest); k.clips = clips; p.tracks.push(k); S.tid = k.id; S.cid = clips[0].id; n++; }
        S.tab = 'clip'; commit(); E.refresh(); toast(`Added ${end / m} bars on ${n} ${n === 1 ? 'track' : 'tracks'}. Everything is editable.`);
      },
    },
  };
}

