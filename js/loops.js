// Ready-made parts. They are written as steps of a scale, so they always fit your key and your chords.
import { NOTES, SCALES, degree, parentScale } from './theory.js';
import { BEATS } from './drums.js';
import { beatClip, noteClip } from './model.js';

export const PROGS = { minor: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [5, 6, 0, 0], [0, 2, 6, 3], [0, 0, 3, 4]], major: [[0, 4, 5, 3], [0, 5, 3, 4], [5, 3, 0, 4], [1, 4, 0, 5], [0, 3, 0, 4], [3, 4, 2, 5]] };
export const progsFor = p => PROGS[parentScale(p.scale) === 'major' ? 'major' : 'minor'];
export const progOf = p => p.prog || progsFor(p)[0];

export const chord = (p, d, size = 3, base = 53) => Array.from({ length: size }, (_, i) => degree(d + i * 2, p.root, p.scale, base));
export function chordName(p, d) {
  const [a, b, c] = chord(p, d), t = b - a, f = c - a; return NOTES[((a % 12) + 12) % 12] + (f === 6 ? 'dim' : f === 8 ? 'aug' : t === 3 ? 'm' : '');
}
// Turns a chord so it sits close to the middle, which keeps changes smooth
const tuck = ms => ms.map(m => { while (m > 69) m -= 12; while (m < 52) m += 12; return m; }).sort((a, b) => a - b);

// Chords: hits of [beat, length, loudness], played every bar. Bass and tunes: [beat, length, scale step, loudness].
const CH = [
  ['Held pads', 'pad', 4, [[0, 3.9, 0.6]]], ['Soft keys', 'keys', 4, [[0, 1.8, 0.62], [2.5, 1.2, 0.45]]], ['Lo-fi bounce', 'keys', 4, [[0, 1.3, 0.6], [1.75, 0.5, 0.42], [2.5, 1.3, 0.52]]],
  ['House stabs', 'piano', 3, [[0.5, 0.35, 0.7], [1.5, 0.35, 0.65], [2.75, 0.3, 0.7], [3.5, 0.35, 0.6]]], ['Slow strings', 'strings', 3, [[0, 3.95, 0.55]]], ['Organ skank', 'organ', 3, [[1, 0.3, 0.6], [3, 0.3, 0.6]]],
  ['Big synths', 'supersaw', 3, [[0, 0.7, 0.6], [0.75, 0.7, 0.55], [1.5, 1, 0.6], [2.75, 1.1, 0.55]]], ['Choir swell', 'choir', 3, [[0, 3.9, 0.6]]], ['Muted guitar', 'guitar', 3, [[0, 0.4, 0.7], [0.75, 0.3, 0.45], [1.5, 0.4, 0.65], [2.5, 0.3, 0.5], [3, 0.4, 0.7], [3.5, 0.3, 0.45]]], ['Log piano', 'marimba', 4, [[0, 0.5, 0.7], [0.75, 0.5, 0.55], [1.5, 0.5, 0.65], [2.25, 0.5, 0.55], [3.25, 0.5, 0.6]]],
];
const BA = [
  ['Long 808', 'bass808', [[0, 2.4, 0, 0.9], [2.5, 1.4, 0, 0.75]]], ['Bouncy 808', 'bass808', [[0, 0.7, 0, 0.9], [0.75, 0.6, 0, 0.7], [2, 0.7, 0, 0.85], [2.75, 0.5, 4, 0.7], [3.25, 0.6, 0, 0.75]]], ['Drill slides', 'bass808', [[0, 1.4, 0, 0.9], [1.5, 0.9, 7, 0.75], [2.5, 0.7, 4, 0.75], [3.25, 0.7, 0, 0.8]]],
  ['Steady eighths', 'sub', [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((t, i) => [t, 0.42, 0, i % 2 ? 0.6 : 0.85])], ['Off-beat house', 'sub', [0.5, 1.5, 2.5, 3.5].map(t => [t, 0.42, 0, 0.85])], ['Walking', 'sub', [[0, 0.9, 0, 0.85], [1, 0.9, 2, 0.7], [2, 0.9, 4, 0.75], [3, 0.9, 5, 0.7]]],
  ['Octave jumps', 'reese', [[0, 0.45, 0, 0.85], [0.5, 0.4, 7, 0.65], [1.5, 0.45, 0, 0.75], [2, 0.45, 0, 0.8], [2.5, 0.4, 7, 0.65], [3.5, 0.4, 0, 0.7]]], ['Funk line', 'guitar', [[0, 0.4, 0, 0.9], [0.75, 0.25, 0, 0.6], [1.5, 0.4, 6, 0.7], [2, 0.3, 7, 0.75], [2.75, 0.25, 4, 0.65], [3.25, 0.5, 0, 0.8]]],
];
const TU = [
  ['Bell hook', 'bell', [[[0, 1, 4, 0.7], [1, 0.5, 2, 0.6], [1.5, 1, 1, 0.6], [3, 0.8, 2, 0.6]], [[0, 1.5, 0, 0.7], [2, 0.5, 1, 0.55], [2.5, 1.2, 2, 0.6]]]], ['Trap plucks', 'pluck', [[[0, 0.4, 4, 0.8], [0.75, 0.4, 4, 0.6], [1.5, 0.4, 2, 0.7], [2.25, 0.4, 1, 0.6], [3, 0.4, 0, 0.7]], [[0, 0.4, 2, 0.8], [0.75, 0.4, 2, 0.6], [1.5, 0.4, 1, 0.7], [2.25, 0.4, 0, 0.6], [3, 0.7, -1, 0.7]]]],
  ['Flute line', 'flute', [[[0, 1.5, 4, 0.7], [1.5, 0.5, 5, 0.6], [2, 1.8, 2, 0.7]], [[0, 0.9, 1, 0.65], [1, 0.9, 2, 0.65], [2, 1.8, 0, 0.7]]]], ['Music box', 'kalimba', [[0, 4, 2, 4, 7, 4, 2, 4].map((d, i) => [i * 0.5, 0.45, d, i % 2 ? 0.5 : 0.7])]], ['Rising sixteenths', 'pluck', [Array.from({ length: 16 }, (_, i) => [i / 4, 0.22, [0, 2, 4, 7][i % 4] + (i > 7 ? 2 : 0), i % 4 ? 0.45 : 0.75])]],
  ['Lead call', 'lead', [[[0.5, 0.4, 4, 0.7], [1, 0.4, 4, 0.65], [1.5, 0.9, 6, 0.75], [2.5, 1.2, 4, 0.7]], [[0.5, 0.4, 2, 0.7], [1, 0.4, 2, 0.65], [1.5, 0.9, 1, 0.7], [2.5, 1.3, 0, 0.7]]]], ['Arcade run', 'chip', [[0, 2, 4, 7, 9, 7, 4, 2].map((d, i) => [i * 0.5, 0.3, d, 0.6])]], ['Brass hits', 'brass', [[[0, 0.3, 0, 0.85], [0.75, 0.3, 0, 0.7], [1.5, 0.8, 2, 0.8]], [[0, 0.3, 0, 0.85], [0.75, 0.3, 0, 0.7], [1.5, 0.4, 4, 0.8], [2.5, 0.8, 2, 0.75]]]], ['Strings answer', 'strings', [[[2, 1, 4, 0.55], [3, 0.95, 2, 0.5]], [[2, 1.95, 1, 0.55]]]],
];

const over = (p, bars, fn) => noteClip(0, bars * p.meter, bars * p.meter, Array.from({ length: bars }, (_, i) => fn(i).map(n => ({ ...n, t: n.t + i * p.meter })).filter(n => n.t < (i + 1) * p.meter)).flat());

export const LOOPS = [
  ...Object.entries(BEATS).map(([k, b]) => ({ id: 'd-' + k, cat: 'Drums', name: b.name, type: 'drums', kit: b.kit, make: p => beatClip(p, 0, p.meter * 4, k) })),
  ...CH.map(([name, inst, size, hits], i) => ({ id: 'c-' + i, cat: 'Chords', name, type: 'synth', inst, make: p => { const pr = progOf(p); return over(p, pr.length, b => { const ms = tuck(chord(p, pr[b], size)); return hits.flatMap(([t, d, v]) => ms.map((m, k) => ({ m, t: t + (inst === 'keys' || inst === 'guitar' ? k * 0.02 : 0), d, v }))); }); } })),
  ...BA.map(([name, inst, hits], i) => ({ id: 'b-' + i, cat: 'Bass', name, type: 'synth', inst, make: p => { const pr = progOf(p); return over(p, pr.length, b => { const r = degree(pr[b], p.root, p.scale, 28); return hits.map(([t, d, s, v]) => ({ m: s === 7 ? r + 12 : degree(pr[b] + s, p.root, p.scale, 28), t, d, v })); }); } })),
  ...TU.map(([name, inst, bars], i) => ({ id: 't-' + i, cat: 'Melody', name, type: 'synth', inst, make: p => { const pr = progOf(p); return over(p, pr.length, b => bars[b % bars.length].map(([t, d, s, v]) => ({ m: degree(s + (bars.length === 1 ? pr[b] : 0), p.root, p.scale, 55), t, d, v }))); } })),
];
export { SCALES };

// Pad sets for the looper: [name, tempo, drums, bass, chords, melody]
export const PACKS = [
  ['Trap nights', 140, ['d-trap', 'd-drill', 'd-phonk', 'd-jersey'], ['b-0', 'b-1', 'b-2', 'b-6'], ['c-7', 'c-0', 'c-4', 'c-1'], ['t-1', 't-0', 't-2', 't-8']],
  ['Lo-fi bedroom', 80, ['d-lofi', 'd-boombap', 'd-rnb', 'd-trap'], ['b-5', 'b-0', 'b-3', 'b-1'], ['c-2', 'c-1', 'c-8', 'c-0'], ['t-3', 't-0', 't-2', 't-8']],
  ['House party', 124, ['d-house', 'd-jersey', 'd-amapiano', 'd-funk'], ['b-4', 'b-3', 'b-6', 'b-7'], ['c-3', 'c-5', 'c-6', 'c-0'], ['t-4', 't-5', 't-3', 't-7']],
  ['Afro sun', 106, ['d-afro', 'd-amapiano', 'd-reggaeton', 'd-house'], ['b-4', 'b-5', 'b-0', 'b-7'], ['c-9', 'c-8', 'c-5', 'c-1'], ['t-3', 't-2', 't-7', 't-0']],
  ['Night drive', 100, ['d-synthwave', 'd-rock', 'd-dnb', 'd-house'], ['b-3', 'b-6', 'b-5', 'b-4'], ['c-6', 'c-0', 'c-4', 'c-7'], ['t-5', 't-4', 't-6', 't-8']],
  ['Band room', 112, ['d-rock', 'd-funk', 'd-boombap', 'd-synthwave'], ['b-7', 'b-5', 'b-3', 'b-6'], ['c-8', 'c-5', 'c-1', 'c-3'], ['t-7', 't-2', 't-5', 't-8']],
];
