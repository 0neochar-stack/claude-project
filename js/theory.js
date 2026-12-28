// Notes, scales and snapping a pitch to a key.
export const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
export const noteName = m => NOTES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const inScale = (m, root, scale) => (SCALES[scale] || SCALES.chromatic).includes((((m - root) % 12) + 12) % 12);
export const midiToHz = m => 440 * 2 ** ((m - 69) / 12);
export const hzToMidi = f => 69 + 12 * Math.log2(f / 440);

// Nearest scale note to a fractional MIDI pitch. `prev` is kept until another
// note is clearly closer, so vibrato does not make the target flicker.
export function snapNote(m, root, scale, prev = null) {
  let best = null, dist = Infinity;
  for (let n = Math.floor(m) - 3; n <= Math.ceil(m) + 3; n++) {
    if (inScale(n, root, scale) && Math.abs(n - m) < dist) { dist = Math.abs(n - m); best = n; }
  }
  if (prev !== null && Math.abs(prev - m) < dist + 0.3) return prev;
  return best;
}
