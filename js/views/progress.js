// Progressie per oefening (Dagboek → Progressie): Max kg / Volume / e1RM per session as a line chart.
import { getExercise, exerciseSessions } from '../store.js';
import { esc, on, go, icon, fmtNum } from '../ui.js';
import { lineChart } from '../charts.js';
import { workingSets } from '../progression.js';
import { bestE1rm, trainedExercises, setVolume } from '../stats.js';
import { trendAlerts } from '../trends.js';

let selEx = null;
let metric = 'max';

const METRICS = {
  max: { label: 'Max kg', fn: (sets) => Math.max(0, ...workingSets(sets).map((s) => s.kg || 0)) },
  volume: { label: 'Volume', fn: (sets) => setVolume(sets) },
  e1rm: { label: 'e1RM', fn: (sets) => bestE1rm(sets) },
};

export function progressCard() {
  const trained = trainedExercises();
  if (!selEx || !trained.some((t) => t.id === selEx)) selEx = trained[0]?.id || null;

  let body = '<p class="empty">Rond een training af om je progressie te zien.</p>';
  if (selEx) {
    const sessions = exerciseSessions(selEx);
    const points = sessions.map((x) => ({ x: x.date, y: Math.round(METRICS[metric].fn(x.sets) * 10) / 10 })).filter((p) => p.y > 0);
    const first = points.at(-1)?.y, last = points[0]?.y;
    const diff = first != null && last != null ? last - first : 0;
    body = `
      <select class="select" data-input="prof-ex">${trained.map((t) => `<option value="${esc(t.id)}" ${t.id === selEx ? 'selected' : ''}>${esc(getExercise(t.id).name)} (${t.count}×)</option>`).join('')}</select>
      <div class="segmented">${Object.entries(METRICS).map(([k, m]) => `<button class="${k === metric ? 'on' : ''}" data-action="prof-metric" data-m="${k}">${m.label}</button>`).join('')}</div>
      ${points.length > 1 ? `<div class="delta ${diff > 0 ? 'text-green' : diff < 0 ? 'text-red' : 'muted'}">${diff > 0 ? '+' : ''}${fmtNum(diff, 1)} kg sinds je eerste sessie (${points.length} sessies)</div>` : ''}
      ${lineChart({ series: [{ name: getExercise(selEx).name, points }], unit: 'kg' })}
      <button class="link-btn" data-action="go" data-href="#/exercise/${esc(selEx)}">Details van deze oefening ${icon('chevronRight')}</button>`;
  }
  return `
    ${alertsCard(trendAlerts())}
    <section class="card">
      <div class="card-head"><h2>Progressie per oefening</h2></div>
      ${body}
    </section>`;
}

/** Trainer alerts (going backwards / stalled). Tap one to see its chart. */
export function alertsCard(alerts, title = 'Let op') {
  if (!alerts.length) return '';
  return `<section class="card alert-card">
    <div class="card-head"><h2>${icon('trendDown')} ${esc(title)}</h2></div>
    ${alerts.map((a) => `<button class="alert-row is-${a.kind}" data-action="prog-pick" data-id="${esc(a.id)}">
      <span class="alert-tag">${a.kind === 'down' ? 'Achteruit' : 'Stilstand'}</span>
      <span class="alert-text">${esc(a.text)} <span class="muted">${esc(a.advice)}</span></span>${icon('chevronRight', 'muted')}</button>`).join('')}
  </section>`;
}

on({
  'prof-ex': (el) => { selEx = el.value; go(location.hash); },
  'prog-pick': (el) => { selEx = el.dataset.id; metric = 'e1rm'; go('#/progress'); },
  'prof-metric': (el) => { metric = el.dataset.m; go(location.hash); },
});
