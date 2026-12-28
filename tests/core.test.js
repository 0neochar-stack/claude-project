import test from 'node:test';
import assert from 'node:assert/strict';
import { autoPitch, trackPitch, encodeWav, collapseMono, peaksOf, toInt16, fromInt16 } from '../js/dsp.js';
import { snapNote, hzToMidi, inScale } from '../js/theory.js';
import { renderDrum, KITS, PADS, BEATS, parseRow } from '../js/drums.js';
import * as M from '../js/model.js';
import { writeZip, readZip } from '../js/zip.js';
import { encodeMp3 } from '../js/mp3.js';

const R = 48000;
// A buzzy, voice-like tone: ten harmonics following a pitch curve
const voice = (secs, hz) => { let ph = 0; return Float32Array.from({ length: R * secs }, (_, i) => { ph += hz(i / R) / R; let s = 0; for (let h = 1; h <= 10; h++) s += Math.sin(2 * Math.PI * h * ph) / h; return s * 0.2; }); };
const median = f0 => { const v = [...f0].filter(Boolean).sort((a, b) => a - b); return v[v.length >> 1]; };

test('pitch tracker is within 5 cents across the vocal range', () => {
  for (const hz of [90, 147, 220, 331, 523, 784]) {
    const got = median(trackPitch(voice(0.6, () => hz), R).f0);
    assert.ok(Math.abs(1200 * Math.log2(got / hz)) < 5, `${hz} -> ${got}`);
  }
});

test('silence and noise are not given a pitch', () => {
  assert.equal(trackPitch(new Float32Array(R), R).f0.filter(Boolean).length, 0);
  let s = 1; const n = Float32Array.from({ length: R }, () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 0.5; });
  assert.ok(trackPitch(n, R).f0.filter(Boolean).length < 6);
});

test('auto-pitch pulls an off-key voice onto the scale', () => {
  for (const [hz, want] of [[428, 440], [455, 440], [225, 220], [120, 123.47]]) {
    const [out] = autoPitch([voice(1, () => hz)], R, { root: 9, scale: 'minor', amount: 1, speed: 0 });
    const got = median(trackPitch(out, R).f0);
    assert.ok(Math.abs(1200 * Math.log2(got / want)) < 12, `${hz} -> ${got}, wanted ${want}`);
  }
});

test('auto-pitch keeps loudness and length, and half strength moves half way', () => {
  const x = voice(1, () => 428), rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  const [full] = autoPitch([x], R, { speed: 0 }), [half] = autoPitch([x], R, { speed: 0, amount: 0.5 });
  assert.equal(full.length, x.length);
  assert.ok(Math.abs(20 * Math.log10(rms(full) / rms(x))) < 1.5);
  const cents = 1200 * Math.log2(median(trackPitch(half, R).f0) / 428), all = 1200 * Math.log2(440 / 428);
  assert.ok(Math.abs(cents - all / 2) < 12, `${cents} of ${all}`);
});

test('auto-pitch leaves unpitched sound untouched', () => {
  let s = 1; const n = Float32Array.from({ length: R }, () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 0.4; });
  const [out] = autoPitch([n], R, { speed: 0 }); let d = 0;
  for (let i = 1000; i < R - 1000; i++) d = Math.max(d, Math.abs(out[i] - n[i]));
  assert.ok(d < 1e-3, `max difference ${d}`);
});

test('notes snap to the key and hold through vibrato', () => {
  assert.equal(snapNote(61.4, 0, 'major'), 62);
  assert.equal(snapNote(60.6, 0, 'major', 60), 60);
  assert.ok(inScale(69, 9, 'minor') && !inScale(70, 9, 'minor'));
  assert.equal(Math.round(hzToMidi(440)), 69);
});

test('every drum in every kit makes a clean sound', () => {
  for (const kit in KITS) for (const [pad] of PADS) {
    const d = renderDrum(kit, pad, R), pk = Math.max(...d.map(Math.abs));
    assert.ok(pk > 0.85 && pk < 0.91 && d.every(Number.isFinite), `${kit} ${pad} ${pk}`);
    assert.ok(Math.abs(d[d.length - 1]) < 0.01, `${kit} ${pad} clicks at the end`);
  }
  for (const b in BEATS) for (const [k] of PADS) if (BEATS[b][k]) assert.equal(parseRow(BEATS[b][k]).length, 16, `${b} ${k}`);
});

test('playing a song in small windows gives the same events as playing it whole', () => {
  const p = M.demoSong(), key = e => `${e.kind}${e.t.id}${e.pad || e.m}${e.beat.toFixed(4)}`, whole = M.collect(p, 0, 48, true).map(key).sort(), bits = [];
  for (let a = 0; a < 48; a += 0.37) bits.push(...M.collect(p, a, Math.min(48, a + 0.37), a === 0).map(key));
  assert.ok(whole.length > 200); assert.deepEqual(bits.sort(), whole);
});

test('splitting a clip does not change what is heard', () => {
  const p = M.demoSong(), ev = () => M.collect(p, 0, 48, true).map(e => `${e.kind}${e.pad || e.m}${e.beat.toFixed(3)}`).sort(), before = ev();
  const [, dr, bass] = p.tracks; M.splitClip(p, dr, dr.clips[1], 21.5); M.splitClip(p, bass, bass.clips[0], 26);
  assert.deepEqual(ev(), before);
  const a = M.newTrack(p, 'audio'), c = M.audioClip(4, 'x', 10); a.clips.push(c); const r = M.splitClip(p, a, c, 8);
  assert.ok(Math.abs(c.dur + r.dur - 10) < 1e-9 && Math.abs(r.offset - c.dur) < 1e-9);
});

test('audio already under way is picked up mid-clip', () => {
  const p = M.newProject(); p.bpm = 120; const t = M.newTrack(p, 'audio'); p.tracks.push(t); t.clips.push(M.audioClip(0, 'x', 10));
  assert.equal(M.collect(p, 4, 5, true)[0].into, 2); assert.equal(M.collect(p, 4, 5, false).length, 0);
});

test('longer patterns repeat the first bar; damaged saves are repaired', () => {
  const p = M.newProject(), c = M.beatClip(p, 0, 4, 'trap'); M.setPatternBars(p, c, 2);
  assert.equal(c.rows.kick.length, 32); assert.deepEqual(c.rows.kick.slice(0, 16), c.rows.kick.slice(16)); assert.equal(c.len, 8);
  const r = M.repair({ name: '', bpm: 'x', tracks: [null, { type: 'nope' }, { type: 'audio', color: 'red;x', clips: [{ start: NaN }, null] }] });
  assert.equal(r.bpm, 100); assert.equal(r.tracks.length, 1); assert.equal(r.tracks[0].clips.length, 0); assert.match(r.tracks[0].color, /^#/);
  assert.deepEqual(M.repair(M.clone(M.demoSong())).tracks.length, 4);
});

test('zip files survive a round trip', async () => {
  const files = [{ name: 'project.json', data: new TextEncoder().encode('{"é":1}') }, { name: 'audio/a.wav', data: encodeWav([voice(0.1, () => 200)], R) }];
  const back = await readZip(await writeZip(files).arrayBuffer());
  assert.deepEqual(back.map(f => f.name), files.map(f => f.name)); assert.deepEqual([...back[1].data], [...files[1].data]);
  await assert.rejects(readZip(new ArrayBuffer(50)));
});

test('formats: wav header, 16-bit round trip, mono collapse, peaks, mp3 frames', () => {
  const x = voice(0.5, () => 300), w = encodeWav([x, x], R);
  assert.equal(new TextDecoder().decode(w.slice(0, 4)), 'RIFF'); assert.equal(w.length, 44 + x.length * 4);
  assert.ok(fromInt16(toInt16(x)).every((v, i) => Math.abs(v - x[i]) < 1e-4));
  assert.equal(collapseMono([x, x.slice()]).length, 1); assert.equal(peaksOf([x], R).length, 50);
  const m = encodeMp3([x, x], 44100); assert.ok(m.length > 5000); assert.equal(m[0], 0xff); assert.equal(m[1] & 0xe0, 0xe0);
});
