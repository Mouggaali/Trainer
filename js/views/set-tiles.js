// Set tiles: one square per set ("1 · 50 × 8"), tap to edit in a sheet with big −/+ steppers.
// Same look as the workout screen; used by the template editor, workout edit and workout detail.
import { esc, fmtNum, num, setLabel, sheetPromise } from '../ui.js';

const RIR = (v) => (v >= 3 ? '3+' : String(v));
const load = (s) => `${s.kg != null && s.kg !== '' ? fmtNum(s.kg) : '–'} × ${s.reps ?? '–'}`;

/**
 * @param sets      [{kg, reps, warmup, rir, target}]
 * @param opts.action    data-action of a tile (gets data-ex / data-set); omit for read-only tiles
 * @param opts.add       data-action of the "+" tile
 * @param opts.ex        exercise index for data-ex
 * @param opts.target    mark sets that missed their target reps
 */
export function setTiles(sets, { action = null, add = null, ex = 0, target = false } = {}) {
  const tiles = sets.map((s, i) => {
    const miss = target && !s.warmup && s.target?.reps && (s.reps || 0) < s.target.reps;
    const inner = `<span class="st-num">${setLabel(sets, i)}</span><span class="st-load">${load(s)}</span>${s.rir != null ? `<span class="st-rir">RIR ${RIR(s.rir)}</span>` : ''}`;
    const cls = `set-tile ${s.warmup ? 'warm' : ''} ${miss ? 'miss' : ''}`;
    return action
      ? `<button class="${cls}" data-action="${action}" data-ex="${ex}" data-set="${i}" aria-label="Set ${setLabel(sets, i)}: ${load(s)} bewerken">${inner}</button>`
      : `<div class="${cls}">${inner}</div>`;
  }).join('');
  return `<div class="set-tiles">${tiles}${add ? `<button class="set-tile set-tile-add" data-action="${add}" data-ex="${ex}" aria-label="Set toevoegen">+</button>` : ''}</div>`;
}

/**
 * Edit one set in a sheet. Resolves with {kg, reps, rir, warmup}, 'delete', or null (cancelled).
 * @param opts.step   kg step for the −/+ buttons
 * @param opts.rir    also edit RIR (reps in reserve)
 */
export async function editSet(title, set, { step = 2.5, rir = false } = {}) {
  const v = { kg: set.kg ?? null, reps: set.reps ?? null, rir: set.rir ?? null, warmup: !!set.warmup };
  const row = (field, label, inputmode) => `<div class="step-row">
      <span class="step-label">${label}</span>
      <button type="button" class="step-btn" data-step="${field}" data-d="-1" aria-label="Minder ${label}">−</button>
      <input class="set-input step-input" id="es-${field}" inputmode="${inputmode}" value="${field === 'kg' ? fmtNum(v.kg) : v[field] ?? ''}" placeholder="–" aria-label="${label}">
      <button type="button" class="step-btn" data-step="${field}" data-d="1" aria-label="Meer ${label}">+</button>
    </div>`;
  const { el, result } = sheetPromise(`
    <h3 class="sheet-title">${esc(title)}</h3>
    <form class="form edit-set">
      ${row('kg', 'kg', 'decimal')}
      ${row('reps', 'reps', 'numeric')}
      ${rir ? row('rir', 'RIR', 'numeric') : ''}
      <label class="check-row"><input type="checkbox" id="es-warm" ${v.warmup ? 'checked' : ''}> Warming-up set (telt niet mee voor advies en EXP.)</label>
      <div class="sheet-actions">
        <button class="btn btn-primary btn-block" data-action="sheet-resolve" data-value="save">Opslaan</button>
        <button class="btn btn-danger-soft btn-block" data-action="sheet-resolve" data-value="delete" type="button">Set verwijderen</button>
        <button class="btn btn-secondary btn-block" data-action="sheet-dismiss" type="button">Annuleren</button>
      </div>
    </form>`);
  const input = (f) => el.querySelector(`#es-${f}`);
  for (const f of ['kg', 'reps', 'rir']) input(f)?.addEventListener('input', () => { v[f] = num(input(f).value); });
  el.querySelector('#es-warm').addEventListener('change', (e) => { v.warmup = e.target.checked; });
  el.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const f = b.dataset.step;
    const d = Number(b.dataset.d);
    if (f === 'kg') v.kg = Math.max(0, Math.round(((v.kg ?? 0) + d * step) * 100) / 100);
    else if (f === 'rir') v.rir = Math.max(0, Math.min(3, (v.rir ?? (d > 0 ? -1 : 1)) + d));
    else v.reps = Math.max(0, (v.reps ?? 0) + d);
    input(f).value = f === 'kg' ? fmtNum(v.kg) : v[f] ?? '';
  }));
  const r = await result;
  if (r === 'delete') return 'delete';
  if (r !== 'save') return null;
  return {
    kg: v.kg,
    reps: v.reps == null ? null : Math.round(v.reps),
    rir: v.rir == null ? null : Math.max(0, Math.min(3, Math.round(v.rir))),
    warmup: v.warmup,
  };
}
