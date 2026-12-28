// Synth voices built from oscillators, so they weigh nothing and work offline.
import { midiToHz } from './theory.js';

// osc: [wave, semitones, cents, level]. fm: [ratio, depth, decay]. cut: [base Hz, envelope Hz, decay, resonance]
export const INSTRUMENTS = {
  keys: { name: 'Electric piano', osc: [['sine', 0, 0, 0.8], ['sine', 12, 3, 0.12]], fm: [1, 1.4, 0.5], a: 0.003, d: 1.6, s: 0.12, r: 0.25 },
  piano: { name: 'Soft piano', osc: [['triangle', 0, 0, 0.7], ['triangle', 0, 5, 0.35], ['sine', 12, 0, 0.16]], cut: [700, 3600, 0.35, 0.4], a: 0.003, d: 1.3, s: 0.06, r: 0.2 },
  sub: { name: 'Sub bass', osc: [['sine', 0, 0, 0.95], ['triangle', 0, 0, 0.35]], cut: [420, 500, 0.12, 0.5], a: 0.006, d: 0.6, s: 0.7, r: 0.08 },
  bass808: { name: '808', osc: [['sine', 0, 0, 1.1]], drop: [14, 0.035], a: 0.002, d: 2.2, s: 0.25, r: 0.18, dist: true },
  pluck: { name: 'Pluck', osc: [['sawtooth', 0, -5, 0.4], ['square', 0, 6, 0.3]], cut: [500, 5200, 0.12, 3], a: 0.002, d: 0.35, s: 0.02, r: 0.12 },
  lead: { name: 'Lead', osc: [['sawtooth', 0, -8, 0.32], ['sawtooth', 0, 8, 0.32], ['square', -12, 0, 0.14]], cut: [1800, 2600, 0.4, 2], a: 0.01, d: 0.5, s: 0.75, r: 0.12 },
  pad: { name: 'Warm pad', osc: [['sawtooth', 0, -11, 0.2], ['sawtooth', 0, 10, 0.2], ['triangle', 12, 3, 0.16]], cut: [650, 900, 1.2, 0.8], a: 0.35, d: 1.5, s: 0.85, r: 0.9 },
  strings: { name: 'Strings', osc: [['sawtooth', 0, -7, 0.22], ['sawtooth', 0, 7, 0.22], ['sawtooth', 12, 2, 0.1]], cut: [2200, 1200, 0.6, 0.4], a: 0.14, d: 0.8, s: 0.9, r: 0.4 },
  organ: { name: 'Organ', osc: [['sine', 0, 0, 0.45], ['sine', 12, 0, 0.3], ['sine', 19, 0, 0.18], ['sine', 24, 0, 0.12]], a: 0.006, d: 0.1, s: 1, r: 0.06 },
  supersaw: { name: 'Supersaw', osc: [['sawtooth', 0, -18, 0.17], ['sawtooth', 0, -7, 0.17], ['sawtooth', 0, 6, 0.17], ['sawtooth', 0, 17, 0.17], ['sawtooth', 12, 3, 0.08]], cut: [3800, 5200, 0.5, 0.6], a: 0.008, d: 0.7, s: 0.8, r: 0.25 },
  reese: { name: 'Growl bass', osc: [['sawtooth', 0, -14, 0.34], ['sawtooth', 0, 14, 0.34], ['sine', 0, 0, 0.4]], cut: [340, 900, 0.3, 2], a: 0.008, d: 0.6, s: 0.8, r: 0.1 },
  guitar: { name: 'Muted guitar', osc: [['triangle', 0, 0, 0.6], ['sawtooth', 0, 4, 0.2], ['square', 12, 0, 0.06]], cut: [420, 4200, 0.09, 1.2], a: 0.002, d: 0.55, s: 0.03, r: 0.1 },
  kalimba: { name: 'Kalimba', osc: [['sine', 0, 0, 0.75], ['sine', 33.9, 0, 0.1]], a: 0.002, d: 0.7, s: 0, r: 0.25 },
  marimba: { name: 'Marimba', osc: [['sine', 0, 0, 0.8], ['sine', 24, 0, 0.16]], a: 0.002, d: 0.32, s: 0, r: 0.12 },
  flute: { name: 'Flute', osc: [['sine', 0, 0, 0.7], ['triangle', 0, 4, 0.2], ['sine', 12, 0, 0.1]], a: 0.06, d: 0.4, s: 0.85, r: 0.16, vib: [5.2, 9] },
  brass: { name: 'Brass', osc: [['sawtooth', 0, -4, 0.3], ['sawtooth', 0, 5, 0.3]], cut: [500, 3600, 0.25, 0.9], a: 0.035, d: 0.35, s: 0.7, r: 0.12 },
  choir: { name: 'Choir', osc: [['triangle', 0, -9, 0.32], ['triangle', 0, 9, 0.32], ['sawtooth', 0, 0, 0.07]], cut: [900, 500, 0.8, 1.4], a: 0.22, d: 1, s: 0.9, r: 0.6, vib: [4.6, 8] },
  chip: { name: '8-bit', osc: [['square', 0, 0, 0.34]], a: 0.001, d: 0.2, s: 0.7, r: 0.03 },
  bell: { name: 'Bell', osc: [['sine', 0, 0, 0.6]], fm: [3.5, 2.6, 0.9], a: 0.002, d: 1.8, s: 0, r: 0.9 },
};

let shape;
const softClip = () => (shape ||= Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 2.4) * 0.85));

// dur = Infinity holds the note until .stop(time)
export function playNote(ctx, dest, inst, midi, t, dur = Infinity, vel = 0.8) {
  const I = INSTRUMENTS[inst] || INSTRUMENTS.keys, hz = midiToHz(midi), amp = ctx.createGain(), nodes = [], peak = vel * 0.42;
  let head = amp;
  if (I.dist) { const w = ctx.createWaveShaper(); w.curve = softClip(); amp.connect(w); w.connect(dest); } else amp.connect(dest);
  if (I.cut) {
    const f = ctx.createBiquadFilter(), [base, env, dec, q] = I.cut, track = 0.6 + 0.4 * (hz / 261);
    f.type = 'lowpass'; f.Q.value = q;
    f.frequency.setValueAtTime(Math.min(18000, (base + env * vel) * track), t);
    f.frequency.setTargetAtTime(Math.min(18000, base * track), t, dec);
    f.connect(amp); head = f;
  }
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peak, t + I.a);
  amp.gain.setTargetAtTime(peak * I.s, t + I.a, I.d / 3);
  for (const [type, semi, cents, level] of I.osc) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = hz * 2 ** (semi / 12);
    o.type = type; o.detune.value = cents; g.gain.value = level;
    o.frequency.setValueAtTime(I.drop ? f * 2 ** (I.drop[0] / 12) : f, t);
    if (I.drop) o.frequency.setTargetAtTime(f, t, I.drop[1]);
    if (I.fm) {
      const m = ctx.createOscillator(), mg = ctx.createGain(), [ratio, depth, dec] = I.fm;
      m.frequency.value = f * ratio; mg.gain.setValueAtTime(f * depth * vel, t); mg.gain.setTargetAtTime(f * depth * 0.12, t, dec);
      m.connect(mg); mg.connect(o.frequency); nodes.push(m);
    }
    if (I.vib) { const v = ctx.createOscillator(), vg = ctx.createGain(); v.frequency.value = I.vib[0]; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(I.vib[1], t + 0.5); v.connect(vg); vg.connect(o.detune); nodes.push(v); }
    o.connect(g); g.connect(head); nodes.push(o);
  }
  nodes.forEach(n => n.start(t));
  let ended = false;
  const stop = (at, fast) => {
    if (ended && !fast) return;
    ended = true;
    const off = Math.max(at, t + I.a + 0.002), r = fast ? 0.02 : I.r;
    amp.gain.cancelScheduledValues(off); amp.gain.setTargetAtTime(0, off, r / 3);
    nodes.forEach(n => n.stop(off + r * 2.5));
  };
  if (dur < Infinity) stop(t + dur);
  const voice = { stop, done: false };
  nodes[nodes.length - 1].onended = () => { voice.done = true; amp.disconnect(); };
  return voice;
}

// Plays a recording across the keys: faster is higher, like a classic sampler.
export function playSample(ctx, dest, buf, root, midi, t, dur = Infinity, vel = 0.8) {
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; s.playbackRate.value = 2 ** ((midi - root) / 12);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.004); s.connect(g); g.connect(dest); s.start(t);
  const voice = { done: false, stop(at, fast) { const off = Math.max(at, t + 0.006); g.gain.cancelScheduledValues(off); g.gain.setTargetAtTime(0, off, fast ? 0.006 : 0.04); try { s.stop(off + (fast ? 0.04 : 0.25)); } catch { /* ended */ } } };
  s.onended = () => { voice.done = true; g.disconnect(); }; if (dur < Infinity) voice.stop(t + dur); return voice;
}
