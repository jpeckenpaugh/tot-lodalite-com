/* Lightweight Node checks for field/fight.js.
   Run: node field/fight.test.cjs */
'use strict';

global.window = global;
require('./rpg.js');
require('./ui.js');
require('./duel.js');
require('./foes.js');
require('./battletalk.js');
const AF = require('./fight.js');
const assert = require('assert');

const ctx = { fillStyle: '#000', fillRect: function () {} };

function fresh(level) {
  const g = window.RPG.newGame();
  if (level && level > 1) {
    g.xp = window.RPG.XP_TABLE[level - 1];
    window.RPG.recalc(g);
  }
  return g;
}

function advance(ui, limit) {
  let t = 0;
  let n = 0;
  while (ui.phase === 'resolve' && n++ < (limit || 4000)) {
    t += 0.08;
    AF.draw(ctx, t);
    if (n % 4 === 0) AF.input('a');
  }
  return t;
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

test('all 16 enemy ids resolve deterministically at level 7', function () {
  const ids = ['slime', 'blue', 'rat', 'bat', 'thorn', 'bear', 'crab', 'spirit',
    'scout', 'sentry', 'wisp', 'drone', 'crystal', 'construct', 'warden', 'tidekeeper'];
  ids.forEach(function (id) {
    const a = fresh(7);
    const b = fresh(7);
    const ra = AF.simulate(a, [id]);
    const rb = AF.simulate(b, [id]);
    assert.deepStrictEqual(ra, rb);
    assert.strictEqual(a.rng, b.rng);
    assert.deepStrictEqual(a.heroes.map(function (h) { return [h.hp, h.mp]; }),
      b.heroes.map(function (h) { return [h.hp, h.mp]; }));
    assert.deepStrictEqual(a.items, b.items);
    assert.ok(ra.status === 'victory' || ra.status === 'defeat' || ra.status === 'escaped');
    assert.strictEqual(typeof ra.xp, 'number');
    assert.strictEqual(typeof ra.gold, 'number');
    assert.ok(ra.drop === null || typeof ra.drop === 'string');
    assert.strictEqual(a.xp, window.RPG.XP_TABLE[6], 'fight must not award XP directly');
    assert.strictEqual(a.gold, 0, 'fight must not award gold directly');
  });
});

test('simulate wins an easy fight and loses the final fight at level 1', function () {
  const easy = fresh(1);
  const win = AF.simulate(easy, ['slime']);
  assert.strictEqual(win.status, 'victory');
  assert.ok(win.xp > 0 && win.gold > 0);
  assert.notStrictEqual(easy.rng, 12345);

  const weak = fresh(1);
  const loss = AF.simulate(weak, ['tidekeeper']);
  assert.deepStrictEqual(loss, { status: 'defeat', xp: 0, gold: 0, drop: null });
  assert.ok(weak.heroes.every(function (h) { return h.hp === 0; }));
});

test('level 7 party can finish the Tidekeeper through all phases', function () {
  const g = fresh(7);
  const r = AF.simulate(g, ['tidekeeper']);
  assert.strictEqual(r.status, 'victory');
  assert.strictEqual(r.xp, 224);
  assert.strictEqual(r.drop, null);
});

test('interactive four orders, review, animation and finish callback', function () {
  const g = fresh(1);
  let calls = 0;
  let result = null;
  const ui = AF.start(g, ['slime', 'rat'], function (r) {
    calls++;
    result = r;
  });
  AF.draw(ctx, 0);
  for (let i = 0; i < 4; i++) {
    AF.input('a'); // attack
    AF.input('a'); // first target
  }
  assert.strictEqual(ui.stage, 'review');
  // Change the last order: B edits the selected hero, A confirms attack again.
  AF.input('b');
  assert.strictEqual(ui.stage, 'menu');
  AF.input('a');
  AF.input('a');
  AF.input('a'); // commit
  assert.strictEqual(ui.phase, 'resolve');
  advance(ui);
  assert.strictEqual(ui.phase, 'result');
  assert.strictEqual(calls, 0);
  AF.input('a');
  assert.strictEqual(calls, 1);
  assert.ok(result && result.status === 'victory');
  AF.input('a');
  assert.strictEqual(calls, 1, 'finish callback must fire once');
  assert.ok(g.heroes.some(function (h) { return h.hp < h.maxHp; }) || result.status === 'victory');
});

test('Escape opens a confirmation that defaults to NO and can be cancelled', function () {
  const g = fresh(1);
  const ui = AF.start(g, ['bear'], function () {});
  AF.draw(ctx, 0);
  for (let i = 0; i < 6; i++) AF.input('down'); // ESCAPE row
  AF.input('a');
  assert.strictEqual(ui.stage, 'confirm');
  assert.strictEqual(ui.confirmChoice, 0);
  AF.input('a'); // default NO
  assert.strictEqual(ui.stage, 'menu');
  assert.strictEqual(ui.commands[0], null);
  AF.input('a'); // open confirm again
  AF.input('right');
  assert.strictEqual(ui.confirmChoice, 1);
  AF.input('b'); // cancel modal
  assert.strictEqual(ui.stage, 'menu');
});

test('Auto fills orders, runs rounds, and stops at a boss warning', function () {
  const g = fresh(7);
  const ui = AF.start(g, ['warden'], function () {});
  AF.draw(ctx, 0);
  assert.ok(ui.dialogue, 'Warden intro dialogue should start');
  assert.strictEqual(ui.dialogue.kind, 'intro');
  assert.strictEqual(ui.dialogue.lines.length, 3);
  assert.strictEqual(ui.dialogue.lines[0].speaker, 'warden');
  assert.strictEqual(ui.dialogue.lines[0].text, 'Halt. No one climbs until the beacon shines.');
  let pushes = 0;
  while (ui.dialogue) {
    AF.input('a');
    pushes++;
    assert.ok(pushes <= 10, 'Warden intro must advance via A');
  }
  assert.strictEqual(pushes, 3, 'all Warden intro lines must be confirmed');
  for (let i = 0; i < 5; i++) AF.input('down'); // AUTO row
  AF.input('a');
  assert.strictEqual(ui.stage, 'review');
  assert.strictEqual(ui.autoMode, true);
  AF.input('a'); // commit first auto round
  let t = 0;
  let guard = 0;
  let sawBeat = false;
  while (ui.phase === 'resolve' && guard++ < 3000) {
    t += 0.08;
    AF.draw(ctx, t);
    if (ui.dialogue) {
      assert.strictEqual(ui.dialogue.kind, 'beat');
      sawBeat = true;
      AF.input('a');
    } else if (guard % 3 === 0) {
      AF.input('a');
    }
  }
  assert.ok(sawBeat, 'Warden shield warning should queue midfight dialogue');
  assert.strictEqual(ui.phase, 'command');
  assert.strictEqual(ui.stage, 'menu');
  assert.strictEqual(ui.autoMode, false, 'auto must stop at the Warden shield warning');
});

test('rapid confirms cannot skip a boss defeat or duplicate callbacks', function () {
  const g = fresh(7);
  let calls = 0;
  let result = null;
  const ui = AF.start(g, ['warden'], function (r) {
    calls++;
    result = r;
  });
  let t = 0;
  let guard = 0;
  let deathDraws = 0;
  let lastDeathT = -1;
  while (!ui.finished && guard++ < 20000) {
    AF.draw(ctx, t);
    t += 0.08;
    if (ui.bossDeath && !ui.bossDeath.done) {
      deathDraws++;
      assert.ok(ui.bossDeath.t >= lastDeathT, 'boss defeat animation must advance monotonically');
      lastDeathT = ui.bossDeath.t;
      const before = ui.bossDeath.t;
      AF.input('a');
      AF.input('a');
      AF.input('start');
      assert.strictEqual(ui.bossDeath.t, before, 'rapid confirm must not skip the boss defeat animation');
      assert.strictEqual(ui.bossDeath.done, false);
      assert.strictEqual(calls, 0, 'callback must wait for the defeat animation');
    } else {
      AF.input('a');
    }
  }
  assert.ok(guard < 20000, 'boss fight should finish');
  assert.ok(deathDraws >= 3, 'boss defeat must animate across frames');
  assert.strictEqual(calls, 1);
  assert.ok(result && result.status === 'victory');
  assert.strictEqual(ui.phase, 'done');
  for (let i = 0; i < 8; i++) {
    AF.input('a');
    AF.input('start');
    AF.draw(ctx, t);
    t += 0.1;
  }
  assert.strictEqual(calls, 1, 'finish callback must fire only once');
});

test('item use consumes only a valid item and patches HP', function () {
  const g = fresh(1);
  g.heroes[0].hp = 20;
  const ui = AF.start(g, ['bear'], function () {});
  AF.draw(ctx, 0);
  for (let i = 0; i < 4; i++) AF.input('down'); // ITEM
  AF.input('a');
  AF.input('a');
  AF.input('a'); // target Aldric
  for (let i = 0; i < 6; i++) AF.input('a'); // other three attack
  AF.input('a'); // commit
  assert.strictEqual(g.items.potion, 2);
  assert.strictEqual(g.heroes[0].hp, 40);
});


test('SpriteRig.draw receives death progress and dead normal foes are not redrawn', function () {
  const calls = [];
  const prevRig = window.SpriteRig;
  window.SpriteRig = {
    draw: function (c, id, x, y, pose, t, hp, form, death, override) {
      calls.push({ id: id, x: x, y: y, pose: pose, hp: hp, form: form, death: death, override: override });
    }
  };
  try {
    const g = fresh(7);
    const ui = AF.start(g, ['slime'], function () {});
    AF.draw(ctx, 0);
    for (let i = 0; i < 4; i++) {
      AF.input('a'); // attack
      AF.input('a'); // slime
    }
    AF.input('a'); // commit review
    let t = 0;
    let firstResult = null;
    let guard = 0;
    while (ui.phase !== 'result' && guard++ < 4000) {
      t += 0.08;
      AF.draw(ctx, t);
      if (ui.phase === 'result') firstResult = t;
    }
    assert.ok(firstResult !== null, 'battle should reach result');
    const deaths = calls.filter(function (c) { return c.id === 'slime' && c.death !== null; });
    assert.ok(deaths.length >= 3, 'normal foe defeat should animate across frames');
    let prev = -1;
    deaths.forEach(function (c) {
      assert.ok(c.death >= prev, 'defeat progress monotonic');
      assert.ok(c.death >= 0 && c.death <= 1, 'defeat progress range');
      assert.ok(c.form >= 1 && c.form <= 3, 'form range');
      assert.ok(c.hp >= 0 && c.hp <= 1, 'hp ratio range');
      prev = c.death;
    });
    assert.ok(deaths[deaths.length - 1].death >= 0.99, 'defeat reaches completion');
    const before = calls.length;
    AF.draw(ctx, t + 0.1);
    AF.draw(ctx, t + 0.2);
    assert.strictEqual(calls.length, before, 'dead foe must not be redrawn after defeat');
  } finally {
    if (prevRig === undefined) delete window.SpriteRig;
    else window.SpriteRig = prevRig;
  }
});

test('bosses call BossArt.draw with final hp ratio and use effects.deathDuration', function () {
  const cat = require('../content/catalog.json');
  const warden = cat.enemies && cat.enemies.warden;
  const savedEffects = warden && warden.effects;
  if (warden) warden.effects = { death: 'shatter', deathDuration: 0.62, entrance: 0.2, hit: 0.2 };
  const bossCalls = [];
  const rigCalls = [];
  const prevBoss = window.BossArt;
  const prevRig = window.SpriteRig;
  window.BossArt = {
    draw: function (c, id, x, y, pose, t, pres, form, death, hpRatio) {
      bossCalls.push({ id: id, x: x, y: y, form: form, death: death, hpRatio: hpRatio, pres: pres });
      if (window.SpriteRig && typeof window.SpriteRig.draw === 'function') {
        window.SpriteRig.draw(c, id, x, y, pose, t, hpRatio, form, death);
      }
      return true;
    }
  };
  window.SpriteRig = {
    draw: function (c, id, x, y, pose, t, hp, form, death, override) {
      rigCalls.push({ id: id, x: x, y: y, death: death });
    }
  };
  try {
    const g = fresh(7);
    let result = null;
    const ui = AF.start(g, ['warden'], function (r) { result = r; });
    let t = 0, guard = 0, durSeen = null;
    while (!ui.finished && guard++ < 20000) {
      AF.draw(ctx, t);
      t += 0.08;
      if (ui.bossDeath && !ui.bossDeath.done) durSeen = ui.bossDeath.dur;
      AF.input('a');
    }
    assert.ok(result && result.status === 'victory', 'warden should be defeated');
    assert.ok(bossCalls.length > 0, 'BossArt.draw must be called for bosses');
    bossCalls.forEach(function (c) {
      assert.strictEqual(typeof c.hpRatio, 'number', 'BossArt gets hp ratio argument');
      assert.ok(c.hpRatio >= 0 && c.hpRatio <= 1, 'hp ratio in range');
      assert.strictEqual(c.pres.scale, 2, 'legacy presentation scale still 2');
    });
    assert.ok(rigCalls.length > 0, 'SpriteRig.draw integrated for enemy rendering');
    const bossDeaths = bossCalls.filter(function (c) { return c.death !== null; });
    assert.ok(bossDeaths.length >= 3, 'boss death animates');
    assert.ok(bossDeaths[bossDeaths.length - 1].death >= 0.99, 'boss death completes');
    assert.ok(bossCalls.every(function (c) { return c.y === 132; }), 'boss feet stay at y132');
    assert.ok(Math.abs(durSeen - 0.62) < 1e-9, 'boss hold uses effects.deathDuration');
  } finally {
    if (prevBoss === undefined) delete window.BossArt;
    else window.BossArt = prevBoss;
    if (prevRig === undefined) delete window.SpriteRig;
    else window.SpriteRig = prevRig;
    if (warden) warden.effects = savedEffects;
  }
});

console.log(passed + ' tests passed');
