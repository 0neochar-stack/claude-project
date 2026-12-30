// Wires the studio together: transport, recording, dialogs, shortcuts.
import { S, $, esc, icon, item, openDlg as open, track, clip, commit, emit, onChange, saveNow, setSong, step, toast, clock, micProblem, wide, closeSide } from './state.js';
import * as store from './store.js';
import { pref } from './store.js';
import * as audio from './audio.js';
import * as timeline from './timeline.js';
import * as panel from './panel.js';
import * as tools from './tools.js';
import * as looper from './looper.js';
import { paint, scene } from './rooms.js';
import { Engine, render } from './engine.js';
import { exportSong, importFiles } from './files.js';
import { COLORS, audioClip, beatClip, clipBeats, clone, demoSong, newProject, newTrack, noteClip, repair, songEnd, spb, splitClip, uid, switchTake } from './model.js';
import { NOTES, SCALES } from './theory.js';
import { PADS } from './drums.js';

paint();
const E = new Engine(() => S.p), dlg = $('#dlg'), jam = looper.setup(E);
E.metro = pref.get('metro', false);
let busy = false;

/* ---------- drawing ---------- */

// On a computer the transport sits in the top bar; on a phone it stays under your thumbs
function layout() {
  const pc = wide(); if (layout.was === pc) return; layout.was = pc; document.body.classList.toggle('pc', pc); closeSide();
  if (pc) { $('.song').after($('footer')); $('.read').append($('#tempo'), $('#key')); S.lyrics = false; } else { $('#panel').after($('footer')); $('.song').after($('#tempo'), $('#key')); }
}
function drawBars() {
  const p = S.p; $('#title').value = p.name;
  $('#tempo').innerHTML = `<b>${Math.round(p.bpm * 10) / 10}</b> BPM`; $('#key').innerHTML = `<b>${NOTES[p.root]}</b> ${esc(p.scale)}`;
  $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length;
  $('#loop').setAttribute('aria-pressed', p.loop.on); $('#metro').setAttribute('aria-pressed', E.metro); $('#snap').value = String(S.snap);
}
function drawPlay() {
  const on = E.playing; $('#play').innerHTML = icon(on ? 'pause' : 'play'); $('#play').setAttribute('aria-label', on ? 'Pause' : 'Play');
  $('#rec').setAttribute('aria-pressed', !!E.rec); $('#rec').innerHTML = icon(E.rec ? 'stop' : 'rec'); $('#rec').setAttribute('aria-label', E.rec ? 'Stop recording' : 'Record');
  document.body.classList.toggle('recording', !!E.rec);
}
onChange(() => { const f = document.activeElement?.id; timeline.draw(); panel.draw(); drawBars(); drawPlay(); E.sync(); if (f && !document.activeElement?.id) document.getElementById(f)?.focus({ preventScroll: true }); });
E.onstop = () => { drawPlay(); };

let live = null, wasPlaying = false;
function frame() {
  requestAnimationFrame(frame); if (!S.p || E.alt) return;
  const b = E.position(), m = S.p.meter;
  if (E.playing || wasPlaying || E.pos !== frame.pos) {
    timeline.place(b); if (E.playing && b >= 0) timeline.follow(b); frame.pos = E.pos; for (const h of document.querySelectorAll('.herebar')) h.textContent = Math.floor(Math.max(0, b) / m + 1e-4) + 1;
    const pre = E.rec && b < E.rec.from, x = Math.max(0, b) + 1e-4;
    $('#pos').textContent = pre ? `In ${Math.max(1, Math.ceil(E.rec.from - b))}` : `${Math.floor(x / m) + 1}.${Math.floor(x % m) + 1}`;
    $('#secs').textContent = clock(Math.max(0, b) * spb(S.p)); panel.tickNow(b, E.playing);
  }
  if ((E.playing || wasPlaying) && E.mix) {
    const lv = {}; for (const r of document.querySelectorAll('.meter')) { const k = r.dataset.m, v = (lv[k] ??= E.playing ? E.level(k === 'master' ? E.mix.an : E.mix.strips.get(k)?.an) : 0), i = r.firstElementChild; i._v = Math.max(v, (i._v || 0) * 0.86); i.style.transform = `scaleY(${Math.min(1, Math.sqrt(i._v)).toFixed(3)})`; }
  }
  if (E.rec && b > E.rec.from) {
    if (!live) { live = document.createElement('div'); live.className = 'clip take'; live.style.left = E.rec.from * S.ppb + 'px'; document.querySelector(`.row[data-t="${E.rec.t.id}"] .lane`)?.append(live); live.pk = []; live.seen = 0; }
    if (b < (live.at || 0) - 0.5) live.pk = []; live.at = b; // a new time round the loop
    live.style.width = (b - E.rec.from) * S.ppb + 'px';
    if (E.mic) {
      const c = E.mic.chunks; for (; live.seen < c.length; live.seen++) { let k = 0; for (const v of c[live.seen].d) { const a = Math.abs(v); if (a > k) k = a; } if (c[live.seen].at / E.ctx.sampleRate >= E.segs[0].at) live.pk.push(k); }
      if (live.pk.length > 1) live.innerHTML = `<svg class="pic wave" viewBox="0 0 ${live.pk.length} 100" preserveAspectRatio="none"><path d="M${live.pk.map((v, i) => `${i} ${50 - Math.sqrt(v) * 47}`).join('L')}L${live.pk.map((v, i) => `${i} ${50 + Math.sqrt(v) * 47}`).reverse().join('L')}Z"/></svg>`;
    }
  } else if (live && !E.rec) { live.remove(); live = null; }
  wasPlaying = E.playing;
}

/* ---------- transport and recording ---------- */

function playPause() { if (E.rec) return stopTake(); if (E.alt) { E.endAudition(); jam.quiet(); } if (E.playing) E.stop(); else E.play(); drawPlay(); }

async function record() {
  if (E.rec) return stopTake(); if (busy) return; busy = true;
  let t = track();
  if (!t) { t = newTrack(S.p, 'audio'); S.p.tracks.push(t); S.tid = t.id; commit(); }
  E.endAudition(); if (E.playing) E.stop();
  try {
    if (t.type === 'audio') {
      await saveNow(); // allowing the mic can reload a hosted page
      await E.openMic(pref.get('mic', ''));
      navigator.mediaDevices.enumerateDevices().then(d => { S.mics = d.filter(x => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default'); }).catch(() => {});
      E.monitor(t, pref.get('monitor', false));
    } else { S.tab = 'play'; S.mixer = false; S.panel = true; emit(); }
    const m = S.p.meter, L = S.p.loop, round = t.type === 'audio' && L.on && E.pos >= L.a - 0.01 && E.pos < L.b, from = round ? L.a : Math.max(0, Math.round(E.pos / 0.25) * 0.25);
    E.record(t, t.type === 'audio' ? from : Math.floor(from / m) * m, pref.get('count', true), pref.get('nudge', 0));
    if (round) toast('Recording round the loop. Each time through is kept as a take.'); if (t.type !== 'audio') toast(t.type === 'drums' ? 'Tap the pads. Press stop when you are done.' : 'Play the keys. Press stop when you are done.');
  } catch (e) {
    E.closeMic();
    toast(micProblem(e), 9000);
  }
  busy = false; drawPlay();
}

async function stopTake() {
  if (busy) return; busy = true;
  const r = await E.endRecord(); busy = false; drawPlay();
  const p = S.p, t = r && p.tracks.find(x => x.id === r.t.id); if (!t) return emit();
  const m = p.meter, len = Math.max(m, Math.ceil((r.beats - 0.3) / m) * m); let c = null;
  if (r.data) {
    if (r.data.length < r.rate * 0.15) { emit(); return toast('That take was too short to keep.'); }
    let pk = 0; for (const v of r.data) pk = Math.max(pk, Math.abs(v));
    const n = t.clips.filter(x => x.audioId).length + 1, span = Math.round(r.span * spb(p) * r.rate), takes = [];
    if (r.cycle && r.data.length > span * 1.02) { for (let i = 0; i * span < r.data.length; i++) { const d = r.data.slice(i * span, (i + 1) * span); if (i && d.length < span * 0.4) break; takes.push({ id: await audio.add([d], r.rate), dur: d.length / r.rate }); } }
    const best = takes.length > 1 && takes[takes.length - 1].dur < takes[0].dur * 0.9 ? takes[takes.length - 2] : takes[takes.length - 1]; // the last one that went all the way round
    c = best ? { ...audioClip(r.from, best.id, best.dur, `Take ${n}`), takes } : audioClip(r.from, await audio.add([r.data], r.rate), r.data.length / r.rate, `Take ${n}`);
    if (takes.length > 1) toast(`Kept ${takes.length} takes. Pick your favourite under Recording.`, 6000);
    if (pk < 0.004) toast('That take is silent. Check which microphone is selected, under Mic.', 7000); else if (pk > 0.985) toast('That take is distorting. Turn the mic down or move back a little.', 6000);
  } else if (r.hits?.length) {
    c = beatClip(p, r.from, len); c.plen = len; for (const [k] of PADS) c.rows[k] = Array(len * 4).fill(0);
    for (const h of r.hits) { const i = Math.round((h.t - r.from) * 4); if (i >= 0 && i < len * 4) c.rows[h.pad][i] = 1; }
  } else if (r.notes?.length) c = noteClip(r.from, len, len, r.notes.map(n => ({ m: n.m, v: n.v, d: n.d, t: n.t - r.from })).filter(n => n.t > -0.3 && n.t < len).map(n => ({ ...n, t: Math.max(0, n.t) })));
  if (!c) { emit(); return toast('Nothing was played, so no clip was added.'); }
  t.clips.push(c); S.tid = t.id; S.cid = c.id; if (r.data) S.tab = 'clip'; commit(); timeline.place(E.pos); $('#tl').scrollLeft = Math.max(0, r.from * S.ppb - 40);
}

/* ---------- dialogs ---------- */

// A little picture of the song: its real clips, in its real colours
function cover(p) {
  const end = Math.max(16, songEnd(p)), n = Math.max(3, Math.min(8, p.tracks.length));
  return `<svg class="cover" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">${p.tracks.slice(0, 8).map((t, i) => t.clips.slice(0, 40).map(c => `<rect x="${((+c.start / end) * 94 + 3).toFixed(1)}" y="${(5 + (i * 50) / n).toFixed(1)}" width="${Math.max(1, (clipBeats(p, c) / end) * 94 - 0.6).toFixed(1)}" height="${(50 / n - 1.6).toFixed(1)}" rx="1" fill="${esc(t.color)}"/>`).join('')).join('')}</svg>`;
}
const STARTS = [['voice', 'Sing or rap', 'mic', '#ff7a5c'], ['guitar', 'Play guitar', 'guitar', '#f5a65b'], ['beat', 'Make a beat', 'drum', '#ffc93c'], ['keys', 'Play keys', 'keys', '#8fa6ff'], ['looper', 'Jam on the looper', 'wall', '#4fd0b3'], ['idea', 'Surprise me', 'dice', '#ff9cc7']];
async function menu() {
  await saveNow(); const all = await store.allSongs();
  open('What are we making?', `${scene()}<div class="starts">${STARTS.map(([k, n, ic, c]) => `<button id="st-${k}" data-act="startNew" data-v="${k}" style="--c:${c}">${icon(ic)}<b>${n}</b></button>`).join('')}</div>
    <div class="acts">${[['newSong', 'plus', 'Empty song'], ['bandlab', 'file', 'Bring songs from BandLab'], ['pickStems', 'file', 'Start from audio files'], ['openBackup', 'file', 'Open a backup'], ['rooms', 'roller', 'Change the room']].map(([a, ic, n]) => `<button class="btn" id="it-${a}" data-act="${a}">${icon(ic)}${n}</button>`).join('')}</div>
    <h2 class="mine">Your songs</h2><ul class="songs">${all.map(p => `<li${p.id === S.p.id ? ' class="cur"' : ''}><button class="opener" id="sg-${esc(p.id)}" data-act="openSong" data-v="${esc(p.id)}">${cover(p)}<b>${esc(p.name)}</b><small>${p.tracks.length} ${p.tracks.length === 1 ? 'track' : 'tracks'}, ${clock(songEnd(p) * spb(p))}, ${new Date(p.updated).toLocaleDateString()}</small></button><button class="ico" id="cp-${esc(p.id)}" data-act="copySong" data-v="${esc(p.id)}" aria-label="Make a copy of ${esc(p.name)}">${icon('copy')}</button><button class="ico" id="dl-${esc(p.id)}" data-act="delSong" data-v="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">${icon('bin')}</button></li>`).join('')}</ul>
    <p class="tip">Songs are kept in this browser, on this device. Clearing site data removes them, so save a backup of anything you care about.</p>`).classList.add('big', 'home');
}
const KINDS = { audio: ['Voice', 'mic', '#ff7a5c', 'Sing, rap or any microphone'], guitar: ['Guitar', 'guitar', '#f5a65b', 'Amps and guitar effects'], bassgtr: ['Bass guitar', 'bass', '#4fd0b3', 'With a bass amp'], drums: ['Drums', 'drum', '#ffc93c', '8 kits, pads and a beat grid'], keys: ['Keys and synths', 'keys', '#8fa6ff', '19 sounds'], bass: ['Synth bass', 'bass', '#c3dc4a', 'Subs, 808s and growls'], sampler: ['Sampler', 'file', '#ff9cc7', 'Play any sound as an instrument'] };
const addMenu = () => open('Add a track', `<div class="starts kinds">${Object.entries(KINDS).map(([k, [n, ic, c, note]]) => `<button id="kd-${k}" data-act="add" data-kind="${k}" style="--c:${c}">${icon(ic)}<b>${n}</b><small>${note}</small></button>`).join('')}<button id="kd-file" data-act="pickAudio" style="--c:#5cc4ff">${icon('file')}<b>Audio or MIDI file</b><small>WAV, MP3, stems or .mid</small></button></div>`).classList.add('big');

async function versions() {
  await saveNow(); const all = await store.versionsOf(S.p.id);
  open('Versions', `<form class="row2 vform" id="verform"><input id="f-ver" maxlength="60" aria-label="Name for this version" placeholder="Before the new chorus"><button class="btn main" id="f-ok">Keep this version</button></form>
    <ul class="secs">${all.map((v, i) => `<li><span class="name"><b>${esc(v.name || 'Saved on its own')}</b><small>${new Date(v.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${v.data.tracks.length} tracks</small></span><button class="btn" id="ov-${i}" data-act="openVersion" data-v="${esc(v.id)}">Go back to this</button><button class="ico" id="dv-${i}" data-act="delVersion" data-v="${esc(v.id)}" aria-label="Delete this version">${icon('x')}</button></li>`).join('')}</ul>
    <p class="tip">The studio also keeps a version by itself every few minutes while you work, and when you open a song. Going back keeps where you are now too.</p>`);
}
function songDialog() {
  const p = S.p;
  open('Tempo and key', `<form class="form" id="songform"><label>Tempo (BPM)<div class="row2"><input type="number" id="f-bpm" min="30" max="300" step="0.1" value="${p.bpm}" inputmode="decimal"><button type="button" class="btn" id="f-tap" data-act="tap">Tap along</button></div></label>
    <div class="row2"><label>Key<select id="f-root">${NOTES.map((n, i) => `<option value="${i}"${i === p.root ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label>Scale<select id="f-scale">${Object.keys(SCALES).map(s => `<option${s === p.scale ? ' selected' : ''}>${s}</option>`).join('')}</select></label></div>
    <label>Beats in a bar<select id="f-meter">${[2, 3, 4, 5, 6, 7].map(n => `<option${n === p.meter ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <p class="tip">Changing the tempo moves beats and notes. Recordings keep their speed.</p><button class="btn main" id="f-ok">Done</button></form>`);
}
const exportDialog = () => open('Save your song', `<div class="items" id="exports">${item('export', 'save', 'MP3', 'Small file, ready to share', 'data-v="mp3"')}${item('export', 'save', 'WAV', window.claude?.use ? 'Full quality, inside a zip' : 'Full quality', 'data-v="wav"')}${item('export', 'save', 'Stems', 'One WAV per track, in a zip', 'data-v="stems"')}${item('export', 'save', 'MIDI', 'Beats and notes, for other music apps', 'data-v="midi"')}${item('versions', 'clock', 'Keep a version', 'A restore point, saved here with the song')}${item('export', 'save', 'Backup', 'The whole project, to reopen here or on another device', 'data-v="backup"')}</div><p class="tip" id="exmsg" role="status"></p>`);
const trackDialog = () => { const t = track(); open('Track', `<form class="form" id="trackform"><label>Name<input id="f-name" value="${esc(t.name)}" maxlength="40"></label><div class="swatches" role="group" aria-label="Colour">${COLORS.map((c, i) => `<button type="button" id="col-${i}" data-act="paintTrack" data-v="${c}" style="background:${c}" aria-label="Colour ${i + 1}" aria-pressed="${t.color === c}"></button>`).join('')}</div><div class="acts"><button type="button" class="btn" id="t-up" data-act="moveTrack" data-v="-1">Move up</button><button type="button" class="btn" id="t-down" data-act="moveTrack" data-v="1">Move down</button><button type="button" class="btn" id="t-dup" data-act="dupTrack">Duplicate</button>${t.clips.length ? '<button type="button" class="btn" id="t-bounce" data-act="bounce">Turn into audio</button>' : ''}<button type="button" class="btn" id="t-del" data-act="delTrack">Delete track</button></div><button class="btn main" id="f-ok">Done</button></form>`); };
const bandlab = () => open('Bring songs over from BandLab', `<ol class="steps3"><li>In BandLab, open each song in your library and download its stems. The mixdown works too, but it gives you one track instead of all of them.</li><li>Choose the zip here, or select all the stem files together.</li><li>Set the song's tempo and key, so the grid and auto-pitch line up.</li></ol><button class="btn main" id="b-pick" data-act="pickStems">Choose stems</button><p class="tip">Do this before January 22, 2027, when BandLab Studio is reported to move behind a paid plan. BandLab effects and MIDI don't come across, only the sound.</p>`);

let taps = [];
function pick(accept, multiple, fn) { const f = $('#file'); f.accept = accept; f.multiple = multiple; f.value = ''; f.onchange = () => { const l = [...f.files]; if (l.length) { dlg.close(); fn(l); } }; f.click(); }
const AUDIO = 'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac,.aif,.aiff,.zip,.mid,.midi';
const bring = asSong => l => importFiles(l, { engine: E, asSong, commit }).catch(e => toast('Import failed: ' + e.message, 7000));

const ACT = {
  ...panel.setup(E), ...tools.setup(E, { pick }), ...jam.acts, addMenu, versions,
  menu, song: songDialog, exportDlg: exportDialog, bandlab, track: trackDialog, close: () => dlg.close(),
  play: playPause, rec: record, start: () => { E.seek(0); $('#tl').scrollLeft = 0; },
  loop() { const L = S.p.loop, c = clip(); L.on = !L.on; if (L.on && c && !(E.position() >= L.a && E.position() < L.b && E.playing)) { L.a = c.start; L.b = Math.max(c.start + 1, Math.round(c.start + clipBeats(S.p, c))); } commit(); E.refresh(); },
  metro() { E.metro = !E.metro; pref.set('metro', E.metro); drawBars(); },
  undo() { if (!E.rec && step(S.undo, S.redo)) after(); }, redo() { if (!E.rec && step(S.redo, S.undo)) after(); },
  zoom: b => timeline.zoom(+b.dataset.v),
  pick(b) { S.tid = b.closest('.row').dataset.t; if (!clip()) S.cid = null; S.panel = true; emit(); },
  mute(b) { const t = S.p.tracks.find(x => x.id === b.closest('[data-t]').dataset.t); t.mute = !t.mute; commit(); },
  solo(b) { const t = S.p.tracks.find(x => x.id === b.closest('[data-t]').dataset.t); t.solo = !t.solo; commit(); },
  add(b) {
    const k = b.dataset.kind, t = { audio: () => newTrack(S.p, 'audio'), drums: () => newTrack(S.p, 'drums'), keys: () => newTrack(S.p, 'synth'), bass: () => newTrack(S.p, 'synth', { name: 'Bass', inst: 'sub' }), sampler: () => newTrack(S.p, 'synth', { name: 'Sampler', inst: 'sample' }), guitar: () => newTrack(S.p, 'audio', { name: 'Guitar', icon: 'guitar' }), bassgtr: () => newTrack(S.p, 'audio', { name: 'Bass guitar', icon: 'bass' }) }[k](); if (dlg.open) dlg.close();
    if (k === 'guitar') Object.assign(t.fx, panel.VOICES['Clean guitar']); if (k === 'bassgtr') Object.assign(t.fx, panel.VOICES['Bass amp']); if (k === 'audio') Object.assign(t.fx, panel.VOICES['Clean vocal']); S.p.tracks.push(t); S.tid = t.id; S.cid = null; S.tab = k === 'sampler' ? 'play' : 'clip'; S.mixer = false; S.panel = true; commit(); document.querySelector(`.row[data-t="${t.id}"]`)?.scrollIntoView({ block: 'nearest' });
  },
  tab(b) { S.tab = b.dataset.v; S.mixer = false; S.panel = true; panel.draw(); timeline.draw(); }, fold() { S.panel = !S.panel; panel.draw(); },
  split() { const c = clip(), r = splitClip(S.p, track(), c, E.position()); if (!r) return toast('Move the playhead over this clip first, then split.'); S.cid = r.id; commit(); E.refresh(); },
  dup() { const c = clip(), t = track(), n = clone(c), m = S.p.meter; n.id = uid(); n.start = c.audioId ? c.start + clipBeats(S.p, c) : c.start + c.len; if (c.audioId && c.offset < 0.001) n.start = Math.ceil(n.start / m - 0.02) * m; t.clips.push(n); S.cid = n.id; commit(); E.refresh(); },
  del() { const t = track(), c = clip(); if (!c) return; t.clips.splice(t.clips.indexOf(c), 1); S.cid = null; commit(); E.refresh(); toast('Clip deleted. Undo brings it back.'); },
  mixer() { const on = S.mixer && S.panel; S.mixer = !on; if (!on) { S.panel = true; S.lyrics = false; } emit(); },
  stripPick(b) { S.tid = b.dataset.v; S.cid = null; emit(); }, stripFx(b) { S.tid = b.dataset.v; S.cid = null; S.tab = 'fx'; S.mixer = false; emit(); },
  paintTrack(b) { track().color = b.dataset.v; commit(); trackDialog(); },
  useTake(b) { if (!switchTake(clip(), +b.dataset.v)) return toast('That take stops before this part.'); commit(); E.refresh(); },
  async bounce() {
    const t = track(), p = S.p; dlg.close(); toast('Turning it into audio', 60000); const r = await render({ ...clone(p), master: { look: 'off', push: 0 } }, { only: t.id, limiter: false }), id = await audio.add(r.ch, r.rate); if (S.p.id !== p.id || !S.p.tracks.some(x => x.id === t.id)) return;
    const n = newTrack(S.p, 'audio', { name: `${t.name.slice(0, 30)} audio`, icon: 'file' }), old = S.p.tracks.find(x => x.id === t.id); n.clips = [audioClip(0, id, r.ch[0].length / r.rate, t.name)]; old.mute = true; S.p.tracks.splice(S.p.tracks.indexOf(old) + 1, 0, n); S.tid = n.id; S.cid = n.clips[0].id; S.tab = 'clip'; commit(); E.refresh(); toast('Done. The original is muted, so you can go back to it.');
  },
  async startNew(b) {
    const k = b.dataset.v; E.stop(); E.pos = 0; await saveNow(); if (k === 'idea') { await setSong(jam.idea()); dlg.close(); $('#tl').scrollLeft = 0; return toast('Here is a full starting point. Change anything, or go again from the menu.', 5000); }
    const p = newProject(), add = (type, over) => { const t = newTrack(p, type, over); p.tracks.push(t); return t; }; let tab = 'clip';
    if (k === 'voice') Object.assign(add('audio').fx, panel.VOICES['Clean vocal']); if (k === 'guitar') Object.assign(add('audio', { name: 'Guitar', icon: 'guitar' }).fx, panel.VOICES['Clean guitar']);
    if (k === 'beat') { p.bpm = 90; add('drums', { kit: 'boombap' }).clips = [beatClip(p, 0, 16, 'boombap')]; } if (k === 'keys') { add('synth'); tab = 'play'; }
    await setSong(p); S.mixer = false; S.tab = tab; S.panel = true; if (k === 'beat') S.cid = p.tracks[0].clips[0].id; emit(); if (k === 'looper') return ACT.looper(); dlg.close();
    toast({ voice: 'Press record when you are ready.', guitar: 'Plug in and press record. The amp is under Effects.', beat: 'Tap the squares to change the beat.', keys: 'Play the keys, or press record first.' }[k]);
  },
  async copySong(b) { await saveNow(); const p = clone(await store.getSong(b.dataset.v)); p.id = uid(); p.name = p.name.slice(0, 74) + ' copy'; p.updated = Date.now(); await store.putSong(p); menu(); },
  async openVersion(b) { const v = (await store.versionsOf(S.p.id)).find(x => x.id === b.dataset.v); if (!v) return; E.stop(); await store.addVersion(S.p, 'Before going back'); const p = repair({ ...v.data, id: S.p.id }); await audio.load(p); p.updated = Date.now(); await setSong(p); dlg.close(); toast('Back to the earlier version.'); },
  async delVersion(b) { await store.delVersion(b.dataset.v); versions(); },
  newclip: () => timeline.newClipAt(track(), E.position()),
  pickAudio: () => pick(AUDIO, true, bring(false)), pickStems: () => pick(AUDIO, true, bring(true)), openBackup: () => pick('.zip', false, bring(true)),
  async newSong() { E.stop(); E.pos = 0; await saveNow(); const p = newProject(); p.tracks.push(newTrack(p, 'audio', { fx: { ...newTrack(p, 'audio').fx, ...panel.VOICES['Clean vocal'] } })); await setSong(p); dlg.close(); toast('New song. Set the tempo, add a beat, or just record.'); },
  async openSong(b) { E.stop(); E.pos = 0; dlg.close(); if (b.dataset.v === S.p.id) return; await saveNow(); await openSong(b.dataset.v); },
  async delSong(b) {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.classList.add('sure'); b.textContent = 'Delete'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.classList.remove('sure'); b.innerHTML = icon('bin'); } }, 4000); return; }
    const id = b.dataset.v; await store.delSong(id); if (id === S.p.id) { E.stop(); const [n] = await store.allSongs(); if (n) await openSong(n.id); else await setSong(newProject()); } await store.sweep(store.audioIds(S.p)); menu();
  },
  tap() { const now = performance.now(); if (taps.length && now - taps[taps.length - 1] > 2000) taps = []; taps.push(now); if (taps.length > 8) taps.shift(); if (taps.length > 1) $('#f-bpm').value = Math.round((60000 * (taps.length - 1)) / (now - taps[0])); $('#f-tap').textContent = taps.length > 1 ? 'Keep tapping' : 'Tap again'; },
  moveTrack(b) { const a = S.p.tracks, i = a.indexOf(track()), j = i + +b.dataset.v; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; commit(); },
  dupTrack() { const t = clone(track()); t.id = uid(); t.name = t.name.slice(0, 34) + ' copy'; t.clips.forEach(c => { c.id = uid(); }); S.p.tracks.splice(S.p.tracks.indexOf(track()) + 1, 0, t); S.tid = t.id; S.cid = null; commit(); E.refresh(); dlg.close(); },
  delTrack() { const a = S.p.tracks, i = a.indexOf(track()); a.splice(i, 1); S.tid = a[Math.min(i, a.length - 1)]?.id || null; S.cid = null; commit(); E.refresh(); dlg.close(); toast('Track deleted. Undo brings it back.'); },
  async export(b) {
    if (busy) return; if (!songEnd(S.p)) return void ($('#exmsg').textContent = 'There is nothing to save yet. Record or add something first.');
    busy = true; E.stop(); drawPlay(); const say = async m => { const e = $('#exmsg'); if (e) e.textContent = m; }; $('#exports').inert = true;
    try { if (await exportSong(b.dataset.v, say)) { dlg.close(); toast('Saved.'); } else say(''); } catch (e) { say('That did not work: ' + e.message); }
    busy = false; if ($('#exports')) $('#exports').inert = false;
  },
};
async function after() { if (!track()) S.tid = S.p.tracks[0]?.id || null; if (!clip()) S.cid = null; await audio.load(S.p); emit(); E.refresh(); }

addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; if (E.rec && !['rec', 'play', 'lyrics', 'sideClose', 'mixer', 'tab', 'hear', 'shiftoct', 'zoom'].includes(b.dataset.act)) return toast('Stop recording first.'); ACT[b.dataset.act]?.(b); });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('submit', e => {
  e.preventDefault(); const p = S.p;
  if (e.target.id === 'songform') { const v = +$('#f-bpm').value; if (!(v >= 30 && v <= 300)) return toast('Tempo has to be between 30 and 300.'); p.bpm = v; p.root = +$('#f-root').value; p.scale = $('#f-scale').value; p.meter = +$('#f-meter').value; }
  if (e.target.id === 'trackform') track().name = $('#f-name').value.trim() || track().name;
  if (e.target.id === 'verform') { store.addVersion(p, $('#f-ver').value.trim() || 'Kept by you').then(versions); return; }
  commit(); E.refresh(); dlg.close();
});
$('#title').addEventListener('change', e => { S.p.name = e.target.value.trim() || 'New song'; commit(); });
$('#title').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
$('#snap').addEventListener('change', e => { S.snap = e.target.value === 'bar' ? 'bar' : +e.target.value; pref.set('snap', S.snap); });

addEventListener('keydown', e => {
  if (dlg.open || e.target.matches?.('input:not([type=range]),select,textarea')) return;
  const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey; let f = null;
  if (cmd && k === 'z') f = e.shiftKey ? 'redo' : 'undo'; else if (cmd && k === 'y') f = 'redo'; else if (cmd && k === 'd' && clip()) f = 'dup'; else if (cmd && k === 'c' && clip() && !String(getSelection())) f = 'copy'; else if (cmd && k === 'v') f = 'paste'; else if (cmd || e.altKey) return;
  else if (k === ' ' && !e.target.closest?.('.clip')) f = 'play'; else if (k === 'r') f = 'rec'; else if (k === 'l') f = 'loop'; else if (k === 'm') f = 'metro'; else if (k === 's' && clip()) f = 'split'; else if ((k === 'delete' || k === 'backspace') && clip()) f = 'del'; else if (k === 'home') f = 'start'; else if (k === 'x') f = 'mixer';
  if (f) { e.preventDefault(); if (E.rec && f !== 'rec' && f !== 'play') return; ACT[f](); }
});
// A focused button would also fire on space, so the bar key only ever means play
addEventListener('keyup', e => { if (e.key === ' ' && e.target.tagName === 'BUTTON' && !dlg.open) e.preventDefault(); });

for (const ev of ['dragover', 'drop']) addEventListener(ev, e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); if (ev === 'drop' && !E.rec) { const l = [...e.dataTransfer.files]; if (l.length) bring(false)(l); } });
addEventListener('pagehide', saveNow); document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
let rw = innerWidth; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; layout(); timeline.draw(); panel.draw(); } });

/* ---------- start ---------- */

async function openSong(id) {
  const raw = await store.getSong(id); if (!raw) return false;
  const p = repair(raw), missing = await audio.load(p); await setSong(p); store.addVersion(p).catch(() => {}); if (missing.length) toast(`${missing.length} recordings are missing on this device. Open a backup to get them back.`, 7000); return true;
}
async function boot(carry) {
  for (const b of document.querySelectorAll('[data-icon]')) b.innerHTML = icon(b.dataset.icon);
  layout(); await store.init(); timeline.setup(E, ACT.placeLoop); let kept = 0; setInterval(() => { if (S.p && S.p.updated !== kept && !E.rec) { kept = S.p.updated; store.addVersion(S.p).catch(() => {}); } }, 300000);
  if (carry?.id && Array.isArray(carry.tracks)) { const p = repair(carry); await audio.load(p); await setSong(p); }
  else if (!(await openSong(pref.get('song', '')).catch(() => false))) { const [p] = await store.allSongs().catch(() => []); if (!p || !(await openSong(p.id))) await setSong(demoSong()); }
  store.sweep(store.audioIds(S.p)).catch(() => {});
  frame(); document.body.classList.add('ready');
  if (!window.claude && 'serviceWorker' in navigator && isSecureContext) { document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="manifest.webmanifest">'); navigator.serviceWorker.register('sw.js').catch(() => {}); }
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ song: S.p }));
if (hot?.ready) hot.ready(d => boot(d?.song)); else boot();
if (new URLSearchParams(location.search).has('test')) window.__sr = { S, E, ACT, audio, store };
