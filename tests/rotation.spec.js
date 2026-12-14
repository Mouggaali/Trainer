// Next training = the template after the last one you did, in your own list order (Omhoog/Omlaag in the ⋯ menu).
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const D = 86400000;
const tpl = (id, name) => ({ id, name, updatedAt: 0, exercises: [{ exerciseId: 'bench-press-barbell', restSec: 120, sets: [{ kg: 20, reps: 10 }] }] });
const done = (id, templateId, daysAgo) => ({
  id, templateId, name: templateId, startedAt: Date.now() - daysAgo * D, finishedAt: Date.now() - daysAgo * D + 3600000, prs: [],
  exercises: [{ uid: id, exerciseId: 'bench-press-barbell', restSec: 120, sets: [{ id: `${id}a`, kg: 20, reps: 10, done: true }] }],
});

test.describe('volgorde van trainingen', () => {
  // Vrijdag was skipped (2 weeks ago); today Maandag was done → next is Woensdag, not Vrijdag.
  test.use({ seed: seedState({
    templates: [tpl('ma', 'Maandag'), tpl('wo', 'Woensdag'), tpl('vr', 'Vrijdag'), tpl('ar', 'Armen')],
    workouts: [done('w1', 'ma', 0), done('w2', 'ar', 7), done('w3', 'wo', 8), done('w4', 'vr', 14)],
  }) });

  test('volgende training komt na de laatst gedane', async ({ page }) => {
    await page.goto('/#/workout');
    await expect(page.locator('.hero-name')).toHaveText('Woensdag');
    await expect(page.locator('.route-item[data-id] .li-title')).toHaveText(['Vrijdag', 'Armen', 'Maandag']);
  });

  test('volgorde aanpassen met Omhoog', async ({ page }) => {
    await page.goto('/#/workout');
    await page.locator('.route-item', { hasText: 'Vrijdag' }).locator('[data-action="tpl-menu"]').click();
    await chooseInSheet(page, 'Omhoog');
    await expect(page.locator('.hero-name')).toHaveText('Vrijdag');
    await expect(page.locator('.route-item[data-id] .li-title')).toHaveText(['Woensdag', 'Armen', 'Maandag']);
    const names = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')).templates.map((t) => t.name));
    expect(names).toEqual(['Maandag', 'Vrijdag', 'Woensdag', 'Armen']);
  });
});
