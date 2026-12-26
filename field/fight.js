/* Tower of Tides — Adventure Fight
   Classic script. Exposes window.AdventureFight.

   AdventureFight.start(g, ids, finish)   begin a deterministic battle
   AdventureFight.input(key)              up/down/left/right/a/b/start
   AdventureFight.draw(ctx, t)            full 256 x 240 combat picture
   AdventureFight.simulate(g, ids)        synchronous auto battle test

   The fight touches g.heroes[].hp, g.heroes[].mp, g.items and g.rng only.
   Rewards are returned through finish({ status, xp, gold, drop }). */
(function (root) {
  'use strict';

  var W = 256, H = 240;
  var MAX_ROUNDS = 600;
  var MAX_ENEMIES = 5;
  var POISON_HERO = 4;
  var HERO_FALL_DURATION = 1.2;
  var HERO_REVIVE_DURATION = 2.0;
  var FATAL_RECOIL = 0.14;

  var COL = {
    text: '#f4f0e2', gold: '#ffd35a', goldHi: '#fff2b0', muted: '#8ea6c8',
    steel: '#a9c2e2', dim: '#66738c', red: '#ff9a7a', green: '#8be86a',
    cyan: '#9ff4ff', blue: '#7fd6f2', orange: '#ffb07a', violet: '#c79cff'
  };

  /* ------------------------------------------------------------------ *
   *  Small helpers
   * ------------------------------------------------------------------ */
  function rect(g, x, y, w, h, c) {
    if (!g || typeof g.fillRect !== 'function') return;
    if (w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function intv(v, d) {
    var n = Number(v);
    if (v === null || v === undefined || v === '' || !isFinite(n)) return d || 0;
    return Math.floor(n);
  }
  function clip(str, max) {
    str = String(str == null ? '' : str);
    if (str.length <= max) return str;
    return str.slice(0, Math.max(0, max));
  }
  function clipLines(lines, a, b) {
    var out = [];
    var l1 = Array.isArray(lines) ? lines[0] : lines;
    var l2 = Array.isArray(lines) ? lines[1] : '';
    out.push(clip(l1 == null ? '' : l1, a || 30));
    out.push(clip(l2 == null ? '' : l2, b || 30));
    return out;
  }
  function txt(g, str, x, y, color) {
    var px = root.Pixel;
    if (px && typeof px.text === 'function') {
      px.text(g, str, x, y, color || COL.text);
    } else {
      var s = String(str == null ? '' : str);
      rect(g, x, y, Math.max(1, s.length * 8 - 3), 7, color || COL.text);
    }
  }
  function txtShadow(g, str, x, y, color) {
    txt(g, str, x + 1, y + 1, '#03070f');
    txt(g, str, x, y, color);
  }
  function box(g, x, y, w, h) {
    var px = root.Pixel;
    if (px && typeof px.box === 'function') {
      px.box(g, x, y, w, h);
      return;
    }
    rect(g, x, y, w, h, '#0c1830');
    rect(g, x, y, w, 1, '#f6ecca');
    rect(g, x, y + h - 1, w, 1, '#f6ecca');
    rect(g, x, y, 1, h, '#f6ecca');
    rect(g, x + w - 1, y, 1, h, '#f6ecca');
  }

  function levelOf(B) {
    var lv = intv(B && B.g && B.g.level, 0);
    if (!lv && root.RPG && typeof root.RPG.levelForXp === 'function') {
      lv = intv(root.RPG.levelForXp(B.g.xp), 1);
    }
    if (lv < 1) lv = 1;
    var cap = catalogModel().maxLevel || 10;
    if (lv > cap) lv = cap;
    return lv;
  }
  function lvlHalf(B) { return Math.floor(levelOf(B) / 2); }

  /* ------------------------------------------------------------------ *
   *  Deterministic random stream (same family as RPG.random)
   * ------------------------------------------------------------------ */
  function rng(B) {
    var g = B.g;
    var R = root.RPG;
    if (R && typeof R.random === 'function') {
      var v = R.random(g);
      if (typeof v === 'number' && isFinite(v) && v >= 0 && v < 1) return v;
    }
    var s = ((intv(g.rng, 0) >>> 0) + 0x6D2B79F5) >>> 0;
    g.rng = s;
    var t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ------------------------------------------------------------------ *
   *  Shared catalog (window.Book.catalog loaded before runtime scripts)
   * ------------------------------------------------------------------ */
  var EMPTY_CATALOG = {};
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function copyFields(src, dst) {
    if (!src || typeof src !== 'object') return dst;
    for (var k in src) if (own(src, k)) dst[k] = src[k];
    return dst;
  }
  function rawCatalog() {
    var book = root.Book;
    if (book && book.catalog && typeof book.catalog === 'object') return book.catalog;
    if (typeof require === 'function') {
      try { return require('../content/catalog.json'); } catch (err) {}
    }
    return EMPTY_CATALOG;
  }
  function buildCatalogModel(cat) {
    cat = cat && typeof cat === 'object' ? cat : EMPTY_CATALOG;
    var i, k;
    var xpTable = Array.isArray(cat.xpTable) && cat.xpTable.length ? cat.xpTable.slice() : [0];
    var maxLevel = Math.max(1, intv(cat.maxLevel, xpTable.length));
    if (maxLevel > xpTable.length) maxLevel = xpTable.length;

    var heroDefs = {}, heroList = [];
    var rawHeroes = Array.isArray(cat.heroes) ? cat.heroes : [];
    for (i = 0; i < rawHeroes.length; i++) {
      var h = rawHeroes[i];
      if (!h || typeof h !== 'object') continue;
      var hd = copyFields(h, {});
      hd.id = String(h.id == null ? 'hero' + i : h.id);
      hd.name = String(h.name == null ? hd.id : h.name);
      hd.cls = String(h.cls == null ? '' : h.cls);
      hd.color = h.color || '#8ea6c8';
      heroDefs[hd.id] = hd;
      heroList.push(hd);
    }

    var abilityById = {}, abilitiesByHero = {};
    function addAbility(a, ownerKey, idx) {
      if (!a || typeof a !== 'object') return;
      var id = a.id != null ? String(a.id) : (ownerKey != null && idx != null ? String(ownerKey) + '_' + idx : '');
      if (!id) return;
      var hero = a.hero != null ? a.hero : (a.owner != null ? a.owner : (a.heroId != null ? a.heroId : a.who));
      if (Array.isArray(hero)) hero = hero.length ? hero[0] : '';
      if ((hero == null || hero === '') && ownerKey != null && heroDefs[ownerKey]) hero = ownerKey;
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
          addAbility(withId, null, abilityById[idCount(abilityById)]);
        }
      }
    }
    function idCount(o) { var n = 0; for (var q in o) if (own(o, q)) n++; return n; }
    for (k in abilitiesByHero) {
      if (!own(abilitiesByHero, k)) continue;
      abilitiesByHero[k].sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    }

    var items = {}, itemOrder = [];
    function addItem(id, raw) {
      if (!raw || typeof raw !== 'object' || !id) return;
      var name = raw.battleName != null ? String(raw.battleName)
        : (raw.title != null ? String(raw.title)
          : (raw.name != null ? String(raw.name) : String(id).toUpperCase()));
      var copy = copyFields(raw, {});
      copy.id = String(id);
      copy.name = name;
      copy.short = raw.short != null ? String(raw.short) : name.toUpperCase();
      copy.desc = raw.desc != null ? String(raw.desc) : (raw.effect != null ? String(raw.effect) : '');
      if (raw.heal !== undefined) copy.heal = Math.max(0, intv(raw.heal, 0));
      if (raw.mp !== undefined) copy.mp = Math.max(0, intv(raw.mp, 0));
      if (raw.revive !== undefined) copy.revive = !!raw.revive;
      items[copy.id] = copy;
    }
    var rawItems = cat.items;
    if (Array.isArray(rawItems)) {
      for (i = 0; i < rawItems.length; i++) if (rawItems[i] && typeof rawItems[i] === 'object') addItem(rawItems[i].id, rawItems[i]);
    } else if (rawItems && typeof rawItems === 'object') {
      for (k in rawItems) if (own(rawItems, k)) addItem(k, rawItems[k]);
    }
    if (Array.isArray(cat.itemKeys)) {
      for (i = 0; i < cat.itemKeys.length; i++) if (items[cat.itemKeys[i]]) itemOrder.push(cat.itemKeys[i]);
    } else {
      itemOrder = Object.keys(items);
    }

    var enemies = {};
    function addEnemy(id, raw) {
      if (!raw || typeof raw !== 'object' || !id) return;
      var e = copyFields(raw, {});
      e.id = String(id);
      e.name = String(raw.name == null ? id : raw.name);
      e.short = String(raw.short == null ? e.name : raw.short);
      e.hp = intv(raw.hp, 1);
      e.attack = intv(raw.attack !== undefined ? raw.attack : raw.atk, 0);
      e.defense = intv(raw.defense !== undefined ? raw.defense : raw.def, 0);
      e.agility = Math.max(1, intv(raw.agility !== undefined ? raw.agility : raw.agi, 1));
      e.mag = intv(raw.mag, 0);
      e.xp = Math.max(0, intv(raw.xp, 0));
      e.gold = Math.max(0, intv(raw.gold, 0));
      e.weak = Array.isArray(raw.weak) ? raw.weak.slice() : [];
      e.resist = copyFields(raw.resist, {});
      e.ai = String(raw.ai == null ? 'basic' : raw.ai);
      e.height = intv(raw.height, 28);
      e.drop = raw.drop && typeof raw.drop === 'object' && raw.drop.item
        ? { item: String(raw.drop.item), chance: Number(raw.drop.chance) || 0 } : null;
      e.boss = !!raw.boss;
      e.blocksEscape = !!raw.blocksEscape;
      e.reserve = !!raw.reserve;
      enemies[e.id] = e;
    }
    var rawEnemies = cat.enemies;
    if (Array.isArray(rawEnemies)) {
      for (i = 0; i < rawEnemies.length; i++) if (rawEnemies[i] && typeof rawEnemies[i] === 'object') addEnemy(rawEnemies[i].id, rawEnemies[i]);
    } else if (rawEnemies && typeof rawEnemies === 'object') {
      for (k in rawEnemies) if (own(rawEnemies, k)) addEnemy(k, rawEnemies[k]);
    }

    return {
      maxLevel: maxLevel, xpTable: xpTable,
      heroDefs: heroDefs, heroList: heroList,
      abilityById: abilityById, abilitiesByHero: abilitiesByHero,
      items: items, itemOrder: itemOrder, enemies: enemies,
      enemyAliases: cat.enemyAliases && typeof cat.enemyAliases === 'object'
        ? copyFields(cat.enemyAliases, {}) : {}
    };
  }
  var _catRaw = null, _catModel = null;
  function catalogModel() {
    var raw = rawCatalog();
    if (!_catModel || raw !== _catRaw) {
      _catRaw = raw;
      _catModel = buildCatalogModel(raw);
    }
    return _catModel;
  }

  /* ------------------------------------------------------------------ *
   *  Hero abilities (start with two, unlock at 3 / 5 / 7 / 9)
   * ------------------------------------------------------------------ */
  function abilitiesFor(hero, level) {
    var M = catalogModel();
    var list = M.abilitiesByHero[hero && hero.id] || M.abilitiesByHero.aldric ||
      (M.heroList.length ? (M.abilitiesByHero[M.heroList[0].id] || []) : []);
    var out = [];
    for (var i = 0; i < list.length; i++) if (level >= list[i].level) out.push(list[i]);
    return out;
  }
  function abilityDef(heroId, abilityId) {
    var M = catalogModel();
    var d = M.abilityById[abilityId];
    if (!d) return null;
    if (d.hero && heroId && d.hero !== heroId) {
      var list = M.abilitiesByHero[heroId];
      if (list && list.indexOf(d) < 0) return null;
    }
    return d;
  }
  function hasAbility(B, hero, abilityId) {
    var d = abilityDef(hero.id, abilityId);
    return !!(d && levelOf(B) >= d.level);
  }
  function signatureAbilityId(hero, level) {
    if (hero.id === 'aldric') return level >= 5 ? 'protect2' : 'protect';
    if (hero.id === 'mira') return level >= 7 ? 'heal2' : 'heal';
    if (hero.id === 'orin') return 'fire';
    return 'double_shot';
  }

  function catalogItems() { return catalogModel().items; }
  function catalogItemKeys() { return catalogModel().itemOrder; }
  function catalogEnemies() { return catalogModel().enemies; }
  function catalogHeroDefs() { return catalogModel().heroDefs; }
  function defaultHeroDef(id) {
    var defs = catalogHeroDefs();
    return defs[id] || (id && defs.aldric) || (catalogModel().heroList[0]) || { id: id || 'aldric', name: 'Hero', cls: 'Warrior', color: '#8ea6c8' };
  }

  /* ------------------------------------------------------------------ *
   *  Enemy data (seed values from concept.md, plus behaviour rules)
   * ------------------------------------------------------------------ */
  function resolveEnemyId(raw) {
    var M = catalogModel();
    var s = String(raw == null ? '' : raw).trim().toLowerCase();
    s = s.replace(/[\s\-]+/g, '_');
    if (M.enemies[s]) return s;
    if (M.enemyAliases[s]) return M.enemyAliases[s];
    /* tolerate common shortened names */
    if (s.indexOf('tide') === 0 && M.enemies.tidekeeper) return 'tidekeeper';
    if (s.indexOf('warden') >= 0 && M.enemies.warden) return 'warden';
    if (s.indexOf('slime') >= 0) {
      if (s.indexOf('blue') >= 0 && M.enemies.blue) return 'blue';
      if (s.indexOf('crystal') >= 0 && M.enemies.crystal) return 'crystal';
      if (M.enemies.slime) return 'slime';
    }
    if (s.indexOf('rat') >= 0 && M.enemies.rat) return 'rat';
    if (s.indexOf('bat') >= 0 && M.enemies.bat) return 'bat';
    if (s.indexOf('thorn') >= 0 && M.enemies.thorn) return 'thorn';
    if (s.indexOf('bear') >= 0 && M.enemies.bear) return 'bear';
    if (s.indexOf('crab') >= 0 && M.enemies.crab) return 'crab';
    if (s.indexOf('spirit') >= 0 && M.enemies.spirit) return 'spirit';
    if (s.indexOf('scout') >= 0 && M.enemies.scout) return 'scout';
    if (s.indexOf('sentry') >= 0 && M.enemies.sentry) return 'sentry';
    if (s.indexOf('wisp') >= 0 && M.enemies.wisp) return 'wisp';
    if (s.indexOf('drone') >= 0 && M.enemies.drone) return 'drone';
    if (s.indexOf('construct') >= 0 && M.enemies.construct) return 'construct';
    if (s.indexOf('crystal') >= 0 && M.enemies.crystal) return 'crystal';
    if (M.enemies.slime) return 'slime';
    return M.enemyAliases && Object.keys(M.enemyAliases).length
      ? M.enemyAliases[Object.keys(M.enemyAliases)[0]]
      : (M.enemies && Object.keys(M.enemies)[0]) || 'slime';
  }

  /* ------------------------------------------------------------------ *
   *  Battle construction and bookkeeping
   * ------------------------------------------------------------------ */
  function heroName(h) {
    var defs = catalogHeroDefs();
    return String(h.name || (defs[h.id] && defs[h.id].name) || h.id || 'HERO');
  }
  function heroLabel(h) { return clip(heroName(h).toUpperCase(), 8); }
  function enemyLabel(e, B) {
    var d = catalogEnemies()[e.id];
    var s = (d && d.short) || e.name || e.id;
    return clip(String(s).toUpperCase(), 14);
  }
  function enemyFullName(e) { return clip(String(e.name || e.id).toUpperCase(), 15); }

  /* ------------------------------------------------------------------ *
   *  Boss presentation metadata (read-only catalog data) and dialogue
   * ------------------------------------------------------------------ */
  function rawEnemyDef(id) {
    var key = String(id == null ? '' : id);
    var raw = rawCatalog();
    var list = raw && raw.enemies;
    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].id) === key) return list[i];
      }
    } else if (list && typeof list === 'object') {
      if (own(list, key)) return list[key];
      for (var k in list) {
        if (own(list, k) && list[k] && String(list[k].id) === key) return list[k];
      }
    }
    var M = catalogEnemies();
    return (M && M[key]) || null;
  }
  function isBossId(id) {
    if (id === 'warden' || id === 'tidekeeper') return true;
    var def = rawEnemyDef(id);
    return !!(def && def.boss);
  }
  function defaultPresentation(id) {
    var style = id === 'tidekeeper' ? 'tide' : 'iron';
    return {
      scale: 2, style: style,
      intro: [], victory: [],
      beats: { guard: [], summon: [], charge: [] }
    };
  }
  /* Native artwork metadata (never multiplied by legacy presentation.scale). */
  function enemyArtwork(id) {
    var def = rawEnemyDef(id);
    var a = def && def.artwork;
    if (a && typeof a === 'object') return a;
    return null;
  }
  function enemyNativeSize(id) {
    var a = enemyArtwork(id);
    var boss = isBossId(id);
    var dw = boss ? (id === 'tidekeeper' ? 96 : 88) : 48;
    var dh = boss ? (id === 'tidekeeper' ? 96 : 80) : 48;
    var w = a && Number(a.width);
    var h = a && Number(a.height);
    if (!isFinite(w) || w <= 0) w = dw;
    if (!isFinite(h) || h <= 0) h = dh;
    return { width: Math.round(w), height: Math.round(h) };
  }
  function enemyEffects(id) {
    var def = rawEnemyDef(id);
    var e = def && def.effects;
    if (e && typeof e === 'object') return e;
    return {};
  }
  function enemyDeathDuration(id, fallback) {
    var v = Number(enemyEffects(id).deathDuration);
    if (isFinite(v) && v > 0) return v;
    return fallback;
  }
  function resolveKillFx(id, kind, fallbackDuration) {
    var k = (kind === null || kind === undefined || kind === '') ? 'default' : String(kind);
    var effect = null;
    var dur = enemyDeathDuration(id, fallbackDuration);
    var P = root.Pacing;
    if (P && typeof P.kill === 'function') {
      try {
        var res = P.kill(id, k);
        if (res && typeof res === 'object') {
          if (res.effect !== null && res.effect !== undefined && String(res.effect)) {
            effect = String(res.effect);
          }
          var n = Number(res.duration);
          if (isFinite(n) && n > 0) dur = n;
        }
      } catch (err) {
        effect = null;
      }
    }
    if (!effect) {
      var fx = enemyEffects(id);
      if (fx && fx.death) effect = String(fx.death);
    }
    return { effect: effect, duration: dur, kind: k };
  }
  function fatalRecoilFor(duration) {
    var d = Number(duration);
    if (!isFinite(d) || d <= 0) return 0;
    return Math.min(FATAL_RECOIL, Math.max(0.04, d * 0.28));
  }
  function enemyHitDuration(id, fallback) {
    var v = Number(enemyEffects(id).hit);
    if (isFinite(v) && v > 0) return v;
    return fallback;
  }
  function enemyPresentation(id) {
    var def = rawEnemyDef(id);
    var raw = def && def.presentation;
    if (raw && typeof raw === 'object') return raw;
    return defaultPresentation(id);
  }
  function presentationScale(pres, id) {
    var s = pres && Number(pres.scale);
    if (!isFinite(s) || s <= 0) return 2;
    if (s < 1) s = 1;
    if (s > 4) s = 4;
    return s;
  }
  function normalizeDialogueLine(line, fallbackSpeaker) {
    if (!line) return null;
    if (typeof line === 'string') {
      if (!line) return null;
      return { speaker: String(fallbackSpeaker || ''), text: line };
    }
    if (typeof line !== 'object') return null;
    var speaker = line.speaker != null ? line.speaker
      : (line.who != null ? line.who : (line.id != null ? line.id : fallbackSpeaker));
    var text = line.text != null ? line.text : (line.line != null ? line.line : '');
    speaker = String(speaker == null ? '' : speaker);
    text = String(text == null ? '' : text);
    if (!text) return null;
    return { speaker: speaker, text: text };
  }
  function normalizeDialogueLines(list, fallbackSpeaker) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var ln = normalizeDialogueLine(list[i], fallbackSpeaker);
      if (ln) out.push(ln);
    }
    return out;
  }
  function presentationLines(id, kind) {
    var pres = enemyPresentation(id);
    if (!pres) return [];
    if (kind === 'intro') return normalizeDialogueLines(pres.intro, id);
    if (kind === 'victory') return normalizeDialogueLines(pres.victory, id);
    var beats = pres.beats;
    if (beats && typeof beats === 'object') return normalizeDialogueLines(beats[kind], id);
    return [];
  }
  function speakerNameFor(d, speakerId) {
    var id = String(speakerId == null ? '' : speakerId);
    if (!id) return '';
    var M = catalogModel();
    if (M.heroDefs && M.heroDefs[id] && M.heroDefs[id].name) return String(M.heroDefs[id].name);
    if (M.enemies && M.enemies[id] && M.enemies[id].name) return String(M.enemies[id].name);
    if (id === 'warden') return 'Iron Warden';
    if (id === 'tidekeeper') return 'Tidekeeper';
    if (d && d.battle) {
      var i;
      for (i = 0; i < d.battle.heroes.length; i++) {
        if (d.battle.heroes[i].id === id) return String(d.battle.heroes[i].name || id);
      }
      for (i = 0; i < d.battle.enemies.length; i++) {
        if (d.battle.enemies[i].id === id) return String(d.battle.enemies[i].name || id);
      }
    }
    return id;
  }
  function introLinesForBattle(d) {
    var list = d && d.battle && d.battle.enemies ? d.battle.enemies : [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || !isBossId(list[i].id)) continue;
      var lines = presentationLines(list[i].id, 'intro');
      if (lines.length) return lines;
    }
    return [];
  }
  function victoryLinesFor(d) {
    if (!d) return [];
    if (d.bossDeath && d.bossDeath.id) {
      var dl = presentationLines(d.bossDeath.id, 'victory');
      if (dl.length) return dl;
    }
    var list = d.battle && d.battle.enemies ? d.battle.enemies : [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || !isBossId(list[i].id)) continue;
      if (list[i].alive) continue;
      var lines = presentationLines(list[i].id, 'victory');
      if (lines.length) return lines;
    }
    for (var j = 0; j < list.length; j++) {
      if (!list[j] || !isBossId(list[j].id)) continue;
      var lines2 = presentationLines(list[j].id, 'victory');
      if (lines2.length) return lines2;
    }
    return [];
  }

  function makeHeroState(gHero, idx, B) {
    var id = (gHero && gHero.id) || (idx === 0 ? 'aldric' : idx === 1 ? 'mira' : idx === 2 ? 'orin' : 'rowan');
    var def = defaultHeroDef(id);
    var maxHp = Math.max(1, intv(gHero && gHero.maxHp, 1));
    var maxMp = Math.max(0, intv(gHero && gHero.maxMp, 0));
    var hp = clamp(intv(gHero && gHero.hp, 0), 0, maxHp);
    var mp = clamp(intv(gHero && gHero.mp, 0), 0, maxMp);
    var agi = Math.max(1, intv(gHero && gHero.agi, 1));
    return {
      side: 'hero', index: idx, refIndex: idx, id: id,
      name: String((gHero && gHero.name) || def.name),
      hp: hp, maxHp: maxHp, mp: mp, maxMp: maxMp,
      str: Math.max(0, intv(gHero && gHero.str, 1)),
      def: Math.max(0, intv(gHero && gHero.def, 1)),
      mag: Math.max(0, intv(gHero && gHero.mag, 1)),
      agi: agi, agility: agi,
      alive: hp > 0,
      defending: false, protectTarget: null, interceptLeft: 0,
      protectImproved: false, brace: false,
      aim: false, aimHard: false, aimCharges: 0,
      poison: 0, slow: 0
    };
  }

  function makeEnemyState(id, index) {
    var key = resolveEnemyId(id);
    var E = catalogEnemies();
    var d = E[key] || E[Object.keys(E)[0]];
    if (!d) d = { id: key, name: key, short: key, hp: 1, attack: 0, defense: 0, agility: 1, mag: 0, xp: 0, gold: 0, weak: [], resist: {}, ai: 'basic', height: 28, drop: null, boss: false, blocksEscape: false };
    return {
      side: 'enemy', index: index, id: key, name: d.name, short: d.short || d.name,
      hp: d.hp, maxHp: d.hp, attack: d.attack, defense: d.defense,
      agility: Math.max(1, d.agility), mag: d.mag, str: d.attack,
      xp: d.xp, gold: d.gold, weak: d.weak.slice(),
      resist: d.resist ? (function () { var r = {}; for (var k in d.resist) r[k] = d.resist[k]; return r; })() : {},
      ai: d.ai, height: d.height, drop: d.drop ? { item: d.drop.item, chance: d.drop.chance } : null,
      boss: !!d.boss, blocksEscape: !!d.blocksEscape,
      alive: true, defending: false, guard: 0, guardAge: -1,
      poison: 0, slow: 0, turns: 0,
      charging: false, chargeRound: -1, chargeCd: 0,
      phase: 1, phase2: false, phase3: false,
      repairCd: 0, summoned: 0
    };
  }

  function syncHero(B, h) {
    var ref = B.g && B.g.heroes && B.g.heroes[h.refIndex];
    if (!ref) return;
    ref.hp = Math.max(0, Math.floor(h.hp));
    ref.mp = Math.max(0, Math.floor(h.mp));
  }
  function syncAll(B) {
    for (var i = 0; i < B.heroes.length; i++) syncHero(B, B.heroes[i]);
  }

  function itemCount(B, key) {
    var it = B.g && B.g.items;
    if (!it || typeof it !== 'object') return 0;
    var n = Number(it[key]);
    return (isFinite(n) && n > 0) ? Math.floor(n) : 0;
  }
  function consumeItem(B, key) {
    var it = B.g && B.g.items;
    if (!it || typeof it !== 'object') return;
    var n = itemCount(B, key);
    if (n > 0) it[key] = n - 1;
  }

  function createBattle(g, ids) {
    var rawMap = (g && typeof g.map === 'string') ? g.map : 'village';
    var theme = (g && typeof g.theme === 'string' && g.theme) ? g.theme : '';
    if (!theme && root.Book && root.Book.maps && rawMap) {
      var mapDef = root.Book.maps[rawMap];
      if (mapDef && typeof mapDef.theme === 'string' && mapDef.theme) theme = mapDef.theme;
    }
    var backdrop = theme || rawMap;
    var B = {
      g: g && typeof g === 'object' ? g : {},
      heroes: [], enemies: [], round: 0, status: 'active', result: null,
      warningThisRound: false, autoRounds: 0,
      map: backdrop, theme: backdrop, mapId: rawMap
    };
    if (!B.g.items || typeof B.g.items !== 'object') B.g.items = {};
    var heroList = Array.isArray(B.g.heroes) ? B.g.heroes : [];
    for (var i = 0; i < heroList.length; i++) {
      B.heroes.push(makeHeroState(heroList[i], i, B));
    }
    var list = [];
    if (Array.isArray(ids)) list = ids.slice();
    else if (typeof ids === 'string' && ids) list = [ids];
    for (var j = 0; j < list.length && j < MAX_ENEMIES; j++) {
      if (list[j] === null || list[j] === undefined || list[j] === '') continue;
      B.enemies.push(makeEnemyState(list[j], B.enemies.length));
    }
    if (!B.enemies.length) {
      B.status = 'victory';
      B.result = { status: 'victory', xp: 0, gold: 0, drop: null };
    } else if (livingHeroes(B).length === 0) {
      B.status = 'defeat';
      B.result = { status: 'defeat', xp: 0, gold: 0, drop: null };
    }
    return B;
  }

  function livingHeroes(B) {
    var out = [];
    for (var i = 0; i < B.heroes.length; i++) if (B.heroes[i].alive) out.push(B.heroes[i]);
    return out;
  }
  function livingEnemies(B) {
    var out = [];
    for (var i = 0; i < B.enemies.length; i++) if (B.enemies[i].alive) out.push(B.enemies[i]);
    return out;
  }
  function fallenHeroes(B) {
    var out = [];
    for (var i = 0; i < B.heroes.length; i++) if (!B.heroes[i].alive) out.push(B.heroes[i]);
    return out;
  }
  function heroById(B, id) {
    for (var i = 0; i < B.heroes.length; i++) if (B.heroes[i].id === id) return B.heroes[i];
    return null;
  }
  function firstLivingEnemy(B) {
    for (var i = 0; i < B.enemies.length; i++) if (B.enemies[i].alive) return B.enemies[i];
    return null;
  }
  function enemyAt(B, idx) {
    var e = B.enemies[idx];
    return e && e.alive ? e : null;
  }
  function effAgi(unit) {
    if (!unit) return 0;
    var base = unit.agi !== undefined ? unit.agi : unit.agility;
    base = Math.max(1, intv(base, 1));
    if (unit.slow > 0) return Math.max(1, Math.floor(base / 2));
    return base;
  }

  /* ------------------------------------------------------------------ *
   *  Weakness, resistance, phase helpers
   * ------------------------------------------------------------------ */
  function enemyPhase(e) {
    if (e.id !== 'tidekeeper') return 1;
    if (e.phase3) return 3;
    if (e.phase2) return 2;
    return 1;
  }
  function weakTags(e) {
    if (e.id === 'tidekeeper') {
      var ph = enemyPhase(e);
      if (ph >= 3) return ['ice'];
      if (ph === 2) return ['fire'];
      return ['lightning'];
    }
    return e.weak || [];
  }
  function matchWeak(e, tags) {
    var list = weakTags(e);
    for (var i = 0; i < list.length; i++) {
      if (tags.indexOf(list[i]) >= 0) return list[i];
    }
    return null;
  }
  function resistFactor(e, tags) {
    if (!e.resist) return 1;
    var factor = 1;
    for (var i = 0; i < tags.length; i++) {
      if (e.resist[tags[i]] !== undefined && e.resist[tags[i]] < factor) factor = e.resist[tags[i]];
    }
    return factor;
  }
  function guardFactor(e) {
    if (!e.guard || e.guard <= 0) return 1;
    return e.id === 'warden' ? 0.55 : 0.68;
  }
  function weakPhrase(tag, e) {
    var name = enemyLabel(e);
    if (tag === 'fire') return 'Fire scorches ' + name + '!';
    if (tag === 'ice') return 'Ice cracks ' + name + '!';
    if (tag === 'lightning') return 'Lightning hits ' + name + '!';
    if (tag === 'arrows') return 'Arrows pin ' + name + '!';
    if (tag === 'physical') return 'The blow rattles ' + name + '!';
    return 'It strikes a weakness!';
  }

  /* ------------------------------------------------------------------ *
   *  Target lists and command validation
   * ------------------------------------------------------------------ */
  function abilityTargets(B, ability, hero) {
    if (!ability) return { side: 'enemy', cands: [] };
    if (ability.target === 'enemy' || ability.target === 'allEnemies') {
      var es = livingEnemies(B).map(function (e) { return e.index; });
      return { side: 'enemy', cands: es, all: ability.target === 'allEnemies' };
    }
    var hs = [];
    for (var i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (ability.target === 'allyLiving' && h.alive) {
        if ((ability.id === 'heal' || ability.id === 'heal2') && h.hp >= h.maxHp) continue;
        hs.push(i);
      }
      else if (ability.target === 'allyOther' && h.alive && h.index !== hero.index) hs.push(i);
      else if (ability.target === 'allyAilment' && h.alive && (h.poison > 0 || h.slow > 0)) hs.push(i);
      else if (ability.target === 'allyFallen' && !h.alive) hs.push(i);
    }
    return { side: 'hero', cands: hs };
  }

  function itemTargets(B, key) {
    var out = [];
    for (var i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (key === 'potion' || key === 'greater') {
        if (h.alive && h.hp < h.maxHp) out.push(i);
      } else if (key === 'ether') {
        if (h.alive && h.maxMp > 0 && h.mp < h.maxMp) out.push(i);
      } else if (key === 'antidote') {
        if (h.alive && h.poison > 0) out.push(i);
      } else if (key === 'leaf') {
        if (!h.alive) out.push(i);
      }
    }
    return out;
  }

  function canUseAbility(B, hero, ability) {
    if (!ability) return { ok: false, why: ['NO SUCH ABILITY.', ''] };
    if (levelOf(B) < ability.level) return { ok: false, why: ['NOT LEARNED YET.', ''] };
    if (hero.mp < ability.cost) {
      return { ok: false, why: [clip(heroLabel(hero) + ' LACKS MP FOR ' + ability.name.toUpperCase() + '.', 30), 'NEED ' + ability.cost + ' MP.'] };
    }
    if (ability.id === 'meditate' && hero.mp >= hero.maxMp) {
      return { ok: false, why: ['MP IS ALREADY FULL.', ''] };
    }
    if ((ability.id === 'aim' || ability.id === 'aim2' || ability.id === 'eagle_eye') && hero.aim) {
      return { ok: false, why: ['ALREADY AIMING.', ''] };
    }
    if (ability.id === 'blessing') {
      var need = false;
      for (var i = 0; i < B.heroes.length; i++) {
        var h = B.heroes[i];
        if (h.alive && (h.hp < h.maxHp || h.poison > 0 || h.slow > 0)) { need = true; break; }
      }
      if (!need) return { ok: false, why: ['THE PARTY IS UNHURT.', ''] };
    }
    if (ability.id === 'oath') {
      var others = false;
      for (var j = 0; j < B.heroes.length; j++) if (B.heroes[j].alive && j !== hero.index) { others = true; break; }
      if (!others) return { ok: false, why: ['NO ALLY TO SHIELD.', ''] };
    }
    var info = abilityTargets(B, ability, hero);
    if (ability.target === 'self') return { ok: true, info: { side: 'hero', cands: [hero.index] } };
    if (ability.target === 'allEnemies') {
      if (!info.cands.length) return { ok: false, why: ['NO FOE REMAINS.', ''] };
      return { ok: true, info: info };
    }
    if (!info.cands.length) {
      if (ability.target === 'allyAilment') return { ok: false, why: ['NO ONE IS AILING.', ''] };
      if (ability.target === 'allyFallen') return { ok: false, why: ['NO FALLEN ALLY.', ''] };
      if (ability.target === 'allyOther') return { ok: false, why: ['NO ALLY TO PROTECT.', ''] };
      if (ability.target === 'allyLiving') return { ok: false, why: ['NO ALLY TO HEAL.', ''] };
      return { ok: false, why: ['NO TARGET.', ''] };
    }
    if (ability.target === 'allyLiving' && ability.cost > 0) {
      var hurt = false;
      for (var k = 0; k < info.cands.length; k++) {
        var a = B.heroes[info.cands[k]];
        if (a && a.hp < a.maxHp) { hurt = true; break; }
      }
      if (!hurt) return { ok: false, why: ['NO WOUNDED ALLY.', ''] };
    }
    return { ok: true, info: info };
  }

  function itemCheck(B, key) {
    var ITEMS = catalogItems();
    if (!ITEMS[key]) return { ok: false, why: ['NO SUCH ITEM.', ''] };
    if (itemCount(B, key) <= 0) return { ok: false, why: [ITEMS[key].short + ' NONE LEFT.', ''] };
    var cands = itemTargets(B, key);
    if (!cands.length) {
      if (key === 'potion' || key === 'greater') return { ok: false, why: ['NO WOUNDED ALLY.', 'POTIONS HEAL THE HURT.'] };
      if (key === 'ether') return { ok: false, why: ['NO ONE NEEDS MP.', ''] };
      if (key === 'antidote') return { ok: false, why: ['NO ONE IS POISONED.', ''] };
      return { ok: false, why: ['NO FALLEN ALLY.', ''] };
    }
    return { ok: true, cands: cands };
  }

  function sanitizeCommands(B, commands) {
    var out = [];
    var lv = levelOf(B);
    var livingFoes = livingEnemies(B);
    var fallbackEnemy = livingFoes.length ? livingFoes[0].index : 0;
    function fallbackAttack() {
      if (livingFoes.length) return { action: 'attack', target: fallbackEnemy };
      return { action: 'defend' };
    }
    for (var i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (!h.alive) { out[i] = null; continue; }
      var c = commands && commands[i];
      if (!c || typeof c !== 'object' || !c.action) { out[i] = fallbackAttack(); continue; }
      var action = String(c.action);
      if (action === 'defend') { out[i] = { action: 'defend' }; continue; }
      if (action === 'escape') { out[i] = { action: 'escape' }; continue; }
      if (action === 'attack') {
        var ti = intv(c.target, -1);
        var e = B.enemies[ti];
        if (!e || !e.alive) ti = livingFoes.length ? fallbackEnemy : -1;
        if (ti < 0) out[i] = { action: 'defend' };
        else out[i] = { action: 'attack', target: ti };
        continue;
      }
      if (action === 'skill') {
        var abdef = abilityDef(h.id, c.skill);
        if (!abdef || lv < abdef.level || h.mp < abdef.cost) { out[i] = fallbackAttack(); continue; }
        var check = canUseAbility(B, h, abdef);
        if (!check.ok) { out[i] = fallbackAttack(); continue; }
        if (abdef.target === 'self' || abdef.target === 'allEnemies') {
          out[i] = { action: 'skill', skill: abdef.id, target: abdef.target === 'self' ? h.index : null };
          continue;
        }
        var info = check.info;
        var t = intv(c.target, -1);
        if (info.cands.indexOf(t) < 0) t = info.cands[0];
        out[i] = { action: 'skill', skill: abdef.id, target: t };
        continue;
      }
      if (action === 'item') {
        var key = String(c.item || '');
        var ic = itemCheck(B, key);
        if (!ic.ok) { out[i] = fallbackAttack(); continue; }
        var it = intv(c.target, -1);
        if (ic.cands.indexOf(it) < 0) { out[i] = fallbackAttack(); continue; }
        out[i] = { action: 'item', item: key, target: it };
        continue;
      }
      out[i] = fallbackAttack();
    }
    return out;
  }

  function cloneCommand(c) {
    if (!c) return null;
    var o = { action: c.action };
    if (c.skill !== undefined) o.skill = c.skill;
    if (c.item !== undefined) o.item = c.item;
    if (c.target !== undefined) o.target = c.target;
    return o;
  }
  function cloneCommands(cmds) {
    var out = [];
    for (var i = 0; i < cmds.length; i++) out[i] = cloneCommand(cmds[i]);
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Auto policy (shared by AUTO and simulate)
   * ------------------------------------------------------------------ */
  function byHpRatio(a, b) { return (a.hp / Math.max(1, a.maxHp)) - (b.hp / Math.max(1, b.maxHp)); }
  function byLowHp(a, b) { return a.hp - b.hp; }
  function pickRandom(B, list) {
    if (!list.length) return null;
    return list[Math.floor(rng(B) * list.length) % list.length];
  }
  function chargingEnemy(B) {
    for (var i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (e.alive && e.charging) return e;
    }
    return null;
  }
  function isHardFight(B) {
    for (var i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (e.alive && (e.boss || e.maxHp >= 60)) return true;
    }
    return false;
  }

  function chooseHealSpell(B, h) {
    var idx = catalogModel().abilityById;
    if (hasAbility(B, h, 'heal2') && h.mp >= 8) return idx.heal2;
    if (hasAbility(B, h, 'heal') && h.mp >= 6) return idx.heal;
    return null;
  }

  function autoItems(B) {
    var plan = {};
    var used = false;
    var living = livingHeroes(B);
    if (!living.length) return plan;

    /* Phoenix Leaf only when Mira cannot revive */
    var fallen = fallenHeroes(B);
    if (fallen.length && itemCount(B, 'leaf') > 0 && !used) {
      var mira = heroById(B, 'mira');
      var miraCanRevive = !!(mira && mira.alive && hasAbility(B, mira, 'revive') && mira.mp >= 12);
      if (!miraCanRevive) {
        var user = living.slice().sort(function (a, b) { return effAgi(b) - effAgi(a); })[0];
        var lost = fallen.slice().sort(function (a, b) { return b.maxHp - a.maxHp; })[0];
        if (user && lost) { plan[user.index] = { item: 'leaf', target: lost.index }; used = true; }
      }
    }

    /* Emergency potion when the healer cannot cover a badly hurt ally */
    if (!used) {
      var hurt = living.filter(function (h) { return h.hp / h.maxHp <= 0.34; }).sort(byHpRatio)[0];
      var mira2 = heroById(B, 'mira');
      var miraCanHeal = !!(mira2 && mira2.alive && (mira2.mp >= 6 || (hasAbility(B, mira2, 'meditate') && mira2.mp < mira2.maxMp)));
      if (hurt && (!miraCanHeal || hurt.hp / hurt.maxHp <= 0.20)) {
        var key = null;
        var missing = hurt.maxHp - hurt.hp;
        if (itemCount(B, 'potion') > 0 && (missing <= 30 || itemCount(B, 'greater') <= 0)) key = 'potion';
        else if (itemCount(B, 'greater') > 0) key = 'greater';
        else if (itemCount(B, 'potion') > 0) key = 'potion';
        if (key) {
          var cands = itemTargets(B, key);
          if (cands.indexOf(hurt.index) >= 0) {
            var healers = living.filter(function (h) { return h.index !== hurt.index; });
            var user2 = (healers.length ? healers : living).slice().sort(function (a, b) { return effAgi(b) - effAgi(a); })[0];
            if (user2) { plan[user2.index] = { item: key, target: hurt.index }; used = true; }
          }
        }
      }
    }

    /* Antidote only in a dangerous poison situation when Mira cannot purify */
    if (!used && itemCount(B, 'antidote') > 0) {
      var sick = living.filter(function (h) { return h.poison > 0 && h.hp / h.maxHp <= 0.5; }).sort(byHpRatio)[0];
      var mira3 = heroById(B, 'mira');
      var mirCanPurify = !!(mira3 && mira3.alive && hasAbility(B, mira3, 'purify') && mira3.mp >= 4);
      if (sick && !mirCanPurify) {
        var user3 = living.slice().sort(function (a, b) { return effAgi(b) - effAgi(a); })[0];
        if (user3) { plan[user3.index] = { item: 'antidote', target: sick.index }; used = true; }
      }
    }

    /* Ether only in hard fights when Orin is dry */
    if (!used && itemCount(B, 'ether') > 0 && isHardFight(B)) {
      var orin = heroById(B, 'orin');
      if (orin && orin.alive && orin.maxMp > 0 && orin.mp < 7) {
        var cands2 = itemTargets(B, 'ether');
        if (cands2.indexOf(orin.index) >= 0) {
          var others = living.filter(function (h) { return h.index !== orin.index; });
          var user4 = (others.length ? others : living).slice().sort(function (a, b) { return effAgi(b) - effAgi(a); })[0];
          if (user4) { plan[user4.index] = { item: 'ether', target: orin.index }; used = true; }
        }
      }
    }
    return plan;
  }

  function autoHeroCommand(B, h, danger) {
    var lv = levelOf(B);
    var foes = livingEnemies(B);
    var allies = livingHeroes(B);
    if (!foes.length) return { action: 'defend' };

    /* React to announced boss / construct charge */
    if (danger) {
      if (h.id === 'aldric') {
        if (hasAbility(B, h, 'brace')) return { action: 'skill', skill: 'brace', target: h.index };
        if (hasAbility(B, h, 'protect2')) {
          var ward = allies.filter(function (a) { return a.index !== h.index; }).sort(byHpRatio)[0];
          if (ward) return { action: 'skill', skill: 'protect2', target: ward.index };
        }
        if (hasAbility(B, h, 'protect')) {
          var ward2 = allies.filter(function (a) { return a.index !== h.index; }).sort(byHpRatio)[0];
          if (ward2) return { action: 'skill', skill: 'protect', target: ward2.index };
        }
        return { action: 'defend' };
      }
      if (h.id === 'mira') {
        var fallen = fallenHeroes(B);
        if (fallen.length && hasAbility(B, h, 'revive') && h.mp >= 12) {
          return { action: 'skill', skill: 'revive', target: fallen[0].index };
        }
        var hs = chooseHealSpell(B, h);
        var hurt = allies.filter(function (a) { return a.hp < a.maxHp; }).sort(byHpRatio)[0];
        if (hs && hurt && hurt.hp / hurt.maxHp <= 0.78) return { action: 'skill', skill: hs.id, target: hurt.index };
        if (hasAbility(B, h, 'blessing') && h.mp >= 16 && allies.filter(function (a) { return a.hp / a.maxHp < 0.7; }).length >= 2) {
          return { action: 'skill', skill: 'blessing', target: h.index };
        }
        return { action: 'defend' };
      }
      if (h.id === 'orin') {
        if (h.hp / h.maxHp <= 0.85) return { action: 'defend' };
        /* otherwise fall through to a normal attack */
      } else if (h.id === 'rowan') {
        if (h.hp / h.maxHp <= 0.9) return { action: 'defend' };
      }
    }

    if (h.id === 'aldric') {
      /* Protect a struggling ally */
      var pSkill = hasAbility(B, h, 'protect2') ? 'protect2' : (hasAbility(B, h, 'protect') ? 'protect' : null);
      if (pSkill) {
        var weakest = allies.filter(function (a) { return a.index !== h.index && a.hp / a.maxHp < 0.68; }).sort(byHpRatio)[0];
        if (weakest) return { action: 'skill', skill: pSkill, target: weakest.index };
      }
      if (hasAbility(B, h, 'oath') && allies.filter(function (a) { return a.hp / a.maxHp < 0.55; }).length >= 2) {
        return { action: 'skill', skill: 'oath', target: h.index };
      }
      if (hasAbility(B, h, 'brace') && allies.filter(function (a) { return a.hp / a.maxHp < 0.55; }).length >= 2) {
        return { action: 'skill', skill: 'brace', target: h.index };
      }
      var tgt = foes.slice().sort(byLowHp)[0];
      var nonBat = foes.filter(function (e) { return e.id !== 'bat'; }).sort(byLowHp)[0];
      if (hasAbility(B, h, 'power_strike2') && nonBat) return { action: 'skill', skill: 'power_strike2', target: nonBat.index };
      if (hasAbility(B, h, 'power_strike') && nonBat) return { action: 'skill', skill: 'power_strike', target: nonBat.index };
      return { action: 'attack', target: (tgt || foes[0]).index };
    }

    if (h.id === 'mira') {
      var fallen2 = fallenHeroes(B);
      if (fallen2.length && hasAbility(B, h, 'revive') && h.mp >= 12) {
        var lost = fallen2.slice().sort(function (a, b) { return b.maxHp - a.maxHp; })[0];
        return { action: 'skill', skill: 'revive', target: lost.index };
      }
      var hurt2 = allies.filter(function (a) { return a.hp < a.maxHp; }).sort(byHpRatio)[0];
      var healSp = chooseHealSpell(B, h);
      if (hasAbility(B, h, 'blessing') && h.mp >= 16 && allies.filter(function (a) { return a.hp / a.maxHp < 0.62; }).length >= 2) {
        return { action: 'skill', skill: 'blessing', target: h.index };
      }
      if (hurt2 && healSp && hurt2.hp / hurt2.maxHp <= 0.62) {
        return { action: 'skill', skill: healSp.id, target: hurt2.index };
      }
      if (hasAbility(B, h, 'purify') && h.mp >= 4) {
        var sick = allies.filter(function (a) { return a.poison > 0 || a.slow > 0; }).sort(byHpRatio)[0];
        if (sick && (sick.poison > 0 ? sick.hp / sick.maxHp <= 0.72 : true)) {
          return { action: 'skill', skill: 'purify', target: sick.index };
        }
      }
      var mpNeed = hasAbility(B, h, 'heal2') ? 8 : 6;
      if (h.mp < mpNeed && h.mp < h.maxMp && hasAbility(B, h, 'meditate')) {
        return { action: 'skill', skill: 'meditate', target: h.index };
      }
      if (hurt2 && healSp && hurt2.hp / hurt2.maxHp <= 0.78) {
        return { action: 'skill', skill: healSp.id, target: hurt2.index };
      }
      return { action: 'attack', target: foes.slice().sort(byLowHp)[0].index };
    }

    if (h.id === 'orin') {
      var targetWeak = function (tag) {
        return foes.filter(function (e) { return matchWeak(e, [tag]) === tag; }).sort(byLowHp)[0] || null;
      };
      if (hasAbility(B, h, 'starfall') && h.mp >= 18 && foes.length >= 2) {
        return { action: 'skill', skill: 'starfall', target: null };
      }
      /* Ice slows crystal slimes and anything weak to ice */
      if (hasAbility(B, h, 'ice') && h.mp >= 6) {
        var iceT = targetWeak('ice');
        if (iceT) return { action: 'skill', skill: 'ice', target: iceT.index };
        var crystal = foes.filter(function (e) { return e.id === 'crystal'; })[0];
        if (crystal) return { action: 'skill', skill: 'ice', target: crystal.index };
      }
      if (hasAbility(B, h, 'lightning2') && h.mp >= 9) {
        var lw = targetWeak('lightning');
        if (lw) return { action: 'skill', skill: 'lightning2', target: lw.index };
      }
      if (hasAbility(B, h, 'lightning') && h.mp >= 7) {
        var lw2 = targetWeak('lightning');
        if (lw2) return { action: 'skill', skill: 'lightning', target: lw2.index };
      }
      if (hasAbility(B, h, 'fire') && h.mp >= 6) {
        var fw = targetWeak('fire');
        if (fw) return { action: 'skill', skill: 'fire', target: fw.index };
      }
      if (hasAbility(B, h, 'inferno') && h.mp >= 14 && foes.length >= 2) {
        var fireCount = foes.filter(function (e) { return matchWeak(e, ['fire']) === 'fire'; }).length;
        if (foes.length >= 3 || fireCount >= 2 || h.mp >= 22) {
          return { action: 'skill', skill: 'inferno', target: null };
        }
      }
      if (hasAbility(B, h, 'starfall') && h.mp >= 18) {
        return { action: 'skill', skill: 'starfall', target: null };
      }
      if (hasAbility(B, h, 'lightning2') && h.mp >= 9) {
        return { action: 'skill', skill: 'lightning2', target: foes.slice().sort(byLowHp)[0].index };
      }
      if (hasAbility(B, h, 'lightning') && h.mp >= 7) {
        return { action: 'skill', skill: 'lightning', target: foes.slice().sort(byLowHp)[0].index };
      }
      if (hasAbility(B, h, 'fire') && h.mp >= 6) {
        return { action: 'skill', skill: 'fire', target: foes.slice().sort(byLowHp)[0].index };
      }
      return { action: 'attack', target: foes.slice().sort(byLowHp)[0].index };
    }

    if (h.id === 'rowan') {
      if (hasAbility(B, h, 'eagle_eye') && !h.aim && foes.filter(function (e) { return e.boss; }).length) {
        return { action: 'skill', skill: 'eagle_eye', target: h.index };
      }
      if (hasAbility(B, h, 'aim2') && !h.aim && B.round <= 1 && foes.filter(function (e) { return e.maxHp >= 100; }).length) {
        return { action: 'skill', skill: 'aim2', target: h.index };
      }
      if (hasAbility(B, h, 'volley') && foes.length >= 2) {
        return { action: 'skill', skill: 'volley', target: null };
      }
      var arrowT = foes.filter(function (e) { return matchWeak(e, ['arrows']) === 'arrows'; }).sort(byLowHp)[0] ||
                   foes.slice().sort(byLowHp)[0];
      if (hasAbility(B, h, 'poison_arrow') && arrowT.hp >= 18 && arrowT.poison <= 0) {
        return { action: 'skill', skill: 'poison_arrow', target: arrowT.index };
      }
      if (hasAbility(B, h, 'double_shot')) {
        return { action: 'skill', skill: 'double_shot', target: arrowT.index };
      }
      return { action: 'attack', target: arrowT.index };
    }

    return { action: 'attack', target: foes[0].index };
  }

  function autoCommands(B) {
    var cmds = new Array(B.heroes.length).fill(null);
    if (B.status !== 'active') return cmds;
    var plan = autoItems(B);
    var danger = chargingEnemy(B);
    for (var i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (!h.alive) { cmds[i] = null; continue; }
      if (plan[i]) {
        var key = plan[i].item;
        var cands = itemTargets(B, key);
        if (cands.indexOf(plan[i].target) >= 0) {
          cmds[i] = { action: 'item', item: key, target: plan[i].target };
          continue;
        }
      }
      var c = autoHeroCommand(B, h, danger);
      cmds[i] = c || { action: 'attack', target: firstLivingEnemy(B) ? firstLivingEnemy(B).index : 0 };
    }
    return sanitizeCommands(B, cmds);
  }

  /* ------------------------------------------------------------------ *
   *  Events and battle engine
   * ------------------------------------------------------------------ */
  function ev(type, fields) {
    var e = {
      type: type, elapsed: 0, applied: false, duration: 0.72, impactAt: 0.3,
      lines: ['', ''], col1: COL.text, col2: COL.text
    };
    if (fields) {
      for (var k in fields) {
        if (Object.prototype.hasOwnProperty.call(fields, k)) e[k] = fields[k];
      }
    }
    e.lines = clipLines(e.lines, 30, 30);
    if (e.duration < 0.12) e.duration = 0.12;
    if (e.impactAt < 0) e.impactAt = 0;
    if (e.impactAt > e.duration - 0.08) e.impactAt = Math.max(0, e.duration - 0.08);
    return e;
  }
  function pushEvent(B, list, e) {
    if (e.warning) B.warningThisRound = true;
    list.push(e);
    return e;
  }
  function failEvent(B, list, h, line1, line2) {
    return pushEvent(B, list, ev('text', {
      kind: 'fail', actorSide: h ? 'hero' : null, actorIndex: h ? h.index : -1,
      duration: 0.78, impactAt: 0.12,
      lines: [line1, line2 || ''], col1: COL.orange, col2: COL.orange
    }));
  }

  function enemySnapshot(e) {
    return {
      id: e.id, name: e.name, short: e.short, hp: e.hp, maxHp: e.maxHp,
      alive: e.alive, charging: e.charging, phase: e.phase, height: e.height,
      poison: e.poison, slow: e.slow, guard: e.guard
    };
  }
  function heroSnapshot(h) {
    return {
      id: h.id, name: h.name, hp: h.hp, maxHp: h.maxHp, mp: h.mp, maxMp: h.maxMp,
      alive: h.alive, defending: h.defending, brace: h.brace,
      protectTarget: h.protectTarget, interceptLeft: h.interceptLeft,
      aim: h.aim, aimHard: h.aimHard, aimCharges: h.aimCharges,
      poison: h.poison, slow: h.slow
    };
  }
  function cloneView(B) {
    var v = { round: B.round, heroes: [], enemies: [], items: {} };
    var i;
    for (i = 0; i < B.heroes.length; i++) v.heroes.push(heroSnapshot(B.heroes[i]));
    for (i = 0; i < B.enemies.length; i++) v.enemies.push(enemySnapshot(B.enemies[i]));
    var it = B.g && B.g.items;
    var itemKeys = catalogItemKeys();
    for (i = 0; i < itemKeys.length; i++) {
      var k = itemKeys[i];
      v.items[k] = (it && isFinite(Number(it[k])) && Number(it[k]) > 0) ? Math.floor(Number(it[k])) : 0;
    }
    return v;
  }

  function checkBattleEnd(B) {
    if (B.status !== 'active') return B.status;
    if (!livingEnemies(B).length) B.status = 'victory';
    else if (!livingHeroes(B).length) B.status = 'defeat';
    return B.status;
  }

  function rollDrop(B) {
    for (var i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (!e.drop || !e.drop.item) continue;
      var chance = Number(e.drop.chance) || 0;
      if (chance <= 0) continue;
      if (chance >= 1 || rng(B) < chance) return e.drop.item;
    }
    return null;
  }

  function finalizeResult(B) {
    if (B.result) return B.result;
    syncAll(B);
    if (B.status === 'victory') {
      var xp = 0, gold = 0;
      for (var i = 0; i < B.enemies.length; i++) {
        xp += Math.max(0, intv(B.enemies[i].xp, 0));
        gold += Math.max(0, intv(B.enemies[i].gold, 0));
      }
      B.result = { status: 'victory', xp: xp, gold: gold, drop: rollDrop(B) };
    } else if (B.status === 'defeat') {
      B.result = { status: 'defeat', xp: 0, gold: 0, drop: null };
    } else if (B.status === 'escaped') {
      B.result = { status: 'escaped', xp: 0, gold: 0, drop: null };
    }
    return B.result;
  }

  function calcHeroPhysical(B, h, e, mult, tags) {
    var base = Math.max(1, h.str + lvlHalf(B) - Math.floor(e.defense * 0.5));
    var dmg = Math.max(1, Math.floor(base * (mult || 1)));
    var weakTag = matchWeak(e, tags);
    var res = resistFactor(e, tags);
    if (res !== 1) dmg = Math.max(1, Math.floor(dmg * res));
    if (weakTag) dmg = Math.max(1, Math.floor(dmg * 1.5));
    return { dmg: dmg, weakTag: weakTag, resisted: res !== 1 && !weakTag };
  }

  function calcHeroMagic(B, h, e, base, tags) {
    var dmg = Math.max(1, Math.floor(base));
    var weakTag = matchWeak(e, tags);
    var res = resistFactor(e, tags);
    if (res !== 1) dmg = Math.max(1, Math.floor(dmg * res));
    if (weakTag) dmg = Math.max(1, Math.floor(dmg * 1.5));
    return { dmg: dmg, weakTag: weakTag, resisted: res !== 1 && !weakTag };
  }

  function applyEnemyDamage(B, e, dmg) {
    var before = e.hp;
    var applied = Math.min(before, Math.max(0, Math.floor(dmg)));
    e.hp = before - applied;
    if (e.hp <= 0) {
      e.hp = 0; e.alive = false; e.charging = false; e.guard = 0;
    }
    return applied;
  }
  function applyHeroDamage(B, h, dmg) {
    var before = h.hp;
    var applied = Math.min(before, Math.max(0, Math.floor(dmg)));
    h.hp = before - applied;
    if (h.hp <= 0) {
      h.hp = 0; h.alive = false;
      h.defending = false; h.brace = false;
      h.protectTarget = null; h.interceptLeft = 0; h.protectImproved = false;
      if (h.poison > 0) h.poison = 0;
      if (h.slow > 0) h.slow = 0;
      h.aim = false; h.aimHard = false; h.aimCharges = 0;
    }
    syncHero(B, h);
    return applied;
  }

  function spawnEnemy(B, id) {
    if (B.enemies.length >= MAX_ENEMIES) return null;
    var e = makeEnemyState(id, B.enemies.length);
    B.enemies.push(e);
    return e;
  }

  function checkPhases(B, e, events) {
    if (!e || !e.alive || e.id !== 'tidekeeper') return;
    var ratio = e.hp / e.maxHp;
    if (!e.phase2 && ratio <= 0.65) {
      e.phase2 = true;
      e.phase = 2;
      var room = Math.max(0, MAX_ENEMIES - B.enemies.length);
      var count = Math.min(2, room);
      var startIndex = B.enemies.length;
      var fresh = [];
      for (var i = 0; i < count; i++) {
        var m = spawnEnemy(B, 'blue');
        if (m) fresh.push(enemySnapshot(m));
      }
      e.summoned += fresh.length;
      var lines;
      if (fresh.length >= 2) lines = ['THE TIDEKEEPER CALLS THE DEEP!', 'MINIONS RISE FROM THE DEEP!'];
      else if (fresh.length === 1) lines = ['THE TIDEKEEPER CALLS THE DEEP!', 'A MINION RISES FROM THE DEEP!'];
      else lines = ['THE TIDEKEEPER CALLS THE DEEP!', 'THE CHAMBER TREMBLES!'];
      pushEvent(B, events, ev('summon', {
        kind: 'summon', actorSide: 'enemy', actorIndex: e.index, warning: true,
        startIndex: startIndex, enemies: fresh,
        duration: 1.25, impactAt: 0.48, lines: lines, col1: COL.gold, col2: COL.cyan
      }));
    }
    if (!e.phase3 && ratio <= 0.32) {
      e.phase3 = true;
      e.phase = 3;
      e.charging = true;
      e.chargeRound = B.round;
      e.chargeCd = 0;
      pushEvent(B, events, ev('warning', {
        kind: 'charge', actorSide: 'enemy', actorIndex: e.index, warning: true,
        duration: 1.35, impactAt: 0.10,
        lines: ['THE TIDEKEEPER CALLS THE TIDE!', 'DEFEND, PROTECT, OR HEAL!'],
        col1: COL.gold, col2: COL.orange
      }));
    }
  }

  /* -------------------- hero physical attacks -------------------- */
  function heroStrike(B, h, e, events, opts) {
    if (!h.alive || !e || !e.alive) return null;
    opts = opts || {};
    var tags = opts.tags || ['physical'];
    var crit = !!opts.crit;
    var critMult = opts.critMult || 2;
    var miss = false;
    if (opts.accuracy !== undefined && opts.accuracy < 1) {
      if (rng(B) > opts.accuracy) miss = true;
    }
    if (!miss && e.id === 'bat' && tags.indexOf('arrows') < 0) {
      if (rng(B) < 0.30) miss = true;
    }
    if (miss) {
      var eMiss = pushEvent(B, events, ev('attack', {
        kind: opts.kind || 'slash', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'enemy', targetIndex: e.index, miss: true, dmg: 0,
        duration: 0.70, impactAt: 0.34,
        lines: [clip((opts.name || heroLabel(h)) + ' misses!', 30), enemyLabel(e) + ' dodges!'],
        col1: COL.muted, col2: COL.muted
      }));
      return { miss: true, dmg: 0, kill: false, event: eMiss };
    }
    var calc = calcHeroPhysical(B, h, e, opts.mult || 1, tags);
    var dmg = calc.dmg;
    if (crit) dmg = Math.max(1, Math.floor(dmg * critMult));
    if (e.guard > 0) dmg = Math.max(1, Math.floor(dmg * guardFactor(e)));
    var applied = applyEnemyDamage(B, e, dmg);
    var kill = !e.alive;
    var line1;
    if (opts.line1) line1 = opts.line1;
    else if (calc.weakTag) line1 = weakPhrase(calc.weakTag, e);
    else if (crit) line1 = 'CRITICAL! ' + (opts.name || (heroLabel(h) + ' attacks'));
    else if (calc.resisted) line1 = (opts.name || heroLabel(h)) + ' glances off ' + enemyLabel(e) + '!';
    else line1 = (opts.name || (heroLabel(h) + ' attacks')) + ' ' + enemyLabel(e) + '!';
    if (line1.length > 30) line1 = (opts.name ? opts.name + '!' : heroLabel(h) + ' attacks!');
    if (line1.length > 30) line1 = heroLabel(h) + ' strikes!';
    var line2;
    if (kill) line2 = '-' + applied + (crit ? ' CRIT!' : '!') + ' ' + enemyLabel(e) + ' falls!';
    else if (crit) line2 = '-' + applied + ' CRITICAL!';
    else line2 = '-' + applied + ' damage!';
    var eAtk = pushEvent(B, events, ev('attack', {
      kind: opts.kind || 'slash', actorSide: 'hero', actorIndex: h.index,
      targetSide: 'enemy', targetIndex: e.index, dmg: applied, crit: crit,
      weak: !!calc.weakTag, weakTag: calc.weakTag || null,
      resisted: !!calc.resisted, kill: kill, miss: false,
      duration: opts.duration || 0.82, impactAt: opts.impactAt || 0.42,
      lines: [line1, line2],
      col1: calc.weakTag ? COL.gold : COL.text,
      col2: kill ? COL.gold : (calc.weakTag || crit ? COL.gold : COL.orange)
    }));
    if (e.alive) checkPhases(B, e, events);
    return { miss: false, dmg: applied, kill: kill, weakTag: calc.weakTag, crit: crit, event: eAtk };
  }

  function useAimShot(h) {
    if (h.aim && h.aimCharges > 0) {
      var mult = h.aimHard ? 2.5 : 2;
      h.aimCharges--;
      if (h.aimCharges <= 0) { h.aim = false; h.aimHard = false; h.aimCharges = 0; }
      return { crit: true, critMult: mult };
    }
    return { crit: false, critMult: 1 };
  }

  /* -------------------- hero magic -------------------- */
  function heroSpell(B, h, e, events, ability, opts) {
    if (!h.alive || !e || !e.alive) return null;
    if (h.mp < ability.cost) {
      failEvent(B, events, h, heroLabel(h) + ' lacks MP for ' + ability.name + '.', '');
      return null;
    }
    h.mp -= ability.cost;
    syncHero(B, h);
    var calc = calcHeroMagic(B, h, e, opts.base, opts.tags);
    var dmg = calc.dmg;
    if (e.guard > 0) dmg = Math.max(1, Math.floor(dmg * guardFactor(e)));
    var applied = applyEnemyDamage(B, e, dmg);
    var kill = !e.alive;
    var line1;
    if (calc.weakTag) line1 = weakPhrase(calc.weakTag, e);
    else if (calc.resisted) line1 = ability.name + ' fizzles!';
    else line1 = heroLabel(h) + ' casts ' + ability.name + '!';
    if (line1.length > 30) line1 = heroLabel(h) + ' casts ' + ability.name + '!';
    if (line1.length > 30) line1 = ability.name + '!';
    var line2 = kill ? ('-' + applied + '! ' + enemyLabel(e) + ' falls!') : ('-' + applied + ' damage!');
    var status = null;
    if (!kill && opts.applyStatus) {
      if (opts.applyStatus === 'slow') e.slow = opts.statusTurns || 3;
      else if (opts.applyStatus === 'poison') e.poison = opts.statusTurns || 3;
      status = opts.applyStatus;
      line2 = '-' + applied + ' ' + (status === 'slow' ? 'SLOWED!' : 'POISONED!');
    }
    var eEvt = pushEvent(B, events, ev('attack', {
      kind: opts.kind || 'magic', actorSide: 'hero', actorIndex: h.index,
      targetSide: 'enemy', targetIndex: e.index, dmg: applied,
      mpCost: ability.cost, weak: !!calc.weakTag, weakTag: calc.weakTag || null,
      resisted: !!calc.resisted, kill: kill, miss: false,
      applyStatus: status, statusTurns: opts.statusTurns || 0,
      duration: opts.duration || 0.96, impactAt: opts.impactAt || 0.48,
      lines: [line1, line2],
      col1: calc.weakTag ? COL.gold : COL.text,
      col2: kill || calc.weakTag ? COL.gold : (calc.resisted ? COL.muted : COL.orange)
    }));
    if (e.alive) checkPhases(B, e, events);
    return { dmg: applied, kill: kill, event: eEvt };
  }

  function heroAoe(B, h, foes, events, ability, opts) {
    if (!h.alive || !foes.length) return;
    if (h.mp < ability.cost) {
      failEvent(B, events, h, heroLabel(h) + ' lacks MP for ' + ability.name + '.', '');
      return;
    }
    h.mp -= ability.cost;
    syncHero(B, h);
    var hits = [];
    var anyWeak = false, anyResist = false;
    for (var i = 0; i < foes.length; i++) {
      var e = foes[i];
      if (!e || !e.alive) continue;
      var base = opts.base(e);
      var calc = calcHeroMagic(B, h, e, base, opts.tags);
      var dmg = calc.dmg;
      if (opts.crit) dmg = Math.max(1, Math.floor(dmg * opts.critMult));
      if (e.guard > 0) dmg = Math.max(1, Math.floor(dmg * guardFactor(e)));
      var applied = applyEnemyDamage(B, e, dmg);
      if (calc.weakTag) anyWeak = true;
      if (calc.resisted) anyResist = true;
      hits.push({
        targetSide: 'enemy', targetIndex: e.index, dmg: applied,
        weak: !!calc.weakTag, weakTag: calc.weakTag || null,
        crit: !!opts.crit, resisted: !!calc.resisted, kill: !e.alive, miss: false,
        kind: opts.kind || 'magic'
      });
    }
    var line1 = opts.line1 || (heroLabel(h) + ' casts ' + ability.name + '!');
    var line2 = opts.line2 || (anyWeak ? opts.weakLine : (opts.plainLine || 'It sweeps every foe!'));
    if (!anyWeak && anyResist && opts.resistLine) line2 = opts.resistLine;
    pushEvent(B, events, ev('aoe', {
      kind: opts.kind || 'magic', actorSide: 'hero', actorIndex: h.index,
      targetSide: 'enemy', hits: hits, mpCost: ability.cost, crit: !!opts.crit,
      weak: anyWeak, duration: opts.duration || 1.10, impactAt: opts.impactAt || 0.50,
      lines: [line1, line2],
      col1: anyWeak ? COL.gold : COL.text,
      col2: anyWeak ? COL.gold : COL.orange
    }));
    for (var j = 0; j < foes.length; j++) {
      if (foes[j] && foes[j].alive) checkPhases(B, foes[j], events);
    }
  }

  /* -------------------- healing and support -------------------- */
  function heroHeal(B, h, events, ability, target) {
    if (h.mp < ability.cost) {
      failEvent(B, events, h, heroLabel(h) + ' lacks MP for ' + ability.name + '.', '');
      return;
    }
    var cands = abilityTargets(B, ability, h).cands;
    var chosen = null;
    if (target && cands.indexOf(target.index) >= 0 && target.alive && target.hp < target.maxHp) chosen = target;
    if (!chosen) {
      var list = [];
      for (var i = 0; i < cands.length; i++) {
        var a = B.heroes[cands[i]];
        if (a && a.alive && a.hp < a.maxHp) list.push(a);
      }
      list.sort(byHpRatio);
      chosen = list[0] || null;
    }
    if (!chosen) {
      failEvent(B, events, h, 'NO WOUNDED ALLY.', '');
      return;
    }
    h.mp -= ability.cost;
    syncHero(B, h);
    var amount = ability.id === 'heal2'
      ? 26 + h.mag
      : 14 + Math.ceil(h.mag / 2);
    var actual = Math.min(chosen.maxHp - chosen.hp, Math.max(1, amount));
    chosen.hp += actual;
    syncHero(B, chosen);
    pushEvent(B, events, ev('heal', {
      kind: 'heal', actorSide: 'hero', actorIndex: h.index,
      targetSide: 'hero', targetIndex: chosen.index,
      amt: actual, mpCost: ability.cost,
      duration: 0.92, impactAt: 0.38,
      lines: [heroLabel(h) + ' casts ' + ability.name + '!', heroLabel(chosen) + ' +' + actual + ' HP'],
      col1: COL.text, col2: COL.green
    }));
  }

  function executeHeroSkill(B, h, cmd, events) {
    if (!h.alive) return;
    var ability = abilityDef(h.id, cmd.skill);
    if (!ability) { failEvent(B, events, h, 'NO SUCH ABILITY.', ''); return; }
    if (levelOf(B) < ability.level) { failEvent(B, events, h, 'THAT ABILITY IS NOT LEARNED.', ''); return; }

    /* Support abilities first (some also count as early setup) */
    if (ability.id === 'protect' || ability.id === 'protect2') {
      var cands = abilityTargets(B, ability, h).cands;
      var tid = intv(cmd.target, -1);
      if (cands.indexOf(tid) < 0) {
        tid = -1;
        var best = null;
        for (var i = 0; i < cands.length; i++) {
          var a = B.heroes[cands[i]];
          if (a && a.alive && (!best || a.hp / a.maxHp < best.hp / best.maxHp)) best = a;
        }
        if (best) tid = best.index;
      }
      if (tid < 0) { failEvent(B, events, h, 'NO ALLY TO PROTECT.', ''); return; }
      var ward = B.heroes[tid];
      var improved = ability.id === 'protect2';
      h.protectTarget = tid;
      h.interceptLeft = improved ? 2 : 1;
      h.protectImproved = improved;
      pushEvent(B, events, ev('buff', {
        kind: 'protect', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: tid, improved: improved,
        duration: 0.82, impactAt: 0.30,
        lines: [heroLabel(h) + ' shields ' + heroLabel(ward) + '.', improved ? 'GUARDS TWO HITS.' : 'GUARDS ONE HIT.'],
        col1: COL.text, col2: COL.cyan
      }));
      return;
    }
    if (ability.id === 'brace') {
      var any = false;
      for (var b = 0; b < B.heroes.length; b++) {
        if (B.heroes[b].alive) { B.heroes[b].brace = true; any = true; }
      }
      pushEvent(B, events, ev('buff', {
        kind: 'brace', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'party', duration: 0.76, impactAt: 0.24,
        lines: [heroLabel(h) + ' braces the party!', 'DAMAGE IS REDUCED THIS ROUND.'],
        col1: COL.text, col2: COL.cyan
      }));
      return;
    }
    if (ability.id === 'oath') {
      var allies = [];
      for (var o = 0; o < B.heroes.length; o++) {
        if (B.heroes[o].alive) {
          B.heroes[o].brace = true;
          if (o !== h.index) allies.push(B.heroes[o]);
        }
      }
      allies.sort(byHpRatio);
      var oathTarget = allies[0] || h;
      h.protectTarget = oathTarget.index;
      h.interceptLeft = 2;
      h.protectImproved = true;
      pushEvent(B, events, ev('buff', {
        kind: 'oath', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: oathTarget.index, improved: true,
        duration: 1.0, impactAt: 0.36,
        lines: [heroLabel(h) + ' swears a Guardian Oath!', 'THE PARTY IS SHIELDED.'],
        col1: COL.gold, col2: COL.cyan
      }));
      return;
    }
    if (ability.id === 'aim' || ability.id === 'aim2' || ability.id === 'eagle_eye') {
      if (h.aim) { failEvent(B, events, h, 'ALREADY AIMING.', ''); return; }
      h.aim = true;
      h.aimHard = ability.id !== 'aim';
      h.aimCharges = ability.id === 'eagle_eye' ? 2 : 1;
      var l1 = ability.id === 'eagle_eye' ? heroLabel(h) + ' sharpens an Eagle Eye!'
        : heroLabel(h) + ' takes aim.';
      var l2 = ability.id === 'aim' ? 'NEXT SHOT: CRITICAL HIT.'
        : (ability.id === 'aim2' ? 'NEXT SHOT: MIGHTY CRITICAL.' : 'NEXT TWO SHOTS: MIGHTY CRIT.');
      pushEvent(B, events, ev('buff', {
        kind: 'aim', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: h.index, hard: h.aimHard,
        duration: 0.72, impactAt: 0.22,
        lines: [l1, l2], col1: COL.text, col2: COL.gold
      }));
      return;
    }
    if (ability.id === 'meditate') {
      if (h.mp >= h.maxMp) { failEvent(B, events, h, 'MP IS ALREADY FULL.', ''); return; }
      var gain = Math.min(h.maxMp - h.mp, 10 + Math.floor(levelOf(B) / 2));
      h.mp += gain;
      syncHero(B, h);
      pushEvent(B, events, ev('buff', {
        kind: 'meditate', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: h.index, mpGain: gain,
        duration: 0.80, impactAt: 0.30,
        lines: [heroLabel(h) + ' meditates.', '+' + gain + ' MP restored.'],
        col1: COL.text, col2: COL.blue
      }));
      return;
    }
    if (ability.id === 'purify') {
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for Purify.', ''); return; }
      var pc = abilityTargets(B, ability, h).cands;
      var pt = intv(cmd.target, -1);
      if (pc.indexOf(pt) < 0) pt = pc.length ? pc[0] : -1;
      if (pt < 0) { failEvent(B, events, h, 'NO ONE IS AILING.', ''); return; }
      h.mp -= ability.cost;
      syncHero(B, h);
      var ptarget = B.heroes[pt];
      ptarget.poison = 0; ptarget.slow = 0;
      pushEvent(B, events, ev('buff', {
        kind: 'purify', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: pt, mpCost: ability.cost, cure: true,
        duration: 0.84, impactAt: 0.32,
        lines: [heroLabel(h) + ' casts Purify.', heroLabel(ptarget) + ' is cleansed.'],
        col1: COL.text, col2: COL.green
      }));
      return;
    }
    if (ability.id === 'revive') {
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for Revive.', ''); return; }
      var fc = abilityTargets(B, ability, h).cands;
      var ft = intv(cmd.target, -1);
      if (fc.indexOf(ft) < 0) {
        var bestF = null;
        for (var fi = 0; fi < fc.length; fi++) {
          var cand = B.heroes[fc[fi]];
          if (cand && (!bestF || cand.maxHp > bestF.maxHp)) bestF = cand;
        }
        ft = bestF ? bestF.index : -1;
      }
      if (ft < 0) { failEvent(B, events, h, 'NO FALLEN ALLY.', ''); return; }
      h.mp -= ability.cost;
      syncHero(B, h);
      var rev = B.heroes[ft];
      rev.alive = true;
      rev.hp = Math.max(1, Math.floor(rev.maxHp * 0.5));
      rev.poison = 0; rev.slow = 0; rev.defending = false; rev.brace = false;
      rev.protectTarget = null; rev.interceptLeft = 0;
      rev.aim = false; rev.aimHard = false; rev.aimCharges = 0;
      syncHero(B, rev);
      pushEvent(B, events, ev('heal', {
        kind: 'revive', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: ft, amt: rev.hp, revive: true,
        mpCost: ability.cost, duration: 1.08, impactAt: 0.44,
        lines: [heroLabel(h) + ' casts Revive!', heroLabel(rev) + ' returns to the fight!'],
        col1: COL.text, col2: COL.gold
      }));
      return;
    }
    if (ability.id === 'blessing') {
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for Tide Blessing.', ''); return; }
      var need = false;
      for (var bi = 0; bi < B.heroes.length; bi++) {
        var bh = B.heroes[bi];
        if (bh.alive && (bh.hp < bh.maxHp || bh.poison > 0 || bh.slow > 0)) { need = true; break; }
      }
      if (!need) { failEvent(B, events, h, 'THE PARTY IS UNHURT.', ''); return; }
      h.mp -= ability.cost;
      syncHero(B, h);
      var healBase = 16 + Math.floor(h.mag / 2);
      var heals = [];
      for (var bj = 0; bj < B.heroes.length; bj++) {
        var th = B.heroes[bj];
        if (!th.alive) continue;
        var had = th.poison > 0 || th.slow > 0;
        th.poison = 0; th.slow = 0;
        var healed = Math.min(th.maxHp - th.hp, Math.max(0, healBase));
        th.hp += healed;
        syncHero(B, th);
        if (healed > 0 || had) heals.push({ targetIndex: bj, amt: healed, cure: had });
      }
      pushEvent(B, events, ev('heal', {
        kind: 'blessing', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'party', party: true, heals: heals, mpCost: ability.cost,
        duration: 1.16, impactAt: 0.44,
        lines: [heroLabel(h) + ' sings a Tide Blessing!', 'THE PARTY IS RENEWED.'],
        col1: COL.text, col2: COL.green
      }));
      return;
    }
    if (ability.id === 'heal' || ability.id === 'heal2') {
      heroHeal(B, h, events, ability, B.heroes[intv(cmd.target, -1)]);
      return;
    }
    if (ability.id === 'fire' || ability.id === 'lightning' || ability.id === 'lightning2' || ability.id === 'ice') {
      var tgt = enemyAt(B, intv(cmd.target, -1)) || firstLivingEnemy(B);
      if (!tgt) return;
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for ' + ability.name + '.', ''); return; }
      var tags = ability.id === 'fire' ? ['fire', 'magic']
        : (ability.id === 'ice' ? ['ice', 'magic'] : ['lightning', 'magic']);
      var base;
      if (ability.id === 'fire') base = h.mag + 5 + lvlHalf(B) - Math.floor(tgt.defense * 0.2);
      else if (ability.id === 'lightning') base = h.mag + 6 + lvlHalf(B) - Math.floor(tgt.defense * 0.15);
      else if (ability.id === 'lightning2') base = h.mag + 11 + levelOf(B) - Math.floor(tgt.defense * 0.1);
      else base = h.mag + 4 + lvlHalf(B) - Math.floor(tgt.defense * 0.2);
      base = Math.max(1, base);
      heroSpell(B, h, tgt, events, ability, {
        base: base, tags: tags,
        kind: ability.id === 'fire' ? 'fire' : (ability.id === 'ice' ? 'ice' : 'lightning'),
        applyStatus: ability.id === 'ice' ? 'slow' : null,
        statusTurns: 3,
        duration: ability.id === 'lightning2' ? 1.05 : 0.94,
        impactAt: ability.id === 'lightning2' ? 0.52 : 0.46
      });
      return;
    }
    if (ability.id === 'inferno') {
      var foesI = livingEnemies(B);
      if (!foesI.length) return;
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for Inferno.', ''); return; }
      heroAoe(B, h, foesI, events, ability, {
        kind: 'fire', tags: ['fire', 'magic'],
        base: function (e) { return Math.max(1, h.mag + 2 + lvlHalf(B) - Math.floor(e.defense * 0.25)); },
        line1: heroLabel(h) + ' casts Inferno!',
        weakLine: 'Fire scorches every foe!',
        plainLine: 'Flames sweep the chamber!',
        resistLine: 'Flames wash over the crystal.',
        duration: 1.14, impactAt: 0.52
      });
      return;
    }
    if (ability.id === 'starfall') {
      var foesS = livingEnemies(B);
      if (!foesS.length) return;
      if (h.mp < ability.cost) { failEvent(B, events, h, heroLabel(h) + ' lacks MP for Starfall.', ''); return; }
      heroAoe(B, h, foesS, events, ability, {
        kind: 'star', tags: ['magic', 'star'],
        base: function (e) { return Math.max(1, h.mag + 7 + levelOf(B) - Math.floor(e.defense * 0.15)); },
        line1: heroLabel(h) + ' calls Starfall!',
        weakLine: 'Starlight breaks over the foes!',
        plainLine: 'Stars rain on every foe!',
        duration: 1.24, impactAt: 0.56
      });
      return;
    }
    if (ability.id === 'power_strike' || ability.id === 'power_strike2') {
      var ptarget = enemyAt(B, intv(cmd.target, -1)) || firstLivingEnemy(B);
      if (!ptarget) return;
      var imp = ability.id === 'power_strike2';
      heroStrike(B, h, ptarget, events, {
        name: imp ? 'Improved Power Strike' : 'Power Strike',
        tags: ['physical'], mult: imp ? 1.9 : 1.55,
        accuracy: imp ? 0.9 : 0.75, kind: 'heavy',
        duration: 0.88, impactAt: 0.44
      });
      return;
    }
    if (ability.id === 'double_shot') {
      var dtarget = enemyAt(B, intv(cmd.target, -1)) || firstLivingEnemy(B);
      if (!dtarget) return;
      var aimInfo = useAimShot(h);
      for (var shot = 0; shot < 2; shot++) {
        if (!dtarget || !dtarget.alive) dtarget = firstLivingEnemy(B);
        if (!dtarget) break;
        heroStrike(B, h, dtarget, events, {
          name: 'Double Shot', tags: ['physical', 'arrows'], mult: 0.7,
          kind: 'shot', crit: aimInfo.crit, critMult: aimInfo.critMult,
          duration: 0.62, impactAt: 0.27
        });
      }
      return;
    }
    if (ability.id === 'poison_arrow') {
      var pat = enemyAt(B, intv(cmd.target, -1)) || firstLivingEnemy(B);
      if (!pat) return;
      var aimP = useAimShot(h);
      var calcP = calcHeroPhysical(B, h, pat, 0.85, ['physical', 'arrows']);
      var dmgP = calcP.dmg;
      if (aimP.crit) dmgP = Math.max(1, Math.floor(dmgP * aimP.critMult));
      if (pat.guard > 0) dmgP = Math.max(1, Math.floor(dmgP * guardFactor(pat)));
      var appliedP = applyEnemyDamage(B, pat, dmgP);
      var killP = !pat.alive;
      if (!killP) pat.poison = 3;
      var line1P = calcP.weakTag ? weakPhrase(calcP.weakTag, pat) : ('Poison Arrow hits ' + enemyLabel(pat) + '!');
      if (line1P.length > 30) line1P = 'Poison Arrow strikes!';
      var line2P;
      if (killP) line2P = '-' + appliedP + (aimP.crit ? ' CRIT! ' : '! ') + enemyLabel(pat) + ' falls!';
      else line2P = '-' + appliedP + (aimP.crit ? ' CRIT! ' : '! ') + 'POISONED!';
      pushEvent(B, events, ev('attack', {
        kind: 'shot', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'enemy', targetIndex: pat.index, dmg: appliedP,
        crit: aimP.crit, weak: !!calcP.weakTag, weakTag: calcP.weakTag || null,
        kill: killP, miss: false, applyStatus: killP ? null : 'poison', statusTurns: 3,
        duration: 0.86, impactAt: 0.40,
        lines: [line1P, line2P],
        col1: calcP.weakTag ? COL.gold : COL.text,
        col2: killP ? COL.gold : COL.violet
      }));
      if (pat.alive) checkPhases(B, pat, events);
      return;
    }
    if (ability.id === 'volley') {
      var foesV = livingEnemies(B);
      if (!foesV.length) return;
      var aimV = useAimShot(h);
      var hitsV = [];
      var anyWeakV = false;
      for (var vi = 0; vi < foesV.length; vi++) {
        var ve = foesV[vi];
        var calcV = calcHeroPhysical(B, h, ve, 0.65, ['physical', 'arrows']);
        var dmgV = calcV.dmg;
        if (aimV.crit) dmgV = Math.max(1, Math.floor(dmgV * aimV.critMult));
        if (ve.guard > 0) dmgV = Math.max(1, Math.floor(dmgV * guardFactor(ve)));
        var appliedV = applyEnemyDamage(B, ve, dmgV);
        if (calcV.weakTag) anyWeakV = true;
        hitsV.push({
          targetSide: 'enemy', targetIndex: ve.index, dmg: appliedV,
          weak: !!calcV.weakTag, weakTag: calcV.weakTag || null,
          crit: aimV.crit, kill: !ve.alive, miss: false,
          kind: 'arrows'
        });
      }
      pushEvent(B, events, ev('aoe', {
        kind: 'arrows', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'enemy', hits: hitsV, crit: aimV.crit, weak: anyWeakV,
        duration: 1.0, impactAt: 0.44,
        lines: [heroLabel(h) + ' looses a Volley!', anyWeakV ? 'Arrows pin the foes!' : 'Arrows rain on every foe!'],
        col1: anyWeakV ? COL.gold : COL.text, col2: anyWeakV ? COL.gold : COL.orange
      }));
      for (var vk = 0; vk < foesV.length; vk++) {
        if (foesV[vk].alive) checkPhases(B, foesV[vk], events);
      }
      return;
    }
    failEvent(B, events, h, 'NOTHING HAPPENS.', '');
  }

  /* -------------------- items and escape -------------------- */
  function executeItem(B, h, cmd, events) {
    if (!h.alive) return;
    var key = String(cmd.item || '');
    var item = catalogItems()[key];
    if (!item || itemCount(B, key) <= 0) {
      failEvent(B, events, h, 'NO ' + (item ? item.short : 'ITEM') + ' REMAINS.', '');
      return;
    }
    var cands = itemTargets(B, key);
    var tid = intv(cmd.target, -1);
    if (cands.indexOf(tid) < 0) {
      failEvent(B, events, h, item.short + ' HAS NO VALID TARGET.', 'ITEM NOT USED.');
      return;
    }
    var target = B.heroes[tid];
    if (!target) {
      failEvent(B, events, h, 'NO VALID TARGET.', 'ITEM NOT USED.');
      return;
    }
    var amt = 0, mpGain = 0, revive = false, cure = false;
    if (key === 'potion' || key === 'greater') {
      var healAmt = item.heal !== undefined ? item.heal : (key === 'potion' ? 30 : 100);
      amt = Math.min(target.maxHp - target.hp, healAmt);
      if (amt <= 0) { failEvent(B, events, h, item.short + ' HAS NO VALID TARGET.', 'ITEM NOT USED.'); return; }
      target.hp += amt;
      syncHero(B, target);
    } else if (key === 'ether') {
      var mpAmt = item.mp !== undefined ? item.mp : 15;
      mpGain = Math.min(mpAmt, target.maxMp - target.mp);
      if (mpGain <= 0) { failEvent(B, events, h, 'NO ONE NEEDS MP.', 'ITEM NOT USED.'); return; }
      target.mp += mpGain;
      syncHero(B, target);
    } else if (key === 'antidote') {
      if (target.poison <= 0) { failEvent(B, events, h, 'NO ONE IS POISONED.', 'ITEM NOT USED.'); return; }
      target.poison = 0; cure = true;
    } else if (key === 'leaf') {
      if (target.alive) { failEvent(B, events, h, target.name + ' IS NOT FALLEN.', 'ITEM NOT USED.'); return; }
      target.alive = true;
      target.hp = Math.max(1, Math.floor(target.maxHp * 0.5));
      target.poison = 0; target.slow = 0; target.defending = false; target.brace = false;
      target.protectTarget = null; target.interceptLeft = 0;
      target.aim = false; target.aimHard = false; target.aimCharges = 0;
      amt = target.hp;
      revive = true;
      syncHero(B, target);
    }
    consumeItem(B, key);
    var l1 = heroLabel(h) + ' uses ' + item.short + '.';
    var l2;
    if (key === 'potion' || key === 'greater') l2 = heroLabel(target) + ' +' + amt + ' HP';
    else if (key === 'ether') l2 = heroLabel(target) + ' +' + mpGain + ' MP';
    else if (key === 'antidote') l2 = heroLabel(target) + ' is cleansed.';
    else l2 = heroLabel(target) + ' returns to the fight!';
    pushEvent(B, events, ev('item', {
      kind: key, actorSide: 'hero', actorIndex: h.index, item: key,
      targetSide: 'hero', targetIndex: tid,
      amt: amt, mpGain: mpGain, revive: revive, cure: cure,
      duration: 0.88, impactAt: 0.34,
      lines: [l1, l2],
      col1: COL.text, col2: key === 'leaf' ? COL.gold : (key === 'ether' ? COL.blue : COL.green)
    }));
  }

  function executeEscape(B, h, events) {
    if (!h.alive) return;
    for (var i = 0; i < B.enemies.length; i++) {
      if (B.enemies[i].alive && B.enemies[i].blocksEscape) {
        pushEvent(B, events, ev('text', {
          kind: 'escapeFail', actorSide: 'hero', actorIndex: h.index,
          duration: 0.82, impactAt: 0.16,
          lines: [heroLabel(h) + ' tries to escape!', 'THE FOE BLOCKS THE WAY!'],
          col1: COL.orange, col2: COL.orange
        }));
        return;
      }
    }
    var heroes = livingHeroes(B);
    var enemies = livingEnemies(B);
    var hAgi = 0, eAgi = 0, j;
    for (j = 0; j < heroes.length; j++) if (heroes[j].agi > hAgi) hAgi = heroes[j].agi;
    for (j = 0; j < enemies.length; j++) eAgi += enemies[j].agility;
    if (enemies.length) eAgi = eAgi / enemies.length;
    var chance = clamp(0.55 + (hAgi - eAgi) * 0.035, 0.18, 0.90);
    if (rng(B) < chance) {
      B.status = 'escaped';
      pushEvent(B, events, ev('text', {
        kind: 'escaped', actorSide: 'hero', actorIndex: h.index, success: true,
        duration: 1.02, impactAt: 0.24,
        lines: [heroLabel(h) + ' leads the escape!', 'THE PARTY SLIPS AWAY!'],
        col1: COL.gold, col2: COL.gold
      }));
    } else {
      pushEvent(B, events, ev('text', {
        kind: 'escapeFail', actorSide: 'hero', actorIndex: h.index,
        duration: 0.84, impactAt: 0.18,
        lines: [heroLabel(h) + ' tries to escape!', 'THE WAY IS BLOCKED!'],
        col1: COL.orange, col2: COL.orange
      }));
    }
  }

  /* -------------------- enemy actions -------------------- */
  function findProtector(B, target) {
    if (!target || !target.alive) return null;
    for (var i = 0; i < B.heroes.length; i++) {
      var g = B.heroes[i];
      if (g && g.alive && g.index !== target.index && g.protectTarget === target.index && g.interceptLeft > 0) return g;
    }
    return null;
  }

  function enemySingleHit(B, e, events, opts) {
    if (!e.alive) return null;
    opts = opts || {};
    var living = livingHeroes(B);
    if (!living.length) return null;
    var original = (opts.target && opts.target.alive) ? opts.target : pickRandom(B, living);
    if (!original) return null;
    var target = original;
    var protector = opts.noProtect ? null : findProtector(B, original);
    if (protector) {
      target = protector;
      protector.interceptLeft--;
      if (protector.interceptLeft <= 0) {
        protector.interceptLeft = 0;
        protector.protectTarget = null;
      }
    }
    var base;
    if (opts.raw !== undefined) base = Math.max(1, opts.raw - target.def);
    else if (opts.magic) base = Math.max(1, opts.magic - Math.floor(target.def * 0.25));
    else base = Math.max(1, e.attack - target.def);
    if (opts.mult) base = Math.max(1, Math.floor(base * opts.mult));
    var dmg = base;
    if (target.defending) dmg = Math.max(1, Math.floor(dmg * 0.5));
    if (target.brace) dmg = Math.max(1, Math.floor(dmg * 0.75));
    if (protector && protector.protectImproved) dmg = Math.max(1, Math.floor(dmg * 0.75));
    var applied = applyHeroDamage(B, target, dmg);
    var kill = !target.alive;
    var status = null;
    if (!kill && opts.applyStatus) {
      if (opts.applyStatus === 'poison') { target.poison = opts.statusTurns || 3; status = 'poison'; }
      else if (opts.applyStatus === 'slow') { target.slow = opts.statusTurns || 3; status = 'slow'; }
    }
    var line1;
    if (protector) {
      line1 = enemyLabel(e) + ' strikes ' + heroLabel(original) + '!';
    } else if (opts.line1) {
      line1 = opts.line1;
    } else {
      line1 = enemyLabel(e) + ' ' + (opts.verb || 'attacks') + ' ' + heroLabel(target) + '!';
      if (line1.length > 30) line1 = enemyLabel(e) + ' ' + (opts.verb || 'attacks') + '!';
    }
    if (line1.length > 30) line1 = enemyLabel(e) + ' attacks!';
    var line2;
    if (protector) {
      if (kill) line2 = '-' + applied + '! ' + heroLabel(protector) + ' falls!';
      else if (status) line2 = heroLabel(protector) + ' BLOCKS! -' + applied + ' ' + status.toUpperCase();
      else line2 = heroLabel(protector) + ' BLOCKS! -' + applied;
    } else if (kill) {
      line2 = '-' + applied + '! ' + heroLabel(target) + ' falls!';
    } else if (status) {
      line2 = '-' + applied + ' ' + status.toUpperCase() + '!';
    } else {
      line2 = '-' + applied + ' damage!';
    }
    var event = pushEvent(B, events, ev('attack', {
      kind: opts.kind || 'slash', actorSide: 'enemy', actorIndex: e.index,
      targetSide: 'hero', targetIndex: target.index,
      originalTargetIndex: original.index,
      intercept: !!protector, guardIndex: protector ? protector.index : -1,
      dmg: applied, kill: kill, miss: false, crit: false, weak: false,
      applyStatus: status, statusTurns: opts.statusTurns || 0,
      duration: opts.duration || 0.84, impactAt: opts.impactAt || 0.43,
      lines: [line1, line2], col1: COL.text, col2: kill ? COL.red : COL.orange
    }));
    return { target: target, original: original, protector: protector, applied: applied, kill: kill, event: event };
  }

  function enemyMagicHit(B, e, events, opts) {
    if (!e.alive) return null;
    opts = opts || {};
    var living = livingHeroes(B);
    if (!living.length) return null;
    var original = (opts.target && opts.target.alive) ? opts.target : pickRandom(B, living);
    if (!original) return null;
    var target = original;
    var protector = opts.noProtect ? null : findProtector(B, original);
    if (protector) {
      target = protector;
      protector.interceptLeft--;
      if (protector.interceptLeft <= 0) {
        protector.interceptLeft = 0;
        protector.protectTarget = null;
      }
    }
    var power = opts.power || (e.mag + 2);
    var base = Math.max(1, power - Math.floor(target.def * 0.25));
    if (opts.mult) base = Math.max(1, Math.floor(base * opts.mult));
    var dmg = base;
    if (target.defending) dmg = Math.max(1, Math.floor(dmg * 0.5));
    if (target.brace) dmg = Math.max(1, Math.floor(dmg * 0.75));
    if (protector && protector.protectImproved) dmg = Math.max(1, Math.floor(dmg * 0.75));
    var applied = applyHeroDamage(B, target, dmg);
    var kill = !target.alive;
    var status = null;
    if (!kill && opts.applyStatus) {
      if (opts.applyStatus === 'poison') { target.poison = opts.statusTurns || 3; status = 'poison'; }
      else if (opts.applyStatus === 'slow') { target.slow = opts.statusTurns || 3; status = 'slow'; }
    }
    var line1;
    if (protector) line1 = enemyLabel(e) + ' strikes ' + heroLabel(original) + '!';
    else if (opts.line1) line1 = opts.line1;
    else line1 = enemyLabel(e) + ' ' + (opts.verb || 'enchants') + ' ' + heroLabel(target) + '!';
    if (line1.length > 30) line1 = enemyLabel(e) + ' ' + (opts.verb || 'enchants') + '!';
    if (line1.length > 30) line1 = enemyLabel(e) + ' casts a spell!';
    var line2;
    if (protector) {
      if (kill) line2 = '-' + applied + '! ' + heroLabel(protector) + ' falls!';
      else if (status) line2 = heroLabel(protector) + ' BLOCKS! -' + applied + ' ' + status.toUpperCase();
      else line2 = heroLabel(protector) + ' BLOCKS! -' + applied;
    } else if (kill) line2 = '-' + applied + '! ' + heroLabel(target) + ' falls!';
    else if (status) line2 = '-' + applied + ' ' + status.toUpperCase() + '!';
    else line2 = '-' + applied + ' damage!';
    var event = pushEvent(B, events, ev('attack', {
      kind: opts.kind || 'magic', actorSide: 'enemy', actorIndex: e.index,
      targetSide: 'hero', targetIndex: target.index,
      originalTargetIndex: original.index,
      intercept: !!protector, guardIndex: protector ? protector.index : -1,
      dmg: applied, kill: kill, miss: false, crit: false, weak: false,
      magic: true, applyStatus: status, statusTurns: opts.statusTurns || 0,
      duration: opts.duration || 0.92, impactAt: opts.impactAt || 0.46,
      lines: [line1, line2], col1: COL.text, col2: kill ? COL.red : COL.violet
    }));
    return { target: target, original: original, protector: protector, applied: applied, kill: kill, event: event };
  }

  function tideCrush(B, e, events) {
    var targets = livingHeroes(B);
    if (!targets.length) return;
    var hits = [];
    var raw = Math.max(5, Math.floor((e.attack + 4) * 0.7));
    for (var i = 0; i < targets.length; i++) {
      var orig = targets[i];
      if (!orig.alive) continue;
      var t = orig;
      var prot = findProtector(B, orig);
      var intercepted = false;
      if (prot) {
        t = prot;
        intercepted = true;
        prot.interceptLeft--;
        if (prot.interceptLeft <= 0) {
          prot.interceptLeft = 0;
          prot.protectTarget = null;
        }
      }
      var base = Math.max(2, raw - Math.floor(t.def * 0.25));
      var dmg = base;
      if (t.defending) dmg = Math.max(1, Math.floor(dmg * 0.5));
      if (t.brace) dmg = Math.max(1, Math.floor(dmg * 0.75));
      if (intercepted && prot && prot.protectImproved) dmg = Math.max(1, Math.floor(dmg * 0.75));
      var applied = applyHeroDamage(B, t, dmg);
      hits.push({
        targetSide: 'hero', targetIndex: t.index, dmg: applied,
        kill: !t.alive, weak: false, crit: false, miss: false,
        kind: 'tidal',
        interceptedFor: intercepted ? orig.index : null
      });
    }
    e.charging = false;
    e.chargeCd = 2;
    e.chargeRound = -1;
    pushEvent(B, events, ev('aoe', {
      kind: 'tidal', actorSide: 'enemy', actorIndex: e.index,
      targetSide: 'hero', hits: hits, clearCharging: true,
      duration: 1.26, impactAt: 0.58,
      lines: ['TIDAL CRUSH sweeps the party!', 'DEFEND AND BRACE TO ENDURE!'],
      col1: COL.gold, col2: COL.cyan
    }));
  }

  function executeEnemy(B, e, events) {
    if (!e || !e.alive) return;
    var living = livingHeroes(B);
    if (!living.length) return;
    e.turns++;

    if (e.id === 'construct') {
      if (e.charging) {
        var ct = pickRandom(B, living);
        e.charging = false;
        e.chargeCd = 2;
        e.chargeRound = -1;
        enemySingleHit(B, e, events, {
          target: ct, raw: Math.floor(e.attack * 1.6), mult: 1,
          verb: 'blasts', kind: 'heavy', duration: 1.10, impactAt: 0.52
        });
        return;
      }
      if (e.chargeCd > 0) {
        e.chargeCd--;
        enemySingleHit(B, e, events, { verb: 'strikes', mult: 1.0 });
        return;
      }
      e.charging = true;
      e.chargeRound = B.round;
      pushEvent(B, events, ev('warning', {
        kind: 'construct', actorSide: 'enemy', actorIndex: e.index, warning: true,
        duration: 1.25, impactAt: 0.10,
        lines: ['ANCIENT CONSTRUCT IS CHARGING!', 'DEFEND OR PROTECT AN ALLY!'],
        col1: COL.gold, col2: COL.orange
      }));
      return;
    }

    if (e.id === 'warden') {
      if (e.guard <= 0 && (e.turns === 1 || e.turns % 4 === 0)) {
        e.guard = 1;
        e.guardAge = B.round;
        pushEvent(B, events, ev('warning', {
          kind: 'guard', actorSide: 'enemy', actorIndex: e.index, warning: true,
          duration: 1.05, impactAt: 0.16,
          lines: ['IRON WARDEN RAISES ITS SHIELD!', 'ITS PLATES HUM WITH STATIC!'],
          col1: COL.gold, col2: COL.cyan
        }));
        return;
      }
      enemySingleHit(B, e, events, {
        verb: 'slams', mult: e.turns % 2 === 0 ? 1.22 : 1.10,
        kind: 'heavy', duration: 0.94, impactAt: 0.47
      });
      return;
    }

    if (e.id === 'tidekeeper') {
      if (e.charging) {
        if (e.chargeRound === B.round) return; /* let the warning stand for a round */
        tideCrush(B, e, events);
        return;
      }
      if (enemyPhase(e) === 3) {
        if (e.chargeCd > 0) {
          e.chargeCd--;
          enemySingleHit(B, e, events, {
            verb: 'strikes', mult: 1.12, kind: 'heavy', duration: 0.92, impactAt: 0.46
          });
          return;
        }
        e.charging = true;
        e.chargeRound = B.round;
        e.chargeCd = 0;
        pushEvent(B, events, ev('warning', {
          kind: 'charge', actorSide: 'enemy', actorIndex: e.index, warning: true,
          duration: 1.32, impactAt: 0.10,
          lines: ['THE TIDEKEEPER CALLS THE TIDE!', 'DEFEND, PROTECT, OR HEAL!'],
          col1: COL.gold, col2: COL.orange
        }));
        return;
      }
      if (e.guard <= 0 && (e.turns === 1 || e.turns % 4 === 0)) {
        e.guard = 1;
        e.guardAge = B.round;
        pushEvent(B, events, ev('buff', {
          kind: 'shield', actorSide: 'enemy', actorIndex: e.index,
          duration: 0.90, impactAt: 0.26,
          lines: ['TIDEKEEPER RAISES A SHIELD!', 'BRINE HARDENS AROUND ITS FORM.'],
          col1: COL.text, col2: COL.cyan
        }));
        return;
      }
      if (enemyPhase(e) === 2 && e.turns % 2 === 0) {
        enemyMagicHit(B, e, events, {
          target: pickRandom(B, living), power: e.mag + 2,
          verb: 'lashes', kind: 'water', duration: 0.94, impactAt: 0.45
        });
        return;
      }
      enemySingleHit(B, e, events, {
        verb: 'slams', mult: 1.0, kind: 'slash', duration: 0.88, impactAt: 0.45
      });
      return;
    }

    switch (e.ai) {
      case 'water':
        if (rng(B) < 0.60) {
          enemyMagicHit(B, e, events, {
            target: pickRandom(B, living), power: e.attack + 3,
            verb: 'splashes', kind: 'water', duration: 0.90, impactAt: 0.44
          });
        } else {
          enemySingleHit(B, e, events, { verb: 'attacks', mult: 1.0 });
        }
        break;
      case 'fast':
        if (e.id === 'scout' && rng(B) < 0.42) {
          var first = pickRandom(B, living);
          enemySingleHit(B, e, events, { target: first, verb: 'zaps', mult: 0.58, kind: 'shot', duration: 0.66, impactAt: 0.30 });
          if (B.status === 'active') {
            var nextLiving = livingHeroes(B);
            if (nextLiving.length) {
              var second = (first && first.alive) ? first : pickRandom(B, nextLiving);
              enemySingleHit(B, e, events, { target: second, verb: 'zaps again', mult: 0.58, kind: 'shot', duration: 0.66, impactAt: 0.30 });
            }
          }
        } else {
          enemySingleHit(B, e, events, {
            verb: e.id === 'rat' ? 'bites' : 'zaps', mult: e.id === 'rat' ? 1.06 : 1.0,
            kind: 'slash', duration: 0.74, impactAt: 0.38
          });
        }
        break;
      case 'evasive':
        enemySingleHit(B, e, events, { verb: 'bites', mult: 1.0, duration: 0.78, impactAt: 0.40 });
        break;
      case 'poison':
        enemySingleHit(B, e, events, {
          verb: 'lashes', mult: 0.9, applyStatus: 'poison', statusTurns: 3,
          duration: 0.88, impactAt: 0.44
        });
        break;
      case 'heavy':
        enemySingleHit(B, e, events, {
          verb: 'crushes', mult: 1.30, kind: 'heavy', duration: 0.98, impactAt: 0.50
        });
        break;
      case 'guard':
        if (e.turns % 2 === 1 && e.guard <= 0) {
          e.guard = 1;
          e.guardAge = B.round;
          pushEvent(B, events, ev('buff', {
            kind: 'enemyGuard', actorSide: 'enemy', actorIndex: e.index,
            duration: 0.78, impactAt: 0.22,
            lines: [enemyLabel(e) + ' raises its claws!', 'IT GUARDS AGAINST HARM.'],
            col1: COL.text, col2: COL.cyan
          }));
        } else {
          enemySingleHit(B, e, events, { verb: 'claws', mult: 1.05, duration: 0.84, impactAt: 0.43 });
        }
        break;
      case 'slow':
        var unslowed = [];
        for (var ui = 0; ui < living.length; ui++) if (living[ui].slow <= 0) unslowed.push(living[ui]);
        if (unslowed.length && (rng(B) < 0.68 || e.turns === 1)) {
          enemyMagicHit(B, e, events, {
            target: pickRandom(B, unslowed), power: e.mag + 1,
            verb: 'enchants', kind: 'water', applyStatus: 'slow', statusTurns: 3,
            duration: 0.94, impactAt: 0.46
          });
        } else {
          enemyMagicHit(B, e, events, {
            target: pickRandom(B, living), power: e.mag + 2,
            verb: 'splashes', kind: 'water', duration: 0.90, impactAt: 0.44
          });
        }
        break;
      case 'armored':
        if (e.turns % 3 === 1 && e.guard <= 0) {
          e.guard = 1;
          e.guardAge = B.round;
          pushEvent(B, events, ev('buff', {
            kind: 'enemyGuard', actorSide: 'enemy', actorIndex: e.index,
            duration: 0.80, impactAt: 0.22,
            lines: [enemyLabel(e) + ' locks its armor!', 'ITS GUARD IS RAISED.'],
            col1: COL.text, col2: COL.cyan
          }));
        } else {
          enemySingleHit(B, e, events, { verb: 'slams', mult: 1.10, kind: 'heavy', duration: 0.92, impactAt: 0.46 });
        }
        break;
      case 'magic':
        enemyMagicHit(B, e, events, {
          target: pickRandom(B, living), power: e.mag + 2,
          verb: e.id === 'crystal' ? 'hits' : 'bewitches',
          kind: e.id === 'crystal' ? 'ice' : 'magic',
          duration: 0.94, impactAt: 0.46
        });
        break;
      case 'repair':
        if (e.repairCd > 0) {
          e.repairCd--;
          enemySingleHit(B, e, events, { verb: 'zaps', mult: 1.0 });
          break;
        }
        var hurtAllies = [];
        for (var ri = 0; ri < B.enemies.length; ri++) {
          var re = B.enemies[ri];
          if (re && re.alive && re.hp < re.maxHp) hurtAllies.push(re);
        }
        hurtAllies.sort(function (a, b) {
          var ar = a.hp / a.maxHp, br = b.hp / b.maxHp;
          if (ar !== br) return ar - br;
          if (a.index === e.index) return 1;
          if (b.index === e.index) return -1;
          return a.index - b.index;
        });
        if (hurtAllies.length) {
          var mend = hurtAllies[0];
          var amt = Math.min(mend.maxHp - mend.hp, Math.max(12, Math.floor(mend.maxHp * 0.25)));
          mend.hp += amt;
          e.repairCd = 2;
          pushEvent(B, events, ev('heal', {
            kind: 'repair', actorSide: 'enemy', actorIndex: e.index,
            targetSide: 'enemy', targetIndex: mend.index, amt: amt,
            duration: 0.94, impactAt: 0.38,
            lines: [enemyLabel(e) + ' repairs ' + enemyLabel(mend) + '!', '+' + amt + ' HP restored.'],
            col1: COL.text, col2: COL.green
          }));
        } else {
          enemySingleHit(B, e, events, { verb: 'zaps', mult: 1.0 });
        }
        break;
      default:
        enemySingleHit(B, e, events, { verb: 'attacks', mult: 1.0 });
        break;
    }
  }

  /* -------------------- round flow -------------------- */
  function isEarlyCommand(cmd) {
    if (!cmd) return false;
    if (cmd.action === 'defend') return true;
    if (cmd.action === 'skill') {
      var s = cmd.skill;
      return s === 'protect' || s === 'protect2' || s === 'brace' || s === 'oath';
    }
    return false;
  }

  function executeHeroCommand(B, h, cmd, events) {
    if (!h || !h.alive || !cmd) return;
    if (!cmd.action) cmd = { action: 'defend' };
    if (cmd.action === 'defend') {
      h.defending = true;
      pushEvent(B, events, ev('buff', {
        kind: 'defend', actorSide: 'hero', actorIndex: h.index,
        targetSide: 'hero', targetIndex: h.index,
        duration: 0.66, impactAt: 0.20,
        lines: [heroLabel(h) + ' defends.', 'INCOMING DAMAGE IS HALVED.'],
        col1: COL.text, col2: COL.cyan
      }));
      return;
    }
    if (cmd.action === 'escape') { executeEscape(B, h, events); return; }
    if (cmd.action === 'item') { executeItem(B, h, cmd, events); return; }
    if (cmd.action === 'skill') { executeHeroSkill(B, h, cmd, events); return; }
    if (cmd.action === 'attack') {
      var tgt = enemyAt(B, intv(cmd.target, -1)) || firstLivingEnemy(B);
      if (!tgt) return;
      var isArcher = h.id === 'rowan';
      var aimInfo = isArcher ? useAimShot(h) : { crit: false, critMult: 1 };
      heroStrike(B, h, tgt, events, {
        name: isArcher ? heroLabel(h) + ' shoots' : heroLabel(h) + ' attacks',
        tags: isArcher ? ['physical', 'arrows'] : ['physical'],
        mult: 1.0, kind: isArcher ? 'shot' : (h.id === 'mira' ? 'blow' : 'slash'),
        crit: aimInfo.crit, critMult: aimInfo.critMult,
        duration: isArcher ? 0.74 : 0.82, impactAt: isArcher ? 0.36 : 0.42
      });
      return;
    }
    executeHeroCommand(B, h, { action: 'attack', target: cmd.target }, events);
  }

  function expireRoundEffects(B) {
    var i;
    for (i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (!h.alive) {
        h.poison = 0; h.slow = 0; h.aim = false; h.aimHard = false; h.aimCharges = 0;
      } else {
        if (h.poison > 0) h.poison--;
        if (h.slow > 0) h.slow--;
      }
      h.defending = false;
      h.brace = false;
      h.protectTarget = null;
      h.interceptLeft = 0;
      h.protectImproved = false;
    }
    for (i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (!e.alive) {
        e.poison = 0; e.slow = 0; e.charging = false; e.guard = 0;
      } else {
        if (e.poison > 0) e.poison--;
        if (e.slow > 0) e.slow--;
        if (e.guard > 0 && e.guardAge < B.round) e.guard--;
      }
    }
  }

  function statusTick(B, events) {
    var i;
    for (i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (!h.alive || h.poison <= 0) continue;
      var dmg = Math.max(2, Math.min(8, Math.floor(h.maxHp * 0.08)));
      var applied = applyHeroDamage(B, h, dmg);
      var kill = !h.alive;
      pushEvent(B, events, ev('attack', {
        kind: 'poison', actorSide: 'poison', actorIndex: -1,
        targetSide: 'hero', targetIndex: h.index, dmg: applied,
        kill: kill, miss: false, crit: false, weak: false,
        duration: 0.68, impactAt: 0.22,
        lines: [heroLabel(h) + ' suffers poison!', kill ? heroLabel(h) + ' falls!' : '-' + applied + ' damage!'],
        col1: COL.violet, col2: kill ? COL.red : COL.violet
      }));
      checkBattleEnd(B);
      if (B.status !== 'active') { expireRoundEffects(B); return; }
    }
    for (i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (!e.alive || e.poison <= 0) continue;
      var ed = Math.max(3, Math.min(9, Math.floor(e.maxHp * 0.06)));
      var ea = applyEnemyDamage(B, e, ed);
      var ek = !e.alive;
      pushEvent(B, events, ev('attack', {
        kind: 'poison', actorSide: 'poison', actorIndex: -1,
        targetSide: 'enemy', targetIndex: e.index, dmg: ea,
        kill: ek, miss: false, crit: false, weak: false,
        duration: 0.68, impactAt: 0.22,
        lines: [enemyLabel(e) + ' suffers poison!', ek ? enemyLabel(e) + ' falls!' : '-' + ea + ' damage!'],
        col1: COL.violet, col2: ek ? COL.gold : COL.violet
      }));
      if (e.alive) checkPhases(B, e, events);
      checkBattleEnd(B);
      if (B.status !== 'active') break;
    }
    expireRoundEffects(B);
  }

  function runRound(B, commands) {
    B.round++;
    B.warningThisRound = false;
    var events = [];
    var i;

    pushEvent(B, events, ev('round', {
      round: B.round, duration: 0.34, impactAt: 0,
      lines: ['ROUND ' + B.round, ''], col1: COL.gold, col2: COL.gold
    }));

    var cmds = sanitizeCommands(B, commands);
    var early = [], normal = [];

    for (i = 0; i < B.heroes.length; i++) {
      var h = B.heroes[i];
      if (!h.alive) continue;
      var cmd = cmds[i] || { action: 'defend' };
      if (isEarlyCommand(cmd)) {
        early.push({ kind: 'hero', index: i, hero: h, cmd: cmd });
      } else {
        normal.push({
          kind: 'hero', index: i, hero: h, cmd: cmd,
          agility: effAgi(h), sideOrder: 0
        });
      }
    }
    for (i = 0; i < B.enemies.length; i++) {
      var en0 = B.enemies[i];
      if (!en0.alive) continue;
      normal.push({
        kind: 'enemy', index: i, enemy: en0,
        agility: effAgi(en0), sideOrder: 1
      });
    }
    early.sort(function (a, b) { return a.index - b.index; });
    for (i = 0; i < early.length; i++) {
      if (B.status !== 'active') break;
      executeHeroCommand(B, early[i].hero, early[i].cmd, events);
    }
    normal.sort(function (a, b) {
      if (b.agility !== a.agility) return b.agility - a.agility;
      if (a.sideOrder !== b.sideOrder) return a.sideOrder - b.sideOrder;
      return a.index - b.index;
    });
    for (i = 0; i < normal.length; i++) {
      if (B.status !== 'active') break;
      var actor = normal[i];
      if (actor.kind === 'hero') {
        if (actor.hero.alive) executeHeroCommand(B, actor.hero, actor.cmd, events);
      } else {
        if (actor.enemy.alive) executeEnemy(B, actor.enemy, events);
      }
      checkBattleEnd(B);
    }
    checkBattleEnd(B);
    if (B.status === 'active') {
      statusTick(B, events);
      checkBattleEnd(B);
    } else {
      expireRoundEffects(B);
    }
    if (B.status !== 'active') finalizeResult(B);
    syncAll(B);
    return events;
  }

  /* ------------------------------------------------------------------ *
   *  Synchronous auto battle used by tests and regression checks
   * ------------------------------------------------------------------ */
  function simulate(g, ids) {
    var B = createBattle(g, ids);
    if (B.result) return { status: B.result.status, xp: B.result.xp, gold: B.result.gold, drop: B.result.drop };
    var guard = 0;
    while (B.status === 'active' && guard < MAX_ROUNDS) {
      guard++;
      var cmds = autoCommands(B);
      runRound(B, cmds);
    }
    if (B.status === 'active') {
      B.status = 'defeat';
      finalizeResult(B);
    }
    var r = B.result || finalizeResult(B);
    return { status: r.status, xp: r.xp, gold: r.gold, drop: r.drop };
  }

  /* ------------------------------------------------------------------ *
   *  Interactive UI state
   * ------------------------------------------------------------------ */
  var fight = null;

  function firstLivingHeroIndex(B) {
    for (var i = 0; i < B.heroes.length; i++) if (B.heroes[i].alive) return i;
    return 0;
  }
  function lastLivingHeroIndex(B) {
    var idx = firstLivingHeroIndex(B);
    for (var i = 0; i < B.heroes.length; i++) if (B.heroes[i].alive) idx = i;
    return idx;
  }
  function livingHeroIndices(B) {
    var out = [];
    for (var i = 0; i < B.heroes.length; i++) if (B.heroes[i].alive) out.push(i);
    return out;
  }
  function allLivingHaveCommands(d) {
    var B = d.battle;
    for (var i = 0; i < B.heroes.length; i++) {
      if (B.heroes[i].alive && !d.commands[i]) return false;
    }
    return true;
  }
  function lastFilledHero(d) {
    for (var i = d.battle.heroes.length - 1; i >= 0; i--) {
      if (d.battle.heroes[i].alive && d.commands[i]) return i;
    }
    return -1;
  }
  function chargingWarningTitle(B) {
    for (var i = 0; i < B.enemies.length; i++) {
      var e = B.enemies[i];
      if (!e.alive || !e.charging) continue;
      if (e.id === 'tidekeeper') return 'THE TIDEKEEPER IS CHARGING!';
      if (e.id === 'construct') return 'ANCIENT CONSTRUCT IS CHARGING!';
      return enemyLabel(e) + ' IS CHARGING!';
    }
    return null;
  }

  function orderCode(cmd) {
    if (!cmd) return 'NONE';
    if (cmd.action === 'attack') return 'ATK';
    if (cmd.action === 'defend') return 'DEF';
    if (cmd.action === 'escape') return 'ESC';
    if (cmd.action === 'item') {
      if (cmd.item === 'potion') return 'POT';
      if (cmd.item === 'greater') return 'GRT';
      if (cmd.item === 'ether') return 'ETH';
      if (cmd.item === 'antidote') return 'ANT';
      if (cmd.item === 'leaf') return 'LEAF';
      return 'ITEM';
    }
    if (cmd.action === 'skill') {
      var map = {
        protect: 'PROT', protect2: 'PROT', brace: 'BRCE', oath: 'OATH',
        power_strike: 'PWR', power_strike2: 'PWR2',
        heal: 'HEAL', heal2: 'HEAL2', meditate: 'MED', purify: 'PUR', revive: 'REV', blessing: 'BLSS',
        fire: 'FIRE', lightning: 'LTNG', lightning2: 'LTG2', ice: 'ICE', inferno: 'INFR', starfall: 'STAR',
        double_shot: 'DBL', aim: 'AIM', aim2: 'AIM2', poison_arrow: 'PSN', volley: 'VOLY', eagle_eye: 'EAGL'
      };
      return map[cmd.skill] || 'SKIL';
    }
    return 'ATK';
  }

  function commandSummary(B, i, cmd) {
    var h = B.heroes[i];
    var nm = h ? heroLabel(h) : 'HERO';
    if (!cmd) return nm + ': NONE';
    if (cmd.action === 'defend') return nm + ': DEFEND';
    if (cmd.action === 'escape') return nm + ': ESCAPE';
    if (cmd.action === 'attack') {
      var e = B.enemies[cmd.target];
      return nm + ': ATTACK ' + (e ? enemyLabel(e) : '');
    }
    if (cmd.action === 'item') {
      var it = catalogItems()[cmd.item];
      var th = B.heroes[cmd.target];
      return nm + ': ' + (it ? it.short : 'ITEM') + ' ' + (th ? heroLabel(th) : '');
    }
    if (cmd.action === 'skill') {
      var ab = abilityDef(h.id, cmd.skill);
      var an = ab ? ab.short : 'SKILL';
      if (ab && (ab.target === 'enemy') ) {
        var en = B.enemies[cmd.target];
        return nm + ': ' + an + ' ' + (en ? enemyLabel(en) : '');
      }
      if (ab && (ab.target === 'allyOther' || ab.target === 'allyLiving' || ab.target === 'allyAilment' || ab.target === 'allyFallen')) {
        var th2 = B.heroes[cmd.target];
        return nm + ': ' + an + ' ' + (th2 ? heroLabel(th2) : '');
      }
      return nm + ': ' + an;
    }
    return nm;
  }

  function menuRowsFor(d) {
    var B = d.battle;
    var h = B.heroes[d.active];
    var level = levelOf(B);
    var sigId = h ? signatureAbilityId(h, level) : 'protect';
    var sig = catalogModel().abilityById[sigId];
    return [
      'ATTACK',
      'DEFEND',
      sig ? sig.short : 'SKILL',
      'ABILITIES',
      'ITEM',
      'AUTO',
      'ESCAPE',
      'REPEAT'
    ];
  }

  function menuDesc(d, hero, idx) {
    if (idx === 0) return 'STRIKE ONE FOE.';
    if (idx === 1) return 'HALVE DAMAGE THIS ROUND.';
    if (idx === 2) {
      var sig = catalogModel().abilityById[signatureAbilityId(hero, levelOf(d.battle))];
      return sig ? sig.desc : 'USE AN ABILITY.';
    }
    if (idx === 3) return 'CHOOSE ANOTHER ABILITY.';
    if (idx === 4) return 'USE A PARTY ITEM.';
    if (idx === 5) return 'LET THE PARTY FIGHT ON.';
    if (idx === 6) return 'TRY TO LEAVE THE BATTLE.';
    if (idx === 7) return 'REPEAT LAST ROUND ORDERS.';
    return '';
  }

  function setPrompt(d, l1, l2, c1, c2) {
    d.msg1 = clip(l1 == null ? '' : l1, 30);
    d.msg2 = clip(l2 == null ? '' : l2, 30);
    d.col1 = c1 || COL.text;
    d.col2 = c2 || COL.text;
  }

  function setCommandMessage(d) {
    if (!d || d.phase !== 'command') return;
    var B = d.battle;
    var h = B.heroes[d.active];
    var warn = chargingWarningTitle(B);
    if (d.stage === 'menu') {
      if (d.hint) {
        setPrompt(d, d.hint[0], d.hint[1], COL.orange, COL.orange);
        return;
      }
      var rows = menuRowsFor(d);
      var desc = h ? menuDesc(d, h, d.menuIndex) : '';
      if (warn) setPrompt(d, warn, desc, COL.gold, COL.orange);
      else setPrompt(d, 'ROUND ' + d.round + ' - ' + (h ? heroLabel(h) : '') + "'S ORDER", desc, COL.text, COL.gold);
      return;
    }
    if (d.stage === 'ability') {
      if (d.hint) { setPrompt(d, d.hint[0], d.hint[1], COL.orange, COL.orange); return; }
      var list = h ? abilitiesFor(h, levelOf(B)) : [];
      var l1 = warn || ((h ? heroLabel(h) : '') + ': ABILITIES');
      if (d.abilityIndex < list.length) {
        var ab = list[d.abilityIndex];
        setPrompt(d, l1, ab.desc, warn ? COL.gold : COL.text, COL.gold);
      } else {
        setPrompt(d, l1, 'RETURN TO COMMAND LIST.', warn ? COL.gold : COL.text, COL.muted);
      }
      return;
    }
    if (d.stage === 'item') {
      if (d.hint) { setPrompt(d, d.hint[0], d.hint[1], COL.orange, COL.orange); return; }
      var l1i = warn || ((h ? heroLabel(h) : '') + ': ITEMS');
      var itemKeys = catalogItemKeys();
      if (d.itemIndex < itemKeys.length) {
        var key = itemKeys[d.itemIndex];
        var item = catalogItems()[key];
        var count = itemCount(B, key);
        setPrompt(d, l1i, (item ? item.desc : '') + ' X' + count, warn ? COL.gold : COL.text, count > 0 ? COL.gold : COL.muted);
      } else {
        setPrompt(d, l1i, 'RETURN TO COMMAND LIST.', warn ? COL.gold : COL.text, COL.muted);
      }
      return;
    }
    if (d.stage === 'target') {
      if (!h) return;
      var actName = '';
      if (d.pending) {
        if (d.pending.action === 'attack') actName = 'ATTACK';
        else if (d.pending.action === 'item') {
          var pitem = catalogItems()[d.pending.item];
          actName = pitem ? pitem.short : 'ITEM';
        }
        else if (d.pending.action === 'skill') {
          var ab2 = abilityDef(h.id, d.pending.skill);
          actName = ab2 ? ab2.short : 'SKILL';
        }
      }
      var target = null;
      if (d.targetSide === 'enemy') {
        var ei = d.targetCands[d.targetPos];
        target = B.enemies[ei];
      } else {
        var hi = d.targetCands[d.targetPos];
        target = B.heroes[hi];
      }
      var tname = target ? (d.targetSide === 'enemy' ? enemyLabel(target) : heroLabel(target)) : '?';
      setPrompt(d, heroLabel(h) + ': ' + actName + ' B:BACK', 'TARGET: ' + tname + ' A:OK', COL.text, COL.gold);
      return;
    }
    if (d.stage === 'review') {
      var sel = d.reviewSel >= 0 ? d.commands[d.reviewSel] : null;
      var summary = (sel && d.reviewSel >= 0) ? commandSummary(B, d.reviewSel, sel) : '';
      if (d.autoJustStarted) {
        setPrompt(d, warn || 'AUTO ORDERS READY', 'A: BEGIN  B: CANCEL', COL.goldHi, COL.cyan);
      } else if (warn) {
        setPrompt(d, warn, summary || 'A: COMMIT  B: EDIT', COL.gold, COL.cyan);
      } else {
        setPrompt(d, 'ROUND ' + d.round + ' A:OK B:EDIT', summary || 'A: COMMIT  B: EDIT', COL.goldHi, COL.cyan);
      }
      return;
    }
    if (d.stage === 'confirm') {
      if (warn) setPrompt(d, warn, 'ESCAPE THE BATTLE? NO/YES', COL.gold, COL.orange);
      else setPrompt(d, 'ESCAPE THE BATTLE?', 'DEFAULT IS NO. A: CHOOSE', COL.gold, COL.orange);
      return;
    }
  }

  var BOSS_DEATH_HOLD = 1.7;

  /* Normal-enemy defeat timing helpers. Defeat records live on the UI so a
     dead sprite is never redrawn after its animation has played out. */
  function normalDeaths(d) {
    if (!d) return [];
    if (!Array.isArray(d.enemyDeaths)) d.enemyDeaths = [];
    return d.enemyDeaths;
  }
  function normalDeathActive(d) {
    var list = normalDeaths(d);
    for (var i = 0; i < list.length; i++) {
      if (list[i] && !list[i].done) return true;
    }
    return false;
  }
  /* Hero fall/revive state lives on the UI for the whole battle so a fallen
     hero stays visibly down until an item or spell revives them. */
  function heroIsDown(v) {
    return !v || !v.alive || v.hp <= 0;
  }
  function ensureHeroFx(d) {
    if (!d) return [];
    if (!Array.isArray(d.heroFx)) d.heroFx = [];
    var hs = d.view && d.view.heroes ? d.view.heroes : [];
    for (var i = 0; i < hs.length; i++) {
      if (!d.heroFx[i]) {
        var dead = heroIsDown(hs[i]);
        d.heroFx[i] = {
          index: i, state: dead ? 'down' : 'idle', t: 0, dur: 0,
          startDraw: d.drawCount || 0
        };
      }
    }
    return d.heroFx;
  }
  function startHeroFall(d, index) {
    var arr = ensureHeroFx(d);
    arr[index] = {
      index: index, state: 'fall', t: 0, dur: HERO_FALL_DURATION,
      startDraw: d.inDraw ? Math.max(0, (d.drawCount || 1) - 1) : (d.drawCount || 0)
    };
  }
  function startHeroRevive(d, index) {
    var arr = ensureHeroFx(d);
    arr[index] = {
      index: index, state: 'revive', t: 0, dur: HERO_REVIVE_DURATION,
      startDraw: d.inDraw ? Math.max(0, (d.drawCount || 1) - 1) : (d.drawCount || 0)
    };
  }
  function syncHeroFxAfterEvent(d, prevDead) {
    if (!d) return;
    var arr = ensureHeroFx(d);
    var hs = d.view && d.view.heroes ? d.view.heroes : [];
    for (var i = 0; i < hs.length; i++) {
      var v = hs[i];
      if (!v) continue;
      var wasDead = !!prevDead[i];
      var nowDead = heroIsDown(v);
      if (!wasDead && nowDead) startHeroFall(d, i);
      else if (wasDead && !nowDead) startHeroRevive(d, i);
      else if (!arr[i]) {
        arr[i] = {
          index: i, state: nowDead ? 'down' : 'idle', t: 0, dur: 0,
          startDraw: d.drawCount || 0
        };
      }
    }
  }
  function heroFxHoldActive(d) {
    var arr = d && d.heroFx;
    if (!arr) return false;
    for (var i = 0; i < arr.length; i++) {
      var rec = arr[i];
      if (rec && (rec.state === 'fall' || rec.state === 'revive')) return true;
    }
    return false;
  }
  function heroFxHasDraw(d, rec) {
    return !!rec && (d.drawCount || 0) > (rec.startDraw || 0);
  }
  function progressHeroFx(d, dt) {
    var arr = ensureHeroFx(d);
    var justDone = false;
    for (var i = 0; i < arr.length; i++) {
      var rec = arr[i];
      if (!rec) continue;
      if (rec.state === 'fall') {
        rec.t = Math.min(HERO_FALL_DURATION, rec.t + dt);
        if (rec.t >= HERO_FALL_DURATION) {
          rec.state = 'down'; rec.t = 0; rec.dur = 0; justDone = true;
        }
      } else if (rec.state === 'revive') {
        rec.t = Math.min(HERO_REVIVE_DURATION, rec.t + dt);
        if (rec.t >= HERO_REVIVE_DURATION) {
          rec.state = 'idle'; rec.t = 0; rec.dur = 0; justDone = true;
        }
      }
    }
    return justDone;
  }
  function deathHoldActive(d) {
    return !!((d && d.bossDeath && !d.bossDeath.done) ||
      (d && normalDeathActive(d)) ||
      (d && heroFxHoldActive(d)));
  }
  function progressEnemyDeaths(d, dt) {
    var list = normalDeaths(d);
    var justDone = false;
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      if (!rec || rec.done) continue;
      rec.t = Math.min(rec.dur, rec.t + dt);
      if (rec.t >= rec.dur) { rec.done = true; justDone = true; }
    }
    return justDone;
  }
  function recordNormalDeath(d, index, ve, killKind) {
    if (!d || !ve) return;
    var list = normalDeaths(d);
    var prev = list[index];
    if (prev && prev.id === ve.id) return;
    var kill = resolveKillFx(ve.id, killKind, 0.55);
    list[index] = {
      index: index, id: ve.id,
      t: 0, dur: kill.duration,
      recoil: fatalRecoilFor(kill.duration),
      effect: kill.effect, killKind: kill.kind,
      done: false, finalDrawn: false,
      startDraw: d.inDraw ? Math.max(0, (d.drawCount || 1) - 1) : (d.drawCount || 0)
    };
  }

  function dialogueLineLimit(line) {
    var len = line && line.text ? String(line.text).length : 0;
    return Math.max(3.0, 2.4 + len * 0.045);
  }

  function canShowDialogue() {
    if (root.BattleTalk && typeof root.BattleTalk.draw === 'function') return true;
    if (typeof document !== 'undefined') return true;
    return false;
  }

  function startDialogue(d, lines, kind, onDone) {
    if (!d || d.dialogue) return false;
    if (!canShowDialogue()) return false;
    var norm = normalizeDialogueLines(lines, '');
    if (!norm.length) return false;
    d.dialogue = {
      lines: norm, index: 0, t: 0,
      kind: kind || 'talk',
      onDone: typeof onDone === 'function' ? onDone : null
    };
    return true;
  }

  function advanceDialogue(d) {
    if (!d || !d.dialogue) return false;
    var dl = d.dialogue;
    if (dl.index < dl.lines.length - 1) {
      dl.index++;
      dl.t = 0;
      return true;
    }
    var cb = dl.onDone;
    d.dialogue = null;
    if (typeof cb === 'function') cb();
    return true;
  }

  function maybeStartVictoryDialogue(d) {
    if (!d || d.victoryShown) return false;
    var B = d.battle;
    if (!B) return false;
    var res = B.result;
    var isVictory = (res && res.status === 'victory') || (!res && B.status === 'victory');
    if (!isVictory) return false;
    var lines = victoryLinesFor(d);
    d.victoryShown = true;
    if (!lines.length) return false;
    return startDialogue(d, lines, 'victory');
  }

  function triggerBeatDialogue(d, kind, id) {
    if (!d || !kind || !id) return false;
    if (!isBossId(id)) return false;
    var key = id + ':' + kind;
    if (d.beatsShown[key]) return false;
    d.beatsShown[key] = true;
    var lines = presentationLines(id, kind);
    if (!lines.length || d.dialogue) return false;
    return startDialogue(d, lines, 'beat');
  }

  function onEnemyLethalUI(d, index, killKind) {
    if (!d || !d.view || !d.view.enemies) return;
    var ve = d.view.enemies[index];
    if (!ve) return;
    if (!isBossId(ve.id)) {
      recordNormalDeath(d, index, ve, killKind);
      return;
    }
    if (d.bossDeath && d.bossDeath.index === index && d.bossDeath.id === ve.id) return;
    var kill = resolveKillFx(ve.id, killKind, BOSS_DEATH_HOLD);
    d.bossDeath = {
      index: index, id: ve.id,
      t: 0, dur: kill.duration,
      recoil: fatalRecoilFor(kill.duration),
      effect: kill.effect, killKind: kill.kind,
      done: false
    };
  }

  function applyResultStateUI(d, res) {
    d.phase = 'result';
    d.stage = null;
    d.result = res;
    d.resultT = 0;
    d.autoMode = false;
    d.autoStopNotice = false;
    d.dialogue = null;
    d.msg1 = res.status === 'victory' ? 'VICTORY!' : (res.status === 'defeat' ? 'DEFEAT...' : 'ESCAPED!');
    d.msg2 = 'PRESS A TO CONTINUE';
    d.col1 = res.status === 'defeat' ? COL.red : COL.gold;
    d.col2 = COL.text;
  }

  function bossFormFor(d, index, ve) {
    if (!ve) return 1;
    var id = ve.id;
    if (id === 'warden') {
      var ratio = ve.maxHp > 0 ? ve.hp / ve.maxHp : 0;
      if (ve.hp <= 0 || ratio <= 0.40) return 3;
      if (d.wardenGuarded || ve.guard > 0) return 2;
      return 1;
    }
    if (id === 'tidekeeper') {
      if (d.tideCharged || ve.charging || ve.phase >= 3) return 3;
      if (d.tideSummoned || ve.phase >= 2) return 2;
      return 1;
    }
    if (ve.phase >= 3) return 3;
    if (ve.phase >= 2) return 2;
    if (ve.maxHp > 0 && ve.hp / ve.maxHp <= 0.40) return 3;
    return 1;
  }

  function bossPoint(d, index) {
    if (!d || !d.view || !d.view.enemies) return null;
    var ve = d.view.enemies[index];
    if (!ve || !isBossId(ve.id)) return null;
    var pos = viewPos(d, 'enemy', index);
    var sz = enemyNativeSize(ve.id);
    return {
      x: pos.x,
      y: pos.y - Math.round(sz.height * 0.42),
      top: pos.y - sz.height,
      footY: pos.y,
      width: sz.width,
      height: sz.height,
      ve: ve
    };
  }

  function makeUI(B, finish) {
    var d = {
      battle: B, finish: typeof finish === 'function' ? finish : null,
      map: B.theme || B.map || 'village',
      phase: B.result ? 'result' : 'command',
      stage: B.result ? null : 'menu',
      active: firstLivingHeroIndex(B),
      menuIndex: 0, abilityIndex: 0, itemIndex: 0,
      commands: new Array(B.heroes.length).fill(null),
      pending: null, targetSide: 'enemy', targetCands: [], targetPos: 0,
      reviewSel: -1, confirmChoice: 0, hint: null,
      autoMode: false, autoJustStarted: false, justRepeated: false,
      reviewReturn: false, autoStopNotice: false,
      lastCommands: [], view: cloneView(B), round: B.round || 1,
      events: [], evIndex: 0, event: null,
      msg1: '', msg2: '', col1: COL.text, col2: COL.text,
      floaters: [], particles: [], lcg: 0x9e3779b9,
      result: B.result || null, resultT: 0,
      lastT: null, clock: 0, finished: false, autoNotice: 0,
      dialogue: null, beatsShown: {},
      wardenGuarded: false, tideSummoned: false, tideCharged: false,
      victoryShown: false, bossDeath: null, pendingResult: null,
      enemyDeaths: [], heroFx: [], drawCount: 0
    };
    if (d.phase === 'result') {
      d.result = B.result || finalizeResult(B);
      d.msg1 = d.result.status === 'victory' ? 'VICTORY!' : (d.result.status === 'defeat' ? 'DEFEAT...' : 'ESCAPED!');
      d.msg2 = 'PRESS A TO CONTINUE';
      d.col1 = d.result.status === 'defeat' ? COL.red : COL.gold;
      d.col2 = COL.text;
    } else {
      setCommandMessage(d);
      var intro = introLinesForBattle(d);
      if (intro.length) startDialogue(d, intro, 'intro');
    }
    ensureHeroFx(d);
    return d;
  }

  function finishFight(d) {
    if (!d || d.finished) return;
    d.finished = true;
    d.phase = 'done';
    d.dialogue = null;
    d.bossDeath = null;
    d.pendingResult = null;
    var r = d.result || { status: 'defeat', xp: 0, gold: 0, drop: null };
    var cb = d.finish;
    if (d.battle && d.battle.result) r = d.battle.result;
    var out = { status: r.status, xp: r.xp || 0, gold: r.gold || 0, drop: r.drop || null };
    if (typeof cb === 'function') cb(out);
  }

  function enterCommand(d) {
    var B = d.battle;
    d.phase = 'command'; d.stage = 'menu';
    d.active = firstLivingHeroIndex(B);
    d.menuIndex = 0; d.abilityIndex = 0; d.itemIndex = 0;
    d.commands = new Array(B.heroes.length).fill(null);
    d.pending = null; d.hint = null; d.targetCands = [];
    d.reviewSel = -1; d.confirmChoice = 0;
    d.autoJustStarted = false; d.justRepeated = false; d.reviewReturn = false;
    d.round = B.round + 1;
    setCommandMessage(d);
  }

  /* -------------------- command-stage input helpers -------------------- */
  function enterTarget(d, pending, side, cands) {
    if (!cands || !cands.length) return;
    d.stage = 'target';
    d.pending = pending;
    d.targetSide = side;
    d.targetCands = cands.slice();
    d.targetPos = 0;
    d.hint = null;
    setCommandMessage(d);
  }

  function moveMenu(d, delta) {
    var n = 8;
    d.menuIndex = (d.menuIndex + delta + n) % n;
    d.hint = null;
    setCommandMessage(d);
  }

  function moveReview(d, delta) {
    var ids = livingHeroIndices(d.battle).filter(function (i) { return !!d.commands[i]; });
    if (!ids.length) { d.reviewSel = -1; setCommandMessage(d); return; }
    var pos = ids.indexOf(d.reviewSel);
    if (pos < 0) pos = ids.length - 1;
    pos = (pos + delta + ids.length) % ids.length;
    d.reviewSel = ids[pos];
    d.hint = null;
    setCommandMessage(d);
  }

  function activateAbility(d, abilityId) {
    var B = d.battle;
    var h = B.heroes[d.active];
    var ab = catalogModel().abilityById[abilityId];
    if (!h || !ab) return;
    var check = canUseAbility(B, h, ab);
    if (!check.ok) {
      d.hint = check.why;
      setCommandMessage(d);
      return;
    }
    if (ab.target === 'self' || ab.target === 'allEnemies') {
      d.commands[d.active] = { action: 'skill', skill: ab.id, target: ab.target === 'self' ? h.index : null };
      afterCommand(d);
      return;
    }
    enterTarget(d, { action: 'skill', skill: ab.id }, check.info.side, check.info.cands);
  }

  function activateItem(d, key) {
    var B = d.battle;
    var h = B.heroes[d.active];
    if (!h) return;
    var chk = itemCheck(B, key);
    if (!chk.ok) {
      d.hint = chk.why;
      setCommandMessage(d);
      return;
    }
    enterTarget(d, { action: 'item', item: key }, 'hero', chk.cands);
  }

  function activateMenu(d) {
    var B = d.battle;
    var h = B.heroes[d.active];
    if (!h) return;
    var row = d.menuIndex;
    d.hint = null;
    if (row === 0) {
      var foes = livingEnemies(B);
      if (!foes.length) { d.hint = ['NO FOE REMAINS.', '']; setCommandMessage(d); return; }
      enterTarget(d, { action: 'attack' }, 'enemy', foes.map(function (e) { return e.index; }));
      return;
    }
    if (row === 1) {
      d.commands[d.active] = { action: 'defend' };
      afterCommand(d);
      return;
    }
    if (row === 2) {
      var sigId = signatureAbilityId(h, levelOf(B));
      activateAbility(d, sigId);
      return;
    }
    if (row === 3) {
      d.stage = 'ability';
      d.abilityIndex = 0;
      setCommandMessage(d);
      return;
    }
    if (row === 4) {
      d.stage = 'item';
      d.itemIndex = 0;
      setCommandMessage(d);
      return;
    }
    if (row === 5) {
      d.autoMode = true;
      d.autoJustStarted = true;
      d.commands = autoCommands(B);
      if (allLivingHaveCommands(d)) {
        d.stage = 'review';
        d.reviewSel = lastFilledHero(d);
      } else {
        d.autoMode = false;
        d.autoJustStarted = false;
        d.hint = ['AUTO COULD NOT PREPARE ORDERS.', ''];
      }
      setCommandMessage(d);
      return;
    }
    if (row === 6) {
      d.stage = 'confirm';
      d.confirmChoice = 0;
      setCommandMessage(d);
      return;
    }
    if (row === 7) {
      if (!d.lastCommands || !d.lastCommands.length) {
        d.hint = ['NO LAST ORDERS.', 'ISSUE ORDERS FIRST.'];
        setCommandMessage(d);
        return;
      }
      d.commands = sanitizeCommands(B, cloneCommands(d.lastCommands));
      d.autoMode = false;
      d.autoJustStarted = false;
      d.justRepeated = true;
      if (allLivingHaveCommands(d)) {
        d.stage = 'review';
        d.reviewSel = lastFilledHero(d);
      } else {
        d.stage = 'menu';
      }
      setCommandMessage(d);
      return;
    }
  }

  function afterCommand(d) {
    var B = d.battle;
    var next = -1;
    for (var i = d.active + 1; i < B.heroes.length; i++) {
      if (B.heroes[i].alive && !d.commands[i]) { next = i; break; }
    }
    d.pending = null;
    d.hint = null;
    d.targetCands = [];
    if (next >= 0) {
      d.active = next;
      d.stage = 'menu';
      d.menuIndex = 0;
      d.reviewReturn = false;
    } else {
      d.stage = 'review';
      d.reviewSel = lastFilledHero(d);
      d.autoJustStarted = false;
      d.reviewReturn = false;
    }
    setCommandMessage(d);
  }

  function backFromTarget(d) {
    var act = d.pending ? d.pending.action : 'attack';
    d.stage = 'menu';
    d.pending = null;
    d.targetCands = [];
    d.hint = null;
    d.menuIndex = act === 'attack' ? 0 : (act === 'item' ? 4 : 3);
    setCommandMessage(d);
  }

  function confirmTarget(d) {
    if (!d.targetCands.length) return;
    var idx = d.targetCands[d.targetPos];
    var cmd = { action: d.pending.action, target: idx };
    if (d.pending.action === 'skill') cmd.skill = d.pending.skill;
    if (d.pending.action === 'item') cmd.item = d.pending.item;
    d.commands[d.active] = cmd;
    afterCommand(d);
  }

  function backMenu(d) {
    if (d.phase !== 'command') return;
    if (d.stage === 'target') { backFromTarget(d); return; }
    if (d.stage === 'confirm') {
      d.stage = 'menu'; d.confirmChoice = 0; d.hint = null; setCommandMessage(d); return;
    }
    if (d.stage === 'ability') {
      d.stage = 'menu'; d.menuIndex = 3; d.hint = null; setCommandMessage(d); return;
    }
    if (d.stage === 'item') {
      d.stage = 'menu'; d.menuIndex = 4; d.hint = null; setCommandMessage(d); return;
    }
    if (d.stage === 'review') {
      var sel = d.reviewSel;
      if (sel < 0 || !d.commands[sel]) sel = lastFilledHero(d);
      if (sel >= 0) {
        d.active = sel;
        d.reviewReturn = true;
        d.autoMode = false;
        d.autoJustStarted = false;
        d.justRepeated = false;
        var cmd = d.commands[sel];
        var mi = 0;
        if (cmd) {
          if (cmd.action === 'attack') mi = 0;
          else if (cmd.action === 'defend') mi = 1;
          else if (cmd.action === 'item') mi = 4;
          else if (cmd.action === 'escape') mi = 6;
          else if (cmd.action === 'skill') {
            var sigId = signatureAbilityId(d.battle.heroes[sel], levelOf(d.battle));
            mi = cmd.skill === sigId ? 2 : 3;
          }
        }
        d.stage = 'menu';
        d.menuIndex = mi;
        d.hint = null;
        setCommandMessage(d);
      }
      return;
    }
    if (d.stage === 'menu') {
      if (d.reviewReturn && allLivingHaveCommands(d)) {
        d.reviewReturn = false;
        d.stage = 'review';
        d.hint = null;
        d.reviewSel = d.active;
        setCommandMessage(d);
        return;
      }
      var prev = -1;
      for (var j = d.active - 1; j >= 0; j--) {
        if (d.battle.heroes[j].alive) { prev = j; break; }
      }
      if (prev >= 0) {
        d.active = prev;
        d.menuIndex = 0;
        d.hint = null;
        setCommandMessage(d);
      }
    }
  }

  function moveTarget(d, delta) {
    if (d.stage !== 'target' || !d.targetCands.length) return;
    var n = d.targetCands.length;
    d.targetPos = (d.targetPos + delta + n) % n;
    setCommandMessage(d);
  }

  /* -------------------- committing / resolving -------------------- */
  function startNextUIEvent(d) {
    if (d.evIndex >= d.events.length) {
      d.event = null;
      endRoundUI(d);
      return false;
    }
    var e = d.events[d.evIndex++];
    d.event = e;
    e.elapsed = 0;
    e.applied = false;
    setPrompt(d, e.lines[0], e.lines[1], e.col1, e.col2);
    if (e.impactAt <= 0) {
      e.applied = true;
      applyEventImpactUI(d, e);
    }
    return true;
  }

  function commitRoundUI(d) {
    if (!d || d.phase !== 'command' || d.stage !== 'review') return;
    var B = d.battle;
    var clean = sanitizeCommands(B, d.commands);
    d.lastCommands = cloneCommands(clean);
    d.commands = clean;
    d.phase = 'resolve';
    d.stage = null;
    d.pending = null;
    d.hint = null;
    d.targetCands = [];
    d.autoJustStarted = false;
    d.view = cloneView(B);
    d.events = runRound(B, clean);
    d.evIndex = 0;
    d.event = null;
    d.msg1 = ''; d.msg2 = '';
    startNextUIEvent(d);
  }

  function skipCurrentEvent(d) {
    if (!d || d.phase !== 'resolve') return;
    if (d.dialogue || deathHoldActive(d)) return;
    if (!d.event) {
      if (!startNextUIEvent(d)) return;
      return;
    }
    var e = d.event;
    if (!e.applied) {
      e.applied = true;
      applyEventImpactUI(d, e);
      if (d.dialogue || deathHoldActive(d)) {
        /* The skipped event revealed a beat or a lethal collapse.
           Finish the event bookkeeping but keep it as the held event so the
           overlay/death animation gets its full time before advancing. */
        e.elapsed = e.duration;
        return;
      }
    }
    e.elapsed = e.duration;
    d.event = null;
    if (d.phase === 'resolve') {
      if (d.dialogue || deathHoldActive(d)) return;
      startNextUIEvent(d);
    }
  }

  function endRoundUI(d) {
    var B = d.battle;
    d.event = null;
    d.events = [];
    d.evIndex = 0;
    d.commands = new Array(B.heroes.length).fill(null);
    d.pending = null;
    d.targetCands = [];
    d.hint = null;
    d.reviewSel = -1;
    if (B.status !== 'active' || B.result) {
      var res = B.result || finalizeResult(B);
      if (res.status === 'victory' && !d.victoryShown) {
        var vlines = victoryLinesFor(d);
        if (vlines.length) {
          d.victoryShown = true;
          d.pendingResult = res;
          startDialogue(d, vlines, 'victory', function () {
            if (!d || d.finished || d.phase === 'result') return;
            d.pendingResult = null;
            d.view = cloneView(B);
            applyResultStateUI(d, res);
          });
          return;
        }
        d.victoryShown = true;
      }
      d.view = cloneView(B);
      applyResultStateUI(d, res);
      return;
    }
    d.view = cloneView(B);
    if (d.autoMode) {
      if (B.warningThisRound || chargingEnemy(B)) {
        d.autoMode = false;
        enterCommand(d);
        d.hint = ['AUTO STOPPED - WARNING!', 'CHOOSE ORDERS CAREFULLY.'];
        setCommandMessage(d);
        return;
      }
      var cmds = autoCommands(B);
      d.commands = cloneCommands(cmds);
      d.lastCommands = cloneCommands(cmds);
      d.view = cloneView(B);
      d.phase = 'resolve';
      d.stage = null;
      d.events = runRound(B, cmds);
      d.evIndex = 0;
      d.event = null;
      d.msg1 = ''; d.msg2 = '';
      startNextUIEvent(d);
      return;
    }
    enterCommand(d);
  }

  /* -------------------- input -------------------- */
  function normalizeKey(key) {
    if (key && typeof key === 'object') {
      if (key.code) key = key.code;
      else if (key.key) key = key.key;
    }
    var s = String(key == null ? '' : key);
    if (!s) return null;
    if (s === 'up' || s === 'Up' || s === 'ArrowUp' || s === 'KeyW' || s === 'w' || s === 'W') return 'up';
    if (s === 'down' || s === 'Down' || s === 'ArrowDown' || s === 'KeyS' || s === 's' || s === 'S') return 'down';
    if (s === 'left' || s === 'Left' || s === 'ArrowLeft' || s === 'KeyA') return 'left';
    if (s === 'right' || s === 'Right' || s === 'ArrowRight' || s === 'KeyD' || s === 'd' || s === 'D') return 'right';
    if (s === 'a' || s === 'A' || s === 'confirm' || s === 'KeyE' || s === 'e' || s === 'E' || s === 'Space' || s === 'Spacebar' || s === ' ') return 'a';
    if (s === 'b' || s === 'B' || s === 'cancel' || s === 'Escape' || s === 'Esc' || s === 'Backspace' || s === 'KeyB' || s === 'KeyX') return 'b';
    if (s === 'start' || s === 'Start' || s === 'Enter' || s === 'NumpadEnter') return 'start';
    return null;
  }

  function inputFight(key) {
    var d = fight;
    if (!d || d.finished) return;
    var k = normalizeKey(key);
    if (!k) return;
    if (d.dialogue) {
      if (k === 'a') advanceDialogue(d);
      return;
    }
    if (d.bossDeath && !d.bossDeath.done) return;
    if (normalDeathActive(d)) {
      /* Rapid confirms must not skip a defeat animation. When driven purely
         through input without any draw ticks (legacy harness), let each
         confirm advance the animation by a small fixed step so it still
         completes instead of deadlocking. */
      var drawnSinceDeath = false;
      var deathList = normalDeaths(d);
      for (var di = 0; di < deathList.length; di++) {
        var drec = deathList[di];
        if (drec && !drec.done && (d.drawCount || 0) > (drec.startDraw || 0)) drawnSinceDeath = true;
      }
      if (!drawnSinceDeath && k === 'a') progressEnemyDeaths(d, 0.12);
      return;
    }
    if (heroFxHoldActive(d)) {
      var heroFxList = ensureHeroFx(d);
      var heroDrawn = false;
      for (var hfi = 0; hfi < heroFxList.length; hfi++) {
        var hrec = heroFxList[hfi];
        if (hrec && (hrec.state === 'fall' || hrec.state === 'revive') && heroFxHasDraw(d, hrec)) {
          heroDrawn = true;
        }
      }
      if (!heroDrawn && k === 'a') progressHeroFx(d, 0.12);
      return;
    }
    if (d.phase === 'result') {
      if (k === 'a' || k === 'start') finishFight(d);
      return;
    }
    if (d.phase === 'resolve') {
      if (k === 'a') skipCurrentEvent(d);
      else if (k === 'b') {
        if (d.autoMode) { d.autoMode = false; d.autoNotice = 0.9; }
      }
      return;
    }
    if (d.phase !== 'command') return;

    if (d.stage === 'confirm') {
      if (k === 'left' || k === 'up') { d.confirmChoice = 0; return; }
      if (k === 'right' || k === 'down') { d.confirmChoice = 1; return; }
      if (k === 'b') { backMenu(d); return; }
      if (k === 'a') {
        if (d.confirmChoice === 1) {
          d.commands[d.active] = { action: 'escape' };
          afterCommand(d);
        } else {
          d.stage = 'menu';
          d.confirmChoice = 0;
          d.menuIndex = 6;
          d.hint = null;
          setCommandMessage(d);
        }
      }
      return;
    }
    if (d.stage === 'target') {
      if (k === 'left' || k === 'up') moveTarget(d, -1);
      else if (k === 'right' || k === 'down') moveTarget(d, 1);
      else if (k === 'b') backMenu(d);
      else if (k === 'a') confirmTarget(d);
      return;
    }
    if (d.stage === 'ability') {
      var h = d.battle.heroes[d.active];
      var list = h ? abilitiesFor(h, levelOf(d.battle)) : [];
      var total = list.length + 1;
      if (k === 'up') {
        d.abilityIndex = (d.abilityIndex - 1 + total) % total;
        d.hint = null; setCommandMessage(d);
      } else if (k === 'down') {
        d.abilityIndex = (d.abilityIndex + 1) % total;
        d.hint = null; setCommandMessage(d);
      } else if (k === 'b') {
        d.stage = 'menu'; d.menuIndex = 3; d.hint = null; setCommandMessage(d);
      } else if (k === 'a') {
        if (d.abilityIndex >= list.length) {
          d.stage = 'menu'; d.menuIndex = 3; d.hint = null; setCommandMessage(d);
        } else {
          activateAbility(d, list[d.abilityIndex].id);
        }
      }
      return;
    }
    if (d.stage === 'item') {
      var totalI = catalogItemKeys().length + 1;
      if (k === 'up') {
        d.itemIndex = (d.itemIndex - 1 + totalI) % totalI;
        d.hint = null; setCommandMessage(d);
      } else if (k === 'down') {
        d.itemIndex = (d.itemIndex + 1) % totalI;
        d.hint = null; setCommandMessage(d);
      } else if (k === 'b') {
        d.stage = 'menu'; d.menuIndex = 4; d.hint = null; setCommandMessage(d);
      } else if (k === 'a') {
        var itemKeys = catalogItemKeys();
        if (d.itemIndex >= itemKeys.length) {
          d.stage = 'menu'; d.menuIndex = 4; d.hint = null; setCommandMessage(d);
        } else {
          activateItem(d, itemKeys[d.itemIndex]);
        }
      }
      return;
    }
    if (d.stage === 'review') {
      if (k === 'up' || k === 'left') moveReview(d, -1);
      else if (k === 'down' || k === 'right') moveReview(d, 1);
      else if (k === 'a') commitRoundUI(d);
      else if (k === 'b') backMenu(d);
      return;
    }
    if (d.stage === 'menu') {
      if (k === 'up') moveMenu(d, -1);
      else if (k === 'down') moveMenu(d, 1);
      else if (k === 'a') activateMenu(d);
      else if (k === 'b') backMenu(d);
    }
  }

  /* ------------------------------------------------------------------ *
   *  View-side event application, cosmetic effects and floats
   * ------------------------------------------------------------------ */
  function uiRand(d) {
    d.lcg = (Math.imul(d.lcg, 1664525) + 1013904223) >>> 0;
    return d.lcg / 4294967296;
  }
  function easeOut(p) { p = clamp(p, 0, 1); return 1 - (1 - p) * (1 - p); }
  function easeInOut(p) {
    p = clamp(p, 0, 1);
    return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  }
  function addFloater(d, text, x, y, color, dur, big) {
    d.floaters.push({
      text: String(text), x: Math.round(x), y: Math.round(y),
      color: color || COL.text, age: 0, dur: dur || 0.95, big: !!big
    });
  }
  function addBurst(d, x, y, colors, count, power) {
    for (var i = 0; i < count; i++) {
      var a = uiRand(d) * Math.PI * 2;
      var sp = (0.45 + uiRand(d) * 0.95) * (power || 2.5);
      d.particles.push({
        x: x + (uiRand(d) - 0.5) * 6,
        y: y + (uiRand(d) - 0.5) * 5,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 7,
        age: 0, dur: 0.34 + uiRand(d) * 0.38,
        color: colors[Math.floor(uiRand(d) * colors.length)],
        size: uiRand(d) < 0.35 ? 2 : 1
      });
    }
  }

  function heroPositions(n) {
    if (n >= 4) return [{ x: 150, y: 132 }, { x: 176, y: 132 }, { x: 202, y: 132 }, { x: 228, y: 132 }];
    if (n === 1) return [{ x: 188, y: 132 }];
    if (n === 2) return [{ x: 164, y: 132 }, { x: 214, y: 132 }];
    if (n === 3) return [{ x: 152, y: 132 }, { x: 186, y: 132 }, { x: 220, y: 132 }];
    return [];
  }
  function enemyPositions(n) {
    if (n <= 0) return [];
    if (n === 1) return [{ x: 62, y: 132 }];
    if (n === 2) return [{ x: 44, y: 132 }, { x: 84, y: 132 }];
    if (n === 3) return [{ x: 34, y: 132 }, { x: 68, y: 132 }, { x: 103, y: 132 }];
    if (n === 4) {
      return [
        { x: 26, y: 131 }, { x: 56, y: 133 }, { x: 86, y: 131 }, { x: 116, y: 133 }
      ];
    }
    var out = [];
    var span = 106;
    for (var i = 0; i < n; i++) {
      out.push({ x: Math.round(22 + span * i / (n - 1)), y: 132 + (i % 2 ? 2 : -1) });
    }
    return out;
  }
  function enemyLayoutFor(d) {
    var list = d && d.view && d.view.enemies ? d.view.enemies : [];
    var n = list.length;
    var bossIdx = -1;
    for (var i = 0; i < n; i++) {
      if (list[i] && isBossId(list[i].id)) { bossIdx = i; break; }
    }
    if (bossIdx < 0) return enemyPositions(n);
    var out = new Array(n);
    var bossX = 72;
    var bossSize = enemyNativeSize(list[bossIdx].id);
    out[bossIdx] = { x: bossX, y: 132 };
    var others = [];
    for (var j = 0; j < n; j++) if (j !== bossIdx) others.push(j);
    for (var k = 0; k < others.length; k++) {
      var pair = k % 2;
      var slot = Math.floor(k / 2);
      var oid = list[others[k]] && list[others[k]].id;
      var fw = enemyNativeSize(oid).width;
      /* Keep flanking extras clear of the native boss silhouette. */
      var off = Math.round((bossSize.width + fw) / 2);
      if (slot > 0) off += slot * (fw + 4);
      var px = pair === 0 ? bossX - off : bossX + off;
      var py = 132;
      if (slot > 0) {
        py = slot % 2 ? 108 : 132;
        px = pair === 0 ? 20 : 124;
      }
      px = Math.max(0, Math.min(254, Math.round(px)));
      out[others[k]] = { x: px, y: py };
    }
    return out;
  }
  function viewPos(d, side, index) {
    if (side === 'enemy') {
      var ep = enemyLayoutFor(d);
      return ep[index] || { x: 40, y: 132 };
    }
    var hp = heroPositions(d.view.heroes.length);
    return hp[index] || { x: 180, y: 132 };
  }
  function enemyTopFor(ve) {
    if (!ve) return 34;
    return enemyNativeSize(ve.id).height;
  }
  function enemyWidthFor(ve) {
    if (!ve) return 44;
    return enemyNativeSize(ve.id).width;
  }
  function viewEnemyHp(ve) { return ve ? Math.max(0, Math.floor(ve.hp)) : 0; }

  function applyViewDamage(d, side, index, dmg, killFlag) {
    var arr = side === 'enemy' ? d.view.enemies : d.view.heroes;
    var v = arr[index];
    if (!v) return null;
    var amt = Math.min(v.hp, Math.max(0, Math.floor(dmg)));
    v.hp = Math.max(0, v.hp - amt);
    if (v.hp <= 0) {
      v.hp = 0;
      v.alive = false;
      if (side === 'hero') {
        v.defending = false; v.brace = false; v.protectTarget = null;
        v.interceptLeft = 0; v.aim = false; v.aimCharges = 0;
        v.poison = 0; v.slow = 0;
      } else {
        v.dissolve = enemyDeathDuration(v.id, 0.55);
        v.charging = false;
      }
    }
    return v;
  }

  function applyEventImpactUI(d, ev) {
    if (!d || !ev) return;
    var prevDead = [];
    var hs = d.view && d.view.heroes ? d.view.heroes : [];
    for (var hi = 0; hi < hs.length; hi++) prevDead[hi] = heroIsDown(hs[hi]);
    applyEventImpactUIInner(d, ev);
    syncHeroFxAfterEvent(d, prevDead);
  }

  function applyEventImpactUIInner(d, ev) {
    if (!ev) return;
    var i, v, pos, hpos;
    if (ev.type === 'round') {
      d.view.round = ev.round;
      return;
    }
    if (ev.type === 'attack') {
      var side = ev.targetSide;
      var idx = ev.targetIndex;
      var tv = side === 'enemy' ? d.view.enemies[idx] : d.view.heroes[idx];
      pos = viewPos(d, side, idx);
      if (ev.mpCost && ev.actorSide === 'hero') {
        var ah = d.view.heroes[ev.actorIndex];
        if (ah) ah.mp = Math.max(0, ah.mp - ev.mpCost);
      }
      if (ev.miss) {
        addFloater(d, 'MISS', pos.x, pos.y - 28, COL.muted, 0.85);
        addBurst(d, pos.x, pos.y - 14, ['#8ea6c8', '#f4f0e2'], 4, 1.8);
        return;
      }
      var atkAlive = !!(tv && tv.alive);
      var atkBp = side === 'enemy' ? bossPoint(d, idx) : null;
      applyViewDamage(d, side, idx, ev.dmg);
      if (side === 'enemy' && atkAlive && tv && !tv.alive) onEnemyLethalUI(d, idx, ev.kind || 'default');
      if (ev.applyStatus && tv && tv.alive) tv[ev.applyStatus] = ev.statusTurns || 3;
      var fx = atkBp ? atkBp.x : pos.x + (side === 'enemy' ? 3 : -3);
      var fY = atkBp ? atkBp.top : pos.y - 28;
      var col = (ev.weak || ev.crit) ? COL.gold : (side === 'enemy' ? COL.red : COL.orange);
      addFloater(d, '-' + ev.dmg + (ev.crit ? '!' : ''), fx, fY, col, 0.95, !!(ev.weak || ev.crit));
      var bcols = ev.kind === 'fire' ? ['#ff8a2a', '#ffb13b', '#ffd35a', '#fff8d0']
        : ev.kind === 'ice' ? ['#9ff4ff', '#d6fbff', '#7fd6f2', '#ffffff']
        : ev.kind === 'lightning' ? ['#fff2b0', '#9ff4ff', '#ffffff', '#ffd35a']
        : ev.kind === 'poison' ? ['#c79cff', '#8be86a', '#6a3fa8', '#ffffff']
        : ev.kind === 'magic' || ev.kind === 'star' ? ['#c79cff', '#9ff4ff', '#ffffff', '#ffd35a']
        : ['#ffffff', '#ffd0a0', '#ff8a6a', '#ffe884'];
      addBurst(d, atkBp ? atkBp.x : pos.x + (side === 'enemy' ? 4 : -4), atkBp ? atkBp.y : pos.y - 15, bcols, (ev.weak || ev.crit) ? 14 : 8, (ev.weak || ev.crit) ? 3.8 : 2.8);
      if (ev.applyStatus) addFloater(d, ev.applyStatus === 'slow' ? 'SLOW' : 'POISON', atkBp ? atkBp.x : pos.x, atkBp ? atkBp.top - 10 : pos.y - 38, ev.applyStatus === 'slow' ? COL.cyan : COL.violet, 0.9);
      if (ev.intercept && ev.guardIndex >= 0) {
        hpos = viewPos(d, 'hero', ev.guardIndex);
        addFloater(d, 'BLOCK', hpos.x, hpos.y - 36, COL.cyan, 0.8);
      }
      return;
    }
    if (ev.type === 'aoe') {
      if (ev.mpCost && ev.actorSide === 'hero') {
        var ah2 = d.view.heroes[ev.actorIndex];
        if (ah2) ah2.mp = Math.max(0, ah2.mp - ev.mpCost);
      }
      if (ev.clearCharging && ev.actorSide === 'enemy') {
        var ce = d.view.enemies[ev.actorIndex];
        if (ce) ce.charging = false;
      }
      for (i = 0; i < ev.hits.length; i++) {
        var ht = ev.hits[i];
        var hs = ht.targetSide || ev.targetSide;
        var hIdx = ht.targetIndex;
        tv = hs === 'enemy' ? d.view.enemies[hIdx] : d.view.heroes[hIdx];
        pos = viewPos(d, hs, hIdx);
        var aoeAlive = !!(tv && tv.alive);
        var aoeBp = hs === 'enemy' ? bossPoint(d, hIdx) : null;
        applyViewDamage(d, hs, hIdx, ht.dmg);
        if (hs === 'enemy' && aoeAlive && tv && !tv.alive) onEnemyLethalUI(d, hIdx, ht.kind || ev.kind || 'default');
        if (ht.applyStatus && tv && tv.alive) tv[ht.applyStatus] = 3;
        addFloater(d, '-' + ht.dmg + (ht.crit ? '!' : ''), aoeBp ? aoeBp.x : pos.x + (hs === 'enemy' ? 3 : -3), aoeBp ? aoeBp.top : pos.y - 28,
          (ht.weak || ht.crit) ? COL.gold : (hs === 'enemy' ? COL.red : COL.orange), 0.95, !!(ht.weak || ht.crit));
        var acols = ev.kind === 'fire' ? ['#ff8a2a', '#ffb13b', '#ffd35a', '#fff8d0']
          : ev.kind === 'arrows' ? ['#fff2b0', '#ffd35a', '#d99c5c', '#ffffff']
          : ev.kind === 'tidal' ? ['#7fd6f2', '#9ff4ff', '#4d8fe8', '#ffffff']
          : ev.kind === 'star' ? ['#fff8d0', '#c79cff', '#9ff4ff', '#ffffff']
          : ['#ffffff', '#9ff4ff', '#ffe884', '#ff8a2a'];
        addBurst(d, aoeBp ? aoeBp.x : pos.x, aoeBp ? aoeBp.y : pos.y - 15, acols, 9, 3.2);
      }
      return;
    }
    if (ev.type === 'heal') {
      if (ev.mpCost && ev.actorSide === 'hero') {
        var ch = d.view.heroes[ev.actorIndex];
        if (ch) ch.mp = Math.max(0, ch.mp - ev.mpCost);
      }
      if (ev.party && ev.heals) {
        for (i = 0; i < ev.heals.length; i++) {
          var hh = ev.heals[i];
          var vh = d.view.heroes[hh.targetIndex];
          if (!vh) continue;
          if (hh.amt > 0) vh.hp = Math.min(vh.maxHp, vh.hp + hh.amt);
          if (hh.cure) { vh.poison = 0; vh.slow = 0; }
          pos = viewPos(d, 'hero', hh.targetIndex);
          if (hh.amt > 0) addFloater(d, '+' + hh.amt, pos.x, pos.y - 28, COL.green, 0.95);
          addBurst(d, pos.x, pos.y - 14, ['#8be86a', '#d6ffb0', '#9ff4ff', '#ffffff'], 8, 2.4);
        }
        return;
      }
      var hs2 = ev.targetSide || 'hero';
      v = hs2 === 'enemy' ? d.view.enemies[ev.targetIndex] : d.view.heroes[ev.targetIndex];
      pos = viewPos(d, hs2, ev.targetIndex);
      if (v) {
        if (ev.revive) {
          v.alive = true;
          v.hp = ev.amt;
          v.poison = 0; v.slow = 0; v.defending = false; v.brace = false;
          v.protectTarget = null; v.interceptLeft = 0;
        } else {
          v.hp = Math.min(v.maxHp, v.hp + ev.amt);
        }
      }
      addFloater(d, '+' + ev.amt, pos.x, pos.y - (ev.revive ? 34 : 28), ev.revive ? COL.gold : COL.green, 0.95, !!ev.revive);
      addBurst(d, pos.x, pos.y - 14,
        ev.revive ? ['#ffd35a', '#fff8d0', '#8be86a', '#ffffff']
          : (ev.kind === 'repair' ? ['#9ff4ff', '#ffe884', '#ffffff', '#7fd6f2'] : ['#8be86a', '#d6ffb0', '#9ff4ff', '#ffffff']),
        ev.revive ? 16 : 10, ev.revive ? 3.8 : 2.5);
      return;
    }
    if (ev.type === 'item') {
      if (d.view.items && ev.item) d.view.items[ev.item] = Math.max(0, (d.view.items[ev.item] || 0) - 1);
      v = d.view.heroes[ev.targetIndex];
      pos = viewPos(d, 'hero', ev.targetIndex);
      if (v) {
        if (ev.revive) {
          v.alive = true;
          v.hp = ev.amt;
          v.poison = 0; v.slow = 0; v.defending = false; v.brace = false;
          v.protectTarget = null; v.interceptLeft = 0;
        } else if (ev.mpGain > 0) {
          v.mp = Math.min(v.maxMp, v.mp + ev.mpGain);
        } else if (ev.cure) {
          v.poison = 0;
        } else if (ev.amt > 0) {
          v.hp = Math.min(v.maxHp, v.hp + ev.amt);
        }
      }
      var fl;
      if (ev.revive) fl = '+' + ev.amt;
      else if (ev.mpGain > 0) fl = '+' + ev.mpGain + 'MP';
      else if (ev.cure) fl = 'CURED';
      else fl = '+' + ev.amt;
      addFloater(d, fl, pos.x, pos.y - 30, ev.revive ? COL.gold : (ev.mpGain > 0 ? COL.blue : COL.green), 0.95, !!ev.revive);
      addBurst(d, pos.x, pos.y - 14,
        ['#ffb0c0', '#9ff4ff', '#ffe884', '#ffffff'], 10, 2.5);
      return;
    }
    if (ev.type === 'buff') {
      if (ev.mpCost && ev.actorSide === 'hero') {
        var mh = d.view.heroes[ev.actorIndex];
        if (mh) mh.mp = Math.max(0, mh.mp - ev.mpCost);
      }
      if (ev.kind === 'defend') {
        vh = d.view.heroes[ev.targetIndex];
        if (vh) vh.defending = true;
        pos = viewPos(d, 'hero', ev.targetIndex);
        addFloater(d, 'GUARD', pos.x, pos.y - 34, COL.cyan, 0.82);
        addBurst(d, pos.x, pos.y - 14, ['#9ff4ff', '#ffffff', '#5fb6cc'], 6, 2.0);
        return;
      }
      if (ev.kind === 'protect' || ev.kind === 'oath') {
        vh = d.view.heroes[ev.actorIndex];
        if (vh) {
          vh.protectTarget = ev.targetIndex;
          vh.interceptLeft = ev.improved ? 2 : 1;
        }
        if (ev.kind === 'oath') {
          for (i = 0; i < d.view.heroes.length; i++) {
            if (d.view.heroes[i].alive) d.view.heroes[i].brace = true;
          }
        }
        pos = viewPos(d, 'hero', ev.actorIndex);
        addFloater(d, ev.kind === 'oath' ? 'OATH' : 'SHIELD', pos.x, pos.y - 34, ev.kind === 'oath' ? COL.gold : COL.cyan, 0.88, ev.kind === 'oath');
        addBurst(d, pos.x, pos.y - 14, ['#9ff4ff', '#ffe884', '#ffffff'], 8, 2.2);
        var wp = viewPos(d, 'hero', ev.targetIndex);
        addBurst(d, wp.x, wp.y - 14, ['#9ff4ff', '#ffffff'], 5, 1.8);
        return;
      }
      if (ev.kind === 'brace') {
        for (i = 0; i < d.view.heroes.length; i++) {
          if (d.view.heroes[i].alive) {
            d.view.heroes[i].brace = true;
            addBurst(d, viewPos(d, 'hero', i).x, 118, ['#9ff4ff', '#ffffff', '#7fd6f2'], 4, 1.8);
          }
        }
        pos = viewPos(d, 'hero', ev.actorIndex);
        addFloater(d, 'BRACE', pos.x, pos.y - 34, COL.cyan, 0.86);
        return;
      }
      if (ev.kind === 'aim') {
        vh = d.view.heroes[ev.actorIndex];
        if (vh) { vh.aim = true; vh.aimHard = !!ev.hard; vh.aimCharges = 1; }
        pos = viewPos(d, 'hero', ev.actorIndex);
        addFloater(d, 'AIM', pos.x, pos.y - 34, COL.gold, 0.86);
        addBurst(d, pos.x, pos.y - 14, ['#ffd35a', '#fff2b0', '#ffffff'], 7, 2.2);
        return;
      }
      if (ev.kind === 'meditate') {
        vh = d.view.heroes[ev.actorIndex];
        if (vh) vh.mp = Math.min(vh.maxMp, vh.mp + ev.mpGain);
        pos = viewPos(d, 'hero', ev.actorIndex);
        addFloater(d, '+' + ev.mpGain + 'MP', pos.x, pos.y - 34, COL.blue, 0.9);
        addBurst(d, pos.x, pos.y - 14, ['#7fd6f2', '#9ff4ff', '#ffffff'], 8, 2.2);
        return;
      }
      if (ev.kind === 'purify') {
        vh = d.view.heroes[ev.targetIndex];
        if (vh) { vh.poison = 0; vh.slow = 0; }
        pos = viewPos(d, 'hero', ev.targetIndex);
        addFloater(d, 'CLEANSE', pos.x, pos.y - 32, COL.green, 0.86);
        addBurst(d, pos.x, pos.y - 14, ['#8be86a', '#ffffff', '#9ff4ff'], 8, 2.2);
        return;
      }
      if (ev.kind === 'shield' || ev.kind === 'enemyGuard') {
        var ge = d.view.enemies[ev.actorIndex];
        if (ge) ge.guard = 1;
        pos = viewPos(d, 'enemy', ev.actorIndex);
        var shBp = bossPoint(d, ev.actorIndex);
        addFloater(d, ev.kind === 'shield' ? 'SHIELD' : 'GUARD', shBp ? shBp.x : pos.x, shBp ? shBp.top - 8 : pos.y - 34, COL.cyan, 0.85);
        addBurst(d, shBp ? shBp.x : pos.x, shBp ? shBp.y : pos.y - 16, ['#9ff4ff', '#7fd6f2', '#ffffff'], 7, 2.2);
        return;
      }
      return;
    }
    if (ev.type === 'summon') {
      if (ev.enemies && ev.enemies.length) {
        for (i = 0; i < ev.enemies.length; i++) {
          var snap = ev.enemies[i];
          var copy = {};
          for (var k in snap) if (Object.prototype.hasOwnProperty.call(snap, k)) copy[k] = snap[k];
          d.view.enemies[ev.startIndex + i] = copy;
        }
      }
      var sumBossId = '';
      if (ev.actorIndex >= 0) {
        v = d.view.enemies[ev.actorIndex];
        if (v) {
          sumBossId = String(v.id || '');
          if (sumBossId === 'tidekeeper') {
            v.phase = 2; v.phase2 = true;
            d.tideSummoned = true;
          }
        }
        pos = viewPos(d, 'enemy', ev.actorIndex);
        var sumBp = bossPoint(d, ev.actorIndex);
        addBurst(d, sumBp ? sumBp.x : pos.x, sumBp ? sumBp.y : pos.y - 14, ['#7fd6f2', '#9ff4ff', '#ffffff', '#ffd35a'], 14, 3.4);
      }
      triggerBeatDialogue(d, 'summon', sumBossId);
      return;
    }
    if (ev.type === 'warning') {
      if (ev.actorSide === 'enemy' && ev.actorIndex >= 0) {
        v = d.view.enemies[ev.actorIndex];
        var warnId = '';
        if (v) {
          warnId = String(v.id || '');
          if (ev.kind === 'charge') { v.charging = true; v.phase = 3; }
          else if (ev.kind === 'construct') v.charging = true;
          else if (ev.kind === 'guard') v.guard = 1;
          if (ev.kind === 'guard' && warnId === 'warden') d.wardenGuarded = true;
          if (ev.kind === 'charge' && warnId === 'tidekeeper') d.tideCharged = true;
        }
        pos = viewPos(d, 'enemy', ev.actorIndex);
        var warnBp = bossPoint(d, ev.actorIndex);
        addBurst(d, warnBp ? warnBp.x : pos.x, warnBp ? warnBp.y : pos.y - 14, ['#ffd35a', '#ffb13b', '#ffffff', '#9ff4ff'], 12, 3.0);
        addFloater(d, ev.kind === 'charge' ? 'CHARGE!' : (ev.kind === 'construct' ? 'CHARGE!' : 'GUARD'), warnBp ? warnBp.x : pos.x, warnBp ? warnBp.top - 8 : pos.y - 40, COL.gold, 0.95, true);
        if (ev.kind === 'guard') triggerBeatDialogue(d, 'guard', warnId);
        else if (ev.kind === 'charge') triggerBeatDialogue(d, 'charge', warnId);
      }
      return;
    }
    if (ev.type === 'text') {
      if (ev.kind === 'escapeFail' && ev.actorIndex >= 0) {
        pos = viewPos(d, 'hero', ev.actorIndex);
        addFloater(d, '...', pos.x, pos.y - 34, COL.orange, 0.7);
      } else if (ev.kind === 'escaped') {
        addBurst(d, 190, 118, ['#ffd35a', '#9ff4ff', '#ffffff'], 12, 2.8);
      }
      return;
    }
  }

  function updateUI(d, dt) {
    var i;
    if (dt < 0) dt = 0;
    var heroJustDone = progressHeroFx(d, dt);
    if (d.dialogue) {
      var dl = d.dialogue;
      dl.t += dt;
      var line = dl.lines && dl.lines.length ? dl.lines[Math.min(dl.index, dl.lines.length - 1)] : null;
      if (line && dl.t >= dialogueLineLimit(line)) advanceDialogue(d);
      return;
    }
    if (heroJustDone) return;
    var normalJustDone = progressEnemyDeaths(d, dt);
    for (i = d.floaters.length - 1; i >= 0; i--) {
      var f = d.floaters[i];
      f.age += dt;
      if (f.age >= f.dur) d.floaters.splice(i, 1);
    }
    for (i = d.particles.length - 1; i >= 0; i--) {
      var p = d.particles[i];
      p.age += dt;
      if (p.age >= p.dur) { d.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 24 * dt;
    }
    for (i = 0; i < d.view.enemies.length; i++) {
      var ve = d.view.enemies[i];
      if (ve && !ve.alive && ve.dissolve > 0) {
        if (d.bossDeath && d.bossDeath.index === i && !d.bossDeath.done) continue;
        ve.dissolve = Math.max(0, ve.dissolve - dt);
      }
    }
    if (d.autoNotice > 0) d.autoNotice = Math.max(0, d.autoNotice - dt);
    if (d.bossDeath && !d.bossDeath.done) {
      var bd = d.bossDeath;
      bd.t = Math.min(bd.dur, bd.t + dt);
      if (bd.t >= bd.dur) {
        bd.done = true;
        if (d.event && d.event.applied) d.event.elapsed = d.event.duration;
        maybeStartVictoryDialogue(d);
      }
      return;
    }
    /* Keep the final frame of a normal defeat visible once, then advance. */
    if (normalJustDone) return;
    if (normalDeathActive(d)) return;
    if (heroFxHoldActive(d)) return;
    if (d.dialogue) return;
    if (d.phase === 'result') {
      d.resultT += dt;
      var limit = d.result && d.result.status === 'victory' ? 3.8 : 2.8;
      if (d.resultT >= limit) finishFight(d);
      return;
    }
    if (d.phase !== 'resolve') return;
    if (d.dialogue || deathHoldActive(d)) return;
    if (!d.event) {
      if (!startNextUIEvent(d)) return;
      if (d.phase !== 'resolve') return;
      if (d.dialogue || deathHoldActive(d)) return;
    }
    var remaining = dt;
    var guard = 0;
    while (d.phase === 'resolve' && remaining > 0 && guard < 80) {
      guard++;
      if (d.dialogue || deathHoldActive(d)) break;
      if (!d.event) {
        if (!startNextUIEvent(d)) break;
        if (d.phase !== 'resolve') break;
        if (d.dialogue || deathHoldActive(d)) break;
      }
      var e = d.event;
      if (!e) break;
      var need = e.duration - e.elapsed;
      if (need <= 0) need = 0;
      if (remaining >= need) {
        e.elapsed = e.duration;
        if (!e.applied && e.elapsed >= e.impactAt) {
          e.applied = true;
          applyEventImpactUI(d, e);
          if (d.dialogue || deathHoldActive(d)) break;
        }
        remaining -= need;
        d.event = null;
        if (d.dialogue || deathHoldActive(d)) break;
        var more = startNextUIEvent(d);
        if (!more || d.phase !== 'resolve') break;
        if (d.dialogue || deathHoldActive(d)) break;
      } else {
        e.elapsed += remaining;
        remaining = 0;
        if (!e.applied && e.elapsed >= e.impactAt) {
          e.applied = true;
          applyEventImpactUI(d, e);
          if (d.dialogue || deathHoldActive(d)) break;
        }
        if (e.elapsed >= e.duration) {
          d.event = null;
          startNextUIEvent(d);
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Rendering (original pixel art helpers; backdrop/heroes from
   *  Sanctuary, enemies from FoeArt, text and boxes from Pixel)
   * ------------------------------------------------------------------ */
  function drawShadow(g, x, y, width) {
    rect(g, x - Math.floor(width / 2), y - 1, width, 1, '#0b1222');
    rect(g, x - Math.floor(width / 2) - 2, y, width + 4, 1, '#0b1222');
    rect(g, x - Math.floor(width / 2) + 2, y + 1, Math.max(2, width - 4), 1, '#0e1728');
  }

  function drawCursorGlyph(g, x, y, color) {
    rect(g, x + 1, y, 2, 1, '#050912');
    rect(g, x + 2, y + 1, 2, 1, '#050912');
    rect(g, x + 3, y + 2, 2, 1, '#050912');
    rect(g, x + 3, y + 3, 2, 1, '#050912');
    rect(g, x + 2, y + 4, 2, 1, '#050912');
    rect(g, x + 1, y + 5, 2, 1, '#050912');
    rect(g, x, y, 2, 1, color);
    rect(g, x + 1, y + 1, 2, 1, color);
    rect(g, x + 2, y + 2, 2, 1, color);
    rect(g, x + 2, y + 3, 2, 1, color);
    rect(g, x + 1, y + 4, 2, 1, color);
    rect(g, x, y + 5, 2, 1, color);
    rect(g, x, y, 1, 1, '#fff8d0');
  }

  function drawSlash(g, cx, cy, prog, color) {
    var p = clamp(prog, 0, 1);
    var r = 8 + Math.round(p * 4);
    for (var a = -1.15; a <= -0.15; a += 0.15) {
      var x = cx + Math.round(Math.cos(a) * r);
      var y = cy + Math.round(Math.sin(a) * r);
      rect(g, x, y, 2, 2, color);
    }
    var a2 = -0.65;
    for (var r2 = 4; r2 <= r + 3; r2 += 2) {
      rect(g, cx + Math.round(Math.cos(a2) * r2), cy + Math.round(Math.sin(a2) * r2), 2, 1, '#ffffff');
    }
    rect(g, cx - r - 2, cy - r - 1, 2, 2, color);
    rect(g, cx + r - 1, cy - 1, 2, 2, color);
  }

  function drawFireball(g, x, y, t) {
    var ix = Math.round(x), iy = Math.round(y);
    for (var dy = -4; dy <= 4; dy++) {
      var half = Math.floor(Math.sqrt(Math.max(0, 18 - dy * dy)));
      rect(g, ix - half, iy + dy, half * 2 + 1, 1, '#c9441f');
    }
    rect(g, ix - 3, iy - 3, 7, 7, '#ff9a32');
    rect(g, ix - 2, iy - 2, 4, 4, '#ffd35a');
    rect(g, ix - 1, iy - 2, 2, 2, '#fff8d0');
    rect(g, ix - 1, iy - 6 - (Math.floor(t * 20) % 2), 2, 2, '#ffd35a');
  }

  function drawExplosion(g, cx, cy, prog, t, scale) {
    var p = clamp(prog, 0, 1);
    var e = easeOut(p);
    var s = scale || 1;
    var colors = ['#ff8a2a', '#ffd35a', '#fff8d0', '#ffb13b'];
    var count = 10;
    for (var i = 0; i < count; i++) {
      var a = i * Math.PI * 2 / count + 0.3;
      var d = (4 + e * (12 + (i % 2) * 4)) * s;
      var px = cx + Math.round(Math.cos(a) * d);
      var py = cy + Math.round(Math.sin(a) * d * 0.8);
      var sz = p < 0.45 ? 3 : (p < 0.75 ? 2 : 1);
      rect(g, px, py, sz, sz, colors[i % colors.length]);
      if (i % 3 === 0) rect(g, px + 1, py - 2, 1, 2, '#ffffff');
    }
    if (p < 0.7) {
      var r = Math.round(7 * (1 - p * 0.6) * s);
      for (var dy = -r; dy <= r; dy++) {
        var half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
        rect(g, cx - half, cy + dy, half * 2 + 1, 1, '#ffb13b');
      }
      var r2 = Math.max(1, Math.round(4 * (1 - p * 0.5) * s));
      for (var dy2 = -r2; dy2 <= r2; dy2++) {
        var half2 = Math.floor(Math.sqrt(Math.max(0, r2 * r2 - dy2 * dy2)));
        rect(g, cx - half2, cy + dy2, half2 * 2 + 1, 1, '#fff8d0');
      }
    }
    for (var k = 0; k < 4; k++) {
      var ph = ((t * 2 + k * 0.27) % 1 + 1) % 1;
      rect(g, cx + Math.round(Math.sin(k * 1.9 + t * 8) * 8 * s), cy - 4 - Math.round(ph * 14 * s), 2, 2, k % 2 ? '#ffd35a' : '#ff8a2a');
    }
  }

  function drawSparkles(g, cx, cy, el, dur, colors, radius) {
    var p = clamp(el / Math.max(0.01, dur), 0, 1);
    for (var i = 0; i < 10; i++) {
      var a = i * Math.PI * 2 / 10 + el * 1.8;
      var r = radius * (0.55 + 0.45 * Math.sin(Math.PI * ((i * 0.37 + p * 1.3) % 1)));
      var x = cx + Math.round(Math.cos(a) * r);
      var y = cy + Math.round(Math.sin(a) * r * 0.65);
      var rise = Math.round(p * 8 + ((i * 3) % 5));
      var sz = (i % 3 === 0) ? 2 : 1;
      rect(g, x, y - rise, sz, sz, colors[i % colors.length]);
      if (i % 4 === 0) {
        rect(g, x - 1, y - rise, 3, 1, colors[(i + 1) % colors.length]);
        rect(g, x, y - rise - 1, 1, 3, colors[(i + 1) % colors.length]);
      }
    }
  }

  function drawLightningBolt(g, x0, y0, x1, y1, prog, color) {
    var p = clamp(prog, 0, 1);
    var segs = 9;
    var steps = Math.max(1, Math.round(segs * p));
    var px = x0, py = y0;
    for (var i = 1; i <= steps; i++) {
      var f = i / segs;
      var jitter = (i === segs || i === 1) ? 0 : (i % 2 ? 4 : -4);
      var nx = x0 + (x1 - x0) * f + jitter;
      var ny = y0 + (y1 - y0) * f;
      var mx = (px + nx) / 2, my = (py + ny) / 2;
      rect(g, Math.round(mx) - 1, Math.round(my), 3, 2, color);
      rect(g, Math.round(nx) - 1, Math.round(ny), 3, 1, '#ffffff');
      px = nx; py = ny;
    }
  }

  function drawArrowShot(g, sx, sy, ex, ey, p, color) {
    p = clamp(p, 0, 1);
    var cx = sx + (ex - sx) * p;
    var cy = sy + (ey - sy) * p - Math.sin(p * Math.PI) * 5;
    for (var tr = 1; tr <= 4; tr++) {
      var tp = Math.max(0, p - tr * 0.045);
      var tx = sx + (ex - sx) * tp;
      var ty = sy + (ey - sy) * tp - Math.sin(tp * Math.PI) * 5;
      rect(g, tx, ty, 2, 1, tr < 2 ? '#fff2b0' : (color || '#d99c5c'));
    }
    rect(g, cx, cy, 4, 2, '#fff2b0');
    rect(g, cx - 2, cy - 1, 2, 2, '#ffffff');
  }

  function drawShieldSigil(g, x, y, c) {
    rect(g, x - 4, y - 3, 8, 1, '#0c1830');
    rect(g, x - 3, y - 2, 6, 5, '#0c1830');
    rect(g, x - 2, y + 3, 4, 2, '#0c1830');
    rect(g, x - 3, y - 3, 6, 6, c || COL.cyan);
    rect(g, x - 2, y - 3, 4, 1, '#ffffff');
    rect(g, x - 1, y - 1, 2, 3, '#ffd35a');
  }

  function drawFallbackFoe(g, id, x, y, pose, t, scale, nativeSize) {
    var E = catalogEnemies();
    var d = E[id] || E[Object.keys(E)[0]] || { height: 28 };
    var baseH = Math.min(40, d.height || 28);
    var sc = Number(scale);
    if (!isFinite(sc) || sc <= 0) sc = 1;
    var h = Math.round(baseH * sc);
    var w = Math.round(Math.min(44, Math.max(16, baseH)) * sc);
    if (nativeSize) {
      h = Math.round(nativeSize.height || h);
      w = Math.round((nativeSize.width || w) * 0.72);
    }
    var bob = pose === 'idle' ? Math.round(Math.sin(t * 3 + x) * 0.8) : 0;
    var base = id === 'slime' || id === 'blue' ? '#4fae5a'
      : id === 'crystal' ? '#7fd6f2'
      : id === 'rat' ? '#8a7a6a'
      : id === 'bat' ? '#7a58a8'
      : id === 'thorn' ? '#3f8f4c'
      : id === 'bear' ? '#8a5a3a'
      : id === 'crab' ? '#d26a45'
      : id === 'spirit' || id === 'wisp' ? '#5fb6e8'
      : id === 'warden' || id === 'sentry' || id === 'construct' ? '#8d9bb0'
      : id === 'tidekeeper' ? '#2f7f9f'
      : '#7f8fa8';
    if (pose === 'hit') base = '#fff8d0';
    if (pose === 'down') {
      rect(g, x - w / 2, y - 6, w, 5, '#07101f');
      rect(g, x - w / 2 + 2, y - 6, w - 4, 3, base);
      return;
    }
    var ax = Math.round(x + (pose === 'attack' ? -3 : 0));
    var top = y - h + bob;
    rect(g, ax - w / 2, top, w, h, '#07101f');
    rect(g, ax - w / 2 + 2, top + 2, w - 4, h - 4, base);
    rect(g, ax - 4, top + Math.floor(h * 0.35), 3, 3, '#0c1830');
    rect(g, ax + 2, top + Math.floor(h * 0.35), 3, 3, '#0c1830');
    rect(g, ax - 1, top + Math.floor(h * 0.55), 3, 2, '#0c1830');
  }

  function drawFallbackHero(g, id, x, y, pose) {
    var def = defaultHeroDef(id);
    var hi = pose === 'hit' ? '#fff8d0' : def.color;
    if (pose === 'down') {
      rect(g, x - 10, y - 6, 20, 4, '#07101f');
      rect(g, x - 9, y - 5, 16, 2, hi);
      return;
    }
    rect(g, x - 7, y - 26, 14, 24, '#07101f');
    rect(g, x - 5, y - 24, 10, 20, hi);
    rect(g, x - 4, y - 27, 8, 6, '#f6cc9e');
    rect(g, x - 4, y - 28, 8, 2, '#3a2618');
    if (pose === 'attack') rect(g, x - 14, y - 18, 8, 3, '#eef4f7');
  }

  function drawEnemyArt(ctx, d, ve, index, est, t) {
    var id = ve.id;
    var x = Math.round(est.x), y = Math.round(est.y);
    var boss = isBossId(id);
    var hpRatio = ve.maxHp > 0 ? clamp(ve.hp / ve.maxHp, 0, 1) : 0;
    var form = boss ? bossFormFor(d, index, ve) : 1;
    var death = null;
    var nrec = null;
    var bdRec = null;
    if (boss) {
      if (d.bossDeath && d.bossDeath.index === index && d.bossDeath.id === id) {
        bdRec = d.bossDeath;
        if (bdRec.t < (bdRec.recoil || 0)) death = null;
        else death = clamp((bdRec.t - (bdRec.recoil || 0)) / Math.max(0.0001, bdRec.dur - (bdRec.recoil || 0)), 0, 1);
      } else if (!ve.alive) {
        death = 1;
      }
    } else if (!ve.alive) {
      nrec = normalDeaths(d)[index];
      if (nrec && nrec.id === id) {
        if (nrec.t < (nrec.recoil || 0)) death = null;
        else death = clamp((nrec.t - (nrec.recoil || 0)) / Math.max(0.0001, nrec.dur - (nrec.recoil || 0)), 0, 1);
      } else {
        death = 1;
      }
    }
    var pose = est.pose;
    if (death !== null && pose === 'down') pose = 'idle';
    var eff = enemyEffects(id);
    var override = eff && eff.death ? String(eff.death) : null;
    if (bdRec && bdRec.effect) override = bdRec.effect;
    else if (nrec && nrec.id === id && nrec.effect) override = nrec.effect;
    var SR = root.SpriteRig;
    var rigDrawn = false;
    if (boss) {
      /* BossArt is the compatibility entry point and delegates to SpriteRig. */
      var BA = root.BossArt;
      if (BA && typeof BA.draw === 'function') {
        var handled = false;
        try {
          handled = BA.draw(ctx, id, x, y, pose, t, enemyPresentation(id), form, death, hpRatio, override) === true;
        } catch (err) {
          handled = false;
        }
        if (handled) return;
      }
      if (SR && typeof SR.draw === 'function') {
        try {
          SR.draw(ctx, id, x, y, pose, t, hpRatio, form, death, override);
          rigDrawn = true;
        } catch (errRig) {
          rigDrawn = false;
        }
      }
      if (rigDrawn) return;
      if (root.FoeArt && typeof root.FoeArt.draw === 'function') {
        try {
          root.FoeArt.draw(ctx, id, x, y, pose, t);
          return;
        } catch (err4) {
          /* fall through */
        }
      }
      drawFallbackFoe(ctx, id, x, y, pose, t, 1, enemyNativeSize(id));
      return;
    }
    if (SR && typeof SR.draw === 'function') {
      try {
        SR.draw(ctx, id, x, y, pose, t, hpRatio, form, death, override);
        rigDrawn = true;
      } catch (errRig) {
        rigDrawn = false;
      }
    }
    if (rigDrawn) return;
    if (root.FoeArt && typeof root.FoeArt.draw === 'function') {
      try {
        root.FoeArt.draw(ctx, id, x, y, pose, t);
        return;
      } catch (err5) {
        /* fall through */
      }
    }
    drawFallbackFoe(ctx, id, x, y, pose, t, 1);
  }

  function actorRenderState(d, side, index, t) {
    var base = viewPos(d, side, index);
    var v = side === 'enemy' ? d.view.enemies[index] : d.view.heroes[index];
    var out = { x: base.x, y: base.y, pose: 'idle', visible: true };
    if (!v) { out.visible = false; return out; }
    var rigActive = !!(root.SpriteRig && typeof root.SpriteRig.draw === 'function');
    var boss = side === 'enemy' && isBossId(v.id);
    if (!v.alive) {
      if (boss) {
        var bdRec = d.bossDeath && d.bossDeath.index === index && d.bossDeath.id === v.id
          ? d.bossDeath : null;
        out.pose = 'idle';
        out.visible = true;
        out.y = base.y;
        out.x = base.x;
        if (bdRec && bdRec.t < (bdRec.recoil || 0)) {
          var brp = clamp(bdRec.t / Math.max(0.0001, bdRec.recoil || 1), 0, 1);
          out.pose = 'hit';
          out.x = base.x - Math.round(2 * Math.sin(Math.PI * brp));
        }
        return out;
      }
      if (side === 'enemy') {
        var recD = normalDeaths(d)[index];
        var recMatch = recD && recD.id === v.id ? recD : null;
        var hasRigD = !!(root.SpriteRig && typeof root.SpriteRig.draw === 'function');
        if (recMatch && recMatch.t < (recMatch.recoil || 0)) {
          var rrp = clamp(recMatch.t / Math.max(0.0001, recMatch.recoil || 1), 0, 1);
          out.pose = 'hit';
          out.x = base.x - Math.round(2 * Math.sin(Math.PI * rrp));
          out.visible = true;
          return out;
        }
        out.pose = hasRigD ? ((recD && recD.t < 0.10) ? 'hit' : 'idle') : 'down';
        out.visible = !!(recD || v.dissolve > 0 || hasRigD);
        return out;
      }
      /* Fallen heroes remain on the field in a down pose until revived. */
      out.pose = 'down';
      out.visible = true;
      out.x = base.x;
      out.y = base.y;
      return out;
    }
    if (side === 'enemy' && v.id === 'bat' && !rigActive) {
      out.y += Math.round(Math.sin(t * 3.4 + index) * 1.2);
    }
    var ev = d.phase === 'resolve' ? d.event : null;
    if (!ev) {
      if (boss) { out.x = base.x; out.y = base.y; }
      return out;
    }
    var el = ev.elapsed, imp = ev.impactAt, dur = ev.duration;
    var isActor = ev.actorSide === side && ev.actorIndex === index;
    var isTarget = (ev.targetSide === side && ev.targetIndex === index);
    if (ev.hits) {
      for (var hi = 0; hi < ev.hits.length; hi++) {
        var ht = ev.hits[hi];
        if ((ht.targetSide || ev.targetSide) === side && ht.targetIndex === index) { isTarget = true; break; }
      }
    }
    if (ev.type === 'text' && ev.kind === 'escaped' && side === 'hero') {
      out.x += Math.round(easeOut(el / Math.max(0.01, dur)) * 22);
      return out;
    }
    if (ev.type === 'text' && ev.kind === 'escapeFail' && isActor && el >= imp && el < imp + 0.25) {
      out.x += Math.round(Math.sin(el * 70) * 1.5);
      return out;
    }
    if (isActor && ev.type !== 'round' && ev.type !== 'text' && ev.type !== 'warning' && ev.type !== 'summon') {
      var dir;
      var lunge;
      if (ev.type === 'buff' && (ev.kind === 'protect' || ev.kind === 'oath') && ev.targetSide === 'hero') {
        var tp = viewPos(d, 'hero', ev.targetIndex);
        dir = tp.x >= base.x ? 1 : -1;
        lunge = 6;
      } else {
        dir = side === 'hero' ? -1 : 1;
        lunge = ev.type === 'attack' ? (ev.kind === 'shot' || ev.kind === 'fire' || ev.kind === 'ice' || ev.kind === 'magic' || ev.kind === 'lightning' ? 5 : (ev.kind === 'heavy' ? 15 : 13))
          : (ev.type === 'aoe' ? 8 : 4);
        /* SpriteRig paints its own native attack lunge. */
        if (side === 'enemy' && rigActive) lunge = 0;
      }
      if (el < imp) {
        out.x += Math.round(dir * lunge * easeOut(el / Math.max(0.01, imp)));
        out.pose = el > imp * 0.16 ? 'attack' : 'idle';
      } else if (el < imp + 0.16) {
        out.x += dir * lunge;
        out.pose = 'attack';
      } else if (el < dur) {
        var q = clamp((el - imp - 0.16) / Math.max(0.05, dur - imp - 0.16), 0, 1);
        out.x += Math.round(dir * lunge * (1 - easeInOut(q)));
        out.pose = 'idle';
      }
    } else if (isActor && ev.type === 'warning' && el >= imp && el < dur) {
      out.x += side === 'hero' ? 0 : Math.round(Math.sin(el * 45) * 1.5);
      if (el < imp + 0.3) out.pose = 'attack';
    }
    var hitDur = side === 'enemy' ? enemyHitDuration(v.id, 0.30) : 0.30;
    if (isTarget && ev.type === 'attack' && !ev.miss && el >= imp && el < imp + hitDur) {
      out.pose = 'hit';
      if (!rigActive) {
        var away = ev.actorSide === 'enemy' ? 1 : -1;
        out.x += Math.round(Math.sin((el - imp) * 75) * 2) * away;
      }
    }
    if (isTarget && ev.type === 'aoe' && el >= imp && el < imp + hitDur) {
      out.pose = 'hit';
      if (!rigActive) {
        out.x += Math.round(Math.sin((el - imp) * 75) * 2) * (side === 'hero' ? 1 : -1);
      }
    }
    if (ev.type === 'attack' && ev.miss && isTarget && el >= imp && el < imp + 0.22) {
      out.x += Math.round((side === 'hero' ? 1 : -1) * 3 * easeOut((el - imp) / 0.22));
    }
    if (ev.type === 'warning' && ev.actorSide === 'enemy' && ev.actorIndex === index && ev.kind !== 'summon') {
      if (ev.kind === 'charge' || ev.kind === 'construct') out.pose = 'attack';
    }
    if (boss) {
      out.x = base.x;
      out.y = base.y;
      if (!v.alive || (d.bossDeath && d.bossDeath.index === index)) out.pose = 'idle';
    }
    return out;
  }

  function drawWorldEffects(g, d, t) {
    var ev = d.phase === 'resolve' ? d.event : null;
    if (ev) {
      var el = ev.elapsed, imp = ev.impactAt, dur = ev.duration;
      if (ev.type === 'attack') {
        var sideT = ev.targetSide, idxT = ev.targetIndex;
        var apos = ev.actorSide === 'hero' || ev.actorSide === 'enemy' ? viewPos(d, ev.actorSide, ev.actorIndex) : null;
        var tpos = viewPos(d, sideT, idxT);
        var tbp = sideT === 'enemy' ? bossPoint(d, idxT) : null;
        var tx = tbp ? tbp.x : tpos.x + (sideT === 'enemy' ? 3 : -3);
        var ty = tbp ? tbp.y : tpos.y - 15;
        if (!ev.miss && el < imp && apos) {
          var abp = ev.actorSide === 'enemy' ? bossPoint(d, ev.actorIndex) : null;
          var sx = abp ? abp.x + 16 : apos.x + (ev.actorSide === 'hero' ? -8 : 8);
          var sy = abp ? abp.y : apos.y - 17;
          if (ev.kind === 'shot') {
            drawArrowShot(g, sx, sy, tx, ty, clamp(el / Math.max(0.05, imp), 0, 1), ev.actorSide === 'hero' ? '#fff2b0' : '#ff9a7a');
          } else if (ev.kind === 'fire') {
            var p = clamp((el - 0.06) / Math.max(0.05, imp - 0.06), 0, 1);
            if (p > 0) {
              var fx = sx + (tx - sx) * p;
              var fy = sy + (ty - sy) * p - Math.sin(p * Math.PI) * 14;
              drawFireball(g, fx, fy, t);
            }
          } else if (ev.kind === 'ice') {
            var pi = clamp(el / Math.max(0.05, imp), 0, 1);
            for (var tr = 0; tr < 4; tr++) {
              var pp = Math.max(0, pi - tr * 0.06);
              var ix = sx + (tx - sx) * pp;
              var iy = sy + (ty - sy) * pp - Math.sin(pp * Math.PI) * 8;
              rect(g, ix - 1, iy - 1, 4, 4, tr === 0 ? '#ffffff' : '#9ff4ff');
              rect(g, ix, iy - 2, 2, 2, '#7fd6f2');
            }
          } else if (ev.kind === 'magic' || ev.kind === 'star' || ev.kind === 'water') {
            var pm = clamp(el / Math.max(0.05, imp), 0, 1);
            var mx = sx + (tx - sx) * pm;
            var my = sy + (ty - sy) * pm - Math.sin(pm * Math.PI) * 10;
            var mc = ev.kind === 'star' ? '#fff2b0' : (ev.kind === 'water' ? '#7fd6f2' : '#c79cff');
            rect(g, mx - 2, my - 2, 5, 5, mc);
            rect(g, mx - 1, my - 3, 3, 3, '#ffffff');
            for (var mt = 1; mt <= 3; mt++) {
              var tp = Math.max(0, pm - mt * 0.06);
              rect(g, sx + (tx - sx) * tp, sy + (ty - sy) * tp - Math.sin(tp * Math.PI) * 10, 2, 2, mc);
            }
          } else if (ev.kind === 'elect') {
            /* unused */
          }
        }
        if (!ev.miss && el >= imp - 0.06 && el <= imp + 0.28) {
          if (ev.kind === 'lightning') {
            var lp = clamp((el - (imp - 0.06)) / 0.26, 0, 1);
            var bltX = tbp ? tbp.x : tpos.x + (sideT === 'enemy' ? 4 : -4);
            var bltY = tbp ? Math.max(8, tbp.top - 8) : tpos.y - 48;
            var blt2X = tbp ? tbp.x + 4 : tpos.x + 9;
            var blt2Y = tbp ? Math.max(12, tbp.top - 2) : tpos.y - 42;
            drawLightningBolt(g, bltX, bltY, tx, ty, lp, '#9ff4ff');
            drawLightningBolt(g, blt2X, blt2Y, tx + 3, ty, clamp(lp * 1.2, 0, 1), '#fff2b0');
          } else if (ev.kind === 'slash' || ev.kind === 'blow' || ev.kind === 'heavy') {
            var sp = clamp((el - (imp - 0.04)) / 0.28, 0, 1);
            var col = ev.actorSide === 'hero' ? '#fff2b0' : '#ff9a7a';
            drawSlash(g, tx, ty - 2, sp, col);
            if (ev.kind === 'heavy') drawSlash(g, tx + 2, ty + 2, clamp(sp * 1.15, 0, 1), '#ffd35a');
          } else {
            rect(g, tx - 2, ty - 2, 5, 5, ev.crit || ev.weak ? '#ffd35a' : '#fff8d0');
            rect(g, tx - 1, ty - 1, 3, 3, '#ffffff');
          }
        }
        if (ev.kind === 'poison' && el >= imp - 0.1 && el <= imp + 0.32) {
          var pp2 = clamp((el - (imp - 0.1)) / 0.4, 0, 1);
          var poisX = tbp ? tbp.x : tpos.x;
          var poisY = tbp ? tbp.y - 4 : tpos.y - 8;
          for (var pb = 0; pb < 5; pb++) {
            var bx = poisX + Math.round(Math.sin(pb * 2.1 + t * 5) * 8);
            var by = poisY - Math.round(pp2 * 16 + pb * 2);
            rect(g, bx, by, 3, 3, pb % 2 ? '#b88cff' : '#8be86a');
            rect(g, bx + 1, by + 1, 1, 1, '#ffffff');
          }
        }
      } else if (ev.type === 'aoe') {
        var lead = viewPos(d, ev.actorSide, ev.actorIndex);
        if (ev.kind === 'arrows' && el < imp) {
          var pa = clamp(el / Math.max(0.05, imp), 0, 1);
          for (var ai = 0; ai < ev.hits.length; ai++) {
            var hit = ev.hits[ai];
            var hs = hit.targetSide || ev.targetSide;
            var hp2 = viewPos(d, hs, hit.targetIndex);
            var ahb = hs === 'enemy' ? bossPoint(d, hit.targetIndex) : null;
            drawArrowShot(g, lead.x - 10, lead.y - 19, ahb ? ahb.x : hp2.x + (hs === 'enemy' ? 3 : 0), ahb ? ahb.y : hp2.y - 15, pa, '#fff2b0');
          }
        }
        if (el >= imp - 0.04 && el <= imp + 0.38) {
          var pp3 = clamp((el - (imp - 0.04)) / 0.42, 0, 1);
          if (ev.kind === 'tidal') {
            for (var wi = 0; wi < 16; wi++) {
              var wx = 136 + ((wi * 13 + Math.floor(t * 60)) % 116);
              var wy = 132 - Math.round(Math.sin(pp3 * Math.PI) * (10 + (wi % 4) * 5));
              rect(g, wx, wy, 4, 3, wi % 3 === 0 ? '#ffffff' : (wi % 2 ? '#7fd6f2' : '#3f8fe0'));
            }
          }
          for (var hi2 = 0; hi2 < ev.hits.length; hi2++) {
            var ht2 = ev.hits[hi2];
            var ts = ht2.targetSide || ev.targetSide;
            var tp2 = viewPos(d, ts, ht2.targetIndex);
            var bpHit = ts === 'enemy' ? bossPoint(d, ht2.targetIndex) : null;
            var fx2 = bpHit ? bpHit.x : tp2.x + (ts === 'enemy' ? 3 : -3);
            var fy2 = bpHit ? bpHit.y : tp2.y - 15;
            if (ev.kind === 'fire' || ev.kind === 'star') {
              drawExplosion(g, fx2, fy2, pp3, t, ev.kind === 'star' ? 0.85 : 0.9);
            } else if (ev.kind === 'arrows') {
              drawSlash(g, fx2, fy2, pp3, '#fff2b0');
              rect(g, fx2 - 1, fy2 - 2, 4, 4, '#ffd35a');
            } else {
              drawSparkles(g, fx2, fy2, (el - (imp - 0.04)), 0.42, ['#9ff4ff', '#7fd6f2', '#ffffff', '#ffd35a'], 13);
            }
          }
        }
      } else if (ev.type === 'heal' || ev.type === 'item') {
        if (el >= imp - 0.12 && el <= dur) {
          var eel = el - (imp - 0.12);
          var edur = Math.max(0.2, dur - (imp - 0.12));
          var cols;
          if (ev.type === 'item') cols = ['#ffb0c0', '#9ff4ff', '#ffe884', '#ffffff'];
          else if (ev.kind === 'revive') cols = ['#ffd35a', '#fff8d0', '#ffffff', '#8be86a'];
          else if (ev.kind === 'repair') cols = ['#9ff4ff', '#ffe884', '#ffffff', '#7fd6f2'];
          else cols = ['#8be86a', '#d6ffb0', '#9ff4ff', '#ffffff'];
          if (ev.type === 'item' || ev.kind !== 'blessing') {
            var tside = ev.targetSide || 'hero';
            if (tside === 'party' && ev.party && ev.heals) {
              for (var ph = 0; ph < ev.heals.length; ph++) {
                var hp3 = viewPos(d, 'hero', ev.heals[ph].targetIndex);
                drawSparkles(g, hp3.x, hp3.y - 12, eel, edur, cols, 15);
              }
            } else {
              var tp3 = viewPos(d, tside, ev.targetIndex);
              drawSparkles(g, tp3.x, tp3.y - 12, eel, edur, cols, 15);
            }
          } else if (ev.party && ev.heals) {
            for (var bh = 0; bh < ev.heals.length; bh++) {
              var bp = viewPos(d, 'hero', ev.heals[bh].targetIndex);
              drawSparkles(g, bp.x, bp.y - 12, eel, edur, cols, 15);
            }
          }
        }
      } else if (ev.type === 'warning') {
        if (el >= imp - 0.05 && el <= dur) {
          if (ev.actorSide === 'enemy' && ev.actorIndex >= 0) {
            var wp = viewPos(d, 'enemy', ev.actorIndex);
            var wpBoss = bossPoint(d, ev.actorIndex);
            var wcols = ev.kind === 'guard' ? ['#9ff4ff', '#7fd6f2', '#ffffff'] : ['#ffd35a', '#9ff4ff', '#ffffff', '#ffb13b'];
            drawSparkles(g, wpBoss ? wpBoss.x : wp.x, wpBoss ? wpBoss.y : wp.y - 20, el - (imp - 0.05), dur - (imp - 0.05), wcols, 18);
            if (ev.kind === 'guard') drawShieldSigil(g, wpBoss ? wpBoss.x + Math.round(wpBoss.width * 0.34) : wp.x + 12, wpBoss ? wpBoss.y : wp.y - 24, '#9ff4ff');
          }
        }
      } else if (ev.type === 'summon') {
        if (ev.actorIndex >= 0 && el >= imp - 0.15 && el <= dur) {
          var sp2 = viewPos(d, 'enemy', ev.actorIndex);
          var sumSparkBp = bossPoint(d, ev.actorIndex);
          drawSparkles(g, sumSparkBp ? sumSparkBp.x : sp2.x, sumSparkBp ? sumSparkBp.y : sp2.y - 14, el - (imp - 0.15), dur - (imp - 0.15), ['#7fd6f2', '#9ff4ff', '#ffd35a', '#ffffff'], 20);
        }
      } else if (ev.type === 'buff') {
        if (el >= imp - 0.05 && el <= dur) {
          var bEl = el - (imp - 0.05), bDur = Math.max(0.15, dur - (imp - 0.05));
          if (ev.kind === 'protect' || ev.kind === 'oath') {
            var ap = viewPos(d, 'hero', ev.actorIndex);
            var tp4 = viewPos(d, 'hero', ev.targetIndex);
            var gx = ap.x - 8, gy = ap.y - 16;
            for (var li = 0; li <= 8; li++) {
              var lf = (li / 8 + t * 0.5) % 1;
              var lx = Math.round(gx + (tp4.x - gx) * lf);
              var ly = Math.round(gy + (tp4.y - 16 - gy) * lf - Math.sin(lf * Math.PI) * 5);
              rect(g, lx, ly, li % 2 === 0 ? 2 : 1, 2, li % 3 === 0 ? '#fff2b0' : '#9ff4ff');
            }
            drawShieldSigil(g, tp4.x, tp4.y - 36, ev.kind === 'oath' ? '#ffd35a' : '#7fd6f2');
          } else if (ev.kind === 'brace' || ev.kind === 'oath') {
            for (var bi2 = 0; bi2 < d.view.heroes.length; bi2++) {
              if (!d.view.heroes[bi2].alive) continue;
              var bpos = viewPos(d, 'hero', bi2);
              drawSparkles(g, bpos.x, bpos.y - 12, bEl, bDur, ['#9ff4ff', '#ffffff', '#7fd6f2'], 12);
            }
          } else if (ev.kind === 'aim') {
            var am = viewPos(d, 'hero', ev.actorIndex);
            var ax2 = am.x, ay2 = am.y - 34;
            rect(g, ax2 - 5, ay2 - 5, 11, 1, '#ffd35a');
            rect(g, ax2 - 5, ay2 + 5, 11, 1, '#ffd35a');
            rect(g, ax2 - 5, ay2 - 5, 1, 11, '#ffd35a');
            rect(g, ax2 + 5, ay2 - 5, 1, 11, '#ffd35a');
            rect(g, ax2 - 1, ay2 - 1, 3, 3, '#fff8d0');
          } else if (ev.kind === 'meditate') {
            var md = viewPos(d, 'hero', ev.actorIndex);
            drawSparkles(g, md.x, md.y - 12, bEl, bDur, ['#7fd6f2', '#9ff4ff', '#ffffff'], 14);
          } else if (ev.kind === 'purify') {
            var pf = viewPos(d, 'hero', ev.targetIndex);
            drawSparkles(g, pf.x, pf.y - 12, bEl, bDur, ['#8be86a', '#ffffff', '#d6ffb0'], 14);
          } else if (ev.kind === 'defend') {
            var df = viewPos(d, 'hero', ev.targetIndex);
            drawShieldSigil(g, df.x, df.y - 24, '#7fd6f2');
          } else if (ev.kind === 'shield' || ev.kind === 'enemyGuard') {
            var eg = viewPos(d, 'enemy', ev.actorIndex);
            var egBoss = bossPoint(d, ev.actorIndex);
            drawShieldSigil(g, egBoss ? egBoss.x + Math.round(egBoss.width * 0.34) : eg.x + 10, egBoss ? egBoss.y : eg.y - 26, '#9ff4ff');
          }
        }
      }
    }
    /* persistent pixel particles */
    for (var pi = 0; pi < d.particles.length; pi++) {
      var p = d.particles[pi];
      if (p.age < p.dur) rect(g, p.x, p.y, p.size, p.size, p.color);
    }
    /* floating numbers */
    for (var fi = 0; fi < d.floaters.length; fi++) {
      var f = d.floaters[fi];
      var fp = clamp(f.age / f.dur, 0, 1);
      var rise = Math.round(easeOut(fp) * 12);
      var tw = f.text.length * 8 - 3;
      var tx2 = Math.round(f.x - tw / 2);
      var ty2 = Math.round(f.y - rise);
      if (fp > 0.74 && (Math.floor(f.age * 24) % 2 === 0)) continue;
      rect(g, tx2 + 1, ty2 + 1, tw, 7, '#050912');
      txt(g, f.text, tx2, ty2, f.color);
    }
  }

  function drawTargetArrow(g, d, t) {
    if (!d || d.phase !== 'command' || d.stage !== 'target' || !d.targetCands.length) return;
    var idx = d.targetCands[d.targetPos];
    var side = d.targetSide;
    var pos = viewPos(d, side, idx);
    var top = 30;
    if (side === 'enemy') {
      var ve = d.view.enemies[idx];
      top = enemyTopFor(ve);
    }
    var bob = Math.round(Math.sin(t * 5.2) * 1.5);
    var ax = pos.x - 4;
    var ay = pos.y - top - 12 + bob;
    rect(g, ax + 1, ay, 7, 1, '#0a0f1e');
    rect(g, ax, ay + 1, 9, 2, '#0a0f1e');
    rect(g, ax + 1, ay + 3, 7, 1, '#0a0f1e');
    rect(g, ax + 2, ay + 4, 5, 1, '#0a0f1e');
    rect(g, ax + 3, ay + 5, 3, 1, '#0a0f1e');
    rect(g, ax + 4, ay + 6, 1, 1, '#0a0f1e');
    rect(g, ax, ay, 7, 1, '#ffd35a');
    rect(g, ax - 1, ay + 1, 9, 1, '#ffe884');
    rect(g, ax + 1, ay + 2, 5, 1, '#ffd35a');
    rect(g, ax + 2, ay + 3, 3, 1, '#ffe884');
    rect(g, ax + 3, ay + 4, 1, 1, '#ffd35a');
    rect(g, ax + 1, ay, 3, 1, '#fff8d0');
  }

  function miniShield(g, x, y, c, hi) {
    rect(g, x + 1, y, 2, 1, c);
    rect(g, x, y + 1, 4, 2, c);
    rect(g, x + 1, y + 3, 2, 1, c);
    rect(g, x + 1, y + 1, 1, 1, hi || '#ffffff');
  }
  function miniDot(g, x, y, c) {
    rect(g, x + 1, y, 3, 1, c);
    rect(g, x, y + 1, 5, 3, c);
    rect(g, x + 1, y + 4, 3, 1, c);
    rect(g, x + 1, y + 1, 1, 1, '#ffffff');
  }
  function miniCross(g, x, y, c) {
    rect(g, x + 2, y, 1, 5, c);
    rect(g, x, y + 2, 5, 1, c);
    rect(g, x + 2, y + 2, 1, 1, '#ffffff');
  }

  function drawPartyBlock(g, d, colX, rowY, heroIdx) {
    var vh = d.view.heroes[heroIdx];
    if (!vh) return;
    var selected = false;
    if (d.phase === 'command') {
      if (d.stage === 'review') selected = (d.reviewSel === heroIdx);
      else if (d.stage !== 'confirm') selected = (d.active === heroIdx);
    }
    var nameCol = !vh.alive ? COL.dim : (selected ? COL.gold : COL.text);
    txt(g, clip(String(vh.name || '').toUpperCase(), 6), colX, rowY, nameCol);
    function statLine(label, cur, max) {
      var a = Math.max(0, cur), b = Math.max(0, max);
      if (a >= 100 || b >= 100) return label + a + '/' + b;
      return label + ' ' + a + '/' + b;
    }
    var hp = Math.max(0, vh.hp);
    var hpCol = !vh.alive ? '#8a4d52' : (hp <= vh.maxHp * 0.25 ? '#ff7a6a' : (hp <= vh.maxHp * 0.5 ? '#ffcf6a' : '#8be86a'));
    txt(g, statLine('HP', hp, vh.maxHp), colX, rowY + 9, hpCol);
    var mpCol = !vh.alive ? '#4f6a86' : (vh.mp > 0 ? '#7fd6f2' : '#526b8a');
    txt(g, statLine('MP', vh.mp, vh.maxMp), colX, rowY + 18, mpCol);
    if (vh.alive) {
      var marks = [];
      if (vh.defending) marks.push('defend');
      if (vh.protectTarget !== null && vh.protectTarget !== undefined) marks.push('protect');
      if (vh.brace) marks.push('brace');
      if (vh.aim) marks.push('aim');
      if (vh.poison > 0) marks.push('poison');
      if (vh.slow > 0) marks.push('slow');
      var mx = colX + 50;
      for (var k = 0; k < marks.length && k < 3; k++) {
        var mk = marks[k];
        if (mk === 'defend') miniShield(g, mx + k * 5, rowY + 1, '#6fd6f2', '#ffffff');
        else if (mk === 'protect') miniShield(g, mx + k * 5, rowY + 1, '#ffd35a', '#fff8d0');
        else if (mk === 'brace') miniShield(g, mx + k * 5, rowY + 1, '#9ff4ff', '#ffffff');
        else if (mk === 'aim') miniCross(g, mx + k * 5, rowY, '#ffd35a');
        else if (mk === 'poison') miniDot(g, mx + k * 5, rowY, '#c79cff');
        else if (mk === 'slow') miniDot(g, mx + k * 5, rowY, '#7fd6f2');
      }
    }
  }

  var LIST_X = 15;
  var LIST_PTR_X = 5;
  var LIST_Y = 169;
  var LIST_STEP = 8;

  function drawMenuList(g, d, t) {
    var rows = menuRowsFor(d);
    var activeMode = d.stage === 'menu';
    for (var i = 0; i < rows.length; i++) {
      var y = LIST_Y + i * LIST_STEP;
      var isSel = i === d.menuIndex;
      var col = isSel && activeMode ? '#fff2b0' : COL.text;
      txt(g, clip(rows[i], 12), LIST_X, y, col);
      if (isSel) {
        var bob = activeMode ? Math.round(Math.sin(t * 6) * 0.8) : 0;
        drawCursorGlyph(g, LIST_PTR_X, y - 1 + bob, activeMode ? '#ffd35a' : '#b8934b');
      }
    }
  }

  function drawAbilityList(g, d, t) {
    var B = d.battle;
    var h = B.heroes[d.active];
    if (!h) return;
    var list = abilitiesFor(h, levelOf(B));
    var sel = d.abilityIndex;
    for (var i = 0; i < list.length; i++) {
      var y = 168 + i * 9;
      var ab = list[i];
      var usable = h.mp >= ab.cost;
      var isSel = i === sel;
      var col = isSel ? (usable ? '#fff2b0' : COL.orange) : (usable ? COL.text : COL.dim);
      txt(g, clip(ab.short, 12), LIST_X, y, col);
      if (isSel) {
        var bob = Math.round(Math.sin(t * 6) * 0.8);
        drawCursorGlyph(g, LIST_PTR_X, y - 1 + bob, '#ffd35a');
      }
    }
    var by = 168 + list.length * 9;
    txt(g, 'BACK', LIST_X, by, sel === list.length ? '#fff2b0' : COL.muted);
    if (sel === list.length) {
      var bob2 = Math.round(Math.sin(t * 6) * 0.8);
      drawCursorGlyph(g, LIST_PTR_X, by - 1 + bob2, '#ffd35a');
    }
  }

  function drawItemList(g, d, t) {
    var sel = d.itemIndex;
    var itemKeys = catalogItemKeys();
    var items = catalogItems();
    for (var i = 0; i < itemKeys.length; i++) {
      var y = 168 + i * 9;
      var key = itemKeys[i];
      var count = itemCount(d.battle, key);
      var isSel = i === sel;
      var label = (items[key] ? items[key].short : String(key).toUpperCase()) + ' X' + count;
      var col = isSel ? (count > 0 ? '#fff2b0' : COL.orange) : (count > 0 ? COL.text : COL.dim);
      txt(g, clip(label, 12), LIST_X, y, col);
      if (isSel) {
        var bob = Math.round(Math.sin(t * 6) * 0.8);
        drawCursorGlyph(g, LIST_PTR_X, y - 1 + bob, '#ffd35a');
      }
    }
    var by = 168 + itemKeys.length * 9;
    txt(g, 'BACK', LIST_X, by, sel === itemKeys.length ? '#fff2b0' : COL.muted);
    if (sel === itemKeys.length) {
      var bob2 = Math.round(Math.sin(t * 6) * 0.8);
      drawCursorGlyph(g, LIST_PTR_X, by - 1 + bob2, '#ffd35a');
    }
  }

  function drawReviewList(g, d, t) {
    var B = d.battle;
    for (var i = 0; i < B.heroes.length && i < 4; i++) {
      var y = 170 + i * 10;
      var h = B.heroes[i];
      var cmd = d.commands[i];
      var selected = d.reviewSel === i;
      var label;
      if (!h.alive) label = clip(heroLabel(h), 6) + ' DOWN';
      else label = clip(heroLabel(h), 6) + ' ' + (cmd ? orderCode(cmd) : 'NONE');
      var col = !h.alive ? COL.dim : (selected ? '#fff2b0' : COL.text);
      txt(g, clip(label, 12), LIST_X, y, col);
      if (selected) {
        var bob = Math.round(Math.sin(t * 6) * 0.8);
        drawCursorGlyph(g, LIST_PTR_X, y - 1 + bob, '#ffd35a');
      }
    }
  }

  function drawResolveList(g, d) {
    var B = d.battle;
    txt(g, 'ROUND ' + d.view.round, LIST_X, 169, COL.gold);
    for (var i = 0; i < B.heroes.length && i < 4; i++) {
      var y = 181 + i * 10;
      var h = B.heroes[i];
      var vh = d.view.heroes[i];
      var label;
      if (!h.alive && !(vh && vh.alive)) label = clip(heroLabel(h), 6) + ' DOWN';
      else label = clip(heroLabel(h), 6) + ' ' + orderCode(d.commands[i]);
      var col = (vh && vh.alive) ? COL.text : COL.dim;
      txt(g, clip(label, 12), LIST_X, y, col);
    }
    var bottom;
    if (d.autoMode) { bottom = 'AUTO - B: CANCEL'; txt(g, bottom, LIST_X, 226, COL.gold); }
    else if (d.autoNotice > 0) { txt(g, 'AUTO OFF', LIST_X, 226, COL.gold); }
    else { bottom = 'POTION X' + Math.max(0, d.view.items.potion || 0); txt(g, bottom, LIST_X, 226, COL.muted); }
  }

  function drawBand(g, d, t) {
    rect(g, 0, 144, W, 96, '#070f1f');
    box(g, 2, 144, 252, 96);
    txtShadow(g, d.msg1 || '', 10, 148, d.col1 || COL.text);
    txtShadow(g, d.msg2 || '', 10, 157, d.col2 || COL.text);
    rect(g, 7, 166, 242, 1, '#2b4166');

    if (d.phase === 'command') {
      if (d.stage === 'ability') drawAbilityList(g, d, t);
      else if (d.stage === 'item') drawItemList(g, d, t);
      else if (d.stage === 'review') drawReviewList(g, d, t);
      else drawMenuList(g, d, t);
    } else if (d.phase === 'resolve') {
      drawResolveList(g, d);
    } else {
      /* result: compact summary lines stay in the fixed left column */
      var r = d.result;
      if (r && r.status === 'victory') {
        txt(g, 'XP  +' + r.xp, LIST_X, 177, COL.gold);
        txt(g, 'GOLD +' + r.gold, LIST_X, 188, COL.gold);
      } else if (r) {
        txt(g, r.status === 'defeat' ? 'THE PARTY FELL.' : 'NO REWARDS.', LIST_X, 177, r.status === 'defeat' ? COL.red : COL.muted);
      }
    }

    rect(g, 111, 170, 1, 64, '#2b4166');
    /* fixed 2 x 2 numerical party status */
    drawPartyBlock(g, d, 115, 170, 0);
    drawPartyBlock(g, d, 184, 170, 1);
    drawPartyBlock(g, d, 115, 203, 2);
    drawPartyBlock(g, d, 184, 203, 3);
  }

  function drawConfirmModal(g, d) {
    if (!d || d.phase !== 'command' || d.stage !== 'confirm') return;
    var x = 44, y = 73, w = 168, h = 60;
    rect(g, x + 3, y + 3, w, h, '#03070f');
    box(g, x, y, w, h);
    txtShadow(g, 'ESCAPE THE BATTLE?', 56, 84, COL.gold);
    rect(g, 54, 96, 148, 1, '#3a5175');
    var noSel = d.confirmChoice === 0;
    txt(g, 'NO', 90, 107, noSel ? '#fff2b0' : '#9ea9bd');
    txt(g, 'YES', 146, 107, !noSel ? '#fff2b0' : '#9ea9bd');
    if (noSel) drawCursorGlyph(g, 80, 106, '#ffd35a');
    else drawCursorGlyph(g, 136, 106, '#ffd35a');
    txt(g, 'B: CANCEL', 90, 120, COL.muted);
  }

  function centerText(g, str, y, color) {
    str = String(str == null ? '' : str);
    var w = Math.max(0, str.length * 8 - 3);
    var x = Math.round((W - w) / 2);
    txtShadow(g, str, x, y, color);
  }
  function centerTextIn(g, str, cx, y, color) {
    str = String(str == null ? '' : str);
    var w = Math.max(0, str.length * 8 - 3);
    txtShadow(g, str, Math.round(cx - w / 2), y, color);
  }

  function drawResultModal(g, d, t) {
    if (!d || d.phase !== 'result') return;
    var r = d.result || { status: 'defeat', xp: 0, gold: 0, drop: null };
    var x = 36, y = 40, w = 184, h = 76;
    var cx = x + w / 2;
    rect(g, x + 3, y + 3, w, h, '#03070f');
    box(g, x, y, w, h);
    rect(g, x + 8, y + 22, w - 16, 1, '#3a5175');
    rect(g, x + 8, y + h - 22, w - 16, 1, '#3a5175');
    if (r.status === 'victory') {
      centerTextIn(g, 'VICTORY!', cx, y + 8, COL.gold);
      centerTextIn(g, 'XP +' + r.xp + '  GOLD +' + r.gold, cx, y + 29, COL.goldHi);
      var dropItem = r.drop ? catalogItems()[r.drop] : null;
      var dropLabel = dropItem ? dropItem.name : 'NONE';
      centerTextIn(g, 'DROP: ' + dropLabel, cx, y + 40, r.drop ? COL.cyan : COL.muted);
    } else if (r.status === 'defeat') {
      centerTextIn(g, 'DEFEAT...', cx, y + 8, COL.red);
      centerTextIn(g, 'THE PARTY HAS FALLEN.', cx, y + 31, COL.text);
      centerTextIn(g, 'RECOVER IN TOWN.', cx, y + 42, COL.muted);
    } else {
      centerTextIn(g, 'ESCAPED!', cx, y + 8, COL.gold);
      centerTextIn(g, 'THE PARTY SLIPS AWAY.', cx, y + 31, COL.text);
      centerTextIn(g, 'NO REWARDS.', cx, y + 42, COL.muted);
    }
    if (Math.floor(t * 2.4) % 2 === 0) centerTextIn(g, 'PRESS A TO CONTINUE', cx, y + 59, COL.gold);
  }

  function drawChargingMarks(g, d, t) {
    for (var i = 0; i < d.view.enemies.length; i++) {
      var ve = d.view.enemies[i];
      if (!ve || !ve.alive) continue;
      var pos = viewPos(d, 'enemy', i);
      if (ve.charging) {
        var top = pos.y - enemyTopFor(ve) - 18;
        if (Math.floor(t * 4) % 2 === 0) {
          rect(g, pos.x - 4, top - 1, 9, 10, '#0c1830');
          rect(g, pos.x - 5, top, 11, 1, '#ffd35a');
          rect(g, pos.x - 5, top + 8, 11, 1, '#ffd35a');
          txt(g, '!', pos.x - 3, top + 1, COL.gold);
        }
      }
      /* tiny status marks at the enemy's shoulder */
      var msz = enemyNativeSize(ve.id);
      var mx = pos.x + Math.round(msz.width * 0.34);
      var my = pos.y - Math.round(msz.height * 0.56);
      var mi = 0;
      if (ve.guard > 0) {
        miniShield(g, mx + mi * 5, my, '#7fd6f2', '#ffffff');
        mi++;
      }
      if (ve.poison > 0) {
        miniDot(g, mx + mi * 5, my + 1, '#c79cff');
        mi++;
      }
      if (ve.slow > 0) {
        miniDot(g, mx + mi * 5, my + 1, '#7fd6f2');
        mi++;
      }
    }
  }

  function wrapTalkLines(text, maxChars, maxLines) {
    var raw = String(text == null ? '' : text).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!raw) return [''];
    var words = raw.split(' ');
    var lines = [];
    var cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!cur) {
        while (w.length > maxChars) {
          lines.push(w.slice(0, maxChars));
          w = w.slice(maxChars);
          if (lines.length >= maxLines) break;
        }
        if (lines.length >= maxLines) break;
        cur = w;
      } else if (cur.length + 1 + w.length <= maxChars) {
        cur += ' ' + w;
      } else {
        lines.push(cur);
        cur = w;
        if (lines.length >= maxLines) break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (!lines.length) lines.push('');
    return lines;
  }

  function drawTalkFallback(g, line, speakerName, elapsed) {
    rect(g, 0, 144, W, 96, '#070f1f');
    box(g, 2, 144, 252, 96);
    var name = String(speakerName == null ? '' : speakerName);
    txtShadow(g, clip(name.toUpperCase(), 28), 10, 151, COL.gold);
    rect(g, 9, 162, 238, 1, '#2b4166');
    var lines = wrapTalkLines(line && line.text, 28, 5);
    for (var i = 0; i < lines.length; i++) {
      txtShadow(g, lines[i], 10, 168 + i * 10, COL.text);
    }
    var hint = 'A: CONTINUE';
    if (Math.floor((Number(elapsed) || 0) * 2.4) % 2 === 0) {
      txt(g, hint, 193, 227, COL.gold);
    }
  }

  function drawDialoguePanel(g, d) {
    var dl = d && d.dialogue;
    if (!dl || !dl.lines || !dl.lines.length) return;
    var idx = clamp(dl.index, 0, dl.lines.length - 1);
    var line = dl.lines[idx];
    var speakerName = speakerNameFor(d, line.speaker);
    var elapsed = Number(dl.t) || 0;
    var BT = root.BattleTalk;
    var drawn = false;
    if (BT && typeof BT.draw === 'function') {
      try {
        var result = BT.draw(g, line, speakerName, elapsed);
        drawn = (result !== false);
      } catch (err) {
        drawn = false;
      }
    }
    if (!drawn) drawTalkFallback(g, line, speakerName, elapsed);
  }

  function enemyDrawable(d, ve, index) {
    if (!ve) return false;
    if (d.finished) return false;
    if (ve.alive) return true;
    if (isBossId(ve.id)) {
      var bd = d.bossDeath;
      if (bd && bd.index === index && bd.id === ve.id) {
        if (bd.done && bd.finalDrawn) return false;
        return true;
      }
      return false;
    }
    var rec = normalDeaths(d)[index];
    if (rec && rec.id === ve.id) {
      if (rec.done && rec.finalDrawn) return false;
      return true;
    }
    return false;
  }

  function drawHeroArt(ctx, d, vh, index, hst, t) {
    var x = Math.round(hst.x);
    var y = Math.round(hst.y);
    var fx = ensureHeroFx(d)[index];
    var down = heroIsDown(vh);
    var state = fx && fx.state ? fx.state : (down ? 'down' : 'idle');
    if (down && state === 'idle') state = 'down';
    if (!down && state === 'down') state = 'revive';
    var elapsed;
    if (state === 'idle') elapsed = t;
    else if (state === 'down') elapsed = 0;
    else elapsed = fx ? fx.t : 0;
    var PFX = root.PartyFX;
    var pose = hst.pose;
    if (state === 'fall' || state === 'down' || state === 'revive') pose = 'down';
    else if (down) pose = 'down';
    else if (pose === 'down') pose = 'idle';
    var skipPartyIdle = state === 'idle' && pose && pose !== 'idle';
    if (!skipPartyIdle && PFX && typeof PFX.draw === 'function') {
      var handled = false;
      try {
        handled = PFX.draw(ctx, vh.id, x, y, state, elapsed) !== false;
      } catch (err) {
        handled = false;
      }
      if (handled) return;
    }
    if (root.Sanctuary && typeof root.Sanctuary.actor === 'function') {
      root.Sanctuary.actor(ctx, vh.id, x, y, pose);
    } else {
      drawFallbackHero(ctx, vh.id, x, y, pose);
    }
  }

  function drawFight(ctx, t) {
    var d = fight;
    if (!ctx || !d) return;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    var dt = 0;
    if (d.lastT === null || d.lastT === undefined) dt = 0;
    else if (t > d.lastT) dt = t - d.lastT;
    d.lastT = t;
    if (dt > 0.1) dt = 0.1;
    d.clock = t;
    d.drawCount = (d.drawCount || 0) + 1;
    d.inDraw = true;
    updateUI(d, dt);

    /* terrain backdrop for the map where the fight began */
    if (root.BattleScene && typeof root.BattleScene.draw === 'function') {
      root.BattleScene.draw(ctx, d.map, t);
    } else if (root.Sanctuary && typeof root.Sanctuary.draw === 'function') {
      root.Sanctuary.draw(ctx, t, false, 0);
    } else {
      rect(ctx, 0, 0, W, H, '#0c1830');
      rect(ctx, 0, 0, W, 144, '#152747');
    }

    var i;
    /* shadows under living / collapsing combatants */
    for (i = 0; i < d.view.enemies.length; i++) {
      var ve0 = d.view.enemies[i];
      if (!ve0 || !enemyDrawable(d, ve0, i)) continue;
      var ep0 = viewPos(d, 'enemy', i);
      var esz = enemyNativeSize(ve0.id);
      var shadowW = isBossId(ve0.id)
        ? Math.max(20, Math.round(esz.width * 0.52))
        : Math.max(16, Math.round(esz.width * 0.50));
      drawShadow(ctx, ep0.x, ep0.y, shadowW);
    }
    for (i = 0; i < d.view.heroes.length; i++) {
      var vh0 = d.view.heroes[i];
      if (!vh0) continue;
      var hp0 = viewPos(d, 'hero', i);
      drawShadow(ctx, hp0.x, hp0.y, 22);
    }

    /* enemies on the left, heroes on the right */
    for (i = 0; i < d.view.enemies.length; i++) {
      var ve = d.view.enemies[i];
      if (!ve || !enemyDrawable(d, ve, i)) continue;
      var est = actorRenderState(d, 'enemy', i, t);
      if (!est.visible) continue;
      drawEnemyArt(ctx, d, ve, i, est, t);
      if (!ve.alive) {
        if (isBossId(ve.id) && d.bossDeath && d.bossDeath.index === i && d.bossDeath.done) {
          d.bossDeath.finalDrawn = true;
        } else if (!isBossId(ve.id)) {
          var drec = normalDeaths(d)[i];
          if (drec && drec.id === ve.id && drec.done) drec.finalDrawn = true;
        }
      }
    }
    for (i = 0; i < d.view.heroes.length; i++) {
      var vh = d.view.heroes[i];
      if (!vh) continue;
      var hst = actorRenderState(d, 'hero', i, t);
      if (!hst.visible) continue;
      drawHeroArt(ctx, d, vh, i, hst, t);
    }

    drawWorldEffects(ctx, d, t);
    drawChargingMarks(ctx, d, t);
    drawTargetArrow(ctx, d, t);
    if (d.dialogue) {
      drawDialoguePanel(ctx, d);
    } else {
      drawBand(ctx, d, t);
      drawConfirmModal(ctx, d);
      drawResultModal(ctx, d, t);
    }
    d.inDraw = false;
  }

  /* ------------------------------------------------------------------ *
   *  Public API
   * ------------------------------------------------------------------ */
  function startFight(g, ids, finish) {
    if (!g || typeof g !== 'object') return null;
    if (typeof ids === 'function' && finish === undefined) {
      finish = ids;
      ids = [];
    }
    var B = createBattle(g, ids);
    var ui = makeUI(B, finish);
    fight = ui;
    return ui;
  }

  function inputFightPublic(key) {
    inputFight(key);
  }

  function drawFightPublic(ctx, t) {
    drawFight(ctx, t);
  }

  var AdventureFight = {
    start: startFight,
    input: inputFightPublic,
    draw: drawFightPublic,
    simulate: simulate
  };

  root.AdventureFight = AdventureFight;
  if (typeof module !== 'undefined' && module.exports) module.exports = AdventureFight;


})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
