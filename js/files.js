// Getting music in and out: audio files, stem zips, mixdowns, stems, backups.
import { S, toast, setSong } from './state.js';
import * as store from './store.js';
import * as audio from './audio.js';
import { audioClip, clone, collect, newProject, newTrack, repair, songEnd, uid } from './model.js';
import { midiTracks, readMidi, writeMidi } from './midi.js';
import { encodeWav, fromInt16 } from './dsp.js';
import { readZip, writeZip } from './zip.js';
import { render } from './engine.js';

const AUDIO = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|webm|mp4|aif|aiff)$/i;
const safe = s => s.replace(/[^\p{L}\p{N} _().-]+/gu, '').trim().slice(0, 60) || 'Song';
const base = s => s.split('/').pop().replace(/\.[^.]+$/, '');

export async function save(filename, blob) {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads');
    if (!d) { toast('Saving files is not available in this view. Open the page in a desktop browser.', 7000); return false; }
    try { await d.save({ filename, data: blob }); return true; } catch (e) {
      toast({ declined: 'Not saved.', rate_limited: 'Another save is still open. Finish that one, then try again.', host_unavailable: "This app can't save files. Open the page in a browser instead." }[e?.code] || 'The file could not be saved here. Try a desktop browser.', 6000); return false;
    }
  }
  const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true;
}

/* ---------- in ---------- */

export const decode = (buf, ctx) => new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); p?.then?.(res, rej); }); // older Safari only takes callbacks

// Returns the names that could not be read
async function addTracks(p, files, ctx, say) {
  const bad = [];
  for (const [i, f] of files.entries()) {
    say(`Reading ${i + 1} of ${files.length}: ${base(f.name)}`);
    try {
      if (/\.midi?$/i.test(f.name)) { const m = readMidi(new Uint8Array(await f.bytes())), fresh = !p.tracks.some(t => t.clips.length); if (fresh && m.bpm) p.bpm = Math.min(300, Math.max(30, Math.round(m.bpm * 10) / 10)); midiTracks(p, m); continue; }
      const b = await decode(await f.bytes(), ctx), id = await audio.add(audio.channelsOf(b), b.sampleRate), t = newTrack(p, 'audio', { name: base(f.name).slice(0, 40) });
      t.clips.push(audioClip(0, id, b.duration, '')); p.tracks.push(t);
    } catch { bad.push(f.name); }
  }
  return bad;
}
const tellBad = bad => bad.length && toast(`Couldn't read ${bad.length === 1 ? `"${base(bad[0])}"` : bad.length + ' files'}. Try WAV or MP3.`, 7000);

export async function importFiles(list, { engine, asSong = false, commit }) {
  const say = m => toast(m, 60000), ctx = engine.ensure(), loose = [];
  for (const f of list) {
    if (!/\.zip$/i.test(f.name)) { loose.push({ name: f.name, bytes: () => f.arrayBuffer() }); continue; }
    say('Opening the zip');
    let inside; try { inside = await readZip(await f.arrayBuffer()); } catch (e) { toast(e.message, 7000); continue; }
    const pj = inside.find(x => x.name === 'project.json');
    engine.stop();
    if (pj) { await restore(JSON.parse(new TextDecoder().decode(pj.data)), inside); toast('Backup opened.'); continue; }
    const songs = inside.filter(x => AUDIO.test(x.name)).map(x => ({ name: x.name, bytes: async () => x.data.buffer }));
    if (!songs.length) { toast('No audio files were found in that zip.', 6000); continue; }
    await newFrom(base(f.name), songs, ctx, say);
  }
  if (!loose.length) return;
  if (asSong) { engine.stop(); return newFrom(loose.length === 1 ? base(loose[0].name) : 'Imported song', loose, ctx, say); }
  const n = S.p.tracks.length, bad = await addTracks(S.p, loose, ctx, say);
  if (S.p.tracks.length > n) { S.tid = S.p.tracks[n].id; S.cid = S.p.tracks[n].clips[0].id; S.tab = 'clip'; toast(S.p.tracks.length - n === 1 ? 'Track added.' : `${S.p.tracks.length - n} tracks added.`); commit(); engine.refresh(); }
  tellBad(bad);
}

async function newFrom(name, files, ctx, say) {
  const p = newProject(name.slice(0, 60)), bad = await addTracks(p, files, ctx, say);
  if (!p.tracks.length) return tellBad(bad);
  p.scale = 'minor'; await setSong(p); toast(`${p.tracks.length} tracks ready. Tap the tempo to set BPM and key.`, 6000); tellBad(bad);
}

async function restore(raw, inside) {
  const p = repair(raw);
  for (const id of store.audioIds(p)) {
    if (audio.buffer(id) || (await store.getAudio(id))) continue;
    const f = inside.find(x => x.name === `audio/${id}.wav`); if (!f) continue;
    const v = new DataView(f.data.buffer, f.data.byteOffset), n = v.getUint16(22, true), rate = v.getUint32(24, true), pcm = new Int16Array(f.data.slice(44).buffer);
    await audio.add(Array.from({ length: n }, (_, c) => fromInt16(Int16Array.from({ length: pcm.length / n }, (_, i) => pcm[i * n + c]))), rate, id);
  }
  if (await store.getSong(p.id)) { p.id = uid(); p.name += ' (backup)'; }
  await audio.load(p); await setSong(p);
}

/* ---------- out ---------- */

export async function exportSong(kind, say) {
  const p = clone(S.p), name = safe(p.name);
  if (kind === 'backup') {
    say('Packing your recordings'); const files = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(p)) }];
    for (const id of store.audioIds(p)) { const b = audio.buffer(id); if (b) files.push({ name: `audio/${id}.wav`, data: encodeWav(audio.channelsOf(b), b.sampleRate) }); }
    return save(`${name} backup.zip`, writeZip(files));
  }
  if (kind === 'midi') {
    const ev = collect(p, 0, songEnd(p), true).filter(e => e.kind !== 'audio'); if (!ev.length) throw new Error('this song has no beats or notes to put in a MIDI file');
    const data = writeMidi(p, ev); return window.claude?.use ? save(`${name} MIDI.zip`, writeZip([{ name: `${name}.mid`, data }])) : save(`${name}.mid`, new Blob([data], { type: 'audio/midi' }));
  }
  if (kind === 'stems') {
    const files = [], live = p.tracks.filter(t => t.clips.length);
    for (const [i, t] of live.entries()) {
      say(`Track ${i + 1} of ${live.length}: ${t.name}`);
      const r = await render({ ...p, tracks: p.tracks }, { only: t.id, limiter: false });
      if (r.peak > 0.99) for (const c of r.ch) for (let k = 0; k < c.length; k++) c[k] *= 0.99 / r.peak;
      files.push({ name: `${String(i + 1).padStart(2, '0')} ${safe(t.name)}.wav`, data: encodeWav(r.ch, r.rate) });
    }
    say('Zipping'); return save(`${name} stems.zip`, writeZip(files));
  }
  say('Mixing down'); const r = await render(p);
  if (kind === 'mp3') { say('Making the MP3'); return save(`${name}.mp3`, new Blob([await audio.job('mp3', { channels: r.ch, rate: r.rate, kbps: 256 })], { type: 'audio/mpeg' })); }
  const wav = encodeWav(r.ch, r.rate);
  return window.claude?.use ? save(`${name} WAV.zip`, writeZip([{ name: `${name}.wav`, data: wav }])) : save(`${name}.wav`, new Blob([wav], { type: 'audio/wav' }));
}
