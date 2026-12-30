import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { LOOPS, PACKS } from '../js/loops.js';
import { ROOMS } from '../js/rooms.js';

test('every looper pad has a loop, in the right column', () => {
  const cats = ['Drums', 'Bass', 'Chords', 'Melody'];
  for (const [name, bpm, ...cols] of PACKS) { assert.ok(bpm >= 60 && bpm <= 180, name); assert.equal(cols.length, 4); cols.forEach((ids, i) => { assert.equal(new Set(ids).size, 4, name); for (const id of ids) assert.equal(LOOPS.find(l => l.id === id)?.cat, cats[i], `${name} ${id}`); }); }
});
const withTakes = () => ({ ...M.audioClip(4, 'c', 2, 'Take 1'), takes: [{ id: 'a', dur: 2 }, { id: 'b', dur: 2 }, { id: 'c', dur: 2 }, { id: 'd', dur: 0.9 }] });
test('switching takes: a whole clip takes the new length, a trimmed one keeps its trim', () => {
  const c = withTakes(); assert.ok(M.switchTake(c, 3)); assert.deepEqual([c.audioId, c.offset, c.dur], ['d', 0, 0.9]); assert.ok(M.switchTake(c, 0)); assert.equal(c.dur, 2);
  const t = withTakes(); t.offset = 0.5; t.dur = 1; assert.ok(M.switchTake(t, 1)); assert.deepEqual([t.audioId, t.offset, t.dur], ['b', 0.5, 1]); assert.ok(M.switchTake(t, 3)); assert.ok(Math.abs(t.dur - 0.4) < 1e-9);
  const late = withTakes(); late.offset = 1; late.dur = 1; assert.equal(M.switchTake(late, 3), false); assert.equal(late.audioId, 'c'); assert.equal(M.switchTake(late, 9), false);
});
test('switching takes on a tuned clip goes back to the untouched recording', () => { const c = withTakes(); c.dry = 'c'; c.audioId = 'tuned'; c.tune = { amount: 1, speed: 25 }; assert.ok(M.switchTake(c, 1)); assert.deepEqual([c.audioId, c.dry, c.tune], ['b', undefined, undefined]); });
test('songs from before this version sound the same, and bad takes or icons are dropped', () => {
  const p = M.demoSong(); for (const t of p.tracks) for (const k of ['amp', 'ampGain', 'crush', 'phaser', 'trem', 'space', 'out']) delete t.fx[k];
  const r = M.repair(M.clone(p)); for (const t of r.tracks) for (const k of ['amp', 'crush', 'phaser', 'trem', 'space', 'out']) assert.equal(t.fx[k], 0);
  p.tracks[0].clips = [{ ...withTakes(), takes: [{ id: 'a', dur: 2 }, { id: 5 }, null] }, { ...M.audioClip(20, 'z', 2, 'x'), takes: 'no' }]; p.tracks[0].icon = '<img>';
  const q = M.repair(M.clone(p)).tracks[0]; assert.equal(q.icon, 'mic'); assert.ok((q.clips[0].takes || []).every(k => typeof k.id === 'string' && k.dur > 0)); assert.ok(!q.clips[1].takes || Array.isArray(q.clips[1].takes));
});
const lum = h => { const f = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const NAMES = ['bg', 'lane', 'lane2', 'top', 'line', 'line2', 'mute', 'ink', 'main', 'main2', 'on'], rooms = Object.entries(ROOMS).map(([k, r]) => [k, Object.fromEntries(NAMES.map((n, i) => [n, r[2].split(' ')[i]]))]);
test('text is readable in every room', () => { for (const [k, v] of rooms) for (const [a, b, min] of [['ink', 'bg', 7], ['ink', 'lane2', 7], ['mute', 'bg', 4.5], ['mute', 'lane2', 4.5], ['mute', 'lane', 4.5], ['on', 'main', 4.5]]) assert.ok(ratio(v[a], v[b]) >= min, `${k}: ${a} on ${b} is ${ratio(v[a], v[b]).toFixed(2)}`); for (const [k, v] of rooms) assert.ok(ratio('#ffffff', v.top) >= 4.5, `${k}: white on the top bar`); });
