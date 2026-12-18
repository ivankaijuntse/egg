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

test("path position runs from spawn to the Egg", () => {
  const start = g.posAt(0), end = g.posAt(g.PATH_LENGTH);
  assert.ok(start.x < 0 && end.x > 900);
  assert.equal(Math.round(end.y), (8 + 0.5) * g.TILE);
  const mid = g.posAt(g.PATH_LENGTH / 2);
  assert.ok(mid.x >= 0 && mid.x <= g.COLS * g.TILE);
});
