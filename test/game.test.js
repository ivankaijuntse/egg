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

test("station upgrades strengthen, cost more, and cap at level 3", () => {
  const l1 = g.stationStats("cannon", 1), l3 = g.stationStats("cannon", 3);
  assert.ok(l3.damage > l1.damage && l3.range > l1.range && l3.splash > l1.splash);
  assert.ok(g.upgradeCost("cannon", 2) > g.upgradeCost("cannon", 1));
  assert.equal(g.upgradeCost("cannon", 3), null);
  assert.equal(g.sellValue(100), 70);
  assert.ok(g.stationStats("frost", 2).slowSeconds > g.stationStats("frost", 1).slowSeconds);
});

test("path position runs from spawn to the Egg", () => {
  const start = g.posAt(0), end = g.posAt(g.PATH_LENGTH);
  assert.ok(start.x < 0 && end.x > 900);
  assert.equal(Math.round(end.y), (8 + 0.5) * g.TILE);
  const mid = g.posAt(g.PATH_LENGTH / 2);
  assert.ok(mid.x >= 0 && mid.x <= g.COLS * g.TILE);
});
