# AGENTS.md

Egg is a dependency-free, no-build web game: a tower defense where the
player places stations on a 2D map to stop invaders walking a path toward
the Egg. Open `index.html` or serve the folder statically to play. It is
deployed to GitHub Pages at https://ivankaijuntse.github.io/egg/ from
the `main` branch root (see NOTES.md "Deployment"), and is listed as a
project on the homepage at https://ivankaijuntse.github.io/.

## Read first

- `README.md` — how to play, station/enemy roster.
- `NOTES.md` — code map, balance numbers, invariants, recent work.
- `CLAUDE.md` — Claude Code entry point; it imports this file.

## Standing rule: always update the context files

**After every change — code, behavior, balance, docs, deployment, or a
revert — update these context files in the same commit/PR, before you
call the work done.** This applies to every agent and account working on
Egg, every time, without being asked again.

- Update the **reference sections** of `NOTES.md` (code map, how the game
  works, balance numbers, deployment, invariants/gotchas) so they describe
  the game as it now is — not just a dated entry under Recent work.
- Add a dated **Recent work** entry in `NOTES.md`: what changed, why, and
  how it was verified.
- Update `AGENTS.md` when rules, workflow, or constraints change, and
  `README.md` when player-facing behavior changes.
- If a change makes any statement in these files false, fix that statement
  in the same commit. Stale context is a bug.

Why: other agents and other Muse accounts start cold from this repo —
they have separate memory, workspaces, and connections, so this repo is
the shared source of truth. What you learned belongs here, not only in
your chat.

## Working across agents and accounts

- Check current `main` before implementing anything; another agent may
  have already done it, or changed the ground under your plan.
- Coordinate through branches and pull requests where the repo requires
  them; keep each change focused and preserve unrelated work.
- GitHub access, repository selection, and approval cards are per
  account — a 403 usually means this account's GitHub App installation
  doesn't include the repo (or lacks a permission such as `workflows`),
  not that the work is impossible for everyone.

## Rules
- Keep it dependency-free with no build step: plain `index.html`,
  `style.css`, `game.js`. Don't add a framework or bundler.
- Before implementing a requested change, check current `main` — it may
  already exist.
- Verify with tests: add regression coverage for new pure logic in
  `test/game.test.js` and run `node --test` before shipping. Also load the
  page and play a wave when behavior/rendering changes.
- Keep the pure helpers at the top of `game.js` free of DOM access and
  exported via `module.exports`; the browser game below them is guarded by
  `typeof document !== "undefined"` so Node can require the file.
