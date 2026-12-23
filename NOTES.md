# NOTES.md

Context for agents working on Egg. For coding work, keep changes small and
complete.

**Standing rule: always update the context files after every change.**
Every agent, every change, same commit/PR: refresh the reference sections
below so they describe the game as it now is, add a dated Recent work
entry, and update `AGENTS.md`/`README.md` when rules or player-facing
behavior change. See `AGENTS.md` ("Standing rule") for the full rule and
why — other agents and accounts start cold from this repo.

## Code map

- `index.html` — header (title, tagline, and a top-right GitHub repo
  link, `.github-link` → https://github.com/ivankaijuntse/egg, new tab;
  in normal flow with `margin-left: auto`, never an overlay on the
  canvas/sidebar), canvas + game-over overlay, sidebar (stats,
  station cards container, selected-station panel, controls, help).
  Station cards are built by JS from `STATIONS`.
- `style.css` — dark theme, grid layout (board + 300px sidebar, stacks
  under 900px).
- `game.js` — everything else, in two halves:
  - Pure helpers (exported for Node tests): constants, `LANDSCAPES`/`getLandscape`
    (per-landscape waypoints/path tiles/segments, built once; `PATH_PTS`/`PATH_TILES`/
    `PATH_LENGTH` are the default Meadow aliases), `STATIONS`, `ENEMIES`,
    `canPlaceTile(col,row,occupied,landscapeId)`, `switchLandscape`/`carriedGroups`/`takeCarried`,
    `stationStats`, `farmIncome`, `inFlameCone`, `upgradeCost`,
    `sellValue`, `pickTarget`, `laserTarget`, `laserBeamDps`,
    `laserBeamDamage`, `homingStep`, `missileSplashDamage`,
    `tickTimer`, `applyEffect`, `gasCloudEffect`,
    `addGasCloud`,
    `enemyStats`, `waveSpec`, `waveBonus`,
    `isPrimaryPointer`, `investedFor`, `serializeSave`/`parseSave`,
    `posAt`/`PATH_LENGTH`.
  - Browser game (guarded by `typeof document !== "undefined"`): state
    `S`, input, `update(dt)`, canvas `draw()`, HUD sync via `syncUI()`.
- `test/game.test.js` — `node --test`, covers placement, waves, upgrades,
  path position, save round-trip/rejection (incl. adversarial saves),
  and the primary-pointer guard.
- `test/simulation.test.js` — seeded invariant simulation (board #253):
  headless representative waves on every landscape stepped at
  `MAX_SUBSTEP` through the exported pure helpers in `update()`'s
  order, asserting invariants only (finite state/economy, scrap never
  negative, bounded wave termination, kills+leaks accounting,
  save/load round-trip) — explicitly no balance/win-rate thresholds,
  so balance changes cannot make it cry wolf. If `update()` gains a
  mechanic, mirror it in this harness.

## How the game works

- Map is 16×10 tiles of 60px (960×600 logical; canvas scaled by
  devicePixelRatio). Three landscapes (`LANDSCAPES`, board #183), each
  with its own path, Egg tile, and ground/path colors; invaders leak
  when their traveled distance reaches that landscape's length
  (`pathLengthFor`/`posAt(dist, landscapeId)`):
  Meadow (default, the original map) `(-1,2) → (3,2) → (3,7) → (7,7) →
  (7,3) → (11,3) → (11,8) → (15,8)`, Egg (15,8), 1800px;
  Canyon (vertical switchbacks) `(-1,7) → (2,7) → (2,2) → (6,2) →
  (6,7) → (10,7) → (10,2) → (13,2) → (13,5) → (15,5)`, Egg (15,5),
  2040px; Highlands (up/down teeth) `(-1,9) → (4,9) → (4,6) → (7,6) →
  (7,2) → (10,2) → (10,6) → (13,6) → (13,2) → (15,2)`, Egg (15,2),
  1860px.
- Switching landscape is **between waves only** (`switchLandscape`
  refuses mid-wave/game-over/unknown/same), so no invader is ever
  stranded on an old path and the wave never resets. Wave, scrap,
  Egg HP, score, and global upgrades carry over untouched; every
  placed station moves to the carried list (type+level kept, invested
  re-derived) on top of any already carried, so the owned station
  count is preserved exactly. Carried stations re-place for free from
  the sidebar (`carriedGroups`/`takeCarried`); unplaced ones are never
  lost by switching again or save/reload, and only placed farms pay
  income. Switching cancels the auto-wave countdown so a wave never
  auto-starts on an empty map. Placement rules are per landscape.
- Stations can't go on the current landscape's path tiles (which
  include its Egg tile) or occupied tiles. Targeting is "first" (greatest distance traveled) within
  `range + enemy radius`, skipping enemies already killed earlier in the
  same substep (`pickTarget`). The Laser Gun is the exception: a sticky
  lock (`laserTarget`) stays on its invader while it lives in range —
  even if a slowed lock is overtaken — and retargets to "first" only
  when the lock dies or leaves range, resetting its damage ramp.
  Station cooldowns and the spawn timer
  carry their overshoot into the next period (`tickTimer`), so fire and
  spawn rates don't depend on frame rate or game speed; idle stations
  bank no shots. Projectiles home to their target (`homingStep`
  clamps each step to the target point, so no dt can tunnel past it);
  Cannon shells and missiles explode at the last known position with
  splash even if the target died mid-flight — neither retargets.
- Economy: start 180 scrap, Egg 20 HP. Kill rewards by kind
  (grunt 7 / runner 6 / brute 20 / boss 140 / big boss 550, +1 per
  4 waves); wave-clear bonus `20 + 2×wave`, plus farm income (below).
  Sell returns 70% of total invested.
- Stations: Blaster 50 (dmg 9, 2.8/s, range 138), Frost 70 (dmg 3,
  1.7/s, range 122, slows to 52% speed for 1.5s), Cannon 110 (dmg 36,
  0.55/s, range 172, splash 64), Flamethrower 95 (dmg 3, 5 ticks/s,
  range 110, 1.2 rad cone hitting everything in the spray, sets invaders
  burning for 6 dmg/s over 2s), Poison 80 (0.7 globs/s, range 145; each
  glob lands where the target was and leaves a puddle of radius 50 for
  4s — invaders in it are poisoned for 9 dmg/s over 3s, refreshed while
  they stand in it and ticking on after they leave), Scrap Farm 100 (no
  attack, range 0; pays 20 scrap on each wave clear, summed by
  `farmIncome` — nothing between waves, so it can't be idly farmed),
  Fart Gun 95 (range 135, 0.45 blasts/s; bursts into a lingering gas
  cloud of radius 78 for 3.5s — invaders inside take 6 dmg/s and slow
  to 40% speed, refreshed while inside with a 0.6s tail after leaving;
  damage stops on leaving, unlike poison; clouds never stack damage,
  `gasCloudEffect`, max 2 active per gun, `addGasCloud`; hotkey 7),
  Laser Gun 120 (continuous beam, no projectile, range 155; locks onto
  one invader and ramps 18 → 54 dmg/s linearly over 3s of unbroken
  lock, flat after, reset on retarget — anti-tank/boss, weak vs swarms
  where every kill restarts the ramp; beam damage is the exact ramp
  integral per substep, `laserBeamDamage`, so DPS is identical at any
  frame rate/speed; Heavy Caliber scales beam damage, Rapid Cycling
  shortens the ramp, Long Barrels extends range; hotkey 8, appended
  after the Fart Gun so hotkeys 1–7 are unchanged),
  Missile Launcher 150 (dmg 80, 0.3/s — the slowest fire rate — range
  260, the longest of any station, splash 80 with damage falling off
  linearly to half at the splash edge, `missileSplashDamage`; slow
  220px/s homing missiles, up to ~1.2s travel at max range, splashing
  at the last known position if the target dies mid-flight; sustained
  damage per scrap 0.16 is deliberately below Cannon's 0.18, so it
  buys coverage and burst, not efficiency; hotkey 9, appended after
  the Laser Gun so hotkeys 1–8 are unchanged).
  Burn and poison are per-enemy damage-over-time timers applied through
  `damage()`/`applyEffect`; a weaker slow/burn/poison application never
  overwrites, shortens, or extends a stronger active effect, and an
  equal or stronger one refreshes without shortening. Upgrades to
  level 3: damage ×1.6/level, range +9%/level, rate +12%/level,
  splash/slow/burn/poison/pool also grow, farm income ×1.75/level
  (20/35/61); upgrade cost is `round(base × 0.9 × level / 5) × 5`.
- Waves are endless and deterministic (`waveSpec`): regular count is
  `min(70, 6 + 2×wave + floor(max(0, wave−10)/2)) + 10` (flat +10 per
  wave, board #180; effective cap 80), spawn interval
  `max(0.26, 0.95 − 0.05×wave) × base/(base+10)`s so the extra invaders
  arrive in about the same total spawn span. Runners every
  3rd invader from wave 2, brutes every 8th from wave 3. Regular enemy HP
  scales `1 + 0.3×(wave−1)` plus a quadratic term after wave 8; speed
  +2%/wave capped at +50%. Leak damage: grunt/runner 1, brute 3.
- Bosses (`bossKindForWave`): a **boss** closes every 5th wave and a
  **big boss** replaces it every 25th wave, appended last in `waveSpec`
  so escorts shield it under "first" targeting. Boss: 950 base HP
  scaling ×1.55 per 5 waves, speed 27, radius 27, leak 5, frost
  resistance 55%. Big boss: 12000 base HP scaling ×1.9 per 25 waves,
  speed 21, radius 36, leak 10, frost resistance 75%. Regular-boss HP is
  capped at half the next big boss's HP (the uncapped ×1.55 curve
  overtook the big boss from ~wave 35; the cap binds from wave 35, so
  early balance is unchanged and boss HP plateaus within each 25-wave
  cycle once capped). Boss HP uses its
  own curve in `enemyStats` (not the quadratic regular scaling) and boss
  speed does not scale. Frost slow on a boss is
  `1 − (1 − slowFactor) × (1 − slowResist)`. The start-wave button and
  status line warn on boss waves; a crowned sprite with a pulsing aura
  and a top-of-map HP bar mark the boss in play.
- Controls: click card or 1–9 to choose, click tile to build (stays
  selected for repeat building), click station to select/upgrade/sell,
  Space next wave, P pause, Esc/right-click deselect (only the primary
  pointer button builds/selects — `isPrimaryPointer` guards
  `pointerdown`, so right/middle-click never builds), F or the Speed
  button cycles 1×/2×/4×/8×/16×/32×/64× (`SPEEDS`/`nextSpeed`), A or the Auto wave
  button toggles auto-start: the next wave begins `AUTO_WAVE_DELAY`
  (2s, real time at any speed) after a clear, with a countdown on the
  start button; clicking start begins immediately, toggling auto off
  cancels. Toggling auto on while idle starts the countdown right away.
  Speed/auto are preferences persisted in `localStorage`
  (`egg.speed`/`egg.auto`) and kept across restarts. The frame loop
  substeps `update` in ≤0.05s chunks so high speeds simulate the same
  physics as 1×.
- Save game: `localStorage` `egg.save` (versioned, `SAVE_VERSION`,
  `serializeSave`/`parseSave` pure helpers with strict validation —
  invalid or dead saves are ignored: station types must be own keys of
  `STATIONS` (prototype keys like `"constructor"` are rejected), every
  numeric field must be an in-range integer (rejected, never clamped),
  and each station's `invested` is derived from type+level via
  `investedFor`, ignoring the file's value). It is a between-waves checkpoint: scrap,
  Egg HP, score, stations (type/tile/level/invested), and `wave` = last
  completed wave. `landscape` and `carried` (unplaced stations,
  type/level) are additive fields: pre-#183 saves load on Meadow with
  stations intact and nothing carried; when present the landscape must
  be a known id (`getLandscape`/`hasOwn`, prototype keys rejected),
  placed stations validate against that landscape's path, and carried
  entries validate like placed ones with derived invested (cap 1000,
  since repeated switches plus purchases can carry more than a map
  holds). Saved on build/upgrade/sell, wave clear, tab hide
  while idle, and at each wave start (so closing mid-wave resumes at
  that wave's start with pre-wave state; mid-wave builds/kills are not
  checkpointed). On load, a valid save restores with a status message.
  Restart / Play again clears the save; game over clears it too.

## Deployment

- GitHub Pages serves the `main` branch root (Settings → Pages → Build
  and deployment → Deploy from a branch → `main` / `(root)`). Live URL:
  https://ivankaijuntse.github.io/egg/ — every push to `main` redeploys.
- No Pages workflow: the GitHub connector's app token lacks the
  `workflows` permission (pushing `.github/workflows/*` returns 403,
  verified 2026-12-17), and branch-source Pages needs no workflow since
  `index.html` is at the repo root. Enabling Pages itself is a one-time
  repo-admin setting the connector also can't do.
- Egg is listed as a project card on the homepage,
  https://ivankaijuntse.github.io/ (repo
  `ivankaijuntse/ivankaijuntse.github.io`, card icon `images/egg.svg`
  there). The game's header links to its GitHub repo
  (https://github.com/ivankaijuntse/egg, board #361); it does not link
  back to the homepage.

## Invariants / gotchas

- No dependencies, no build step — keep it that way.
- `game.js` must stay requireable by Node: no DOM access outside the
  browser guard.
- Balance lives in `STATIONS`/`ENEMIES`/`waveSpec`/`enemyStats`; change
  numbers there, not in the update loop, and note changes here.
- `syncUI()` runs once per frame from `frame()`, after the simulation
  substeps (input handlers also call it directly); keep it cheap (text
  and disabled flags only). `stationStats` returns one memoized frozen
  object per type+level — callers must treat stats as read-only.

## Recent work

- 2026-12-23: GitHub repo link in the header's top-right (board #361,
  owner dispatch): `.github-link` in `index.html`/`style.css` with the
  GitHub mark + "GitHub" text, `target="_blank"` +
  `rel="noopener noreferrer"`, muted pill styling with hover/focus-visible.
  In normal header flow (`margin-left: auto`), so it cannot overlay the
  canvas or sidebar and stays right-aligned when the header wraps on
  mobile. Test in `test/game.test.js` pins the href/new-tab attributes,
  exactly one such link, and the in-flow (non-absolute/fixed) CSS rule.

- 2026-12-20: Different landscapes, station count carries over
  (board #183). Three landscapes in `LANDSCAPES` (see "How the game
  works"): Meadow (original, default), Canyon switchbacks, Highlands
  teeth, each with its own Egg tile/colors/decor. Switching is
  between-waves only and cancels the auto-wave countdown; placed
  stations become carried stations (type+level kept) that re-place
  for free from the sidebar, unplaced carried stations survive
  further switches and save/reload, and wave/scrap/Egg HP/global
  upgrades are untouched. Save format gained additive
  `landscape`/`carried` fields with the usual strict validation
  (unknown/prototype landscape ids and bad carried entries rejected,
  invested derived); pre-#183 saves load on Meadow intact. Tests pin
  the three path shapes/placement, carry-over count+levels across
  repeated switches, free placement, and old/adversarial saves;
  `node --test` 38/38. A DOM-stub harness driving the real game loop
  built on Meadow, switched to Canyon, refused a path tile, placed
  the carried station free, switched away and back without losing
  it, refused a mid-wave switch, and cleared wave 1 on Canyon; old
  and Canyon+carried saves restored correctly. No real-browser check
  this run (none available in the sandbox) — the sidebar buttons
  reuse the station-card styling, but an eyeball after merge is
  still worthwhile.

- 2026-12-18: Simulation correctness fixes (board #35, from review #29
  items 2, 4, 5, 6): targeting skips enemies killed earlier in the same
  substep (`pickTarget`); station cooldowns and the spawn timer carry
  overshoot instead of resetting (`tickTimer`), so DPS/spawn rate no
  longer depend on frame rate or speed, and idle stations bank no
  shots; weaker slow/burn/poison applications no longer overwrite,
  shorten, or extend stronger active effects (`applyEffect`); regular
  boss HP is capped at half the next big boss's HP so it can never
  overtake the big boss (invariant tested to wave 200, early boss HP
  unchanged). Pure helpers exported for tests; `node --test` 17/17.
  Context files updated in the same change, per the standing rule.

- 2026-12-18: Input + save hardening (board #34, review findings #29
  items 1/3, #30 item 1): `pointerdown` now ignores non-primary buttons
  so right/middle-click no longer builds a station; `parseSave` rejects
  prototype-key station types (`Object.hasOwn`), non-integer and
  out-of-range fields instead of clamping them, and derives `invested`
  from type+level. Adversarial save tests added; `node --test` passes
  (13 tests). Context files updated in the same change.

- 2026-12-18: Perf tidy, behavior unchanged — `stationStats` memoized
  per type+level (frozen objects), `syncUI()` once per frame after
  substeps instead of per substep, single `occupied()`/`canPlaceTile`
  per hover draw, hoisted `PATH_PTS`, and one farm-income lookup per
  station on wave clear (reused for floater + total). Tests pin the
  cache identity/frozen stats and `PATH_PTS`; `node --test` passes.
  Context files updated in the same change, per the standing rule.
- 2026-12-17: Browser save game added — autosave checkpoint in
  localStorage between waves and at wave start, restored on load,
  cleared by Restart/game over (see "How the game works"). Tests cover
  save round-trip and invalid-save rejection; save/restore/restart
  play-tested in headless Chrome. Context files updated in the same
  change, per the standing rule.
- 2026-12-17: Three new stations — Flamethrower (cone spray + burning),
  Poison (puddles dropped on the path, poison damage over time), and
  Scrap Farm (pays scrap on wave clear, no attack); see "How the game
  works" for stats. Hotkeys extended to 1–6, distinct sprites/effects
  (flame cone, bubbling puddles, burning/poisoned invader tints, farm
  payout floaters). Tests cover the new stats/upgrades, `farmIncome`,
  and `inFlameCone` geometry; simulated play (DOM-stub harness driving
  the real game loop) cleared wave 1 with flame+poison and no leaks,
  verified the +20 farm payout on wave clear, and probed each attacker
  alone (all fall around waves 3–5 at the entry tile, in line with the
  Cannon). Context files updated in the same change, per the standing
  rule.
- 2026-12-17: 4× and 8× speeds added (F cycles 1×/2×/4×/8×, frame loop
  substeps for identical physics) and an auto-wave toggle (A; next wave
  auto-starts 2s after a clear, countdown on the start button).
  Preferences persist in localStorage. Tests cover the speed cycle;
  auto-wave and 8× play-tested in headless Chrome. Context files updated
  in the same change, per the standing rule.
- 2026-12-17: Bosses added — boss every 5th wave, big boss every 25th
  (see "How the game works" for stats/scaling), with frost resistance,
  boss-wave warnings, crown/aura sprite, and a top-of-map boss HP bar.
  Tests cover the boss cadence and scaling; wave 5 play-tested in
  headless Chrome. Context files updated in the same change, per the
  standing rule.
- 2026-12-17: Context files strengthened at the owner's request:
  `CLAUDE.md` added as an entry point importing `AGENTS.md`, and the
  standing rule — always update the context files after every change, in
  the same commit/PR — now stated explicitly in `AGENTS.md`, `NOTES.md`,
  `CLAUDE.md`, and `README.md`, with a working-across-agents/accounts
  section in `AGENTS.md`. Docs only; no game behavior changed.
- 2026-12-17: Egg added as a project card on the homepage
  (ivankaijuntse.github.io PR #4); GitHub Pages set up to serve `main`
  root at https://ivankaijuntse.github.io/egg/ (branch source — see
  Deployment).
- 2026-12-17: Initial game. Empty repo → playable tower defense with
  3 station types, upgrades/sell, 3 invader kinds, endless scaling waves,
  particles/floaters, pause/speed/restart, game-over overlay, tests,
  README/AGENTS/NOTES.

## CI

- `.github/workflows/ci.yml` runs on pull requests and pushes to
  `main`: `node --test` (game + policy + simulation tests), an explicit
  invariant-simulation step (`node --test test/simulation.test.js`,
  board #253 — seeded, invariants only, no balance thresholds), then
  on PRs `node scripts/policy-check.js` (integrator-policy checks).
- `scripts/policy-check.js` fails a PR when: the diff is empty or over
  20 files, a changed path is outside the allowed Egg paths (game files,
  `test/*.test.js`, `scripts/*.js`, `.github/workflows/*.yml`, root
  `*.md`), the branch is behind `main` and touches a file `main` changed
  since divergence (stale snapshot — rebase), or code/workflow changes
  land without `NOTES.md` updated in the same PR. Behind-but-no-overlap
  only warns. Pure logic is exported and pinned by `test/policy.test.js`.
- This is a test/policy workflow only; Pages still deploys from the
  `main` branch root with no Pages workflow (see Deployment above).

- 2026-12-18: CI policy script + tests added (board #50); workflow file
  itself blocked on token `workflows` permission (see CI above).
  `node --test` passes (24 tests: 19 game + 5 policy).
  Context files updated in the same change, per the standing rule.

- 2026-12-18: CI workflow `.github/workflows/ci.yml` added (agent-board
  #57, finishing #50) after workflow permissions were granted to agent
  tokens. It runs `node --test` on PRs and pushes to `main`, plus
  `node scripts/policy-check.js` on PRs. This supersedes the
  "pending owner push" note in the CI section above.

- 2026-12-20: Ten one-time global upgrades added (board #168, owner
  dispatch "10 upgrades" alongside faster difficulty scaling).
  `UPGRADES` catalog in `game.js` (Heavy Caliber 150, Rapid Cycling
  180, Long Barrels 140, Deep Freeze 120, Cluster Shells 160, Napalm
  Mix 150, Corrosive Pools 150, Golden Harvest 170, Bounty Board 160,
  Shell Mending 200), bought from the sidebar Upgrades list and owned
  for the rest of the run. Effects apply through the pure helpers:
  `stationStats(type, level, upgrades)` (cache key includes the owned
  set; no-upgrade stats unchanged), `farmIncome(stations, upgrades)`,
  `killReward(reward, upgrades)`, `waveClearRepair(lives, upgrades)`
  (repairs 1 HP on wave clear, capped at 20). Save format gained an
  additive optional `upgrades` array: pre-upgrade saves load with none
  owned; when present it must be duplicate-free known ids
  (`Object.hasOwn`, prototype keys rejected). Tests cover all ten
  effects, composition, old-save loading and adversarial upgrade
  lists; `node --test` 27/27. (Appended at EOF per the shared-file
  lane; reference sections above describe station stats without
  upgrades, which remain the no-upgrade baseline.)

- 2026-12-20: Difficulty scales faster (board #169). Regular enemy HP
  is unchanged through wave 5, then gains an extra quadratic term
  `0.018×(wave−5)²` on top of the existing curve in `enemyStats`;
  enemy speed is +2.5%/wave capped at +70% (was +2%, +50%); wave count
  is `6 + 2×wave + floor(max(0, wave−10)/2)` capped at 70 (was cap 60,
  no extra term); spawn interval is `max(0.26, 0.95 − 0.05×wave)`s
  (was `max(0.32, 0.95 − 0.045×wave)`); boss HP scales ×1.7 per 5 waves
  (was ×1.55) and big boss ×2.2 per 25 (was ×1.9), first boss (950) and
  first big boss (12000) unchanged, regular boss still capped at half
  the next big boss's HP (cap now binds from wave 30). Economy scaled
  up modestly to keep upgrades attainable: kill reward bonus is
  +1 per 3 waves (was per 4) and wave-clear bonus is `20 + 3×wave`
  (was `20 + 2×wave`). Total wave HP before→after: wave 10
  6836→7605, wave 20 29968→46244, wave 30 86707→145639, wave 50
  244434→418709. Tests pin the new curve and the boss invariant;
  `node --test` 25/25. This entry supersedes the scaling numbers in
  "How the game works" above (appended at end-of-file per board
  shared-file lane; integrator may fold it into the reference section).

- 2026-12-20: 16× game speed added (board #167). `SPEEDS` is now
  1×/2×/4×/8×/16× (F / Speed button cycle, persisted preference picks
  16 up automatically); the Controls reference above and README/index
  help list 1×/2×/4×/8×/16× (reference fixed on rebase, board #173). The frame loop's
  inline substepping is now the pure `simulationSteps(dt, speed)`
  helper: it subdivides `dt*speed` into equal steps of at most
  `MAX_SUBSTEP` (0.05s, the step 1× already uses on a slow frame), so
  collisions/timers/DPS see 1× physics with no tunneling or
  frame-rate dependence; the step size is capped, never the total
  simulated time (steps sum to `dt*speed`, with the pre-existing
  `MAX_FRAME_DT` 0.05s hitch cap on real dt). Perf: ~6 substeps per
  60fps frame at 16×, at most 16 after a hitch. Tests pin the speed
  cycle and the substep totals/caps/bounds for every speed.

- 2026-12-20: Sidebar scrolls internally (board #176, owner dispatch
  superseding #175: "make the side menu scrollable so that it scrolls
  instead of you moving up and down it"). Layout reference: above the
  900px stacking breakpoint, the `aside` in `style.css` is
  `position: sticky; top: 20px` with `max-height: calc(100dvh - 40px)`,
  `overflow-y: auto`, and `overscroll-behavior: contain` (thin styled
  scrollbar), so wheel/trackpad/touch scrolling over the menu scrolls
  only the menu — stats, all station cards, all ten upgrades, controls,
  and help are reachable inside it — and never chains to the page or
  moves the canvas. Canvas size, aspect ratio, and click-to-place
  coordinate mapping are untouched (CSS-only change, no `game.js` or
  `index.html` edit). At or below 900px the stacked layout is unchanged:
  the media query resets the aside to static, uncapped height, and
  visible overflow, so the page scrolls to the full menu as before with
  no nested touch-scroll trap. Verified by CI on the PR (test suite +
  policy check); the builder could not run a local browser check in its
  sandbox this run, so the laptop/small-viewport scroll behavior still
  wants an eyeball on the PR preview/live site after merge. (Appended at
  EOF per the shared-file lane; the code-map line for `style.css` above
  still applies, with this entry as the sidebar-scroll reference.)

- 2026-12-20: Tower upgrade menu pops out on screen (board #177, owner
  dispatch: "Tower Upgrade menu should pop out on the screen instead of
  being at the bottom of the menu"). The `#selected` panel moved out of
  the sidebar into the board wrap in `index.html` (exactly one upgrade
  menu; title/info/Upgrade/Sell unchanged, plus a × close button) and
  is `position: fixed` in `style.css`, anchored beside the selected
  tower rather than a fixed canvas-edge overlay, so the menu sits next
  to the station it edits. Pure `popoutPosition(anchorX, anchorY,
  anchorHalf, panelW, panelH, viewW, viewH)` in `game.js` (exported,
  tested) prefers the right of the tile, flips left near the right
  edge, and clamps both axes inside the viewport with an 8px margin;
  CSS caps the panel at `100vw/100dvh - 16px`, so a clamped panel is
  never clipped at laptop or small/mobile sizes. `positionSelected()`
  converts the tower's logical position through the canvas rect;
  `syncUI()` re-anchors when the selection changes tower or the panel
  size changes, and window scroll/resize re-anchor too (fixed panels
  otherwise detach). Close paths: × button, `Esc` (now handled before
  the button-focus guard, so it works with focus inside the panel),
  clicking anywhere outside the panel (document `pointerdown`; canvas
  clicks excluded because the canvas handler already selects another
  tower or deselects-and-builds, preserving click-to-place mapping and
  placement flow), and sell/restart/game-over clearing `S.selected`.
  Affordability/disabled states still update live via the per-frame
  `syncUI()`. Tests pin the anchor/flip/clamp geometry incl. a
  phone-viewport sweep; `node --test` 31/31. (Appended at EOF per the
  shared-file lane; the code-map line for `index.html` above now reads
  "selected-station panel" in the board wrap, not the sidebar.)

- 2026-12-20: Tower upgrade levels up to 10 (board #181, owner
  dispatch: "Upgrade levels up to ten"). `MAX_LEVEL` 3 -> 10 in
  `game.js`; this entry supersedes the "Upgrades to level 3" balance
  lines in "How the game works" above (appended at EOF per the
  shared-file lane). Levels 1-3 keep the original curve exactly
  (damage x1.6/step, farm income x1.75/step 20/35/61, range +9%/step,
  splash/pool +15%/step, effect seconds +30%/step, cone +10%/step,
  pool seconds +25%/step), so pre-#181 saves load with levels and
  derived `invested`/sell values unchanged; `parseSave` now accepts
  levels 1-10 and still rejects 11+ (hardening unchanged, invested
  still derived, never trusted). Past level 3, damage/burn/poison
  grow x1.5/step and farm income x1.4/step (20/35/61/86/120/168/235/
  329/461/646) against the unchanged cost curve
  `round(base x 0.9 x level / 5) x 5`, while secondary stats taper
  (range +4%/step, splash/pool +7%, effect seconds +10%, cone +5%,
  pool seconds +10%; rate stays +12%/step) so level 10 is strong
  without map-wide range or permanent slow. Every Blaster step buys
  at least as much raw DPS per scrap as the old level 2->3 step
  (tested), before the saved tile/extra range; farm steps pay back
  within 11 cleared waves (tested). Blaster curve (damage/rate/
  range/DPS/next-cost/invested): L1 9/2.8/138/25/45/50, L3
  23/3.47/163/80/135/185, L5 52/4.14/174/215/225/500, L7
  117/4.82/185/564/315/995, L10 394/5.82/201/2293/MAX/2075.
  Pop-out menu now titles "level N / 10" (or "level 10 (MAX)"),
  previews the next level's stats via pure `nextLevelSummary(type,
  level, upgrades)` (exported, tested; null at MAX), and the button
  reads "Upgrade to level N+1 - cost scrap" or "MAX level". Level
  pips draw in two rows of five past level 5. Global upgrades (#168)
  unchanged. Verified: `node --test` 33/33 locally (new tests pin
  the cap, per-step growth/value, farm payback, old-save levels,
  level-10 round-trip, level-11 rejection); CI on the PR is the
  check of record. No browser play-through this run -- the pop-out
  text paths are covered by the pure-helper tests, but an eyeball
  after merge is still worthwhile.

- 2026-12-20: Better upgrades — balance/impact pass (board #191,
  owner dispatch "Better upgrades"; appended at end-of-file only per
  the shared-file lane, superseding the upgrade numbers above and in
  the #168/#181 entries). Audit: the all-station globals were decent,
  but the station-specific ones cost about the same while helping one
  station type (trap picks), Heavy Caliber did nothing for Poison
  (damage 0) or burn/poison DoT, Shell Mending was 200 scrap for
  1 HP/wave, and Frost's slowFactor never improved with level.
  Globals, before -> after (cost unchanged unless noted): Heavy
  Caliber +25% direct damage -> +40% all damage incl. burn/poison
  DoT (150); Rapid Cycling +20% -> +35% fire rate (180); Long
  Barrels +15% -> +25% range (140); Deep Freeze slowFactor set to
  0.42 / +50% duration -> slowFactor x0.65 (Frost L1 0.52 -> 0.338)
  / duration x2 (120); Cluster Shells splash +40% at 160 -> +75%
  at 140; Napalm Mix burn +60%/+50% duration -> x2/+75% (150);
  Corrosive Pools poison +60%, puddles +30% wider -> poison x2,
  puddles +50% wider and +50% longer (150); Golden Harvest farm
  +50% -> x2 (170); Bounty Board kill rewards +25% -> +40% (160;
  grunt 7 -> 10, brute 20 -> 28, boss 140 -> 196); Shell Mending
  1 HP/wave at 200 -> 2 HP/wave at 180 (still capped at 20 HP).
  Tower levels (upgrade costs unchanged, so derived invested/sell
  values and old saves are untouched): damage/burn/poison x1.6/step
  at every step (was x1.5 past level 3), rate +15%/step (was +12%),
  slowFactor x0.96/step (Frost 0.52 at L1 -> 0.36 at L10; was flat),
  late secondary taper softened (range +5%/step, splash/pool radius
  +10%, effect seconds +14%, cone +8%, pool seconds +14%). Blaster
  L10: damage 394 -> 618, rate 5.82 -> 6.58, range 201 -> 211, DPS
  ~2293 -> ~4066. Farm income scaling unchanged (already the
  shortest payback; Golden Harvest doubling is its buff, farm payout
  is board #190's area). No nerfs. Effects key off stat fields
  (damage/burnDps/poisonDps, rate, range, slowFactor, splash,
  income), never station ids, so incoming laser/missile/fart-gun
  stations inherit globals through `stationStats` with no
  special-casing (Deep Freeze now multiplies slowFactor instead of
  setting 0.42, so a future stronger slow is never weakened).
  Economy rule: Bounty Board multiplies kill rewards actually paid,
  Golden Harvest multiplies only the flat farm income stat; neither
  multiplies the other's payout, and #190's %-of-wave-earnings farm
  bonus must be computed from kill rewards actually paid
  (post-Bounty) with no Golden Harvest on top — no double-counting.
  Pop-out/next-level text now shows slow strength ("slows to NN%
  speed for Xs"). Old saves load unchanged (no format change) and
  already-bought upgrades apply at the new strength. Verified:
  `node --test` 34/34 locally (new test pins every new global value,
  level-10 stats, Frost slow curve, economy non-multiplication, and
  an old save with bought upgrades at new strength); CI on the PR
  is the check of record. No browser play-through this run — sidebar
  blurbs render from `UPGRADES` and pop-out text from the tested
  pure helpers, but an eyeball after merge is still worthwhile.

- 2026-12-20: 32× and 64× game speeds added (board #182, owner
  dispatch "x64 speed"). `SPEEDS` is now 1×/2×/4×/8×/16×/32×/64× —
  32× included so the F / Speed-button cycle stays a doubling ladder
  instead of jumping 16× straight to 64×; persisted `egg.speed`
  accepts the new values and old saved speeds still load (the load
  check is `SPEEDS.includes`). README/index help and the Controls
  reference above list the full 1×/2×/4×/8×/16×/32×/64× cycle
  (folded in on rebase onto current main, board #192).
  `simulationSteps(dt, speed)` is unchanged: step size stays capped at
  `MAX_SUBSTEP` (0.05s), total simulated time never dropped, so
  collisions/timers/DPS see 1× physics at any speed. Frame budget at
  64×: 22 substeps per 60fps frame, at most 64 after a hitch
  (3.2s game time). Perf measured headless (DOM-stubbed `frame()`,
  canvas paint excluded) on a busy late-wave scene — wave 30, 71
  invaders, 65 level-3 stations, all global upgrades: avg ~2.8ms,
  p95 ~3.7–4.5ms per 60fps frame at 64× over 900 frames, wave cleared
  with no leaks; pause/resume and speed cycling verified at 64× in
  the same harness. Tests pin the full speed cycle, persisted-speed
  acceptance, and 64× substep counts/totals/caps; `node --test` 31/31.

- 2026-12-20: Fart Gun station added (board #189, owner dispatch:
  "New stations like laser gun..., far range missile, fart gun";
  appended at end-of-file only per the shared-file lane, superseding
  the six-station roster/hotkey lines above). Seventh station,
  appended after Scrap Farm so hotkeys 1-6 keep their stations (fart
  gun is 7; if the laser/missile siblings merge first it simply takes
  the next key). Fart Gun 95 scrap, range 135, blasts a puff every
  ~2.2s (0.45/s) at the first invader in range; it bursts into a
  lingering green gas cloud (radius 78, 3.5s) that chokes invaders
  standing in it for 6 dmg/s and slows them to 40% speed, refreshed
  while inside (0.6s tail after leaving). Balance: wider than a
  Poison puddle (78px vs 50px) and a stronger slow than Frost (40%
  vs 52% speed), paid for with lower damage than Poison (6/s vs
  9/s) that stops the moment an invader leaves the cloud -- no
  lingering DoT, unlike poison, and no cone, unlike the
  Flamethrower. Clouds never stack damage: an invader in several
  clouds takes the strongest cloud's gas once per tick
  (`gasCloudEffect`), and each gun keeps at most 2 active clouds
  (oldest dissipates, `addGasCloud`), bounding cloud count and
  per-substep checks at 16x/64x. Slow interaction rides the generic
  `slowFactor`/`slowSeconds` + `applyEffect` rules: gas beats a
  weaker Frost slow, never overwrites/extends a stronger Deep Freeze
  slow, and boss slow resistance applies to gas exactly as to Frost.
  Levels to 10 like every station (gas x1.6/step, cloud/slow/range/
  rate on the usual curves; L3 gas 15/s, cloud 101px/5.25s, slow
  37%; L10 gas 412/s, cloud 156px/8.68s, slow 28%, range 207).
  Globals apply generically: Heavy Caliber +40% gas, Rapid Cycling
  faster blasts, Long Barrels +25% range, Deep Freeze stronger/
  longer slow; Corrosive Pools, Cluster Shells and Napalm Mix do
  not apply (gas is not poison/splash/burn). Save/load: the new type
  is accepted because station types are own keys of `STATIONS`
  (flagged tier B for that validation surface), pre-fart saves load
  unchanged, invested derived as usual. Sidebar card, pop-out and
  next-level preview describe the cloud; comic green puff rendering
  with a visible burst + 💨 floater, gas tint on invaders inside.
  Verified: `node --test` 41/41 (new tests pin L1/L10 stats, cloud
  geometry/strongest-only/no-stacking, gas-vs-Frost/Deep-Freeze/boss
  slow rules, per-station cloud cap, global-upgrade applicability,
  and fart placed+carried save round-trip + old-save loading). A
  DOM-stub harness driving the real game loop placed a Fart Gun from
  its sidebar card, cleared wave 1 with a Blaster and no leaks,
  showed the pop-out stats, then solo at 64x cleared waves 1-2 and
  leaked 3 HP on wave 3 (in line with other single stations falling
  around waves 3-5); 5,400 frames at 64x ran in ~0.5s headless
  (canvas paint excluded). No real-browser check this run -- an
  eyeball of the cloud rendering after merge is still worthwhile.

- 2026-12-20: Ten new global upgrades (board #194, owner dispatch
  "New upgrades"; appended at end-of-file only per the shared-file
  lane, superseding the "ten upgrades" counts above and in README/
  index help). Twenty one-time globals now, the second ten priced
  for mid/late game with distinct mechanics, not stat duplicates:
  Lucky Shells (240; direct hits 25% crit x3, DoT/arc cannot crit),
  Finishing Blow (260; invaders at/below 30% HP take x3 damage),
  Giant Slayer (220; bosses take +75% damage), Exposed Weakness
  (230; slowed/burning/poisoned invaders take +30% damage), Static
  Discharge (230; a dying invader arcs flat 15% of its max HP to
  the nearest living neighbour within 110px, no re-discharge),
  Accelerated Rounds (180; projectile speed x2 via `stationStats`),
  Efficient Assembly (220; build and level-up costs -20% via
  `buildCost`/`upgradeCost(type, level, upgrades)`), Salvage Crews
  (150; sell 90% instead of 70%), Scrap Bank (240; 5% interest on
  scrap held at wave clear, floored, capped 75), Reinforced Shell
  (260; Egg max HP 20 -> 25 via `maxLives`, repairs 5 on purchase,
  Shell Mending repairs into the raised cap). Damage modifiers
  stack multiplicatively in pure `modifiedDamage(amount, enemy,
  upgrades, {direct, roll})` and key off generic enemy state
  (boss flag, HP fraction, effect timers), never station ids, so
  incoming laser/missile/fart-gun stations benefit through the one
  `damage()` path with no special-casing. Economy interactions:
  interest is computed on scrap held when the wave clears, before
  the wave bonus and farm payout land, so neither earns interest
  the wave it is paid and Bounty Board/Golden Harvest never
  multiply interest or each other; a future %-of-earnings farm
  bonus (#190, untouched here) likewise lands after interest.
  Discount+salvage cannot mint scrap: sell value derives from
  `investedFor(type, level, upgrades)` (the discounted total),
  identical before and after save/load. Save format is unchanged
  (additive `upgrades` ids, tier B): old saves load with none/
  existing upgrades preserved, all twenty round-trip, `parseSave`
  now parses upgrades first because lives 21-25 are valid only
  with Reinforced Shell (26+ always rejected) and derived
  `invested` is discount-aware. Sidebar list renders all twenty
  from `UPGRADES` (scrollable sidebar #176); station card costs
  and the pop-out upgrade/sell prices update live with discounts.
  Verified: `node --test` 36/36 (new tests pin every new effect,
  stacking, no-mint, interest cap/non-multiplication, old-save
  loading and tampered-lives rejection); DOM-stub harness driving
  the real game loop bought all twenty (Reinforced Shell 18 -> 23
  HP, Blaster card 50 -> 40 scrap), placed five stations, and
  cleared wave 10 with "+75 interest" and Egg repair shown. No
  real-browser play-through this run; CI on the PR is the check of
  record and an eyeball of the 20-card sidebar after merge is
  worthwhile.

- 2026-12-20: Rebased the 10-new-global-upgrades change (board #194,
  PR #17) onto current main (board #203; landscapes #183 plus the
  Fart Gun #189, which merged mid-rebase -- gas ticks are DoT-like
  and do not crit under Lucky Shells, while Finishing Blow / Giant
  Slayer / Exposed Weakness apply to gas as to burn/poison; appended at end-of-file
  only per the shared-file lane). Both feature sets preserved:
  landscapes/carried stations (#183) and all 20 upgrades (#194).
  Discount-aware `investedFor(type, level, upgrades)` is now threaded
  through the carried paths too (`switchLandscape` via
  `state.upgrades`, `carriedGroups`/`takeCarried` via a new optional
  upgrades argument, `parseSave` carried entries), so sell value
  after a landscape switch + save/load cannot mint scrap with
  Efficient Assembly + Salvage Crews; a new test pins exactly that.
  `parseSave` keeps landscape/carried validation and the
  upgrades-first lives cap (21-25 only with Reinforced Shell);
  Scrap Bank interest is still computed on held scrap before the
  wave bonus and placed-farm payout land. Verified: `node --test`
  44/44 (landscape + fart-gun + upgrade + carried-discount tests).

- 2026-12-20: Every wave now carries a flat +10 regular invaders
  (board #180). `waveSpec` adds 10 to the base count
  `min(70, 6 + 2*wave + floor(max(0, wave-10)/2))`, so the effective
  cap is 80 and late waves gain the full 10 (regular counts:
  wave 1 8->18, 5 16->26, 10 26->36, 20 51->61, 50 70->80). Boss
  count/HP unchanged (exactly one boss/big boss, still appended
  last); runner/brute index rules unchanged, so mix proportions are
  preserved. Spawn interval scales down by base/count
  (`max(0.26, 0.95 - 0.05*wave) * base / (base + 10)`) so the extra
  invaders arrive in about the same total spawn span instead of
  stretching each wave. Kill rewards and `waveBonus` are unchanged:
  the extra kills pay their usual scrap, no economy retune. Save
  format untouched. Verified: `node --test` 45/45, including a new
  test pinning counts at waves 1/5/10/20/50/200, single-boss
  invariant, scaled intervals, and brute mix at wave 10.
- 2026-12-20: Laser Gun station added (board #187). Seventh station,
  appended after Scrap Farm so hotkeys 1-6 keep their stations (laser
  is 7): 120 scrap, range 155, continuous beam with a sticky lock
  (`laserTarget`) ramping 18 -> 54 dmg/s over 3s on one invader
  (`laserBeamDps`), reset whenever it retargets. Balance: vs Blaster
  (25.2 sustained DPS for 50) and Cannon (19.8 splash DPS for 110,
  range 172) the laser only wins on a long lock -- first second
  averages 24 dmg/s, a full 3s lock deals 108 and then 54/s, so it is
  the anti-brute/boss pick and deliberately weak against swarms, where
  kills restart the ramp; no projectile travel or overkill is its
  other edge, and Frost synergy (slow extends the lock; the sticky
  lock is never stolen by an overtaker) is intended. Damage per
  substep is the exact ramp integral (`laserBeamDamage`), so DPS is
  frame-rate/speed independent and cheap at 16x/64x (one target check
  plus arithmetic per substep; impact sparks spawn at a game-time
  rate). Level scaling reuses the shared curve (beam x1.6/step, range
  taper; L10 beam 1237 -> 3711 dmg/s); globals key off fields as
  before -- Heavy Caliber +40% beam, Long Barrels +25% range, Rapid
  Cycling shortens the ramp 35% (no fire rate to raise), the
  station-specific globals do not apply. Save format unchanged: the
  type is accepted because station types are own keys of `STATIONS`
  (flagged tier B for that validation surface), pre-laser saves load
  unchanged, lock/ramp are runtime-only and never saved, and
  prototype-key rejection is untouched. Sidebar card, crystal sprite,
  glow+core beam with impact flare thickening as the ramp builds, and
  pop-out/next-level beam text included. Tests pin the ramp/integral
  (incl. substep-split equality), sticky-lock retargeting, level/global
  scaling, and laser save round-trip + old-save loading;
  `node --test` 36/36. Verified with a DOM-stub harness driving the
  real game loop (buy/place/fire/kills, beam draw calls, save restore,
  16x/64x) -- no real-browser eyeball this run, so beam visuals still
  want one after merge.
  Rebased onto landscapes main (board #205, review #202): conflicts
  in index.html (hotkeys 1-7 plus the landscapes help line) and
  test/game.test.js (both test blocks kept; the pre-laser assertion
  that a carried laser is rejected now pins carried-laser acceptance
  with derived invested). New test: a placed laser carries across a
  landscape switch at its level, re-places free via takeCarried,
  survives switching again, and a Canyon save with placed + carried
  lasers round-trips. `node --test` 41/41 on the rebased head.
- 2026-12-20: Laser Gun rebased onto fart-gun + 20-upgrades main
  (board #208, review #207; base ed1033a). Fart Gun merged first and
  keeps hotkey 7; Laser Gun is appended after it as hotkey 8, keys
  1-6 unchanged (station order is the hotkey order). Conflicts in
  game.js/index.html/NOTES.md/test/game.test.js resolved keeping
  both stations (station table, next-level/pop-out text, exports,
  sprites, help lines, both test blocks); reference sections above
  now describe landscapes, Fart Gun and Laser Gun together. New
  test pins station/hotkey order and laser+fart together: both
  carry across landscape switches at level, re-place free, and a
  save with both placed + carried round-trips. `node --test` 48/48
  on the rebased head.
- 2026-12-20: Missile Launcher station added (board #188). Ninth
  station, appended after the Laser Gun so hotkeys 1-8 keep their
  stations (missile is 9; the keydown handler already keys off
  `Object.keys(STATIONS)`, and the sidebar card is built from
  `STATIONS` like every station). 150 scrap, range 260 (longest of
  any station; Cannon next at 172), damage 80, rate 0.3/s (slowest),
  splash 80, projectile speed 220. Balance vs Cannon (110, dmg 36,
  0.55/s, range 172, splash 64): the missile buys coverage and burst
  at worse sustained damage per scrap (24 DPS/150 = 0.16 vs
  19.8/110 = 0.18), splash damage falls off linearly to half at the
  edge (`missileSplashDamage`; Cannon splash stays flat), and the
  slow missile's travel time (~1.2s at max range) plus heavy overkill
  vs grunts/runners waste shots Cannon would not. Homing rule: tracks
  its target while it lives; if the target dies mid-flight it
  continues to the last known position and splashes there (the
  existing Cannon rule), never retargeting. Projectile movement for
  every station now goes through the pure `homingStep`, which clamps
  a step to the target point (arrival within max(step, 6px)), so no
  dt can tunnel past a target at 16x/64x or beyond; behavior is
  otherwise identical to the inline code it replaced. Levels to 10
  via the generic scaling (L10 dmg 5498, range 398, splash 160);
  globals apply through the generic fields -- Heavy Caliber, Rapid
  Cycling, Long Barrels, Cluster Shells (splash +75%), Accelerated
  Rounds, Efficient Assembly -- with no station-id special cases.
  Save format unchanged: the type is accepted because station types
  are own keys of `STATIONS` (flagged tier B for that validation
  surface), pre-missile saves load unchanged, carried missiles
  validate with derived invested, prototype-key rejection untouched.
  Silo sprite, elongated missile projectile with flame tail and smoke
  trail (game-time rate), launch/impact bursts with a small shake,
  and pop-out/next-level missile text included. Tests pin the roster
  order/hotkey, longest-range/slowest-rate balance vs Cannon, level
  and global scaling, `homingStep` clamping at huge dt, splash
  falloff, and placed+carried save round-trip + old-save loading;
  `node --test` 52/52, `node --check game.js` clean. No real-browser
  eyeball this run, so missile visuals still want one after merge.
- 2026-12-20: 128× game speed added (board #220, owner dispatch
  "X128speed"). `SPEEDS` is now 1×/2×/4×/8×/16×/32×/64×/128×; F key,
  Speed button and persisted `egg.speed` all cycle/load it (old saved
  values still load, invalid values fall back to 1× via the existing
  `SPEEDS.includes` check). `simulationSteps` unchanged: substeps stay
  capped at MAX_SUBSTEP (0.05s), so 128× is 43 substeps per 60fps
  frame and at most 128 after a hitch (6.4s game time) — MAX_FRAME_DT
  caps per-frame work, so a machine too slow for 128× runs below full
  rate instead of spiralling. README/index help list the full cycle;
  tests pin the cycle, invalid-value fallback, and 128× substep
  counts/totals. Browser check (headless Chromium, seeded wave-40
  board with 40 level-10 stations of all 8 types, speed restored
  from `egg.speed=128`): label reads "Speed 128×", waves 41-43
  cleared in ~5s real time, frame times median/p95 16.7ms
  (vsync-bound, full rate), one 33.4ms frame. `node --test` 48/48.
- 2026-12-20: Invaders harder again (board #218), on top of #169
  faster scaling and #180 +10 invaders/wave, against the much
  stronger stations/upgrades (#181/#189/#191/#194). All in
  `enemyStats` (the generic path: a future regular invader kind
  inherits HP/speed scaling, a future station faces the same HP;
  no armor/resistance added, so DoT/slow interactions are
  untouched). Regular HP scale `1 + 0.34*(wave-1) +
  0.042*max(0,wave-8)^2 + 0.026*max(0,wave-5)^2` (was 0.3 / 0.03 /
  0.018); regular speed +3%/wave capped +85% (was +2.5%, cap +70%);
  boss HP x1.85 per 5 waves (was x1.7), big boss x2.5 per 25 (was
  x2.2); boss speed unchanged. Wave 1, first boss (950, wave 5) and
  first big boss (12000, wave 25) unchanged -- no fresh-player
  wall; wave-5 regulars ~7% tougher. Total wave HP before -> after:
  w1 612->612 (+0%), w5 4042->4257 (+5%, boss 950->950), w10
  9695->11006 (+14%, boss 1615->1758), w20 53836->69176 (+29%,
  boss 4667->6000), w30 171319->226488 (+32%, boss 13200->15000),
  w50 494777->673754 (+36%, big boss 26400->30000). Boss-cap
  invariant preserved (regular boss capped at half the next big
  boss, monotonic, tested to wave 200); the cap now binds from
  wave 20 instead of 30, so boss HP plateaus within each 25-wave
  cycle once capped, as before. Economy deliberately NOT raised:
  kill rewards and `waveBonus` unchanged -- #180 already pays
  scrap for 10 extra kills a wave, so harder invaders mean a
  tighter economy. Wave counts/mix/spawn interval unchanged; save
  format untouched. This entry supersedes the stale difficulty
  numbers in the reference sections above (boss x1.55/big x1.9,
  cap from wave 35). Verified: `node --test` 49/49, difficulty
  test rewritten to pin the new HP/speed/boss/total-wave-HP
  numbers and unchanged rewards.
- 2026-12-20: New invader type, the **Bulwark** (board #184, owner
  dispatch "Different invader type"; base adcdd9c, after #180 +10
  invaders, #218 harder scaling and #188 Missile Launcher merged).
  Mechanic: flat **armor** against discrete direct hits, chosen
  because it changes station choices rather than just adding HP --
  chip damage (Blaster/Frost/Flamethrower direct ticks) is blunted
  to a minimum of 1, heavy hits (Cannon, Missile) punch through,
  and burn/poison/gas ticks, the continuous laser beam and the
  Static Discharge arc bypass armor entirely. Armor applies after
  `modifiedDamage`, so crits/multipliers help punch through; slow
  applies in full (no `slowResist`) and `applyEffect`'s
  stronger-wins rule is untouched. Implementation: `bulwark` in
  `ENEMIES` (base hp 100, speed 38, reward 15, leak 2, radius 20,
  steel-blue with a riveted shell plate drawn over its front half),
  pure `armoredDamage(amount, enemy, direct)` exported and applied
  in the one `damage()` path (direct = projectile/splash/cone hits,
  missile splash included; DoT/beam/gas/discharge are non-direct
  there), armor scaled in `enemyStats` as `round(4 * sqrt(hpScale))`
  -- 7 at wave 6, 9 at wave 10, 18 at wave 20, 48 at wave 50 -- so
  un-upgraded chip stations stay blunted while leveled heavy hits
  (damage x1.6/level) outgrow it. Wave mix: from wave 6, every 16th
  regular at offset 5 (never collides with brute slots; replaces
  that slot's runner) -- 2 bulwarks on waves 6/10, 4 on wave 20, 5
  on wave 50 (~6% of regulars); wave counts, spawn interval and
  boss count/HP unchanged. Balance: bulwark HP 273 at wave 6 (grunt
  93, brute 654); total wave HP +6-8% where they appear (w10
  11006->11718, w20 69176->74830, w30 226488->243471, w50
  673754->725448, pins updated in the #218 test), partly offset by
  reward 15+ vs the replaced runner's 6+. Wave-6 start message and
  index.html help name the counterplay. Save format untouched
  (enemies are not saved; old saves load). Verified: `node --test`
  on the rebased head (count in PR), new test pins
  introduction/mix/stats/armor math/crit-through-armor/slow.
  Headless-Chrome screenshot was blocked by local policy, so the
  shell sprite is code-reviewed but not visually verified.
- 2026-12-20: Scrap Farm wave bonus (board #190, owner dispatch
  "Scrap farm adds 20% of scrap earned in wave"; base d992fb7, after
  #180 +10 invaders, #218 harder scaling, #188 Missile Launcher and
  #184 Bulwark merged). Rule: each placed farm pays, on wave clear
  and on top of its flat income, 20% of the scrap earned from kills
  that wave; stacking additive per farm (2 farms = 40%), rounded
  down per farm so floaters sum to the total. "Earned" is kill
  rewards actually paid (post-Bounty Board), tracked as
  `S.waveKillScrap` (reset in `startWave`, added in `damage()`,
  cleared after payout); wave-clear bonus, Scrap Bank interest,
  sell refunds and farm payout itself never count (no recursion),
  and interest is still computed before farm payout lands. The 20%
  is level-flat: farm levels and Golden Harvest scale only the flat
  income stat (economy rule at `UPGRADES`, pre-seeded by #191/#194;
  Golden Harvest blurb now says "flat payout doubles"). Pure helper
  `farmWaveBonus(stations, waveKillScrap)` + `FARM_WAVE_BONUS_RATE`
  exported; wave-clear status shows the farm total with the wave
  bonus split out, per-farm floaters show flat+share. Card blurb,
  pop-out, next-level summary, README and index.html help name the
  20%. Save format untouched (`waveKillScrap` is runtime-only;
  checkpoints are between waves / at wave start, old saves load).
  Worked example: 500 kill scrap, one level-1 farm -> 20 flat +
  100 bonus = 120. Verified: `node --test` (count in PR), new test
  pins 0/1/2 farms, per-farm rounding, level-flatness, no-recursion
  base, and the Golden Harvest / Bounty Board interaction.
- 2026-12-20: Global upgrades get levels (board #221, owner dispatch
  "Make upgrade more expensive, better, and have levels"; base
  ee355f1, after #190 scrap-farm 20% merged). Every one of the twenty
  globals is now leveled: level 1 is exactly the old one-time effect
  at 1.25x the old price (`UPGRADES[id].cost` is now that old price,
  the base; `globalUpgradeCost(id, level)` prices the next level,
  x1.6 per level rounded to 10, null at MAX), each further level
  stacks a stronger effect, and maxing is a late-game sink (max-5
  total ~19.8x the old price, e.g. Heavy Caliber 190/300/480/770/1230
  = 2970 for +200% damage vs old 150 for +40%; max-3 ~6.5x, e.g.
  Lucky Shells 300/480/770 = 1550 for 45% crit x5 vs old 240 for 25%
  x3). Caps: the first ten (smooth stat multipliers) cap at level 5,
  the second ten (mechanics with hard ceilings -- crit chance, sell
  fraction capped at 98%, discount capped at 40% off, interest
  capped at 15%/225) cap at level 3. Effects scale through the same
  generic helpers/fields as before (`stationStats` stat fields,
  `killReward`, `modifiedDamage`, `waveClearRepair`, `maxLives`
  +5/level, `interestPayout`, `assemblyFactor`, `sellValue`), so
  laser/fart/missile inherit leveled effects with no special-casing;
  the economy rule is unchanged (Bounty/Golden Harvest/interest/farm
  20% still never multiply each other; discount+salvage at MAX still
  cannot mint because sell derives from discounted invested).
  Sidebar cards show `Lv n/max`, current and next effect
  (`upgradeEffectText(id, level)`, pinned against the formulas in
  tests), next price, and a MAX state. Save format: owned levels are
  repeats in the existing additive `upgrades` list (still v1), so a
  pre-level save's unique ids load as level 1 each (no lost
  purchases, no free maxing), repeats over an upgrade's maxLevel are
  rejected never clamped, the lives cap follows the Reinforced Shell
  level (20/25/30/35), and an old client rejects a leveled save
  (duplicate ids) instead of misreading it. Tier B (save parsing).
  Verified: `node --test` (count in PR; new tests pin caps, escalating
  costs, level-1 = old effect, MAX stronger incl. laser/missile/fart,
  no-mint at MAX, old-save migration, over-cap/tampered rejection),
  headless Chrome buys a card to MAX and renders Lv/MAX states.

- 2026-12-22: Invariant simulation CI (board #253, owner dispatch).
  New `test/simulation.test.js`: deterministic seeded (mulberry32)
  headless waves — undefended, seeded mixed defenses (every station
  type, seeded tiles/levels, maxed global upgrades) on all three
  landscapes at waves 1/2/3/5/6/10/25 (runners/brutes/boss/bulwarks/
  big boss), a 12-wave campaign, a determinism re-run, and a seeded
  build/upgrade/sell economy loop — stepped at `MAX_SUBSTEP` through
  the exported pure helpers in `update()`'s order (the browser loop
  is DOM-guarded, so the harness mirrors it; mirror new mechanics
  there). Invariants only, explicitly no balance/win-rate thresholds
  or snapshots: no crash, all state/economy fields finite, scrap/
  score/wave-kill-scrap never negative, every wave terminates within
  30,000 steps with kills+leaks = spawned (or game over), enemy
  distance on-path, hp <= maxHp, slow factor in (0, 1], gas-cloud
  per-gun cap, exact scrap accounting on wave clear, and
  serializeSave/parseSave round-trip of between-waves states.
  `.github/workflows/ci.yml` gained an explicit invariant-simulation
  step (it also runs under the plain `node --test` step). No game
  code or save format changed. Verified: CI on the PR (test counts
  in PR/RESULT); local syntax check of the new test file only in
  this run, CI is the check of record.

## Migrated from README (2026-12-23, board #352)

README.md was rewritten for outside readers (what the game is, how to
play, controls, features, play link, tech). The internal/operational
sections below were moved here verbatim so nothing was lost: the file
list, the agent workflow pointer, and the dated update notes whose
numbers the new README now states directly (level-10 stations, stronger
leveled global upgrades, Fart Gun, Bulwark, farm kill-scrap bonus,
harder invader scaling). Recent work: docs-only change, no code or save
format touched; play/homepage links live-checked (HTTP 200) and station/
upgrade numbers re-verified against `game.js` (`STATIONS`, `UPGRADES`,
`MAX_LEVEL`) before rewriting.

## Files

- `index.html` — page and sidebar UI
- `style.css` — layout and theme
- `game.js` — all game logic and canvas rendering; the pure helpers
  (path, placement, waves, station/enemy stats) are exported for tests
- `test/game.test.js` — run with `node --test`

## For agents

Read `AGENTS.md` first, then `NOTES.md` (`CLAUDE.md` is the Claude Code
entry point). Standing rule for every agent: **always update the context
files (`AGENTS.md`/`NOTES.md`, plus this README when player-facing
behavior changes) after every change**, in the same commit/PR — reference
sections, not just a recent-work entry.

Run `node --test` and `node scripts/policy-check.js` (integrator-policy
checks: diff scope, stale-snapshot vs `main`, `NOTES.md` updated) before
opening a PR; the CI workflow that automates this is pending an owner
push (agent tokens lack the `workflows` permission — see NOTES.md).

> Update (2026-12-20, board #181): built stations now upgrade up to
> **level 10** (the "up to level 3" line above is superseded). The
> pop-out menu shows your current level out of 10, previews the next
> level's stats and cost, and shows MAX at level 10. Levels 1-3 play
> exactly as before, and old auto-saves keep their stations' levels.

> Update (2026-12-20, board #191): upgrades got stronger (the
> upgrade numbers above are superseded). Global upgrades: Heavy
> Caliber +40% damage (including burn/poison, 150), Rapid Cycling
> 35% faster fire (180), Long Barrels +25% range (140), Deep Freeze
> slows bite far harder and last twice as long (120), Cluster
> Shells splash +75% (140), Napalm Mix burning deals double damage
> 75% longer (150), Corrosive Pools poison deals double damage with
> puddles 50% wider and longer (150), Golden Harvest farms pay
> double (170), Bounty Board kill rewards +40% (160), Shell Mending
> repairs 2 HP after each cleared wave (180). Tower level-ups also
> hit harder: damage ×1.6 and fire rate +15% per level, and Frost's
> slow itself strengthens every level. Old saves keep working, and
> upgrades you already bought apply at the new strength.

> Update (2026-12-20, board #189): a seventh station, the **Fart Gun**
> (95 scrap, key 7) — blasts lingering green gas clouds that slow
> invaders to 40% speed and choke them for 6 damage/s while they
> stand inside (the damage stops when they leave, unlike Poison).
> Wider and slower-acting than Frost/Poison, weaker damage: park it
> on a bend where invaders bunch up. Upgradeable to level 10 like
> every station; old saves keep working.

> Update (2026-12-20, board #194): ten **new** global upgrades join
> the first ten (twenty total, scroll the Upgrades list): Lucky
> Shells (direct hits 25% crit for triple damage, 240), Finishing
> Blow (invaders below 30% HP take triple damage, 260), Giant
> Slayer (bosses take +75% damage, 220), Exposed Weakness (slowed,
> burning or poisoned invaders take +30% damage, 230), Static
> Discharge (dying invaders arc 15% of their max HP to a neighbour,
> 230), Accelerated Rounds (projectiles twice as fast, 180),
> Efficient Assembly (building/upgrading stations 20% cheaper,
> 220), Salvage Crews (sell stations for 90%, 150), Scrap Bank (5%
> interest on banked scrap each cleared wave, up to 75, 240), and
> Reinforced Shell (Egg +5 max HP and repairs 5 now, 260). Old
> saves keep working and upgrades you already bought are preserved.

> Update (2026-12-20, board #218): invaders are harder. Their HP
> and speed scale up faster as waves climb (bosses too), so mid-
> and late-game waves carry roughly 30% more total HP than before,
> while wave 1 and the first boss are unchanged. Kill rewards did
> not rise to match -- expect a tighter scrap economy.

> Update (2026-12-20, board #184): a new invader, the **Bulwark**
> (wave 6+, about 1 in 16 regulars) — steel-blue with a riveted
> shell. Its armor shaves every direct hit (minimum 1 damage), so
> cheap fast shots barely scratch it; heavy hits punch through, and
> burning, poison, gas and the laser beam ignore armor entirely.
> It costs 2 Egg HP if it gets through. Frost still slows it in
> full.

> Update (2026-12-20, board #190): each **Scrap Farm** now also adds
> 20% of the scrap earned from kills during the wave, paid when the
> wave clears, on top of its flat payout (so two farms add 40%).
> Only kill scrap counts -- not the wave-clear bonus, interest, sell
> refunds or the farm payout itself. Farm levels and Golden Harvest
> still scale only the flat payout; the 20% is the same at every
> level. Example: a wave earning 500 kill scrap with one level-1
> farm pays 20 flat + 100 bonus = 120 from that farm.

> Update (2026-12-20, board #221): global upgrades now have **levels**
> and cost more. Level 1 is the old one-time effect at a higher price;
> buy the same upgrade again (each level costs more than the last) for
> a stronger effect, up to level 5 for the first ten upgrades and
> level 3 for the second ten. Maxed upgrades are far stronger than the
> old one-time versions — e.g. Heavy Caliber maxes at +200% damage,
> Bounty Board at +140% kill scrap, Shell Mending at 10 HP repaired
> per wave — and maxing one is a late-game scrap sink. Each card shows
> your level, the next level's effect and price, or MAX. Upgrades you
> already bought in an old save carry over at level 1.
