// Summary after a workout: every exercise compared with the previous time + sets per muscle this week.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const D = 86400000;
const set = (kg, reps, target = { kg, reps }, rir) => ({ id: `${kg}-${reps}-${Math.random()}`, kg, reps, done: true, target, ...(rir != null ? { rir } : {}) });
const ex = (exerciseId, sets, extra = {}) => ({ uid: exerciseId, exerciseId, restSec: 120, targetSets: sets.length, sets, ...extra });
const now = Date.now();

test.describe('samenvatting na de training', () => {
  test.use({ seed: seedState({
    workouts: [{
      id: 'w1', templateId: null, name: 'Volledig', startedAt: now - 8 * D, finishedAt: now - 8 * D + 3600000, prs: [],
      exercises: [
        ex('bench-press-barbell', [set(60, 8), set(60, 8)]),
        ex('pendlay-row-barbell', [set(50, 10), set(50, 10)]),
        ex('overhead-press-barbell', [set(30, 8), set(30, 8)]),
      ],
    }],
    active: {
      id: 'w2', templateId: null, name: 'Volledig', startedAt: now - 60000,
      exercises: [
        ex('bench-press-barbell', [set(62.5, 8), set(62.5, 8)]),
        ex('pendlay-row-barbell', [set(50, 10), set(50, 10)]),
        ex('overhead-press-barbell', [set(30, 7), set(30, 7)]),
        ex('squat-barbell', [set(80, 5)]),
      ],
    },
  }) });

  test('vergelijkt elke oefening en toont de sets van deze week', async ({ page }) => {
    await page.goto('/#/active');
    await page.getByRole('button', { name: 'Klaar', exact: true }).click();
    await page.locator('.dialog-skip').click();
    const row = (name) => page.locator('.sum-row', { hasText: name });
    await expect(page.locator('.sum-row')).toHaveCount(4);
    await expect(row('Bench Press (Barbell)')).toContainText('62.5 kg × 8 (+2.5 kg)');
    await expect(row('Bench Press (Barbell)')).toContainText('Record');
    await expect(row('Bench Press (Barbell)').getByRole('img', { name: 'Beter' })).toBeVisible();
    await expect(row('Pendlay Row')).toContainText('50 kg × 10 (gelijk)');
    await expect(row('Overhead Press')).toContainText('30 kg × 7 (1 rep minder)');
    await expect(row('Squat')).toContainText('80 kg × 5 (eerste keer)');
    await expect(page.locator('.summary')).not.toContainText('e1RM');
    await expect(page.locator('.summary .vol-row')).toHaveCount(6);
    await expect(page.locator('.summary .vol-row', { hasText: 'Borst' })).toContainText('/10–20');
    // nothing may stick out of the sheet sideways
    expect(await page.locator('.sheet').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOT) await page.locator('.sheet').screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png` });
    if (process.env.SHOT) { await page.locator('.sheet').evaluate((el) => el.scrollTo(0, 9999)); await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}-onder.png` }); }
    await chooseInSheet(page, 'Sluiten');
    await expect(page).toHaveURL(/#\/workout$/);
  });
});

test('regels voor beter, gelijk, minder en bewust lichter', async ({ page }) => {
  await page.goto('/#/workout');
  const cases = [
    // [name, sets now, sets before, extra, expected kind, expected text]
    ['zwaarder na bovenkant rep-bereik', [set(62.5, 8)], [set(60, 12)], { repRange: { min: 8, max: 12 } }, 'up', '+2.5 kg, 4 reps minder'],
    ['zwaarder maar doel niet gehaald', [set(62.5, 5)], [set(60, 12)], { repRange: { min: 8, max: 12 } }, 'down', '+2.5 kg, 7 reps minder'],
    ['zelfde beste set, meer reps in totaal', [set(60, 10), set(60, 10)], [set(60, 10), set(60, 8)], {}, 'up', 'in totaal 2 reps meer'],
    ['een set minder', [set(60, 10)], [set(60, 10), set(60, 10)], {}, 'same', 'beste set gelijk, 1 set minder'],
    ['deload volgens advies', [set(54, 8)], [set(60, 8)], {}, 'easy', 'bewust lichter: −6 kg'],
    ['lichter dan het advies', [set(55, 8, { kg: 60, reps: 8 })], [set(60, 8)], {}, 'down', '−5 kg'],
    ['lichter met 3+ reps over', [set(55, 8, { kg: 60, reps: 8 }, 3)], [set(60, 8)], {}, 'easy', 'bewust lichter: −5 kg'],
    ['eigen gewicht', [set(null, 12)], [set(null, 10)], {}, 'up', '2 reps meer'],
    ['eerste keer', [set(40, 10)], null, {}, 'new', 'eerste keer'],
  ];
  const out = await page.evaluate(async (list) => {
    const { compareSets } = await import('/js/compare.js');
    return list.map(([, sets, prev, extra]) => { const r = compareSets({ sets, ...extra }, prev); return [r.kind, r.diff]; });
  }, cases);
  cases.forEach((c, i) => expect(out[i], c[0]).toEqual([c[4], c[5]]));
});
