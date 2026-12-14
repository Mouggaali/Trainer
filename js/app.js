import { getState, update, subscribe } from './store.js';
import { actions, on, setRerender, icon, esc, fmtClock, fmtElapsed, fmtNum, toast, closeSheet } from './ui.js';
import { playRestSound } from './sound.js';
import { renderHome, renderTemplateEditor } from './views/templates.js';
import { renderActive, mountActive, nextSet, restPushText } from './views/active.js';
import { cancelRestPush, scheduleRestPush, PUSH_LEAD_MS } from './push.js';
import { renderHistory, renderWorkoutDetail, renderProgress } from './views/history.js';
import { renderProfile, renderSettings, mountSettings } from './views/profile.js';
import { renderExercises, mountExercises, renderExerciseDetail } from './views/exercises.js';
import { renderBodyTab, mountBodyTab, renderMeasureForm } from './views/body.js';
import { renderFoodAdd, mountFoodAdd } from './views/food.js';
import { renderMonsterDetail } from './views/team.js';
import { renderWorkoutEdit } from './views/workout-edit.js';
import { initSync, onSyncChange, statusText, gateState } from './sync.js';
import { renderLogin, renderSplash } from './views/login.js';
import { renderPrivacy } from './views/privacy.js';

const routes = {
  workout: { render: renderHome, tab: 'workout' },
  active: { render: renderActive, mount: mountActive, tab: null },
  template: { render: renderTemplateEditor, tab: 'workout' },
  history: { render: (id) => (id ? renderWorkoutDetail(id) : renderHistory()), tab: 'history' },
  'workout-edit': { render: renderWorkoutEdit, tab: 'history' },
  progress: { render: renderProgress, tab: 'history' },
  profile: { render: renderProfile, tab: 'profile' },
  privacy: { render: renderPrivacy, tab: 'profile' },
  settings: { render: renderSettings, mount: mountSettings, tab: 'profile' },
  exercises: { render: (id) => renderExercises(id), mount: mountExercises, tab: 'profile' },
  exercise: { render: renderExerciseDetail, tab: 'profile' },
  monster: { render: renderMonsterDetail, tab: 'profile' },
  body: { render: renderBodyTab, mount: mountBodyTab, tab: 'body' },
  'food-add': { render: renderFoodAdd, mount: mountFoodAdd, tab: 'body' },
  measure: { render: renderMeasureForm, tab: 'body' },
};

// Four tabs; the exercises live inside Team (spierboek per monster).
const TABS = [
  { id: 'profile', label: 'Team', icon: 'user', href: '#/profile' },
  { id: 'workout', label: 'Train', icon: 'dumbbell', href: '#/workout' },
  { id: 'history', label: 'Dagboek', icon: 'calendar', href: '#/history' },
  { id: 'body', label: 'Lichaam', icon: 'body', href: '#/body' },
];

function parseRoute() {
  const [root, param] = location.hash.replace(/^#\/?/, '').split('/');
  return { root: routes[root] ? root : 'workout', param: param ? decodeURIComponent(param) : undefined };
}

const view = document.getElementById('view');

let lastGate = null;

// Keep the screen awake during a workout so the rest timer and next set stay visible.
let wakeLock = null;
let wakePending = false;
async function syncWakeLock() {
  const s = getState();
  const want = lastGate === 'open' && !!s.active && s.settings.keepAwake !== false && !document.hidden;
  if (!('wakeLock' in navigator) || wakePending) return;
  try {
    if (want && !wakeLock) {
      wakePending = true;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      const w = wakeLock;
      wakeLock = null;
      await w.release();
    }
  } catch {
    wakeLock = null; // e.g. low battery mode or not allowed
  } finally {
    wakePending = false;
  }
}

function render() {
  lastGate = gateState();
  if (lastGate !== 'open') {
    // Login gate: nothing of the app is shown until the user is signed in (except the privacy statement).
    const publicPage = parseRoute().root === 'privacy';
    view.innerHTML = publicPage ? renderPrivacy() : lastGate === 'splash' ? renderSplash() : renderLogin();
    document.body.dataset.route = 'login';
    for (const id of ['tabbar', 'workout-bar', 'rest-bar']) document.getElementById(id).innerHTML = '';
    document.body.classList.remove('has-workout-bar', 'has-rest');
    return;
  }
  const { root, param } = parseRoute();
  const r = routes[root];
  view.innerHTML = r.render(param);
  r.mount?.(param);
  document.body.dataset.route = root;
  renderTabbar(r.tab);
  renderWorkoutBar(root);
  renderRestBar();
  syncWakeLock();
}

function renderTabbar(tab) {
  document.getElementById('tabbar').innerHTML = TABS.map((t) => `
    <a href="${t.href}" class="tab ${t.id === tab ? 'on' : ''}">
      ${icon(t.icon)}<span>${t.label}</span></a>`).join('');
}

function renderWorkoutBar(root) {
  const a = getState().active;
  const el = document.getElementById('workout-bar');
  const show = a && root !== 'active';
  document.body.classList.toggle('has-workout-bar', !!show);
  el.innerHTML = show ? `
    <a href="#/active" class="wbar"><span class="pulse"></span>
      <span class="wbar-name">${esc(a.name)}</span>
      <span class="wbar-time" data-elapsed="${a.startedAt}">${fmtElapsed(Date.now() - a.startedAt)}</span>
      ${icon('chevronRight')}</a>` : '';
}

function renderRestBar() {
  const r = getState().active?.rest;
  const el = document.getElementById('rest-bar');
  document.body.classList.toggle('has-rest', !!r);
  if (!r) { el.innerHTML = ''; return; }
  // On the workout screen the next set is already big on screen: one slim bar, so the steppers stay visible.
  if (document.body.dataset.route === 'active') {
    el.innerHTML = `
      <div class="rest rest-compact">
        <div class="rest-fill" data-rest-fill></div>
        <button class="rest-btn" data-action="rest-adj" data-d="-15">−15</button>
        <div class="rest-mid"><small>Rust</small><span data-rest-left>${fmtClock((r.endsAt - Date.now()) / 1000)}</span></div>
        <button class="rest-btn" data-action="rest-adj" data-d="15">+15</button>
        <button class="rest-btn rest-skip" data-action="rest-skip">Skip</button>
      </div>`;
    tick();
    return;
  }
  const n = nextSet(getState().active, r.ex ?? 0);
  const next = n
    ? `<div class="rest-next"><small>Volgende</small><b>${esc(n.name)}</b><span>${n.kg != null ? `${fmtNum(n.kg)} kg × ` : ''}${n.reps ?? '–'} reps · ${n.label}</span></div>`
    : '<div class="rest-next"><small>Volgende</small><b>Alle sets gedaan!</b><span>Tik op Klaar om af te ronden</span></div>';
  el.innerHTML = `
    <div class="rest rest-has-next">${next}
      <div class="rest-fill" data-rest-fill></div>
      <button class="rest-btn" data-action="rest-adj" data-d="-15">−15</button>
      <div class="rest-mid"><small>Rust</small><span data-rest-left>${fmtClock((r.endsAt - Date.now()) / 1000)}</span></div>
      <button class="rest-btn" data-action="rest-adj" data-d="15">+15</button>
      <button class="rest-btn rest-skip" data-action="rest-skip">Skip</button>
    </div>`;
  tick();
}

function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-elapsed]').forEach((el) => { el.textContent = fmtElapsed(now - Number(el.dataset.elapsed)); });
  if (lastGate !== 'open') return;
  const a = getState().active;
  const r = a?.rest;
  if (!r) return;
  const left = (r.endsAt - now) / 1000;
  // App is visible at the end of the rest (screen on): cancel the lock-screen push to avoid a double alert.
  // (before the push is sent: it fires PUSH_LEAD_MS early, cancelling takes a moment too)
  if (left <= PUSH_LEAD_MS / 1000 + 3 && !document.hidden && !r.pushCancelled) {
    r.pushCancelled = true;
    cancelRestPush();
  }
  if (left <= 0) {
    update((s) => { s.active.rest = null; }, { silent: true });
    renderRestBar();
    // iOS freezes the app while the screen is locked: a rest that ended long ago was already announced by the
    // push notification, so no late bell when the app is reopened.
    if (left > -3 && !document.hidden) {
      if (getState().settings.sound) {
        playRestSound();
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      }
      toast('Rust voorbij — volgende set! 💪');
    }
    return;
  }
  const t = document.querySelector('[data-rest-left]');
  if (t) t.textContent = fmtClock(left);
  const f = document.querySelector('[data-rest-fill]');
  if (f) f.style.width = `${Math.max(0, Math.min(100, (left / r.total) * 100))}%`;
}

// ---------- Event delegation ----------
on({ back: () => (history.length > 1 ? history.back() : (location.hash = '#/workout')) });

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});
const onInput = (e) => {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  if (e.type === 'input' && !('live' in el.dataset)) return;
  if (e.type === 'change' && 'live' in el.dataset) return;
  actions[el.dataset.input]?.(el, e);
};
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);
document.addEventListener('focusin', (e) => { if (e.target.matches('.set-input')) setTimeout(() => e.target.select(), 0); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
// Forms never navigate (the CSP blocks inline onsubmit handlers); buttons use data-action instead.
document.addEventListener('submit', (e) => e.preventDefault());

window.addEventListener('hashchange', () => { closeSheet(); view.scrollTop = 0; render(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
  else {
    // Screen locked after the lock-screen push was cancelled (last seconds of the rest): plan it again.
    const a = getState().active;
    const r = a?.rest;
    if (r?.pushCancelled && r.endsAt > Date.now()) {
      r.pushCancelled = false;
      const t = restPushText(a, r.ex);
      scheduleRestPush(r.endsAt, t.title, t.body);
    }
  }
  syncWakeLock();
});

// iOS home-screen bug: the app window can be one status bar shorter than the screen; the home indicator then
// sits outside the app and the tabbar needs no extra bottom padding (see html.ios-short in styles.css).
function checkShortViewport() {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const short = standalone && innerHeight > innerWidth && screen.height - innerHeight > 20;
  document.documentElement.classList.toggle('ios-short', short);
}
checkShortViewport();
setTimeout(checkShortViewport, 600); // iOS may grow the window just after launch without a resize event
addEventListener('resize', checkShortViewport);
document.addEventListener('visibilitychange', checkShortViewport);

setRerender(render);
subscribe(render);
onSyncChange((kind) => {
  if (kind === 'recovery') { location.hash = '#/settings'; return render(); }
  if (kind === 'auth' || gateState() !== lastGate) return render();
  document.querySelectorAll('[data-sync-status]').forEach((el) => { el.textContent = statusText(); });
});
render();
setInterval(tick, 250);
initSync();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
