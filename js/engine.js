// Playback, live playing, recording and offline rendering. One mixer builder serves both
// the speakers and the exports, so a bounce sounds like what you heard.
import { impulse } from './dsp.js';
import { renderDrum } from './drums.js';
import { playNote, playSample } from './instruments.js';
import { autoAt, clipBeats, collect, songEnd, spb } from './model.js';
import * as audio from './audio.js';

const NODE_DELAY = 0.006; // a compressor node looks ahead this far; every track passes through one
export const faderGain = v => (v / 0.8) ** 3; // 0.8 on the fader is 0 dB
const db = x => 10 ** (x / 20);

export const SPACES = [['Hall', 2.4], ['Small room', 0.6], ['Cathedral', 5]];
const irs = new Map(), drums = new Map();
function irFor(rate, space = 0) {
  const key = rate + '/' + space;
  if (!irs.has(key)) { const ch = impulse(rate, SPACES[space][1]), b = new AudioBuffer({ numberOfChannels: 2, length: ch[0].length, sampleRate: rate }); ch.forEach((c, i) => b.copyToChannel(c, i)); irs.set(key, b); }
  return irs.get(key);
}
function drumFor(kit, pad, rate) {
  const k = `${kit}/${pad}/${rate}`;
  if (!drums.has(k)) { const d = renderDrum(kit, pad, rate), b = new AudioBuffer({ length: d.length, sampleRate: rate }); b.copyToChannel(d, 0); drums.set(k, b); }
  return drums.get(k);
}
function driveCurve(a) {
  if (a <= 0) return null;
  const k = 1 + a * 14, norm = Math.tanh(k), trim = 1 - a * 0.45;
  return Float32Array.from({ length: 1025 }, (_, i) => (Math.tanh((i / 512 - 1) * k) / norm) * trim);
}

// Guitar and bass amps: [name, push into the valves, low cut, body dB, bite dB, speaker cut-off Hz, level]
export const AMPS = [['No amp'], ['Clean combo', 1.6, 90, 1.5, 3, 5600, 0.57], ['Crunch', 9, 110, 3, 4, 4900, 0.2], ['Lead stack', 34, 130, 5, 3, 4300, 0.14], ['Bass amp', 3.5, 35, 2, 1, 3200, 0.32]];

// Effects that only exist while a track uses them, so quiet tracks stay cheap to run
const MODS = {
  amp: {
    on: f => !!AMPS[Math.round(f.amp)]?.[1],
    make(ctx) {
      const bq = (type, f, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; };
      const cut = bq('highpass', 100), soft = bq('lowpass', 7500), pre = ctx.createGain(), tube = ctx.createWaveShaper(), body = bq('peaking', 480, 0.7), bite = bq('peaking', 2600, 0.9), box = bq('lowpass', 5000, 0.8), box2 = bq('lowpass', 6000), out = ctx.createGain(); let was = '';
      [cut, soft, pre, tube, body, bite, box, box2, out].reduce((a, b) => (a.connect(b), b));
      return { in: cut, out, set(f, put) {
        const [name, push, low, bo, bi, cab, lvl] = AMPS[Math.round(f.amp)], key = name + f.ampGain.toFixed(2); put(cut.frequency, low); put(body.gain, bo); put(bite.gain, bi); put(box.frequency, cab); put(box2.frequency, cab * 1.25); put(out.gain, lvl);
        if (key !== was) { was = key; const k = push * (0.25 + 1.5 * f.ampGain), bias = push > 5 ? 0.12 : 0.03, z = Math.tanh(bias * k); tube.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1; return (Math.tanh((x + bias) * k) - z) / Math.max(0.6, Math.tanh(k)); }); }
      } };
    },
  },
  crush: {
    on: f => f.crush > 0,
    make(ctx) { const sh = ctx.createWaveShaper(), lp = ctx.createBiquadFilter(); let was = -1; sh.connect(lp); return { in: sh, out: lp, set(f, put) { put(lp.frequency, 12000 * 0.22 ** f.crush); if (was !== f.crush) { was = f.crush; const n = 2 ** (7.5 - 5 * f.crush); sh.curve = Float32Array.from({ length: 4097 }, (_, i) => Math.round((i / 2048 - 1) * n) / n); } } }; },
  },
  phaser: {
    on: f => f.phaser > 0,
    make(ctx) {
      const inn = ctx.createGain(), out = ctx.createGain(), wet = ctx.createGain(), o = ctx.createOscillator(), dep = ctx.createGain(); o.frequency.value = 0.38; dep.gain.value = 620; o.connect(dep); inn.connect(out); let at = inn;
      for (const hz of [420, 700, 1100, 1600]) { const a = ctx.createBiquadFilter(); a.type = 'allpass'; a.frequency.value = hz + 300; a.Q.value = 0.6; dep.connect(a.frequency); at.connect(a); at = a; } at.connect(wet); wet.connect(out); o.start();
      return { in: inn, out, set(f, put) { put(wet.gain, f.phaser); put(out.gain, 1 / (1 + f.phaser * 0.6)); }, drop: () => o.stop() };
    },
  },
  trem: {
    on: f => f.trem > 0,
    make(ctx) { const g = ctx.createGain(), o = ctx.createOscillator(), dep = ctx.createGain(); o.connect(dep); dep.connect(g.gain); o.start(); return { in: g, out: g, set(f, put, p) { put(g.gain, 1 - f.trem * 0.48); put(dep.gain, f.trem * 0.48); put(o.frequency, 2 / spb(p)); }, drop: () => o.stop() }; },
  },
};

// Finishing looks for the whole mix: [low dB, mid dB, high dB, squeeze 0-1, loudness dB]
export const LOOKS = { off: ['Off', 0, 0, 0, 0, 0], clean: ['Clean', 0.5, -0.5, 1.2, 0.25, 3], warm: ['Warm', 2.2, 0.4, -1.2, 0.35, 3.5], bright: ['Bright', -0.5, 0.3, 3.2, 0.3, 3.5], punch: ['Punchy', 1.8, -1.2, 1.6, 0.55, 5], loud: ['Loud', 1, 0.6, 1.8, 0.7, 8] };

// Schedules a drawn volume line for [a, b). `end` is where this pass stops, such as the loop point.
function drawAuto(param, pts, a, b, first, time, end) {
  const ramp = from => { const n = pts.find(q => q.b > from + 1e-6); if (n) { const e = Math.min(n.b, end); param.linearRampToValueAtTime(autoAt(pts, e), time(e)); } };
  if (first) { param.cancelScheduledValues(time(a)); param.setValueAtTime(autoAt(pts, a), time(a)); ramp(a); }
  for (const q of pts) if (q.b >= a && q.b < b && !(first && q.b <= a + 1e-6)) ramp(q.b);
}
function drawPump(param, depth, a, b, first, time, sec) {
  if (first) { param.cancelScheduledValues(time(a)); param.setValueAtTime(1, time(a)); }
  for (let k = Math.ceil(a - 1e-6); k < b - 1e-6; k++) { const t = time(k); param.setValueAtTime(1, t); param.linearRampToValueAtTime(1 - depth, t + 0.008); param.linearRampToValueAtTime(1, t + Math.max(0.05, sec * 0.8)); }
}
function moves(mixer, p, a, b, first, time, end = Infinity) {
  for (const t of p.tracks) { const s = mixer.strips.get(t.id); if (!s) continue; if (t.auto?.length) drawAuto(s.auto.gain, t.auto, a, b, first, time, end); if (t.fx.pump > 0) drawPump(s.pump.gain, t.fx.pump * 0.95, a, b, first, time, spb(p)); }
}

function createStrip(ctx, bus, verbFor, meter) {
  const g = () => ctx.createGain(), bq = (type, f, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; };
  const input = g(), cut = bq('highpass', 10), low = bq('lowshelf', 160), mid = bq('peaking', 1400, 0.8), high = bq('highshelf', 5500);
  const comp = ctx.createDynamicsCompressor(), drive = ctx.createWaveShaper(), pan = ctx.createStereoPanner(), vol = g();
  const dSend = g(), delay = ctx.createDelay(3), fb = g(), damp = bq('lowpass', 3800), rSend = g();
  comp.attack.value = 0.005; comp.release.value = 0.14; comp.knee.value = 12;
  const auto = g(), pump = g(), post = g(), wide = ctx.createChannelMerger(2), wet = g();
  [input, cut, low, mid, high, comp, drive].reduce((a, b) => (a.connect(b), b)); [post, pan, pump, auto, vol, bus].reduce((a, b) => (a.connect(b), b)); drive.connect(post);
  const mods = {}; let wired = '', links = [[drive, post]];
  const rewire = (f, put, p) => {
    const want = Object.keys(MODS).filter(k => MODS[k].on(f));
    for (const k of want) (mods[k] ||= MODS[k].make(ctx)).set(f, put, p);
    if (want.join() === wired) return; wired = want.join(); for (const [a, b] of links) a.disconnect(b); links = []; let at = drive;
    for (const k of want) { links.push([at, mods[k].in]); at = mods[k].out; } links.push([at, post]); for (const [a, b] of links) a.connect(b);
    for (const k in mods) if (!want.includes(k)) { mods[k].drop?.(); delete mods[k]; }
  };
  // chorus: two slightly wandering copies, one in each ear
  const lfos = [[0.018, 0.62, 0], [0.024, 0.83, 1]].map(([d, hz, side]) => { const l = ctx.createDelay(0.1), o = ctx.createOscillator(), dep = g(); l.delayTime.value = d; o.frequency.value = hz; dep.gain.value = 0.0035; o.connect(dep); dep.connect(l.delayTime); post.connect(l); l.connect(wide, 0, side); o.start(); return o; });
  wide.connect(wet); wet.connect(pump); wet.gain.value = 0;
  vol.connect(dSend); dSend.connect(delay); delay.connect(damp); damp.connect(fb); fb.connect(delay); damp.connect(bus);
  vol.connect(rSend); let verb = null;
  fb.gain.value = 0.38;
  let an = null; if (meter) { an = ctx.createAnalyser(); an.fftSize = 512; vol.connect(an); }
  let lastDrive = -1;
  return {
    input, an, auto, pump,
    update(t, p, audible, now) {
      const f = t.fx, set = (prm, v) => (now ? (prm.value = v) : prm.setTargetAtTime(v, ctx.currentTime, 0.015));
      set(cut.frequency, Math.max(10, f.lowcut)); set(low.gain, f.low); set(mid.gain, f.mid); set(high.gain, f.high);
      rewire(f, set, p); const v = verbFor(f.reverb > 0 && SPACES[Math.round(f.space)] ? Math.round(f.space) : 0); if (v !== verb) { if (verb) rSend.disconnect(verb); rSend.connect(v); verb = v; }
      set(comp.threshold, -36 * f.comp); set(comp.ratio, 1 + 5 * f.comp);
      if (f.drive !== lastDrive) { drive.curve = driveCurve(f.drive); lastDrive = f.drive; }
      set(post.gain, 10 ** (f.out / 20)); set(pan.pan, t.pan); set(wet.gain, f.chorus * 0.9); set(vol.gain, audible ? faderGain(t.vol) : 0);
      set(dSend.gain, f.delay * 0.7); set(delay.delayTime, Math.min(2.9, f.delayTime * spb(p))); set(rSend.gain, f.reverb * 1.1);
    },
    drop() { lfos.forEach(o => o.stop()); for (const k in mods) mods[k].drop?.(); vol.disconnect(); damp.disconnect(); rSend.disconnect(); },
  };
}

// The last stop before the speakers. Untouched up to 0.8, then eased so nothing can pass 0.985.
const CEIL = Float32Array.from({ length: 8193 }, (_, i) => { const x = (i / 4096 - 1) * 4, a = Math.abs(x); return Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.185 * Math.tanh((a - 0.8) / 0.185)); });

export function buildMixer(ctx, { limiter = true, meter = false } = {}) {
  const bus = ctx.createGain(), verbs = [], strips = new Map(), lim = ctx.createDynamicsCompressor();
  const verbFor = i => verbs[i] || (verbs[i] = Object.assign(ctx.createConvolver(), { buffer: irFor(ctx.sampleRate, i) }), verbs[i].connect(bus), verbs[i]);
  let out = bus, an = null, shine = null;
  if (limiter) {
    const bq = (type, f) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; }, lo = bq('lowshelf', 140), md = bq('peaking', 900), hi = bq('highshelf', 6500), glue = ctx.createDynamicsCompressor(), push = ctx.createGain();
    glue.knee.value = 14; glue.attack.value = 0.012; glue.release.value = 0.2; [bus, lo, md, hi, glue, push].reduce((a, b) => (a.connect(b), b)); out = push;
    shine = (m, now) => {
      const [, l, mm, h, sq, up] = LOOKS[m?.look] || LOOKS.off, k = (m?.push ?? 0.5) * 2, set = (prm, v) => (now ? (prm.value = v) : prm.setTargetAtTime(v, ctx.currentTime, 0.02));
      set(lo.gain, l * k); set(md.gain, mm * k); set(hi.gain, h * k); set(glue.threshold, -26 * sq * Math.min(1, k)); set(glue.ratio, 1 + 2.2 * sq * k); set(push.gain, db(up * k * 0.55));
    }; lim.threshold.value = -4; lim.ratio.value = 20; lim.knee.value = 2; lim.attack.value = 0.002; lim.release.value = 0.12; out.connect(lim);
    const trim = ctx.createGain(), ceil = ctx.createWaveShaper(); trim.gain.value = 0.25; ceil.curve = CEIL; lim.connect(trim).connect(ceil); out = ceil; }
  if (meter) { an = ctx.createAnalyser(); an.fftSize = 1024; out.connect(an); }
  out.connect(ctx.destination);
  return {
    bus, an, strips,
    sync(p, { now = false, only = null } = {}) {
      shine?.(p.master, now); const solo = !only && p.tracks.some(t => t.solo), ids = new Set(p.tracks.map(t => t.id));
      for (const [id, s] of strips) if (!ids.has(id)) { s.drop(); strips.delete(id); }
      for (const t of p.tracks) {
        const fresh = !strips.has(t.id);
        if (fresh) strips.set(t.id, createStrip(ctx, bus, verbFor, meter));
        strips.get(t.id).update(t, p, only ? t.id === only : solo ? t.solo && !t.mute : !t.mute, now || fresh);
      }
    },
  };
}

function sing(ctx, dest, t, m, at, dur, vel) {
  if (t.inst !== 'sample') return playNote(ctx, dest, t.inst, m, at, dur, vel);
  const b = t.sample && audio.buffer(t.sample.id); return b ? playSample(ctx, dest, b, t.sample.root, m, at, dur, vel) : null;
}

/* Starts one event from collect(). Returns something with stop(time), or null. */
function fire(ctx, mixer, p, e, t, endAt = Infinity) {
  const dest = mixer.strips.get(e.t.id)?.input; if (!dest) return null;
  if (e.kind === 'note') return sing(ctx, dest, e.t, e.m, t, Math.min(e.dur, Math.max(0.02, endAt - t)), e.vel);
  const g = ctx.createGain(), s = ctx.createBufferSource(); s.connect(g); g.connect(dest);
  const voice = { done: false, stop(at) { try { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0, at, 0.006); s.stop(at + 0.04); } catch { /* already ended */ } } };
  s.onended = () => { voice.done = true; g.disconnect(); };
  if (e.kind === 'drum') { s.buffer = (e.t.pads?.[e.pad] && audio.buffer(e.t.pads[e.pad])) || drumFor(e.t.kit, e.pad, ctx.sampleRate); g.gain.value = e.vel * 0.8; s.start(t); return voice; }
  const c = e.c, buf = audio.buffer(c.audioId); if (!buf) return null;
  const left = Math.min(c.dur - e.into, buf.duration - c.offset - e.into, endAt - t); if (left <= 0.001) return null;
  s.buffer = buf;
  const t0 = t - e.into, fi = Math.min(c.fadeIn, c.dur), fo = Math.min(c.fadeOut, c.dur - fi);
  const level = x => c.gain * Math.min(1, fi > 0 ? x / fi : 1, fo > 0 ? (c.dur - x) / fo : 1);
  g.gain.setValueAtTime(Math.max(0, level(e.into)), t);
  if (e.into < fi) g.gain.linearRampToValueAtTime(c.gain, t0 + fi);
  if (e.into < c.dur - fo) g.gain.setValueAtTime(c.gain, t0 + c.dur - fo);
  g.gain.linearRampToValueAtTime(0, t0 + c.dur);
  s.start(t, c.offset + e.into, left);
  return voice;
}

export class Engine {
  constructor(get) { this.alt = null; this.get = () => this.alt || get(); this.ctx = null; this.playing = false; this.pos = 0; this.voices = new Set(); this.live = new Map(); this.metro = false; this.rec = null; this.onstop = () => {}; }

  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.mix = buildMixer(this.ctx, { meter: true }); this.mix.sync(this.get(), { now: true });
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
    return this.ctx;
  }
  sync() { if (this.mix) this.mix.sync(this.get()); }

  /* ---- transport ---- */
  play(from = this.pos, lead = 0.06) {
    const ctx = this.ensure(), p = this.get();
    this.halt();
    this.segs = [{ at: ctx.currentTime + lead, beat: from }];
    this.cursor = from; this.first = true; this.playing = true; this.pos = from; this.started = from;
    this.looping = p.loop.on && p.loop.b > p.loop.a + 0.2 && from < p.loop.b - 0.01 && (!this.rec || this.rec.cycle);
    this.tick(); this.timer = setInterval(() => this.tick(), 25);
  }
  tick() {
    const p = this.get(), ctx = this.ctx, sec = spb(p), horizon = ctx.currentTime + (document.hidden ? 1.6 : 0.16);
    for (;;) {
      const seg = this.segs[this.segs.length - 1], stop = this.looping ? p.loop.b : Infinity, to = Math.min(seg.beat + (horizon - seg.at) / sec, stop);
      if (to > this.cursor) {
        const endAt = this.looping ? seg.at + (stop - seg.beat) * sec : Infinity;
        const time = b => Math.max(0, seg.at + (b - seg.beat) * sec);
        moves(this.mix, p, this.cursor, to, this.first, time, stop);
        for (const e of collect(p, this.cursor, to, this.first)) {
          const v = fire(ctx, this.mix, p, e, Math.max(ctx.currentTime, seg.at + (e.beat - seg.beat) * sec), endAt); if (v) this.voices.add(v);
        }
        if (this.metro || this.rec) for (let b = Math.ceil(this.cursor - 1e-6); b < to - 1e-6; b++) this.click(seg.at + (b - seg.beat) * sec, b % p.meter === 0);
        this.cursor = to; this.first = false;
      }
      if (!this.looping || this.cursor < stop - 1e-9) break;
      const at = seg.at + (stop - seg.beat) * sec; this.segs.push({ at, beat: p.loop.a }); this.cursor = p.loop.a; this.first = true;
      if (this.segs.length > 6) this.segs.shift();
      if (at > horizon) break;
    }
    if (this.voices.size > 60) for (const v of this.voices) if (v.done) this.voices.delete(v);
    if (!this.looping && !this.rec && this.position() > Math.max(songEnd(p) + 1, this.started + 1)) { const b = this.started >= songEnd(p) ? 0 : this.started; this.stop(); this.pos = b; this.onstop(); }
  }
  click(t, strong) {
    if (t < this.ctx.currentTime) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(); t += NODE_DELAY;
    o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(strong ? 0.4 : 0.24, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(g); g.connect(this.mix.bus); o.start(t); o.stop(t + 0.06);
    this.voices.add({ get done() { return true; }, stop() { try { o.stop(); } catch { /* ended */ } } });
  }
  outLag() { return (this.ctx.outputLatency || 0.015) + (this.ctx.baseLatency || 0) + NODE_DELAY * 3; }
  // The beat you are hearing now, not the one being computed
  position() {
    if (!this.playing) return this.pos;
    const now = this.ctx.currentTime - this.outLag(); let s = this.segs[0];
    for (const q of this.segs) if (q.at <= now) s = q;
    return Math.max((this.looping && !this.rec) || s !== this.segs[0] ? 0 : this.started - 64, s.beat + (now - s.at) / spb(this.get()));
  }
  halt() { clearInterval(this.timer); if (this.ctx) { const now = this.ctx.currentTime; for (const v of this.voices) v.stop(now, true); for (const s of this.mix.strips.values()) for (const q of [s.auto.gain, s.pump.gain]) { q.cancelScheduledValues(now); q.setValueAtTime(1, now + 0.03); } } this.voices.clear(); this.playing = false; }
  stop() { if (this.playing) { this.pos = Math.max(0, this.position()); this.halt(); } }
  seek(b) { if (this.alt) this.endAudition(); b = Math.max(0, b); if (this.playing && !this.rec) this.play(b); else if (!this.rec) this.pos = b; }
  // After an edit that moves audio around, pick up from here with the new arrangement
  refresh() { this.sync(); if (this.playing && !this.rec) { const s = this.started; this.play(Math.max(0, this.position()), 0.03); this.started = Math.min(s, this.pos); } }

  // Loops a small made-up song to try something out, leaving the real one alone
  audition(p) { this.stop(); const keep = this.pos; this.alt = p; this.ensure(); this.mix.sync(p, { now: true }); this.play(0); this.pos = keep; this.back = keep; }
  endAudition() { if (!this.alt) return; this.halt(); this.alt = null; this.pos = this.back; this.sync(); this.onquiet?.(); }

  /* ---- live playing ---- */
  noteOn(t, m, vel = 0.8) {
    const ctx = this.ensure(), k = t.id + m; this.live.get(k)?.stop(ctx.currentTime);
    const v = sing(ctx, this.mix.strips.get(t.id).input, t, m, ctx.currentTime, Infinity, vel); if (v) this.live.set(k, v);
    if (this.rec?.notes && this.rec.t.id === t.id) this.rec.held.set(m, { m, t: this.position(), v: vel });
  }
  noteOff(t, m) {
    const k = t.id + m; this.live.get(k)?.stop(this.ctx.currentTime); this.live.delete(k);
    const h = this.rec?.held?.get(m); if (h) { this.rec.held.delete(m); this.rec.notes.push({ ...h, d: Math.max(0.1, this.position() - h.t) }); }
  }
  pad(t, pad, vel = 0.95) {
    const ctx = this.ensure(); fire(ctx, this.mix, this.get(), { kind: 'drum', t, pad, vel }, ctx.currentTime);
    if (this.rec?.hits && this.rec.t.id === t.id) this.rec.hits.push({ pad, t: this.position() });
  }

  /* ---- recording ---- */
  async openMic(deviceId) {
    const ctx = this.ensure();
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mic'), { name: 'NotSupportedError' });
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* Safari only */ }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, ...(deviceId ? { deviceId: { ideal: deviceId } } : {}) } });
    const src = ctx.createMediaStreamSource(stream), mono = ctx.createGain(), mute = ctx.createGain(), chunks = [];
    mono.channelCount = 1; mono.channelCountMode = 'explicit'; mute.gain.value = 0; src.connect(mono); mute.connect(ctx.destination);
    let node;
    try {
      this.worklet ||= ctx.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url)); await this.worklet;
      node = new AudioWorkletNode(ctx, 'rec', { numberOfInputs: 1, numberOfOutputs: 1 }); node.port.onmessage = e => chunks.push(e.data);
    } catch {
      this.worklet = null; node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = e => chunks.push({ at: Math.round(e.playbackTime * ctx.sampleRate) - 2048, d: e.inputBuffer.getChannelData(0).slice() });
    }
    mono.connect(node); node.connect(mute);
    this.mic = { stream, chunks, src, mono, node, lag: stream.getAudioTracks()[0].getSettings?.().latency || 0, monitor: null };
    return this.mic;
  }
  monitor(t, on) {
    const m = this.mic; if (!m) return;
    if (on && !m.monitor) { m.monitor = this.mix.strips.get(t.id).input; m.mono.connect(m.monitor); }
    if (!on && m.monitor) { m.mono.disconnect(m.monitor); m.monitor = null; }
  }
  closeMic() {
    const m = this.mic; if (!m) return; this.mic = null;
    m.node.port?.postMessage('end'); m.stream.getTracks().forEach(x => x.stop()); m.src.disconnect(); m.mono.disconnect(); m.node.disconnect();
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* Safari only */ }
  }
  record(t, from, countIn, nudgeMs = 0) {
    const p = this.get(), ctx = this.ensure(), lead = 0.12 + (countIn ? p.meter * spb(p) : 0);
    const L = p.loop, cycle = t.type === 'audio' && L.on && L.b - L.a >= 1 && from === L.a; // recording round a loop keeps every pass as a take
    this.rec = t.type === 'audio' ? { t, from, nudgeMs, cycle, span: L.b - L.a } : t.type === 'drums' ? { t, from, hits: [] } : { t, from, notes: [], held: new Map() };
    this.play(from, lead); this.rec.zero = this.segs[0].at;
    if (countIn) for (let i = 0; i < p.meter; i++) this.click(ctx.currentTime + 0.12 + i * spb(p), i === 0);
  }
  // Ends the take. Audio comes back lined up with the beat it was sung to.
  async endRecord() {
    const r = this.rec, ctx = this.ctx; if (!r) return null;
    const zero = r.zero, nowAt = ctx.currentTime, beats = r.cycle ? (nowAt - this.outLag() - zero) / spb(this.get()) : this.position() - r.from;
    if (r.held) for (const m of [...r.held.keys()]) this.noteOff(r.t, m);
    if (r.t.type !== 'audio') { this.rec = null; this.halt(); this.pos = r.from; return { ...r, beats }; }
    const lag = this.outLag() + (this.mic?.lag || 0) + r.nudgeMs / 1000, rate = ctx.sampleRate, chunks = this.mic?.chunks || [];
    this.halt(); this.pos = r.from;
    this.mic?.node.port?.postMessage('end');
    await new Promise(res => setTimeout(res, 80)); // let the last block arrive
    this.closeMic(); this.rec = null;
    const a = Math.round((zero + lag) * rate), b = Math.round((nowAt + 0.02) * rate), out = new Float32Array(Math.max(0, b - a));
    for (const { at, d } of chunks) for (let i = Math.max(0, a - at); i < d.length && at + i - a < out.length; i++) out[at + i - a] = d[i];
    let end = 0; for (const c of chunks) end = Math.max(end, c.at + c.d.length - a);
    return { ...r, beats, rate, data: out.subarray(0, Math.max(0, Math.min(out.length, end))) };
  }

  level(an) {
    if (!an) return 0; this.scratch ||= new Float32Array(1024);
    const b = this.scratch.subarray(0, an.fftSize); an.getFloatTimeDomainData(b); let m = 0; for (const v of b) { const a = Math.abs(v); if (a > m) m = a; } return m;
  }
}

/* Renders the song, or one track of it, faster than real time. */
export async function render(p, { only = null, limiter = true, rate = 44100, from = 0, to = null } = {}) {
  const end = to ?? songEnd(p), tail = to === null ? 2.5 : 0, sec = spb(p);
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(((end - from) * sec + tail) * rate)), rate), mix = buildMixer(ctx, { limiter });
  mix.sync(p, { now: true, only }); moves(mix, p, from, end, true, b => (b - from) * sec);
  for (const e of collect(p, from, end, true, only)) fire(ctx, mix, p, e, (e.beat - from) * sec);
  const b = await ctx.startRendering(), ch = [b.getChannelData(0), b.getChannelData(1)];
  let pk = 0; for (const c of ch) for (const v of c) { const a = Math.abs(v); if (a > pk) pk = a; }
  if (limiter && pk > 0.99) for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= 0.99 / pk;
  return { ch, rate, peak: pk };
}
export { clipBeats };
