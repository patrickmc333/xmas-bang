# Bang! — live Christmas word game

Everyone starts on their own, with one secret target and one secret word. Get your target to say your word in normal conversation, shout **"Bang!"** and tap **I got them** on your card. Your own hunt is then over and you help the person you just banged land *their* word; whoever lands it gets the bang. Helpers snowball until one hunt is left.

Call-outs: 3 each. Accuse the right person with the right word and their hunter's word is burned: the hunter is dealt one fresh word of the same level and keeps hunting. Right guesses are free; a wrong one costs a call-out.

Static site on GitHub Pages + Supabase (its own `xmas-bang` project; `cork-12-pubs` stays paused for next year).

## Screens

| URL | Who | What |
|---|---|---|
| `/` | everyone | Live board: stats, awards, hunts and helpers, scoreboard, feed. Rules tab. |
| `/#t=<token>` | one player | Their secret card (hold to reveal). Updates by itself. **💥 I got them!** and **🗣 Call-out** buttons. Board + Rules tabs. |
| `/#host` | host only | Setup → deal → send links → run the game. Needs the host code. |
| `/#tv` | the telly | Big-screen board. Flashes BANG! on every bang. |
| `/?mock` | testing | Same site against a fake in-browser backend. Host code `test`. |

## How it works

- The **host phone runs the game**: dealing, bangs and call-out checks all happen there (`game.js`).
- Every change is saved to Supabase in one call, `bang_save`, which writes three things:
  - `bang_game.state`: the public view (names, statuses, log, scores). Anyone can read it. It never holds an open hunt's target or words.
  - `bang_secret.state`: the full game, readable only with the host code (`bang_load`).
  - `bang_cards`: one row per player, keyed by a random 128-bit token. Readable only by that token (`bang_card`). It holds the player's live word and the words already caught, plus, once they're helping, the word they're helping land.
- Phones subscribe to `bang_game` over Realtime and re-fetch on every change. A 25-second poll and a re-fetch when the tab regains focus cover sleeping phones.
- **Self-serve:** a card files a claim (`bang_claim`, by its token) for a bang on the current target it's hunting or helping with, or a call-out (accused + guess). Each claim bumps `bang_game.claims`, so the host hears about it over Realtime (with an 8-second poll as a fallback). The host device applies it with the game logic (`applyClaim`), and resolves it in the same `bang_save` that stores the result, so it can't apply twice. Bangs count straight away unless **Approve each bang** is on. Call-outs are always checked automatically. A card's claims only apply while the host has the site open; until then they wait, and the card says so.
- Saves carry a version number, so a second host device can't silently overwrite the first.
- The host code is stored as a SHA-256 hash. A wrong code waits 1 second, to slow down guessing.

## Files

| file | what |
|---|---|
| `index.html`, `style.css` | Shell and styles |
| `app.js` | All screens, routing and the host's save loop |
| `game.js` | Pure game logic: deal, bang, call-out, undo, scores, public and card views |
| `words.js` | Word bank |
| `api.js` | Supabase client and the `?mock` fake |
| `config.js` | Supabase URL and publishable key (public by design) |
| `sql/schema.sql` | Full schema: tables, RLS, functions. Safe to re-run. |
| `sql/002_claims.sql` | Adds self-serve claims to a database set up before 2026-12-21's update. |
| `tests/game.test.mjs` | `node --test tests/` |

## Setup (once)

1. Supabase dashboard → the **xmas-bang** project → **Restore project** if it's paused.
2. **SQL Editor** → **New query** → paste `sql/schema.sql`. Change `CHANGE-ME-host-code` to your own code, then **Run**.
3. Push this folder to a public GitHub repo. **Settings → Pages** → Deploy from a branch → `main`, `/ (root)`.

## On the day

- Before: deal at `/#host`, then send each player their link in a private chat.
- During: players report bangs and call-outs from their cards. Keep the host page open on one device (the TV laptop works) so claims apply within seconds. **Undo** fixes a wrong one, and **Record a Bang** / **Call-out** on the Board tab still work for anyone without their phone.
- If the host phone dies: open `/#host` on any device and log in with the host code. The game loads from Supabase.
- After: **More → Reset everything**, then pause the Supabase project.
