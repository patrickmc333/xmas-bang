// One small interface over the backend, so the page runs against Supabase or,
// with ?mock in the URL, an in-browser fake for local testing (host code: test).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

function friendly(error) {
  const msg = (error && (error.message || String(error))) || 'Something went wrong';
  if (/wrong code/.test(msg)) return 'Wrong host code.';
  if (/stale version/.test(msg)) return 'STALE';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'No connection.';
  return msg;
}

async function supabaseApi() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const run = async (q) => {
    const { data, error } = await q;
    if (error) throw new Error(friendly(error));
    return data;
  };
  return {
    board: () => run(sb.from('bang_game').select('version,state,updated_at').eq('id', 1).single()),
    card: (p_token) => run(sb.rpc('bang_card', { p_token })),
    check: (p_code) => run(sb.rpc('bang_admin_check', { p_code })),
    load: (p_code) => run(sb.rpc('bang_load', { p_code })),
    save: (p_code, p_version, p_public, p_secret, p_cards) => run(sb.rpc('bang_save', { p_code, p_version, p_public, p_secret, p_cards })),
    subscribe(onChange) {
      sb.channel('bang').on('postgres_changes', { event: '*', schema: 'public', table: 'bang_game' }, () => onChange()).subscribe();
    },
  };
}

function mockApi() {
  const KEY = 'bang-mock-db', CODE = 'test';
  const read = () => JSON.parse(localStorage.getItem(KEY) || 'null') || { version: 0, state: null, secret: null, cards: {}, updated_at: null };
  const listeners = [];
  const write = (db) => { localStorage.setItem(KEY, JSON.stringify(db)); listeners.forEach((f) => f()); };
  const clone = (x) => (x == null ? x : structuredClone(x));
  const gate = (c) => { if (c !== CODE) throw new Error(friendly({ message: 'wrong code' })); };
  const lag = () => new Promise((r) => setTimeout(r, 120));
  return {
    async board() { await lag(); const db = read(); return { version: db.version, state: clone(db.state), updated_at: db.updated_at }; },
    async card(t) { await lag(); return clone(read().cards[t] ?? null); },
    async check(c) { await lag(); return c === CODE; },
    async load(c) { await lag(); gate(c); const db = read(); return { version: db.version, state: clone(db.secret) }; },
    async save(c, version, pub, secret, cards) {
      await lag(); gate(c);
      const db = read();
      if (version !== db.version) throw new Error(friendly({ message: 'stale version' }));
      db.version++; db.state = pub; db.secret = secret; db.updated_at = new Date().toISOString();
      db.cards = Object.fromEntries((cards || []).map((x) => [x.token, x.view]));
      write(db); return db.version;
    },
    subscribe(onChange) {
      listeners.push(onChange);
      window.addEventListener('storage', (e) => { if (e.key === KEY) onChange(); });
    },
  };
}

export const isMock = new URLSearchParams(location.search).has('mock') || SUPABASE_KEY === 'REPLACE_ME';
export async function makeApi() { return isMock ? mockApi() : supabaseApi(); }
