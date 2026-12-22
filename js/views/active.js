import { getState, update, uid, getExercise, exerciseSessions } from '../store.js';
import { esc, on, go, icon, fmtNum, fmtElapsed, fmtDate, fmtDuration, fmtVolume, choose, sheetPromise, toast, num, unlockAudio, setLabel, xpPop, sfx, dialogSequence, rerender } from '../ui.js';
import { setXpPreview, workoutGains, computeTeam, XP } from '../game/xp.js';
import { newBadges, badgeSvg } from '../game/badges.js';
import { monsterSprite, monsterName } from '../game/monsters.js';
import { expBar, pct, volumeRows } from './team.js';
import { compareWorkout, setText } from '../compare.js';
import { volumeReport } from '../volume.js';
import { adjustNext, incrementFor } from '../progression.js';
import { advise, isLightWeek } from '../coach.js';
import { workoutVolume, workoutSetCount, workoutPrs } from '../stats.js';
import { pickExercise, plannedSetsFor, repRangeFor, exerciseNote, editNote } from './exercises.js';
import { pickRest, restLabel } from './templates.js';
import { unlockSound } from '../sound.js';
import { scheduleRestPush, moveRestPush, cancelRestPush } from '../push.js';
import { usesPlates, openPlates } from './plates.js';

function buildExercise(exerciseId, planned, restSec, repRange = null) {
  const s = getState();
  const { rec, light, planned: todo } = advise(exerciseId, planned, repRange);
  planned = todo;
  const auto = (s.settings.autoApply || light) && rec.type !== 'new';
  const sets = planned.map((p, i) => {
    const r = rec.sets[i] || {};
    const kg = auto ? r.kg ?? p.kg : p.kg;
    const reps = auto ? r.reps ?? p.reps : p.reps;
    return { id: uid(), kg: kg ?? null, reps: reps ?? null, done: false, warmup: !!p.warmup, target: { kg: r.kg ?? p.kg ?? null, reps: r.reps ?? p.reps ?? null } };
  });
  return {
    uid: uid(), exerciseId, restSec: restSec ?? s.settings.defaultRest, targetSets: planned.filter((p) => !p.warmup).length,
    ...(rec.range ? { repRange: rec.range } : {}), sets, rec,
  };
}

/** The next unchecked set after a rest: first in the exercise just trained, else the next exercise with open sets. */
export function nextSet(a, fromEx = 0) {
  const order = [...a.exercises.keys()].filter((i) => i >= fromEx).concat([...a.exercises.keys()].filter((i) => i < fromEx));
  for (const ei of order) {
    const we = a.exercises[ei];
    const si = we.sets.findIndex((x) => !x.done);
    if (si < 0) continue;
    const st = we.sets[si];
    const working = we.sets.filter((x) => !x.warmup);
    return {
      name: getExercise(we.exerciseId).name,
      kg: st.kg,
      reps: st.reps ?? st.target?.reps ?? null,
      label: st.warmup ? 'Warming-up' : `Set ${working.indexOf(st) + 1} van ${working.length}`,
    };
  }
  return null;
}

/** Notification text for the end of a rest: the next set to do. */
export function restPushText(a, fromEx) {
  const n = nextSet(a, fromEx);
  if (!n) return { title: 'Rust voorbij! 💪', body: 'Alle sets gedaan. Tik op Klaar om je training af te ronden.' };
  const load = `${n.kg != null ? `${fmtNum(n.kg)} kg × ` : ''}${n.reps ?? '–'}`;
  return { title: 'Rust voorbij! 💪', body: `Volgende: ${n.name} · ${load} · ${n.label}` };
}

export async function startWorkout(templateId) {
  const s = getState();
  if (s.active) {
    const v = await choose('Er loopt al een training', `"${s.active.name}" is nog bezig.`, [
      { label: 'Ga verder met huidige', value: 'resume', style: 'btn-primary' },
      { label: 'Huidige annuleren en nieuwe starten', value: 'replace', style: 'btn-danger-soft' },
      { label: 'Terug', value: '' },
    ]);
    if (v === 'resume') return go('#/active');
    if (v !== 'replace') return;
  }
  const t = templateId ? s.templates.find((x) => x.id === templateId) : null;
  const active = {
    id: uid(),
    templateId: t ? t.id : null,
    name: t ? t.name : 'Training',
    startedAt: Date.now(),
    rest: null,
    ...(isLightWeek() ? { light: true } : {}),
    exercises: t ? t.exercises.map((te) => buildExercise(te.exerciseId, te.sets, te.restSec, te.repRange)) : [],
  };
  pick = null; say = null; rirAsk = null;
  update((st) => { st.active = active; });
  go('#/active');
}

const REC_UI = {
  increase: { cls: 'up', icon: 'trendUp' },
  reps: { cls: 'up', icon: 'trendUp' },
  hold: { cls: 'hold', icon: 'equal' },
  deload: { cls: 'down', icon: 'trendDown' },
  new: { cls: 'new', icon: 'sparkle' },
};

function recApplied(we) {
  return we.sets.every((st, i) => st.done || st.warmup || !we.rec.sets[i]
    || (st.kg === we.rec.sets[i].kg && st.reps === we.rec.sets[i].reps));
}

/** Proposal to change the remaining sets after the last done set (adjustNext), with that set and the next one. */
function adjustment(we) {
  const next = we.sets.findIndex((x) => !x.done && !x.warmup);
  if (next < 1) return null;
  let i = next - 1;
  while (i >= 0 && (we.sets[i].warmup || !we.sets[i].done)) i--;
  if (i < 0) return null;
  const a = adjustNext(getExercise(we.exerciseId), we.sets[i], we.sets[next], we.repRange, we.rec?.type !== 'deload');
  return a && { ...a, from: we.sets[i], next: we.sets[next], set: next };
}

function adjustRow(we, ei) {
  const a = adjustment(we);
  if (!a) return '';
  const why = a.dir === 'up' ? 'Je had 3 of meer reps over.' : `${a.from.reps} reps is ver onder je doel.`;
  const what = a.kg !== a.next.kg ? `${fmtNum(a.kg)} kg in plaats van ${fmtNum(a.next.kg)} kg` : `${a.reps} reps in plaats van ${a.next.reps ?? a.next.target?.reps}`;
  return `<div class="adjust-row">
    <span>${why} Volgende set: <b>${what}</b>.</span>
    <button class="btn btn-soft btn-sm" data-action="wo-adjust" data-ex="${ei}">Pas aan</button>
  </div>`;
}

// Set that just got checked: show the "reps over?" (RIR) chips under it. UI-only, not stored.
let rirAsk = null;
const RIR_LABEL = (v) => (v >= 3 ? '3+' : String(v));

function rirRow(we, ei, si) {
  const st = we.sets[si];
  return `<div class="rir-row">
    <span>Reps over?</span>
    ${[0, 1, 2, 3].map((v) => `<button class="rir-chip ${st.rir === v ? 'on' : ''}" data-action="wo-rir" data-ex="${ei}" data-set="${si}" data-v="${v}">${RIR_LABEL(v)}</button>`).join('')}
    <button class="rir-chip rir-skip" data-action="wo-rir" data-ex="${ei}" data-set="${si}" data-v="">×</button>
  </div>`;
}

// ---------- Battle-style workout screen: one exercise at a time ----------
// UI-only state (not stored): which set is selected and the trainer's last line.
let pick = null; // { ex, set } chosen by tapping a set square; null = first open set
let say = null; // { ex, html } trainer line after a checked set

/** Index of the exercise on screen (stored in active.cur so it survives a reload). */
export function currentIndex(a) {
  if (!a.exercises.length) return 0;
  const c = a.cur;
  if (Number.isInteger(c) && c >= 0 && c < a.exercises.length) return c;
  const open = a.exercises.findIndex((e) => e.sets.some((x) => !x.done));
  return open >= 0 ? open : 0;
}

function selectedSet(we, ei) {
  if (pick && pick.ex === ei && we.sets[pick.set]) return pick.set;
  const open = we.sets.findIndex((x) => !x.done);
  return open >= 0 ? open : we.sets.length - 1;
}

const loadTxt = (s) => (s.kg ? `${fmtNum(s.kg)} kg × ${s.reps ?? 0}` : `${s.reps ?? 0} reps`);

function battlePanel(we, a) {
  const ex = getExercise(we.exerciseId);
  const t = computeTeam().team.find((x) => x.muscle === ex.muscle);
  if (!t) {
    return `<div class="battle"><div class="battle-info"><div class="battle-name">${esc(ex.muscle || 'Overig')}</div>
      <div class="muted small">Deze oefening hoort bij geen monster. Je verdient er geen EXP. mee.</div></div></div>`;
  }
  const nicks = getState().profile.monsterNames || {};
  const sets = a.exercises.filter((e) => getExercise(e.exerciseId).muscle === ex.muscle)
    .reduce((n, e) => n + e.sets.filter((x) => x.done && !x.warmup).length, 0);
  return `
    <div class="battle">
      <div class="battle-info">
        <div class="row-between"><span class="battle-name">${esc(monsterName(t.muscle, t.form, nicks))}</span><span class="battle-lv">Lv${t.level}</span></div>
        <div class="battle-exp"><span class="exp-label">EXP</span>${expBar(t.into, t.needed)}</div>
        <div class="muted small">${esc(t.muscle)} · +${sets * XP.set} EXP. deze training</div>
      </div>
      <div class="battle-mon"><span class="battle-ground"></span>${monsterSprite(t.muscle, t.form, 72, 'sprite')}</div>
    </div>`;
}

function exerciseCard(we, ei, a) {
  const ex = getExercise(we.exerciseId);
  const last = exerciseSessions(we.exerciseId).find((x) => x.workoutId !== a.id);
  const r = we.rec;
  const ui = REC_UI[r?.type] || REC_UI.new;
  const first = r?.sets.filter((x) => !x.warmup).reduce((acc, x) => (!acc || (x.kg || 0) > (acc.kg || 0) ? x : acc), null);
  const summary = first ? (first.kg ? `${fmtNum(first.kg)} × ${first.reps ?? '?'}` : first.reps ? `${first.reps} reps` : '') : '';
  const si = selectedSet(we, ei);
  const st = we.sets[si];
  const allDone = we.sets.length > 0 && we.sets.every((x) => x.done);
  const note = exerciseNote(we.exerciseId);
  const working = we.sets.filter((x) => !x.warmup);
  const label = st ? (st.warmup ? 'Warming-up' : `Set ${working.indexOf(st) + 1}`) : '';

  const pips = we.sets.map((x, i) => `
    <button class="pip ${x.done ? 'done' : ''} ${x.warmup ? 'warm' : ''} ${i === si ? 'sel' : ''}" data-action="wo-pick" data-ex="${ei}" data-set="${i}"
      aria-label="${x.warmup ? 'Warming-up' : `Set ${working.indexOf(x) + 1}`}${x.done ? ' (gedaan)' : ''}">${x.warmup ? 'W' : x.done && x.rir != null ? RIR_LABEL(x.rir) : ''}</button>`).join('');

  const prevLine = last ? last.sets.filter((x) => x.done).map(loadTxt).join(' · ') : 'Nog niet eerder gedaan';

  const stepper = (field, lbl) => {
    const prev = last?.sets[si];
    const ph = field === 'kg' ? (prev?.kg ? fmtNum(prev.kg) : '–') : (prev?.reps ?? st.target?.reps ?? '–');
    const val = field === 'kg' ? fmtNum(st.kg) : (st.reps ?? '');
    const label = field === 'kg' && usesPlates(ex)
      ? `<button class="step-label step-plates" data-action="wo-plates" data-ex="${ei}" data-set="${si}" aria-label="Schijven berekenen">kg<small>schijven</small></button>`
      : `<span class="step-label">${lbl}</span>`;
    return `<div class="step-row">
      ${label}
      <button class="step-btn" data-action="wo-step" data-field="${field}" data-d="-1" data-ex="${ei}" data-set="${si}" aria-label="Minder ${lbl}">−</button>
      <input class="set-input step-input" inputmode="${field === 'kg' ? 'decimal' : 'numeric'}" enterkeyhint="done" data-input="wo-set" data-live
        data-field="${field}" data-ex="${ei}" data-set="${si}" value="${val}" placeholder="${ph}" aria-label="${lbl}">
      <button class="step-btn" data-action="wo-step" data-field="${field}" data-d="1" data-ex="${ei}" data-set="${si}" aria-label="Meer ${lbl}">+</button>
    </div>`;
  };

  let main;
  if (!st) {
    main = `<button class="btn btn-primary btn-block btn-lg" data-action="wo-add-set" data-ex="${ei}">${icon('plus')} Set toevoegen</button>`;
  } else if (!st.done) {
    main = `<button class="btn btn-primary btn-block btn-lg battle-go" data-action="wo-check" data-ex="${ei}" data-set="${si}">${esc(label)} klaar</button>`;
  } else if (allDone) {
    const nextOpen = a.exercises.findIndex((e, i) => i !== ei && e.sets.some((x) => !x.done));
    main = nextOpen >= 0
      ? `<button class="btn btn-primary btn-block btn-lg battle-go" data-action="wo-go" data-i="${nextOpen}">Volgende oefening ▶</button>`
      : `<button class="btn btn-green btn-block btn-lg battle-go" data-action="wo-finish">Training afronden</button>`;
  } else {
    main = `<button class="btn btn-secondary btn-block btn-lg battle-go" data-action="wo-check" data-ex="${ei}" data-set="${si}">${esc(label)}: afvinken ongedaan</button>`;
  }

  const line = say && say.ex === ei ? say.html
    : r ? `${r.range ? `<b>Bereik ${r.range.min}–${r.range.max}.</b> ` : ''}${esc(r.message)}` : 'Vul je gewicht en reps in en vink de set af.';

  return `
    <section class="card ex-card battle-card" data-swipe>
      <div class="ex-head">
        <button class="ex-name ex-link" data-action="go" data-href="#/exercise/${esc(we.exerciseId)}">${esc(ex.name)}</button>
        <button class="chip chip-btn" data-action="wo-rest" data-ex="${ei}">${icon('timer')} ${restLabel(we.restSec)}</button>
        <button class="icon-btn icon-btn-sm" data-action="wo-ex-menu" data-ex="${ei}" aria-label="Opties">${icon('more')}</button>
      </div>
      ${note ? `<button class="ex-note" data-action="wo-note" data-ex="${ei}">${icon('edit')}<span>${esc(note)}</span></button>` : ''}
      <div class="battle-row">
        ${r ? `<span class="rec-pill rec-pill-${ui.cls} rec-chip">${icon(ui.icon)}<span>${esc(r.title)}${summary ? ` · <span class="rec-load">${summary}</span>` : ''}</span></span>` : '<span></span>'}
      </div>
      <div class="pip-row">
        <div class="pips">${pips}<button class="pip pip-add" data-action="wo-add-set" data-ex="${ei}" aria-label="Set toevoegen">+</button></div>
        ${st ? `<button class="link-btn set-opts" data-action="wo-set-menu" data-ex="${ei}" data-set="${si}">Set-opties</button>` : ''}
      </div>
      <div class="prev-line">Vorige keer: ${esc(prevLine)}</div>
      ${r && r.type !== 'new' && !we.adjusted && !recApplied(we) ? `<button class="link-btn" data-action="wo-apply-rec" data-ex="${ei}">Advies invullen voor alle sets ${icon('chevronRight')}</button>` : ''}
      ${st ? `${stepper('kg', 'kg')}${stepper('reps', 'reps')}` : ''}
      ${main}
      ${rirAsk && rirAsk.ex === ei && we.sets[rirAsk.set]?.done ? rirRow(we, ei, rirAsk.set) : ''}
      ${adjustRow(we, ei)}
    </section>
    <div class="dialog-box battle-say">${line}<i class="dialog-next"></i></div>`;
}

export function renderActive() {
  const a = getState().active;
  if (!a) {
    return `<div class="empty-state">${icon('dumbbell')}<p>Geen actieve training.</p>
      <button class="btn btn-primary" data-action="go" data-href="#/workout">Naar training</button></div>`;
  }
  const all = a.exercises.flatMap((e) => e.sets);
  const done = all.filter((x) => x.done).length;
  const ci = currentIndex(a);
  const we = a.exercises[ci];
  const n = a.exercises.length;
  const overview = a.exercises.map((e, i) => {
    const d = e.sets.filter((x) => x.done).length;
    return `<button class="list-item ${i === ci ? 'is-cur' : ''}" data-action="wo-go" data-i="${i}">
      <div class="li-main"><div class="li-title">${esc(getExercise(e.exerciseId).name)}</div></div>
      <span class="goal-chip ${d === e.sets.length && d ? 'is-done' : ''}">${d}/${e.sets.length}</span></button>`;
  }).join('');
  return `
    <header class="wo-top">
      <div class="wo-top-left">
        <button class="icon-btn" data-action="go" data-href="#/workout" aria-label="Minimaliseren">${icon('chevronDown')}</button>
        <button class="icon-btn danger" data-action="wo-cancel" aria-label="Training annuleren">${icon('x')}</button>
      </div>
      <div class="wo-clock" data-elapsed="${a.startedAt}">${fmtElapsed(Date.now() - a.startedAt)}</div>
      <button class="btn btn-green btn-sm" data-action="wo-finish">Klaar</button>
    </header>
    <div class="wo-progress"><i style="width:${all.length ? (done / all.length) * 100 : 0}%"></i></div>
    <input class="title-input" data-input="wo-name" data-live value="${esc(a.name)}">
    ${n ? `<div class="ex-nav">
      <button class="icon-btn icon-btn-sm" data-action="wo-go" data-i="${ci - 1}" ${ci ? '' : 'disabled'} aria-label="Vorige oefening">${icon('chevronLeft')}</button>
      <span class="ex-nav-mid">Oefening ${ci + 1}/${n} <small>· ${done}/${all.length} sets</small></span>
      <button class="icon-btn icon-btn-sm" data-action="wo-go" data-i="${ci + 1}" ${ci < n - 1 ? '' : 'disabled'} aria-label="Volgende oefening">${icon('chevronRight')}</button>
    </div>
    ${battlePanel(we, a)}
    ${exerciseCard(we, ci, a)}
    <h2 class="section-title">Alle oefeningen</h2>
    <div class="list">${overview}</div>` : '<p class="hint">Nog geen oefeningen. Voeg er een toe.</p>'}
    <button class="btn btn-soft btn-block" data-action="wo-add-ex">${icon('plus')} Oefening toevoegen</button>
    <button class="btn btn-danger-soft btn-block" data-action="wo-cancel">Training annuleren</button>`;
}

/** Swipe left/right on the exercise card to go to the next/previous exercise. */
export function mountActive() {
  const card = document.querySelector('[data-swipe]');
  if (!card) return;
  let x0 = null, y0 = 0;
  card.addEventListener('touchstart', (e) => {
    if (e.target.closest('input')) { x0 = null; return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  card.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const a = getState().active;
    goExercise(currentIndex(a) + (dx < 0 ? 1 : -1));
  });
}

function goExercise(i) {
  const a = getState().active;
  if (!a || i < 0 || i >= a.exercises.length) return;
  pick = null; say = null; rirAsk = null;
  update((s) => { s.active.cur = i; });
  document.getElementById('view').scrollTop = 0;
}

const ix = (el) => ({ ex: Number(el.dataset.ex), set: Number(el.dataset.set) });

/** Trainer line after a checked set (FireRed text box under the exercise). */
function checkLine(ei, si, xp) {
  const a = getState().active;
  const we = a.exercises[ei];
  const st = we.sets[si];
  const ex = getExercise(we.exerciseId);
  if (st.warmup) return 'Warming-up gedaan. Nu de werksets!';
  const t = computeTeam().team.find((x) => x.muscle === ex.muscle);
  const name = t ? monsterName(t.muscle, t.form, getState().profile.monsterNames || {}) : null;
  const gain = name && xp ? ` ${esc(name)} kreeg <b>${xp.capped ? '0' : xp.xp} EXP.</b>` : '';
  const target = st.target?.reps;
  const done = we.sets.every((x) => x.done);
  const head = target && st.reps < target
    ? adjustment(we)?.dir === 'down' ? `${st.reps} van de ${target} reps. Te zwaar voor nu.`
      : `Net niet ${target} reps. Hou dit gewicht en probeer het de volgende set opnieuw.`
    : `Sterk! ${esc(loadTxt(st))}.`;
  return `${head}${gain}${done ? ' Oefening klaar!' : ''}`;
}

async function finishWorkout() {
  const a = getState().active;
  const all = a.exercises.flatMap((e) => e.sets);
  const done = all.filter((x) => x.done).length;
  if (!done) {
    const v = await choose('Nog geen sets afgevinkt', 'Vink sets af met het groene vinkje. Wil je de training annuleren?', [
      { label: 'Training annuleren', value: 'cancel', style: 'btn-danger' },
      { label: 'Terug naar training', value: '' },
    ]);
    if (v === 'cancel') { cancelRestPush(); update((s) => { s.active = null; }); go('#/workout'); }
    return;
  }
  let mode = 'drop';
  if (done < all.length) {
    const v = await choose(`${all.length - done} set(s) niet afgevinkt`, 'Wat wil je met deze sets doen?', [
      { label: 'Niet-afgevinkte sets weglaten', value: 'drop', style: 'btn-primary' },
      { label: 'Alles als voltooid markeren', value: 'complete' },
      { label: 'Terug naar training', value: '' },
    ]);
    if (!v) return;
    mode = v;
  }

  const w = structuredClone(a);
  w.finishedAt = Date.now();
  delete w.rest;
  delete w.cur;
  w.exercises = w.exercises.map(({ rec, adjusted, ...e }) => ({
    ...e,
    sets: e.sets
      .map((x) => (mode === 'complete' && !x.done && x.reps != null ? { ...x, done: true } : x))
      .filter((x) => x.done),
  })).filter((e) => e.sets.length);
  w.prs = workoutPrs(w, getState().workouts);

  cancelRestPush();
  update((s) => { s.workouts.push(w); s.active = null; });

  // A light week must not end up in the template: next week goes on with the normal weights and sets.
  const tpl = !w.light && w.templateId && getState().templates.find((t) => t.id === w.templateId);
  if (tpl) {
    const v = await choose('Template bijwerken?', `"${tpl.name}" bijwerken met de oefeningen, sets en gewichten van vandaag? Je doel-reps blijven staan.`, [
      { label: 'Bijwerken', value: 'yes', style: 'btn-primary' },
      { label: 'Niet bijwerken', value: '' },
    ]);
    if (v === 'yes') {
      update((s) => {
        const t = s.templates.find((x) => x.id === w.templateId);
        const toTpl = (e) => ({
          exerciseId: e.exerciseId,
          restSec: e.restSec,
          ...(e.repRange ? { repRange: e.repRange } : {}),
          sets: e.sets.map((x) => ({ kg: x.kg, reps: x.target?.reps ?? x.reps, ...(x.warmup ? { warmup: true } : {}) })),
        });
        // Update performed exercises in place; skipped ones stay as they were; new ones are appended.
        const done = new Map(w.exercises.map((e) => [e.exerciseId, e]));
        t.exercises = t.exercises.map((te) => {
          const e = done.get(te.exerciseId);
          if (!e) return te;
          done.delete(te.exerciseId);
          return toTpl(e);
        }).concat([...done.values()].map(toTpl));
        t.updatedAt = Date.now();
      });
    }
  }
  showSummary(w);
}

/** FireRed-style EXP / level-up / evolution sequence after a workout. */
async function playGains(w) {
  const g = workoutGains(w.id) || { weekGoal: false, monsters: [] };
  const earned = newBadges(w.id);
  if (!g.monsters.length && !earned.length) return;
  const nicks = getState().profile.monsterNames || {};
  const sound = getState().settings.sound;
  const stage = (m, form, lvl, into, needed, extra = '') => `
    <div class="gain-card ${extra}">
      <div class="gain-sprite">${monsterSprite(m, form, 128, 'sprite')}</div>
      <div class="gain-info"><div class="row-between"><b>${esc(monsterName(m, form, nicks))}</b><b>Lv${lvl}</b></div>
      ${expBar(into, needed)}</div>
    </div>`;
  const steps = [];
  if (g.weekGoal) {
    steps.push({ text: `Weekdoel gehaald! Je hele team krijgt ${XP.weekGoal} EXP. extra!`, stage: '<div class="gain-banner">★ WEEKDOEL ★</div>', onShow: () => sound && sfx('levelup') });
  }
  for (const r of g.monsters) {
    const { before: b, after: a } = r;
    const name = monsterName(r.muscle, b.form, nicks);
    steps.push({
      text: `${name} kreeg ${r.gained} EXP. punten!`,
      stage: stage(r.muscle, b.form, b.level, b.into, b.needed),
      onShow: (el) => {
        const bar = el.querySelector('.exp-bar > i');
        if (!bar) return;
        bar.style.width = r.leveledUp ? '100%' : `${pct(a.into, a.needed)}%`;
        if (sound) sfx('xp');
      },
    });
    if (r.leveledUp) {
      steps.push({
        text: `${name} is gegroeid naar Lv${a.level}!`,
        stage: stage(r.muscle, b.form, a.level, a.into, a.needed),
        onShow: () => sound && sfx('levelup'),
      });
    }
    if (r.evolved) {
      const newName = monsterName(r.muscle, a.form, nicks);
      steps.push({ text: `Wat? ${name} evolueert!`, stage: stage(r.muscle, b.form, a.level, a.into, a.needed, 'evolving') });
      steps.push({
        text: `Gefeliciteerd! ${name} is geëvolueerd tot ${newName}!`,
        stage: `<div class="evolve-flash"></div>${stage(r.muscle, a.form, a.level, a.into, a.needed)}`,
        onShow: () => sound && sfx('evolve'),
      });
    }
  }
  for (const b of earned) {
    steps.push({
      text: `Gefeliciteerd! Je hebt de ${b.name.toUpperCase()}-BADGE verdiend! ${b.desc}`,
      stage: `<div class="gain-card badge-gain">${badgeSvg(b.id, true, 128)}<div class="gain-banner">★ NIEUWE BADGE ★</div></div>`,
      onShow: () => sound && sfx('levelup'),
    });
  }
  await dialogSequence(steps);
}

const MARKS = { up: ['▲', 'Beter'], same: ['=', 'Gelijk'], down: ['▼', 'Minder'], easy: ['~', 'Bewust lichter'], new: ['★', 'Nieuw'] };

function compareRow(r) {
  const [mark, label] = MARKS[r.kind];
  return `<li class="sum-row is-${r.kind}">
    <span class="sum-mark" role="img" aria-label="${label}">${mark}</span>
    <span class="sum-main"><span class="sum-name">${esc(getExercise(r.id).name)}</span>
      <span class="sum-sets">${setText(r.best)} <span class="sum-diff">(${r.diff})</span></span></span>
    ${r.pr ? `<span class="pr-badge">${icon('trophy')} Record</span>` : ''}
  </li>`;
}

async function showSummary(w) {
  await playGains(w);
  const rows = compareWorkout(w);
  const { rows: volume, tips } = volumeReport(0, getState(), w.startedAt);
  const { result } = sheetPromise(`
    <div class="summary">
      <h3 class="sheet-title">Training voltooid!</h3>
      <p class="muted">${esc(w.name)} · ${fmtDate(w.startedAt, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div class="stat-grid stat-grid-3">
        <div class="stat"><div class="stat-label">Duur</div><div class="stat-val">${fmtDuration(w.finishedAt - w.startedAt)}</div></div>
        <div class="stat"><div class="stat-label">Volume</div><div class="stat-val">${fmtVolume(workoutVolume(w))}</div></div>
        <div class="stat"><div class="stat-label">Sets</div><div class="stat-val">${workoutSetCount(w)}</div></div>
      </div>
      ${rows.length ? `<h4 class="sum-title">Vergeleken met vorige keer</h4><ul class="sum-list">${rows.map(compareRow).join('')}</ul>` : ''}
      <h4 class="sum-title">Sets deze week</h4>
      ${volumeRows(volume)}
      <div class="dialog-box vol-tip">${esc(tips[0])}</div>
      <div class="sheet-actions">
        <button class="btn btn-primary btn-block" data-action="sheet-resolve" data-value="detail">Bekijk details</button>
        <button class="btn btn-secondary btn-block" data-action="sheet-resolve" data-value="">Sluiten</button>
      </div>
    </div>`);
  const v = await result;
  go(v === 'detail' ? `#/history/${w.id}` : '#/workout');
}

on({
  'wo-name': (el) => update((s) => { s.active.name = el.value; }, { silent: true }),
  'wo-set': (el) => {
    const { ex, set } = ix(el);
    const v = num(el.value);
    update((s) => {
      const st = s.active.exercises[ex].sets[set];
      st[el.dataset.field] = el.dataset.field === 'reps' && v != null ? Math.round(v) : v;
    }, { silent: true });
  },
  'wo-check': (el) => {
    unlockAudio();
    unlockSound();
    const { ex, set } = ix(el);
    const a = getState().active;
    const we = a.exercises[ex];
    const st = we.sets[set];
    const rect = el.getBoundingClientRect();
    if (!st.done) {
      const prev = exerciseSessions(we.exerciseId).find((x) => x.workoutId !== a.id)?.sets[set];
      const reps = st.reps ?? prev?.reps ?? st.target?.reps;
      if (reps == null) { toast('Vul eerst het aantal reps in'); return; }
      update((s) => {
        const t = s.active.exercises[ex].sets[set];
        t.reps = reps;
        if (t.kg == null && prev?.kg) t.kg = prev.kg;
        t.done = true;
        rirAsk = !t.warmup && s.settings.askRir !== false ? { ex, set } : null;
        s.active.rest = we.restSec > 0 ? { endsAt: Date.now() + we.restSec * 1000, total: we.restSec, ex } : null;
      });
      if (navigator.vibrate) navigator.vibrate(30);
      const rest = getState().active.rest;
      if (rest) { const t = restPushText(getState().active, ex); scheduleRestPush(rest.endsAt, t.title, t.body); }
      let p = null;
      if (!st.warmup) {
        p = setXpPreview(we.exerciseId);
        if (p) {
          xpPop(rect, p.capped ? 'MAX deze week' : `+${p.xp} EXP.`);
          if (p.xp && getState().settings.sound) sfx('xp');
        }
      }
      pick = null;
      say = { ex, html: checkLine(ex, set, p) };
      rerender();
    } else {
      rirAsk = null;
      pick = { ex, set };
      say = null;
      update((s) => { const t = s.active.exercises[ex].sets[set]; t.done = false; delete t.rir; });
    }
  },
  'wo-pick': (el) => {
    const { ex, set } = ix(el);
    pick = { ex, set };
    rerender();
  },
  'wo-go': (el) => goExercise(Number(el.dataset.i)),
  'wo-step': (el) => {
    const { ex, set } = ix(el);
    const field = el.dataset.field;
    const d = Number(el.dataset.d);
    update((s) => {
      const we = s.active.exercises[ex];
      const t = we.sets[set];
      if (field === 'kg') {
        const prev = exerciseSessions(we.exerciseId).find((x) => x.workoutId !== s.active.id)?.sets[set];
        const base = t.kg ?? t.target?.kg ?? prev?.kg ?? 0;
        const inc = incrementFor(getExercise(we.exerciseId), base) || 2.5;
        t.kg = Math.max(0, Math.round((base + d * inc) * 100) / 100);
      } else {
        const base = t.reps ?? t.target?.reps ?? 0;
        t.reps = Math.max(0, base + d);
      }
    });
  },
  'wo-rir': (el) => {
    const { ex, set } = ix(el);
    const v = el.dataset.v === '' ? null : Number(el.dataset.v);
    rirAsk = null;
    update((s) => {
      const t = s.active.exercises[ex].sets[set];
      if (v == null) delete t.rir; else t.rir = v;
    });
  },
  'wo-adjust': (el) => {
    const ex = Number(el.dataset.ex);
    const adj = adjustment(getState().active.exercises[ex]);
    if (!adj) return;
    // The other open sets move by the same amount, so a pyramid keeps its shape. Targets stay: they judge the session.
    const dKg = adj.kg != null && adj.next.kg != null ? adj.kg - adj.next.kg : 0;
    pick = null; rirAsk = null;
    update((s) => {
      const we = s.active.exercises[ex];
      we.adjusted = true;
      we.sets.forEach((t, i) => {
        if (i < adj.set || t.done || t.warmup) return;
        if (dKg && t.kg) t.kg = Math.max(0, Math.round((t.kg + dKg) * 100) / 100);
        if (!dKg) t.reps = adj.reps;
      });
    });
    const rest = getState().active.rest;
    if (rest) { const t = restPushText(getState().active, ex); scheduleRestPush(rest.endsAt, t.title, t.body); }
  },
  'wo-note': (el) => editNote(getState().active.exercises[Number(el.dataset.ex)].exerciseId),
  'wo-set-menu': async (el) => {
    const { ex, set } = ix(el);
    const st = getState().active.exercises[ex].sets[set];
    const v = await choose(`Set ${setLabel(getState().active.exercises[ex].sets, set)}`, null, [
      { label: st.warmup ? 'Markeer als werkset' : 'Markeer als warming-up', value: 'warm', icon: 'flame' },
      { label: 'Set verwijderen', value: 'del', icon: 'trash', style: 'btn-danger-soft' },
      { label: 'Annuleren', value: '' },
    ]);
    if (v === 'warm') update((s) => { const t = s.active.exercises[ex].sets[set]; t.warmup = !t.warmup; });
    if (v === 'del') { pick = null; rirAsk = null; update((s) => { s.active.exercises[ex].sets.splice(set, 1); }); }
  },
  'wo-plates': (el) => {
    const { ex, set } = ix(el);
    const we = getState().active.exercises[ex];
    openPlates(we.exerciseId, we.sets[set]?.kg);
  },
  'wo-add-set': (el) => {
    const ex = Number(el.dataset.ex);
    update((s) => {
      const sets = s.active.exercises[ex].sets;
      const last = sets.at(-1);
      sets.push({ id: uid(), kg: last?.kg ?? null, reps: last?.reps ?? null, done: false, warmup: false, target: { ...(last?.target || { kg: null, reps: 10 }) } });
    });
  },
  'wo-apply-rec': (el) => {
    const ex = Number(el.dataset.ex);
    update((s) => {
      const we = s.active.exercises[ex];
      we.sets.forEach((st, i) => {
        const r = we.rec.sets[i];
        if (r && !st.done && !st.warmup) { st.kg = r.kg; st.reps = r.reps; }
      });
    });
  },
  'wo-rest': async (el) => {
    const ex = Number(el.dataset.ex);
    const v = await pickRest(getState().active.exercises[ex].restSec);
    if (v != null) update((s) => { s.active.exercises[ex].restSec = v; });
  },
  'wo-ex-menu': async (el) => {
    const i = Number(el.dataset.ex);
    const we = getState().active.exercises[i];
    const v = await choose(getExercise(we.exerciseId).name, null, [
      { label: 'Progressie bekijken', value: 'view', icon: 'trendUp' },
      { label: exerciseNote(we.exerciseId) ? 'Notitie bewerken' : 'Notitie toevoegen', value: 'note', icon: 'edit' },
      { label: 'Omhoog', value: 'up', icon: 'up' },
      { label: 'Omlaag', value: 'down', icon: 'down' },
      { label: 'Oefening verwijderen', value: 'del', icon: 'trash', style: 'btn-danger-soft' },
      { label: 'Annuleren', value: '' },
    ]);
    if (v === 'view') return go(`#/exercise/${we.exerciseId}`);
    if (v === 'note') return editNote(we.exerciseId);
    if (!v) return;
    pick = null; say = null; rirAsk = null;
    update((s) => {
      const list = s.active.exercises;
      if (v === 'up' && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; s.active.cur = i - 1; }
      if (v === 'down' && i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; s.active.cur = i + 1; }
      if (v === 'del') { list.splice(i, 1); s.active.cur = Math.min(i, list.length - 1); }
    });
  },
  'wo-add-ex': async () => {
    const id = await pickExercise();
    if (!id) return;
    const we = buildExercise(id, plannedSetsFor(id), null, repRangeFor(id));
    pick = null; say = null; rirAsk = null;
    update((s) => { s.active.exercises.push(we); s.active.cur = s.active.exercises.length - 1; });
  },
  'wo-finish': () => finishWorkout(),
  'wo-cancel': async () => {
    const a = getState().active;
    const done = a ? a.exercises.flatMap((e) => e.sets).filter((x) => x.done).length : 0;
    const text = done
      ? `Je hebt al ${done} set(s) afgevinkt. Bij annuleren wordt niets opgeslagen en krijg je geen EXP.`
      : 'Per ongeluk gestart? Er wordt niets opgeslagen.';
    const v = await choose('Training annuleren?', text, [
      { label: 'Ja, annuleren', value: 'yes', style: 'btn-danger' },
      { label: 'Doorgaan met trainen', value: '' },
    ]);
    if (v === 'yes') { cancelRestPush(); update((s) => { s.active = null; }); toast('Training geannuleerd'); go('#/workout'); }
  },
  'rest-adj': (el) => {
    update((s) => {
      const r = s.active?.rest;
      if (!r) return;
      const d = Number(el.dataset.d);
      r.endsAt += d * 1000;
      r.total = Math.max(1, r.total + d);
      if (r.endsAt <= Date.now()) s.active.rest = null;
    });
    const r = getState().active?.rest;
    if (r) moveRestPush(r.endsAt); else cancelRestPush();
  },
  'rest-skip': () => { cancelRestPush(); update((s) => { if (s.active) s.active.rest = null; }); },
});
