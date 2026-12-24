/* Tower of Tides — full adventure campaign controller.
   Classic script. Uses the shared 256 x 240 picture and the shared
   RPG / WorldMap / Town / AdventureFight contracts. */
(function () {
  'use strict';

  var W = 256;
  var H = 240;
  var TS = 16;
  var SAVE_KEY = 'tot-adventure-v1';
  var STEP_TIME = 0.16;
  var TYPE_SPEED = 36;
  var BEAM_RAMP = 1.1;
  var BEAM_TOTAL = 2.2;

  var SPAWN = { x: 12, y: 24, facing: 'up' };
  var MAREN = { x: 12, y: 14 };
  var TOWER_DOOR = { x: 12, y: 5 };
  var FIELD_WORLD_W = 32 * TS;
  var FIELD_WORLD_H = 34 * TS;
  var VIEW_W = 256;
  var VIEW_H = 240;

  var DIRS = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 }
  };
  var KEY_DIRS = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right'
  };
  var STAGES = { arrive: true, accepted: true, return: true, done: true };
  var MAPS = { village: true, wild: true, f1: true, f2: true, f3: true, f4: true, f5: true };
  var TERRAIN = { wall: true, floor: true, woods: true, road: true };

  var HERO_VIS = {
    aldric: { name: 'ALDRIC', cls: 'WARRIOR', color: '#d94a3d', hi: '#ff8064', lo: '#8e2a2e' },
    mira: { name: 'MIRA', cls: 'MONK', color: '#4fbd68', hi: '#93e88f', lo: '#276c46' },
    orin: { name: 'ORIN', cls: 'MAGE', color: '#8f58e3', hi: '#c79cff', lo: '#512e8d' },
    rowan: { name: 'ROWAN', cls: 'ARCHER', color: '#eab040', hi: '#ffe58c', lo: '#966222' }
  };

  var ITEM_NAMES = {
    potion: 'POTION',
    greater: 'GREATER POTION',
    ether: 'ETHER',
    antidote: 'ANTIDOTE',
    leaf: 'PHOENIX LEAF'
  };

  var VILLAGE_DOORS = {
    '7,13': {
      kind: 'west',
      title: 'WEST HOUSE',
      options: [{ label: 'INN', kind: 'inn' }, { label: 'TEMPLE', kind: 'temple' }]
    },
    '17,13': {
      kind: 'east',
      title: 'EAST HOUSE',
      options: [{ label: 'SMITH', kind: 'smith' }, { label: 'SHOP', kind: 'shop' }]
    },
    '12,5': { kind: 'tower', title: 'TOWER', options: [] }
  };

  var NPC_DEFS = [
    { id: 'fisher', name: 'FISHER', x: 10, y: 20, facing: 'right', style: 'fisher', phase: 0.3 },
    { id: 'scholar', name: 'SCHOLAR', x: 13, y: 11, facing: 'down', style: 'scholar', phase: 1.7 },
    { id: 'traveler', name: 'TRAVELER', x: 8, y: 16, facing: 'right', style: 'traveler', phase: 2.9 },
    { id: 'tavern', name: 'TAVERN KEEPER', x: 15, y: 17, facing: 'down', style: 'tavern', phase: 4.1 }
  ];

  var canvas = document.getElementById('game');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (ctx) ctx.imageSmoothingEnabled = false;
  var stageEl = document.getElementById('stage');
  var controls = document.getElementById('touch-controls');

  /* Game state. g is the shared plain mutable contract object. */
  var g = null;
  var mode = 'title';
  var move = null;
  var stepFrame = 2;
  var dialogue = null;
  var lines = [];
  var speaker = '';
  var chars = 0;
  var choice = null;
  var titleChoice = 1;
  var hasSave = false;
  var saveProblem = null;
  var menuReturn = 'field';
  var townKind = null;
  var townToken = 0;
  var fightToken = 0;
  var activeFight = null;
  var lastReward = { xp: 0, gold: 0 };
  var tideReward = { xp: 0, gold: 0 };
  var doneLineIndex = 0;
  var wildCooldown = 4;
  var wildFightsLeft = 3;
  var beamElapsed = 0;
  var nowSec = 0;
  var lastNow = null;

  /* Mirrors FieldArt's internal follow camera so village NPCs stay anchored. */
  var fieldCam = { x: 0, y: 0, init: false, lastT: 0, lastFootX: 0, lastFootY: 0 };

  /* Input state. */
  var presses = [];
  var bufferedDir = null;
  var blockHeldMove = false;
  var pointerTokens = {};

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function toInt(v, min, max, def) {
    var n;
    if (v === null || v === undefined || v === '') n = def;
    else n = Number(v);
    if (!isFinite(n)) n = def;
    n = Math.floor(n);
    if (min !== null && n < min) n = min;
    if (max !== null && n > max) n = max;
    return n;
  }

  function fallbackNewGame() {
    return {
      map: 'village',
      x: 12,
      y: 24,
      facing: 'up',
      stage: 'arrive',
      flags: {},
      rng: 12345,
      gold: 0,
      xp: 0,
      level: 1,
      items: { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 },
      heroes: [
        { id: 'aldric', name: 'ALDRIC', hp: 40, maxHp: 40, mp: 0, maxMp: 0, str: 9, def: 8, mag: 1, agi: 3 },
        { id: 'mira', name: 'MIRA', hp: 30, maxHp: 30, mp: 20, maxMp: 20, str: 5, def: 4, mag: 8, agi: 6 },
        { id: 'orin', name: 'ORIN', hp: 20, maxHp: 20, mp: 30, maxMp: 30, str: 2, def: 2, mag: 10, agi: 5 },
        { id: 'rowan', name: 'ROWAN', hp: 28, maxHp: 28, mp: 0, maxMp: 0, str: 7, def: 4, mag: 2, agi: 9 }
      ]
    };
  }

  function freshGame() {
    var RPG = window.RPG;
    if (RPG && typeof RPG.newGame === 'function') {
      var made = RPG.newGame();
      if (made && typeof made === 'object') return made;
    }
    return fallbackNewGame();
  }

  function restorePartyFallback() {
    if (!g || !Array.isArray(g.heroes)) return;
    for (var i = 0; i < g.heroes.length; i++) {
      var h = g.heroes[i];
      if (!h) continue;
      h.hp = toInt(h.maxHp, 0, 9999, 1);
      h.mp = toInt(h.maxMp, 0, 9999, 0);
    }
  }

  function gainReward(xp, gold) {
    var gainedXp = toInt(xp, 0, 9999999, 0);
    var gainedGold = toInt(gold, 0, 9999999, 0);
    var RPG = window.RPG;
    if (RPG && typeof RPG.gain === 'function') {
      RPG.gain(g, gainedXp, gainedGold);
    } else {
      g.xp = toInt(g.xp, 0, 999999999, 0) + gainedXp;
      g.gold = toInt(g.gold, 0, 999999999, 0) + gainedGold;
    }
    return { xp: gainedXp, gold: gainedGold };
  }

  function addItem(key, qty) {
    if (!key) return;
    if (!g.items || typeof g.items !== 'object') g.items = {};
    g.items[key] = toInt(g.items[key], 0, 99, 0) + toInt(qty, 1, 99, 1);
  }

  function itemName(key) {
    return ITEM_NAMES[key] || String(key || 'ITEM').toUpperCase();
  }

  /* ------------------------------------------------------------------ *
   * Input plumbing
   * ------------------------------------------------------------------ */
  function releaseDir(id) {
    for (var i = 0; i < presses.length; i++) {
      if (presses[i].id === id) {
        presses.splice(i, 1);
        return;
      }
    }
  }

  function lastHeldDir() {
    return presses.length ? presses[presses.length - 1].dir : null;
  }

  function clearActiveButtons() {
    if (!controls) return;
    var active = controls.querySelectorAll('.tbtn.active');
    for (var i = 0; i < active.length; i++) active[i].classList.remove('active');
  }

  function clearPresses() {
    presses.length = 0;
    bufferedDir = null;
    blockHeldMove = true;
    clearActiveButtons();
  }

  function titleNavigate() {
    if (!hasSave) {
      titleChoice = 1;
      return;
    }
    titleChoice = titleChoice === 0 ? 1 : 0;
  }

  function pressDir(dir, id) {
    releaseDir(id);
    if (mode === 'fight') {
      fightInput(dir);
      return;
    }
    if (mode === 'town') {
      townInput(dir);
      return;
    }
    if (mode === 'title') {
      titleNavigate();
      return;
    }
    if (mode === 'choice') {
      choiceMove(dir);
      return;
    }
    if (mode === 'field') {
      presses.push({ id: id, dir: dir });
      blockHeldMove = false;
      bufferedDir = dir;
      if (!move) continueMovement();
      return;
    }
  }

  function keyCodeOf(e) {
    if (e.code) return e.code;
    var k = e.key;
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') return k;
    if (k === ' ' || k === 'Spacebar') return 'Space';
    if (k === 'Esc') return 'Escape';
    if (k === 'Enter') return 'Enter';
    if (k && k.length === 1) {
      var u = k.toUpperCase();
      if (u === 'W') return 'KeyW';
      if (u === 'A') return 'KeyA';
      if (u === 'S') return 'KeyS';
      if (u === 'D') return 'KeyD';
      if (u === 'E') return 'KeyE';
    }
    return k;
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var code = keyCodeOf(e);
    var dir = KEY_DIRS[code];
    if (dir) {
      e.preventDefault();
      if (e.repeat) return;
      pressDir(dir, 'key:' + code);
      return;
    }
    if (code === 'KeyE' || code === 'Space' || code === 'Spacebar') {
      e.preventDefault();
      if (e.repeat) return;
      confirmAction();
      return;
    }
    if (code === 'Escape' || code === 'Esc') {
      e.preventDefault();
      if (e.repeat) return;
      cancelAction();
      return;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      e.preventDefault();
      if (e.repeat) return;
      startAction();
    }
  }

  function onKeyUp(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var code = keyCodeOf(e);
    if (KEY_DIRS[code]) {
      e.preventDefault();
      releaseDir('key:' + code);
    } else if (code === 'KeyE' || code === 'Space' || code === 'Spacebar' || code === 'Escape' || code === 'Esc' || code === 'Enter' || code === 'NumpadEnter') {
      e.preventDefault();
    }
  }

  /* ------------------------------------------------------------------ *
   * Save data (new key only; earlier originals are left untouched)
   * ------------------------------------------------------------------ */
  function readJsonKey(key) {
    var raw = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (err2) {
      return null;
    }
  }

  function normalizeReward(raw) {
    if (!raw || typeof raw !== 'object') return null;
    return {
      xp: toInt(raw.xp, 0, 9999999, 0),
      gold: toInt(raw.gold, 0, 9999999, 0)
    };
  }

  function cloneData(v) {
    if (v === null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (err) { return null; }
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function isFiniteNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function isIntAtLeast(v, min) {
    return isFiniteNumber(v) && v === Math.floor(v) && v >= min;
  }

  function validSavedHero(h) {
    if (!isPlainObject(h)) return false;
    if (typeof h.id !== 'string' || !Object.prototype.hasOwnProperty.call(HERO_VIS, h.id)) return false;
    var nums = ['hp', 'maxHp', 'mp', 'maxMp', 'str', 'def', 'mag', 'agi'];
    for (var i = 0; i < nums.length; i++) {
      if (!isFiniteNumber(h[nums[i]])) return false;
    }
    if (h.maxHp < 1 || h.maxMp < 0) return false;
    if (h.hp < 0 || h.hp > h.maxHp) return false;
    if (h.mp < 0 || h.mp > h.maxMp) return false;
    return true;
  }

  function validSavePayload(d) {
    if (!isPlainObject(d)) return false;
    if (typeof d.map !== 'string' || !Object.prototype.hasOwnProperty.call(MAPS, d.map)) return false;
    if (!isIntAtLeast(d.x, 0) || !isIntAtLeast(d.y, 0)) return false;
    if (typeof d.facing !== 'string' || !Object.prototype.hasOwnProperty.call(DIRS, d.facing)) return false;
    if (typeof d.stage !== 'string' || !Object.prototype.hasOwnProperty.call(STAGES, d.stage)) return false;
    if (!isPlainObject(d.flags)) return false;
    if (!isFiniteNumber(d.rng) || d.rng < 0) return false;
    if (!isIntAtLeast(d.gold, 0) || !isIntAtLeast(d.xp, 0)) return false;
    if (!isIntAtLeast(d.level, 1) || d.level > 999) return false;
    if (!isPlainObject(d.items)) return false;
    var ik;
    for (ik in ITEM_NAMES) {
      if (!Object.prototype.hasOwnProperty.call(ITEM_NAMES, ik)) continue;
      if (!isIntAtLeast(d.items[ik], 0)) return false;
    }
    for (ik in d.items) {
      if (Object.prototype.hasOwnProperty.call(d.items, ik) && !isIntAtLeast(d.items[ik], 0)) return false;
    }
    if (!Array.isArray(d.heroes) || d.heroes.length !== 4) return false;
    var seen = {};
    for (var i = 0; i < d.heroes.length; i++) {
      var h = d.heroes[i];
      if (!validSavedHero(h) || seen[h.id]) return false;
      seen[h.id] = true;
    }
    if (!seen.aldric || !seen.mira || !seen.orin || !seen.rowan) return false;
    if (Object.prototype.hasOwnProperty.call(d, 'tideReward')) {
      if (!isPlainObject(d.tideReward) ||
          !isIntAtLeast(d.tideReward.xp, 0) || !isIntAtLeast(d.tideReward.gold, 0)) return false;
    }
    if (Object.prototype.hasOwnProperty.call(d, 'gear') && !isPlainObject(d.gear)) return false;
    return true;
  }

  function inspectSave() {
    var raw;
    try {
      raw = window.localStorage.getItem(SAVE_KEY);
    } catch (err) {
      return { status: 'none' };
    }
    if (raw === null || raw === undefined || raw === '') return { status: 'none' };
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err2) {
      return { status: 'invalid' };
    }
    if (!isPlainObject(parsed)) return { status: 'invalid' };
    if (!Object.prototype.hasOwnProperty.call(parsed, 'v')) return { status: 'invalid' };
    if (parsed.v !== 1) return { status: 'unsupported' };
    if (!validSavePayload(parsed)) return { status: 'invalid' };
    return { status: 'ok', data: parsed };
  }

  function normalizeHero(base, src) {
    if (!base) base = { id: '', name: 'HERO', hp: 1, maxHp: 1, mp: 0, maxMp: 0, str: 1, def: 1, mag: 1, agi: 1 };
    var out = {};
    var k;
    for (k in base) {
      if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = cloneData(base[k]);
    }
    if (src && typeof src === 'object') {
      for (k in src) {
        if (!Object.prototype.hasOwnProperty.call(src, k) || k === 'id') continue;
        var v = src[k];
        if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
        else if (typeof v === 'number' && isFinite(v)) out[k] = v;
        else if (v && typeof v === 'object') out[k] = cloneData(v);
      }
    }
    out.id = base.id;
    out.maxHp = toInt(out.maxHp, 1, 99999, base.maxHp || 1);
    out.maxMp = toInt(out.maxMp, 0, 99999, base.maxMp || 0);
    out.hp = toInt(out.hp, 0, out.maxHp, out.maxHp);
    out.mp = toInt(out.mp, 0, out.maxMp, out.maxMp);
    out.str = toInt(out.str, 0, 9999, base.str || 0);
    out.def = toInt(out.def, 0, 9999, base.def || 0);
    out.mag = toInt(out.mag, 0, 9999, base.mag || 0);
    out.agi = toInt(out.agi, 0, 9999, base.agi || 0);
    return out;
  }

  function spawnPoint(mapId, side) {
    var WM = window.WorldMap;
    if (WM && typeof WM.spawn === 'function') {
      try {
        var s = WM.spawn(mapId, side);
        if (s && isFinite(s.x) && isFinite(s.y)) {
          return { x: Math.floor(Number(s.x)), y: Math.floor(Number(s.y)) };
        }
      } catch (err) { /* fall through */ }
    }
    return { x: 1, y: 1 };
  }

  function villageBlocked(x, y, ignoreActors) {
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return true;
    if (x !== Math.floor(x) || y !== Math.floor(y)) return true;
    if (x < 0 || y < 0 || x >= 32 || y >= 34) return true;
    if (!ignoreActors) {
      if (x === MAREN.x && y === MAREN.y) return true;
      if (VILLAGE_DOORS[x + ',' + y]) return true;
      if (npcAt(x, y)) return true;
    }
    var FA = window.FieldArt;
    if (FA && typeof FA.walkable === 'function') {
      try {
        if (!FA.walkable(x, y)) return true;
      } catch (err) { /* ignore */ }
    }
    return false;
  }

  function normalizePosition(out) {
    if (out.map === 'village') {
      if (out.x !== Math.floor(out.x) || out.y !== Math.floor(out.y) || villageBlocked(out.x, out.y)) {
        out.x = SPAWN.x;
        out.y = SPAWN.y;
        out.facing = SPAWN.facing;
      }
      return;
    }
    var WM = window.WorldMap;
    var ok = out.x === Math.floor(out.x) && out.y === Math.floor(out.y);
    if (ok && WM && typeof WM.tile === 'function') {
      try {
        var t = WM.tile(out, out.x, out.y);
        if (!TERRAIN[t]) ok = false;
      } catch (err) { ok = false; }
    }
    if (!ok) {
      var sp = spawnPoint(out.map, 'south');
      out.x = sp.x;
      out.y = sp.y;
      out.facing = 'up';
    }
  }

  function normalizeSaveData(src) {
    if (!isPlainObject(src)) return null;
    var base = freshGame();
    var out = base;
    var k;

    out.map = MAPS[src.map] ? src.map : 'village';
    out.stage = STAGES[src.stage] ? src.stage : 'arrive';
    out.facing = DIRS[src.facing] ? src.facing : 'up';
    out.x = toInt(src.x, null, null, SPAWN.x);
    out.y = toInt(src.y, null, null, SPAWN.y);
    out.rng = (typeof src.rng === 'number' && isFinite(src.rng) && src.rng >= 0) ? src.rng : base.rng;
    out.gold = toInt(src.gold, 0, 999999999, toInt(base.gold, 0, 999999999, 0));
    out.xp = toInt(src.xp, 0, 999999999, toInt(base.xp, 0, 999999999, 0));
    out.level = toInt(src.level, 1, 999, toInt(base.level, 1, 999, 1));

    out.flags = {};
    if (src.flags && typeof src.flags === 'object') {
      for (k in src.flags) {
        if (!Object.prototype.hasOwnProperty.call(src.flags, k)) continue;
        var fv = src.flags[k];
        if (typeof fv === 'boolean' || typeof fv === 'number') out.flags[k] = fv;
        else if (typeof fv === 'string') out.flags[k] = fv;
      }
    }

    var baseItems = (base.items && typeof base.items === 'object') ? base.items : { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 };
    out.items = {};
    for (k in baseItems) {
      if (Object.prototype.hasOwnProperty.call(baseItems, k)) out.items[k] = toInt(baseItems[k], 0, 99, 0);
    }
    if (src.items && typeof src.items === 'object') {
      for (k in src.items) {
        if (!Object.prototype.hasOwnProperty.call(src.items, k)) continue;
        out.items[k] = toInt(src.items[k], 0, 99, toInt(out.items[k], 0, 99, 0));
      }
    }

    var baseHeroes = Array.isArray(base.heroes) ? base.heroes : fallbackNewGame().heroes;
    out.heroes = [];
    for (var i = 0; i < baseHeroes.length; i++) {
      var bh = baseHeroes[i];
      var saved = null;
      if (Array.isArray(src.heroes)) {
        for (var j = 0; j < src.heroes.length; j++) {
          if (src.heroes[j] && typeof src.heroes[j] === 'object' && src.heroes[j].id === bh.id) {
            saved = src.heroes[j];
            break;
          }
        }
        if (!saved && src.heroes[i] && typeof src.heroes[i] === 'object') saved = src.heroes[i];
      }
      out.heroes.push(normalizeHero(bh, saved));
    }

    var known = {
      v: true, map: true, x: true, y: true, facing: true, stage: true, flags: true,
      rng: true, gold: true, xp: true, level: true, items: true, heroes: true,
      tideReward: true
    };
    for (k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k) || known[k]) continue;
      var extra = src[k];
      if (extra === null || typeof extra !== 'object') {
        if (typeof extra === 'string' || typeof extra === 'boolean' || (typeof extra === 'number' && isFinite(extra))) {
          out[k] = extra;
        }
      } else {
        var copied = cloneData(extra);
        if (copied !== null) out[k] = copied;
      }
    }

    var savedReward = normalizeReward(src.tideReward);
    if (savedReward) out.tideReward = savedReward;

    normalizePosition(out);
    return out;
  }

  function readSave() {
    var info = inspectSave();
    if (info.status !== 'ok') return null;
    return normalizeSaveData(info.data);
  }

  function saveGame() {
    if (!g) return false;
    var data = { v: 1 };
    for (var k in g) {
      if (Object.prototype.hasOwnProperty.call(g, k)) data[k] = g[k];
    }
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      hasSave = true;
      saveProblem = null;
      return true;
    } catch (err) {
      return false;
    }
  }

  function saveIfStable() {
    if (!g) return;
    if (mode === 'field' || mode === 'dialogue' || mode === 'choice' ||
        mode === 'town' || mode === 'menu' || mode === 'reward') {
      saveGame();
    }
  }

  function refreshHasSave() {
    var info = inspectSave();
    var data = null;
    if (info.status === 'ok') data = normalizeSaveData(info.data);
    if (data) {
      hasSave = true;
      saveProblem = null;
      return data;
    }
    hasSave = false;
    titleChoice = 1;
    if (info.status === 'invalid' || (info.status === 'ok' && !data)) {
      saveProblem = { status: 'invalid' };
    } else if (info.status === 'unsupported') {
      saveProblem = { status: 'unsupported' };
    } else {
      saveProblem = null;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Dialogue
   * ------------------------------------------------------------------ */
  function pageTotal(page) {
    var n = 0;
    if (!page || !page.lines) return 0;
    for (var i = 0; i < page.lines.length; i++) n += String(page.lines[i]).length;
    return n;
  }

  function syncDialogueUI() {
    if (!dialogue) {
      lines = [];
      speaker = '';
      chars = 0;
      return;
    }
    var page = dialogue.pages[dialogue.index];
    lines = page.lines;
    speaker = page.speaker || '';
    chars = Math.floor(dialogue.chars);
    var total = pageTotal(page);
    if (chars > total) chars = total;
  }

  function beginDialogue(pages, closable, returnMode, onDone) {
    if (!Array.isArray(pages) || !pages.length) {
      if (onDone) onDone();
      return;
    }
    mode = 'dialogue';
    dialogue = {
      pages: pages,
      index: 0,
      chars: 0,
      closable: !!closable,
      returnMode: returnMode || 'field',
      onDone: onDone || null
    };
    syncDialogueUI();
    clearPresses();
  }

  function advanceDialogue() {
    if (!dialogue) return;
    var page = dialogue.pages[dialogue.index];
    var total = pageTotal(page);
    if (dialogue.chars < total) {
      dialogue.chars = total;
      syncDialogueUI();
      return;
    }
    if (dialogue.index + 1 < dialogue.pages.length) {
      dialogue.index += 1;
      dialogue.chars = 0;
      syncDialogueUI();
      return;
    }
    var done = dialogue.onDone;
    var ret = dialogue.returnMode || 'field';
    dialogue = null;
    syncDialogueUI();
    mode = ret;
    clearPresses();
    if (done) done();
  }

  function closeDialogue() {
    if (!dialogue || !dialogue.closable) return;
    var ret = dialogue.returnMode || 'field';
    dialogue = null;
    syncDialogueUI();
    mode = ret;
    clearPresses();
  }

  function updateDialogue(dt) {
    if (!dialogue) return;
    var page = dialogue.pages[dialogue.index];
    var total = pageTotal(page);
    if (dialogue.chars < total) {
      dialogue.chars = Math.min(total, dialogue.chars + TYPE_SPEED * dt);
      syncDialogueUI();
    }
  }

  /* ------------------------------------------------------------------ *
   * Simple choice window (west / east house doors)
   * ------------------------------------------------------------------ */
  function openChoice(title, options, onPick) {
    mode = 'choice';
    choice = {
      title: title || '',
      options: Array.isArray(options) ? options.slice() : [],
      index: 0,
      onPick: onPick || null
    };
    clearPresses();
  }

  function choiceMove(dir) {
    if (!choice || !choice.options.length) return;
    var n = choice.options.length;
    if (dir === 'up' || dir === 'left') choice.index = (choice.index + n - 1) % n;
    else if (dir === 'down' || dir === 'right') choice.index = (choice.index + 1) % n;
  }

  function choiceConfirm() {
    if (!choice || !choice.options.length) return;
    var c = choice;
    var opt = c.options[c.index];
    choice = null;
    mode = 'field';
    clearPresses();
    if (c.onPick && opt) c.onPick(opt);
  }

  function choiceCancel() {
    choice = null;
    mode = 'field';
    clearPresses();
  }

  function drawChoice() {
    if (!choice || !window.Pixel) return;
    var opts = choice.options || [];
    var bw = 136;
    var bh = 34 + opts.length * 14;
    var bx = Math.round((W - bw) / 2);
    var by = Math.round((H - bh) / 2);
    window.Pixel.box(ctx, bx, by, bw, bh);
    var title = String(choice.title || '').toUpperCase();
    window.Pixel.text(ctx, title, bx + Math.round((bw - title.length * 8) / 2), by + 8, '#ffd35a');
    for (var i = 0; i < opts.length; i++) {
      var y = by + 23 + i * 14;
      var label = String(opts[i].label || '').toUpperCase();
      if (i === choice.index) {
        window.Pixel.text(ctx, '>', bx + 12, y, '#ffd35a');
        window.Pixel.text(ctx, label, bx + 24, y, '#fff2b0');
      } else {
        window.Pixel.text(ctx, label, bx + 24, y, '#f4f0e2');
      }
    }
    var hint = 'A: OK  B: BACK';
    window.Pixel.text(ctx, hint, bx + Math.round((bw - hint.length * 8) / 2), by + bh - 12, '#8ea6c8');
  }

  /* ------------------------------------------------------------------ *
   * Objective reminder and menu state
   * ------------------------------------------------------------------ */
  function currentObjective() {
    if (!g) return 'PRESS START.';
    if (g.stage === 'arrive') return 'FIND MAREN IN DRIFTWOOD.';
    if (g.stage === 'accepted') {
      if (g.flags && g.flags.tidekeeper) return 'TOUCH THE CRYSTAL.';
      if (g.flags && g.flags.warden) return 'CLIMB TO THE CRYSTAL.';
      if (g.flags && g.flags.drain) return 'CLIMB THE TOWER. TRAIN.';
      return 'TAKE THE NORTH ROAD. TRAIN.';
    }
    if (g.stage === 'return') return 'RETURN TO MAREN IN VILLAGE.';
    return 'THE TIDE IS CALM. EXPLORE.';
  }

  function buildMenuParty() {
    if (!g || !Array.isArray(g.heroes)) return [];
    var out = [];
    for (var i = 0; i < g.heroes.length; i++) {
      var h = g.heroes[i];
      if (!h) continue;
      var vis = HERO_VIS[h.id] || { name: String(h.name || 'HERO').toUpperCase(), cls: 'ADVENTURER', color: '#8ea6c8', hi: '#cfe0f5', lo: '#40587c' };
      var maxHp = toInt(h.maxHp, 1, 99999, 1);
      var maxMp = toInt(h.maxMp, 0, 99999, 0);
      var hp = toInt(h.hp, 0, maxHp, maxHp);
      var mp = toInt(h.mp, 0, maxMp, maxMp);
      var hpBar = (maxHp > 0 && hp > 0) ? Math.max(1, Math.round(hp / maxHp * 8)) : 0;
      var mpBar = (maxMp > 0 && mp > 0) ? Math.max(1, Math.round(mp / maxMp * 6)) : 0;
      out.push({
        name: String(h.name || vis.name).toUpperCase(),
        cls: vis.cls,
        hp: hp + '/' + maxHp,
        mp: mp + '/' + maxMp,
        hpBar: hpBar,
        mpBar: mpBar,
        color: vis.color,
        hi: vis.hi,
        lo: vis.lo
      });
    }
    return out;
  }

  function buildUIState(overrideMode) {
    return {
      mode: overrideMode || mode,
      lines: lines,
      speaker: speaker,
      chars: chars,
      hasSave: hasSave,
      choice: titleChoice,
      objective: currentObjective(),
      party: buildMenuParty(),
      xp: g ? toInt(g.xp, 0, 999999999, 0) : 0,
      gold: g ? toInt(g.gold, 0, 999999999, 0) : 0,
      potions: (g && g.items) ? toInt(g.items.potion, 0, 99, 0) : 0,
      items: (g && g.items) ? g.items : {},
      level: g ? toInt(g.level, 1, 999, 1) : 1,
      reward: lastReward,
      stage: g ? g.stage : 'arrive',
      accepted: g ? g.stage !== 'arrive' : false
    };
  }

  /* ------------------------------------------------------------------ *
   * Village actors and interactions
   * ------------------------------------------------------------------ */
  function npcAt(x, y) {
    for (var i = 0; i < NPC_DEFS.length; i++) {
      if (NPC_DEFS[i].x === x && NPC_DEFS[i].y === y) return NPC_DEFS[i];
    }
    return null;
  }

  function doorAt(x, y) {
    return VILLAGE_DOORS[x + ',' + y] || null;
  }

  function talkMaren() {
    if (!g) return;
    if (g.stage === 'arrive') {
      beginDialogue([
        {
          speaker: 'Maren',
          lines: [
            'Three nights ago, the light',
            'went out. Each morning the',
            'sea comes a little closer.'
          ]
        },
        {
          speaker: 'Maren',
          lines: [
            'Take the north road.',
            'Wake the crystal before',
            'the next high tide.'
          ]
        },
        {
          speaker: 'Maren',
          lines: [
            'Clear fights to grow strong.',
            'The tower door lies north.',
            'Machines fear lightning.'
          ]
        }
      ], false, 'field', function () {
        g.stage = 'accepted';
        saveGame();
      });
      return;
    }

    if (g.stage === 'accepted') {
      var pages;
      if (g.flags && g.flags.tidekeeper) {
        pages = [{
          speaker: 'Maren',
          lines: [
            'The Tidekeeper has fallen.',
            'Touch the crystal atop',
            'the tower and wake it.'
          ]
        }];
      } else if (g.flags && g.flags.warden) {
        pages = [{
          speaker: 'Maren',
          lines: [
            'The Iron Warden is beaten.',
            'Climb to the crystal and',
            'wake it before high tide.'
          ]
        }];
      } else {
        pages = [{
          speaker: 'Maren',
          lines: [
            'Clear fights to grow strong.',
            'Take the tower door north.',
            'Machines fear lightning.'
          ]
        }];
      }
      beginDialogue(pages, true, 'field', null);
      return;
    }

    if (g.stage === 'return') {
      beginDialogue([
        {
          speaker: 'Maren',
          lines: [
            'You carry the light!',
            'We saw the golden beam reach',
            'all the way to the harbor.'
          ]
        },
        {
          speaker: 'Maren',
          lines: [
            'I had nearly given up hope.',
            'Rest now. Driftwood is safe,',
            'and the tide is turning.'
          ]
        }
      ], false, 'field', function () {
        g.stage = 'done';
        saveGame();
      });
      return;
    }

    var doneLines = [
      ['The lamp in every window', 'burns bright tonight. Rest', 'awhile, heroes.'],
      ['Even the gulls have come', 'back to the harbor. Listen!'],
      ['The sea is calm. The roads', 'are safe. Explore the isle', 'and help its people.']
    ];
    var pick = doneLines[doneLineIndex % doneLines.length];
    doneLineIndex++;
    beginDialogue([{ speaker: 'Maren', lines: pick }], true, 'field', null);
  }

  function talkNpc(npc) {
    if (!g || !npc) return;
    if (npc.id === 'tavern') {
      openTown('tavern');
      return;
    }
    if (npc.id === 'fisher') {
      if (g.flags && g.flags.pet && !g.flags.petReturned) {
        g.flags.petReturned = true;
        addItem('greater', 1);
        gainReward(10, 30);
        saveGame();
        beginDialogue([{
          speaker: 'Fisher',
          lines: [
            'You found my little cat!',
            'Thank you. Take this',
            'GREATER POTION and 30 gold.'
          ]
        }], true, 'field', null);
        return;
      }
      if (g.flags && g.flags.petReturned) {
        beginDialogue([{
          speaker: 'Fisher',
          lines: [
            'The harbor cat naps nearby.',
            'The sea is calm. What a',
            'fine day to mend nets.'
          ]
        }], true, 'field', null);
        return;
      }
      beginDialogue([{
        speaker: 'Fisher',
        lines: [
          'My little cat ran off to',
          'the Eastern Beach in the',
          'woods. Please send her home.'
        ]
      }], true, 'field', null);
      return;
    }
    if (npc.id === 'scholar') {
      if (g.stage === 'return' || g.stage === 'done') {
        beginDialogue([{
          speaker: 'Scholar',
          lines: [
            'The crystal light reaches',
            'even the harbor. A hundred',
            'years of peace begin again.'
          ]
        }], true, 'field', null);
        return;
      }
      beginDialogue([{
        speaker: 'Scholar',
        lines: [
          'Beyond the tower door lie',
          'the Whispering Woods.',
          'Clear fights there to grow',
          'strong. They fear lightning.'
        ]
      }], true, 'field', null);
      return;
    }
    if (npc.id === 'traveler') {
      beginDialogue([{
        speaker: 'Traveler',
        lines: [
          'The west house keeps the inn',
          'and temple. The east house',
          'holds smith and shop.',
          'A woods shrine needs a gift.'
        ]
      }], true, 'field', null);
      return;
    }
  }

  function openVillageDoor(door) {
    if (!door) return;
    if (door.kind === 'tower') {
      transitionTo('wild', 'south', 'up');
      return;
    }
    openChoice(door.title, door.options, function (opt) {
      openTown(opt.kind);
    });
  }

  function talkTargetAt(x, y) {
    if (!g || g.map !== 'village') return false;
    if (x === MAREN.x && y === MAREN.y) {
      talkMaren();
      return true;
    }
    var npc = npcAt(x, y);
    if (npc) {
      talkNpc(npc);
      return true;
    }
    var door = doorAt(x, y);
    if (door) {
      openVillageDoor(door);
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * Town / menu delegation
   * ------------------------------------------------------------------ */
  function fallbackTown(kind) {
    if (kind === 'menu') {
      mode = 'menu';
      menuReturn = 'field';
      clearPresses();
      return;
    }
    mode = 'field';
    clearPresses();
    if (kind === 'inn') {
      var RPGi = window.RPG;
      if (RPGi && typeof RPGi.rest === 'function') RPGi.rest(g); else restorePartyFallback();
      saveGame();
      beginDialogue([{
        speaker: '',
        lines: ['You rest at the inn.', 'HP and MP fully restored.']
      }], true, 'field', null);
      return;
    }
    if (kind === 'temple') {
      var RPGt = window.RPG;
      if (RPGt && typeof RPGt.rest === 'function') RPGt.rest(g); else restorePartyFallback();
      saveGame();
      beginDialogue([{
        speaker: '',
        lines: ['The temple blesses you all.', 'The fallen rise again.']
      }], true, 'field', null);
      return;
    }
    if (kind === 'tavern') {
      beginDialogue([{
        speaker: '',
        lines: ['The tavern is quiet tonight.', 'Rumors say the Warden', 'fears lightning most of all.']
      }], true, 'field', null);
      return;
    }
    if (kind === 'smith') {
      beginDialogue([{
        speaker: '',
        lines: ['The smith is at the forge.', 'Come back after next tide.']
      }], true, 'field', null);
      return;
    }
    beginDialogue([{
      speaker: '',
      lines: ['The shop shelves are bare', 'until the next supply boat.']
    }], true, 'field', null);
  }

  function openTown(kind) {
    if (!g) return;
    var T = window.Town;
    if (!T || typeof T.open !== 'function') {
      fallbackTown(kind);
      return;
    }
    mode = 'town';
    townKind = kind;
    menuReturn = 'field';
    clearPresses();
    saveGame();
    var token = ++townToken;
    var finished = false;
    function close() {
      if (finished) return;
      finished = true;
      if (token !== townToken) return;
      townToken++;
      if (mode === 'town') {
        mode = 'field';
        townKind = null;
        move = null;
        bufferedDir = null;
        clearPresses();
        saveGame();
      }
    }
    try {
      T.open(g, kind, close);
    } catch (err) {
      if (token === townToken) {
        finished = true;
        townToken++;
        mode = 'field';
        townKind = null;
        fallbackTown(kind);
      }
    }
  }

  function townInput(key) {
    if (mode !== 'town') return;
    var T = window.Town;
    if (T && typeof T.input === 'function') {
      try { T.input(key); } catch (err) { /* ignore */ }
      return;
    }
    if (key === 'b' || key === 'start') {
      if (mode === 'town') {
        townToken++;
        mode = 'field';
        townKind = null;
        clearPresses();
        saveGame();
      }
    }
  }

  function openMenu() {
    if (!g) return;
    openTown('menu');
  }

  function closeFallbackMenu() {
    if (mode !== 'menu') return;
    mode = menuReturn || 'field';
    clearPresses();
    saveGame();
  }

  /* ------------------------------------------------------------------ *
   * World map helpers and transitions
   * ------------------------------------------------------------------ */
  function eventActionAt(mapG, x, y) {
    var WM = window.WorldMap;
    if (!WM || typeof WM.events !== 'function') return null;
    var list;
    try { list = WM.events(mapG); } catch (err) { return null; }
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e && e.x === x && e.y === y && typeof e.action === 'string') return e.action;
    }
    return null;
  }

  function eventDone(action) {
    if (!g || typeof action !== 'string') return false;
    if (action.indexOf('chest:') === 0) return !!g.flags[action.slice(6)];
    if (action.indexOf('fight:') === 0) {
      var parts = action.split(':');
      return !!(parts[1] && g.flags[parts[1]]);
    }
    if (action === 'drain') return !!g.flags.drain;
    if (action === 'pet') return !!g.flags.pet;
    if (action === 'offering') return !!g.flags.offering;
    if (action === 'shrine') return !!g.flags.shrine;
    return false;
  }

  function actionAt(x, y) {
    if (!g) return null;
    var WM = window.WorldMap;
    if (WM && typeof WM.tile === 'function') {
      var t;
      try { t = WM.tile(g, x, y); } catch (err) { t = null; }
      if (t && !TERRAIN[t]) return String(t);
      if (t === 'wall') return null;
    }
    var ev = eventActionAt(g, x, y);
    if (ev && !eventDone(ev)) return ev;
    return null;
  }

  function terrainAt(x, y) {
    var WM = window.WorldMap;
    if (!WM || typeof WM.tile !== 'function') return 'wall';
    var t;
    try { t = WM.tile(g, x, y); } catch (err) { return 'wall'; }
    return TERRAIN[t] ? t : 'wall';
  }

  function resetWildState() {
    wildCooldown = 4;
    wildFightsLeft = 3;
  }

  function transitionTo(mapId, side, facing) {
    if (!g) return;
    var sp = spawnPoint(mapId, side);
    g.map = mapId;
    g.x = sp.x;
    g.y = sp.y;
    g.facing = DIRS[facing] ? facing : 'up';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    clearPresses();
    saveGame();
  }

  function goExit(dir) {
    if (!g) return;
    if (dir === 'north') {
      if (g.map === 'wild') { transitionTo('f1', 'south', 'up'); return; }
      if (g.map === 'f1') { transitionTo('f2', 'south', 'up'); return; }
      if (g.map === 'f2') {
        if (!g.flags.drain) {
          beginDialogue([{
            speaker: '',
            lines: ['The north path is flooded.', 'Find the drain switch.']
          }], true, 'field', null);
          return;
        }
        transitionTo('f3', 'south', 'up');
        return;
      }
      if (g.map === 'f3') {
        if (!g.flags.warden) {
          beginDialogue([{
            speaker: '',
            lines: ['Iron Warden bars the way.', 'Defeat it to climb higher.']
          }], true, 'field', null);
          return;
        }
        transitionTo('f4', 'south', 'up');
        return;
      }
      if (g.map === 'f4') { transitionTo('f5', 'south', 'up'); return; }
      return;
    }
    if (dir === 'south') {
      if (g.map === 'wild') {
        g.map = 'village';
        g.x = 12;
        g.y = 6;
        g.facing = 'down';
        move = null;
        stepFrame = 2;
        bufferedDir = null;
        resetWildState();
        clearPresses();
        saveGame();
        return;
      }
      if (g.map === 'f1') { transitionTo('wild', 'north', 'down'); return; }
      if (g.map === 'f2') { transitionTo('f1', 'north', 'down'); return; }
      if (g.map === 'f3') { transitionTo('f2', 'north', 'down'); return; }
      if (g.map === 'f4') { transitionTo('f3', 'north', 'down'); return; }
      if (g.map === 'f5') { transitionTo('f4', 'north', 'down'); return; }
    }
  }

  /* ------------------------------------------------------------------ *
   * Chests, switches, fountain, optional quests, crystal
   * ------------------------------------------------------------------ */
  function chestReward(uid) {
    var s = String(uid || '').toLowerCase();
    if (s.indexOf('greater') >= 0) return { item: 'greater', qty: 1, gold: 0 };
    if (s.indexOf('ether') >= 0) return { item: 'ether', qty: 1, gold: 0 };
    if (s.indexOf('antidote') >= 0) return { item: 'antidote', qty: 1, gold: 0 };
    if (s.indexOf('leaf') >= 0 || s.indexOf('phoenix') >= 0) return { item: 'leaf', qty: 1, gold: 0 };
    if (s.indexOf('potion') >= 0) return { item: 'potion', qty: 1, gold: 0 };
    if (s.indexOf('gold') >= 0 || s.indexOf('coin') >= 0) return { item: null, qty: 0, gold: 30 };
    var table = {
      f1: { item: 'potion', qty: 1, gold: 0 },
      f2: { item: 'ether', qty: 1, gold: 0 },
      f3: { item: 'antidote', qty: 1, gold: 0 },
      f4: { item: 'greater', qty: 1, gold: 0 },
      f5: { item: 'leaf', qty: 1, gold: 0 },
      wild: { item: null, qty: 0, gold: 25 }
    };
    var base = table[g.map] || { item: 'potion', qty: 1, gold: 0 };
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
    if (h % 3 === 0) return { item: null, qty: 0, gold: 20 + (h % 4) * 10 };
    if (h % 3 === 1) return { item: base.item || 'potion', qty: 1, gold: 0 };
    var alt = { f1: 'antidote', f2: 'potion', f3: 'ether', f4: 'leaf', f5: 'greater', wild: 'potion' }[g.map] || 'potion';
    return { item: alt, qty: 1, gold: 0 };
  }

  function openChest(uid) {
    if (!g || !uid) return;
    if (g.flags[uid]) return;
    g.flags[uid] = true;
    var reward = chestReward(uid);
    var msg = ['You open the chest.'];
    if (reward.item && reward.qty > 0) {
      addItem(reward.item, reward.qty);
      msg.push('Found ' + itemName(reward.item) + '!');
    }
    if (reward.gold > 0) {
      gainReward(0, reward.gold);
      msg.push('Found ' + reward.gold + ' gold!');
    }
    if (msg.length === 1) msg.push('It is empty.');
    saveGame();
    beginDialogue([{ speaker: '', lines: msg }], true, 'field', null);
  }

  function useDrain() {
    if (!g) return;
    if (g.flags.drain) {
      beginDialogue([{ speaker: '', lines: ['The drain is already open.'] }], true, 'field', null);
      return;
    }
    g.flags.drain = true;
    saveGame();
    beginDialogue([{
      speaker: '',
      lines: ['You pull the old switch.', 'Water drains from the', 'north passage.']
    }], true, 'field', null);
  }

  function useFountain() {
    if (!g) return;
    var RPG = window.RPG;
    if (RPG && typeof RPG.rest === 'function') RPG.rest(g); else restorePartyFallback();
    saveGame();
    beginDialogue([{
      speaker: '',
      lines: ['The clear water sparkles.', 'Your party is restored.']
    }], true, 'field', null);
  }

  function useCrystal() {
    if (!g) return;
    if (!g.flags.tidekeeper) {
      beginDialogue([{
        speaker: '',
        lines: ['The dark crystal is sealed.', 'The Tidekeeper guards it.']
      }], true, 'field', null);
      return;
    }
    if (g.stage === 'return' || g.stage === 'done') {
      beginDialogue([{
        speaker: 'Orin',
        lines: [
          'The crystal sings again.',
          'Softly, like the tide heard',
          'from a warm room.'
        ]
      }], true, 'field', null);
      return;
    }
    startCrystalSequence();
  }

  function findPet() {
    if (!g) return;
    if (g.flags.pet) {
      beginDialogue([{ speaker: '', lines: ['The little cat has already', 'gone home to the harbor.'] }], true, 'field', null);
      return;
    }
    g.flags.pet = true;
    saveGame();
    beginDialogue([{
      speaker: '',
      lines: ['A scruffy harbor cat purrs.', 'She follows you home.']
    }], true, 'field', null);
  }

  function takeOffering() {
    if (!g) return;
    if (g.flags.shrine) {
      beginDialogue([{ speaker: '', lines: ['The offering has already', 'been given at the shrine.'] }], true, 'field', null);
      return;
    }
    if (g.flags.offering) {
      beginDialogue([{ speaker: '', lines: ['The offering bowl is empty.'] }], true, 'field', null);
      return;
    }
    g.flags.offering = true;
    saveGame();
    beginDialogue([{
      speaker: '',
      lines: ['You take the herb offering.', 'The old shrine lies deeper', 'in the woods.']
    }], true, 'field', null);
  }

  function useShrine() {
    if (!g) return;
    if (g.flags.shrine) {
      beginDialogue([{ speaker: '', lines: ['The shrine glows warmly.'] }], true, 'field', null);
      return;
    }
    if (!g.flags.offering) {
      beginDialogue([{
        speaker: '',
        lines: ['The old shrine waits for an', 'offering from the woods.']
      }], true, 'field', null);
      return;
    }
    g.flags.shrine = true;
    addItem('greater', 1);
    gainReward(15, 25);
    saveGame();
    beginDialogue([{
      speaker: '',
      lines: [
        'You lay the herbs on stone.',
        'A warm blessing fills you.',
        'Got GREATER POTION +25 GOLD!'
      ]
    }], true, 'field', null);
  }

  function startCrystalSequence() {
    if (!g) return;
    g.stage = 'return';
    if (!g.flags || typeof g.flags !== 'object') g.flags = {};
    g.flags.crystalRestored = true;
    g.map = 'village';
    g.x = SPAWN.x;
    g.y = SPAWN.y;
    g.facing = SPAWN.facing;
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    var summary = normalizeReward(g.tideReward) || normalizeReward(tideReward) || { xp: 0, gold: 0 };
    tideReward = summary;
    g.tideReward = { xp: summary.xp, gold: summary.gold };
    lastReward = { xp: summary.xp, gold: summary.gold };
    saveGame();
    mode = 'beam';
    beamElapsed = 0;
    clearPresses();
  }

  function beamStrength() {
    var p = beamElapsed / BEAM_RAMP;
    if (!isFinite(p) || p < 0) p = 0;
    if (p > 1) p = 1;
    return p;
  }

  function skipBeam() {
    if (mode !== 'beam') return;
    if (beamElapsed < 0.5) return;
    enterReward();
  }

  function enterReward() {
    if (mode !== 'beam') return;
    mode = 'reward';
    clearPresses();
    saveGame();
  }

  function closeReward() {
    if (mode !== 'reward') return;
    mode = 'field';
    clearPresses();
    saveGame();
  }

  /* ------------------------------------------------------------------ *
   * Battles
   * ------------------------------------------------------------------ */
  function fightInput(key) {
    if (mode !== 'fight') return;
    var AF = window.AdventureFight;
    if (AF && typeof AF.input === 'function') {
      try { AF.input(key); } catch (err) { /* ignore */ }
    }
  }

  function startFight(ids, uid) {
    if (!g || !Array.isArray(ids) || !ids.length) return;
    if (uid && g.flags[uid]) return;
    var AF = window.AdventureFight;
    if (!AF || typeof AF.start !== 'function') {
      beginDialogue([{
        speaker: '',
        lines: ['A fight stirs, but the', 'battle engine is missing.']
      }], true, 'field', null);
      return;
    }
    var clean = [];
    for (var i = 0; i < ids.length && clean.length < 3; i++) {
      if (!ids[i]) continue;
      var enemyId = String(ids[i]).trim();
      if (enemyId) clean.push(enemyId);
    }
    if (!clean.length) return;

    mode = 'fight';
    townToken++;
    var token = ++fightToken;
    var session = { token: token, uid: uid || null, ids: clean.slice() };
    activeFight = session;
    var called = false;
    clearPresses();
    try {
      AF.start(g, clean.slice(), function (result) {
        if (called) return;
        called = true;
        if (token !== fightToken) return;
        resolveFight(session, result || {});
      });
    } catch (err) {
      if (token === fightToken) {
        fightToken++;
        activeFight = null;
        mode = 'field';
        clearPresses();
        beginDialogue([{
          speaker: '',
          lines: ['The battle could not begin.']
        }], true, 'field', null);
      }
    }
  }

  function resolveFight(session, result) {
    if (!g || !session) return;
    fightToken++;
    activeFight = null;
    mode = 'field';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    clearPresses();

    var status = result.status;
    if (status !== 'victory' && status !== 'escaped' && status !== 'defeat') status = 'defeat';

    if (status === 'victory') {
      var uid = session.uid;
      var apply = true;
      if (uid) {
        if (g.flags[uid]) apply = false;
        else g.flags[uid] = true;
      }
      if (apply) {
        var reward = gainReward(result.xp, result.gold);
        if (result.drop) addItem(String(result.drop), 1);
        lastReward = reward;
        if (uid === 'tidekeeper') {
          tideReward = { xp: reward.xp, gold: reward.gold };
          g.tideReward = { xp: reward.xp, gold: reward.gold };
        }
      }
      saveGame();
      return;
    }

    if (status === 'escaped') {
      saveGame();
      return;
    }

    /* Defeat: return to Driftwood, restored, with zero gold still welcome. */
    var RPG = window.RPG;
    if (RPG && typeof RPG.rest === 'function') RPG.rest(g); else restorePartyFallback();
    var wasArrive = g.stage === 'arrive';
    g.map = 'village';
    g.x = 12;
    g.y = 15;
    g.facing = 'up';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    if (wasArrive) g.stage = 'accepted';
    saveGame();
    beginDialogue([
      {
        speaker: 'Maren',
        lines: [
          'Easy now. You are safe.',
          'Rest, then try the tower',
          'again.'
        ]
      },
      {
        speaker: 'Maren',
        lines: [
          'Clear fights to grow',
          'stronger. Machines fear',
          'lightning.'
        ]
      }
    ], true, 'field', function () {
      saveGame();
    });
  }

  function checkWildEncounter() {
    if (!g || g.map !== 'wild') return false;
    if (wildFightsLeft <= 0) return false;
    if (wildCooldown > 0) {
      wildCooldown--;
      return false;
    }
    var WM = window.WorldMap;
    if (!WM || typeof WM.tile !== 'function') return false;
    var tile;
    try { tile = WM.tile(g, g.x, g.y); } catch (err) { return false; }
    if (tile !== 'woods') return false;
    var RPG = window.RPG;
    if (!RPG || typeof RPG.random !== 'function') return false;
    var roll = RPG.random(g);
    if (!(roll < 0.25)) return false;

    var pools = [
      ['slime'],
      ['slime', 'rat'],
      ['rat', 'bat'],
      ['bat'],
      ['slime', 'bat'],
      ['rat'],
      ['rat', 'slime', 'bat']
    ];
    var lvl = toInt(g.level, 1, 999, 1);
    if (lvl >= 3) {
      pools.push(['thorn']);
      pools.push(['blue']);
      pools.push(['thorn', 'slime']);
    }
    if (lvl >= 5) pools.push(['bear']);
    var pick = pools[Math.floor(RPG.random(g) * pools.length)];
    if (!pick || !pick.length) pick = ['slime'];

    wildFightsLeft--;
    wildCooldown = 4;
    startFight(pick.slice(), null);
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Field movement and actions
   * ------------------------------------------------------------------ */
  function triggerAction(action) {
    if (!g || typeof action !== 'string') return;
    if (action === 'south' || action === 'north') {
      goExit(action);
      return;
    }
    if (action.indexOf('chest:') === 0) {
      openChest(action.slice(6));
      return;
    }
    if (action.indexOf('fight:') === 0) {
      var parts = action.split(':');
      var uid = parts[1] || '';
      var idsStr = parts[2] || '';
      if (!uid) return;
      if (g.flags[uid]) return;
      startFight(idsStr.split(','), uid);
      return;
    }
    if (action === 'drain') { useDrain(); return; }
    if (action === 'fountain') { useFountain(); return; }
    if (action === 'crystal') { useCrystal(); return; }
    if (action === 'pet') { findPet(); return; }
    if (action === 'offering') { takeOffering(); return; }
    if (action === 'shrine') { useShrine(); return; }
  }

  function startStep(nx, ny, dir) {
    stepFrame = stepFrame === 1 ? 2 : 1;
    move = {
      fx: g.x,
      fy: g.y,
      tx: nx,
      ty: ny,
      dir: dir,
      elapsed: 0,
      dur: STEP_TIME
    };
  }

  function tryStartMove(dir) {
    if (mode !== 'field' || move || !g) return;
    g.facing = dir;
    var d = DIRS[dir];
    var nx = g.x + d.dx;
    var ny = g.y + d.dy;

    if (g.map === 'village') {
      if (talkTargetAt(nx, ny)) return;
      if (villageBlocked(nx, ny, true)) return;
      startStep(nx, ny, dir);
      return;
    }

    var act = actionAt(nx, ny);
    if (act) {
      triggerAction(act);
      return;
    }
    if (terrainAt(nx, ny) === 'wall') return;
    startStep(nx, ny, dir);
  }

  function continueMovement() {
    if (mode !== 'field' || move || !g) return;
    var dir = bufferedDir;
    bufferedDir = null;
    if (!dir) {
      if (blockHeldMove) return;
      dir = lastHeldDir();
      if (!dir) return;
    }
    tryStartMove(dir);
  }

  function fieldInteract() {
    if (mode !== 'field' || move || !g) return;
    var d = DIRS[g.facing];
    if (!d) return;
    var tx = g.x + d.dx;
    var ty = g.y + d.dy;
    if (g.map === 'village') {
      talkTargetAt(tx, ty);
      return;
    }
    var act = actionAt(tx, ty);
    if (act) triggerAction(act);
  }

  function updateField(dt) {
    if (!move || !g) return;
    move.elapsed += dt;
    if (move.elapsed < move.dur) return;
    var m = move;
    move = null;
    g.x = m.tx;
    g.y = m.ty;
    g.facing = m.dir;
    saveGame();
    if (g.map === 'wild' && checkWildEncounter()) return;
    if (mode === 'field' && !move) continueMovement();
  }

  /* ------------------------------------------------------------------ *
   * Actions from confirm / cancel / start buttons
   * ------------------------------------------------------------------ */
  function confirmAction() {
    if (mode === 'title') { titleConfirm(); return; }
    if (mode === 'confirm') { startNewGame(); return; }
    if (mode === 'dialogue') { advanceDialogue(); return; }
    if (mode === 'field') { fieldInteract(); return; }
    if (mode === 'choice') { choiceConfirm(); return; }
    if (mode === 'town') { townInput('a'); return; }
    if (mode === 'fight') { fightInput('a'); return; }
    if (mode === 'beam') { skipBeam(); return; }
    if (mode === 'reward') { closeReward(); return; }
  }

  function cancelAction() {
    if (mode === 'confirm') {
      mode = 'title';
      titleChoice = 1;
      clearPresses();
      return;
    }
    if (mode === 'dialogue') { closeDialogue(); return; }
    if (mode === 'choice') { choiceCancel(); return; }
    if (mode === 'town') { townInput('b'); return; }
    if (mode === 'fight') { fightInput('b'); return; }
    if (mode === 'menu') { closeFallbackMenu(); return; }
    if (mode === 'beam') { skipBeam(); return; }
    if (mode === 'reward') { closeReward(); return; }
  }

  function startAction() {
    if (mode === 'title') { titleConfirm(); return; }
    if (mode === 'confirm') return;
    if (mode === 'field') { openMenu(); return; }
    if (mode === 'menu') { closeFallbackMenu(); return; }
    if (mode === 'town') { townInput('start'); return; }
    if (mode === 'fight') { fightInput('start'); return; }
    if (mode === 'beam') { skipBeam(); return; }
    if (mode === 'reward') { closeReward(); return; }
  }

  /* ------------------------------------------------------------------ *
   * New game, continue and overwrite confirmation
   * ------------------------------------------------------------------ */
  function titleConfirm() {
    refreshHasSave();
    if (hasSave && titleChoice === 0) {
      continueGame();
      return;
    }
    if (!hasSave && !saveProblem) {
      startNewGame();
      return;
    }
    mode = 'confirm';
    clearPresses();
  }

  function startNewGame() {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch (err) { /* storage may be unavailable */ }
    g = freshGame();
    lastReward = { xp: 0, gold: 0 };
    tideReward = { xp: 0, gold: 0 };
    doneLineIndex = 0;
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    beamElapsed = 0;
    dialogue = null;
    choice = null;
    activeFight = null;
    townKind = null;
    syncDialogueUI();
    clearPresses();
    saveGame();
    beginDialogue([
      { speaker: 'Rowan', lines: ["The beacon's dark."] },
      { speaker: 'Rowan', lines: ["Let's find the elder."] }
    ], false, 'field', function () {
      saveGame();
    });
  }

  function continueGame() {
    var data = readSave();
    if (!data) {
      refreshHasSave();
      return false;
    }
    g = data;
    lastReward = { xp: 0, gold: 0 };
    tideReward = normalizeReward(g.tideReward) || { xp: 0, gold: 0 };
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    resetWildState();
    beamElapsed = 0;
    dialogue = null;
    choice = null;
    activeFight = null;
    townKind = null;
    syncDialogueUI();
    mode = 'field';
    clearPresses();
    hasSave = true;
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Update and village NPC rendering
   * ------------------------------------------------------------------ */
  function update(dt) {
    if (dialogue) updateDialogue(dt);
    if (mode === 'field') updateField(dt);
    else if (mode === 'beam') {
      beamElapsed += dt;
      if (beamElapsed >= BEAM_TOTAL) enterReward();
    }
  }

  function visualPosition() {
    if (!g) return { x: SPAWN.x, y: SPAWN.y };
    if (!move) return { x: g.x, y: g.y };
    var p = move.elapsed / move.dur;
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    return {
      x: move.fx + (move.tx - move.fx) * p,
      y: move.fy + (move.ty - move.fy) * p
    };
  }

  function updateFieldCamera(x, y, t) {
    var footX = (x + 0.5) * TS;
    var footY = (y + 0.5) * TS;
    var tx = clamp(footX - 128, 0, FIELD_WORLD_W - VIEW_W);
    var ty = clamp(footY - 132, 0, FIELD_WORLD_H - VIEW_H);
    if (!fieldCam.init || t < fieldCam.lastT || (t - fieldCam.lastT) > 0.22 ||
        Math.abs(footX - fieldCam.lastFootX) > 96 || Math.abs(footY - fieldCam.lastFootY) > 96) {
      fieldCam.x = tx;
      fieldCam.y = ty;
      fieldCam.init = true;
    } else {
      var dt = Math.max(0, t - fieldCam.lastT);
      var k = 1 - Math.exp(-dt * 9);
      fieldCam.x += (tx - fieldCam.x) * k;
      fieldCam.y += (ty - fieldCam.y) * k;
    }
    fieldCam.lastT = t;
    fieldCam.lastFootX = footX;
    fieldCam.lastFootY = footY;
    return {
      x: clamp(Math.round(fieldCam.x), 0, FIELD_WORLD_W - VIEW_W),
      y: clamp(Math.round(fieldCam.y), 0, FIELD_WORLD_H - VIEW_H)
    };
  }

  function px(gc, x, y, w, h, c) {
    gc.fillStyle = c;
    gc.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function drawNpcSprite(gc, sx, sy, style, phase, t) {
    var bob = (Math.sin(t * 2.4 + phase) > 0.55) ? -1 : 0;
    var ox = Math.round(sx) - 8;
    var oy = Math.round(sy) - 24 + bob;
    var baseY = Math.round(sy);
    function D(lx, ly, w, h, c) { px(gc, ox + lx, oy + ly, w, h, c); }
    var O = '#161a2c';
    var SKIN = '#f6cc9e';
    var SKD = '#cf946b';
    var EYE = '#20233a';
    var BOOT = '#3a2a2c';
    var BHI = '#5c4038';

    /* soft ground shadow */
    px(gc, sx - 5, baseY - 2, 10, 2, '#1b3040');
    px(gc, sx - 3, baseY, 6, 1, '#1b3040');

    if (style === 'fisher') {
      D(4, 10, 8, 9, O);
      D(4, 19, 3, 5, O); D(9, 19, 3, 5, O);
      D(5, 11, 6, 7, '#d9a441'); D(5, 11, 2, 6, '#f2c66b');
      D(5, 16, 6, 1, '#7a4a22');
      D(5, 19, 2, 3, '#2f4a66'); D(10, 19, 2, 3, '#2f4a66');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT); D(5, 21, 2, 1, BHI); D(10, 21, 2, 1, BHI);
      D(3, 12, 2, 4, '#c08c37'); D(7, 12, 2, 4, '#c08c37');
      D(5, 4, 6, 6, O); D(6, 5, 4, 4, SKIN); D(6, 8, 4, 2, '#8a5a3c');
      D(6, 5, 4, 1, '#8a5a3c'); D(7, 6, 1, 1, EYE); D(9, 6, 1, 1, EYE); D(6, 7, 1, 1, SKD); D(10, 7, 1, 1, SKD);
      D(4, 2, 8, 3, '#2f6f9e'); D(5, 2, 5, 1, '#6fb5cf'); D(4, 4, 8, 1, '#1f4f78');
      D(13, 2, 1, 20, '#c9a46a'); D(13, 3, 2, 1, '#d8edf2');
      return;
    }
    if (style === 'scholar') {
      D(4, 11, 8, 10, O);
      D(5, 12, 6, 8, '#6f4bc4'); D(5, 12, 2, 6, '#9a7be6');
      D(5, 18, 6, 1, '#ffd35a');
      D(4, 21, 3, 1, BOOT); D(9, 21, 3, 1, BOOT);
      D(3, 13, 2, 4, '#5c3b9e'); D(11, 13, 2, 4, '#5c3b9e');
      D(5, 5, 6, 5, O); D(6, 6, 4, 3, SKIN);
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE);
      D(6, 9, 4, 2, '#e2dcc8');
      D(3, 2, 10, 2, '#5c3b9e'); D(5, 4, 6, 1, '#4a2f85');
      D(6, 1, 4, 1, '#ffd35a'); D(6, 2, 3, 1, '#8a67d8');
      D(11, 15, 3, 3, '#e9d9a8'); D(11, 15, 3, 1, '#8a5a3c');
      return;
    }
    if (style === 'tavern') {
      D(4, 11, 8, 8, O);
      D(4, 19, 3, 4, O); D(9, 19, 3, 4, O);
      D(5, 12, 6, 6, '#e8e0c8');
      D(6, 13, 4, 6, '#8a5a3c'); D(6, 13, 2, 5, '#b98250');
      D(5, 18, 6, 1, '#5a3a2c');
      D(5, 19, 2, 3, '#3a3a5e'); D(10, 19, 2, 3, '#3a3a5e');
      D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
      D(3, 12, 2, 3, '#d9d0b4'); D(11, 12, 2, 3, '#d9d0b4');
      D(5, 5, 6, 6, O); D(6, 6, 4, 4, SKIN);
      D(5, 4, 6, 2, '#a34a2e'); D(4, 5, 1, 3, '#a34a2e');
      D(7, 7, 1, 1, EYE); D(9, 7, 1, 1, EYE); D(7, 9, 2, 1, '#b76a58');
      D(12, 14, 3, 3, '#c9a46a'); D(12, 14, 3, 1, '#fff2c8'); D(13, 15, 1, 2, '#8a5a3c');
      return;
    }
    /* traveler */
    D(4, 10, 8, 11, O);
    D(4, 20, 3, 3, O); D(9, 20, 3, 3, O);
    D(5, 11, 6, 8, '#3f9c56'); D(5, 18, 6, 1, '#a4e27f');
    D(5, 12, 1, 5, '#62bd7c');
    D(5, 20, 2, 2, '#5a4028'); D(10, 20, 2, 2, '#5a4028');
    D(4, 22, 3, 1, BOOT); D(9, 22, 3, 1, BOOT);
    D(2, 12, 3, 5, '#a2683d'); D(4, 12, 1, 5, '#6a4029');
    D(11, 12, 2, 4, '#3f9c56');
    D(4, 4, 8, 6, '#2f7d52'); D(6, 5, 4, 4, SKIN);
    D(5, 4, 5, 1, '#62bd7c'); D(7, 6, 1, 1, EYE); D(9, 6, 1, 1, EYE);
    D(12, 5, 1, 18, '#c9a46a'); D(11, 4, 3, 2, '#ffd05a');
  }

  function drawVillage(gc, x, y, facing, step, t, lit, withNpcs) {
    var FA = window.FieldArt;
    if (FA && typeof FA.draw === 'function') {
      FA.draw(gc, x, y, facing, step, t, !!lit);
    } else {
      gc.fillStyle = '#0a1428';
      gc.fillRect(0, 0, W, H);
    }
    var cam = updateFieldCamera(x, y, t);
    if (!withNpcs) return;
    for (var i = 0; i < NPC_DEFS.length; i++) {
      var npc = NPC_DEFS[i];
      var sx = (npc.x + 0.5) * TS - cam.x;
      var sy = (npc.y + 0.5) * TS - cam.y;
      if (sx < -20 || sx > W + 20 || sy < -4 || sy > H + 32) continue;
      drawNpcSprite(gc, sx, sy, npc.style, npc.phase, t);
    }
  }

  function isCrystalRestored() {
    return !!(g && (g.stage === 'return' || g.stage === 'done'));
  }

  function drawSaveProblem() {
    if (!saveProblem || !window.Pixel) return;
    var line1 = saveProblem.status === 'unsupported' ? 'UNSUPPORTED SAVE VERSION.' : 'INVALID SAVE DATA.';
    var line2 = 'PRESS START TO REPLACE';
    var bx = 12;
    var by = 158;
    window.Pixel.box(ctx, bx, by, W - 24, 32);
    window.Pixel.text(ctx, line1, Math.round((W - line1.length * 8) / 2), by + 7, '#ffd35a');
    window.Pixel.text(ctx, line2, Math.round((W - line2.length * 8) / 2), by + 19, '#f4f0e2');
  }

  function render() {
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    if (mode === 'title' || mode === 'confirm') {
      if (window.FieldArt && typeof window.FieldArt.title === 'function') {
        window.FieldArt.title(ctx, nowSec);
      } else {
        ctx.fillStyle = '#070f1f';
        ctx.fillRect(0, 0, W, H);
      }
      if (window.FieldUI) window.FieldUI.draw(ctx, buildUIState(), nowSec);
      if (saveProblem) drawSaveProblem();
      return;
    }

    if (!g) {
      ctx.fillStyle = '#070f1f';
      ctx.fillRect(0, 0, W, H);
      return;
    }

    if (mode === 'fight') {
      if (window.AdventureFight && typeof window.AdventureFight.draw === 'function') {
        window.AdventureFight.draw(ctx, nowSec);
      } else {
        ctx.fillStyle = '#070f1f';
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }

    if (mode === 'town') {
      if (window.Town && typeof window.Town.draw === 'function') {
        window.Town.draw(ctx, nowSec);
      } else {
        ctx.fillStyle = '#070f1f';
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }

    if (mode === 'beam') {
      ctx.fillStyle = '#050b16';
      ctx.fillRect(0, 0, W, H);
      if (window.Sanctuary && typeof window.Sanctuary.draw === 'function') {
        window.Sanctuary.draw(ctx, nowSec, true, beamStrength());
      }
      return;
    }

    if (mode === 'reward') {
      drawVillage(ctx, SPAWN.x, SPAWN.y, SPAWN.facing, 0, nowSec, true, true);
      lastReward = lastReward || { xp: 0, gold: 0 };
      if (window.FieldUI) window.FieldUI.draw(ctx, buildUIState('reward'), nowSec);
      return;
    }

    if (mode === 'menu') {
      if (window.FieldUI) window.FieldUI.draw(ctx, buildUIState('menu'), nowSec);
      return;
    }

    var pos = visualPosition();
    var step = (mode === 'field' && move) ? stepFrame : 0;
    if (g.map === 'village') {
      drawVillage(ctx, pos.x, pos.y, g.facing, step, nowSec, isCrystalRestored(), true);
    } else if (window.WorldMap && typeof window.WorldMap.draw === 'function') {
      window.WorldMap.draw(ctx, g, pos.x, pos.y, g.facing, step, nowSec);
    } else {
      ctx.fillStyle = '#0a1428';
      ctx.fillRect(0, 0, W, H);
    }

    if (mode === 'dialogue' && window.FieldUI) {
      window.FieldUI.draw(ctx, buildUIState('dialogue'), nowSec);
    } else if (mode === 'choice') {
      drawChoice();
    }
  }

  function frame(now) {
    if (typeof now !== 'number') {
      now = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
    }
    var dt = lastNow === null ? 0 : (now - lastNow) / 1000;
    lastNow = now;
    if (dt < 0) dt = 0;
    if (dt > 0.1) dt = 0.1;
    nowSec = now / 1000;
    update(dt);
    render();
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ *
   * Touch controls outside the picture
   * ------------------------------------------------------------------ */
  function bindTouchControls() {
    if (!controls) return;
    var buttons = controls.querySelectorAll('.tbtn');
    for (var i = 0; i < buttons.length; i++) {
      (function (btn) {
        btn.addEventListener('pointerdown', function (e) {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          var id = 'p' + e.pointerId;
          if (btn.setPointerCapture) {
            try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
          }
          var dir = btn.getAttribute('data-dir');
          btn.classList.add('active');
          if (dir) {
            pointerTokens[id] = { type: 'dir', el: btn };
            pressDir(dir, id);
            return;
          }
          var act = btn.getAttribute('data-act');
          pointerTokens[id] = { type: 'act', el: btn };
          if (act === 'confirm') confirmAction();
          else if (act === 'cancel') cancelAction();
          else if (act === 'start') startAction();
        });
        btn.addEventListener('click', function (e) { e.preventDefault(); });
      })(buttons[i]);
    }
    function onPointerEnd(e) {
      var id = 'p' + e.pointerId;
      var token = pointerTokens[id];
      if (!token) return;
      delete pointerTokens[id];
      if (token.el) token.el.classList.remove('active');
      if (token.type === 'dir') releaseDir(id);
    }
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('lostpointercapture', onPointerEnd, true);
    controls.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
    controls.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function fitCanvas() {
    if (!stageEl || !canvas || typeof window.getComputedStyle !== 'function') return;
    var vw = window.innerWidth || document.documentElement.clientWidth || W;
    var vh = window.innerHeight || document.documentElement.clientHeight || H;
    var cs = window.getComputedStyle(stageEl);
    var row = cs.flexDirection === 'row';
    var gap = parseFloat(cs.columnGap || cs.gap) || 12;
    var reserveW = 0;
    var reserveH = 0;
    if (controls && window.getComputedStyle(controls).display !== 'none') {
      var r = controls.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        if (row) reserveW = r.width + gap;
        else reserveH = r.height + gap;
      }
    }
    var padL = parseFloat(cs.paddingLeft) || 0;
    var padR = parseFloat(cs.paddingRight) || 0;
    var padT = parseFloat(cs.paddingTop) || 0;
    var padB = parseFloat(cs.paddingBottom) || 0;
    var availW = Math.max(1, vw - padL - padR - reserveW);
    var availH = Math.max(1, vh - padT - padB - reserveH);
    var fit = Math.min(availW / W, availH / H);
    if (!isFinite(fit) || fit <= 0) fit = 1;
    var scale = fit >= 1 ? Math.floor(fit) : fit;
    canvas.style.width = (W * scale) + 'px';
    canvas.style.height = (H * scale) + 'px';
  }

  function enableTouchMode() {
    if (!document.body || document.body.classList.contains('touch')) return;
    document.body.classList.add('touch');
    fitCanvas();
  }

  function onFocus() {
    if (mode !== 'title') return;
    var had = hasSave;
    refreshHasSave();
    if (!had && hasSave) titleChoice = 0;
  }

  function boot() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearPresses);
    window.addEventListener('resize', fitCanvas);
    window.addEventListener('orientationchange', fitCanvas);
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeunload', saveIfStable);
    window.addEventListener('pagehide', saveIfStable);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveIfStable();
    });
    document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    document.addEventListener('contextmenu', function (e) {
      if (e.target === canvas) e.preventDefault();
    });
    window.addEventListener('touchstart', enableTouchMode, { passive: true });
    window.addEventListener('load', fitCanvas);

    bindTouchControls();

    var coarse = false;
    try {
      coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (err) { /* ignore */ }
    if (coarse || (('ontouchstart' in window) && (navigator.maxTouchPoints || 0) > 0)) {
      enableTouchMode();
    }
    fitCanvas();

    mode = 'title';
    refreshHasSave();
    titleChoice = hasSave ? 0 : 1;

    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
  }

  boot();
})();
