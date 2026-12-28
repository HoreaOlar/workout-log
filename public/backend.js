// Everything that talks to Supabase. The rest of the app only uses the exported functions.
// Every set is first written to this device (IndexedDB) and marked "dirty", then sent. So logging
// works offline, and nothing is lost if the page closes before the connection returns.
import {SUPABASE_URL, SUPABASE_KEY} from './config.js';

const AUTH_KEY = 'wl-auth', USER_KEY = 'wl-user';
let sb, me = null, idb, rows = new Map(), cursor = null, synced = false, busy = false, again = false, leaving = false, timer, next = () => {};

/* the copy on this device */
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('workout-log', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('sets', {keyPath: ['user_id', 'day', 'id']});
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const mine = () => IDBKeyRange.bound([me], [me, []]);
const tx = (mode, fn) => !idb ? Promise.resolve() : new Promise((ok, no) => {
  const t = idb.transaction('sets', mode), r = fn(t.objectStore('sets'));
  t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error);
});
const keep = list => tx('readwrite', s => { list.forEach(r => s.put(r)); });
const key = r => r.day + '|' + r.id;
const dirty = () => [...rows.values()].filter(r => r.dirty);

function emit(error) {
  const days = {};
  for (const r of rows.values()) (days[r.day] ??= {})[r.id] = {x: r.exercise ?? undefined, k: r.kind ?? undefined, a: r.a ?? 0, b: r.b ?? 0, t: r.logged_at, del: r.deleted};
  next({days, cached: !synced, pending: dirty().length > 0, error});
}

/* sending and receiving */
async function push() {
  for (let list; (list = dirty().slice(0, 500)).length;) {
    const {error} = await sb.from('sets').upsert(list.map(({dirty, updated_at, ...r}) => r), {onConflict: 'user_id,day,id'});
    if (error) throw error;
    const sent = list.filter(r => rows.get(key(r)) === r).map(r => ({...r, dirty: false})); // skip any changed meanwhile
    sent.forEach(r => rows.set(key(r), r));
    await keep(sent);
  }
}
async function pull() {
  // Only what changed since last time, with a minute's overlap for writes that finished out of order.
  const since = cursor && new Date(Date.parse(cursor) - 60000).toISOString(), size = 1000;
  for (let from = 0; ; from += size) {
    let q = sb.from('sets').select('*').order('updated_at').order('day').order('id').range(from, from + size - 1);
    if (since) q = q.gte('updated_at', since);
    const {data, error} = await q;
    if (error) throw error;
    const fresh = data.filter(r => !rows.get(key(r))?.dirty).map(r => ({...r, a: r.a === null ? null : +r.a, b: r.b === null ? null : +r.b, dirty: false}));
    fresh.forEach(r => rows.set(key(r), r));
    await keep(fresh);
    if (data.length) cursor = data.at(-1).updated_at;
    if (data.length < size) return;
  }
}
async function sync() {
  if (!me) return;
  if (busy) { again = true; return; }
  busy = true; clearTimeout(timer);
  const who = me;
  try {
    do { again = false; await push(); await pull(); } while (again && me === who);
    synced = true; if (me === who) emit();
  } catch (e) {
    console.error(e);
    // Codes starting with 22, 23 or 42 mean the database refused the data. Anything else is a connection problem.
    if (me === who) { if (/^(22|23|42)/.test(e?.code)) emit(e); else emit(); timer = setTimeout(sync, 15000); }
  } finally { busy = false; }
}

export async function init(onUser) {
  if (SUPABASE_URL.includes('YOUR-PROJECT')) throw Object.assign(new Error('config.js is not filled in'), {setup: true});
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {auth: {flowType: 'pkce', storageKey: AUTH_KEY}});
  const u = new URL(location.href), problem = u.searchParams.get('error_description') || new URLSearchParams(u.hash.slice(1)).get('error_description');
  if (problem) history.replaceState(null, '', u.pathname);
  const read = () => { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } };
  let shown;
  const show = user => { if (shown === (user?.id ?? null)) return; shown = user?.id ?? null; onUser(user, problem); };
  // Without a connection an expired session can't be renewed, but the person is still the same one.
  if (localStorage.getItem(AUTH_KEY) && read()) show(read());
  sb.auth.onAuthStateChange((event, session) => setTimeout(() => {
    if (leaving) return;
    if (session) {
      const s = session.user, m = s.user_metadata || {}, user = {id: s.id, email: s.email || '', name: m.full_name || m.name || ''};
      localStorage.setItem(USER_KEY, JSON.stringify(user));
      show(user); sync();
    } else if (event === 'SIGNED_OUT' || !localStorage.getItem(AUTH_KEY)) { localStorage.removeItem(USER_KEY); show(null); }
  }));
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
export async function signIn() {
  const {error} = await sb.auth.signInWithOAuth({provider: 'google', options: {redirectTo: location.origin + location.pathname, queryParams: {prompt: 'select_account'}}});
  if (error) throw error;
}

/** Calls onChange({days: {date: sets}, cached, pending, error}) with this device's copy, then after every change. */
export async function watch(uid, onChange) {
  me = uid; next = onChange; rows = new Map(); cursor = null; synced = false;
  try {
    idb ??= await open();
    for (const r of await tx('readonly', s => s.getAll(mine())) || []) {
      const k = key(r); if (!rows.has(k)) rows.set(k, r);
      if (r.updated_at && (!cursor || Date.parse(r.updated_at) > Date.parse(cursor))) cursor = r.updated_at;
    }
  } catch (e) { console.error('No storage on this device', e); }
  if (rows.size) emit();
  sync();
}
function change(day, id, v) {
  const o = rows.get(day + '|' + id) || {user_id: me, day, id, exercise: null, kind: null, a: null, b: null, logged_at: 0, deleted: false};
  const r = {...o, dirty: true};
  if ('x' in v) r.exercise = v.x; if ('k' in v) r.kind = v.k; if ('a' in v) r.a = v.a; if ('b' in v) r.b = v.b;
  if ('t' in v) r.logged_at = v.t; if ('del' in v) r.deleted = v.del;
  rows.set(day + '|' + id, r);
  return r;
}
/** Adds or changes one set. Resolves once it is safe on this device; sending follows by itself. */
export async function save(day, id, v) {
  const r = change(day, id, v);
  emit();
  try { await keep([r]); } finally { sync(); }
}
/** Changes several sets of one day together, as {id: change}. */
export async function saveMany(day, all) {
  const list = Object.keys(all).map(id => change(day, id, all[id]));
  emit();
  try { await keep(list); } finally { sync(); }
}
/** Adds many sets at once, as {date: {id: set}}. */
export async function importDays(all) {
  const list = [];
  for (const day in all) for (const id in all[day]) list.push(change(day, id, {...all[day][id], del: false}));
  emit();
  try { await keep(list); } finally { sync(); }
}
async function forget() {
  const uid = me; if (idb) await tx('readwrite', s => { s.delete(IDBKeyRange.bound([uid], [uid, []])); });
  me = null; localStorage.removeItem(USER_KEY); localStorage.removeItem(AUTH_KEY);
}
/** Signs out here and removes this device's copy. */
export async function leave() {
  leaving = true; // so the page doesn't reload before this device's copy is gone
  const {error} = await sb.auth.signOut({scope: 'local'});
  if (error) { leaving = false; throw error; }
  await forget();
}
/** Deletes the account and every set in it. */
export async function removeAccount() {
  const {error} = await sb.rpc('delete_my_account');
  if (error) throw error;
  leaving = true;
  await forget();
}
