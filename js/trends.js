// Trainer alerts per exercise: going backwards (3 sessions in a row worse) or stalled (no progress in 4 sessions).
// Compared on the best set per session via its e1RM (kg × (1 + reps/30), so 65×8 vs 60×10 is fair), or on max reps
// for bodyweight exercises. The alert text shows the real best sets, not the e1RM. Only exercises trained in the
// last 4 weeks. A session with a set at RIR 3+ (deliberately easy) never counts as going backwards.
import { getExercise, exerciseSessions } from './store.js';
import { workingSets } from './progression.js';
import { bestSet, trainedExercises } from './stats.js';

const RECENT = 28 * 86400000;
const kgTxt = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

function score(sets) {
  const b = bestSet(sets);
  if (!b) return { v: 0, bw: false, set: null };
  const bw = !workingSets(sets).some((s) => s.kg);
  return { v: bw ? b.reps || 0 : b.v, bw, set: b, easy: workingSets(sets).some((s) => s.rir >= 3) };
}

const setTxt = (sc) => (sc.bw ? `${sc.set.reps} reps` : `${kgTxt(sc.set.kg)} kg × ${sc.set.reps}`);

/** Alert for one exercise, or null. kind: 'down' | 'stall'. */
export function exerciseTrend(exerciseId, now = Date.now()) {
  const sessions = exerciseSessions(exerciseId).filter((s) => !s.light); // newest first
  if (sessions.length < 3 || now - sessions[0].date > RECENT) return null;
  const sc = sessions.slice(0, 4).map((s) => score(s.sets));
  const v = sc.map((x) => x.v);
  if (!v[0] || sc.some((x) => x.bw !== sc[0].bw)) return null;
  const name = getExercise(exerciseId).name;
  // Going backwards: each of the last 3 sessions worse than the one before, at least 3% in total,
  // unless one of the worse sessions was deliberately easy (RIR 3+).
  if (v[0] < v[1] && v[1] < v[2] && v[0] <= v[2] * 0.97 && !sc[0].easy && !sc[1].easy) {
    return {
      id: exerciseId, name, kind: 'down',
      text: `${name}: je beste set ging van ${setTxt(sc[2])} naar ${setTxt(sc[0])} (3 sessies op rij minder).`,
      advice: 'Neem een lichtere week (−10%) of check je slaap, eten en herstel.',
    };
  }
  // Stalled: the last 3 sessions not better than the session before them.
  if (v.length >= 4 && Math.max(v[0], v[1], v[2]) <= v[3] * 1.01) {
    return {
      id: exerciseId, name, kind: 'stall',
      text: `${name} staat al 4 sessies stil: 4 sessies terug ${setTxt(sc[3])}, daarna niet beter (laatst ${setTxt(sc[0])}).`,
      advice: 'Probeer een rep-bereik (bv. 8–12) of wissel een paar weken naar een variant.',
    };
  }
  return null;
}

/** All current alerts, going backwards first. */
export function trendAlerts(now = Date.now()) {
  return trainedExercises()
    .map((t) => exerciseTrend(t.id, now))
    .filter(Boolean)
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'down' ? -1 : 1));
}
