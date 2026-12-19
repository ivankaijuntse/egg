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
  assert.ok(w20.interval >= 0.32 && w20.kinds.length <= 60);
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

test("station upgrades strengthen, cost more, and cap at level 3", () => {
  const l1 = g.stationStats("cannon", 1), l3 = g.stationStats("cannon", 3);
  assert.ok(l3.damage > l1.damage && l3.range > l1.range && l3.splash > l1.splash);
  assert.ok(g.upgradeCost("cannon", 2) > g.upgradeCost("cannon", 1));
  assert.equal(g.upgradeCost("cannon", 3), null);
  assert.equal(g.sellValue(100), 70);
  assert.ok(g.stationStats("frost", 2).slowSeconds > g.stationStats("frost", 1).slowSeconds);
});

test("speed cycles 1-2-4-8 and auto-wave delay is set", () => {
  assert.deepEqual(g.SPEEDS, [1, 2, 4, 8]);
  assert.equal(g.nextSpeed(1), 2);
  assert.equal(g.nextSpeed(2), 4);
  assert.equal(g.nextSpeed(4), 8);
  assert.equal(g.nextSpeed(8), 1);
  assert.ok(g.AUTO_WAVE_DELAY > 0);
});

test("save round-trips and rejects invalid saves", () => {
  const state = { scrap: 321, lives: 17, wave: 9, score: 12345, stations: [
    { type: "blaster", col: 2, row: 1, level: 2, invested: 95, x: 150, y: 90 },
    { type: "cannon", col: 6, row: 6, level: 1, invested: 110 },
  ] };
  const parsed = g.parseSave(g.serializeSave(state));
  assert.deepEqual(parsed, { scrap: 321, lives: 17, wave: 9, score: 12345, stations: [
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
    assert.equal(g.upgradeCost(type, 3), null);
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
    for (let level = 1; level <= 3; level++)
      assert.ok(Number.isFinite(g.investedFor(type, level)), `${type} ${level}`);
});
