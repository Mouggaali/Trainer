// Nothing may stick out of its box: every screen and the main sheets, on narrow and normal phones, with long names and
// big numbers. Text that is cut off with "…" is fine; text or boxes outside the card, button or sheet are not.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const D = 86400000;
const now = Date.now();
const iso = (days) => new Date(now - days * D).toISOString().slice(0, 10);
const LONG = 'Incline Bench Press met smalle greep (Dumbbell)';
const WORD = 'Eenarmigekabelzijwaartseschouderheffing';
const custom = (id, name, muscle, equipment = 'barbell') => ({ id, name, equipment, muscle, lower: false, custom: true });
const RANGE = { min: 8, max: 12 };
const sets = (n, kg, reps, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `s${i}${kg}`, kg, reps, done: true, warmup: false, target: { kg, reps: 8 }, ...extra }));
// One exercise per kind of advice: skipped set, too few reps, deload, more weight, more reps, to failure, new.
const EX = [
  ['pendlay-row-barbell', 47.5, 12, { target: 4 }], ['bench-press-barbell', 112.5, 6], ['c-long', 102.25, 5, { always: true }],
  ['c-word', 101.25, 12], ['squat-machine', 121.25, 9], ['romanian-deadlift-barbell', 132.5, 9, { rir: 0 }], ['pull-up', null, 12],
];
const workout = (id, days) => ({
  id, templateId: 't2', name: 'Maandag volledig lichaam met extra rug', startedAt: now - days * D, finishedAt: now - days * D + 7.3e6, prs: ['c-long', 'c-word'],
  exercises: EX.map(([exerciseId, kg, reps, o = {}]) => ({ uid: id + exerciseId, exerciseId, restSec: 150, repRange: RANGE, targetSets: o.target || 3,
    sets: sets(3, kg && kg - (o.always ? 0 : days / 10), reps, { rir: o.rir ?? 1 }) })),
});
const tplSets = Array.from({ length: 4 }, () => ({ kg: 102.25, reps: 10 }));
const foods = [{ id: 'f1', name: 'Magere Franse kwark met vanillesmaak en aardbeien', brand: 'Albert Heijn Biologisch', per100: { kcal: 152, protein: 19.5, carbs: 13.6, fat: 10.1 }, serving: { label: 'bakje', g: 150 }, source: 'custom', usedAt: now, lastGrams: 1250 }];
const SEED = seedState({
  profile: { name: 'Maximiliaan-Alexander', monsterNames: { Rug: 'Superlatwingmonster' }, body: { sex: 'm', birthYear: 1995, heightCm: 183, activity: 'mid' } },
  settings: { weeklyGoal: 3, nutrition: { goal: 'bulk', proteinPerKg: 2, tdee: 3650, kcalOverride: null, adjustedAt: null, history: [] } },
  customExercises: [custom('c-long', LONG, 'Schouders'), custom('c-word', WORD, 'Schouders', 'cable')],
  exerciseNotes: { 'pendlay-row-barbell': 'Stoel stand 4, handvat breed, https://voorbeeld.nl/een/heel/lange/link/zonder/spaties' },
  templates: [
    { id: 't1', name: 'Maandag volledig lichaam met extra rug', updatedAt: 1, exercises: [...EX.map(([id]) => id), 'ab-wheel'].map((exerciseId) => ({ exerciseId, restSec: 150, repRange: RANGE, sets: tplSets })) },
    { id: 't2', name: 'Woensdagavondtraining', updatedAt: 1, exercises: [{ exerciseId: 'seated-overhead-press-dumbbell', restSec: 90, sets: tplSets }] },
  ],
  workouts: [2, 5, 9, 12, 16, 19].map((d) => workout(`w${d}`, d)),
  bodyweight: [0, 7, 14, 21].map((d) => ({ id: `b${d}`, date: iso(d), kg: 102.35 - d / 10 })),
  measurements: [0, 30].map((d) => ({ id: `m${d}`, date: iso(d), values: { neck: 41.5, waist: 102.5 - d / 10, chest: 121.5, shoulders: 131.5, hips: 111.5, biceps_L: 41.25, biceps_R: 42.75, thigh_L: 66.25, thigh_R: 65.75 } })),
  foods,
  foodLog: ['ontbijt', 'lunch', 'diner', 'snack'].flatMap((meal) => [1, 2].map((n) => ({ id: meal + n, date: iso(0), meal, foodId: 'f1', name: foods[0].name, grams: 1250, unit: 'g', kcal: 1900, protein: 243.8, carbs: 170, fat: 126.3 }))),
  meals: [{ id: 'v1', name: 'Mijn standaard ontbijt voor een trainingsdag', items: [{ foodId: 'f1', name: foods[0].name, grams: 250, unit: 'g', per100: foods[0].per100 }], usedAt: now }],
});
const HASHES = ['workout', 'profile', 'monster/Rug', 'history', 'history/w2', 'workout-edit/w2', 'progress', 'exercises', 'exercise/c-long', 'exercise/c-word',
  'exercise/pendlay-row-barbell', 'template/t1', 'body/weight', 'body/measure', 'body/food', 'food-add/lunch', 'measure/new', 'settings', 'privacy'];

/** Everything that sticks out of the box around it, as readable lines. */
const problems = (page) => page.evaluate(() => {
  const BOX = '.card, .list-item, .sheet, .dialog-box, .stat, .btn, button, .rec-pill, .chip, .set-tile, .party-slot, .trainer-card, .battle-info, .prev-line, .ex-note, .adjust-row, .plan-tip, .rest, .tab, #view';
  const TOL = 4; // the pixel frames are drawn 2–3 px outside the box
  const out = new Set();
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\s+/g, '.')}`;
  const clips = (e) => getComputedStyle(e).overflowX !== 'visible';
  const report = (what, box, l, r, text) => {
    const b = box.getBoundingClientRect(), c = getComputedStyle(box);
    const over = Math.max(r - (b.right - parseFloat(c.paddingRight)), b.left + parseFloat(c.paddingLeft) - l);
    if (over > TOL) out.add(`${name(what)} "${text.trim().replace(/\s+/g, ' ').slice(0, 50)}" steekt ${Math.round(over)}px uit ${name(box)}`);
  };
  /** Nearest box around `e`; null when something in between cuts it off. */
  const boxOf = (e) => {
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      if (p.matches(BOX)) return p;
      if (clips(p)) return null;
    }
    return null;
  };
  for (const root of document.querySelectorAll('#view, .sheet, #rest-bar, #tabbar')) {
    for (const e of root.querySelectorAll('*')) {
      if (e.closest('svg') || !e.getClientRects().length || ['absolute', 'fixed'].includes(getComputedStyle(e).position)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || e.matches('.sticky-head, .wo-top')) continue; // these headers span the full screen width on purpose
      const box = boxOf(e.parentElement);
      if (box) report(e, box, r.left, r.right, e.textContent);
      if (e.matches('input, select, textarea, option')) continue;
      for (const n of e.childNodes) { // the text itself can be wider than its element
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const own = boxOf(e);
        if (!own || clips(e)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const t = range.getBoundingClientRect();
        report(e, own, t.left, t.right, n.data);
      }
    }
  }
  return [...out];
});

for (const width of [320, 375, 393]) {
  test.describe(`telefoon van ${width}px`, () => {
    test.use({ seed: SEED, viewport: { width, height: 760 } });

    test(`niets steekt uit op de schermen (${width}px)`, async ({ page }) => {
      const found = {};
      for (const hash of HASHES) {
        await page.goto(`/#/${hash}`);
        await expect(page.locator('#view')).not.toBeEmpty();
        await page.evaluate(() => document.fonts.ready);
        const p = await problems(page);
        if (p.length) found[hash] = p;
      }
      expect(found).toEqual({});
    });

    test(`niets steekt uit tijdens de training en in vensters (${width}px)`, async ({ page }) => {
      const found = {};
      const look = async (where) => {
        await page.evaluate(() => document.fonts.ready);
        const p = await problems(page);
        if (p.length) found[where] = p;
      };
      await page.goto('/#/workout');
      await page.locator('.hero-head [data-action="tpl-menu"]').click();
      await look('templatemenu');
      await chooseInSheet(page, 'Annuleren');
      await page.locator('.link-btn[data-action="light-plan"], .btn[data-action="light-plan"]').first().click();
      await look('lichte week');
      await chooseInSheet(page, 'Annuleren');
      await page.locator('.link-btn[data-action="tpl-preview"]').first().click();
      await expect(page.locator('.pv-row').first()).toBeVisible();
      await look('voorbeeld');
      await page.getByRole('button', { name: 'Start training' }).click();

      for (let i = 0; i <= EX.length; i++) {
        await look(`oefening ${i + 1}`);
        await page.locator('.battle-card [data-action="wo-check"]').click();
        await look(`oefening ${i + 1}, reps over`);
        await page.locator('[data-action="wo-rir"][data-v="3"]').click();
        await look(`oefening ${i + 1}, bijsturen`);
        if (i < EX.length) await page.getByRole('button', { name: 'Volgende oefening' }).first().click();
      }
      await page.goto('/#/workout');
      await look('Vandaag tijdens een training');
      await page.goto('/#/active');
      await page.locator('[data-action="wo-ex-menu"]').click();
      await look('oefeningmenu');
      await chooseInSheet(page, 'Annuleren');
      await page.locator('[data-action="wo-rest"]').click();
      await look('rusttijd');
      await page.locator('.rest-grid .btn').first().click();
      await page.getByRole('button', { name: 'Klaar', exact: true }).click();
      await look('niet afgevinkt');
      await chooseInSheet(page, 'Niet-afgevinkte sets weglaten');
      await look('template bijwerken');
      await chooseInSheet(page, 'Niet bijwerken');
      const skip = page.locator('.dialog-skip');
      await expect(skip.or(page.locator('.summary'))).toBeVisible();
      if (await skip.isVisible()) await skip.click();
      await expect(page.locator('.summary')).toBeVisible();
      await look('samenvatting');
      expect(found).toEqual({});
    });
  });
}
