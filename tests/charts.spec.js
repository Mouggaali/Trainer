// Charts: tapping a point shows its value; Progressie lives in the Dagboek (Max kg first), Team has no e1RM records.
import { test, expect, seedState } from './fixtures.js';

const D = 86400000;
const t0 = Date.now() - 10 * D;
const workout = (id, days, kg) => ({
  id, templateId: null, name: 'Borstdag', startedAt: t0 + days * D, finishedAt: t0 + days * D + 3600000, prs: [],
  exercises: [{ uid: id, exerciseId: 'bench-press-barbell', restSec: 120, targetSets: 2,
    sets: [{ id: `${id}a`, kg, reps: 8, done: true, target: { kg, reps: 8 } }, { id: `${id}b`, kg, reps: 8, done: true, target: { kg, reps: 8 } }] }],
});

test.use({ seed: seedState({ workouts: [workout('w1', 0, 50), workout('w2', 3, 52.5), workout('w3', 6, 55)] }) });

test('progressie in Dagboek: Max kg eerst, tik op een punt toont het gewicht, geen e1RM-records', async ({ page }) => {
  await page.goto('/#/history');
  await page.locator('.segmented button', { hasText: 'Progressie' }).click();
  await expect(page).toHaveURL(/#\/progress$/);
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Progressie per oefening' }) });
  await expect(card.locator('.segmented button')).toHaveText(['Max kg', 'Volume', 'e1RM']);
  await expect(card.locator('.segmented button.on')).toHaveText('Max kg');
  await card.locator('.ch-hit').nth(1).click();
  await expect(card.locator('.ch-tip')).toContainText('52,5 kg');
  await page.goto('/#/profile');
  await expect(page.getByRole('heading', { name: 'Trainingen per week' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Progressie per oefening' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Records/ })).toHaveCount(0);
});

test('vorige keer staat altijd bij de oefening', async ({ page }) => {
  await page.goto('/#/workout');
  await page.locator('[data-action="wo-start-empty"]').click();
  await page.getByRole('button', { name: 'Oefening toevoegen' }).first().click();
  await page.locator('.sheet [data-value="bench-press-barbell"]').click();
  await expect(page.locator('.prev-line')).toHaveText('Vorige keer: 55 kg × 8 · 55 kg × 8');
});
