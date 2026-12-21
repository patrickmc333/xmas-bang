# Bang! — live Christmas word game

Everyone has a secret target and a secret word. Get your target to say your word in normal conversation, then shout **"Bang!"**. You then join your target's team and help them land *their* word. Teams snowball until everyone is on one team.

Static site on GitHub Pages + Supabase (its own `xmas-bang` project; `cork-12-pubs` stays paused for next year).

## Screens

| URL | Who | What |
|---|---|---|
| `/` | everyone | Live board: stats, awards, teams, scoreboard, feed. Rules tab. |
| `/#t=<token>` | one player | Their secret card (hold to reveal). Updates by itself. Board + Rules tabs. |
| `/#host` | host only | Setup → deal → send links → run the game. Needs the host code. |
| `/#tv` | the telly | Big-screen board. Flashes BANG! on every bang. |
| `/?mock` | testing | Same site against a fake in-browser backend. Host code `test`. |

## How it works

- The **host phone runs the game**: dealing, bangs and call-out checks all happen there (`game.js`).
- Every change is saved to Supabase in one call, `bang_save`, which writes three things:
  - `bang_game.state`: the public view (names, statuses, log, scores). Anyone can read it. It never holds an open hunt's target or words.
  - `bang_secret.state`: the full game, readable only with the host code (`bang_load`).
  - `bang_cards`: one row per player, keyed by a random 128-bit token. Readable only by that token (`bang_card`). It holds the live word and burned words, never the sealed backups.
- Phones subscribe to `bang_game` over Realtime and re-fetch on every change. A 25-second poll and a re-fetch when the tab regains focus cover sleeping phones.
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
| `sql/schema.sql` | Tables, RLS and functions. Safe to re-run. |
| `tests/game.test.mjs` | `node --test tests/` |

## Setup (once)

1. Supabase dashboard → the **xmas-bang** project → **Restore project** if it's paused.
2. **SQL Editor** → **New query** → paste `sql/schema.sql`. Change `CHANGE-ME-host-code` to your own code, then **Run**.
3. Push this folder to a public GitHub repo. **Settings → Pages** → Deploy from a branch → `main`, `/ (root)`.

## On the day

- Before: deal at `/#host`, then send each player their link in a private chat.
- During: record bangs and call-outs from the **Board** tab.
- If the host phone dies: open `/#host` on any device and log in with the host code. The game loads from Supabase.
- After: **More → Reset everything**, then pause the Supabase project.
