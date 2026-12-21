// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../game.js';
import { WORDS } from '../words.js';

const NAMES = ['Mam', 'Dad', 'Granny', 'Aoife', 'Ciara', 'Sean', 'Niamh', 'Conor', 'Orla', 'Liam', 'Kid12', 'Teen15'];
function dealt(names = NAMES) {
  const S = G.freshState();
  S.players = names.map((name) => ({ name, minor: /Kid|Teen/.test(name), level: 'default' }));
  S.settings.groups = Object.keys(WORDS); // cheeky on, to test the U18 rule
  assert.equal(G.deal(S), null);
  return S;
}
const playing = (names) => { const S = dealt(names); G.start(S); return S; };
const idx = (S, name) => S.players.findIndex((p) => p.name === name);

test('deal makes one circle, one word per player, no repeated words and a token per player', () => {
  for (let run = 0; run < 50; run++) {
    const S = dealt();
    const n = S.players.length;
    let p = 0; const seen = new Set();
    for (let k = 0; k < n; k++) { seen.add(p); p = S.hunts[p].target; }
    assert.equal(p, 0); assert.equal(seen.size, n);
    assert.ok(Object.values(S.hunts).every((h) => h.words.length === 1));
    const words = Object.values(S.hunts).flatMap((h) => h.words.map((w) => w.w));
    assert.equal(new Set(words).size, words.length);
    assert.equal(new Set(Object.values(S.tokens)).size, n);
  }
});

test('U18 players are never dealt cheeky words, as hunter or target', () => {
  for (let run = 0; run < 100; run++) {
    const S = dealt();
    for (const [h, H] of Object.entries(S.hunts)) {
      if (S.players[h].minor || S.players[H.target].minor) assert.ok(H.words.every((w) => w.g !== 'cheeky'));
    }
  }
});

test('deal rejects fewer than 3 players and duplicate names', () => {
  const S = G.freshState();
  S.players = [{ name: 'A', minor: false, level: 'default' }, { name: 'B', minor: false, level: 'default' }];
  assert.match(G.deal(S), /at least 3/);
  S.players.push({ name: 'a ', minor: false, level: 'default' });
  assert.match(G.deal(S), /twice/);
});

test('public view never carries open targets or any words of open hunts', () => {
  const S = playing();
  const P = G.publicView(S);
  for (const h of Object.values(P.hunts)) { assert.equal(h.target, undefined); assert.equal(h.words, undefined); }
  const json = JSON.stringify(P);
  for (const H of Object.values(S.hunts)) for (const w of H.words) assert.ok(!json.includes(`"${w.w}"`), w.w);
  assert.equal(P.tokens, undefined);
});

test('a card holds only its own live word, never anyone else\'s', () => {
  const S = playing();
  for (const { token, view } of G.cardViews(S)) {
    assert.ok(token);
    const i = S.players.findIndex((p) => p.name === view.name);
    const json = JSON.stringify(view);
    assert.ok(json.includes(S.hunts[i].words[0].w));
    for (const [h, H] of Object.entries(S.hunts)) if (+h !== i) assert.ok(!json.includes(`"${H.words[0].w}"`));
    assert.equal(view.wordNo, undefined); assert.equal(view.total, undefined);
  }
});

test('bang: hunter joins the target team, helper sees the new target and word', () => {
  const S = playing();
  const t = S.hunts[0].target;
  assert.equal(G.recordBang(S, t, 0), null);
  assert.equal(S.hunts[0].status, 'banged');
  assert.equal(G.frontOf(S, 0), t);
  const v = G.cardView(S, 0);
  assert.equal(v.status, 'banged');
  assert.equal(v.helping.lead, S.players[t].name);
  assert.equal(v.helping.target, S.players[S.hunts[t].target].name);
  assert.equal(v.helping.word.w, S.hunts[t].words[0].w);
  assert.equal(G.cardView(S, t).bangedBy, S.players[0].name);
  // public view now shows the closed hunt's target, so the board can build teams
  const P = G.publicView(S);
  assert.deepEqual(G.teamOf(P, t), G.teamOf(S, t));
});

test('a helper can land the bang and gets the credit', () => {
  const S = playing();
  const t = S.hunts[0].target, tt = S.hunts[t].target;
  G.recordBang(S, t, 0);              // 0 joins t's team
  assert.equal(G.recordBang(S, tt, 0), null); // 0 lands t's word on tt
  const sc = G.scores(S);
  assert.equal(sc.count[0], 2);
  assert.equal(S.log.at(-1).hunter, t);
});

test('correct call-out burns the word and deals a fresh one at the same level; the hunt never ends', () => {
  const S = playing();
  const h = 0, t = S.hunts[0].target;
  for (let k = 0; k < 6; k++) {
    const old = G.curWord(S, h);
    const r = G.recordCallout(S, t, h, old.w + 's');
    assert.ok(r.correct); assert.equal(r.blown, undefined);
    const fresh = G.curWord(S, h);
    assert.notEqual(fresh.w, old.w);
    assert.equal(fresh.l, old.l);
    const v = G.cardView(S, h);
    assert.equal(v.status, 'open'); assert.equal(v.word.w, fresh.w); assert.equal(v.burned.length, k + 1);
  }
  const all = Object.values(S.hunts).flatMap((H) => H.words.map((w) => w.w));
  assert.equal(new Set(all).size, all.length); // fresh words never repeat one already dealt
  assert.equal(G.frontOf(S, h), h);
  assert.equal(S.callouts[t], 3); // right guesses are free
  // the public view still carries no open word
  const json = JSON.stringify(G.publicView(S));
  assert.ok(!json.includes(`"${G.curWord(S, h).w}"`));
});

test('fresh words after a call-out keep the U18 rule', () => {
  for (let run = 0; run < 30; run++) {
    const S = playing();
    for (const h of Object.keys(S.hunts).map(Number)) {
      const t = S.hunts[h].target;
      for (let k = 0; k < 3; k++) G.recordCallout(S, t, h, G.curWord(S, h).w);
      if (S.players[h].minor || S.players[t].minor) assert.ok(S.hunts[h].words.every((w) => w.g !== 'cheeky'));
    }
  }
});

test('an old 3-word deal uses its backups before dealing fresh words', () => {
  const S = playing();
  const H = S.hunts[0], t = H.target;
  H.words.push({ w: 'zzbackupone', g: 'classics', l: 'hard' }, { w: 'zzbackuptwo', g: 'classics', l: 'hard' });
  G.recordCallout(S, t, 0, H.words[0].w);
  assert.equal(G.curWord(S, 0).w, 'zzbackupone');
  G.recordCallout(S, t, 0, 'zzbackupone'); G.recordCallout(S, t, 0, 'zzbackuptwo');
  assert.equal(H.words.length, 4); assert.equal(H.status, 'open');
});

test('wrong call-out costs one and never goes below zero', () => {
  const S = playing();
  const t = S.hunts[0].target;
  for (let k = 0; k < 5; k++) G.recordCallout(S, t, 0, 'definitely-not-it');
  assert.equal(S.callouts[t], 0);
});

test('game ends when one hunt is left, and undo reverses the last event', () => {
  const S = playing(['A', 'B', 'C']);
  const t0 = S.hunts[0].target;
  G.recordBang(S, t0, 0);           // 0 joins t0's team
  assert.equal(S.phase, 'play');
  const victim = S.hunts[t0].target; // the team now hunts t0's target
  G.recordBang(S, victim, t0);
  assert.equal(S.phase, 'over');
  assert.equal(S.log.at(-1).type, 'over');
  assert.equal(G.undo(S), `Bang on ${S.players[victim].name}`);
  assert.equal(S.phase, 'play');
});

test('undo restores phase and hunts exactly', () => {
  const S = playing(['A', 'B', 'C', 'D']);
  const before = JSON.stringify(S.hunts);
  G.recordBang(S, S.hunts[0].target, 0);
  assert.notEqual(JSON.stringify(S.hunts), before);
  assert.match(G.undo(S), /^Bang on /);
  assert.equal(JSON.stringify(S.hunts), before);
  assert.equal(S.phase, 'play');
});

test('word matching accepts plurals only', () => {
  assert.ok(G.wordMatches('Penguins', 'penguin'));
  assert.ok(G.wordMatches('belly-button', 'belly button'));
  assert.ok(!G.wordMatches('pen', 'penguin'));
  assert.ok(!G.wordMatches('', 'penguin'));
});

test('undo history is capped', () => {
  const S = playing();
  const t = S.hunts[0].target;
  for (let k = 0; k < 30; k++) G.recordCallout(S, t, 0, 'nope');
  assert.ok(S.undo.length <= G.UNDO_MAX);
});

test('self-serve bang: hunter or helper can claim, stale target is rejected, replay never double-applies', () => {
  const S = playing();
  const t = S.hunts[0].target;
  const c1 = { id: 1, token: S.tokens[0], kind: 'bang', payload: { target: t } };
  assert.equal(G.applyClaim(S, c1).status, 'applied');
  assert.equal(S.log.at(-1).self, true);
  assert.equal(G.applyClaim(S, c1).status, 'applied');          // replay: same outcome
  assert.equal(S.log.filter((e) => e.type === 'bang').length, 1); // ...applied once
  // 0 is now a helper on t's team; claiming t again is stale
  const stale = G.applyClaim(S, { id: 2, token: S.tokens[0], kind: 'bang', payload: { target: t } });
  assert.equal(stale.status, 'rejected');
  // the helper lands the team's word
  const tt = S.hunts[t].target;
  assert.equal(G.applyClaim(S, { id: 3, token: S.tokens[0], kind: 'bang', payload: { target: tt } }).status, 'applied');
  assert.equal(G.scores(S).count[0], 2);
});

test('self-serve call-out: right guess burns and re-deals, wrong costs one, checks apply', () => {
  const S = playing();
  const h = 0, t = S.hunts[0].target, w = G.curWord(S, h).w;
  const ok = G.applyClaim(S, { id: 1, token: S.tokens[t], kind: 'callout', payload: { accused: h, guess: w } });
  assert.deepEqual([ok.status, ok.result.correct, ok.result.word], ['applied', true, w]);
  assert.equal(S.hunts[h].wordIdx, 1); assert.equal(S.hunts[h].status, 'open'); assert.equal(ok.result.blown, undefined);
  const miss = G.applyClaim(S, { id: 2, token: S.tokens[t], kind: 'callout', payload: { accused: h, guess: 'nope' } });
  assert.deepEqual([miss.result.correct, miss.result.left], [false, 2]);
  const self = G.applyClaim(S, { id: 3, token: S.tokens[t], kind: 'callout', payload: { accused: t, guess: 'x' } });
  assert.equal(self.status, 'rejected');
  const bogus = G.applyClaim(S, { id: 4, token: 'not-a-token', kind: 'bang', payload: { target: 1 } });
  assert.equal(bogus.status, 'rejected');
});

test('claims are rejected outside play', () => {
  const S = dealt();
  const r = G.applyClaim(S, { id: 1, token: S.tokens[0], kind: 'bang', payload: { target: S.hunts[0].target } });
  assert.equal(r.status, 'rejected');
});

test('a bang claim without a target counts against the current target', () => {
  const S = playing();
  const t = S.hunts[0].target;
  const r = G.applyClaim(S, { id: 9, token: S.tokens[0], kind: 'bang', payload: {} });
  assert.equal(r.status, 'applied');
  assert.equal(S.log.at(-1).target, t);
});
