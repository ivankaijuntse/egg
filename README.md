# Egg — Station Defense

A web-based tower-defense game. Invaders follow a winding path across a 2D
map toward the Egg; you place stations on the tiles around the path to stop
them.

**Play:** https://ivankaijuntse.github.io/egg/ — GitHub Pages serving the
`main` branch root. Or open `index.html` in a
browser / serve the folder with any static host (e.g.
`python3 -m http.server`). No build step, no dependencies.

Listed as a project on the homepage: https://ivankaijuntse.github.io/

## How to play

- Pick a station card (or press `1`–`9`), then click any tile off the path
  to build it. Hovering previews its range.
- Three **landscapes** — Meadow (the original winding path), Canyon
  (long switchbacks, Egg mid-right), and Highlands (short teeth path,
  Egg top-right). Switch between waves from the Landscape list: your
  wave, scrap, Egg HP, and global upgrades carry over, and every
  station you own becomes a **carried station** you re-place for free
  at its level on the new map. Unplaced carried stations are never
  lost — switch again or reload and they are still there. Only placed
  farms pay scrap, so re-place farms before starting the next wave.
- **Blaster** (50 scrap) — cheap, fast shots.
  **Frost** (70) — slows invaders by 48%.
  **Cannon** (110) — slow shells with splash damage.
  **Flamethrower** (95) — short cone of fire that hits everything in the
  spray and sets invaders burning.
  **Poison** (80) — drops poison puddles on the path; invaders standing
  in them are poisoned and keep taking damage after they leave.
  **Scrap Farm** (100) — doesn't attack; pays +20 scrap after each
  cleared wave (more when upgraded).
  **Laser Gun** (120, key 8) — continuous beam that locks onto one invader
  and ramps from 18 to 54 damage/s over 3 seconds on the same target
  (retargeting restarts the ramp, so it's an anti-brute/boss station,
  weak against swarms; Frost holds its target in range longer).
  **Missile Launcher** (150, key 9) — the longest range of any station
  (260) and the heaviest hit (80 damage, 80px splash, half damage at
  the splash edge), but the slowest fire rate (0.3/s) and slow homing
  missiles with real travel time; if its target dies mid-flight the
  missile still splashes at the target's last known position.
- Click a built station and its upgrade menu pops out beside it on the
  map: upgrade it (up to level 3) or sell it for 70% of what you put
  in. Close the pop-out with its × button, `Esc`, or by clicking
  elsewhere; clicking another station moves it there.
- The **Upgrades** list sells ten one-time global upgrades, owned for
  the rest of the run: Heavy Caliber (+25% direct damage, 150),
  Rapid Cycling (20% faster fire, 180), Long Barrels (+15% range, 140),
  Deep Freeze (Frost slows far harder and 50% longer, 120),
  Cluster Shells (Cannon splash +40%, 160), Napalm Mix (burn +60%
  damage and 50% longer, 150), Corrosive Pools (poison +60%, puddles
  30% wider, 150), Golden Harvest (farms pay +50%, 170), Bounty Board
  (kill rewards +25%, 160), and Shell Mending (Egg repairs 1 HP after
  each cleared wave, 200).
- Kills earn scrap; clearing a wave pays a bonus. `Space` starts the next
  wave, `P` pauses, `F` cycles game speed (1×/2×/4×/8×/16×/32×/64×/128×), and `A` toggles
  auto wave — the next wave starts itself 2 seconds after you clear one.
  Speed and auto-wave choices are remembered between visits.
- Your game **auto-saves in the browser** between waves (and at each wave
  start), including your current landscape and any carried stations:
  close the tab and come back whenever to resume your run. Restart
  clears the save and starts fresh.
- Grunts are basic, runners are fast (wave 2+), brutes are tanky and cost
  3 Egg HP if they get through (wave 3+).
- A **boss** closes every 5th wave and a **big boss** every 25th. They
  resist frost, pay out big scrap, and cost 5 / 10 Egg HP if they reach
  the Egg. Waves scale forever — the game ends when the Egg's 20 HP run
  out.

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
