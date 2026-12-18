# AGENTS.md

Egg is a dependency-free, no-build web game: a tower defense where the
player places stations on a 2D map to stop invaders walking a path toward
the Egg. Open `index.html` or serve the folder statically to play. It is
deployed to GitHub Pages at https://ivankaijuntse.github.io/egg/ on push
to `main` (`.github/workflows/pages.yml`; see NOTES.md "Deployment"), and
links back to the homepage at https://ivankaijuntse.github.io/.

## Read first

- `README.md` — how to play, station/enemy roster.
- `NOTES.md` — code map, balance numbers, invariants, recent work.

## Rules

- **Update the context files with every change.** Whenever you change code
  or behavior, update `AGENTS.md`/`NOTES.md` (reference sections, not just
  a recent-work entry) and `README.md` if player-facing behavior changed,
  in the same commit/PR. Other agents and accounts start cold from this
  repo; what you learned belongs here, not only in your chat.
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
