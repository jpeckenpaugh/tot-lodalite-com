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
    if (n % 4 === 0 && ui.phase === 'resolve') AF.input('a');
  }
  return t;
}

function playResolve(ui, t, confirm) {
  let n = 0;
  const frames = [];
  while (ui.phase === 'resolve' && n++ < 4000) {
    t += 0.08;
    AF.draw(ctx, t);
    frames.push({
      state: ui.heroFx && ui.heroFx[0] ? ui.heroFx[0].state : null,
      alive: !!(ui.view && ui.view.heroes && ui.view.heroes[0] && ui.view.heroes[0].alive),
      hp: ui.view && ui.view.heroes && ui.view.heroes[0] ? ui.view.heroes[0].hp : null
    });
    if (confirm && n % 4 === 0 && ui.phase === 'resolve') AF.input('a');
  }
  return { t: t, frames: frames };
}

function uniqueFrames(frames, key) {
  return frames.map(function (f) { return f[key]; }).filter(function (v, i, a) {
    return i === 0 || v !== a[i - 1];
  });
}

function withRealPacing(fn) {
  const saved = { Pacing: window.Pacing, PartyFX: window.PartyFX, Cutscenes: window.Cutscenes };
  const realPacing = require('./pacing.js');
  assert.ok(realPacing && realPacing.Pacing && typeof realPacing.Pacing.kill === 'function',
    'real pacing.js must define Pacing.kill');
  let realPartyFx = realPacing.PartyFX || null;
  if (!realPartyFx) {
    try {
      const pf = require('./partyfx.js');
      realPartyFx = (pf && pf.PartyFX) || window.PartyFX || null;
    } catch (err) {
      realPartyFx = null;
    }
  }
  window.Pacing = realPacing.Pacing;
  if (realPartyFx) window.PartyFX = realPartyFx;
  else if (saved.PartyFX !== undefined) window.PartyFX = saved.PartyFX;
  else delete window.PartyFX;
  try {
    return fn({ Pacing: realPacing.Pacing, PartyFX: realPartyFx });
  } finally {
    if (saved.Pacing === undefined) delete window.Pacing;
    else window.Pacing = saved.Pacing;
    if (saved.PartyFX === undefined) delete window.PartyFX;
    else window.PartyFX = saved.PartyFX;
    if (saved.Cutscenes === undefined) delete window.Cutscenes;
    else window.Cutscenes = saved.Cutscenes;
  }
}

function spyHeroDraws() {
  const records = [];
  const pfx = window.PartyFX;
  const origDraw = pfx && typeof pfx.draw === 'function' ? pfx.draw : null;
  const actorOwner = window.Sanctuary;
  const origActor = actorOwner && typeof actorOwner.actor === 'function' ? actorOwner.actor : null;
  let mode = null;
  if (origDraw) {
    mode = 'party';
    pfx.draw = function (c, id, x, y, state, elapsed) {
      records.push({ kind: 'party', id: id, state: state });
      return origDraw.apply(this, arguments);
    };
  } else if (origActor) {
    mode = 'actor';
    actorOwner.actor = function (c, id, x, y, pose) {
      records.push({ kind: 'actor', id: id, pose: pose });
      return origActor.apply(this, arguments);
    };
  }
  return {
    records: records,
    mode: mode,
    restore: function () {
      if (origDraw) pfx.draw = origDraw;
      if (origActor) actorOwner.actor = origActor;
    }
  };
}

function assertDownRenders(records, message) {
  const calls = records.filter(function (c) { return c.id === 'aldric'; });
  assert.ok(calls.length > 0, message);
  calls.forEach(function (c) {
    if (c.kind === 'party') assert.strictEqual(c.state, 'down', message);
    else assert.strictEqual(c.pose, 'down', message);
  });
}

function assertReviveRenders(records, label) {
  const calls = records.filter(function (c) { return c.id === 'aldric'; });
  assert.ok(calls.length > 0, label + ' revive must be drawn');
  if (calls[0].kind === 'party') {
    const seq = calls.map(function (c) { return c.state; });
    const down = seq.indexOf('down');
    const rev = seq.indexOf('revive');
    const idle = seq.indexOf('idle', rev + 1);
    assert.ok(down >= 0, label + ' starts from the down pose');
    assert.ok(rev > down, label + ' revive animation follows the down pose');
    assert.ok(idle > rev, label + ' returns to idle after the revive animation');
    assert.ok(seq.slice(down, rev).every(function (s) { return s === 'down'; }), label + ' stays down until revived');
    assert.ok(seq.slice(rev, idle).every(function (s) { return s === 'revive'; }), label + ' holds the revive animation');
    assert.ok(idle - rev >= 3, label + ' revive animates across frames');
    assert.ok(seq.slice(idle).every(function (s) { return s === 'idle'; }), label + ' stays idle after revive');
  } else {
    const poses = calls.map(function (c) { return c.pose; });
    const down = poses.indexOf('down');
    const idle = poses.indexOf('idle', down + 1);
    assert.ok(down >= 0, label + ' draws the down pose');
    assert.ok(idle > down, label + ' returns to idle after revive');
    assert.ok(idle - down >= 3, label + ' revive holds before standing');
  }
}

function playElementalKillingBlow(skill, level, expectedOverride) {
  withRealPacing(function () {
    const prevRig = window.SpriteRig;
    const calls = [];
    window.SpriteRig = {
      draw: function (c, id, x, y, pose, t, hp, form, death, override) {
        calls.push({ id: id, hp: hp, death: death, override: override });
      }
    };
    try {
      const g = fresh(level);
      const ui = AF.start(g, ['slime'], function () {});
      let t = 0;
      AF.draw(ctx, t);
      AF.input('down'); AF.input('a'); // Aldric defends
      AF.input('down'); AF.input('a'); // Mira defends
      if (skill === 'fire') {
        AF.input('down'); AF.input('down'); AF.input('a');
      } else {
        AF.input('down'); AF.input('down'); AF.input('down'); AF.input('a');
        assert.strictEqual(ui.stage, 'ability');
        AF.input('down'); AF.input('down'); AF.input('a');
      }
      assert.strictEqual(ui.stage, 'target');
      assert.strictEqual(ui.active, 2);
      AF.input('a');
      assert.strictEqual(ui.commands[2].skill, skill);
      AF.input('down'); AF.input('a'); // Rowan defends
      assert.strictEqual(ui.stage, 'review');
      AF.input('a');
      playResolve(ui, t, true);
      assert.strictEqual(ui.phase, 'result');
      const deaths = calls.filter(function (c) { return c.id === 'slime' && c.death !== null; });
      assert.ok(deaths.length >= 3, skill + ' defeat must animate across draws');
      deaths.forEach(function (c) {
        assert.strictEqual(c.override, expectedOverride, skill + ' killing blow must use the Pacing override');
        assert.strictEqual(c.hp, 0, skill + ' defeat reports zero hp ratio');
        assert.ok(c.death >= 0 && c.death <= 1, skill + ' death progress in range');
      });
      assert.ok(deaths[deaths.length - 1].death >= 0.99, skill + ' death completes');
      assert.strictEqual(window.Pacing.kill('slime', skill).effect, expectedOverride,
        'real pacing.js maps ' + skill + ' to ' + expectedOverride);
    } finally {
      if (prevRig === undefined) delete window.SpriteRig;
      else window.SpriteRig = prevRig;
    }
  });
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

test('fallen hero stays drawn down across rounds and revives by Phoenix Leaf', function () {
  withRealPacing(function () {
    const spy = spyHeroDraws();
    try {
      const g = fresh(1);
      g.rng = 101;
      g.heroes[0].hp = 1;
      const ui = AF.start(g, ['slime'], function () {});
      let t = 0;
      AF.draw(ctx, t);

      /* Round 1: everyone defends; slime's deterministic hit fells Aldric. */
      for (let i = 0; i < 4; i++) { AF.input('down'); AF.input('a'); }
      assert.strictEqual(ui.stage, 'review');
      AF.input('a');
      let play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.stage, 'menu');
      assert.strictEqual(ui.view.heroes[0].alive, false);
      assert.strictEqual(ui.view.heroes[0].hp, 0);
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assert.deepStrictEqual(uniqueFrames(play.frames, 'state'), ['idle', 'fall', 'down']);

      /* A full defensive round keeps the fallen hero drawn down. */
      const round2Start = spy.records.length;
      for (let i = 0; i < 3; i++) { AF.input('down'); AF.input('a'); }
      assert.strictEqual(ui.stage, 'review');
      AF.input('a');
      play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.view.heroes[0].alive, false);
      assert.strictEqual(ui.view.heroes[0].hp, 0);
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assert.ok(play.frames.length > 0);
      play.frames.forEach(function (f) {
        assert.strictEqual(f.state, 'down', 'fallen hero remains down for the whole round');
      });
      assertDownRenders(spy.records.slice(round2Start), 'fallen hero stays drawn down through the next round');

      const waitStart = spy.records.length;
      for (let k = 0; k < 12; k++) { t += 0.08; AF.draw(ctx, t); }
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assertDownRenders(spy.records.slice(waitStart), 'fallen hero remains drawn down while choosing orders');

      /* Round 3: Mira uses the Phoenix Leaf on Aldric; the others defend. */
      for (let i = 0; i < 4; i++) AF.input('down');
      AF.input('a');
      assert.strictEqual(ui.stage, 'item');
      for (let i = 0; i < 4; i++) AF.input('down');
      AF.input('a');
      assert.strictEqual(ui.stage, 'target');
      assert.deepStrictEqual(ui.targetCands, [0]);
      AF.input('a');
      assert.strictEqual(ui.commands[1].action, 'item');
      assert.strictEqual(ui.commands[1].item, 'leaf');
      assert.strictEqual(ui.commands[1].target, 0);
      AF.input('down'); AF.input('a');
      AF.input('down'); AF.input('a');
      assert.strictEqual(ui.stage, 'review');

      const reviveStart = spy.records.length;
      AF.input('a');
      play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.view.heroes[0].alive, true);
      assert.strictEqual(ui.view.heroes[0].hp, 20);
      assert.strictEqual(g.heroes[0].hp, 20);
      assert.strictEqual(ui.view.items.leaf, 0);
      assert.strictEqual(g.items.leaf, 0);
      assert.strictEqual(ui.heroFx[0].state, 'idle');
      assert.deepStrictEqual(uniqueFrames(play.frames, 'state'), ['down', 'revive', 'idle']);
      assert.deepStrictEqual(uniqueFrames(play.frames, 'alive'), [false, true]);
      assertReviveRenders(spy.records.slice(reviveStart), 'leaf');
    } finally {
      spy.restore();
    }
  });
});

test('fallen hero stays drawn down across rounds and revives by Mira spell', function () {
  withRealPacing(function () {
    const spy = spyHeroDraws();
    try {
      const g = fresh(5);
      g.rng = 101;
      g.heroes[0].hp = 1;
      const ui = AF.start(g, ['slime'], function () {});
      let t = 0;
      AF.draw(ctx, t);

      /* Round 1: everyone defends; slime's deterministic hit fells Aldric. */
      for (let i = 0; i < 4; i++) { AF.input('down'); AF.input('a'); }
      assert.strictEqual(ui.stage, 'review');
      AF.input('a');
      let play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.stage, 'menu');
      assert.strictEqual(ui.view.heroes[0].alive, false);
      assert.strictEqual(ui.view.heroes[0].hp, 0);
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assert.deepStrictEqual(uniqueFrames(play.frames, 'state'), ['idle', 'fall', 'down']);

      /* A full defensive round keeps the fallen hero drawn down. */
      const round2Start = spy.records.length;
      for (let i = 0; i < 3; i++) { AF.input('down'); AF.input('a'); }
      assert.strictEqual(ui.stage, 'review');
      AF.input('a');
      play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.view.heroes[0].alive, false);
      assert.strictEqual(ui.view.heroes[0].hp, 0);
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assert.ok(play.frames.length > 0);
      play.frames.forEach(function (f) {
        assert.strictEqual(f.state, 'down', 'fallen hero remains down for the whole round');
      });
      assertDownRenders(spy.records.slice(round2Start), 'fallen hero stays drawn down through the next round');

      const waitStart = spy.records.length;
      for (let k = 0; k < 12; k++) { t += 0.08; AF.draw(ctx, t); }
      assert.strictEqual(ui.heroFx[0].state, 'down');
      assertDownRenders(spy.records.slice(waitStart), 'fallen hero remains drawn down while choosing orders');

      /* Round 3: Mira casts Revive on Aldric; the others defend. */
      const mpBefore = ui.view.heroes[1].mp;
      AF.input('down'); AF.input('down'); AF.input('down'); AF.input('a');
      assert.strictEqual(ui.stage, 'ability');
      assert.strictEqual(ui.abilityIndex, 0);
      for (let i = 0; i < 3; i++) AF.input('down');
      AF.input('a');
      assert.strictEqual(ui.stage, 'target');
      assert.deepStrictEqual(ui.targetCands, [0]);
      AF.input('a');
      assert.strictEqual(ui.commands[1].action, 'skill');
      assert.strictEqual(ui.commands[1].skill, 'revive');
      assert.strictEqual(ui.commands[1].target, 0);
      AF.input('down'); AF.input('a');
      AF.input('down'); AF.input('a');
      assert.strictEqual(ui.stage, 'review');

      const reviveStart = spy.records.length;
      AF.input('a');
      play = playResolve(ui, t, true);
      t = play.t;
      assert.strictEqual(ui.phase, 'command');
      assert.strictEqual(ui.view.heroes[0].alive, true);
      assert.strictEqual(ui.view.heroes[0].hp, Math.floor(ui.view.heroes[0].maxHp / 2));
      assert.strictEqual(g.heroes[0].hp, Math.floor(ui.view.heroes[0].maxHp / 2));
      assert.strictEqual(ui.view.heroes[1].mp, mpBefore - 12);
      assert.strictEqual(g.heroes[1].mp, mpBefore - 12);
      assert.strictEqual(ui.view.items.leaf, 1);
      assert.strictEqual(g.items.leaf, 1);
      assert.strictEqual(ui.heroFx[0].state, 'idle');
      assert.deepStrictEqual(uniqueFrames(play.frames, 'state'), ['down', 'revive', 'idle']);
      assert.deepStrictEqual(uniqueFrames(play.frames, 'alive'), [false, true]);
      assertReviveRenders(spy.records.slice(reviveStart), 'spell');
    } finally {
      spy.restore();
    }
  });
});

test('fire killing blow overrides SpriteRig.draw with ash from real Pacing', function () {
  playElementalKillingBlow('fire', 1, 'ash');
});

test('ice killing blow overrides SpriteRig.draw with shatter from real Pacing', function () {
  playElementalKillingBlow('ice', 3, 'shatter');
});

console.log(passed + ' tests passed');
