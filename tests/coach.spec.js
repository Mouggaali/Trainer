// Smarter advice (break, skipped set, to failure), adjusting during the workout, light week, changing the templates.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const D = 86400000;
const now = Date.now();
const set = (kg, reps, extra = {}) => ({ id: Math.random().toString(36).slice(2), kg, reps, done: true, warmup: false, target: { kg, reps: 10 }, ...extra });
const workout = (id, daysAgo, sets, extra = {}) => ({
  id, templateId: 't1', name: 'Borstdag', startedAt: now - daysAgo * D, finishedAt: now - daysAgo * D + 3600000, prs: [],
  exercises: [{ uid: id, exerciseId: 'bench-press-barbell', restSec: 60, targetSets: sets.length, sets }], ...extra,
});
const four = (kg, reps, extra) => Array.from({ length: 4 }, () => set(kg, reps, extra));
const template = { id: 't1', name: 'Borstdag', updatedAt: 1,
  exercises: [{ exerciseId: 'bench-press-barbell', restSec: 60, sets: Array.from({ length: 4 }, () => ({ kg: 50, reps: 10 })) }] };
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')));
const start = async (page) => { await page.goto('/#/workout'); await page.locator('.hero-card [data-action="tpl-start"]').click(); };
const check = (page) => page.locator('.battle-card [data-action="wo-check"]').click();

test('regels van het advies', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const { recommend } = await import('/js/progression.js');
    const DAY = 86400000, t = Date.now(), ex = { equipment: 'barbell' };
    const S = (days, kg, reps, { rir, n = 4, goal = 10, light } = {}) => ({ date: t - days * DAY, targetSets: 4, light,
      sets: Array.from({ length: n }, () => ({ kg, reps, rir, done: true, target: { kg, reps: goal } })) });
    const plan = Array.from({ length: 4 }, () => ({ kg: 50, reps: 10 }));
    const R = { min: 8, max: 12 };
    const f = (sessions, range, opts) => { const r = recommend(ex, sessions, plan, range, opts); return `${r.type} ${r.sets[0].kg}x${r.sets[0].reps}`; };
    return {
      normal: f([S(7, 50, 10)]),
      missedWeek: f([S(14, 50, 10)]),
      break3: f([S(22, 50, 10)]),
      break8: f([S(60, 50, 10)]),
      breakRange: f([S(22, 50, 11)], R),
      rebuild: f([S(3, 40, 10), S(63, 50, 10)]),
      rebuildRange: f([S(3, 40, 8, { goal: 8 }), S(63, 50, 11)], R),
      rebuilt: f([S(3, 50, 10), S(6, 45, 10), S(66, 50, 10)]),
      skipped: f([S(3, 50, 11, { n: 3 })], R),
      skippedThrice: f([S(3, 50, 10, { n: 3 }), S(6, 50, 10, { n: 3 }), S(9, 50, 10, { n: 3 })]),
      failedThrice: f([S(3, 50, 7), S(6, 50, 7), S(9, 50, 7)]),
      toFailure: f([S(3, 50, 9, { rir: 0 }), S(6, 50, 8)], R),
      toFailureTwice: f([S(3, 50, 9, { rir: 0 }), S(6, 50, 9, { rir: 0 })], R),
      light: f([S(3, 50, 10)], null, { light: true }),
      afterLight: f([S(5, 45, 10, { light: true }), S(12, 50, 10)]),
      message: recommend(ex, [S(3, 50, 11, { n: 3 })], plan, R).message,
      tiny: recommend({ equipment: 'dumbbell' }, [S(22, 4, 10)], plan).sets[0].kg,
      pullUp: recommend({ equipment: 'bodyweight' }, [S(22, null, 10)], plan).sets[0],
    };
  });
  expect(out).toEqual({
    normal: 'increase 52.5x10', missedWeek: 'increase 52.5x10', break3: 'deload 45x10', break8: 'deload 40x10', breakRange: 'deload 45x8',
    rebuild: 'increase 45x10', rebuildRange: 'increase 45x8', rebuilt: 'increase 52.5x10',
    skipped: 'hold 50x11', skippedThrice: 'hold 50x10', failedThrice: 'deload 45x10',
    toFailure: 'hold 50x9', toFailureTwice: 'reps 50x10', light: 'deload 45x10', afterLight: 'increase 52.5x10',
    message: 'Je deed 3 van de 4 sets. De reps waren goed: zelfde gewicht en reps, nu alle sets.',
    tiny: 3, pullUp: { kg: null, reps: 9, warmup: false },
  });
});

test('regels voor bijsturen', async ({ page }) => {
  await page.goto('/');
  const out = await page.evaluate(async () => {
    const { adjustNext } = await import('/js/progression.js');
    const bar = { equipment: 'barbell' };
    const f = (ex, done, next = {}, ...rest) => {
      const target = { kg: done.kg, reps: 10 };
      const a = adjustNext(ex, { target, ...done }, { kg: done.kg, reps: 10, target, ...next }, ...rest);
      return a && `${a.dir} ${a.kg}x${a.reps}`;
    };
    return {
      easy: f(bar, { kg: 50, reps: 10, rir: 3 }),
      legs: f({ equipment: 'machine', lower: true }, { kg: 55, reps: 10, rir: 3 }),
      fine: f(bar, { kg: 50, reps: 10, rir: 2 }),
      noRir: f(bar, { kg: 50, reps: 10 }),
      light: f(bar, { kg: 50, reps: 10, rir: 3 }, {}, null, false),
      pyramid: f(bar, { kg: 50, reps: 10, rir: 3 }, { kg: 55 }),
      smallDumbbell: f({ equipment: 'dumbbell' }, { kg: 6, reps: 10, rir: 3 }), // +2 kg would be a third more
      pullUp: f({ equipment: 'bodyweight' }, { kg: null, reps: 10, rir: 3 }),
      heavy: f(bar, { kg: 50, reps: 6, rir: 0 }),
      slightlyShort: f(bar, { kg: 50, reps: 9, rir: 0 }),
      stoppedEarly: f(bar, { kg: 50, reps: 6, rir: 3 }),
      alreadyLower: f(bar, { kg: 50, reps: 6 }, { kg: 40 }),
      range: f(bar, { kg: 50, reps: 8, rir: 1, target: { kg: 50, reps: 10 } }, {}, { min: 8, max: 12 }),
    };
  });
  expect(out).toEqual({
    easy: 'up 52.5x10', legs: 'up 57.5x10', fine: null, noRir: null, light: null, pyramid: null, smallDumbbell: 'up 6x12', pullUp: 'up nullx12',
    heavy: 'down 45x10', slightlyShort: null, stoppedEarly: null, alreadyLower: null, range: null,
  });
});

test.describe('tijdens de training', () => {
  test.use({ seed: seedState({ templates: [template], workouts: [workout('w1', 4, four(47.5, 10))] }) });

  test('3+ reps over: volgende sets zwaarder met één tik', async ({ page }) => {
    await start(page);
    await check(page);
    await expect(page.locator('.adjust-row')).toHaveCount(0);
    await page.locator('[data-action="wo-rir"][data-v="3"]').click();
    await expect(page.locator('.adjust-row')).toContainText('52.5 kg in plaats van 50 kg');
    await page.getByRole('button', { name: 'Pas aan' }).click();
    await expect(page.locator('.adjust-row')).toHaveCount(0);
    await expect(page.locator('.step-input[data-field="kg"]')).toHaveValue('52.5');
    expect((await saved(page)).active.exercises[0].sets.map((s) => s.kg)).toEqual([50, 52.5, 52.5, 52.5]);
  });

  test('ver onder je doel: volgende sets lichter', async ({ page }) => {
    await start(page);
    await page.locator('.step-input[data-field="reps"]').fill('6');
    await check(page);
    await expect(page.locator('.battle-say')).toContainText('Te zwaar voor nu');
    await page.getByRole('button', { name: 'Pas aan' }).click();
    expect((await saved(page)).active.exercises[0].sets.map((s) => s.kg)).toEqual([50, 45, 45, 45]);
  });

  test('lichte week: minder gewicht en sets, template blijft gelijk', async ({ page }) => {
    await page.goto('/#/workout');
    await page.getByRole('button', { name: 'Lichte week plannen' }).click();
    await chooseInSheet(page, 'Deze week');
    await expect(page.locator('.light-card')).toContainText('Lichte week stoppen');
    await page.locator('.hero-card [data-action="tpl-start"]').click();
    expect((await saved(page)).active.exercises[0].sets.map((s) => s.kg)).toEqual([42.5, 42.5]);
    await check(page);
    await check(page);
    await page.getByRole('button', { name: 'Klaar', exact: true }).click();
    const skip = page.locator('.dialog-skip'); // no "Template bijwerken?" question before the EXP dialog
    await expect(skip.or(page.locator('.summary'))).toBeVisible();
    if (await skip.isVisible()) await skip.click();
    await expect(page.locator('.summary')).toContainText('Lichte week');
    await chooseInSheet(page, 'Sluiten');
    const s = await saved(page);
    expect(s.workouts.at(-1).light).toBe(true);
    expect(s.templates[0].exercises[0].sets).toHaveLength(4);
  });
});

test.describe('8 weken op rij getraind', () => {
  const list = [];
  for (let w = 1; w <= 9; w++) for (const d of [0, 1]) list.push(workout(`w${w}${d}`, w * 7 + d * 0.01, four(50 - w, 10)));
  test.use({ seed: seedState({ templates: [template], workouts: list }) });

  test('trainer stelt een lichte week voor; Niet nu verbergt hem', async ({ page }) => {
    await page.goto('/#/workout');
    await expect(page.locator('.light-card')).toContainText('8 weken op rij');
    await page.getByRole('button', { name: 'Niet nu' }).click();
    await expect(page.locator('.light-card')).toHaveCount(0);
  });
});

test.describe('schema geeft te weinig sets', () => {
  const W = [1, 3, 5].map((d) => workout(`w${d}`, d, four(50, 10)));
  const legs = { id: 't2', name: 'Benen', updatedAt: 1, exercises: [{ exerciseId: 'leg-press', restSec: 60, sets: [{ kg: 80, reps: 10 }] }] };
  test.use({ seed: seedState({ settings: { weeklyGoal: 2 }, templates: [template, legs], workouts: W }) });

  test('knop zet sets in het template', async ({ page }) => {
    await page.goto('/#/profile');
    const tip = page.locator('.plan-tip');
    // Muscles without any exercise come first: a new exercise of 2 sets.
    await expect(tip).toContainText('Zet');
    for (let i = 0; i < 6 && !(await tip.textContent()).includes('Leg Press'); i++) {
      const before = await tip.textContent();
      await tip.getByRole('button', { name: 'Niet nu' }).click();
      await expect(tip).not.toHaveText(before);
    }
    await expect(tip).toContainText('Je schema geeft Benen ongeveer 1 set per week, het minimum is 10.');
    await tip.getByRole('button', { name: 'Voeg 2 sets toe' }).click();
    const s = await saved(page);
    expect(s.templates[1].exercises[0].sets).toEqual([{ kg: 80, reps: 10 }, { kg: 80, reps: 10 }, { kg: 80, reps: 10 }]);
    expect(s.settings.planSnooze.Benen).toBeTruthy();
  });
});
