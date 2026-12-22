import { getState, update, uid, getExercise, templateLastPerformed, onClear } from '../store.js';
import { esc, on, go, icon, relDays, sheetPromise, choose, confirmDialog, toast, num, fmtNum, fmtElapsed, fmtDate, setLabel, closeSheet } from '../ui.js';
import { incrementFor } from '../progression.js';
import { advise, lightWeekStatus, lightWeekAdvice, planLightWeek, snoozeLightWeek } from '../coach.js';
import { setTiles, editSet } from './set-tiles.js';
import { trendAlerts } from '../trends.js';
import { alertsCard } from './progress.js';
import { trainedDaysThisWeek, weekStreak } from '../stats.js';
import { pickExercise } from './exercises.js';
import { computeTeam, TEAM } from '../game/xp.js';
import { MONSTERS, monsterSprite } from '../game/monsters.js';
import { startWorkout } from './active.js';

const DAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
export const REST_OPTIONS = [0, 30, 45, 60, 75, 90, 105, 120, 135, 150, 180, 210, 240, 300];
export const restLabel = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Uit');

/**
 * Templates in rotation order, starting with the next training: the one after the most recently performed
 * template in the user's list order (wraps around). Never trained yet → starts at the top of the list.
 * A skipped training does not jump the queue (unlike "least recently performed").
 */
export function rotation() {
  const ts = getState().templates;
  let lastIdx = -1, lastAt = 0;
  ts.forEach((t, i) => { const at = templateLastPerformed(t.id) || 0; if (at > lastAt) { lastAt = at; lastIdx = i; } });
  const start = (lastIdx + 1) % (ts.length || 1);
  return [...ts.slice(start), ...ts.slice(0, start)];
}

const nextTemplateId = () => rotation()[0]?.id || null;

const muscleChips = (t) => [...new Set(t.exercises.map((e) => getExercise(e.exerciseId).muscle))].filter((m) => TEAM.includes(m));

/** Light week: running, planned, or the trainer's suggestion to take one. */
function lightWeekCard() {
  const st = lightWeekStatus();
  if (st) {
    return `<section class="card light-card">
      <h2>${st === 'now' ? 'Lichte week' : 'Lichte week gepland'}</h2>
      <p class="muted small">${st === 'now' ? 'Elke training deze week: ongeveer 10% minder gewicht en de helft van de sets. Volgende week ga je verder waar je was.' : 'Hij begint maandag. Deze week train je gewoon door.'}</p>
      <button class="btn btn-secondary btn-block" data-action="light-off">${st === 'now' ? 'Lichte week stoppen' : 'Niet doen'}</button>
    </section>`;
  }
  const why = lightWeekAdvice();
  return why ? `<section class="card light-card">
      <h2>Tijd voor een lichte week</h2>
      <p class="muted small">${esc(why)}</p>
      <div class="btn-row"><button class="btn btn-primary btn-sm" data-action="light-plan">Lichte week plannen</button>
        <button class="btn btn-secondary btn-sm" data-action="light-snooze">Niet nu</button></div>
    </section>` : '';
}

/** Train tab ("Vandaag"): the week as a route, one big card for the next training, the rest small below. */
export function renderHome() {
  const s = getState();
  const days = trainedDaysThisWeek();
  const today = (new Date().getDay() + 6) % 7;
  const goal = s.settings.weeklyGoal;
  const nextId = nextTemplateId();
  const forms = Object.fromEntries(computeTeam(s).team.map((t) => [t.muscle, t.form]));
  const next = s.templates.find((t) => t.id === nextId);
  const streak = weekStreak();
  const light = lightWeekCard();

  const active = s.active ? `
    <div class="card active-card" data-action="go" data-href="#/active" role="button" tabindex="0">
      <div class="pulse"></div>
      <div class="li-main"><div class="li-title">Training bezig: ${esc(s.active.name)}</div>
      <div class="li-sub" data-elapsed="${s.active.startedAt}">${fmtElapsed(Date.now() - s.active.startedAt)}</div></div>
      <button class="icon-btn icon-btn-sm danger" data-action="wo-cancel" aria-label="Training annuleren">${icon('x')}</button>
      <span class="btn btn-primary btn-sm">Verder</span>
    </div>` : '';

  let hero = '';
  if (next) {
    const last = templateLastPerformed(next.id);
    const muscles = muscleChips(next);
    hero = `
      <section class="card hero-card">
        <div class="hero-label">Volgende training</div>
        <div class="hero-head" data-action="tpl-preview" data-id="${next.id}" role="button" tabindex="0">
          <h2 class="hero-name">${esc(next.name)}</h2>
          <button class="icon-btn icon-btn-sm" data-action="tpl-menu" data-id="${next.id}" aria-label="Opties">${icon('more')}</button>
        </div>
        <div class="muted small">${next.exercises.length} oefeningen · ${last ? `laatst ${relDays(last).toLowerCase()}` : 'nog niet gedaan'}</div>
        <div class="type-row">${muscles.map((m) => `<span class="type-badge" style="--type:${MONSTERS[m]?.color || '#888'}">${esc(m)}</span>`).join('')}</div>
        <button class="btn btn-primary btn-block btn-lg" data-action="tpl-start" data-id="${next.id}">Start ▶</button>
        <button class="link-btn" data-action="tpl-preview" data-id="${next.id}">Bekijk advies per oefening ${icon('chevronRight')}</button>
      </section>`;
    // Trainer alert for exercises of this training that go backwards or stall.
    const ids = new Set(next.exercises.map((e) => e.exerciseId));
    hero += alertsCard(trendAlerts().filter((x) => ids.has(x.id)), 'Let op vandaag');
  }

  const others = rotation().filter((t) => t.id !== nextId).map((t) => {
    const last = templateLastPerformed(t.id);
    return `
      <div class="list-item route-item" data-action="tpl-preview" data-id="${t.id}" role="button" tabindex="0">
        <div class="li-main"><div class="li-title">${esc(t.name)}</div>
          <div class="li-sub">${last ? relDays(last) : 'Nog niet gedaan'} · ${t.exercises.length} oefeningen</div></div>
        <span class="tpl-team">${muscleChips(t).map((m) => monsterSprite(m, forms[m], 28, 'sprite')).join('')}</span>
        <button class="icon-btn icon-btn-sm" data-action="tpl-menu" data-id="${t.id}" aria-label="Opties">${icon('more')}</button>
      </div>`;
  }).join('');

  return `
    <header class="page-head"><h1>Vandaag</h1><span>${esc(fmtDate(Date.now(), { weekday: 'short', day: 'numeric', month: 'short' }))}</span></header>
    ${active}
    <section class="card week-card">
      <div class="row-between"><h2>Route deze week</h2><span class="goal-chip ${days.size >= goal ? 'is-done' : ''}">${days.size}/${goal}</span></div>
      <div class="week-strip">${DAYS.map((d, i) => `<div class="wd ${days.has(i) ? 'on' : ''} ${i === today ? 'today' : ''}"><span>${d}</span><i>${days.has(i) ? icon('check') : i === today ? '!' : ''}</i></div>`).join('<b class="wd-path"></b>')}</div>
      <div class="muted small">${streak ? `Reeks: ${streak} ${streak === 1 ? 'week' : 'weken'} op rij je weekdoel gehaald` : `Doel: ${goal} trainingen per week`}</div>
      ${light ? '' : `<button class="link-btn" data-action="light-plan">Lichte week plannen ${icon('chevronRight')}</button>`}
    </section>
    ${lightWeekStatus() ? light : ''}

    ${hero || '<p class="empty-state">Nog geen templates. Maak er een aan of start een lege training.</p>'}
    ${lightWeekStatus() ? '' : light}

    <div class="section-head">
      <h2 class="section-title">Andere trainingen</h2>
      <button class="btn btn-soft btn-sm" data-action="go" data-href="#/template/new">${icon('plus')} Template</button>
    </div>
    <div class="list">
      ${others}
      <button class="list-item route-item" data-action="wo-start-empty">
        <div class="li-main"><div class="li-title">Lege training</div><div class="li-sub">Zelf oefeningen kiezen</div></div>${icon('plus')}</button>
    </div>`;
}

function previewSheet(id) {
  const t = getState().templates.find((x) => x.id === id);
  if (!t) return;
  const last = templateLastPerformed(id);
  const rows = t.exercises.map((te) => {
    const ex = getExercise(te.exerciseId);
    const { rec, planned } = advise(te.exerciseId, te.sets, te.repRange);
    const work = planned.filter((x) => !x.warmup).length;
    const cls = { increase: 'up', reps: 'up', hold: 'hold', deload: 'down', new: 'new' }[rec.type];
    const ic = { increase: 'trendUp', reps: 'trendUp', hold: 'equal', deload: 'trendDown', new: 'sparkle' }[rec.type];
    const range = te.repRange ? ` · ${te.repRange.min}–${te.repRange.max} reps` : '';
    return `<div class="pv-row"><div class="li-main"><div class="li-title">${work} × ${esc(ex.name)}</div>
      <div class="li-sub">${esc(ex.muscle)}${range}</div></div>
      <span class="rec-pill rec-pill-${cls}">${icon(ic)}${esc(rec.title)}</span></div>`;
  }).join('');
  sheetPromise(`
    <div class="sheet-head"><button class="icon-btn" data-action="sheet-dismiss" aria-label="Sluiten">${icon('x')}</button>
      <h3>${esc(t.name)}</h3><button class="link-btn" data-action="tpl-edit" data-id="${id}">Bewerk</button></div>
    <p class="muted small">Laatst gedaan: ${last ? relDays(last) : 'nog nooit'}</p>
    <div class="pv-list">${rows || '<p class="empty">Geen oefeningen</p>'}</div>
    <button class="btn btn-primary btn-block btn-lg" data-action="tpl-start" data-id="${id}">Start training</button>`);
}

// ---------- Template editor ----------
let draft = null;
onClear(() => { draft = null; }); // logout wipes the device: never show the previous user's unsaved template

function ensureDraft(id) {
  if (draft && draft._for === id) return draft;
  const src = id === 'new' ? { id: uid(), name: '', exercises: [] } : getState().templates.find((t) => t.id === id);
  if (!src) return null;
  draft = { ...structuredClone(src), _for: id };
  return draft;
}

export function renderTemplateEditor(id) {
  const d = ensureDraft(id);
  if (!d) return '<p class="empty">Template niet gevonden.</p>';
  const blocks = d.exercises.map((te, ei) => {
    const ex = getExercise(te.exerciseId);
    return `
    <section class="card ex-card">
      <div class="ex-head">
        <div class="ex-name">${esc(ex.name)}</div>
        <button class="chip chip-btn" data-action="tpl-rest" data-ex="${ei}">${icon('timer')} ${restLabel(te.restSec)}</button>
        <button class="icon-btn icon-btn-sm" data-action="tpl-ex-menu" data-ex="${ei}" aria-label="Opties">${icon('more')}</button>
      </div>
      <div class="range-row">
        <label class="check-row"><input type="checkbox" data-input="tpl-range-on" data-ex="${ei}" ${te.repRange ? 'checked' : ''}> Rep-bereik</label>
        ${te.repRange ? `
          <input class="set-input range-input" inputmode="numeric" data-input="tpl-range" data-live data-field="min" data-ex="${ei}" value="${te.repRange.min}" aria-label="Minimaal aantal reps">
          <span>–</span>
          <input class="set-input range-input" inputmode="numeric" data-input="tpl-range" data-live data-field="max" data-ex="${ei}" value="${te.repRange.max}" aria-label="Maximaal aantal reps">
          <span class="muted small">reps</span>` : '<span class="muted small">vaste reps</span>'}
      </div>
      ${setTiles(te.sets, { action: 'tpl-set-edit', add: 'tpl-set-add', ex: ei })}
    </section>`;
  }).join('');

  return `
    <header class="page-head sticky-head">
      <button class="link-btn" data-action="tpl-cancel">Annuleer</button>
      <h1 class="h-sm">${id === 'new' ? 'Nieuw template' : 'Template bewerken'}</h1>
      <button class="btn btn-primary btn-sm" data-action="tpl-save">Opslaan</button>
    </header>
    <input class="title-input" data-input="tpl-name" data-live value="${esc(d.name)}" placeholder="Naam, bv. Maandag – Push">
    <p class="muted small hint">Tik op een set om gewicht en reps aan te passen, of om er een warming-up set (W) van te maken. Die telt niet mee voor het advies.
      Met een <b>rep-bereik</b> (bv. 8–12) gaan eerst je reps omhoog en pas bij de bovenkant op alle sets het gewicht.</p>
    ${blocks}
    <button class="btn btn-soft btn-block" data-action="tpl-add-ex">${icon('plus')} Oefening toevoegen</button>
    ${id !== 'new' ? `<button class="btn btn-danger-soft btn-block" data-action="tpl-delete" data-id="${id}">${icon('trash')} Template verwijderen</button>` : ''}`;
}

const ix = (el) => ({ ex: Number(el.dataset.ex), set: Number(el.dataset.set) });
const redraw = () => go(location.hash);

export async function pickRest(current) {
  const { result } = sheetPromise(`
    <h3 class="sheet-title">Rusttijd tussen sets</h3>
    <div class="rest-grid">${REST_OPTIONS.map((v) => `<button class="btn ${v === current ? 'btn-primary' : 'btn-secondary'}" data-action="sheet-resolve" data-value="${v}">${restLabel(v)}</button>`).join('')}</div>`);
  const v = await result;
  return v == null ? null : Number(v);
}

on({
  'tpl-preview': (el, e) => { if (!e.target.closest('[data-action="tpl-menu"]')) previewSheet(el.dataset.id); },
  'tpl-start': (el) => { closeSheet(); startWorkout(el.dataset.id); },
  'tpl-edit': (el) => { closeSheet(); draft = null; go(`#/template/${el.dataset.id}`); },
  'tpl-menu': async (el, e) => {
    e.stopPropagation();
    const id = el.dataset.id;
    const v = await choose(getState().templates.find((t) => t.id === id)?.name || 'Template', 'Omhoog/Omlaag verandert de volgorde van je trainingen.', [
      { label: 'Bewerken', value: 'edit', icon: 'edit' },
      { label: 'Omhoog', value: 'up', icon: 'up' },
      { label: 'Omlaag', value: 'down', icon: 'down' },
      { label: 'Dupliceren', value: 'dup', icon: 'copy' },
      { label: 'Verwijderen', value: 'del', icon: 'trash', style: 'btn-danger-soft' },
      { label: 'Annuleren', value: '' },
    ]);
    if (v === 'edit') { draft = null; go(`#/template/${id}`); }
    if (v === 'up' || v === 'down') {
      update((s) => {
        const i = s.templates.findIndex((t) => t.id === id);
        const j = v === 'up' ? i - 1 : i + 1;
        if (i < 0 || j < 0 || j >= s.templates.length) return;
        [s.templates[i], s.templates[j]] = [s.templates[j], s.templates[i]];
      });
    }
    if (v === 'dup') update((s) => { const t = s.templates.find((x) => x.id === id); s.templates.push({ ...structuredClone(t), id: uid(), name: `${t.name} (kopie)`, updatedAt: Date.now() }); });
    if (v === 'del' && (await confirmDialog('Template verwijderen?', 'Je trainingsgeschiedenis blijft bewaard.', 'Verwijderen', true))) {
      update((s) => { s.templates = s.templates.filter((t) => t.id !== id); });
    }
  },
  'tpl-name': (el) => { draft.name = el.value; },
  'tpl-set-edit': async (el) => {
    const { ex, set } = ix(el);
    const te = draft.exercises[ex];
    const st = te.sets[set];
    const r = await editSet(`${getExercise(te.exerciseId).name} · set ${setLabel(te.sets, set)}`, st, { step: incrementFor(getExercise(te.exerciseId), st.kg || 0) || 2.5 });
    if (r === 'delete') te.sets.splice(set, 1);
    else if (r) { st.kg = r.kg; st.reps = r.reps; st.warmup = r.warmup || undefined; }
    redraw();
  },
  'tpl-range-on': (el) => {
    const te = draft.exercises[Number(el.dataset.ex)];
    if (el.checked) {
      const r = te.sets.find((x) => !x.warmup)?.reps || 10;
      te.repRange = r <= 6 ? { min: 5, max: 8 } : r >= 15 ? { min: 12, max: 15 } : { min: 8, max: 12 };
    } else {
      delete te.repRange;
    }
    redraw();
  },
  'tpl-range': (el) => {
    const te = draft.exercises[Number(el.dataset.ex)];
    const v = Math.round(num(el.value) || 0);
    if (te.repRange && v > 0) te.repRange[el.dataset.field] = v;
  },
  'tpl-set-add': (el) => {
    const sets = draft.exercises[Number(el.dataset.ex)].sets;
    const last = sets.at(-1);
    sets.push({ kg: last?.kg ?? null, reps: last?.reps ?? 10 });
    redraw();
  },
  'tpl-rest': async (el) => {
    const te = draft.exercises[Number(el.dataset.ex)];
    const v = await pickRest(te.restSec);
    if (v != null) { te.restSec = v; redraw(); }
  },
  'tpl-ex-menu': async (el) => {
    const i = Number(el.dataset.ex);
    const v = await choose(getExercise(draft.exercises[i].exerciseId).name, null, [
      { label: 'Omhoog', value: 'up', icon: 'up' },
      { label: 'Omlaag', value: 'down', icon: 'down' },
      { label: 'Vervangen', value: 'swap', icon: 'copy' },
      { label: 'Verwijderen', value: 'del', icon: 'trash', style: 'btn-danger-soft' },
      { label: 'Annuleren', value: '' },
    ]);
    const list = draft.exercises;
    if (v === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    if (v === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
    if (v === 'del') list.splice(i, 1);
    if (v === 'swap') { const id = await pickExercise('Oefening vervangen'); if (id) list[i].exerciseId = id; }
    redraw();
  },
  'tpl-add-ex': async () => {
    const id = await pickExercise();
    if (!id) return;
    draft.exercises.push({ exerciseId: id, restSec: getState().settings.defaultRest, sets: [{ kg: null, reps: 10 }, { kg: null, reps: 10 }, { kg: null, reps: 10 }] });
    redraw();
  },
  'tpl-cancel': () => { draft = null; go('#/workout'); },
  'tpl-save': () => {
    const { _for, ...t } = draft;
    for (const te of t.exercises) {
      if (!te.repRange) continue;
      const { min, max } = te.repRange;
      if (!(min > 0 && max > 0)) { delete te.repRange; continue; }
      te.repRange = { min: Math.min(min, max), max: Math.max(min, max) };
    }
    t.name = t.name.trim() || 'Template';
    t.updatedAt = Date.now();
    update((s) => {
      const i = s.templates.findIndex((x) => x.id === t.id);
      if (i >= 0) s.templates[i] = t; else s.templates.push(t);
    });
    draft = null;
    toast('Template opgeslagen');
    go('#/workout');
  },
  'tpl-delete': async (el) => {
    if (!(await confirmDialog('Template verwijderen?', 'Je trainingsgeschiedenis blijft bewaard.', 'Verwijderen', true))) return;
    update((s) => { s.templates = s.templates.filter((t) => t.id !== el.dataset.id); });
    draft = null;
    go('#/workout');
  },
  'light-plan': async () => {
    const v = await choose('Lichte week plannen', 'Een week met ongeveer 10% minder gewicht en de helft van de sets. Zo herstel je en kun je daarna weer zwaarder.', [
      { label: 'Deze week', value: 'now', style: 'btn-primary' },
      { label: 'Volgende week', value: 'next' },
      { label: 'Annuleren', value: '' },
    ]);
    if (v) { planLightWeek(v); toast(v === 'now' ? 'Lichte week staat aan' : 'Lichte week begint maandag'); }
  },
  'light-off': () => planLightWeek(null),
  'light-snooze': () => snoozeLightWeek(),
  'wo-start-empty': () => startWorkout(null),
});
