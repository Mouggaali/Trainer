// Three-way merge of the app state for cloud sync (used by sync.js). No storage or network in here.
// `base` = fingerprint of the cloud copy this device saw last. Per item (a workout, a meal, a weighing, a setting):
//  - changed on one side only → that side wins, also when the change is a deletion;
//  - changed on both sides → the copy saved last wins, but an edit always beats a deletion.
// Without a base nothing counts as deleted: everything that exists on either side is kept.

/** Lists of items with an id. */
const LISTS = ['customExercises', 'templates', 'workouts', 'bodyweight', 'measurements', 'foods', 'foodLog', 'meals'];
/** Objects that are merged per key; every other value is one unit. */
const MAPS = new Set(['profile', 'profile/monsterNames', 'settings', 'settings/barKg', 'settings/planSnooze', 'exerciseOverrides', 'exerciseNotes']);
const SKIP = new Set([...LISTS, 'version', 'modifiedAt', 'active']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** JSON with sorted keys: Postgres (jsonb) returns objects with their keys in another order. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join()}]`;
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join()}}`;
  return JSON.stringify(v);
}

/** Short 53-bit hash (cyrb53) of a value; undefined for a missing value. */
function hash(v) {
  if (v === undefined) return undefined;
  const str = canonical(v);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Map of id → item. Items without an id or with a double id keep their own entry, so none is lost. */
function byId(list) {
  const out = new Map();
  for (const x of list || []) {
    const id = String(x?.id ?? hash(x));
    let key = id;
    for (let n = 2; out.has(key); n++) key = `${id}#${n}`;
    out.set(key, x);
  }
  return out;
}

/** { path: value } of everything outside the lists. */
function flatten(obj, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    if (!prefix && SKIP.has(k)) continue;
    const path = prefix + k;
    if (MAPS.has(path) && isObj(v)) flatten(v, `${path}/`, out);
    else out.set(path, v);
  }
  return out;
}

/** Compact description of a state, small enough to keep in localStorage next to the state itself. */
export function fingerprint(state) {
  const lists = {};
  for (const l of LISTS) lists[l] = [...byId(state[l])].map(([id, x]) => [id, hash(x)]);
  return { lists, values: [...flatten(state)].map(([p, v]) => [p, hash(v)]), active: hash(state.active ?? null) };
}

export const sameState = (a, b) => canonical({ ...a, modifiedAt: 0 }) === canonical({ ...b, modifiedAt: 0 });

/** Order of the merged ids: the side that moved items decides, items only the other side has come last. */
function mergeOrder(base, local, remote, localNewer) {
  const inAll = (id) => base.has(id) && local.has(id) && remote.has(id);
  const order = (m) => [...m.keys()].filter(inAll).join('\n');
  const [b, l, r] = [order(base), order(local), order(remote)];
  const localFirst = l === r || r === b || (l !== b && localNewer);
  return [...new Set(localFirst ? [...local.keys(), ...remote.keys()] : [...remote.keys(), ...local.keys()])];
}

const doneSets = (w) => (w?.exercises || []).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

/**
 * @param base    fingerprint() of the last cloud copy this device saw, or null
 * @param local   state on this device
 * @param remote  state in the cloud (normalized)
 * @returns {{ state, conflicts, localNewer }} conflicts = number of items where one of two edits was dropped
 */
export function mergeStates(base, local, remote) {
  const localNewer = (local.modifiedAt || 0) >= (remote.modifiedAt || 0);
  let conflicts = 0;

  const pick = (b, l, r) => {
    const hl = hash(l), hr = hash(r);
    if (hl === hr || hr === b) return l;
    if (hl === b) return r;
    if (l === undefined) return r;
    if (r === undefined) return l;
    conflicts++;
    return localNewer ? l : r;
  };

  const state = { version: local.version, modifiedAt: Math.max(local.modifiedAt || 0, remote.modifiedAt || 0) };

  const values = new Map(base?.values);
  const lv = flatten(local), rv = flatten(remote);
  for (const path of new Set([...lv.keys(), ...rv.keys()])) {
    const v = pick(values.get(path), lv.get(path), rv.get(path));
    const map = [...MAPS].filter((m) => path.startsWith(`${m}/`)).sort((a, b) => b.length - a.length)[0];
    let target = state;
    if (map) for (const k of map.split('/')) target = target[k] ??= {};
    if (v !== undefined) target[map ? path.slice(map.length + 1) : path] = v;
  }
  for (const m of MAPS) { // empty objects have no paths of their own
    const [a, b] = m.split('/');
    if (!b) state[a] ??= {};
    else if (isObj(local[a]?.[b]) || isObj(remote[a]?.[b])) state[a][b] ??= {};
  }

  for (const l of LISTS) {
    const b = new Map(base?.lists?.[l]);
    const ll = byId(local[l]), rl = byId(remote[l]);
    const before = conflicts;
    state[l] = mergeOrder(b, ll, rl, localNewer)
      .map((id) => pick(b.get(id), ll.get(id), rl.get(id)))
      .filter((x) => x !== undefined);
    if (l === 'foods') conflicts = before; // only "last used" differs: not worth a backup
  }
  state.bodyweight = oneWeighingPerDay(state.bodyweight, localNewer ? local : remote);

  state.active = mergeActive();
  return { state, conflicts, localNewer };

  /** The running workout: never drop done sets for a cancel elsewhere; gone once it has been finished. */
  function mergeActive() {
    const l = local.active ?? null, r = remote.active ?? null;
    const hl = hash(l), hr = hash(r);
    let a;
    if (hl === hr || (base && hr === base.active)) a = l;
    else if (base && hl === base.active) a = r;
    else if (!l || !r) a = l || r;
    else {
      conflicts++;
      if (l.id === r.id || doneSets(l) === doneSets(r)) a = localNewer ? l : r;
      else a = doneSets(l) > doneSets(r) ? l : r;
    }
    return a && state.workouts.some((w) => w.id === a.id) ? null : a;
  }
}

/** The app keeps one weighing per day; both devices may have added one for the same day. */
function oneWeighingPerDay(list, newest) {
  const own = new Set((newest.bodyweight || []).map((x) => x.id));
  const days = new Map();
  for (const x of list) {
    const other = days.get(x.date);
    if (!other || (own.has(x.id) && !own.has(other.id))) days.set(x.date, x);
  }
  return list.filter((x) => days.get(x.date) === x);
}
