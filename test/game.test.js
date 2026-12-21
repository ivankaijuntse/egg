"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../game.js");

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
  assert.ok(w20.interval >= 0.26 && w20.kinds.length <= 71); // 70 + boss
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
      const power = st.income || st.poisonDps || st.damage;
      const prevPower = prev.income || prev.poisonDps || prev.damage;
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

test("speed cycles 1-2-4-8-16-32-64 and auto-wave delay is set", () => {
  assert.deepEqual(g.SPEEDS, [1, 2, 4, 8, 16, 32, 64]);
  assert.equal(g.nextSpeed(1), 2);
  assert.equal(g.nextSpeed(2), 4);
  assert.equal(g.nextSpeed(4), 8);
  assert.equal(g.nextSpeed(8), 16);
  assert.equal(g.nextSpeed(16), 32);
  assert.equal(g.nextSpeed(32), 64);
  assert.equal(g.nextSpeed(64), 1);
  /* Persisted preferences: every listed speed (old saves included)
     is accepted by the SPEEDS.includes check on load. */
  for (const speed of [1, 2, 4, 8, 16, 32, 64])
    assert.ok(g.SPEEDS.includes(speed));
  assert.ok(g.AUTO_WAVE_DELAY > 0);
});

test("save round-trips and rejects invalid saves", () => {
  const state = { scrap: 321, lives: 17, wave: 9, score: 12345, stations: [
    { type: "blaster", col: 2, row: 1, level: 2, invested: 95, x: 150, y: 90 },
    { type: "cannon", col: 6, row: 6, level: 1, invested: 110 },
  ] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed, { scrap: 321, lives: 17, wave: 9, score: 12345, upgrades: [], stations: [
    { type: "blaster", col: 2, row: 1, level: 2, invested: 95 },
    { type: "cannon", col: 6, row: 6, level: 1, invested: 110 },
  ] });
  assert.equal(g.parseSave(null), null);
  assert.equal(g.parseSave("not json"), null);
  assert.equal(g.parseSave(JSON.stringify({ v: 99 })), null);
  const bad = (patch) => g.parseSave(JSON.stringify(
    { v: 1, scrap: 0, lives: 20, wave: 0, score: 0, stations: [], ...patch }));
  assert.equal(bad({ lives: 0 }), null); // dead run doesn't restore
  assert.equal(bad({ stations: [{ type: "laser", col: 0, row: 0, level: 1, invested: 1 }] }), null);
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
  /* Wave-5 boss unchanged; the cap binds from wave 30. */
  assert.equal(g.enemyStats("boss", 5).hp, 950);
  assert.equal(g.enemyStats("boss", 20).hp, 4667);
  assert.equal(g.enemyStats("boss", 45).hp, 13200); // half of big boss 50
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
  assert.equal(bad(["napalm", "napalm"]), null);    // duplicate
  assert.equal(bad("napalm"), null);               // not a list
  assert.equal(bad([42]), null);
  assert.ok(bad(Object.keys(g.UPGRADES)));          // all twenty is valid
});

test("difficulty curve steepens after wave 5, early waves unchanged", () => {
  /* Regular HP through wave 5 matches the old curve. */
  assert.equal(g.enemyStats("grunt", 1).hp, 34);
  assert.equal(g.enemyStats("grunt", 5).hp, 75);
  assert.equal(g.enemyStats("brute", 5).hp, 528);
  /* Steeper HP from early-mid game onward. */
  assert.equal(g.enemyStats("grunt", 10).hp, 145);
  assert.equal(g.enemyStats("grunt", 20).hp, 512);
  assert.equal(g.enemyStats("grunt", 30).hp, 1206);
  assert.equal(g.enemyStats("grunt", 50).hp, 3572);
  assert.equal(g.enemyStats("brute", 30).hp, 8513);
  /* Faster, more numerous, and better-paying waves. */
  assert.equal(g.enemyStats("grunt", 20).speed, 77);
  assert.equal(g.enemyStats("grunt", 30).speed, 88); // +70% cap
  assert.equal(g.waveSpec(20).kinds.length, 52); // 51 + boss
  assert.equal(g.waveSpec(50).kinds.length, 71); // 70 cap + big boss
  assert.ok(Math.abs(g.waveSpec(10).interval - 0.45) < 1e-9);
  assert.equal(g.waveSpec(20).interval, 0.26);
  assert.equal(g.enemyStats("grunt", 30).reward, 17);
  assert.equal(g.waveBonus(30), 110);
  /* Boss curves steepen too; first boss/big boss unchanged. */
  assert.equal(g.enemyStats("boss", 10).hp, 1615);
  assert.equal(g.enemyStats("bigboss", 25).hp, 12000);
  assert.equal(g.enemyStats("bigboss", 50).hp, 26400);
});

test("16x/64x substeps cap step size, never total simulated time", () => {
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
