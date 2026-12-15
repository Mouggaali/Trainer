// Plate calculator: which plates go on each side of the bar for a target weight.
// The bar weight is remembered per exercise (settings.barKg[exerciseId]); default 20 kg (Olympic bar).
import { getState, update, getExercise } from '../store.js';
import { esc, fmtNum, sheetPromise } from '../ui.js';

export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
export const BARS = [20, 15, 10, 0];
export const DEFAULT_BAR = 20;

/** Exercises loaded with plates on a bar. */
export const usesPlates = (ex) => ex?.equipment === 'barbell' || ex?.equipment === 'smith';

export const barFor = (exerciseId) => getState().settings.barKg?.[exerciseId] ?? DEFAULT_BAR;

/**
 * Plates per side for `kg` on a `bar`. Greedy from the heaviest plate (exact for this plate set).
 * Returns { perSide: [kg...], loaded, rest }: `loaded` = total weight actually on the bar,
 * `rest` = what could not be made (kg below the bar, or not a multiple of 2 × 1.25).
 */
export function platesFor(kg, bar = DEFAULT_BAR) {
  const target = Math.max(0, Number(kg) || 0);
  if (target <= bar) return { perSide: [], loaded: bar, rest: Math.round((target - bar) * 100) / 100 };
  let side = Math.round(((target - bar) / 2) * 1000) / 1000;
  const perSide = [];
  for (const p of PLATES) {
    while (side + 1e-9 >= p) { perSide.push(p); side = Math.round((side - p) * 1000) / 1000; }
  }
  const loaded = bar + 2 * perSide.reduce((a, p) => a + p, 0);
  return { perSide, loaded, rest: Math.round((target - loaded) * 100) / 100 };
}

const sideTxt = (perSide) => perSide.map((p) => fmtNum(p)).join(' + ');

function barGraphic(perSide) {
  // One side of the bar, plates from the inside out. Height and colour per plate size.
  return `<div class="plate-bar" aria-hidden="true">
    <span class="pb-bar"></span><span class="pb-collar"></span>
    ${perSide.map((p) => `<span class="pb-plate pb-${String(p).replace('.', '-')}">${fmtNum(p)}</span>`).join('')}
    <span class="pb-end"></span>
  </div>`;
}

function body(kg, bar) {
  const r = platesFor(kg, bar);
  let main;
  if (!kg) main = '<p class="empty">Vul eerst een gewicht in.</p>';
  else if (!r.perSide.length) {
    main = `<p class="plate-sum">${r.rest < 0 ? `Lichter dan de stang (${fmtNum(bar)} kg).` : 'Alleen de stang, geen schijven.'}</p>`;
  } else {
    main = `${barGraphic(r.perSide)}
      <p class="plate-sum">Per kant: <b>${sideTxt(r.perSide)}</b></p>
      ${r.rest ? `<p class="muted small">Precies ${fmtNum(kg)} kg kan niet met deze schijven: dit is ${fmtNum(r.loaded)} kg (${fmtNum(Math.abs(r.rest))} kg ${r.rest > 0 ? 'minder' : 'meer'}).</p>` : ''}`;
  }
  return `${main}
    <div class="step-label plate-bar-label">Stang</div>
    <div class="segmented">${BARS.map((b) => `<button type="button" class="${b === bar ? 'on' : ''}" data-bar="${b}">${b ? `${b} kg` : 'Geen'}</button>`).join('')}</div>
    <p class="muted small">De stang wordt per oefening onthouden (bv. 10 kg voor een EZ-stang).</p>`;
}

/** Open the plate sheet for one exercise and weight. */
export function openPlates(exerciseId, kg) {
  let bar = barFor(exerciseId);
  const { el } = sheetPromise(`
    <h3 class="sheet-title">Schijven · ${fmtNum(kg) || '–'} kg</h3>
    <p class="muted small">${esc(getExercise(exerciseId).name)}</p>
    <div class="plate-body">${body(kg, bar)}</div>
    <div class="sheet-actions"><button class="btn btn-secondary btn-block" data-action="sheet-dismiss">Sluiten</button></div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bar]');
    if (!b) return;
    bar = Number(b.dataset.bar);
    update((s) => { s.settings.barKg = { ...(s.settings.barKg || {}), [exerciseId]: bar }; }, { silent: true });
    el.querySelector('.plate-body').innerHTML = body(kg, bar);
  });
}
