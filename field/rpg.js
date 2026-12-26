/* Tower of Tides — RPG rules, party menu and Driftwood town services.
   Classic script. Exposes window.RPG and window.Town.

   RPG.newGame()                      fresh plain save object
   RPG.gain(g, xp, gold)              add rewards, level up (shared XP)
   RPG.rest(g)                        restore HP/MP, revive, clear ailments
   RPG.random(g)                      seeded float in [0, 1)
   RPG.objective(g)                   current hint line from stage + flags
   Town.open(g, kind, close, business) kind: menu/inn/temple/smith/shop/tavern
                                       business optional: {stock:[{id,price}],cost,rumors:[[title,text]]}
   Town.input(key)                    up/down/left/right/a/b/start
   Town.draw(ctx, t)                  256 x 240 overlay using Pixel.box/text */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  var W = 256, H = 240;
  var SLOTS = ['weapon', 'armor', 'accessory'];
  var STAT_KEYS = ['str', 'def', 'mag', 'agi', 'hp', 'mp'];
  var STAT_LABEL = { str: 'STR', def: 'DEF', mag: 'MAG', agi: 'AGI', hp: 'HP', mp: 'MP' };
  var RENAME_ROWS = ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ0', '123456789'];
  var EMPTY_CATALOG = {};

  function intv(v, d) {
    var n = Number(v);
    if (v === null || v === undefined || v === '' || !isFinite(n)) return d || 0;
    return Math.floor(n);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ------------------------------------------------------------------ *
   * Shared catalog (window.Book.catalog loaded before runtime scripts)
   * ------------------------------------------------------------------ */
  function rawCatalog() {
    var book = root.Book;
    if (book && book.catalog && typeof book.catalog === 'object') return book.catalog;
    if (typeof require === 'function') {
      try { return require('../content/catalog.json'); } catch (err) {}
    }
    return EMPTY_CATALOG;
  }

  function copyFields(src, dst) {
    if (!src || typeof src !== 'object') return dst;
    for (var k in src) if (own(src, k)) dst[k] = src[k];
    return dst;
  }

  function buildModel(cat) {
    cat = cat && typeof cat === 'object' ? cat : EMPTY_CATALOG;
    var i, k;
    var xpTable = Array.isArray(cat.xpTable) && cat.xpTable.length ? cat.xpTable.slice() : [0];
    var maxLevel = Math.max(1, intv(cat.maxLevel, xpTable.length));
    if (maxLevel > xpTable.length) maxLevel = xpTable.length;

    var heroes = [], heroMap = {};
    var rawHeroes = Array.isArray(cat.heroes) ? cat.heroes : [];
    for (i = 0; i < rawHeroes.length; i++) {
      var h = rawHeroes[i];
      if (!h || typeof h !== 'object') continue;
      var gr = h.grow && typeof h.grow === 'object' ? h.grow : {};
      var hd = copyFields(h, {});
      hd.id = String(h.id == null ? 'hero' + i : h.id);
      hd.name = String(h.name == null ? hd.id : h.name);
      hd.cls = String(h.cls == null ? '' : h.cls);
      hd.color = h.color || '#8ea6c8'; hd.hi = h.hi || hd.color; hd.lo = h.lo || hd.color;
      hd.hp = intv(h.hp, 1); hd.mp = intv(h.mp, 0);
      hd.str = intv(h.str, 0); hd.def = intv(h.def, 0);
      hd.mag = intv(h.mag, 0); hd.agi = intv(h.agi, 0);
      hd.grow = {
        hp: intv(gr.hp, 0), mp: intv(gr.mp, 0), str: intv(gr.str, 0),
        def: intv(gr.def, 0), mag: intv(gr.mag, 0), agi: intv(gr.agi, 0)
      };
      hd.skills = [];
      heroes.push(hd);
      heroMap[hd.id] = hd;
    }

    var abilityList = [], abilityById = {}, abilitiesByHero = {};
    function addAbility(a, ownerKey, idx) {
      if (!a || typeof a !== 'object') return;
      var id = a.id != null ? String(a.id) : (ownerKey != null && idx != null ? String(ownerKey) + '_' + idx : '');
      if (!id) return;
      var hero = a.hero != null ? a.hero : (a.owner != null ? a.owner : (a.heroId != null ? a.heroId : a.who));
      if (Array.isArray(hero)) hero = hero.length ? hero[0] : '';
      if ((hero == null || hero === '') && ownerKey != null && heroMap[ownerKey]) hero = ownerKey;
      var copy = copyFields(a, {});
      copy.id = id;
      copy.hero = hero == null ? '' : String(hero);
      copy.name = String(a.name == null ? id : a.name);
      copy.short = String(a.short == null ? copy.name.toUpperCase() : a.short);
      copy.level = Math.max(1, intv(a.level, 1));
      copy.cost = Math.max(0, intv(a.cost, 0));
      copy.target = String(a.target == null ? 'enemy' : a.target);
      copy.desc = String(a.desc == null ? '' : a.desc);
      copy.order = typeof a.order === 'number' && isFinite(a.order) ? a.order : (idx || 0);
      if (abilityById[id]) return;
      abilityList.push(copy);
      abilityById[id] = copy;
      if (!abilitiesByHero[copy.hero]) abilitiesByHero[copy.hero] = [];
      abilitiesByHero[copy.hero].push(copy);
    }
    var rawAbs = cat.abilities;
    if (Array.isArray(rawAbs)) {
      for (i = 0; i < rawAbs.length; i++) addAbility(rawAbs[i], null, i);
    } else if (rawAbs && typeof rawAbs === 'object') {
      for (k in rawAbs) {
        if (!own(rawAbs, k)) continue;
        var av = rawAbs[k];
        if (Array.isArray(av)) {
          for (i = 0; i < av.length; i++) addAbility(av[i], k, i);
        } else if (av && typeof av === 'object') {
          var withId = av.id != null ? av : copyFields(av, { id: k });
          addAbility(withId, null, abilityList.length);
        }
      }
    }
    for (k in abilitiesByHero) {
      if (!own(abilitiesByHero, k)) continue;
      abilitiesByHero[k].sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    }
    for (i = 0; i < heroes.length; i++) {
      var hlist = abilitiesByHero[heroes[i].id] || [];
      heroes[i].skills = hlist.map(function (ab) { return [ab.name, ab.level]; });
    }

    var items = {}, itemOrder = [];
    function addItem(id, raw, idx) {
      if (!raw || typeof raw !== 'object' || !id) return;
      var name = raw.name != null ? String(raw.name) : String(id).toUpperCase();
      var copy = copyFields(raw, {});
      copy.id = String(id);
      copy.name = name;
      copy.short = raw.short != null ? String(raw.short) : name.toUpperCase();
      copy.battleName = raw.battleName != null ? String(raw.battleName) : (raw.title != null ? String(raw.title) : name);
      copy.price = Math.max(0, intv(raw.price, 0));
      copy.effect = raw.effect != null ? String(raw.effect) : (raw.desc != null ? String(raw.desc) : '');
      copy.long = raw.long != null ? String(raw.long) : (raw.desc != null ? String(raw.desc) : '');
      copy.desc = raw.desc != null ? String(raw.desc) : (raw.effect != null ? String(raw.effect) : '');
      if (raw.heal !== undefined) copy.heal = Math.max(0, intv(raw.heal, 0));
      if (raw.mp !== undefined) copy.mp = Math.max(0, intv(raw.mp, 0));
      if (raw.hp !== undefined && copy.heal === undefined) copy.heal = intv(raw.hp, 0);
      items[copy.id] = copy;
    }
    var rawItems = cat.items;
    if (Array.isArray(rawItems)) {
      for (i = 0; i < rawItems.length; i++) {
        if (rawItems[i] && typeof rawItems[i] === 'object') addItem(rawItems[i].id, rawItems[i], i);
      }
    } else if (rawItems && typeof rawItems === 'object') {
      for (k in rawItems) if (own(rawItems, k)) addItem(k, rawItems[k], itemOrder.length);
    }
    if (Array.isArray(cat.itemKeys)) {
      for (i = 0; i < cat.itemKeys.length; i++) if (items[cat.itemKeys[i]]) itemOrder.push(cat.itemKeys[i]);
    } else {
      itemOrder = Object.keys(items);
    }

    var gear = {}, gearOrder = [];
    function addGear(id, raw) {
      if (!raw || typeof raw !== 'object' || !id) return;
      var copy = copyFields(raw, {});
      copy.id = String(id);
      copy.name = raw.name != null ? String(raw.name) : String(id).toUpperCase();
      copy.slot = raw.slot != null ? String(raw.slot) : 'accessory';
      copy.who = Array.isArray(raw.who) ? raw.who.slice() : null;
      copy.price = Math.max(0, intv(raw.price, 0));
      copy.stats = copyFields(raw.stats, {});
      copy.desc = raw.desc != null ? String(raw.desc) : '';
      gear[copy.id] = copy;
    }
    var rawGear = cat.gear;
    if (Array.isArray(rawGear)) {
      for (i = 0; i < rawGear.length; i++) if (rawGear[i] && typeof rawGear[i] === 'object') addGear(rawGear[i].id, rawGear[i]);
    } else if (rawGear && typeof rawGear === 'object') {
      for (k in rawGear) if (own(rawGear, k)) addGear(k, rawGear[k]);
    }
    if (Array.isArray(cat.gearOrder)) {
      for (i = 0; i < cat.gearOrder.length; i++) if (gear[cat.gearOrder[i]]) gearOrder.push(cat.gearOrder[i]);
    } else {
      gearOrder = Object.keys(gear);
    }

    var rumors = [];
    if (Array.isArray(cat.rumors)) {
      for (i = 0; i < cat.rumors.length; i++) {
        var r = cat.rumors[i];
        if (Array.isArray(r)) rumors.push([String(r[0] == null ? '' : r[0]), String(r[1] == null ? '' : r[1])]);
        else if (r && typeof r === 'object') rumors.push([String(r.title == null ? (r.name == null ? '' : r.name) : r.title), String(r.text == null ? (r.desc == null ? '' : r.desc) : r.text)]);
      }
    }

    var prices = cat.prices && typeof cat.prices === 'object' ? cat.prices : {};
    var services = cat.services && typeof cat.services === 'object' ? cat.services : {};
    var innCost = intv(prices.inn, intv(services.inn && services.inn.cost, 10));
    var templeCost = intv(prices.temple, intv(services.temple && services.temple.cost, 15));

    var startingItems = {};
    var startRaw = cat.startingItems && typeof cat.startingItems === 'object' ? cat.startingItems : null;
    for (i = 0; i < itemOrder.length; i++) {
      k = itemOrder[i];
      startingItems[k] = startRaw ? Math.max(0, intv(startRaw[k], 0)) : 0;
    }

    return {
      maxLevel: maxLevel, xpTable: xpTable, heroes: heroes, heroMap: heroMap,
      abilityList: abilityList, abilityById: abilityById, abilitiesByHero: abilitiesByHero,
      items: items, itemOrder: itemOrder, gear: gear, gearOrder: gearOrder,
      rumors: rumors, innCost: innCost, templeCost: templeCost,
      startingItems: startingItems
    };
  }

  var _modelRaw = null, _modelVal = null;
  function model() {
    var raw = rawCatalog();
    if (!_modelVal || raw !== _modelRaw) {
      _modelRaw = raw;
      _modelVal = buildModel(raw);
    }
    return _modelVal;
  }

  /* ------------------------------------------------------------------ *
   * Core rules
   * ------------------------------------------------------------------ */
  function equipTemplate() { return { weapon: null, armor: null, accessory: null }; }

  function levelOf(xp) {
    var v = Math.max(0, intv(xp, 0));
    var table = model().xpTable;
    var lv = 1;
    for (var i = 0; i < table.length; i++) if (v >= table[i]) lv = i + 1;
    return lv;
  }
  function nextXp(g) {
    var M = model();
    var lv = levelOf(g && g.xp);
    return lv >= M.maxLevel ? null : M.xpTable[lv];
  }

  function defFor(hero, index) {
    var heroes = model().heroes;
    if (hero && hero.id) {
      for (var i = 0; i < heroes.length; i++) if (heroes[i].id === hero.id) return heroes[i];
    }
    if (!heroes.length) return { id: 'hero', name: 'HERO', cls: '', hp: 1, mp: 0, str: 1, def: 1, mag: 1, agi: 1, grow: { hp: 0, mp: 0, str: 0, def: 0, mag: 0, agi: 0 }, skills: [] };
    return heroes[(index || 0) % heroes.length];
  }

  function unlockedSkills(def, level) {
    var out = [];
    for (var i = 0; i < def.skills.length; i++) {
      if (level >= def.skills[i][1]) out.push(def.skills[i][0]);
    }
    return out;
  }

  function statsFor(g, def, equip) {
    var M = model();
    var n = levelOf(g.xp) - 1;
    var s = {
      maxHp: def.hp + def.grow.hp * n,
      maxMp: def.mp + def.grow.mp * n,
      str: def.str + def.grow.str * n,
      def: def.def + def.grow.def * n,
      mag: def.mag + def.grow.mag * n,
      agi: def.agi + def.grow.agi * n
    };
    if (equip) {
      for (var i = 0; i < SLOTS.length; i++) {
        var gr = M.gear[equip[SLOTS[i]]];
        if (!gr) continue;
        var st = gr.stats;
        if (st.hp) s.maxHp += st.hp;
        if (st.mp) s.maxMp += st.mp;
        if (st.str) s.str += st.str;
        if (st.def) s.def += st.def;
        if (st.mag) s.mag += st.mag;
        if (st.agi) s.agi += st.agi;
      }
    }
    s.maxHp = Math.max(1, s.maxHp);
    s.maxMp = Math.max(0, s.maxMp);
    s.str = Math.max(0, s.str); s.def = Math.max(0, s.def);
    s.mag = Math.max(0, s.mag); s.agi = Math.max(0, s.agi);
    return s;
  }

  function recalc(g) {
    if (!g || typeof g !== 'object') return g;
    var M = model();
    g.xp = Math.max(0, intv(g.xp, 0));
    g.gold = Math.max(0, intv(g.gold, 0));
    g.level = levelOf(g.xp);
    if (!Array.isArray(g.heroes)) return g;
    for (var i = 0; i < g.heroes.length; i++) {
      var h = g.heroes[i];
      if (!h || typeof h !== 'object') continue;
      var def = defFor(h, i);
      if (!h.id) h.id = def.id;
      if (!h.cls) h.cls = def.cls;
      if (!h.name) h.name = def.name;
      if (!h.equip || typeof h.equip !== 'object') h.equip = equipTemplate();
      for (var e = 0; e < SLOTS.length; e++) {
        var sl = SLOTS[e];
        if (!(sl in h.equip) || !M.gear[h.equip[sl]]) h.equip[sl] = h.equip[sl] && M.gear[h.equip[sl]] ? h.equip[sl] : null;
      }
      var s = statsFor(g, def, h.equip);
      var oldMaxHp = (typeof h.maxHp === 'number' && isFinite(h.maxHp)) ? h.maxHp : s.maxHp;
      var oldMaxMp = (typeof h.maxMp === 'number' && isFinite(h.maxMp)) ? h.maxMp : s.maxMp;
      var oldHp = (typeof h.hp === 'number' && isFinite(h.hp)) ? h.hp : oldMaxHp;
      var oldMp = (typeof h.mp === 'number' && isFinite(h.mp)) ? h.mp : oldMaxMp;
      if (oldHp < 0) oldHp = 0; if (oldHp > oldMaxHp) oldHp = oldMaxHp;
      if (oldMp < 0) oldMp = 0; if (oldMp > oldMaxMp) oldMp = oldMaxMp;

      h.level = g.level;
      h.maxHp = s.maxHp; h.maxMp = s.maxMp;
      h.str = s.str; h.def = s.def; h.mag = s.mag; h.agi = s.agi;

      var hp = oldHp;
      if (hp > 0) hp = clamp(hp + (s.maxHp - oldMaxHp), 1, s.maxHp);
      h.hp = hp;
      var mp = oldMp;
      if (mp > 0) mp = clamp(mp + (s.maxMp - oldMaxMp), 0, s.maxMp);
      if (s.maxMp <= 0) mp = 0;
      h.mp = mp;
      h.abilities = unlockedSkills(def, g.level);
    }
    return g;
  }

  function newGame() {
    var M = model();
    var startItems = {};
    for (var k = 0; k < M.itemOrder.length; k++) {
      var ik = M.itemOrder[k];
      startItems[ik] = Math.max(0, intv(M.startingItems[ik], 0));
    }
    var g = {
      map: 'village', x: 12, y: 24, facing: 'up', stage: 'arrive', flags: {}, won: {},
      rng: 12345, gold: 0, xp: 0, level: 1,
      items: startItems,
      gear: {},
      heroes: []
    };
    for (var i = 0; i < M.heroes.length; i++) {
      var d = M.heroes[i];
      g.heroes.push({
        id: d.id, name: d.name, cls: d.cls, level: 1,
        hp: d.hp, maxHp: d.hp, mp: d.mp, maxMp: d.mp,
        str: d.str, def: d.def, mag: d.mag, agi: d.agi,
        poison: false, equip: equipTemplate(), abilities: []
      });
    }
    return recalc(g);
  }

  /* Mulberry32, identical family to the field battle stream. */
  function random(g) {
    if (!g || typeof g !== 'object') return 0;
    var s = ((intv(g.rng, 0) >>> 0) + 0x6D2B79F5) >>> 0;
    g.rng = s;
    var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function gain(g, xp, gold) {
    if (!g || typeof g !== 'object') return null;
    var addXp = Math.max(0, intv(xp, 0));
    var addGold = Math.max(0, intv(gold, 0));
    var before = levelOf(g.xp);
    g.xp = Math.max(0, intv(g.xp, 0)) + addXp;
    g.gold = Math.max(0, intv(g.gold, 0)) + addGold;
    recalc(g);
    var after = g.level;
    return { xp: addXp, gold: addGold, level: after, levels: after - before, levelUp: after > before };
  }

  function clearAilment(h) {
    if (!h) return;
    h.poison = false; h.poisoned = false;
    if (h.status === 'poison') h.status = null;
    if (h.ailment === 'poison') h.ailment = null;
    var lists = ['statuses', 'ailments'];
    for (var i = 0; i < lists.length; i++) {
      var a = h[lists[i]];
      if (Array.isArray(a)) {
        var out = [];
        for (var j = 0; j < a.length; j++) if (a[j] !== 'poison') out.push(a[j]);
        h[lists[i]] = out;
      }
    }
  }
  function isPoisoned(h) {
    if (!h) return false;
    if (h.poison || h.poisoned) return true;
    if (h.status === 'poison' || h.ailment === 'poison') return true;
    var lists = ['statuses', 'ailments'];
    for (var i = 0; i < lists.length; i++) {
      if (Array.isArray(h[lists[i]]) && h[lists[i]].indexOf('poison') >= 0) return true;
    }
    return false;
  }

  function rest(g) {
    if (!g || typeof g !== 'object') return g;
    recalc(g);
    for (var i = 0; i < g.heroes.length; i++) {
      var h = g.heroes[i];
      if (!h || typeof h !== 'object') continue;
      h.hp = h.maxHp; h.mp = h.maxMp;
      clearAilment(h);
    }
    return g;
  }

  function resolveHero(g, target) {
    if (!g || !Array.isArray(g.heroes)) return -1;
    if (typeof target === 'number') {
      return (target >= 0 && target < g.heroes.length && Math.floor(target) === target) ? target : -1;
    }
    if (typeof target === 'string') {
      for (var i = 0; i < g.heroes.length; i++) {
        var h = g.heroes[i];
        if (h && (h.id === target || h.name === target)) return i;
      }
    }
    return -1;
  }

  function revive(g, target) {
    var idx = resolveHero(g, target);
    if (idx < 0) return false;
    var h = g.heroes[idx];
    recalc(g);
    h.hp = h.maxHp; h.mp = h.maxMp;
    clearAilment(h);
    return true;
  }

  function useItem(g, key, target) {
    var M = model();
    var item = M.items[key];
    if (!g || !item) return { ok: false, msg: 'NO EFFECT.' };
    if (!g.items || typeof g.items !== 'object') g.items = {};
    var idx = resolveHero(g, target);
    if (idx < 0) return { ok: false, msg: 'NO TARGET.' };
    var h = g.heroes[idx];
    var count = Math.max(0, intv(g.items[key], 0));
    if (count <= 0) return { ok: false, msg: 'NONE LEFT.' };
    var name = String(h.name || 'HERO');
    if (key === 'potion' || key === 'greater') {
      var heal = item.heal !== undefined ? item.heal : (key === 'potion' ? 30 : 100);
      if (h.hp <= 0) return { ok: false, msg: 'CANNOT HEAL THE FALLEN.' };
      if (h.hp >= h.maxHp) return { ok: false, msg: 'HP IS ALREADY FULL.' };
      var amount = Math.min(heal, h.maxHp - h.hp);
      h.hp += amount; g.items[key] = count - 1;
      return { ok: true, used: key, amount: amount, msg: name + ' +' + amount + ' HP.' };
    }
    if (key === 'ether') {
      if (h.hp <= 0) return { ok: false, msg: 'CANNOT AID THE FALLEN.' };
      if (h.maxMp <= 0 || h.mp >= h.maxMp) return { ok: false, msg: 'MP IS ALREADY FULL.' };
      var mpRestore = item.mp !== undefined ? item.mp : 15;
      var gainMp = Math.min(mpRestore, h.maxMp - h.mp);
      h.mp += gainMp; g.items[key] = count - 1;
      return { ok: true, used: key, amount: gainMp, msg: name + ' +' + gainMp + ' MP.' };
    }
    if (key === 'antidote') {
      if (!isPoisoned(h)) return { ok: false, msg: 'NOT POISONED.' };
      clearAilment(h); g.items[key] = count - 1;
      return { ok: true, used: key, msg: name + ' IS CURED.' };
    }
    if (key === 'leaf') {
      if (h.hp > 0) return { ok: false, msg: 'NOT FALLEN.' };
      h.hp = Math.max(1, Math.floor(h.maxHp / 2));
      g.items[key] = count - 1;
      return { ok: true, used: key, msg: name + ' REVIVED!' };
    }
    return { ok: false, msg: 'NO EFFECT.' };
  }

  function canEquip(heroId, gear) {
    return !!(gear && (!gear.who || gear.who.indexOf(heroId) >= 0));
  }

  function equip(g, heroTarget, gearId) {
    var M = model();
    var idx = resolveHero(g, heroTarget);
    if (idx < 0) return false;
    var h = g.heroes[idx], gr = M.gear[gearId];
    if (!gr) return false;
    if (!h.equip || typeof h.equip !== 'object') h.equip = equipTemplate();
    if (!canEquip(h.id, gr)) return false;
    g.gear = g.gear && typeof g.gear === 'object' ? g.gear : {};
    if (intv(g.gear[gearId], 0) <= 0) return false;
    var old = h.equip[gr.slot];
    if (old && M.gear[old]) g.gear[old] = intv(g.gear[old], 0) + 1;
    g.gear[gearId] = intv(g.gear[gearId], 0) - 1;
    if (g.gear[gearId] <= 0) delete g.gear[gearId];
    h.equip[gr.slot] = gearId;
    recalc(g);
    return true;
  }

  function unequip(g, heroTarget, slot) {
    var idx = resolveHero(g, heroTarget);
    if (idx < 0 || SLOTS.indexOf(slot) < 0) return false;
    var h = g.heroes[idx];
    if (!h.equip || !h.equip[slot]) return false;
    var old = h.equip[slot];
    g.gear = g.gear && typeof g.gear === 'object' ? g.gear : {};
    g.gear[old] = intv(g.gear[old], 0) + 1;
    h.equip[slot] = null;
    recalc(g);
    return true;
  }

  function hasFlag(g, names) {
    var f = g && g.flags && typeof g.flags === 'object' ? g.flags : null;
    if (!f) return false;
    for (var i = 0; i < names.length; i++) if (f[names[i]]) return true;
    return false;
  }

  function objective(g) {
    var atlas = root.Atlas;
    if (!atlas && typeof globalThis !== 'undefined') atlas = globalThis.Atlas;
    if (atlas && typeof atlas.objective === 'function') return atlas.objective(g);
    return '';
  }

  var RPG = {
    newGame: newGame,
    gain: gain,
    rest: rest,
    random: random,
    revive: revive,
    useItem: useItem,
    equip: equip,
    unequip: unequip,
    canEquip: canEquip,
    recalc: recalc,
    levelForXp: levelOf,
    nextXp: nextXp,
    objective: objective
  };
  function defineView(name, get) {
    Object.defineProperty(RPG, name, { enumerable: true, get: get });
  }
  defineView('XP_TABLE', function () { return model().xpTable.slice(); });
  defineView('ITEM_KEYS', function () { return model().itemOrder.slice(); });
  defineView('ITEMS', function () { return model().items; });
  defineView('GEAR', function () { return model().gear; });
  defineView('GEAR_IDS', function () { return model().gearOrder.slice(); });
  defineView('HEROES', function () { return model().heroes; });
  window.RPG = RPG;

  /* ================================================================== *
   * TOWN OVERLAY
   * ================================================================== */
  var C = {
    screen: '#070f1f', panel: '#0c1830', panelHi: '#152747',
    divider: '#2b4166', rule: '#3a5175', text: '#f4f0e2',
    gold: '#ffd35a', goldHi: '#fff2b0', goldDim: '#e2a843',
    muted: '#8ea6c8', steel: '#a9c2e2',
    hp: '#5dd06a', hpHi: '#a6f29c', hpBack: '#1a2d4a',
    mp: '#4dbbe8', mpHi: '#a9edff', dim: '#e06060', note: '#ffb07a'
  };
  var ui = null;

  /* ---------- pixel helpers ---------- */
  function px(ctx, x, y, w, h, c) {
    if (!ctx || typeof ctx.fillRect !== 'function' || w <= 0 || h <= 0) return;
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function Pbox(ctx, x, y, w, h) {
    if (window.Pixel && typeof window.Pixel.box === 'function') {
      window.Pixel.box(ctx, x, y, w, h);
    } else {
      px(ctx, x, y, w, h, C.panel); px(ctx, x, y, w, 1, C.text); px(ctx, x, y + h - 1, w, 1, C.text);
      px(ctx, x, y, 1, h, C.text); px(ctx, x + w - 1, y, 1, h, C.text);
    }
  }
  function Ptext(ctx, s, x, y, c) {
    if (window.Pixel && typeof window.Pixel.text === 'function') {
      window.Pixel.text(ctx, s, x, y, c);
    } else {
      px(ctx, x, y, String(s).length * 8 - 2, 7, c || C.text);
    }
  }
  function tw(s) { var n = String(s == null ? '' : s).length; return n ? n * 8 - 3 : 0; }
  function centerText(ctx, s, y, c) { Ptext(ctx, s, Math.round((W - tw(s)) / 2), y, c); }
  function rightText(ctx, s, rightEdge, y, c) { Ptext(ctx, s, rightEdge - tw(s), y, c); }
  function gem(ctx, x, y, c, hi, lo) {
    px(ctx, x + 2, y, 3, 1, c); px(ctx, x + 1, y + 1, 5, 5, c); px(ctx, x + 2, y + 6, 3, 1, c);
    px(ctx, x + 2, y + 1, 2, 2, hi); px(ctx, x + 4, y + 4, 2, 2, lo);
  }
  function drawPtr(ctx, x, y, c) {
    var ws = [1, 2, 3, 4, 3, 2, 1];
    for (var r = 0; r < 7; r++) px(ctx, x, y + r, ws[r], 1, c);
  }
  function drawBar(ctx, x, y, segs, filled, color, hi) {
    filled = clamp(intv(filled, 0), 0, segs);
    for (var i = 0; i < segs; i++) {
      var sx = x + i * 6;
      px(ctx, sx, y, 5, 4, C.hpBack); px(ctx, sx, y, 5, 1, '#243c60');
      if (i < filled) { px(ctx, sx, y, 5, 4, color); px(ctx, sx, y, 5, 1, hi); }
    }
  }
  function wrap(str, max) {
    var s = String(str == null ? '' : str).toUpperCase().replace(/\s+/g, ' ').trim();
    if (!s) return [''];
    var words = s.split(' '), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!w) continue;
      while (w.length > max) {
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(w.slice(0, max)); w = w.slice(max);
      }
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= max) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  function heroDef(h, i) {
    var heroes = model().heroes;
    if (h && h.id) for (var k = 0; k < heroes.length; k++) if (heroes[k].id === h.id) return heroes[k];
    return heroes.length ? heroes[(i || 0) % heroes.length] : { id: 'hero', name: 'HERO', cls: '', color: '#8ea6c8', hi: '#cfe0f2', lo: '#5f7fae' };
  }
  function bonusText(gr) {
    var parts = [];
    for (var i = 0; i < STAT_KEYS.length; i++) {
      var k = STAT_KEYS[i];
      if (gr.stats[k]) parts.push(STAT_LABEL[k] + '+' + gr.stats[k]);
    }
    return parts.join(' ');
  }
  function primaryBonus(gr) {
    var order = ['str', 'mag', 'def', 'agi', 'hp', 'mp'];
    var best = null;
    for (var i = 0; i < order.length; i++) {
      var k = order[i];
      if (gr.stats[k] && (!best || gr.stats[k] > gr.stats[best])) best = k;
    }
    if (!best) return '';
    return STAT_LABEL[best] + '+' + gr.stats[best];
  }
  function whoText(gr) {
    if (!gr.who || !gr.who.length) return 'ALL HEROES';
    var heroes = model().heroes, parts = [];
    for (var i = 0; i < gr.who.length; i++) {
      var nm = String(gr.who[i]).toUpperCase();
      for (var k = 0; k < heroes.length; k++) if (heroes[k].id === gr.who[i]) nm = heroes[k].name.toUpperCase();
      parts.push(nm);
    }
    return 'FOR ' + parts.join(', ');
  }
  function ownedTotal(g, en) {
    if (!en.gear) return intv(g.items && g.items[en.id], 0);
    var n = intv(g.gear && g.gear[en.id], 0);
    var hs = g.heroes || [];
    for (var i = 0; i < hs.length; i++) {
      var eq = hs[i] && hs[i].equip;
      if (eq) for (var s = 0; s < SLOTS.length; s++) if (eq[SLOTS[s]] === en.id) n++;
    }
    return n;
  }

  /* ---------- frame and scenes ---------- */
  function hint(ctx, s) { centerText(ctx, s, 225, C.muted); }
  function drawFrame(ctx, title) {
    px(ctx, 0, 0, W, H, C.screen);
    var stars = [[4, 8], [250, 14], [3, 118], [252, 150], [5, 208], [250, 196], [22, 3], [234, 3]];
    for (var i = 0; i < stars.length; i++) px(ctx, stars[i][0], stars[i][1], 1, 1, '#16253f');
    centerText(ctx, title, 6, C.gold);
    var tx = Math.round((W - tw(title)) / 2);
    if (tx - 14 > 10) {
      px(ctx, 10, 9, tx - 16, 1, C.goldDim);
      px(ctx, tx + tw(title) + 9, 9, W - 11 - (tx + tw(title) + 9), 1, C.goldDim);
    }
    Pbox(ctx, 8, 20, 240, 196);
  }

  function drawScene(ctx, kind, cx, y, t, s) {
    s = s || 2;
    var ox = Math.round(cx - 24 * s), oy = Math.round(y);
    function q(x, yy, w, h, c) { px(ctx, ox + x * s, oy + yy * s, w * s, h * s, c); }
    var flick = (Math.floor(t * 7) % 2) === 0;
    var i, x;

    if (kind === 'inn') {
      q(0, 0, 48, 21, '#1b2947');
      for (i = 0; i < 48; i += 8) q(i, 0, 1, 21, '#15213b');
      q(0, 1, 48, 1, '#243a60');
      q(0, 21, 48, 7, '#3a2a30'); q(0, 21, 48, 1, '#6a4029');
      for (x = 4; x < 48; x += 8) q(x, 23, 1, 5, '#2c1e26');
      /* night window */
      q(3, 2, 14, 12, '#6a4029'); q(3, 2, 14, 1, '#a2683d');
      q(4, 3, 12, 10, '#12264d'); q(4, 3, 12, 1, '#0c1c3a');
      q(11, 5, 2, 2, '#fff2b0'); q(12, 4, 1, 1, '#fff2b0'); q(10, 6, 1, 1, '#fff2b0');
      q(6, 5, 1, 1, '#8ea6c8'); q(8, 9, 1, 1, '#8ea6c8'); q(13, 9, 1, 1, '#5f7fae');
      q(4, 3, 2, 10, '#e8d6a8'); q(5, 3, 1, 10, '#fff0c8');
      q(14, 3, 2, 10, '#b79766'); q(14, 3, 1, 10, '#e8d6a8');
      q(9, 3, 2, 10, '#6a4029'); q(4, 8, 12, 1, '#6a4029');
      q(2, 14, 16, 2, '#8a5a3c'); q(2, 15, 16, 1, '#44261a');
      /* bed */
      q(19, 8, 2, 16, '#44261a'); q(20, 8, 1, 15, '#8a5a3c'); q(20, 8, 2, 1, '#b9793d');
      q(22, 20, 23, 2, '#3a2118'); q(22, 21, 2, 3, '#44261a'); q(42, 21, 2, 3, '#44261a');
      q(22, 14, 22, 5, '#6a4029'); q(22, 13, 22, 4, '#f1e2c0'); q(22, 13, 22, 1, '#fff8e8');
      q(23, 11, 6, 4, '#fff8e8'); q(23, 11, 6, 1, '#ffffff'); q(23, 14, 6, 1, '#c9b78f');
      q(29, 13, 15, 5, '#d94a3d'); q(29, 13, 15, 1, '#ff6a55'); q(29, 17, 15, 1, '#9c2038');
      q(29, 15, 15, 1, '#b3323a'); q(36, 13, 1, 5, '#9c2038');
      /* rug and candle table */
      q(7, 22, 13, 4, '#2f5f6a'); q(8, 22, 11, 1, '#57b5ad'); q(8, 25, 11, 1, '#1f4858');
      q(10, 23, 7, 2, '#c9a05a');
      q(14, 18, 5, 1, '#8a5a3c'); q(15, 19, 1, 3, '#5a3a2c'); q(17, 19, 1, 3, '#5a3a2c');
      q(16, 15, 1, 3, '#f4f0e2'); q(15, 14, 3, 1, '#ff9a32'); q(16, 13, 1, 2, '#ffd35a');
      if (flick) q(16, 12, 1, 1, '#fff2b0');
      return;
    }

    if (kind === 'temple') {
      q(0, 0, 48, 28, '#0c1330');
      for (i = 0; i < 5; i++) q(0, 3 + i * 5, 48, 1, '#101a3a');
      function pillar(x0) {
        q(x0, 1, 5, 24, '#0b1120'); q(x0 + 1, 1, 3, 24, '#33445f'); q(x0 + 1, 1, 1, 24, '#587392');
        q(x0 + 3, 1, 1, 24, '#1b2740'); q(x0 - 1, 1, 7, 3, '#425876'); q(x0 - 1, 1, 7, 1, '#7e99b8');
        q(x0 - 1, 23, 7, 3, '#2b3b57'); q(x0 - 1, 23, 7, 1, '#7089a8');
      }
      pillar(2); pillar(41);
      q(0, 24, 48, 4, '#1a2338'); q(0, 24, 48, 1, '#2d3d5b');
      for (x = 8; x < 48; x += 10) q(x, 25, 1, 3, '#131a2b');
      /* pedestal and candles */
      q(16, 25, 16, 2, '#2b3b57'); q(17, 23, 14, 2, '#3c4f6d'); q(17, 23, 14, 1, '#7089a8');
      q(19, 21, 10, 2, '#425876'); q(19, 21, 10, 1, '#8ea6c8');
      q(14, 18, 2, 6, '#f4f0e2'); q(14, 17, 2, 1, '#ffd35a'); q(15, 16, 1, 1, '#ff9a32');
      q(32, 18, 2, 6, '#f4f0e2'); q(32, 17, 2, 1, '#ffd35a'); q(33, 16, 1, 1, '#ff9a32');
      if (flick) { q(15, 15, 1, 1, '#fff2b0'); q(33, 15, 1, 1, '#fff2b0'); }
      var bob = Math.round(Math.sin(t * 2) * 1), cy = 6 + bob;
      /* light shaft from above */
      q(23, 1, 2, cy, '#123a58'); q(24, 1, 1, cy, '#3b94ad');
      q(18, cy + 2, 12, 7, '#123250'); q(20, cy + 1, 8, 9, '#17456a');
      /* floating crystal */
      q(23, cy, 2, 1, '#c7fbff'); q(22, cy + 1, 4, 2, '#3fd0ea');
      q(21, cy + 3, 6, 4, '#1f8fbc'); q(22, cy + 7, 4, 2, '#145f86'); q(23, cy + 9, 2, 1, '#0c3a58');
      q(22, cy + 1, 1, 3, '#e6ffff'); q(23, cy + 3, 1, 2, '#8cf2ff'); q(24, cy + 5, 1, 2, '#1c5b7c');
      if (flick) { q(17, cy + 3, 1, 1, '#fff2b0'); q(30, cy + 6, 1, 1, '#7fd8e8'); q(24, cy - 2, 1, 1, '#fff8d0'); }
      else { q(31, cy + 2, 1, 1, '#7fd8e8'); q(16, cy + 7, 1, 1, '#3b94ad'); }
      return;
    }

    if (kind === 'smith') {
      q(0, 0, 48, 21, '#1c1420');
      for (i = 0; i < 4; i++) q(0, 4 + i * 5, 48, 1, '#251a26');
      for (i = 0; i < 6; i++) q((i * 9 + 3) % 48, 5 + (i % 4) * 5, 1, 4, '#251a26');
      q(0, 21, 48, 7, '#262030'); q(0, 21, 48, 1, '#3a3040');
      /* chimney and furnace */
      q(33, 2, 8, 6, '#3a2a30'); q(34, 2, 6, 6, '#4a3640'); q(33, 1, 8, 1, '#56607a');
      q(35 + ((Math.floor(t * 2)) % 4), 0, 1, 1, '#56607a');
      q(30, 6, 16, 16, '#2a1c24'); q(31, 7, 14, 14, '#4a3a40'); q(31, 7, 14, 1, '#6a565c');
      q(33, 10, 10, 12, '#14101a'); q(34, 9, 8, 2, '#14101a'); q(33, 21, 10, 1, '#3a2a30');
      /* fire */
      var f = Math.floor(t * 8) % 2;
      q(35, 18, 6, 4, '#e86128'); q(36, 16, 4, 3, '#ff9a32'); q(36 + f, 14, 3, 2, '#ffb13b');
      q(37, 13, 2, 1, '#ffd35a'); q(37, 19, 3, 1, '#ffd35a'); if (f) q(38, 12, 1, 1, '#fff2b0');
      q(34, 9, 1, 1, '#ff9a32'); q(42, 9, 1, 1, '#ffd35a');
      /* anvil */
      q(11, 22, 12, 2, '#1a1620'); q(10, 23, 14, 2, '#33404f'); q(10, 23, 14, 1, '#4a5668');
      q(14, 19, 6, 3, '#3a4656'); q(14, 19, 2, 3, '#4a5668');
      q(9, 16, 14, 3, '#4a5668'); q(9, 16, 14, 1, '#b8c4d2'); q(10, 17, 12, 1, '#7d8a9c');
      q(9, 18, 14, 1, '#33404f'); q(21, 17, 4, 2, '#7d8a9c'); q(24, 17, 1, 1, '#b8c4d2');
      /* glowing blade on the anvil */
      q(13, 14, 7, 1, '#eef4f7'); q(14, 15, 6, 1, '#bccbd8');
      q(19, 14, 2, 1, '#ffd35a'); q(20, 14, 1, 1, '#fff2b0'); q(12, 14, 1, 2, '#ffd05a');
      /* hammer */
      q(26, 11, 1, 11, '#8a5a3c'); q(26, 11, 1, 8, '#b9793d');
      q(24, 9, 5, 3, '#7d8a9c'); q(24, 9, 5, 1, '#b8c4d2'); q(24, 11, 5, 1, '#4a5668');
      /* sparks */
      for (i = 0; i < 3; i++) {
        var ph = ((t * 1.7 + i * 0.37) % 1 + 1) % 1;
        var sx = 13 + ((i * 5) % 7), sy = 13 - Math.round(ph * 9);
        q(sx, Math.max(2, sy), 1, 1, i % 2 ? '#ffd35a' : '#ff9a32');
      }
      return;
    }

    if (kind === 'shop') {
      q(0, 0, 48, 22, '#132238'); q(0, 1, 48, 1, '#1c3050');
      for (i = 0; i < 48; i += 12) q(i, 2, 1, 20, '#101c30');
      function shelf(y0) {
        q(2, y0, 44, 2, '#6a4029'); q(2, y0, 44, 1, '#a2683d');
        q(4, y0 + 2, 2, 1, '#3a2118'); q(42, y0 + 2, 2, 1, '#3a2118');
      }
      shelf(5); shelf(12);
      /* top shelf bottles */
      q(7, 0, 2, 1, '#c9a05a'); q(6, 1, 4, 4, '#d94a3d'); q(7, 2, 1, 2, '#ff8f7a'); q(8, 1, 2, 1, '#9c2038');
      q(15, 0, 2, 1, '#c9a05a'); q(14, 1, 4, 4, '#2f8fc4'); q(15, 2, 1, 2, '#8cf2ff'); q(16, 1, 2, 1, '#1c5b7c');
      q(23, 0, 2, 1, '#c9a05a'); q(22, 1, 4, 4, '#3fae62'); q(23, 2, 1, 2, '#93e88f'); q(24, 1, 2, 1, '#1e6a3c');
      q(32, 0, 2, 1, '#c9a05a'); q(30, 1, 6, 4, '#e6a23c'); q(31, 2, 2, 2, '#fff2b0'); q(34, 1, 2, 1, '#a56622');
      q(40, 1, 5, 4, '#8f58e3'); q(41, 2, 1, 2, '#c79cff'); q(40, 1, 5, 1, '#512e8d');
      /* second shelf bottles and jars */
      q(8, 8, 5, 4, '#2f4f6c'); q(8, 8, 5, 1, '#8ea6c8'); q(9, 9, 3, 2, '#4fae62'); q(10, 9, 1, 2, '#a4e27f');
      q(19, 7, 2, 1, '#c9a05a'); q(18, 8, 4, 4, '#8f58e3'); q(19, 9, 1, 2, '#c79cff');
      q(28, 9, 3, 3, '#e6c387'); q(29, 9, 1, 1, '#fff2b0');
      q(34, 9, 3, 3, '#2f9a92'); q(35, 9, 1, 1, '#8cf2ff');
      q(40, 8, 5, 4, '#d94a3d'); q(41, 9, 1, 2, '#ffb07a'); q(42, 8, 1, 1, '#fff2b0');
      /* counter */
      q(0, 22, 48, 1, '#8a5a3c'); q(0, 23, 48, 1, '#5a3a2c'); q(0, 24, 48, 4, '#3a2a30');
      for (x = 6; x < 48; x += 8) q(x, 24, 1, 4, '#2a1c26');
      var gl = Math.floor(t * 2) % 3;
      q(8 + gl * 12, 2, 1, 1, '#ffffff');
      if (gl === 1) q(32, 4, 1, 1, '#ffffff');
      return;
    }

    if (kind === 'tavern') {
      q(0, 0, 48, 21, '#241a30'); q(0, 1, 48, 1, '#38284a');
      q(6, 1, 1, 20, '#3a2a40'); q(41, 1, 1, 20, '#3a2a40');
      q(2, 6, 10, 1, '#6a4029'); q(2, 7, 10, 1, '#3a2118');
      q(4, 3, 2, 3, '#3fae62'); q(8, 2, 2, 4, '#2f8fc4');
      /* hanging lantern */
      q(36, 0, 1, 3, '#4a3a50'); q(34, 3, 6, 1, '#b9822f'); q(35, 4, 4, 6, '#ffd35a');
      q(36, 5, 2, 4, '#fff2b0'); q(35, 4, 1, 6, '#c9902f'); q(34, 10, 6, 1, '#b9822f'); q(36, 11, 1, 2, '#4a3a50');
      if (flick) q(36, 3, 2, 1, '#ff9a32');
      /* bar top */
      q(0, 19, 48, 1, '#d99c5c'); q(0, 20, 48, 2, '#6a4029'); q(0, 22, 48, 6, '#3a2620');
      for (x = 8; x < 46; x += 9) q(x, 22, 1, 6, '#2a1a1a');
      /* foaming mug */
      q(12, 12, 10, 7, '#c98b4a'); q(12, 12, 10, 1, '#e5b277'); q(13, 13, 2, 5, '#e5b277');
      q(19, 13, 2, 5, '#8a5a30'); q(12, 18, 10, 1, '#6b432b');
      q(22, 13, 3, 5, '#8a5a3c'); q(24, 14, 1, 3, '#3a2118'); q(22, 13, 3, 1, '#c98b4a'); q(22, 17, 3, 1, '#6b432b');
      q(12, 10, 10, 2, '#fff8e8'); q(11, 11, 2, 1, '#fff8e8'); q(14, 9, 2, 1, '#fff8e8');
      q(18, 9, 3, 1, '#fff8e8'); q(21, 11, 2, 1, '#fff8e8'); q(13, 11, 2, 1, '#e8d6a8'); q(17, 11, 1, 1, '#e8d6a8');
      if (Math.floor(t * 2) % 2) q(14 + (Math.floor(t * 3) % 4), 6, 1, 1, '#fff8e8');
      /* small second mug */
      q(31, 15, 7, 4, '#c98b4a'); q(31, 15, 7, 1, '#e5b277'); q(32, 16, 1, 3, '#e5b277');
      q(33, 15, 2, 1, '#8a5a30'); q(31, 14, 7, 1, '#fff8e8'); q(38, 16, 2, 2, '#8a5a3c'); q(31, 18, 7, 1, '#6b432b');
      return;
    }
  }

  /* ---------- view factories ---------- */
  function menuView() { return { type: 'menu', cur: 0 }; }
  function heroView(idx) { return { type: 'hero', hero: idx, cur: 0 }; }

  function parseRumorList(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (Array.isArray(r)) {
        out.push([String(r[0] == null ? '' : r[0]), String(r[1] == null ? '' : r[1])]);
      } else if (r && typeof r === 'object') {
        out.push([
          String(r.title == null ? (r.name == null ? '' : r.name) : r.title),
          String(r.text == null ? (r.desc == null ? '' : r.desc) : r.text)
        ]);
      }
    }
    return out;
  }
  function townRumors() {
    if (ui && ui.rumors) return ui.rumors;
    return model().rumors;
  }
  function serviceCost(kind) {
    var M = model();
    var base = kind === 'temple' ? M.templeCost : M.innCost;
    var b = ui && ui.business;
    if (b && b.cost !== undefined && b.cost !== null && b.cost !== '' && isFinite(Number(b.cost))) {
      return Math.max(0, Math.floor(Number(b.cost)));
    }
    return base;
  }

  function innView(g) {
    var cost = serviceCost('inn');
    return {
      type: 'confirm', title: 'DRIFTWOOD INN', art: 'inn', cur: 0,
      lines: ['A WARM BED AND A HOT MEAL.', 'REST THE PARTY FOR ' + cost + ' GOLD?', 'YOU HAVE ' + intv(g.gold, 0) + ' GOLD.'],
      onYes: function () {
        if (!ui) return;
        var gg = ui.g;
        if (intv(gg.gold, 0) < cost) {
          showMsg(['NOT ENOUGH GOLD.', 'THE INN COSTS ' + cost + ' GOLD.'], 1);
          return;
        }
        gg.gold = intv(gg.gold, 0) - cost;
        RPG.rest(gg);
        showMsg(['THE PARTY RESTS.', 'HP AND MP FULLY RESTORED.'], 0);
      }
    };
  }

  function reviveConfirm(idx) {
    var cost = serviceCost('temple');
    return {
      type: 'confirm', title: 'TEMPLE BLESSING', art: 'temple', cur: 0,
      lines: [],
      onYes: function () {
        if (!ui) return;
        var gg = ui.g, hh = gg.heroes[idx];
        if (!hh) return;
        if (intv(gg.gold, 0) < cost) {
          showMsg(['NOT ENOUGH GOLD.', 'THE TEMPLE ASKS ' + cost + ' GOLD.'], 1);
          return;
        }
        gg.gold = intv(gg.gold, 0) - cost;
        RPG.revive(gg, idx);
        showMsg([String(hh.name).toUpperCase() + ' RETURNS TO THE LIGHT!'], 2);
      }
    };
  }

  function templeView(g) {
    var cur = 0;
    for (var i = 0; i < (g.heroes || []).length; i++) {
      if (g.heroes[i] && g.heroes[i].hp <= 0) { cur = i; break; }
    }
    return { type: 'temple', cur: cur };
  }

  function resolveStock(id, kind) {
    var M = model();
    var gear = M.gear[id], item = M.items[id];
    if (kind === 'smith') {
      if (gear) return { id: gear.id, data: gear, gear: true };
      if (item) return { id: item.id, data: item, gear: false };
    } else {
      if (item) return { id: item.id, data: item, gear: false };
      if (gear) return { id: gear.id, data: gear, gear: true };
    }
    return null;
  }
  function stockPrice(raw, fallback) {
    if (raw && raw.price !== undefined && raw.price !== null && raw.price !== '' && isFinite(Number(raw.price))) {
      return Math.max(0, Math.floor(Number(raw.price)));
    }
    return Math.max(0, intv(fallback, 0));
  }
  function shopList(kind, business) {
    var M = model();
    var out = [], i;
    var b = business !== undefined ? business : (ui && ui.business);
    var raw = b && Array.isArray(b.stock) ? b.stock : null;
    if (raw) {
      for (i = 0; i < raw.length; i++) {
        var e = raw[i];
        if (!e || typeof e !== 'object' || e.id == null) continue;
        var hit = resolveStock(String(e.id), kind);
        if (!hit) continue;
        out.push({ id: hit.id, name: hit.data.name, price: stockPrice(e, hit.data.price), gear: hit.gear, data: hit.data });
      }
      return out;
    }
    if (kind === 'smith') {
      for (i = 0; i < M.gearOrder.length; i++) {
        var gr = M.gear[M.gearOrder[i]];
        if (gr) out.push({ id: gr.id, name: gr.name, price: gr.price, gear: true, data: gr });
      }
    } else {
      for (i = 0; i < M.itemOrder.length; i++) {
        var it = M.items[M.itemOrder[i]];
        if (it) out.push({ id: it.id, name: it.name, price: it.price, gear: false, data: it });
      }
    }
    return out;
  }
  function merchantStockPrice(kind, business, id) {
    var b = business !== undefined ? business : (ui && ui.business);
    if (!b || !Array.isArray(b.stock)) return null;
    var best = null;
    for (var i = 0; i < b.stock.length; i++) {
      var e = b.stock[i];
      if (!e || typeof e !== 'object' || e.id == null) continue;
      if (String(e.id) !== id) continue;
      var hit = resolveStock(id, kind);
      var p = stockPrice(e, hit ? hit.data.price : 0);
      if (best === null || p < best) best = p;
    }
    return best;
  }
  function sellPrice(kind, business, entry, data) {
    var base = Math.max(0, intv(data && data.price, 0));
    var mp = merchantStockPrice(kind, business, entry.id);
    var ref = mp === null ? base : Math.min(base, mp);
    var price = Math.floor(ref / 2);
    if (mp !== null) price = Math.min(price, Math.max(0, mp - 1));
    return Math.max(0, price);
  }
  function sellList(kind, business) {
    if (!ui) return [];
    var g = ui.g, M = model(), out = [], i;
    var b = business !== undefined ? business : ui.business;
    var items = g.items && typeof g.items === 'object' ? g.items : {};
    var gear = g.gear && typeof g.gear === 'object' ? g.gear : {};
    function addItems() {
      for (i = 0; i < M.itemOrder.length; i++) {
        var iid = M.itemOrder[i], it = M.items[iid];
        if (!it) continue;
        var ic = intv(items[iid], 0);
        if (ic <= 0) continue;
        var ip = sellPrice(kind, b, { id: iid }, it);
        if (ip <= 0) continue;
        out.push({ id: iid, name: it.name, price: ip, gear: false, count: ic, data: it });
      }
    }
    function addGear() {
      for (i = 0; i < M.gearOrder.length; i++) {
        var gid = M.gearOrder[i], gr = M.gear[gid];
        if (!gr) continue;
        var gc = intv(gear[gid], 0);
        if (gc <= 0) continue;
        var gp = sellPrice(kind, b, { id: gid }, gr);
        if (gp <= 0) continue;
        out.push({ id: gid, name: gr.name, price: gp, gear: true, count: gc, data: gr });
      }
    }
    if (kind === 'smith') { addGear(); addItems(); }
    else { addItems(); addGear(); }
    return out;
  }
  function shopView(kind) {
    return { type: 'shop', kind: kind === 'smith' ? 'smith' : 'shop', mode: 'buy', cur: 0, top: 0 };
  }

  function buyConfirm(kind, en) {
    return {
      type: 'confirm', title: kind === 'smith' ? 'FORGE PURCHASE' : 'BUY SUPPLIES', cur: 0,
      lines: [],
      onYes: function () {
        if (!ui || !en) return;
        var gg = ui.g;
        if (intv(gg.gold, 0) < en.price) {
          showMsg(['NOT ENOUGH GOLD.'], 1);
          return;
        }
        gg.gold = intv(gg.gold, 0) - en.price;
        if (en.gear) {
          gg.gear = gg.gear && typeof gg.gear === 'object' ? gg.gear : {};
          gg.gear[en.id] = intv(gg.gear[en.id], 0) + 1;
        } else {
          gg.items = gg.items && typeof gg.items === 'object' ? gg.items : {};
          gg.items[en.id] = intv(gg.items[en.id], 0) + 1;
        }
        showMsg(['BOUGHT ' + en.name + '.', 'GOLD LEFT: ' + gg.gold], 2);
      }
    };
  }

  function sellConfirm(en) {
    return {
      type: 'confirm', title: en && en.gear ? 'SELL GEAR' : 'SELL ITEM', cur: 0,
      lines: [],
      onYes: function () {
        if (!ui || !en) return;
        var gg = ui.g;
        if (en.gear) {
          gg.gear = gg.gear && typeof gg.gear === 'object' ? gg.gear : {};
          if (intv(gg.gear[en.id], 0) <= 0) { showMsg(['NOT AVAILABLE.'], 1); return; }
          gg.gear[en.id] = intv(gg.gear[en.id], 0) - 1;
          if (gg.gear[en.id] <= 0) delete gg.gear[en.id];
        } else {
          gg.items = gg.items && typeof gg.items === 'object' ? gg.items : {};
          if (intv(gg.items[en.id], 0) <= 0) { showMsg(['NOT AVAILABLE.'], 1); return; }
          gg.items[en.id] = intv(gg.items[en.id], 0) - 1;
        }
        gg.gold = intv(gg.gold, 0) + Math.max(0, intv(en.price, 0));
        showMsg(['SOLD ' + en.name + '.', 'GOLD LEFT: ' + gg.gold], 2);
      }
    };
  }

  function tavernView() { return { type: 'tavern', cur: 0 }; }

  function rootView(kind, g) {
    if (kind === 'inn') return innView(g);
    if (kind === 'temple') return templeView(g);
    if (kind === 'smith' || kind === 'shop') return shopView(kind);
    if (kind === 'tavern') return tavernView();
    return menuView();
  }

  /* ---------- overlay state ---------- */
  function outClosed(key) { return key === 'b' || key === 'start'; }
  function finish() {
    if (!ui || ui.closed) return;
    ui.closed = true;
    var cb = ui.close;
    ui = null;
    if (cb) cb();
  }
  function back() {
    if (!ui) return;
    if (ui.stack.length <= 1) { finish(); return; }
    ui.stack.pop();
  }
  function push(v) { if (ui) ui.stack.push(v); }
  function showMsg(lines, popCount) {
    if (!ui) return;
    ui.stack.push({ type: 'msg', lines: lines || [''], back: Math.max(0, intv(popCount, 0)) });
  }
  function closeMsg(v) {
    if (!ui) return;
    var n = Math.max(0, intv(v.back, 0));
    if (n <= 0) { finish(); return; }
    while (n > 0 && ui.stack.length) { ui.stack.pop(); n--; }
    if (!ui.stack.length) finish();
  }
  function open(g, kind, close, business) {
    if (!g || typeof g !== 'object') return;
    if (ui) { var prev = ui; ui = null; if (prev && typeof prev.close === 'function') prev.close(); }
    kind = String(kind == null ? 'menu' : kind).toLowerCase();
    if (['menu', 'inn', 'temple', 'smith', 'shop', 'tavern'].indexOf(kind) < 0) kind = 'menu';
    var bus = business && typeof business === 'object' ? business : null;
    var rumors = bus && Array.isArray(bus.rumors) ? parseRumorList(bus.rumors) : null;
    ui = {
      g: g, kind: kind, business: bus, rumors: rumors,
      close: typeof close === 'function' ? close : null, stack: [], closed: false
    };
    ui.stack.push(rootView(kind, g));
  }

  function syncTop(v, vis, count) {
    v.top = clamp(intv(v.top, 0), 0, Math.max(0, count - vis));
  }

  function makeGearView(g, heroIdx, slot) {
    var M = model();
    var hero = g.heroes[heroIdx], list = [];
    var cur = hero && hero.equip ? hero.equip[slot] : null;
    for (var i = 0; i < M.gearOrder.length; i++) {
      var gr = M.gear[M.gearOrder[i]];
      if (!gr || gr.slot !== slot) continue;
      if (!RPG.canEquip(hero.id, gr)) continue;
      if (intv(g.gear && g.gear[gr.id], 0) > 0) list.push({ id: gr.id, name: gr.name });
    }
    if (cur && M.gear[cur]) list.push({ unequip: true, id: null, name: 'UNEQUIP', curName: M.gear[cur].name });
    return { type: 'gear', hero: heroIdx, slot: slot, list: list, cur: 0, top: 0 };
  }

  /* ---------- input ---------- */
  var KEYS = ['up', 'down', 'left', 'right', 'a', 'b', 'start'];
  function input(key) {
    if (!ui) return;
    var k = String(key == null ? '' : key).toLowerCase();
    if (KEYS.indexOf(k) < 0) return;
    var v = ui.stack[ui.stack.length - 1];
    if (!v) return;
    var g = ui.g, n, i;

    if (v.type === 'msg') {
      if (k === 'a' || k === 'b' || k === 'start') closeMsg(v);
      return;
    }

    if (v.type === 'confirm') {
      if (k === 'up' || k === 'down' || k === 'left' || k === 'right') { v.cur = 1 - v.cur; return; }
      if (k === 'a') {
        if (v.cur === 0) { if (typeof v.onYes === 'function') v.onYes(); }
        else back();
        return;
      }
      if (k === 'b') { back(); return; }
      return;
    }

    if (v.type === 'menu') {
      n = Math.max(1, (g.heroes || []).length);
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; return; }
      if (k === 'a') { if (g.heroes && g.heroes[v.cur]) push(heroView(v.cur)); return; }
      if (outClosed(k)) finish();
      return;
    }

    if (v.type === 'hero') {
      if (k === 'up') { v.cur = (v.cur + 3) % 4; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % 4; return; }
      if (k === 'b' || k === 'start') { back(); return; }
      if (k === 'a') {
        if (v.cur === 0) push({ type: 'items', hero: v.hero, cur: 0 });
        else if (v.cur === 1) push({ type: 'slots', hero: v.hero, cur: 0 });
        else if (v.cur === 2) {
          var h = g.heroes[v.hero];
          push({ type: 'rename', hero: v.hero, chars: String(h && h.name ? h.name : '').toUpperCase().slice(0, 8).split(''), row: 0, col: 0 });
        } else back();
      }
      return;
    }

    if (v.type === 'items') {
      var itemKeys = model().itemOrder;
      n = itemKeys.length;
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; return; }
      if (k === 'b' || k === 'start') { back(); return; }
      if (k === 'a') {
        var key = itemKeys[v.cur];
        if (intv(g.items && g.items[key], 0) <= 0) { showMsg(['NONE LEFT.'], 1); return; }
        push({ type: 'target', hero: v.hero, item: key, cur: clamp(v.hero, 0, Math.max(0, (g.heroes || []).length - 1)), note: '' });
      }
      return;
    }

    if (v.type === 'target') {
      n = Math.max(1, (g.heroes || []).length);
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; v.note = ''; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; v.note = ''; return; }
      if (k === 'b' || k === 'start') { back(); return; }
      if (k === 'a') {
        var res = RPG.useItem(g, v.item, v.cur);
        if (res && res.ok) showMsg([res.msg], 3);
        else { v.note = (res && res.msg) || 'NO EFFECT.'; }
      }
      return;
    }

    if (v.type === 'slots') {
      if (k === 'up') { v.cur = (v.cur + 2) % 3; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % 3; return; }
      if (k === 'b' || k === 'start') { back(); return; }
      if (k === 'a') push(makeGearView(g, v.hero, SLOTS[v.cur]));
      return;
    }

    if (v.type === 'gear') {
      n = v.list.length;
      if (n === 0) { if (k === 'b' || k === 'start') back(); return; }
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; syncTop(v, 7, n); return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; syncTop(v, 7, n); return; }
      if (k === 'b' || k === 'start') { back(); return; }
      if (k === 'a') {
        var opt = v.list[v.cur];
        if (!opt) return;
        if (opt.unequip) {
          var oldName = opt.curName;
          RPG.unequip(g, v.hero, v.slot);
          showMsg(['REMOVED ' + oldName + '.'], 2);
        } else if (RPG.equip(g, v.hero, opt.id)) {
          showMsg(['EQUIPPED ' + opt.name + '.'], 3);
        } else {
          showMsg(['CANNOT EQUIP.'], 1);
        }
      }
      return;
    }

    if (v.type === 'rename') {
      if (k === 'up') { v.row = (v.row + 3) % 4; return; }
      if (k === 'down') { v.row = (v.row + 1) % 4; return; }
      if (k === 'left') { v.col = (v.col + 8) % 9; return; }
      if (k === 'right') { v.col = (v.col + 1) % 9; return; }
      if (k === 'a') { if (v.chars.length < 8) v.chars.push(RENAME_ROWS[v.row].charAt(v.col)); return; }
      if (k === 'b') { if (v.chars.length > 0) v.chars.pop(); else back(); return; }
      if (k === 'start') {
        if (v.chars.length > 0) {
          var nm = v.chars.join(''), hh = g.heroes[v.hero];
          if (hh) hh.name = nm;
          showMsg(['NAME SET TO ' + nm + '.'], 2);
        }
      }
      return;
    }

    if (v.type === 'temple') {
      n = Math.max(1, (g.heroes || []).length);
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; return; }
      if (outClosed(k)) { finish(); return; }
      if (k === 'a') {
        var th = g.heroes[v.cur];
        if (!th) return;
        if (th.hp > 0) {
          showMsg([String(th.name).toUpperCase() + ' HAS NOT FALLEN.'], 1);
        } else {
          var cv = reviveConfirm(v.cur);
          var cname = String(th.name).toUpperCase();
          cv.lines = ['REVIVE ' + cname + ' FOR ' + serviceCost('temple') + ' GOLD?', 'YOU HAVE ' + intv(g.gold, 0) + ' GOLD.'];
          push(cv);
        }
      }
      return;
    }

    if (v.type === 'shop') {
      if (v.mode !== 'sell') v.mode = 'buy';
      if (k === 'left' || k === 'right') {
        v.mode = v.mode === 'sell' ? 'buy' : 'sell';
        v.cur = 0; v.top = 0;
        return;
      }
      var list = v.mode === 'sell' ? sellList(v.kind) : shopList(v.kind);
      n = list.length;
      if (n > 0 && v.cur >= n) v.cur = n - 1;
      else if (!n) v.cur = 0;
      if (k === 'up' && n > 0) { v.cur = (v.cur + n - 1) % n; syncTop(v, 8, n); return; }
      if (k === 'down' && n > 0) { v.cur = (v.cur + 1) % n; syncTop(v, 8, n); return; }
      if (outClosed(k)) { finish(); return; }
      if (k === 'a') {
        var en = list[v.cur];
        if (!en) return;
        var co = v.mode === 'sell' ? sellConfirm(en) : buyConfirm(v.kind, en);
        co.lines = [(v.mode === 'sell' ? 'SELL ' : 'BUY ') + en.name + ' FOR ' + en.price + ' GOLD?', 'YOU HAVE ' + intv(g.gold, 0) + ' GOLD.'];
        push(co);
      }
      return;
    }

    if (v.type === 'tavern') {
      var rumors = townRumors();
      n = rumors.length;
      if (outClosed(k)) { finish(); return; }
      if (!n) return;
      if (k === 'up') { v.cur = (v.cur + n - 1) % n; return; }
      if (k === 'down') { v.cur = (v.cur + 1) % n; return; }
      if (k === 'a' || k === 'right') push({ type: 'rumor', cur: v.cur });
      return;
    }

    if (v.type === 'rumor') {
      n = townRumors().length;
      if (!n) { if (k === 'b' || k === 'start') back(); return; }
      if (k === 'a' || k === 'right' || k === 'down') { v.cur = (v.cur + 1) % n; return; }
      if (k === 'left' || k === 'up') { v.cur = (v.cur + n - 1) % n; return; }
      if (k === 'b' || k === 'start') { back(); return; }
      return;
    }
  }

  /* ---------- drawing ---------- */
  function drawMenu(ctx, v, t) {
    var g = ui.g, heroes = g.heroes || [], i;
    drawFrame(ctx, 'PAUSE MENU');
    Pbox(ctx, 14, 29, 228, 36);
    Ptext(ctx, 'OBJECTIVE', 19, 33, C.gold);
    var ol = wrap(objective(g), 26);
    Ptext(ctx, ol[0] || '', 19, 44, C.text);
    if (ol[1]) Ptext(ctx, ol[1], 19, 54, C.text);
    Ptext(ctx, 'HERO', 34, 70, C.muted);
    Ptext(ctx, 'HP', 108, 70, C.muted);
    Ptext(ctx, 'MP', 178, 70, C.muted);
    px(ctx, 18, 80, 220, 1, C.divider);
    for (i = 0; i < 4 && i < heroes.length; i++) {
      var h = heroes[i], d = heroDef(h, i), top = 84 + i * 24, sel = i === v.cur;
      if (sel) { px(ctx, 16, top - 2, 224, 21, C.panelHi); drawPtr(ctx, 12, top, C.goldHi); }
      gem(ctx, 23, top, d.color, d.hi, d.lo);
      Ptext(ctx, h.name, 34, top, sel ? C.goldHi : C.text);
      Ptext(ctx, h.cls || d.cls, 34, top + 10, C.steel);
      var hp = intv(h.hp, 0), mh = Math.max(1, intv(h.maxHp, d.hp));
      var mp = intv(h.mp, 0), mm = Math.max(0, intv(h.maxMp, d.mp));
      Ptext(ctx, hp + '/' + mh, 108, top, hp > 0 ? C.hp : C.dim);
      Ptext(ctx, mp + '/' + mm, 178, top, mm > 0 ? C.mp : C.muted);
      drawBar(ctx, 108, top + 11, 7, mh > 0 ? Math.round(hp / mh * 7) : 0, C.hp, C.hpHi);
      drawBar(ctx, 178, top + 11, 6, mm > 0 ? Math.round(mp / mm * 6) : 0, C.mp, C.mpHi);
      px(ctx, 18, top + 20, 220, 1, '#1d3050');
    }
    Ptext(ctx, 'GOLD ' + intv(g.gold, 0), 20, 182, C.gold);
    rightText(ctx, 'LEVEL ' + levelOf(g.xp), 236, 182, C.gold);
    Ptext(ctx, 'XP ' + intv(g.xp, 0), 20, 193, C.steel);
    rightText(ctx, 'POTION X' + intv(g.items && g.items.potion, 0), 236, 193, C.steel);
    var nx = nextXp(g);
    Ptext(ctx, nx ? 'NEXT LEVEL: ' + nx + ' XP' : 'MAX LEVEL', 20, 204, C.muted);
    hint(ctx, 'A:SELECT  B:BACK  START:CLOSE');
  }

  function drawHero(ctx, v, t) {
    var g = ui.g, h = g.heroes[v.hero], d = heroDef(h, v.hero), i;
    drawFrame(ctx, h.name + ' - ' + (h.cls || d.cls));
    Pbox(ctx, 14, 28, 228, 98);
    Ptext(ctx, 'LEVEL ' + levelOf(g.xp), 20, 33, C.gold);
    rightText(ctx, h.cls || d.cls, 236, 33, C.steel);
    var hp = intv(h.hp, 0), mh = Math.max(1, intv(h.maxHp, d.hp));
    var mp = intv(h.mp, 0), mm = Math.max(0, intv(h.maxMp, d.mp));
    Ptext(ctx, 'HP ' + hp + '/' + mh, 20, 45, hp > 0 ? C.hp : C.dim);
    Ptext(ctx, 'MP ' + mp + '/' + mm, 132, 45, mm > 0 ? C.mp : C.muted);
    drawBar(ctx, 20, 57, 8, mh > 0 ? Math.round(hp / mh * 8) : 0, C.hp, C.hpHi);
    drawBar(ctx, 132, 57, 6, mm > 0 ? Math.round(mp / mm * 6) : 0, C.mp, C.mpHi);
    Ptext(ctx, 'STR ' + intv(h.str, 0), 20, 68, C.text);
    Ptext(ctx, 'DEF ' + intv(h.def, 0), 74, 68, C.text);
    Ptext(ctx, 'MAG ' + intv(h.mag, 0), 128, 68, C.text);
    Ptext(ctx, 'AGI ' + intv(h.agi, 0), 182, 68, C.text);
    var nx = nextXp(g);
    Ptext(ctx, nx ? 'NEXT LEVEL: ' + nx + ' XP' : 'MAX LEVEL', 20, 80, C.muted);
    rightText(ctx, 'XP ' + intv(g.xp, 0), 236, 80, C.steel);
    px(ctx, 20, 91, 216, 1, C.divider);
    var labels = ['WEAPON', 'ARMOR', 'ACCESSORY'];
    var gearMap = model().gear;
    for (i = 0; i < 3; i++) {
      var y = 96 + i * 10, eid = h.equip ? h.equip[SLOTS[i]] : null, ge = eid ? gearMap[eid] : null;
      Ptext(ctx, labels[i], 20, y, C.muted);
      Ptext(ctx, ge ? ge.name : '-', 102, y, ge ? C.text : C.muted);
    }
    var acts = ['ITEM', 'EQUIP', 'RENAME', 'BACK'];
    for (i = 0; i < 4; i++) {
      var top = 134 + i * 17, sel = i === v.cur;
      if (sel) { px(ctx, 18, top - 3, 220, 15, C.panelHi); drawPtr(ctx, 24, top, C.goldHi); }
      Ptext(ctx, acts[i], 42, top, sel ? C.goldHi : C.text);
    }
    hint(ctx, 'A:SELECT  B:BACK');
  }

  function drawItems(ctx, v, t) {
    var g = ui.g, i, M = model(), itemKeys = M.itemOrder, items = M.items;
    drawFrame(ctx, 'USE ITEM');
    Pbox(ctx, 14, 28, 228, 88);
    for (i = 0; i < itemKeys.length; i++) {
      var key = itemKeys[i], it = items[key], top = 36 + i * 15, sel = i === v.cur;
      if (!it) continue;
      var count = intv(g.items && g.items[key], 0);
      if (sel) { px(ctx, 18, top - 3, 220, 14, C.panelHi); drawPtr(ctx, 22, top, C.goldHi); }
      Ptext(ctx, it.name, 36, top, sel ? C.goldHi : C.text);
      rightText(ctx, 'X' + count, 234, top, count > 0 ? C.steel : C.dim);
    }
    var sk = itemKeys[v.cur], sit = items[sk];
    if (!sit) return;
    Pbox(ctx, 14, 122, 228, 84);
    Ptext(ctx, sit.name, 20, 128, C.gold);
    rightText(ctx, 'OWNED ' + intv(g.items && g.items[sk], 0), 236, 128, C.steel);
    Ptext(ctx, sit.effect, 20, 141, C.text);
    var ll = wrap(sit.long, 27);
    Ptext(ctx, ll[0] || '', 20, 154, C.muted);
    if (ll[1]) Ptext(ctx, ll[1], 20, 165, C.muted);
    Ptext(ctx, 'A USES ON A CHOSEN HERO.', 20, 187, C.muted);
    hint(ctx, 'A:CHOOSE  B:BACK');
  }

  function drawTarget(ctx, v, t) {
    var g = ui.g, heroes = g.heroes || [], it = model().items[v.item], i;
    if (!it) return;
    drawFrame(ctx, 'USE ' + it.name);
    Pbox(ctx, 14, 28, 228, 118);
    Ptext(ctx, 'ITEM: ' + it.name, 20, 33, C.gold);
    rightText(ctx, 'X' + intv(g.items && g.items[v.item], 0), 236, 33, C.steel);
    for (i = 0; i < 4 && i < heroes.length; i++) {
      var h = heroes[i], d = heroDef(h, i), top = 50 + i * 22, sel = i === v.cur;
      if (sel) { px(ctx, 16, top - 3, 224, 19, C.panelHi); drawPtr(ctx, 13, top, C.goldHi); }
      gem(ctx, 23, top, d.color, d.hi, d.lo);
      Ptext(ctx, h.name, 36, top, sel ? C.goldHi : C.text);
      var hp = intv(h.hp, 0), mh = Math.max(1, intv(h.maxHp, d.hp));
      var mp = intv(h.mp, 0), mm = Math.max(0, intv(h.maxMp, d.mp));
      Ptext(ctx, hp + '/' + mh, 112, top, hp > 0 ? C.hp : C.dim);
      Ptext(ctx, mp + '/' + mm, 182, top, mm > 0 ? C.mp : C.muted);
      drawBar(ctx, 112, top + 10, 7, mh > 0 && hp > 0 ? Math.max(1, Math.round(hp / mh * 7)) : 0, C.hp, C.hpHi);
      drawBar(ctx, 182, top + 10, 6, mm > 0 && mp > 0 ? Math.max(1, Math.round(mp / mm * 6)) : 0, C.mp, C.mpHi);
      px(ctx, 18, top + 17, 220, 1, '#1d3050');
    }
    if (v.note) centerText(ctx, v.note, 158, C.note);
    else centerText(ctx, 'WHO RECEIVES IT?', 158, C.muted);
    hint(ctx, 'A:USE  B:BACK');
  }

  function drawSlots(ctx, v, t) {
    var g = ui.g, h = g.heroes[v.hero], d = heroDef(h, v.hero), i;
    var gearMap = model().gear;
    drawFrame(ctx, 'EQUIP ' + h.name);
    Pbox(ctx, 14, 28, 228, 98);
    var labels = ['WEAPON', 'ARMOR', 'ACCESSORY'];
    for (i = 0; i < 3; i++) {
      var top = 40 + i * 25, sel = i === v.cur, eid = h.equip ? h.equip[SLOTS[i]] : null, ge = eid ? gearMap[eid] : null;
      if (sel) { px(ctx, 18, top - 4, 220, 19, C.panelHi); drawPtr(ctx, 22, top, C.goldHi); }
      Ptext(ctx, labels[i], 36, top, sel ? C.goldHi : C.text);
      Ptext(ctx, ge ? ge.name : '-', 122, top, ge ? C.text : C.muted);
    }
    Pbox(ctx, 14, 132, 228, 74);
    Ptext(ctx, 'CURRENT STATS', 20, 137, C.gold);
    Ptext(ctx, 'STR ' + intv(h.str, 0) + ' DEF ' + intv(h.def, 0) + ' MAG ' + intv(h.mag, 0) + ' AGI ' + intv(h.agi, 0), 20, 150, C.text);
    Ptext(ctx, 'HP ' + intv(h.maxHp, d.hp) + '  MP ' + intv(h.maxMp, d.mp), 20, 162, C.steel);
    Ptext(ctx, 'CHOOSE A SLOT TO CHANGE.', 20, 180, C.muted);
    hint(ctx, 'A:SELECT  B:BACK');
  }

  function drawGear(ctx, v, t) {
    var g = ui.g, h = g.heroes[v.hero], n = v.list.length, i;
    var gearMap = model().gear;
    var slotLabel = v.slot === 'weapon' ? 'WEAPON' : (v.slot === 'armor' ? 'ARMOR' : 'ACCESSORY');
    drawFrame(ctx, 'EQUIP ' + h.name + ' ' + slotLabel);
    Pbox(ctx, 14, 28, 228, 116);
    if (!n) {
      centerText(ctx, 'NOTHING TO EQUIP.', 60, C.muted);
      centerText(ctx, 'CHECK THE SMITH.', 74, C.muted);
    } else {
      syncTop(v, 7, n);
      for (i = 0; i < 7 && v.top + i < n; i++) {
        var idx = v.top + i, opt = v.list[idx], sel = idx === v.cur, top = 35 + i * 15;
        if (sel) { px(ctx, 18, top - 3, 220, 13, C.panelHi); drawPtr(ctx, 22, top, C.goldHi); }
        Ptext(ctx, opt.name, 36, top, sel ? C.goldHi : C.text);
        if (!opt.unequip) rightText(ctx, primaryBonus(gearMap[opt.id]), 234, top, C.steel);
      }
    }
    Pbox(ctx, 14, 150, 228, 56);
    if (n) {
      var so = v.list[v.cur];
      if (so.unequip) {
        Ptext(ctx, 'UNEQUIP', 20, 155, C.gold);
        Ptext(ctx, 'REMOVE ' + so.curName + '.', 20, 168, C.text);
        Ptext(ctx, 'GEAR RETURNS TO YOUR BAG.', 20, 181, C.muted);
      } else {
        var sg = gearMap[so.id];
        Ptext(ctx, sg.name, 20, 155, C.gold);
        Ptext(ctx, bonusText(sg), 20, 167, C.text);
        Ptext(ctx, whoText(sg) + '  OWNED ' + ownedTotal(g, { id: so.id, gear: true }), 20, 179, C.steel);
        Ptext(ctx, sg.desc, 20, 191, C.muted);
      }
    } else {
      centerText(ctx, 'NO GEAR IN YOUR BAG.', 166, C.muted);
    }
    hint(ctx, 'A:EQUIP  B:BACK');
  }

  function drawRename(ctx, v, t) {
    var g = ui.g, h = g.heroes[v.hero], r, c;
    drawFrame(ctx, 'RENAME ' + (h.name || 'HERO'));
    Pbox(ctx, 14, 28, 228, 52);
    Ptext(ctx, 'ENTER A NAME (MAX 8)', 20, 34, C.muted);
    var nm = v.chars.join('');
    Ptext(ctx, nm, 24, 50, C.goldHi);
    for (var k = 0; k < 8; k++) px(ctx, 24 + k * 8, 62, 6, 1, '#2b4166');
    if (v.chars.length < 8 && (Math.floor(t * 2.5) % 2) === 0) px(ctx, 24 + v.chars.length * 8, 50, 6, 8, C.gold);
    Pbox(ctx, 14, 86, 228, 108);
    for (r = 0; r < 4; r++) {
      var y = 96 + r * 20;
      for (c = 0; c < 9; c++) {
        var x = 48 + c * 18, sel = r === v.row && c === v.col;
        if (sel) px(ctx, x - 2, y - 3, 13, 13, C.gold);
        Ptext(ctx, RENAME_ROWS[r].charAt(c), x + 2, y, sel ? C.screen : C.text);
      }
    }
    hint(ctx, 'A:ADD  B:DEL  START:SAVE');
  }

  function drawConfirmView(ctx, v, t) {
    drawFrame(ctx, v.title);
    var y = 44;
    if (v.art) { drawScene(ctx, v.art, 128, 28, t, 2); y = 102; }
    var lines = [], i, j;
    for (i = 0; i < v.lines.length; i++) {
      var w = wrap(v.lines[i], 27);
      for (j = 0; j < w.length; j++) lines.push(w[j]);
    }
    var maxLines = v.art ? 5 : 6;
    for (i = 0; i < lines.length && i < maxLines; i++) centerText(ctx, lines[i], y + i * 13, C.text);
    var oy = v.art ? 170 : 152;
    if (v.cur === 0) drawPtr(ctx, 77, oy, C.goldHi);
    Ptext(ctx, 'YES', 90, oy, v.cur === 0 ? C.goldHi : C.muted);
    if (v.cur === 1) drawPtr(ctx, 137, oy, C.goldHi);
    Ptext(ctx, 'NO', 150, oy, v.cur === 1 ? C.goldHi : C.muted);
    hint(ctx, 'A:YES  B:NO');
  }

  function drawMsgView(ctx, v, t) {
    drawFrame(ctx, 'NOTICE');
    var lines = [], i, j;
    for (i = 0; i < v.lines.length; i++) {
      var w = wrap(v.lines[i], 27);
      for (j = 0; j < w.length; j++) lines.push(w[j]);
    }
    if (lines.length > 6) lines = lines.slice(0, 6);
    var start = 106 - Math.floor(lines.length * 7);
    for (i = 0; i < lines.length; i++) centerText(ctx, lines[i], start + i * 14, i === 0 ? C.goldHi : C.text);
    hint(ctx, 'A:OK');
  }

  function drawTemple(ctx, v, t) {
    var g = ui.g, heroes = g.heroes || [], i;
    drawFrame(ctx, 'TEMPLE OF THE TIDE');
    centerText(ctx, 'REVIVE THE FALLEN: ' + serviceCost('temple') + ' GOLD', 29, C.goldDim);
    Pbox(ctx, 14, 40, 228, 118);
    for (i = 0; i < 4 && i < heroes.length; i++) {
      var h = heroes[i], d = heroDef(h, i), top = 52 + i * 24, sel = i === v.cur;
      if (sel) { px(ctx, 16, top - 3, 224, 19, C.panelHi); drawPtr(ctx, 13, top, C.goldHi); }
      gem(ctx, 23, top, d.color, d.hi, d.lo);
      Ptext(ctx, h.name, 36, top, sel ? C.goldHi : C.text);
      var hp = intv(h.hp, 0), mh = Math.max(1, intv(h.maxHp, d.hp));
      Ptext(ctx, hp > 0 ? 'ALIVE' : 'FALLEN', 116, top, hp > 0 ? C.hp : C.dim);
      rightText(ctx, hp + '/' + mh, 236, top, hp > 0 ? C.steel : C.muted);
      px(ctx, 18, top + 16, 220, 1, '#1d3050');
    }
    Pbox(ctx, 14, 168, 228, 38);
    centerText(ctx, 'REVIVE RESTORES FULL HP.', 174, C.text);
    centerText(ctx, 'GOLD ' + intv(g.gold, 0), 188, C.gold);
    hint(ctx, 'A:REVIVE  B:BACK');
  }

  function drawShop(ctx, v, t) {
    var g = ui.g, kind = v.kind, selling = v.mode === 'sell';
    var list = selling ? sellList(kind) : shopList(kind), n = list.length, i;
    if (n > 0 && v.cur >= n) v.cur = n - 1;
    else if (!n) v.cur = 0;
    drawFrame(ctx, kind === 'smith' ? 'DRIFTWOOD SMITH' : 'APOTHECARY');
    Ptext(ctx, 'BUY', 20, 28, selling ? C.muted : C.goldHi);
    Ptext(ctx, 'SELL', 52, 28, selling ? C.goldHi : C.muted);
    rightText(ctx, 'GOLD ' + intv(g.gold, 0), 236, 28, C.gold);
    Pbox(ctx, 14, 40, 228, 104);
    syncTop(v, 8, n);
    for (i = 0; i < 8 && v.top + i < n; i++) {
      var idx = v.top + i, en = list[idx], sel = idx === v.cur, top = 47 + i * 12;
      if (sel) { px(ctx, 17, top - 2, 222, 11, C.panelHi); drawPtr(ctx, 21, top - 1, C.goldHi); }
      Ptext(ctx, en.name, 34, top, sel ? C.goldHi : C.text);
      if (selling) rightText(ctx, 'X' + en.count, 204, top, C.steel);
      else if (en.gear) rightText(ctx, primaryBonus(en.data), 204, top, C.steel);
      else rightText(ctx, 'X' + intv(g.items && g.items[en.id], 0), 204, top, C.steel);
      rightText(ctx, String(en.price), 236, top, C.gold);
    }
    if (!n) centerText(ctx, selling ? 'NOTHING TO SELL.' : 'OUT OF STOCK.', 88, C.muted);
    Pbox(ctx, 14, 150, 228, 56);
    var cur = list[v.cur];
    if (cur) {
      Ptext(ctx, cur.name, 20, 155, C.gold);
      rightText(ctx, selling ? 'X' + cur.count + ' OWNED' : 'OWNED ' + ownedTotal(g, cur), 236, 155, C.steel);
      if (cur.gear) {
        Ptext(ctx, bonusText(cur.data), 20, 167, C.text);
        if (selling) Ptext(ctx, 'SELLS FOR ' + cur.price + ' GOLD.', 20, 191, C.goldDim);
        else {
          Ptext(ctx, whoText(cur.data), 20, 179, C.steel);
          Ptext(ctx, cur.data.desc, 20, 191, C.muted);
        }
      } else {
        Ptext(ctx, cur.data.effect, 20, 167, C.text);
        if (selling) {
          Ptext(ctx, 'SELLS FOR ' + cur.price + ' GOLD.', 20, 179, C.goldDim);
          var sl = wrap(cur.data.long, 27);
          Ptext(ctx, sl[0] || '', 20, 191, C.muted);
        } else {
          var ll = wrap(cur.data.long, 27);
          Ptext(ctx, ll[0] || '', 20, 179, C.muted);
          if (ll[1]) Ptext(ctx, ll[1], 20, 190, C.muted);
        }
      }
    }
    hint(ctx, selling ? 'A:SELL  L/R:BUY/SELL  B:BACK' : 'A:BUY  L/R:BUY/SELL  B:BACK');
  }

  function drawTavern(ctx, v, t) {
    var i, rumors = townRumors();
    drawFrame(ctx, 'THE LANTERN TAVERN');
    centerText(ctx, 'WHAT WILL YOU HEAR?', 30, C.muted);
    Pbox(ctx, 14, 42, 228, 136);
    if (!rumors.length) centerText(ctx, 'NO RUMORS TONIGHT.', 102, C.muted);
    for (i = 0; i < rumors.length && i < 8; i++) {
      var top = 50 + i * 16, sel = i === v.cur;
      if (sel) { px(ctx, 18, top - 3, 220, 15, C.panelHi); drawPtr(ctx, 24, top, C.goldHi); }
      Ptext(ctx, rumors[i][0], 40, top, sel ? C.goldHi : C.text);
    }
    centerText(ctx, 'TALES ARE FREE. LISTEN WELL.', 193, C.muted);
    hint(ctx, 'A:LISTEN  B:BACK');
  }

  function drawRumor(ctx, v, t) {
    var rumors = townRumors();
    if (!rumors.length) return;
    var r = rumors[((v.cur % rumors.length) + rumors.length) % rumors.length];
    drawFrame(ctx, 'TAVERN RUMOR');
    drawScene(ctx, 'tavern', 128, 28, t, 2);
    Pbox(ctx, 14, 92, 228, 112);
    Ptext(ctx, r[0], 20, 98, C.gold);
    px(ctx, 20, 109, 216, 1, C.divider);
    var lines = wrap(r[1], 27);
    for (var i = 0; i < lines.length && i < 6; i++) Ptext(ctx, lines[i], 20, 116 + i * 12, C.text);
    rightText(ctx, (v.cur + 1) + ' / ' + rumors.length, 236, 190, C.muted);
    hint(ctx, 'A:NEXT  B:BACK');
  }

  function draw(ctx, t) {
    if (!ui || !ctx) return;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    var v = ui.stack[ui.stack.length - 1];
    if (!v) return;
    if (v.type === 'menu') drawMenu(ctx, v, t);
    else if (v.type === 'hero') drawHero(ctx, v, t);
    else if (v.type === 'items') drawItems(ctx, v, t);
    else if (v.type === 'target') drawTarget(ctx, v, t);
    else if (v.type === 'slots') drawSlots(ctx, v, t);
    else if (v.type === 'gear') drawGear(ctx, v, t);
    else if (v.type === 'rename') drawRename(ctx, v, t);
    else if (v.type === 'confirm') drawConfirmView(ctx, v, t);
    else if (v.type === 'msg') drawMsgView(ctx, v, t);
    else if (v.type === 'temple') drawTemple(ctx, v, t);
    else if (v.type === 'shop') drawShop(ctx, v, t);
    else if (v.type === 'tavern') drawTavern(ctx, v, t);
    else if (v.type === 'rumor') drawRumor(ctx, v, t);
  }

  window.Town = {
    open: open,
    input: input,
    draw: draw,
    isOpen: function () { return !!ui; }
  };
})();
