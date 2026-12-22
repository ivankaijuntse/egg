"use strict";
/* Invariant simulation checks (board #253).
 *
 * Deterministic, seeded, headless runs of representative waves through
 * the same pure helpers the browser game uses (waveSpec/enemyStats for
 * spawns, posAt/pathLengthFor for movement, stationStats/pickTarget/
 * laserTarget/tickTimer/homingStep/applyEffect/gasCloudEffect/
 * addGasCloud/modifiedDamage/armoredDamage/killReward and the
 * wave-clear economy helpers), stepped at the game's MAX_SUBSTEP in
 * the same order as update() in game.js. The browser loop itself is
 * DOM-guarded and not exported, so this harness mirrors its order and
 * arithmetic; if update() gains a mechanic, mirror it here.
 *
 * Invariants only -- deliberately NO balance thresholds: nothing here
 * asserts that a defense wins, that a wave pays a certain amount, or
 * that any number matches a snapshot, so balance changes cannot make
 * these tests cry wolf. What must hold for every seed/scenario:
 *   - no crash, and every numeric state field stays finite
 *     (no NaN/Infinity in state or economy);
 *   - scrap/score/wave kill scrap never go negative;
 *   - every wave terminates within a bounded number of steps, with
 *     every spawned invader accounted for (killed or leaked), or the
 *     game ends (lives <= 0) as the only other exit;
 *   - enemy distance stays on the path, hp never exceeds maxHp, slow
 *     factor stays in (0, 1] (so movement can never stall forever);
 *   - gas clouds stay within the per-gun cap;
 *   - scrap accounting closes exactly: kill scrap + wave-clear
 *     payouts (bonus, farm flat income + farm wave bonus, interest)
 *     is the whole scrap delta of a cleared wave;
 *   - a between-waves state round-trips through serializeSave/
 *     parseSave unchanged (when lives > 0; a lost game clears its
 *     save instead, so there is nothing to round-trip then).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../game.js");

const DT = g.MAX_SUBSTEP; /* same substep the frame loop caps at */
/* 30,000 steps = 1,500 simulated seconds: far beyond the slowest
   possible crossing (longest path, slowest invader, strongest slow)
   plus the longest spawn span, so hitting it means a real stall. */
const MAX_STEPS = 30000;

/* mulberry32: tiny deterministic PRNG, so a failure reproduces from
   the seed printed in the assertion message. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertFiniteState(S, label) {
  const fail = msg => assert.fail(`${label}: ${msg}`);
  for (const field of ["scrap", "lives", "score", "waveKillScrap", "time"])
    if (!Number.isFinite(S[field])) fail(`${field} finite, got ${S[field]}`);
  if (S.scrap < 0) fail(`scrap never negative, got ${S.scrap}`);
  if (S.score < 0) fail(`score never negative, got ${S.score}`);
  if (S.waveKillScrap < 0)
    fail(`wave kill scrap never negative, got ${S.waveKillScrap}`);
  const pathLength = g.pathLengthFor(S.landscape);
  for (const e of S.enemies) {
    for (const field of ["hp", "maxHp", "dist", "x", "y", "speed", "slowFactor"])
      if (!Number.isFinite(e[field]))
        fail(`enemy ${e.kind} ${field} finite, got ${e[field]}`);
    if (e.hp > e.maxHp) fail(`enemy hp ${e.hp} <= maxHp ${e.maxHp}`);
    if (e.dist < 0 || e.dist > pathLength)
      fail(`enemy dist ${e.dist} on path of length ${pathLength}`);
    if (!(e.slowFactor > 0 && e.slowFactor <= 1))
      fail(`slowFactor in (0, 1], got ${e.slowFactor}`);
  }
  for (const s of S.stations)
    if (!Number.isFinite(s.cooldown))
      fail(`station cooldown finite, got ${s.cooldown}`);
  for (const p of S.projectiles)
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y))
      fail(`projectile position finite, got ${p.x},${p.y}`);
  const fartGuns = S.stations.filter(s => s.type === "fart").length;
  if (S.clouds.length > 2 * fartGuns)
    fail(`gas clouds ${S.clouds.length} within per-gun cap for ${fartGuns} guns`);
}

/* Mirror of damage() in the browser game, with the crit roll taken
   from the seeded rng instead of Math.random. */
function makeDamage(S, rand, tally) {
  function damage(enemy, amount, source, opts = {}) {
    if (enemy.hp <= 0) return;
    const direct = opts.direct !== undefined ? opts.direct
      : !!source && amount > 0;
    enemy.hp -= opts.discharge ? amount
      : g.armoredDamage(
          g.modifiedDamage(amount, enemy, S.upgrades,
            { direct, roll: rand() }),
          enemy, direct);
    g.applyEffect(enemy, source);
    if (enemy.hp <= 0 && !enemy.counted) {
      enemy.counted = true;
      tally.kills++;
      const reward = g.killReward(enemy.reward, S.upgrades);
      assert.ok(Number.isFinite(reward) && reward >= 0,
        `kill reward finite and non-negative, got ${reward}`);
      S.scrap += reward;
      S.waveKillScrap += reward;
      S.score += reward * 10 + S.wave;
      const arc = opts.discharge ? 0 : g.dischargeDamage(enemy, S.upgrades);
      const arcTarget = arc ? g.chainTarget(S.enemies, enemy) : null;
      if (arcTarget) damage(arcTarget, arc, null, { discharge: true });
    }
  }
  return damage;
}

/* Run one wave to completion (or game over) at fixed DT, mirroring
   update()'s order: spawn, pools, gas, effects/movement/leaks,
   stations, projectiles, wave-clear economy. Returns the tally. */
function simulateWave(S, rand, label) {
  const spec = g.waveSpec(S.wave);
  const queue = [...spec.kinds];
  const tally = { spawned: 0, kills: 0, leaks: 0, steps: 0, cleared: false };
  const damage = makeDamage(S, rand, tally);
  const scrapAtStart = S.scrap;
  S.waveKillScrap = 0;
  let spawnTimer = 0;

  while (queue.length || S.enemies.length) {
    assert.ok(tally.steps < MAX_STEPS,
      `${label}: wave ${S.wave} terminates within ${MAX_STEPS} steps ` +
      `(queue ${queue.length}, enemies ${S.enemies.length})`);
    tally.steps++;
    S.time += DT;

    if (queue.length) {
      const spawn = g.tickTimer(spawnTimer, DT, spec.interval, true);
      spawnTimer = spawn.timer;
      if (spawn.fire) {
        const kind = queue.shift();
        const st = g.enemyStats(kind, S.wave);
        S.enemies.push({ ...st, maxHp: st.hp, dist: 0, x: 0, y: 0, angle: 0,
          slowFactor: 1, slowTimer: 0, burnDps: 0, burnTimer: 0,
          poisonDps: 0, poisonTimer: 0 });
        tally.spawned++;
      }
    }

    for (const pool of S.pools) {
      pool.life -= DT;
      for (const e of S.enemies) {
        if (e.hp <= 0) continue;
        const dx = e.x - pool.x, dy = e.y - pool.y;
        const reach = pool.radius + e.radius;
        if (dx * dx + dy * dy <= reach * reach) damage(e, 0, pool.stats);
      }
    }
    S.pools = S.pools.filter(p => p.life > 0);

    for (const cloud of S.clouds) cloud.life -= DT;
    S.clouds = S.clouds.filter(c => c.life > 0);
    for (const e of S.enemies) {
      const gas = g.gasCloudEffect(e, S.clouds);
      if (gas) damage(e, gas.gasDps * DT, gas, { direct: false });
    }

    for (const e of S.enemies) {
      if (e.slowTimer > 0) { e.slowTimer -= DT; if (e.slowTimer <= 0) e.slowFactor = 1; }
      if (e.burnTimer > 0) { e.burnTimer -= DT; damage(e, e.burnDps * DT); if (e.burnTimer <= 0) e.burnDps = 0; }
      if (e.poisonTimer > 0) { e.poisonTimer -= DT; damage(e, e.poisonDps * DT); if (e.poisonTimer <= 0) e.poisonDps = 0; }
      if (e.hp <= 0) continue;
      e.dist += e.speed * e.slowFactor * DT;
      const p = g.posAt(e.dist, S.landscape);
      e.x = p.x; e.y = p.y; e.angle = p.angle;
      if (e.dist >= g.pathLengthFor(S.landscape) && e.hp > 0) {
        e.hp = 0; e.leaked = true; e.counted = true;
        tally.leaks++;
        S.lives -= e.leak;
        if (S.lives <= 0) S.over = true;
      }
    }
    S.enemies = S.enemies.filter(e => e.hp > 0);
    if (S.over) break; /* the browser game stops the wave here */

    for (const s of S.stations) {
      const st = g.stationStats(s.type, s.level, S.upgrades);
      if (st.income) continue; /* farms pay on wave clear */
      if (st.beamDps) {
        const lock = g.laserTarget(s.beamTarget, S.enemies, s.x, s.y, st.range);
        if (lock !== s.beamTarget) s.lockSeconds = 0;
        s.beamTarget = lock;
        if (lock) {
          s.angle = Math.atan2(lock.y - s.y, lock.x - s.x);
          damage(lock, g.laserBeamDamage(st, s.lockSeconds || 0, DT));
          s.lockSeconds = (s.lockSeconds || 0) + DT;
        }
        continue;
      }
      const target = g.pickTarget(S.enemies, s.x, s.y, st.range);
      const tick = g.tickTimer(s.cooldown, DT, 1 / st.rate, !!target);
      s.cooldown = tick.timer;
      if (!target || !tick.fire) continue;
      s.angle = Math.atan2(target.y - s.y, target.x - s.x);
      if (st.cone) {
        for (const e of [...S.enemies])
          if (e.hp > 0 && g.inFlameCone(s.x, s.y, s.angle, e.x, e.y, st.range + e.radius, st.cone))
            damage(e, st.damage, st);
      } else if (st.gasDps) {
        S.projectiles.push({ x: s.x, y: s.y, tx: target.x, ty: target.y, target: null,
          stats: st, speed: st.projectileSpeed, owner: s });
      } else if (st.poisonDps) {
        S.projectiles.push({ x: s.x, y: s.y, tx: target.x, ty: target.y, target: null,
          stats: st, speed: st.projectileSpeed });
      } else {
        S.projectiles.push({ x: s.x + Math.cos(s.angle) * 18,
          y: s.y + Math.sin(s.angle) * 18,
          tx: target.x, ty: target.y, target, stats: st, speed: st.projectileSpeed });
      }
    }
    S.enemies = S.enemies.filter(e => e.hp > 0);

    for (const p of S.projectiles) {
      if (p.target && p.target.hp > 0) { p.tx = p.target.x; p.ty = p.target.y; }
      const next = g.homingStep(p.x, p.y, p.tx, p.ty, p.speed, DT);
      p.x = next.x; p.y = next.y;
      if (!next.arrived) continue;
      p.done = true;
      if (p.stats.cloudRadius) {
        S.clouds = g.addGasCloud(S.clouds, { x: p.tx, y: p.ty,
          radius: p.stats.cloudRadius, life: p.stats.cloudSeconds,
          stats: p.stats, owner: p.owner });
      } else if (p.stats.poolRadius) {
        S.pools.push({ x: p.tx, y: p.ty, radius: p.stats.poolRadius,
          life: p.stats.poolSeconds, stats: p.stats });
      } else if (p.stats.splash) {
        for (const e of [...S.enemies]) {
          const dist = Math.hypot(e.x - p.tx, e.y - p.ty);
          if (dist <= p.stats.splash + e.radius)
            damage(e, p.stats.missile
              ? g.missileSplashDamage(p.stats, dist, e.radius)
              : p.stats.damage, p.stats);
        }
      } else if (p.target && p.target.hp > 0) {
        damage(p.target, p.stats.damage, p.stats);
      }
    }
    S.projectiles = S.projectiles.filter(p => !p.done);
    S.enemies = S.enemies.filter(e => e.hp > 0);

    assertFiniteState(S, `${label} wave ${S.wave} step ${tally.steps}`);
  }

  assert.ok(tally.spawned <= spec.kinds.length,
    `${label}: spawned ${tally.spawned} <= wave size ${spec.kinds.length}`);
  if (!S.over) {
    tally.cleared = true;
    assert.equal(tally.spawned, spec.kinds.length,
      `${label}: cleared wave spawned the whole wave`);
    assert.equal(tally.kills + tally.leaks, tally.spawned,
      `${label}: every invader killed or leaked ` +
      `(${tally.kills} + ${tally.leaks} = ${tally.spawned})`);
    /* Wave-clear economy, in the browser game's order: interest on
       scrap held at the clear, then bonus + farm payouts. */
    const interest = g.interestPayout(S.scrap, S.upgrades);
    const payout = g.waveBonus(S.wave) + g.farmIncome(S.stations, S.upgrades) +
      g.farmWaveBonus(S.stations, S.waveKillScrap) + interest;
    for (const amount of [interest, payout])
      assert.ok(Number.isFinite(amount) && amount >= 0,
        `${label}: wave-clear payout finite and non-negative, got ${amount}`);
    S.scrap += payout;
    S.lives = g.waveClearRepair(S.lives, S.upgrades);
    assert.equal(S.scrap - scrapAtStart, S.waveKillScrap + payout,
      `${label}: scrap accounting closes for wave ${S.wave}`);
  }
  assertFiniteState(S, `${label} wave ${S.wave} end`);
  return tally;
}

/* A between-waves state must survive serializeSave/parseSave with
   every field intact. Only meaningful while the game is alive: a
   lost game clears its save, and parseSave rightly rejects
   lives <= 0. */
function assertSaveRoundTrip(S, label) {
  if (S.lives <= 0) return;
  const parsed = g.parseSave(g.serializeSave(S));
  assert.ok(parsed, `${label}: save parses back`);
  assert.equal(parsed.scrap, S.scrap, `${label}: scrap round-trips`);
  assert.equal(parsed.lives, S.lives, `${label}: lives round-trip`);
  assert.equal(parsed.wave, S.wave, `${label}: wave round-trips`);
  assert.equal(parsed.score, S.score, `${label}: score round-trips`);
  assert.equal(parsed.landscape, S.landscape, `${label}: landscape round-trips`);
  assert.deepEqual(
    parsed.stations.map(s => [s.type, s.col, s.row, s.level, s.invested]),
    S.stations.map(s => [s.type, s.col, s.row, s.level, s.invested]),
    `${label}: stations round-trip`);
  assert.deepEqual(
    parsed.carried.map(s => [s.type, s.level, s.invested]),
    (S.carried || []).map(s => [s.type, s.level, s.invested]),
    `${label}: carried stations round-trip`);
  assert.deepEqual(parsed.upgrades, S.upgrades, `${label}: upgrades round-trip`);
}

function freshState({ landscape = g.DEFAULT_LANDSCAPE, upgrades = [],
                      scrap = 180, lives = 20 } = {}) {
  return { scrap, lives, wave: 0, score: 0, over: false, landscape,
    stations: [], carried: [], enemies: [], projectiles: [], pools: [],
    clouds: [], upgrades: [...upgrades], waveKillScrap: 0, time: 0 };
}

/* Place `count` stations of cycling types on seeded-random placeable
   tiles at seeded-random levels, paying the real invested cost.
   Purchases only happen when affordable, as the build UI enforces,
   so scrap can never go negative here either. */
function buildSeededDefense(S, rand, count, label) {
  const types = Object.keys(g.STATIONS);
  const tiles = [];
  for (let col = 0; col < g.COLS; col++)
    for (let row = 0; row < g.ROWS; row++)
      if (g.canPlaceTile(col, row, new Set(), S.landscape)) tiles.push([col, row]);
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  const occupied = new Set(S.stations.map(s => `${s.col},${s.row}`));
  let placed = 0;
  for (const [col, row] of tiles) {
    if (placed >= count) break;
    if (occupied.has(`${col},${row}`)) continue;
    const type = types[placed % types.length];
    const level = 1 + Math.floor(rand() * g.MAX_LEVEL);
    const cost = g.investedFor(type, level, S.upgrades);
    if (cost > S.scrap) continue;
    S.scrap -= cost;
    occupied.add(`${col},${row}`);
    S.stations.push({ type, col, row, level, invested: cost,
      x: (col + 0.5) * g.TILE, y: (row + 0.5) * g.TILE,
      cooldown: 0, angle: -Math.PI / 2, beamTarget: null, lockSeconds: 0 });
    placed++;
    assert.ok(S.scrap >= 0, `${label}: scrap non-negative after building`);
  }
  return placed;
}

const maxedUpgrades = () =>
  Object.entries(g.UPGRADES).flatMap(([id, u]) => Array(u.maxLevel).fill(id));

test("simulation: undefended waves terminate and end the game, invariants hold", () => {
  const S = freshState();
  const rand = rng(253001);
  let waves = 0;
  while (!S.over && waves < 10) {
    S.wave++;
    waves++;
    const tally = simulateWave(S, rand, "undefended");
    assert.ok(tally.cleared || S.over, "wave cleared or game over");
    assertSaveRoundTrip(S, "undefended");
  }
  assert.ok(S.over, "an undefended Egg eventually falls");
  assert.ok(S.lives <= 0, "game over only at lives <= 0");
});

test("simulation: seeded mixed defenses on every landscape, representative waves", () => {
  /* Waves chosen for composition coverage, not difficulty: first
     runners (2), brutes (3), boss (5), bulwarks (6), a mid wave (10),
     big boss (25). No assertion depends on who wins. */
  const waves = [1, 2, 3, 5, 6, 10, 25];
  const kindsSeen = new Set();
  for (const landscape of Object.keys(g.LANDSCAPES)) {
    for (const wave of waves) {
      const seed = 253000 + wave * 97 + landscape.length;
      const label = `${landscape} wave ${wave} seed ${seed}`;
      const rand = rng(seed);
      const upgrades = maxedUpgrades();
      const S = freshState({ landscape, upgrades, scrap: 1000000,
        lives: g.maxLives(upgrades) });
      S.wave = wave;
      const placed = buildSeededDefense(S, rand, 27, label);
      assert.ok(placed >= Object.keys(g.STATIONS).length,
        `${label}: every station type fielded (${placed} placed)`);
      for (const kind of g.waveSpec(wave).kinds) kindsSeen.add(kind);
      const tally = simulateWave(S, rand, label);
      assert.ok(tally.cleared || S.over, `${label}: cleared or game over`);
      assertSaveRoundTrip(S, label);
    }
  }
  for (const kind of Object.keys(g.ENEMIES))
    assert.ok(kindsSeen.has(kind), `scenarios cover enemy kind ${kind}`);
});

test("simulation: same seed reproduces the same run exactly", () => {
  const run = () => {
    const rand = rng(424242);
    const upgrades = maxedUpgrades();
    const S = freshState({ landscape: "canyon", upgrades, scrap: 1000000,
      lives: g.maxLives(upgrades) });
    buildSeededDefense(S, rand, 27, "determinism");
    const summaries = [];
    for (const wave of [5, 6, 10]) {
      S.wave = wave;
      const tally = simulateWave(S, rand, "determinism");
      summaries.push({ ...tally, scrap: S.scrap, lives: S.lives, score: S.score });
      if (S.over) break;
    }
    return summaries;
  };
  assert.deepEqual(run(), run(), "seeded runs are deterministic");
});

test("simulation: seeded build/upgrade/sell economy never breaks scrap or saves", () => {
  const rand = rng(777001);
  const upgrades = maxedUpgrades();
  const S = freshState({ upgrades, scrap: 5000, lives: g.maxLives(upgrades) });
  const types = Object.keys(g.STATIONS);
  for (let action = 0; action < 300; action++) {
    const roll = rand();
    if (roll < 0.45) {
      /* Build on a random placeable tile if affordable. */
      const col = Math.floor(rand() * g.COLS), row = Math.floor(rand() * g.ROWS);
      const type = types[Math.floor(rand() * types.length)];
      const occupied = new Set(S.stations.map(s => `${s.col},${s.row}`));
      const cost = g.buildCost(type, S.upgrades);
      if (g.canPlaceTile(col, row, occupied, S.landscape) && cost <= S.scrap) {
        S.scrap -= cost;
        S.stations.push({ type, col, row, level: 1,
          invested: g.investedFor(type, 1, S.upgrades),
          x: (col + 0.5) * g.TILE, y: (row + 0.5) * g.TILE,
          cooldown: 0, angle: 0, beamTarget: null, lockSeconds: 0 });
      }
    } else if (roll < 0.75 && S.stations.length) {
      const s = S.stations[Math.floor(rand() * S.stations.length)];
      const cost = g.upgradeCost(s.type, s.level, S.upgrades);
      if (cost !== null && cost <= S.scrap) {
        S.scrap -= cost;
        s.level++;
        s.invested = g.investedFor(s.type, s.level, S.upgrades);
      }
    } else if (S.stations.length) {
      const i = Math.floor(rand() * S.stations.length);
      const [sold] = S.stations.splice(i, 1);
      const value = g.sellValue(sold.invested, S.upgrades);
      assert.ok(Number.isFinite(value) && value >= 0 && value <= sold.invested,
        `sell value ${value} within [0, invested ${sold.invested}]`);
      S.scrap += value;
    }
    assert.ok(Number.isFinite(S.scrap) && S.scrap >= 0,
      `scrap finite and non-negative after action ${action}, got ${S.scrap}`);
    assert.ok(Number.isInteger(S.scrap),
      `scrap stays integral after action ${action}, got ${S.scrap}`);
    assertSaveRoundTrip(S, `economy action ${action}`);
  }
});

test("simulation: multi-wave seeded campaign keeps invariants between waves", () => {
  const rand = rng(90210);
  const upgrades = maxedUpgrades();
  const S = freshState({ landscape: "highlands", upgrades, scrap: 1000000,
    lives: g.maxLives(upgrades) });
  buildSeededDefense(S, rand, 27, "campaign");
  for (let wave = 1; wave <= 12 && !S.over; wave++) {
    S.wave = wave;
    const tally = simulateWave(S, rand, "campaign");
    assert.ok(tally.cleared || S.over, `campaign wave ${wave} resolved`);
    /* Between waves the save checkpoint must round-trip, and runtime
       leftovers (pools/clouds/projectiles) must stay finite/bounded
       even though the browser game carries them across the clear. */
    assertSaveRoundTrip(S, `campaign after wave ${wave}`);
    assertFiniteState(S, `campaign after wave ${wave}`);
  }
});
