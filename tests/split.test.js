import test from 'node:test';
import assert from 'node:assert/strict';
import { splitMix } from '../js/lab.js';
import { LOOPS } from '../js/loops.js';

const R = 44100, n = R * 4; let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const tone = (hz, g, on = () => 1) => Float32Array.from({ length: n }, (_, i) => { let s = 0; for (let h = 1; h < 6; h++) s += Math.sin((6.28318 * hz * h * i) / R) / h; return s * g * on(i / R); });
const voice = tone(233, 0.14, t => 0.6 + 0.4 * Math.sin(t * 5)), chordL = tone(311, 0.12), chordR = tone(392, 0.12), drums = Float32Array.from({ length: n }, (_, i) => { const t = (i / R) % 0.5; return rnd() * Math.exp(-t * 45) * 0.9; });
const L = voice.map((v, i) => v + chordL[i] + drums[i]), Rr = voice.map((v, i) => v + chordR[i] + drums[i]);
const match = (a, b) => { let ab = 0, aa = 0, bb = 0; for (let i = R / 2; i < n - R / 2; i++) { ab += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; } return ab / Math.sqrt(aa * bb); };

test('splitting a mix separates drums, middle and sides', () => {
  const o = splitMix([L, Rr], R);
  assert.ok(match(o.drums[0], drums) > 0.9, 'drums ' + match(o.drums[0], drums)); assert.ok(match(o.middle[0], voice) > 0.9, 'middle ' + match(o.middle[0], voice)); assert.ok(match(o.sides[0], chordL) > 0.9, 'sides ' + match(o.sides[0], chordL)); assert.ok(match(o.sides[1], chordR) > 0.9);
  let worst = 0; for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(o.drums[0][i] + o.middle[0][i] + o.sides[0][i] - L[i])); assert.ok(worst < 1e-3, 'adds back up ' + worst);
});
test('a mono file has nothing at the sides', () => { const o = splitMix([L], R); assert.ok(Math.max(...o.sides[0].slice(0, 50000).map(Math.abs)) < 1e-3); });
test('loop ids are unique', () => assert.equal(new Set(LOOPS.map(l => l.id)).size, LOOPS.length));
