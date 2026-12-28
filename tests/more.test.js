import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { LOOPS, PROGS, chordName, chord } from '../js/loops.js';
import { INSTRUMENTS } from '../js/instruments.js';
import { KITS } from '../js/drums.js';
import { SCALES, inScale, parentScale } from '../js/theory.js';
import { readMidi, midiTracks, writeMidi } from '../js/midi.js';
import { audioIds } from '../js/store.js';

test('every loop fits every key, scale and time signature', () => {
  for (const scale in SCALES) for (const root of [0, 5, 11]) for (const meter of [3, 4]) {
    const p = M.newProject(); Object.assign(p, { root, scale, meter });
    for (const l of LOOPS) {
      const c = l.make(p); assert.ok(l.type === 'drums' ? KITS[l.kit] : INSTRUMENTS[l.inst], l.name); assert.equal(c.len, meter * 4);
      if (c.notes) { assert.ok(c.notes.length, l.name); for (const n of c.notes) assert.ok(inScale(n.m, root, parentScale(scale)) && n.m >= 24 && n.m <= 96 && n.t >= 0 && n.t < c.plen, `${l.name} ${scale} ${root}: ${JSON.stringify(n)}`); }
    }
  }
  assert.equal(new Set(LOOPS.map(l => l.id)).size, LOOPS.length);
});
test('chords are named properly', () => { const p = M.newProject(); p.root = 9; p.scale = 'minor'; assert.deepEqual(PROGS.minor[0].map(d => chordName(p, d)), ['Am', 'F', 'C', 'G']); p.root = 0; p.scale = 'major'; assert.deepEqual(PROGS.major[0].map(d => chordName(p, d)), ['C', 'G', 'Am', 'F']); assert.equal(chordName(p, 6), 'Bdim'); assert.equal(chord(p, 0, 4).length, 4); });

const sound = p => M.collect(p, 0, 400, true).map(e => `${e.t.name} ${e.pad || e.m} ${e.beat.toFixed(3)}`).sort();
test('repeating a section plays it twice, and removing the copy puts the song back', () => {
  const p = M.demoSong(); p.markers = [{ id: 'a', b: 0, name: 'Intro' }, { id: 'b', b: 16, name: 'Verse' }]; p.tracks[3].auto = [{ b: 0, v: 0 }, { b: 20, v: 1 }];
  const before = sound(p), n = M.collect(p, 6, 14, false).length; M.repeatRange(p, 6, 14); const after = M.collect(p, 0, 400, true);
  assert.equal(after.length, before.length + n); assert.equal(p.markers[1].b, 24); assert.equal(M.songEnd(p), 56); assert.equal(p.tracks[3].auto[1].b, 28);
  assert.deepEqual(M.collect(p, 14, 22, false).map(e => `${e.m}${e.pad} ${(e.beat - 8).toFixed(3)}`), M.collect(p, 6, 14, false).map(e => `${e.m}${e.pad} ${e.beat.toFixed(3)}`));
  M.removeRange(p, 14, 22); assert.deepEqual(sound(p), before); assert.equal(p.markers[1].b, 16);
});
test('drawn volume reads correctly between points', () => { const a = [{ b: 4, v: 0 }, { b: 8, v: 1 }]; assert.deepEqual([0, 4, 6, 8, 99].map(b => M.autoAt(a, b)), [0, 0, 0.5, 1, 1]); assert.equal(M.autoAt([], 3), 1); });
test('MIDI survives a round trip', () => {
  const p = M.demoSong(), ev = M.collect(p, 0, M.songEnd(p), true), m = readMidi(writeMidi(p, ev)); assert.equal(Math.round(m.bpm), 88); assert.deepEqual(m.parts.map(x => x.drums), [true, false, false]);
  const q = M.newProject(); q.bpm = m.bpm; midiTracks(q, m); const notes = (s, name) => M.collect(s, 0, 400, true).filter(e => e.t.name === name && e.kind === 'note').map(e => `${e.m}@${e.beat.toFixed(1)}`).sort(); assert.deepEqual(notes(q, 'Keys'), notes(p, 'Keys')); assert.deepEqual(notes(q, 'Bass'), notes(p, 'Bass'));
  assert.equal(M.collect(q, 0, 400, true).filter(e => e.pad === 'kick').length, ev.filter(e => e.pad === 'kick').length); assert.throws(() => readMidi(new Uint8Array(40)));
});
test('old songs open with the new features added, and samples count as used audio', () => {
  const old = M.demoSong(); delete old.markers; delete old.lyrics; delete old.master; for (const t of old.tracks) { delete t.fx.chorus; delete t.fx.pump; }
  const r = M.repair(M.clone(old)); assert.deepEqual(r.markers, []); assert.equal(r.master.look, 'off'); assert.equal(r.tracks[1].fx.pump, 0); assert.deepEqual(sound(r), sound(old));
  const bad = M.repair({ ...M.clone(old), markers: 'x', prog: [99], master: 5, lyrics: null }); assert.deepEqual(bad.markers, []); assert.equal(bad.prog, undefined);
  r.tracks[1].pads = { kick: 'aa' }; r.tracks[3].sample = { id: 'bb', root: 60 }; assert.ok(audioIds(r).has('aa') && audioIds(r).has('bb'));
});
