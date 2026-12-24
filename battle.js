(function (root) {
  'use strict';

  var ACTIONS = ['attack', 'defend', 'skill', 'potion', 'escape'];

  var HEROES = [
    { id: 'aldric', name: 'Aldric', className: 'Warrior', color: 'Red', avatar: { style: 'pixel-art', seed: 'aldric' }, maxHp: 40, maxMp: 0, str: 9, def: 8, mag: 1, agi: 3, skill: 'Protect', skillCost: 0 },
    { id: 'mira', name: 'Mira', className: 'Monk', color: 'Green', avatar: { style: 'pixel-art', seed: 'mira' }, maxHp: 30, maxMp: 20, str: 5, def: 4, mag: 8, agi: 6, skill: 'Heal', skillCost: 6 },
    { id: 'orin', name: 'Orin', className: 'Mage', color: 'Purple', avatar: { style: 'pixel-art', seed: 'orin' }, maxHp: 20, maxMp: 30, str: 2, def: 2, mag: 10, agi: 5, skill: 'Fire', skillCost: 6 },
    { id: 'rowan', name: 'Rowan', className: 'Archer', color: 'Gold', avatar: { style: 'pixel-art', seed: 'rowan' }, maxHp: 28, maxMp: 0, str: 7, def: 4, mag: 2, agi: 9, skill: 'Double Shot', skillCost: 0 }
  ];

  var ENEMIES = [
    { id: 'green_slime', name: 'Green Slime', avatar: { style: 'blobs', seed: 'green_slime' }, hp: 18, attack: 7, defense: 2, agility: 2, weakness: 'fire', xp: 10, gold: 5 },
    { id: 'wild_rat', name: 'Wild Rat', avatar: { style: 'critters', seed: 'wild_rat' }, hp: 16, attack: 8, defense: 1, agility: 8, weakness: 'physical', xp: 9, gold: 4 },
    { id: 'night_bat', name: 'Night Bat', avatar: { style: 'critters', seed: 'night_bat' }, hp: 14, attack: 7, defense: 1, agility: 7, weakness: 'arrows', xp: 8, gold: 4 }
  ];

  // Mulberry32: all combat randomness comes from state.rng so replays match.
  function nextRandom(state) {
    state.rng = (state.rng + 0x6D2B79F5) >>> 0;
    var t = state.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function create(seed) {
    var s = (seed === undefined ? 1 : seed) >>> 0;
    return {
      seed: s,
      rng: s,
      round: 0,
      status: 'active',
      log: [],
      gold: 0,
      xp: 0,
      rewardsPaid: false,
      potions: 3,
      heroes: HEROES.map(function (h, i) {
        return {
          id: h.id, name: h.name, className: h.className, color: h.color,
          avatar: { style: h.avatar.style, seed: h.avatar.seed },
          index: i, hp: h.maxHp, maxHp: h.maxHp, mp: h.maxMp, maxMp: h.maxMp,
          str: h.str, def: h.def, mag: h.mag, agi: h.agi,
          skill: h.skill, skillCost: h.skillCost,
          alive: true, defending: false, protectTarget: null
        };
      }),
      enemies: ENEMIES.map(function (e, i) {
        return {
          id: e.id, name: e.name, avatar: { style: e.avatar.style, seed: e.avatar.seed },
          index: i, hp: e.hp, maxHp: e.hp,
          attack: e.attack, defense: e.defense, agility: e.agility,
          weakness: e.weakness, xp: e.xp, gold: e.gold, alive: true
        };
      })
    };
  }

  function firstLiving(list) {
    for (var i = 0; i < list.length; i++) if (list[i].alive) return list[i];
    return null;
  }

  function validTarget(list, index) {
    if (typeof index !== 'number' || !isFinite(index) || Math.floor(index) !== index) return null;
    var target = list[index];
    return target && target.alive ? target : null;
  }

  function applyDamage(target, amount) {
    target.hp = Math.max(0, target.hp - amount);
    if (target.hp === 0) target.alive = false;
    return !target.alive;
  }

  function finishVictory(state) {
    if (state.status !== 'active') return;
    state.status = 'victory';
    if (state.rewardsPaid) return;
    var xp = 0, gold = 0;
    state.enemies.forEach(function (e) { xp += e.xp; gold += e.gold; });
    state.xp += xp;
    state.gold += gold;
    state.rewardsPaid = true;
    state.log.push('Victory! Gained ' + xp + ' XP and ' + gold + ' gold.');
  }

  function finishDefeat(state) {
    if (state.status !== 'active' || firstLiving(state.heroes)) return;
    state.status = 'defeat';
    state.log.push('Defeat. The party has fallen.');
  }

  function readCommand(commands, index) {
    var c = commands && commands[index];
    if (!c || typeof c !== 'object') c = {};
    var action = typeof c.action === 'string' ? c.action.toLowerCase() : 'attack';
    if (ACTIONS.indexOf(action) < 0) action = 'attack';
    var target = c.target;
    if (typeof target !== 'number' || !isFinite(target) || Math.floor(target) !== target) target = null;
    return { action: action, target: target };
  }

  function heroAttack(state, hero, targetIndex) {
    var target = validTarget(state.enemies, targetIndex) || firstLiving(state.enemies);
    if (!target) return;
    var dmg = Math.max(1, hero.str - target.defense);
    var died = applyDamage(target, dmg);
    state.log.push(hero.name + ' attacks ' + target.name + ' for ' + dmg + ' damage.');
    if (died) {
      state.log.push(target.name + ' is defeated.');
      if (!firstLiving(state.enemies)) finishVictory(state);
    }
  }

  function castFire(state, hero, targetIndex) {
    if (hero.mp < hero.skillCost) {
      state.log.push(hero.name + ' does not have enough MP for Fire.');
      return;
    }
    var target = validTarget(state.enemies, targetIndex) || firstLiving(state.enemies);
    if (!target) return;
    hero.mp -= hero.skillCost;
    var dmg = Math.max(1, hero.mag + 4 - Math.floor(target.defense / 2));
    if (target.weakness === 'fire') dmg = Math.floor(dmg * 1.5);
    var died = applyDamage(target, dmg);
    state.log.push(hero.name + ' casts Fire on ' + target.name + ' for ' + dmg + ' damage.');
    if (died) {
      state.log.push(target.name + ' is defeated.');
      if (!firstLiving(state.enemies)) finishVictory(state);
    }
  }

  function castHeal(state, hero, targetIndex) {
    if (hero.mp < hero.skillCost) {
      state.log.push(hero.name + ' does not have enough MP for Heal.');
      return;
    }
    var target = validTarget(state.heroes, targetIndex);
    if (!target) {
      state.log.push(hero.name + ' cannot heal that target.');
      return;
    }
    hero.mp -= hero.skillCost;
    var amount = 14 + Math.ceil(hero.mag / 2);
    var healed = Math.min(amount, target.maxHp - target.hp);
    target.hp += healed;
    state.log.push(hero.name + ' casts Heal on ' + target.name + ', restoring ' + healed + ' HP.');
  }

  function doubleShot(state, hero, targetIndex) {
    for (var shot = 0; shot < 2; shot++) {
      if (state.status !== 'active') return;
      var target = validTarget(state.enemies, targetIndex) || firstLiving(state.enemies);
      if (!target) return;
      var dmg = Math.max(1, Math.floor((hero.str + 2 - target.defense) / 2));
      var died = applyDamage(target, dmg);
      state.log.push(hero.name + ' fires Double Shot at ' + target.name + ' for ' + dmg + ' damage.');
      if (died) {
        state.log.push(target.name + ' is defeated.');
        if (!firstLiving(state.enemies)) finishVictory(state);
      }
    }
  }

  function usePotion(state, hero, targetIndex) {
    if (state.potions <= 0) {
      state.log.push('No potions remain.');
      return;
    }
    var target = validTarget(state.heroes, targetIndex);
    if (!target || target.hp >= target.maxHp) {
      state.log.push(hero.name + ' cannot use a potion on that target.');
      return;
    }
    state.potions -= 1;
    var healed = Math.min(30, target.maxHp - target.hp);
    target.hp += healed;
    state.log.push(hero.name + ' uses a Potion on ' + target.name + ', restoring ' + healed + ' HP.');
  }

  function startDefend(state, hero) {
    hero.defending = true;
    state.log.push(hero.name + ' defends.');
  }

  function startProtect(state, hero, targetIndex) {
    var target = validTarget(state.heroes, targetIndex);
    if (!target || target === hero) {
      state.log.push(hero.name + ' has no ally to protect.');
      return;
    }
    hero.protectTarget = target.index;
    state.log.push(hero.name + ' moves to protect ' + target.name + '.');
  }

  function tryEscape(state, hero) {
    if (nextRandom(state) < 0.5) {
      state.status = 'escaped';
      state.log.push(hero.name + ' leads the party to safety. Escaped!');
      return;
    }
    state.log.push(hero.name + ' tries to escape, but the enemies block the way.');
  }

  function enemyTurn(state, enemy) {
    var targets = state.heroes.filter(function (h) { return h.alive; });
    if (!targets.length) return;
    var target = targets[Math.floor(nextRandom(state) * targets.length)];
    var guard = state.heroes[0];
    if (guard.alive && guard.protectTarget !== null) {
      var ward = state.heroes[guard.protectTarget];
      if (ward && ward.alive && ward === target) {
        state.log.push(enemy.name + ' attacks ' + target.name + ', but ' + guard.name + ' intercepts!');
        target = guard;
      }
    }
    var dmg = Math.max(1, enemy.attack - target.def);
    if (target.defending) dmg = Math.max(1, Math.floor(dmg / 2));
    var died = applyDamage(target, dmg);
    state.log.push(enemy.name + ' attacks ' + target.name + ' for ' + dmg + ' damage.');
    if (died) state.log.push(target.name + ' is defeated.');
    finishDefeat(state);
  }

  function heroTurn(state, hero, cmd) {
    if (cmd.action === 'defend') return startDefend(state, hero);
    if (cmd.action === 'potion') return usePotion(state, hero, cmd.target);
    if (cmd.action === 'escape') return tryEscape(state, hero);
    if (cmd.action === 'skill') {
      if (hero.id === 'aldric') return startProtect(state, hero, cmd.target);
      if (hero.id === 'mira') return castHeal(state, hero, cmd.target);
      if (hero.id === 'orin') return castFire(state, hero, cmd.target);
      if (hero.id === 'rowan') return doubleShot(state, hero, cmd.target);
    }
    heroAttack(state, hero, cmd.target);
  }

  function step(state, commands) {
    if (!state || state.status !== 'active') return state;
    var round = state.round + 1;
    state.round = round;
    state.log.push('Round ' + round);
    state.heroes.forEach(function (h) {
      h.defending = false;
      if (h.alive) h.protectTarget = null;
    });

    var early = [], normal = [];
    state.heroes.forEach(function (h, i) {
      if (!h.alive) return;
      var cmd = readCommand(commands, i);
      if (cmd.action === 'defend' || (cmd.action === 'skill' && h.id === 'aldric')) {
        early.push({ hero: h, cmd: cmd });
      } else {
        normal.push({ side: 0, index: i, agility: h.agi, hero: h, cmd: cmd });
      }
    });
    state.enemies.forEach(function (e, j) {
      if (e.alive) normal.push({ side: 1, index: j, agility: e.agility });
    });

    early.sort(function (a, b) { return a.hero.index - b.hero.index; });
    early.forEach(function (a) {
      if (a.cmd.action === 'defend') startDefend(state, a.hero);
      else startProtect(state, a.hero, a.cmd.target);
    });

    normal.sort(function (a, b) {
      return b.agility - a.agility || a.side - b.side || a.index - b.index;
    });
    for (var k = 0; k < normal.length && state.status === 'active'; k++) {
      var actor = normal[k];
      if (actor.side === 0) {
        if (actor.hero.alive) heroTurn(state, actor.hero, actor.cmd);
      } else {
        var enemy = state.enemies[actor.index];
        if (enemy.alive) enemyTurn(state, enemy);
      }
    }
    if (!firstLiving(state.enemies)) finishVictory(state);
    finishDefeat(state);
    return state;
  }

  var Battle = { create: create, step: step };
  if (typeof module !== 'undefined' && module.exports) module.exports = Battle;
  root.Battle = Battle;
})(typeof globalThis !== 'undefined' ? globalThis : this);
