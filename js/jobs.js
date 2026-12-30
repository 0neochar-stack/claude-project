// Every slow job by name. The worker runs these, or the page does if there is no worker.
import { autoPitch } from './dsp.js';
import * as lab from './lab.js';
import { encodeMp3 } from './mp3.js';

export const JOBS = {
  tune: a => autoPitch(a.channels, a.rate, a.opts),
  harmony: a => lab.harmony(a.channels, a.rate, a.opts),
  stretch: a => lab.stretch(a.channels, a.rate, a.opts.factor),
  shift: a => lab.pitchShift(a.channels, a.rate, a.opts.semis),
  denoise: a => lab.denoise(a.channels, a.rate),
  level: a => lab.level(a.channels, a.rate),
  split: a => lab.splitMix(a.channels, a.rate),
  reverse: a => lab.reverse(a.channels),
  hum: a => lab.humNotes(a.channels, a.rate, a.opts),
  listen: a => ({ bpm: lab.findTempo(a.channels, a.rate), key: lab.findKey(a.channels, a.rate) }),
  loudness: a => lab.loudness(a.channels, a.rate),
  root: a => lab.rootOf(a.channels, a.rate),
  mp3: a => encodeMp3(a.channels, a.rate, a.kbps),
};
