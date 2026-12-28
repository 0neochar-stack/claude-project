// Drum sounds, made from scratch: nothing here is a sample, so nothing needs clearing.
import { noise } from './dsp.js';

export const PADS = [
  ['kick', 'Kick'], ['snare', 'Snare'], ['clap', 'Clap'], ['hat', 'Hat'],
  ['open', 'Open hat'], ['tom', 'Tom'], ['rim', 'Rim'], ['perc', 'Cowbell'],
];

export const KITS = {
  trap: { name: 'Trap', kick: [170, 44, 0.55, 2.2], snare: [210, 0.17, 0.9, 3200], clap: 0.2, hat: 0.045, open: 0.28, tom: 90, bright: 1 },
  boombap: { name: 'Boom bap', kick: [130, 56, 0.24, 1.8], snare: [185, 0.2, 1.1, 1700], clap: 0.16, hat: 0.06, open: 0.24, tom: 110, bright: 0.7 },
  house: { name: 'House', kick: [240, 50, 0.32, 1.5], snare: [200, 0.16, 0.8, 2400], clap: 0.24, hat: 0.05, open: 0.32, tom: 120, bright: 1 },
  rock: { name: 'Live room', kick: [110, 62, 0.2, 1.2], snare: [230, 0.24, 1.2, 1400], clap: 0.18, hat: 0.08, open: 0.5, tom: 100, bright: 0.85 },
  phonk: { name: 'Phonk', kick: [150, 40, 0.7, 3.4], snare: [195, 0.16, 1.2, 1900], clap: 0.2, hat: 0.04, open: 0.22, tom: 85, bright: 0.8 },
  afro: { name: 'Afro', kick: [190, 58, 0.2, 1.3], snare: [320, 0.1, 0.7, 2600], clap: 0.12, hat: 0.035, open: 0.2, tom: 165, bright: 0.9 },
  eighties: { name: '80s', kick: [140, 52, 0.28, 1.4], snare: [175, 0.42, 1.3, 1100], clap: 0.42, hat: 0.055, open: 0.4, tom: 130, bright: 1 },
  lofi: { name: 'Lo-fi', kick: [105, 54, 0.22, 2.6], snare: [170, 0.13, 0.8, 1200], clap: 0.13, hat: 0.04, open: 0.18, tom: 95, bright: 0.4 },
};

const hp = (rate, hz) => { const a = Math.exp((-2 * Math.PI * hz) / rate); let l = 0; return x => { l = x * (1 - a) + l * a; return x - l; }; };
const lp = (rate, hz) => { const a = Math.exp((-2 * Math.PI * hz) / rate); let l = 0; return x => (l = x * (1 - a) + l * a); };

export function renderDrum(kitId, pad, rate) {
  const K = KITS[kitId] || KITS.trap, r = noise(pad.length * 97 + 7), TAU = 2 * Math.PI;
  const make = (secs, fn) => {
    const n = Math.floor(rate * secs), o = new Float32Array(n), fade = Math.floor(rate * 0.004);
    for (let i = 0; i < n; i++) o[i] = fn(i / rate) * Math.min(1, (n - i) / fade);
    let pk = 0; for (const v of o) pk = Math.max(pk, Math.abs(v));
    for (let i = 0; i < n; i++) o[i] *= 0.9 / (pk || 1);
    return o;
  };
  const tone = lp(rate, 2500 + 14000 * K.bright);
  if (pad === 'kick') {
    const [f1, f0, dec, drive] = K.kick; let ph = 0;
    return make(dec * 2.6, t => {
      ph += (f0 + (f1 - f0) * Math.exp(-t / 0.028)) / rate;
      return Math.tanh((Math.sin(TAU * ph) * Math.exp(-t / dec) + r() * 0.35 * Math.exp(-t / 0.003)) * drive);
    });
  }
  if (pad === 'tom') { let ph = 0; return make(0.6, t => { ph += (K.tom + K.tom * 0.7 * Math.exp(-t / 0.04)) / rate; return Math.sin(TAU * ph) * Math.exp(-t / 0.16) + r() * 0.1 * Math.exp(-t / 0.01); }); }
  if (pad === 'snare') {
    const [f, dec, nz, cut] = K.snare, h = hp(rate, cut);
    return make(dec * 3, t => tone(Math.sin(TAU * f * t) * Math.exp(-t / 0.06) * 0.7 + Math.sin(TAU * f * 1.6 * t) * Math.exp(-t / 0.035) * 0.35 + h(r()) * nz * Math.exp(-t / (dec * 0.5))));
  }
  if (pad === 'clap') {
    const h = hp(rate, 900), l = lp(rate, 5200 * (0.5 + K.bright));
    return make(0.36, t => {
      let e = t > 0.03 ? Math.exp(-(t - 0.03) / (K.clap * 0.35)) : 0;
      for (const b of [0, 0.01, 0.02]) if (t >= b) e = Math.max(e, 0.9 * Math.exp(-(t - b) / 0.003));
      return l(h(r())) * e;
    });
  }
  if (pad === 'hat' || pad === 'open') {
    const dec = K[pad], h = hp(rate, 7000), h2 = hp(rate, 5000), fs = [263, 400, 421, 474, 587, 845];
    return make(pad === 'hat' ? dec * 3 : dec * 2.2, t => {
      let s = 0; for (const f of fs) s += Math.sign(Math.sin(TAU * f * 3.1 * t));
      return tone(h2(h(s * 0.12 + r() * 0.7))) * Math.exp(-t / (dec * 0.6));
    });
  }
  if (pad === 'rim') return make(0.09, t => (Math.sin(TAU * 1750 * t) + Math.sin(TAU * 830 * t) * 0.7) * Math.exp(-t / 0.011) + r() * 0.2 * Math.exp(-t / 0.002));
  return make(0.4, t => tone((Math.sign(Math.sin(TAU * 562 * t)) + Math.sign(Math.sin(TAU * 845 * t))) * 0.4) * (0.6 * Math.exp(-t / 0.02) + 0.4 * Math.exp(-t / 0.12)));
}

// Starter beats. x = hit, o = soft, 2 = double, 3 = triplet roll
export const BEATS = {
  trap: { name: 'Trap', bpm: 140, kit: 'trap', kick: 'x.....x...x.....', snare: '........x.......', hat: 'x.x.x.x.x.x2x.x3', open: '..............x.' },
  boombap: { name: 'Boom bap', bpm: 90, kit: 'boombap', swing: 0.35, kick: 'x......x..x.....', snare: '....x.......x..o', hat: 'x.x.x.x.x.x.x.x.' },
  drill: { name: 'Drill', bpm: 142, kit: 'trap', kick: 'x.....x....x....', snare: '......x.......x.', hat: 'x..x..x..x..x.x3', rim: '...o.......o....' },
  house: { name: 'House', bpm: 124, kit: 'house', kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.', open: '..x...x...x...x.' },
  afro: { name: 'Afrobeats', bpm: 104, kit: 'house', kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.xox.xox.xox.xo', rim: 'x..x...x..x.....' },
  reggaeton: { name: 'Reggaeton', bpm: 95, kit: 'trap', kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.' },
  phonk: { name: 'Phonk', bpm: 132, kit: 'phonk', kick: 'x..x..x...x..x..', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x2', perc: 'x..x..x.x..x..x.' },
  jersey: { name: 'Jersey club', bpm: 140, kit: 'house', kick: 'x...x...x..x..x.', clap: '....x..x....x...', hat: '..x...x...x...x.' },
  amapiano: { name: 'Amapiano', bpm: 112, kit: 'afro', kick: 'x...x...x...x...', hat: '..x...x...x...x.', rim: 'x..x..x...x..x..', tom: '...x..x....x..xo', clap: '............x...' },
  rnb: { name: 'R&B', bpm: 72, kit: 'trap', swing: 0.2, kick: 'x.....x..x......', snare: '....x.......x...', hat: 'x.xxx.x.x.x2x.xx' },
  dnb: { name: 'Drum and bass', bpm: 172, kit: 'house', kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', rim: '.......o.o.....o' },
  funk: { name: 'Funk', bpm: 104, kit: 'rock', swing: 0.15, kick: 'x.x...x...x..x..', snare: '....x..o.o..x..o', hat: 'x.x.x.x.x.x.x.x.', open: '......x.........' },
  synthwave: { name: 'Synthwave', bpm: 100, kit: 'eighties', kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', tom: '..............xx' },
  rock: { name: 'Rock', bpm: 118, kit: 'rock', kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  lofi: { name: 'Lo-fi', bpm: 78, kit: 'lofi', swing: 0.45, kick: 'x......x.x......', snare: '....x.......x...', hat: 'x.x.x.xox.x.x.x.' },
};
export const parseRow = s => [...(s || '')].map(c => ({ x: 1, o: 2, 2: 3, 3: 4 })[c] || 0);
