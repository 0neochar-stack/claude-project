// Round dials. Under each one is an ordinary range input, so keyboards and screen readers work as usual.
import { esc } from './state.js';

export const knob = (id, label, val, min, max, step, fmt, { zero = min < 0 ? 0 : min, attrs = '', cls = '' } = {}) => {
  const n = v => (v - min) / (max - min);
  return `<label class="knob ${cls}" data-z="${zero}" style="${sweep(n(val), n(zero))}"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" ${attrs}><i class="dial"></i><output id="${id}-o">${esc(fmt(val))}</output></label>`;
};
const sweep = (v, z) => `--v:${v.toFixed(3)};--from:${(Math.min(v, z) * 270).toFixed(1)}deg;--to:${(Math.max(v, z) * 270).toFixed(1)}deg`;

const show = i => { const k = i.closest('.knob'); if (!k) return; const lo = +i.min, w = i.max - lo; k.style.cssText = sweep((i.value - lo) / w, (k.dataset.z - lo) / w); };
document.addEventListener('input', e => show(e.target), true);
const put = (i, v, kind) => { const was = i.value; if (v !== null) i.value = v; if (kind === 'change' || i.value !== was) i.dispatchEvent(new Event(kind, { bubbles: true })); };

document.addEventListener('pointerdown', e => {
  const d = e.target.closest?.('.dial'); if (!d || e.button) return; e.preventDefault();
  const i = d.parentElement.querySelector('input'), id = e.pointerId, from = +i.value, span = i.max - i.min, x0 = e.clientX, y0 = e.clientY; i.focus({ preventScroll: true }); let moved = false; d.parentElement.classList.add('turning');
  const mv = q => { if (q.pointerId !== id) return; const go = y0 - q.clientY + (q.clientX - x0); if (Math.abs(go) > 2) moved = true; if (moved) put(i, from + (go / (q.shiftKey ? 900 : 170)) * span, 'input'); };
  const up = q => { if (q.pointerId !== id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); d.parentElement.classList.remove('turning'); if (moved) put(i, null, 'change'); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});
document.addEventListener('click', e => { if (e.target.closest?.('.dial')) e.preventDefault(); }, true);
document.addEventListener('dblclick', e => { const k = e.target.closest?.('.knob'); if (!k) return; const i = k.querySelector('input'); put(i, k.dataset.z, 'input'); put(i, null, 'change'); });
