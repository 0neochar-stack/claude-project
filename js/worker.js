// Slow jobs, kept off the main thread so the studio never freezes.
import { JOBS } from './jobs.js';

onmessage = ({ data: { id, job, args } }) => {
  try {
    const out = JOBS[job](args), move = Array.isArray(out) && out[0]?.buffer ? out.map(c => c.buffer) : out?.buffer ? [out.buffer] : [];
    postMessage({ id, out }, move);
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
