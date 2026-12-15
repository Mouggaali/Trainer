import { getState, update, allExercises, exerciseSessions } from '../store.js';
import { esc, on, icon, sheetPromise, toast, fmtNum, rerender } from '../ui.js';
import { computeTeam, WEEK_SET_CAP, EVOLVE_AT, XP, TEAM } from '../game/xp.js';
import { recommend } from '../progression.js';
import { plannedSetsFor, repRangeFor } from './exercises.js';
import { MONSTERS, monsterSprite, monsterName } from '../game/monsters.js';
import { trainedExercises } from '../stats.js';
import { computeBadges, badgeSvg } from '../game/badges.js';
import { volumeReport } from '../volume.js';

const nick = () => getState().profile.monsterNames || {};
export const pct = (into, needed) => (needed ? Math.max(0, Math.min(100, (into / needed) * 100)) : 100);

export function expBar(into, needed, cls = '') {
  return `<div class="exp-bar ${cls}"><i style="width:${pct(into, needed)}%"></i></div>`;
}

/** Trainer card at the top of the Team tab. */
export function renderTrainerCard() {
  const s = getState();
  const { trainerLevel, totalXp } = computeTeam(s);
  const name = s.profile.name || 'Trainer';
  return `
    <section class="trainer-card">
      <div class="tc-row"><span class="tc-label">TRAINER</span><span class="tc-name">${esc(name)}</span></div>
      <div class="tc-row"><span class="tc-label">LEVEL</span><span>${trainerLevel}</span></div>
      <div class="tc-row"><span class="tc-label">EXP.</span><span>${totalXp}</span></div>
      <div class="tc-row"><span class="tc-label">TRAININGEN</span><span>${s.workouts.length}</span></div>
      ${badgeRow()}
    </section>`;
}

let selMuscle = TEAM[0];

/** FireRed party screen: the 6 monsters. Tapping one opens its spierboek (its exercises) below. */
export function renderTeamParty() {
  const { team } = computeTeam(getState());
  if (!TEAM.includes(selMuscle)) selMuscle = TEAM[0];
  const slots = team.map((t) => {
    const m = MONSTERS[t.muscle];
    return `<button class="party-slot ${t.muscle === selMuscle ? 'on' : ''}" data-action="team-pick" data-m="${esc(t.muscle)}" aria-pressed="${t.muscle === selMuscle}">
      <span class="party-sprite">${monsterSprite(t.muscle, t.form, 48, 'sprite')}</span>
      <div class="party-main">
        <div class="party-name">${esc(monsterName(t.muscle, t.form, nick()))}</div>
        ${expBar(t.into, t.needed)}
        <div class="party-sub"><span class="type-badge" style="--type:${m?.color || '#888'}">${esc(t.muscle)}</span></div>
      </div>
      <span class="party-lv">Lv${t.level}</span>
    </button>`;
  }).join('');
  return `
    <div class="party party-grid">${slots}</div>
    ${spierboek(selMuscle)}`;
}

const REC_CLS = { increase: 'up', reps: 'up', hold: 'hold', deload: 'down', new: 'new' };

/** Spierboek: the exercises of one monster's muscle group with next-session advice (replaces the old Oefeningen tab). */
function spierboek(muscle) {
  const counts = new Map(trainedExercises().map((x) => [x.id, x.count]));
  const exs = allExercises()
    .filter((e) => e.muscle === muscle)
    .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.name.localeCompare(b.name));
  const trained = exs.filter((e) => counts.get(e.id));
  const shown = trained.length ? trained : exs.slice(0, 5);
  const rows = shown.map((e) => {
    const n = counts.get(e.id);
    let pill = '<span class="rec-pill rec-pill-new">Nieuw</span>';
    if (n) {
      const rec = recommend(e, exerciseSessions(e.id), plannedSetsFor(e.id), repRangeFor(e.id));
      const top = rec.sets.filter((x) => !x.warmup).reduce((a, x) => (!a || (x.kg || 0) > (a.kg || 0) ? x : a), null);
      const arrow = { up: '↑', hold: '=', down: '↓', new: '★' }[REC_CLS[rec.type] || 'new'];
      const load = top?.kg ? `${fmtNum(top.kg)} × ${top.reps ?? '?'}` : top?.reps ? `${top.reps} reps` : esc(rec.title);
      pill = `<span class="rec-pill rec-pill-${REC_CLS[rec.type] || 'new'}">${arrow} ${load}</span>`;
    }
    return `<button class="list-item" data-action="go" data-href="#/exercise/${esc(e.id)}">
      <div class="li-main"><div class="li-title">${esc(e.name)}</div><div class="li-sub">${n ? `${n}× gedaan` : 'Nog niet gedaan'}</div></div>${pill}</button>`;
  }).join('');
  return `
    <section class="card spierboek">
      <div class="card-head"><h2>Spierboek · ${esc(muscle)}</h2>
        <button class="icon-btn icon-btn-sm" data-action="go" data-href="#/monster/${encodeURIComponent(muscle)}" aria-label="Monster bekijken">${icon('chevronRight')}</button></div>
      <div class="list list-flat">${rows || '<p class="empty">Nog geen oefeningen voor deze spiergroep.</p>'}</div>
      <div class="btn-row">
        <button class="btn btn-soft btn-sm" data-action="go" data-href="#/exercises">${icon('search')} Alle oefeningen</button>
        <button class="btn btn-soft btn-sm" data-action="ex-new">${icon('plus')} Nieuwe oefening</button>
      </div>
    </section>`;
}

/** Badges as a row of small medals at the bottom of the trainer card; tap one for its story. */
function badgeRow() {
  const badges = computeBadges();
  const got = badges.filter((b) => b.earned).length;
  return `<div class="tc-badges">
    <div class="tc-row"><span class="tc-label">BADGES</span><span>${got}/${badges.length}</span></div>
    <div class="tc-medals">${badges.map((b) => `
      <button class="tc-medal ${b.earned ? 'on' : ''}" data-action="badge-info" data-id="${b.id}" aria-label="${esc(b.name)}-badge${b.earned ? ' (behaald)' : ''}">
        ${badgeSvg(b.id, b.earned, 30)}</button>`).join('')}</div>
  </div>`;
}

export function renderMonsterDetail(muscle) {
  muscle = decodeURIComponent(muscle || '');
  const t = computeTeam().team.find((x) => x.muscle === muscle);
  const m = MONSTERS[muscle];
  if (!t || !m) return `<header class="page-head"><button class="icon-btn" data-action="back">${icon('chevronLeft')}</button></header><p class="empty">Onbekend monster.</p>`;
  const names = nick();
  const counts = new Map(trainedExercises().map((x) => [x.id, x.count]));
  const exs = allExercises()
    .filter((e) => e.muscle === muscle || e.secondary === muscle)
    .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))
    .slice(0, 8);
  const vol = volumeReport().rows.find((r) => r.muscle === muscle);
  const sets = String(Math.round(vol.sets * 2) / 2).replace('.', ',');
  const meter = Math.min(100, (vol.sets / vol.max) * 100);
  const meterCls = vol.status === 'low' ? 'is-mid' : '';
  const volText = vol.status === 'high' ? `Boven ${vol.max} sets: meer levert weinig extra op. Rust is ook groei!`
    : vol.status === 'ok' ? 'Goed bezig, je zit in de groeizone.'
    : `Nog ${String(Math.round((vol.min - vol.sets) * 2) / 2).replace('.', ',')} sets tot de groeizone.`;
  const nextEvo = EVOLVE_AT.find((l) => l > t.level);

  return `
    <header class="page-head">
      <button class="icon-btn" data-action="back" aria-label="Terug">${icon('chevronLeft')}</button>
      <h1 class="h-sm">${esc(monsterName(muscle, t.form, names))}</h1>
      <button class="icon-btn accent" data-action="mon-rename" data-m="${esc(muscle)}" aria-label="Bijnaam">${icon('edit')}</button>
    </header>
    <section class="card mon-hero">
      <div class="mon-sprite">${monsterSprite(muscle, t.form, 160, 'sprite')}</div>
      <div class="mon-stats">
        <div class="row-between"><span class="type-badge" style="--type:${m.color}">${esc(m.typeLabel || m.type)}</span><b>Lv${t.level}</b></div>
        <div class="muted small">Spiergroep: ${esc(muscle)}</div>
        ${expBar(t.into, t.needed)}
        <div class="muted small">${t.needed ? `${t.needed - t.into} EXP. tot Lv${t.level + 1}` : 'Max level!'}</div>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><div><h2>Sets deze week</h2><div class="muted small">${vol.min}–${vol.max} harde sets per week is ideaal voor spiergroei (hulpspier telt half)</div></div><b>${sets}/${vol.min}–${vol.max}</b></div>
      <div class="hp-bar sets-bar ${meterCls}"><i style="width:${meter}%"></i></div>
      <p class="muted small">${volText}${t.setsThisWeek >= WEEK_SET_CAP ? ` Na ${WEEK_SET_CAP} sets geven extra sets deze week geen set-EXP. meer.` : ''}</p>
    </section>

    <section class="card">
      <div class="card-head"><h2>Evolutie</h2></div>
      <div class="evo-line">${m.forms.map((f, i) => `
        <div class="evo ${i <= t.form ? 'got' : 'locked'}">
          ${monsterSprite(muscle, i, 64, 'sprite')}
          <span>${i <= t.form ? esc(monsterName(muscle, i, i === t.form ? names : {})) : '???'}</span>
          <small>${i === 0 ? 'Lv1' : `Lv${EVOLVE_AT[i - 1]}`}</small>
        </div>`).join('<span class="evo-arrow">▶</span>')}</div>
      ${nextEvo ? `<p class="muted small">Evolueert op Lv${nextEvo}.</p>` : '<p class="muted small">Volledig geëvolueerd!</p>'}
    </section>

    <section class="card">
      <div class="card-head"><h2>Zo verdien je EXP.</h2></div>
      <div class="xp-rules">
        <div><span>Werkset afvinken</span><b>+${XP.set}</b></div>
        <div><span>Oefening gehaald (alle reps)</span><b>+${XP.exercise}</b></div>
        <div><span>Training afgerond</span><b>+${XP.workout}*</b></div>
        <div><span>Persoonlijk record</span><b>+${XP.pr}</b></div>
        <div><span>Weekdoel gehaald (heel team)</span><b>+${XP.weekGoal}</b></div>
        <div><span>Hulpspier bij basisoefening</span><b>+${XP.secondary}</b></div>
        <div><span>Eiwitdoel gehaald (heel team, per dag)</span><b>+${XP.protein}</b></div>
      </div>
      <p class="muted small">* verdeeld over de getrainde spiergroepen.</p>
    </section>

    <h2 class="section-title">Oefeningen</h2>
    <div class="list">${exs.map((e) => `
      <button class="list-item" data-action="go" data-href="#/exercise/${esc(e.id)}">
        <div class="li-main"><div class="li-title">${esc(e.name)}</div>
        <div class="li-sub">${e.muscle === muscle ? 'Hoofdspier' : 'Hulpspier'}</div></div>
        ${counts.get(e.id) ? `<span class="badge">${counts.get(e.id)}×</span>` : ''}
      </button>`).join('')}</div>`;
}

on({
  'team-pick': (el) => { selMuscle = el.dataset.m; rerender(); },
  'badge-info': (el) => {
    const b = computeBadges().find((x) => x.id === el.dataset.id);
    if (!b) return;
    const p = b.noData ? 0 : Math.min(100, (b.cur / b.goal) * 100);
    sheetPromise(`
      <div class="badge-sheet">
        ${badgeSvg(b.id, b.earned, 96)}
        <h3 class="sheet-title">${esc(b.name.toUpperCase())}-BADGE</h3>
        <p class="sheet-text">${esc(b.desc)}</p>
        <div class="exp-bar"><i style="width:${p}%"></i></div>
        <p class="muted small">${b.earned ? 'Behaald! ' : ''}${esc(b.text)}</p>
        <div class="sheet-actions"><button class="btn btn-secondary btn-block" data-action="sheet-dismiss">Sluiten</button></div>
      </div>`);
  },
  'mon-rename': async (el) => {
    const muscle = el.dataset.m;
    const t = computeTeam().team.find((x) => x.muscle === muscle);
    const current = nick()[muscle] || '';
    const { el: sheet, result } = sheetPromise(`
      <h3 class="sheet-title">Bijnaam</h3>
      <form class="form">
        <label>Bijnaam voor ${esc(monsterName(muscle, t.form))}<input id="mon-nick" maxlength="12" value="${esc(current)}" placeholder="leeg = standaardnaam"></label>
        <div class="sheet-actions">
          <button class="btn btn-primary btn-block" data-action="sheet-resolve" data-value="save">Opslaan</button>
          <button class="btn btn-secondary btn-block" data-action="sheet-dismiss" type="button">Annuleren</button>
        </div>
      </form>`);
    const input = sheet.querySelector('#mon-nick');
    let value = current;
    input.addEventListener('input', () => { value = input.value; });
    if ((await result) !== 'save') return;
    update((s) => {
      s.profile.monsterNames = s.profile.monsterNames || {};
      const v = value.trim().toUpperCase();
      if (v) s.profile.monsterNames[muscle] = v;
      else delete s.profile.monsterNames[muscle];
    });
    toast('Bijnaam opgeslagen');
  },
});

const fmtSets = (n) => String(Math.round(n * 2) / 2).replace('.', ',');

/** Bars "sets this week vs growth zone" per muscle; rows from volumeReport() (js/volume.js). */
export function volumeRows(rows) {
  const forms = new Map(computeTeam().team.map((t) => [t.muscle, t.form]));
  const html = rows.map((r) => {
    const scale = r.max * 1.25;
    const p = (v) => Math.min(100, (v / scale) * 100);
    return `<div class="vol-row is-${r.status}">
      <span class="vol-sprite">${monsterSprite(r.muscle, forms.get(r.muscle) || 0, 28, 'sprite')}</span>
      <span class="vol-name">${esc(r.muscle)}</span>
      <div class="vol-bar"><span class="vol-zone" style="left:${p(r.min)}%;width:${p(r.max) - p(r.min)}%"></span><i style="width:${p(r.sets)}%"></i></div>
      <span class="vol-num">${fmtSets(r.sets)}<small>/${r.min}–${r.max}</small></span>
    </div>`;
  }).join('');
  return `<div class="vol-list">${html}</div>`;
}
