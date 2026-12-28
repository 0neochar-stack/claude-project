// MIDI files in and out.
import { beatClip, newTrack, noteClip } from './model.js';
import { PADS } from './drums.js';

const GM = { kick: 36, rim: 37, snare: 38, clap: 39, hat: 42, open: 46, tom: 45, perc: 56 };
const fromGM = n => ({ 35: 'kick', 36: 'kick', 37: 'rim', 38: 'snare', 40: 'snare', 39: 'clap', 42: 'hat', 44: 'hat', 46: 'open', 49: 'open', 51: 'open', 57: 'open', 41: 'tom', 43: 'tom', 45: 'tom', 47: 'tom', 48: 'tom', 50: 'tom' }[n] || 'perc');

export function readMidi(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), id = p => String.fromCharCode(...bytes.subarray(p, p + 4));
  if (id(0) !== 'MThd') throw new Error('Not a MIDI file');
  const div = v.getUint16(12), out = { bpm: null, parts: [] }; if (div & 0x8000) throw new Error('This MIDI file uses film timing');
  let p = 8 + v.getUint32(4);
  while (p + 8 <= bytes.length) {
    const end = Math.min(bytes.length, p + 8 + v.getUint32(p + 4)), isTrack = id(p) === 'MTrk'; p += 8; if (!isTrack) { p = end; continue; }
    let t = 0, st = 0, name = ''; const open = new Map(), by = new Map();
    const num = () => { let n = 0, b; do { b = bytes[p++]; n = (n << 7) | (b & 127); } while (b & 128 && p < end); return n; };
    while (p < end) {
      t += num(); if (bytes[p] & 128) st = bytes[p++];
      if (st === 0xff) { const k = bytes[p++], n = num(), d = bytes.subarray(p, p + n); p += n; if (k === 0x51 && !out.bpm) out.bpm = 60000000 / ((d[0] << 16) | (d[1] << 8) | d[2]); if (k === 3) name = new TextDecoder().decode(d); if (k === 0x2f) break; continue; }
      if (st === 0xf0 || st === 0xf7) { p += num(); continue; }
      const hi = st >> 4, ch = st & 15, a = bytes[p++], b = hi === 12 || hi === 13 ? 0 : bytes[p++], key = ch * 128 + a;
      if (hi === 9 && b) open.set(key, { m: a, t: t / div, v: b / 127 });
      else if ((hi === 8 || hi === 9) && open.has(key)) { const n = open.get(key); open.delete(key); if (!by.has(ch)) by.set(ch, []); by.get(ch).push({ ...n, d: Math.max(0.05, t / div - n.t) }); }
    }
    for (const [ch, notes] of by) out.parts.push({ name: name.trim(), drums: ch === 9, notes: notes.sort((x, y) => x.t - y.t) });
    p = end;
  }
  if (!out.parts.length) throw new Error('That MIDI file has no notes');
  return out;
}

export function midiTracks(p, midi) {
  return midi.parts.map(({ name, drums, notes }) => {
    const bars = Math.max(1, Math.ceil(Math.max(...notes.map(n => n.t + (drums ? 0.1 : n.d))) / p.meter - 0.01)), len = bars * p.meter;
    const low = notes.reduce((s, n) => s + n.m, 0) / notes.length < 48, t = newTrack(p, drums ? 'drums' : 'synth', { name: name.slice(0, 40) || (drums ? 'Drums' : low ? 'Bass' : 'Keys'), ...(drums ? {} : { inst: low ? 'sub' : 'keys' }) });
    if (drums) {
      const c = beatClip(p, 0, len); c.plen = len; for (const [k] of PADS) c.rows[k] = Array(len * 4).fill(0);
      for (const n of notes) { const i = Math.round(n.t * 4); if (i < len * 4) c.rows[fromGM(n.m)][i] = n.v < 0.45 ? 2 : 1; } t.clips.push(c);
    } else t.clips.push(noteClip(0, len, len, notes.map(n => ({ m: Math.min(96, Math.max(24, n.m)), t: n.t, d: n.d, v: Math.round(n.v * 100) / 100 }))));
    p.tracks.push(t); return t;
  });
}

// `events` is what collect() returns for the whole song
export function writeMidi(p, events) {
  const DIV = 480, chunks = [], u32 = n => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], num = n => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
  const chunk = (name, d) => { chunks.push(...[...name].map(c => c.charCodeAt(0)), ...u32(d.length)); for (const b of d) chunks.push(b); };
  const live = p.tracks.filter(t => t.type !== 'audio' && events.some(e => e.t.id === t.id)), us = Math.round(60000000 / p.bpm);
  chunk('MThd', [0, 1, 0, live.length + 1, DIV >> 8, DIV & 255]);
  chunk('MTrk', [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, p.meter, 2, 24, 8, 0, 0xff, 0x2f, 0]);
  let ch = 0;
  for (const t of live) {
    const c = t.type === 'drums' ? 9 : ch === 9 ? ++ch : ch, ev = [], nm = [...new TextEncoder().encode(t.name)].slice(0, 100); if (t.type !== 'drums') ch = (ch + 1) % 16;
    for (const e of events) if (e.t.id === t.id) { const at = Math.round(e.beat * DIV), m = e.pad ? GM[e.pad] : e.m, len = Math.max(20, Math.round((e.pad ? 0.2 : (e.dur * p.bpm) / 60) * DIV)); ev.push([at, 1, 0x90 | c, m, Math.max(1, Math.round(e.vel * 127))], [at + len, 0, 0x80 | c, m, 0]); }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const d = [0, 0xff, 3, nm.length, ...nm]; let last = 0;
    for (const [at, , ...b] of ev) { d.push(...num(at - last), ...b); last = at; }
    chunk('MTrk', [...d, 0, 0xff, 0x2f, 0]);
  }
  return Uint8Array.from(chunks);
}
