"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../game.js");
const fs = require("node:fs");
const path = require("node:path");

test("path tiles block placement, open tiles allow it", () => {
  assert.equal(g.canPlaceTile(0, 2, new Set()), false);   // on the path
  assert.equal(g.canPlaceTile(15, 8, new Set()), false);  // the Egg tile
  assert.equal(g.canPlaceTile(0, 0, new Set()), true);
  assert.equal(g.canPlaceTile(0, 0, new Set(["0,0"])), false); // occupied
  assert.equal(g.canPlaceTile(-1, 0, new Set()), false);
  assert.equal(g.canPlaceTile(16, 0, new Set()), false);
});

test("waves scale and introduce enemy kinds in order", () => {
  const w1 = g.waveSpec(1), w2 = g.waveSpec(2), w3 = g.waveSpec(3), w20 = g.waveSpec(20);
  assert.ok(w1.kinds.every(k => k === "grunt"));
  assert.ok(w2.kinds.includes("runner") && !w2.kinds.includes("brute"));
  assert.ok(w3.kinds.includes("brute"));
  assert.ok(w3.kinds.length > w1.kinds.length);
  assert.ok(w20.interval > 0 && w20.kinds.length <= 81); // 80 cap + boss
  assert.ok(g.enemyStats("grunt", 10).hp > g.enemyStats("grunt", 1).hp);
  assert.ok(g.waveBonus(5) > g.waveBonus(1));
});

test("boss every 5 waves, big boss every 25", () => {
  assert.equal(g.bossKindForWave(4), null);
  assert.equal(g.bossKindForWave(5), "boss");
  assert.equal(g.bossKindForWave(10), "boss");
  assert.equal(g.bossKindForWave(24), null);
  assert.equal(g.bossKindForWave(25), "bigboss");
  assert.equal(g.bossKindForWave(50), "bigboss");
  const w5 = g.waveSpec(5), w25 = g.waveSpec(25), w6 = g.waveSpec(6);
  assert.equal(w5.kinds[w5.kinds.length - 1], "boss");
  assert.equal(w25.kinds[w25.kinds.length - 1], "bigboss");
  assert.ok(!w25.kinds.includes("boss")); // big boss replaces the boss
  assert.ok(!w6.kinds.some(k => k === "boss" || k === "bigboss"));
  const boss5 = g.enemyStats("boss", 5), boss10 = g.enemyStats("boss", 10);
  const big25 = g.enemyStats("bigboss", 25), big50 = g.enemyStats("bigboss", 50);
  assert.ok(boss10.hp > boss5.hp && big50.hp > big25.hp);
  assert.ok(big25.hp > boss10.hp * 3);
  assert.ok(boss5.hp > g.enemyStats("brute", 5).hp);
  assert.equal(boss5.leak, 5);
  assert.equal(big25.leak, 10);
  assert.ok(big25.slowResist > boss5.slowResist && boss5.slowResist > 0);
});

test("station upgrades strengthen, cost more, and cap at level 10", () => {
  const l1 = g.stationStats("cannon", 1), l3 = g.stationStats("cannon", 3);
  assert.ok(l3.damage > l1.damage && l3.range > l1.range && l3.splash > l1.splash);
  assert.ok(g.upgradeCost("cannon", 2) > g.upgradeCost("cannon", 1));
  assert.equal(g.MAX_LEVEL, 10);
  assert.ok(g.upgradeCost("cannon", 9) > 0);
  assert.equal(g.upgradeCost("cannon", 10), null);
  assert.equal(g.sellValue(100), 70);
  assert.ok(g.stationStats("frost", 2).slowSeconds > g.stationStats("frost", 1).slowSeconds);
});

test("levels 4-10 keep growing without a trap step (board #181)", () => {
  /* Levels 1-3 are byte-for-byte the old curve, so old saves and
     their derived invested/sell values do not move. */
  assert.equal(g.stationStats("blaster", 3).damage, 23);
  assert.equal(g.stationStats("blaster", 3).range, 163);
  assert.equal(g.stationStats("farm", 3).income, 61);
  assert.equal(g.investedFor("blaster", 3), 185);
  for (const type of Object.keys(g.STATIONS)) {
    let prev = g.stationStats(type, 1);
    for (let level = 2; level <= g.MAX_LEVEL; level++) {
      const st = g.stationStats(type, level);
      const power = st.income || st.poisonDps || st.gasDps || st.beamDps || st.damage;
      const prevPower = prev.income || prev.poisonDps || prev.gasDps || prev.beamDps || prev.damage;
      assert.ok(power > prevPower, `${type} level ${level} power grows`);
      assert.ok(g.upgradeCost(type, level - 1) > 0, `${type} level ${level} buyable`);
      if (level > 2)
        assert.ok(g.upgradeCost(type, level - 1) > g.upgradeCost(type, level - 2),
          `${type} upgrade costs rise`);
      prev = st;
    }
    assert.equal(g.upgradeCost(type, g.MAX_LEVEL), null, `${type} caps at 10`);
  }
  /* No trap step: for a representative attacker, every upgrade buys
     at least as much raw DPS per scrap as the pre-#181 level 2->3
     step did (tile saved and extra range are on top of that). */
  const dps = (level) => {
    const st = g.stationStats("blaster", level);
    return st.damage * st.rate;
  };
  const oldStep = (dps(3) - dps(2)) / g.upgradeCost("blaster", 2);
  for (let level = 2; level <= g.MAX_LEVEL; level++) {
    const gain = (dps(level) - dps(level - 1)) / g.upgradeCost("blaster", level - 1);
    assert.ok(gain >= oldStep * 0.95, `blaster to level ${level}: ${gain} vs ${oldStep}`);
  }
  /* Farm steps pay back in a bounded number of cleared waves. */
  for (let level = 2; level <= g.MAX_LEVEL; level++) {
    const gain = g.stationStats("farm", level).income -
      g.stationStats("farm", level - 1).income;
    assert.ok(g.upgradeCost("farm", level - 1) / gain <= 11,
      `farm to level ${level} payback`);
  }
  /* Secondary stats taper: level 10 is strong, not map-wide/permanent. */
  assert.ok(g.stationStats("blaster", 10).range < g.stationStats("blaster", 1).range * 1.6);
  assert.ok(g.stationStats("frost", 10).slowSeconds < 4);
  assert.ok(g.stationStats("flame", 10).cone < Math.PI);
  /* Pop-out preview: next level described, MAX has no next. */
  assert.match(g.nextLevelSummary("blaster", 9), /damage \d+/);
  assert.match(g.nextLevelSummary("farm", 1), /scrap\/wave/);
  assert.equal(g.nextLevelSummary("blaster", 10), null);
  assert.equal(g.nextLevelSummary("farm", 10), null);
});

test("old saves keep their levels; level 10 saves, 11 is rejected", () => {
  const parse = (level) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0,
      stations: [{ type: "blaster", col: 0, row: 0, level, invested: 1 }] }));
  assert.equal(parse(3).stations[0].level, 3);       // pre-#181 save
  assert.equal(parse(3).stations[0].invested, 185);  // unchanged derivation
  assert.equal(parse(10).stations[0].level, 10);
  assert.equal(parse(10).stations[0].invested, g.investedFor("blaster", 10));
  assert.equal(parse(11), null);
  const state = { scrap: 5, lives: 20, wave: 30, score: 1, upgrades: [],
    stations: [{ type: "cannon", col: 0, row: 0, level: 10,
      invested: g.investedFor("cannon", 10) }] };
  assert.equal(g.parseSave(g.serializeSave(state)).stations[0].level, 10);
});

test("speed cycles 1-2-4-8-16-32-64-128 and auto-wave delay is set", () => {
  assert.deepEqual(g.SPEEDS, [1, 2, 4, 8, 16, 32, 64, 128]);
  assert.equal(g.nextSpeed(1), 2);
  assert.equal(g.nextSpeed(2), 4);
  assert.equal(g.nextSpeed(4), 8);
  assert.equal(g.nextSpeed(8), 16);
  assert.equal(g.nextSpeed(16), 32);
  assert.equal(g.nextSpeed(32), 64);
  assert.equal(g.nextSpeed(64), 128);
  assert.equal(g.nextSpeed(128), 1);
  assert.equal(g.nextSpeed(999), 1); // invalid persisted value falls back
  /* Persisted preferences: every listed speed (old saves included)
     is accepted by the SPEEDS.includes check on load. */
  for (const speed of [1, 2, 4, 8, 16, 32, 64, 128])
    assert.ok(g.SPEEDS.includes(speed));
  assert.ok(g.AUTO_WAVE_DELAY > 0);
});

test("save round-trips and rejects invalid saves", () => {
  const state = { scrap: 321, lives: 17, wave: 9, score: 12345, stations: [
    { type: "blaster", col: 2, row: 1, level: 2, invested: 95, x: 150, y: 90 },
    { type: "cannon", col: 6, row: 6, level: 1, invested: 110 },
  ] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed, { scrap: 321, lives: 17, wave: 9, score: 12345, upgrades: [],
    landscape: "meadow", carried: [], stations: [
    { type: "blaster", col: 2, row: 1, level: 2, invested: 95 },
    { type: "cannon", col: 6, row: 6, level: 1, invested: 110 },
  ] });
  assert.equal(g.parseSave(null), null);
  assert.equal(g.parseSave("not json"), null);
  assert.equal(g.parseSave(JSON.stringify({ v: 99 })), null);
  const bad = (patch) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [], ...patch }));
  assert.equal(bad({ lives: 0 }), null); // dead run doesn't restore
  assert.equal(bad({ stations: [{ type: "no-such-station", col: 0, row: 0, level: 1, invested: 1 }] }), null);
  assert.equal(bad({ stations: [{ type: "blaster", col: 0, row: 2, level: 1, invested: 50 }] }), null); // on path
  assert.equal(bad({ stations: [
    { type: "blaster", col: 0, row: 0, level: 1, invested: 50 },
    { type: "frost", col: 0, row: 0, level: 1, invested: 70 }] }), null); // duplicate tile
  assert.ok(bad({})); // fresh-game save is valid
});

test("path position runs from spawn to the Egg", () => {
  const start = g.posAt(0), end = g.posAt(g.PATH_LENGTH);
  assert.ok(start.x < 0 && end.x > 900);
  assert.equal(Math.round(end.y), (8 + 0.5) * g.TILE);
  const mid = g.posAt(g.PATH_LENGTH / 2);
  assert.ok(mid.x >= 0 && mid.x <= g.COLS * g.TILE);
});

test("flamethrower, poison and farm stations exist and upgrade", () => {
  for (const type of ["flame", "poison", "farm"]) {
    assert.ok(g.STATIONS[type], type);
    assert.ok(g.STATIONS[type].cost > 0);
    assert.ok(g.upgradeCost(type, 1) > 0);
    assert.equal(g.upgradeCost(type, 10), null);
  }
  const flame1 = g.stationStats("flame", 1), flame3 = g.stationStats("flame", 3);
  assert.ok(flame1.cone > 0 && flame1.burnDps > 0 && flame1.burnSeconds > 0);
  assert.ok(flame3.damage > flame1.damage && flame3.burnDps > flame1.burnDps);
  assert.ok(flame3.range > flame1.range && flame3.cone > flame1.cone);
  const poison1 = g.stationStats("poison", 1), poison3 = g.stationStats("poison", 3);
  assert.ok(poison1.poolRadius > 0 && poison1.poolSeconds > 0 && poison1.poisonDps > 0);
  assert.ok(poison3.poisonDps > poison1.poisonDps && poison3.poolRadius > poison1.poolRadius);
  assert.ok(poison3.poolSeconds > poison1.poolSeconds);
  /* Attacking stations earn nothing; the farm only earns. */
  assert.equal(g.stationStats("blaster", 1).income, 0);
  assert.equal(g.stationStats("farm", 1).damage, 0);
  assert.ok(g.stationStats("farm", 3).income > g.stationStats("farm", 1).income);
});

test("farm income sums farms by level and ignores attackers", () => {
  assert.equal(g.farmIncome([]), 0);
  assert.equal(g.farmIncome([{ type: "blaster", level: 3 }]), 0);
  const one = g.stationStats("farm", 1).income;
  assert.equal(g.farmIncome([{ type: "farm", level: 1 }]), one);
  assert.equal(
    g.farmIncome([{ type: "farm", level: 1 }, { type: "farm", level: 3 }, { type: "cannon", level: 2 }]),
    one + g.stationStats("farm", 3).income);
  /* A level-1 farm pays for itself within a handful of cleared waves. */
  assert.ok(g.STATIONS.farm.cost / one <= 6);
});

test("farm wave bonus pays 20% of wave kill scrap per farm (board #190)", () => {
  const farm = level => ({ type: "farm", level });
  assert.equal(g.FARM_WAVE_BONUS_RATE, 0.2);
  /* 0 farms / no kill scrap: no bonus, attackers never count. */
  assert.equal(g.farmWaveBonus([], 500), 0);
  assert.equal(g.farmWaveBonus([{ type: "blaster", level: 3 }], 500), 0);
  assert.equal(g.farmWaveBonus([farm(1)], 0), 0);
  /* 1 farm = 20%, 2 farms = 40% (additive), on top of flat income. */
  assert.equal(g.farmWaveBonus([farm(1)], 500), 100);
  assert.equal(g.farmWaveBonus([farm(1), farm(1)], 500), 200);
  assert.equal(g.farmIncome([farm(1)]) + g.farmWaveBonus([farm(1)], 500), 20 + 100);
  /* Rounded down per farm: 103 kill scrap pays 20 per farm, and the
     per-farm shares sum to the total (no fractional scrap). */
  assert.equal(g.farmWaveBonus([farm(1)], 103), 20);
  assert.equal(g.farmWaveBonus([farm(1), farm(1)], 103), 40);
  assert.equal(g.farmWaveBonus([farm(1)], 4), 0);
  /* Level-flat: levels scale the flat income only, not the 20%. */
  assert.equal(g.farmWaveBonus([farm(10)], 500), g.farmWaveBonus([farm(1)], 500));
  assert.ok(g.farmIncome([farm(10)]) > g.farmIncome([farm(1)]));
  /* No recursion: the bonus base is kill scrap only, so paying the
     bonus does not feed itself -- same base, same bonus, and the
     flat payout / wave bonus are not part of the base. */
  const bonus = g.farmWaveBonus([farm(1)], 500);
  assert.equal(g.farmWaveBonus([farm(1)], 500), bonus);
  /* Economy rule: Golden Harvest doubles flat income only; Bounty
     Board raises the kill scrap actually paid, which is the base. */
  assert.equal(g.farmIncome([farm(1)], ["goldenHarvest"]), 40);
  assert.equal(g.killReward(100, ["bountyBoard"]), 140);
  assert.equal(g.farmWaveBonus([farm(1)], g.killReward(100, ["bountyBoard"])), 28);
  /* Player-facing text names the 20%. */
  assert.match(g.STATIONS.farm.blurb, /20% of wave kill scrap/);
  assert.match(g.nextLevelSummary("farm", 1), /20% of wave kill scrap/);
});

test("flame cone covers its spread and range only", () => {
  const range = 110, cone = 1.2;
  assert.equal(g.inFlameCone(0, 0, 0, 50, 0, range, cone), true);        // dead ahead
  assert.equal(g.inFlameCone(0, 0, 0, 50, 20, range, cone), true);       // inside spread
  assert.equal(g.inFlameCone(0, 0, 0, 10, 50, range, cone), false);      // outside spread
  assert.equal(g.inFlameCone(0, 0, 0, -50, 0, range, cone), false);      // behind
  assert.equal(g.inFlameCone(0, 0, 0, range + 1, 0, range, cone), false); // out of range
  assert.equal(g.inFlameCone(0, 0, Math.PI, -50, 0, range, cone), true); // aim wraps around
});

test("only the primary pointer button builds or selects", () => {
  assert.equal(g.isPrimaryPointer(0), true);   // left / touch
  assert.equal(g.isPrimaryPointer(1), false);  // middle
  assert.equal(g.isPrimaryPointer(2), false);  // right (deselects instead)
});

test("parseSave rejects prototype keys, clamped and fractional fields", () => {
  const bad = (patch) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [], ...patch }));
  const station = (patch) => ({ type: "blaster", col: 0, row: 0, level: 1, invested: 50, ...patch });
  for (const type of ["constructor", "__proto__", "toString", "hasOwnProperty"])
    assert.equal(bad({ stations: [station({ type })] }), null, type);
  /* Out-of-range values are rejected, not clamped into range. */
  assert.equal(bad({ scrap: 1e12 }), null);
  assert.equal(bad({ scrap: -1 }), null);
  assert.equal(bad({ wave: 1e9 }), null);
  assert.equal(bad({ lives: 21 }), null);
  assert.equal(bad({ score: 1e13 }), null);
  assert.equal(bad({ stations: [station({ level: 99 })] }), null);
  assert.equal(bad({ stations: [station({ level: 0 })] }), null);
  assert.equal(bad({ stations: [station({ col: 16 })] }), null);
  assert.equal(bad({ stations: [station({ row: -1 })] }), null);
  /* Non-integers and non-numbers are rejected, not floored/coerced. */
  assert.equal(bad({ scrap: 10.5 }), null);
  assert.equal(bad({ stations: [station({ col: 0.9 })] }), null);
  assert.equal(bad({ stations: [station({ level: "2" })] }), null);
  assert.equal(bad({ stations: "blaster" }), null);
  assert.equal(bad({ stations: [null] }), null);
  /* Boundary values still parse. */
  assert.ok(bad({ scrap: 1e9, wave: 1e6, score: 1e12 }));
  assert.ok(bad({ stations: [station({ col: 15, row: 0, level: 3 })] }));
});

test("parseSave derives invested from type and level, ignoring the file", () => {
  const parse = (s) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [s] }));
  /* Inflated invested can't mint sell value; missing/garbage is fine too. */
  assert.equal(parse({ type: "blaster", col: 0, row: 0, level: 1, invested: 1e12 })
    .stations[0].invested, 50);
  assert.equal(parse({ type: "blaster", col: 0, row: 0, level: 1 })
    .stations[0].invested, 50);
  assert.equal(parse({ type: "blaster", col: 0, row: 0, level: 3, invested: "x" })
    .stations[0].invested, g.investedFor("blaster", 3));
  assert.equal(g.investedFor("blaster", 1), 50);
  assert.equal(g.investedFor("blaster", 2), 95); // 50 + 45 upgrade
  assert.equal(g.investedFor("cannon", 3),
    110 + g.upgradeCost("cannon", 1) + g.upgradeCost("cannon", 2));
  for (const type of Object.keys(g.STATIONS))
    for (let level = 1; level <= g.MAX_LEVEL; level++)
      assert.ok(Number.isFinite(g.investedFor(type, level)), `${type} ${level}`);
});

test("targeting skips enemies already killed this substep", () => {
  const dead = { hp: 0, x: 50, y: 0, radius: 16, dist: 900 };
  const alive = { hp: 10, x: 60, y: 0, radius: 16, dist: 800 };
  const behind = { hp: 10, x: 40, y: 0, radius: 16, dist: 700 };
  assert.equal(g.pickTarget([dead, alive, behind], 0, 0, 138), alive);
  assert.equal(g.pickTarget([dead], 0, 0, 138), null);
  assert.equal(g.pickTarget([alive], 0, 0, 10), null); // out of range + radius
});

test("fire/spawn timers carry overshoot, so rate is frame-rate independent", () => {
  const shotsIn = (dt, seconds, rate) => {
    let timer = 0, shots = 0;
    for (let t = 0; t < seconds; t += dt) {
      const tick = g.tickTimer(timer, dt, 1 / rate, true);
      timer = tick.timer;
      if (tick.fire) shots++;
    }
    return shots;
  };
  /* Blaster: 2.8/s for 60s = 168 shots, at 60fps and at the 0.05s
     substep cap alike (discarding overshoot gave ~151 at dt=0.05). */
  assert.ok(Math.abs(shotsIn(1 / 60, 60, 2.8) - 168) <= 1);
  assert.ok(Math.abs(shotsIn(0.05, 60, 2.8) - 168) <= 1);
  /* Idle time banks no shots: ready at once, then a full period. */
  let tick = g.tickTimer(0, 5, 0.5, false);
  assert.deepEqual(tick, { timer: 0, fire: false });
  tick = g.tickTimer(tick.timer, 0.05, 0.5, true);
  assert.equal(tick.fire, true);
  assert.ok(tick.timer > 0.4);
});

test("weaker slow/burn/poison never overwrite or shorten stronger effects", () => {
  const e = { slowFactor: 1, slowTimer: 0, burnDps: 0, burnTimer: 0, poisonDps: 0, poisonTimer: 0 };
  const strong = { slowFactor: 0.52, slowSeconds: 2.4, burnDps: 15, burnSeconds: 3.2, poisonDps: 23, poisonSeconds: 4.8 };
  const weak = { slowFactor: 0.52, slowSeconds: 1.5, burnDps: 6, burnSeconds: 2, poisonDps: 9, poisonSeconds: 3 };
  g.applyEffect(e, strong);
  g.applyEffect(e, weak);
  assert.equal(e.slowTimer, 2.4);
  assert.deepEqual([e.burnDps, e.burnTimer], [15, 3.2]);
  assert.deepEqual([e.poisonDps, e.poisonTimer], [23, 4.8]);
  /* Equal strength refreshes, stronger replaces; neither shortens. */
  e.burnTimer = 1;
  g.applyEffect(e, { burnDps: 15, burnSeconds: 3.2 });
  assert.equal(e.burnTimer, 3.2);
  e.slowTimer = 2;
  g.applyEffect(e, { slowFactor: 0.4, slowSeconds: 1 });
  assert.deepEqual([e.slowFactor, e.slowTimer], [0.4, 2]);
  /* After expiry a weaker effect applies normally; frost resist applies. */
  e.burnTimer = 0; e.burnDps = 0;
  g.applyEffect(e, weak);
  assert.deepEqual([e.burnDps, e.burnTimer], [6, 2]);
  const boss = { slowFactor: 1, slowTimer: 0, slowResist: 0.55 };
  g.applyEffect(boss, { slowFactor: 0.52, slowSeconds: 1.5 });
  assert.ok(Math.abs(boss.slowFactor - (1 - 0.48 * 0.45)) < 1e-9);
});

test("boss HP stays below the next big boss at every wave", () => {
  for (let wave = 5; wave <= 200; wave += 5) {
    const nextBig = Math.ceil((wave + 1) / 25) * 25;
    assert.ok(g.enemyStats("boss", wave).hp < g.enemyStats("bigboss", nextBig).hp,
      `wave ${wave}`);
  }
  /* Wave-5 boss unchanged; the cap binds from wave 20 (board #218). */
  assert.equal(g.enemyStats("boss", 5).hp, 950);
  assert.equal(g.enemyStats("boss", 20).hp, 6000); // half of big boss 25
  assert.equal(g.enemyStats("boss", 45).hp, 15000); // half of big boss 50
  let prev = 0;
  for (let wave = 5; wave <= 200; wave += 5) {
    const hp = g.enemyStats("boss", wave).hp;
    assert.ok(hp >= prev, `boss HP monotonic at wave ${wave}`);
    prev = hp;
  }
});

test("stationStats is memoized and frozen per type and level", () => {
  for (const type of Object.keys(g.STATIONS))
    for (let level = 1; level <= g.MAX_LEVEL; level++) {
      const stats = g.stationStats(type, level);
      assert.equal(g.stationStats(type, level), stats); // same object
      assert.ok(Object.isFrozen(stats));
      assert.equal(stats.level, level);
    }
  /* Distinct combos stay distinct, values unchanged by caching. */
  assert.notEqual(g.stationStats("cannon", 1), g.stationStats("cannon", 2));
  assert.notEqual(g.stationStats("cannon", 1), g.stationStats("blaster", 1));
  assert.equal(g.stationStats("farm", 1).income, 20);
  assert.equal(g.stationStats("farm", 3).income, 61);
  assert.throws(() => { g.stationStats("blaster", 1).damage = 999; }, TypeError);
  assert.equal(g.stationStats("blaster", 1).damage, 9);
});

test("PATH_PTS holds the waypoint centers in pixel space", () => {
  assert.equal(g.PATH_PTS.length, 8);
  assert.deepEqual(g.PATH_PTS[0], [-0.5 * g.TILE, 2.5 * g.TILE]);
  assert.deepEqual(g.PATH_PTS[g.PATH_PTS.length - 1], [15.5 * g.TILE, 8.5 * g.TILE]);
  assert.ok(Object.isFrozen(g.PATH_PTS));
});

test("twenty global upgrades exist with names, blurbs and balanced costs", () => {
  const ids = Object.keys(g.UPGRADES);
  assert.equal(ids.length, 20);
  for (const id of ids) {
    const u = g.UPGRADES[id];
    assert.ok(u.name && u.blurb && u.icon, id);
    /* Pricier than one station upgrade (they affect every station),
       but reachable within a few waves of income. */
    assert.ok(u.cost >= 100 && u.cost <= 300, `${id} cost ${u.cost}`);
  }
});

test("each global upgrade changes its stat and nothing without it", () => {
  const base = (t, l = 1) => g.stationStats(t, l);
  const withU = (t, id, l = 1) => g.stationStats(t, l, [id]);
  assert.ok(withU("blaster", "heavyCaliber").damage > base("blaster").damage);
  assert.ok(withU("cannon", "heavyCaliber", 3).damage > base("cannon", 3).damage);
  assert.ok(withU("blaster", "rapidCycling").rate > base("blaster").rate);
  assert.ok(withU("cannon", "longBarrels").range > base("cannon").range);
  assert.equal(withU("farm", "longBarrels").range, 0); // farms stay rangeless
  const frost = withU("frost", "deepFreeze");
  assert.ok(frost.slowFactor < base("frost").slowFactor);
  assert.ok(frost.slowSeconds > base("frost").slowSeconds);
  assert.ok(withU("cannon", "clusterShells").splash > base("cannon").splash);
  const flame = withU("flame", "napalm");
  assert.ok(flame.burnDps > base("flame").burnDps);
  assert.ok(flame.burnSeconds > base("flame").burnSeconds);
  const poison = withU("poison", "corrosivePools");
  assert.ok(poison.poisonDps > base("poison").poisonDps);
  assert.ok(poison.poolRadius > base("poison").poolRadius);
  assert.ok(withU("farm", "goldenHarvest").income > base("farm").income);
  assert.equal(g.farmIncome([{ type: "farm", level: 1 }], ["goldenHarvest"]),
    withU("farm", "goldenHarvest").income);
  assert.equal(g.killReward(20, []), 20);
  assert.equal(g.killReward(20, ["bountyBoard"]), 28);
  assert.equal(g.waveClearRepair(17, []), 17);
  assert.equal(g.waveClearRepair(17, ["shellMending"]), 19);
  assert.equal(g.waveClearRepair(20, ["shellMending"]), 20); // never past full
  /* Upgrades compose, and the no-upgrade stats are untouched. */
  const both = g.stationStats("blaster", 1, ["heavyCaliber", "rapidCycling"]);
  assert.ok(both.damage > base("blaster").damage && both.rate > base("blaster").rate);
  assert.equal(g.stationStats("blaster", 1).damage, 9);
  assert.ok(Object.isFrozen(both));
});

test("better upgrades: buffed globals and level scaling (board #191)", () => {
  const base = (t, l = 1) => g.stationStats(t, l);
  const withU = (t, id, l = 1) => g.stationStats(t, l, [id]);
  /* Exact new global effects (before: +25%/+20%/+15% generic, weaker
     station-specific picks, 1 HP Shell Mending at 200). */
  assert.equal(withU("blaster", "heavyCaliber").damage, 13);      // +40%
  assert.equal(withU("flame", "heavyCaliber").burnDps, 8);        // DoT too
  assert.equal(withU("poison", "heavyCaliber").poisonDps, 13);    // not a trap
  assert.equal(withU("blaster", "rapidCycling").rate, 3.78);      // +35%
  assert.equal(withU("cannon", "longBarrels").range, 215);        // +25%
  assert.equal(withU("frost", "deepFreeze").slowFactor, 0.338);   // x0.65
  assert.equal(withU("frost", "deepFreeze").slowSeconds, 3);      // x2
  assert.equal(withU("cannon", "clusterShells").splash, 112);     // +75%
  assert.equal(g.UPGRADES.clusterShells.cost, 140);               // was 160
  assert.equal(withU("flame", "napalm").burnDps, 12);             // x2
  assert.equal(withU("flame", "napalm").burnSeconds, 3.5);        // +75%
  assert.equal(withU("poison", "corrosivePools").poisonDps, 18);  // x2
  assert.equal(withU("poison", "corrosivePools").poolRadius, 75); // +50%
  assert.equal(withU("poison", "corrosivePools").poolSeconds, 6); // +50%
  assert.equal(withU("farm", "goldenHarvest").income, 40);        // x2
  assert.deepEqual([6, 7, 20, 140, 550].map(r => g.killReward(r, ["bountyBoard"])),
    [8, 10, 28, 196, 770]);                                       // +40%
  assert.equal(g.waveClearRepair(19, ["shellMending"]), 20);      // +2, capped
  assert.equal(g.UPGRADES.shellMending.cost, 180);                // was 200
  /* Economy upgrades do not multiply each other: Golden Harvest
     touches only farm income, Bounty Board only kill rewards. */
  assert.equal(g.farmIncome([{ type: "farm", level: 1 }], ["bountyBoard"]), 20);
  assert.equal(g.killReward(20, ["goldenHarvest"]), 20);
  /* Level scaling: damage x1.6 every step, rate +15%/step, Frost slow
     strengthens every level; costs/invested unchanged from #181. */
  assert.equal(base("blaster", 10).damage, 618);
  assert.equal(base("blaster", 10).rate, 6.58);
  assert.equal(base("blaster", 10).range, 211);
  assert.equal(base("frost", 1).slowFactor, 0.52);
  assert.equal(base("frost", 2).slowFactor, 0.499);
  assert.equal(base("frost", 10).slowFactor, 0.36);
  assert.ok(base("frost", 10).slowSeconds < 4); // still not permanent
  assert.equal(base("farm", 10).income, 646);   // farm curve untouched
  assert.equal(g.investedFor("blaster", 3), 185);
  assert.match(g.nextLevelSummary("frost", 1), /slows to 50% speed/);
  /* An old save that already bought upgrades loads and gets the new
     strength; no save-format change. */
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 18, wave: 9, score: 5,
    upgrades: ["heavyCaliber", "shellMending"],
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 185 }] });
  const parsed = g.parseSave(old);
  assert.deepEqual(parsed.upgrades, ["heavyCaliber", "shellMending"]);
  assert.equal(g.stationStats("blaster", parsed.stations[0].level,
    parsed.upgrades).damage, 32);
  assert.equal(g.waveClearRepair(parsed.lives, parsed.upgrades), 20);
});

test("old saves load with no upgrades; new saves round-trip them", () => {
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 20, wave: 3, score: 5,
    stations: [{ type: "farm", col: 0, row: 0, level: 2, invested: 999 }] });
  assert.deepEqual(g.parseSave(old).upgrades, []);
  const state = { scrap: 10, lives: 19, wave: 3, score: 5, stations: [],
    upgrades: ["napalm", "bountyBoard"] };
  assert.deepEqual(g.parseSave(g.serializeSave(state)).upgrades,
    ["napalm", "bountyBoard"]);
  const bad = (upgrades) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [], upgrades }));
  assert.equal(bad(["laser"]), null);              // unknown id
  assert.equal(bad(["constructor"]), null);        // prototype key
  assert.equal(bad(["__proto__"]), null);
  assert.ok(bad(["napalm", "napalm"]));             // repeat = level 2 (board #221)
  assert.equal(bad("napalm"), null);               // not a list
  assert.equal(bad([42]), null);
  assert.ok(bad(Object.keys(g.UPGRADES)));          // all twenty is valid
});

test("invaders harder again: HP/speed/boss scaling up, early game gentle (board #218)", () => {
  /* Wave 1 and the first boss/big boss are unchanged: no fresh-player
     wall. Wave 5 regulars are only ~7% tougher. */
  assert.equal(g.enemyStats("grunt", 1).hp, 34);
  assert.equal(g.enemyStats("grunt", 1).speed, 52);
  assert.equal(g.enemyStats("grunt", 5).hp, 80); // was 75
  assert.equal(g.enemyStats("brute", 5).hp, 566); // was 528
  assert.equal(g.enemyStats("boss", 5).hp, 950);
  assert.equal(g.enemyStats("bigboss", 25).hp, 12000);
  /* Steeper regular HP mid/late game (generic enemyStats path, so a
     future regular invader kind inherits it). */
  assert.equal(g.enemyStats("grunt", 10).hp, 166); // was 145
  assert.equal(g.enemyStats("grunt", 20).hp, 658); // was 512
  assert.equal(g.enemyStats("grunt", 30).hp, 1613); // was 1206
  assert.equal(g.enemyStats("grunt", 50).hp, 4910); // was 3572
  assert.equal(g.enemyStats("brute", 30).hp, 11385); // was 8513
  assert.equal(g.enemyStats("runner", 30).hp, 949); // was 709
  /* Faster regulars: +3%/wave, +85% cap; boss speed unchanged. */
  assert.equal(g.enemyStats("grunt", 20).speed, 82); // was 77
  assert.equal(g.enemyStats("grunt", 30).speed, 96); // +85% cap, was 88
  assert.equal(g.enemyStats("runner", 30).speed, 178); // was 163
  assert.equal(g.enemyStats("boss", 30).speed, 27);
  /* Total wave HP (all kinds in waveSpec, boss included) before ->
     after: w1 612->612 (+0%), w5 4042->4257 (+5%), w10 9695->11006
     (+14%), w20 53836->69176 (+29%), w30 171319->226488 (+32%),
     w50 494777->673754 (+36%). Counts are unchanged (#180). */
  const waveHp = w => g.waveSpec(w).kinds
    .reduce((sum, k) => sum + g.enemyStats(k, w).hp, 0);
  assert.equal(waveHp(1), 612);
  assert.equal(waveHp(5), 4257);
  /* Totals from wave 6 include bulwarks (board #184, ~1/16 of
     regulars replacing runners): w10 11006->11718, w20 69176->74830,
     w30 226488->243471, w50 673754->725448 (+6-8%). */
  assert.equal(waveHp(10), 11718);
  assert.equal(waveHp(20), 74830);
  assert.equal(waveHp(30), 243471);
  assert.equal(waveHp(50), 725448);
  assert.equal(g.waveSpec(20).kinds.length, 62); // 51 + 10 + boss
  assert.equal(g.waveSpec(50).kinds.length, 81); // 70 cap + 10 + big boss
  assert.ok(Math.abs(g.waveSpec(10).interval - 0.45 * 26 / 36) < 1e-9);
  assert.ok(Math.abs(g.waveSpec(20).interval - 0.26 * 51 / 61) < 1e-9);
  /* Economy deliberately not raised to match: rewards/bonus as before
     (#180 already pays for 10 extra kills a wave). */
  assert.equal(g.enemyStats("grunt", 30).reward, 17);
  assert.equal(g.enemyStats("boss", 30).reward, 150);
  assert.equal(g.waveBonus(30), 110);
  /* Boss curves steepen; cap invariant pinned in the boss test above. */
  assert.equal(g.enemyStats("boss", 10).hp, 1758); // was 1615
  assert.equal(g.enemyStats("boss", 15).hp, 3251); // was 2745
  assert.equal(g.enemyStats("boss", 20).hp, 6000); // capped, was 4667
  assert.equal(g.enemyStats("boss", 30).hp, 15000); // capped, was 13200
  assert.equal(g.enemyStats("bigboss", 50).hp, 30000); // was 26400
});

test("16x/64x/128x substeps cap step size, never total simulated time", () => {
  const sum = steps => steps.reduce((a, b) => a + b, 0);
  /* A 60fps frame at 16x advances ~16x game time in <=0.05s steps. */
  const frame = g.simulationSteps(1 / 60, 16);
  assert.ok(Math.abs(sum(frame) - 16 / 60) < 1e-12);
  assert.ok(frame.every(step => step > 0 && step <= g.MAX_SUBSTEP));
  assert.equal(frame.length, 6);
  /* Worst case: a hitched frame (dt at the cap) at 16x is exactly
     16 substeps of 0.05s -- bounded work, no dropped game time. */
  const hitch = g.simulationSteps(g.MAX_FRAME_DT, 16);
  assert.equal(hitch.length, 16);
  assert.ok(Math.abs(sum(hitch) - 0.8) < 1e-12);
  assert.ok(hitch.every(step => step <= g.MAX_SUBSTEP));
  /* A longer real gap is still hitch-capped, as before. */
  assert.deepEqual(g.simulationSteps(10, 16), hitch);
  /* Every speed at every frame rate: total is dt*speed, steps capped. */
  for (const speed of g.SPEEDS)
    for (const dt of [1 / 240, 1 / 60, 1 / 30, g.MAX_FRAME_DT]) {
      const steps = g.simulationSteps(dt, speed);
      assert.ok(Math.abs(sum(steps) - dt * speed) < 1e-12);
      assert.ok(steps.every(step => step > 0 && step <= g.MAX_SUBSTEP + 1e-12));
    }
  /* 64x: a 60fps frame advances 64/60s of game time in 22 substeps,
     a hitched frame exactly 64 substeps of 0.05s (3.2s game time);
     step size capped, total never dropped. */
  const frame64 = g.simulationSteps(1 / 60, 64);
  assert.equal(frame64.length, 22);
  assert.ok(Math.abs(sum(frame64) - 64 / 60) < 1e-12);
  assert.ok(frame64.every(step => step > 0 && step <= g.MAX_SUBSTEP));
  const hitch64 = g.simulationSteps(g.MAX_FRAME_DT, 64);
  assert.equal(hitch64.length, 64);
  assert.ok(Math.abs(sum(hitch64) - 3.2) < 1e-12);
  assert.ok(hitch64.every(step => step <= g.MAX_SUBSTEP));
  assert.deepEqual(g.simulationSteps(10, 64), hitch64);
  /* 128x: a 60fps frame advances 128/60s of game time in 43 substeps,
     a hitched frame exactly 128 substeps of 0.05s (6.4s game time) --
     the per-frame cap, so a slow frame cannot spiral. */
  const frame128 = g.simulationSteps(1 / 60, 128);
  assert.equal(frame128.length, 43);
  assert.ok(Math.abs(sum(frame128) - 128 / 60) < 1e-12);
  assert.ok(frame128.every(step => step > 0 && step <= g.MAX_SUBSTEP));
  const hitch128 = g.simulationSteps(g.MAX_FRAME_DT, 128);
  assert.equal(hitch128.length, 128);
  assert.ok(Math.abs(sum(hitch128) - 6.4) < 1e-12);
  assert.ok(hitch128.every(step => step <= g.MAX_SUBSTEP));
  assert.deepEqual(g.simulationSteps(10, 128), hitch128);
  assert.deepEqual(g.simulationSteps(0, 16), []);
  assert.deepEqual(g.simulationSteps(-1, 16), []);
});

test("upgrade pop-out anchors beside the tower and flips near the right edge", () => {
  /* Laptop viewport, tower mid-map: panel to the right, centered on it. */
  const mid = g.popoutPosition(500, 400, 30, 260, 150, 1440, 900);
  assert.equal(mid.side, "right");
  assert.equal(mid.left, 500 + 30 + 12);
  assert.equal(mid.top, 400 - 75);
  /* Tower near the right edge: flips to the left of the tile. */
  const right = g.popoutPosition(1380, 400, 30, 260, 150, 1440, 900);
  assert.equal(right.side, "left");
  assert.equal(right.left, 1380 - 30 - 12 - 260);
  assert.ok(right.left >= 8 && right.left + 260 <= 1440 - 8);
});

test("upgrade pop-out is clamped fully inside small viewports", () => {
  /* Every tower position on a phone-sized viewport: never clipped. */
  for (const x of [20, 100, 195, 300, 370])
    for (const y of [30, 200, 420, 650, 820]) {
      const p = g.popoutPosition(x, y, 12, 260, 150, 390, 844);
      assert.ok(p.left >= 8 && p.left + 260 <= 390 - 8, `x=${x} left=${p.left}`);
      assert.ok(p.top >= 8 && p.top + 150 <= 844 - 8, `y=${y} top=${p.top}`);
    }
  /* Panel as wide as the viewport allows (CSS cap): pins to the margin. */
  const full = g.popoutPosition(195, 100, 12, 374, 150, 390, 844);
  assert.equal(full.left, 8);
  /* Tower at the very top/bottom: panel clamps to the margin. */
  assert.equal(g.popoutPosition(500, 10, 30, 260, 150, 1440, 900).top, 8);
  assert.equal(g.popoutPosition(500, 890, 30, 260, 150, 1440, 900).top, 900 - 8 - 150);
});

test("three landscapes with distinct paths, eggs and placement (board #183)", () => {
  assert.deepEqual(Object.keys(g.LANDSCAPES), ["meadow", "canyon", "highlands"]);
  assert.equal(g.DEFAULT_LANDSCAPE, "meadow");
  /* Meadow is the original map, unchanged. */
  assert.deepEqual(g.getLandscape("meadow").waypoints,
    [[-1, 2], [3, 2], [3, 7], [7, 7], [7, 3], [11, 3], [11, 8], [15, 8]]);
  assert.equal(g.pathLengthFor("meadow"), g.PATH_LENGTH);
  assert.equal(g.pathLengthFor(), g.PATH_LENGTH);
  const shapes = new Set();
  for (const id of Object.keys(g.LANDSCAPES)) {
    const land = g.getLandscape(id);
    shapes.add(JSON.stringify(land.waypoints));
    /* Entry off-screen left, Egg tile is the last waypoint and on-path. */
    assert.equal(land.waypoints[0][0], -1, id);
    assert.deepEqual(land.waypoints[land.waypoints.length - 1], [...land.egg], id);
    assert.equal(g.canPlaceTile(land.egg[0], land.egg[1], new Set(), id), false, id);
    /* Axis-aligned segments, every waypoint row/col on the board. */
    for (let i = 0; i < land.waypoints.length - 1; i++) {
      const [ax, ay] = land.waypoints[i], [bx, by] = land.waypoints[i + 1];
      assert.ok(ax === bx || ay === by, `${id} segment ${i} axis-aligned`);
      assert.ok(by >= 0 && by < g.ROWS && bx >= -1 && bx < g.COLS, `${id} waypoint ${i}`);
    }
    /* Plenty of buildable tiles, and movement runs spawn -> Egg. */
    assert.ok(land.pathTiles.size >= 25 && land.pathTiles.size <= 45, `${id} path tiles`);
    assert.ok(g.COLS * g.ROWS - land.pathTiles.size >= 110, `${id} buildable`);
    const start = g.posAt(0, id), end = g.posAt(g.pathLengthFor(id), id);
    assert.ok(start.x < 0, `${id} spawn off-screen`);
    assert.deepEqual([end.x, end.y],
      [(land.egg[0] + 0.5) * g.TILE, (land.egg[1] + 0.5) * g.TILE], `${id} ends at Egg`);
    assert.ok(Object.isFrozen(land) && Object.isFrozen(land.waypoints), id);
  }
  assert.equal(shapes.size, 3); // genuinely different path shapes
  assert.notDeepEqual(g.getLandscape("canyon").egg, g.getLandscape("meadow").egg);
  assert.notDeepEqual(g.getLandscape("highlands").egg, g.getLandscape("meadow").egg);
  /* Placement rules are per landscape: a tile on one path is open on
     another, and unknown/prototype ids allow nothing. */
  assert.equal(g.canPlaceTile(0, 2, new Set(), "meadow"), false);   // meadow path
  assert.equal(g.canPlaceTile(0, 2, new Set(), "canyon"), true);
  assert.equal(g.canPlaceTile(0, 7, new Set(), "canyon"), false);   // canyon path
  assert.equal(g.canPlaceTile(0, 7, new Set(), "meadow"), true);
  assert.equal(g.canPlaceTile(0, 9, new Set(), "highlands"), false);
  assert.equal(g.canPlaceTile(0, 0, new Set(["0,0"]), "canyon"), false); // occupied
  for (const id of ["constructor", "__proto__", "toString", "moon", "", null, 42])
    assert.equal(g.getLandscape(id), null, String(id));
  assert.equal(g.canPlaceTile(0, 0, new Set(), "constructor"), false);
});

test("switching carries every station over, count and levels kept (#183)", () => {
  const state = { landscape: "meadow", running: false, over: false,
    scrap: 321, lives: 17, wave: 9, score: 99, upgrades: ["napalm"],
    stations: [
      { type: "blaster", col: 0, row: 0, level: 3, invested: 185 },
      { type: "farm", col: 1, row: 0, level: 2, invested: g.investedFor("farm", 2) },
      { type: "cannon", col: 2, row: 0, level: 10, invested: 1 },
    ],
    carried: [{ type: "frost", level: 4, invested: g.investedFor("frost", 4) }] };
  const next = g.switchLandscape(state, "canyon");
  assert.equal(next.landscape, "canyon");
  assert.deepEqual(next.stations, []);
  /* Same total count (placed + already carried), same types+levels,
     invested re-derived (the tampered cannon value does not carry). */
  assert.equal(next.carried.length, 4);
  assert.deepEqual(next.carried.map(s => `${s.type}:${s.level}`),
    ["frost:4", "blaster:3", "farm:2", "cannon:10"]);
  assert.equal(next.carried[3].invested, g.investedFor("cannon", 10));
  /* Switching again without placing loses nothing. */
  const again = g.switchLandscape({ ...state, ...next }, "highlands");
  assert.equal(again.carried.length, 4);
  assert.deepEqual(again.carried, next.carried);
  /* Between waves only: mid-wave, game-over, same and unknown refuse. */
  assert.equal(g.switchLandscape({ ...state, running: true }, "canyon"), null);
  assert.equal(g.switchLandscape({ ...state, over: true }, "canyon"), null);
  assert.equal(g.switchLandscape(state, "meadow"), null);
  assert.equal(g.switchLandscape(state, "constructor"), null);
  assert.equal(g.switchLandscape(state, "moon"), null);
  /* A state with no landscape/carried fields (pre-#183 shape) switches
     from the default with just its placed stations carried. */
  const legacy = g.switchLandscape(
    { running: false, stations: [{ type: "blaster", col: 0, row: 0, level: 1 }] }, "canyon");
  assert.deepEqual(legacy.carried, [{ type: "blaster", level: 1, invested: 50 }]);
});

test("carried stations place free one at a time, rest never lost (#183)", () => {
  const carried = [
    { type: "blaster", level: 3, invested: 185 },
    { type: "blaster", level: 3, invested: 185 },
    { type: "farm", level: 1, invested: 100 },
  ];
  assert.deepEqual(g.carriedGroups(carried), [
    { type: "blaster", level: 3, count: 2, invested: 185 },
    { type: "farm", level: 1, count: 1, invested: 100 },
  ]);
  assert.deepEqual(g.carriedGroups([]), []);
  const taken = g.takeCarried(carried, "blaster", 3);
  assert.deepEqual(taken.station, { type: "blaster", level: 3, invested: 185 });
  assert.equal(taken.carried.length, 2);
  assert.equal(carried.length, 3); // original list untouched
  assert.equal(g.takeCarried(taken.carried, "cannon", 1), null);
  assert.equal(g.takeCarried([], "blaster", 3), null);
  /* Placing every carried station restores the exact owned count. */
  let rest = carried, placed = 0;
  for (const s of [...carried]) { rest = g.takeCarried(rest, s.type, s.level).carried; placed++; }
  assert.equal(placed, 3);
  assert.deepEqual(rest, []);
});

test("old saves load on Meadow intact; landscape+carried round-trip (#183)", () => {
  /* Pre-#183 save: no landscape/carried fields at all. */
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 18, wave: 9, score: 5,
    upgrades: ["heavyCaliber"],
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 185 },
               { type: "farm", col: 1, row: 0, level: 2, invested: 190 }] });
  const parsedOld = g.parseSave(old);
  assert.equal(parsedOld.landscape, "meadow");
  assert.deepEqual(parsedOld.carried, []);
  assert.deepEqual(parsedOld.stations.map(s => `${s.type}:${s.level}`),
    ["blaster:3", "farm:2"]);
  assert.equal(parsedOld.scrap, 10);
  /* New save on Canyon with placed + carried stations round-trips,
     including through a switch-again shape (nothing placed). */
  const state = { scrap: 77, lives: 12, wave: 14, score: 500, upgrades: ["napalm"],
    landscape: "canyon",
    stations: [{ type: "cannon", col: 0, row: 0, level: 5, invested: g.investedFor("cannon", 5) }],
    carried: [{ type: "blaster", level: 3, invested: 185 },
              { type: "farm", level: 10, invested: g.investedFor("farm", 10) }] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.equal(parsed.landscape, "canyon");
  assert.deepEqual(parsed.carried, state.carried);
  assert.deepEqual(parsed.stations, state.stations);
  assert.equal(parsed.wave, 14);
  /* Placed stations are validated against the saved landscape's path:
     (0,7) is Canyon path but open Meadow; (0,2) is the reverse. */
  const onPath = (landscape, col, row) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, landscape,
      stations: [{ type: "blaster", col, row, level: 1, invested: 50 }] }));
  assert.equal(onPath("canyon", 0, 7), null);
  assert.ok(onPath("meadow", 0, 7));
  assert.equal(onPath("meadow", 0, 2), null);
  assert.ok(onPath("canyon", 0, 2));
  /* Adversarial landscape/carried values are rejected, not clamped;
     carried invested is derived like placed stations. */
  const bad = (patch) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [], ...patch }));
  for (const landscape of ["constructor", "__proto__", "moon", "", 42, null])
    assert.equal(bad({ landscape }), null, String(landscape));
  assert.equal(bad({ carried: "blaster" }), null);
  assert.equal(bad({ carried: [null] }), null);
  assert.equal(bad({ carried: [{ type: "constructor", level: 1 }] }), null);
  /* A carried laser is valid now that the station exists (#187+#183);
     invested is derived, never trusted from the save. */
  assert.deepEqual(bad({ carried: [{ type: "laser", level: 2, invested: 1e12 }] }).carried,
    [{ type: "laser", level: 2, invested: g.investedFor("laser", 2) }]);
  assert.equal(bad({ carried: [{ type: "blaster", level: 0 }] }), null);
  assert.equal(bad({ carried: [{ type: "blaster", level: 11 }] }), null);
  assert.equal(bad({ carried: [{ type: "blaster", level: 2.5 }] }), null);
  assert.equal(bad({ carried: [{ type: "blaster", level: "2" }] }), null);
  assert.equal(bad({ carried: Array(1001).fill({ type: "blaster", level: 1 }) }), null);
  assert.equal(bad({ carried: [{ type: "blaster", level: 1, invested: 1e12 }] })
    .carried[0].invested, 50);
  assert.ok(bad({ landscape: "highlands", carried: [] }));
});

test("fart gun: wide slow gas cloud, low damage, scales to 10 (board #189)", () => {
  const l1 = g.stationStats("fart", 1), l10 = g.stationStats("fart", 10);
  assert.equal(g.STATIONS.fart.cost, 95);
  assert.deepEqual([l1.range, l1.rate, l1.cloudRadius, l1.cloudSeconds, l1.gasDps],
    [135, 0.45, 78, 3.5, 6]);
  /* Distinct from Poison (narrower puddle, higher lingering dps) and
     Frost (weaker slow): the cloud is the widest area effect and the
     strongest slow, paid for with the lowest damage. */
  assert.ok(l1.cloudRadius > g.stationStats("poison", 1).poolRadius);
  assert.ok(l1.gasDps < g.stationStats("poison", 1).poisonDps);
  assert.ok(l1.slowFactor < g.stationStats("frost", 1).slowFactor);
  assert.equal(l1.damage, 0);
  assert.ok(l10.gasDps > l1.gasDps && l10.cloudRadius > l1.cloudRadius);
  assert.ok(l10.cloudSeconds > l1.cloudSeconds && l10.slowFactor < l1.slowFactor);
  assert.ok(l10.range > l1.range && l10.rate > l1.rate);
  assert.equal(g.upgradeCost("fart", 10), null);
  assert.match(g.nextLevelSummary("fart", 1), /gas \d+\/s · cloud \d+px/);
  assert.equal(g.nextLevelSummary("fart", 10), null);
  /* Generic globals apply; poison/splash/burn globals do not. */
  assert.ok(g.stationStats("fart", 1, ["heavyCaliber"]).gasDps > l1.gasDps);
  assert.ok(g.stationStats("fart", 1, ["rapidCycling"]).rate > l1.rate);
  assert.ok(g.stationStats("fart", 1, ["longBarrels"]).range > l1.range);
  assert.ok(g.stationStats("fart", 1, ["deepFreeze"]).slowFactor < l1.slowFactor);
  assert.equal(g.stationStats("fart", 1, ["corrosivePools"]).gasDps, l1.gasDps);
  assert.equal(g.stationStats("fart", 1, ["corrosivePools"]).cloudRadius, l1.cloudRadius);
  assert.equal(g.stationStats("fart", 1, ["clusterShells"]).cloudRadius, l1.cloudRadius);
  assert.equal(g.stationStats("fart", 1, ["napalm"]).gasDps, l1.gasDps);
});

test("gas clouds: strongest only, no stacking, slow rules vs frost (board #189)", () => {
  const weak = { x: 100, y: 100, radius: 78, stats: g.stationStats("fart", 1) };
  const strong = { x: 110, y: 100, radius: 90, stats: g.stationStats("fart", 5) };
  const enemy = { x: 100, y: 100, radius: 16, hp: 100, slowFactor: 1, slowTimer: 0 };
  /* Inside both clouds: one effect, the strongest -- damage never stacks. */
  assert.equal(g.gasCloudEffect(enemy, [weak, strong]), strong.stats);
  assert.equal(g.gasCloudEffect(enemy, [strong, weak]), strong.stats);
  /* Edge counts (cloud radius + enemy radius); outside and dead do not. */
  assert.equal(g.gasCloudEffect({ ...enemy, x: 100 + 78 + 16 }, [weak]), weak.stats);
  assert.equal(g.gasCloudEffect({ ...enemy, x: 100 + 78 + 17 }, [weak]), null);
  assert.equal(g.gasCloudEffect({ ...enemy, hp: 0 }, [weak]), null);
  assert.equal(g.gasCloudEffect(enemy, []), null);
  /* Gas slow (to 40%) beats a weaker Frost slow applied after it... */
  const gassed = { hp: 100, slowFactor: 1, slowTimer: 0, slowResist: 0 };
  g.applyEffect(gassed, weak.stats);
  assert.equal(gassed.slowFactor, 0.4);
  g.applyEffect(gassed, g.stationStats("frost", 1));
  assert.equal(gassed.slowFactor, 0.4, "weaker frost does not overwrite gas");
  /* ...and gas never overwrites or extends a stronger Deep Freeze slow. */
  const frozen = { hp: 100, slowFactor: 1, slowTimer: 0, slowResist: 0 };
  g.applyEffect(frozen, g.stationStats("frost", 1, ["deepFreeze"]));
  const frozenFactor = frozen.slowFactor, frozenTimer = frozen.slowTimer;
  assert.ok(frozenFactor < 0.4);
  g.applyEffect(frozen, weak.stats);
  assert.equal(frozen.slowFactor, frozenFactor);
  assert.equal(frozen.slowTimer, frozenTimer, "weaker gas does not extend frost");
  /* Bosses resist gas slow exactly as they resist frost. */
  const boss = { hp: 100, slowFactor: 1, slowTimer: 0, slowResist: 0.55 };
  g.applyEffect(boss, weak.stats);
  assert.ok(Math.abs(boss.slowFactor - (1 - 0.6 * 0.45)) < 1e-9);
});

test("gas clouds capped per station; fart saves round-trip (board #189)", () => {
  const a = {}, b = {};
  let clouds = [];
  for (let i = 0; i < 4; i++)
    clouds = g.addGasCloud(clouds, { x: i, y: 0, radius: 78, owner: a });
  assert.equal(clouds.length, 2, "oldest clouds dissipate past the cap");
  assert.deepEqual(clouds.map(c => c.x), [2, 3]);
  clouds = g.addGasCloud(clouds, { x: 9, y: 0, radius: 78, owner: b });
  assert.equal(clouds.length, 3, "another station's cloud is untouched");
  /* New station type is accepted by save validation (own key of
     STATIONS); invested is derived; old saves still load. */
  const state = { scrap: 40, lives: 20, wave: 6, score: 100, upgrades: [],
    landscape: "meadow",
    stations: [{ type: "fart", col: 0, row: 0, level: 4,
                 invested: g.investedFor("fart", 4) }],
    carried: [{ type: "fart", level: 10, invested: g.investedFor("fart", 10) }] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed.stations, state.stations);
  assert.deepEqual(parsed.carried, state.carried);
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 18, wave: 9, score: 5,
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 185 }] });
  assert.equal(g.parseSave(old).stations[0].type, "blaster");
});

test("ten new global upgrades: distinct mechanics (board #194)", () => {
  const enemy = (over = {}) => ({ hp: 100, maxHp: 100, x: 0, y: 0, ...over });
  /* Lucky Shells: 25% crit x3 on direct hits only, roll injected. */
  assert.equal(g.modifiedDamage(10, enemy(), ["luckyShells"], { direct: true, roll: 0.1 }), 30);
  assert.equal(g.modifiedDamage(10, enemy(), ["luckyShells"], { direct: true, roll: 0.5 }), 10);
  assert.equal(g.modifiedDamage(10, enemy(), ["luckyShells"], { direct: false, roll: 0.1 }), 10);
  assert.equal(g.modifiedDamage(10, enemy(), [], { direct: true, roll: 0.1 }), 10);
  /* Finishing Blow: triple at/below 30% HP, nothing above. */
  assert.equal(g.modifiedDamage(10, enemy({ hp: 30 }), ["finishingBlow"]), 30);
  assert.equal(g.modifiedDamage(10, enemy({ hp: 31 }), ["finishingBlow"]), 10);
  /* Giant Slayer: +75% vs bosses only. */
  assert.equal(g.modifiedDamage(100, enemy({ boss: true }), ["giantSlayer"]), 175);
  assert.equal(g.modifiedDamage(100, enemy(), ["giantSlayer"]), 100);
  /* Exposed Weakness: +30% while slowed, burning or poisoned. */
  for (const t of ["slowTimer", "burnTimer", "poisonTimer"])
    assert.equal(g.modifiedDamage(100, enemy({ [t]: 1 }), ["exposedWeakness"]), 130, t);
  assert.equal(g.modifiedDamage(100, enemy(), ["exposedWeakness"]), 100);
  /* Modifiers stack multiplicatively and zero damage stays zero. */
  assert.ok(Math.abs(g.modifiedDamage(100, enemy({ boss: true, hp: 10, slowTimer: 1 }),
    ["giantSlayer", "finishingBlow", "exposedWeakness"]) - 682.5) < 1e-9);
  assert.equal(g.modifiedDamage(0, enemy({ hp: 1 }), ["finishingBlow"]), 0);
  /* Static Discharge: 15% of max HP to the nearest living neighbour. */
  assert.equal(g.dischargeDamage(enemy(), ["staticDischarge"]), 15);
  assert.equal(g.dischargeDamage(enemy(), []), 0);
  const from = enemy(), near = enemy({ x: 50 }), far = enemy({ x: 200 }),
    dead = enemy({ x: 10, hp: 0 });
  assert.equal(g.chainTarget([from, far, dead, near], from), near);
  assert.equal(g.chainTarget([from, far], from), null); // out of range
  /* Accelerated Rounds: projectile speed doubles, non-projectile stays 0. */
  assert.equal(g.stationStats("blaster", 1, ["acceleratedRounds"]).projectileSpeed, 920);
  assert.equal(g.stationStats("blaster", 1).projectileSpeed, 460);
  assert.equal(g.stationStats("flame", 1, ["acceleratedRounds"]).projectileSpeed, 0);
  /* Efficient Assembly: build + level-up costs -20%, baseline intact. */
  assert.equal(g.buildCost("cannon", ["efficientAssembly"]), 88);
  assert.equal(g.buildCost("cannon", []), 110);
  assert.equal(g.upgradeCost("blaster", 1, ["efficientAssembly"]), 36);
  assert.equal(g.upgradeCost("blaster", 1), 45);
  assert.equal(g.investedFor("blaster", 3, ["efficientAssembly"]), 148);
  assert.equal(g.investedFor("blaster", 3), 185);
  /* Salvage Crews: 90% sell, and discount+salvage can never mint. */
  assert.equal(g.sellValue(100, ["salvageCrews"]), 90);
  assert.equal(g.sellValue(100, []), 70);
  const both = ["efficientAssembly", "salvageCrews"];
  assert.ok(g.sellValue(g.investedFor("cannon", 10, both), both) <
    g.investedFor("cannon", 10, both));
  /* Scrap Bank: 5% interest, floored and capped, nothing without it.
     Interest is on held scrap only -- farm/bounty payouts are not
     multiplied by it (they land after interest is computed). */
  assert.equal(g.interestPayout(600, ["scrapBank"]), 30);
  assert.equal(g.interestPayout(100000, ["scrapBank"]), 75);
  assert.equal(g.interestPayout(600, []), 0);
  assert.equal(g.farmIncome([{ type: "farm", level: 1 }], ["scrapBank"]), 20);
  assert.equal(g.killReward(20, ["scrapBank"]), 20);
  /* Reinforced Shell: max HP 25, Shell Mending repairs into it. */
  assert.equal(g.maxLives([]), 20);
  assert.equal(g.maxLives(["reinforcedShell"]), 25);
  assert.equal(g.waveClearRepair(24, ["reinforcedShell", "shellMending"]), 25);
  assert.equal(g.waveClearRepair(20, ["shellMending"]), 20);
});

test("new upgrades save/load; old saves and tampered lives (board #194)", () => {
  /* Old save (no upgrades field, lives 20) still loads with none. */
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 20, wave: 3, score: 5,
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 999 }] });
  const parsedOld = g.parseSave(old);
  assert.deepEqual(parsedOld.upgrades, []);
  assert.equal(parsedOld.stations[0].invested, 185);
  /* Existing bought upgrades are preserved alongside new ones. */
  const state = { scrap: 10, lives: 24, wave: 9, score: 5,
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 999 }],
    upgrades: ["heavyCaliber", "reinforcedShell", "efficientAssembly", "luckyShells"] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed.upgrades, state.upgrades);
  assert.equal(parsed.lives, 24); // above 20 only via Reinforced Shell
  assert.equal(parsed.stations[0].invested, 148); // discounted, derived
  /* All twenty is valid; lives 21+ without Reinforced Shell is not. */
  const all = g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 25, wave: 0,
    score: 0, stations: [], upgrades: Object.keys(g.UPGRADES) }));
  assert.equal(all.upgrades.length, 20);
  assert.equal(g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 21, wave: 0,
    score: 0, stations: [], upgrades: ["luckyShells"] })), null);
  assert.equal(g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 26, wave: 0,
    score: 0, stations: [], upgrades: ["reinforcedShell"] })), null);
});

test("carried invested is discount-aware; no mint after switch/save (board #203)", () => {
  const both = ["efficientAssembly", "salvageCrews"];
  const state = { landscape: "meadow", running: false, over: false,
    upgrades: both, carried: [],
    stations: [{ type: "cannon", col: 0, row: 0, level: 3,
                 invested: g.investedFor("cannon", 3, both) }] };
  const switched = g.switchLandscape(state, "canyon");
  assert.equal(switched.carried[0].invested, g.investedFor("cannon", 3, both));
  assert.ok(switched.carried[0].invested < g.investedFor("cannon", 3));
  assert.equal(g.carriedGroups(switched.carried, both)[0].invested,
    g.investedFor("cannon", 3, both));
  const taken = g.takeCarried(switched.carried, "cannon", 3, both);
  assert.equal(taken.station.invested, g.investedFor("cannon", 3, both));
  /* Sell value after switch + save/load stays below what was paid. */
  const save = { scrap: 0, lives: 20, wave: 4, score: 0, landscape: "canyon",
    stations: [], carried: switched.carried, upgrades: both };
  const parsed = g.parseSave(g.serializeSave(save));
  assert.equal(parsed.carried[0].invested, g.investedFor("cannon", 3, both));
  assert.ok(g.sellValue(parsed.carried[0].invested, both) <
    g.investedFor("cannon", 3, both));
  /* Without the discount, carried invested is the plain total. */
  const plain = g.switchLandscape({ ...state, upgrades: [] }, "canyon");
  assert.equal(plain.carried[0].invested, g.investedFor("cannon", 3));
});

test("every wave has +10 regular invaders, boss count unchanged (board #180)", () => {
  /* Regular counts before -> after: w1 8->18, w5 16->26, w10 26->36,
     w20 51->61, w50 70->80 (cap raised with the +10). */
  const regular = w => g.waveSpec(w).kinds.filter(k => k !== "boss" && k !== "bigboss").length;
  assert.equal(regular(1), 18);
  assert.equal(regular(5), 26);
  assert.equal(regular(10), 36);
  assert.equal(regular(20), 61);
  assert.equal(regular(50), 80);
  assert.equal(regular(200), 80);
  /* Exactly one boss on boss waves, none otherwise; boss stays last. */
  for (const w of [5, 10, 20, 25, 50]) {
    const kinds = g.waveSpec(w).kinds;
    assert.equal(kinds.filter(k => k === "boss" || k === "bigboss").length, 1);
  }
  assert.equal(g.waveSpec(1).kinds.length, 18);
  /* Spawn span stays near the old wave's: interval scales by base/count. */
  assert.ok(Math.abs(g.waveSpec(1).interval - 0.9 * 8 / 18) < 1e-9);
  assert.ok(Math.abs(g.waveSpec(50).interval - 0.26 * 70 / 80) < 1e-9);
  /* Mix proportions preserved by the same index rules. */
  const w10 = g.waveSpec(10).kinds;
  assert.equal(w10.filter(k => k === "brute").length, 4); // i = 7,15,23,31
});

test("laser gun: ramped continuous beam, sticky lock, retarget resets (board #187)", () => {
  const l1 = g.stationStats("laser", 1);
  assert.equal(g.STATIONS.laser.cost, 120);
  assert.deepEqual([l1.range, l1.beamDps, l1.rampMax, l1.rampSeconds], [155, 18, 3, 3]);
  assert.equal(l1.damage, 0); // no projectile/instant-hit damage
  /* Ramp pins: 18 -> 54 dmg/s linearly over 3s of lock, then flat. */
  assert.equal(g.laserBeamDps(l1, 0), 18);
  assert.equal(g.laserBeamDps(l1, 1.5), 36);
  assert.equal(g.laserBeamDps(l1, 3), 54);
  assert.equal(g.laserBeamDps(l1, 30), 54);
  /* Exact integral: first 3s of lock deal 108, each later second 54,
     and splitting into substeps (any frame rate / game speed) is equal. */
  assert.equal(g.laserBeamDamage(l1, 0, 3), 108);
  assert.equal(g.laserBeamDamage(l1, 3, 2), 108);
  let split = 0;
  for (let i = 0; i < 100; i++) split += g.laserBeamDamage(l1, i * 0.05, 0.05);
  assert.ok(Math.abs(split - g.laserBeamDamage(l1, 0, 5)) < 1e-9);
  assert.equal(g.laserBeamDamage(g.stationStats("blaster", 1), 0, 1), 0);
  /* Sticky lock: an overtaking invader does not steal the beam while
     the lock lives in range (Frost synergy); death or leaving range
     retargets to the furthest-along invader, corpses skipped. */
  const lock = { hp: 50, x: 60, y: 0, radius: 16, dist: 500 };
  const ahead = { hp: 50, x: 70, y: 0, radius: 16, dist: 900 };
  assert.equal(g.laserTarget(lock, [lock, ahead], 0, 0, 155), lock);
  assert.equal(g.laserTarget(null, [lock, ahead], 0, 0, 155), ahead);
  lock.hp = 0;
  assert.equal(g.laserTarget(lock, [lock, ahead], 0, 0, 155), ahead);
  lock.hp = 50; lock.x = 500; // left range
  assert.equal(g.laserTarget(lock, [lock, ahead], 0, 0, 155), ahead);
  assert.equal(g.laserTarget(lock, [lock], 0, 0, 155), null);
  /* Levels and globals: beam scales x1.6/step to level 10, Heavy
     Caliber +40% beam, Long Barrels +25% range, Rapid Cycling ramps
     35% faster; station-specific globals do not leak in. */
  assert.equal(g.stationStats("laser", 10).beamDps, 1237);
  assert.ok(g.stationStats("laser", 10).range > l1.range);
  assert.equal(g.upgradeCost("laser", 10), null);
  assert.equal(g.stationStats("laser", 1, ["heavyCaliber"]).beamDps, 25);
  assert.equal(g.stationStats("laser", 1, ["longBarrels"]).range, 194);
  assert.ok(Math.abs(g.stationStats("laser", 1, ["rapidCycling"]).rampSeconds - 3 / 1.35) < 0.001);
  assert.equal(g.stationStats("laser", 1, ["napalm"]).beamDps, 18);
  assert.match(g.nextLevelSummary("laser", 1), /beam 29→87 dmg\/s/);
  assert.equal(g.nextLevelSummary("laser", 10), null);
});

test("laser saves round-trip; pre-laser saves still load (board #187)", () => {
  const state = { scrap: 60, lives: 20, wave: 4, score: 99, upgrades: [],
    stations: [{ type: "laser", col: 2, row: 1, level: 10, invested: 1 }] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.equal(parsed.stations[0].type, "laser");
  assert.equal(parsed.stations[0].level, 10);
  assert.equal(parsed.stations[0].invested, g.investedFor("laser", 10)); // derived
  /* A save from before the laser existed loads unchanged. */
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 20, wave: 3, score: 5,
    stations: [{ type: "blaster", col: 0, row: 0, level: 3, invested: 185 }] });
  assert.equal(g.parseSave(old).stations[0].type, "blaster");
  /* Hardening unchanged: prototype keys still rejected as types. */
  const bad = (type) => g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 20,
    wave: 0, score: 0, stations: [{ type, col: 0, row: 0, level: 1 }] }));
  assert.equal(bad("constructor"), null);
  assert.equal(bad("laser "), null);
});

test("laser carries across landscapes and reloads carried (board #205)", () => {
  /* Placed laser on Meadow -> switch to Canyon: carried at its level,
     count preserved, re-placeable free; switching again loses nothing. */
  const state = { landscape: "meadow", running: false, over: false, carried: [],
    stations: [{ type: "laser", col: 0, row: 0, level: 4,
                 invested: g.investedFor("laser", 4) },
               { type: "blaster", col: 1, row: 0, level: 1, invested: 50 }] };
  const next = g.switchLandscape(state, "canyon");
  assert.deepEqual(next.carried.map(s => `${s.type}:${s.level}`),
    ["laser:4", "blaster:1"]);
  assert.equal(next.carried[0].invested, g.investedFor("laser", 4));
  assert.deepEqual(g.carriedGroups(next.carried)[1],
    { type: "laser", level: 4, count: 1, invested: g.investedFor("laser", 4) });
  const taken = g.takeCarried(next.carried, "laser", 4);
  assert.equal(taken.station.type, "laser");
  assert.equal(taken.carried.length, 1);
  const again = g.switchLandscape({ ...state, ...next }, "highlands");
  assert.deepEqual(again.carried, next.carried);
  /* Canyon save with a placed laser (0,0 is open on Canyon) plus a
     carried laser round-trips; invested derived for both. */
  const saved = { scrap: 9, lives: 20, wave: 3, score: 0, upgrades: [],
    landscape: "canyon",
    stations: [{ type: "laser", col: 0, row: 0, level: 1, invested: 120 }],
    carried: [{ type: "laser", level: 4, invested: g.investedFor("laser", 4) }] };
  const parsed = g.parseSave(g.serializeSave(saved));
  assert.equal(parsed.landscape, "canyon");
  assert.deepEqual(parsed.stations.map(s => s.type), ["laser"]);
  assert.deepEqual(parsed.carried, saved.carried);
});

test("laser + fart gun together: hotkeys, carry and save (board #208)", () => {
  /* Fart gun merged first and keeps key 7; laser appended after it is 8;
     keys 1-6 unchanged (station order is the hotkey order). */
  assert.deepEqual(Object.keys(g.STATIONS),
    ["blaster", "frost", "cannon", "flame", "poison", "farm", "fart", "laser", "missile"]);
  /* Both placed on Meadow -> switch to Canyon: both carried at level,
     re-placeable free, and switching again loses neither. */
  const state = { landscape: "meadow", running: false, over: false, carried: [],
    stations: [{ type: "fart", col: 0, row: 0, level: 3,
                 invested: g.investedFor("fart", 3) },
               { type: "laser", col: 1, row: 0, level: 4,
                 invested: g.investedFor("laser", 4) }] };
  const next = g.switchLandscape(state, "canyon");
  assert.deepEqual(next.carried.map(s => `${s.type}:${s.level}`),
    ["fart:3", "laser:4"]);
  const takenFart = g.takeCarried(next.carried, "fart", 3);
  assert.equal(takenFart.station.type, "fart");
  const takenLaser = g.takeCarried(takenFart.carried, "laser", 4);
  assert.equal(takenLaser.station.type, "laser");
  assert.equal(takenLaser.carried.length, 0);
  const again = g.switchLandscape({ ...state, ...next }, "highlands");
  assert.deepEqual(again.carried, next.carried);
  /* A save holding both types, placed and carried, round-trips. */
  const saved = { scrap: 9, lives: 20, wave: 3, score: 0, upgrades: [],
    landscape: "canyon",
    stations: [{ type: "fart", col: 0, row: 0, level: 1, invested: 95 },
               { type: "laser", col: 1, row: 0, level: 1, invested: 120 }],
    carried: [{ type: "fart", level: 3, invested: g.investedFor("fart", 3) },
              { type: "laser", level: 4, invested: g.investedFor("laser", 4) }] };
  const parsed = g.parseSave(g.serializeSave(saved));
  assert.deepEqual(parsed.stations.map(s => s.type), ["fart", "laser"]);
  assert.deepEqual(parsed.carried, saved.carried);
});

test("missile launcher: longest range, slow heavy splash, scales to 10 (board #188)", () => {
  const l1 = g.stationStats("missile", 1), l10 = g.stationStats("missile", 10);
  const cannon = g.stationStats("cannon", 1);
  assert.equal(g.STATIONS.missile.cost, 150);
  assert.deepEqual([l1.range, l1.damage, l1.rate, l1.splash, l1.projectileSpeed],
    [260, 80, 0.3, 80, 220]);
  /* Longest range of any station, slowest fire rate of any attacker,
     heaviest single hit and widest splash -- vs Cannon (172 range,
     36 dmg, 0.55/s, 64 splash, 110 scrap) it buys coverage and burst
     at worse sustained damage per scrap (0.16 vs 0.18) and a slower
     projectile, so travel time and overkill are its costs. */
  for (const type of Object.keys(g.STATIONS))
    if (type !== "missile")
      assert.ok(l1.range > g.stationStats(type, 1).range, type);
  assert.ok(l1.rate < cannon.rate && l1.damage > cannon.damage);
  assert.ok(l1.splash > cannon.splash && l1.projectileSpeed < cannon.projectileSpeed);
  assert.ok(l1.damage * l1.rate / g.STATIONS.missile.cost <
    cannon.damage * cannon.rate / g.STATIONS.cannon.cost);
  /* Appended after the laser: hotkeys 1-8 unchanged, missile is 9. */
  assert.equal(Object.keys(g.STATIONS).indexOf("missile"), 8);
  /* Generic level scaling to 10, like every station. */
  assert.equal(l10.damage, 5498);
  assert.equal(l10.range, 398);
  assert.equal(l10.splash, 160);
  assert.ok(l10.rate > l1.rate);
  assert.equal(g.upgradeCost("missile", 10), null);
  assert.match(g.nextLevelSummary("missile", 1),
    /missile 128 dmg · splash 92 \(half at edge\) · range 283 · 0\.34\/s/);
  assert.equal(g.nextLevelSummary("missile", 10), null);
  /* Generic globals apply through the shared fields; station-specific
     ones for other stations do not leak in. */
  assert.equal(g.stationStats("missile", 1, ["heavyCaliber"]).damage, 112);
  assert.ok(g.stationStats("missile", 1, ["rapidCycling"]).rate > l1.rate);
  assert.equal(g.stationStats("missile", 1, ["longBarrels"]).range, 325);
  assert.equal(g.stationStats("missile", 1, ["clusterShells"]).splash, 140);
  assert.equal(g.stationStats("missile", 1, ["acceleratedRounds"]).projectileSpeed, 440);
  assert.equal(g.buildCost("missile", ["efficientAssembly"]), 120);
  assert.equal(g.stationStats("missile", 1, ["napalm"]).damage, 80);
  assert.equal(g.stationStats("missile", 1, ["corrosivePools"]).damage, 80);
  assert.equal(g.stationStats("missile", 1, ["deepFreeze"]).damage, 80);
});

test("missile homing step clamps; splash falls off to half at edge (board #188)", () => {
  /* Ordinary substep: moves speed*dt toward the target point. */
  assert.deepEqual(g.homingStep(0, 0, 100, 0, 220, 0.05),
    { x: 11, y: 0, arrived: false });
  /* No tunneling at any dt: a huge step (unsubstepped 128x, a hitch)
     arrives exactly on the target point, never past it. */
  assert.deepEqual(g.homingStep(0, 0, 100, 0, 220, 10),
    { x: 100, y: 0, arrived: true });
  assert.deepEqual(g.homingStep(0, 0, 30, 40, 440, 5),
    { x: 30, y: 40, arrived: true });
  /* Arrival radius: within 6px counts as arrived even at tiny dt. */
  assert.deepEqual(g.homingStep(0, 0, 5, 0, 220, 0.001),
    { x: 5, y: 0, arrived: true });
  /* Diagonal steps travel exactly speed*dt and stay on the line. */
  const diag = g.homingStep(0, 0, 300, 400, 220, 0.05);
  assert.equal(diag.arrived, false);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 11) < 1e-9);
  /* Splash falloff: full at center, 3/4 halfway, half at the edge
     (splash + enemy radius), zero outside. */
  const st = g.stationStats("missile", 1);
  assert.equal(g.missileSplashDamage(st, 0), 80);
  assert.equal(g.missileSplashDamage(st, 40), 60);
  assert.equal(g.missileSplashDamage(st, 80), 40);
  assert.equal(g.missileSplashDamage(st, 81), 0);
  assert.equal(g.missileSplashDamage(st, 96, 16), 40);
  assert.equal(g.missileSplashDamage(st, 97, 16), 0);
  assert.equal(g.missileSplashDamage(g.stationStats("blaster", 1), 0), 0);
});

test("missile saves round-trip placed + carried; old saves load (board #188)", () => {
  const state = { scrap: 70, lives: 20, wave: 7, score: 123, upgrades: [],
    landscape: "meadow",
    stations: [{ type: "missile", col: 0, row: 0, level: 10, invested: 1 }],
    carried: [{ type: "missile", level: 3, invested: 1 }] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.equal(parsed.stations[0].type, "missile");
  assert.equal(parsed.stations[0].level, 10);
  assert.equal(parsed.stations[0].invested, g.investedFor("missile", 10)); // derived
  assert.deepEqual(parsed.carried,
    [{ type: "missile", level: 3, invested: g.investedFor("missile", 3) }]);
  /* Carries across a landscape switch and re-places free at its level. */
  const next = g.switchLandscape({ landscape: "meadow", running: false,
    over: false, carried: [],
    stations: [{ type: "missile", col: 0, row: 0, level: 5,
                 invested: g.investedFor("missile", 5) }] }, "canyon");
  assert.deepEqual(next.carried.map(s => `${s.type}:${s.level}`), ["missile:5"]);
  assert.equal(g.takeCarried(next.carried, "missile", 5).station.type, "missile");
  /* A save from before the missile existed loads unchanged, and
     prototype/near-miss types are still rejected. */
  const old = JSON.stringify({ v: 1, scrap: 10, lives: 20, wave: 3, score: 5,
    stations: [{ type: "cannon", col: 0, row: 0, level: 3, invested: 999 }] });
  assert.equal(g.parseSave(old).stations[0].type, "cannon");
  const bad = (type) => g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 20,
    wave: 0, score: 0, stations: [{ type, col: 0, row: 0, level: 1 }] }));
  assert.equal(bad("constructor"), null);
  assert.equal(bad("missile "), null);
  assert.equal(bad("missiles"), null);
});

test("bulwark: armored invader from wave 6, armor shaves direct hits only (board #184)", () => {
  /* Introduction and mix share: none before wave 6, then every 16th
     regular (offset 5, never a brute slot), counts unchanged. */
  for (const w of [1, 2, 3, 4, 5])
    assert.ok(!g.waveSpec(w).kinds.includes("bulwark"), `wave ${w}`);
  const count = (w, k) => g.waveSpec(w).kinds.filter(x => x === k).length;
  assert.equal(count(6, "bulwark"), 2);
  assert.equal(count(10, "bulwark"), 2);
  assert.equal(count(20, "bulwark"), 4);
  assert.equal(count(50, "bulwark"), 5);
  assert.equal(g.waveSpec(6).kinds.length, 28);
  assert.equal(g.waveSpec(20).kinds.length, 62); // boss count unchanged
  assert.equal(count(20, "boss"), 1);
  /* Stats at introduction: tougher than a grunt, softer than a brute,
     leak 2, armor 7 at wave 6 scaling with sqrt of the HP scale. */
  const b6 = g.enemyStats("bulwark", 6);
  assert.equal(b6.hp, 273);
  assert.ok(b6.hp > g.enemyStats("grunt", 6).hp);
  assert.ok(b6.hp < g.enemyStats("brute", 6).hp);
  assert.equal(b6.leak, 2);
  assert.equal(b6.armor, 7);
  assert.equal(g.enemyStats("bulwark", 20).armor, 18);
  assert.equal(g.enemyStats("bulwark", 50).armor, 48);
  assert.ok(!g.enemyStats("grunt", 20).armor);
  /* Armor vs direct hits: chip damage is blunted to a minimum of 1,
     heavy hits punch through; non-direct damage bypasses entirely
     (burn/poison/gas ticks, laser beam, discharge arc). */
  assert.equal(g.armoredDamage(9, b6, true), 2);   // level-1 Blaster
  assert.equal(g.armoredDamage(3, b6, true), 1);   // Frost / flame tick
  assert.equal(g.armoredDamage(36, b6, true), 29); // level-1 Cannon
  assert.equal(g.armoredDamage(80, b6, true), 73); // level-1 Missile center
  assert.equal(g.armoredDamage(9, b6, false), 9);  // DoT / beam bypass
  assert.equal(g.armoredDamage(0.5, b6, true), 0.5); // never amplified
  assert.equal(g.armoredDamage(9, g.enemyStats("grunt", 6), true), 9);
  /* Crits apply before armor, so they help punch through. */
  const crit = g.modifiedDamage(9, { ...b6, maxHp: b6.hp, slowTimer: 0,
    burnTimer: 0, poisonTimer: 0 }, ["luckyShells"], { direct: true, roll: 0 });
  assert.equal(g.armoredDamage(crit, b6, true), 20);
  /* Slow applies in full (no slow resistance), and effects keep the
     stronger-wins rule -- armor does not touch applyEffect. */
  const e = { ...b6, slowFactor: 1, slowTimer: 0, burnDps: 0, burnTimer: 0,
              poisonDps: 0, poisonTimer: 0 };
  g.applyEffect(e, { slowFactor: 0.52, slowSeconds: 1.5 });
  assert.equal(e.slowFactor, 0.52);
  g.applyEffect(e, { burnDps: 6, burnSeconds: 2 });
  g.applyEffect(e, { burnDps: 3, burnSeconds: 5 });
  assert.equal(e.burnDps, 6);
});

test("global upgrades have levels: pricier, stronger, capped (board #221)", () => {
  const rep = (id, n) => Array(n).fill(id);
  /* Every upgrade: max 5 (first ten) or 3 (second ten), level 1 costs
     more than the old one-time price, each level costs more than the
     last, MAX has no next price, and maxing costs many times the old
     price. Unknown ids / bad levels price as null. */
  for (const [id, u] of Object.entries(g.UPGRADES)) {
    assert.ok(u.maxLevel === 5 || u.maxLevel === 3, id);
    const costs = [...Array(u.maxLevel)].map((_, l) => g.globalUpgradeCost(id, l));
    assert.ok(costs[0] > u.cost, `${id} level 1 pricier than old one-time`);
    for (let i = 1; i < costs.length; i++)
      assert.ok(costs[i] > costs[i - 1], `${id} level ${i + 1} escalates`);
    assert.equal(g.globalUpgradeCost(id, u.maxLevel), null, `${id} MAX`);
    assert.ok(g.globalUpgradeTotalCost(id) > u.cost * 5, `${id} max is a sink`);
    assert.ok(g.upgradeEffectText(id, 1) && g.upgradeEffectText(id, u.maxLevel), id);
  }
  assert.equal(g.globalUpgradeCost("heavyCaliber", 0), 190); // was 150 one-time
  assert.equal(g.globalUpgradeTotalCost("heavyCaliber"), 2970);
  assert.equal(g.globalUpgradeCost("nope", 0), null);
  assert.equal(g.globalUpgradeCost("constructor", 0), null);
  assert.equal(g.globalUpgradeCost("heavyCaliber", -1), null);
  assert.equal(g.upgradeLevel(["napalm", "napalm", "bountyBoard"], "napalm"), 2);
  assert.equal(g.upgradeLevel([], "napalm"), 0);
  assert.equal(g.upgradeLevel(["napalm"], "constructor"), 0);
  /* Level 1 is exactly the old effect; MAX is clearly stronger, on
     generic stat fields so laser/fart/missile inherit it too. */
  assert.equal(g.stationStats("blaster", 1, rep("heavyCaliber", 1)).damage, 13);
  assert.equal(g.stationStats("blaster", 1, rep("heavyCaliber", 5)).damage, 27);
  assert.ok(g.stationStats("laser", 1, rep("heavyCaliber", 5)).beamDps >
    g.stationStats("laser", 1, rep("heavyCaliber", 1)).beamDps);
  assert.ok(g.stationStats("missile", 1, rep("clusterShells", 5)).splash >
    g.stationStats("missile", 1, rep("clusterShells", 1)).splash);
  assert.ok(g.stationStats("fart", 1, rep("deepFreeze", 5)).slowSeconds >
    g.stationStats("fart", 1, rep("deepFreeze", 1)).slowSeconds);
  assert.ok(g.stationStats("blaster", 1, rep("rapidCycling", 5)).rate >
    g.stationStats("blaster", 1, rep("rapidCycling", 1)).rate);
  assert.ok(g.stationStats("farm", 1, rep("goldenHarvest", 5)).income >
    g.stationStats("farm", 1, rep("goldenHarvest", 1)).income);
  assert.equal(g.killReward(100, rep("bountyBoard", 1)), 140);
  assert.equal(g.killReward(100, rep("bountyBoard", 5)), 240);
  assert.equal(g.waveClearRepair(10, rep("shellMending", 5)), 20);
  assert.equal(g.maxLives(rep("reinforcedShell", 3)), 35);
  assert.equal(g.modifiedDamage(100, { hp: 100, maxHp: 100, boss: true },
    rep("giantSlayer", 3)), 325);
  assert.equal(g.modifiedDamage(10, { hp: 50, maxHp: 100 },
    rep("finishingBlow", 3)), 50);
  assert.equal(g.modifiedDamage(10, { hp: 100, maxHp: 100 },
    rep("luckyShells", 3), { direct: true, roll: 0.44 }), 50);
  assert.equal(g.dischargeDamage({ maxHp: 100 }, rep("staticDischarge", 3)), 45);
  assert.equal(g.interestPayout(100000, rep("scrapBank", 3)), 225);
  assert.equal(g.buildCost("cannon", rep("efficientAssembly", 3)), 66);
  assert.equal(g.sellValue(100, rep("salvageCrews", 3)), 98);
  /* Discount + salvage at MAX still cannot mint scrap. */
  const both = [...rep("efficientAssembly", 3), ...rep("salvageCrews", 3)];
  assert.ok(g.sellValue(g.investedFor("cannon", 10, both), both) <
    g.investedFor("cannon", 10, both));
  /* Effect text mirrors the formulas (sidebar current/next preview). */
  assert.match(g.upgradeEffectText("heavyCaliber", 5), /\+200% damage/);
  assert.match(g.upgradeEffectText("bountyBoard", 5), /\+140%/);
  assert.match(g.upgradeEffectText("salvageCrews", 3), /98%/);
});

test("leveled upgrades save/load; old saves become level 1 (board #221)", () => {
  /* Pre-level save: unique ids load as level 1 each, effect unchanged. */
  const old = g.parseSave(JSON.stringify({ v: 1, scrap: 0, lives: 25, wave: 9,
    score: 0, stations: [], upgrades: ["heavyCaliber", "reinforcedShell"] }));
  assert.equal(g.upgradeLevel(old.upgrades, "heavyCaliber"), 1);
  assert.equal(g.stationStats("blaster", 1, old.upgrades).damage, 13);
  /* Leveled save round-trips repeats; lives cap follows the level. */
  const state = { scrap: 0, lives: 35, wave: 9, score: 0, stations: [],
    upgrades: [...Array(5).fill("heavyCaliber"),
               ...Array(3).fill("reinforcedShell")] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed.upgrades, state.upgrades);
  assert.equal(parsed.lives, 35);
  const bad = (upgrades, lives = 20) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives, wave: 0, score: 0, stations: [], upgrades }));
  assert.equal(bad(Array(6).fill("heavyCaliber")), null);   // over max 5
  assert.equal(bad(Array(4).fill("luckyShells")), null);    // over max 3
  assert.equal(bad(["constructor", "constructor"]), null);  // prototype key
  assert.equal(bad(Array(3).fill("reinforcedShell"), 36), null); // lives over cap
  assert.ok(bad(Array(2).fill("reinforcedShell"), 30));     // cap at level 2
  /* Every upgrade at MAX is a valid save. */
  const allMax = Object.entries(g.UPGRADES)
    .flatMap(([id, u]) => Array(u.maxLevel).fill(id));
  assert.equal(bad(allMax, 35).upgrades.length, allMax.length);
});

test("header links to the GitHub repo, new tab, top-right in flow", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "style.css"), "utf8");
  const header = html.match(/<header>[\s\S]*?<\/header>/)[0];
  assert.match(header, /<a class="github-link" href="https:\/\/github\.com\/ivankaijuntse\/egg" target="_blank" rel="noopener noreferrer"/);
  assert.equal((html.match(/github\.com\/ivankaijuntse\/egg/g) || []).length, 1);
  // In-flow top-right: auto left margin, never an overlay on the board.
  const rule = css.match(/\.github-link \{[^}]*\}/)[0];
  assert.match(rule, /margin-left: auto/);
  assert.doesNotMatch(rule, /position:\s*(absolute|fixed)/);
});
