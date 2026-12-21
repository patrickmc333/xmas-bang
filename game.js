// Pure game logic. Every function takes the game state as its first argument,
// so the same code runs on the host's full state, on the public view the board
// reads, and in the Node tests.
import { WORDS, LEVELS, MAX_CALLOUTS, WORDS_PER_CARD } from './words.js';

export const STATE_V = 2;
export const UNDO_MAX = 15;

export function rnd(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
const pick = (arr) => arr[rnd(arr.length)];
export function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function token() {
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  let s = ''; b.forEach((x) => (s += String.fromCharCode(x)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const now = () => Date.now();

const norm = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');
export function wordMatches(guess, word) {
  const g = norm(guess), w = norm(word);
  if (!g) return false;
  return g === w || g === w + 's' || g + 's' === w || g === w + 'es' || g + 'es' === w;
}

export const blankPlayer = () => ({ name: '', minor: false, level: 'default' });
export function freshState() {
  return { v: STATE_V, id: null, phase: 'setup',
    players: Array.from({ length: 12 }, blankPlayer),
    settings: { groups: ['classics', 'funny', 'fancy', 'objects', 'animals'], level: 'medium' },
    order: [], hunts: {}, log: [], callouts: {}, sent: {}, tokens: {}, undo: [] };
}

// ---------- reading the state (works on the full state and the public view) ----------
export const pname = (S, i) => (S.players[i] ? S.players[i].name : '?');
export const huntIds = (S) => Object.keys(S.hunts).map(Number);
export const openHunts = (S) => huntIds(S).filter((h) => S.hunts[h].status === 'open');
// Needs open-hunt targets, so only works on the host's full state.
export const hunterOf = (S, t) => huntIds(S).find((h) => S.hunts[h].target === t && S.hunts[h].status === 'open');
export const curWord = (S, h) => { const H = S.hunts[h]; return H.words[Math.min(H.wordIdx, H.words.length - 1)]; };

// A closed hunt means its hunter is now helping the person they banged. Follow the
// chain forward to the one member whose hunt is still open: the team's lead.
// Only closed hunts' targets are followed, so this works on the public view too.
export function frontOf(S, p) {
  let steps = 0;
  while (S.hunts[p] && S.hunts[p].status !== 'open' && steps <= S.players.length) { p = S.hunts[p].target; steps++; }
  return p;
}
export function teamOf(S, lead) {
  const members = S.players.map((_, i) => i).filter((i) => frontOf(S, i) === lead);
  return [lead, ...members.filter((i) => i !== lead)];
}

export function scores(S) {
  const bangs = S.log.filter((e) => e.type === 'bang');
  const count = {}, reached = {};
  bangs.forEach((e) => { count[e.by] = (count[e.by] || 0) + 1; reached[e.by] = reached[e.by] || {}; reached[e.by][count[e.by]] = e.t; });
  const sharp = {};
  S.log.filter((e) => e.type === 'callout' && e.correct).forEach((e) => { sharp[e.caller] = (sharp[e.caller] || 0) + 1; });
  const banged = new Set(bangs.map((e) => e.target));
  let most = null;
  const max = Math.max(0, ...Object.values(count));
  if (max > 0) most = Object.keys(count).map(Number).filter((p) => count[p] === max).sort((a, b) => reached[a][max] - reached[b][max])[0];
  let sharpest = null;
  const smax = Math.max(0, ...Object.values(sharp));
  if (smax > 0) sharpest = Object.keys(sharp).map(Number).filter((p) => sharp[p] === smax)[0];
  const standing = S.players.map((_, i) => i).filter((i) => !banged.has(i));
  return { count, max, most, first: bangs[0] ? bangs[0].by : null, sharp, smax, sharpest, standing, banged };
}

// ---------- dealing ----------
function levelFor(S, h) {
  const own = S.players[h].level;
  const L = own && own !== 'default' ? own : S.settings.level;
  return L === 'mixed' ? pick(LEVELS) : L;
}
function pickOne(groups, level, used) {
  const tryLevels = [level, ...LEVELS.filter((x) => x !== level)];
  for (const L of tryLevels) {
    const avail = groups.filter((g) => WORDS[g][L].some((w) => !used.has(w)));
    if (!avail.length) continue;
    const g = pick(avail);
    const w = pick(WORDS[g][L].filter((x) => !used.has(x)));
    used.add(w); return { w, g, l: L };
  }
  for (const g of Object.keys(WORDS)) if (!WORDS[g].adult) for (const L of LEVELS) for (const w of WORDS[g][L])
    if (!used.has(w)) { used.add(w); return { w, g, l: L }; }
  throw new Error('Word bank exhausted');
}
function groupsFor(S, h, t) {
  const adultOK = !S.players[h].minor && !S.players[t].minor; // the hunter steers to it, the target says it
  const groups = S.settings.groups.filter((g) => adultOK || !WORDS[g].adult);
  return groups.length ? groups : ['classics'];
}
function pickWords(S, h, t, used) {
  const L = levelFor(S, h), groups = groupsFor(S, h, t);
  return Array.from({ length: WORDS_PER_CARD }, () => pickOne(groups, L, used));
}
// After a correct call-out: one new word at the caught word's level, never one
// already dealt in this game.
function freshWord(S, h) {
  const H = S.hunts[h];
  const used = new Set(huntIds(S).flatMap((x) => S.hunts[x].words.map((w) => w.w)));
  return pickOne(groupsFor(S, h, H.target), curWord(S, h).l, used);
}

// Returns an error message, or null after dealing into S.
export function deal(S) {
  const players = S.players.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name);
  if (players.length < 3) return 'You need at least 3 players.';
  const seen = new Set();
  for (const p of players) {
    const k = p.name.toLowerCase();
    if (seen.has(k)) return `"${p.name}" is in twice. Make the names different.`;
    seen.add(k);
  }
  if (!S.settings.groups.length) return 'Switch on at least one word group.';
  S.players = players;
  const n = players.length;
  const order = shuffle([...Array(n).keys()]); // one big circle: no self-targets, no swaps
  const used = new Set(), hunts = {};
  order.forEach((h, i) => {
    const t = order[(i + 1) % n];
    hunts[h] = { target: t, words: pickWords(S, h, t, used), wordIdx: 0, status: 'open' };
  });
  const tokens = Object.fromEntries(players.map((_, i) => [i, token()]));
  Object.assign(S, { id: Date.now().toString(36) + rnd(1e6).toString(36), phase: 'dealt', order, hunts, tokens,
    sent: {}, log: [], callouts: {}, undo: [] });
  return null;
}

export function start(S) {
  S.phase = 'play'; S.log = [{ type: 'start', t: now() }]; S.undo = [];
  S.callouts = Object.fromEntries(S.players.map((_, i) => [i, MAX_CALLOUTS]));
}

// ---------- playing ----------
function pushUndo(S, label) {
  S.undo.push({ label, snap: JSON.stringify({ hunts: S.hunts, log: S.log, callouts: S.callouts, phase: S.phase }) });
  if (S.undo.length > UNDO_MAX) S.undo.shift();
}
export function undo(S) {
  const u = S.undo.pop(); if (!u) return null;
  Object.assign(S, JSON.parse(u.snap)); return u.label;
}
function checkOver(S) {
  if (S.phase === 'play' && openHunts(S).length <= 1) { S.phase = 'over'; S.log.push({ type: 'over', t: now() }); }
}

// Returns an error message, or null.
export function recordBang(S, target, by, self = false) {
  const h = hunterOf(S, target);
  if (h === undefined) return 'Nobody is hunting that person.';
  pushUndo(S, `Bang on ${pname(S, target)}`);
  const word = curWord(S, h).w;
  S.hunts[h].status = 'banged'; S.hunts[h].closedAt = now();
  S.log.push({ type: 'bang', t: now(), hunter: h, target, by, word, ...(self ? { self: true } : {}) });
  checkOver(S);
  return null;
}

// Returns the result, or null when nobody is hunting the caller.
export function recordCallout(S, caller, accused, guess, self = false) {
  const h = hunterOf(S, caller);
  if (h === undefined) return null;
  const H = S.hunts[h];
  const word = curWord(S, h).w;
  const correct = teamOf(S, h).includes(accused) && wordMatches(guess, word);
  pushUndo(S, `Call-out by ${pname(S, caller)}`);
  let res;
  if (correct) {
    // The hunt goes on with a fresh word. (A game dealt before 1-word cards still
    // holds unused backups: use those first.)
    if (H.wordIdx + 1 >= H.words.length) H.words.push(freshWord(S, h));
    H.wordIdx++;
    S.log.push({ type: 'callout', t: now(), caller, accused, hunter: h, correct: true, word, n: H.wordIdx, ...(self ? { self: true } : {}) });
    res = { correct: true, word, hunter: h, caller };
  } else {
    S.callouts[caller] = Math.max(0, (S.callouts[caller] ?? MAX_CALLOUTS) - 1);
    S.log.push({ type: 'callout', t: now(), caller, accused, correct: false, left: S.callouts[caller], ...(self ? { self: true } : {}) });
    res = { correct: false, caller, left: S.callouts[caller] };
  }
  checkOver(S);
  return res;
}

// ---------- what leaves the host phone ----------
// Everything on the public board. Open hunts keep their target and words off it;
// a closed hunt's target is already public (the log says who banged whom).
export function publicView(S) {
  const hunts = {};
  for (const h of huntIds(S)) {
    const H = S.hunts[h];
    hunts[h] = { status: H.status, wordIdx: H.wordIdx, ...(H.status !== 'open' ? { target: H.target } : {}) };
  }
  return { v: STATE_V, id: S.id, phase: S.phase, players: S.players.map((p) => ({ name: p.name })),
    hunts, log: S.log, callouts: S.callouts };
}

// One card per player, read through its secret link. It holds the live word and
// the words already caught, never a word it hasn't reached.
export function cardView(S, i) {
  const H = S.hunts[i];
  const word = H.status === 'open' ? curWord(S, i) : null;
  const bangedBy = S.log.find((e) => e.type === 'bang' && e.target === i);
  const mine = S.log.find((e) => e.type === 'bang' && e.hunter === i);
  const lead = frontOf(S, i);
  const L = S.hunts[lead];
  const helping = H.status !== 'open' && lead !== i && L && L.status === 'open'
    ? { lead: pname(S, lead), target: pname(S, L.target), targetIdx: L.target, word: curWord(S, lead) }
    : null;
  return {
    v: STATE_V, game: S.id, phase: S.phase, name: pname(S, i), me: i,
    players: S.players.map((p) => p.name),
    hunted: hunterOf(S, i) !== undefined,
    status: H.status, target: pname(S, H.target), targetIdx: H.target, word,
    burned: H.words.slice(0, H.wordIdx).map((x) => x.w),
    bangs: S.log.filter((e) => e.type === 'bang' && e.by === i).length,
    bangedBy: bangedBy ? pname(S, bangedBy.by) : null,
    myBang: mine ? { by: pname(S, mine.by), word: mine.word } : null,
    callouts: S.callouts[i] ?? MAX_CALLOUTS,
    team: teamOf(S, lead).map((m) => pname(S, m)),
    helping,
  };
}
export const cardViews = (S) => (S.phase === 'setup' ? [] : S.players.map((_, i) => ({ token: S.tokens[i], view: cardView(S, i) })));

// ---------- self-serve claims from player cards ----------
export const tokenOwner = (S, token) => { const k = Object.keys(S.tokens || {}).find((i) => S.tokens[i] === token); return k === undefined ? -1 : +k; };
export const CLAIMS_KEEP = 300;

// Checks one claim against the game as it is now. Returns { ok, reason } without changing anything.
export function checkClaim(S, i, kind, payload) {
  if (S.phase !== 'play') return { ok: false, reason: "The game isn't running." };
  if (i < 0 || !S.hunts[i]) return { ok: false, reason: 'That card is from an old deal.' };
  if (kind === 'bang') {
    const lead = frontOf(S, i), L = S.hunts[lead];
    const who = lead === i ? "You're" : `${pname(S, lead)} is`;
    if (!L || L.status !== 'open') return { ok: false, reason: lead === i ? "You're not hunting anyone any more." : 'Nobody is left to hunt.' };
    // The card sends the target it showed, so a bang can't land on a target that changed in
    // the meantime. A card from before that existed sends none: use the current target.
    const t = payload?.target;
    if (Number.isInteger(t) && L.target !== t) return { ok: false, reason: `${who} not hunting ${pname(S, t)} any more. Someone may have got there first.` };
    return { ok: true, lead, target: L.target };
  }
  if (kind === 'callout') {
    const a = payload?.accused, guess = String(payload?.guess ?? '').trim();
    if (hunterOf(S, i) === undefined) return { ok: false, reason: 'Nobody is hunting you any more.' };
    if ((S.callouts[i] ?? MAX_CALLOUTS) <= 0) return { ok: false, reason: "You've no call-outs left." };
    if (!Number.isInteger(a) || a === i || !S.players[a]) return { ok: false, reason: 'Pick someone else to accuse.' };
    if (!guess) return { ok: false, reason: 'Type the word you think they want.' };
    return { ok: true, accused: a, guess: guess.slice(0, 40) };
  }
  return { ok: false, reason: 'Unknown claim.' };
}

// Applies one claim. Returns { status: 'applied' | 'rejected', result } for the player's card.
// The outcome is kept in S.claimOut, so a claim seen twice (say, after a reload
// before the save went through) is re-reported, never re-applied.
export function applyClaim(S, claim) {
  S.claimOut = S.claimOut || {};
  if (S.claimOut[claim.id]) return S.claimOut[claim.id];
  const i = tokenOwner(S, claim.token);
  const c = checkClaim(S, i, claim.kind, claim.payload);
  let out;
  if (!c.ok) out = { status: 'rejected', result: { reason: c.reason } };
  else if (claim.kind === 'bang') {
    const word = curWord(S, c.lead).w;
    recordBang(S, c.target, i, true);
    out = { status: 'applied', result: { target: pname(S, c.target), word } };
  } else {
    const r = recordCallout(S, i, c.accused, c.guess, true);
    out = { status: 'applied', result: r.correct
      ? { correct: true, accused: pname(S, c.accused), word: r.word }
      : { correct: false, accused: pname(S, c.accused), left: r.left } };
  }
  return keepClaim(S, claim.id, out);
}
export function keepClaim(S, id, out) {
  S.claimOut = S.claimOut || {};
  S.claimOut[id] = out;
  const ids = Object.keys(S.claimOut).map(Number).sort((x, y) => x - y);
  for (const old of ids.slice(0, Math.max(0, ids.length - CLAIMS_KEEP))) delete S.claimOut[old];
  return out;
}
