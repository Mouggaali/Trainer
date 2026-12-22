// Cloud sync with Supabase. Local storage stays the source of truth (works offline in the gym);
// the whole state is mirrored to public.app_state (one row per user, see supabase/schema.sql).
// Changes from two devices are merged per item (js/merge.js), and an upload only replaces the cloud copy this
// device has seen: when another device was first, its changes are fetched and merged before trying again.
import { getState, replaceState, normalizeState, onSave, clearLocalData } from './store.js';
import { fingerprint, mergeStates, sameState } from './merge.js';
import { choose, todayISO } from './ui.js';

const SUPABASE_JS = './vendor/supabase.js'; // @supabase/supabase-js 2.45.4, self-hosted (tools/vendor.js)
const META_KEY = 'trainer.sync';
const BASE_KEY = 'trainer.base'; // fingerprint of the cloud copy at meta().rev, to see what changed on which side
const TIMEOUT = 30_000; // a request that hangs (bad gym network) must not block later syncs
const MAX_TRIES = 4;
const AUTH_KEY = 'trainer.auth'; // supabase-js session storage key

let sb = null;
let user = null;
let status = 'loading'; // loading | unconfigured | offline | loggedout | syncing | idle | error
let lastError = '';
let pushTimer = null;
let changes = 0; // local changes since the app opened, to notice edits made while an upload is running
let queue = Promise.resolve();
let recovery = false; // user opened a "reset password" link and must choose a new password
const listeners = new Set();

const meta = () => { try { return JSON.parse(localStorage.getItem(META_KEY)) || {}; } catch { return {}; } };
const setMeta = (m) => { try { localStorage.setItem(META_KEY, JSON.stringify({ ...meta(), ...m })); } catch { /* ignore */ } };

/** kind: 'auth' (login state changed → full re-render) or 'status' */
export function onSyncChange(fn) { listeners.add(fn); }
function emit(kind = 'status') { listeners.forEach((f) => f(kind)); }
function setStatus(s, err = '') { status = s; lastError = err; emit('status'); }

export function syncInfo() {
  const m = meta();
  return { status, email: user?.email || null, lastError, lastSyncedAt: m.lastSyncedAt || 0, dirty: !!m.dirty, configured: !!sb, recovery };
}

function getBase() { try { return JSON.parse(localStorage.getItem(BASE_KEY)); } catch { return null; } }
function clearMeta() {
  try { localStorage.removeItem(META_KEY); localStorage.removeItem(BASE_KEY); } catch { /* ignore */ }
}

/** Remember what the cloud holds now: `rev` = its updated_at exactly as the server returned it. */
function setCloudCopy(data, rev, m) {
  try {
    localStorage.setItem(BASE_KEY, JSON.stringify(fingerprint(data)));
  } catch { // storage full: without a base the merge keeps everything, a stale one could be wrong
    try { localStorage.removeItem(BASE_KEY); } catch { /* ignore */ }
  }
  setMeta({ linkedUser: user.id, rev, lastSyncedAt: Date.parse(rev), ...m });
}

function hasStoredSession() {
  try { return !!localStorage.getItem(AUTH_KEY); } catch { return false; }
}

/**
 * Login gate: 'open' (app usable), 'splash' (still loading, no saved session) or 'login'.
 * A saved session keeps the app open offline and while supabase-js loads.
 */
export function gateState() {
  if (status === 'unconfigured' || user) return 'open';
  if (hasStoredSession() && status !== 'loggedout') return 'open';
  if (status === 'loading') return 'splash';
  return 'login';
}

export function statusText() {
  const i = syncInfo();
  switch (i.status) {
    case 'unconfigured': return 'Cloud-sync niet ingesteld';
    case 'offline': return 'Offline — wijzigingen worden later gesynchroniseerd';
    case 'loggedout': return 'Niet ingelogd — data alleen op dit apparaat';
    case 'syncing': return 'Synchroniseren…';
    case 'error': return `Sync-fout: ${i.lastError}`;
    case 'idle': return i.dirty ? 'Wijzigingen nog niet geüpload' : `Gesynchroniseerd${i.lastSyncedAt ? ` · ${new Date(i.lastSyncedAt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`;
    default: return 'Laden…';
  }
}

export async function initSync() {
  let cfg;
  try { cfg = await import('./config.js'); } catch { setStatus('unconfigured'); return; }
  let createClient;
  try { ({ createClient } = await import(SUPABASE_JS)); } catch { setStatus('offline'); return; }

  sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH_KEY },
  });

  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') { recovery = true; emit('recovery'); }
    const prev = user?.id;
    user = session?.user || null;
    if (!user) { setStatus('loggedout'); if (prev) emit('auth'); return; }
    if (user.id !== prev) {
      emit('auth');
      setTimeout(() => pull(), 0); // outside the auth callback (supabase-js recommendation)
    }
  });

  const { data } = await sb.auth.getSession();
  if (!data.session) setStatus('loggedout');
  // Remove ?code=... left by a confirmation / reset-password link.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);

  onSave(() => {
    changes++;
    setMeta({ dirty: true });
    if (!user) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 1500);
  });
  document.addEventListener('visibilitychange', () => {
    if (!user) return;
    if (document.hidden) { if (meta().dirty) push(); } else pull();
  });
  window.addEventListener('online', () => { if (user) pull(); });
}

function hasOwnData(s) {
  return s.workouts.length || s.bodyweight.length || s.measurements.length;
}

/** One sync step at a time; the next one starts from the result of the previous one. */
function run(step) {
  const job = queue.then(async () => {
    if (!sb || !user) return false;
    setStatus('syncing');
    try {
      return await step();
    } catch (e) {
      fail(e);
      return false;
    }
  });
  queue = job;
  return job;
}
const pull = () => run(() => doPull());
/** Uploads the local state. Returns true on success. */
const push = () => { clearTimeout(pushTimer); return run(() => doPush()); };

const timeout = () => {
  const c = new AbortController();
  setTimeout(() => c.abort(), TIMEOUT);
  return c.signal;
};

/** Another account (or none) since the request started: its answer is not for the data on this device now. */
function sameUser(id) {
  if (user?.id !== id) throw new Error('Je bent niet meer ingelogd');
}

async function doPull(tries = 0) {
  const uid = user.id;
  const { data, error } = await sb.from('app_state').select('data, updated_at').eq('user_id', uid).abortSignal(timeout()).maybeSingle();
  if (error) throw error;
  sameUser(uid);
  if (!data) return doPush(tries, true); // nothing in the cloud yet → upload this device

  const m = meta();
  const rev = data.updated_at;
  const remote = normalizeState(data.data);

  if (m.linkedUser !== uid) {
    // First time this device is linked to this account.
    let use = 'remote';
    if (hasOwnData(getState()) && hasOwnData(remote)) {
      use = await choose('Welke data wil je houden?', 'Er staat al data in de cloud én op dit apparaat.', [
        { label: `Cloud (${remote.workouts.length} trainingen)`, value: 'remote', style: 'btn-primary' },
        { label: `Dit apparaat (${getState().workouts.length} trainingen)`, value: 'local' },
      ]) || 'remote';
      sameUser(uid);
    } else if (hasOwnData(getState())) {
      use = 'local';
    }
    if (use === 'local') {
      await backup(data.data);
      sameUser(uid);
      setCloudCopy(remote, rev, { dirty: true });
      return doPush(tries);
    }
    replaceState(remote);
    setCloudCopy(remote, rev, { dirty: false });
    setStatus('idle');
    return true;
  }

  const local = getState();
  const seen = m.rev ? m.rev === rev : m.lastSyncedAt === Date.parse(rev);
  let base = getBase();
  if (!base && !m.dirty) { // e.g. first start after the update that added merging: this device = the last cloud copy
    base = fingerprint(local);
    if (seen) setCloudCopy(local, rev);
  }
  if (seen) {
    if (m.dirty) return doPush(tries);
    setStatus('idle');
    return true;
  }

  const { state, conflicts, localNewer } = mergeStates(base, local, remote);
  const dropped = conflicts ? structuredClone(localNewer ? remote : local) : null;
  const dirty = !sameState(state, remote);
  if (!sameState(state, local)) replaceState(state);
  setCloudCopy(remote, rev, { dirty });
  if (dropped) await backup(dropped); // the same item was edited on both devices: keep the losing copy
  sameUser(uid);
  if (dirty || meta().dirty) return doPush(tries);
  setStatus('idle');
  return true;
}

async function doPush(tries = 0, create = false) {
  if (tries >= MAX_TRIES) throw new Error('Een ander apparaat slaat steeds iets op. Probeer het zo opnieuw.');
  const uid = user.id;
  const m = meta();
  if (!create && (m.linkedUser !== uid || !m.lastSyncedAt)) return doPull(tries + 1);

  const sent = structuredClone(getState());
  const sentChanges = changes;
  const row = {
    user_id: uid, data: sent, version: sent.version,
    updated_at: new Date(Math.max(Date.now(), (m.lastSyncedAt || 0) + 1)).toISOString(), // always differs from the previous one
  };
  const table = sb.from('app_state');
  const { data, error } = await (create
    ? table.upsert(row, { onConflict: 'user_id', ignoreDuplicates: true })
    : table.update(row).eq('user_id', uid).eq('updated_at', m.rev || new Date(m.lastSyncedAt).toISOString())
  ).select('updated_at').abortSignal(timeout());
  if (error) throw error;
  sameUser(uid);
  if (!data.length) return doPull(tries + 1); // another device was first

  setCloudCopy(sent, data[0].updated_at, { dirty: changes !== sentChanges });
  if (meta().lastBackupDay !== todayISO()) {
    await backup(sent);
    setMeta({ lastBackupDay: todayISO() });
  }
  setStatus('idle');
  return true;
}

async function backup(data) {
  const { error } = await sb.from('app_state_backups').insert({ user_id: user.id, data });
  if (error) console.warn('Back-up mislukt', error);
}

function fail(e) {
  console.error('Sync', e);
  // supabase/hardening.sql caps one user's data at 5 MB
  const msg = /app_state_size|check constraint/i.test(e?.message || '')
    ? 'Je data is te groot om in de cloud op te slaan (max. 5 MB). Exporteer een back-up via Instellingen.'
    : e?.message || String(e);
  setStatus(navigator.onLine === false ? 'offline' : 'error', msg);
}

// ---------- Auth (e-mail + wachtwoord) ----------
const AUTH_ERRORS = [
  [/invalid login credentials/i, 'E-mail of wachtwoord klopt niet'],
  [/email not confirmed/i, 'Bevestig eerst je e-mailadres via de link in de mail'],
  [/already registered/i, 'Dit e-mailadres heeft al een account. Log in.'],
  [/password should be at least|password should contain|weak password/i, 'Kies een wachtwoord van minstens 8 tekens met letters en cijfers'],
  [/rate limit|too many/i, 'Te veel pogingen. Wacht even en probeer opnieuw.'],
];
function authError(error) {
  const hit = AUTH_ERRORS.find(([re]) => re.test(error.message));
  return new Error(hit ? hit[1] : error.message);
}
const redirectTo = () => location.origin + location.pathname;

export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw authError(error);
}

/** Returns true when the account still needs e-mail confirmation. */
export async function signUp(email, password) {
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } });
  if (error) throw authError(error);
  return !data.session;
}

export async function resetPassword(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
  if (error) throw authError(error);
}

export async function setNewPassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw authError(error);
  recovery = false;
  emit('auth');
}

export async function syncNow() {
  if (meta().dirty) await push();
  await pull();
}

/** Uploads everything, signs out and wipes this device. Throws (and keeps the data) if the upload fails. */
export async function logout() {
  const ok = await push();
  if (!ok || meta().dirty) throw new Error('Geen verbinding: je laatste wijzigingen staan nog niet in de cloud. Probeer het straks opnieuw.');
  await sb.auth.signOut();
  clearMeta();
  clearLocalData();
}

/**
 * Deletes the account and all cloud data (Edge Function delete-account), then wipes this device.
 * Throws when offline or when the server refuses; nothing is deleted locally then.
 */
export async function deleteAccount() {
  if (!sb || !user) throw new Error('Je bent niet ingelogd');
  const { error } = await sb.functions.invoke('delete-account', { method: 'POST' });
  if (error) throw new Error('Verwijderen is niet gelukt. Controleer je verbinding en probeer het opnieuw.');
  await sb.auth.signOut().catch(() => {});
  clearMeta();
  clearLocalData();
}

export const isOnlineCapable = () => !!sb;

/** Supabase client + signed-in user for other modules (push). null when unavailable. */
export const getClient = () => sb;
export const currentUser = () => user;
