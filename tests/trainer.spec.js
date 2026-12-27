// Trainer alerts, slim rest bar, set tiles in the editors, badges in the trainer card.
import { test, expect, seedState, chooseInSheet } from './fixtures.js';

const D = 86400000;
const bench = (id, daysAgo, kg) => ({
  id, templateId: null, name: 'Borstdag', startedAt: Date.now() - daysAgo * D, finishedAt: Date.now() - daysAgo * D + 3600000, prs: [],
  exercises: [{ uid: id, exerciseId: 'bench-press-barbell', restSec: 120, targetSets: 2,
    sets: [{ id: `${id}a`, kg, reps: 8, done: true, target: { kg, reps: 8 } }, { id: `${id}b`, kg, reps: 8, done: true, target: { kg, reps: 8 } }] }],
});

test.describe('bench press gaat achteruit', () => {
  test.use({ seed: seedState({ workouts: [bench('w1', 9, 60), bench('w2', 6, 57.5), bench('w3', 3, 55)] }) });

  test('trainer meldt achteruitgang in Progressie en op Vandaag', async ({ page }) => {
    await page.goto('/#/progress');
    const alert = page.locator('.alert-card');
    await expect(alert).toContainText('Achteruit');
    await expect(alert).toContainText('Bench Press (Barbell): je beste set ging van 60 kg × 8 naar 55 kg × 8');
    await expect(alert).not.toContainText('e1RM');
    await page.goto('/#/workout'); // Training A (next training) contains bench press
    await expect(page.locator('.alert-card')).toContainText('Let op vandaag');
  });

  test('detailpagina toont sets als tegels', async ({ page }) => {
    await page.goto('/#/history/w3');
    await expect(page.locator('.set-tile')).toHaveCount(2);
    await expect(page.locator('.set-tile').first()).toContainText('55 × 8');
  });

  test('training bewerken: set aantikken en reps aanpassen', async ({ page }) => {
    await page.goto('/#/workout-edit/w3');
    await page.locator('.set-tile[data-action="we-set-edit"]').first().click();
    await page.locator('.sheet').getByRole('button', { name: 'Meer reps' }).click();
    await chooseInSheet(page, 'Opslaan');
    await expect(page.locator('.set-tile').first()).toContainText('55 × 9');
    await page.getByRole('button', { name: 'Opslaan', exact: true }).click();
    const w = await page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')).workouts.find((x) => x.id === 'w3'));
    expect(w.exercises[0].sets[0].reps).toBe(9);
  });
});

test.describe('lichtere week (RIR 3+)', () => {
  const easy = bench('w3', 3, 55);
  easy.exercises[0].sets.forEach((s) => { s.rir = 3; });
  test.use({ seed: seedState({ workouts: [bench('w1', 9, 60), bench('w2', 6, 57.5), easy] }) });

  test('telt niet als achteruit', async ({ page }) => {
    await page.goto('/#/progress');
    await expect(page.locator('h2', { hasText: 'Progressie per oefening' })).toBeVisible();
    await expect(page.locator('.alert-card')).toHaveCount(0);
  });
});

test('template bewerken met settegels', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('.hero-card [data-action="tpl-menu"]').click();
  await chooseInSheet(page, 'Bewerken');
  const first = page.locator('.set-tile[data-action="tpl-set-edit"]').first();
  const before = await first.textContent();
  await first.click();
  await page.locator('.sheet').getByRole('button', { name: 'Meer reps' }).click();
  await chooseInSheet(page, 'Opslaan');
  await expect(first).not.toHaveText(before);
  await page.locator('.set-tile[data-action="tpl-set-edit"]').first().click();
  await chooseInSheet(page, 'Set verwijderen');
  await expect(page.locator('.ex-card').first().locator('.set-tile[data-action="tpl-set-edit"]')).toHaveCount(3);
});

test('smalle rustbalk tijdens de training', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('.hero-card [data-action="tpl-start"]').click();
  await page.locator('.step-input[data-field="reps"]').fill('10');
  await page.locator('.battle-card [data-action="wo-check"]').click();
  await expect(page.locator('#rest-bar .rest-compact')).toBeVisible();
  await expect(page.locator('#rest-bar .rest-next')).toHaveCount(0);
  await expect(page.locator('.battle-card [data-action="wo-check"]')).toBeInViewport();
});

test('badges staan in de trainerkaart', async ({ page }) => {
  await page.goto('/#/profile');
  const card = page.locator('.trainer-card');
  await expect(card).toContainText('BADGES');
  await expect(card.locator('.tc-medal')).toHaveCount(9);
  await card.locator('.tc-medal').first().click();
  await expect(page.locator('.sheet .sheet-title')).toContainText('-BADGE');
});
