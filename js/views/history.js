import { getState, update, uid, getExercise, finishedWorkouts } from '../store.js';
import { esc, on, go, icon, fmtNum, fmtDate, fmtTime, fmtDuration, fmtVolume, confirmDialog, toast, setLabel, rerender } from '../ui.js';
import { e1rm } from '../progression.js';
import { workoutVolume, workoutSetCount, bestSet } from '../stats.js';
import { workoutGains } from '../game/xp.js';
import { monsterName } from '../game/monsters.js';
import { progressCard } from './progress.js';
import { setTiles } from './set-tiles.js';

const setTxt = (s) => (s.kg ? `${fmtNum(s.kg)} kg × ${s.reps ?? 0}` : `${s.reps ?? 0} reps`);

// ---------- Dagboek: month calendar coloured by volume + a short story per training ----------
let monthOff = 0; // 0 = this month, 1 = last month, …
let selDay = null; // YYYY-MM-DD chosen in the calendar (null = latest training day of the month)

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const WEEKDAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];

/** A few FireRed-style lines about one training: EXP per monster, level-ups, records. */
function story(w) {
  const nicks = getState().profile.monsterNames || {};
  const g = workoutGains(w.id);
  const lines = [];
  const top = (g?.monsters || []).slice().sort((a, b) => b.gained - a.gained).slice(0, 2);
  for (const m of top) {
    const name = monsterName(m.muscle, m.before.form, nicks);
    lines.push(m.evolved ? `${esc(name)} evolueerde tot ${esc(monsterName(m.muscle, m.after.form, nicks))}!`
      : m.leveledUp ? `${esc(name)} groeide naar <b>Lv${m.after.level}</b>!`
      : `${esc(name)} kreeg <b>${m.gained} EXP.</b>`);
  }
  if (g?.weekGoal) lines.push('Weekdoel gehaald!');
  if (!lines.length) lines.push(`${workoutSetCount(w)} sets gedaan.`);
  return lines.join(' ');
}

function entryCard(w) {
  const prs = (w.prs || []).map((id) => {
    const e = w.exercises.find((x) => x.exerciseId === id);
    const b = e && bestSet(e.sets);
    return `<div class="pr-row"><span>${esc(getExercise(id).name)}</span><span>${b ? setTxt(b) : ''} <span class="pr-badge">PR</span></span></div>`;
  }).join('');
  return `
    <section class="card dag-entry">
      <div class="row-between"><h2>${esc(fmtDate(w.startedAt, { weekday: 'short', day: 'numeric', month: 'short' }))}</h2><span class="dag-name">${esc(w.name)}</span></div>
      <div class="hist-meta"><span>${icon('history')} ${fmtDuration(w.finishedAt - w.startedAt)}</span><span>${icon('dumbbell')} ${fmtVolume(workoutVolume(w))}</span><span>${icon('check')} ${workoutSetCount(w)} sets</span></div>
      <div class="dialog-box dag-story">${story(w)}</div>
      ${prs ? `<div class="pr-head">${icon('trophy')} Records</div>${prs}` : ''}
      <button class="btn btn-soft btn-block" data-action="go" data-href="#/history/${w.id}">Bekijk alle sets ${icon('chevronRight')}</button>
    </section>`;
}

const dagTabs = (on) => `<div class="segmented">
  <button class="${on === 'cal' ? 'on' : ''}" data-action="go" data-href="#/history">Kalender</button>
  <button class="${on === 'prog' ? 'on' : ''}" data-action="go" data-href="#/progress">Progressie</button></div>`;

/** Dagboek → Progressie (`#/progress`). */
export function renderProgress() {
  return `<header class="page-head"><h1>Dagboek</h1></header>${dagTabs('prog')}${progressCard()}`;
}

export function renderHistory() {
  const list = finishedWorkouts();
  if (!list.length) {
    return `<header class="page-head"><h1>Dagboek</h1></header>${dagTabs('cal')}
      <div class="empty-state">${icon('calendar')}<p>Nog geen trainingen afgerond.</p>
      <button class="btn btn-primary" data-action="go" data-href="#/workout">Start je eerste training</button></div>`;
  }
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - monthOff, 1);
  const y = first.getFullYear(), mo = first.getMonth();
  const daysIn = new Date(y, mo + 1, 0).getDate();
  const inMonth = list.filter((w) => { const d = new Date(w.startedAt); return d.getFullYear() === y && d.getMonth() === mo; });
  const byDay = new Map();
  for (const w of inMonth) { const k = isoOf(w.startedAt); byDay.set(k, [...(byDay.get(k) || []), w]); }
  const vol = new Map([...byDay].map(([k, ws]) => [k, ws.reduce((a, w) => a + workoutVolume(w), 0)]));
  const max = Math.max(1, ...vol.values());
  const level = (v) => (v <= 0 ? 1 : v < max / 3 ? 1 : v < (max * 2) / 3 ? 2 : 3);
  if (!selDay || !byDay.has(selDay)) selDay = inMonth[0] ? isoOf(inMonth[0].startedAt) : null;
  const today = isoOf(Date.now());

  let cells = '<span></span>'.repeat((first.getDay() + 6) % 7);
  for (let d = 1; d <= daysIn; d++) {
    const k = `${y}-${pad(mo + 1)}-${pad(d)}`;
    const has = byDay.has(k);
    cells += has
      ? `<button class="cal-day l${level(vol.get(k))} ${k === selDay ? 'sel' : ''} ${k === today ? 'today' : ''}" data-action="dag-day" data-iso="${k}" aria-label="${d} ${esc(fmtDate(first.getTime(), { month: 'long' }))}: training">${d}</button>`
      : `<span class="cal-day ${k === today ? 'today' : ''}">${d}</span>`;
  }
  const oldest = new Date(list.at(-1).startedAt);
  const maxOff = (now.getFullYear() - oldest.getFullYear()) * 12 + now.getMonth() - oldest.getMonth();

  return `
    <header class="page-head"><h1>Dagboek</h1><span>${list.length} trainingen</span></header>
    ${dagTabs('cal')}
    <div class="month-nav">
      <button class="icon-btn" data-action="dag-month" data-d="1" ${monthOff < maxOff ? '' : 'disabled'} aria-label="Vorige maand">${icon('chevronLeft')}</button>
      <span class="cap">${esc(fmtDate(first.getTime(), { month: 'long', year: 'numeric' }))}</span>
      <button class="icon-btn" data-action="dag-month" data-d="-1" ${monthOff > 0 ? '' : 'disabled'} aria-label="Volgende maand">${icon('chevronRight')}</button>
    </div>
    <section class="card">
      <div class="cal">${WEEKDAYS.map((d) => `<span class="cal-wd">${d}</span>`).join('')}${cells}</div>
      <div class="cal-legend"><span>Volume:</span><i class="cal-day l1"></i><i class="cal-day l2"></i><i class="cal-day l3"></i><span class="cal-count">${inMonth.length} ${inMonth.length === 1 ? 'training' : 'trainingen'}</span></div>
    </section>
    ${selDay ? byDay.get(selDay).map(entryCard).join('') : '<p class="empty-state">Geen trainingen deze maand.</p>'}
    ${inMonth.length ? `<h2 class="section-title">Deze maand</h2>
    <div class="list">${inMonth.map((w) => `
      <button class="list-item" data-action="go" data-href="#/history/${w.id}">
        <div class="li-main"><div class="li-title">${esc(w.name)}</div>
        <div class="li-sub">${esc(fmtDate(w.startedAt, { weekday: 'long', day: 'numeric', month: 'long' }))} · ${fmtVolume(workoutVolume(w))}</div></div>
        ${w.prs?.length ? `<span class="pr-badge">${icon('trophy')} ${w.prs.length}</span>` : ''}${icon('chevronRight', 'muted')}</button>`).join('')}</div>` : ''}`;
}

export function renderWorkoutDetail(id) {
  const w = getState().workouts.find((x) => x.id === id);
  if (!w) return `<header class="page-head"><button class="icon-btn" data-action="back">${icon('chevronLeft')}</button></header><p class="empty">Training niet gevonden.</p>`;
  return `
    <header class="page-head">
      <button class="icon-btn" data-action="back" aria-label="Terug">${icon('chevronLeft')}</button>
      <h1 class="h-sm">${esc(w.name)}</h1>
      <button class="icon-btn accent" data-action="go" data-href="#/workout-edit/${w.id}" aria-label="Training bewerken">${icon('edit')}</button>
    </header>
    <p class="muted">${fmtDate(w.startedAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${fmtTime(w.startedAt)}–${fmtTime(w.finishedAt)}</p>
    <div class="stat-grid stat-grid-3">
      <div class="stat"><div class="stat-label">Duur</div><div class="stat-val">${fmtDuration(w.finishedAt - w.startedAt)}</div></div>
      <div class="stat"><div class="stat-label">Volume</div><div class="stat-val">${fmtVolume(workoutVolume(w))}</div></div>
      <div class="stat"><div class="stat-label">Sets</div><div class="stat-val">${workoutSetCount(w)}</div></div>
    </div>
    ${w.exercises.map((e) => `
      <section class="card">
        <div class="row-between"><button class="ex-name ex-link" data-action="go" data-href="#/exercise/${esc(e.exerciseId)}">${esc(getExercise(e.exerciseId).name)}</button>
        ${w.prs?.includes(e.exerciseId) ? `<span class="pr-badge">${icon('trophy')} PR</span>` : ''}</div>
        ${setTiles(e.sets, { target: true })}
        ${(() => { const b = bestSet(e.sets); return b?.kg ? `<div class="muted small">Beste set ${setTxt(b)} · e1RM ${fmtNum(e1rm(b.kg, b.reps), 1)} kg${e.sets.some((x) => !x.warmup && x.target?.reps && (x.reps || 0) < x.target.reps) ? ' · <span class="text-red">rood = doel-reps niet gehaald</span>' : ''}</div>` : ''; })()}
      </section>`).join('')}
    <button class="btn btn-soft btn-block" data-action="go" data-href="#/workout-edit/${w.id}">${icon('edit')} Training bewerken</button>
    <button class="btn btn-soft btn-block" data-action="hist-to-template" data-id="${w.id}">${icon('copy')} Opslaan als nieuw template</button>
    <button class="btn btn-danger-soft btn-block" data-action="hist-delete" data-id="${w.id}">${icon('trash')} Training verwijderen</button>`;
}

on({
  'dag-day': (el) => { selDay = el.dataset.iso; rerender(); },
  'dag-month': (el) => { monthOff = Math.max(0, monthOff + Number(el.dataset.d)); selDay = null; rerender(); },
  'hist-delete': async (el) => {
    if (!(await confirmDialog('Training verwijderen?', 'Dit kan niet ongedaan worden gemaakt. Je advies en statistieken worden opnieuw berekend.', 'Verwijderen', true))) return;
    update((s) => { s.workouts = s.workouts.filter((w) => w.id !== el.dataset.id); });
    go('#/history');
  },
  'hist-to-template': (el) => {
    const w = getState().workouts.find((x) => x.id === el.dataset.id);
    update((s) => {
      s.templates.push({
        id: uid(), name: `${w.name} (kopie)`, updatedAt: Date.now(),
        exercises: w.exercises.map((e) => ({
          exerciseId: e.exerciseId, restSec: e.restSec, ...(e.repRange ? { repRange: e.repRange } : {}),
          sets: e.sets.map((x) => ({ kg: x.kg, reps: x.target?.reps ?? x.reps, ...(x.warmup ? { warmup: true } : {}) })),
        })),
      });
    });
    toast('Template aangemaakt');
    go('#/workout');
  },
});
