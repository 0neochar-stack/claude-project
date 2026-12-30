// The clip tools: harmonies, speed, pitch, clean-up, humming to notes, tempo and key finding.
// Pure maths, so it runs in the worker and in the tests.
import { movePitch, toMono, trackPitch } from './dsp.js';
import { SCALES, hzToMidi, midiToHz, scaleStep, snapNote } from './theory.js';

export function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = ((inverse ? 2 : -2) * Math.PI) / len, h = len >> 1, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + h; k++) {
        const m = k + h, xr = re[m] * cr - im[m] * ci, xi = re[m] * ci + im[m] * cr;
        re[m] = re[k] - xr; im[m] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/* ---------- voice ---------- */

// A second singer, `steps` scale notes away (or whole octaves), following the same phrasing.
export function harmony(channels, rate, { root = 0, scale = 'major', steps = 2, octave = 0 }) {
  const mono = toMono(channels), { f0, hop } = trackPitch(mono, rate), ratio = new Float32Array(f0.length).fill(1);
  const k = 1 - Math.exp(-((hop / rate) * 1000) / 28); let prev = null, shift = null;
  for (let f = 0; f < f0.length; f++) {
    if (!f0[f]) { prev = null; shift = null; continue; }
    const m = hzToMidi(f0[f]); prev = snapNote(m, root, scale, prev);
    const want = (octave ? prev + 12 * octave : scaleStep(prev, steps, root, scale)) - prev + (prev - m) * 0.7; // tighter than the lead, not robotic
    shift = shift === null ? want : shift + (want - shift) * k; ratio[f] = 2 ** (shift / 12);
  }
  return movePitch(channels, rate, mono, f0, hop, ratio);
}

// Finds the notes in a hummed or sung line. Times come back in beats.
export function humNotes(channels, rate, { root = 0, scale = 'chromatic', bpm = 100 }) {
  const x = toMono(channels), { f0, hop } = trackPitch(x, rate), sec = hop / rate, beat = 60 / bpm, out = []; let prev = null, cur = null;
  const close = f => { if (cur && (f - cur.f) * sec >= 0.09) out.push({ m: cur.m, a: cur.f * sec, b: f * sec, v: cur.pk }); cur = null; };
  for (let f = 0; f <= f0.length; f++) {
    if (!f0[f]) { close(f); prev = null; continue; }
    const m = snapNote(hzToMidi(f0[f]), root, scale, prev); prev = m;
    if (cur && cur.m !== m) close(f);
    cur ||= { m, f, pk: 0 };
    for (let i = f * hop, e = Math.min(x.length, i + hop); i < e; i += 8) cur.pk = Math.max(cur.pk, Math.abs(x[i]));
  }
  const top = Math.max(0.01, ...out.map(n => n.v)), q = t => Math.round((t / beat) * 4) / 4, notes = [];
  for (const n of out) {
    const t = q(n.a), last = notes[notes.length - 1], d = Math.max(0.25, q(n.b) - t);
    if (last && t < last.t + last.d) { if (t <= last.t) { if (d > last.d) Object.assign(last, { m: n.m, d }); continue; } last.d = t - last.t; }
    notes.push({ m: n.m, t, d, v: Math.round((0.45 + 0.5 * (n.v / top)) * 100) / 100 });
  }
  return notes;
}

/* ---------- speed and pitch ---------- */

// WSOLA: slides overlapping slices to where they match best, so speed changes without pitch.
export function stretch(channels, rate, factor) {
  if (Math.abs(factor - 1) < 1e-3) return channels.map(c => c.slice());
  const N = channels[0].length, H = Math.round(rate * 0.02), W = H * 2, S = Math.round(rate * 0.011), M = Math.max(1, Math.round(N * factor)), x = toMono(channels);
  const outs = channels.map(() => new Float32Array(M)), win = Float32Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W));
  const match = (a, b) => { let s = 0, e = 1e-6; for (let i = 0; i < W; i += 6) { const p = x[a + i] || 0; s += p * (x[b + i] || 0); e += p * p; } return s / Math.sqrt(e); };
  let prev = 0;
  for (let k = 0; k * H - H < M; k++) {
    const want = Math.round((k * H) / factor) - H; let at = want;
    if (k) {
      let best = -Infinity; const to = prev + H;
      for (let d = -S; d <= S; d += 6) { const v = match(want + d, to); if (v > best) { best = v; at = want + d; } }
      const mid = at; for (let d = -5; d <= 5; d++) { const v = match(mid + d, to); if (v > best) { best = v; at = mid + d; } }
    }
    const o = k * H - H;
    for (let c = 0; c < outs.length; c++) for (let i = Math.max(0, -o), e = Math.min(W, M - o); i < e; i++) outs[c][o + i] += (channels[c][at + i] || 0) * win[i];
    prev = at;
  }
  return outs;
}

export function pitchShift(channels, rate, semis) {
  const r = 2 ** (semis / 12), N = channels[0].length;
  return stretch(channels, rate, r).map(x => {
    const o = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = i * r, k = Math.floor(p), f = p - k, a = x[k - 1] || 0, b = x[k] || 0, c = x[k + 1] || 0, d = x[k + 2] || 0;
      o[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
    return o;
  });
}

export const reverse = channels => channels.map(c => c.slice().reverse());

/* ---------- clean-up ---------- */

// Learns the hiss from the quietest moments, then turns down whatever sounds like it.
export function denoise(channels, rate) {
  const N = 2048, hop = N / 4, half = N / 2, win = Float32Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)));
  return channels.map(x => {
    const frames = Math.ceil(x.length / hop) + 3, re = new Float32Array(N), im = new Float32Array(N), out = new Float32Array(x.length), power = new Float32Array(half + 1);
    const load = f => { const s = (f - 3) * hop; for (let i = 0; i < N; i++) { re[i] = (x[s + i] || 0) * win[i]; im[i] = 0; } fft(re, im); };
    const energy = []; for (let f = 3; f < frames - 3; f++) { let e = 0; for (let i = 0, s = (f - 3) * hop; i < N; i += 3) e += (x[s + i] || 0) ** 2; if (e > 1e-7) energy.push([e, f]); }
    if (energy.length < 8) return x.slice();
    energy.sort((a, b) => a[0] - b[0]); const quiet = energy.slice(0, Math.max(4, Math.min(300, Math.floor(energy.length * 0.1))));
    for (const [, f] of quiet) { load(f); for (let i = 0; i <= half; i++) power[i] += (re[i] ** 2 + im[i] ** 2) / quiet.length; }
    const g = new Float32Array(half + 1).fill(1), raw = new Float32Array(half + 1);
    for (let f = 0; f < frames; f++) {
      load(f);
      for (let i = 0; i <= half; i++) { const p = re[i] ** 2 + im[i] ** 2; raw[i] = Math.max(0.05, 1 - (5 * power[i]) / (p + 1e-12)); }
      for (let i = 0; i <= half; i++) { const s = (raw[Math.max(0, i - 1)] + 2 * raw[i] + raw[Math.min(half, i + 1)]) / 4; g[i] = Math.max(s, g[i] * 0.72); }
      for (let i = 0; i <= half; i++) { re[i] *= g[i]; im[i] *= g[i]; if (i && i < half) { re[N - i] *= g[i]; im[N - i] *= g[i]; } }
      fft(re, im, true); const s = (f - 3) * hop;
      for (let i = Math.max(0, -s), e = Math.min(N, x.length - s); i < e; i++) out[s + i] += re[i] * win[i] * 0.5;
    }
    return out;
  });
}

// Rides the volume so quiet words come up and loud ones come down
export function level(channels, rate) {
  const x = toMono(channels), hop = Math.round(rate * 0.05), n = Math.ceil(x.length / hop) + 1, rms = new Float32Array(n);
  for (let k = 0; k < n; k++) { let s = 0, c = 0; for (let i = Math.max(0, (k - 3) * hop), e = Math.min(x.length, (k + 3) * hop); i < e; i += 4) { s += x[i] ** 2; c++; } rms[k] = Math.sqrt(s / (c || 1)); }
  const loud = [...rms].sort((a, b) => b - a)[Math.floor(n * 0.05)] || 0, live = [...rms].filter(v => v > loud * 0.08).sort((a, b) => a - b), aim = live[Math.floor(live.length * 0.6)] || 0;
  if (!aim) return channels.map(c => c.slice());
  const gain = rms.map(v => (v > loud * 0.05 ? Math.min(2.8, Math.max(0.4, (aim / v) ** 0.75)) : 1));
  for (let k = 1; k < n; k++) gain[k] = gain[k - 1] + (gain[k] - gain[k - 1]) * 0.35;
  const outs = channels.map(c => c.map((v, i) => { const p = i / hop, k = Math.floor(p); return v * (gain[k] + (gain[Math.min(n - 1, k + 1)] - gain[k]) * (p - k)); }));
  let pk = 0; for (const o of outs) for (const v of o) pk = Math.max(pk, Math.abs(v));
  if (pk > 0) for (const o of outs) for (let i = 0; i < o.length; i++) o[i] *= 0.89 / pk;
  return outs;
}

/* ---------- listening ---------- */

const thin = (channels, rate, target) => { const x = toMono(channels), D = Math.max(1, Math.round(rate / target)), y = new Float32Array(Math.floor(x.length / D)); for (let i = 0; i < y.length; i++) { let s = 0; for (let j = 0; j < D; j++) s += x[i * D + j]; y[i] = s / D; } return [y, rate / D]; };

// How much new sound starts in each 5 ms, counted across bands so a held bass note stays quiet
function onsets(x, r, R) {
  const N = 1024, half = N / 2, hop = r / R, n = Math.max(0, Math.floor((x.length - N) / hop)), re = new Float32Array(N), im = new Float32Array(N), env = new Float32Array(n);
  const edge = [0]; for (let f = 60; f < r / 2; f *= 1.32) { const b = Math.round((f * N) / r); if (b > edge[edge.length - 1]) edge.push(Math.min(half, b)); }
  const B = edge.length - 1, past = [0, 1, 2, 3].map(() => new Float32Array(B)), win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let k = 0; k < n; k++) {
    const s = Math.round(k * hop), now = past[k % 4], old = past[(k + 1) % 4]; for (let i = 0; i < N; i++) { re[i] = x[s + i] * win[i]; im[i] = 0; } fft(re, im);
    let flux = 0; for (let b = 0; b < B; b++) { let e = 0; for (let i = edge[b]; i < edge[b + 1]; i++) e += re[i] ** 2 + im[i] ** 2; const v = Math.log(1 + 0.5 * Math.sqrt(e / (edge[b + 1] - edge[b]))); const was = old[b]; now[b] = v; if (k > 3 && v > was) flux += v - was; } env[k] = flux;
  }
  return env;
}

export function findTempo(channels, rate) {
  const R = 200, [x, r] = thin(channels, rate, 22050), raw = onsets(x, r, R), n = raw.length; if (n < R * 4) return null;
  const env = new Float32Array(n); let run = 0; const w = R / 2; for (let i = 0; i < n; i++) { run += raw[i] - (i >= w ? raw[i - w] : 0); env[i] = Math.max(0, raw[i] - run / Math.min(i + 1, w)); }
  let mean = 0; for (const v of env) mean += v / n; for (let i = 0; i < n; i++) env[i] -= mean;
  const memo = new Map(), ac = L => { if (L >= n - R || L < 1) return 0; if (!memo.has(L)) { let s = 0; for (let i = 0; i + L < n; i++) s += env[i] * env[i + L]; memo.set(L, s / (n - L)); } return memo.get(L); };
  const zero = ac(0) || env.reduce((s, v) => s + v * v, 0) / n; if (zero < 1e-6) return null;
  const near = L => { const k = Math.round(L); return Math.max(ac(k - 2), ac(k - 1), ac(k), ac(k + 1), ac(k + 2)); };
  let best = 0, bpm = 0;
  for (let b = 60; b <= 190; b += 0.5) { const L = (60 * R) / b, s = (near(L) + 0.5 * near(L / 2) + 0.8 * near(L * 2) + near(L * 4)) * Math.exp(-0.5 * (Math.log2(b / 112) / 0.8) ** 2); if (s > best) { best = s; bpm = b; } }
  if (!bpm || best / zero < 0.3) return null;
  for (const [mult, slack] of [[4, 0.012], [8, 0.005], [16, 0.003]]) { // a longer count gives a finer answer
    const L = (60 * R * mult) / bpm; if (L > n * 0.75) break;
    let v = -Infinity, at = L; for (let l = Math.floor(L * (1 - slack)) - 1; l <= L * (1 + slack) + 1; l++) { const q = ac(l); if (q > v) { v = q; at = l; } }
    const a = ac(at - 1), c = ac(at + 1), d = a - 2 * v + c; bpm = (60 * R * mult) / (at + (d < 0 ? (0.5 * (a - c)) / d : 0));
  }
  return Math.abs(bpm - Math.round(bpm)) < 0.3 ? Math.round(bpm) : Math.round(bpm * 10) / 10;
}

const LOW = 66; // kick drums ring below this and would pass for bass notes
export function findKey(channels, rate) {
  const [y, r] = thin(channels, rate, 11025), N = 8192, all = new Float32Array(12), low = new Float32Array(12), start = new Float32Array(12);
  const re = new Float32Array(N), im = new Float32Array(N), lo = Math.ceil((LOW * N) / r), hi = Math.min(N / 2 - 2, Math.floor((1500 * N) / r)), step = Math.max(N / 4, Math.floor(y.length / 500)); let first = -1;
  for (let s = 0; s + N / 2 < y.length; s += step) {
    for (let i = 0; i < N; i++) { re[i] = (y[s + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im); const mag = new Float32Array(hi + 8); let top = 0; for (let i = Math.max(0, lo - 7); i < hi + 8; i++) { mag[i] = Math.hypot(re[i], im[i]); if (mag[i] > top) top = mag[i]; } if (top < 2) continue;
    if (first < 0) first = s; const pk = [];
    for (let i = lo; i <= hi; i++) {
      const a = mag[i]; if (a < top * 0.04 || a < mag[i - 1] || a <= mag[i + 1]) continue;
      const around = (mag[i - 6] + mag[i - 5] + mag[i + 5] + mag[i + 6]) / 4; if (a < around * 3) continue; // drums are wide, notes are narrow
      const d = mag[i - 1] - 2 * a + mag[i + 1], m = hzToMidi(((i + (d < 0 ? (0.5 * (mag[i - 1] - mag[i + 1])) / d : 0)) * r) / N); pk.push([m, a]);
    }
    let bass = null;
    for (const [m, a] of pk) {
      const echo = pk.some(([q, b]) => b > a * 0.5 && [12, 19.02, 24, 27.86, 31.02].some(h => Math.abs(m - q - h) < 0.35)), n = Math.round(m); if (Math.abs(m - n) > 0.4) continue; // overtones of a lower note count for little
      const w = Math.sqrt(a / top) * (echo ? 0.2 : 1), c = ((n % 12) + 12) % 12; all[c] += w; if (!bass && m < 57 && a > top * 0.15) { bass = [c, w]; low[c] += w; } if (s - first < r * 1.2) start[c] += w;
    }
  }
  if (!all.some(v => v > 0)) return null;
  const sum = a => a.reduce((s, v) => s + v, 0) || 1;
  // Which seven notes hold nearly everything, then which of them feels like home
  const total = sum(all), ls = sum(low), ss = sum(start); let best = null;
  const home = { major: [1, 0, 0.1, 0, 0.5, 0.2, 0, 0.7, 0, 0.1, 0, 0], minor: [1, 0, 0, 0.5, 0, 0.2, 0, 0.7, 0.1, 0, 0.1, 0] };
  for (const scale in home) for (let root = 0; root < 12; root++) {
    let fit = 0, chord = 0; for (let i = 0; i < 12; i++) { const v = all[(i + root) % 12] / total; if (SCALES[scale].includes(i) || (scale === 'minor' && i === 11 && all[(root + 11) % 12] > all[(root + 10) % 12])) fit += v; chord += v * home[scale][i]; }
    const c = fit * 3 + chord + 0.2 * (low[root] / ls) + 0.9 * ((start[root] + start[(root + (scale === 'major' ? 4 : 3)) % 12] + start[(root + 7) % 12]) / ss);
    if (!best || c > best.c) best = { root, scale, c };
  }
  return { root: best.root, scale: best.scale };
}

// Loudness the way streaming services measure it (ITU-R BS.1770, in LUFS)
export function loudness(channels, rate) {
  const biquad = (x, [b0, b1, b2, a1, a2]) => { const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
  const k1 = Math.tan((Math.PI * 1681.974450955533) / rate), Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416, Q = 0.7071752369554196, a0 = 1 + k1 / Q + k1 * k1;
  const shelf = [(Vh + (Vb * k1) / Q + k1 * k1) / a0, (2 * (k1 * k1 - Vh)) / a0, (Vh - (Vb * k1) / Q + k1 * k1) / a0, (2 * (k1 * k1 - 1)) / a0, (1 - k1 / Q + k1 * k1) / a0];
  const k2 = Math.tan((Math.PI * 38.13547087602444) / rate), q2 = 0.5003270373238773, c0 = 1 + k2 / q2 + k2 * k2, high = [1, -2, 1, (2 * (k2 * k2 - 1)) / c0, (1 - k2 / q2 + k2 * k2) / c0];
  const ys = channels.map(c => biquad(biquad(c, shelf), high)), B = Math.round(rate * 0.4), H = B / 4, z = [];
  for (let s = 0; s + B <= ys[0].length; s += Math.round(H)) { let e = 0; for (const y of ys) { let q = 0; for (let i = s; i < s + B; i++) q += y[i] * y[i]; e += q / B; } z.push(ys.length === 1 ? e * 2 : e); }
  const L = e => -0.691 + 10 * Math.log10(e), mean = a => a.reduce((s, v) => s + v, 0) / a.length, a = z.filter(e => L(e) > -70); if (!a.length) return -Infinity;
  const gate = L(mean(a)) - 10; return L(mean(a.filter(e => L(e) > gate)));
}

// The note a sound sits on, for turning it into an instrument
export function rootOf(channels, rate) { const v = [...trackPitch(toMono(channels), rate, { min: 50 }).f0].filter(Boolean).sort((a, b) => a - b); return v.length > 6 ? Math.round(hzToMidi(v[v.length >> 1])) : 60; }
export { SCALES, midiToHz };

// Pulls a finished mix apart: drums are spikes in time, tunes are lines in time, and whatever is equal
// in both ears is the middle (usually voice and bass). The parts always add back up to the original.
export function splitMix(channels, rate) {
  const L = channels[0], R = channels[1] || L, n = L.length, N = rate > 32000 ? 4096 : 2048, H = N / 4, half = N / 2, T = Math.ceil((n + N) / H), K = 8;
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)), re = new Float32Array(N), im = new Float32Array(N), S = Array.from({ length: T }, () => new Float32Array(half + 1));
  const load = k => { const s = k * H - N + H; for (let i = 0; i < N; i++) { const j = s + i, ok = j >= 0 && j < n; re[i] = ok ? L[j] * win[i] : 0; im[i] = ok ? R[j] * win[i] : 0; } fft(re, im); return s; };
  // Both ears travel through one transform: left as the real part, right as the imaginary part
  const ears = i => { const j = (N - i) & (N - 1); return [(re[i] + re[j]) / 2, (im[i] - im[j]) / 2, (im[i] + im[j]) / 2, (re[j] - re[i]) / 2]; };
  for (let k = 0; k < T; k++) { load(k); for (let i = 0; i <= half; i++) { const [a, b, c, d] = ears(i); S[k][i] = Math.sqrt(a * a + b * b + c * c + d * d); } }
  const box = new Float32Array(2 * K + 1), mid = m => { for (let i = 1; i < m; i++) { const v = box[i]; let j = i - 1; while (j >= 0 && box[j] > v) { box[j + 1] = box[j]; j--; } box[j + 1] = v; } return box[m >> 1]; };
  const parts = ['drums', 'middle', 'sides'], out = Object.fromEntries(parts.map(p => [p, [new Float32Array(n), new Float32Array(n)]])), buf = parts.map(() => [new Float32Array(N), new Float32Array(N)]);
  for (let k = 0; k < T; k++) {
    const s = load(k); for (const b of buf) { b[0].fill(0); b[1].fill(0); }
    for (let i = 0; i <= half; i++) {
      let m = 0; for (let t = Math.max(0, k - K); t <= Math.min(T - 1, k + K); t++) box[m++] = S[t][i]; const steady = mid(m);
      m = 0; for (let f = Math.max(0, i - K); f <= Math.min(half, i + K); f++) box[m++] = S[k][f]; const spike = mid(m);
      const p2 = spike * spike, h2 = steady * steady * 1.3, drum = p2 / (p2 + h2 + 1e-12), [a, b, c, d] = ears(i), same = (2 * (a * c + b * d)) / (a * a + b * b + c * c + d * d + 1e-12), q = Math.min(1, Math.max(0, (same - 0.72) / 0.24)), mids = q * q * (3 - 2 * q);
      const g = [drum, (1 - drum) * mids, (1 - drum) * (1 - mids)], j = (N - i) & (N - 1);
      for (let x = 0; x < 3; x++) { buf[x][0][i] = re[i] * g[x]; buf[x][1][i] = im[i] * g[x]; buf[x][0][j] = re[j] * g[x]; buf[x][1][j] = im[j] * g[x]; }
    }
    parts.forEach((p, x) => { fft(buf[x][0], buf[x][1], true); for (let i = 0; i < N; i++) { const j = s + i; if (j >= 0 && j < n) { out[p][0][j] += (buf[x][0][i] * win[i]) / 1.5; out[p][1][j] += (buf[x][1][i] * win[i]) / 1.5; } } });
  }
  return out;
}
