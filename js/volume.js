// Weekly volume per muscle group: hard working sets per week, the main volume measure for hypertrophy.
// Rules: docs/TRAINING_PRINCIPLES.md (primary muscle 1 set, secondary muscle 0.5 set, warm-ups don't count).
import { getState, getExercise, allExercises, update } from './store.js';
import { isLightWeek } from './coach.js';
import { localISO } from './nutrition.js';
import { workingSets } from './progression.js';
import { startOfWeek } from './ui.js';
import { TEAM } from './game/xp.js';

const WEEK = 7 * 86400000;

/** Weekly working-set targets [min, max] per muscle group. */
export const TARGETS = {
  Borst: [10, 20], Rug: [10, 20], Schouders: [10, 20], Armen: [10, 20], Benen: [10, 20], Core: [6, 12],
};

const zero = () => Object.fromEntries(TEAM.map((m) => [m, 0]));

function addExercise(out, e) {
  const n = workingSets(e.sets || []).length;
  if (!n) return;
  const ex = getExercise(e.exerciseId);
  if (ex.muscle in out) out[ex.muscle] += n;
  if (ex.secondary && ex.secondary !== ex.muscle && ex.secondary in out) out[ex.secondary] += n / 2;
}

/** Sets per muscle in the week starting at `weekStart` (finished workouts + the running workout). */
export function weekSets(weekStart, state = getState()) {
  const out = zero();
  const end = weekStart + WEEK;
  for (const w of state.workouts) {
    if (w.startedAt >= weekStart && w.startedAt < end) w.exercises.forEach((e) => addExercise(out, e));
  }
  const a = state.active;
  if (a && a.startedAt >= weekStart && a.startedAt < end) a.exercises.forEach((e) => addExercise(out, e));
  return out;
}

/** The exercise with this primary muscle that the user does most, else the first one in the library. */
function suggestExercise(muscle, state) {
  const counts = new Map();
  for (const w of state.workouts) {
    for (const e of w.exercises) {
      if (getExercise(e.exerciseId).muscle === muscle) counts.set(e.exerciseId, (counts.get(e.exerciseId) || 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? getExercise(best[0]) : allExercises().find((x) => x.muscle === muscle);
}

const fmt = (n) => String(Math.round(n * 2) / 2).replace('.', ',');

/**
 * Volume per muscle for this week (`weeksAgo` = 0) or an earlier week, plus at most 2 trainer tips.
 * rows: [{ muscle, sets, min, max, status: 'low' | 'ok' | 'high' }]
 */
export function volumeReport(weeksAgo = 0, state = getState(), now = Date.now()) {
  const start = startOfWeek(now) - weeksAgo * WEEK;
  const sets = weekSets(start, state);
  const rows = TEAM.map((muscle) => {
    const [min, max] = TARGETS[muscle];
    const v = sets[muscle];
    return { muscle, sets: v, min, max, status: v < min ? 'low' : v > max ? 'high' : 'ok' };
  });

  const tips = [];
  const day = (new Date(now).getDay() + 6) % 7; // 0 = Monday
  const light = !weeksAgo && isLightWeek(now);
  if (light) tips.push('Lichte week: minder sets is nu precies de bedoeling.');
  const low = !light && rows.filter((r) => r.status === 'low').sort((a, b) => a.sets / a.min - b.sets / b.min)[0];
  if (low) {
    const left = low.min - low.sets;
    const ex = suggestExercise(low.muscle, state)?.name;
    const eg = ex ? ` Bijv. ${ex}.` : '';
    if (weeksAgo) tips.push(`${low.muscle} bleef ${fmt(left)} sets onder het minimum van ${low.min}.`);
    else if (day <= 1) tips.push(`${low.muscle}: deze week nog ${fmt(left)} sets te gaan voor de groeizone.${eg}`);
    else tips.push(`${low.muscle}: nog ${fmt(left)} sets tot je minimum van ${low.min}.${eg}`);
  }
  const high = rows.filter((r) => r.status === 'high').sort((a, b) => b.sets / b.max - a.sets / a.max)[0];
  if (high) tips.push(`${high.muscle} zit boven ${high.max} sets: meer levert weinig extra op, herstel gaat voor.`);
  if (!tips.length) tips.push('Alle spiergroepen in de groeizone. Sterk bezig!');
  return { rows, tips, weekStart: start };
}

// ---------- Schedule: do the templates give every muscle enough sets? ----------
const ADD = 2; // sets at a time: volume goes up slowly
const MAX_PER_EXERCISE = 5;
const MAX_PER_TRAINING = 25;
const PAUSE_DAYS = 14; // after a change (or "Niet nu") no new proposal for that muscle
const working = (te) => te.sets.filter((s) => !s.warmup).length;
const trainingSets = (t) => t.exercises.reduce((n, te) => n + working(te), 0);

/** Sets per muscle in an average week when the templates are done in turn, `weeklyGoal` times a week. */
export function plannedWeekSets(state = getState()) {
  const out = zero();
  const ts = state.templates.filter((t) => t.exercises.length);
  for (const t of ts) {
    for (const te of t.exercises) {
      const ex = getExercise(te.exerciseId);
      if (ex.muscle in out) out[ex.muscle] += working(te);
      if (ex.secondary && ex.secondary !== ex.muscle && ex.secondary in out) out[ex.secondary] += working(te) / 2;
    }
  }
  for (const m of TEAM) out[m] *= ts.length ? (state.settings.weeklyGoal || 3) / ts.length : 0;
  return out;
}

/**
 * One change to the templates for the muscle that is furthest below its minimum, or null.
 * More sets of an exercise that is already in a template, else a new exercise of `ADD` sets.
 * @returns {{muscle, sets, min, templateId, templateName, exerciseId, exerciseName, isNew, add}|null}
 */
export function planProposal(state = getState(), now = Date.now()) {
  if (state.workouts.length < 3 || isLightWeek(now)) return null; // first see how the user trains
  const sets = plannedWeekSets(state);
  const snooze = state.settings.planSnooze || {};
  const low = TEAM.filter((m) => sets[m] < TARGETS[m][0] && !(snooze[m] > localISO(now)))
    .sort((a, b) => sets[a] / TARGETS[a][0] - sets[b] / TARGETS[b][0]);
  for (const muscle of low) {
    const room = state.templates.filter((t) => t.exercises.length && trainingSets(t) + ADD <= MAX_PER_TRAINING);
    const existing = room.flatMap((t) => t.exercises.map((te) => ({ t, te })))
      .filter(({ te }) => getExercise(te.exerciseId).muscle === muscle && working(te) && working(te) + ADD <= MAX_PER_EXERCISE)
      .sort((a, b) => working(a.te) - working(b.te) || trainingSets(a.t) - trainingSets(b.t))[0];
    const exerciseId = existing?.te.exerciseId || suggestExercise(muscle, state)?.id;
    const t = existing?.t || room.filter((x) => !x.exercises.some((te) => te.exerciseId === exerciseId))
      .sort((a, b) => trainingSets(a) - trainingSets(b))[0];
    if (!t || !exerciseId) continue;
    return {
      muscle, sets: sets[muscle], min: TARGETS[muscle][0], templateId: t.id, templateName: t.name,
      exerciseId, exerciseName: getExercise(exerciseId).name, isNew: !existing, add: ADD,
    };
  }
  return null;
}

const pause = (s, muscle, now) => { s.settings.planSnooze = { ...s.settings.planSnooze, [muscle]: localISO(now + PAUSE_DAYS * 86400000) }; };
export const snoozeProposal = (muscle, now = Date.now()) => update((s) => pause(s, muscle, now));

/** Puts the proposal in the template. */
export function applyProposal(p, now = Date.now()) {
  update((s) => {
    const t = s.templates.find((x) => x.id === p.templateId);
    if (!t) return;
    let te = t.exercises.find((x) => x.exerciseId === p.exerciseId);
    if (!te) {
      te = { exerciseId: p.exerciseId, restSec: s.settings.defaultRest, sets: [] };
      t.exercises.push(te);
    }
    const last = te.sets.filter((x) => !x.warmup).at(-1);
    for (let i = 0; i < p.add; i++) te.sets.push({ kg: last?.kg ?? null, reps: last?.reps ?? 10 });
    t.updatedAt = now;
    pause(s, p.muscle, now);
  });
}
