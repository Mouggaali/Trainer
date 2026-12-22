// Cloud sync with two devices: the page is "the phone", the test edits the fake cloud row as "the laptop".
import { test as base, expect, seedState } from './fixtures.js';

const USER = '11111111-1111-4111-8111-111111111111';
const T0 = Date.now() - 3600_000;
const clone = (v) => JSON.parse(JSON.stringify(v));
/** jsonb does not keep the key order: the cloud copy comes back with its keys in another order. */
const reorder = (v) => (Array.isArray(v) ? v.map(reorder)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().reverse().map((k) => [k, reorder(v[k])])) : v);

const workout = (id, hoursAgo, extra = {}) => ({
  id, templateId: 't1', name: id, startedAt: T0 - hoursAgo * 3600_000, finishedAt: T0 - hoursAgo * 3600_000 + 60_000, prs: [],
  exercises: [{ uid: `u-${id}`, exerciseId: 'bench-press-barbell', restSec: 90, targetSets: 1,
    sets: [{ id: `s-${id}`, kg: 50, reps: 10, done: true, warmup: false, target: { kg: 50, reps: 10 } }] }],
  ...extra,
});
const food = (id) => ({ id, date: '2026-12-01', meal: 'lunch', foodId: 'f1', name: id, grams: 100, kcal: 52, protein: 9, carbs: 4, fat: 0 });
const tpl = (id) => ({ id, name: id, updatedAt: T0, exercises: [] });
const START = seedState({
  modifiedAt: T0, templates: [tpl('t1'), tpl('t2'), tpl('t3')], workouts: [workout('oud', 48), workout('weg', 24)],
  profile: { name: 'Sam' }, settings: { weeklyGoal: 3, defaultRest: 120 },
});

const test = base.extend({
  /** cloud.row = { data, updated_at } | null; cloud.edit(fn) = the laptop saves a change; cloud.beforeWrite = hook */
  cloud: async ({ page }, use) => {
    const cloud = {
      row: { data: clone(START), updated_at: new Date(T0).toISOString().replace('Z', '+00:00') }, backups: [], beforeWrite: null,
      edit(fn, at = Date.now()) {
        const data = clone(this.row.data);
        fn(data);
        data.modifiedAt = at;
        this.row = { data: reorder(data), updated_at: new Date(at).toISOString().replace('Z', '+00:00') };
      },
    };
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    await page.route('https://*.supabase.co/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const reply = (status, json) => route.fulfill({ status, headers: cors, json });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      if (url.pathname.endsWith('/app_state_backups')) { cloud.backups.push(req.postDataJSON().data); return reply(201, []); }
      if (!url.pathname.endsWith('/app_state')) return reply(200, {});
      if (req.method() === 'GET') return reply(200, cloud.row ? [cloud.row] : []);
      const hook = cloud.beforeWrite;
      cloud.beforeWrite = null;
      await hook?.();
      const body = req.postDataJSON();
      const only = url.searchParams.get('updated_at');
      if (req.method() === 'PATCH') {
        if (!cloud.row || (only && Date.parse(only.replace('eq.', '')) !== Date.parse(cloud.row.updated_at))) return reply(200, []);
      } else if (cloud.row && !/merge-duplicates/.test(req.headers().prefer || '')) {
        return reply(200, []);
      }
      cloud.row = { data: reorder(body.data), updated_at: body.updated_at.replace('Z', '+00:00') };
      return reply(200, [{ updated_at: cloud.row.updated_at }]);
    });
    await page.addInitScript(({ id, t0 }) => {
      if (localStorage.getItem('trainer.auth')) return;
      localStorage.setItem('trainer.auth', JSON.stringify({
        access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400, user: { id, email: 'test@example.com', aud: 'authenticated' },
      }));
      localStorage.setItem('trainer.sync', JSON.stringify({ linkedUser: id, lastSyncedAt: t0, dirty: false, lastBackupDay: 'x' }));
    }, { id: USER, t0: T0 });
    await use(cloud);
  },
});
test.use({ loginGate: true, seed: START });

const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('trainer.v1')));
const sync = (page) => page.evaluate(async () => { await (await import('/js/sync.js')).syncNow(); });
const idle = (page) => expect.poll(() => page.evaluate(async () => {
  const i = (await import('/js/sync.js')).syncInfo();
  return `${i.status}${i.dirty ? ' dirty' : ''}`;
})).toBe('idle');
const ids = (list) => list.map((x) => x.id).sort();
const open = async (page) => { await page.goto('/'); await idle(page); };

/** A change on the phone, passed as data (the CSP forbids eval). */
const change = (page, patch) => page.evaluate(async (p) => {
  const { update } = await import('/js/store.js');
  update((s) => {
    for (const [k, v] of Object.entries(p.push || {})) s[k].push(...v);
    for (const [k, id] of Object.entries(p.remove || {})) s[k] = s[k].filter((x) => x.id !== id);
    for (const [k, v] of Object.entries(p.assign || {})) Object.assign(s[k], v);
    for (const [k, v] of Object.entries(p.edit || {})) Object.assign(s[k].find((x) => x.id === v.id), v);
    Object.assign(s, p.set || {});
  });
}, patch);

test('offline training blijft bestaan als de laptop later iets opslaat', async ({ page, cloud }) => {
  await open(page);
  await change(page, { push: { workouts: [workout('telefoon', 1)] } });
  cloud.edit((d) => d.foodLog.push(food('laptop')), Date.now() + 5000);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => ids(cloud.row.data.workouts)).toEqual(['oud', 'telefoon', 'weg']);
  await idle(page);
  const s = await local(page);
  for (const d of [s, cloud.row.data]) {
    expect(ids(d.workouts)).toEqual(['oud', 'telefoon', 'weg']);
    expect(ids(d.foodLog)).toEqual(['laptop']);
  }
});

test('wijzigingen van beide kanten: toevoegen, wissen, bewerken en instellingen', async ({ page, cloud }) => {
  await open(page);
  await change(page, {
    push: { bodyweight: [{ id: 'b-tel', date: '2026-12-02', kg: 80 }] },
    remove: { workouts: 'weg' },
    assign: { settings: { defaultRest: 90 } },
  });
  cloud.edit((d) => {
    d.bodyweight.push({ id: 'b-lap', date: '2026-12-01', kg: 79 });
    d.settings.weeklyGoal = 4;
    d.workouts.find((w) => w.id === 'oud').name = 'Hernoemd';
    d.templates = [d.templates[2], d.templates[0], d.templates[1]];
  });
  await sync(page);
  await idle(page);
  for (const d of [await local(page), cloud.row.data]) {
    expect(d.workouts.map((w) => w.name)).toEqual(['Hernoemd']); // 'weg' stays deleted
    expect(ids(d.bodyweight)).toEqual(['b-lap', 'b-tel']);
    expect(d.settings).toMatchObject({ weeklyGoal: 4, defaultRest: 90 });
    expect(d.templates.map((t) => t.id)).toEqual(['t3', 't1', 't2']);
  }
});

test('wissen op de laptop komt aan op de telefoon', async ({ page, cloud }) => {
  await open(page);
  cloud.edit((d) => { d.workouts = d.workouts.filter((w) => w.id !== 'weg'); });
  await sync(page);
  expect(ids((await local(page)).workouts)).toEqual(['oud']);
  await idle(page);
});

test('zelfde training op beide bewerkt: nieuwste wint, de andere versie gaat naar de back-ups', async ({ page, cloud }) => {
  await open(page);
  await change(page, { edit: { workouts: { id: 'oud', name: 'Telefoon' } } });
  cloud.edit((d) => { d.workouts.find((w) => w.id === 'oud').name = 'Laptop'; }, Date.now() + 5000);
  cloud.backups.length = 0;
  await sync(page);
  await idle(page);
  expect((await local(page)).workouts.find((w) => w.id === 'oud').name).toBe('Laptop');
  expect(cloud.backups[0].workouts.find((w) => w.id === 'oud').name).toBe('Telefoon');
});

test('laptop slaat iets op vlak voor de upload van de telefoon', async ({ page, cloud }) => {
  await open(page);
  cloud.beforeWrite = () => cloud.edit((d) => d.foodLog.push(food('laptop')));
  await change(page, { push: { foodLog: [food('telefoon')] } });
  await sync(page);
  await idle(page);
  expect(ids(cloud.row.data.foodLog)).toEqual(['laptop', 'telefoon']);
  expect(ids((await local(page)).foodLog)).toEqual(['laptop', 'telefoon']);
});

test('wijziging tijdens het uploaden blijft gemarkeerd en gaat daarna mee', async ({ page, cloud }) => {
  await open(page);
  cloud.beforeWrite = () => change(page, { push: { foodLog: [food('tijdens')] } });
  await change(page, { push: { foodLog: [food('ervoor')] } });
  await sync(page);
  await idle(page);
  expect(ids(cloud.row.data.foodLog)).toEqual(['ervoor', 'tijdens']);
});

test('nog geen data in de cloud: dit apparaat wordt geüpload', async ({ page, cloud }) => {
  cloud.row = null;
  await open(page);
  expect(ids(cloud.row.data.workouts)).toEqual(['oud', 'weg']);
});

test.describe('niet-gesynchroniseerde data van voor de update', () => {
  test('alles van beide kanten blijft bestaan', async ({ page, cloud }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('old')) return;
      sessionStorage.setItem('old', '1');
      const m = JSON.parse(localStorage.getItem('trainer.sync'));
      localStorage.setItem('trainer.sync', JSON.stringify({ ...m, dirty: true }));
      const s = JSON.parse(localStorage.getItem('trainer.v1'));
      s.workouts.push({ ...s.workouts[0], id: 'telefoon' });
      localStorage.setItem('trainer.v1', JSON.stringify(s));
    });
    cloud.edit((d) => d.foodLog.push(food('laptop')));
    await open(page);
    expect(ids(cloud.row.data.workouts)).toEqual(['oud', 'telefoon', 'weg']);
    expect(ids(cloud.row.data.foodLog)).toEqual(['laptop']);
  });
});

test('regels voor de lopende training, wegingen en dubbele id\'s', async ({ page, cloud }) => {
  await open(page);
  const out = await page.evaluate(async ({ start, w }) => {
    const { mergeStates, fingerprint } = await import('/js/merge.js');
    const { normalizeState } = await import('/js/store.js');
    const st = (extra, modifiedAt) => normalizeState(structuredClone({ ...start, ...extra, modifiedAt }));
    const run = (b, l, r) => mergeStates(b && fingerprint(st(b, 1)), st(l, 2), st(r, 3)).state;
    const other = { ...w, id: 'x', exercises: [] };
    return {
      finished: run({ active: w }, { active: null, workouts: [w] }, { active: { ...w, cur: 2 } }).active,
      cancelled: run({ active: { ...w, cur: 0 } }, { active: w }, { active: null }).active?.id,
      cancelSeen: run({ active: w }, { active: w }, { active: null }).active,
      twoRunning: run({}, { active: w }, { active: other }).active?.id,
      sameDay: run({}, { bodyweight: [{ id: 'a', date: '2026-12-01', kg: 80 }] }, { bodyweight: [{ id: 'b', date: '2026-12-01', kg: 81 }] }).bodyweight,
      doubleIds: run({}, { meals: [{ id: 'm', name: 'a' }, { id: 'm', name: 'b' }] }, {}).meals.length,
      names: run({ profile: { monsterNames: {} } }, { profile: { monsterNames: { Borst: 'A' } } }, { profile: { monsterNames: { Rug: 'B' } } }).profile.monsterNames,
      editVsDelete: run({ workouts: [w] }, { workouts: [{ ...w, name: 'nieuw' }] }, { workouts: [] }).workouts[0]?.name,
    };
  }, { start: START, w: workout('bezig', 0) });
  expect(out).toEqual({
    finished: null, cancelled: 'bezig', cancelSeen: null, twoRunning: 'bezig',
    sameDay: [{ id: 'b', date: '2026-12-01', kg: 81 }], doubleIds: 2, names: { Borst: 'A', Rug: 'B' }, editVsDelete: 'nieuw',
  });
});
