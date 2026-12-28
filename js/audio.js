// Decoded audio by id: kept in memory while a song is open, saved as 16-bit in the browser.
import { collapseMono, fromInt16, peaksOf, toInt16 } from './dsp.js';
import * as store from './store.js';
import { uid } from './model.js';

const bufs = new Map(), peaks = new Map();
export const buffer = id => bufs.get(id);
export const peaksFor = id => peaks.get(id);

function keep(id, channels, rate) {
  const b = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: rate });
  channels.forEach((c, i) => b.copyToChannel(c, i));
  bufs.set(id, b); peaks.set(id, peaksOf(channels, rate));
  return b;
}

export async function add(channels, rate, id = uid()) {
  channels = collapseMono(channels);
  keep(id, channels, rate);
  await store.putAudio({ id, rate, ch: channels.map(toInt16) });
  return id;
}

export const channelsOf = b => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));

export async function load(p) {
  const want = store.audioIds(p), missing = [];
  for (const id of bufs.keys()) if (!want.has(id)) { bufs.delete(id); peaks.delete(id); }
  for (const id of want) {
    if (bufs.has(id)) continue;
    const a = await store.getAudio(id);
    if (a) keep(id, a.ch.map(fromInt16), a.rate); else missing.push(id);
  }
  return missing;
}

let worker, seq = 0; const waiting = new Map();
export async function job(name, args) {
  try {
    worker ||= Object.assign(new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), {
      onmessage: ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); data.error ? w.rej(new Error(data.error)) : w.res(data.out); },
      onerror: () => { for (const w of waiting.values()) w.rej(new Error('worker')); waiting.clear(); worker = null; },
    });
    return await new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); worker.postMessage({ id, job: name, args }); });
  } catch (e) {
    // No worker here: do it on this thread. Slower, same result.
    await new Promise(r => setTimeout(r, 30));
    if (name === 'tune') return (await import('./dsp.js')).autoPitch(args.channels, args.rate, args.opts);
    return (await import('./mp3.js')).encodeMp3(args.channels, args.rate, args.kbps);
  }
}
