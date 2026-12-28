// The editor under the timeline. It changes with the selected track and clip.
import { S, $, esc, icon, track, clip, commit, emit, lenText, toast } from './state.js';
import { pref } from './store.js';
import { BEATS, KITS, PADS } from './drums.js';
import { INSTRUMENTS } from './instruments.js';
import { NOTES, SCALES, inScale, noteName, scaleStep } from './theory.js';
import { beatClip, FX0, setPatternBars } from './model.js';
import * as audio from './audio.js';

let E, H = {};
const pct = v => Math.round(v * 100) + '%', dbs = v => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10) + ' dB';
export const faderDb = v => (v <= 0.001 ? 'Off' : dbs(60 * Math.log10(v / 0.8)));
const panText = v => (Math.abs(v) < 0.02 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'left' : 'right'}`);

// A labelled slider. `set` runs while dragging, `done` once on release.
function fader(id, label, val, min, max, stepBy, fmt, set, done) {
  H[id] = { set, done, fmt };
  return `<label class="fader" for="${id}"><span>${label}</span><output id="${id}-o">${fmt(val)}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${stepBy}" value="${val}"></label>`;
}
function select(id, label, val, opts, set) {
  H[id] = { set, pick: true };
  return `<label class="pick" for="${id}"><span>${label}</span><select id="${id}">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
}
const act = (name, label, ic, extra = '') => `<button class="btn" id="a-${name}${extra.replace('"-', 'down').replace(/\W/g, '')}" data-act="${name}" ${extra}>${ic ? icon(ic) : ''}${label}</button>`;
const bars = c => [1, 2, 4, 8].filter(n => c.notes || n < 8).map(n => [n, n === 1 ? '1 bar' : `${n} bars`]);
const clipActs = () => `<div class="acts">${act('split', 'Split', 'cut')}${act('dup', 'Duplicate', 'copy')}${act('del', 'Delete', 'bin')}</div>`;

export const VOICES = {
  Flat: {}, 'Clean vocal': { lowcut: 90, low: -1, mid: 1, high: 3, comp: 0.45, reverb: 0.12 }, 'Up front': { lowcut: 110, low: -1, mid: 2.5, high: 5, comp: 0.75, delay: 0.1, reverb: 0.14 },
  'Big hall': { lowcut: 90, high: 2, comp: 0.35, reverb: 0.62 }, Slapback: { lowcut: 90, high: 2, comp: 0.4, delay: 0.42, delayTime: 0.25, reverb: 0.08 },
  Telephone: { lowcut: 400, low: -20, mid: 9, high: -20, comp: 0.6, drive: 0.35 }, 'Worn tape': { low: 2, high: -9, comp: 0.5, drive: 0.28, reverb: 0.1 }, 'Loud and dirty': { lowcut: 40, mid: 2, high: 2, comp: 0.6, drive: 0.6 },
};

function fxTab(t) {
  const f = t.fx, live = k => v => { f[k] = v; E.sync(); };
  return `<div class="chips" role="group" aria-label="Sound presets">${Object.keys(VOICES).map(n => `<button id="fx-${n.replace(/ /g, '')}" data-act="voice" data-v="${n}" aria-pressed="${Object.keys(FX0).every(k => f[k] === (VOICES[n][k] ?? FX0[k]))}">${n}</button>`).join('')}</div>
  <div class="faders">${fader('fx-vol', 'Volume', t.vol, 0, 1, 0.01, faderDb, v => { t.vol = v; E.sync(); })}${fader('fx-low', 'Bass', f.low, -20, 12, 0.5, dbs, live('low'))}${fader('fx-mid', 'Middle', f.mid, -20, 12, 0.5, dbs, live('mid'))}${fader('fx-high', 'Treble', f.high, -20, 12, 0.5, dbs, live('high'))}
  ${fader('fx-lowcut', 'Rumble cut', f.lowcut, 0, 400, 10, v => (v ? v + ' Hz' : 'Off'), live('lowcut'))}${fader('fx-comp', 'Compressor', f.comp, 0, 1, 0.01, pct, live('comp'))}${fader('fx-drive', 'Drive', f.drive, 0, 1, 0.01, pct, live('drive'))}
  ${fader('fx-chorus', 'Chorus', f.chorus, 0, 1, 0.01, pct, live('chorus'))}${fader('fx-pump', 'Pump on the beat', f.pump, 0, 1, 0.01, pct, live('pump'), () => E.refresh())}
  ${fader('fx-reverb', 'Reverb', f.reverb, 0, 1, 0.01, pct, live('reverb'))}${fader('fx-delay', 'Echo', f.delay, 0, 1, 0.01, pct, live('delay'))}${fader('fx-pan', 'Left / right', t.pan, -1, 1, 0.02, panText, v => { t.pan = v; E.sync(); })}
  ${select('fx-dt', 'Echo time', f.delayTime, [[0.25, '1/16 note'], [0.5, '1/8 note'], [0.75, 'Dotted 1/8'], [1, '1/4 note'], [1.5, 'Dotted 1/4']], v => { f.delayTime = +v; E.sync(); })}</div>
  <div class="acts up"><button class="btn" id="a-auto" data-act="auto" aria-pressed="${S.auto}">${icon('auto')}${S.auto ? 'Done drawing volume' : 'Draw volume changes'}</button>${t.auto ? act('autoClear', 'Clear the line') : ''}</div>`;
}

function audioTab(t, c) {
  if (!c) return `<div class="empty"><p>${t.clips.length ? 'Tap a recording to trim, split or tune it.' : 'Press the red button to record. You get a one-bar count-in first.'}</p><p class="tip">Wear headphones, so the mic doesn't pick up the other tracks.</p>${act('pickAudio', 'Add an audio file', 'file')}</div>`;
  const p = S.p, busy = S.tuning === c.id, st = c.tune || S.tuneDraft || { amount: 1, speed: 25 };
  S.tuneDraft = { amount: st.amount, speed: st.speed };
  return `<div class="cols"><section><h3>${esc(c.name || 'Recording')} <small>${lenText(c)}</small></h3>${clipActs()}
    <div class="faders two">${fader('cl-gain', 'Clip volume', 20 * Math.log10(c.gain), -24, 12, 0.5, dbs, v => { c.gain = 10 ** (v / 20); }, () => E.refresh())}
    ${fader('cl-in', 'Fade in', c.fadeIn, 0.005, Math.min(8, c.dur / 2), 0.005, v => v.toFixed(2) + ' s', v => { c.fadeIn = v; }, () => E.refresh())}${fader('cl-out', 'Fade out', c.fadeOut, 0.005, Math.min(8, c.dur / 2), 0.005, v => v.toFixed(2) + ' s', v => { c.fadeOut = v; }, () => E.refresh())}</div></section>
  <section><h3>Auto-pitch <small>for one voice at a time</small></h3>
    <div class="row2">${select('tu-root', 'Key', p.root, NOTES.map((n, i) => [i, n]), v => { p.root = +v; commit(); })}${select('tu-scale', 'Scale', p.scale, Object.keys(SCALES).map(s => [s, s[0].toUpperCase() + s.slice(1)]), v => { p.scale = v; commit(); })}</div>
    <div class="faders two">${fader('tu-amt', 'Strength', st.amount, 0, 1, 0.05, pct, v => { S.tuneDraft.amount = v; })}${fader('tu-spd', 'Glide', st.speed, 0, 200, 5, v => (v < 8 ? 'Robotic' : v < 60 ? 'Tight' : 'Natural') + ` (${v} ms)`, v => { S.tuneDraft.speed = v; })}</div>
    <div class="acts"><button class="btn main" id="a-tune" data-act="tune" ${busy ? 'disabled' : ''}>${busy ? 'Tuning' : c.tune ? 'Tune again' : 'Tune this clip'}</button>${c.tune && !busy ? act('untune', 'Back to original') : ''}</div></section></div>`;
}

const HARM = [['up3', 'Third above'], ['up5', 'Fifth above'], ['dn3', 'Third below'], ['oct', 'Octave up'], ['sub', 'Octave down']];
function toolsTab(t, c) {
  if (!c) return '<div class="empty"><p>Tap a recording first. Then you can add harmonies, clean up noise, change its speed or pitch, or turn it into an instrument.</p></div>';
  const off = S.busy ? 'disabled' : '', b = (name, label, v = '') => `<button class="btn" id="x-${name}${v}" data-act="${name}" ${v ? `data-v="${v}"` : ''} ${off}>${label}</button>`;
  return `<div class="cols three"><section><h3>Add voices <small>in ${NOTES[S.p.root]} ${esc(S.p.scale)}</small></h3><div class="acts">${HARM.map(([k, n]) => b('harm', n, k)).join('')}${b('double', 'Double it')}</div>
    <h3 class="gap">Fix it</h3><div class="acts">${b('denoise', 'Clean up noise')}${b('level', 'Even out volume')}${b('reverse', 'Reverse')}</div></section>
  <section><h3>Speed and pitch</h3>${fader('ct-speed', 'Speed', S.speed, 50, 200, 1, v => v + '%', v => { S.speed = v; })}<div class="acts">${b('speedClip', 'Change speed')}${b('fitClip', 'Match song tempo')}</div>
    <div class="up">${fader('ct-semi', 'Pitch', S.semis, -12, 12, 1, v => (v > 0 ? '+' : '') + v + (Math.abs(v) === 1 ? ' semitone' : ' semitones'), v => { S.semis = v; })}</div><div class="acts">${b('shiftClip', 'Change pitch')}</div></section>
  <section><h3>Turn it into</h3><div class="acts">${b('hum', 'Notes, from humming')}${b('toInst', 'An instrument')}</div><div class="row2 up">${select('ct-pad', 'A drum pad', S.pad, PADS, v => { S.pad = v; })}${b('toPad', 'Put on pad')}</div><p class="tip">Everything here can be undone. Harmonies and doubles go on their own track.</p></section></div>`;
}

function micTab() {
  return `<div class="cols"><section><h3>Microphone</h3>${select('mic-dev', 'Input', pref.get('mic', ''), [['', 'Default microphone'], ...(S.mics || []).map((d, i) => [d.deviceId, d.label || `Microphone ${i + 1}`])], v => pref.set('mic', v))}
    <label class="check"><input type="checkbox" id="mic-count" ${pref.get('count', true) ? 'checked' : ''}> Count in one bar before recording</label><label class="check"><input type="checkbox" id="mic-mon" ${pref.get('monitor', false) ? 'checked' : ''}> Hear myself while recording (headphones only)</label></section>
    <section><h3>Timing</h3>${fader('mic-nudge', 'Move new takes', pref.get('nudge', 0), -250, 250, 5, v => (v ? `${Math.abs(v)} ms ${v > 0 ? 'earlier' : 'later'}` : 'No change'), v => pref.set('nudge', v))}<p class="tip">If your takes land late, slide right. Bluetooth headphones often need 150 to 250 ms.</p></section></div>`;
}

const beatPicker = t => `<div class="chips" role="group" aria-label="Starter beats">${Object.entries(BEATS).map(([k, b]) => `<button id="bt-${k}" data-act="beat" data-v="${k}">${b.name}</button>`).join('')}</div>`;

function beatTab(t, c) {
  const kit = select('kit', 'Kit', t.kit, Object.entries(KITS).map(([k, v]) => [k, v.name]), v => { t.kit = v; commit(); E.pad(t, 'snare'); });
  if (!c) return `<div class="bar">${kit}${act('newclip', 'New beat at playhead', 'plus')}</div><div class="empty"><p>Pick a starter beat to drop one in at the playhead.</p>${beatPicker(t)}</div>`;
  const n = c.rows.kick.length, m = S.p.meter * 4;
  return `<div class="bar">${kit}${select('blen', 'Length', c.plen / S.p.meter, bars(c), v => { setPatternBars(S.p, c, +v); commit(); E.refresh(); })}
    <div class="seg" role="group" aria-label="What a tap adds">${[[1, 'Hit'], [2, 'Soft'], [3, 'Double'], [4, 'Roll']].map(([v, l]) => `<button id="br-${v}" data-act="brush" data-v="${v}" aria-pressed="${S.brush === v}">${l}</button>`).join('')}</div>
    ${fader('swing', 'Swing', c.swing || 0, 0, 1, 0.05, pct, v => { c.swing = v; })}${clipActs()}</div>
  <div class="steps" id="steps" style="--n:${n}"><div class="now" id="now"></div>${PADS.map(([k, name]) => `<div class="srow"><button class="lab" id="pd-${k}" data-act="hear" data-v="${k}">${name}</button>${c.rows[k].map((v, i) => `<button class="st v${v}${i % m === 0 && i ? ' bar1' : i % 4 === 0 ? ' b1' : ''}" data-k="${k}" data-i="${i}" id="st-${k}-${i}" aria-label="${name} step ${i + 1}" aria-pressed="${!!v}"></button>`).join('')}</div>`).join('')}</div>${beatPicker(t)}`;
}

const padsTab = () => `<div class="pads">${PADS.map(([k, n], i) => `<button data-pad="${k}" id="pad-${k}">${n}<small>${track().pads?.[k] ? 'Your sound' : i + 1}</small></button>`).join('')}</div><p class="tip">Press record, then tap. Hits line up to the nearest 1/16.</p><div class="bar up">${select('padsel', 'Change a pad', S.pad, PADS, v => { S.pad = v; draw(); })}${act('loadPad', 'Use your own sound', 'file')}${track().pads?.[S.pad] ? act('resetPad', 'Back to the kit sound') : ''}</div>`;

export const LO = 24, HI = 96, RH = 18;
const BP = () => (innerWidth < 620 ? 56 : 68);
function notesTab(t, c) {
  const inst = instPick(t);
  if (!c) return `<div class="bar">${inst}${act('newclip', 'New notes at playhead', 'plus')}</div><div class="empty"><p>${t.clips.length ? 'Tap a clip to see its notes.' : 'Add a clip and draw notes, or press record and play the keys.'}</p></div>`;
  const p = S.p, w = BP(); let rows = '';
  for (let m = HI; m >= LO; m--) rows += `<div class="pr${inScale(m, p.root, p.scale) ? '' : ' off'}${(m - p.root) % 12 === 0 ? ' root' : ''}"><span>${(m - p.root) % 12 === 0 || m % 12 === 0 ? noteName(m) : ''}</span></div>`;
  return `<div class="bar">${inst}${select('blen', 'Length', c.plen / p.meter, bars(c), v => { setPatternBars(p, c, +v); commit(); E.refresh(); })}${select('nlen', 'New note', S.nlen, [[0.25, '1/16'], [0.5, '1/8'], [1, '1/4'], [2, '1/2'], [4, 'Whole']], v => { S.nlen = +v; })}${chordPick('Adds')}
    <div class="acts">${act('oct', 'Octave down', '', 'data-v="-12"')}${act('oct', 'Octave up', '', 'data-v="12"')}${act('quant', 'Tidy timing')}${act('arp', 'Arpeggiate')}</div>${clipActs()}</div>
  <div class="roll" id="roll"><div class="paper" id="paper" style="width:${c.plen * w}px;--b:${w}px;--m:${w * p.meter}px"><div class="now" id="now"></div>${rows}${c.notes.map((n, i) => `<div class="note" data-i="${i}" style="left:${n.t * w}px;top:${(HI - n.m) * RH}px;width:${Math.max(8, n.d * w - 1)}px;opacity:${0.55 + 0.45 * (n.v ?? 0.8)}"><i></i></div>`).join('')}</div></div><p class="tip">Tap to add a note, tap a note to remove it, drag to move. Shaded rows are outside ${NOTES[p.root]} ${p.scale}.</p>`;
}
const chordPick = label => select('chord', label, S.chord, [[1, 'One note'], [3, 'Chord'], [4, 'Big chord']], v => { S.chord = +v; });
// In chord mode each note brings the rest of its chord, staying inside the key
const stack = m => [m, ...[2, 4, 6].slice(0, S.chord - 1).map(d => scaleStep(m, d, S.p.root, S.p.scale))].filter((n, i, a) => a.indexOf(n) === i);
const own = t => (t.inst === 'sample' ? `<div class="acts">${act('loadSample', t.sample ? 'Change sound' : 'Load a sound', 'file')}</div>${t.sample ? select('sroot', esc(t.sample.name).slice(0, 24) + ' is a', t.sample.root, Array.from({ length: 61 }, (_, i) => [i + 30, noteName(i + 30)]), v => { t.sample.root = +v; }) : ''}` : '');
const instPick = t => instSelect(t) + own(t);
const instSelect = t => select('inst', 'Sound', t.inst, [...Object.entries(INSTRUMENTS).map(([k, v]) => [k, v.name]), ['sample', 'Your own sound']], v => { t.inst = v; commit(); const m = v === 'sub' || v === 'bass808' ? 36 : 60; E.noteOn(t, m); setTimeout(() => E.noteOff(t, m), 350); });

const KEYMAP = 'awsedftgyhujkolp';
function keysTab(t) {
  const n = innerWidth < 620 ? 15 : 25, base = S.oct * 12 + 12; let w = '', whites = 0;
  for (let i = 0; i < n; i++) if (![1, 3, 6, 8, 10].includes(i % 12)) whites++;
  let x = 0;
  for (let i = 0; i < n; i++) {
    const m = base + i, black = [1, 3, 6, 8, 10].includes(i % 12), on = inScale(m, S.p.root, S.p.scale);
    w += `<div class="k ${black ? 'bk' : 'wk'}${on ? '' : ' off'}" data-m="${m}" style="left:${((black ? x - 0.3 : x) / whites) * 100}%;width:${((black ? 0.6 : 1) / whites) * 100}%"><span>${i % 12 === 0 ? noteName(m) : (KEYMAP[i] || '').toUpperCase()}</span></div>`; if (!black) x++;
  }
  return `<div class="bar">${instPick(t)}${chordPick('Each key plays')}<div class="acts">${act('shiftoct', 'Lower', '', 'data-v="-1"')}${act('shiftoct', 'Higher', '', 'data-v="1"')}</div></div><div class="piano" id="piano">${w}</div><p class="tip">Dotted keys are in ${NOTES[S.p.root]} ${S.p.scale}. On a computer, play with A to L.</p>`;
}

const TABS = { audio: [['clip', 'Recording'], ['tools', 'Tools'], ['fx', 'Sound'], ['mic', 'Mic']], drums: [['clip', 'Beat'], ['play', 'Pads'], ['fx', 'Sound']], synth: [['clip', 'Notes'], ['play', 'Keys'], ['fx', 'Sound']] };

let lastClip = null;
export function draw() {
  const el = $('#panel'), t = track(), c = clip(); H = {};
  if (S.lyrics) {
    document.body.classList.remove('closed'); const y = $('#lyr')?.scrollTop; el.style.setProperty('--c', '#ffc93c');
    el.innerHTML = `<div class="ptop"><b class="pname still">Lyrics</b><span class="fill"></span><button class="ico" id="ly-x" data-act="lyrics" aria-label="Close lyrics">${icon('x')}</button></div><textarea id="lyr" aria-label="Lyrics" placeholder="Write your words here. They stay with this song." spellcheck="true" maxlength="20000"></textarea>`;
    $('#lyr').value = S.p.lyrics; if (y) $('#lyr').scrollTop = y; return;
  }
  document.body.classList.toggle('closed', !S.panel || !t);
  if (!t) { el.innerHTML = ''; return; }
  const tabs = TABS[t.type]; if (!tabs.some(([k]) => k === S.tab)) S.tab = 'clip';
  const keep = ['#pbody', '#steps', '#roll'].map(q => { const n = $(q); return n && [q, n.scrollLeft, n.scrollTop]; }), focus = document.activeElement?.id;
  const body = { clip: { audio: audioTab, drums: beatTab, synth: notesTab }[t.type], fx: fxTab, mic: micTab, tools: toolsTab, play: t.type === 'drums' ? padsTab : keysTab }[S.tab];
  el.style.setProperty('--c', t.color);
  el.innerHTML = `<div class="ptop"><button class="pname" id="p-name" data-act="track">${esc(t.name)}</button><div class="tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" id="tab-${k}" data-act="tab" data-v="${k}" aria-selected="${S.tab === k}">${n}</button>`).join('')}</div><button class="ico" id="p-fold" data-act="fold" aria-label="${S.panel ? 'Hide' : 'Show'} editor" aria-expanded="${S.panel}">${icon('down')}</button></div>${S.panel ? `<div class="pbody" id="pbody">${body(t, c)}</div>` : ''}`;
  for (const k of keep) { const n = k && $(k[0]); if (n) { n.scrollLeft = k[1]; n.scrollTop = k[2]; } }
  if (c?.notes && c.id !== lastClip && $('#roll')) { const ms = c.notes.map(n => n.m), mid = ms.length ? (Math.min(...ms) + Math.max(...ms)) / 2 : 60; $('#roll').scrollTop = (HI - mid) * RH - $('#roll').clientHeight / 2; }
  lastClip = $('#roll') ? c?.id : null;
  if (focus && document.activeElement?.id !== focus) document.getElementById(focus)?.focus({ preventScroll: true });
}

// Moves the "you are here" line inside the beat grid and piano roll
export function tickNow(beat, playing) {
  const n = $('#now'), c = n && clip(); if (!n) return;
  const inside = playing && c && beat >= c.start && beat < c.start + c.len; n.style.display = inside ? 'block' : 'none'; if (!inside) return;
  const at = (beat - c.start + (c.shift || 0)) % c.plen;
  if (c.rows) { const s = $('#st-kick-' + Math.floor(at * 4)); if (s) { n.style.width = s.offsetWidth + 'px'; n.style.transform = `translateX(${s.offsetLeft}px)`; } } else n.style.transform = `translateX(${at * BP()}px)`;
}

export function setup(engine) {
  E = engine; const el = $('#panel');
  el.addEventListener('input', e => { if (e.target.id === 'lyr') { S.p.lyrics = e.target.value; commit(true); return; } const h = H[e.target.id]; if (h?.set && !h.pick) { h.set(+e.target.value); $(`#${e.target.id}-o`).textContent = h.fmt(+e.target.value); } });
  el.addEventListener('change', e => {
    const id = e.target.id, h = H[id];
    if (id === 'mic-count') return pref.set('count', e.target.checked);
    if (id === 'mic-mon') return pref.set('monitor', e.target.checked);
    if (!h) return; if (h.pick) h.set(e.target.value); h.done?.(); commit();
  });

  /* beat grid: the first cell decides whether the stroke paints or erases */
  let paint = null;
  const setStep = b => { const c = clip(), v = paint.v; if (!c || c.rows[b.dataset.k][b.dataset.i] === v) return; c.rows[b.dataset.k][b.dataset.i] = v; b.className = b.className.replace(/v\d/, 'v' + v); b.setAttribute('aria-pressed', !!v); if (v && !E.playing) E.pad(track(), b.dataset.k, v === 2 ? 0.4 : 0.95); paint.hit = true; };
  el.addEventListener('pointerdown', e => {
    const st = e.target.closest('.st'), pad = e.target.closest('[data-pad]'), key = e.target.closest('.k'), note = e.target.closest('.note');
    if (st && e.pointerType === 'mouse') { paint = { v: clip().rows[st.dataset.k][st.dataset.i] === S.brush ? 0 : S.brush, k: st.dataset.k }; setStep(st); }
    if (pad) { e.preventDefault(); E.pad(track(), pad.dataset.pad); pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 110); }
    if (key) { e.preventDefault(); key.releasePointerCapture?.(e.pointerId); press(e.pointerId, key); }
    if (note) moveNote(e, note);
  });
  el.addEventListener('pointerover', e => { const st = e.target.closest?.('.st'); if (paint && st && st.dataset.k === paint.k) setStep(st); });
  addEventListener('pointerup', () => { if (paint) { const h = paint.hit; paint = null; if (h) commit(); } });
  el.addEventListener('click', e => {
    const st = e.target.closest('.st');
    if (st && (e.pointerType !== 'mouse' || e.detail === 0)) { paint = { v: clip().rows[st.dataset.k][st.dataset.i] === S.brush ? 0 : S.brush }; setStep(st); paint = null; commit(); return; }
    const paper = e.target.closest('#paper'); if (!paper || e.target.closest('.note') || paper.dataset.dragged) return;
    const r = paper.getBoundingClientRect(), c = clip(), m = HI - Math.floor((e.clientY - r.top) / RH), at = Math.floor(((e.clientX - r.left - 44) / BP()) * 4) / 4; // 44 = the note-name column
    if (m < LO || m > HI || at >= c.plen) return;
    if (at < 0) return blip(m);
    // a tap on the hairline beside a note still means that note, so copies never stack up
    const on = c.notes.findIndex(n => n.m === m && at > n.t - 0.25 && at < n.t + n.d);
    if (on >= 0) c.notes.splice(on, 1); else { for (const x of stack(m)) if (x <= HI && !c.notes.some(n => n.m === x && Math.abs(n.t - at) < 0.05)) { c.notes.push({ m: x, t: at, d: Math.min(S.nlen, c.plen - at), v: 0.8 }); blip(x); } }
    commit();
  });
  const blip = m => { if (E.playing) return; const t = track(); E.noteOn(t, m); setTimeout(() => E.noteOff(t, m), 220); };

  function moveNote(e, ne) {
    e.preventDefault(); const c = clip(), n = c.notes[ne.dataset.i], o = { ...n }, x0 = e.clientX, y0 = e.clientY, size = e.target.tagName === 'I', id = e.pointerId; let moved = false;
    const mv = q => {
      if (q.pointerId !== id) return; const dx = q.clientX - x0, dy = q.clientY - y0; if (!moved && Math.hypot(dx, dy) < 4) return; moved = true;
      const db = Math.round((dx / BP()) * 4) / 4;
      if (size) n.d = Math.min(c.plen - n.t, Math.max(0.25, o.d + db));
      else { n.t = Math.min(c.plen - 0.25, Math.max(0, o.t + db)); const m = Math.min(HI, Math.max(LO, o.m - Math.round(dy / RH))); if (m !== n.m) { n.m = m; blip(m); } }
      ne.style.left = n.t * BP() + 'px'; ne.style.top = (HI - n.m) * RH + 'px'; ne.style.width = Math.max(8, n.d * BP() - 1) + 'px';
    };
    const up = q => {
      if (q.pointerId !== id) return; ['pointermove', 'pointerup', 'pointercancel'].forEach((k, i) => removeEventListener(k, i ? up : mv));
      if (!moved && q.type === 'pointerup') c.notes.splice(c.notes.indexOf(n), 1);
      const pp = $('#paper'); if (pp) { pp.dataset.dragged = 1; } commit(); setTimeout(() => { const z = $('#paper'); if (z) delete z.dataset.dragged; }, 60); const z = $('#paper'); if (z) z.dataset.dragged = 1;
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  /* piano: several fingers, and sliding from key to key */
  const down = new Map();
  const press = (id, k) => { lift(id); if (!k) return; const ms = stack(+k.dataset.m), t = track(); down.set(id, { ms, t, k }); k.classList.add('hit'); ms.forEach(m => E.noteOn(t, m, ms.length > 1 ? 0.6 : 0.8)); };
  const lift = id => { const d = down.get(id); if (!d) return; down.delete(id); d.k.classList.remove('hit'); d.ms.forEach(m => { if (![...down.values()].some(o => o.t === d.t && o.ms.includes(m))) E.noteOff(d.t, m); }); };
  addEventListener('pointermove', e => { const d = down.get(e.pointerId); if (!d) return; const k = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.k'); if (k !== d.k) { if (k) press(e.pointerId, k); } });
  addEventListener('pointerup', e => lift(e.pointerId)); addEventListener('pointercancel', e => lift(e.pointerId));
  const held = new Set();
  addEventListener('keydown', e => {
    if (e.target.matches?.('input:not([type=range]),select,textarea') || e.metaKey || e.ctrlKey || e.altKey || e.repeat || $('#dlg').open || S.tab !== 'play' || !S.panel) return;
    const t = track(); if (!t) return;
    if (t.type === 'drums' && PADS[+e.key - 1]) { E.pad(t, PADS[+e.key - 1][0]); $('#pad-' + PADS[+e.key - 1][0])?.classList.add('hit'); setTimeout(() => el.querySelectorAll('.pads .hit').forEach(x => x.classList.remove('hit')), 110); }
    if (t.type === 'synth') { const i = KEYMAP.indexOf(e.key.toLowerCase()); if (i >= 0 && e.key.length === 1) { e.stopImmediatePropagation(); held.add(e.code); press(e.code, el.querySelector(`.k[data-m="${S.oct * 12 + 12 + i}"]`)); } }
  }, true);
  addEventListener('keyup', e => { if (held.delete(e.code)) lift(e.code); });
  addEventListener('blur', () => { for (const id of [...down.keys()]) lift(id); });

  return {
    voice: b => { track().fx = { ...FX0, ...VOICES[b.dataset.v] }; E.sync(); commit(); },
    brush: b => { S.brush = +b.dataset.v; draw(); },
    hear: b => E.pad(track(), b.dataset.v),
    beat: b => {
      const t = track(), B = BEATS[b.dataset.v], p = S.p; let c = clip();
      if (c) { const n = beatClip(p, c.start, c.len, b.dataset.v); Object.assign(c, { rows: n.rows, plen: n.plen, swing: n.swing, shift: 0 }); }
      else { c = beatClip(p, Math.floor(E.position() / p.meter + 1e-6) * p.meter, p.meter * 4, b.dataset.v); t.clips.push(c); S.cid = c.id; }
      t.kit = B.kit; commit(); E.refresh(); if (Math.abs(B.bpm - p.bpm) > 12) toast(`${B.name} usually sits near ${B.bpm} BPM. Tap the tempo to change it.`);
    },
    oct: b => { const c = clip(), d = +b.dataset.v; if (c.notes.every(n => n.m + d >= LO && n.m + d <= HI)) { c.notes.forEach(n => { n.m += d; }); lastClip = null; commit(); } },
    quant: () => { const c = clip(); c.notes.forEach(n => { n.t = Math.min(c.plen - 0.25, Math.round(n.t * 4) / 4); n.d = Math.max(0.25, Math.round(n.d * 4) / 4); }); commit(); },
    shiftoct: b => { S.oct = Math.min(6, Math.max(1, S.oct + +b.dataset.v)); draw(); },
    async tune() {
      const c = clip(), src = c.dry || c.audioId, buf = audio.buffer(src), p = S.p, o = { ...S.tuneDraft }; if (!buf) return toast('This recording is missing on this device.');
      S.tuning = c.id; emit();
      try {
        const out = await audio.job('tune', { channels: audio.channelsOf(buf).map(x => x.slice()), rate: buf.sampleRate, opts: { root: p.root, scale: p.scale, amount: o.amount, speed: o.speed } });
        const id = await audio.add(out, buf.sampleRate); S.tuning = null;
        const now = S.p.tracks.flatMap(t => t.clips).find(x => x.id === c.id); if (S.p.id !== p.id || !now) return emit();
        now.audioId = id; now.dry = src; now.tune = { ...o, root: p.root, scale: p.scale }; commit(); E.refresh(); toast(`Tuned to ${NOTES[p.root]} ${p.scale}.`);
      } catch (err) { S.tuning = null; emit(); toast('Tuning failed: ' + err.message); }
    },
    untune: () => { const c = clip(); c.audioId = c.dry; delete c.dry; delete c.tune; commit(); E.refresh(); },
  };
}
