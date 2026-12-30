// The editor under the timeline. It changes with the selected track and clip.
import { S, $, esc, icon, track, clip, commit, emit, lenText, toast } from './state.js';
import { knob } from './knob.js';
import { badge, panText } from './timeline.js';
import { AMPS, LOOKS, SPACES } from './engine.js';
import { pref } from './store.js';
import { BEATS, KITS, PADS } from './drums.js';
import { INSTRUMENTS } from './instruments.js';
import { NOTES, SCALES, inScale, noteName, scaleStep } from './theory.js';
import { beatClip, FX0, setPatternBars } from './model.js';
import * as audio from './audio.js';

let E, H = {};
const pct = v => Math.round(v * 100) + '%', dbs = v => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10) + ' dB';
export const faderDb = v => (v <= 0.001 ? 'Off' : dbs(60 * Math.log10(v / 0.8)));

// A labelled slider. `set` runs while dragging, `done` once on release.
function fader(id, label, val, min, max, stepBy, fmt, set, done) {
  H[id] = { set, done, fmt };
  return `<label class="fader" for="${id}"><span>${label}</span><output id="${id}-o">${fmt(val)}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${stepBy}" value="${val}"></label>`;
}
function dial(id, label, val, min, max, stepBy, fmt, set, done, opt) { H[id] = { set, done, fmt }; return knob(id, label, val, min, max, stepBy, fmt, opt); }
function select(id, label, val, opts, set) {
  H[id] = { set, pick: true };
  return `<label class="pick" for="${id}"><span>${label}</span><select id="${id}">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
}
const act = (name, label, ic, extra = '') => `<button class="btn" id="a-${name}${extra.replace('"-', 'down').replace(/\W/g, '')}" data-act="${name}" ${extra}>${ic ? icon(ic) : ''}${label}</button>`;
const bars = c => [1, 2, 4, 8].filter(n => c.notes || n < 8).map(n => [n, n === 1 ? '1 bar' : `${n} bars`]);
const clipActs = () => `<div class="acts">${act('split', 'Split', 'cut')}${act('dup', 'Duplicate', 'copy')}${act('del', 'Delete', 'bin')}</div>`;

export const VOICES = {
  Flat: {}, 'Clean vocal': { lowcut: 90, low: -1, mid: 1, high: 3, comp: 0.45, reverb: 0.12, out: -3 }, 'Up front': { lowcut: 110, low: -1, mid: 2.5, high: 5, comp: 0.75, delay: 0.1, reverb: 0.14, out: -6 },
  'Big hall': { lowcut: 90, high: 2, comp: 0.35, reverb: 0.62, out: -2 }, Slapback: { lowcut: 90, high: 2, comp: 0.4, delay: 0.42, delayTime: 0.25, reverb: 0.08, out: -2.5 },
  Telephone: { lowcut: 400, low: -20, mid: 9, high: -20, comp: 0.6, drive: 0.35, out: -14 }, 'Worn tape': { low: 2, high: -9, comp: 0.5, drive: 0.28, reverb: 0.1, out: -13 }, 'Loud and dirty': { lowcut: 40, mid: 2, high: 2, comp: 0.6, drive: 0.6, out: -15 },
  'Airy pop': { lowcut: 120, low: -2, high: 7, comp: 0.6, chorus: 0.18, delay: 0.14, reverb: 0.24, out: -5.5 }, 'Tight rap': { lowcut: 100, low: -2, mid: 2, high: 4, comp: 0.85, drive: 0.12, reverb: 0.05, space: 1, out: -13.5 }, 'Late night R&B': { lowcut: 80, low: 1.5, mid: -1, high: 2, comp: 0.55, chorus: 0.12, delay: 0.2, delayTime: 0.75, reverb: 0.34, out: -5 }, 'Backing voices': { lowcut: 180, low: -4, mid: -2, high: 4, comp: 0.7, chorus: 0.4, reverb: 0.4, out: -7 },
  'Clean guitar': { amp: 1, ampGain: 0.4, comp: 0.3, reverb: 0.16, space: 1 }, 'Crunch rhythm': { amp: 2, ampGain: 0.45, lowcut: 80, reverb: 0.08, space: 1 }, 'Lead solo': { amp: 3, ampGain: 0.6, lowcut: 90, mid: 2, delay: 0.32, delayTime: 0.75, reverb: 0.2 }, 'Surf': { amp: 1, ampGain: 0.6, high: 3, trem: 0.55, reverb: 0.55 }, 'Dream wash': { amp: 2, ampGain: 0.25, chorus: 0.6, phaser: 0.3, delay: 0.35, reverb: 0.7, space: 2 }, 'Acoustic sparkle': { lowcut: 90, low: -2, mid: -2, high: 5, comp: 0.4, reverb: 0.14, space: 1, out: -1.5 },
  'Bass amp': { amp: 4, ampGain: 0.4, comp: 0.55, out: -3 }, 'Tight bass': { lowcut: 35, low: 2, mid: -2, comp: 0.75, out: -3.5 }, 'Fuzz bass': { amp: 3, ampGain: 0.35, low: 5, comp: 0.5, out: 0.5 },
  'Wide pad': { high: 2, chorus: 0.7, reverb: 0.4 }, 'Slow swirl': { phaser: 0.75, chorus: 0.3, reverb: 0.3 }, 'Tremolo keys': { trem: 0.7, low: 1, reverb: 0.2, out: 1.5 }, 'Dusty keys': { crush: 0.35, low: 2, high: -5, chorus: 0.2, reverb: 0.12, space: 1 }, 'Ducked pad': { pump: 0.75, reverb: 0.35, high: 2, out: 1 },
  'Punchy kit': { low: 3, mid: -2, high: 3, comp: 0.6, drive: 0.12, out: -6 }, 'Room kit': { low: 1, high: 2, comp: 0.35, reverb: 0.22, space: 1, out: -2 }, 'Lo-fi kit': { crush: 0.45, low: 2, high: -4, comp: 0.5, out: -2.5 }, 'Smashed kit': { comp: 0.95, drive: 0.45, high: 3, reverb: 0.1, space: 1, out: -8 },
  Underwater: { low: 4, mid: -8, high: -20, chorus: 0.7, phaser: 0.5, reverb: 0.5 }, 'Broken radio': { lowcut: 350, low: -14, mid: 8, high: -12, crush: 0.7, drive: 0.4, trem: 0.2, out: -10.5 }, 'Deep space': { phaser: 0.5, delay: 0.55, delayTime: 1.5, reverb: 0.85, space: 2 }, 'Robot arcade': { crush: 0.85, chorus: 0.3, mid: 3 },
};
export const GROUPS = { Vocals: ['Clean vocal', 'Up front', 'Tight rap', 'Airy pop', 'Late night R&B', 'Backing voices', 'Big hall', 'Slapback'], Guitar: ['Clean guitar', 'Crunch rhythm', 'Lead solo', 'Surf', 'Dream wash', 'Acoustic sparkle'], Bass: ['Bass amp', 'Tight bass', 'Fuzz bass'], Keys: ['Wide pad', 'Slow swirl', 'Tremolo keys', 'Dusty keys', 'Ducked pad'], Drums: ['Punchy kit', 'Room kit', 'Lo-fi kit', 'Smashed kit'], Strange: ['Telephone', 'Worn tape', 'Loud and dirty', 'Broken radio', 'Underwater', 'Deep space', 'Robot arcade'] };
const homeGroup = t => (t.icon === 'guitar' ? 'Guitar' : t.icon === 'bass' || ['sub', 'bass808', 'reese'].includes(t.inst) ? 'Bass' : { audio: 'Vocals', drums: 'Drums', synth: 'Keys' }[t.type]);

const isOn = (t, n) => Object.keys(FX0).every(k => t.fx[k] === (VOICES[n][k] ?? FX0[k]));
const lookOf = t => Object.keys(VOICES).find(n => isOn(t, n)) || 'Custom';
function fxTab(t) {
  const f = t.fx, live = k => v => { f[k] = v; E.sync(); }, g = GROUPS[S.vg] ? S.vg : homeGroup(t), d = (k, label, min, max, st, fmt, done) => dial('fx-' + k, label, f[k], min, max, st, fmt, live(k), done);
  const box = (name, on, html) => `<section class="unit${on ? ' lit' : ''}"><h3>${name}</h3><div>${html}</div></section>`;
  return `<div class="presets">${select('fx-group', 'Presets for', g, Object.keys(GROUPS).map(x => [x, x]), v => { S.vg = v; draw(); })}<div class="chips" role="group" aria-label="${g} presets">${['Flat', ...GROUPS[g]].map(n => `<button id="fx-${n.replace(/\W/g, '')}" data-act="voice" data-v="${esc(n)}" aria-pressed="${isOn(t, n)}">${esc(n)}</button>`).join('')}</div></div>
  <div class="units">${box('Level', true, dial('fx-vol', 'Volume', t.vol, 0, 1, 0.01, faderDb, v => { t.vol = v; E.sync(); }, null, { zero: 0 }) + dial('fx-pan', 'Pan', t.pan, -1, 1, 0.02, panText, v => { t.pan = v; E.sync(); }))}
  ${box('Tone', f.low || f.mid || f.high || f.lowcut, d('lowcut', 'Rumble cut', 0, 400, 10, v => (v ? v + ' Hz' : 'Off')) + d('low', 'Bass', -20, 12, 0.5, dbs) + d('mid', 'Middle', -20, 12, 0.5, dbs) + d('high', 'Treble', -20, 12, 0.5, dbs))}
  ${box('Amp', f.amp, select('fx-amp', 'Model', f.amp, AMPS.map((a, i) => [i, a[0]]), v => { f.amp = +v; E.sync(); }) + d('ampGain', 'Gain', 0, 1, 0.01, pct))}
  ${box('Squeeze and dirt', f.comp || f.drive || f.crush || f.out, d('comp', 'Compressor', 0, 1, 0.01, pct) + d('drive', 'Drive', 0, 1, 0.01, pct) + d('crush', 'Lo-fi', 0, 1, 0.01, pct) + d('out', 'Output', -18, 12, 0.5, dbs))}
  ${box('Movement', f.chorus || f.phaser || f.trem || f.pump, d('chorus', 'Chorus', 0, 1, 0.01, pct) + d('phaser', 'Phaser', 0, 1, 0.01, pct) + d('trem', 'Tremolo', 0, 1, 0.01, pct) + d('pump', 'Pump', 0, 1, 0.01, pct, () => E.refresh()))}
  ${box('Echo', f.delay, d('delay', 'Amount', 0, 1, 0.01, pct) + select('fx-dt', 'Time', f.delayTime, [[0.25, '1/16'], [0.5, '1/8'], [0.75, 'Dotted 1/8'], [1, '1/4'], [1.5, 'Dotted 1/4']], v => { f.delayTime = +v; E.sync(); }))}
  ${box('Reverb', f.reverb, d('reverb', 'Amount', 0, 1, 0.01, pct) + select('fx-space', 'Space', f.space, SPACES.map((s, i) => [i, s[0]]), v => { f.space = +v; E.sync(); }))}</div>
  <div class="acts up"><button class="btn" id="a-auto" data-act="auto" aria-pressed="${S.auto}">${icon('auto')}${S.auto ? 'Done drawing volume' : 'Draw volume changes'}</button>${t.auto ? act('autoClear', 'Clear the line') : ''}</div>`;
}

const upright = (id, name, val, set, m) => { H[id] = { set, fmt: faderDb }; return `<div class="slot"><span class="up"><input type="range" id="${id}" min="0" max="1" step="0.01" value="${val}" aria-label="${name} volume"></span><div class="meter" data-m="${m}"><i></i></div></div><output id="${id}-o">${faderDb(val)}</output>`; };
function mixer() {
  const p = S.p;
  return `<div class="desk">${p.tracks.map(t => `<div class="strip${t.id === S.tid ? ' on' : ''}${t.mute ? ' muted' : ''}" data-t="${t.id}" style="--c:${t.color}"><button class="pickup" id="mx-n-${t.id}" data-act="stripPick" data-v="${t.id}"><span class="tile">${badge(t)}</span><b>${esc(t.name)}</b></button><button class="fxname" id="mx-f-${t.id}" data-act="stripFx" data-v="${t.id}" aria-label="${esc(t.name)} effects">${esc(lookOf(t))}</button>${dial('mx-p-' + t.id, 'Pan', t.pan, -1, 1, 0.02, panText, v => { t.pan = v; E.sync(); }, null, { cls: 'sm', attrs: `aria-label="${esc(t.name)} pan"` })}${upright('mx-v-' + t.id, esc(t.name), t.vol, v => { t.vol = v; E.sync(); }, t.id)}<div class="mix"><button id="mx-m-${t.id}" data-act="mute" data-v="${t.id}" aria-pressed="${t.mute}" aria-label="Mute ${esc(t.name)}">M</button><button id="mx-s-${t.id}" data-act="solo" data-v="${t.id}" aria-pressed="${t.solo}" aria-label="Solo ${esc(t.name)}">S</button></div></div>`).join('')}
    <div class="strip whole"><button class="pickup" id="mx-master" data-act="master"><span class="tile">${icon('star')}</span><b>Whole song</b></button><button class="fxname" id="mx-look" data-act="master">${LOOKS[p.master.look]?.[0] || 'Off'}</button><div class="slot"><div class="meter" data-m="master"><i></i></div></div><p class="tip">Finish the mix to add punch and loudness.</p></div></div>`;
}

function audioTab(t, c) {
  if (!c) return `<div class="empty"><p>${t.clips.length ? 'Tap a recording to trim, split or tune it.' : 'Press the red button to record. You get a one-bar count-in first. Turn the loop on to keep going round and collect several takes.'}</p><p class="tip">Wear headphones, so the mic doesn't pick up the other tracks.</p>${act('pickAudio', 'Add an audio file', 'file')}${t.clips.length ? '' : `<h3 class="gap">Pick a sound to start with</h3><div class="chips" role="group" aria-label="Starting sound">${['Flat', ...GROUPS[homeGroup(t)]].map(n => `<button id="em-${n.replace(/\W/g, '')}" data-act="voice" data-v="${esc(n)}" aria-pressed="${isOn(t, n)}">${esc(n)}</button>`).join('')}</div>`}</div>`;
  const p = S.p, busy = S.tuning === c.id, st = c.tune || S.tuneDraft || { amount: 1, speed: 25 };
  S.tuneDraft = { amount: st.amount, speed: st.speed };
  return `<div class="cols"><section><h3>${esc(c.name || 'Recording')} <small>${lenText(c)}</small></h3>${c.takes?.length > 1 ? `<div class="chips takes" role="group" aria-label="Takes">${c.takes.map((k, i) => `<button id="tk-${i}" data-act="useTake" data-v="${i}" aria-pressed="${k.id === (c.dry || c.audioId)}">Take ${i + 1}</button>`).join('')}</div>` : ''}${clipActs()}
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
    <h3 class="gap">Split a finished song</h3><div class="acts">${b('splitSong', 'Drums, middle and sides')}</div>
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

const TABS = { audio: [['clip', 'Recording'], ['tools', 'Tools'], ['fx', 'Effects'], ['mic', 'Mic']], drums: [['clip', 'Beat'], ['play', 'Pads'], ['fx', 'Effects']], synth: [['clip', 'Notes'], ['play', 'Keys'], ['fx', 'Effects']] };

let lastClip = null;
export function draw() {
  const el = $('#panel'), t = track(), c = clip(); H = {};
  if (S.lyrics) { el.dataset.view = 'lyrics';
    document.body.classList.remove('closed'); const y = $('#lyr')?.scrollTop; el.style.setProperty('--c', '#ffc93c');
    el.innerHTML = `<div class="ptop"><b class="pname still">Lyrics</b><span class="fill"></span><button class="ico" id="ly-x" data-act="lyrics" aria-label="Close lyrics">${icon('x')}</button></div><textarea id="lyr" aria-label="Lyrics" placeholder="Write your words here. They stay with this song." spellcheck="true" maxlength="20000"></textarea>`;
    $('#lyr').value = S.p.lyrics; if (y) $('#lyr').scrollTop = y; return;
  }
  document.body.classList.toggle('closed', !S.panel || !t);
  if (!t) { el.innerHTML = '<div class="ptop"><p class="pname still">Add a track to get started</p></div>'; return; }
  const tabs = TABS[t.type]; if (!tabs.some(([k]) => k === S.tab)) S.tab = 'clip';
  const keep = ['#pbody', '#steps', '#roll', '.desk', '.ptop .tabs'].map(q => { const n = $(q); return n && [q, n.scrollLeft, n.scrollTop]; }), focus = document.activeElement?.id;
  const body = { clip: { audio: audioTab, drums: beatTab, synth: notesTab }[t.type], fx: fxTab, mic: micTab, tools: toolsTab, play: t.type === 'drums' ? padsTab : keysTab }[S.tab];
  el.style.setProperty('--c', t.color); el.dataset.view = S.mixer ? 'mixer' : S.tab;
  el.innerHTML = `<div class="ptop"><button class="pmix" id="p-mix" data-act="mixer" aria-pressed="${S.mixer && S.panel}">${icon('mixer')}<span>Mixer</span></button><button class="pname" id="p-name" data-act="track" aria-label="${esc(t.name)}, track settings"><span class="tile">${badge(t)}</span><span>${esc(t.name)}</span></button><div class="tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" id="tab-${k}" data-act="tab" data-v="${k}" aria-selected="${S.tab === k && !S.mixer}">${n}</button>`).join('')}</div><button class="ico" id="p-fold" data-act="fold" aria-label="${S.panel ? 'Hide' : 'Show'} editor" aria-expanded="${S.panel}">${icon('down')}</button></div>${S.panel ? `<div class="pbody" id="pbody">${S.mixer ? mixer() : body(t, c)}</div>` : ''}`;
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
