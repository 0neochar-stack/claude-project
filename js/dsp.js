// Pure signal code: no browser APIs, so it runs in workers and in the tests.
import { hzToMidi, snapNote } from './theory.js';

/* ---------- formats ---------- */

export function toInt16(f) {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i];
    o[i] = Math.round(s * 32767);
  }
  return o;
}

export function fromInt16(i16) {
  const o = new Float32Array(i16.length);
  for (let i = 0; i < o.length; i++) o[i] = i16[i] / 32767;
  return o;
}

export function encodeWav(channels, rate) {
  const n = channels[0].length, c = channels.length, bytes = n * c * 2;
  const buf = new ArrayBuffer(44 + bytes), v = new DataView(buf);
  const str = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * c * 2, true);
  v.setUint16(32, c * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);
  const out = new Int16Array(buf, 44), ints = channels.map(toInt16);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) out[i * c + k] = ints[k][i];
  return new Uint8Array(buf);
}

// A stereo file whose sides match is really mono; dropping one halves its memory.
export function collapseMono(channels) {
  if (channels.length < 2) return channels;
  const [l, r] = channels;
  for (let i = 0; i < l.length; i++) if (Math.abs(l[i] - r[i]) > 1e-4) return [l, r];
  return [l];
}

export const PEAK_RATE = 100; // peaks per second
export function peaksOf(channels, rate) {
  const step = rate / PEAK_RATE, n = Math.ceil(channels[0].length / step), out = new Float32Array(n);
  for (const x of channels) for (let i = 0; i < n; i++) {
    let m = out[i];
    for (let j = Math.floor(i * step), e = Math.min(x.length, Math.floor((i + 1) * step)); j < e; j++) {
      const a = Math.abs(x[j]); if (a > m) m = a;
    }
    out[i] = m;
  }
  return out;
}

/* ---------- reverb impulse ---------- */

export function noise(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
}

export function impulse(rate, secs = 2.4) {
  return [11, 29].map(seed => {
    const r = noise(seed), n = Math.floor(rate * secs), o = new Float32Array(n), pre = Math.floor(rate * 0.012);
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / (n - pre);
      lp += (r() - lp) * (0.75 - 0.6 * t); // the tail gets darker as it fades
      o[i] = lp * (1 - t) ** 2.6;
    }
    return o;
  });
}

/* ---------- pitch tracking (YIN on a decimated copy, refined at full rate) ---------- */

export function trackPitch(x, rate, { min = 70, max = 1000, hop = Math.round(rate * 0.005) } = {}) {
  const D = Math.max(1, Math.floor(rate / 12000)), r = rate / D, n = Math.floor(x.length / D);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < D; j++) s += x[i * D + j]; y[i] = s / D; }
  const W = Math.round(r * 0.03), lo = Math.max(2, Math.floor(r / max)), hi = Math.ceil(r / min);
  const frames = Math.ceil(x.length / hop), f0 = new Float32Array(frames), d = new Float32Array(hi + 2);

  for (let f = 0; f < frames; f++) {
    const s0 = Math.round((f * hop) / D - (W + hi) / 2);
    if (s0 < 0 || s0 + W + hi + 1 >= n) continue;
    let e = 0;
    for (let j = 0; j < W; j++) e += y[s0 + j] ** 2;
    if (Math.sqrt(e / W) < 0.004) continue; // silence
    let sum = 0, tau = 0;
    for (let t = 1; t <= hi + 1; t++) {
      let q = 0;
      for (let j = 0; j < W; j++) { const a = y[s0 + j] - y[s0 + j + t]; q += a * a; }
      sum += q; d[t] = sum > 0 ? (q * t) / sum : 1;
    }
    for (let t = lo; t <= hi; t++) if (d[t] < 0.16) { while (t < hi && d[t + 1] < d[t]) t++; tau = t; break; }
    if (!tau) continue;
    // refine at full rate
    const FW = Math.min(1024, W * D), fs = s0 * D, a = Math.max(2, tau * D - D), b = tau * D + D, q = [];
    for (let t = a - 1; t <= b + 1; t++) {
      let s = 0;
      for (let j = 0; j < FW; j++) { const k = (x[fs + j] || 0) - (x[fs + j + t] || 0); s += k * k; }
      q.push(s);
    }
    let bi = 1;
    for (let i = 1; i < q.length - 1; i++) if (q[i] < q[bi]) bi = i;
    const den = q[bi - 1] - 2 * q[bi] + q[bi + 1];
    f0[f] = rate / (a - 1 + bi + (den > 0 ? (0.5 * (q[bi - 1] - q[bi + 1])) / den : 0));
  }
  // median of 5 removes single-frame octave jumps; blips under 30 ms are dropped
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    if (!f0[f]) continue;
    const w = [];
    for (let k = -2; k <= 2; k++) if (f0[f + k]) w.push(f0[f + k]);
    w.sort((p, q) => p - q);
    out[f] = w[w.length >> 1];
  }
  const need = Math.ceil((0.03 * rate) / hop);
  for (let f = 0; f < frames;) {
    if (!out[f]) { f++; continue; }
    let g = f; while (g < frames && out[g]) g++;
    if (g - f < need) out.fill(0, f, g);
    f = g;
  }
  return { f0: out, hop };
}

/* ---------- auto-pitch (TD-PSOLA: keeps the voice's own tone while moving its pitch) ---------- */

export function toMono(channels) {
  if (channels.length < 2) return channels[0];
  const [l, r] = channels, m = new Float32Array(l.length);
  for (let i = 0; i < m.length; i++) m[i] = (l[i] + r[i]) / 2;
  return m;
}

export function autoPitch(channels, rate, { root = 0, scale = 'chromatic', amount = 1, speed = 40 } = {}) {
  const mono = toMono(channels), { f0, hop } = trackPitch(mono, rate), F = f0.length, ratio = new Float32Array(F).fill(1);

  const k = speed <= 0 ? 1 : 1 - Math.exp(-((hop / rate) * 1000) / speed);
  let prev = null, shift = 0, on = false;
  for (let f = 0; f < F; f++) {
    if (!f0[f]) { on = false; prev = null; shift = 0; continue; }
    const m = hzToMidi(f0[f]);
    prev = snapNote(m, root, scale, prev);
    const want = (prev - m) * amount;
    shift = !on && speed <= 0 ? want : shift + (want - shift) * k;
    on = true;
    ratio[f] = 2 ** (shift / 12);
  }
  return movePitch(channels, rate, mono, f0, hop, ratio);
}

export function movePitch(channels, rate, mono, f0, hop, ratio) {
  const N = mono.length, F = f0.length;
  // one mark per vocal cycle where there is pitch, every 5 ms elsewhere
  let hiPk = 0, loPk = 0;
  for (let i = 0; i < N; i++) { if (mono[i] > hiPk) hiPk = mono[i]; else if (mono[i] < loPk) loPk = mono[i]; }
  const sign = hiPk >= -loPk ? 1 : -1, marks = [0], step = Math.round(rate * 0.005);
  let pos = 0, voiced = false;
  while (pos < N - 1) {
    const f = f0[Math.min(F - 1, Math.round(pos / hop))];
    if (f) {
      const T = rate / f, a = Math.round(voiced ? pos + T * 0.82 : pos + 1), b = Math.min(N - 1, Math.round(voiced ? pos + T * 1.18 : pos + T));
      let best = a, v = -Infinity;
      for (let i = a; i <= b; i++) if (mono[i] * sign > v) { v = mono[i] * sign; best = i; }
      pos = Math.max(pos + 1, best); voiced = true;
    } else { pos += step; voiced = false; }
    if (pos < N) marks.push(pos);
  }
  marks.push(N);

  const outs = channels.map(() => new Float32Array(N)), win = new Float32Array(N);
  let t = 0, j = 0;
  while (t < N) {
    while (j < marks.length - 2 && Math.abs(marks[j + 1] - t) <= Math.abs(marks[j] - t)) j++;
    const m = marks[j], L = j ? m - marks[j - 1] : 1, R = marks[j + 1] - m, at = Math.round(t);
    const f = Math.min(F - 1, Math.round(m / hop));
    for (let i = -L; i < R; i++) {
      const o = at + i, s = m + i;
      if (o < 0 || o >= N || s < 0 || s >= N) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (i < 0 ? L : R));
      win[o] += w;
      for (let c = 0; c < outs.length; c++) outs[c][o] += channels[c][s] * w;
    }
    t = f0[f] ? t + Math.max(1, R / ratio[f]) : Math.max(t + 1, marks[j + 1]);
  }
  for (const o of outs) for (let i = 0; i < N; i++) o[i] /= Math.max(0.75, win[i]);
  return outs;
}
