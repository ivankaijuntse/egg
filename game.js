"use strict";

/* Egg — Station Defense.
   Dependency-free tower defense: place stations on a 2D map to stop
   invaders walking the path toward the Egg. Pure helpers are exported
   for the Node test suite; DOM code only runs in a browser. */

const COLS = 16, ROWS = 10, TILE = 60;
const WIDTH = COLS * TILE, HEIGHT = ROWS * TILE;
const MAX_LEVEL = 10;

/* Landscapes (board #183): three maps with genuinely different path
   shapes. Waypoints are tile coordinates (centers); invaders enter
   off-screen left and finish at the landscape's Egg tile on the right.
   Meadow is the original map and the default, so pre-#183 saves (which
   name no landscape) load on it with their stations intact. Canyon is
   a vertical switchback serpentine ending mid-right; Highlands is a
   shorter up-and-down teeth path ending top-right. Switching is only
   allowed between waves (see switchLandscape): placed stations become
   carried stations that re-place for free, type and level kept. */
const LANDSCAPES = {
  meadow: { name: "Meadow", icon: "🌿", blurb: "The original winding path",
    waypoints: [[-1, 2], [3, 2], [3, 7], [7, 7], [7, 3], [11, 3], [11, 8], [15, 8]],
    egg: [15, 8], ground: ["#33523a", "#2e4a34"], path: ["#7d5f3d", "#99744b"] },
  canyon: { name: "Canyon", icon: "🏜️", blurb: "Long switchbacks, Egg mid-right",
    waypoints: [[-1, 7], [2, 7], [2, 2], [6, 2], [6, 7], [10, 7], [10, 2], [13, 2], [13, 5], [15, 5]],
    egg: [15, 5], ground: ["#5a4030", "#513829"], path: ["#8a6a4a", "#a37f57"] },
  highlands: { name: "Highlands", icon: "⛰️", blurb: "Short teeth path, Egg top-right",
    waypoints: [[-1, 9], [4, 9], [4, 6], [7, 6], [7, 2], [10, 2], [10, 6], [13, 6], [13, 2], [15, 2]],
    egg: [15, 2], ground: ["#36424e", "#2f3a44"], path: ["#6b6257", "#7d7365"] },
};
const DEFAULT_LANDSCAPE = "meadow";

/* Tiles the path passes through (including the Egg tile): stations
   can never go on them. Axis-aligned segments only. */
function pathTiles(waypoints) {
  const tiles = new Set();
  for (let i = 0; i < waypoints.length - 1; i++) {
    let [x, y] = waypoints[i];
    const [x2, y2] = waypoints[i + 1];
    const dx = Math.sign(x2 - x), dy = Math.sign(y2 - y);
    while (x !== x2 || y !== y2) {
      if (x >= 0 && x < COLS && y >= 0 && y < ROWS) tiles.add(tileKey(x, y));
      x += dx; y += dy;
    }
    if (x2 >= 0 && x2 < COLS && y2 >= 0 && y2 < ROWS) tiles.add(tileKey(x2, y2));
  }
  return tiles;
}

/* Derived per-landscape geometry, built once: pixel waypoints for
   drawing, path tiles for placement, segments/length for movement.
   Frozen: callers only read (the tile Set is read-only by convention). */
function buildLandscape(id) {
  const def = LANDSCAPES[id];
  const waypoints = Object.freeze(def.waypoints.map(([c, r]) => Object.freeze([c, r])));
  const pathPts = Object.freeze(waypoints.map(([c, r]) =>
    Object.freeze([(c + 0.5) * TILE, (r + 0.5) * TILE])));
  const segments = [];
  let length = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [ax, ay] = waypoints[i], [bx, by] = waypoints[i + 1];
    const a = { x: (ax + 0.5) * TILE, y: (ay + 0.5) * TILE };
    const b = { x: (bx + 0.5) * TILE, y: (by + 0.5) * TILE };
    const segLength = Math.hypot(b.x - a.x, b.y - a.y);
    segments.push(Object.freeze({ a, b, length: segLength, start: length,
      angle: Math.atan2(b.y - a.y, b.x - a.x) }));
    length += segLength;
  }
  return Object.freeze({ id, name: def.name, icon: def.icon, blurb: def.blurb,
    waypoints, egg: Object.freeze([...def.egg]),
    ground: Object.freeze([...def.ground]), path: Object.freeze([...def.path]),
    pathPts, pathTiles: pathTiles(waypoints),
    segments: Object.freeze(segments), length });
}
const LANDSCAPE_DATA = {};
for (const id of Object.keys(LANDSCAPES)) LANDSCAPE_DATA[id] = buildLandscape(id);
/* hasOwn, not truthiness: "constructor" etc. are not landscapes. */
function getLandscape(id) {
  return typeof id === "string" && Object.hasOwn(LANDSCAPES, id)
    ? LANDSCAPE_DATA[id] : null;
}

/* Default-landscape aliases, kept for existing callers/tests. */
const WAYPOINTS = LANDSCAPE_DATA[DEFAULT_LANDSCAPE].waypoints;
const PATH_PTS = LANDSCAPE_DATA[DEFAULT_LANDSCAPE].pathPts;
const EGG_TILE = LANDSCAPE_DATA[DEFAULT_LANDSCAPE].egg;

const STATIONS = {
  blaster: { name: "Blaster", icon: "🔫", cost: 50, range: 138, damage: 9, rate: 2.8,
             projectileSpeed: 460, color: "#ffc857", blurb: "Cheap, fast shots" },
  frost:   { name: "Frost", icon: "❄️", cost: 70, range: 122, damage: 3, rate: 1.7,
             projectileSpeed: 400, color: "#6fd3e7", slowFactor: 0.52, slowSeconds: 1.5,
             blurb: "Slows invaders by 48%" },
  cannon:  { name: "Cannon", icon: "💣", cost: 110, range: 172, damage: 36, rate: 0.55,
             projectileSpeed: 340, color: "#ff7a66", splash: 64,
             blurb: "Slow shells, splash damage" },
  flame:   { name: "Flamethrower", icon: "🔥", cost: 95, range: 110, damage: 3, rate: 5,
             projectileSpeed: 0, color: "#ff8c42", cone: 1.2,
             burnDps: 6, burnSeconds: 2,
             blurb: "Cone of fire, sets invaders burning" },
  poison:  { name: "Poison", icon: "☠️", cost: 80, range: 145, damage: 0, rate: 0.7,
             projectileSpeed: 300, color: "#7ee081", poolRadius: 50, poolSeconds: 4,
             poisonDps: 9, poisonSeconds: 3,
             blurb: "Drops poison puddles on the path" },
  farm:    { name: "Scrap Farm", icon: "🌾", cost: 100, range: 0, damage: 0, rate: 0,
             projectileSpeed: 0, color: "#d9b45b", income: 20,
             blurb: "+20% of wave kill scrap after each cleared wave" },
  /* Fart Gun (board #189), appended after the farm so the existing
     stations keep hotkeys 1-6; the fart gun is 7. It lobs a puff that
     bursts into a lingering gas cloud: wider than a poison puddle
     (78px vs 50px) with a stronger slow than Frost (to 40% speed vs
     52%), paid for with low gas damage (6/s vs poison's 9/s) that
     only ticks while an invader stands in the cloud -- no lingering
     DoT after it leaves, unlike poison, and no cone, unlike flame. */
  fart:    { name: "Fart Gun", icon: "💨", cost: 95, range: 135, damage: 0, rate: 0.45,
             projectileSpeed: 260, color: "#a8d94e", cloudRadius: 78, cloudSeconds: 3.5,
             gasDps: 6, slowFactor: 0.40, slowSeconds: 0.6,
             blurb: "Blasts stinky gas clouds that slow + choke invaders" },
  /* Laser Gun (board #187): continuous beam, no projectile. It locks
     onto one invader and its damage ramps from beamDps to
     beamDps x rampMax over rampSeconds of unbroken lock, resetting
     whenever it retargets -- an anti-tank/boss station that is weak
     against swarms, where every kill restarts the ramp. Appended last
     so the existing stations keep hotkeys 1-7 (fart gun merged first
     and took 7); the laser is 8. */
  laser:   { name: "Laser Gun", icon: "🔦", cost: 120, range: 155, damage: 0, rate: 0,
             projectileSpeed: 0, color: "#ff4d6d", beamDps: 18,
             rampMax: 3, rampSeconds: 3,
             blurb: "Continuous beam that ramps up on one target" },
  /* Missile Launcher (board #188), appended after the laser so the
     existing stations keep hotkeys 1-8; the missile is 9. The far-
     range heavy hitter: range 260 is the longest of any station
     (Cannon, next longest, is 172) and each homing missile hits for
     80 with an 80px splash (Cannon: 36 / 64px), paid for with the
     slowest fire rate in the game (0.3/s vs Cannon 0.55/s), a slow
     220px/s missile (up to ~1.2s travel at max range, so fast or
     dying targets can waste much of a shot), heavy overkill against
     grunts/runners, and the highest build cost (150). Sustained
     damage per scrap is deliberately below Cannon's (24 DPS/150 =
     0.16 vs 19.8/110 = 0.18) and splash damage falls off to half at
     the edge (missileSplashDamage), so it buys coverage and burst,
     not efficiency. Homing rule: the missile tracks its target while
     it lives; if the target dies mid-flight it continues to the
     target's last known position and splashes there (same rule as
     Cannon shells), so a shot is only wasted if nothing is left
     near that spot -- it never retargets to a fresh invader. */
  missile: { name: "Missile Launcher", icon: "🚀", cost: 150, range: 260, damage: 80,
             rate: 0.3, projectileSpeed: 220, color: "#9b7ede", splash: 80,
             missile: true,
             blurb: "Far-range homing missiles, heavy splash" },
};

const ENEMIES = {
  grunt:  { hp: 34, speed: 52, reward: 7, leak: 1, radius: 16, color: "#9bc53d" },
  runner: { hp: 20, speed: 96, reward: 6, leak: 1, radius: 13, color: "#e7c46f" },
  brute:  { hp: 240, speed: 32, reward: 20, leak: 3, radius: 22, color: "#c65d8f" },
  /* Bulwark (board #184): armor-plated. Its flat armor (scaled in
     enemyStats) shaves every discrete direct hit -- projectile, splash
     and cone ticks -- so chip damage (Blaster/Frost/Flamethrower
     direct) barely scratches it, while heavy hits (Cannon, Missile)
     punch through and damage over time, the laser beam, gas and the
     Static Discharge arc bypass armor entirely (see armoredDamage).
     That is the decision it forces: heavy/DoT/beam coverage, not
     more cheap fast shots. Slow still applies in full. */
  bulwark:{ hp: 100, speed: 38, reward: 15, leak: 2, radius: 20, color: "#5b8dd9",
            armor: 4, name: "Bulwark" },
  boss:   { hp: 950, speed: 27, reward: 140, leak: 5, radius: 27, color: "#b03a5b",
            slowResist: 0.55, boss: true, label: "BOSS" },
  bigboss:{ hp: 12000, speed: 21, reward: 550, leak: 10, radius: 36, color: "#7a1f3d",
            slowResist: 0.75, boss: true, label: "BIG BOSS" },
};

/* Twenty leveled global upgrades (board #221), bought with scrap from
   the sidebar. Level 1 is exactly the old one-time effect, priced 25%
   above the old one-time price (`cost` below is that old price, kept
   as the base); each further level costs x1.6 the previous and stacks
   a stronger effect, so maxing one is a late-game scrap sink (max-5
   total ~19.8x the old price, max-3 ~6.5x) and a maxed upgrade is
   clearly stronger than the old one-time version. The first ten are
   smooth stat multipliers and cap at level 5; the second ten are
   mechanics with hard ceilings (crit chance, sell fraction, discount,
   interest) and cap at level 3 so they cannot break those ceilings.
   Owned levels are saved as repeats in the `upgrades` list, so an old
   save's unique ids load as level 1 each (no lost purchases, no free
   maxing) and an old client rejects a leveled save instead of
   misreading it. Effects
   apply through stationStats / killReward / waveClearRepair and the
   other pure helpers below so they stay testable. Costs sit above a
   single station upgrade because they affect every station of the
   kind; the second ten (board #194) are priced for mid/late game. */
/* Balance pass (board #191): every global was buffed, none nerfed, so
   each is a real choice at its price against rising difficulty. The
   station-specific ones (Deep Freeze, Cluster Shells, Napalm Mix,
   Corrosive Pools, Golden Harvest) were trap picks next to the
   all-station ones at similar prices, so they gained the most; Shell
   Mending was the weakest at 200 for 1 HP/wave. Effects key off stat
   fields (damage/burnDps/poisonDps, rate, range, slowFactor, splash,
   income), never station ids, so new stations inherit them through
   stationStats with no special-casing. Economy rule: Bounty Board
   multiplies kill rewards actually paid, Golden Harvest multiplies
   only the flat farm income stat -- neither multiplies the other's
   payout, and the %-of-wave-earnings farm bonus (board #190) is
   computed from kill rewards actually paid (post-Bounty) without
   Golden Harvest applied to it, so no bonus is counted twice. */
const UPGRADES = {
  heavyCaliber:  { name: "Heavy Caliber", icon: "🎯", cost: 150, maxLevel: 5,
                   blurb: "All stations deal +40% damage" },
  rapidCycling:  { name: "Rapid Cycling", icon: "⚙️", cost: 180, maxLevel: 5,
                   blurb: "All stations fire 35% faster" },
  longBarrels:   { name: "Long Barrels", icon: "🔭", cost: 140, maxLevel: 5,
                   blurb: "All stations gain +25% range" },
  deepFreeze:    { name: "Deep Freeze", icon: "🧊", cost: 120, maxLevel: 5,
                   blurb: "Slows bite far harder and last twice as long" },
  clusterShells: { name: "Cluster Shells", icon: "💥", cost: 140, maxLevel: 5,
                   blurb: "Splash radius +75%" },
  napalm:        { name: "Napalm Mix", icon: "🛢️", cost: 150, maxLevel: 5,
                   blurb: "Burning deals double damage, 75% longer" },
  corrosivePools:{ name: "Corrosive Pools", icon: "🧪", cost: 150, maxLevel: 5,
                   blurb: "Poison deals double damage, puddles 50% wider and longer" },
  goldenHarvest: { name: "Golden Harvest", icon: "🌻", cost: 170, maxLevel: 5,
                   blurb: "Scrap Farm flat payout doubles each wave" },
  bountyBoard:   { name: "Bounty Board", icon: "📜", cost: 160, maxLevel: 5,
                   blurb: "Kill rewards pay +40% scrap" },
  shellMending:  { name: "Shell Mending", icon: "🩹", cost: 180, maxLevel: 5,
                   blurb: "Egg repairs 2 HP after each cleared wave" },
  /* Second ten (board #194): distinct mechanics, not stat duplicates
     of the first ten. Damage modifiers stack multiplicatively in
     modifiedDamage, so each stays a real late-game choice next to
     Heavy Caliber instead of a trap pick. Economy rule extended:
     Scrap Bank interest is on scrap held when the wave clears,
     before the wave bonus and farm payout land, so neither the
     bonus nor farm income (incl. the %-of-earnings farm bonus,
     board #190) earns interest the wave it is paid, and Bounty
     Board / Golden Harvest still never multiply each other or the
     interest. Efficient Assembly + Salvage Crews cannot mint scrap:
     sell value derives from the discounted invested total, so
     selling always returns less than the discounted price paid. */
  luckyShells:   { name: "Lucky Shells", icon: "🍀", cost: 240, maxLevel: 3,
                   blurb: "Direct hits have a 25% chance to crit for triple damage" },
  finishingBlow: { name: "Finishing Blow", icon: "🗡️", cost: 260, maxLevel: 3,
                   blurb: "Invaders below 30% HP take triple damage" },
  giantSlayer:   { name: "Giant Slayer", icon: "🐉", cost: 220, maxLevel: 3,
                   blurb: "Bosses take +75% damage from everything" },
  exposedWeakness:{ name: "Exposed Weakness", icon: "🔍", cost: 230, maxLevel: 3,
                   blurb: "Slowed, burning or poisoned invaders take +30% damage" },
  staticDischarge:{ name: "Static Discharge", icon: "⚡", cost: 230, maxLevel: 3,
                   blurb: "Dying invaders arc 15% of their max HP to a neighbour" },
  acceleratedRounds:{ name: "Accelerated Rounds", icon: "🚀", cost: 180, maxLevel: 3,
                   blurb: "Projectiles fly twice as fast" },
  efficientAssembly:{ name: "Efficient Assembly", icon: "🏭", cost: 220, maxLevel: 3,
                   blurb: "Building and upgrading stations costs 20% less" },
  salvageCrews:  { name: "Salvage Crews", icon: "♻️", cost: 150, maxLevel: 3,
                   blurb: "Stations sell for 90% of what you put in" },
  scrapBank:     { name: "Scrap Bank", icon: "🏦", cost: 240, maxLevel: 3,
                   blurb: "Earn 5% interest (up to 75) on banked scrap each cleared wave" },
  reinforcedShell:{ name: "Reinforced Shell", icon: "🛡️", cost: 260, maxLevel: 3,
                   blurb: "Egg gains +5 max HP and repairs 5 HP now" },
};
function hasUpgrade(upgrades, id) {
  return !!upgrades && upgrades.includes(id);
}
/* Owned level of a global upgrade: repeats in the list are levels,
   so old saves (unique ids) read as level 1. Unknown ids are 0. */
function upgradeLevel(upgrades, id) {
  if (!upgrades || !Object.hasOwn(UPGRADES, id)) return 0;
  return upgrades.filter(u => u === id).length;
}
/* Price of the next level from `level` (0 = not owned yet), or null
   at MAX / for an unknown id. Level 1 is 1.25x the old one-time
   price, each level after that x1.6, rounded to the nearest 10. */
function globalUpgradeCost(id, level) {
  if (!Object.hasOwn(UPGRADES, id)) return null;
  const u = UPGRADES[id];
  if (!Number.isInteger(level) || level < 0 || level >= u.maxLevel) return null;
  return Math.round(u.cost * 1.25 * Math.pow(1.6, level) / 10) * 10;
}
/* Total scrap to take an upgrade from nothing to MAX. */
function globalUpgradeTotalCost(id) {
  if (!Object.hasOwn(UPGRADES, id)) return null;
  let total = 0;
  for (let l = 0; l < UPGRADES[id].maxLevel; l++) total += globalUpgradeCost(id, l);
  return total;
}
/* One-line effect of an upgrade AT `level` (level >= 1), for the
   sidebar card's current/next preview. Percentages mirror the effect
   formulas below; tests pin both against each other. */
function upgradeEffectText(id, level) {
  const pct = x => `${Math.round(x * 100)}%`;
  switch (id) {
    case "heavyCaliber": return `all stations +${pct(0.4 * level)} damage`;
    case "rapidCycling": return `all stations fire ${pct(0.35 * level)} faster`;
    case "longBarrels": return `all stations +${pct(0.25 * level)} range`;
    case "deepFreeze": return `slows bite to x${(0.65 * Math.pow(0.88, level - 1)).toFixed(2)} speed, last x${(2 * Math.pow(1.3, level - 1)).toFixed(1)} as long`;
    case "clusterShells": return `splash radius +${pct(0.75 + 0.35 * (level - 1))}`;
    case "napalm": return `burning x${(2 + 0.75 * (level - 1))} damage, +${pct(0.75 + 0.35 * (level - 1))} longer`;
    case "corrosivePools": return `poison x${(2 + 0.75 * (level - 1))} damage, puddles +${pct(0.5 + 0.25 * (level - 1))} wider and longer`;
    case "goldenHarvest": return `Scrap Farm flat payout x${(2 + 0.75 * (level - 1))} each wave`;
    case "bountyBoard": return `kill rewards pay +${pct(0.4 + 0.25 * (level - 1))} scrap`;
    case "shellMending": return `Egg repairs ${2 * level} HP after each cleared wave`;
    case "luckyShells": return `direct hits ${pct(0.25 + 0.1 * (level - 1))} crit for x${2 + level} damage`;
    case "finishingBlow": return `invaders below ${pct(0.3 + 0.1 * (level - 1))} HP take x${2 + level} damage`;
    case "giantSlayer": return `bosses take +${pct(0.75 * level)} damage from everything`;
    case "exposedWeakness": return `slowed, burning or poisoned invaders take +${pct(0.3 * level)} damage`;
    case "staticDischarge": return `dying invaders arc ${pct(0.15 * level)} of their max HP to a neighbour`;
    case "acceleratedRounds": return `projectiles fly x${1 + level} as fast`;
    case "efficientAssembly": return `building and upgrading stations costs ${pct(0.2 + 0.1 * (level - 1))} less`;
    case "salvageCrews": return `stations sell for ${pct(0.9 + 0.04 * (level - 1))} of what you put in`;
    case "scrapBank": return `earn ${pct(0.05 * level)} interest (up to ${75 * level}) on banked scrap each cleared wave`;
    case "reinforcedShell": return `Egg +${5 * level} max HP, repairs 5 HP per level bought`;
    default: return "";
  }
}
/* Scrap paid for a kill, with the Bounty Board bonus when owned. */
function killReward(reward, upgrades) {
  const l = upgradeLevel(upgrades, "bountyBoard");
  return l ? Math.round(reward * (1.4 + 0.25 * (l - 1))) : reward;
}
/* Egg max HP: 20, +5 per Reinforced Shell level (each level also
   repairs 5 on purchase, in the buy handler). */
function maxLives(upgrades) {
  return 20 + 5 * upgradeLevel(upgrades, "reinforcedShell");
}
/* Egg HP after a cleared wave: Shell Mending repairs 2/level, never past
   the Egg's max HP. */
function waveClearRepair(lives, upgrades) {
  const l = upgradeLevel(upgrades, "shellMending");
  return l ? Math.min(maxLives(upgrades), lives + 2 * l) : lives;
}
/* Damage actually dealt to an enemy, with the board #194 modifiers.
   All of them key off generic enemy state (boss flag, hp fraction,
   active effect timers), never station ids, so any station --
   including incoming laser/missile/fart-gun -- benefits through the
   one damage() path. Crits (Lucky Shells) apply to direct hits only
   (opts.direct), not damage-over-time ticks or the discharge arc;
   opts.roll is injectable so tests are deterministic. Modifiers
   stack multiplicatively. */
function modifiedDamage(amount, enemy, upgrades, opts = {}) {
  if (!(amount > 0)) return amount;
  let mult = 1;
  const exposed = upgradeLevel(upgrades, "exposedWeakness");
  if (exposed && (enemy.slowTimer > 0 || enemy.burnTimer > 0 || enemy.poisonTimer > 0))
    mult *= 1 + 0.3 * exposed;
  const giant = upgradeLevel(upgrades, "giantSlayer");
  if (giant && enemy.boss) mult *= 1 + 0.75 * giant;
  const finishing = upgradeLevel(upgrades, "finishingBlow");
  if (finishing && enemy.maxHp > 0 &&
      enemy.hp <= enemy.maxHp * (0.3 + 0.1 * (finishing - 1))) mult *= 2 + finishing;
  const lucky = upgradeLevel(upgrades, "luckyShells");
  if (lucky && opts.direct &&
      (opts.roll === undefined ? 1 : opts.roll) < 0.25 + 0.1 * (lucky - 1))
    mult *= 2 + lucky;
  return amount * mult;
}
/* Bulwark armor (board #184): a discrete direct hit loses `armor`
   damage, to a minimum of 1 (never more than the hit itself), after
   modifiedDamage -- so crits and the other #194 multipliers help
   punch through. Non-direct damage bypasses armor entirely: burn /
   poison ticks, gas, the continuous laser beam (its per-substep
   ticks are not discrete hits) and the flat discharge arc. Kinds
   without armor are untouched. */
function armoredDamage(amount, enemy, direct) {
  if (!direct || !(amount > 0) || !(enemy && enemy.armor > 0)) return amount;
  return Math.max(Math.min(1, amount), amount - enemy.armor);
}
/* Static Discharge: a dying invader arcs this much damage to the
   nearest other living invader within DISCHARGE_RANGE. The arc is
   flat (no modifiedDamage stacking, no re-discharge on an arc kill),
   so it clears packs without chaining across the map. */
const DISCHARGE_RANGE = 110;
function dischargeDamage(enemy, upgrades) {
  return Math.round((enemy.maxHp || 0) * 0.15 * upgradeLevel(upgrades, "staticDischarge"));
}
function chainTarget(enemies, from, range = DISCHARGE_RANGE) {
  let target = null, best = Infinity;
  for (const e of enemies) {
    if (e === from || e.hp <= 0) continue;
    const d = Math.hypot(e.x - from.x, e.y - from.y);
    if (d <= range && d < best) { target = e; best = d; }
  }
  return target;
}
/* Scrap Bank interest on scrap held when a wave clears, capped so
   hoarding never out-earns building. Computed before the wave bonus
   and farm payout are added (see the economy rule at UPGRADES). */
function interestPayout(scrap, upgrades) {
  const l = upgradeLevel(upgrades, "scrapBank");
  return l && scrap > 0 ? Math.min(75 * l, Math.floor(scrap * 0.05 * l)) : 0;
}
/* Efficient Assembly price factor: 20% off at level 1, +10 points
   per level to 40% off at level 3. Sell value derives from the
   discounted invested total, so this can never mint scrap. */
function assemblyFactor(upgrades) {
  const l = upgradeLevel(upgrades, "efficientAssembly");
  return l ? 1 - (0.2 + 0.1 * (l - 1)) : 1;
}
/* Build price of a station, with the Efficient Assembly discount. */
function buildCost(type, upgrades) {
  return Math.round(STATIONS[type].cost * assemblyFactor(upgrades));
}

function tileKey(col, row) { return col + "," + row; }

const PATH_TILES = LANDSCAPE_DATA[DEFAULT_LANDSCAPE].pathTiles;

/* Placement is per landscape: no stations on that landscape's path
   (Egg tile included), off the board, or on an occupied tile. An
   unknown landscape id allows nothing. */
function canPlaceTile(col, row, occupied, landscapeId = DEFAULT_LANDSCAPE) {
  const land = getLandscape(landscapeId);
  return !!land && col >= 0 && col < COLS && row >= 0 && row < ROWS &&
    !land.pathTiles.has(tileKey(col, row)) && !occupied.has(tileKey(col, row));
}

/* Only 9 types x 10 levels exist, and callers treat stats as read-only
   (projectiles/pools hold references), so memoize one frozen object
   per type+level instead of allocating per station per substep/frame.
   Level scaling (board #181, buffed board #191): damage/burn/poison
   x1.6/step at every step (was x1.5 past level 3), rate
   +15%/step (was +12%), and slowFactor now strengthens x0.96/step
   (it never improved before, so Frost level-ups were damage-only).
   Secondary stats still taper past level 3 (range +5%/step, splash/
   pool radius +10%, effect seconds +14%, cone +8%, pool seconds
   +14%) so a level-10 station does not cover the whole map or slow
   forever. Farm income scaling is unchanged (its steps already had
   the shortest payback; Golden Harvest doubling is its buff, and
   farm %-of-earnings bonus is board #190, below). Upgrade costs are
   unchanged, so derived invested/sell
   values and old saves are untouched; every step buys noticeably
   more than it did before #191, before counting the saved tile. */
const stationStatsCache = new Map();
function stationStats(type, level, upgrades) {
  const owned = upgrades && upgrades.length ? [...upgrades].sort() : [];
  const key = type + ":" + level + ":" + owned.join(",");
  const cached = stationStatsCache.get(key);
  if (cached) return cached;
  const b = STATIONS[type], k = level - 1;
  const early = Math.min(k, 2), late = Math.max(0, k - 2);
  const damageScale = Math.pow(1.6, k);
  const radiusScale = 1 + 0.15 * early + 0.10 * late;
  const secondsScale = 1 + 0.3 * early + 0.14 * late;
  const lvl = id => owned.filter(u => u === id).length;
  const heavy = 1 + 0.4 * lvl("heavyCaliber");
  const rapid = 1 + 0.35 * lvl("rapidCycling");
  const deep = lvl("deepFreeze"), napalmL = lvl("napalm"), corrosive = lvl("corrosivePools");
  const stats = Object.freeze({
    ...b,
    level,
    damage: Math.round(b.damage * damageScale * heavy),
    range: Math.round(b.range * (1 + 0.09 * early + 0.05 * late) * (1 + 0.25 * lvl("longBarrels"))),
    rate: +(b.rate * (1 + 0.15 * k) * rapid).toFixed(2),
    projectileSpeed: b.projectileSpeed
      ? Math.round(b.projectileSpeed * (1 + lvl("acceleratedRounds"))) : 0,
    splash: b.splash ? Math.round(b.splash * radiusScale * (lvl("clusterShells") ? 1.75 + 0.35 * (lvl("clusterShells") - 1) : 1)) : 0,
    slowFactor: b.slowFactor ? +(b.slowFactor * Math.pow(0.96, k) * (deep ? 0.65 * Math.pow(0.88, deep - 1) : 1)).toFixed(3) : b.slowFactor,
    slowSeconds: b.slowSeconds ? +(b.slowSeconds * secondsScale * (deep ? 2 * Math.pow(1.3, deep - 1) : 1)).toFixed(2) : 0,
    cone: b.cone ? +(b.cone * (1 + 0.1 * early + 0.08 * late)).toFixed(2) : 0,
    burnDps: b.burnDps ? Math.round(b.burnDps * damageScale * (napalmL ? 2 + 0.75 * (napalmL - 1) : 1) * heavy) : 0,
    burnSeconds: b.burnSeconds ? +(b.burnSeconds * secondsScale * (napalmL ? 1.75 + 0.35 * (napalmL - 1) : 1)).toFixed(2) : 0,
    poolRadius: b.poolRadius ? Math.round(b.poolRadius * radiusScale * (corrosive ? 1.5 + 0.25 * (corrosive - 1) : 1)) : 0,
    poolSeconds: b.poolSeconds ? +(b.poolSeconds * (1 + 0.25 * early + 0.14 * late) * (corrosive ? 1.5 + 0.25 * (corrosive - 1) : 1)).toFixed(2) : 0,
    poisonDps: b.poisonDps ? Math.round(b.poisonDps * damageScale * (corrosive ? 2 + 0.75 * (corrosive - 1) : 1) * heavy) : 0,
    poisonSeconds: b.poisonSeconds ? +(b.poisonSeconds * secondsScale).toFixed(2) : 0,
    /* Gas (board #189): damage scales like burn/poison and Heavy
       Caliber boosts it; cloud size/life scale like a poison pool but
       Corrosive Pools does not apply (gas is not poison), and Cluster
       Shells does not widen it (a cloud is not splash). The slow rides
       the generic slowFactor/slowSeconds fields above, so Deep Freeze
       strengthens it exactly as it does Frost. */
    cloudRadius: b.cloudRadius ? Math.round(b.cloudRadius * radiusScale) : 0,
    cloudSeconds: b.cloudSeconds ? +(b.cloudSeconds * (1 + 0.25 * early + 0.14 * late)).toFixed(2) : 0,
    gasDps: b.gasDps ? Math.round(b.gasDps * damageScale * heavy) : 0,
    income: b.income ? Math.round(b.income * Math.pow(1.75, early) * Math.pow(1.4, late) * (lvl("goldenHarvest") ? 2 + 0.75 * (lvl("goldenHarvest") - 1) : 1)) : 0,
    /* Laser beam: damage scales per level and with Heavy Caliber like
       the burn/poison DoTs; Rapid Cycling shortens the ramp (the beam
       has no fire rate to raise); range uses the generic scaling and
       Long Barrels above. Ramp height/time are otherwise level-flat. */
    /* Missile flag rides through for the impact/render branches; its
       damage/range/rate/splash/projectileSpeed above are the generic
       fields, so Heavy Caliber, Rapid Cycling, Long Barrels, Cluster
       Shells and Accelerated Rounds all apply with no special case. */
    missile: !!b.missile,
    beamDps: b.beamDps ? Math.round(b.beamDps * damageScale * heavy) : 0,
    rampMax: b.rampMax || 0,
    rampSeconds: b.rampSeconds ? +(b.rampSeconds / rapid).toFixed(3) : 0,
  });
  stationStatsCache.set(key, stats);
  return stats;
}

/* Scrap paid out by farms when a wave is cleared. Farms earn nothing
   between waves, so they can't be idly farmed before starting one. */
function farmIncome(stations, upgrades) {
  return stations.reduce((sum, s) => sum + stationStats(s.type, s.level, upgrades).income, 0);
}

/* Farm wave bonus (board #190): each placed farm also pays 20% of
   the scrap earned from kills during the wave, on top of its flat
   income, when the wave clears. "Earned" is kill rewards actually
   paid that wave (post-Bounty Board, tracked as S.waveKillScrap in
   damage()); the wave-clear bonus, Scrap Bank interest, sell
   refunds and the farm payout itself never count, so there is no
   recursion. Stacking is additive per farm (2 farms = 40% of wave
   kill scrap), rounded down per farm so floaters sum to the total
   and no fractional scrap leaks. The 20% is level-flat -- farm
   levels and Golden Harvest scale only the flat income stat, per
   the economy rule at UPGRADES. Carried (unplaced) farms are not
   in `stations`, so they earn neither part. */
const FARM_WAVE_BONUS_RATE = 0.2;
function farmWaveBonus(stations, waveKillScrap) {
  if (!(waveKillScrap > 0)) return 0;
  const farms = stations.filter(s => STATIONS[s.type] && STATIONS[s.type].income).length;
  return farms * Math.floor(waveKillScrap * FARM_WAVE_BONUS_RATE);
}

/* Is a point inside a flamethrower cone? Angle is the aim direction,
   cone is the full spread in radians. */
function inFlameCone(sx, sy, angle, ex, ey, range, cone) {
  const dx = ex - sx, dy = ey - sy;
  if (Math.hypot(dx, dy) > range) return false;
  let diff = Math.atan2(dy, dx) - angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= cone / 2;
}

function upgradeCost(type, level, upgrades) {
  if (level >= MAX_LEVEL) return null;
  const cost = Math.round(STATIONS[type].cost * 0.9 * level / 5) * 5;
  return Math.round(cost * assemblyFactor(upgrades));
}

/* One-line preview of what the next level buys, for the pop-out menu;
   null at MAX_LEVEL so the menu can show its MAX state instead. */
function nextLevelSummary(type, level, upgrades) {
  if (level >= MAX_LEVEL) return null;
  const st = stationStats(type, level + 1, upgrades);
  if (st.income) return `pays +${st.income} scrap/wave + 20% of wave kill scrap`;
  if (st.poisonDps)
    return `poison ${st.poisonDps}/s for ${st.poisonSeconds}s · puddle ${st.poolRadius}px for ${st.poolSeconds}s · range ${st.range} · ${st.rate}/s`;
  if (st.gasDps)
    return `gas ${st.gasDps}/s · cloud ${st.cloudRadius}px for ${st.cloudSeconds}s · slows to ${Math.round(st.slowFactor * 100)}% speed · range ${st.range} · ${st.rate}/s`;
  if (st.beamDps)
    return `beam ${st.beamDps}→${st.beamDps * st.rampMax} dmg/s over ${st.rampSeconds}s lock · range ${st.range}`;
  if (st.missile)
    return `missile ${st.damage} dmg · splash ${st.splash} (half at edge) · range ${st.range} · ${st.rate}/s`;
  return `damage ${st.damage} · range ${st.range} · ${st.rate}/s` +
    (st.splash ? ` · splash ${st.splash}` : "") +
    (st.slowSeconds ? ` · slows to ${Math.round(st.slowFactor * 100)}% speed for ${st.slowSeconds}s` : "") +
    (st.burnDps ? ` · burns ${st.burnDps}/s for ${st.burnSeconds}s` : "");
}

function sellValue(invested, upgrades) {
  const l = upgradeLevel(upgrades, "salvageCrews");
  return Math.floor(invested * (l ? 0.9 + 0.04 * (l - 1) : 0.7));
}

/* "First" targeting: the living enemy furthest along the path within
   range. Enemies killed earlier in the same substep stay in the list
   until it is filtered, so hp <= 0 must be skipped or stations waste
   shots on corpses. */
function pickTarget(enemies, x, y, range) {
  let target = null;
  for (const e of enemies) {
    if (e.hp > 0 && Math.hypot(e.x - x, e.y - y) <= range + e.radius &&
        (!target || e.dist > target.dist)) target = e;
  }
  return target;
}

/* Laser targeting is a sticky lock, unlike "first" targeting for the
   projectile stations: the beam stays on its current invader while it
   lives and stays in range -- even if a slowed lock is overtaken, so
   Frost synergy extends the ramp instead of stealing it -- and only
   retargets (to the usual "first" invader) when the lock dies or
   leaves range. Retargeting resets the ramp; that reset is the cost
   that balances the beam against swarms. */
function laserTarget(current, enemies, x, y, range) {
  if (current && current.hp > 0 &&
      Math.hypot(current.x - x, current.y - y) <= range + current.radius)
    return current;
  return pickTarget(enemies, x, y, range);
}
/* Instantaneous beam damage per second after lockSeconds of unbroken
   lock: linear from beamDps to beamDps x rampMax over rampSeconds,
   then flat. */
function laserBeamDps(stats, lockSeconds) {
  if (!stats.beamDps) return 0;
  const t = Math.max(0, lockSeconds);
  const frac = stats.rampSeconds > 0 ? Math.min(1, t / stats.rampSeconds) : 1;
  return stats.beamDps * (1 + (stats.rampMax - 1) * frac);
}
/* Exact beam damage dealt over dt starting at lockSeconds into the
   lock: the integral of laserBeamDps, so splitting the same lock into
   0.05s substeps (64x) or 1/60s frames deals identical damage -- DPS
   never depends on frame rate or game speed. */
function laserBeamDamage(stats, lockSeconds, dt) {
  if (!stats.beamDps || !(dt > 0)) return 0;
  const area = t => { /* integral of the ramp multiplier from 0 to t */
    const r = stats.rampSeconds, m = stats.rampMax;
    if (!(r > 0)) return m * t;
    return t <= r ? t + (m - 1) * t * t / (2 * r)
                  : r * (1 + m) / 2 + m * (t - r);
  };
  const t0 = Math.max(0, lockSeconds);
  return stats.beamDps * (area(t0 + dt) - area(t0));
}

/* One homing-projectile step toward (tx, ty), clamped so it can
   never overshoot: if the target point is within this step's travel
   (or the 6px arrival radius), the projectile arrives exactly there
   instead of jumping past it and oscillating back. That makes
   tunneling impossible at any dt -- substeps cap dt at MAX_SUBSTEP
   anyway, but even a single huge step (128x without substepping, a
   long hitch) lands on the target rather than past it. Used by every
   projectile; the caller re-aims (tx, ty) at a living target each
   substep and leaves the last known position when it dies. */
function homingStep(x, y, tx, ty, speed, dt) {
  const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy);
  const step = Math.max(0, speed) * Math.max(0, dt);
  if (d <= Math.max(step, 6)) return { x: tx, y: ty, arrived: true };
  return { x: x + dx / d * step, y: y + dy / d * step, arrived: false };
}
/* Missile splash damage at a distance from the impact point: full
   damage at the center, falling linearly to half at the splash edge
   (splash radius + the invader's radius, matching the hit test), and
   zero outside. Cannon splash stays flat; the falloff is part of
   what balances the missile's bigger splash and damage. */
function missileSplashDamage(stats, distance, enemyRadius = 0) {
  const reach = (stats.splash || 0) + enemyRadius;
  if (!reach || !(distance <= reach)) return 0;
  const frac = Math.max(0, Math.min(1, distance / reach));
  return stats.damage * (1 - 0.5 * frac);
}

/* Advance a repeating timer (station cooldown, spawn interval) by dt.
   Firing carries the overshoot into the next period (timer + period,
   not a reset to period) so fire/spawn rates don't depend on frame
   rate or game speed. While inactive the timer clamps at 0 instead of
   banking shots/spawns for when a target or queue appears. */
function tickTimer(timer, dt, period, active) {
  timer -= dt;
  if (timer > 0) return { timer, fire: false };
  if (!active) return { timer: 0, fire: false };
  return { timer: timer + period, fire: true };
}

/* Apply a station's slow/burn/poison effect to an enemy. A weaker
   application never overwrites, shortens, or extends a stronger active
   effect; an equal or stronger one refreshes without shortening. */
function applyEffect(enemy, source) {
  if (!source) return;
  if (source.slowSeconds) {
    /* Bosses resist frost: only part of the slow applies. */
    const factor = 1 - (1 - source.slowFactor) * (1 - (enemy.slowResist || 0));
    if (!(enemy.slowTimer > 0) || factor <= enemy.slowFactor) {
      enemy.slowFactor = factor;
      enemy.slowTimer = Math.max(enemy.slowTimer || 0, source.slowSeconds);
    }
  }
  if (source.burnDps && (!(enemy.burnTimer > 0) || source.burnDps >= enemy.burnDps)) {
    enemy.burnDps = source.burnDps;
    enemy.burnTimer = Math.max(enemy.burnTimer || 0, source.burnSeconds);
  }
  if (source.poisonDps && (!(enemy.poisonTimer > 0) || source.poisonDps >= enemy.poisonDps)) {
    enemy.poisonDps = source.poisonDps;
    enemy.poisonTimer = Math.max(enemy.poisonTimer || 0, source.poisonSeconds);
  }
}

/* Fart Gun gas clouds (board #189). An invader standing in one or
   more clouds takes the strongest cloud's gas damage once per tick --
   clouds never stack damage -- and that cloud's slow is refreshed
   through applyEffect, so the usual slow rules decide gas vs Frost:
   the stronger slow wins, a weaker one never overwrites or extends
   it, and boss slow resistance applies to gas exactly as to Frost.
   Returns the covering cloud's stats, or null outside every cloud. */
function gasCloudEffect(enemy, clouds) {
  if (!enemy || enemy.hp <= 0) return null;
  let best = null;
  for (const cloud of clouds || []) {
    const dx = enemy.x - cloud.x, dy = enemy.y - cloud.y;
    const reach = cloud.radius + (enemy.radius || 0);
    if (dx * dx + dy * dy <= reach * reach &&
        (!best || cloud.stats.gasDps > best.gasDps)) best = cloud.stats;
  }
  return best;
}

/* Add a gas cloud, keeping at most `maxPerOwner` active clouds per
   station (its oldest dissipates first). This bounds cloud count --
   and the per-substep cloud checks -- no matter how fast a level-10
   gun blasts at 64x speed, while still letting one gun cover two
   spots. Returns a new list; other stations' clouds are untouched. */
function addGasCloud(clouds, cloud, maxPerOwner = 2) {
  const mine = clouds.filter(c => c.owner === cloud.owner);
  const drop = mine.length >= maxPerOwner
    ? new Set(mine.slice(0, mine.length - maxPerOwner + 1)) : new Set();
  return [...clouds.filter(c => !drop.has(c)), cloud];
}

function enemyStats(kind, wave) {
  const b = ENEMIES[kind];
  /* Bosses scale on their own curve so they stay ahead of brutes without
     the quadratic regular-enemy scaling making them unkillable. The
     regular boss grows faster per wave than the big boss, so its HP is
     capped at half the next big boss's HP: the big boss must always be
     the bigger threat (uncapped, the boss overtook it from ~wave 35). */
  /* Invaders got harder again (board #218), on top of #169/#180 and
     the much stronger stations/upgrades: regular HP steepens
     (linear 0.3 -> 0.34/wave, quadratics 0.03 -> 0.042 after wave 8
     and 0.018 -> 0.026 after wave 5), regular speed rises
     +3%/wave capped at +85% (was +2.5%, cap +70%), boss HP scales
     x1.85 per 5 waves (was x1.7) and big boss x2.5 per 25 (was
     x2.2). Wave 1 and the first boss (wave 5) / big boss (wave 25)
     are unchanged, so a fresh player meets no wall; the increase
     lands mid/late game. The boss cap is preserved (half the next
     big boss; it now binds from wave 20). Kill rewards deliberately
     do NOT rise to match: #180 already pays scrap for 10 extra
     kills a wave, so harder invaders mean a tighter economy.
     This is the generic path: any regular kind added to ENEMIES
     (e.g. a new invader type) inherits the HP/speed scaling, and
     any station (e.g. a missile station) faces it through the
     same enemyStats HP -- no per-kind or per-station special case. */
  const hpScale = kind === "boss" ? Math.pow(1.85, Math.max(0, wave / 5 - 1))
    : kind === "bigboss" ? Math.pow(2.5, Math.max(0, wave / 25 - 1))
    : 1 + (wave - 1) * 0.34 + Math.pow(Math.max(0, wave - 8), 2) * 0.042
      + Math.pow(Math.max(0, wave - 5), 2) * 0.026;
  let hp = Math.round(b.hp * hpScale);
  if (kind === "boss") {
    const nextBigWave = Math.ceil((wave + 1) / 25) * 25;
    const nextBigHp = ENEMIES.bigboss.hp * Math.pow(2.5, nextBigWave / 25 - 1);
    hp = Math.min(hp, Math.floor(nextBigHp / 2));
  }
  return {
    ...b, kind,
    /* Armor grows with the square root of the HP scale: fast enough
       that un-upgraded chip stations stay blunted, slow enough that
       leveled heavy hits (damage x1.6/level) outgrow it. */
    ...(b.armor ? { armor: Math.round(b.armor * Math.sqrt(hpScale)) } : {}),
    hp,
    speed: b.boss ? b.speed
      : Math.round(b.speed * (1 + Math.min(0.85, (wave - 1) * 0.03))),
    reward: b.reward + Math.floor(wave / 3),
  };
}

/* A boss closes every 5th wave; every 25th wave the big boss takes
   its place. Returns "boss", "bigboss", or null. */
function bossKindForWave(wave) {
  if (wave % 25 === 0) return "bigboss";
  if (wave % 5 === 0) return "boss";
  return null;
}

/* Deterministic wave composition: grunts, runners from wave 2,
   a brute every eighth invader from wave 3, an armored bulwark every
   sixteenth from wave 6 (offset 5, so it never collides with the
   brute slots; it replaces the runner that slot would have been),
   and a boss (big boss
   every 25th wave) bringing up the rear on boss waves. Endless.
   Every wave carries a flat +10 regular invaders over the base
   curve (board #180; the cap rises 70 -> 80 with it, so late waves
   gain the full 10 too). The boss count is unchanged. The spawn
   interval scales down by base/count so the extra invaders arrive
   in about the same total spawn span instead of stretching every
   wave; kill rewards and the wave bonus are unchanged, so the
   extra kills simply pay their usual scrap. */
function waveSpec(wave) {
  const base = Math.min(70, 6 + wave * 2 + Math.floor(Math.max(0, wave - 10) / 2));
  const count = base + 10;
  const kinds = [];
  for (let i = 0; i < count; i++) {
    if (wave >= 3 && i % 8 === 7) kinds.push("brute");
    else if (wave >= 6 && i % 16 === 5) kinds.push("bulwark");
    else if (wave >= 2 && i % 3 === 2) kinds.push("runner");
    else kinds.push("grunt");
  }
  const boss = bossKindForWave(wave);
  if (boss) kinds.push(boss);
  const interval = Math.max(0.26, 0.95 - wave * 0.05) * base / count;
  return { kinds, interval, boss };
}

function waveBonus(wave) { return 20 + wave * 3; }

const SPEEDS = [1, 2, 4, 8, 16, 32, 64, 128];
function nextSpeed(speed) {
  const i = SPEEDS.indexOf(speed);
  return SPEEDS[(i + 1) % SPEEDS.length];
}
/* Real seconds simulated per frame at most (hitch protection), and the
   largest single simulation step. High speeds subdivide the frame's
   dt*speed into steps no larger than MAX_SUBSTEP -- the same step size
   1x already uses on a slow frame -- so collisions, timers and DPS see
   the same physics as 1x, just more of it. The step size is capped,
   never the total: the steps always sum to dt*speed. Frame budget: at
   128x that is 43 steps per 60fps frame and at most 128 after a hitch
   (MAX_FRAME_DT * 128 / MAX_SUBSTEP), each step the ordinary update.
   MAX_FRAME_DT caps the work per frame, so on a machine too slow for
   128x the game runs below full rate instead of spiralling. */
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEP = 0.05;
function simulationSteps(dt, speed) {
  const total = Math.min(MAX_FRAME_DT, Math.max(0, dt)) * speed;
  if (!(total > 0)) return [];
  const count = Math.max(1, Math.ceil(total / MAX_SUBSTEP - 1e-9));
  return Array.from({ length: count }, () => total / count);
}
/* Seconds between a cleared wave and the auto-started next wave. */
const AUTO_WAVE_DELAY = 2;

/* Only the primary (left/touch) button builds or selects; right-click
   deselects via contextmenu and middle-click does nothing. */
function isPrimaryPointer(button) { return button === 0; }

/* Place the selected-station pop-out beside its tower, in viewport
   (client) coordinates: prefer the right of the tower tile, flip to the
   left when that would overflow, then clamp both axes inside the
   viewport with a margin so the panel is never clipped at any size.
   The panel's CSS caps its size at the viewport minus the margins, so
   a clamped position always fits. Pure: no DOM access. */
function popoutPosition(anchorX, anchorY, anchorHalf, panelW, panelH,
                        viewW, viewH, margin = 8, gap = 12) {
  let side = "right";
  let left = anchorX + anchorHalf + gap;
  if (left + panelW > viewW - margin) {
    side = "left";
    left = anchorX - anchorHalf - gap - panelW;
  }
  left = Math.max(margin, Math.min(left, viewW - margin - panelW));
  const top = Math.max(margin,
    Math.min(anchorY - panelH / 2, viewH - margin - panelH));
  return { left, top, side };
}

/* Total scrap put into a station of this type at this level: build cost
   plus each upgrade paid to reach it. Derived, never trusted from a save. */
function investedFor(type, level, upgrades) {
  let total = buildCost(type, upgrades);
  for (let l = 1; l < level; l++) total += upgradeCost(type, l, upgrades);
  return total;
}

/* Saved game (localStorage "egg.save"): a between-waves checkpoint.
   `wave` is the last completed wave, so resuming starts at wave + 1
   with the saved stations, scrap, Egg HP and score. A checkpoint is
   also taken when a wave starts, so closing the tab mid-wave resumes
   at the start of that wave rather than losing the run. */
/* Switch landscape (board #183). Between waves only: with no wave
   running there are no invaders on the old path to strand, so the
   current wave never needs resetting. Every placed station moves to
   the carried list (type and level kept, invested re-derived) on top
   of any already carried, so the station count the player owns is
   preserved exactly and unplaced carried stations are never lost by
   switching again. Scrap, lives, wave, score and global upgrades are
   untouched (the caller keeps them). Returns the new
   { landscape, stations, carried }, or null for an unknown/same
   landscape or a switch attempted mid-wave / after game over. */
function switchLandscape(state, landscapeId) {
  if (!getLandscape(landscapeId) || state.running || state.over) return null;
  if ((state.landscape || DEFAULT_LANDSCAPE) === landscapeId) return null;
  /* Discount-aware (board #194/#203): carried invested must match
     what the station actually cost under Efficient Assembly, or
     sell-after-switch could mint scrap with Salvage Crews. */
  const carry = s => ({ type: s.type, level: s.level,
    invested: investedFor(s.type, s.level, state.upgrades) });
  return { landscape: landscapeId, stations: [],
    carried: [...(state.carried || []).map(carry), ...state.stations.map(carry)] };
}

/* Carried stations grouped by type+level for the sidebar, in station
   roster order then level. Pure: the UI renders these as free-place
   buttons with counts. */
function carriedGroups(carried, upgrades) {
  const groups = [];
  for (const type of Object.keys(STATIONS))
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const count = (carried || []).filter(s => s.type === type && s.level === level).length;
      if (count) groups.push({ type, level, count, invested: investedFor(type, level, upgrades) });
    }
  return groups;
}

/* Take one carried station of this type+level out of the carried list
   to place it for free. Returns { station, carried } with a new list,
   or null if none is carried. The rest stay carried, never lost. */
function takeCarried(carried, type, level, upgrades) {
  const i = (carried || []).findIndex(s => s.type === type && s.level === level);
  if (i < 0) return null;
  return { station: { type, level, invested: investedFor(type, level, upgrades) },
    carried: carried.filter((_, j) => j !== i) };
}

const SAVE_VERSION = 1;
function serializeSave(state) {
  return JSON.stringify({
    v: SAVE_VERSION,
    scrap: state.scrap, lives: state.lives, wave: state.wave, score: state.score,
    landscape: getLandscape(state.landscape) ? state.landscape : DEFAULT_LANDSCAPE,
    stations: state.stations.map(s => ({
      type: s.type, col: s.col, row: s.row, level: s.level, invested: s.invested,
    })),
    carried: (state.carried || []).map(s => ({
      type: s.type, level: s.level, invested: s.invested,
    })),
    upgrades: [...(state.upgrades || [])],
  });
}
function parseSave(json) {
  let d;
  try { d = JSON.parse(json); } catch { return null; }
  if (!d || typeof d !== "object" || d.v !== SAVE_VERSION) return null;
  /* Reject, never clamp: a non-integer or out-of-range field means the
     save is corrupt/tampered, and silently "fixing" it can mint scrap
     (e.g. an inflated invested) or restore a state the game never made. */
  const int = (x, min, max) =>
    Number.isInteger(x) && x >= min && x <= max ? x : null;
  const scrap = int(d.scrap, 0, 1e9);
  const wave = int(d.wave, 0, 1e6), score = int(d.score, 0, 1e12);
  if (scrap === null || wave === null || score === null) return null;
  /* Global upgrades are an additive field: saves from before they
     existed have no `upgrades` and load with none owned; saves from
     before levels (board #221) list each id once and load as level 1
     each. Repeats are levels, capped per upgrade at its maxLevel --
     over-cap repeats, unknown ids and prototype keys (hasOwn) are
     rejected, never clamped. Parsed before lives/stations because
     Reinforced Shell raises the lives cap (+5/level) and Efficient
     Assembly lowers the derived invested total; lives above the cap
     for the owned Reinforced Shell level are still rejected. */
  const upgrades = [];
  if (d.upgrades !== undefined) {
    const cap = Object.values(UPGRADES).reduce((n, u) => n + u.maxLevel, 0);
    if (!Array.isArray(d.upgrades) || d.upgrades.length > cap) return null;
    for (const id of d.upgrades) {
      if (typeof id !== "string" || !Object.hasOwn(UPGRADES, id) ||
          upgradeLevel(upgrades, id) >= UPGRADES[id].maxLevel) return null;
      upgrades.push(id);
    }
  }
  const lives = int(d.lives, 1, maxLives(upgrades));
  if (lives === null) return null;
  /* Landscape is an additive field: pre-#183 saves name none and load
     on the default landscape with stations intact. When present it
     must be a known landscape id (hasOwn via getLandscape, so
     prototype keys are rejected like station types), and placed
     stations are validated against that landscape's path below. */
  const landscape = d.landscape === undefined ? DEFAULT_LANDSCAPE : d.landscape;
  if (!getLandscape(landscape)) return null;
  if (!Array.isArray(d.stations) || d.stations.length > COLS * ROWS) return null;
  const occupied = new Set(), stations = [];
  for (const s of d.stations) {
    /* hasOwn, not truthiness: "constructor"/"__proto__"/"toString" resolve
       through the prototype chain and must not pass as station types. */
    if (!s || typeof s !== "object" || !Object.hasOwn(STATIONS, s.type)) return null;
    const col = int(s.col, 0, COLS - 1), row = int(s.row, 0, ROWS - 1);
    const level = int(s.level, 1, MAX_LEVEL);
    if (col === null || row === null || level === null) return null;
    if (!canPlaceTile(col, row, occupied, landscape)) return null;
    occupied.add(tileKey(col, row));
    /* invested is derived from type+level, ignoring the file's value. */
    stations.push({ type: s.type, col, row, level,
      invested: investedFor(s.type, level, upgrades) });
  }
  /* Carried (unplaced) stations are additive too: old saves load with
     none. When present, each must be a known type at a valid level;
     invested is derived (discount-aware, board #194/#203), never
     trusted. The cap is generous because repeated switches plus new
     purchases can legitimately carry more stations than one map
     holds. */
  const carried = [];
  if (d.carried !== undefined) {
    if (!Array.isArray(d.carried) || d.carried.length > 1000) return null;
    for (const s of d.carried) {
      if (!s || typeof s !== "object" || !Object.hasOwn(STATIONS, s.type)) return null;
      const level = int(s.level, 1, MAX_LEVEL);
      if (level === null) return null;
      carried.push({ type: s.type, level,
        invested: investedFor(s.type, level, upgrades) });
    }
  }
  return { scrap, lives, wave, score, landscape, stations, carried, upgrades };
}

/* Pixel-space path movement, per landscape. An unknown id falls back
   to the default landscape here (rendering/movement safety); saves
   and switches validate ids strictly instead. */
const PATH_LENGTH = LANDSCAPE_DATA[DEFAULT_LANDSCAPE].length;
function pathLengthFor(landscapeId = DEFAULT_LANDSCAPE) {
  return (getLandscape(landscapeId) || LANDSCAPE_DATA[DEFAULT_LANDSCAPE]).length;
}
function posAt(distance, landscapeId = DEFAULT_LANDSCAPE) {
  const land = getLandscape(landscapeId) || LANDSCAPE_DATA[DEFAULT_LANDSCAPE];
  const d = Math.max(0, Math.min(land.length, distance));
  const seg = land.segments.find(s => d <= s.start + s.length) ||
    land.segments[land.segments.length - 1];
  const t = seg.length ? (d - seg.start) / seg.length : 0;
  return { x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t, angle: seg.angle };
}

if (typeof module !== "undefined") {
  module.exports = { COLS, ROWS, TILE, PATH_TILES, PATH_PTS, STATIONS, ENEMIES, UPGRADES, MAX_LEVEL,
    LANDSCAPES, DEFAULT_LANDSCAPE, getLandscape, pathLengthFor,
    switchLandscape, carriedGroups, takeCarried,
    hasUpgrade, upgradeLevel, globalUpgradeCost, globalUpgradeTotalCost, upgradeEffectText, killReward, waveClearRepair, maxLives, modifiedDamage, armoredDamage,
    DISCHARGE_RANGE, dischargeDamage, chainTarget, interestPayout, buildCost,
    canPlaceTile, stationStats, farmIncome, FARM_WAVE_BONUS_RATE, farmWaveBonus, inFlameCone, upgradeCost, nextLevelSummary, sellValue, pickTarget, laserTarget, laserBeamDps, laserBeamDamage, homingStep, missileSplashDamage, tickTimer, applyEffect, gasCloudEffect, addGasCloud,
    enemyStats, bossKindForWave, waveSpec, waveBonus,
    SPEEDS, nextSpeed, MAX_FRAME_DT, MAX_SUBSTEP, simulationSteps, AUTO_WAVE_DELAY, isPrimaryPointer, popoutPosition, investedFor,
    SAVE_VERSION, serializeSave, parseSave,
    posAt, PATH_LENGTH };
}

/* ---------------- Browser game ---------------- */
if (typeof document !== "undefined") {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const $ = id => document.getElementById(id);
  const els = { scrap: $("scrap"), lives: $("lives"), wave: $("wave"), score: $("score"),
    status: $("status"), start: $("start-wave"), pause: $("pause"), speed: $("speed"),
    auto: $("auto-wave"), landscapes: $("landscapes"), carried: $("carried"),
    selected: $("selected"), selTitle: $("selected-title"), selInfo: $("selected-info"),
    selClose: $("selected-close"),
    upgrade: $("upgrade"), sell: $("sell"), overlay: $("overlay"),
    overlayText: $("overlay-text") };

  /* Crisp rendering on hi-dpi screens; game logic stays in 960×600. */
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = WIDTH * dpr; canvas.height = HEIGHT * dpr;
  ctx.scale(dpr, dpr);

  /* Seeded decoration so each landscape looks the same every load,
     kept off that landscape's path. */
  const decorByLandscape = {};
  for (const id of Object.keys(LANDSCAPES)) {
    let seed = 1234567;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const tiles = getLandscape(id).pathTiles, decor = [];
    for (let i = 0; i < 260; i++) {
      const x = rand() * WIDTH, y = rand() * HEIGHT;
      if (!tiles.has(tileKey(Math.floor(x / TILE), Math.floor(y / TILE))))
        decor.push({ x, y, r: 1 + rand() * 2.4, kind: rand() });
    }
    decorByLandscape[id] = decor;
  }

  /* Speed and auto-wave are player preferences: kept across restarts
     and remembered between visits. */
  const prefs = { speed: 1, auto: false };
  try {
    const savedSpeed = +localStorage.getItem("egg.speed");
    if (SPEEDS.includes(savedSpeed)) prefs.speed = savedSpeed;
    prefs.auto = localStorage.getItem("egg.auto") === "1";
  } catch { /* storage unavailable; defaults stand */ }
  function savePrefs() {
    try {
      localStorage.setItem("egg.speed", String(prefs.speed));
      localStorage.setItem("egg.auto", prefs.auto ? "1" : "0");
    } catch { /* ignore */ }
  }

  /* Autosave: checkpoint between waves and at each wave start, so the
     run resumes whenever the player comes back. Restart clears it. */
  function saveGame() {
    if (!S || S.over || S.running) return;
    try { localStorage.setItem("egg.save", serializeSave(S)); } catch { /* ignore */ }
  }
  function clearSave() {
    try { localStorage.removeItem("egg.save"); } catch { /* ignore */ }
  }
  function loadSave() {
    try { return parseSave(localStorage.getItem("egg.save")); } catch { return null; }
  }

  let S;
  function reset(fresh) {
    if (fresh) clearSave();
    const saved = fresh ? null : loadSave();
    S = { scrap: 180, lives: 20, wave: 0, score: 0, running: false, paused: false,
      speed: prefs.speed, auto: prefs.auto, autoTimer: null,
      over: false, landscape: DEFAULT_LANDSCAPE, stations: [], carried: [],
      enemies: [], projectiles: [], pools: [], clouds: [], particles: [],
      floaters: [], queue: [], waveKillScrap: 0, spawnTimer: 0, interval: 1, buildType: "blaster",
      hover: null, selected: null, carryPick: null, time: 0, shake: 0, upgrades: [] };
    if (saved) {
      S.scrap = saved.scrap; S.lives = saved.lives;
      S.wave = saved.wave; S.score = saved.score;
      S.landscape = saved.landscape;
      S.carried = saved.carried.map(s => ({ ...s }));
      S.upgrades = [...saved.upgrades];
      S.stations = saved.stations.map(s => ({ ...s,
        x: (s.col + 0.5) * TILE, y: (s.row + 0.5) * TILE, cooldown: 0, angle: -Math.PI / 2 }));
    }
    els.overlay.hidden = true;
    setStatus(saved
      ? `Saved game restored on ${getLandscape(S.landscape).name} — wave ${S.wave} cleared, ${S.stations.length} station${S.stations.length === 1 ? "" : "s"} standing` +
        (S.carried.length ? `, ${S.carried.length} carried to place free` : "") +
        `. Start wave ${S.wave + 1} when ready, or Restart for a fresh game.`
      : "Pick a station, then click a tile off the path to build it. Start wave 1 when ready.");
    syncUI();
  }
  /* Last-chance save when leaving mid-build; mid-wave the wave-start
     checkpoint already in storage is the resume point. */
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && S && !S.running) saveGame();
  });
  const occupied = () => new Set(S.stations.map(s => tileKey(s.col, s.row)));
  const stationAt = (col, row) => S.stations.find(s => s.col === col && s.row === row);
  function setStatus(msg) { els.status.textContent = msg; }

  /* Station cards */
  const cards = {};
  for (const [type, b] of Object.entries(STATIONS)) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "station";
    btn.innerHTML = `<span class="icon">${b.icon}</span><span><strong>${b.name}</strong>` +
      `<small>${b.blurb} · ${b.income ? `+${b.income} scrap/wave` : `range ${b.range}`}</small></span><span class="cost">${b.cost} scrap</span>`;
    btn.addEventListener("click", () => { S.buildType = type; S.selected = null; S.carryPick = null; syncUI(); });
    $("stations").appendChild(btn);
    cards[type] = btn;
  }

  /* Landscape buttons: switching is between waves only. Placed
     stations carry over (type+level) to place free on the new map;
     wave, scrap, Egg HP and global upgrades are kept. The auto-wave
     countdown is cancelled so a wave never auto-starts on an empty
     map before the player re-places stations. */
  const landscapeCards = {};
  for (const [id, land] of Object.entries(LANDSCAPES)) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "station landscape-card";
    btn.innerHTML = `<span class="icon">${land.icon}</span><span><strong>${land.name}</strong>` +
      `<small>${land.blurb}</small></span><span class="cost"></span>`;
    btn.addEventListener("click", () => {
      const next = switchLandscape(S, id);
      if (!next) {
        setStatus(S.running
          ? "Landscapes can only change between waves — finish this wave first."
          : `Already on ${land.name}.`);
        return;
      }
      S.landscape = next.landscape;
      S.stations = next.stations;
      S.carried = next.carried;
      S.selected = null; S.carryPick = null;
      S.projectiles = []; S.pools = []; S.clouds = [];
      S.autoTimer = null;
      setStatus(`Moved to ${land.name}. ${S.carried.length} station${S.carried.length === 1 ? "" : "s"} carried over — ` +
        `place ${S.carried.length === 1 ? "it" : "them"} free from Carried stations below, then start wave ${S.wave + 1}. ` +
        `Wave, scrap, Egg HP and upgrades kept.`);
      saveGame(); syncUI();
    });
    els.landscapes.appendChild(btn);
    landscapeCards[id] = btn;
  }

  /* Carried stations: one free-place button per type+level group.
     Rebuilt only when the carried list or pick changes (syncUI runs
     per frame), keyed by a cheap signature. */
  let carriedSig = null;
  function syncCarried() {
    const pick = S.carryPick ? `${S.carryPick.type}:${S.carryPick.level}` : "";
    const sig = S.carried.map(s => `${s.type}:${s.level}`).join(",") + "|" + pick + "|" + S.over;
    if (sig === carriedSig) return;
    carriedSig = sig;
    els.carried.replaceChildren();
    const groups = carriedGroups(S.carried, S.upgrades);
    if (!groups.length) {
      const note = document.createElement("p");
      note.className = "carried-note";
      note.textContent = "No carried stations. Switch landscape between waves and your stations carry over to place free.";
      els.carried.appendChild(note);
      return;
    }
    for (const group of groups) {
      const base = STATIONS[group.type];
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "station carried-card";
      btn.innerHTML = `<span class="icon">${base.icon}</span><span><strong>${base.name} · level ${group.level}</strong>` +
        `<small>${group.count} carried — click, then click a tile</small></span><span class="cost">Free</span>`;
      btn.disabled = S.over;
      btn.setAttribute("aria-pressed",
        String(!!S.carryPick && S.carryPick.type === group.type && S.carryPick.level === group.level));
      btn.addEventListener("click", () => {
        S.carryPick = { type: group.type, level: group.level };
        S.selected = null;
        setStatus(`Placing carried ${base.name} (level ${group.level}) — click any tile off the path. No scrap cost.`);
        syncUI();
      });
      els.carried.appendChild(btn);
    }
  }

  /* Global upgrade cards: leveled purchases (board #221), owned for
     the run. The card shows current level, the next level's effect
     and price, and a MAX state; syncUI refreshes all three. */
  const upgradeCards = {};
  for (const [id, u] of Object.entries(UPGRADES)) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "station upgrade-card";
    btn.innerHTML = `<span class="icon">${u.icon}</span><span><strong>${u.name}</strong>` +
      `<small>${u.blurb}</small></span><span class="cost"></span>`;
    btn.addEventListener("click", () => {
      const level = upgradeLevel(S.upgrades, id);
      const cost = globalUpgradeCost(id, level);
      if (S.over || cost === null || S.scrap < cost) return;
      S.scrap -= cost;
      S.upgrades.push(id);
      if (id === "reinforcedShell")
        S.lives = Math.min(maxLives(S.upgrades), S.lives + 5);
      setStatus(`${u.name} level ${level + 1}/${u.maxLevel} bought — ${upgradeEffectText(id, level + 1)}.`);
      saveGame(); syncUI();
    });
    $("upgrades").appendChild(btn);
    upgradeCards[id] = btn;
  }

  /* Anchor the selected-station pop-out beside its tower. The panel is
     position:fixed, so anchor in client coordinates: canvas rect plus
     the tower's logical position scaled to the canvas's CSS size.
     popoutPosition flips/clamps it fully inside the viewport. */
  let positionedFor = null, positionedSize = "";
  function positionSelected() {
    const sel = S && S.selected;
    if (!sel || els.selected.hidden) return;
    const r = canvas.getBoundingClientRect();
    const scaleX = r.width / WIDTH, scaleY = r.height / HEIGHT;
    const pos = popoutPosition(
      r.left + sel.x * scaleX, r.top + sel.y * scaleY, TILE * scaleX / 2,
      els.selected.offsetWidth, els.selected.offsetHeight,
      window.innerWidth, window.innerHeight);
    els.selected.style.left = `${pos.left}px`;
    els.selected.style.top = `${pos.top}px`;
    els.selected.dataset.side = pos.side;
    positionedFor = sel;
    positionedSize = `${els.selected.offsetWidth}x${els.selected.offsetHeight}`;
  }
  /* Fixed positioning detaches from the tower on scroll/resize: re-anchor. */
  window.addEventListener("resize", positionSelected);
  window.addEventListener("scroll", positionSelected, { passive: true });

  function syncUI() {
    els.scrap.textContent = S.scrap;
    els.lives.textContent = Math.max(0, S.lives);
    els.wave.textContent = S.wave;
    els.score.textContent = S.score;
    for (const [type, btn] of Object.entries(cards)) {
      const cost = buildCost(type, S.upgrades);
      btn.setAttribute("aria-pressed", String(S.buildType === type && !S.selected && !S.carryPick));
      btn.disabled = S.over || S.scrap < cost;
      btn.querySelector(".cost").textContent = `${cost} scrap`;
    }
    for (const [id, btn] of Object.entries(landscapeCards)) {
      const current = S.landscape === id;
      btn.disabled = S.over || S.running || current;
      btn.setAttribute("aria-pressed", String(current));
      btn.querySelector(".cost").textContent =
        current ? "Here" : S.running ? "Between waves" : "Switch";
    }
    syncCarried();
    for (const [id, btn] of Object.entries(upgradeCards)) {
      const u = UPGRADES[id], level = upgradeLevel(S.upgrades, id);
      const cost = globalUpgradeCost(id, level);
      btn.disabled = S.over || cost === null || S.scrap < cost;
      btn.setAttribute("aria-pressed", String(level > 0));
      btn.querySelector("strong").textContent =
        `${u.name} · Lv ${level}/${u.maxLevel}`;
      btn.querySelector("small").textContent = cost === null
        ? `MAX — ${upgradeEffectText(id, level)}`
        : level ? `Now: ${upgradeEffectText(id, level)}. Next: ${upgradeEffectText(id, level + 1)}`
        : `Lv 1: ${upgradeEffectText(id, 1)}`;
      btn.querySelector(".cost").textContent =
        cost === null ? "MAX" : `${cost} scrap`;
    }
    els.start.disabled = S.running || S.over;
    const nextBoss = bossKindForWave(S.wave + 1);
    els.start.textContent = S.running
      ? `Wave ${S.wave} — ${S.queue.length + S.enemies.length} invaders left`
      : S.autoTimer !== null
        ? `Wave ${S.wave + 1} auto-starts in ${Math.ceil(S.autoTimer)}s — start now`
        : `Start wave ${S.wave + 1}` +
          (nextBoss === "bigboss" ? " — ⚠️ BIG BOSS" : nextBoss ? " — ⚠️ BOSS" : "") +
          (S.carried.length ? ` (${S.carried.length} carried unplaced)` : "");
    els.pause.disabled = !S.running || S.over;
    els.pause.textContent = S.paused ? "Resume" : "Pause";
    els.speed.textContent = `Speed ${S.speed}×`;
    els.auto.textContent = `Auto wave: ${S.auto ? "on" : "off"}`;
    els.auto.setAttribute("aria-pressed", String(S.auto));
    const sel = S.selected;
    els.selected.hidden = !sel;
    if (sel) {
      const st = stationStats(sel.type, sel.level, S.upgrades);
      els.selTitle.textContent = `${st.icon} ${st.name} · level ${sel.level}` +
        (sel.level >= MAX_LEVEL ? " (MAX)" : ` / ${MAX_LEVEL}`);
      els.selInfo.textContent = st.income
        ? `Pays +${st.income} scrap + 20% of wave kill scrap after each cleared wave · no attack`
        : st.poisonDps
          ? `Poison ${st.poisonDps}/s for ${st.poisonSeconds}s · puddle ${st.poolRadius}px for ${st.poolSeconds}s · range ${st.range} · ${st.rate}/s`
          : st.gasDps
            ? `Gas ${st.gasDps}/s in a ${st.cloudRadius}px cloud for ${st.cloudSeconds}s · slows to ${Math.round(st.slowFactor * 100)}% speed · range ${st.range} · ${st.rate}/s`
          : st.beamDps
          ? `Beam ${st.beamDps}→${st.beamDps * st.rampMax} dmg/s over ${st.rampSeconds}s lock · range ${st.range}`
          : st.missile
          ? `Missile ${st.damage} dmg · splash ${st.splash} (half at edge) · range ${st.range} · ${st.rate}/s`
          : `Damage ${st.damage} · range ${st.range} · ${st.rate}/s` +
            (st.splash ? ` · splash ${st.splash}` : "") +
            (st.slowSeconds ? ` · slows to ${Math.round(st.slowFactor * 100)}% speed for ${st.slowSeconds}s` : "") +
            (st.burnDps ? ` · burns ${st.burnDps}/s for ${st.burnSeconds}s` : "");
      const cost = upgradeCost(sel.type, sel.level, S.upgrades);
      const next = nextLevelSummary(sel.type, sel.level, S.upgrades);
      els.selInfo.textContent += next
        ? ` · Next level ${sel.level + 1}: ${next}` : " · MAX level";
      els.upgrade.textContent = cost === null ? "MAX level"
        : `Upgrade to level ${sel.level + 1} · ${cost} scrap`;
      els.upgrade.disabled = cost === null || S.scrap < cost || S.over;
      els.sell.textContent = `Sell · +${sellValue(investedFor(sel.type, sel.level, S.upgrades), S.upgrades)} scrap`;
      els.sell.disabled = S.over;
      /* Re-anchor when the selection moves to another tower or the
         panel's size changes (info text / level); per-frame syncs with
         the same tower and size leave the position alone. */
      if (sel !== positionedFor ||
          `${els.selected.offsetWidth}x${els.selected.offsetHeight}` !== positionedSize)
        positionSelected();
    } else positionedFor = null;
  }

  function place(col, row) {
    const land = getLandscape(S.landscape);
    if (!canPlaceTile(col, row, occupied(), S.landscape)) {
      setStatus(land.pathTiles.has(tileKey(col, row))
        ? "Stations can't go on the path — or on the Egg." : "That tile is taken.");
      return;
    }
    /* A carried station re-places for free at its carried level; any
       still unplaced stay carried (never lost), and the pick stays
       active while another of the same type+level remains. */
    if (S.carryPick) {
      const taken = takeCarried(S.carried, S.carryPick.type, S.carryPick.level, S.upgrades);
      if (!taken) { S.carryPick = null; syncUI(); return; }
      S.carried = taken.carried;
      const { type, level, invested } = taken.station;
      S.stations.push({ type, col, row, x: (col + 0.5) * TILE, y: (row + 0.5) * TILE,
        level, invested, cooldown: 0, angle: -Math.PI / 2 });
      burst((col + 0.5) * TILE, (row + 0.5) * TILE, STATIONS[type].color, 10);
      const more = S.carried.some(s => s.type === type && s.level === level);
      if (!more) S.carryPick = null;
      setStatus(`${STATIONS[type].name} (level ${level}) placed free.` +
        (S.carried.length ? ` ${S.carried.length} carried station${S.carried.length === 1 ? "" : "s"} still to place.` : " All carried stations placed."));
      saveGame(); syncUI();
      return;
    }
    const type = S.buildType, base = STATIONS[type];
    const cost = buildCost(type, S.upgrades);
    if (S.scrap < cost) { setStatus(`Not enough scrap for a ${base.name} (${cost}).`); return; }
    S.scrap -= cost;
    S.stations.push({ type, col, row, x: (col + 0.5) * TILE, y: (row + 0.5) * TILE,
      level: 1, invested: cost, cooldown: 0, angle: -Math.PI / 2 });
    burst((col + 0.5) * TILE, (row + 0.5) * TILE, base.color, 10);
    setStatus(`${base.name} built. ${S.scrap >= cost ? "Click another tile to build more, or start the wave." : "Start the wave when ready."}`);
    saveGame(); syncUI();
  }

  function tileFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * WIDTH;
    const y = (e.clientY - r.top) / r.height * HEIGHT;
    return { col: Math.floor(x / TILE), row: Math.floor(y / TILE), x, y };
  }
  canvas.addEventListener("pointermove", e => { S.hover = tileFromEvent(e); });
  canvas.addEventListener("pointerleave", () => { S.hover = null; });
  canvas.addEventListener("pointerdown", e => {
    if (!isPrimaryPointer(e.button)) return; /* right/middle click never builds */
    if (S.over) return;
    const { col, row } = tileFromEvent(e);
    const existing = stationAt(col, row);
    if (existing) { S.selected = existing; syncUI(); return; }
    S.selected = null;
    place(col, row);
  });
  canvas.addEventListener("contextmenu", e => { e.preventDefault(); S.selected = null; syncUI(); });

  /* Pop-out close paths: its close button, or clicking anywhere outside
     it. Canvas clicks are excluded here -- the canvas handler above
     already selects another tower or deselects-and-builds -- and clicks
     inside the panel (Upgrade/Sell) must not close it. Esc deselects
     in the keydown handler below. Selling/restarting clear S.selected,
     which hides the panel in syncUI. */
  els.selClose.addEventListener("click", () => { S.selected = null; syncUI(); });
  document.addEventListener("pointerdown", e => {
    if (!S.selected || e.target === canvas || els.selected.contains(e.target)) return;
    S.selected = null; syncUI();
  });

  els.upgrade.addEventListener("click", () => {
    const sel = S.selected; if (!sel) return;
    const cost = upgradeCost(sel.type, sel.level, S.upgrades);
    if (cost === null || S.scrap < cost) return;
    S.scrap -= cost; sel.invested += cost; sel.level++;
    burst(sel.x, sel.y, STATIONS[sel.type].color, 16);
    setStatus(`${STATIONS[sel.type].name} upgraded to level ${sel.level}.`);
    saveGame(); syncUI();
  });
  els.sell.addEventListener("click", () => {
    const sel = S.selected; if (!sel) return;
    /* Derived invested (discount-aware), never the stored field, so
       sell value is identical before and after a save/load. */
    S.scrap += sellValue(investedFor(sel.type, sel.level, S.upgrades), S.upgrades);
    S.stations = S.stations.filter(s => s !== sel);
    S.selected = null;
    setStatus("Station sold.");
    saveGame(); syncUI();
  });

  function startWave() {
    if (S.running || S.over) return;
    S.autoTimer = null;
    saveGame(); /* checkpoint: closing mid-wave resumes at this wave */
    S.wave++;
    const spec = waveSpec(S.wave);
    S.queue = [...spec.kinds]; S.interval = spec.interval; S.spawnTimer = 0;
    S.waveKillScrap = 0; /* farm bonus base: this wave's kill scrap only */
    S.running = true; S.paused = false;
    setStatus(`Wave ${S.wave}: ${spec.kinds.length} invaders incoming` +
      (spec.boss === "bigboss" ? " — ⚠️ BIG BOSS at the rear! It shrugs off frost and costs 10 Egg HP."
        : spec.boss === "boss" ? " — ⚠️ BOSS at the rear! It resists frost and costs 5 Egg HP."
        : S.wave === 2 ? " — runners are fast."
        : S.wave === 3 ? " — brutes take a beating and cost 3 Egg HP."
        : S.wave === 6 ? " — bulwarks are armored: chip shots barely scratch them, bring heavy hits, burn, poison or the beam." : ".") +
      (S.carried.length ? ` ${S.carried.length} carried station${S.carried.length === 1 ? " is" : "s are"} still unplaced — they stay carried, place them any time.` : ""));
    syncUI();
  }
  function cycleSpeed() {
    S.speed = prefs.speed = nextSpeed(S.speed);
    savePrefs(); syncUI();
  }
  function toggleAuto() {
    S.auto = prefs.auto = !S.auto;
    savePrefs();
    if (!S.auto) S.autoTimer = null;
    else if (!S.running && !S.over) S.autoTimer = AUTO_WAVE_DELAY;
    setStatus(S.auto
      ? "Auto wave on — the next wave starts itself 2 seconds after you clear one."
      : "Auto wave off — start each wave yourself.");
    syncUI();
  }
  els.start.addEventListener("click", startWave);
  els.pause.addEventListener("click", () => { S.paused = !S.paused; syncUI(); });
  els.speed.addEventListener("click", cycleSpeed);
  els.auto.addEventListener("click", toggleAuto);
  $("restart").addEventListener("click", () => reset(true));
  $("overlay-restart").addEventListener("click", () => reset(true));
  document.addEventListener("keydown", e => {
    /* Esc closes the pop-out even when focus is on one of its buttons. */
    if (e.key === "Escape") { S.selected = null; S.carryPick = null; syncUI(); return; }
    if (e.target.matches("button, summary, input, textarea")) return;
    const types = Object.keys(STATIONS);
    if (e.key >= "1" && e.key <= String(types.length)) { S.buildType = types[+e.key - 1]; S.selected = null; S.carryPick = null; syncUI(); }
    else if (e.code === "Space") { e.preventDefault(); startWave(); }
    else if (e.key === "p" || e.key === "P") { if (S.running) { S.paused = !S.paused; syncUI(); } }
    else if (e.key === "f" || e.key === "F") cycleSpeed();
    else if (e.key === "a" || e.key === "A") toggleAuto();
  });

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 90;
      S.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20,
        life: 0.45 + Math.random() * 0.3, color, r: 1.5 + Math.random() * 2.5 });
    }
  }
  function floater(x, y, text, color) {
    S.floaters.push({ x, y, text, color, life: 0.9 });
  }

  function damage(enemy, amount, source, opts = {}) {
    if (enemy.hp <= 0) return;
    /* Direct hits (a station stats source with damage) can crit;
       DoT ticks and the discharge arc cannot. The arc is flat. */
    const direct = opts.direct !== undefined ? opts.direct
      : !!source && amount > 0;
    enemy.hp -= opts.discharge ? amount
      : armoredDamage(
          modifiedDamage(amount, enemy, S.upgrades,
            { direct, roll: Math.random() }),
          enemy, direct);
    applyEffect(enemy, source);
    if (enemy.hp <= 0) {
      const reward = killReward(enemy.reward, S.upgrades);
      S.scrap += reward;
      S.waveKillScrap += reward; /* post-Bounty, as paid (board #190) */
      S.score += reward * 10 + S.wave;
      burst(enemy.x, enemy.y, enemy.color,
        enemy.kind === "bigboss" ? 60 : enemy.boss ? 40 : enemy.kind === "brute" ? 26 : enemy.kind === "bulwark" ? 18 : 12);
      if (enemy.boss) S.shake = Math.max(S.shake, 0.3);
      floater(enemy.x, enemy.y - 18, "+" + reward, "#ffc857");
      const arc = opts.discharge ? 0 : dischargeDamage(enemy, S.upgrades);
      const arcTarget = arc ? chainTarget(S.enemies, enemy) : null;
      if (arcTarget) {
        burst(arcTarget.x, arcTarget.y, "#ffe066", 8);
        damage(arcTarget, arc, null, { discharge: true });
      }
    }
  }

  function update(dt) {
    S.time += dt;
    if (S.shake > 0) S.shake -= dt;

    if (S.running && S.queue.length) {
      const spawn = tickTimer(S.spawnTimer, dt, S.interval, true);
      S.spawnTimer = spawn.timer;
      if (spawn.fire) {
        const kind = S.queue.shift();
        const st = enemyStats(kind, S.wave);
        S.enemies.push({ ...st, maxHp: st.hp, dist: 0, x: 0, y: 0, angle: 0,
          slowFactor: 1, slowTimer: 0, burnDps: 0, burnTimer: 0,
          poisonDps: 0, poisonTimer: 0, seed: Math.random() * 10 });
      }
    }

    /* Poison puddles keep poisoning anything standing in them. */
    for (const pool of S.pools) {
      pool.life -= dt;
      for (const e of S.enemies)
        if (e.hp > 0 && Math.hypot(e.x - pool.x, e.y - pool.y) <= pool.radius + e.radius)
          damage(e, 0, pool.stats);
    }
    S.pools = S.pools.filter(p => p.life > 0);

    /* Gas clouds choke + slow anything standing in them; the damage
       stops the moment an invader leaves (no lingering DoT). */
    for (const cloud of S.clouds) cloud.life -= dt;
    S.clouds = S.clouds.filter(c => c.life > 0);
    for (const e of S.enemies) {
      const gas = gasCloudEffect(e, S.clouds);
      e.inGas = !!gas;
      if (gas) damage(e, gas.gasDps * dt, gas, { direct: false }); /* DoT-like tick: no crit */
    }

    for (const e of S.enemies) {
      if (e.slowTimer > 0) { e.slowTimer -= dt; if (e.slowTimer <= 0) e.slowFactor = 1; }
      /* Burning and poison tick down even after leaving the source. */
      if (e.burnTimer > 0) { e.burnTimer -= dt; damage(e, e.burnDps * dt); if (e.burnTimer <= 0) e.burnDps = 0; }
      if (e.poisonTimer > 0) { e.poisonTimer -= dt; damage(e, e.poisonDps * dt); if (e.poisonTimer <= 0) e.poisonDps = 0; }
      if (e.hp <= 0) continue;
      e.dist += e.speed * e.slowFactor * dt;
      const p = posAt(e.dist, S.landscape); e.x = p.x; e.y = p.y; e.angle = p.angle;
      if (e.dist >= pathLengthFor(S.landscape) && e.hp > 0) {
        e.hp = 0; e.leaked = true;
        S.lives -= e.leak; S.shake = 0.35;
        burst(e.x, e.y, "#fff3d6", 18);
        floater(e.x - 10, e.y - 34, "-" + e.leak + " Egg HP", "#ff7a66");
        if (S.lives <= 0 && !S.over) {
          S.over = true; S.running = false; S.autoTimer = null; S.selected = null; clearSave();
          els.overlayText.textContent =
            `You held out to wave ${S.wave} with a score of ${S.score}. The invaders send their regards.`;
          els.overlay.hidden = false;
        }
      }
    }
    S.enemies = S.enemies.filter(e => e.hp > 0);

    for (const s of S.stations) {
      const st = stationStats(s.type, s.level, S.upgrades);
      if (st.income) continue; /* farms don't attack; they pay on wave clear */
      if (st.beamDps) {
        /* Laser: continuous beam on a sticky lock. Damage is the exact
           ramp integral over this substep (no projectile, no cooldown
           tick), so 1x and 64x deal the same DPS; retargeting to a new
           invader resets the lock and the ramp with it. The lock is
           runtime-only state -- saves store type/tile/level, so a
           restored laser simply acquires a fresh lock. */
        const lock = laserTarget(s.beamTarget, S.enemies, s.x, s.y, st.range);
        if (lock !== s.beamTarget) s.lockSeconds = 0;
        s.beamTarget = lock;
        if (lock) {
          s.angle = Math.atan2(lock.y - s.y, lock.x - s.x);
          damage(lock, laserBeamDamage(st, s.lockSeconds || 0, dt));
          s.lockSeconds = (s.lockSeconds || 0) + dt;
          /* Impact sparks at a game-time rate, so high speeds don't
             flood the particle list. */
          if (Math.random() < dt * 24)
            S.particles.push({ x: lock.x + (Math.random() - 0.5) * lock.radius,
              y: lock.y + (Math.random() - 0.5) * lock.radius,
              vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 60,
              life: 0.22 + Math.random() * 0.15, color: st.color, r: 1.6 + Math.random() * 1.8 });
        }
        continue;
      }
      const target = pickTarget(S.enemies, s.x, s.y, st.range);
      const tick = tickTimer(s.cooldown, dt, 1 / st.rate, !!target);
      s.cooldown = tick.timer;
      if (target) {
        s.angle = Math.atan2(target.y - s.y, target.x - s.x);
        if (tick.fire) {
          if (st.cone) {
            /* Flamethrower: instant cone tick on everything in the spray. */
            s.flameUntil = S.time + 0.12;
            for (const e of [...S.enemies])
              if (e.hp > 0 && inFlameCone(s.x, s.y, s.angle, e.x, e.y, st.range + e.radius, st.cone))
                damage(e, st.damage, st);
            for (let i = 0; i < 5; i++) {
              const a = s.angle + (Math.random() - 0.5) * st.cone;
              const d = 30 + Math.random() * (st.range - 30);
              S.particles.push({ x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d,
                vx: Math.cos(a) * 60, vy: Math.sin(a) * 60 - 30,
                life: 0.25 + Math.random() * 0.2, color: Math.random() < 0.5 ? "#ff8c42" : "#ffc857",
                r: 3 + Math.random() * 4 });
            }
          } else if (st.gasDps) {
            /* Fart Gun: lob a puff at where the target is now; it
               bursts into a gas cloud there (see projectile landing). */
            s.puffUntil = S.time + 0.25;
            S.projectiles.push({ x: s.x, y: s.y, tx: target.x, ty: target.y, target: null,
              stats: st, speed: st.projectileSpeed, color: st.color, owner: s });
            burst(s.x + Math.cos(s.angle) * 22, s.y + Math.sin(s.angle) * 22, "#a8d94e", 6);
          } else if (st.poisonDps) {
            /* Poison: lob a glob at where the target is now; it lands as
               a puddle there even if the target has moved on or died. */
            S.projectiles.push({ x: s.x, y: s.y, tx: target.x, ty: target.y, target: null,
              stats: st, speed: st.projectileSpeed, color: st.color });
          } else {
            S.projectiles.push({ x: s.x + Math.cos(s.angle) * 18, y: s.y + Math.sin(s.angle) * 18,
              tx: target.x, ty: target.y, target, stats: st, speed: st.projectileSpeed, color: st.color });
            if (st.missile)
              burst(s.x + Math.cos(s.angle) * 24, s.y + Math.sin(s.angle) * 24, "#cfc4e8", 8);
          }
        }
      }
    }
    S.enemies = S.enemies.filter(e => e.hp > 0);

    for (const p of S.projectiles) {
      /* Homing: re-aim at a living target each substep; a dead target
         leaves (tx, ty) at its last known position, where splash
         projectiles (Cannon, Missile) still explode. homingStep
         clamps the move to the target point, so no dt -- 16x/64x
         substeps or beyond -- can tunnel past it. */
      if (p.target && p.target.hp > 0) { p.tx = p.target.x; p.ty = p.target.y; }
      const next = homingStep(p.x, p.y, p.tx, p.ty, p.speed, dt);
      p.x = next.x; p.y = next.y;
      if (next.arrived) {
        p.done = true;
        if (p.stats.cloudRadius) {
          S.clouds = addGasCloud(S.clouds, { x: p.tx, y: p.ty,
            radius: p.stats.cloudRadius, life: p.stats.cloudSeconds,
            maxLife: p.stats.cloudSeconds, stats: p.stats, owner: p.owner,
            seed: Math.random() * 10 });
          burst(p.tx, p.ty, "#a8d94e", 14);
          floater(p.tx, p.ty - 24, "💨", "#a8d94e");
        } else if (p.stats.poolRadius) {
          S.pools.push({ x: p.tx, y: p.ty, radius: p.stats.poolRadius,
            life: p.stats.poolSeconds, maxLife: p.stats.poolSeconds, stats: p.stats });
          burst(p.tx, p.ty, p.color, 10);
        } else if (p.stats.splash) {
          burst(p.tx, p.ty, p.color, p.stats.missile ? 26 : 14);
          if (p.stats.missile) S.shake = Math.max(S.shake, 0.12);
          for (const e of [...S.enemies]) {
            const dist = Math.hypot(e.x - p.tx, e.y - p.ty);
            if (dist <= p.stats.splash + e.radius)
              damage(e, p.stats.missile
                ? missileSplashDamage(p.stats, dist, e.radius)
                : p.stats.damage, p.stats);
          }
        } else if (p.target && p.target.hp > 0) {
          damage(p.target, p.stats.damage, p.stats);
        }
      } else if (p.stats.missile && Math.random() < dt * 36) {
        /* Smoke trail at a game-time rate, so high speeds don't flood
           the particle list (same pattern as laser impact sparks). */
        S.particles.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 24,
          vy: -14 - Math.random() * 20, life: 0.3 + Math.random() * 0.2,
          color: "#b9b3c9", r: 2.4 + Math.random() * 2.4 });
      }
    }
    S.projectiles = S.projectiles.filter(p => !p.done);
    S.enemies = S.enemies.filter(e => e.hp > 0);

    for (const p of S.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 160 * dt; p.life -= dt; }
    S.particles = S.particles.filter(p => p.life > 0);
    for (const f of S.floaters) { f.y -= 26 * dt; f.life -= dt; }
    S.floaters = S.floaters.filter(f => f.life > 0);

    if (S.running && !S.queue.length && !S.enemies.length && !S.over) {
      S.running = false;
      const bonus = waveBonus(S.wave);
      /* One income lookup per station, reused for the floater and total. */
      let farmPay = 0;
      const farmBonus = farmWaveBonus(S.stations, S.waveKillScrap);
      const farmShare = Math.floor(S.waveKillScrap * FARM_WAVE_BONUS_RATE);
      for (const s of S.stations) {
        const income = stationStats(s.type, s.level, S.upgrades).income;
        if (income) {
          farmPay += income + farmShare;
          floater(s.x, s.y - 26, "+" + (income + farmShare), "#d9b45b");
        }
      }
      S.waveKillScrap = 0;
      /* Interest on scrap held at the clear, before bonus/farm land. */
      const interest = interestPayout(S.scrap, S.upgrades);
      S.scrap += bonus + farmPay + interest;
      const repaired = waveClearRepair(S.lives, S.upgrades) - S.lives;
      S.lives += repaired;
      if (S.auto) S.autoTimer = AUTO_WAVE_DELAY;
      saveGame();
      setStatus(`Wave ${S.wave} cleared! +${bonus} scrap bonus` +
        (farmPay ? ` +${farmPay} from farms` +
          (farmBonus ? ` (incl. +${farmBonus} wave bonus)` : "") : "") +
        (interest ? ` +${interest} interest` : "") +
        (repaired ? ` Egg repaired +${repaired} HP.` : "") + ` ` +
        (S.auto ? `Wave ${S.wave + 1} auto-starts in ${AUTO_WAVE_DELAY}s — build fast!`
                : `Build, upgrade, then start wave ${S.wave + 1}.`));
    }
    /* No syncUI here: frame() syncs once after all substeps. */
  }

  function drawStation(s, ghost) {
    const st = stationStats(s.type, s.level || 1, S.upgrades);
    ctx.save();
    ctx.translate(s.x, s.y);
    if (ghost) ctx.globalAlpha = 0.65;
    ctx.fillStyle = "rgb(0 0 0 / .28)";
    ctx.beginPath(); ctx.ellipse(0, 16, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#33413a";
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgb(255 255 255 / .18)"; ctx.stroke();
    ctx.rotate(s.angle || 0);
    ctx.fillStyle = "#222b26";
    if (s.type === "cannon") ctx.fillRect(6, -6, 26, 12);
    else if (s.type === "blaster") { ctx.fillRect(8, -3, 24, 6); }
    else if (s.type === "flame") { ctx.fillRect(6, -4, 22, 8); ctx.fillRect(24, -6, 6, 12); }
    else if (s.type === "fart") { ctx.fillRect(8, -5, 20, 10); ctx.beginPath(); ctx.arc(30, 0, 7, 0, Math.PI * 2); ctx.fill(); }
    else if (s.type === "laser") { ctx.fillRect(8, -2.5, 20, 5); }
    else if (s.type === "missile") { ctx.fillRect(2, -9, 28, 18); }
    ctx.rotate(-(s.angle || 0));
    ctx.fillStyle = st.color;
    if (s.type === "farm") {
      /* Tilled rows with sprouts and a coin crop. */
      ctx.fillStyle = "#6b4f2a";
      ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#543d20"; ctx.lineWidth = 3;
      for (const dy of [-10, -3, 4, 11]) {
        ctx.beginPath(); ctx.moveTo(-14, dy); ctx.lineTo(14, dy); ctx.stroke();
      }
      ctx.fillStyle = "#9bc53d";
      for (const [dx, dy] of [[-9, -8], [0, -11], [9, -8], [-5, 2], [6, 1], [0, 9]]) {
        ctx.beginPath(); ctx.ellipse(dx, dy, 3, 5, dx * 0.04, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#ffc857";
      ctx.beginPath(); ctx.arc(0, -2, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#8a6b1f";
      ctx.font = "800 8px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("$", 0, 1);
    } else if (s.type === "poison") {
      /* Round flask of green poison. */
      ctx.beginPath(); ctx.arc(0, 4, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-4, -18, 8, 12);
      ctx.fillStyle = "#3d7a44"; ctx.fillRect(-6, -20, 12, 5);
      ctx.fillStyle = "rgb(255 255 255 / .55)";
      for (const [dx, dy, r] of [[-5, 2, 3], [4, 8, 2.2], [2, -2, 1.8]]) {
        ctx.beginPath(); ctx.arc(dx, dy, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (s.type === "fart") {
      /* Round green gas tank with stink bubbles. */
      ctx.beginPath(); ctx.arc(0, 2, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#6f9c2e";
      for (const [dx, dy, r] of [[-6, -3, 4], [5, 6, 3.2], [6, -6, 2.6], [-3, 9, 2.4]]) {
        ctx.beginPath(); ctx.arc(dx, dy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "rgb(255 255 255 / .55)";
      ctx.beginPath(); ctx.arc(-5, -5, 3, 0, Math.PI * 2); ctx.fill();
    } else if (s.type === "laser") {
      /* Focusing crystal in a ring; brightens with the ramp while locked. */
      ctx.strokeStyle = st.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
      const heat = s.beamTarget && s.beamTarget.hp > 0
        ? Math.min(1, (s.lockSeconds || 0) / (st.rampSeconds || 1)) : 0;
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(8, 0); ctx.lineTo(0, 11); ctx.lineTo(-8, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgb(255 255 255 / ${0.35 + heat * 0.65})`;
      ctx.beginPath(); ctx.arc(0, 0, 3 + heat * 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (s.type === "missile") {
      /* Silo ring with four launch tubes. */
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3d3358";
      for (const [dx, dy] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
        ctx.beginPath(); ctx.arc(dx, dy, 4.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#e6def7";
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    } else if (s.type === "frost") {
      ctx.beginPath();
      ctx.moveTo(0, -20); ctx.lineTo(13, 0); ctx.lineTo(0, 20); ctx.lineTo(-13, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e8fbff";
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, s.type === "cannon" ? 15 : 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#222b26";
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff3d6";
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    }
    if (!ghost) {
      ctx.fillStyle = "#fff3d6";
      const pips = s.level || 1;
      for (let i = 0; i < pips; i++) {
        const row = Math.floor(i / 5), inRow = Math.min(5, pips - row * 5);
        ctx.beginPath();
        ctx.arc((i % 5 - (inRow - 1) / 2) * 8, pips > 5 ? 21 + row * 7 : 25, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function rangeCircle(x, y, r, ok) {
    ctx.save();
    ctx.fillStyle = ok ? "rgb(255 200 87 / .10)" : "rgb(255 122 102 / .12)";
    ctx.strokeStyle = ok ? "rgb(255 200 87 / .65)" : "rgb(255 122 102 / .8)";
    ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (S.shake > 0) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);

    const land = getLandscape(S.landscape);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      ctx.fillStyle = (c + r) % 2 ? land.ground[1] : land.ground[0];
      ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
    }
    for (const d of decorByLandscape[S.landscape]) {
      ctx.fillStyle = d.kind < 0.7 ? "rgb(255 255 255 / .07)" : "rgb(0 0 0 / .16)";
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
    }

    /* Path */
    const pts = land.pathPts;
    for (const [w, color] of [[46, land.path[0]], [38, land.path[1]]]) {
      ctx.strokeStyle = color; ctx.lineWidth = w;
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.beginPath();
      pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.stroke();
    }
    ctx.strokeStyle = "rgb(255 243 214 / .35)"; ctx.lineWidth = 3;
    ctx.setLineDash([3, 20]); ctx.lineDashOffset = -S.time * 26;
    ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke(); ctx.setLineDash([]);

    /* Spawn portal */
    const py = (land.waypoints[0][1] + 0.5) * TILE;
    ctx.fillStyle = "#171d2b";
    ctx.beginPath(); ctx.ellipse(6, py, 18, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8f7bff"; ctx.lineWidth = 3; ctx.stroke();

    /* The Egg */
    const ex = (land.egg[0] + 0.5) * TILE, ey = (land.egg[1] + 0.5) * TILE;
    const glow = ctx.createRadialGradient(ex, ey, 4, ex, ey, 58);
    glow.addColorStop(0, "rgb(255 220 140 / .5)"); glow.addColorStop(1, "rgb(255 220 140 / 0)");
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(ex, ey, 58, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#8a6b48";
    ctx.beginPath(); ctx.ellipse(ex, ey + 24, 30, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff3d6";
    ctx.beginPath(); ctx.ellipse(ex, ey, 21, 28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgb(190 150 90 / .55)";
    for (const [dx, dy, r] of [[-8, -8, 3], [7, 4, 2.4], [-3, 13, 2]]) {
      ctx.beginPath(); ctx.arc(ex + dx, ey + dy, r, 0, Math.PI * 2); ctx.fill();
    }
    if (S.lives <= 10) {
      ctx.strokeStyle = "#8a6b48"; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ex - 12, ey - 16); ctx.lineTo(ex - 4, ey - 6); ctx.lineTo(ex - 11, ey + 2);
      if (S.lives <= 5) { ctx.moveTo(ex + 13, ey - 10); ctx.lineTo(ex + 5, ey); ctx.lineTo(ex + 12, ey + 9); }
      ctx.stroke();
    }

    /* Hover preview / selected range */
    if (S.hover && !S.over && !stationAt(S.hover.col, S.hover.row)) {
      const { col, row } = S.hover;
      const ghostType = S.carryPick ? S.carryPick.type : S.buildType;
      const ghostLevel = S.carryPick ? S.carryPick.level : 1;
      const canPlace = canPlaceTile(col, row, occupied(), S.landscape);
      const ok = canPlace && (S.carryPick || S.scrap >= buildCost(ghostType, S.upgrades));
      ctx.fillStyle = ok ? "rgb(255 255 255 / .14)" : "rgb(255 122 102 / .22)";
      ctx.fillRect(col * TILE + 2, row * TILE + 2, TILE - 4, TILE - 4);
      const ghostRange = stationStats(ghostType, ghostLevel, S.upgrades).range;
      if (ghostRange)
        rangeCircle((col + 0.5) * TILE, (row + 0.5) * TILE, ghostRange, ok);
      if (canPlace)
        drawStation({ type: ghostType, x: (col + 0.5) * TILE, y: (row + 0.5) * TILE, level: ghostLevel, angle: -Math.PI / 2 }, true);
    }
    if (S.selected) {
      const selRange = stationStats(S.selected.type, S.selected.level, S.upgrades).range;
      if (selRange) rangeCircle(S.selected.x, S.selected.y, selRange, true);
      ctx.strokeStyle = "#ffc857"; ctx.lineWidth = 2;
      ctx.strokeRect(S.selected.col * TILE + 2, S.selected.row * TILE + 2, TILE - 4, TILE - 4);
    }

    /* Poison puddles on the path, fading as they dry up. */
    for (const pool of S.pools) {
      const fade = Math.min(1, pool.life / 1);
      ctx.fillStyle = `rgb(96 190 90 / ${0.34 * fade})`;
      ctx.beginPath();
      ctx.ellipse(pool.x, pool.y, pool.radius, pool.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgb(160 240 140 / ${0.5 * fade})`;
      for (let i = 0; i < 4; i++) {
        const bx = pool.x + Math.sin(S.time * 2 + i * 1.7 + pool.x) * pool.radius * 0.55;
        const by = pool.y + Math.cos(S.time * 1.6 + i * 2.3 + pool.y) * pool.radius * 0.36;
        ctx.beginPath();
        ctx.arc(bx, by, 2.5 + Math.sin(S.time * 4 + i) * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* Fart Gun gas clouds: comic green puffs that swell, wobble and
       fade out. Drawn over the path, under the invaders. */
    for (const cloud of S.clouds) {
      const fade = Math.min(1, cloud.life / 1, (cloud.maxLife - cloud.life) / 0.25 + 0.2);
      for (let i = 0; i < 7; i++) {
        const a = cloud.seed + i * 2.4 + Math.sin(S.time * 1.5 + i) * 0.25;
        const d = cloud.radius * (i === 0 ? 0 : 0.55);
        const px = cloud.x + Math.cos(a) * d;
        const py = cloud.y + Math.sin(a) * d * 0.72 - Math.sin(S.time * 2 + i * 1.3) * 3;
        const pr = cloud.radius * (i === 0 ? 0.62 : 0.42) *
          (1 + Math.sin(S.time * 2.4 + i * 1.7 + cloud.seed) * 0.08);
        ctx.fillStyle = `rgb(140 200 70 / ${0.30 * fade})`;
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = `rgb(190 235 120 / ${0.35 * fade})`;
      ctx.beginPath();
      ctx.ellipse(cloud.x, cloud.y, cloud.radius * 0.5, cloud.radius * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    /* Flamethrower spray while it is firing. */
    for (const s of S.stations) {
      if (s.type !== "flame" || !s.flameUntil || S.time > s.flameUntil) continue;
      const st = stationStats(s.type, s.level, S.upgrades);
      for (const [scale, alpha] of [[1, 0.16], [0.72, 0.22], [0.45, 0.3]]) {
        ctx.fillStyle = `rgb(255 140 66 / ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.arc(s.x, s.y, st.range * scale, s.angle - st.cone / 2, s.angle + st.cone / 2);
        ctx.closePath(); ctx.fill();
      }
    }

    for (const s of S.stations) drawStation(s, false);

    /* Invaders */
    for (const e of S.enemies) {
      ctx.save(); ctx.translate(e.x, e.y);
      ctx.fillStyle = "rgb(0 0 0 / .3)";
      ctx.beginPath(); ctx.ellipse(0, e.radius * 0.8, e.radius, e.radius * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      if (e.boss) { /* pulsing aura so bosses read at a glance */
        ctx.strokeStyle = e.kind === "bigboss" ? "rgb(255 90 90 / .8)" : "rgb(255 200 87 / .75)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, e.radius * (1.35 + Math.sin(S.time * 5 + e.seed) * 0.07), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.rotate(e.angle);
      ctx.strokeStyle = "#26301f"; ctx.lineWidth = 3; ctx.lineCap = "round";
      for (let i = -1; i <= 1; i++) {
        const wig = Math.sin(S.time * 14 + e.seed + i * 2) * 5;
        ctx.beginPath();
        ctx.moveTo(i * e.radius * 0.55, -e.radius * 0.6); ctx.lineTo(i * e.radius * 0.55 + wig, -e.radius * 1.25);
        ctx.moveTo(i * e.radius * 0.55, e.radius * 0.6); ctx.lineTo(i * e.radius * 0.55 - wig, e.radius * 1.25);
        ctx.stroke();
      }
      ctx.fillStyle = e.color;
      ctx.beginPath(); ctx.ellipse(0, 0, e.radius * 1.15, e.radius * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgb(0 0 0 / .22)";
      ctx.beginPath(); ctx.ellipse(-e.radius * 0.25, 0, e.radius * 0.55, e.radius * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      if (e.kind === "bulwark") {
        /* Riveted steel shell over the front half, so armor reads at
           a glance next to the plain grunt/runner bodies. */
        ctx.fillStyle = "#8fa8c8";
        ctx.beginPath();
        ctx.ellipse(e.radius * 0.35, 0, e.radius * 0.85, e.radius * 0.95, 0, -Math.PI / 2, Math.PI / 2);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#3d5a80"; ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(e.radius * 0.35, 0, e.radius * 0.85, e.radius * 0.95, 0, -Math.PI / 2, Math.PI / 2);
        ctx.stroke();
        ctx.fillStyle = "#3d5a80";
        for (const dy of [-0.62, 0, 0.62]) {
          ctx.beginPath();
          ctx.arc(e.radius * 0.95, dy * e.radius, e.radius * 0.11, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (e.kind === "brute" || e.boss) {
        ctx.fillStyle = "#5e2a45";
        const spike = e.radius * 0.45;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(i * spike - spike / 2, -e.radius * 0.75);
          ctx.lineTo(i * spike, -e.radius * 1.35);
          ctx.lineTo(i * spike + spike / 2, -e.radius * 0.75);
          ctx.closePath(); ctx.fill();
        }
      }
      ctx.fillStyle = "#fff";
      for (const dy of [-0.35, 0.35]) {
        ctx.beginPath(); ctx.arc(e.radius * 0.72, dy * e.radius, e.radius * 0.22, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#141a16";
      for (const dy of [-0.35, 0.35]) {
        ctx.beginPath(); ctx.arc(e.radius * 0.82, dy * e.radius, e.radius * 0.11, 0, Math.PI * 2); ctx.fill();
      }
      if (e.slowTimer > 0) {
        ctx.fillStyle = "rgb(111 211 231 / .45)";
        ctx.beginPath(); ctx.ellipse(0, 0, e.radius * 1.2, e.radius * 0.95, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (e.poisonTimer > 0) {
        ctx.fillStyle = "rgb(110 220 110 / .4)";
        ctx.beginPath(); ctx.ellipse(0, 0, e.radius * 1.2, e.radius * 0.95, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (e.inGas) {
        ctx.fillStyle = "rgb(150 215 80 / .45)";
        ctx.beginPath(); ctx.ellipse(0, 0, e.radius * 1.25, e.radius, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (e.burnTimer > 0) {
        ctx.fillStyle = `rgb(255 ${120 + Math.round(Math.sin(S.time * 18 + e.seed) * 50)} 40 / .55)`;
        ctx.beginPath();
        ctx.ellipse(0, -e.radius * 0.4, e.radius * 0.8, e.radius * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (e.boss) { /* crown, always upright regardless of heading */
        ctx.fillStyle = "#ffc857";
        const cw = e.radius * 0.55, cy = e.y - e.radius * 0.95;
        ctx.beginPath();
        ctx.moveTo(e.x - cw, cy); ctx.lineTo(e.x - cw, cy - cw * 0.7);
        ctx.lineTo(e.x - cw / 2, cy - cw * 0.25); ctx.lineTo(e.x, cy - cw * 0.95);
        ctx.lineTo(e.x + cw / 2, cy - cw * 0.25); ctx.lineTo(e.x + cw, cy - cw * 0.7);
        ctx.lineTo(e.x + cw, cy);
        ctx.closePath(); ctx.fill();
      }
      if (e.hp < e.maxHp) {
        const w = e.radius * 2;
        ctx.fillStyle = "rgb(0 0 0 / .55)"; ctx.fillRect(e.x - w / 2, e.y - e.radius - 13, w, 5);
        ctx.fillStyle = e.hp / e.maxHp > 0.35 ? "#9bc53d" : "#ff7a66";
        ctx.fillRect(e.x - w / 2, e.y - e.radius - 13, w * Math.max(0, e.hp / e.maxHp), 5);
      }
    }

    /* Boss health bar across the top while a boss is on the map */
    const boss = S.enemies.find(e => e.boss);
    if (boss) {
      const bw = 460, bx = (WIDTH - bw) / 2, by = 14;
      ctx.fillStyle = "rgb(10 14 11 / .72)";
      ctx.beginPath(); ctx.roundRect(bx - 10, by - 6, bw + 20, 40, 10); ctx.fill();
      ctx.fillStyle = "#fff3d6";
      ctx.font = "800 13px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(`👑 ${boss.label} — ${Math.ceil(boss.hp)} / ${boss.maxHp} HP`, WIDTH / 2, by + 8);
      ctx.fillStyle = "rgb(255 255 255 / .18)"; ctx.fillRect(bx, by + 14, bw, 10);
      ctx.fillStyle = boss.kind === "bigboss" ? "#ff5a5a" : "#ffc857";
      ctx.fillRect(bx, by + 14, bw * Math.max(0, boss.hp / boss.maxHp), 10);
    }

    /* Laser beams: a wide translucent glow under a bright core, both
       thickening as the ramp builds, with an impact flare on the lock.
       Drawn over the invaders so the beam reads at any speed. */
    if (!S.over) for (const s of S.stations) {
      const t = s.beamTarget;
      if (s.type !== "laser" || !t || t.hp <= 0) continue;
      const st = stationStats(s.type, s.level, S.upgrades);
      const heat = Math.min(1, (s.lockSeconds || 0) / (st.rampSeconds || 1));
      const flicker = 0.85 + Math.sin(S.time * 40 + s.x) * 0.15;
      const mx = s.x + Math.cos(s.angle) * 24, my = s.y + Math.sin(s.angle) * 24;
      ctx.lineCap = "round";
      ctx.strokeStyle = `rgb(255 77 109 / ${0.22 + heat * 0.25})`;
      ctx.lineWidth = (5 + heat * 7) * flicker;
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.strokeStyle = `rgb(255 220 230 / ${0.75 + heat * 0.25})`;
      ctx.lineWidth = (1.6 + heat * 2.2) * flicker;
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(t.x, t.y); ctx.stroke();
      ctx.fillStyle = `rgb(255 120 150 / ${0.35 + heat * 0.4})`;
      ctx.beginPath(); ctx.arc(t.x, t.y, (6 + heat * 8) * flicker, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgb(255 255 255 / .9)";
      ctx.beginPath(); ctx.arc(t.x, t.y, 2.5 + heat * 2, 0, Math.PI * 2); ctx.fill();
    }

    for (const p of S.projectiles) {
      if (p.stats.missile) {
        /* Elongated missile body with a flame tail, aimed at its
           current target point. */
        const a = Math.atan2(p.ty - p.y, p.tx - p.x);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
        ctx.fillStyle = "#ffb35c";
        ctx.beginPath();
        ctx.moveTo(-8, -3); ctx.lineTo(-16 - Math.random() * 6, 0); ctx.lineTo(-8, 3);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#e6def7";
        ctx.beginPath(); ctx.ellipse(0, 0, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(6, 0, 5, 3.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(-10, -6, 5, 3); ctx.fillRect(-10, 3, 5, 3);
        ctx.restore();
        continue;
      }
      ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x - (p.tx - p.x) * 0.06, p.y - (p.ty - p.y) * 0.06);
      ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.fillStyle = "#fff3d6";
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
    }
    for (const p of S.particles) {
      ctx.globalAlpha = Math.max(0, p.life * 1.8);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.font = "700 14px system-ui, sans-serif"; ctx.textAlign = "center";
    for (const f of S.floaters) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(MAX_FRAME_DT, (now - last) / 1000);
    last = now;
    if (!S.paused && !S.over) {
      /* Auto-wave countdown runs in real time, whatever the game speed. */
      if (S.autoTimer !== null && !S.running) {
        S.autoTimer -= dt;
        if (S.autoTimer <= 0) startWave();
      }
      /* Substep so high speeds simulate the same physics as 1×, just
         faster: steps of at most MAX_SUBSTEP summing to dt*speed. */
      for (const step of simulationSteps(dt, S.speed)) {
        if (S.over) break;
        update(step);
      }
      /* Once per frame, not per substep (input handlers sync directly). */
      syncUI();
    } else S.time += dt;
    draw();
    requestAnimationFrame(frame);
  }
  reset();
  requestAnimationFrame(frame);
}
