import { getState, update, exportData, importData, resetData } from '../store.js';
import { esc, on, go, icon, fmtVolume, confirmDialog, toast, sheetPromise, fmtNum } from '../ui.js';
import { barChart } from '../charts.js';
import { weeklyStats, weekStreak } from '../stats.js';
import { REST_OPTIONS, restLabel } from './templates.js';
import { renderTrainerCard, renderTeamParty, volumeRows } from './team.js';
import { pushStatus, enablePush, disablePush } from '../push.js';
import { SOUNDS, previewSound } from '../sound.js';
import { syncInfo, statusText, setNewPassword, syncNow, logout, deleteAccount } from '../sync.js';
import { volumeReport, planProposal, applyProposal, snoozeProposal } from '../volume.js';

let volWeek = 0; // 0 = this week, 1 = last week

export function renderProfile() {
  const s = getState();
  const weeks = weeklyStats(8);
  const goal = s.settings.weeklyGoal;
  const thisWeek = weeks.at(-1);
  const lastWeek = weeks.at(-2);

  return `
    <header class="page-head">
      <h1>Team</h1>
      <button class="icon-btn accent" data-action="go" data-href="#/settings" aria-label="Instellingen">${icon('gear')}</button>
    </header>
    ${renderTrainerCard()}
    <div class="muted small sync-line" data-sync-status>${esc(statusText())}</div>
    ${renderTeamParty()}

    <section class="stat-grid stat-grid-3">
      <div class="stat"><div class="stat-label">Deze week</div><div class="stat-val">${thisWeek.count}<small>/${goal}</small></div></div>
      <div class="stat"><div class="stat-label">${icon('flame')} Streak</div><div class="stat-val">${weekStreak()}<small> wk</small></div></div>
      <div class="stat"><div class="stat-label">Volume wk</div><div class="stat-val">${fmtVolume(thisWeek.volume)}</div>
        <div class="stat-sub">${lastWeek.volume ? `vorige: ${fmtVolume(lastWeek.volume)}` : ''}</div></div>
    </section>

    <section class="card">
      <div class="card-head"><div><h2>Trainingen per week</h2><div class="muted small">Doel: ${goal} per week</div></div></div>
      ${barChart({ labels: weeks.map((w) => { const d = new Date(w.start); return `${d.getDate()}/${d.getMonth() + 1}`; }), values: weeks.map((w) => w.count), goal, highlight: weeks.length - 1 })}
    </section>

    ${volumeCard()}`;
}

/** Hard working sets per muscle group this week vs the 10–20 growth zone (js/volume.js). */
function volumeCard() {
  const { rows, tips } = volumeReport(volWeek);
  return `<section class="card">
    <div class="card-head"><div><h2>Sets per spiergroep</h2><div class="muted small">Harde werksets · hulpspier telt half</div></div></div>
    <div class="segmented">${['Deze week', 'Vorige week'].map((l, i) => `<button class="${i === volWeek ? 'on' : ''}" data-action="vol-week" data-w="${i}">${l}</button>`).join('')}</div>
    ${volumeRows(rows)}
    <div class="dialog-box vol-tip">${tips.map(esc).join('<br>')}</div>
    ${volWeek ? '' : proposalHtml()}
  </section>`;
}

const setsTxt = (n) => fmtNum(Math.round(n * 2) / 2);

/** One concrete change to the templates when they give a muscle too few sets (planProposal). */
function proposalHtml() {
  const p = planProposal();
  if (!p) return '';
  return `<div class="plan-tip">
    <h3>Schema verbeteren</h3>
    <p class="small">Je schema geeft ${esc(p.muscle)} ongeveer ${setsTxt(p.sets)} ${p.sets === 1 ? 'set' : 'sets'} per week, het minimum is ${p.min}.
      ${p.isNew ? `Zet <b>${esc(p.exerciseName)}</b> (${p.add} sets) in` : `Doe ${p.add} sets extra <b>${esc(p.exerciseName)}</b> op`} <b>${esc(p.templateName)}</b>.</p>
    <div class="btn-row"><button class="btn btn-primary btn-sm" data-action="plan-apply">Voeg ${p.add} sets toe</button>
      <button class="btn btn-secondary btn-sm" data-action="plan-snooze" data-m="${esc(p.muscle)}">Niet nu</button></div>
  </div>`;
}

export function renderSettings() {
  const s = getState();
  const st = s.settings;
  return `
    <header class="page-head">
      <button class="icon-btn" data-action="back" aria-label="Terug">${icon('chevronLeft')}</button>
      <h1 class="h-sm">Instellingen</h1><span></span>
    </header>
    <section class="card form">
      <label>Naam<input data-input="set-name" data-live value="${esc(s.profile.name)}" placeholder="Je naam"></label>
      <label>Trainingen per week (doel)
        <select data-input="set-goal">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option ${n === st.weeklyGoal ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Standaard rusttijd
        <select data-input="set-rest">${REST_OPTIONS.map((v) => `<option value="${v}" ${v === st.defaultRest ? 'selected' : ''}>${restLabel(v)}</option>`).join('')}</select></label>
      <label class="check-row"><input type="checkbox" data-input="set-auto" ${st.autoApply ? 'checked' : ''}> Gewichtsadvies automatisch invullen bij start</label>
      <label class="check-row"><input type="checkbox" data-input="set-sound" ${st.sound ? 'checked' : ''}> Geluid + trilling als de rust voorbij is</label>
      <label>Geluid
        <select data-input="set-sound-id">${SOUNDS.map((x) => `<option value="${x.id}" ${x.id === st.restSound ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label>
      <label>Volume <span class="muted" id="vol-val">${st.soundVolume}%</span>
        <input type="range" id="set-volume" min="10" max="100" step="5" value="${st.soundVolume}" data-input="set-volume" data-live></label>
      <button class="btn btn-soft btn-block" type="button" data-action="sound-test">Test geluid</button>
      <p class="muted small">Het geluid klinkt over je muziek heen (die gaat even zachter) en komt door je oortjes. Het volume hangt ook af van je telefoonvolume. Op het vergrendelscherm klinkt het meldingsgeluid van je iPhone: zet Instellingen → Meldingen → Trainer → Geluiden aan en je telefoon niet op stil (of sta Trainer toe in je Focus). Met AirPods kan "Meldingen aankondigen" hem voorlezen.</p>
      <label class="check-row"><input type="checkbox" data-input="set-rir" ${st.askRir !== false ? 'checked' : ''}> Na elke set vragen hoeveel reps je nog over had (RIR)</label>
      <label class="check-row"><input type="checkbox" data-input="set-awake" ${st.keepAwake !== false ? 'checked' : ''}> Scherm aan houden tijdens een training</label>
    </section>

    ${syncCard()}

    <h2 class="section-title">Meldingen</h2>
    <section class="card" id="push-card"><p class="muted small">Laden…</p></section>

    <h2 class="section-title">Data</h2>
    <section class="card">
      <p class="muted small">Je data staat altijd ook lokaal op dit apparaat, zodat de app offline werkt.
      Een JSON-export is een extra back-up.</p>
      <button class="btn btn-soft btn-block" data-action="data-export">${icon('download')} Exporteer back-up (JSON)</button>
      <label class="btn btn-soft btn-block file-btn">${icon('upload')} Importeer back-up<input type="file" accept="application/json,.json" data-input="data-import" hidden></label>
      <button class="btn btn-danger-soft btn-block" data-action="data-reset">${icon('trash')} Alle data wissen</button>
    </section>
    <p class="muted small center">Trainer v0.4 · scherm ${screenDebug()}</p>`;
}

const PUSH_TEXT = {
  on: 'Aan. Je krijgt een melding op je vergrendelscherm zodra je rust voorbij is, met je volgende set.',
  off: 'Krijg een melding op je vergrendelscherm zodra je rust voorbij is, met je volgende set erin.',
  denied: 'Meldingen zijn geblokkeerd. Zet ze aan via iPhone-instellingen → Meldingen → Trainer.',
  install: 'Zet de app eerst op je beginscherm (Safari → Deel → Zet op beginscherm) en open hem daar.',
  unsupported: 'Deze browser ondersteunt geen pushmeldingen.',
  unconfigured: 'Pushmeldingen zijn nog niet ingesteld.',
};

/** Fills the notifications card after render (status is async). */
export async function mountSettings() {
  document.getElementById('set-volume')?.addEventListener('change', () => previewSound());
  const el = document.getElementById('push-card');
  if (!el) return;
  let st = 'unsupported';
  try { st = await pushStatus(); } catch { /* keep unsupported */ }
  el.innerHTML = `<div class="li-title">Melding als je rust voorbij is</div>
    <p class="muted small">${PUSH_TEXT[st]}</p>
    ${st === 'off' ? '<button class="btn btn-primary btn-block" data-action="push-on">Meldingen aanzetten</button>' : ''}
    ${st === 'on' ? '<button class="btn btn-secondary btn-block" data-action="push-off">Meldingen uitzetten</button>' : ''}`;
}

function screenDebug() {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return `${innerHeight}/${screen.height}${standalone ? ' · app' : ''}`;
}

function syncCard() {
  const i = syncInfo();
  let body;
  if (i.status === 'unconfigured') {
    body = '<p class="muted small">Nog niet ingesteld. Run <code>node tools/build-config.js</code> om js/config.js te maken.</p>';
  } else if (i.recovery) {
    body = `<p class="muted small">Kies een nieuw wachtwoord voor <strong>${esc(i.email || '')}</strong>.</p>
      <form class="form">
        <label>Nieuw wachtwoord<input type="password" id="sync-newpw" autocomplete="new-password" minlength="6"></label>
        <button class="btn btn-primary btn-block" data-action="sync-newpw">Wachtwoord opslaan</button>
      </form>`;
  } else if (i.email) {
    body = `<div class="li-title">${esc(i.email)}</div><div class="muted small" data-sync-status>${esc(statusText())}</div>
      <button class="btn btn-soft btn-block" data-action="sync-now">Nu synchroniseren</button>
      <button class="btn btn-secondary btn-block" data-action="sync-logout">Uitloggen</button>
      <button class="link-btn" data-action="go" data-href="#/privacy">Privacyverklaring ${icon('chevronRight')}</button>
      <button class="btn btn-danger-soft btn-block" data-action="account-delete">${icon('trash')} Account verwijderen</button>`;
  } else {
    body = `<div class="muted small" data-sync-status>${esc(statusText())}</div>`;
  }
  return `<h2 class="section-title">Cloud-sync</h2><section class="card">${body}</section>`;
}

const busy = async (el, fn) => {
  el.disabled = true;
  try { await fn(); } catch (e) { toast(e.message || 'Er ging iets mis'); } finally { el.disabled = false; }
};

on({
  'sync-newpw': (el) => busy(el, async () => {
    const pw = document.getElementById('sync-newpw').value;
    if (pw.length < 8 || !/[a-z]/i.test(pw) || !/\d/.test(pw)) throw new Error('Kies een wachtwoord van minstens 8 tekens met letters en cijfers');
    await setNewPassword(pw);
    toast('Nieuw wachtwoord opgeslagen');
  }),
  'sync-now': (el) => busy(el, syncNow),
  'account-delete': async (el) => {
    const { el: sheet, result } = sheetPromise(`
      <h3 class="sheet-title">Account verwijderen?</h3>
      <p class="sheet-text">Je account en <b>al je data</b> in de cloud worden definitief gewist: trainingen, voeding,
        lichaamsdata en back-ups. Dit kan niet ongedaan worden. Tip: exporteer eerst een back-up.</p>
      <form class="form">
        <label>Typ VERWIJDER om te bevestigen<input id="del-confirm" autocomplete="off" autocapitalize="characters"></label>
        <div class="sheet-actions">
          <button class="btn btn-danger btn-block" data-action="sheet-resolve" data-value="ok">Definitief verwijderen</button>
          <button class="btn btn-secondary btn-block" data-action="sheet-dismiss" type="button">Annuleren</button>
        </div>
      </form>`);
    const input = sheet.querySelector('#del-confirm');
    let typed = '';
    input.addEventListener('input', () => { typed = input.value; });
    if ((await result) !== 'ok') return;
    if (typed.trim().toUpperCase() !== 'VERWIJDER') return toast('Typ VERWIJDER om te bevestigen');
    busy(el, async () => {
      await deleteAccount();
      toast('Je account en data zijn verwijderd');
    });
  },
  'push-on': (el) => busy(el, async () => { await enablePush(); toast('Meldingen staan aan 🔔'); mountSettings(); }),
  'push-off': (el) => busy(el, async () => { await disablePush(); toast('Meldingen staan uit'); mountSettings(); }),
  'sync-logout': async (el) => {
    if (!(await confirmDialog('Uitloggen?', 'Je data blijft veilig in de cloud en wordt van dit apparaat gewist. Log opnieuw in om alles terug te krijgen.', 'Uitloggen'))) return;
    busy(el, logout);
  },
  'plan-apply': () => {
    const p = planProposal();
    if (!p) return;
    applyProposal(p);
    toast(`${p.add} sets ${p.exerciseName} toegevoegd aan ${p.templateName}`);
  },
  'plan-snooze': (el) => snoozeProposal(el.dataset.m),
  'vol-week': (el) => { volWeek = Number(el.dataset.w); go(location.hash); },
  'set-name': (el) => update((s) => { s.profile.name = el.value; }, { silent: true }),
  'set-goal': (el) => update((s) => { s.settings.weeklyGoal = Number(el.value); }),
  'set-rest': (el) => update((s) => { s.settings.defaultRest = Number(el.value); }),
  'set-auto': (el) => update((s) => { s.settings.autoApply = el.checked; }),
  'set-sound': (el) => update((s) => { s.settings.sound = el.checked; }),
  'set-sound-id': (el) => { update((s) => { s.settings.restSound = el.value; }, { silent: true }); previewSound(); },
  'set-volume': (el) => {
    update((s) => { s.settings.soundVolume = Number(el.value); }, { silent: true });
    const out = document.getElementById('vol-val');
    if (out) out.textContent = `${el.value}%`;
  },
  'sound-test': () => previewSound(),
  'set-rir': (el) => update((s) => { s.settings.askRir = el.checked; }),
  'set-awake': (el) => update((s) => { s.settings.keepAwake = el.checked; }),
  'data-export': () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'data-import': async (el) => {
    const file = el.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (!(await confirmDialog('Back-up importeren?', 'Je huidige data wordt vervangen door de back-up.', 'Importeren', true))) return;
    try { importData(text); toast('Back-up geïmporteerd'); } catch (e) { toast(e.message || 'Import mislukt'); }
  },
  'data-reset': async () => {
    if (!(await confirmDialog('Alle data wissen?', 'Trainingen, templates, gewicht en maten worden verwijderd. Exporteer eerst een back-up!', 'Alles wissen', true))) return;
    resetData();
    toast('Data gewist');
    go('#/workout');
  },
});

