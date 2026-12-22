// Compare each exercise of a finished workout with the previous time it was done (summary after a workout).
// Shown as real sets, never as e1RM. Rules: docs/PRODUCT.md "Samenvatting na je training".
import { exerciseSessions } from './store.js';
import { workingSets, validRange } from './progression.js';
import { bestSet, setVolume } from './stats.js';
import { fmtNum } from './ui.js';

const reps = (n) => `${n} rep${n === 1 ? '' : 's'}`;
const moreLess = (n, what) => `${what} ${n > 0 ? 'meer' : 'minder'}`;
const kgDiff = (d) => `${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d))} kg`;
const totalReps = (sets) => sets.reduce((a, s) => a + (s.reps || 0), 0);

export const setText = (s) => (s.kg ? `${fmtNum(s.kg)} kg × ${s.reps}` : reps(s.reps || 0));

/**
 * @param e         exercise of the finished workout ({ sets, repRange })
 * @param prevSets  sets of the previous session, or null
 * @param isPr      the best set is a record
 * @returns {{kind:'new'|'up'|'same'|'down'|'easy', best, diff:string}|null} null = only warm-up sets
 */
export function compareSets(e, prevSets, isPr = false) {
  const now = workingSets(e.sets);
  const best = bestSet(now);
  if (!best) return null;
  const before = workingSets(prevSets || []);
  const prev = bestSet(before);
  if (!prev) return { kind: 'new', best, diff: 'eerste keer' };

  const dKg = Math.round(((best.kg || 0) - (prev.kg || 0)) * 100) / 100;
  const dReps = (best.reps || 0) - (prev.reps || 0);

  // Same best set: the other sets decide.
  if (!dKg && !dReps) {
    const dSets = now.length - before.length;
    if (dSets) return { kind: dSets > 0 ? 'up' : 'same', best, diff: `beste set gelijk, ${moreLess(dSets, `${Math.abs(dSets)} set${Math.abs(dSets) === 1 ? '' : 's'}`)}` };
    const dTotal = totalReps(now) - totalReps(before);
    const d = setVolume(now) - setVolume(before) || dTotal;
    if (Math.abs(d) < 0.01) return { kind: 'same', best, diff: 'gelijk' };
    const diff = Math.sign(dTotal) === Math.sign(d) ? `in totaal ${moreLess(dTotal, reps(Math.abs(dTotal)))}` : `andere sets ${d > 0 ? 'zwaarder' : 'lichter'}`;
    return { kind: d > 0 ? 'up' : 'down', best, diff };
  }

  const diff = [dKg && kgDiff(dKg), dReps && moreLess(dReps, reps(Math.abs(dReps)))].filter(Boolean).join(', ');
  // More weight with fewer reps is exactly what double progression asks for: progress once the target is reached.
  const goal = validRange(e.repRange)?.min ?? best.target?.reps;
  if (isPr || (dKg > 0 && goal && best.reps >= goal)) return { kind: 'up', best, diff };
  const ratio = best.v / prev.v;
  if (ratio > 1.01) return { kind: 'up', best, diff };
  if (best.kg && prev.kg ? ratio >= 0.99 : best.v === prev.v) return { kind: 'same', best, diff: `vrijwel gelijk: ${diff}` };
  // Lighter on purpose: the advice was a lighter weight (deload), or the sets were easy (RIR 3+).
  const planned = Math.max(0, ...now.map((s) => s.target?.kg || 0));
  const deload = planned > 0 && planned < (prev.kg || 0) && best.kg >= planned;
  if (deload || now.some((s) => s.rir >= 3)) return { kind: 'easy', best, diff: `bewust lichter: ${diff}` };
  return { kind: 'down', best, diff };
}

/** One row per exercise of workout `w`: { id, pr, kind, best, diff }. */
export function compareWorkout(w) {
  return w.exercises.map((e) => {
    const prev = exerciseSessions(e.exerciseId)
      .find((x) => x.workoutId !== w.id && x.date < w.startedAt && (!x.light || w.light) && workingSets(x.sets).length);
    const pr = (w.prs || []).includes(e.exerciseId);
    const c = compareSets(e, prev?.sets, pr);
    return c && { id: e.exerciseId, pr, ...c };
  }).filter(Boolean);
}
