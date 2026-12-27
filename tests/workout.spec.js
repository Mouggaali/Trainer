// The core loop: start a template, check a set (rest timer), finish, see it in the Dagboek.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

async function startTrainingA(page) {
  await page.goto('/#/workout');
  await page.locator('[data-action="tpl-preview"]', { hasText: 'Training A' }).click();
  await page.getByRole('button', { name: 'Start training' }).click();
  await expect(page.locator('.title-input')).toHaveValue('Training A');
}

test('training starten, set afvinken, afronden en terugzien', async ({ page }) => {
  await startTrainingA(page);
  await expect(page.locator('.ex-nav-mid')).toContainText('Oefening 1/6');
  await expect(page.locator('.battle')).toBeVisible(); // monster of this muscle group

  await page.locator('.step-input[data-field="kg"]').fill('20');
  await page.locator('.step-input[data-field="reps"]').fill('10');
  await page.locator('.battle-card [data-action="wo-check"]').click();

  await expect(page.locator('.pip.done')).toHaveCount(1);
  await expect(page.locator('#rest-bar')).not.toBeEmpty(); // rest timer started
  await expect(page.locator('[data-action="wo-rir"]').first()).toBeVisible(); // "Reps over?" chips
  await expect(page.locator('.battle-say')).toContainText('Sterk! 20 kg × 10');

  await page.getByRole('button', { name: 'Klaar', exact: true }).click();
  await chooseInSheet(page, 'Niet-afgevinkte sets weglaten');
  await chooseInSheet(page, 'Niet bijwerken');
  // FireRed gains dialog (EXP / badges): skip it
  const skip = page.locator('.dialog-skip');
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await chooseInSheet(page, 'Sluiten'); // summary sheet

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')).workouts);
  expect(saved).toHaveLength(1);
  expect(saved[0].exercises[0].sets).toEqual([expect.objectContaining({ kg: 20, reps: 10, done: true })]);
  expect(saved[0]).not.toHaveProperty('cur');

  await page.goto('/#/history');
  await expect(page.locator('.dag-entry')).toContainText('Training A');
  await expect(page.locator('button.cal-day.sel')).toHaveCount(1);
});

test('door oefeningen bladeren en gewicht met + en − aanpassen', async ({ page }) => {
  await startTrainingA(page);
  const kg = page.locator('.step-input[data-field="kg"]');
  await kg.fill('20');
  await page.getByRole('button', { name: 'Meer kg' }).click();
  await expect(kg).not.toHaveValue('20');
  const up = Number(await kg.inputValue());
  expect(up).toBeGreaterThan(20);
  await page.getByRole('button', { name: 'Minder kg' }).click();
  await expect(kg).toHaveValue('20');

  const reps = page.locator('.step-input[data-field="reps"]');
  await reps.fill('8');
  await page.getByRole('button', { name: 'Meer reps' }).click();
  await expect(reps).toHaveValue('9');

  await page.getByRole('button', { name: 'Volgende oefening' }).click();
  await expect(page.locator('.ex-nav-mid')).toContainText('Oefening 2/6');
  await page.locator('.list-item[data-action="wo-go"]').nth(5).click();
  await expect(page.locator('.ex-nav-mid')).toContainText('Oefening 6/6');
  // the exercise on screen survives a reload
  await page.reload();
  await expect(page.locator('.ex-nav-mid')).toContainText('Oefening 6/6');
});

test('training annuleren slaat niets op', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('[data-action="tpl-preview"]', { hasText: 'Training B' }).click();
  await page.getByRole('button', { name: 'Start training' }).click();
  await page.locator('[data-action="wo-cancel"]').first().click();
  await chooseInSheet(page, 'Ja, annuleren');
  await expect(page).toHaveURL(/#\/workout$/);
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')));
  expect(state.active).toBeNull();
  expect(state.workouts).toHaveLength(0);
});

test.describe('met een afgeronde training', () => {
  const t0 = new Date().setHours(0, 1, 0, 0); // today, so it is in this month's calendar
  test.use({
    seed: seedState({
      workouts: [{
        id: 'w1', templateId: null, name: 'Borstdag', startedAt: t0, finishedAt: t0 + 3600000, prs: [],
        exercises: [{ uid: 'e1', exerciseId: 'bench-press-barbell', restSec: 120, targetSets: 2,
          sets: [{ id: 's1', kg: 50, reps: 8, done: true, target: { kg: 50, reps: 8 } }, { id: 's2', kg: 50, reps: 8, done: true, target: { kg: 50, reps: 8 } }] }],
      }],
    }),
  });

  test('spierboek in Team toont de oefening met advies', async ({ page }) => {
    await page.goto('/#/profile');
    await page.locator('.party-slot', { hasText: 'Borst' }).click();
    const book = page.locator('.spierboek');
    await expect(book).toContainText('Spierboek · Borst');
    await expect(book.locator('.list-item', { hasText: 'Bench Press (Barbell)' })).toContainText('1× gedaan');
    await page.locator('.party-slot', { hasText: 'Rug' }).click();
    await expect(page.locator('.spierboek')).toContainText('Spierboek · Rug');
  });

  test('dagboek toont de training in de kalender met een verhaal', async ({ page }) => {
    await page.goto('/#/history');
    await expect(page.locator('button.cal-day')).toHaveCount(1);
    await expect(page.locator('.dag-entry')).toContainText('Borstdag');
    await expect(page.locator('.dag-story')).toContainText('EXP.');
    await page.getByRole('button', { name: 'Bekijk alle sets' }).click();
    await expect(page).toHaveURL(/#\/history\/w1$/);
  });
});
