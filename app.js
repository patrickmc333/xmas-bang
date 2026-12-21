import { WORDS, LEVEL_LABEL, MAX_CALLOUTS, WORDS_PER_CARD } from './words.js';
import * as G from './game.js';
import { makeApi, isMock } from './api.js';

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function readStore(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeStore(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = 'toast'), err ? 4200 : 2600);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}
const siteBase = () => location.href.split('#')[0];
const groupLabel = (g) => (WORDS[g] ? WORDS[g].label : g);

// ---------- routing ----------
function route() {
  const h = location.hash;
  if (h.startsWith('#t=')) return { mode: 'card', token: decodeURIComponent(h.slice(3)) };
  if (h === '#host') return { mode: 'host' };
  if (h === '#tv') return { mode: 'tv' };
  if (h === '#rules') return { mode: 'public', tab: 'rules' };
  return { mode: 'public', tab: 'board' };
}

let api = null;
const UI = { tab: null, modal: null, peek: null, peekTimer: null, cardTab: 'card' };

// ---------- shared pieces ----------
function heroHTML(kicker, sub) {
  return `<header class="hero"><span class="kicker">${kicker}</span><h1 class="logo">Bang<span>!</span></h1>${sub ? `<p>${sub}</p>` : ''}</header>`;
}
function navHTML(tabs, current, action = 'tab') {
  return tabs.map(([k, label, icon]) => `<button class="${current === k ? 'on' : ''}" data-action="${action}" data-tab="${k}"><span class="ico">${icon}</span>${label}</button>`).join('');
}
function setShell({ top = '', main = '', nav = '', cls = '' }) {
  document.body.className = cls;
  $('#top').innerHTML = top; $('#top').hidden = !top;
  $('#app').innerHTML = main;
  $('#tabs').innerHTML = nav; $('#tabs').hidden = !nav;
}
function lastEventLine(P) {
  const e = [...(P?.log || [])].reverse().find((x) => x.type !== 'start') || P?.log?.[0];
  return e ? `<span class="now-dot"></span>${logLine(P, e, true)}` : '';
}

function logLine(P, e, plain = false) {
  const N = (i) => (plain ? esc(G.pname(P, i)) : `<b>${esc(G.pname(P, i))}</b>`);
  switch (e.type) {
    case 'start': return '🎄 Game on. Cards are live.';
    case 'bang': return `💥 ${N(e.by)} banged ${N(e.target)} with “${esc(e.word)}”${e.by !== e.hunter ? ` <span class="faint">(helping ${esc(G.pname(P, e.hunter))})</span>` : ''}${e.self && !plain ? ' <span class="faint" title="Reported from their card">📱</span>' : ''}`;
    case 'callout': return e.correct
      ? `🗣 ${N(e.caller)} caught ${N(e.accused)}: “${esc(e.word)}” burned`
      : `🗣 ${N(e.caller)} called out ${N(e.accused)} and missed <span class="faint">(${e.left} left)</span>`;
    case 'blown': return `🧯 ${N(e.hunter)}'s hunt on ${N(e.target)} is blown. Their team joins ${esc(G.pname(P, e.target))}'s.`;
    case 'over': return '🎉 Game over. Hand out the awards!';
    default: return '';
  }
}

function rulesHTML(forHost = false) {
  return `<section class="panel rules">
  <h2>How to play</h2>
  <div class="step"><span class="n">1</span><div><b>Everyone has a secret target and a secret word.</b> Get your target to say your word, naturally, in conversation. When they do, shout <b>“Bang!”</b></div></div>
  <div class="step"><span class="n">2</span><div><b>The hunt.</b> You can't say the word yourself in that conversation, ask them to say it, spell it, or play “what rhymes with…”. Plurals count (<i>penguins</i> = <i>penguin</i>); other words don't (<i>pen</i> ≠ <i>penguin</i>).</div></div>
  <div class="step"><span class="n">3</span><div><b>Bang on the spot.</b> Call it before the conversation moves on, then tap <b>💥 I got them</b> on your card. Missed it? It doesn't count.</div></div>
  <div class="step"><span class="n">4</span><div><b>Teaming up.</b> Getting banged doesn't knock you out: you keep hunting. Once you bang your target, your own hunt is over and you join their team. Your card shows your team's new target and word. <b>Whoever gets the word out gets the bang</b>, even a helper.</div></div>
  <div class="step"><span class="n">5</span><div><b>Call-outs (3 each).</b> Think someone's hunting you? Say to them: <b>“You're trying to make me say ___.”</b> Then tap <b>🗣 Call-out</b> on your card, pick them and type the word. One guess: the page checks it.
    <ul><li><b>Right person and right word:</b> that word is burned and the hunter's card opens a harder sealed backup by itself. Right guesses are free.</li>
    <li><b>Wrong:</b> you lose a call-out, and they know you're onto them.</li>
    <li>Burn all ${WORDS_PER_CARD} of a hunter's words and the hunt is <b>blown</b>: no points, you're safe, and their team joins yours.</li></ul></div></div>
  <div class="step"><span class="n">6</span><div><b>The end.</b> The game ends when only one hunt is left, because everyone's on one team by then.</div></div>
  <h3>Awards</h3>
  <div class="awards mini">
    <div class="award"><div class="t">Most Bangs</div><div class="d">The overall winner. Ties go to whoever got there first.</div></div>
    <div class="award"><div class="t">First Blood</div><div class="d">The first bang of the day.</div></div>
    <div class="award"><div class="t">Last Word</div><div class="d">Whoever never got banged.</div></div>
    <div class="award"><div class="t">Sharp Ears</div><div class="d">The most correct call-outs.</div></div>
  </div>
  </section>
  <section class="panel">
    <h2>Rulings</h2>
    <dl class="rulings">
      <dt>Target says it in a different conversation</dt><dd>Doesn't count. A hunter or helper has to hear it and shout Bang there and then.</dd>
      <dt>The hunter said the word first</dt><dd>Doesn't count, even if the target repeats it.</dd>
      <dt>A two-word word (<i>belly button</i>)</dt><dd>Both words, together.</dd>
      <dt>Different form (<i>bamboozled</i>)</dt><dd>Plurals count. Anything else is the host's call.</dd>
      <dt>Accusing a helper, not the hunter</dt><dd>Counts, as long as they're on the team hunting you.</dd>
      <dt>Someone remembers to shout Bang later</dt><dd>Doesn't count. Bangs are called on the spot.</dd>
    </dl>
  </section>
  ${forHost ? '' : `<p class="center small faint"><a href="#host" class="faint">Host login</a></p>`}`;
}

function awardsHTML(P, sc) {
  const over = P.phase === 'over';
  const box = (t, w, d) => `<div class="award"><div class="t">${t}</div><div class="w">${w}</div><div class="d">${d}</div></div>`;
  return `<div class="awards">
    ${box('Most Bangs', sc.most !== null ? esc(G.pname(P, sc.most)) : '—', sc.max ? plural(sc.max, 'bang') : 'Nobody yet')}
    ${box('First Blood', sc.first !== null ? esc(G.pname(P, sc.first)) : '—', sc.first !== null ? 'First bang of the day' : 'Up for grabs')}
    ${box('Last Word', over ? esc(sc.standing.map((i) => G.pname(P, i)).join(' & ') || '—') : sc.standing.length, over ? 'Never banged' : 'Still un-banged')}
    ${box('Sharp Ears', sc.sharpest !== null ? esc(G.pname(P, sc.sharpest)) : '—', sc.smax ? plural(sc.smax, 'correct call-out') : 'No catches yet')}
  </div>`;
}
function statsHTML(P) {
  const n = P.players.length;
  const closed = G.huntIds(P).filter((h) => P.hunts[h].status !== 'open').length;
  const bangN = P.log.filter((e) => e.type === 'bang').length;
  const open = G.openHunts(P).length;
  return `<div class="stats">
    <div class="stat"><div class="v">${bangN}</div><div class="l">Bangs</div></div>
    <div class="stat"><div class="v">${open}</div><div class="l">Teams left</div></div>
    <div class="stat"><div class="v">${closed}/${Math.max(0, n - 1)}</div><div class="l">To finish</div></div>
  </div>`;
}
function teamsHTML(P, host, compact = false) {
  const open = G.openHunts(P);
  if (!open.length) return '<p class="muted">No hunts left.</p>';
  let list = open.map((h) => ({ h, team: G.teamOf(P, h) })).sort((a, b) => b.team.length - a.team.length);
  const solos = list.filter((x) => x.team.length === 1);
  if (compact) list = list.filter((x) => x.team.length > 1);
  const soloLine = compact && solos.length ? `<div class="team solo-sum"><div class="top"><span class="size">${plural(solos.length, 'solo hunter')}</span></div><div class="chips">${solos.map(({ h }) => `<span class="chip">${esc(G.pname(P, h))}</span>`).join('')}</div></div>` : '';
  return list.map(({ h, team }) => {
    const H = P.hunts[h], total = H.total ?? H.words.length;
    let hunting = '';
    if (host) {
      const peek = UI.peek === h, w = G.curWord(P, h);
      hunting = `<div class="hunting"><span>Hunting: ${peek ? `<b>${esc(G.pname(P, H.target))}</b> · <b class="gold">“${esc(w.w)}”</b>` : '<span class="redact">••••••</span>'}</span>
        ${P.phase === 'over' ? '' : `<button class="btn sm ghost" data-action="peek" data-h="${h}">${peek ? 'Hide' : 'Peek'}</button>`}</div>`;
    }
    return `<div class="team">
      <div class="top"><span class="size">${team.length === 1 ? 'Solo' : `Team of ${team.length}`}</span><span class="pips">${Array.from({ length: total }, (_, i) => `<i class="${i < H.wordIdx ? 'burnt' : ''}"></i>`).join('')}</span></div>
      <div class="chips">${team.map((m, i) => `<span class="chip ${i === 0 ? 'lead' : ''}">${esc(G.pname(P, m))}</span>`).join('')}</div>
      ${hunting}</div>`;
  }).join('') + soloLine;
}
function scoreboardHTML(P, sc) {
  const rows = P.players.map((_, i) => i).sort((a, b) => (sc.count[b] || 0) - (sc.count[a] || 0) || G.pname(P, a).localeCompare(G.pname(P, b))).map((i, rank) => {
    const H = P.hunts[i];
    let status = H.status === 'open' ? 'Hunting' : `Helping ${esc(G.pname(P, G.frontOf(P, i)))}`;
    if (H.status === 'blown') status += ' <span class="faint">(blown)</span>';
    if (sc.banged.has(i)) status += ' · <span class="faint">banged</span>';
    const c = sc.count[i] || 0;
    return `<tr class="${c && c === sc.max ? 'lead' : ''}"><td class="rk">${c ? rank + 1 : ''}</td><td><b>${esc(G.pname(P, i))}</b><div class="small muted">${status}</div></td><td class="n big">${c}</td><td class="n">${P.callouts?.[i] ?? MAX_CALLOUTS}</td></tr>`;
  }).join('');
  return `<table class="score"><thead><tr><th></th><th>Player</th><th class="n">💥</th><th class="n" title="Call-outs left">🗣</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function logHTML(P, limit = 0) {
  let items = [...P.log].reverse();
  if (limit) items = items.slice(0, limit);
  const li = items.map((e) => `<li class="ev-${e.type}${e.correct === false ? ' miss' : ''}"><time>${fmtTime(e.t)}</time><span>${logLine(P, e)}</span></li>`).join('');
  return `<ul class="log">${li || '<li class="muted">Nothing yet.</li>'}</ul>`;
}
function overHTML(P) {
  return P.phase === 'over' ? `<section class="panel over"><div class="confetti" aria-hidden="true">${'<i></i>'.repeat(18)}</div><h2>🎉 Game over</h2><p>Every hunt is closed. Hand out the awards!</p></section>` : '';
}
function showdownHTML(P) {
  return P.phase === 'play' && G.openHunts(P).length === 2 ? '<div class="banner gold"><b>Final showdown:</b> two teams left, hunting each other.</div>' : '';
}
function publicBoardHTML(P) {
  const sc = G.scores(P);
  return `${overHTML(P)}${showdownHTML(P)}${statsHTML(P)}
    <section class="panel"><h2>Awards</h2>${awardsHTML(P, sc)}</section>
    ${P.phase === 'over' ? '' : `<section class="panel"><h2>Teams</h2><p class="small muted">The first name is the hunter; the rest are helping. Targets and words stay secret.</p>${teamsHTML(P, false, true)}</section>`}
    <section class="panel"><h2>Scoreboard</h2>${scoreboardHTML(P, sc)}</section>
    <section class="panel"><h2>Live feed</h2>${logHTML(P)}</section>`;
}
function waitingHTML(P) {
  if (!P && !PUB.loaded) return `<section class="panel center"><h2>Loading the board…</h2></section>`;
  if (!P || P.phase === 'setup' || !P.id) return `<section class="panel center"><div class="big-emoji">🎁</div><h2>Not dealt yet</h2><p class="muted">The host is still setting up. Your card arrives by private message.</p></section>`;
  if (P.phase === 'dealt') return `<section class="panel center"><div class="big-emoji">🤫</div><h2>Cards are out</h2><p class="muted">${plural(P.players.length, 'player')} dealt in. The game starts when the host says go.</p></section>`;
  return null;
}

// ================================================================
// PUBLIC BOARD + TV
// ================================================================
const PUB = { P: null, version: -1, subscribed: false, loaded: false };
async function loadBoard() {
  try {
    const r = await api.board();
    const first = !PUB.loaded; PUB.loaded = true;
    if (r && (r.version !== PUB.version || first)) {
      const before = PUB.P;
      PUB.P = r.state; PUB.version = r.version;
      writeStore('bang-board-cache', { P: PUB.P, version: PUB.version });
      onBoardChange(before);
    }
  } catch (e) { if (!PUB.P) { PUB.P = readStore('bang-board-cache')?.P || null; render(); } }
}
function onBoardChange(before) {
  const r = route();
  if (r.mode === 'tv' && before && PUB.P && before.id === PUB.P.id && PUB.P.log.length > before.log.length) {
    const e = PUB.P.log[PUB.P.log.length - 1];
    flash(logLine(PUB.P, e), e.type);
  }
  if (r.mode === 'public' || r.mode === 'tv' || (r.mode === 'card' && UI.cardTab === 'board')) render();
}
function subscribeBoard() {
  if (PUB.subscribed) return; PUB.subscribed = true;
  api.subscribe(() => { loadBoard(); if (route().mode === 'card') { loadCard(); loadClaims(); } if (route().mode === 'host') hostRemoteChange(); });
  setInterval(() => { if (document.visibilityState === 'visible') { loadBoard(); if (route().mode === 'card') { loadCard(); loadClaims(); } } }, 25000);
  setInterval(() => { if (document.visibilityState === 'visible' && route().mode === 'host') processClaims(); }, 8000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { loadBoard(); if (route().mode === 'card') { loadCard(); loadClaims(); } if (route().mode === 'host') processClaims(); } });
}

function renderPublic(tab) {
  UI.tab = tab;
  const P = PUB.P, wait = waitingHTML(P);
  const main = tab === 'rules'
    ? `<div class="wrap">${heroHTML('Christmas Day 2026', 'A game of sneaky words.')}${rulesHTML(false)}</div>`
    : `<div class="wrap">${heroHTML('Christmas Day 2026 · Live', 'Get your target to say your word. Then shout Bang.')}${wait || publicBoardHTML(P)}
        <p class="center small faint"><a href="#tv" class="faint">📺 TV mode</a> · <a href="#host" class="faint">Host login</a></p></div>`;
  setShell({
    top: P && P.log?.length ? `<div class="nowbar">${lastEventLine(P)}</div>` : '',
    main,
    nav: navHTML([['board', 'Board', '🏆'], ['rules', 'Rules', '📜']], tab, 'pubtab'),
    cls: 'snowy',
  });
}

function renderTV() {
  const P = PUB.P, wait = waitingHTML(P);
  let body;
  if (wait) body = `<div class="tv-wait">${wait}</div>`;
  else {
    const sc = G.scores(P);
    body = `<div class="tv-grid">
      <div class="tv-col">${statsHTML(P)}${awardsHTML(P, sc)}${P.phase === 'over' ? overHTML(P) : `<h2>Teams</h2><div class="tv-teams">${teamsHTML(P, false, true)}</div>`}</div>
      <div class="tv-col"><h2>Scoreboard</h2>${scoreboardHTML(P, sc)}</div>
      <div class="tv-col"><h2>Live feed</h2>${logHTML(P, 14)}</div>
    </div>`;
  }
  setShell({
    main: `<div class="tv"><header class="tv-head"><h1 class="logo">Bang<span>!</span></h1><div class="tv-now">${P ? lastEventLine(P) : ''}</div><a href="#" class="faint small">exit</a></header>${body}</div>`,
    cls: 'snowy tvmode',
  });
}
let flashTimer;
function flash(html, type) {
  const f = $('#flash');
  f.innerHTML = `<div class="flash-in ${type}"><div class="flash-big">${type === 'bang' ? 'BANG!' : type === 'callout' ? 'CALL-OUT' : type === 'over' ? 'GAME OVER' : ''}</div><div class="flash-txt">${html}</div></div>`;
  f.hidden = false; clearTimeout(flashTimer); flashTimer = setTimeout(() => (f.hidden = true), 7000);
}

// ================================================================
// PLAYER CARD
// ================================================================
const CARD = { token: null, view: undefined, loading: false, notice: null, claims: [], modal: null, pollTimer: null, sending: false };
const cardKey = (t) => `bang-card:${t}`;
async function loadCard() {
  if (!CARD.token || CARD.loading) return;
  CARD.loading = true;
  try {
    const v = await api.card(CARD.token);
    const prev = CARD.view;
    if (JSON.stringify(v) !== JSON.stringify(prev)) {
      CARD.view = v;
      const seen = readStore(cardKey(CARD.token));
      const n = cardNotice(seen, v);
      if (n) CARD.notice = n;
      if (v) writeStore(cardKey(CARD.token), v);
      if (!CARD.modal) render();
      if (v && !CARD.claims.length) loadClaims();
      if (n && navigator.vibrate) navigator.vibrate([60, 40, 60]);
    }
  } catch {
    if (CARD.view === undefined) { CARD.view = readStore(cardKey(CARD.token)) || null; CARD.offline = true; render(); }
  } finally { CARD.loading = false; }
}
// What changed on this card since this phone last saw it.
function cardNotice(a, b) {
  if (!a || !b || a.game !== b.game) return null;
  if (a.phase === 'dealt' && b.phase === 'play') return { cls: 'gold', html: '🎄 <b>Game on!</b> Start hunting.' };
  if (a.status === 'open' && b.status === 'banged') return { cls: 'red', html: `💥 <b>Bang!</b> ${esc(b.myBang?.by === b.name ? 'You' : b.myBang?.by)} got ${esc(b.target)} with “${esc(b.myBang?.word)}”. Your hunt's done: you're helping now.` };
  if (a.status === 'open' && b.status === 'blown') return { cls: 'red', html: `🧯 <b>Your hunt is blown.</b> All your words got called out. You're on ${esc(b.target)}'s team now.` };
  if (b.status === 'open' && b.wordNo > a.wordNo) return { cls: 'gold', html: `🗣 <b>You got called out.</b> “${esc(a.word?.w)}” is burned. Here's your next word.` };
  if (!a.bangedBy && b.bangedBy) return { cls: 'gold', html: `😱 <b>${esc(b.bangedBy)} got you.</b> You're still in: they're on your team now.` };
  if (a.helping && b.helping && (a.helping.word?.w !== b.helping.word?.w || a.helping.target !== b.helping.target)) return { cls: 'gold', html: '🔄 <b>Your team has a new target or word.</b> Check below.' };
  if (!a.helping && b.helping) return { cls: 'gold', html: `🤝 <b>You're on ${esc(b.helping.lead)}'s team.</b> Here's who you're all hunting.` };
  if (a.phase !== 'over' && b.phase === 'over') return { cls: 'gold', html: '🎉 <b>Game over!</b> Check the board for the awards.' };
  return null;
}

function cardFaceHTML(v) {
  if (v.status !== 'open') {
    const head = v.status === 'banged'
      ? `<div class="lbl">Hunt complete</div><div class="target">💥 Banged</div><p class="muted">${esc(v.target)} said “${esc(v.myBang?.word)}”.</p>`
      : `<div class="lbl">Hunt blown</div><div class="target">🧯 Out of words</div><p class="muted">All ${v.total} words got called out.</p>`;
    const help = v.helping
      ? `<div class="hr"></div><div class="lbl">Now helping ${esc(v.helping.lead)}</div>
         <div class="lbl">Team target</div><div class="target">${esc(v.helping.target)}</div>
         <div class="lbl">Make them say</div><div class="word">${esc(v.helping.word.w)}</div>
         <span class="tag">${esc(groupLabel(v.helping.word.g))}</span><span class="tag">${LEVEL_LABEL[v.helping.word.l] || ''}</span>
         <p class="small faint">If you get it out of them, the bang is yours.</p>`
      : `<p class="muted">${v.phase === 'over' ? 'The game is over.' : 'Your team has no hunt left.'}</p>`;
    return head + help;
  }
  const env = Array.from({ length: v.total }, (_, i) => {
    const k = i + 1;
    if (k < v.wordNo) return `<span class="env burnt" title="Burned">✕</span>`;
    if (k === v.wordNo) return `<span class="env live" title="Live word">★</span>`;
    return `<span class="env sealed" title="Sealed backup">✉</span>`;
  }).join('');
  return `<div class="lbl">Your target</div><div class="target">${esc(v.target)}</div>
    <div class="lbl">Make them say</div><div class="word">${esc(v.word.w)}</div>
    <span class="tag">${esc(groupLabel(v.word.g))}</span><span class="tag">${LEVEL_LABEL[v.word.l] || ''}</span>
    <div class="envs">${env}</div>
    <div class="small faint">${v.wordNo === 1 ? `Word 1 of ${v.total} · ${v.total - 1} sealed backups` : `Backup ${v.wordNo - 1} of ${v.total - 1}`}</div>
    ${v.burned.length ? `<div class="burned">${v.burned.map((w) => `<s>${esc(w)}</s>`).join(' ')}</div>` : ''}`;
}

// ---------- card claims ----------
const seenKey = (t) => `bang-claims-seen:${t}`;
async function loadClaims() {
  if (!CARD.token || !CARD.view) return;
  let list;
  try { list = await api.claimStatus(CARD.token); } catch { return; }
  CARD.claims = list || [];
  const seen = new Set(readStore(seenKey(CARD.token)) || []);
  let changed = false;
  for (const c of [...CARD.claims].reverse()) {
    if (c.status === 'pending' || seen.has(c.id)) continue;
    seen.add(c.id); changed = true;
    const n = claimNotice(c);
    if (n) { CARD.notice = n; if (navigator.vibrate) navigator.vibrate(c.status === 'applied' ? [80, 40, 80] : 120); }
  }
  if (changed) writeStore(seenKey(CARD.token), [...seen].slice(-50));
  clearTimeout(CARD.pollTimer);
  if (CARD.claims.some((c) => c.status === 'pending')) CARD.pollTimer = setTimeout(() => { loadClaims(); loadCard(); }, 3000);
  if (route().mode === 'card' && !CARD.modal) render();
}
function claimNotice(c) {
  const r = c.result || {};
  if (c.status === 'rejected') return { cls: 'red', html: `✋ <b>${c.kind === 'bang' ? "Your bang didn't count." : "Your call-out didn't go through."}</b> ${esc(r.reason === 'old card' ? 'That card is from an old deal.' : r.reason || '')}` };
  if (c.kind === 'callout') {
    if (r.correct) return { cls: 'gold', html: `✅ <b>Caught!</b> “${esc(r.word)}” is burned. ${r.blown ? 'That was their last word: the hunt on you is blown and their team joins yours.' : `${esc(r.accused)}'s team has to start on a harder word.`}` };
    return { cls: 'red', html: `❌ <b>Nope.</b> Wrong person or wrong word, and the page won't say which. You have ${plural(r.left ?? 0, 'call-out')} left.` };
  }
  return null; // an applied bang shows through the card itself changing
}
const hasPending = () => CARD.claims.some((c) => c.status === 'pending');
function bangTarget(v) {
  if (v.status === 'open') return { idx: v.targetIdx, name: v.target, word: v.word.w };
  if (v.helping) return { idx: v.helping.targetIdx, name: v.helping.target, word: v.helping.word.w };
  return null;
}
function cardActionsHTML(v) {
  if (v.phase !== 'play') return '';
  const t = bangTarget(v);
  const pend = CARD.claims.filter((c) => c.status === 'pending');
  return `<div class="cardactions">
    ${pend.length ? `<div class="banner">📨 <b>Sent.</b> ${pend.some((c) => c.kind === 'callout') ? 'Checking your call-out' : 'Your bang goes through'} as soon as the host's phone picks it up…</div>` : ''}
    ${t ? `<button class="btn primary huge" data-action="card-bang" ${pend.some((c) => c.kind === 'bang') ? 'disabled' : ''}>💥 I got them!</button>` : ''}
    ${v.hunted ? `<button class="btn big" data-action="card-callout" ${v.callouts > 0 && !pend.some((c) => c.kind === 'callout') ? '' : 'disabled'}>🗣 Call-out <small>&nbsp;${v.callouts} left</small></button>` : ''}
  </div>`;
}
function renderCardModal() {
  const root = $('#modal-root'), m = CARD.modal, v = CARD.view;
  if (!m || !v) { root.innerHTML = ''; return; }
  let head = '', body = '';
  if (m.type === 'bang') {
    const t = bangTarget(v);
    head = '💥 Bang!';
    body = `<p>Did <b>${esc(t.name)}</b> say “<b>${esc(t.word)}</b>” in normal conversation, and you shouted Bang there and then?</p>
      <p class="small muted">Plurals count. If you said the word first, it doesn't.</p>
      <div class="btnrow"><button class="btn ghost" data-action="card-close">Not yet</button><button class="btn primary" data-action="card-bang-send" ${CARD.sending ? 'disabled' : ''}>Yes, it counts!</button></div>`;
  } else if (m.step === 1) {
    head = '🗣 Call-out';
    const others = v.players.map((n, i) => [n, i]).filter(([, i]) => i !== v.me);
    body = `<p class="muted">Who's trying to get a word out of you?</p>
      <div class="pick">${others.map(([n, i]) => `<button class="btn" data-action="card-co-pick" data-i="${i}">${esc(n)}</button>`).join('')}</div>`;
  } else {
    head = '🗣 Call-out';
    body = `<p class="muted">Say to <b>${esc(v.players[m.accused])}</b>: “You're trying to make me say…”</p>
      <input type="text" id="co-guess" placeholder="The word" autocomplete="off" autocapitalize="off" maxlength="40">
      <p class="small faint">One guess. Right: their word is burned, and it doesn't cost you. Wrong: you lose a call-out (${plural(v.callouts, 'left')}).</p>
      <div class="btnrow"><button class="btn ghost" data-action="card-co-back">← Back</button><button class="btn primary" data-action="card-co-send" ${CARD.sending ? 'disabled' : ''}>Call it</button></div>`;
  }
  root.innerHTML = `<div class="backdrop" data-action="card-close"><div class="sheet" data-action="noop" role="dialog" aria-modal="true">
    <div class="head"><h2>${head}</h2><button class="iconbtn" data-action="card-close" aria-label="Close">✕</button></div>${body}</div></div>`;
  $('#co-guess')?.focus();
}
async function sendClaim(kind, payload) {
  if (CARD.sending) return;
  CARD.sending = true; renderCardModal();
  try {
    await api.claim(CARD.token, kind, payload);
    CARD.modal = null; renderCardModal();
    toast(kind === 'bang' ? '💥 Sent!' : '🗣 Sent!');
    await loadClaims();
  } catch (e) { toast(e.message, true); }
  finally { CARD.sending = false; renderCardModal(); render(); }
}

function renderCard() {
  const v = CARD.view;
  let main;
  if (UI.cardTab === 'rules') main = `<div class="wrap">${heroHTML('How to play', '')}${rulesHTML(true)}</div>`;
  else if (UI.cardTab === 'board') main = `<div class="wrap">${heroHTML('Live board', '')}${waitingHTML(PUB.P) || publicBoardHTML(PUB.P)}</div>`;
  else if (v === undefined) main = `<div class="wrap center">${heroHTML('Secret card', '')}<section class="panel"><h2>Opening your card…</h2></section></div>`;
  else if (v === null) main = `<div class="wrap center">${heroHTML('Secret card', '')}<section class="panel"><h2>Card not found</h2><p class="muted">The host may have reshuffled, or the link got cut off when it was copied. Ask the host to send it again.</p></section></div>`;
  else {
    const status = v.phase === 'dealt' ? '<div class="banner">🤫 Cards are out. The game starts when the host says go. Keep yours secret.</div>'
      : v.phase === 'over' ? '<div class="banner gold">🎉 Game over. Check the board for the awards.</div>' : '';
    main = `<div class="wrap cardwrap">
      <header class="hero center"><span class="kicker">Secret card</span><h1 class="logo">Bang<span>!</span></h1><p>Hi <b>${esc(v.name)}</b>. This card is yours alone.</p></header>
      ${CARD.offline ? '<div class="banner">📶 No connection. Showing the last version of your card.</div>' : ''}
      ${CARD.notice ? `<div class="banner ${CARD.notice.cls} notice" data-action="dismiss">${CARD.notice.html}<span class="x">✕</span></div>` : ''}
      ${status}
      <div class="flip" data-hold tabindex="0" role="button" aria-label="Hold to reveal your card">
        <div class="flip-inner">
          <div class="face back"><div class="back-art"><span class="logo">Bang<span>!</span></span><span class="hold">Hold to reveal</span><span class="small">Check nobody's looking over your shoulder.</span></div></div>
          <div class="face front">${cardFaceHTML(v)}</div>
        </div>
      </div>
      ${cardActionsHTML(v)}
      <div class="cardmeta">
        <div><span class="v">${v.callouts}</span><span class="l">call-outs left</span></div>
        <div><span class="v">${v.team.length}</span><span class="l">${v.team.length === 1 ? 'solo' : 'on your team'}</span></div>
      </div>
      ${v.team.length > 1 ? `<section class="panel"><h2>Your team</h2><div class="chips">${v.team.map((m, i) => `<span class="chip ${i === 0 ? 'lead' : ''}">${esc(m)}</span>`).join('')}</div><p class="small muted">The first name is the hunter. Anyone on the team can land the word.</p></section>` : ''}
      ${v.bangedBy ? `<p class="small muted center">${esc(v.bangedBy)} banged you. You're still hunting, with their help.</p>` : ''}
      <p class="small faint center">Your card updates by itself. Keep this link: it's your card for the whole day.</p>
    </div>`;
  }
  setShell({
    top: PUB.P && PUB.P.log?.length && UI.cardTab !== 'card' ? `<div class="nowbar">${lastEventLine(PUB.P)}</div>` : '',
    main,
    nav: navHTML([['card', 'My card', '🃏'], ['board', 'Board', '🏆'], ['rules', 'Rules', '📜']], UI.cardTab, 'cardtab'),
    cls: 'cardmode',
  });
}

// Hold to reveal: pointer down shows the face, letting go hides it.
function bindHold() {
  const show = (on) => { const f = document.querySelector('[data-hold]'); if (f) f.classList.toggle('shown', on); };
  document.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-hold]')) { e.preventDefault(); show(true); } });
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => show(false)));
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
  document.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('[data-hold]')) { e.preventDefault(); show(true); } });
  document.addEventListener('keyup', (e) => { if (e.target.closest?.('[data-hold]')) show(false); });
  document.addEventListener('visibilitychange', () => show(false));
}

// ================================================================
// HOST
// ================================================================
const HOST_KEY = 'bang-host-v2', CODE_KEY = 'bang-host-code';
const HOST = { S: null, version: null, dirty: false, rev: 0, resolved: [], pending: [], claimBusy: false, code: localStorage.getItem(CODE_KEY), sync: 'idle', ready: false, pushing: false, again: false, retry: null, debounce: null };

function saveLocal() { writeStore(HOST_KEY, { S: HOST.S, version: HOST.version, dirty: HOST.dirty }); }

async function hostLogin(code) {
  const ok = await api.check(code).catch((e) => { toast(e.message, true); return null; });
  if (ok === null) return;
  if (!ok) return toast('Wrong host code.', true);
  HOST.code = code; localStorage.setItem(CODE_KEY, code);
  await hostLoad();
}
async function hostLoad() {
  HOST.sync = 'loading'; render();
  let server;
  try { server = await api.load(HOST.code); }
  catch (e) {
    if (/Wrong host code/.test(e.message)) { HOST.code = null; localStorage.removeItem(CODE_KEY); HOST.sync = 'idle'; render(); return toast(e.message, true); }
    const local = readStore(HOST_KEY);
    if (local?.S) { Object.assign(HOST, { S: local.S, version: local.version, dirty: local.dirty, ready: true, sync: 'offline' }); render(); scheduleRetry(); return; }
    HOST.sync = 'offline'; render(); scheduleRetry(); return toast(e.message, true);
  }
  const local = readStore(HOST_KEY);
  if (local?.S && local.dirty && local.version === server.version) Object.assign(HOST, { S: local.S, version: local.version, dirty: true });
  else if (server.state) Object.assign(HOST, { S: server.state, version: server.version, dirty: false });
  else Object.assign(HOST, { S: local?.S?.v === G.STATE_V && local.S.phase === 'setup' ? local.S : G.freshState(), version: server.version, dirty: false });
  HOST.S.undo = HOST.S.undo || [];
  HOST.ready = true; HOST.sync = HOST.dirty ? 'saving' : 'live';
  saveLocal(); render();
  if (HOST.dirty) push();
  processClaims();
}
// Something changed on the server: another host device saved, or a card filed a claim.
async function hostRemoteChange() {
  if (!HOST.ready) return;
  if (!HOST.dirty && !HOST.pushing) {
    try {
      const b = await api.board();
      if (b.version !== HOST.version) await hostLoad();
    } catch { /* ignore */ }
  }
  processClaims();
}

// Pick up claims filed from player cards, apply them, and resolve them in the next save.
async function processClaims() {
  if (!HOST.ready || !HOST.code || HOST.claimBusy || !HOST.S || HOST.S.phase === 'setup') return;
  HOST.claimBusy = true;
  try {
    const list = await api.claimsPending(HOST.code);
    const S = HOST.S, queued = new Set(HOST.resolved.map((r) => r.id));
    let changed = false;
    const waiting = [];
    for (const c of list) {
      if (queued.has(c.id)) continue;
      const known = S.claimOut?.[c.id];
      if (known) { HOST.resolved.push({ id: c.id, ...known }); changed = true; continue; }
      if (c.kind === 'bang' && S.settings.approve && S.phase === 'play') { waiting.push(c); continue; }
      const out = G.applyClaim(S, c);
      HOST.resolved.push({ id: c.id, ...out }); changed = true;
      toast(claimToast(S, c, out), out.status === 'rejected');
    }
    HOST.pending = waiting;
    if (changed) commit(); else if (route().mode === 'host' && !UI.modal) render();
  } catch { /* offline: try again on the next tick */ }
  finally { HOST.claimBusy = false; }
}
function claimToast(S, c, out) {
  const who = G.pname(S, G.tokenOwner(S, c.token));
  if (out.status === 'rejected') return `✋ ${who}'s ${c.kind === 'bang' ? 'bang' : 'call-out'} didn't count: ${out.result.reason}`;
  if (c.kind === 'bang') return `💥 ${who} banged ${out.result.target}!`;
  return out.result.correct ? `🗣 ${who} caught ${out.result.accused}!` : `🗣 ${who} called out ${out.result.accused} and missed.`;
}
function pendingHTML() {
  const S = HOST.S;
  if (!HOST.pending.length) return '';
  return `<section class="panel claims"><h2>📱 Bangs to approve</h2>${HOST.pending.map((c) => {
    const i = G.tokenOwner(S, c.token), chk = G.checkClaim(S, i, c.kind, c.payload);
    return `<div class="claim"><div><b>${esc(G.pname(S, i))}</b> says they got <b>${esc(G.pname(S, c.payload?.target))}</b>
      ${chk.ok ? '' : `<div class="small bad">${esc(chk.reason)}</div>`}</div>
      <button class="btn sm ghost" data-action="claim-no" data-id="${c.id}">✕</button><button class="btn sm primary" data-action="claim-yes" data-id="${c.id}">✓</button></div>`;
  }).join('')}</section>`;
}

function commit({ soon = false, rerender = true } = {}) {
  HOST.dirty = true; HOST.rev++; saveLocal();
  if (rerender) render();
  clearTimeout(HOST.debounce);
  if (soon) HOST.debounce = setTimeout(push, 900); else push();
}
async function push() {
  if (!HOST.ready || !HOST.code) return;
  if (HOST.pushing) { HOST.again = true; return; }
  HOST.pushing = true; HOST.sync = 'saving'; paintSync();
  const S = HOST.S, rev = HOST.rev, resolved = HOST.resolved.slice();
  try {
    const v = await api.save(HOST.code, HOST.version, G.publicView(S), S, G.cardViews(S), resolved);
    HOST.version = v;
    const done = new Set(resolved.map((r) => r.id));
    HOST.resolved = HOST.resolved.filter((r) => !done.has(r.id));
    HOST.dirty = HOST.rev !== rev;
    HOST.sync = 'live'; saveLocal();
  } catch (e) {
    if (e.message === 'STALE') {
      toast('The game changed on another device. Loaded the latest.', true);
      HOST.dirty = false; HOST.pushing = false; HOST.again = false; HOST.resolved = []; await hostLoad(); processClaims(); return;
    }
    HOST.sync = 'offline'; scheduleRetry();
  } finally { HOST.pushing = false; }
  paintSync();
  if (HOST.again) { HOST.again = false; push(); }
}
function scheduleRetry() { clearTimeout(HOST.retry); HOST.retry = setTimeout(() => { if (HOST.dirty) push(); else if (HOST.sync === 'offline') hostLoad(); }, 6000); }
function syncPill() {
  const m = { live: ['ok', '● Live'], saving: ['busy', '● Saving…'], offline: ['bad', '● Offline, retrying'], loading: ['busy', '● Loading…'], idle: ['', ''] }[HOST.sync] || ['', ''];
  return `<span class="pill ${m[0]}" id="syncpill">${m[1]}</span>`;
}
function paintSync() { const p = $('#syncpill'); if (p) p.outerHTML = syncPill(); }

function hostTop() {
  const S = HOST.S;
  return `<div class="hostbar"><span class="logo sm">Bang<span>!</span></span><span class="kicker">Host${isMock ? ' · test mode' : ''}</span><span class="spacer"></span>${syncPill()}</div>
    ${S && (S.phase === 'play' || S.phase === 'over') && S.log.length ? `<div class="nowbar">${lastEventLine(S)}</div>` : ''}`;
}

function renderHost() {
  if (!HOST.code || !HOST.ready) {
    setShell({
      main: `<div class="wrap">${heroHTML('Host', 'Only the host logs in here. Players get their own card link.')}
        <section class="panel"><h2>Host code</h2>
          ${HOST.code ? '<p class="muted">Loading the game…</p>' : `<p class="small muted">The code you set in the database setup.${isMock ? ' In test mode it is <b>test</b>.' : ''}</p>
          <input type="password" id="hostcode" placeholder="Host code" autocomplete="current-password">
          <button class="btn primary big" data-action="login" style="margin-top:10px">Log in</button>`}
        </section><p class="center small faint"><a href="#" class="faint">← Back to the board</a></p></div>`,
      cls: 'snowy',
    });
    setTimeout(() => $('#hostcode')?.focus(), 0);
    return;
  }
  const S = HOST.S;
  let tabs, body;
  if (S.phase === 'setup') {
    tabs = [['setup', 'Setup', '✏️'], ['rules', 'Rules', '📜'], ['more', 'More', '⚙️']];
  } else if (S.phase === 'dealt') {
    tabs = [['links', 'Send', '✉️'], ['rules', 'Rules', '📜'], ['more', 'More', '⚙️']];
  } else {
    tabs = [['board', 'Board', '🏆'], ['teams', 'Teams', '👥'], ['log', 'Log', '🧾'], ['links', 'Links', '✉️'], ['more', 'More', '⚙️']];
  }
  if (!tabs.some((t) => t[0] === UI.tab)) UI.tab = tabs[0][0];
  const t = UI.tab;
  if (t === 'rules') body = rulesHTML(true);
  else if (t === 'more') body = moreHTML();
  else if (t === 'setup') body = setupHTML();
  else if (t === 'links') body = S.phase === 'dealt' ? dealtHTML() : `<section class="panel"><h2>Card links</h2><p class="small muted">Re-send a card if someone lost theirs. It's the same card.</p>${linksHTML()}</section>`;
  else if (t === 'teams') body = `<section class="panel"><h2>Teams</h2><p class="small muted">First name is the hunter. Peek shows a team's target and word for 5 seconds: only for settling arguments.</p>${teamsHTML(S, true)}</section>`;
  else if (t === 'log') body = `<section class="panel"><h2>Log</h2>${logHTML(S)}</section>`;
  else body = hostBoardHTML();
  setShell({ top: hostTop(), main: `<div class="wrap">${body}</div>`, nav: navHTML(tabs, t), cls: 'hostmode' });
}

const countLabel = () => { const n = HOST.S.players.filter((p) => p.name.trim()).length; return plural(n, 'player'); };
function setupHTML() {
  const S = HOST.S;
  const rows = S.players.map((p, i) => `
    <div class="prow">
      <span class="num">${i + 1}</span>
      <input type="text" class="pname" data-field="name" data-i="${i}" value="${esc(p.name)}" placeholder="Name" autocomplete="off" maxlength="24">
      <label class="chk"><input type="checkbox" data-field="minor" data-i="${i}" ${p.minor ? 'checked' : ''}><span>U18</span></label>
      <select data-field="level" data-i="${i}" aria-label="Difficulty for ${esc(p.name || 'player')}">
        ${['default', 'easy', 'medium', 'hard'].map((l) => `<option value="${l}" ${p.level === l ? 'selected' : ''}>${l === 'default' ? 'Default level' : LEVEL_LABEL[l]}</option>`).join('')}
      </select>
      <button class="iconbtn" data-action="remove-player" data-i="${i}" aria-label="Remove">✕</button>
    </div>`).join('');
  const groups = Object.entries(WORDS).map(([k, g]) => {
    const on = S.settings.groups.includes(k);
    return `<button class="group ${on ? 'on' : ''}" data-action="toggle-group" data-g="${k}">
      <b>${g.label}<span class="tick">${on ? '✓' : ''}</span></b>
      <span class="ex">${g.blurb}</span>
      <span class="ex faint">${g.medium.slice(0, 3).join(' · ')}</span></button>`;
  }).join('');
  return `${heroHTML('Step 1 of 3 · Setup', 'Add everyone, pick the words, then deal.')}
  <section class="panel">
    <h2>Players <span class="faint small" id="pcount">${countLabel()}</span></h2>
    <p class="small muted">Tick <b>U18</b> for anyone under 18: they're never dealt Cheeky words, as hunter or as target. The level overrides the difficulty for that player's own words.</p>
    <div class="prows">${rows}</div>
    <button class="btn ghost sm" data-action="add-player">+ Add player</button>
  </section>
  <section class="panel"><h2>Word groups</h2><div class="groups">${groups}</div></section>
  <section class="panel"><h2>Difficulty</h2>
    <div class="seg">${['easy', 'medium', 'hard', 'mixed'].map((l) => `<button class="${S.settings.level === l ? 'on' : ''}" data-action="set-level" data-level="${l}">${LEVEL_LABEL[l]}</button>`).join('')}</div>
    <p class="small muted">Sets each player's first word. The 2 sealed backups are each one level harder (they max out at Hard). <i>Mixed</i> picks a random starting level per player.</p>
  </section>
  <button class="btn primary big" data-action="deal">🃏 Deal the cards</button>`;
}
const cardLink = (i) => `${siteBase()}#t=${HOST.S.tokens[i]}`;
const cardMessage = (i) => `🎄 BANG! Your secret card for Christmas Day, ${G.pname(HOST.S, i)}.\nOpen it somewhere private and don't show anyone:\n${cardLink(i)}`;
function linksHTML() {
  const S = HOST.S;
  return `<div class="links">${S.players.map((_, i) => `
    <div class="linkrow ${S.sent[i] ? 'done' : ''}">
      <span class="nm">${S.sent[i] ? '✓ ' : ''}${esc(G.pname(S, i))}</span>
      ${navigator.share ? `<button class="btn sm" data-action="share-link" data-i="${i}">Share</button>` : ''}
      <button class="btn sm gold" data-action="copy-link" data-i="${i}">Copy</button>
    </div>`).join('')}</div>`;
}
function dealtHTML() {
  const S = HOST.S, sentN = Object.keys(S.sent).length;
  return `${heroHTML('Step 2 of 3 · Send the cards', 'Nobody can see the circle, including you.')}
  <section class="panel">
    <h2>Card links <span class="faint small">${sentN}/${S.players.length} sent</span></h2>
    <div class="progress"><i style="width:${(100 * sentN) / S.players.length}%"></i></div>
    <p class="small muted">Copy (or Share) each person's message into a <b>private</b> chat with them. A link only opens its own card.</p>
    ${linksHTML()}
  </section>
  <section class="panel flat">
    <div class="btnrow"><button class="btn" data-action="reshuffle">Reshuffle</button><button class="btn ghost" data-action="edit-players">Edit players</button></div>
    <p class="small faint">Reshuffling or editing makes every link already sent useless.</p>
  </section>
  <button class="btn primary big" data-action="start">▶ Step 3: Start the game</button>`;
}
function hostBoardHTML() {
  const S = HOST.S, sc = G.scores(S), over = S.phase === 'over';
  const lastUndo = S.undo[S.undo.length - 1];
  return `${overHTML(S)}${showdownHTML(S)}
    ${over ? '' : `<div class="actions">
      <button class="btn primary huge" data-action="open-bang">💥 Record a Bang</button>
      <div class="btnrow"><button class="btn" data-action="open-callout">🗣 Call-out</button><button class="btn ghost" data-action="undo" ${lastUndo ? '' : 'disabled'}>↶ Undo</button></div>
    </div>`}
    ${over && lastUndo ? `<div class="btnrow" style="margin-bottom:14px"><button class="btn ghost sm" data-action="undo">↶ Undo last (${esc(lastUndo.label)})</button></div>` : ''}
    ${pendingHTML()}
    ${statsHTML(S)}
    <section class="panel"><h2>Awards</h2>${awardsHTML(S, sc)}</section>
    <section class="panel"><h2>Scoreboard</h2>${scoreboardHTML(S, sc)}</section>
    ${over ? '' : `<section class="panel"><h2>Player reports</h2>
      <label class="switch"><input type="checkbox" data-field="approve" ${S.settings.approve ? 'checked' : ''}><span>Approve each bang before it counts</span></label>
      <p class="small muted">Players report bangs and call-outs from their own cards. Off: bangs count straight away, and you can Undo. On: they wait here for your ✓. Call-outs are always checked automatically.</p></section>`}`;
}
function moreHTML() {
  return `<section class="panel"><h2>Screens</h2>
    <div class="btnrow"><a class="btn" href="#tv" target="_blank" rel="noopener">📺 Open TV mode</a><a class="btn ghost" href="#" target="_blank" rel="noopener">🏆 Public board</a></div>
    <p class="small muted">TV mode is the live board in big type: open it on a laptop plugged into the telly, or cast a tab.</p></section>
  <section class="panel"><h2>Backup</h2>
    <p class="small muted">The game is saved online every time something changes. A file backup is extra insurance. <b>Backups hold every secret</b>, so keep them out of the family chat.</p>
    <div class="btnrow"><button class="btn" data-action="export">⬇ Download backup</button><button class="btn" data-action="copy-restore">Copy restore code</button></div></section>
  <section class="panel"><h2>Restore</h2>
    <p class="small muted">Paste a restore code or pick a backup file. This replaces the live game for everyone.</p>
    <textarea id="restore-input" placeholder="BANG2:…"></textarea>
    <div class="btnrow"><button class="btn" data-action="import">Restore from code</button>
      <label class="btn ghost">Choose file…<input type="file" accept=".json,application/json,text/plain" data-change="import-file" hidden></label></div></section>
  <section class="panel"><h2>Start over</h2><p class="small muted">Wipes the game for everyone: players, deal, scores.</p>
    <button class="btn danger" data-action="reset">Reset everything</button></section>
  <section class="panel flat"><button class="btn ghost sm" data-action="logout">Log out of host</button></section>`;
}

// ---------- host modals ----------
function renderModal() {
  const root = $('#modal-root'), m = UI.modal, S = HOST.S;
  if (!m) { root.innerHTML = ''; return; }
  const P = (i) => esc(G.pname(S, i));
  let head = '', body = '';
  if (m.type === 'bang') {
    head = '💥 Record a Bang';
    if (m.step === 1) {
      const targets = S.players.map((_, i) => i).filter((i) => G.hunterOf(S, i) !== undefined);
      body = `<p class="muted">Who said the word?</p><div class="pick">${targets.map((i) => `<button class="btn" data-action="bang-target" data-i="${i}">${P(i)}</button>`).join('')}</div>`;
    } else {
      const team = G.teamOf(S, G.hunterOf(S, m.target));
      body = `<p class="muted"><b>${P(m.target)}</b> said it. Who got the word out of them?</p>
      <div class="pick">${team.map((p, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-action="bang-by" data-i="${p}">${P(p)}<small>${i === 0 ? 'the hunter' : 'helper'}</small></button>`).join('')}</div>
      <button class="btn ghost sm" data-action="modal-back">← Back</button>`;
    }
  } else if (m.type === 'callout') {
    head = '🗣 Call-out';
    if (m.step === 1) {
      const callers = S.players.map((_, i) => i).filter((i) => G.hunterOf(S, i) !== undefined);
      body = `<p class="muted">Who's making the call? (Only people still being hunted.)</p><div class="pick">${callers.map((i) => {
        const left = S.callouts[i] ?? MAX_CALLOUTS;
        return `<button class="btn" data-action="co-caller" data-i="${i}" ${left ? '' : 'disabled'}>${P(i)}<small>${left} left</small></button>`;
      }).join('')}</div>`;
    } else if (m.step === 2) {
      const others = S.players.map((_, i) => i).filter((i) => i !== m.caller);
      body = `<p class="muted"><b>${P(m.caller)}</b> is accusing…</p><div class="pick">${others.map((i) => `<button class="btn" data-action="co-accused" data-i="${i}">${P(i)}</button>`).join('')}</div>
      <button class="btn ghost sm" data-action="modal-back">← Back</button>`;
    } else if (m.step === 3) {
      body = `<p class="muted"><b>${P(m.caller)}</b> says to <b>${P(m.accused)}</b>: “You're trying to make me say…”</p>
      <input type="text" id="guess" placeholder="Their guess" autocomplete="off" autocapitalize="off">
      <p class="small faint">You won't see the real word. The page just checks the guess.</p>
      <div class="btnrow"><button class="btn ghost" data-action="modal-back">← Back</button><button class="btn primary" data-action="co-check">Check</button></div>`;
    } else {
      const r = m.result;
      body = r.correct
        ? `<div class="result good"><div class="big">Caught! ✅</div><p>“<b>${esc(r.word)}</b>” is burned.</p>
            ${r.blown ? `<p>That was <b>${P(r.hunter)}</b>'s last word, so the hunt on ${P(r.caller)} is <b>blown</b>. No points; ${P(r.hunter)}'s team joins ${P(r.caller)}'s.</p>`
              : `<p><b>${P(r.hunter)}</b>'s card opens backup word ${r.backup} by itself.</p>`}
            <p class="small muted">Right guesses don't use up a call-out.</p></div>`
        : `<div class="result bad"><div class="big">Nope ❌</div><p>Wrong person or wrong word, and the page won't say which. ${P(r.caller)} has <b>${r.left}</b> call-out${r.left === 1 ? '' : 's'} left.</p></div>`;
      body += `<button class="btn big" data-action="close-modal">Done</button>`;
    }
  }
  root.innerHTML = `<div class="backdrop" data-action="close-modal"><div class="sheet" data-action="noop" role="dialog" aria-modal="true">
    <div class="head"><h2>${head}</h2><button class="iconbtn" data-action="close-modal" aria-label="Close">✕</button></div>${body}</div></div>`;
  $('#guess')?.focus();
}
function closeModal() { UI.modal = null; renderModal(); render(); }

function restoreFrom(text) {
  text = (text || '').trim();
  if (!text) return toast('Paste a restore code first.');
  try {
    const raw = text.startsWith('BANG2:') ? new TextDecoder().decode(Uint8Array.from(atob(text.slice(6)), (c) => c.charCodeAt(0))) : text;
    const obj = JSON.parse(raw);
    if (!obj || obj.v !== G.STATE_V || !Array.isArray(obj.players)) throw 0;
    if (!confirm(`Restore a game with ${obj.players.length} players? This replaces the live game.`)) return;
    obj.undo = obj.undo || []; obj.tokens = obj.tokens || {}; obj.sent = obj.sent || {};
    HOST.S = obj; UI.tab = null; commit(); toast('Game restored.');
  } catch { toast("That isn't a valid backup.", true); }
}

// ---------- actions ----------
const actions = {
  noop() {},
  tab(a) { UI.tab = a.dataset.tab; render(); $('#app').scrollTo?.(0, 0); },
  pubtab(a) { location.hash = a.dataset.tab === 'rules' ? '#rules' : ''; },
  cardtab(a) { UI.cardTab = a.dataset.tab; render(); $('#app').scrollTo?.(0, 0); if (UI.cardTab === 'board') loadBoard(); },
  dismiss() { CARD.notice = null; render(); },
  'card-bang'() { if (!CARD.view || !bangTarget(CARD.view)) return; CARD.modal = { type: 'bang' }; renderCardModal(); },
  'card-bang-send'() { const t = bangTarget(CARD.view); if (t) sendClaim('bang', { target: t.idx }); },
  'card-callout'() { CARD.modal = { type: 'callout', step: 1 }; renderCardModal(); },
  'card-co-pick'(a) { CARD.modal.accused = +a.dataset.i; CARD.modal.step = 2; renderCardModal(); },
  'card-co-back'() { CARD.modal.step = 1; renderCardModal(); },
  'card-co-send'() {
    const g = $('#co-guess').value.trim(); if (!g) return toast('Type the word you think they want.');
    sendClaim('callout', { accused: CARD.modal.accused, guess: g });
  },
  'card-close'() { CARD.modal = null; renderCardModal(); render(); },
  'claim-yes'(a) {
    const c = HOST.pending.find((x) => x.id === +a.dataset.id); if (!c) return;
    const out = G.applyClaim(HOST.S, c);
    HOST.pending = HOST.pending.filter((x) => x !== c); HOST.resolved.push({ id: c.id, ...out });
    commit(); toast(claimToast(HOST.S, c, out), out.status === 'rejected');
  },
  'claim-no'(a) {
    const c = HOST.pending.find((x) => x.id === +a.dataset.id); if (!c) return;
    const out = G.keepClaim(HOST.S, c.id, { status: 'rejected', result: { reason: 'The host turned it down.' } });
    HOST.pending = HOST.pending.filter((x) => x !== c); HOST.resolved.push({ id: c.id, ...out });
    commit();
  },
  login() { const c = $('#hostcode').value.trim(); if (c) hostLogin(c); },
  logout() { if (!confirm('Log out of host on this device?')) return; HOST.code = null; HOST.ready = false; localStorage.removeItem(CODE_KEY); location.hash = ''; },
  'add-player'() { HOST.S.players.push(G.blankPlayer()); commit({ soon: true }); const ins = document.querySelectorAll('[data-field=name]'); ins[ins.length - 1]?.focus(); },
  'remove-player'(a) { const S = HOST.S; S.players.splice(+a.dataset.i, 1); if (!S.players.length) S.players.push(G.blankPlayer()); commit({ soon: true }); },
  'toggle-group'(a) {
    const g = a.dataset.g, gs = HOST.S.settings.groups;
    if (gs.includes(g)) { if (gs.length === 1) return toast('Keep at least one group on.'); gs.splice(gs.indexOf(g), 1); } else gs.push(g);
    commit({ soon: true });
  },
  'set-level'(a) { HOST.S.settings.level = a.dataset.level; commit({ soon: true }); },
  deal() {
    const err = G.deal(HOST.S); if (err) return toast(err, true);
    UI.tab = null; commit(); toast('Cards dealt. Nobody can see the circle, including you.');
  },
  reshuffle() { if (Object.keys(HOST.S.sent).length && !confirm('Links you already sent will stop working. Reshuffle anyway?')) return; actions.deal(); },
  'edit-players'() {
    if (Object.keys(HOST.S.sent).length && !confirm('This throws away the deal. Links you already sent will stop working. Carry on?')) return;
    Object.assign(HOST.S, { phase: 'setup', hunts: {}, order: [], sent: {}, tokens: {}, id: null }); UI.tab = 'setup'; commit();
  },
  start() {
    const S = HOST.S, unsent = S.players.length - Object.keys(S.sent).length;
    if (unsent && !confirm(`${plural(unsent, 'link')} not sent yet. Start anyway?`)) return;
    G.start(S); UI.tab = 'board'; commit(); toast('Game on! 🎄');
  },
  async 'copy-link'(a) {
    const i = +a.dataset.i;
    if (await copyText(cardMessage(i))) { HOST.S.sent[i] = true; commit(); toast(`Copied ${G.pname(HOST.S, i)}'s card. Paste it to them privately.`); }
    else toast("Couldn't copy. Try Share, or a different browser.", true);
  },
  async 'share-link'(a) {
    const i = +a.dataset.i;
    try { await navigator.share({ title: 'Bang!', text: cardMessage(i) }); HOST.S.sent[i] = true; commit(); } catch { /* cancelled */ }
  },
  'open-bang'() { UI.modal = { type: 'bang', step: 1 }; renderModal(); },
  'bang-target'(a) { UI.modal.target = +a.dataset.i; UI.modal.step = 2; renderModal(); },
  'bang-by'(a) {
    const t = UI.modal.target, by = +a.dataset.i; UI.modal = null; renderModal();
    const err = G.recordBang(HOST.S, t, by); if (err) return toast(err, true);
    commit(); toast(`💥 ${G.pname(HOST.S, by)} banged ${G.pname(HOST.S, t)}!`);
  },
  'open-callout'() { UI.modal = { type: 'callout', step: 1 }; renderModal(); },
  'co-caller'(a) { UI.modal.caller = +a.dataset.i; UI.modal.step = 2; renderModal(); },
  'co-accused'(a) { UI.modal.accused = +a.dataset.i; UI.modal.step = 3; renderModal(); },
  'co-check'() {
    const g = $('#guess').value.trim();
    if (!g) return toast('Type in their guess.');
    const r = G.recordCallout(HOST.S, UI.modal.caller, UI.modal.accused, g);
    if (!r) { closeModal(); return toast('Nobody is hunting that person any more.', true); }
    UI.modal.result = r; UI.modal.step = 4; commit({ rerender: false }); renderModal(); render();
  },
  'modal-back'() { UI.modal.step--; renderModal(); },
  'close-modal'() { closeModal(); },
  undo() {
    const u = HOST.S.undo[HOST.S.undo.length - 1]; if (!u) return;
    if (!confirm(`Undo: ${u.label}?`)) return;
    G.undo(HOST.S); commit(); toast('Undone.');
  },
  peek(a) {
    const h = +a.dataset.h; clearTimeout(UI.peekTimer);
    UI.peek = UI.peek === h ? null : h; render();
    if (UI.peek !== null) UI.peekTimer = setTimeout(() => { UI.peek = null; if (!UI.modal) render(); }, 5000);
  },
  export() {
    const blob = new Blob([JSON.stringify(HOST.S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'), d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `bang-backup-${d.toISOString().slice(0, 10)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  async 'copy-restore'() {
    const bytes = new TextEncoder().encode(JSON.stringify(HOST.S)); let s = ''; bytes.forEach((b) => (s += String.fromCharCode(b)));
    toast((await copyText('BANG2:' + btoa(s))) ? 'Restore code copied. Keep it somewhere private.' : "Couldn't copy.");
  },
  import() { restoreFrom($('#restore-input').value); },
  reset() {
    if (!confirm('Wipe the whole game for everyone?')) return;
    if (HOST.S.phase !== 'setup' && !confirm('Really? Scores and the deal will be gone for good.')) return;
    HOST.S = G.freshState(); UI.tab = null; commit();
  },
};

// ---------- render + events ----------
function render() {
  const r = route();
  if (r.mode === 'card') return renderCard();
  if (r.mode === 'host') return renderHost();
  if (r.mode === 'tv') return renderTV();
  return renderPublic(r.tab);
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-action]');
  if (!a || a.tagName === 'LABEL') return;
  const fn = actions[a.dataset.action];
  if (fn) { if (a.dataset.action !== 'noop') e.preventDefault(); e.stopPropagation(); fn(a, e); }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.field === 'name' && HOST.S) {
    HOST.S.players[+el.dataset.i].name = el.value; commit({ soon: true, rerender: false });
    const c = $('#pcount'); if (c) c.textContent = countLabel();
  }
});
document.addEventListener('change', (e) => {
  const el = e.target, i = +el.dataset.i;
  if (el.dataset.field === 'approve') { HOST.S.settings.approve = el.checked; commit(); processClaims(); }
  else if (el.dataset.field === 'minor') { HOST.S.players[i].minor = el.checked; commit({ soon: true, rerender: false }); }
  else if (el.dataset.field === 'level') { HOST.S.players[i].level = el.value; commit({ soon: true, rerender: false }); }
  else if (el.dataset.change === 'import-file' && el.files[0]) { el.files[0].text().then(restoreFrom); el.value = ''; }
});
document.addEventListener('keydown', (e) => {
  const el = e.target;
  if (e.key === 'Enter' && el.dataset?.field === 'name') {
    e.preventDefault();
    const ins = [...document.querySelectorAll('[data-field=name]')], k = ins.indexOf(el);
    if (k < ins.length - 1) ins[k + 1].focus(); else actions['add-player']();
  }
  if (e.key === 'Enter' && el.id === 'guess') { e.preventDefault(); actions['co-check'](); }
  if (e.key === 'Enter' && el.id === 'hostcode') { e.preventDefault(); actions.login(); }
  if (e.key === 'Enter' && el.id === 'co-guess') { e.preventDefault(); actions['card-co-send'](); }
  if (e.key === 'Escape' && UI.modal) closeModal();
  if (e.key === 'Escape' && CARD.modal) actions['card-close']();
});
window.addEventListener('beforeunload', (e) => { if (route().mode === 'host' && HOST.dirty) { e.preventDefault(); e.returnValue = ''; } });

async function onRoute() {
  const r = route();
  UI.modal = null; CARD.modal = null; renderModal();
  if (r.mode === 'card') {
    if (CARD.token !== r.token) { CARD.token = r.token; CARD.view = undefined; CARD.notice = null; CARD.claims = []; UI.cardTab = 'card'; }
    render(); loadCard(); loadBoard();
  } else if (r.mode === 'host') {
    render();
    if (HOST.code && !HOST.ready) hostLoad();
  } else { render(); loadBoard(); }
}
window.addEventListener('hashchange', onRoute);

(async () => {
  bindHold();
  api = await makeApi();
  subscribeBoard();
  onRoute();
})();
