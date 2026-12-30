// Everything behind the Tools button, and the clip tools for recordings.
import { S, $, esc, icon, item, openDlg, openSide, closeSide, wide, onChange, track, clip, commit, emit, toast, micProblem } from './state.js';
import { pref } from './store.js';
import * as audio from './audio.js';
import { LOOPS, chordName, progOf, progsFor } from './loops.js';
import { INSTRUMENTS } from './instruments.js';
import { KITS, PADS } from './drums.js';
import { LOOKS, render } from './engine.js';
import { ROOMS, paint, room, scene } from './rooms.js';
import { NOTES, hzToMidi, noteName, scaleStep } from './theory.js';
import { trackPitch } from './dsp.js';
import { audioClip, clipBeats, clone, newTrack, noteClip, removeRange, repeatRange, songEnd, spb, uid } from './model.js';
import { decode } from './files.js';

export function setup(E, app) {
  const dlg = $('#dlg'), bar = b => Math.floor(b / S.p.meter + 1e-6) + 1, here = () => (E.alt ? E.back : E.position());
  const side = $('#side'), pane = (key, title, html) => (wide() ? (dlg.close(), openSide(key, title, html)) : openDlg(title, html));
  const again = fn => { const box = wide() ? side : dlg, y = box.scrollTop, l = $('#llist')?.scrollTop, f = document.activeElement?.id; fn(); box.scrollTop = y; if (l && $('#llist')) $('#llist').scrollTop = l; if (f) document.getElementById(f)?.focus({ preventScroll: true }); };

  const tools = () => openDlg('Tools', `<div class="items two">${item('loops', 'loops', 'Loops', 'Ready-made parts in your key')}${item('looper', 'wall', 'Looper', 'Jam on pads, then keep it')}${item('lyrics', 'text', 'Lyrics', 'Write and read while you record')}${item('master', 'star', 'Finish the mix', 'One-tap sound and loudness')}${item('sections', 'flag', 'Song sections', 'Label, repeat or cut verses')}${item('listen', 'ear', 'Find tempo and key', 'Listens to your audio tracks')}${item('tuner', 'tuner', 'Tuner', 'For guitar, bass or voice')}${navigator.requestMIDIAccess && !window.claude ? item('midiIn', 'keys', 'MIDI keyboard', 'Play from a plugged-in keyboard') : ''}${item('versions', 'clock', 'Versions', 'Go back to an earlier state')}${item('rooms', 'roller', 'Change the room', 'Six looks for the studio')}${item('keysHelp', 'keys', 'Shortcuts', 'For computer keyboards')}</div>`);

  /* ---------- loops ---------- */
  let cat = 'Drums', on = null;
  function loops() {
    const p = S.p, prog = progOf(p), list = progsFor(p), at = list.findIndex(x => x.join() === prog.join());
    again(() => pane('loops', 'Loops', `<div class="chips" role="group" aria-label="Kind of loop">${['Drums', 'Bass', 'Chords', 'Melody'].map(c => `<button id="lc-${c}" data-act="loopCat" data-v="${c}" aria-pressed="${c === cat}">${c}</button>`).join('')}</div>
      ${cat === 'Drums' ? '' : `<label class="pick" for="prog"><span>Chords, one per bar</span><select id="prog">${list.map((x, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${x.map(d => chordName(p, d)).join('  ')}</option>`).join('')}</select></label>`}
      <ul class="loops" id="llist">${LOOPS.filter(l => l.cat === cat).map(l => `<li${on === l.id ? ' class="cur"' : ''}${wide() ? ` draggable="true" data-loop="${l.id}"` : ''}><button class="ico" id="lp-${l.id}" data-act="hearLoop" data-v="${l.id}" aria-label="${on === l.id ? 'Stop' : 'Hear'} ${esc(l.name)}">${icon(on === l.id ? 'stop' : 'play')}</button><span><b>${esc(l.name)}</b><small>${esc(l.kit ? KITS[l.kit].name + ' kit' : INSTRUMENTS[l.inst].name)}</small></span><button class="btn" id="la-${l.id}" data-act="addLoop" data-v="${l.id}">Add</button></li>`).join('')}</ul>
      <p class="tip">In ${NOTES[p.root]} ${esc(p.scale)} at ${p.bpm} BPM. ${wide() ? 'Drag one onto the timeline, or press Add to drop it' : 'Loops drop in'} at the playhead, bar <span class="herebar">${bar(here())}</span>. You can edit every note.</p>`));
  }
  const trial = l => { const p = { ...clone(S.p), tracks: [] }, t = newTrack(p, l.type, { name: 'x', ...(l.kit ? { kit: l.kit } : { inst: l.inst }) }), c = l.make(p); t.clips = [c]; p.tracks = [t]; p.loop = { on: true, a: 0, b: c.len }; return p; };

  /* ---------- finish the mix ---------- */
  let heard = '';
  function master() {
    const m = S.p.master;
    again(() => pane('master', 'Finish the mix', `<div class="chips" role="group" aria-label="Finishing sound">${Object.entries(LOOKS).map(([k, l]) => `<button id="lk-${k}" data-act="look" data-v="${k}" aria-pressed="${m.look === k}">${l[0]}</button>`).join('')}</div>
      <label class="fader wide" for="push"><span>Amount</span><output id="push-o">${Math.round(m.push * 100)}%</output><input type="range" id="push" min="0" max="1" step="0.01" value="${m.push}" ${m.look === 'off' ? 'disabled' : ''}></label>
      <div class="acts"><button class="btn main" id="m-play" data-act="mplay">${E.playing ? 'Pause' : 'Play the song'}</button><button class="btn" id="m-loud" data-act="loud">Check loudness</button></div><p class="read2" id="heard" role="status">${heard}</p>
      <p class="tip">This shapes the whole song, on playback and in the MP3 and WAV. Stems stay untouched. Most streaming services play music at around -14 LUFS.</p>`));
  }

  /* ---------- sections ---------- */
  const span = i => { const m = S.p.markers, a = m[i].b, end = Math.ceil(songEnd(S.p) / S.p.meter - 1e-6) * S.p.meter; return [a, m[i + 1]?.b ?? Math.max(end, a + S.p.meter)]; };
  function sections() {
    const p = S.p;
    again(() => pane('sections', 'Song sections', `<p class="lead">Mark bar <span class="herebar">${bar(here())}</span>, where the playhead is, as:</p><div class="chips">${['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Drop', 'Outro'].map(n => `<button id="mk-${n.replace(/\W/, '')}" data-act="mark" data-v="${n}">${n}</button>`).join('')}</div>
      ${p.markers.length ? `<ul class="secs">${p.markers.map((m, i) => { const [a, b] = span(i); return `<li><button class="name" id="sj-${i}" data-act="goto" data-b="${a}"><b>${esc(m.name)}</b><small>Bars ${bar(a)} to ${bar(b) - 1}</small></button><button class="btn" id="sr-${i}" data-act="secRepeat" data-v="${i}">Repeat</button><button class="btn" id="sc-${i}" data-act="secCut" data-v="${i}">Cut</button><button class="ico" id="su-${i}" data-act="unmark" data-v="${i}" aria-label="Remove the ${esc(m.name)} label">${icon('x')}</button></li>`; }).join('')}</ul>` : ''}
      <p class="tip">Repeat copies every track in that section and moves the rest along. Cut takes the section out and closes the gap. The x only removes the label.</p>`));
  }

  /* ---------- tuner ---------- */
  let tun = null;
  const stopTuner = () => { if (!tun) return; clearInterval(tun.timer); tun.stream.getTracks().forEach(t => t.stop()); tun.src.disconnect(); tun = null; };
  async function tuner() {
    E.endAudition(); if (E.playing) E.stop();
    openDlg('Tuner', '<div class="tuner"><b id="t-note">Play a note</b><div class="needle"><i id="t-pin"></i></div><small id="t-text" role="status">Listening</small></div>');
    try {
      const ctx = E.ensure(), stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!$('#t-note')) return stream.getTracks().forEach(t => t.stop());
      const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), buf = new Float32Array(8192); an.fftSize = 8192; src.connect(an);
      tun = { stream, src, timer: setInterval(() => {
        an.getFloatTimeDomainData(buf); const v = [...trackPitch(buf, ctx.sampleRate, { min: 38, hop: Math.round(ctx.sampleRate * 0.015) }).f0].filter(Boolean).sort((a, b) => a - b); if (v.length < 3 || !$('#t-note')) return;
        const m = hzToMidi(v[v.length >> 1]), n = Math.round(m), c = Math.round((m - n) * 100); $('#t-note').textContent = noteName(n); $('#t-pin').style.transform = `translateX(${c * 2.4}px)`; $('#t-pin').className = Math.abs(c) < 5 ? 'ok' : ''; $('#t-text').textContent = Math.abs(c) < 5 ? 'In tune' : `${Math.abs(c)} cents ${c < 0 ? 'flat, tune up' : 'sharp, tune down'}`;
      }, 90) };
    } catch (e) { dlg.close(); toast(micProblem(e || {}), 9000); }
  }

  /* ---------- tempo and key ---------- */
  const twin = k => (k.scale === 'major' ? { root: (k.root + 9) % 12, scale: 'minor' } : { root: (k.root + 3) % 12, scale: 'major' }); // the key with the same seven notes
  async function listen() {
    const p = S.p, live = p.tracks.filter(t => t.type === 'audio' && t.clips.length); if (!live.length) { dlg.close(); return toast('Add a recording or some stems first, then I can listen to them.', 5000); }
    openDlg('Find tempo and key', '<p class="lead" role="status">Listening to your audio tracks</p>');
    const q = clone(p); q.master = { look: 'off', push: 0 }; q.tracks = q.tracks.filter(t => t.type === 'audio'); q.tracks.forEach(t => { t.mute = t.solo = false; t.fx.delay = t.fx.reverb = t.fx.pump = 0; delete t.auto; });
    const from = Math.min(...live.flatMap(t => t.clips.map(c => c.start))), r = await render(q, { rate: 22050, from, to: Math.min(songEnd(q), from + 90 / spb(q)) }), a = await audio.job('listen', { channels: r.ch, rate: r.rate });
    if (!dlg.open || S.p.id !== p.id) return;
    const t = a.bpm ? [a.bpm / 2, a.bpm, a.bpm * 2].filter(b => b >= 55 && b <= 200).map(b => Math.round(b * 10) / 10) : [];
    openDlg('Find tempo and key', `<p class="lead">${a.bpm ? `This sounds like <b>${a.bpm} BPM</b>` : "I couldn't hear a steady beat"}${a.key ? `${a.bpm ? ' in' : ', but it sounds like'} <b>${NOTES[a.key.root]} ${a.key.scale}</b>` : ''}.</p>${t.length ? `<h3>Set the tempo</h3><div class="chips">${t.map(b => `<button id="ub-${String(b).replace('.', '')}" data-act="useBpm" data-v="${b}">${b}</button>`).join('')}</div>` : ''}${a.key ? `<h3 class="gap">Set the key</h3><div class="chips">${[a.key, twin(a.key)].map((k, i) => `<button id="uk${i}" data-act="useKey" data-v="${k.root}" data-s="${k.scale}">${NOTES[k.root]} ${k.scale}</button>`).join('')}</div>` : ''}<p class="tip">This is a best guess. If the grid runs at half or double speed, pick another tempo. The two keys share the same notes, so use whichever feels like home.</p>`);
  }

  const help = () => openDlg('Shortcuts', `<dl class="keys">${[['Space', 'Play or pause'], ['R', 'Record'], ['L', 'Loop'], ['X', 'Mixer'], ['M', 'Metronome'], ['S', 'Split the clip at the playhead'], ['Delete', 'Delete the clip'], ['Home', 'Back to the start'], ['Ctrl or ⌘ + C, V, D', 'Copy, paste, duplicate a clip'], ['Ctrl or ⌘ + Z', 'Undo (add Shift to redo)'], ['Ctrl or ⌘ + scroll', 'Zoom the timeline'], ['A to L', 'Play notes, with Keys open'], ['1 to 8', 'Hit pads, with Pads open'], ['Turn a dial', 'Drag up or down, Shift for fine, double-click to reset']].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`);

  /* ---------- clip tools ---------- */
  const region = c => { const b = audio.buffer(c.audioId); if (!b) throw new Error('that recording is missing on this device'); const a = Math.round(c.offset * b.sampleRate), z = Math.min(b.length, Math.round((c.offset + c.dur) * b.sampleRate)); return { channels: audio.channelsOf(b).map(x => x.slice(a, z)), rate: b.sampleRate }; };
  async function work(label, fn) {
    if (S.busy) return toast('Still working on the last one.'); const c = clip(), t = track(), id = S.p.id; if (!c?.audioId) return;
    S.busy = label; emit(); toast(label, 60000);
    try { const say = await fn(c, t, () => S.p.id === id && S.p.tracks.some(x => x.clips.some(y => y.id === c.id))); toast(say || 'Done. Undo puts it back.'); } catch (e) { toast(`That didn't work: ${e.message}.`, 6000); }
    S.busy = ''; emit();
  }
  const find = id => S.p.tracks.flatMap(t => t.clips).find(c => c.id === id);
  const bake = (label, job, opts) => work(label, async (c, t, still) => { const r = region(c), id = await audio.add(await audio.job(job, { ...r, opts: typeof opts === 'function' ? await opts(r) : opts }), r.rate); if (!still()) return 'The clip changed, so nothing was replaced.'; const n = find(c.id); Object.assign(n, { audioId: id, offset: 0, dur: audio.buffer(id).duration }); delete n.dry; delete n.tune; n.fadeIn = Math.min(n.fadeIn, n.dur / 2); n.fadeOut = Math.min(n.fadeOut, n.dur / 2); commit(true); E.refresh(); });
  const beside = (t, over, c) => { const n = newTrack(S.p, 'audio', { ...over, fx: { ...t.fx } }); n.clips = [c]; S.p.tracks.splice(S.p.tracks.findIndex(x => x.id === t.id) + 1, 0, n); commit(true); E.refresh(); };
  const HARM = { up3: ['Harmony above', { steps: 2 }], up5: ['High harmony', { steps: 4 }], dn3: ['Harmony below', { steps: -2 }], oct: ['Octave up', { octave: 1 }], sub: ['Octave down', { octave: -1 }] };

  // Redraws the open side panel when the song changes under it
  const VIEWS = { loops, master, sections, lyrics: () => { const l = $('#lyr'); if (l && l.value !== S.p.lyrics) l.value = S.p.lyrics; } };
  onChange(() => VIEWS[S.side]?.()); E.onquiet = () => { if (on) { on = null; if (S.side === 'loops') loops(); } };
  side.addEventListener('dragstart', e => { const l = e.target.closest?.('[data-loop]'); if (l) { e.dataTransfer.setData('text/loop', l.dataset.loop); e.dataTransfer.effectAllowed = 'copy'; } });
  side.addEventListener('input', e => { if (e.target.id === 'lyr') { S.p.lyrics = e.target.value; commit(true); } });
  side.addEventListener('close', () => { on = null; E.endAudition(); });
  dlg.addEventListener('close', () => { on = null; E.endAudition(); stopTuner(); document.body.append($('#toast') || ''); });
  for (const box of [dlg, side]) box.addEventListener('input', e => { if (e.target.id === 'push') { S.p.master.push = +e.target.value; $('#push-o').textContent = Math.round(e.target.value * 100) + '%'; E.sync(); } });
  for (const box of [dlg, side]) box.addEventListener('change', e => { if (e.target.id === 'push') commit(true); if (e.target.id === 'prog') { S.p.prog = progsFor(S.p)[+e.target.value]; commit(true); if (on) E.audition(trial(LOOPS.find(l => l.id === on))); loops(); } });

  let copied = null;
  function placeLoop(id, beat, want) {
    const l = LOOPS.find(x => x.id === id), p = S.p; if (!l) return; const c = l.make(p); c.start = beat;
    const free = t => !t.clips.some(x => x.start < c.start + c.len - 0.01 && x.start + clipBeats(p, x) > c.start + 0.01), same = x => x.type === l.type && (l.kit ? x.kit === l.kit : x.inst === l.inst) && free(x);
    let t = want && want.type === l.type && free(want) ? want : p.tracks.find(same);
    if (!t) { t = newTrack(p, l.type, { name: l.cat, ...(l.kit ? { kit: l.kit } : { inst: l.inst }), vol: { Drums: 0.8, Bass: 0.77, Chords: 0.7, Melody: 0.7 }[l.cat] }); p.tracks.push(t); }
    t.clips.push(c); S.tid = t.id; S.cid = c.id; S.tab = 'clip'; commit(); if (!E.alt) E.refresh(); toast(`${l.name} added to ${t.name} at bar ${bar(c.start)}.`);
  }
  const rooms = () => openDlg('Change the room', `<div class="rooms">${Object.entries(ROOMS).map(([k, r]) => `<button id="rm-${k}" data-act="room" data-v="${k}" aria-pressed="${room() === k}">${scene(k, false)}<b>${r[0]}</b></button>`).join('')}</div>`).classList.add('big');
  return {
    tools, tuner, listen, keysHelp: help,
    placeLoop, rooms, room(b) { paint(b.dataset.v); rooms(); }, sideClose: closeSide,
    lyrics() { dlg.close(); if (wide()) { if (S.side === 'lyrics') return closeSide(); openSide('lyrics', 'Lyrics', '<textarea id="lyr" aria-label="Lyrics" placeholder="Write your words here. They stay with this song." spellcheck="true" maxlength="20000"></textarea>'); $('#lyr').value = S.p.lyrics; if (!E.rec) $('#lyr').focus(); return; } S.lyrics = !S.lyrics; S.panel = true; emit(); if (S.lyrics && !E.rec) $('#lyr')?.focus(); },
    loops: () => (S.side === 'loops' ? closeSide() : loops()), sections: () => (S.side === 'sections' ? closeSide() : sections()),
    master() { if (S.side === 'master') return closeSide(); heard = ''; master(); },
    loopCat(b) { cat = b.dataset.v; on = null; E.endAudition(); loops(); },
    hearLoop(b) { if (on === b.dataset.v) { on = null; E.endAudition(); } else { on = b.dataset.v; E.endAudition(); E.audition(trial(LOOPS.find(l => l.id === on))); } loops(); },
    addLoop(b) { placeLoop(b.dataset.v, Math.floor(here() / S.p.meter + 1e-6) * S.p.meter); },
    look(b) { S.p.master.look = b.dataset.v; heard = ''; commit(true); E.sync(); master(); },
    mplay() { if (E.playing) E.stop(); else E.play(); master(); emit(); },
    async loud() { heard = 'Measuring'; master(); $('#m-loud').disabled = true; const r = await render(clone(S.p)), l = await audio.job('loudness', { channels: r.ch, rate: r.rate }); heard = !Number.isFinite(l) ? 'There is nothing to measure yet.' : `<b>${l.toFixed(1)} LUFS.</b> ${l < -18 ? 'Quiet. Try Punchy or Loud, or raise the amount.' : l < -11 ? 'A good level for streaming.' : l < -8 ? 'Loud. Streaming services will turn it down a little.' : 'Very loud. It may sound flat, so try a lower amount.'}`; if ($('#heard')) master(); },
    mark(b) { const m = S.p.meter, at = Math.floor(here() / m + 1e-6) * m, list = S.p.markers; let name = b.dataset.v; const n = list.filter(x => x.name.replace(/ \d+$/, '') === name && x.b !== at).length; if (n) name += ` ${n + 1}`; S.p.markers = [...list.filter(x => x.b !== at), { id: uid(), b: at, name }].sort((x, y) => x.b - y.b); commit(); sections(); },
    unmark(b) { S.p.markers.splice(+b.dataset.v, 1); commit(); sections(); },
    goto(b) { E.seek(+b.dataset.b); $('#tl').scrollLeft = Math.max(0, b.dataset.b * S.ppb - 30); if (dlg.open) dlg.close(); emit(); },
    secRepeat(b) { repeatRange(S.p, ...span(+b.dataset.v)); commit(); E.refresh(); sections(); toast('Section repeated.'); },
    secCut(b) { removeRange(S.p, ...span(+b.dataset.v)); S.cid = null; commit(); E.refresh(); sections(); toast('Section cut. Undo brings it back.'); },
    useBpm(b) { S.p.bpm = +b.dataset.v; commit(); E.refresh(); toast(`Tempo set to ${b.dataset.v}.`); }, useKey(b) { S.p.root = +b.dataset.v; S.p.scale = b.dataset.s; commit(); toast('Key set.'); },
    async midiIn() {
      try {
        const m = await navigator.requestMIDIAccess(), hook = () => { for (const i of m.inputs.values()) i.onmidimessage = ({ data: [s, n, v] }) => { const t = track(), h = s >> 4; if (!t || t.type === 'audio') return; if (t.type === 'drums') { if (h === 9 && v) E.pad(t, PADS[n % 8][0], v / 127); } else if (h === 9 && v) E.noteOn(t, n, v / 127); else if (h === 8 || h === 9) E.noteOff(t, n); }; };
        hook(); m.onstatechange = hook; dlg.close(); toast(m.inputs.size ? `Connected: ${[...m.inputs.values()].map(i => i.name).join(', ')}. Pick a keys or drum track and play.` : 'Ready. Plug in a keyboard and it will connect by itself.', 6000);
      } catch { toast("This browser won't allow MIDI keyboards here."); }
    },

    harm: b => { const [name, opts] = HARM[b.dataset.v]; return work('Singing the harmony', async (c, t, still) => { const r = region(c), p = S.p, id = await audio.add(await audio.job('harmony', { ...r, opts: { root: p.root, scale: p.scale, ...opts } }), r.rate); if (!still()) return 'The clip changed, so no harmony was added.'; const k = S.p.tracks.filter(x => /armony|Octave/.test(x.name)).length; beside(t, { name, vol: 0.66, pan: k % 2 ? 0.35 : -0.35 }, { ...audioClip(c.start, id, r.channels[0].length / r.rate, name), gain: c.gain }); return `${name} added on its own track, in ${NOTES[p.root]} ${p.scale}.`; }); },
    double: () => work('Doubling the voice', async (c, t, still) => { const r = region(c), id = await audio.add(await audio.job('shift', { ...r, opts: { semis: 0.09 } }), r.rate); if (!still()) return 'The clip changed, so no double was added.'; beside(t, { name: 'Double', vol: 0.64, pan: 0.3 }, { ...audioClip(c.start + 0.022 / spb(S.p), id, r.channels[0].length / r.rate, 'Double'), gain: c.gain }); return 'Double added on its own track.'; }),
    splitSong: () => work('Splitting it up. A long song can take a minute', async (c, t, still) => {
      const r = region(c), out = await audio.job('split', r), made = [];
      for (const [k, name] of [['sides', 'Sides'], ['middle', 'Middle, voice and bass'], ['drums', 'Drums, split']]) { let pk = 0; for (const x of out[k]) for (const v of x) if (v > pk) pk = v; if (pk > 0.004) made.push([name, await audio.add(out[k], r.rate)]); }
      if (!still()) return 'The clip changed, so nothing was added.'; const dur = r.channels[0].length / r.rate; const at = S.p.tracks.findIndex(x => x.id === t.id); S.p.tracks[at].mute = true;
      for (const [name, id] of made) { const n = newTrack(S.p, 'audio', { name, fx: { ...t.fx }, vol: t.vol }); n.clips = [{ ...audioClip(c.start, id, dur, name.split(',')[0]), gain: c.gain }]; S.p.tracks.splice(at + 1, 0, n); }
      commit(true); E.refresh(); return `Split into ${made.length} tracks. The original is muted underneath.`;
    }),
    denoise: () => bake('Cleaning up the noise', 'denoise'), level: () => bake('Evening out the volume', 'level'), reverse: () => bake('Reversing', 'reverse'),
    shiftClip: () => { const v = S.semis; if (!v) return toast('Move the pitch slider first.'); S.semis = 0; return bake('Changing the pitch', 'shift', { semis: v }); },
    speedClip: () => { const v = S.speed; if (v === 100) return toast('Move the speed slider first.'); S.speed = 100; return bake('Changing the speed', 'stretch', { factor: 100 / v }); },
    fitClip: () => bake('Matching the song tempo', 'stretch', async r => { const { bpm } = await audio.job('listen', { channels: r.channels.map(x => x.slice()), rate: r.rate }); if (!bpm) throw new Error("I couldn't hear a steady beat in this clip"); let f = bpm / S.p.bpm; while (f > 1.42) f /= 2; while (f < 0.71) f *= 2; return { factor: f }; }),
    hum: () => work('Finding the notes', async (c, t, still) => { const r = region(c), p = S.p, notes = await audio.job('hum', { ...r, opts: { root: p.root, scale: p.scale, bpm: p.bpm } }); if (!notes.length) throw new Error('I could not hear a clear tune. Hum one note at a time'); if (!still()) return 'The clip changed, so nothing was added.'; const m = p.meter, off = c.start % m, len = Math.ceil((off + Math.max(...notes.map(n => n.t + n.d))) / m - 1e-6) * m, n = newTrack(p, 'synth', { name: 'Hummed tune', inst: 'keys' }); n.clips = [noteClip(c.start - off, len, len, notes.map(x => ({ ...x, t: x.t + off })))]; p.tracks.splice(p.tracks.findIndex(x => x.id === t.id) + 1, 0, n); S.tid = n.id; S.cid = n.clips[0].id; S.tab = 'clip'; commit(true); E.refresh(); return `Found ${notes.length} notes. Pick any sound for them.`; }),
    toInst: () => work('Making an instrument', async (c, t, still) => { const r = region(c), root = await audio.job('root', { channels: r.channels.map(x => x.slice()), rate: r.rate }), id = await audio.add(r.channels, r.rate); if (!still()) return 'The clip changed, so nothing was added.'; const n = newTrack(S.p, 'synth', { name: 'Sampler', inst: 'sample', sample: { id, root, name: (c.name || t.name).slice(0, 40) } }); S.p.tracks.push(n); S.tid = n.id; S.cid = null; S.tab = 'play'; S.oct = Math.min(6, Math.max(1, Math.floor(root / 12) - 1)); commit(true); return `Ready to play. Its own note is ${noteName(root)}.`; }),
    toPad: () => work('Loading the pad', async (c, t, still) => { const r = region(c), id = await audio.add(r.channels, r.rate), k = $('#ct-pad')?.value || S.pad; if (!still()) return 'The clip changed, so nothing was added.'; let d = S.p.tracks.find(x => x.type === 'drums'); if (!d) { d = newTrack(S.p, 'drums'); S.p.tracks.push(d); } d.pads = { ...d.pads, [k]: id }; S.pad = k; commit(true); return `Now on the ${PADS.find(x => x[0] === k)[1]} pad of ${d.name}.`; }),
    loadSample: () => app.pick('audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac', false, async ([f]) => { const t = track(); try { const b = await decode(await f.arrayBuffer(), E.ensure()), ch = audio.channelsOf(b).map(x => x.slice(0, b.sampleRate * 30)), root = await audio.job('root', { channels: ch.map(x => x.slice(0, b.sampleRate * 4)), rate: b.sampleRate }); t.inst = 'sample'; t.sample = { id: await audio.add(ch, b.sampleRate), root, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) }; commit(); toast(`Loaded. Its own note is ${noteName(root)}.`); } catch { toast(`Couldn't read "${f.name}". Try WAV or MP3.`, 6000); } }),
    loadPad: () => app.pick('audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac', false, async ([f]) => { const t = track(), k = S.pad; try { const b = await decode(await f.arrayBuffer(), E.ensure()); t.pads = { ...t.pads, [k]: await audio.add(audio.channelsOf(b).map(x => x.slice(0, b.sampleRate * 15)), b.sampleRate) }; commit(); E.pad(t, k); toast('Pad changed.'); } catch { toast(`Couldn't read "${f.name}". Try WAV or MP3.`, 6000); } }),
    resetPad() { const t = track(); if (t.pads) { delete t.pads[S.pad]; commit(); E.pad(t, S.pad); } },

    auto() { S.auto = !S.auto; emit(); if (S.auto) toast('Tap the track to add points, drag them to shape the volume, tap one to remove it.', 6000); },
    autoClear() { delete track().auto; commit(); E.refresh(); },
    arp() { const c = clip(), by = new Map(), out = []; for (const n of c.notes) { const k = Math.round(n.t * 4); by.set(k, [...(by.get(k) || []), n]); } for (const [k, ns] of by) { if (ns.length < 2) { out.push(...ns); continue; } ns.sort((a, b) => a.m - b.m); const len = Math.max(...ns.map(n => n.d)); for (let i = 0; i * 0.25 < len - 0.05; i++) out.push({ ...ns[i % ns.length], t: k / 4 + i * 0.25, d: 0.24 }); } if (out.length === c.notes.length) return toast('This needs chords: two or more notes that start together.'); c.notes = out.filter(n => n.t < c.plen); commit(); E.refresh(); },
    copy() { const c = clip(); if (c) { copied = { type: track().type, c: clone(c) }; toast('Copied. Move the playhead and paste.'); } },
    paste() { if (!copied) return; const t = track()?.type === copied.type ? track() : S.p.tracks.find(x => x.type === copied.type); if (!t) return toast('Add a track of the same kind first.'); const c = clone(copied.c); c.id = uid(); c.start = Math.max(0, E.position()); if (S.snap) { const g = S.snap === 'bar' ? S.p.meter : S.snap; c.start = Math.round(c.start / g) * g; } t.clips.push(c); S.tid = t.id; S.cid = c.id; commit(); E.refresh(); },
    pref, scaleStep,
  };
}
