// Weight recommendation engine. Rules are documented in docs/TRAINING_PRINCIPLES.md.

// [upper body, lower body] increment in kg
const BASE_INC = {
  barbell: [2.5, 5], smith: [2.5, 5], machine: [2.5, 5], cable: [2.5, 2.5],
  dumbbell: [2, 2], kettlebell: [4, 4], bodyweight: [2.5, 2.5], other: [2.5, 2.5],
};
const ROUND = {
  barbell: 1.25, smith: 1.25, machine: 1.25, cable: 1.25,
  dumbbell: 1, kettlebell: 2, bodyweight: 1.25, other: 0.5,
};
const DELOAD_AFTER = 3; // consecutive missed sessions at the same top weight
const DAY = 86400000;
const BREAK_DAYS = 21; // this long without the exercise → start lighter and build up fast
const LONG_BREAK_DAYS = 42;

const r2 = (v) => Math.round(v * 100) / 100;
export const roundTo = (v, step) => r2(Math.round(v / step) * step);
const fmt = (v) => String(r2(v));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function e1rm(kg, reps) {
  if (!kg || !reps) return 0;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

export function incrementFor(ex, topKg) {
  if (ex.increment) return ex.increment;
  const [up, low] = BASE_INC[ex.equipment] || BASE_INC.other;
  let inc = ex.lower ? low : up;
  if (ex.equipment !== 'dumbbell' && ex.equipment !== 'kettlebell' && topKg > 0) {
    const step = ROUND[ex.equipment] || 0.5;
    const cap = Math.max(step, Math.floor((topKg * 0.1) / step) * step);
    inc = Math.min(inc, cap);
  }
  return r2(inc);
}

export const workingSets = (sets) => sets.filter((s) => s.done && !s.warmup);
const targetReps = (s) => s?.target?.reps ?? s?.reps ?? 0;
const topKg = (session) => Math.max(0, ...workingSets(session.sets).map((s) => s.kg || 0));
/** Average RIR (reps in reserve, 3 = "3+") of the sets that have one; null when none recorded. */
const avgRir = (sets) => {
  const v = sets.map((s) => s.rir).filter((r) => r != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/** Double step for an "easy" session, but never more than 15% of the weight (small cable/dumbbell weights). */
const bigStep = (ex, top, delta) => (!ex.increment && delta * 2 <= top * 0.15 ? r2(delta * 2) : delta);

/** `kg` times `factor`, rounded, and always really lighter (rounding would keep 5 kg at 5 kg). */
function lighter(kg, factor, step) {
  const v = roundTo(kg * factor, step);
  return v < kg ? v : Math.max(step, r2(kg - step));
}

/** Top weight from before a recent break (last 4 sessions) that is not reached again yet, else 0. */
function rebuildTo(sessions) {
  for (let i = 0; i < Math.min(3, sessions.length - 1); i++) {
    if (sessions[i].date - sessions[i + 1].date >= BREAK_DAYS * DAY) {
      const old = topKg(sessions[i + 1]);
      return topKg(sessions[0]) < old ? old : 0;
    }
  }
  return 0;
}

/** Step while building up again: half of the way back, at least a normal step. */
function rebuildStep(ex, top, old) {
  const step = ROUND[ex.equipment] || 0.5;
  return Math.max(incrementFor(ex, top), Math.min(r2(old - top), roundTo((old - top) / 2, step)));
}

const totalReps = (session) => workingSets(session.sets).reduce((a, s) => a + (s.reps || 0), 0);
const setsShort = (session) => {
  const n = workingSets(session.sets).length;
  return n < (session.targetSets || n) ? `Je deed ${n} van de ${session.targetSets} sets.` : '';
};

/**
 * Lighter on purpose: a planned light week, or the first session after a break. Null when neither applies.
 * Weights are based on the last normal session.
 */
function recommendLighter(ex, sessions, planned, range, { now, light, lastDate }) {
  const days = Math.floor((now - lastDate) / DAY);
  if (!light && days < BREAK_DAYS) return null;
  const factor = days >= LONG_BREAK_DAYS ? 0.8 : 0.9;
  const weeks = Math.floor(days / 7);
  const lastW = workingSets(sessions[0].sets);
  if (!lastW.length) return null;
  const bodyweight = topKg(sessions[0]) === 0;
  const pct = `−${Math.round((1 - factor) * 100)}%`;
  const step = ROUND[ex.equipment] || 0.5;
  let wi = 0;
  const sets = planned.map((p) => {
    if (p.warmup) return { kg: p.kg, reps: p.reps, warmup: true };
    const base = lastW[Math.min(wi++, lastW.length - 1)];
    if (bodyweight) return { kg: null, reps: Math.max(range?.min || 1, Math.round((base.reps || 1) * factor)), warmup: false };
    return { kg: base.kg ? lighter(base.kg, factor, step) : base.kg ?? p.kg ?? null, reps: range?.min ?? p.reps ?? (targetReps(base) || 10), warmup: false };
  });
  return {
    type: 'deload',
    title: light ? `Lichte week ${pct}` : `Rustig terug ${pct}`,
    message: light
      ? 'Lichte week: minder gewicht en minder sets. Hou overal 3+ reps over, volgende week ga je weer door.'
      : `${weeks} weken niet gedaan. Begin lichter; haal je alles, dan bouw ik je snel weer op.`,
    delta: 0, range, sets,
  };
}

/** Expected reps at `kg`, from a set of `reps` with `rir` reps left at `fromKg` (Epley). */
const repsAt = (kg, fromKg, reps, rir) => 30 * (e1rm(fromKg, reps + rir) / kg - 1);

/**
 * Adjustment for the next set of the running workout, from the set just done. Null = keep the plan.
 * - far below the target (< 80%) and not stopped early → at most 10% lighter;
 * - target reached with 3+ reps left → one step heavier if the reps stay reachable, else 2 reps more.
 * @param done  { kg, reps, rir, target }   @param next  { kg, reps, target }
 * @param canGoUp  false when the session is light on purpose
 * @returns {{dir:'up'|'down', kg, reps}|null}
 */
export function adjustNext(ex, done, next, range = null, canGoUp = true) {
  range = validRange(range);
  const floor = range?.min ?? done.target?.reps;
  if (!floor || !done.reps) return null;
  const nextReps = next.reps ?? next.target?.reps ?? floor;

  if (done.reps < floor * 0.8 && !(done.rir >= 3)) {
    if (!done.kg || !next.kg) return null;
    const step = ROUND[ex.equipment] || 0.5;
    const ideal = e1rm(done.kg, done.reps) / (1 + (floor + 1) / 30); // 1 rep left
    const kg = lighter(done.kg, Math.max(0.9, Math.min(0.975, ideal / done.kg)), step);
    return kg < next.kg ? { dir: 'down', kg, reps: nextReps } : null;
  }

  if (canGoUp && done.rir >= 3 && done.reps >= (done.target?.reps ?? floor)) {
    if (done.kg && next.kg) {
      if (next.kg > done.kg) return null; // the plan already goes up (pyramid, or adjusted)
      const inc = incrementFor(ex, next.kg);
      const steps = !ex.increment && inc === 5 ? [5, 2.5] : [inc]; // legs: 5 kg can be too much within one workout
      const kg = steps.map((d) => r2(next.kg + d)).find((v) => repsAt(v, done.kg, done.reps, 3) >= floor);
      if (kg) return { dir: 'up', kg, reps: nextReps };
    }
    const reps = Math.min(done.reps + 2, range?.max ?? Infinity);
    return reps > nextReps ? { dir: 'up', kg: next.kg ?? null, reps } : null;
  }
  return null;
}

/** A rep range {min, max} or null. */
export const validRange = (r) => (r && r.min > 0 && r.max >= r.min ? r : null);

/** The session reached its own targets (all planned working sets, each at its target reps). Used by XP too. */
export function sessionHit(session) {
  const w = workingSets(session.sets);
  if (!w.length) return false;
  const need = session.targetSets || w.length;
  return w.length >= need && w.every((s) => (s.reps || 0) >= targetReps(s));
}

/** Range mode: every planned working set reached the top of the range. */
function rangeTopped(session, range) {
  const w = workingSets(session.sets);
  const need = session.targetSets || w.length;
  return w.length > 0 && w.length >= need && w.every((s) => (s.reps || 0) >= range.max);
}

/** A set fell below the bottom of the range / below its target. Skipped sets are not a failure (see setsShort). */
const rangeMissed = (session, range) => workingSets(session.sets).some((s) => (s.reps || 0) < range.min);
const targetMissed = (session) => workingSets(session.sets).some((s) => (s.reps || 0) < targetReps(s));

/**
 * @param ex        exercise (equipment, lower, increment)
 * @param sessions  previous sessions of this exercise, newest first
 * @param planned   planned sets [{kg, reps, warmup}] (template)
 *                  ({ sets, targetSets, date, light }); sessions of a light week are only used for the date
 * @param range     optional rep range {min, max} → double progression (reps first, then weight)
 * @param opts      { now, light } light = this is a session in a planned light week
 * @returns {{type:'new'|'increase'|'reps'|'hold'|'deload', title, message, delta, range, sets:[{kg, reps, warmup}]}}
 */
export function recommend(ex, sessions, planned, range = null, { now = Date.now(), light = false } = {}) {
  planned = planned?.length ? planned : [{ kg: null, reps: 10 }, { kg: null, reps: 10 }, { kg: null, reps: 10 }];
  range = validRange(range);
  const lastDate = sessions[0]?.date;
  const normal = sessions.filter((s) => !s.light);
  if (normal.length) sessions = normal;
  if (sessions.length) {
    const easy = recommendLighter(ex, sessions, planned, range, { now, light, lastDate });
    if (easy) return easy;
  }
  if (range) return recommendRange(ex, sessions, planned, range);

  if (!sessions.length) {
    return {
      type: 'new',
      title: 'Eerste sessie',
      message: 'Kies een gewicht waarbij je nog 1–2 reps over hebt. Daarna bepaal ik de stappen.',
      delta: 0,
      range: null,
      sets: planned.map((p) => ({ kg: p.kg, reps: p.reps, warmup: !!p.warmup })),
    };
  }

  const last = sessions[0];
  const lastW = workingSets(last.sets);
  const top = topKg(last);
  const bodyweight = top === 0;
  const hit = sessionHit(last);
  const rir = avgRir(lastW);

  let type, title, message, delta = 0;
  if (hit) {
    type = 'increase';
    if (bodyweight) {
      const maxReps = Math.max(...lastW.map((s) => s.reps || 0));
      title = '+1 rep per set';
      message = maxReps >= 15
        ? 'Je zit op 15+ reps. Tijd om gewicht toe te voegen (bv. 2.5–5 kg) en terug naar 8 reps.'
        : 'Alle sets gehaald. Probeer per set 1 rep meer.';
    } else {
      const old = rebuildTo(sessions);
      const surplus = Math.min(...lastW.map((s) => (s.reps || 0) - targetReps(s)));
      const easy = surplus >= 3 || (rir != null && rir >= 3);
      delta = incrementFor(ex, top);
      if (easy) delta = bigStep(ex, top, delta);
      if (old) delta = Math.max(delta, rebuildStep(ex, top, old));
      title = `+${fmt(delta)} kg`;
      if (old) message = `Goed terug na je pauze. In grotere stappen naar je oude ${fmt(old)} kg.`;
      else if (surplus >= 3) message = `Ruim gehaald (${surplus}+ reps over op elke set). Grotere stap omhoog.`;
      else if (rir != null && rir >= 3) message = 'Alle reps gehaald met 3+ reps over. Grotere stap omhoog.';
      else if (rir === 0) message = 'Gehaald, maar tot het gaatje. Kleine stap omhoog; houd 1–2 reps over voor herstel.';
      else message = 'Alle sets en reps gehaald vorige keer. Tijd voor meer gewicht.';
    }
  } else {
    let streak = 0;
    for (const s of sessions) {
      if (targetMissed(s) && topKg(s) === top) streak++;
      else break;
    }
    if (streak >= DELOAD_AFTER && !bodyweight) {
      type = 'deload';
      title = 'Deload −10%';
      message = `${streak}× achter elkaar niet gehaald op ${fmt(top)} kg. Even terug en sterker opbouwen.`;
    } else {
      type = 'hold';
      const done = lastW.reduce((a, s) => a + (s.reps || 0), 0);
      const goal = lastW.reduce((a, s) => a + targetReps(s), 0) || 1;
      title = 'Zelfde gewicht';
      const short = setsShort(last);
      message = short && !targetMissed(last)
        ? `${short} De reps waren goed: zelfde gewicht, nu alle sets.`
        : done / goal >= 0.9
          ? 'Bijna alle reps gehaald. Zelfde gewicht, pak nu álle reps.'
          : 'Nog niet alle reps gehaald. Zelfde gewicht, focus op techniek en volle reps.';
    }
  }

  const step = ROUND[ex.equipment] || 0.5;
  let wi = 0;
  const sets = planned.map((p) => {
    if (p.warmup) return { kg: p.kg, reps: p.reps, warmup: true };
    const base = lastW.length ? lastW[Math.min(wi, lastW.length - 1)] : null;
    wi++;
    const baseKg = base?.kg ?? p.kg;
    const goalReps = p.reps ?? (targetReps(base) || 10);
    let kg = baseKg;
    let reps = goalReps;
    if (baseKg) {
      if (type === 'increase') kg = r2(baseKg + delta);
      if (type === 'deload') kg = lighter(baseKg, 0.9, step);
    }
    if (bodyweight) reps = type === 'increase' ? (base?.reps ?? goalReps) + 1 : Math.max(goalReps, targetReps(base));
    return { kg: kg ?? null, reps, warmup: false };
  });

  return { type, title, message, delta, range: null, sets };
}

/** Double progression inside a rep range: add reps until every set hits `max`, then add weight and go back to `min`. */
function recommendRange(ex, sessions, planned, range) {
  const { min, max } = range;
  if (!sessions.length) {
    return {
      type: 'new',
      title: 'Eerste sessie',
      message: `Kies een gewicht waarmee je ${min}–${max} reps haalt met nog 1–2 reps over.`,
      delta: 0,
      range,
      sets: planned.map((p) => ({ kg: p.kg, reps: p.warmup ? p.reps : clamp(p.reps ?? min, min, max), warmup: !!p.warmup })),
    };
  }

  const last = sessions[0];
  const lastW = workingSets(last.sets);
  const top = topKg(last);
  const bodyweight = top === 0;
  const rir = avgRir(lastW);

  let type, title, message, delta = 0, bump = 1;
  const old = rebuildTo(sessions);
  if (old && sessionHit(last) && !rangeMissed(last, range)) {
    type = 'increase';
    delta = rebuildStep(ex, top, old);
    title = `+${fmt(delta)} kg · ${min} reps`;
    message = `Goed terug na je pauze. In grotere stappen naar je oude ${fmt(old)} kg.`;
  } else if (rangeTopped(last, range)) {
    type = 'increase';
    if (bodyweight) {
      title = 'Bovenkant bereikt';
      message = `Alle sets op ${max} reps. Voeg gewicht toe (bv. 2.5–5 kg) en begin weer op ${min} reps.`;
    } else {
      delta = incrementFor(ex, top);
      if (rir != null && rir >= 3) delta = bigStep(ex, top, delta);
      title = `+${fmt(delta)} kg · ${min} reps`;
      message = rir != null && rir >= 3
        ? `Alle sets op ${max} reps met 3+ reps over. Grotere stap omhoog, terug naar ${min} reps.`
        : `Alle sets op ${max} reps gehaald. Meer gewicht en terug naar ${min} reps.`;
    }
  } else if (rangeMissed(last, range)) {
    let streak = 0;
    for (const s of sessions) {
      if (rangeMissed(s, range) && topKg(s) === top) streak++;
      else break;
    }
    if (streak >= DELOAD_AFTER && !bodyweight) {
      type = 'deload';
      title = 'Deload −10%';
      message = `${streak}× onder de ${min} reps op ${fmt(top)} kg. Even terug en sterker opbouwen.`;
    } else {
      type = 'hold';
      title = `Zelfde gewicht · ${min}+ reps`;
      message = `Niet elke set haalde ${min} reps. Zelfde gewicht, eerst alle sets binnen ${min}–${max} reps.`;
    }
  } else if (setsShort(last)) {
    type = 'hold';
    bump = 0;
    title = 'Zelfde gewicht, alle sets';
    message = `${setsShort(last)} De reps waren goed: zelfde gewicht en reps, nu alle sets.`;
  } else if (rir === 0 && !(sessions[1] && topKg(sessions[1]) === top && totalReps(sessions[1]) === totalReps(last))) {
    // To failure on every set: repeat it once with something left. Done that already → go on.
    type = 'hold';
    bump = 0;
    title = 'Zelfde gewicht en reps';
    message = 'Vorige keer alles tot het gaatje. Doe hetzelfde nog een keer, liefst met 1 rep over. Daarna weer omhoog.';
  } else {
    type = 'reps';
    bump = rir != null && rir >= 3 ? 2 : 1;
    title = `+${bump} rep${bump > 1 ? 's' : ''} per set`;
    message = bump > 1
      ? `Ruim binnen ${min}–${max} reps met 3+ reps over. Zelfde gewicht, 2 reps meer per set.`
      : `Zelfde gewicht, probeer per set 1 rep meer (doel: ${max} reps op alle sets).`;
  }

  const step = ROUND[ex.equipment] || 0.5;
  let wi = 0;
  const sets = planned.map((p) => {
    if (p.warmup) return { kg: p.kg, reps: p.reps, warmup: true };
    const base = lastW.length ? lastW[Math.min(wi, lastW.length - 1)] : null;
    wi++;
    const baseKg = base?.kg ?? p.kg;
    let kg = baseKg;
    let reps = min;
    if (type === 'increase') {
      if (baseKg) kg = r2(baseKg + delta);
      reps = bodyweight ? max : min;
    } else if (type === 'deload') {
      if (baseKg) kg = lighter(baseKg, 0.9, step);
    } else if (type === 'reps' || !bump) {
      reps = clamp((base?.reps ?? min) + bump, min, max);
    }
    return { kg: kg ?? null, reps, warmup: false };
  });

  return { type, title, message, delta, range, sets };
}
