// Plate calculator: tap "kg / schijven" next to the weight stepper on a barbell exercise.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const tpl = (id, exerciseId, kg) => ({ id, name: id, updatedAt: 0, exercises: [{ exerciseId, restSec: 120, sets: [{ kg, reps: 8 }, { kg, reps: 8 }] }] });

test.use({ seed: seedState({ templates: [tpl('Borst', 'bench-press-barbell', 62.5), tpl('Machine', 'chest-press-machine', 40)] }) });

test('schijven per kant voor een barbell-oefening, stang wordt onthouden', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('.hero-card [data-action="tpl-start"]').click();
  await page.getByRole('button', { name: 'Schijven berekenen' }).click();
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('Schijven · 62.5 kg');
  await expect(sheet.locator('.plate-sum')).toHaveText('Per kant: 20 + 1.25');
  await expect(sheet.locator('.pb-plate')).toHaveCount(2);

  await sheet.getByRole('button', { name: '10 kg' }).click(); // EZ-bar
  await expect(sheet.locator('.plate-sum')).toHaveText('Per kant: 25 + 1.25');
  await chooseInSheet(page, 'Sluiten');
  const bar = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')).settings.barKg);
  expect(bar).toEqual({ 'bench-press-barbell': 10 });

  await page.getByRole('button', { name: 'Schijven berekenen' }).click();
  await expect(page.locator('.sheet .plate-sum')).toHaveText('Per kant: 25 + 1.25');
});

test('rekent goed, ook als het niet precies kan', async ({ page }) => {
  await page.goto('/#/workout');
  const r = await page.evaluate(async () => {
    const { platesFor } = await import('/js/views/plates.js');
    return [platesFor(100, 20), platesFor(61.25, 20), platesFor(15, 20), platesFor(20, 20)];
  });
  expect(r[0]).toEqual({ perSide: [25, 15], loaded: 100, rest: 0 });
  expect(r[1]).toEqual({ perSide: [20], loaded: 60, rest: 1.25 });
  expect(r[2].perSide).toEqual([]);
  expect(r[2].rest).toBe(-5);
  expect(r[3]).toEqual({ perSide: [], loaded: 20, rest: 0 });
});

test('geen schijvenknop bij een machine', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('.route-item[data-id="Machine"]').click();
  await page.locator('.sheet [data-action="tpl-start"]').click();
  await expect(page.locator('.step-input[data-field="kg"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Schijven berekenen' })).toHaveCount(0);
});
