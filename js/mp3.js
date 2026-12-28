import { Mp3Encoder } from '../vendor/lamejs.js';
import { toInt16 } from './dsp.js';

export function encodeMp3(channels, rate, kbps = 256) {
  const l = toInt16(channels[0]), r = toInt16(channels[1] || channels[0]), enc = new Mp3Encoder(2, rate, kbps), parts = [];
  for (let i = 0; i < l.length; i += 1152) { const b = enc.encodeBuffer(l.subarray(i, i + 1152), r.subarray(i, i + 1152)); if (b.length) parts.push(new Uint8Array(b)); }
  const tail = enc.flush(); if (tail.length) parts.push(new Uint8Array(tail));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
