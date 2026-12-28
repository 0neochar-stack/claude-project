// Slow jobs, kept off the main thread so the studio never freezes.
import { autoPitch } from './dsp.js';
import { encodeMp3 } from './mp3.js';

onmessage = ({ data: { id, job, args } }) => {
  try {
    if (job === 'tune') { const out = autoPitch(args.channels, args.rate, args.opts); postMessage({ id, out }, out.map(c => c.buffer)); }
    if (job === 'mp3') { const out = encodeMp3(args.channels, args.rate, args.kbps); postMessage({ id, out }, [out.buffer]); }
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
