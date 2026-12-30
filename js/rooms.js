// The studio's look. Each theme is a room: the same drawing and the same screens, painted differently.
import { pref } from './store.js';

const KEYS = ['bg', 'lane', 'lane2', 'top', 'line', 'line2', 'mute', 'ink', 'main', 'main2', 'on', 'cur', 'glow', 'wall', 'wall2', 'wood', 'sky', 'lamp'];
export const ROOMS = {
  midnight: ['Midnight', 'dark', '#1a1d3a #11132b #242850 #0d0f24 #2b3059 #434a80 #adb3dc #f5f5fc #475ff7 #3a50e6 #ffffff #b3beff #ffffff24 #2b3372 #20275c #6b4a78 #0b0d22 #ffd9a0'],
  velvet: ['Velvet', 'dark', '#2f1326 #1f0b19 #431c37 #17070f #4f2643 #7a4469 #dfb6cf #fff3fa #ff9cc7 #ffb5d5 #2f1326 #ffb5d5 #ffffff24 #6d2148 #551636 #8d4f3a #1c0a2c #ffd0a8'],
  basement: ['Basement', 'dark', '#2a211c #1a1411 #3a2e27 #120d0b #44372f #6d5a4e #cdbbae #fdf5ee #f2a07a #ffb796 #2a1710 #ffb796 #ffffff22 #7a4434 #5f3327 #a8713f #16202e #ffe2ab'],
  greenhouse: ['Greenhouse', 'dark', '#15302a #0c1f1a #20443b #081612 #29524a #477c70 #aad2c6 #f0fbf7 #8fe3b4 #abefc8 #0c1f1a #abefc8 #ffffff22 #2f6a58 #235244 #b98a52 #123047 #fff0b8'],
  daylight: ['Daylight', 'light', '#ffffff #ffffff #eef0f7 #2742d6 #dfe2ec #b3b9cc #575c70 #14151c #2742d6 #1b30a8 #ffffff #2742d6 #14151c1f #a9c4ff #8dadf5 #d79a62 #dff1ff #fff3c4'],
  garage: ['Garage', 'light', '#f6f5f1 #fcfbf8 #e6e4dd #2a2a28 #d9d6cd #aeaa9f #5c5a53 #1c1c1a #1c1c1a #3a3a37 #ffffff #1c1c1a #1c1c1a1f #c9c5ba #b5b0a3 #8a6a4a #9ec7d8 #ffe9a8'],
};
const vars = id => { const v = ROOMS[id][2].split(' '); return KEYS.map((k, i) => `--${k}:${v[i]}`).join(';'); };
export const room = () => (ROOMS[pref.get('room', '')] ? pref.get('room', '') : 'midnight');
export function paint(id = room()) {
  const root = document.documentElement; pref.set('room', id); root.dataset.tone = ROOMS[id][1]; root.style.cssText = vars(id) + `;color-scheme:${ROOMS[id][1]}`;
  document.querySelector('meta[name=theme-color]').content = ROOMS[id][2].split(' ')[3];
}

const CLIPS = ['#ff7a5c', '#ffc93c', '#4fd0b3', '#8fa6ff'];
// The spare room itself: window, desk with a song on the screen, microphone, guitar and lamp
export const scene = (id, wide = true) => `<svg class="scene" viewBox="${wide ? '0 0 960 300' : '330 0 440 300'}" preserveAspectRatio="xMidYMax slice" aria-hidden="true"${id ? ` style="${vars(id)}"` : ''}>
<path style="fill:var(--wall)" d="M0 0h960v300H0z"/><path style="fill:var(--wall2)" d="M0 236h960v64H0z"/><path style="fill:#0003" d="M0 232h960v6H0z"/>
<path style="fill:var(--lamp);opacity:.16" d="M700 74 540 236h330z"/>
<g><path style="fill:var(--wood)" d="M78 30h190v142H78z"/><path style="fill:var(--sky)" d="M88 40h170v122H88z"/><circle cx="218" cy="74" r="19" style="fill:var(--lamp)"/><path style="fill:#0000002e" d="M88 162v-34l26-16 22 12v-28h30v36l28-22 34 26 30-14v40z"/><path style="fill:var(--lamp);opacity:.85" d="M146 104h7v8h-7zM120 126h6v7h-6zM222 132h6v7h-6z"/><path style="fill:var(--wood)" d="M169 40h8v122h-8zM88 97h170v7H88zM68 168h210v12H68z"/></g>
<g><path d="M350 38h96v118h-96z" fill="#fff"/><path d="M358 46h80v66h-80z" fill="#ff7a5c"/><circle cx="398" cy="79" r="22" fill="#ffc93c"/><path d="M358 112V92l24 20zM438 112V86l-30 26z" fill="#14151c"/><path d="M358 122h56v7h-56zM358 136h36v6h-36z" fill="#14151c"/></g>
<g><path d="M330 214h20v72h-20zM770 214h20v72h-20z" style="fill:var(--wood)"/><path d="M330 226h20v60h-20zM770 226h20v60h-20z" fill="#0002"/><path style="fill:var(--wood)" d="M310 200h500v18H310z"/><path fill="#0003" d="M310 212h500v8H310z"/></g>
<g><path fill="#14151c" d="M486 96h168v96H486zM558 192h24v8h-24zM536 197h68v5h-68z"/><path fill="#23273f" d="M493 103h154v82H493z"/>${CLIPS.map((c, i) => `<path fill="${c}" d="M${501 + [0, 0, 34, 16][i]} ${110 + i * 18}h${[52, 138, 74, 104][i]}v13h-${[52, 138, 74, 104][i]}z"/>`).join('')}<path fill="${CLIPS[0]}" d="M582 110h57v13h-57z"/><path fill="#fff" d="M560 106h2.500v76H560z"/></g>
<g><path fill="#f5f5fc" d="M372 184h92v16h-92z"/><path fill="#14151c" d="M372 184h92v4h-92z"/>${Array.from({ length: 9 }, (_, i) => `<path fill="#14151c" d="M${380 + i * 9.500} 188h4v7h-4z"/>`).join('')}</g>
<g><path fill="#14151c" d="M696 190h38v10h-38zM711 92h7v100h-7z"/><path style="fill:var(--lamp)" d="M684 60h62l16 40h-94z"/><path fill="#0000001f" d="M728 60h18l16 40h-22z"/></g>
<g><path fill="#14151c" d="M843 282h70v7h-70zM875 108h6v176h-6zM877 106l-40-26 3-5 42 27z"/><path fill="#cfd3e6" d="M806 60a18 18 0 0 1 34-4l5 18-30 9z"/><path fill="#8d93b3" d="M815 83l30-9 6 22c-7 9-20 13-30 7z"/></g>
<g transform="rotate(9 250 250)"><path fill="#7a3f22" d="M246 90h11v110h-11z"/><path fill="#14151c" d="M243 74h17v22h-17z"/><path fill="#ffc93c" d="M252 176c18 0 27 11 25 24-1 8-4 11-1 19 6 11 13 18 13 33 0 24-17 34-37 34s-37-10-37-34c0-15 7-22 13-33 3-8 0-11-1-19-2-13 7-24 25-24z"/><path fill="#0000001f" d="M252 176c18 0 27 11 25 24-1 8-4 11-1 19 6 11 13 18 13 33 0 24-17 34-37 34 20-8 24-24 20-42-3-14-8-22-6-36 1-14-4-26-14-32z"/><circle cx="252" cy="218" r="13" fill="#14151c"/><path fill="#14151c" d="M236 252h32v7h-32z"/><path stroke="#fff" stroke-width="1" d="M249 92v160M254 92v160"/></g>
</svg>`;
