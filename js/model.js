// The song: plain JSON, so undo, saving and backups are all just copies of it.
import { BEATS, KITS, PADS, parseRow } from './drums.js';

export const uid = () => Math.random().toString(36).slice(2, 10);
export const COLORS = ['#ff7a5c', '#ffc93c', '#4fd0b3', '#8fa6ff', '#ff9cc7', '#c3dc4a', '#5cc4ff', '#f5a65b'];
export const clone = o => JSON.parse(JSON.stringify(o));
export const spb = p => 60 / p.bpm; // seconds per beat

export const FX0 = { lowcut: 0, low: 0, mid: 0, high: 0, comp: 0, drive: 0, chorus: 0, pump: 0, delay: 0, delayTime: 0.5, reverb: 0, amp: 0, ampGain: 0.5, crush: 0, phaser: 0, trem: 0, space: 0, out: 0 };
export const ICONS = ['mic', 'guitar', 'bass', 'drum', 'keys', 'loops', 'file'];

export function newProject(name = 'New song') {
  const now = Date.now();
  return { v: 1, id: uid(), name, bpm: 100, meter: 4, root: 0, scale: 'minor', loop: { on: false, a: 0, b: 16 }, tracks: [], markers: [], lyrics: '', master: { look: 'off', push: 0.5 }, created: now, updated: now };
}

export function newTrack(p, type, over = {}) {
  const base = { audio: 'Vocals', drums: 'Drums', synth: 'Keys' }[over.kind || type];
  let name = over.name || base, n = 2;
  while (p.tracks.some(t => t.name === name)) name = `${over.name || base} ${n++}`;
  const used = p.tracks.map(t => t.color), color = COLORS.find(c => !used.includes(c)) || COLORS[p.tracks.length % COLORS.length];
  const { kind, ...rest } = over;
  return { id: uid(), type, color, vol: 0.8, pan: 0, mute: false, solo: false, fx: { ...FX0 }, clips: [], ...(type === 'drums' ? { kit: 'trap' } : type === 'synth' ? { inst: 'keys' } : {}), ...rest, name };
}

export function beatClip(p, start, len, beatId) {
  const steps = p.meter * 4, b = BEATS[beatId], rows = {};
  for (const [k] of PADS) {
    const src = b ? parseRow(b[k]) : [];
    rows[k] = Array.from({ length: steps }, (_, i) => src[i] || 0);
  }
  return { id: uid(), start, len, shift: 0, plen: p.meter, swing: b?.swing || 0, rows };
}

export const noteClip = (start, len, plen, notes) => ({ id: uid(), start, len, shift: 0, plen, notes });
export const audioClip = (start, audioId, dur, name = '') => ({ id: uid(), start, audioId, offset: 0, dur, gain: 1, fadeIn: 0.005, fadeOut: 0.01, name });

export const clipBeats = (p, c) => (c.audioId ? c.dur / spb(p) : c.len);
export const songEnd = p => p.tracks.reduce((m, t) => t.clips.reduce((q, c) => Math.max(q, c.start + clipBeats(p, c)), m), 0);

/* Everything that must start sounding in [a, b). `first` also picks up audio already under way at `a`. */
export function collect(p, a, b, first, only) {
  const out = [], sec = spb(p), E = 1e-6;
  for (const t of p.tracks) {
    if (only && only !== t.id) continue;
    for (const c of t.clips) {
      const end = c.start + clipBeats(p, c);
      if (end <= a + E || c.start >= b - E) continue;
      if (c.audioId) {
        if (c.start >= a - E) out.push({ kind: 'audio', t, c, beat: c.start, into: 0 });
        else if (first) out.push({ kind: 'audio', t, c, beat: a, into: (a - c.start) * sec });
        continue;
      }
      const from = Math.max(a, c.start), to = Math.min(b, end), zero = c.start - (c.shift || 0);
      for (let k = Math.floor((from - zero) / c.plen - E); zero + k * c.plen < to - E; k++) {
        const base = zero + k * c.plen;
        if (c.rows) {
          for (const pad in c.rows) {
            const row = c.rows[pad];
            for (let i = 0; i < row.length; i++) {
              const v = row[i]; if (!v) continue;
              const hits = v < 3 ? 1 : v - 1, at = base + i * 0.25 + (i % 2 ? (c.swing || 0) * 0.16 : 0);
              for (let h = 0; h < hits; h++) {
                const x = at + (h * 0.25) / hits;
                if (x >= from - E && x < to - E) out.push({ kind: 'drum', t, pad, beat: x, vel: v === 2 ? 0.4 : h ? 0.65 : 0.95 });
              }
            }
          }
        } else for (const n of c.notes) {
          const x = base + n.t;
          if (n.t < c.plen - E && x >= from - E && x < to - E) out.push({ kind: 'note', t, m: n.m, beat: x, dur: Math.min(n.d, end - x) * sec, vel: n.v ?? 0.8 });
        }
      }
    }
  }
  return out.sort((x, y) => x.beat - y.beat);
}

/* ---------- edits ---------- */

export function splitClip(p, t, c, beat) {
  const len = clipBeats(p, c), cut = beat - c.start;
  if (cut <= 0.02 || cut >= len - 0.02) return null;
  const r = clone(c); r.id = uid(); r.start = beat;
  if (c.audioId) {
    const s = cut * spb(p);
    r.offset = c.offset + s; r.dur = c.dur - s; c.dur = s;
    c.fadeOut = Math.min(0.005, s / 2); r.fadeIn = Math.min(0.005, r.dur / 2);
    r.fadeOut = Math.min(r.fadeOut, r.dur / 2); c.fadeIn = Math.min(c.fadeIn, s / 2);
  } else { r.shift = ((c.shift || 0) + cut) % c.plen; r.len = len - cut; c.len = cut; }
  t.clips.push(r);
  return r;
}

export function setPatternBars(p, c, bars) {
  const plen = bars * p.meter, was = c.plen;
  if (c.rows) for (const k in c.rows) { const r = c.rows[k]; c.rows[k] = Array.from({ length: plen * 4 }, (_, i) => r[i % r.length] || 0); }
  else {
    const src = c.notes, out = [];
    for (let o = 0; o < plen; o += was) for (const n of src) if (o + n.t < plen) out.push({ ...n, t: o + n.t });
    c.notes = out;
  }
  c.plen = plen; c.shift = 0;
  if (c.len < plen) c.len = plen;
}

/* ---------- arranging whole sections ---------- */

const cutAt = (p, b) => { for (const t of p.tracks) for (const c of [...t.clips]) if (b > c.start && b < c.start + clipBeats(p, c)) splitClip(p, t, c, b); };
const E4 = 1e-4;

// Repeats bars a to b straight after themselves; everything later moves along to make room.
export function repeatRange(p, a, b) {
  const len = b - a; if (len <= 0) return; cutAt(p, a); cutAt(p, b);
  for (const t of p.tracks) {
    const copies = t.clips.filter(c => c.start >= a - E4 && c.start < b - E4).map(c => ({ ...clone(c), id: uid(), start: c.start + len }));
    for (const c of t.clips) if (c.start >= b - E4) c.start += len;
    t.clips.push(...copies);
    if (t.auto) t.auto = [...t.auto.filter(q => q.b < b), ...t.auto.filter(q => q.b >= a && q.b < b).map(q => ({ ...q, b: q.b + len })), ...t.auto.filter(q => q.b >= b).map(q => ({ ...q, b: q.b + len }))];
  }
  const inside = p.markers.filter(m => m.b >= a && m.b < b); for (const m of p.markers) if (m.b >= b) m.b += len;
  p.markers.push(...inside.map(m => ({ ...m, id: uid(), b: m.b + len }))); p.markers.sort((x, y) => x.b - y.b);
}

// Removes bars a to b and closes the gap.
export function removeRange(p, a, b) {
  const len = b - a; if (len <= 0) return; cutAt(p, a); cutAt(p, b);
  for (const t of p.tracks) {
    t.clips = t.clips.filter(c => c.start < a - E4 || c.start >= b - E4); for (const c of t.clips) if (c.start >= b - E4) c.start -= len;
    if (t.auto) t.auto = t.auto.filter(q => q.b < a || q.b >= b).map(q => (q.b >= b ? { ...q, b: q.b - len } : q));
  }
  p.markers = p.markers.filter(m => m.b < a || m.b >= b); for (const m of p.markers) if (m.b >= b) m.b -= len;
}

/* ---------- drawn volume: points of { b: beat, v: 0 to 1 } joined by straight lines ---------- */
export function autoAt(pts, b) {
  if (!pts?.length) return 1; if (b <= pts[0].b) return pts[0].v;
  for (let i = 1; i < pts.length; i++) if (b <= pts[i].b) { const x = pts[i - 1], y = pts[i]; return y.b === x.b ? y.v : x.v + ((y.v - x.v) * (b - x.b)) / (y.b - x.b); }
  return pts[pts.length - 1].v;
}

// A backup or an older save may miss fields; anything unusable is dropped rather than crashing the studio.
export function repair(raw) {
  const p = { ...newProject(), ...raw }, num = (x, d, lo, hi) => (Number.isFinite(+x) ? Math.min(hi, Math.max(lo, +x)) : d);
  p.name = String(p.name || 'New song').slice(0, 80); p.id = String(p.id);
  p.bpm = num(p.bpm, 100, 30, 300); p.meter = Math.round(num(p.meter, 4, 2, 7)); p.root = Math.round(num(p.root, 0, 0, 11));
  p.loop = { on: !!p.loop?.on, a: num(p.loop?.a, 0, 0, 1e5), b: num(p.loop?.b, 16, 0, 1e5) };
  p.lyrics = String(p.lyrics || '').slice(0, 20000); p.master = { look: String(p.master?.look || 'off'), push: num(p.master?.push, 0.5, 0, 1) };
  p.markers = (Array.isArray(p.markers) ? p.markers : []).filter(m => m && Number.isFinite(m.b) && m.b >= 0).map(m => ({ id: uid(), b: m.b, name: String(m.name || 'Section').slice(0, 24) })).sort((a, b) => a.b - b.b);
  if (p.prog && !(Array.isArray(p.prog) && p.prog.length && p.prog.every(d => Number.isInteger(d) && d >= 0 && d < 7))) delete p.prog;
  p.tracks = (Array.isArray(p.tracks) ? p.tracks : []).filter(t => ['audio', 'drums', 'synth'].includes(t?.type)).map((t, i) => {
    const fx = {}; for (const k in FX0) fx[k] = num(t.fx?.[k], FX0[k], -24, 400);
    return {
      ...t, id: /^\w+$/.test(t.id) ? t.id : uid(), name: String(t.name || 'Track').slice(0, 60), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : COLORS[i % COLORS.length],
      ...(t.icon ? { icon: ICONS.includes(t.icon) ? t.icon : 'mic' } : {}), vol: num(t.vol, 0.8, 0, 1), pan: num(t.pan, 0, -1, 1), mute: !!t.mute, solo: !!t.solo, fx,
      ...(t.type === 'drums' ? { kit: KITS[t.kit] ? t.kit : 'trap' } : {}),
      ...(t.auto ? { auto: (Array.isArray(t.auto) ? t.auto : []).filter(q => q && q.b >= 0 && Number.isFinite(q.b)).map(q => ({ b: q.b, v: num(q.v, 1, 0, 1) })).sort((a, b) => a.b - b.b) } : {}),
      ...(t.sample ? { sample: { id: String(t.sample.id), root: num(t.sample.root, 60, 0, 127), name: String(t.sample.name || 'Sample').slice(0, 40) } } : {}),
      clips: (Array.isArray(t.clips) ? t.clips : []).filter(c => c && Number.isFinite(c.start) && (t.type === 'audio' ? c.audioId && c.dur > 0 : c.plen > 0 && c.len > 0 && (t.type === 'drums' ? c.rows : Array.isArray(c.notes))))
        .map(c => ({ ...c, id: /^\w+$/.test(c.id) ? c.id : uid(), start: Math.max(0, c.start), ...(c.takes ? { takes: (Array.isArray(c.takes) ? c.takes : []).filter(k => k?.id && k.dur > 0).map(k => ({ id: String(k.id), dur: +k.dur })) } : {}) })),
    };
  });
  return p;
}

/* ---------- the song a first visit opens on ---------- */

export function demoSong() {
  const p = newProject('First song'); p.bpm = 88; p.root = 9; p.scale = 'minor'; p.loop = { on: false, a: 0, b: 16 };
  const vox = newTrack(p, 'audio', { name: 'Vocals', color: '#ff7a5c' }); vox.fx = { ...FX0, lowcut: 90, high: 3, comp: 0.45, reverb: 0.22 };
  p.tracks.push(vox);
  const dr = newTrack(p, 'drums', { name: 'Drums', color: '#ffc93c', kit: 'boombap', vol: 0.8 }); p.tracks.push(dr);
  const intro = beatClip(p, 0, 16, 'boombap'); intro.rows.kick.fill(0); intro.rows.snare.fill(0);
  dr.clips = [intro, beatClip(p, 16, 32, 'boombap')];
  const bass = newTrack(p, 'synth', { name: 'Bass', color: '#4fd0b3', inst: 'sub', vol: 0.76 }); p.tracks.push(bass);
  const roots = [33, 29, 36, 31]; // Am F C G
  bass.clips = [noteClip(16, 32, 16, roots.flatMap((m, i) => [{ m, t: i * 4, d: 1.5, v: 0.9 }, { m, t: i * 4 + 1.75, d: 0.5, v: 0.7 }, { m: m + 12, t: i * 4 + 2.5, d: 0.5, v: 0.6 }, { m: m + 7, t: i * 4 + 3.25, d: 0.5, v: 0.7 }]))];
  const keys = newTrack(p, 'synth', { name: 'Keys', color: '#8fa6ff', inst: 'keys', vol: 0.72 }); keys.fx = { ...FX0, reverb: 0.3, delay: 0.12 }; p.tracks.push(keys);
  const ch = [[57, 60, 64, 67], [57, 60, 65, 69], [55, 60, 64, 71], [55, 59, 62, 69]];
  keys.clips = [noteClip(0, 48, 16, ch.flatMap((c, i) => [...c.map((m, k) => ({ m, t: i * 4 + k * 0.03, d: 2.3, v: 0.6 })), ...c.slice(1).map(m => ({ m, t: i * 4 + 2.5, d: 1.1, v: 0.42 }))]))];
  return p;
}

// Swap in another take. A clip that was trimmed or split keeps its place and its trim.
export function switchTake(c, i) {
  const k = c.takes?.[i], was = c.takes?.find(x => x.id === (c.dry || c.audioId)); if (!k) return false;
  const whole = !was || (c.offset < 0.001 && Math.abs(c.dur - was.dur) < 0.01), offset = whole ? 0 : c.offset, dur = whole ? k.dur : Math.min(c.dur, k.dur - offset); if (dur < 0.05) return false;
  Object.assign(c, { audioId: k.id, offset, dur, fadeIn: Math.min(c.fadeIn, dur / 2), fadeOut: Math.min(c.fadeOut, dur / 2) }); delete c.dry; delete c.tune; return true;
}
