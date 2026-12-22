// Trainer decisions around a whole week: the light week (deload) and the advice per exercise that goes with it.
// Rules: docs/TRAINING_PRINCIPLES.md. settings.lightWeek = Monday (YYYY-MM-DD) of the last planned light week.
import { getState, getExercise, exerciseSessions, update } from './store.js';
import { recommend } from './progression.js';
import { weeklyStats } from './stats.js';
import { trendAlerts } from './trends.js';
import { localISO } from './nutrition.js';
import { startOfWeek } from './ui.js';

const DAY = 86400000;
const WEEKS_ON = 8; // trained weeks in a row before a light week is suggested
const REST_WEEKS = 4; // no new suggestion this soon after a light week

const monday = (ts) => localISO(startOfWeek(ts));
const nextMonday = (now) => monday(startOfWeek(now) + 7.5 * DAY);

/** 'now' = this week is a light week, 'planned' = it starts next Monday, else null. */
export function lightWeekStatus(now = Date.now()) {
  const w = getState().settings.lightWeek;
  if (!w) return null;
  if (w === monday(now)) return 'now';
  return w > monday(now) ? 'planned' : null;
}
export const isLightWeek = (now) => lightWeekStatus(now) === 'now';

export function planLightWeek(when, now = Date.now()) {
  update((s) => { s.settings.lightWeek = when === 'now' ? monday(now) : when === 'next' ? nextMonday(now) : null; });
}
export function snoozeLightWeek(now = Date.now()) {
  update((s) => { s.settings.lightSnooze = localISO(now + 14 * DAY); });
}

/** Why a light week is a good idea now, or null. */
export function lightWeekAdvice(now = Date.now()) {
  const st = getState().settings;
  if (lightWeekStatus(now) || (st.lightSnooze && st.lightSnooze > localISO(now))) return null;
  if (st.lightWeek && st.lightWeek > localISO(now - REST_WEEKS * 7 * DAY)) return null;
  const weeks = weeklyStats(WEEKS_ON + 1).reverse(); // this week first
  if (weeks.slice(0, REST_WEEKS).some((w) => w.light)) return null;
  const down = trendAlerts(now).filter((a) => a.kind === 'down');
  if (down.length >= 2) return `${down.length} oefeningen gaan achteruit. Dat is meestal vermoeidheid, geen verlies van kracht.`;
  const run = weeks[0].count >= 2 ? weeks.slice(0, WEEKS_ON) : weeks.slice(1); // this week may have just begun
  if (run.every((w) => w.count >= 2 && !w.light)) return `Je traint ${WEEKS_ON} weken op rij. Een lichte week laat je herstellen, daarna kun je weer zwaarder.`;
  return null;
}

/** Light week: half of the working sets (rounded up), warm-ups stay. */
function fewerSets(planned) {
  let left = Math.ceil(planned.filter((p) => !p.warmup).length / 2);
  return planned.filter((p) => p.warmup || left-- > 0);
}

/** Advice for an exercise in the next session, including a light week. `planned` = the sets to do then. */
export function advise(exerciseId, planned, range = null) {
  const light = isLightWeek();
  const sets = light && planned?.length ? fewerSets(planned) : planned;
  return { planned: sets, light, rec: recommend(getExercise(exerciseId), exerciseSessions(exerciseId), sets, range, { light }) };
}
