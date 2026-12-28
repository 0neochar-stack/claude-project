import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from '../js/lab.js';
import { trackPitch } from '../js/dsp.js';
import { scaleStep, degree, midiToHz } from '../js/theory.js';

const R = 48000, voice = (secs, hz) => { let ph = 0; return Float32Array.from({ length: Math.round(R * secs) }, (_, i) => { ph += (typeof hz === 'function' ? hz(i / R) : hz) / R; let s = 0; for (let h = 1; h <= 10; h++) s += Math.sin(2 * Math.PI * h * ph) / h; return s * 0.2; }); };
const med = x => { const v = [...trackPitch(x, R).f0].filter(Boolean).sort((a, b) => a - b); return v[v.length >> 1]; }, cents = (a, b) => 1200 * Math.log2(a / b), rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

test('fft round trip', () => { const re = Float32Array.from({ length: 1024 }, rnd), im = new Float32Array(1024), a = re.slice(); lab.fft(re, im); lab.fft(re, im, true); assert.ok(re.every((v, i) => Math.abs(v - a[i]) < 1e-4)); });
test('scale steps', () => { assert.equal(scaleStep(69, 2, 9, 'minor'), 72); assert.equal(scaleStep(72, -2, 9, 'minor'), 69); assert.equal(scaleStep(60, 7, 0, 'major'), 72); assert.equal(degree(0, 9, 'minor', 48), 57); assert.equal(degree(4, 0, 'major', 60), 67); });
test('harmonies land on the right scale note', () => {
  for (const [opts, want] of [[{ steps: 2 }, 72], [{ steps: 4 }, 76], [{ steps: -2 }, 65], [{ octave: -1 }, 57], [{ octave: 1 }, 81]]) {
    const [o] = lab.harmony([voice(0.8, 440)], R, { root: 9, scale: 'minor', ...opts }), got = med(o); assert.ok(Math.abs(cents(got, midiToHz(want))) < 25, `${JSON.stringify(opts)} gave ${got}, wanted ${midiToHz(want)}`); assert.ok(rms(o) > 0.05);
  }
});
test('speed changes length, not pitch', () => { const x = voice(1.5, 220); for (const f of [0.6, 0.85, 1.3, 1.9]) { const [o] = lab.stretch([x], R, f); assert.equal(o.length, Math.round(x.length * f)); assert.ok(Math.abs(cents(med(o), 220)) < 8, `${f}: ${med(o)}`); assert.ok(Math.abs(20 * Math.log10(rms(o) / rms(x))) < 1, `${f} loudness`); } });
test('pitch changes pitch, not length', () => { const x = voice(1, 220); for (const s of [-7, -2, 3, 12]) { const [o] = lab.pitchShift([x], R, s); assert.equal(o.length, x.length); assert.ok(Math.abs(cents(med(o), 220 * 2 ** (s / 12))) < 10, `${s}: ${med(o)}`); } });
test('clean-up removes hiss and keeps the voice', () => {
  const v = voice(3, 200), x = Float32Array.from(v, (s, i) => (i > R && i < 2 * R ? s : 0) + rnd() * 0.03), [o] = lab.denoise([x], R), db = (a, b) => 20 * Math.log10(rms(a) / rms(b));
  assert.ok(db(o.subarray(9000, R - 9000), x.subarray(9000, R - 9000)) < -12, 'hiss ' + db(o.subarray(9000, R - 9000), x.subarray(9000, R - 9000))); assert.ok(Math.abs(db(o.subarray(R + 9000, 2 * R - 9000), x.subarray(R + 9000, 2 * R - 9000))) < 1);
});
test('levelling brings quiet and loud closer', () => { const x = voice(4, 200).map((v, i) => v * (i < 2 * R ? 0.2 : 1)), [o] = lab.level([x], R), gap = a => 20 * Math.log10(rms(a.subarray(2.5 * R, 3.5 * R)) / rms(a.subarray(0.5 * R, 1.5 * R))); assert.ok(gap(x) > 13 && gap(o) < 6, `${gap(x)} -> ${gap(o)}`); });
test('humming becomes the right notes', () => {
  const tune = [[57, 1], [60, 1], [64, 0.5], [62, 1.5]], sec = 0.5, x = new Float32Array(R * 2.4); let at = 0; for (const [m, d] of tune) { x.set(voice(d * sec * 0.86, midiToHz(m) * 1.012), Math.round(at * sec * R)); at += d; }
  const n = lab.humNotes([x], R, { root: 9, scale: 'minor', bpm: 120 }); assert.deepEqual(n.map(k => [k.m, k.t]), [[57, 0], [60, 1], [64, 2], [62, 2.5]]);
});
test('loudness matches the standard: a full-scale 997 Hz tone in one side is -3.0 LUFS', () => { const s = Float32Array.from({ length: R * 3 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / R)); assert.ok(Math.abs(lab.loudness([s, new Float32Array(s.length)], R) + 3.01) < 0.1); assert.equal(lab.loudness([new Float32Array(R)], R), -Infinity); });
test('a sound knows its own root note', () => assert.equal(lab.rootOf([voice(0.6, 330)], R), 64));

// A small band with a known tempo and key: kick, snare, hats, bass and chords
function band(bpm, chords, secs = 20, r = 22050) {
  const n = secs * r, x = new Float32Array(n), beat = (60 / bpm) * r, add = (at, len, f) => { for (let i = 0; i < len && Math.round(at) + i < n; i++) x[Math.round(at) + i] += f(i / r, i); };
  const tone = (at, len, m, g) => add(at, len, (t, i) => { let s = 0; for (let h = 1; h < 6; h++) s += Math.sin(6.28318 * midiToHz(m) * h * t) / h ** 1.6; return s * g * Math.min(1, i / 200, (len - i) / 400) * Math.exp(-t * 0.8); });
  for (let b = 0; b * beat < n; b++) {
    if (b % 2 === 0) add(b * beat, r * 0.2, t => Math.sin(6.28318 * (50 * t + 4 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * 14) * 0.8); else add(b * beat, r * 0.12, t => rnd() * Math.exp(-t * 30) * 0.8);
    for (const h of [0, 0.5]) add((b + h) * beat, r * 0.04, t => rnd() * Math.exp(-t * 120) * 0.3);
    if (b % 4 === 0) { const c = chords[(b / 4) % chords.length]; tone(b * beat, beat * 3.8, c[0] - 12, 0.2); c.forEach(m => tone(b * beat, beat * 3.8, m, 0.08)); }
  }
  return x;
}
test('finds the tempo, to a tenth or its double', () => { for (const bpm of [74, 88, 97.5, 120, 128, 141, 174]) { const t = lab.findTempo([band(bpm, [[57, 60, 64], [53, 57, 60]])], 22050); assert.ok([0.5, 1, 2].some(k => Math.abs(t * k - bpm) <= 0.3), `${bpm} heard as ${t}`); } });
test('finds the key', () => { for (const [root, scale, ch] of [[9, 'minor', [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]], [0, 'major', [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]], [4, 'major', [[52, 56, 59], [57, 61, 64], [59, 63, 66], [52, 56, 59]]]]) assert.deepEqual(lab.findKey([band(100, ch)], 22050), { root, scale }); });
test('silence and noise have no tempo or key to report', () => { assert.equal(lab.findTempo([new Float32Array(22050 * 8)], 22050), null); assert.equal(lab.findKey([new Float32Array(22050 * 8)], 22050), null); assert.equal(lab.findTempo([Float32Array.from({ length: 22050 * 8 }, rnd)], 22050), null); });
