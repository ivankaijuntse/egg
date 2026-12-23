# Egg — Station Defense

A tower-defense game in your browser. Invaders march along a winding path
toward the Egg; you spend scrap on defensive stations placed on the tiles
around the path to stop them. Waves scale forever — you lose when the
Egg's 20 HP run out, and your score is how long you held.

**▶ Play: https://ivankaijuntse.github.io/egg/**

No install, no account. Your run auto-saves in the browser, so you can
close the tab and resume later. Egg is one of the projects listed at
https://ivankaijuntse.github.io/.

## How to play

1. Pick a station card (or press `1`–`9`), then click any tile off the path
   to build it. Hovering a tile previews the station's range.
2. Start the wave with `Space` (or the button). Kills earn scrap; clearing
   a wave pays a bonus. Spend scrap on more stations, station upgrades,
   and global upgrades between — or during — waves.
3. Click a built station to open its pop-out menu: upgrade it up to
   **level 10** (each level hits harder; the menu previews the next
   level's stats and cost) or sell it for 70% of what you put in.
   Close the menu with its × button, `Esc`, or by clicking elsewhere.
4. Survive. A **boss** closes every 5th wave and a **big boss** every
   25th; they resist slowing, pay out big scrap, and cost 5 / 10 Egg HP
   if they get through.

### Stations

| Key | Station | Cost | What it does |
| --- | --- | ---: | --- |
| `1` | Blaster | 50 | Cheap, fast shots. |
| `2` | Frost | 70 | Slows invaders by 48%. |
| `3` | Cannon | 110 | Slow shells with splash damage. |
| `4` | Flamethrower | 95 | Short cone of fire that hits everything in the spray and sets invaders burning. |
| `5` | Poison | 80 | Drops poison puddles on the path; invaders are poisoned and keep taking damage after they leave. |
| `6` | Scrap Farm | 100 | Doesn't attack. Pays +20 scrap after each cleared wave, plus 20% of the scrap your kills earned that wave (per farm; only placed farms pay). |
| `7` | Fart Gun | 95 | Blasts lingering gas clouds that slow invaders to 40% speed and choke them while they stand inside. Park it on a bend. |
| `8` | Laser Gun | 120 | Continuous beam that ramps from 18 to 54 damage/s over 3 seconds on one target; retargeting restarts the ramp, so it excels against brutes and bosses, not swarms. |
| `9` | Missile Launcher | 150 | Longest range and heaviest hit (80 damage, wide splash), but the slowest fire rate and slow homing missiles with real travel time. |

### Landscapes

Three maps — **Meadow** (the original winding path), **Canyon** (long
switchbacks, Egg mid-right), and **Highlands** (short teeth path, Egg
top-right). Switch between waves from the Landscape list: your wave,
scrap, Egg HP, and global upgrades carry over, and every station you own
becomes a **carried station** you re-place for free at its level on the
new map. Unplaced carried stations are never lost — switch again or
reload and they are still there. Re-place farms before starting the next
wave, since only placed farms pay scrap.

### Global upgrades

The **Upgrades** list sells twenty leveled global upgrades that apply to
your whole defense for the rest of the run. The first ten cap at level 5,
the second ten at level 3; each level costs more than the last, and each
card shows your level, the next level's effect and price, or MAX.

- **Stat boosts:** Heavy Caliber (+40% damage at level 1), Rapid Cycling
  (35% faster fire), Long Barrels (+25% range), Deep Freeze (Frost slows
  far harder and twice as long), Cluster Shells (splash +75%), Napalm Mix
  (burning deals double damage, 75% longer), Corrosive Pools (poison
  deals double damage, puddles 50% wider and longer), Golden Harvest
  (Scrap Farm flat payout doubles), Bounty Board (kill rewards +40%),
  Shell Mending (Egg repairs 2 HP after each cleared wave).
- **Mechanics:** Lucky Shells (direct hits 25% crit for triple damage),
  Finishing Blow (invaders below 30% HP take triple damage), Giant Slayer
  (bosses take +75% damage), Exposed Weakness (slowed, burning, or
  poisoned invaders take +30% damage), Static Discharge (dying invaders
  arc 15% of their max HP to a neighbour), Accelerated Rounds
  (projectiles twice as fast), Efficient Assembly (building/upgrading
  20% cheaper), Salvage Crews (sell stations for 90%), Scrap Bank (5%
  interest on banked scrap each cleared wave, up to 75), Reinforced Shell
  (Egg +5 max HP and repairs 5 now).

### Invaders

Grunts are basic; **runners** are fast (wave 2+); **brutes** are tanky and
cost 3 Egg HP if they get through (wave 3+). From wave 6, **Bulwarks**
appear — armored invaders whose plating shaves every direct hit, so cheap
fast shots barely scratch them. Heavy hits punch through, and burning,
poison, gas, and the laser beam ignore armor entirely. A Bulwark costs
2 Egg HP if it leaks. Invader HP and speed scale up as waves climb, so
mid- and late-game waves get steadily meaner while kill rewards don't
rise to match — expect a tighter scrap economy the longer you last.

### Controls

- `1`–`9` — select a station to build; click a tile to place it.
- `Space` — start the next wave. `P` — pause.
- `F` — cycle game speed (1×/2×/4×/8×/16×/32×/64×/128×).
- `A` — toggle auto wave: the next wave starts itself 2 seconds after
  you clear one. Speed and auto-wave choices are remembered.
- Click a station for its upgrade/sell menu; `Esc` closes it.

Your game **auto-saves in the browser** between waves and at each wave
start, including your landscape and any carried stations. Restart clears
the save and starts fresh.

## Running it yourself

Plain HTML, CSS, and JavaScript — no build step, no dependencies. Open
`index.html` in a browser, or serve the folder with any static host
(e.g. `python3 -m http.server`). The live site is GitHub Pages serving
the `main` branch root.

Contributors and agents: start with `AGENTS.md`, then `NOTES.md` for the
code map, balance numbers, and workflow rules.
