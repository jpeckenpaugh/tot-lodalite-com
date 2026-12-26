/* Tower of Tides — generic campaign controller.
   Classic script. Loads a content book and drives maps, events, battles,
   saves and menus from the shared Book / Atlas contract. */
(function () {
  'use strict';

  var W = 256;
  var H = 240;
  var TS = 16;
  var SAVE_VERSION = 1;
  var SAVE_PREFIX = 'tot-island-v1:';
  var LEGACY_SAVE_KEY = 'tot-adventure-v1';
  var STEP_TIME = 0.16;
  var TYPE_SPEED = 36;
  var BEAM_RAMP = 1.1;
  var BEAM_TOTAL = 2.2;
  var PACING_CUT_DEFAULTS = {
    random: 1.1, fixed: 1.3, boss: 2.2, victory: 1.1, escape: 0.9,
    defeat: 2.5, building: 0.8, stairs: 0.9, region: 1.2, magic: 1.8, local: 0.8
  };
  var CUTSCENE_GRACE = 0.5;
  var CUTSCENE_FALLBACK_DURATION = 2;
  var ARRIVAL_GRACE = 2;
  var BATTLE_GRACE = 3;
  var WALK_STEP_GRACE = 2;

  var DIRS = {
    up: { dx: 0, dy: -1 },
    down: { dx: 0, dy: 1 },
    left: { dx: -1, dy: 0 },
    right: { dx: 1, dy: 0 }
  };
  var KEY_DIRS = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right'
  };
  var STAGES = { arrive: true, accepted: true, return: true, done: true };
  var SERVICES = { inn: true, shop: true, smith: true, temple: true, tavern: true };

  var canvas = document.getElementById('game');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (ctx) ctx.imageSmoothingEnabled = false;
  var stageEl = document.getElementById('stage');
  var controls = document.getElementById('touch-controls');
  var galleryLink = (typeof document.querySelector === 'function') ? document.querySelector('.gallery-link') : null;

  /* Shared mutable campaign state plus controller locals used by the harness. */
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
  var legacyProblem = null;
  var pendingLegacy = null;
  var menuReturn = 'field';
  var townKind = null;
  var townToken = 0;
  var fightToken = 0;
  var activeFight = null;
  var cutscene = null;
  var cutsceneToken = 0;
  var lastReward = { xp: 0, gold: 0 };
  var beamElapsed = 0;
  var nowSec = 0;
  var lastNow = null;
  var loading = true;
  var loadError = '';
  var bookReady = false;
  var effectQueue = null;
  var effectDone = null;
  var effectSpeaker = '';
  var effectBusiness = undefined;
  var effectEvent = undefined;
  var residentMapId = null;
  var residentState = {};
  var residentOrder = [];
  var residentElapsed = 0;
  var residentTick = 0;
  var RESIDENT_STEP = 0.72;
  var RESIDENT_WALK = 0.34;
  var encounterGrace = ARRIVAL_GRACE;
  var encounterCooldown = 0;
  var pendingBattleQueue = null;
  var pendingBattleRest = null;
  var pendingBattleAfter = null;
  var battleFade = null;
  var fadeCanvas = null;
  var fadeCtx = null;
  var toCanvas = null;
  var toCtx = null;
  var lastFrameCanvas = null;
  var lastFrameCtx = null;
  var lastFrameValid = false;

  /* Input state. */
  var presses = [];
  var bufferedDir = null;
  var blockHeldMove = true;
  var pointerTokens = {};
  var heldKeys = {};
  var fightArmed = true;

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

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function cloneData(v) {
    if (v === null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (err) { return null; }
  }

  function own(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function mod(a, n) { return ((a % n) + n) % n; }

  function pacingCut(key) {
    var P = window.Pacing;
    if (P && typeof P.cut === 'function') {
      try {
        var v = Number(P.cut(key));
        if (isFinite(v) && v > 0) return v;
      } catch (err) { /* fall through to pacing defaults */ }
    }
    var d = PACING_CUT_DEFAULTS[key];
    return (typeof d === 'number' && isFinite(d) && d > 0) ? d : PACING_CUT_DEFAULTS.random;
  }

  /* ------------------------------------------------------------------ *
   * Cinematic cutscenes (full-frame, input-safe, skippable after grace)
   * ------------------------------------------------------------------ */
  function cutsceneKnown(id) {
    if (typeof id !== 'string' || !id) return false;
    var C = window.Cutscenes;
    if (!C || typeof C !== 'object') return false;
    if (!Array.isArray(C.ids) || C.ids.indexOf(id) < 0) return false;
    return typeof C.draw === 'function';
  }

  function cutsceneDuration(id) {
    var C = window.Cutscenes;
    if (C && typeof C.duration === 'function') {
      try {
        var d = Number(C.duration(id));
        if (isFinite(d) && d > 0) return d;
      } catch (err) { /* fall through */ }
    }
    return CUTSCENE_FALLBACK_DURATION;
  }

  function startCutscene(id, onDone) {
    if (!g || cutscene || !cutsceneKnown(id)) return false;
    cutscene = {
      id: id,
      elapsed: 0,
      duration: cutsceneDuration(id),
      onDone: typeof onDone === 'function' ? onDone : null,
      cancelHeld: false,
      finished: false,
      token: ++cutsceneToken
    };
    mode = 'cutscene';
    releaseAllInputs();
    clearPresses();
    return true;
  }

  function finishCutscene(skipped) {
    var c = cutscene;
    if (!c || c.finished) return;
    c.finished = true;
    if (cutscene === c) cutscene = null;
    releaseAllInputs();
    clearPresses();
    mode = 'field';
    var done = c.onDone;
    if (typeof done !== 'function') return;
    try {
      done(skipped === true);
    } catch (err) {
      if (!cutscene) {
        mode = 'field';
        clearPresses();
      }
    }
  }

  function updateCutscene(dt) {
    if (!cutscene || !(dt > 0)) return;
    cutscene.elapsed += dt;
    if (cutscene.elapsed >= cutscene.duration) {
      finishCutscene(false);
      return;
    }
    if (cutscene.cancelHeld && cutscene.elapsed >= CUTSCENE_GRACE) {
      finishCutscene(true);
    }
  }

  function cutsceneCancelDown() {
    if (!cutscene || cutscene.finished) return;
    if (cutscene.elapsed >= CUTSCENE_GRACE) finishCutscene(true);
    else cutscene.cancelHeld = true;
  }

  function cutsceneCancelUp() {
    if (cutscene && !cutscene.finished) cutscene.cancelHeld = false;
  }

  function drawCutscene() {
    var c = cutscene;
    if (!c || !ctx) return;
    var C = window.Cutscenes;
    if (!C || typeof C.draw !== 'function') {
      finishCutscene(true);
      return;
    }
    try {
      C.draw(ctx, c.id, c.elapsed, g);
    } catch (err) {
      try { px(ctx, 0, 0, W, H, '#050b16'); } catch (ignore) { /* ignore */ }
      finishCutscene(true);
    }
  }

  function bossCutsceneIdFor(ids) {
    if (!Array.isArray(ids)) return '';
    for (var i = 0; i < ids.length; i++) {
      if (ids[i] === 'warden' || ids[i] === 'tidekeeper') return ids[i];
    }
    return '';
  }

  function effectsSetFlag(list, flag) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      var eff = list[i];
      if (!isPlainObject(eff)) continue;
      if (effectKey(eff) === 'set' && eff.set === flag) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * Content book and shared Atlas access (loader.js guarantees both)
   * ------------------------------------------------------------------ */
  function book() {
    var b = window.Book;
    return isPlainObject(b) ? b : null;
  }

  function manifestOf() {
    var b = book();
    return b && isPlainObject(b.manifest) ? b.manifest : null;
  }

  function mapOf(mapId) {
    var b = book();
    if (!b || !isPlainObject(b.maps)) return null;
    var m = b.maps[mapId];
    return isPlainObject(m) ? m : null;
  }

  function atlasTest(gg, when) {
    var A = window.Atlas;
    if (A && typeof A.test === 'function') return !!A.test(gg, when);
    return true;
  }

  function atlasTile(gg, x, y) {
    var A = window.Atlas;
    var t = A && typeof A.tile === 'function' ? A.tile(gg, x, y) : null;
    return isPlainObject(t) ? t : { art: 'void', walk: false };
  }

  function atlasEvents(gg) {
    var A = window.Atlas;
    var list = A && typeof A.events === 'function' ? A.events(gg) : null;
    return Array.isArray(list) ? list : [];
  }

  function atlasSpawn(mapId, name) {
    var A = window.Atlas;
    var p = A && typeof A.spawn === 'function' ? A.spawn(mapId, name) : null;
    if (!isPlainObject(p)) return null;
    var px = Number(p.x);
    var py = Number(p.y);
    if (!isFinite(px) || !isFinite(py)) return null;
    return {
      x: Math.floor(px),
      y: Math.floor(py),
      facing: DIRS[p.facing] ? p.facing : 'down'
    };
  }

  function spawnOrFallback(mapId, name) {
    var pt = atlasSpawn(mapId, name);
    if (pt) return pt;
    var mf = manifestOf();
    if (mf && isPlainObject(mf.entry) && mf.entry.map === mapId) {
      pt = atlasSpawn(mapId, mf.entry.spawn);
      if (pt) return pt;
    }
    if (mf && isPlainObject(mf.recovery) && mf.recovery.map === mapId) {
      pt = atlasSpawn(mapId, mf.recovery.spawn);
      if (pt) return pt;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Save data, safe placement and legacy migration
   * ------------------------------------------------------------------ */
  function fallbackGameFromCatalog() {
    var b = book();
    var cat = b && isPlainObject(b.catalog) ? b.catalog : {};
    var items = {};
    var k;
    if (isPlainObject(cat.startingItems)) {
      for (k in cat.startingItems) {
        if (own(cat.startingItems, k)) items[k] = toInt(cat.startingItems[k], 0, 999, 0);
      }
    }
    var heroes = [];
    var list = Array.isArray(cat.heroes) ? cat.heroes : [];
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      if (!isPlainObject(h)) continue;
      var hp = toInt(h.hp, 1, 99999, 1);
      var mp = toInt(h.mp, 0, 99999, 0);
      heroes.push({
        id: String(h.id || ''), name: String(h.name || h.id || 'HERO'), cls: String(h.cls || ''),
        level: 1, hp: hp, maxHp: hp, mp: mp, maxMp: mp,
        str: toInt(h.str, 0, 9999, 1), def: toInt(h.def, 0, 9999, 1),
        mag: toInt(h.mag, 0, 9999, 1), agi: toInt(h.agi, 0, 9999, 1),
        poison: false, equip: { weapon: null, armor: null, accessory: null }, abilities: []
      });
    }
    return {
      map: '', x: 0, y: 0, facing: 'down', stage: 'arrive',
      flags: {}, won: {}, rng: 12345, gold: 0, xp: 0, level: 1,
      items: items, gear: {}, heroes: heroes
    };
  }

  function freshGame() {
    var RPG = window.RPG;
    var made = null;
    if (RPG && typeof RPG.newGame === 'function') {
      try { made = RPG.newGame(); } catch (err) { made = null; }
    }
    if (!isPlainObject(made)) made = fallbackGameFromCatalog();
    if (!isPlainObject(made.flags)) made.flags = {};
    if (!isPlainObject(made.won)) made.won = {};
    if (!isPlainObject(made.items)) made.items = {};
    if (!Array.isArray(made.heroes)) made.heroes = fallbackGameFromCatalog().heroes;
    if (typeof made.stage !== 'string') made.stage = 'arrive';
    if (!isFinite(Number(made.rng))) made.rng = 12345;
    made.gold = toInt(made.gold, 0, 999999999, 0);
    made.xp = toInt(made.xp, 0, 999999999, 0);
    made.level = toInt(made.level, 1, 999, 1);
    return made;
  }

  function newGameState() {
    var ng = freshGame();
    var mf = manifestOf();
    var entry = mf && isPlainObject(mf.entry) ? mf.entry : null;
    var rec = mf && isPlainObject(mf.recovery) ? mf.recovery : null;
    var map = entry && mapOf(entry.map) ? entry.map : (rec && mapOf(rec.map) ? rec.map : firstMapId());
    ng.map = map;
    ng.flags = {};
    ng.won = {};
    ng.stage = 'arrive';
    var spawnName = entry && entry.map === map ? entry.spawn : (rec && rec.map === map ? rec.spawn : '');
    var sp = spawnOrFallback(map, spawnName) || { x: 0, y: 0, facing: 'down' };
    ng.x = sp.x;
    ng.y = sp.y;
    ng.facing = sp.facing;
    var md = mapOf(map);
    ng.theme = md && typeof md.theme === 'string' ? md.theme : '';
    return ng;
  }

  function firstMapId() {
    var b = book();
    if (!b || !isPlainObject(b.maps)) return '';
    for (var k in b.maps) if (own(b.maps, k)) return k;
    return '';
  }

  function saveKey() {
    var mf = manifestOf();
    return SAVE_PREFIX + (mf && mf.id ? mf.id : 'default');
  }

  function storageGet(key) {
    try {
      if (!window.localStorage) return null;
      return window.localStorage.getItem(key);
    } catch (err) { return null; }
  }

  function storageSet(key, value) {
    try {
      if (!window.localStorage) return false;
      window.localStorage.setItem(key, value);
      return true;
    } catch (err) { return false; }
  }

  function storageRemove(key) {
    try {
      if (window.localStorage) window.localStorage.removeItem(key);
    } catch (err) { /* ignore */ }
  }

  function readJsonKey(key) {
    var raw = storageGet(key);
    if (raw === null || raw === undefined || raw === '') return { status: 'none' };
    var parsed;
    try { parsed = JSON.parse(raw); } catch (err) { return { status: 'invalid' }; }
    if (!isPlainObject(parsed)) return { status: 'invalid' };
    return { status: 'ok', data: parsed };
  }

  function isIntAtLeast(v, min) {
    return typeof v === 'number' && isFinite(v) && v === Math.floor(v) && v >= min;
  }

  function validSavePayload(d) {
    if (!isPlainObject(d)) return false;
    if (typeof d.map !== 'string' || !d.map) return false;
    if (typeof d.x !== 'number' || !isFinite(d.x)) return false;
    if (typeof d.y !== 'number' || !isFinite(d.y)) return false;
    if (d.flags !== undefined && !isPlainObject(d.flags)) return false;
    if (d.won !== undefined && !isPlainObject(d.won)) return false;
    if (d.items !== undefined && !isPlainObject(d.items)) return false;
    if (!Array.isArray(d.heroes) || !d.heroes.length) return false;
    return true;
  }

  function inspectCampaignSave() {
    var info = readJsonKey(saveKey());
    if (info.status !== 'ok') return info;
    var d = info.data;
    if (!own(d, 'v')) return { status: 'invalid' };
    if (d.v !== SAVE_VERSION) return { status: 'unsupported' };
    var mf = manifestOf();
    if (own(d, 'campaign') && mf && d.campaign !== mf.id) return { status: 'invalid' };
    if (!validSavePayload(d)) return { status: 'invalid' };
    return { status: 'ok', data: d };
  }

  function legacyRulesActive(mf) {
    if (!mf || !isPlainObject(mf.legacy)) return false;
    for (var k in mf.legacy) if (own(mf.legacy, k)) return true;
    return false;
  }

  function inspectLegacySave() {
    if (!legacyRulesActive(manifestOf())) return { status: 'none' };
    var info = readJsonKey(LEGACY_SAVE_KEY);
    if (info.status !== 'ok') return info;
    var d = info.data;
    if (!own(d, 'v')) return { status: 'invalid' };
    if (d.v !== 1) return { status: 'unsupported' };
    if (!validSavePayload(d)) return { status: 'invalid' };
    return { status: 'ok', data: d };
  }

  function normalizeReward(raw) {
    if (!isPlainObject(raw)) return { xp: 0, gold: 0 };
    return {
      xp: Math.max(0, toInt(raw.xp, 0, 9999999, 0)),
      gold: Math.max(0, toInt(raw.gold, 0, 9999999, 0))
    };
  }

  function normalizeHero(base, src) {
    if (!isPlainObject(base)) base = { id: '', name: 'HERO', hp: 1, maxHp: 1, mp: 0, maxMp: 0, str: 1, def: 1, mag: 1, agi: 1 };
    var out = {};
    var k;
    for (k in base) {
      if (own(base, k)) out[k] = cloneData(base[k]);
    }
    if (isPlainObject(src)) {
      for (k in src) {
        if (!own(src, k) || k === 'id') continue;
        var v = src[k];
        if (typeof v === 'string' || typeof v === 'boolean') out[k] = v;
        else if (typeof v === 'number' && isFinite(v)) out[k] = v;
        else if (v && typeof v === 'object') out[k] = cloneData(v);
      }
    }
    out.id = base.id;
    out.maxHp = toInt(out.maxHp, 1, 99999, 1);
    out.maxMp = toInt(out.maxMp, 0, 99999, 0);
    out.hp = toInt(out.hp, 0, out.maxHp, out.maxHp);
    out.mp = toInt(out.mp, 0, out.maxMp, out.maxMp);
    out.str = toInt(out.str, 0, 9999, toInt(base.str, 0, 9999, 1));
    out.def = toInt(out.def, 0, 9999, toInt(base.def, 0, 9999, 1));
    out.mag = toInt(out.mag, 0, 9999, toInt(base.mag, 0, 9999, 1));
    out.agi = toInt(out.agi, 0, 9999, toInt(base.agi, 0, 9999, 1));
    return out;
  }

  function baseStateFromSave(src) {
    var base = freshGame();
    var out = base;
    var k;

    out.map = (typeof src.map === 'string' && mapOf(src.map)) ? src.map : '';
    out.stage = typeof src.stage === 'string' && src.stage ? src.stage : 'arrive';
    out.facing = DIRS[src.facing] ? src.facing : 'down';
    out.x = toInt(src.x, null, null, 0);
    out.y = toInt(src.y, null, null, 0);

    out.rng = (typeof src.rng === 'number' && isFinite(src.rng) && src.rng >= 0) ? src.rng : toInt(base.rng, 0, 4294967295, 12345);
    out.gold = toInt(src.gold, 0, 999999999, toInt(base.gold, 0, 999999999, 0));
    out.xp = toInt(src.xp, 0, 999999999, toInt(base.xp, 0, 999999999, 0));
    out.level = toInt(src.level, 1, 999, toInt(base.level, 1, 999, 1));

    out.flags = {};
    if (isPlainObject(src.flags)) {
      for (k in src.flags) {
        if (!own(src.flags, k)) continue;
        var fv = src.flags[k];
        if (typeof fv === 'boolean' || typeof fv === 'number' || typeof fv === 'string') out.flags[k] = fv;
      }
    }

    out.won = {};
    if (isPlainObject(src.won)) {
      for (k in src.won) {
        if (!own(src.won, k)) continue;
        if (src.won[k]) out.won[k] = true;
      }
    }

    var baseItems = isPlainObject(base.items) ? base.items : fallbackGameFromCatalog().items;
    out.items = {};
    for (k in baseItems) {
      if (own(baseItems, k)) out.items[k] = toInt(baseItems[k], 0, 999, 0);
    }
    if (isPlainObject(src.items)) {
      for (k in src.items) {
        if (!own(src.items, k)) continue;
        out.items[k] = toInt(src.items[k], 0, 999999, toInt(out.items[k], 0, 999, 0));
      }
    }

    var baseHeroes = Array.isArray(base.heroes) ? base.heroes : fallbackGameFromCatalog().heroes;
    out.heroes = [];
    for (var i = 0; i < baseHeroes.length; i++) {
      var bh = baseHeroes[i];
      var saved = null;
      if (Array.isArray(src.heroes)) {
        for (var j = 0; j < src.heroes.length; j++) {
          if (isPlainObject(src.heroes[j]) && src.heroes[j].id === bh.id) { saved = src.heroes[j]; break; }
        }
        if (!saved && isPlainObject(src.heroes[i])) saved = src.heroes[i];
      }
      out.heroes.push(normalizeHero(bh, saved));
    }

    var known = {
      v: true, campaign: true, map: true, x: true, y: true, facing: true, stage: true,
      flags: true, won: true, rng: true, gold: true, xp: true, level: true,
      items: true, heroes: true, theme: true, tideReward: true
    };
    for (k in src) {
      if (!own(src, k) || known[k]) continue;
      var extra = src[k];
      if (extra === null || typeof extra !== 'object') {
        if (typeof extra === 'string' || typeof extra === 'boolean' || (typeof extra === 'number' && isFinite(extra))) out[k] = extra;
      } else {
        var copied = cloneData(extra);
        if (copied !== null) out[k] = copied;
      }
    }
    if (own(src, 'tideReward') && isPlainObject(src.tideReward)) out.tideReward = normalizeReward(src.tideReward);
    return out;
  }

  function tileWalkAt(obj, x, y) {
    if (!obj || typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return false;
    if (x !== Math.floor(x) || y !== Math.floor(y)) return false;
    var t = atlasTile(obj, x, y);
    return !!(t && t.walk === true);
  }

  function mapFallbackSpawns(mapId) {
    var names = [];
    var map = mapOf(mapId);
    var mf = manifestOf();
    if (map && isPlainObject(map.spawns)) {
      if (mf && mf.entry && mf.entry.map === mapId && typeof mf.entry.spawn === 'string') names.push(mf.entry.spawn);
      if (mf && mf.recovery && mf.recovery.map === mapId && typeof mf.recovery.spawn === 'string') names.push(mf.recovery.spawn);
      for (var k in map.spawns) if (own(map.spawns, k)) names.push(k);
    }
    return names;
  }

  function reachableFromMapSpawns(obj) {
    var map = mapOf(obj.map);
    if (!map) return null;
    var rows = Array.isArray(map.rows) ? map.rows : [];
    var h = rows.length;
    var w = h ? String(rows[0] || '').length : 0;
    if (!w || !h) return null;
    var seen = {};
    var queue = [];
    if (isPlainObject(map.spawns)) {
      for (var k in map.spawns) {
        if (!own(map.spawns, k)) continue;
        var sp = map.spawns[k];
        if (!isPlainObject(sp)) continue;
        var sx = Math.floor(Number(sp.x));
        var sy = Math.floor(Number(sp.y));
        if (!isFinite(sx) || !isFinite(sy)) continue;
        var sk = sx + ',' + sy;
        if (seen[sk] || !tileWalkAt(obj, sx, sy)) continue;
        seen[sk] = true;
        queue.push({ x: sx, y: sy });
      }
    }
    if (!queue.length) return null;
    var head = 0;
    while (head < queue.length) {
      var cur = queue[head++];
      var dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (var d = 0; d < dirs.length; d++) {
        var nx = cur.x + dirs[d][0];
        var ny = cur.y + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var nk = nx + ',' + ny;
        if (seen[nk]) continue;
        if (!tileWalkAt(obj, nx, ny)) continue;
        seen[nk] = true;
        queue.push({ x: nx, y: ny });
      }
    }
    return seen;
  }

  function placeSafely(out, fromX, fromY, facing, keepFacingIfValid) {
    var map = mapOf(out.map);
    if (!map) return;
    var reachable = reachableFromMapSpawns(out);
    var fx = Math.floor(Number(fromX));
    var fy = Math.floor(Number(fromY));
    var ok = false;
    if (isFinite(fx) && isFinite(fy) && fx === Number(fromX) && fy === Number(fromY)) {
      var savedKey = fx + ',' + fy;
      if (tileWalkAt(out, fx, fy) && (!reachable || reachable[savedKey])) {
        out.x = fx; out.y = fy;
        out.facing = DIRS[facing] ? facing : 'down';
        ok = true;
      } else {
        /* Search the nearest walkable, reachable tile without crossing blocked terrain. */
        for (var r = 1; r <= 12 && !ok; r++) {
          for (var dy = -r; dy <= r && !ok; dy++) {
            for (var dx = -r; dx <= r && !ok; dx++) {
              if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
              var cx = Math.floor(fromX) + dx;
              var cy = Math.floor(fromY) + dy;
              if (!tileWalkAt(out, cx, cy)) continue;
              if (reachable && !reachable[cx + ',' + cy]) continue;
              out.x = cx;
              out.y = cy;
              out.facing = DIRS[facing] ? facing : 'down';
              ok = true;
            }
          }
        }
      }
    }
    if (!ok) {
      var names = mapFallbackSpawns(out.map);
      for (var i = 0; i < names.length && !ok; i++) {
        var sp = atlasSpawn(out.map, names[i]);
        if (sp && tileWalkAt(out, sp.x, sp.y)) {
          out.x = sp.x; out.y = sp.y;
          out.facing = DIRS[facing] ? facing : sp.facing;
          ok = true;
        }
      }
    }
    if (!ok) {
      if (isPlainObject(map.spawns)) {
        for (var key in map.spawns) {
          if (!own(map.spawns, key)) continue;
          var raw = map.spawns[key];
          if (!isPlainObject(raw)) continue;
          var sx = toInt(raw.x, null, null, 0), sy = toInt(raw.y, null, null, 0);
          if (tileWalkAt(out, sx, sy)) {
            out.x = sx; out.y = sy;
            out.facing = DIRS[facing] ? facing : (DIRS[raw.facing] ? raw.facing : 'down');
            ok = true; break;
          }
        }
      }
    }
    if (!ok) {
      var rows = map.rows || [];
      for (var ty = 0; ty < rows.length && !ok; ty++) {
        var row = String(rows[ty] || '');
        for (var tx = 0; tx < row.length && !ok; tx++) {
          if (tileWalkAt(out, tx, ty)) {
            out.x = tx; out.y = ty; out.facing = DIRS[facing] ? facing : 'down'; ok = true;
          }
        }
      }
    }
    if (!ok) {
      out.x = toInt(out.x, 0, null, 0);
      out.y = toInt(out.y, 0, null, 0);
    }
  }

  function normalizeCampaignData(src) {
    if (!isPlainObject(src)) return null;
    invalidateResidents();
    var out = baseStateFromSave(src);
    var mf = manifestOf();
    var hadMap = !!out.map;
    if (!hadMap) {
      if (mf && mf.entry && mapOf(mf.entry.map)) out.map = mf.entry.map;
      else if (mf && mf.recovery && mapOf(mf.recovery.map)) out.map = mf.recovery.map;
      else out.map = firstMapId();
    }
    var md = mapOf(out.map);
    out.theme = md && typeof md.theme === 'string' ? md.theme : '';
    if (!hadMap) {
      var spawnName = (mf && mf.entry && mf.entry.map === out.map && typeof mf.entry.spawn === 'string') ? mf.entry.spawn : '';
      var sp = spawnOrFallback(out.map, spawnName) || { x: 0, y: 0, facing: 'down' };
      out.x = sp.x;
      out.y = sp.y;
      out.facing = sp.facing;
      placeSafely(out, out.x, out.y, out.facing, false);
    } else {
      placeSafely(out, out.x, out.y, out.facing, false);
    }
    return out;
  }

  function scanCondition(when, info) {
    if (!isPlainObject(when)) return;
    if (own(when, 'flag') && when.flag) info.flagKeys[when.flag] = true;
    if (own(when, 'unset') && when.unset) info.flagKeys[when.unset] = true;
    if (own(when, 'item') && when.item) info.itemKeys[when.item] = true;
    if (own(when, 'won') && when.won) info.wonKeys[when.won] = true;
    if (own(when, 'notWon') && when.notWon) info.wonKeys[when.notWon] = true;
  }

  function scanEffects(list, info) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var eff = list[i];
      if (!isPlainObject(eff)) continue;
      if (own(eff, 'set') && typeof eff.set === 'string') info.flagKeys[eff.set] = true;
      if (own(eff, 'give') && typeof eff.give === 'string') info.itemKeys[eff.give] = true;
      if (own(eff, 'take') && typeof eff.take === 'string') info.itemKeys[eff.take] = true;
      if (own(eff, 'battle') && isPlainObject(eff.battle)) {
        if (typeof eff.battle.id === 'string' && eff.battle.id) {
          info.battleIds[eff.battle.id] = true;
          info.wonKeys[eff.battle.id] = true;
        }
      }
    }
  }

  function scanEvent(ev, info) {
    if (!isPlainObject(ev)) return;
    scanCondition(ev.when, info);
    if (Array.isArray(ev.cases)) {
      for (var i = 0; i < ev.cases.length; i++) {
        var c = ev.cases[i];
        if (!isPlainObject(c)) continue;
        scanCondition(c.when, info);
        scanEffects(c.effects, info);
      }
    }
    if (Array.isArray(ev.effects)) scanEffects(ev.effects, info);
  }

  function collectContentInfo() {
    var info = { flagKeys: {}, itemKeys: {}, wonKeys: {}, battleIds: {} };
    var b = book();
    if (!b || !isPlainObject(b.maps)) return info;
    for (var mid in b.maps) {
      if (!own(b.maps, mid)) continue;
      var map = b.maps[mid];
      if (!isPlainObject(map)) continue;
      var evs = Array.isArray(map.events) ? map.events : [];
      for (var i = 0; i < evs.length; i++) scanEvent(evs[i], info);
      var builds = Array.isArray(map.buildings) ? map.buildings : [];
      for (var j = 0; j < builds.length; j++) {
        var inst = builds[j];
        if (!isPlainObject(inst)) continue;
        scanEvent(inst, info);
        if (Array.isArray(inst.cases)) {
          for (var c = 0; c < inst.cases.length; c++) {
            if (!isPlainObject(inst.cases[c])) continue;
            scanCondition(inst.cases[c].when, info);
            scanEffects(inst.cases[c].effects, info);
          }
        }
      }
      var ovs = Array.isArray(map.overlays) ? map.overlays : [];
      for (var o = 0; o < ovs.length; o++) if (isPlainObject(ovs[o])) scanCondition(ovs[o].when, info);
    }
    return info;
  }

  function legacyDest(src, mf) {
    if (!legacyRulesActive(mf)) return null;
    var legacy = mf.legacy;
    var oldMap = src && typeof src.map === 'string' ? src.map : '';
    var entry = oldMap && own(legacy, oldMap) ? legacy[oldMap] : null;
    if (typeof entry === 'string' && entry) {
      if (!mapOf(entry)) return null;
      return { map: entry, spawn: '', explicit: true };
    }
    if (isPlainObject(entry)) {
      var to = typeof entry.map === 'string' ? entry.map : (typeof entry.to === 'string' ? entry.to : '');
      if (!to || !mapOf(to)) return null;
      return { map: to, spawn: typeof entry.spawn === 'string' ? entry.spawn : '', explicit: true };
    }
    if (oldMap && mapOf(oldMap)) return { map: oldMap, spawn: '', explicit: false };
    return null;
  }

  function migrateLegacyData(src) {
    if (!isPlainObject(src)) return { ok: false };
    var mf = manifestOf();
    var dest = legacyDest(src, mf);
    if (!dest) return { ok: false };
    var out = baseStateFromSave(src);
    out.map = dest.map;
    if (out.stage === 'arrive' || out.stage === 'accepted' || out.stage === 'return' || out.stage === 'done') {
      /* keep the legacy stage name */
    }
    var legacy = mf && isPlainObject(mf.legacy) ? mf.legacy : {};
    if (isPlainObject(legacy.stages) && typeof legacy.stages[out.stage] === 'string') out.stage = legacy.stages[out.stage];
    var info = collectContentInfo();
    var flagMap = isPlainObject(legacy.flags) ? legacy.flags : null;
    var itemMap = isPlainObject(legacy.items) ? legacy.items : null;
    var wonMap = isPlainObject(legacy.won) ? legacy.won : null;
    var srcFlags = isPlainObject(src.flags) ? src.flags : {};
    var srcItems = isPlainObject(src.items) ? src.items : {};
    for (var k in srcFlags) {
      if (!own(srcFlags, k)) continue;
      var val = srcFlags[k];
      if (!val) continue;
      var mappedFlag = (flagMap && own(flagMap, k) && typeof flagMap[k] === 'string') ? flagMap[k] : '';
      if (mappedFlag) {
        out.flags[mappedFlag] = true;
        if (mappedFlag !== k) delete out.flags[k];
      }
      if (itemMap && own(itemMap, k) && typeof itemMap[k] === 'string') {
        var mi = itemMap[k];
        out.items[mi] = toInt(out.items[mi], 0, 999, 0) + (typeof val === 'number' ? Math.max(1, toInt(val, 1, 9, 1)) : 1);
      }
      var isFlagKey = !!info.flagKeys[k];
      var isItemKey = !!info.itemKeys[k];
      var isWonKey = !!info.wonKeys[k] || !!info.battleIds[k];
      if (isItemKey && !isFlagKey && !mappedFlag && !(Number(out.items[k]) > 0)) {
        var qty = typeof val === 'number' ? Math.max(1, toInt(val, 1, 9, 1)) : 1;
        out.items[k] = toInt(out.items[k], 0, 999, 0) + qty;
      }
      if (isWonKey) out.won[k] = true;
      if (wonMap && own(wonMap, k) && typeof wonMap[k] === 'string') out.won[wonMap[k]] = true;
    }
    if (isPlainObject(src.won)) {
      for (var w in src.won) if (own(src.won, w) && src.won[w]) out.won[w] = true;
    }
    var rules = Array.isArray(legacy.rules) ? legacy.rules : [];
    for (var ri = 0; ri < rules.length; ri++) {
      var rule = rules[ri];
      if (!isPlainObject(rule)) continue;
      if (!atlasTest(src, rule.when)) continue;
      var effs = Array.isArray(rule.effects) ? rule.effects : [];
      for (var ei = 0; ei < effs.length; ei++) {
        var eff = effs[ei];
        var ekey = effectKey(eff);
        if (ekey === 'set' && typeof eff.set === 'string' && eff.set) {
          if (!isPlainObject(out.flags)) out.flags = {};
          out.flags[eff.set] = true;
        } else if (ekey === 'give' && typeof eff.give === 'string' && eff.give) {
          if (!isPlainObject(out.items)) out.items = {};
          out.items[eff.give] = toInt(out.items[eff.give], 0, 999999, 0) + 1;
        } else if (ekey === 'take' && typeof eff.take === 'string' && eff.take) {
          if (!isPlainObject(out.items)) out.items = {};
          var have = toInt(out.items[eff.take], 0, 999999, 0);
          if (have > 0) out.items[eff.take] = have - 1;
        } else if (ekey === 'stage' && typeof eff.stage === 'string' && eff.stage) {
          out.stage = eff.stage;
        } else if (ekey === 'gold') {
          out.gold = toInt(out.gold, 0, 999999999, 0) + toInt(eff.gold, 0, 999999999, 0);
        } else if (ekey === 'xp') {
          out.xp = toInt(out.xp, 0, 999999999, 0) + toInt(eff.xp, 0, 999999999, 0);
        }
      }
    }
    var md = mapOf(out.map);
    out.theme = md && typeof md.theme === 'string' ? md.theme : '';
    if (dest.explicit) {
      var sp = atlasSpawn(dest.map, dest.spawn);
      if (sp) { out.x = sp.x; out.y = sp.y; out.facing = sp.facing; }
      else return { ok: false };
    } else {
      placeSafely(out, src.x, src.y, src.facing, false);
    }
    return { ok: true, g: out };
  }

  function refreshHasSave() {
    hasSave = false;
    saveProblem = null;
    legacyProblem = null;
    pendingLegacy = null;
    var info = inspectCampaignSave();
    if (info.status === 'ok') {
      var data = normalizeCampaignData(info.data);
      if (data) { hasSave = true; return data; }
      saveProblem = { status: 'invalid' };
      titleChoice = 1;
      return null;
    }
    if (info.status === 'invalid' || info.status === 'unsupported') {
      saveProblem = { status: info.status };
      titleChoice = 1;
      return null;
    }
    var linfo = inspectLegacySave();
    if (linfo.status === 'none') return null;
    if (linfo.status !== 'ok') {
      legacyProblem = { status: linfo.status };
      titleChoice = 1;
      return null;
    }
    var mig = migrateLegacyData(linfo.data);
    if (!mig || !mig.ok) {
      legacyProblem = { status: 'unmappable' };
      titleChoice = 1;
      return null;
    }
    pendingLegacy = linfo.data;
    hasSave = true;
    return mig.g;
  }

  function readSave() {
    var info = inspectCampaignSave();
    if (info.status === 'ok') return normalizeCampaignData(info.data);
    if (info.status === 'none') {
      var linfo = inspectLegacySave();
      if (linfo.status === 'ok') {
        var mig = migrateLegacyData(linfo.data);
        if (mig && mig.ok) return mig.g;
      }
    }
    return null;
  }

  function saveGame() {
    if (!g || !manifestOf()) return false;
    var data = { v: SAVE_VERSION, campaign: manifestOf().id };
    var skip = { theme: true };
    for (var k in g) {
      if (own(g, k) && !skip[k]) data[k] = g[k];
    }
    var ok = storageSet(saveKey(), JSON.stringify(data));
    if (ok) { hasSave = true; saveProblem = null; }
    return ok;
  }

  function saveIfStable() {
    if (!g || !bookReady || loading) return;
    if (effectQueue || effectDone || pendingBattleQueue) return;
    if (mode === 'field' || mode === 'dialogue' || mode === 'cutscene' || mode === 'town' ||
        mode === 'menu' || mode === 'reward' || mode === 'choice') {
      saveGame();
    }
  }

  /* ------------------------------------------------------------------ *
   * Menu state and objectives
   * ------------------------------------------------------------------ */
  function currentObjective() {
    if (!g) return 'PRESS START.';
    var mf = manifestOf();
    var list = mf && Array.isArray(mf.objectives) ? mf.objectives : [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!isPlainObject(o)) continue;
      if (atlasTest(g, o.when)) return String(o.text == null ? '' : o.text);
    }
    return 'EXPLORE.';
  }

  function heroVisFor(h) {
    var b = book();
    var list = b && b.catalog && Array.isArray(b.catalog.heroes) ? b.catalog.heroes : [];
    for (var i = 0; i < list.length; i++) {
      var def = list[i];
      if (def && h && def.id === h.id) {
        return {
          name: String(def.name || def.id || 'HERO').toUpperCase(),
          cls: String(def.cls || 'ADVENTURER'),
          color: def.color || '#8ea6c8',
          hi: def.hi || def.color || '#cfe0f5',
          lo: def.lo || def.color || '#40587c'
        };
      }
    }
    return {
      name: String((h && h.name) || 'HERO').toUpperCase(),
      cls: 'ADVENTURER', color: '#8ea6c8', hi: '#cfe0f5', lo: '#40587c'
    };
  }

  function buildMenuParty() {
    if (!g || !Array.isArray(g.heroes)) return [];
    var out = [];
    for (var i = 0; i < g.heroes.length; i++) {
      var h = g.heroes[i];
      if (!h) continue;
      var vis = heroVisFor(h);
      var maxHp = toInt(h.maxHp, 1, 99999, 1);
      var maxMp = toInt(h.maxMp, 0, 99999, 0);
      var hp = toInt(h.hp, 0, maxHp, maxHp);
      var mp = toInt(h.mp, 0, maxMp, maxMp);
      out.push({
        name: String(h.name || vis.name).toUpperCase(),
        cls: vis.cls,
        hp: hp + '/' + maxHp,
        mp: mp + '/' + maxMp,
        hpBar: (maxHp > 0 && hp > 0) ? Math.max(1, Math.round(hp / maxHp * 8)) : 0,
        mpBar: (maxMp > 0 && mp > 0) ? Math.max(1, Math.round(mp / maxMp * 6)) : 0,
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
      potions: (g && isPlainObject(g.items)) ? toInt(g.items.potion, 0, 999, 0) : 0,
      items: (g && g.items) ? g.items : {},
      level: g ? toInt(g.level, 1, 999, 1) : 1,
      reward: lastReward,
      stage: g ? g.stage : 'arrive',
      accepted: g ? g.stage !== 'arrive' : false
    };
  }

  /* ------------------------------------------------------------------ *
   * Dialogue and small choice window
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
      if (typeof onDone === 'function') onDone();
      return;
    }
    mode = 'dialogue';
    dialogue = {
      pages: pages,
      index: 0,
      chars: 0,
      closable: !!closable,
      returnMode: returnMode || 'field',
      onDone: typeof onDone === 'function' ? onDone : null
    };
    syncDialogueUI();
    clearPresses();
  }

  function finishDialogue() {
    if (!dialogue) return;
    var done = dialogue.onDone;
    var ret = dialogue.returnMode || 'field';
    dialogue = null;
    syncDialogueUI();
    mode = ret;
    clearPresses();
    if (typeof done === 'function') done();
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
    finishDialogue();
  }

  function closeDialogue() {
    if (!dialogue || !dialogue.closable) return;
    finishDialogue();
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

  function wrapText(text, width) {
    width = width || 28;
    var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    var paras = s.split('\n');
    var out = [];
    for (var p = 0; p < paras.length; p++) {
      var para = paras[p];
      var words = para.split(/\s+/);
      var line = '';
      for (var i = 0; i < words.length; i++) {
        var word = words[i];
        if (!word) continue;
        if (word.length > width) {
          if (line) { out.push(line); line = ''; }
          while (word.length > width) {
            out.push(word.slice(0, width));
            word = word.slice(width);
          }
          line = word;
          continue;
        }
        if (!line) line = word;
        else if (line.length + 1 + word.length <= width) line += ' ' + word;
        else { out.push(line); line = word; }
      }
      if (line) out.push(line);
    }
    if (!out.length) out.push('');
    return out;
  }

  function pagesFromSay(text, spk) {
    var wrapped = wrapText(text, 28);
    var pages = [];
    var per = 4;
    for (var i = 0; i < wrapped.length; i += per) {
      pages.push({ speaker: spk || '', lines: wrapped.slice(i, i + per) });
    }
    return pages;
  }

  function openChoice(title, options, onPick) {
    mode = 'choice';
    choice = {
      title: title || '',
      options: Array.isArray(options) ? options.slice() : [],
      index: 0,
      onPick: typeof onPick === 'function' ? onPick : null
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
    if (typeof c.onPick === 'function' && opt) c.onPick(opt);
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
   * Effect execution and event selection
   * ------------------------------------------------------------------ */
  function restParty() {
    var RPG = window.RPG;
    if (RPG && typeof RPG.rest === 'function') {
      try { RPG.rest(g); return; } catch (err) { /* fallback */ }
    }
    if (g && Array.isArray(g.heroes)) {
      for (var i = 0; i < g.heroes.length; i++) {
        var h = g.heroes[i];
        if (!h) continue;
        h.hp = toInt(h.maxHp, 1, 99999, 1);
        h.mp = toInt(h.maxMp, 0, 99999, 0);
      }
    }
  }

  function gainReward(xp, gold) {
    var gainedXp = toInt(xp, 0, 9999999, 0);
    var gainedGold = toInt(gold, 0, 9999999, 0);
    var RPG = window.RPG;
    if (RPG && typeof RPG.gain === 'function') {
      try { RPG.gain(g, gainedXp, gainedGold); }
      catch (err) { g.xp = toInt(g.xp, 0, 999999999, 0) + gainedXp; g.gold = toInt(g.gold, 0, 999999999, 0) + gainedGold; }
    } else {
      g.xp = toInt(g.xp, 0, 999999999, 0) + gainedXp;
      g.gold = toInt(g.gold, 0, 999999999, 0) + gainedGold;
    }
    return { xp: gainedXp, gold: gainedGold };
  }

  function addItem(key, qty) {
    if (typeof key !== 'string' || !key) return;
    if (!isPlainObject(g.items)) g.items = {};
    g.items[key] = toInt(g.items[key], 0, 999999, 0) + toInt(qty, 1, 999, 1);
  }

  function takeItem(key) {
    if (typeof key !== 'string' || !key) return;
    if (!isPlainObject(g.items)) g.items = {};
    var n = toInt(g.items[key], 0, 999999, 0);
    if (n > 0) g.items[key] = n - 1;
  }

  function effectKey(eff) {
    if (!isPlainObject(eff)) return '';
    for (var k in eff) if (own(eff, k)) return k;
    return '';
  }

  function checkEffectsAtomic(effects) {
    var need = {};
    for (var i = 0; i < effects.length; i++) {
      var eff = effects[i];
      var key = effectKey(eff);
      if (key === 'take' && typeof eff.take === 'string' && eff.take) {
        need[eff.take] = (need[eff.take] || 0) + 1;
      } else if (key === 'battle') {
        if (!isPlainObject(eff.battle)) return false;
        if (!Array.isArray(eff.battle.ids) || !eff.battle.ids.length) return false;
        var any = false;
        for (var j = 0; j < eff.battle.ids.length; j++) {
          if (typeof eff.battle.ids[j] === 'string' && eff.battle.ids[j]) any = true;
        }
        if (!any) return false;
      }
    }
    for (var k in need) {
      if (!own(need, k)) continue;
      var have = (isPlainObject(g.items) ? toInt(g.items[k], 0, 999999, 0) : 0);
      if (have < need[k]) return false;
    }
    return true;
  }

  function clearEventBattle() {
    pendingBattleQueue = null;
    pendingBattleRest = null;
    pendingBattleAfter = null;
    effectBusiness = undefined;
    effectEvent = undefined;
  }

  function isPermanentEffect(key) {
    return key === 'take' || key === 'give' || key === 'set' || key === 'gold' ||
      key === 'xp' || key === 'rest' || key === 'stage';
  }

  function applyPermanentEffects(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var eff = list[i];
      var key = effectKey(eff);
      if (key === 'take') {
        takeItem(eff.take);
      } else if (key === 'give') {
        addItem(eff.give, 1);
      } else if (key === 'set') {
        if (typeof eff.set === 'string' && eff.set) {
          if (!isPlainObject(g.flags)) g.flags = {};
          g.flags[eff.set] = true;
        }
      } else if (key === 'gold') {
        gainReward(0, eff.gold);
      } else if (key === 'xp') {
        gainReward(eff.xp, 0);
      } else if (key === 'rest') {
        restParty();
      } else if (key === 'stage') {
        if (typeof eff.stage === 'string' && eff.stage) g.stage = eff.stage;
      }
    }
  }

  function runEffects(list, done, spk) {
    var source = Array.isArray(list) ? list : [];
    var hadCrossing = !!(g && isPlainObject(g.flags) && g.flags.crossing);
    var bridgeCutscene = !hadCrossing && !!effectEvent &&
      isShrineActivation(effectEvent, source) && effectsSetFlag(source, 'crossing');
    applyPermanentEffects(source);
    if (bridgeCutscene) {
      bridgeCutscene = !!(g && isPlainObject(g.flags) && g.flags.crossing);
    }
    var queue = [];
    var bridgeQueued = false;
    for (var i = 0; i < source.length; i++) {
      var eff = source[i];
      var ekey = effectKey(eff);
      if (!isPermanentEffect(ekey)) {
        queue.push(eff);
        if (bridgeCutscene && !bridgeQueued && ekey === 'say') {
          queue.push({ __cutscene: 'bridge' });
          bridgeQueued = true;
        }
      }
    }
    effectQueue = queue;
    effectDone = typeof done === 'function' ? done : null;
    if (typeof spk === 'string') effectSpeaker = spk;
    /* Commit reward, flags, items and transaction effects before any
       interruptible dialogue, so a reload cannot replay or lose them. */
    saveGame();
    pumpEffects();
  }

  function pumpEffects() {
    if (!effectQueue) return;
    while (effectQueue && effectQueue.length) {
      var eff = effectQueue.shift();
      var key = effectKey(eff);
      if (!key) continue;
      if (key === '__cutscene') {
        var cutId = typeof eff.__cutscene === 'string' ? eff.__cutscene : '';
        if (cutId && startCutscene(cutId, function () { pumpEffects(); })) return;
        continue;
      }
      if (key === 'say') {
        var text = eff.say;
        if (text === null || text === undefined || text === '') continue;
        var pages = pagesFromSay(text, effectSpeaker);
        beginDialogue(pages, true, 'field', function () { pumpEffects(); });
        return;
      }
      if (key === 'go') {
        doTransfer(eff.go, effectEvent);
        continue;
      }
      if (key === 'service') {
        var kind = String(eff.service || '').toLowerCase();
        if (!SERVICES[kind]) continue;
        openTown(kind, function () { pumpEffects(); }, effectBusiness);
        if (!effectQueue || mode === 'town' || mode === 'menu' || mode === 'dialogue') return;
        continue;
      }
      if (key === 'battle') {
        /* A stray battle outside the partition still runs first. */
        var list = [eff].concat(effectQueue);
        var rest = effectQueue || [];
        effectQueue = null;
        runBattleEffects(list, rest, effectDone, effectSpeaker);
        return;
      }
      if (key === 'ending') {
        effectQueue = null;
        effectDone = null;
        effectSpeaker = '';
        effectBusiness = undefined;
        effectEvent = undefined;
        clearEventBattle();
        startEnding();
        return;
      }
      if (isPermanentEffect(key)) applyPermanentEffects([eff]);
    }
    var done = effectDone;
    effectQueue = null;
    effectDone = null;
    effectSpeaker = '';
    effectBusiness = undefined;
    effectEvent = undefined;
    if (typeof done === 'function') done();
    else if (mode === 'field') saveGame();
  }

  function runBattleEffects(effects, rest, done, spk) {
    var battles = [];
    for (var i = 0; i < effects.length; i++) {
      var eff = effects[i];
      if (effectKey(eff) === 'battle') battles.push(eff.battle);
    }
    if (!battles.length) {
      runEffects(rest, done, spk);
      return;
    }
    effectSpeaker = spk || '';
    pendingBattleQueue = battles.slice();
    pendingBattleRest = Array.isArray(rest) ? rest.slice() : [];
    pendingBattleAfter = typeof done === 'function' ? done : function () { saveGame(); };
    startNextEventBattle();
  }

  function startNextEventBattle() {
    if (!pendingBattleQueue || !pendingBattleQueue.length) {
      var rest = pendingBattleRest || [];
      var after = pendingBattleAfter || function () { saveGame(); };
      var spk = effectSpeaker;
      pendingBattleQueue = null;
      pendingBattleRest = null;
      pendingBattleAfter = null;
      runEffects(rest, after, spk);
      return;
    }
    var b = pendingBattleQueue.shift();
    var bossCut = bossCutsceneIdFor(b && b.ids);
    if (bossCut && cutsceneKnown(bossCut) &&
        startCutscene(bossCut, function () { launchEventBattle(b); })) {
      return;
    }
    launchEventBattle(b);
  }

  function launchEventBattle(b) {
    if (!b || !Array.isArray(b.ids)) {
      clearEventBattle();
      mode = 'field';
      return;
    }
    var started = startBattle(b.ids, {
      wonId: (typeof b.id === 'string' && b.id) ? b.id : null,
      onVictory: function () { startNextEventBattle(); },
      onDefeat: function () { clearEventBattle(); },
      onEscape: function () { clearEventBattle(); }
    });
    if (!started) {
      clearEventBattle();
      effectQueue = null;
      effectDone = null;
      effectSpeaker = '';
      effectBusiness = undefined;
      effectEvent = undefined;
      beginDialogue(pagesFromSay('The battle could not begin.', ''), true, 'field', null);
    }
  }

  function triggerEvent(ev) {
    if (!g || !isPlainObject(ev)) return;
    faceResidentTowardPlayer(ev);
    effectBusiness = ev.business;
    var cases = Array.isArray(ev.cases) ? ev.cases : null;
    if (!cases) {
      if (Array.isArray(ev.effects)) cases = [{ effects: ev.effects }];
      else cases = [];
    }
    var picked = null;
    for (var i = 0; i < cases.length; i++) {
      var c = cases[i];
      if (!isPlainObject(c)) continue;
      if (atlasTest(g, c.when)) { picked = c; break; }
    }
    if (!picked) {
      effectBusiness = undefined;
      if (mode === 'field') saveGame();
      return;
    }
    var effects = Array.isArray(picked.effects) ? picked.effects : [];
    if (!checkEffectsAtomic(effects)) {
      effectBusiness = undefined;
      if (mode === 'field') saveGame();
      return;
    }
    if (!effects.length) {
      effectBusiness = undefined;
      if (mode === 'field') saveGame();
      return;
    }
    var battles = [], rest = [];
    for (var j = 0; j < effects.length; j++) {
      if (effectKey(effects[j]) === 'battle') battles.push(effects[j].battle);
      else rest.push(effects[j]);
    }
    var spk = typeof ev.name === 'string' ? ev.name : '';
    effectEvent = ev;
    if (isShrineActivation(ev, effects)) {
      beginSceneTransition(transitionKind('magic', 'spiral'), pacingCut('magic'), null);
    }
    if (battles.length) {
      runBattleEffects(effects, rest, function () { saveGame(); }, spk);
    } else {
      runEffects(rest, function () { saveGame(); }, spk);
    }
  }

  /* ------------------------------------------------------------------ *
   * Town services and pause menu
   * ------------------------------------------------------------------ */
  var menuDone = null;

  function fallbackTown(kind, onDone) {
    if (kind === 'menu') {
      mode = 'menu';
      menuReturn = 'field';
      menuDone = typeof onDone === 'function' ? onDone : null;
      clearPresses();
      return;
    }
    mode = 'field';
    clearPresses();
    if (kind === 'inn' || kind === 'temple') {
      restParty();
      if (!effectQueue) saveGame();
      beginDialogue(pagesFromSay(kind === 'inn' ? 'You rest at the inn. HP and MP are fully restored.' : 'The temple blesses the party. The fallen rise again.', ''), true, 'field', function () {
        if (typeof onDone === 'function') onDone();
        else saveGame();
      });
      return;
    }
    var msg = kind === 'tavern' ? 'The tavern hums with quiet rumors.' :
      (kind === 'smith' ? 'The smith is at the forge.' : 'The shop shelves are neatly stocked.');
    beginDialogue(pagesFromSay(msg, ''), true, 'field', function () {
      if (typeof onDone === 'function') onDone();
      else saveGame();
    });
  }

  function openTown(kind, onDone, business) {
    if (!g) return;
    kind = String(kind == null ? 'menu' : kind).toLowerCase();
    var T = window.Town;
    if (!T || typeof T.open !== 'function') {
      fallbackTown(kind, onDone);
      return;
    }
    mode = 'town';
    townKind = kind;
    menuReturn = 'field';
    clearPresses();
    if (!effectQueue) saveGame();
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
        if (!effectQueue) saveGame();
      }
      if (typeof onDone === 'function') onDone();
    }
    try {
      T.open(g, kind, close, business);
    } catch (err) {
      if (token === townToken) {
        finished = true;
        townToken++;
        mode = 'field';
        townKind = null;
        fallbackTown(kind, onDone);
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
        if (!effectQueue) saveGame();
      }
    }
  }

  function openMenu() {
    if (!g || mode !== 'field') return;
    move = null;
    openTown('menu', function () { saveGame(); });
  }

  function closeFallbackMenu() {
    if (mode !== 'menu') return;
    mode = menuReturn || 'field';
    clearPresses();
    var done = menuDone;
    menuDone = null;
    if (typeof done === 'function') done();
    else saveGame();
  }

  /* ------------------------------------------------------------------ *
   * Movement, encounters, battles and transfers
   * ------------------------------------------------------------------ */
  function isResidentEvent(ev) {
    if (!isPlainObject(ev)) return false;
    var art = String(ev.art || '').toLowerCase();
    if (art === 'npc' || art === 'pet') return true;
    if (art === 'maren' || art === 'elder' || art === 'scholar' || art === 'fisher' ||
        art === 'innkeeper' || art === 'smith' || art === 'merchant' || art === 'shop' ||
        art === 'shopkeeper' || art === 'priest' || art === 'temple' || art === 'shrine' ||
        art === 'tavern' || art === 'bard' || art === 'traveler' || art === 'villager' ||
        art === 'guard' || art === 'sailor' || art === 'worker' || art === 'child' ||
        art === 'cat' || art === 'dog') return true;
    return isPlainObject(ev.motion);
  }

  function residentKeyFor(ev, idx) {
    if (ev && typeof ev.id === 'string' && ev.id) return ev.id;
    return '#' + idx;
  }

  function clearResidentOverlay() {
    var A = window.Atlas;
    if (A && typeof A.clearNpcPositions === 'function') {
      try { A.clearNpcPositions(); } catch (err) { /* ignore */ }
    }
  }

  function publishResidentOverlay() {
    var A = window.Atlas;
    if (!g || !A || typeof A.setNpcPositions !== 'function') return;
    var positions = {};
    for (var i = 0; i < residentOrder.length; i++) {
      var st = residentOrder[i];
      var x = Math.floor(st.x);
      var y = Math.floor(st.y);
      var drawX = (typeof st.drawX === 'number' && isFinite(st.drawX)) ? st.drawX : x;
      var drawY = (typeof st.drawY === 'number' && isFinite(st.drawY)) ? st.drawY : y;
      var rec = { x: x, y: y, drawX: drawX, drawY: drawY, facing: st.facing };
      if (st.walking) {
        rec.walking = true;
        if (typeof st.facing === 'string' && DIRS[st.facing]) rec.moveDir = st.facing;
      }
      positions[st.key] = rec;
    }
    try { A.setNpcPositions(g.map, positions); } catch (err) { /* ignore */ }
  }

  function initResidents() {
    residentMapId = (g && typeof g.map === 'string') ? g.map : '';
    residentElapsed = 0;
    residentTick = 0;
    residentState = {};
    residentOrder = [];
    clearResidentOverlay();
    if (!g) return;
    var map = mapOf(g.map);
    if (!map) return;
    var list = Array.isArray(map.events) ? map.events : [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!isResidentEvent(e) || !atlasTest(g, e.when)) continue;
      var x = Math.floor(Number(e.x));
      var y = Math.floor(Number(e.y));
      if (!isFinite(x) || !isFinite(y)) continue;
      var key = residentKeyFor(e, i);
      if (Object.prototype.hasOwnProperty.call(residentState, key)) key = key + '#' + i;
      var facing = DIRS[e.facing] ? e.facing : 'down';
      var st = {
        key: key,
        x: x,
        y: y,
        homeX: x,
        homeY: y,
        facing: facing,
        baseFacing: facing,
        motion: isPlainObject(e.motion) ? e.motion : null,
        wp: 0,
        tick: 0,
        timer: (residentHash(key) % 720) / 1000,
        walking: false,
        walkElapsed: 0,
        fromX: x,
        fromY: y,
        drawX: x,
        drawY: y
      };
      residentState[key] = st;
      residentOrder.push(st);
    }
    publishResidentOverlay();
  }

  function invalidateResidents() {
    residentMapId = null;
    residentState = {};
    residentOrder = [];
    residentElapsed = 0;
    residentTick = 0;
    clearResidentOverlay();
  }

  function ensureResidents() {
    if (!g) return;
    if (residentMapId !== g.map) initResidents();
  }

  function residentByEvent(ev) {
    if (!ev) return null;
    if (typeof ev.id === 'string' && residentState[ev.id]) return residentState[ev.id];
    for (var i = 0; i < residentOrder.length; i++) {
      var st = residentOrder[i];
      if (st.x === ev.x && st.y === ev.y) return st;
    }
    return null;
  }

  function faceResidentToward(st, px, py) {
    if (!st || !isFinite(px) || !isFinite(py)) return;
    var dx = px - st.x;
    var dy = py - st.y;
    if (dx === 0 && dy === 0) return;
    if (Math.abs(dx) > Math.abs(dy)) st.facing = dx < 0 ? 'left' : 'right';
    else if (dy !== 0) st.facing = dy < 0 ? 'up' : 'down';
    else st.facing = dx < 0 ? 'left' : 'right';
  }

  function faceResidentTowardPlayer(ev) {
    if (!g || !isResidentEvent(ev)) return;
    ensureResidents();
    var st = residentByEvent(ev);
    if (!st) return;
    faceResidentToward(st, g.x, g.y);
    publishResidentOverlay();
  }

  function faceAdjacentResidents() {
    if (!g) return;
    for (var i = 0; i < residentOrder.length; i++) {
      var st = residentOrder[i];
      var kind = st.motion && typeof st.motion.kind === 'string'
        ? st.motion.kind.toLowerCase() : '';
      if (kind === 'wander' || kind === 'patrol') continue;
      var dist = Math.abs(st.x - g.x) + Math.abs(st.y - g.y);
      if (dist === 1) faceResidentToward(st, g.x, g.y);
      else if (dist > 1 && st.facing !== st.baseFacing) st.facing = st.baseFacing;
    }
  }

  function residentReservedTiles() {
    var res = {};
    if (!g) return res;
    function add(x, y) {
      x = Math.floor(Number(x));
      y = Math.floor(Number(y));
      if (!isFinite(x) || !isFinite(y)) return;
      res[x + ',' + y] = true;
    }
    var map = mapOf(g.map);
    if (map && isPlainObject(map.spawns)) {
      for (var sk in map.spawns) {
        if (!own(map.spawns, sk)) continue;
        var sp = map.spawns[sk];
        if (isPlainObject(sp)) add(sp.x, sp.y);
      }
    }
    var A = window.Atlas;
    var builds = A && typeof A.buildings === 'function' ? A.buildings(g) : [];
    for (var i = 0; i < builds.length; i++) {
      var b = builds[i];
      if (!b || !b.active) continue;
      var dx = Number(b.doorX);
      var dy = Number(b.doorY);
      if (!isFinite(dx) || !isFinite(dy)) continue;
      add(dx, dy);
      add(dx, dy + 1);
      add(dx - 1, dy + 1);
      add(dx + 1, dy + 1);
    }
    var active = atlasEvents(g);
    for (var j = 0; j < active.length; j++) {
      var ev = active[j];
      if (!ev || ev._building || ev.building) continue;
      if (String(ev.art || '').toLowerCase() !== 'door') continue;
      add(ev.x, ev.y);
      add(ev.x, ev.y - 1);
      add(ev.x, ev.y + 1);
      add(ev.x - 1, ev.y);
      add(ev.x + 1, ev.y);
    }
    add(g.x, g.y);
    if (move) {
      add(move.fx, move.fy);
      add(move.tx, move.ty);
    }
    return res;
  }

  function residentBaseWalk(x, y) {
    var A = window.Atlas;
    if (!A || typeof A.tile !== 'function') return false;
    var t = A.tile(g, x, y, { ignoreNpc: true });
    return !!(t && t.walk === true);
  }

  function residentOccupant(st, x, y) {
    for (var i = 0; i < residentOrder.length; i++) {
      var other = residentOrder[i];
      if (other === st) continue;
      if (other.x === x && other.y === y) return other;
      if (other.walking && other.fromX === x && other.fromY === y) return other;
    }
    return null;
  }

  function residentBlocksPlayerTile(x, y) {
    for (var i = 0; i < residentOrder.length; i++) {
      var st = residentOrder[i];
      if (st.x === x && st.y === y) return true;
      if (st.walking && st.fromX === x && st.fromY === y) return true;
    }
    return false;
  }

  function residentPreservesPaths(st, cx, cy, reserved) {
    var map = mapOf(g.map);
    if (!map) return true;
    var rows = Array.isArray(map.rows) ? map.rows : [];
    var h = rows.length;
    if (!h) return true;
    var w = String(rows[0] || '').length;
    if (!w) return true;
    var rootX = g.x, rootY = g.y;
    if (!residentBaseWalk(rootX, rootY) || residentOccupant(st, rootX, rootY)) {
      rootX = -1; rootY = -1;
      for (var rk in reserved) {
        if (!own(reserved, rk)) continue;
        var parts = rk.split(',');
        var rx = Number(parts[0]), ry = Number(parts[1]);
        if (residentBaseWalk(rx, ry) && !residentOccupant(st, rx, ry) &&
            !(rx === cx && ry === cy)) {
          rootX = rx; rootY = ry; break;
        }
      }
    }
    if (rootX < 0 || rootY < 0) return true;

    function bfs(blockX, blockY) {
      var seen = {};
      var startKey = rootX + ',' + rootY;
      if (residentOccupant(st, rootX, rootY)) return seen;
      seen[startKey] = true;
      var queue = [{ x: rootX, y: rootY }];
      var head = 0;
      while (head < queue.length) {
        var cur = queue[head++];
        var dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
        for (var d = 0; d < dirs.length; d++) {
          var nx = cur.x + dirs[d][0];
          var ny = cur.y + dirs[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          var k = nx + ',' + ny;
          if (seen[k]) continue;
          if (nx === blockX && ny === blockY) continue;
          if (!residentBaseWalk(nx, ny)) continue;
          if (residentOccupant(st, nx, ny)) continue;
          seen[k] = true;
          queue.push({ x: nx, y: ny });
        }
      }
      return seen;
    }

    var before = bfs(-9999, -9999);
    var candidateKey = cx + ',' + cy;
    var keys = [];
    for (var rk2 in before) {
      if (!own(before, rk2) || rk2 === candidateKey) continue;
      keys.push(rk2);
    }
    if (!keys.length) return true;
    var after = bfs(cx, cy);
    for (var ki = 0; ki < keys.length; ki++) {
      if (!after[keys[ki]]) return false;
    }
    return true;
  }

  function residentCanStep(st, x, y, reserved) {
    if (!isFinite(x) || !isFinite(y)) return false;
    x = Math.floor(x);
    y = Math.floor(y);
    var k = x + ',' + y;
    if (reserved[k]) return false;
    if (!residentBaseWalk(x, y)) return false;
    if (residentOccupant(st, x, y)) return false;
    return residentPreservesPaths(st, x, y, reserved);
  }

  function residentHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function residentNextStep(st, tx, ty, reserved) {
    var map = mapOf(g.map);
    var rows = map && Array.isArray(map.rows) ? map.rows : [];
    var h = rows.length;
    var w = h ? String(rows[0] || '').length : 0;
    if (!w || !h) return null;
    if (st.x === tx && st.y === ty) return null;
    var startKey = st.x + ',' + st.y;
    var seen = {};
    seen[startKey] = true;
    var queue = [{ x: st.x, y: st.y, fx: null, fy: null }];
    var head = 0;
    var dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    while (head < queue.length) {
      var cur = queue[head++];
      for (var d = 0; d < dirs.length; d++) {
        var nx = cur.x + dirs[d][0];
        var ny = cur.y + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var k = nx + ',' + ny;
        if (seen[k]) continue;
        if (!residentBaseWalk(nx, ny)) continue;
        if (residentOccupant(st, nx, ny)) continue;
        if (reserved[k]) continue;
        var fx = cur.fx === null ? nx : cur.fx;
        var fy = cur.fy === null ? ny : cur.fy;
        if (nx === tx && ny === ty) return { x: fx, y: fy };
        seen[k] = true;
        queue.push({ x: nx, y: ny, fx: fx, fy: fy });
      }
    }
    return null;
  }

  function residentStepFor(st, reserved) {
    var motion = st.motion;
    if (!isPlainObject(motion) || typeof motion.kind !== 'string') return null;
    var kind = motion.kind.toLowerCase();
    if (kind === 'wander') {
      var radius = Number(motion.radius);
      if (!isFinite(radius) || radius < 0) radius = 2;
      radius = Math.floor(radius);
      var dirs = [
        { x: 0, y: -1, facing: 'up' },
        { x: 1, y: 0, facing: 'right' },
        { x: 0, y: 1, facing: 'down' },
        { x: -1, y: 0, facing: 'left' }
      ];
      var candidates = [];
      for (var i = 0; i < dirs.length; i++) {
        var nx = st.x + dirs[i].x;
        var ny = st.y + dirs[i].y;
        if (Math.abs(nx - st.homeX) + Math.abs(ny - st.homeY) > radius) continue;
        if (!residentCanStep(st, nx, ny, reserved)) continue;
        candidates.push({ x: nx, y: ny, facing: dirs[i].facing });
      }
      if (!candidates.length) return null;
      var seed = residentHash(st.key + ':' + residentTick + ':' + st.tick);
      return candidates[seed % candidates.length];
    }
    if (kind === 'patrol') {
      var raw = Array.isArray(motion.points) ? motion.points : [];
      var pts = [];
      for (var p = 0; p < raw.length; p++) {
        if (!isPlainObject(raw[p])) continue;
        var px = Number(raw[p].x);
        var py = Number(raw[p].y);
        if (!isFinite(px) || !isFinite(py)) continue;
        pts.push({ x: Math.floor(px), y: Math.floor(py) });
      }
      if (!pts.length) return null;
      if (st.wp < 0 || st.wp >= pts.length) st.wp = 0;
      for (var guard = 0; guard < pts.length; guard++) {
        var cur = pts[st.wp];
        if (st.x === cur.x && st.y === cur.y) {
          st.wp = (st.wp + 1) % pts.length;
          continue;
        }
        break;
      }
      var target = pts[st.wp];
      if (st.x === target.x && st.y === target.y) return null;
      var next = residentNextStep(st, target.x, target.y, reserved);
      if (!next) return null;
      if (!residentCanStep(st, next.x, next.y, reserved)) return null;
      var facing = 'down';
      if (next.x > st.x) facing = 'right';
      else if (next.x < st.x) facing = 'left';
      else if (next.y < st.y) facing = 'up';
      return { x: next.x, y: next.y, facing: facing };
    }
    return null;
  }

  function moveResident(st, reserved) {
    st.tick += 1;
    var step = residentStepFor(st, reserved);
    if (!step) return false;
    st.fromX = st.x;
    st.fromY = st.y;
    st.x = step.x;
    st.y = step.y;
    st.facing = step.facing;
    st.walking = true;
    st.walkElapsed = 0;
    st.drawX = st.fromX;
    st.drawY = st.fromY;
    return true;
  }

  function updateResidentDraw(st) {
    if (st.walking) {
      var p = st.walkElapsed / RESIDENT_WALK;
      if (!isFinite(p) || p < 0) p = 0;
      if (p > 1) p = 1;
      st.drawX = st.fromX + (st.x - st.fromX) * p;
      st.drawY = st.fromY + (st.y - st.fromY) * p;
    } else {
      st.drawX = st.x;
      st.drawY = st.y;
    }
  }

  function updateResidents(dt) {
    if (!g || mode !== 'field' || dialogue) return;
    ensureResidents();
    faceAdjacentResidents();
    if (!residentOrder.length) {
      publishResidentOverlay();
      return;
    }
    var delta = (isFinite(dt) && dt > 0) ? dt : 0;
    var reserved = null;
    for (var i = 0; i < residentOrder.length; i++) {
      var st = residentOrder[i];
      if (delta > 0) {
        st.timer += delta;
        if (st.walking) {
          st.walkElapsed += delta;
          if (st.walkElapsed >= RESIDENT_WALK) {
            st.walking = false;
            st.walkElapsed = 0;
          }
        }
      }
      if (delta > 0 && st.timer >= RESIDENT_STEP) {
        var skipped = Math.floor(st.timer / RESIDENT_STEP);
        st.timer -= skipped * RESIDENT_STEP;
        if (!st.walking) {
          if (!reserved) reserved = residentReservedTiles();
          residentTick += 1;
          moveResident(st, reserved);
        }
      }
      updateResidentDraw(st);
    }
    publishResidentOverlay();
  }

  function eventAt(x, y) {
    if (!g) return null;
    var list = atlasEvents(g);
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (!isPlainObject(ev)) continue;
      var ex = toInt(ev.x, null, null, -1);
      var ey = toInt(ev.y, null, null, -1);
      if (isResidentEvent(ev) && ev.walking === true) {
        var drawX = Number(ev.drawX);
        var drawY = Number(ev.drawY);
        if (isFinite(drawX) && isFinite(drawY)) {
          ex = Math.round(drawX);
          ey = Math.round(drawY);
        }
      }
      if (ex === x && ey === y) return ev;
    }
    return null;
  }

  function startStep(nx, ny, dir) {
    stepFrame = stepFrame === 1 ? 2 : 1;
    move = {
      fx: g.x, fy: g.y,
      tx: nx, ty: ny,
      dir: dir,
      elapsed: 0,
      dur: STEP_TIME
    };
  }

  function tryStartMove(dir) {
    if (mode !== 'field' || move || !g) return;
    var d = DIRS[dir];
    if (!d) return;
    g.facing = dir;
    var nx = g.x + d.dx;
    var ny = g.y + d.dy;
    var ev = eventAt(nx, ny);
    if (ev) {
      triggerEvent(ev);
      return;
    }
    if (residentBlocksPlayerTile(nx, ny)) return;
    var tile = atlasTile(g, nx, ny);
    if (!tile || tile.walk !== true) return;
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
    var ev = eventAt(tx, ty);
    if (ev) triggerEvent(ev);
  }

  function rngValue() {
    var RPG = window.RPG;
    if (RPG && typeof RPG.random === 'function') {
      try { return Number(RPG.random(g)); } catch (err) { /* fallback */ }
    }
    var s = ((toInt(g.rng, 0, 4294967295, 12345) >>> 0) + 0x6D2B79F5) >>> 0;
    g.rng = s;
    var t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function checkEncounter() {
    if (!g) return false;
    if (encounterGrace > 0) { encounterGrace--; return false; }
    if (encounterCooldown > 0) { encounterCooldown--; return false; }
    var map = mapOf(g.map);
    if (!map || !isPlainObject(map.encounters)) return false;
    var tile = atlasTile(g, g.x, g.y);
    if (!tile || tile.walk !== true || tile.encounter !== true) return false;
    var enc = map.encounters;
    var chance = Number(enc.chance);
    if (!isFinite(chance) || chance <= 0) return false;
    var groups = [];
    if (Array.isArray(enc.groups)) {
      for (var i = 0; i < enc.groups.length; i++) {
        var grp = enc.groups[i];
        if (Array.isArray(grp) && grp.length) groups.push(grp);
      }
    }
    if (!groups.length) return false;
    if (rngValue() >= chance / 100) return false;
    var pick = groups[Math.min(groups.length - 1, Math.floor(rngValue() * groups.length))];
    if (!pick || !pick.length) return false;
    var ids = [];
    for (var j = 0; j < pick.length; j++) if (typeof pick[j] === 'string' && pick[j]) ids.push(pick[j]);
    if (!ids.length) return false;
    encounterCooldown = BATTLE_GRACE;
    return startBattle(ids, { random: true });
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
    if (checkEncounter()) return;
    if (mode === 'field' && !move) continueMovement();
  }

  function hasHeldInput() {
    var k;
    for (k in heldKeys) if (own(heldKeys, k)) return true;
    for (k in pointerTokens) if (own(pointerTokens, k)) return true;
    return false;
  }

  function updateFightArmed() {
    if (mode === 'fight' && !hasHeldInput()) fightArmed = true;
  }

  /* ------------------------------------------------------------------ *
   * Scene transitions: snapshot the last completed frame (`from`) and the
   * freshly rendered destination (`to`), then delegate to SceneFX.
   * ------------------------------------------------------------------ */
  function transitionKind(key, fallback) {
    var b = book();
    var cat = b && isPlainObject(b.catalog) ? b.catalog : null;
    var tr = cat && isPlainObject(cat.transitions) ? cat.transitions : null;
    var k = tr && typeof tr[key] === 'string' && tr[key] ? tr[key] : '';
    return k || fallback || 'wipe';
  }

  function enemyRecord(id) {
    var b = book();
    var cat = b && isPlainObject(b.catalog) ? b.catalog : null;
    if (!cat || !isPlainObject(cat.enemies)) return null;
    var enemies = cat.enemies;
    if (own(enemies, id) && isPlainObject(enemies[id])) return enemies[id];
    var aliases = isPlainObject(cat.enemyAliases) ? cat.enemyAliases : null;
    var real = aliases && own(aliases, id) ? aliases[id] : null;
    if (typeof real === 'string' && own(enemies, real) && isPlainObject(enemies[real])) return enemies[real];
    return null;
  }

  function effectsContainSet(list) {
    if (!Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i++) {
      var eff = list[i];
      if (effectKey(eff) === 'set' && typeof eff.set === 'string' && eff.set) return true;
    }
    return false;
  }

  function isShrineActivation(ev, effects) {
    if (!ev || !effectsContainSet(effects)) return false;
    var art = typeof ev.art === 'string' ? ev.art.toLowerCase() : '';
    var id = typeof ev.id === 'string' ? ev.id.toLowerCase() : '';
    return art === 'shrine' || art === 'altar' || id.indexOf('shrine') >= 0;
  }

  function heroPixelOrigin() {
    if (!g) return { x: W / 2, y: H / 2 };
    var map = mapOf(g.map);
    var profile = map && typeof map.profile === 'string' ? map.profile : '';
    var gx = Number(g.x);
    var gy = Number(g.y);
    if (!isFinite(gx)) gx = 0;
    if (!isFinite(gy)) gy = 0;
    var footX = (gx + 0.5) * TS;
    var footY = (gy + 0.5) * TS;
    if (map && (profile === 'overworld' || profile === 'local')) {
      var rows = Array.isArray(map.rows) ? map.rows : [];
      var mw = rows.length && typeof rows[0] === 'string' ? rows[0].length * TS : 0;
      var mh = rows.length * TS;
      var offX;
      if (mw <= W) offX = Math.floor((W - mw) / 2);
      else offX = -clamp(Math.round(footX - W / 2), 0, mw - W);
      var offY;
      if (mh <= H) offY = Math.floor((H - mh) / 2);
      else if (profile === 'overworld') offY = -clamp(Math.round(footY - 160), 0, mh - H);
      else offY = -clamp(Math.round(footY - H / 2), 0, mh - H);
      return {
        x: clamp(Math.round(footX + offX), 0, W),
        y: clamp(Math.round(footY + offY), 0, H)
      };
    }
    return {
      x: clamp(Math.round(footX), 0, W),
      y: clamp(Math.round(footY), 0, H)
    };
  }

  function makeFadeBuffer() {
    if (typeof document === 'undefined' || !document.createElement) return null;
    var c = document.createElement('canvas');
    if (!c || typeof c.getContext !== 'function') return null;
    c.width = W;
    c.height = H;
    var x = c.getContext('2d');
    if (!x) return null;
    if ('imageSmoothingEnabled' in x) x.imageSmoothingEnabled = false;
    return { canvas: c, ctx: x };
  }

  function ensureFadeBuffers() {
    if (!fadeCanvas || !fadeCtx) {
      var f = makeFadeBuffer();
      if (!f) return false;
      fadeCanvas = f.canvas;
      fadeCtx = f.ctx;
    }
    if (!toCanvas || !toCtx) {
      var t = makeFadeBuffer();
      if (!t) return false;
      toCanvas = t.canvas;
      toCtx = t.ctx;
    }
    if (!lastFrameCanvas || !lastFrameCtx) {
      var l = makeFadeBuffer();
      if (!l) return false;
      lastFrameCanvas = l.canvas;
      lastFrameCtx = l.ctx;
    }
    return true;
  }

  function rememberLastFrame() {
    if (!ctx || !canvas) return;
    if (!ensureFadeBuffers()) return;
    try {
      lastFrameCtx.globalAlpha = 1;
      lastFrameCtx.globalCompositeOperation = 'source-over';
      lastFrameCtx.clearRect(0, 0, W, H);
      lastFrameCtx.drawImage(canvas, 0, 0, W, H);
      lastFrameValid = true;
    } catch (err) {
      lastFrameValid = false;
    }
  }

  function beginSceneTransition(kind, duration, origin) {
    if (!ctx || !canvas || !ensureFadeBuffers()) { battleFade = null; return; }
    var source = lastFrameValid ? lastFrameCanvas : canvas;
    try {
      fadeCtx.globalAlpha = 1;
      fadeCtx.globalCompositeOperation = 'source-over';
      fadeCtx.clearRect(0, 0, W, H);
      fadeCtx.drawImage(source, 0, 0, W, H);
    } catch (err) {
      battleFade = null;
      return;
    }
    var dur = (typeof duration === 'number' && isFinite(duration) && duration > 0) ? duration : pacingCut('fixed');
    var org = null;
    if (origin && typeof origin === 'object' && isFinite(Number(origin.x)) && isFinite(Number(origin.y))) {
      org = { x: Number(origin.x), y: Number(origin.y) };
    }
    battleFade = {
      elapsed: 0,
      duration: dur,
      kind: typeof kind === 'string' && kind ? kind : 'wipe',
      origin: org
    };
  }

  function clearBattleFade() {
    battleFade = null;
  }

  function updateBattleFade(dt) {
    if (!battleFade) return;
    if (!(dt > 0)) return;
    battleFade.elapsed += dt;
    if (battleFade.elapsed >= battleFade.duration) battleFade = null;
  }

  function drawBattleFade() {
    if (!battleFade || !fadeCanvas || !toCanvas || !ctx) return;
    var FX = window.SceneFX;
    if (!FX || typeof FX.draw !== 'function') return;
    var p = battleFade.elapsed / battleFade.duration;
    if (!(p >= 0)) p = 0;
    if (p > 1) p = 1;
    try {
      toCtx.globalAlpha = 1;
      toCtx.globalCompositeOperation = 'source-over';
      toCtx.clearRect(0, 0, W, H);
      toCtx.drawImage(canvas, 0, 0, W, H);
    } catch (err) {
      return;
    }
    try {
      FX.draw(ctx, fadeCanvas, toCanvas, battleFade.kind, p,
        battleFade.origin ? { x: battleFade.origin.x, y: battleFade.origin.y } : undefined);
    } catch (err) { /* destination frame is already on screen */ }
  }

  function battleEnterSpec(ids) {
    var boss = false;
    var entrance = '';
    for (var i = 0; i < ids.length; i++) {
      var rec = enemyRecord(ids[i]);
      if (!rec) continue;
      if (rec.boss === true) boss = true;
      if (!entrance && isPlainObject(rec.effects) && typeof rec.effects.entrance === 'string' && rec.effects.entrance) {
        entrance = rec.effects.entrance;
      }
    }
    if (boss) return { kind: transitionKind('boss', 'mosaic'), duration: pacingCut('boss'), origin: null, boss: true };
    return { kind: entrance || transitionKind('fixed', 'blinds'), duration: pacingCut('fixed'), origin: null, boss: false };
  }

  function battleExitKind(status) {
    if (status === 'victory') return transitionKind('victory', 'tile');
    if (status === 'escaped') return transitionKind('escape', 'blinds');
    return transitionKind('defeat', 'palette');
  }

  function transferTransition(go, ev) {
    var srcMap = g ? mapOf(g.map) : null;
    var dstMap = mapOf(go.map);
    var srcProf = srcMap && typeof srcMap.profile === 'string' ? srcMap.profile : '';
    var dstProf = dstMap && typeof dstMap.profile === 'string' ? dstMap.profile : '';
    var spawn = typeof go.spawn === 'string' ? go.spawn : '';
    var evArt = ev && typeof ev.art === 'string' ? ev.art.toLowerCase() : '';
    var evProp = ev && typeof ev.prop === 'string' ? ev.prop.toLowerCase() : '';
    var isStairs = evArt === 'stairs' || evArt === 'stairsup' || evArt === 'stairsdown' ||
      evProp.indexOf('stair') >= 0 || srcProf === 'tower' || dstProf === 'tower';
    if (isStairs) return { kind: transitionKind('stairs', 'wipe'), duration: pacingCut('stairs'), origin: null };
    var isGateway = !!(ev && (
      String(ev.template || '').toLowerCase() === 'gate' ||
      String(ev._building || '').toLowerCase() === 'gate' ||
      String(ev.id || '').toLowerCase() === 'gate' ||
      evArt === 'gate'
    ));
    var isBuilding = !!(ev && (ev._building || ev.building || evArt === 'door')) ||
      spawn.indexOf('return-') === 0;
    if (isBuilding && !isGateway) {
      return { kind: transitionKind('building', 'iris'), duration: pacingCut('building'), origin: heroPixelOrigin() };
    }
    var srcWild = !!(srcMap && srcProf === 'local' && srcMap.theme === 'wild');
    var dstWild = !!(dstMap && dstProf === 'local' && dstMap.theme === 'wild');
    if (srcWild || dstWild) {
      return { kind: transitionKind('local', 'checker'), duration: pacingCut('local'), origin: null };
    }
    return { kind: transitionKind('region', 'mosaic'), duration: pacingCut('region'), origin: null };
  }

  function fightInput(key) {
    if (mode !== 'fight' || !fightArmed) return;
    if (battleFade && battleFade.boss) return;
    fightArmed = false;
    var AF = window.AdventureFight;
    if (AF && typeof AF.input === 'function') {
      try { AF.input(key); } catch (err) { /* ignore */ }
    }
  }

  function startBattle(ids, opts) {
    if (!g || !Array.isArray(ids)) return false;
    var clean = [];
    for (var i = 0; i < ids.length && clean.length < 5; i++) {
      if (typeof ids[i] !== 'string') continue;
      var id = ids[i].trim();
      if (id) clean.push(id);
    }
    if (!clean.length) return false;
    var AF = window.AdventureFight;
    if (!AF || typeof AF.start !== 'function') return false;
    opts = isPlainObject(opts) ? opts : {};
    mode = 'fight';
    townToken++;
    clearPresses();
    fightArmed = !hasHeldInput();
    var md = mapOf(g.map);
    g.theme = md && typeof md.theme === 'string' ? md.theme : '';
    var token = ++fightToken;
    var session = { token: token, uid: opts.wonId || null, ids: clean.slice(), opts: opts };
    activeFight = session;
    var called = false;
    try {
      AF.start(g, clean.slice(), function (result) {
        if (called) return;
        called = true;
        if (token !== fightToken) return;
        resolveBattle(session, result || {}, opts);
      });
    } catch (err) {
      if (token === fightToken) {
        fightToken++;
        activeFight = null;
        mode = 'field';
        clearPresses();
        encounterGrace = Math.max(encounterGrace, 1);
      }
      return false;
    }
    if (token === fightToken && mode === 'fight' && activeFight === session) {
      var spec = opts.random === true
        ? { kind: transitionKind('random', 'radial'), duration: pacingCut('random'), origin: heroPixelOrigin() }
        : battleEnterSpec(clean);
      beginSceneTransition(spec.kind, spec.duration, spec.origin);
      if (spec.boss && battleFade) battleFade.boss = true;
    }
    return true;
  }

  function resolveBattle(session, result, opts) {
    if (!g) return;
    fightToken++;
    activeFight = null;
    mode = 'field';
    move = null;
    bufferedDir = null;
    stepFrame = 2;
    clearPresses();
    encounterGrace = 0;
    encounterCooldown = BATTLE_GRACE;
    var status = result && result.status;
    if (status !== 'victory' && status !== 'escaped' && status !== 'defeat') status = 'defeat';
    beginSceneTransition(battleExitKind(status),
      pacingCut(status === 'victory' ? 'victory' : (status === 'escaped' ? 'escape' : 'defeat')), null);

    if (status === 'victory') {
      var uid = (opts && typeof opts.wonId === 'string' && opts.wonId) ? opts.wonId : '';
      var alreadyWon = !!(uid && isPlainObject(g.won) && g.won[uid]);
      if (!alreadyWon) {
        var gained = gainReward(result.xp, result.gold);
        if (typeof result.drop === 'string' && result.drop) addItem(result.drop, 1);
        lastReward = { xp: gained.xp, gold: gained.gold };
        if (uid) {
          if (!isPlainObject(g.won)) g.won = {};
          g.won[uid] = true;
        }
      } else {
        lastReward = { xp: 0, gold: 0 };
      }
      saveGame();
      if (opts && typeof opts.onVictory === 'function') opts.onVictory(result);
      return;
    }

    if (status === 'escaped') {
      if (opts && typeof opts.onEscape === 'function') opts.onEscape(result);
      saveGame();
      return;
    }

    /* Defeat: restore the party and use the manifest recovery point. */
    restParty();
    var mf = manifestOf();
    var rec = mf && isPlainObject(mf.recovery) && typeof mf.recovery.map === 'string' && mapOf(mf.recovery.map) ? mf.recovery :
      (mf && isPlainObject(mf.entry) ? mf.entry : { map: firstMapId(), spawn: '' });
    var destMap = mapOf(rec.map) ? rec.map : firstMapId();
    var sp = spawnOrFallback(destMap, typeof rec.spawn === 'string' ? rec.spawn : '');
    if (!sp) sp = { x: 0, y: 0, facing: 'down' };
    g.map = destMap;
    g.x = sp.x;
    g.y = sp.y;
    g.facing = sp.facing;
    var md = mapOf(g.map);
    g.theme = md && typeof md.theme === 'string' ? md.theme : '';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    encounterGrace = ARRIVAL_GRACE;
    encounterCooldown = 0;
    clearPresses();
    invalidateResidents();
    saveGame();
    if (opts && typeof opts.onDefeat === 'function') opts.onDefeat(result);
    beginDialogue(pagesFromSay('You wake somewhere safe. The party is restored, and the road is still open.', ''), true, 'field', function () {
      saveGame();
    });
  }

  function doTransfer(go, ev) {
    if (!g || !isPlainObject(go) || typeof go.map !== 'string') return false;
    var dest = mapOf(go.map);
    if (!dest) return false;
    var sp = spawnOrFallback(go.map, typeof go.spawn === 'string' ? go.spawn : '');
    if (!sp) return false;
    var tr = transferTransition(go, ev);
    beginSceneTransition(tr.kind, tr.duration, tr.origin);
    g.map = go.map;
    g.x = sp.x;
    g.y = sp.y;
    g.facing = sp.facing;
    g.theme = typeof dest.theme === 'string' ? dest.theme : '';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    encounterGrace = ARRIVAL_GRACE;
    encounterCooldown = 0;
    clearPresses();
    invalidateResidents();
    saveGame();
    return true;
  }

  function startEnding() {
    if (!g) return;
    beginSceneTransition(transitionKind('magic', 'spiral'), pacingCut('magic'), null);
    var mf = manifestOf();
    if (mf && typeof mf.lightFlag === 'string' && mf.lightFlag) {
      if (!isPlainObject(g.flags)) g.flags = {};
      g.flags[mf.lightFlag] = true;
    }
    var entry = mf && isPlainObject(mf.entry) ? mf.entry : { map: g.map, spawn: '' };
    if (typeof entry.map === 'string' && mapOf(entry.map)) {
      var sp = spawnOrFallback(entry.map, typeof entry.spawn === 'string' ? entry.spawn : '');
      if (sp) {
        g.map = entry.map;
        g.x = sp.x;
        g.y = sp.y;
        g.facing = sp.facing;
        var md = mapOf(g.map);
        g.theme = md && typeof md.theme === 'string' ? md.theme : '';
      }
    }
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    encounterGrace = ARRIVAL_GRACE;
    encounterCooldown = 0;
    effectQueue = null;
    effectDone = null;
    effectSpeaker = '';
    effectBusiness = undefined;
    effectEvent = undefined;
    clearEventBattle();
    invalidateResidents();
    mode = 'beam';
    beamElapsed = 0;
    clearPresses();
    saveGame();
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
    encounterGrace = Math.max(encounterGrace, ARRIVAL_GRACE);
    var mf = manifestOf();
    if (mf && isPlainObject(mf.homeward) && doTransfer(mf.homeward)) return;
    saveGame();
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
    if (!controls || typeof controls.querySelectorAll !== 'function') return;
    var active = controls.querySelectorAll('.tbtn.active');
    for (var i = 0; i < active.length; i++) {
      if (active[i] && active[i].classList) active[i].classList.remove('active');
    }
  }

  function clearPresses() {
    presses.length = 0;
    bufferedDir = null;
    blockHeldMove = true;
    clearActiveButtons();
  }

  function releaseAllInputs() {
    heldKeys = {};
    pointerTokens = {};
    presses.length = 0;
    bufferedDir = null;
    blockHeldMove = true;
    if (cutscene) cutscene.cancelHeld = false;
    clearActiveButtons();
    updateFightArmed();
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
    if (mode === 'cutscene') return;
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
    var confirmKey = (code === 'KeyE' || code === 'Space' || code === 'Spacebar');
    var cancelKey = (code === 'Escape' || code === 'Esc');
    var startKey = (code === 'Enter' || code === 'NumpadEnter');
    if (!dir && !confirmKey && !cancelKey && !startKey) return;
    e.preventDefault();
    if (e.repeat || heldKeys[code]) return;
    heldKeys[code] = true;
    if (dir) {
      pressDir(dir, 'key:' + code);
      return;
    }
    if (confirmKey) { confirmAction(); return; }
    if (cancelKey) { cancelAction(); return; }
    if (startKey) startAction();
  }

  function onKeyUp(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var code = keyCodeOf(e);
    var dir = KEY_DIRS[code];
    var relevant = dir || code === 'KeyE' || code === 'Space' || code === 'Spacebar' ||
      code === 'Escape' || code === 'Esc' || code === 'Enter' || code === 'NumpadEnter';
    if (!relevant) return;
    e.preventDefault();
    delete heldKeys[code];
    if (code === 'Escape' || code === 'Esc') cutsceneCancelUp();
    if (dir) releaseDir('key:' + code);
    updateFightArmed();
  }

  function confirmAction() {
    if (loading || loadError) { if (loadError) retryLoad(); return; }
    if (mode === 'cutscene') return;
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
    if (loading || loadError) return;
    if (mode === 'cutscene') { cutsceneCancelDown(); return; }
    if (mode === 'confirm') {
      mode = 'title';
      syncGalleryLink();
      titleChoice = hasSave ? 0 : 1;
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
    if (loading || loadError) { if (loadError) retryLoad(); return; }
    if (mode === 'cutscene') return;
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
   * New game, continue and title confirmation
   * ------------------------------------------------------------------ */
  function resetTransient() {
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    cutscene = null;
    cutsceneToken++;
    dialogue = null;
    choice = null;
    activeFight = null;
    townKind = null;
    effectQueue = null;
    effectDone = null;
    effectSpeaker = '';
    effectBusiness = undefined;
    effectEvent = undefined;
    invalidateResidents();
    menuDone = null;
    beamElapsed = 0;
    encounterGrace = ARRIVAL_GRACE;
    encounterCooldown = 0;
    clearEventBattle();
    clearBattleFade();
    syncDialogueUI();
    clearPresses();
  }

  function titleConfirm() {
    if (loading || loadError) return;
    refreshHasSave();
    if (hasSave && titleChoice === 0) {
      continueGame();
      return;
    }
    if (!hasSave && !saveProblem && !legacyProblem) {
      startNewGame();
      return;
    }
    mode = 'confirm';
    syncGalleryLink();
    clearPresses();
  }

  function startNewGame() {
    storageRemove(saveKey());
    saveProblem = null;
    legacyProblem = null;
    pendingLegacy = null;
    g = newGameState();
    lastReward = { xp: 0, gold: 0 };
    resetTransient();
    mode = 'field';
    syncGalleryLink();
    saveGame();
    var mf = manifestOf();
    if (mf && typeof mf.intro === 'string' && mf.intro) {
      beginDialogue(pagesFromSay(mf.intro, ''), true, 'field', function () { saveGame(); });
    }
  }

  function continueGame() {
    var data = readSave();
    if (!data) {
      refreshHasSave();
      return false;
    }
    g = data;
    lastReward = { xp: 0, gold: 0 };
    resetTransient();
    mode = 'field';
    syncGalleryLink();
    clearPresses();
    hasSave = true;
    saveGame();
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Update and rendering
   * ------------------------------------------------------------------ */
  function update(dt) {
    updateBattleFade(dt);
    if (mode === 'cutscene') {
      updateCutscene(dt);
      return;
    }
    if (dialogue) updateDialogue(dt);
    if (mode === 'field') {
      updateField(dt);
      if (mode === 'field' && !dialogue) updateResidents(dt);
    } else if (mode === 'beam') {
      beamElapsed += dt;
      if (beamElapsed >= BEAM_TOTAL) enterReward();
    }
  }

  function visualPosition() {
    if (!g) return { x: 0, y: 0 };
    if (!move) return { x: g.x, y: g.y };
    var p = move.elapsed / move.dur;
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    return {
      x: move.fx + (move.tx - move.fx) * p,
      y: move.fy + (move.ty - move.fy) * p
    };
  }

  function px(gc, x, y, w, h, c) {
    if (!gc || w <= 0 || h <= 0) return;
    gc.fillStyle = c;
    gc.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function drawScene(gc, x, y, facing, step) {
    var map = g ? mapOf(g.map) : null;
    if (map) {
      var R = null;
      var prof = map.profile;
      if (prof === 'village' && window.VillageArt && typeof window.VillageArt.draw === 'function') R = window.VillageArt;
      else if ((prof === 'overworld' || prof === 'local') && window.IslandArt && typeof window.IslandArt.draw === 'function') R = window.IslandArt;
      else if (prof === 'tower' && window.TowerArt && typeof window.TowerArt.draw === 'function') R = window.TowerArt;
      else if (window.IslandArt && typeof window.IslandArt.draw === 'function') R = window.IslandArt;
      else if (window.VillageArt && typeof window.VillageArt.draw === 'function') R = window.VillageArt;
      if (R) {
        try {
          R.draw(gc, g, x, y, facing, step, nowSec);
          return;
        } catch (err) { /* fall through to background */ }
      }
    }
    px(gc, 0, 0, W, H, '#0a1428');
  }

  function drawTitleBackground() {
    if (window.FieldArt && typeof window.FieldArt.title === 'function') {
      window.FieldArt.title(ctx, nowSec);
      return;
    }
    if (window.VillageArt && typeof window.VillageArt.title === 'function') {
      window.VillageArt.title(ctx, nowSec);
      return;
    }
    px(ctx, 0, 0, W, H, '#0b1530');
    px(ctx, 0, 150, W, 90, '#0a2a4a');
    px(ctx, 60, 40, 136, 4, '#1e3a66');
  }

  function drawLoading() {
    px(ctx, 0, 0, W, H, '#070f1f');
    if (window.Pixel) {
      if (loadError) {
        window.Pixel.text(ctx, 'CONTENT ERROR', 76, 70, '#ff9a7a');
        var wrap = wrapText(loadError, 28);
        for (var i = 0; i < wrap.length && i < 7; i++) {
          window.Pixel.text(ctx, wrap[i], 20, 92 + i * 12, '#f4f0e2');
        }
        window.Pixel.text(ctx, 'PRESS START TO RETRY', 44, 190, '#ffd35a');
      } else {
        window.Pixel.text(ctx, 'LOADING...', 92, 112, '#ffd35a');
      }
    }
  }

  function drawSaveProblem() {
    if (!saveProblem || !window.Pixel) return;
    var line1 = saveProblem.status === 'unsupported' ? 'UNSUPPORTED SAVE VERSION.' : 'INVALID SAVE DATA.';
    var line2 = 'PRESS START TO REPLACE';
    var bx = 12, by = 158;
    window.Pixel.box(ctx, bx, by, W - 24, 32);
    window.Pixel.text(ctx, line1, Math.round((W - line1.length * 8) / 2), by + 7, '#ffd35a');
    window.Pixel.text(ctx, line2, Math.round((W - line2.length * 8) / 2), by + 19, '#f4f0e2');
  }

  function drawLegacyProblem() {
    if (!legacyProblem || !window.Pixel) return;
    var line1 = legacyProblem.status === 'unmappable' ? 'LEGACY SAVE CANNOT BE MAPPED.' : 'LEGACY SAVE IS UNREADABLE.';
    var bx = 6, by = 146, bw = W - 12, bh = 48;
    window.Pixel.box(ctx, bx, by, bw, bh);
    window.Pixel.text(ctx, line1, Math.round((W - line1.length * 8) / 2), by + 7, '#ffb07a');
    if (mode === 'confirm') {
      var a = 'START A NEW CAMPAIGN?';
      var b = 'A:YES  B:NO';
      window.Pixel.text(ctx, a, Math.round((W - a.length * 8) / 2), by + 20, '#ffd35a');
      window.Pixel.text(ctx, b, Math.round((W - b.length * 8) / 2), by + 33, '#8ea6c8');
    } else {
      var c = 'PRESS START TO RECOVER';
      window.Pixel.text(ctx, c, Math.round((W - c.length * 8) / 2), by + 22, '#ffd35a');
    }
  }

  function render() {
    var cutsceneFrame = mode === 'cutscene';
    renderDestination();
    if (!cutsceneFrame && mode !== 'cutscene') drawBattleFade();
    rememberLastFrame();
  }

  function renderDestination() {
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    if (loading || loadError) {
      drawLoading();
      return;
    }

    if (mode === 'title') {
      drawTitleBackground();
      if (window.FieldUI) window.FieldUI.draw(ctx, buildUIState('title'), nowSec);
      if (saveProblem) drawSaveProblem();
      if (legacyProblem && !hasSave) drawLegacyProblem();
      return;
    }

    if (mode === 'confirm') {
      drawTitleBackground();
      if (legacyProblem && !saveProblem) {
        drawLegacyProblem();
      } else {
        if (window.FieldUI) window.FieldUI.draw(ctx, buildUIState('confirm'), nowSec);
        if (saveProblem) drawSaveProblem();
      }
      return;
    }

    if (!g) {
      px(ctx, 0, 0, W, H, '#070f1f');
      return;
    }

    if (mode === 'cutscene') {
      drawCutscene();
      return;
    }

    if (mode === 'fight') {
      if (window.AdventureFight && typeof window.AdventureFight.draw === 'function') {
        var fightT = nowSec;
        if (battleFade && battleFade.boss) fightT = nowSec - battleFade.elapsed;
        window.AdventureFight.draw(ctx, fightT);
      } else {
        px(ctx, 0, 0, W, H, '#070f1f');
      }
      return;
    }

    if (mode === 'town') {
      if (window.Town && typeof window.Town.draw === 'function') {
        window.Town.draw(ctx, nowSec);
      } else {
        px(ctx, 0, 0, W, H, '#070f1f');
      }
      return;
    }

    if (mode === 'beam') {
      px(ctx, 0, 0, W, H, '#050b16');
      if (window.Sanctuary && typeof window.Sanctuary.draw === 'function') {
        window.Sanctuary.draw(ctx, nowSec, true, beamStrength());
      }
      return;
    }

    if (mode === 'reward') {
      drawScene(ctx, g.x, g.y, g.facing, 0);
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
    drawScene(ctx, pos.x, pos.y, g.facing, step);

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
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(frame);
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
          pointerTokens[id] = { type: 'act', el: btn, cancel: act === 'cancel' };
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
      if (token.cancel) cutsceneCancelUp();
      if (token.el && token.el.classList) token.el.classList.remove('active');
      if (token.type === 'dir') releaseDir(id);
      updateFightArmed();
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
    if (mode !== 'title' || loading || loadError) return;
    var had = hasSave;
    refreshHasSave();
    if (!had && hasSave) titleChoice = 0;
  }

  function onBlur() {
    releaseAllInputs();
  }

  function activateBook() {
    bookReady = true;
    loading = false;
    loadError = '';
    refreshHasSave();
    titleChoice = hasSave ? 0 : 1;
  }

  function bookUsable(b) {
    return isPlainObject(b) && isPlainObject(b.manifest) && isPlainObject(b.maps) &&
      Object.keys(b.maps).length > 0 && isPlainObject(b.manifest.entry) &&
      typeof b.manifest.entry.map === 'string' && isPlainObject(b.maps[b.manifest.entry.map]);
  }

  function atlasUsable() {
    var A = window.Atlas;
    return isPlainObject(A) && typeof A.test === 'function' && typeof A.tile === 'function' &&
      typeof A.events === 'function' && typeof A.spawn === 'function';
  }

  function startLoad() {
    loadError = '';
    if (!bookUsable(window.Book)) {
      bookReady = false;
      loading = false;
      loadError = 'Campaign content is unavailable: loader.js must publish window.Book before campaign.js.';
      return;
    }
    if (!atlasUsable()) {
      bookReady = false;
      loading = false;
      loadError = 'Shared Atlas is unavailable: atlas.js must publish window.Atlas before campaign.js.';
      return;
    }
    activateBook();
  }

  function retryLoad() {
    if (!loadError) return;
    startLoad();
  }

  function syncGalleryLink() {
    if (!galleryLink || !galleryLink.style) return;
    galleryLink.style.display = mode === 'title' ? '' : 'none';
  }

  function boot() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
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
    syncGalleryLink();
    hasSave = false;
    titleChoice = 1;
    startLoad();

    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
  }

  boot();
})();
