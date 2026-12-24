'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Battle = require('./battle.js');

function attackCommands(state) {
  const target = state.enemies.findIndex((e) => e.alive);
  return state.heroes.map(() => ({ action: 'attack', target }));
}

function defendCommands() {
  return Array.from({ length: 4 }, () => ({ action: 'defend' }));
}

function run(seed, commandsFor, maxRounds = 100) {
  const state = Battle.create(seed);
  for (let i = 0; i < maxRounds && state.status === 'active'; i++) {
    Battle.step(state, commandsFor(state));
  }
  return state;
}

test('create exposes the global and CommonJS APIs with the Milestone 1 shape', () => {
  assert.equal(globalThis.Battle, Battle);
  const state = Battle.create(42);
  assert.deepEqual(state.heroes.map((h) => h.name), ['Aldric', 'Mira', 'Orin', 'Rowan']);
  assert.equal(state.heroes.length, 4);
  assert.equal(state.enemies.length, 3);
  assert.deepEqual(state.log, []);
  assert.equal(state.status, 'active');
  assert.equal(state.gold, 0);
  assert.equal(state.xp, 0);
  assert.equal(state.heroes[0].hp, 40);
  assert.equal(state.heroes[1].mp, 20);
  assert.equal(state.heroes[2].mp, 30);
});

test('basic attacks win a seeded fight and pay rewards exactly once', () => {
  const state = run(42, attackCommands);
  assert.equal(state.status, 'victory');
  assert.equal(state.round, 4);
  assert.equal(state.xp, 27);
  assert.equal(state.gold, 13);
  assert.equal(state.rewardsPaid, true);
  assert.ok(state.enemies.every((e) => !e.alive));
  assert.ok(state.heroes.some((h) => h.alive));
  assert.ok(state.log.every((line) => typeof line === 'string'));

  const snapshot = JSON.stringify(state);
  Battle.step(state, attackCommands(state));
  Battle.step(state, []);
  assert.equal(JSON.stringify(state), snapshot);
  assert.equal(state.gold, 13);
  assert.equal(state.xp, 27);
});

test('the same seed and inputs reproduce the same battle', () => {
  const a = run(12345, attackCommands);
  const b = run(12345, attackCommands);
  assert.deepEqual(b, a);
  assert.equal(a.status, 'victory');
});

test('a party that only defends loses without rewards', () => {
  const state = run(42, defendCommands, 200);
  assert.equal(state.status, 'defeat');
  assert.equal(state.round, 31);
  assert.ok(state.heroes.every((h) => !h.alive));
  assert.equal(state.xp, 0);
  assert.equal(state.gold, 0);
  assert.equal(state.rewardsPaid, false);
  assert.ok(!state.log.some((line) => line.startsWith('Victory')));

  const snapshot = JSON.stringify(state);
  Battle.step(state, attackCommands(state));
  assert.equal(JSON.stringify(state), snapshot);
});

test('defend, protect, and the three attack/heal skills work', () => {
  const guarded = Battle.create(7);
  Battle.step(guarded, defendCommands());
  assert.ok(guarded.heroes.every((h) => h.defending));
  assert.ok(guarded.log.includes('Aldric defends.'));

  const healed = Battle.create(7);
  healed.heroes[0].hp = 5;
  Battle.step(healed, [
    { action: 'defend' }, { action: 'skill', target: 0 },
    { action: 'defend' }, { action: 'defend' }
  ]);
  assert.equal(healed.heroes[1].mp, 14);
  assert.ok(healed.heroes[0].hp >= 21 && healed.heroes[0].hp <= 23);
  assert.ok(healed.log.some((line) => line.includes('casts Heal on Aldric, restoring 18 HP.')));

  const burned = Battle.create(7);
  Battle.step(burned, [
    { action: 'defend' }, { action: 'defend' },
    { action: 'skill', target: 0 }, { action: 'defend' }
  ]);
  assert.equal(burned.heroes[2].mp, 24);
  assert.equal(burned.enemies[0].alive, false);
  assert.ok(burned.log.includes('Orin casts Fire on Green Slime for 19 damage.'));

  const shot = Battle.create(7);
  Battle.step(shot, [
    { action: 'defend' }, { action: 'defend' },
    { action: 'defend' }, { action: 'skill', target: 1 }
  ]);
  assert.equal(shot.enemies[1].hp, 8);
  assert.equal(shot.log.filter((line) => line.includes('fires Double Shot at Wild Rat for 4 damage.')).length, 2);

  let protectedHit = null;
  for (let seed = 1; seed <= 100 && !protectedHit; seed++) {
    const state = Battle.create(seed);
    Battle.step(state, [
      { action: 'skill', target: 1 }, { action: 'defend' },
      { action: 'defend' }, { action: 'defend' }
    ]);
    if (state.log.some((line) => line.includes('but Aldric intercepts!'))) protectedHit = state;
  }
  assert.ok(protectedHit, 'some seed should send an enemy at protected Mira');
});

test('potions heal and are not consumed for invalid or full-HP targets', () => {
  const state = Battle.create(7);
  state.heroes[0].hp = 5;
  Battle.step(state, [
    { action: 'defend' }, { action: 'defend' },
    { action: 'potion', target: 0 }, { action: 'defend' }
  ]);
  assert.equal(state.potions, 2);
  assert.ok(state.heroes[0].hp > 5);
  assert.ok(state.log.some((line) => line.includes('uses a Potion on Aldric')));

  const dead = Battle.create(7);
  dead.heroes[1].alive = false;
  dead.heroes[1].hp = 0;
  Battle.step(dead, [
    { action: 'defend' }, { action: 'defend' },
    { action: 'potion', target: 1 }, { action: 'defend' }
  ]);
  assert.equal(dead.potions, 3);
  assert.ok(dead.log.some((line) => line.includes('cannot use a potion')));

  const full = Battle.create(7);
  Battle.step(full, [
    { action: 'defend' }, { action: 'defend' },
    { action: 'defend' }, { action: 'potion', target: 0 }
  ]);
  assert.equal(full.potions, 3);
});

test('invalid heal and skill targets do not spend MP or break the round', () => {
  const state = Battle.create(7);
  state.heroes[3].alive = false;
  state.heroes[3].hp = 0;
  Battle.step(state, [
    { action: 'defend' }, { action: 'skill', target: 3 },
    { action: 'defend' }, { action: 'defend' }
  ]);
  assert.equal(state.heroes[1].mp, 20);
  assert.ok(state.log.some((line) => line.includes('cannot heal that target')));
  assert.equal(state.status, 'active');
  assert.ok(state.enemies.every((e) => e.alive));
});

test('escape is seeded, gives no rewards, and ends the fight', () => {
  let escaped = null;
  for (let seed = 1; seed <= 50 && !escaped; seed++) {
    const state = Battle.create(seed);
    Battle.step(state, [
      { action: 'escape' }, { action: 'defend' },
      { action: 'defend' }, { action: 'defend' }
    ]);
    if (state.status === 'escaped') escaped = state;
  }
  assert.ok(escaped, 'some seed should allow escape');
  assert.equal(escaped.gold, 0);
  assert.equal(escaped.xp, 0);
  assert.equal(escaped.rewardsPaid, false);
  assert.ok(escaped.log.some((line) => line.includes('Escaped!')));

  const snapshot = JSON.stringify(escaped);
  Battle.step(escaped, attackCommands(escaped));
  assert.equal(JSON.stringify(escaped), snapshot);
});
