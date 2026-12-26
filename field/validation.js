/* Tower of Tides — Content validation
   Classic script. Exposes window.IslandValidation (and globalThis.IslandValidation).

   IslandValidation.validate(Book) synchronously validates the manifest, maps,
   catalog and all references between them. Throws one Error listing every
   problem with its source file and record id. Returns true when valid.

   Optional Book.sources = { manifest, catalog, maps: { id: file } } lets tools
   label diagnostics with the real source file (the loader uses the default
   content/<campaign>/ layout). An explicit art registry can be supplied on
   Book.artRegistry, Book.registries or the renderer's assets/registry property,
   or via IslandValidation.registerArt(renderer, category, names). */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var PROFILES = { village: true, overworld: true, local: true, tower: true };
  var THEMES = { wild: true, village: true, f1: true, f2: true, f3: true, f4: true, f5: true };
  var FACINGS = { up: true, down: true, left: true, right: true };
  var SERVICES = { inn: true, shop: true, smith: true, temple: true, tavern: true };
  var EFFECT_STAGES = { accepted: true, return: true, done: true };
  var COND_STAGES = { arrive: true, accepted: true, return: true, done: true };
  var COND_KEYS = {
    flag: true, unset: true, item: true, level: true,
    won: true, notWon: true, stage: true, map: true
  };
  var EFFECT_KEYS = {
    say: true, go: true, battle: true, take: true, give: true, set: true,
    gold: true, xp: true, service: true, rest: true, stage: true, ending: true
  };
  var BUILDING_ARTS = { cottage: true, gate: true };
  var BUILDING_STYLES = {
    inn: true, apothecary: true, smith: true, temple: true, tavern: true,
    elder: true, warehouse: true, fisher: true, cottage: true, gate: true,
    stall: true
  };
  var BUILDING_WALLS = { stone: true, timber: true };
  var PROP_IDS = {
    table: true, chair: true, wardrobe: true, shelf: true, bottle: true,
    forge: true, anvil: true, pew: true, altar: true, candle: true,
    lamp: true, barrel: true, crate: true, plant: true, painting: true,
    book: true, fireplace: true, partition: true, stairUp: true,
    stairDown: true, net: true, cart: true, stall: true, boat: true,
    fence: true, well: true, fountain: true, flower: true, tree: true,
    bush: true, rock: true, post: true, laundry: true, garden: true,
    sack: true
  };
  var NPC_STYLES = {
    guard: true, sailor: true, worker: true, merchant: true, elder: true,
    priest: true, child: true, villager: true, smith: true, fisher: true,
    maren: true, cat: true, dog: true
  };
  var MOTION_KINDS = { wander: true, patrol: true, seated: true, working: true };

  var ISLAND_TERRAIN = [
    'grass', 'sand', 'road', 'sea', 'river', 'mountain', 'tree', 'floor', 'wall',
    'bridge', 'broken', 'path', 'plank', 'rug', 'stone', 'water', 'flowers'
  ];
  var LOCAL_TERRAIN = ['tree', 'wall', 'mountain', 'block'];
  var ISLAND_EVENTS = [
    'town', 'tower', 'forest', 'shrine', 'beach', 'bridge', 'chest', 'fight',
    'npc', 'pet', 'offering', 'stairs', 'door', 'bed', 'counter', 'crystal',
    'switch', 'rock', 'sign', 'gate', 'cottage'
  ];
  var TOWER_TERRAIN = [
    'wall', 'floor', 'grass', 'tree', 'bush', 'rock', 'pillar', 'water',
    'flooded', 'drained', 'gate', 'gateOpen', 'lockedStairs', 'stone',
    'wood', 'carpet', 'bunk', 'rack', 'dummy', 'corridor', 'vat', 'reactor',
    'path', 'pool', 'crystalCluster', 'crystalDormant', 'crystalLit'
  ];
  var TOWER_EVENTS = ISLAND_EVENTS.concat([
    'stairsDown', 'stairsUp', 'drain', 'fountain', 'ending', 'beam',
    'pedestal', 'altar', 'lever', 'console', 'orb', 'boss'
  ]);
  var VILLAGE_TERRAIN = ISLAND_TERRAIN.concat(LOCAL_TERRAIN, [
    'dirt', 'dock', 'pier', 'cobble', 'plaza', 'shore', 'fence', 'hill'
  ]);
  var VILLAGE_EVENTS = ISLAND_EVENTS.concat([
    'maren', 'elder', 'fisher', 'villager', 'merchant', 'innkeeper', 'smith',
    'temple', 'shop', 'inn', 'store', 'house', 'well', 'lamp', 'notice',
    'boat', 'skiff', 'pier', 'drain', 'fountain', 'ending', 'prop'
  ]);
  var LOCAL_EVENTS = ISLAND_EVENTS.concat(['prop']);

  /* Explicit registries are mutable so renderers/tools can register assets. */
  var explicitRegistry = {
    VillageArt: { terrain: {}, events: {} },
    IslandArt: { terrain: {}, events: {} },
    TowerArt: { terrain: {}, events: {} }
  };

  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }
  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function isInt(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  }
  function isText(v) {
    return typeof v === 'string' && v.trim().length > 0;
  }
  function isKey(v) {
    return typeof v === 'string' && v.length > 0 && !/\s/.test(v);
  }
  function addSimple(set, name) {
    if (typeof name === 'string' && name.length) set[name] = true;
  }
  function addList(set, list) {
    for (var i = 0; i < list.length; i++) addSimple(set, list[i]);
  }

  function normalizePath(fromFile, rel) {
    var base = String(fromFile || '').split('/');
    base.pop();
    var parts = String(rel || '').split('/');
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p || p === '.') continue;
      if (p === '..') { if (base.length) base.pop(); }
      else base.push(p);
    }
    return base.join('/') || '.';
  }

  function buildSources(book) {
    var manifest = isObj(book) && isObj(book.manifest) ? book.manifest : {};
    var ext = isObj(book) && isObj(book.sources) ? book.sources
      : (isObj(book) && isObj(book.files) ? book.files : {});
    var id = isKey(manifest.id) ? manifest.id : 'campaign';
    var base = 'content/' + id;
    var manifestFile = isText(ext.manifest) ? ext.manifest : base + '/manifest.json';
    var relCatalog = isText(manifest.catalog) ? manifest.catalog : '../catalog.json';
    var catalogFile = isText(ext.catalog) ? ext.catalog : normalizePath(manifestFile, relCatalog);
    var mapOverrides = isObj(ext.maps) ? ext.maps : {};
    return {
      manifest: manifestFile,
      catalog: catalogFile,
      map: function (mapId) {
        if (own(mapOverrides, mapId) && isText(mapOverrides[mapId])) return mapOverrides[mapId];
        return base + '/' + String(mapId) + '.json';
      }
    };
  }

  /* Fallback Atlas implementation if atlas.js has not loaded yet. */
  function fallbackTest(g, when) {
    if (!isObj(when)) return true;
    var state = isObj(g) ? g : {};
    var flags = isObj(state.flags) ? state.flags : {};
    var items = isObj(state.items) ? state.items : {};
    var won = isObj(state.won) ? state.won : {};
    for (var k in when) {
      if (!own(when, k)) continue;
      var v = when[k];
      if (k === 'flag') { if (!flags[v]) return false; }
      else if (k === 'unset') { if (flags[v]) return false; }
      else if (k === 'item') { if (!(Number(items[v]) > 0)) return false; }
      else if (k === 'level') { if (!((Number(state.level) || 0) >= (Number(v) || 0))) return false; }
      else if (k === 'won') { if (!won[v]) return false; }
      else if (k === 'notWon') { if (won[v]) return false; }
      else if (k === 'stage') { if (state.stage !== v) return false; }
      else if (k === 'map') { if (state.map !== v) return false; }
    }
    return true;
  }

  function makeFallbackAtlas(book) {
    function getMap(g) {
      if (!isObj(book) || !isObj(book.maps)) return null;
      var id = isObj(g) && isText(g.map) ? g.map
        : (isObj(book.manifest) && isObj(book.manifest.entry) ? book.manifest.entry.map : null);
      return id && isObj(book.maps[id]) ? book.maps[id] : null;
    }
    function templateFor(map, b) {
      if (!isObj(map) || !isObj(b) || !isObj(map.templates)) return null;
      var t = map.templates[b.template];
      return isObj(t) ? t : null;
    }
    function doorFor(map, b) {
      var tpl = templateFor(map, b);
      if (!tpl || !isObj(tpl.door)) return null;
      return {
        x: Number(b.x) + Number(tpl.door.x),
        y: Number(b.y) + Number(tpl.door.y)
      };
    }
    function symbolAt(g, x, y) {
      var map = getMap(g);
      if (!map || !isInt(x) || !isInt(y)) return null;
      var rows = Array.isArray(map.rows) ? map.rows : [];
      if (y < 0 || y >= rows.length || typeof rows[y] !== 'string') return null;
      if (x < 0 || x >= rows[y].length) return null;
      var sym = rows[y].charAt(x);
      var overlays = Array.isArray(map.overlays) ? map.overlays : [];
      for (var i = 0; i < overlays.length; i++) {
        var o = overlays[i];
        if (!isObj(o) || o.x !== x || o.y !== y) continue;
        if (o.tile === undefined || o.tile === null) continue;
        if (fallbackTest(g, o.when)) sym = String(o.tile);
      }
      return sym;
    }
    function tile(g, x, y) {
      var map = getMap(g);
      if (!map || !isInt(x) || !isInt(y)) return { walk: false };
      var sym = symbolAt(g, x, y);
      if (sym === null) return { walk: false };
      var defs = isObj(map.tiles) ? map.tiles : {};
      var def = own(defs, sym) ? defs[sym] : null;
      if (!isObj(def)) return { walk: false };
      var out = {};
      for (var k in def) if (own(def, k)) out[k] = def[k];
      out.walk = !!def.walk;
      var buildings = Array.isArray(map.buildings) ? map.buildings : [];
      var i;
      if (out.walk) {
        for (i = 0; i < buildings.length; i++) {
          var b = buildings[i];
          if (!isObj(b)) continue;
          if (b.when !== undefined && !fallbackTest(g, b.when)) continue;
          var tpl = templateFor(map, b);
          if (!tpl || !isFinite(Number(tpl.w)) || !isFinite(Number(tpl.h))) continue;
          var bx = Number(b.x), by = Number(b.y);
          if (x >= bx && x < bx + Number(tpl.w) && y >= by && y < by + Number(tpl.h)) {
            out.walk = false;
            break;
          }
        }
      }
      if (out.walk) {
        var events = Array.isArray(map.events) ? map.events : [];
        for (i = 0; i < events.length; i++) {
          var e = events[i];
          if (e && e.x === x && e.y === y && fallbackTest(g, e.when)) {
            out.walk = false;
            break;
          }
        }
      }
      if (out.walk) {
        for (i = 0; i < buildings.length; i++) {
          var b2 = buildings[i];
          if (!isObj(b2)) continue;
          if (b2.when !== undefined && !fallbackTest(g, b2.when)) continue;
          var dp = doorFor(map, b2);
          if (dp && dp.x === x && dp.y === y) { out.walk = false; break; }
        }
      }
      return out;
    }
    function spawn(mapId, name) {
      if (!isObj(book) || !isObj(book.maps) || !isObj(book.maps[mapId])) return null;
      var map = book.maps[mapId];
      if (isObj(map.spawns) && own(map.spawns, name)) {
        var s = map.spawns[name];
        if (isObj(s)) return { x: s.x, y: s.y, facing: s.facing || 'up' };
      }
      if (typeof name === 'string' && name.indexOf('return-') === 0) {
        var id = name.slice(7);
        var list = Array.isArray(map.buildings) ? map.buildings : [];
        for (var i = 0; i < list.length; i++) {
          var b = list[i];
          if (!isObj(b) || b.id !== id) continue;
          var dp = doorFor(map, b);
          if (dp) return { x: dp.x, y: dp.y + 1, facing: 'down' };
        }
      }
      return null;
    }
    return { test: fallbackTest, tile: tile, spawn: spawn };
  }

  function baseState(mapId) {
    return {
      map: mapId,
      flags: {},
      items: {},
      won: {},
      level: 1,
      stage: 'arrive'
    };
  }

  function collectArtNames(value, set) {
    if (!value) return;
    if (typeof value === 'string') { addSimple(set, value); return; }
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (typeof value[i] === 'string') addSimple(set, value[i]);
      }
      return;
    }
    if (isObj(value)) {
      for (var k in value) if (own(value, k)) addSimple(set, k);
    }
  }

  function collectRegistry(obj, set, category) {
    if (!obj || typeof obj !== 'object') return;
    var props = ['registry', 'registries', 'assets', 'arts', 'art', 'sprites', 'names',
      'known', 'tiles', 'terrain', 'events', 'buildings'];
    for (var i = 0; i < props.length; i++) {
      var p = props[i];
      if (!own(obj, p)) continue;
      var v = obj[p];
      if (!v) continue;
      if (isObj(v) && (own(v, category) || own(v, 'terrain') || own(v, 'events') ||
          own(v, 'tiles') || own(v, 'buildings'))) {
        if (own(v, category)) collectArtNames(v[category], set);
        if (category === 'terrain') {
          if (own(v, 'terrain')) collectArtNames(v.terrain, set);
          if (own(v, 'tiles')) collectArtNames(v.tiles, set);
        } else {
          if (own(v, 'events')) collectArtNames(v.events, set);
          if (own(v, 'buildings')) collectArtNames(v.buildings, set);
        }
      } else {
        collectArtNames(v, set);
      }
    }
  }

  function artSetsFor(book, profile) {
    var terrain = {};
    var events = {};
    var renderer = 'IslandArt';
    if (profile === 'village') {
      addList(terrain, VILLAGE_TERRAIN);
      addList(events, VILLAGE_EVENTS);
      renderer = 'VillageArt';
    } else if (profile === 'local') {
      addList(terrain, ISLAND_TERRAIN);
      addList(terrain, LOCAL_TERRAIN);
      addList(events, LOCAL_EVENTS);
      renderer = 'IslandArt';
    } else if (profile === 'overworld') {
      addList(terrain, ISLAND_TERRAIN);
      addList(terrain, LOCAL_TERRAIN);
      addList(events, ISLAND_EVENTS);
      renderer = 'IslandArt';
    } else if (profile === 'tower') {
      addList(terrain, TOWER_TERRAIN);
      addList(events, TOWER_EVENTS);
      renderer = 'TowerArt';
    } else {
      addList(terrain, ISLAND_TERRAIN);
      addList(terrain, LOCAL_TERRAIN);
      addList(terrain, TOWER_TERRAIN);
      addList(terrain, VILLAGE_TERRAIN);
      addList(events, ISLAND_EVENTS);
      addList(events, TOWER_EVENTS);
      addList(events, VILLAGE_EVENTS);
      addList(events, LOCAL_EVENTS);
    }

    function collectFor(source) {
      if (!isObj(source)) return;
      if (own(source, renderer)) {
        collectRegistry(source[renderer], terrain, 'terrain');
        collectRegistry(source[renderer], events, 'events');
      }
      collectRegistry(source, terrain, 'terrain');
      collectRegistry(source, events, 'events');
    }
    collectRegistry(explicitRegistry[renderer], terrain, 'terrain');
    collectRegistry(explicitRegistry[renderer], events, 'events');
    if (isObj(book)) {
      collectFor(book.artRegistry);
      collectFor(book.art);
      if (isObj(book.registries)) {
        collectRegistry(book.registries[renderer], terrain, 'terrain');
        collectRegistry(book.registries[renderer], events, 'events');
      }
    }
    if (isObj(book) && isObj(book.manifest)) {
      collectFor(book.manifest.artRegistry);
      if (isObj(book.manifest.registries)) {
        collectRegistry(book.manifest.registries[renderer], terrain, 'terrain');
        collectRegistry(book.manifest.registries[renderer], events, 'events');
      }
    }
    var r = root[renderer];
    if (isObj(r)) {
      collectRegistry(r, terrain, 'terrain');
      collectRegistry(r, events, 'events');
    }
    if (renderer === 'VillageArt') {
      collectRegistry(root.VillageAssets, terrain, 'terrain');
      collectRegistry(root.VillageAssets, events, 'events');
      collectRegistry(root.VillageArtRegistry, terrain, 'terrain');
      collectRegistry(root.VillageArtRegistry, events, 'events');
    }
    return { terrain: terrain, events: events };
  }

  function scanCasesForBattles(cases, battleIds) {
    if (!Array.isArray(cases)) return;
    for (var i = 0; i < cases.length; i++) {
      var c = cases[i];
      if (!isObj(c) || !Array.isArray(c.effects)) continue;
      for (var j = 0; j < c.effects.length; j++) {
        var e = c.effects[j];
        if (isObj(e) && isObj(e.battle) && isKey(e.battle.id)) {
          battleIds[e.battle.id] = true;
        }
      }
    }
  }

  function validate(book) {
    var sources = buildSources(book);
    var errors = [];
    function fail(file, record, msg) {
      errors.push({ file: file, record: record, msg: msg });
    }

    if (!isObj(book)) {
      fail(sources.manifest, 'Book', 'must be a Book object with manifest, maps and catalog.');
      throwErrors(errors);
    }

    var manifestFile = sources.manifest;
    var manifest = isObj(book.manifest) ? book.manifest : null;
    if (!manifest) {
      fail(manifestFile, 'manifest', 'must be a JSON object.');
      manifest = {};
    }

    var prevBook = root.Book;
    root.Book = book;
    try {
      var atlas = (isObj(root.Atlas) && typeof root.Atlas.tile === 'function' &&
        typeof root.Atlas.spawn === 'function') ? root.Atlas : makeFallbackAtlas(book);

      /* ---------------- manifest structural checks ---------------- */
      if (!isKey(manifest.id) || !/^[A-Za-z0-9_-]+$/.test(manifest.id)) {
        fail(manifestFile, 'manifest', 'id must be a non-empty [A-Za-z0-9_-] string.');
      }
      if (!isText(manifest.catalog)) {
        fail(manifestFile, 'manifest', 'catalog must be a non-empty relative JSON path.');
      }
      if (!isText(manifest.lightFlag) || !isKey(manifest.lightFlag)) {
        fail(manifestFile, 'manifest', 'lightFlag must be a non-empty flag name.');
      }

      var questItems = {};
      if (manifest.questItems !== undefined) {
        if (!Array.isArray(manifest.questItems)) {
          fail(manifestFile, 'manifest', 'questItems must be an array of item ids.');
        } else {
          for (var qi = 0; qi < manifest.questItems.length; qi++) {
            var qid = manifest.questItems[qi];
            if (!isKey(qid)) {
              fail(manifestFile, 'manifest', 'questItems[' + qi + '] must be a non-empty item id.');
            } else if (own(questItems, qid)) {
              fail(manifestFile, 'manifest', 'questItems repeats item "' + qid + '".');
            } else {
              questItems[qid] = true;
            }
          }
        }
      }

      var manifestMaps = [];
      var manifestMapSet = {};
      if (!Array.isArray(manifest.maps) || manifest.maps.length === 0) {
        fail(manifestFile, 'manifest', 'maps must be a non-empty array of map ids.');
      } else {
        for (var mi = 0; mi < manifest.maps.length; mi++) {
          var mid = manifest.maps[mi];
          if (!isKey(mid) || !/^[A-Za-z0-9_-]+$/.test(mid)) {
            fail(manifestFile, 'manifest', 'maps[' + mi + '] must be a [A-Za-z0-9_-] map id.');
            continue;
          }
          if (manifestMapSet[mid]) {
            fail(manifestFile, 'manifest', 'maps repeats map id "' + mid + '".');
            continue;
          }
          manifestMapSet[mid] = true;
          manifestMaps.push(mid);
        }
      }
      if (!isObj(book.maps)) {
        fail(manifestFile, 'manifest', 'Book.maps must be an object keyed by map id.');
      }
      var bookMaps = isObj(book.maps) ? book.maps : {};
      for (var mm = 0; mm < manifestMaps.length; mm++) {
        var wantId = manifestMaps[mm];
        if (!isObj(bookMaps[wantId])) {
          fail(manifestFile, 'manifest', 'maps lists "' + wantId +
            '" but Book.maps["' + wantId + '"] is missing.');
        }
      }
      for (var bk in bookMaps) {
        if (own(bookMaps, bk) && !manifestMapSet[bk]) {
          fail(sources.map(bk), 'map "' + bk + '"',
            'is loaded in Book.maps but is not listed in manifest.maps.');
        }
      }

      /* ---------------- catalog and item/enemy universes ---------------- */
      var itemSet = {};
      var gearSet = {};
      var enemySet = {};
      var catalog = isObj(book.catalog) ? book.catalog : null;
      var catalogFile = sources.catalog;
      if (!catalog) {
        fail(catalogFile, 'catalog', 'Book.catalog must be a JSON object.');
        catalog = {};
      }
      if (!isObj(catalog.items)) {
        fail(catalogFile, 'catalog', 'items must be an object keyed by item id.');
      } else {
        for (var ik in catalog.items) if (own(catalog.items, ik)) addSimple(itemSet, ik);
      }
      if (isObj(catalog.gear)) {
        for (var gk in catalog.gear) if (own(catalog.gear, gk)) addSimple(gearSet, gk);
      }
      if (!isObj(catalog.enemies)) {
        fail(catalogFile, 'catalog', 'enemies must be an object keyed by enemy id.');
      } else {
        for (var ek in catalog.enemies) if (own(catalog.enemies, ek)) addSimple(enemySet, ek);
      }
      if (isObj(catalog.enemyAliases)) {
        for (var ak in catalog.enemyAliases) {
          if (!own(catalog.enemyAliases, ak)) continue;
          addSimple(enemySet, ak);
          var targetEnemy = catalog.enemyAliases[ak];
          if (!isObj(catalog.enemies) || !own(catalog.enemies, targetEnemy)) {
            fail(catalogFile, 'catalog', 'enemyAliases["' + ak + '"] refers to unknown enemy "' +
              String(targetEnemy) + '".');
          }
        }
      }
      for (var qk in questItems) if (own(questItems, qk)) addSimple(itemSet, qk);
      if (catalog.startingItems !== undefined) {
        if (!isObj(catalog.startingItems)) {
          fail(catalogFile, 'catalog', 'startingItems must be an object keyed by item id.');
        } else {
          for (var sk in catalog.startingItems) {
            if (!own(catalog.startingItems, sk)) continue;
            if (!own(itemSet, sk)) {
              fail(catalogFile, 'catalog', 'startingItems uses unknown item "' + sk + '".');
            }
            if (!isInt(catalog.startingItems[sk]) || catalog.startingItems[sk] < 0) {
              fail(catalogFile, 'catalog', 'startingItems["' + sk + '"] must be a non-negative integer.');
            }
          }
        }
      }

      /* ---------------- catalog sprite artwork, effects and transitions ---------------- */
      var DEATH_KINDS = {
        slice: true, pixel: true, shatter: true, collapse: true,
        ash: true, liquid: true, spectral: true, mechanical: true
      };
      var HIT_KINDS = { metal: true, splash: true, flash: true };
      var TRANSITION_KINDS = {
        tile: true, mosaic: true, radial: true, blinds: true,
        checker: true, spiral: true, palette: true, iris: true, wipe: true
      };
      var EXPECTED_TRANSITIONS = {
        random: 'radial', fixed: 'blinds', boss: 'mosaic', victory: 'tile',
        escape: 'blinds', defeat: 'palette', building: 'iris', stairs: 'wipe',
        region: 'mosaic', magic: 'spiral', local: 'checker'
      };
      var EXPECTED_ENEMY_DEATH = {
        slime: 'liquid', blue: 'liquid', rat: 'slice', bat: 'slice',
        thorn: 'ash', bear: 'collapse', crab: 'shatter', spirit: 'spectral',
        scout: 'pixel', sentry: 'mechanical', wisp: 'spectral', drone: 'pixel',
        crystal: 'shatter', construct: 'mechanical', warden: 'mechanical',
        tidekeeper: 'liquid'
      };
      var LARGE_ENEMIES = { bear: true, spirit: true, sentry: true, crystal: true, construct: true };

      if (!isObj(catalog.transitions)) {
        fail(catalogFile, 'catalog transitions',
          'transitions must be an object keyed by random, fixed, boss, victory, escape, defeat, building, stairs, region, magic, local.');
      } else {
        for (var trk in catalog.transitions) {
          if (!own(catalog.transitions, trk)) continue;
          if (!own(EXPECTED_TRANSITIONS, trk)) {
            fail(catalogFile, 'catalog transitions', 'unknown transition key "' + trk + '".');
          }
        }
        for (var tre in EXPECTED_TRANSITIONS) {
          if (!own(EXPECTED_TRANSITIONS, tre)) continue;
          var trRec = 'catalog transitions["' + tre + '"]';
          if (!own(catalog.transitions, tre)) {
            fail(catalogFile, trRec, 'missing transition (must be "' + EXPECTED_TRANSITIONS[tre] + '").');
            continue;
          }
          var trVal = catalog.transitions[tre];
          if (!isText(trVal) || !own(TRANSITION_KINDS, trVal)) {
            fail(catalogFile, trRec, 'unknown transition kind "' + String(trVal) +
              '" (must be tile, mosaic, radial, blinds, checker, spiral, palette, iris or wipe).');
          } else if (trVal !== EXPECTED_TRANSITIONS[tre]) {
            fail(catalogFile, trRec, 'must be "' + EXPECTED_TRANSITIONS[tre] + '".');
          }
        }
      }

      function validateEnemyArtwork(file, rec, enemyId, def) {
        var art = def.artwork;
        if (!isObj(art)) {
          fail(file, rec + ' artwork', 'artwork must be an object { sprite, width, height, damageStates }.');
          return;
        }
        var artAllowed = { sprite: true, width: true, height: true, damageStates: true };
        for (var ak2 in art) {
          if (own(art, ak2) && !own(artAllowed, ak2)) {
            fail(file, rec + ' artwork', 'unknown field "' + ak2 + '". Allowed: sprite, width, height, damageStates.');
          }
        }
        if (!isKey(art.sprite)) {
          fail(file, rec + ' artwork.sprite', 'sprite must be a known enemy sprite id.');
        } else if (!own(enemySet, art.sprite)) {
          fail(file, rec + ' artwork.sprite', 'refers to unknown sprite "' + String(art.sprite) + '".');
        }
        var isBossRec = def.boss === true;
        var expectedW = enemyId === 'warden' ? 88 : (enemyId === 'tidekeeper' ? 96 : 48);
        var expectedH = enemyId === 'warden' ? 80 : (enemyId === 'tidekeeper' ? 96 : 48);
        if (!isInt(art.width) || art.width <= 0) {
          fail(file, rec + ' artwork.width', 'width must be a positive integer.');
        } else if (art.width !== expectedW) {
          fail(file, rec + ' artwork.width', 'width must be ' + expectedW + ' for "' + enemyId + '".');
        }
        if (!isInt(art.height) || art.height <= 0) {
          fail(file, rec + ' artwork.height', 'height must be a positive integer.');
        } else if (art.height !== expectedH) {
          fail(file, rec + ' artwork.height', 'height must be ' + expectedH + ' for "' + enemyId + '".');
        }
        if (!Array.isArray(art.damageStates)) {
          fail(file, rec + ' artwork.damageStates', 'damageStates must be an array of descending percentage thresholds ([] for ordinary enemies).');
        } else {
          var ds = art.damageStates;
          if (isBossRec) {
            if (ds.length === 0) {
              fail(file, rec + ' artwork.damageStates', 'bosses require damage state thresholds.');
            } else if (ds.length > 3) {
              fail(file, rec + ' artwork.damageStates', 'may contain at most 3 damage thresholds.');
            }
            for (var dsi = 0; dsi < ds.length; dsi++) {
              var th = ds[dsi];
              if (typeof th !== 'number' || !isFinite(th) || Math.floor(th) !== th || th <= 0 || th >= 100) {
                fail(file, rec + ' artwork.damageStates[' + dsi + ']', 'threshold must be an integer percentage from 1 to 99.');
              } else if (dsi > 0 && th >= ds[dsi - 1]) {
                fail(file, rec + ' artwork.damageStates[' + dsi + ']', 'thresholds must be strictly descending.');
              }
            }
            if ((enemyId === 'warden' || enemyId === 'tidekeeper') &&
                (ds.length !== 3 || ds[0] !== 75 || ds[1] !== 50 || ds[2] !== 25)) {
              fail(file, rec + ' artwork.damageStates', 'must be [75, 50, 25] for "' + enemyId + '".');
            }
          } else if (ds.length !== 0) {
            fail(file, rec + ' artwork.damageStates', 'must be [] for ordinary enemies.');
          }
        }
      }

      function validateEnemyEffects(file, rec, enemyId, def) {
        var fx = def.effects;
        if (!isObj(fx)) {
          fail(file, rec + ' effects', 'effects must be an object { death, deathDuration, entrance, hit }.');
          return;
        }
        var fxAllowed = { death: true, deathDuration: true, entrance: true, hit: true };
        for (var fk in fx) {
          if (own(fx, fk) && !own(fxAllowed, fk)) {
            fail(file, rec + ' effects', 'unknown field "' + fk + '". Allowed: death, deathDuration, entrance, hit.');
          }
        }
        if (!isText(fx.death)) {
          fail(file, rec + ' effects.death', 'death must be a known death effect.');
        } else if (!own(DEATH_KINDS, fx.death)) {
          fail(file, rec + ' effects.death', 'unknown death effect "' + String(fx.death) + '".');
        } else if (own(EXPECTED_ENEMY_DEATH, enemyId) && fx.death !== EXPECTED_ENEMY_DEATH[enemyId]) {
          fail(file, rec + ' effects.death', 'must be "' + EXPECTED_ENEMY_DEATH[enemyId] + '" for "' + enemyId + '".');
        }
        var dur = fx.deathDuration;
        if (typeof dur !== 'number' || !isFinite(dur) || dur <= 0) {
          fail(file, rec + ' effects.deathDuration', 'deathDuration must be a positive number of seconds.');
        } else if (enemyId === 'warden') {
          if (dur !== 2.25) fail(file, rec + ' effects.deathDuration', 'must be 2.25 for "warden".');
        } else if (enemyId === 'tidekeeper') {
          if (dur !== 2.9) fail(file, rec + ' effects.deathDuration', 'must be 2.9 for "tidekeeper".');
        } else if (def.boss === true) {
          if (dur < 0.45) fail(file, rec + ' effects.deathDuration', 'deathDuration must be at least 0.45 seconds.');
        } else if (own(LARGE_ENEMIES, enemyId)) {
          if (dur < 0.7 || dur > 0.9) {
            fail(file, rec + ' effects.deathDuration', 'large enemy deathDuration must be about 0.8 seconds (0.7 to 0.9).');
          }
        } else if (dur < 0.45 || dur > 0.65) {
          fail(file, rec + ' effects.deathDuration', 'ordinary enemy deathDuration must be 0.45 to 0.65 seconds.');
        }
        if (!isText(fx.entrance)) {
          fail(file, rec + ' effects.entrance', 'entrance must be a known scene transition kind.');
        } else if (!own(TRANSITION_KINDS, fx.entrance)) {
          fail(file, rec + ' effects.entrance', 'unknown entrance transition "' + String(fx.entrance) + '".');
        } else {
          var wantEntrance = def.boss === true ? 'mosaic' : 'blinds';
          if (fx.entrance !== wantEntrance) {
            fail(file, rec + ' effects.entrance', 'must be "' + wantEntrance + '" for "' + enemyId + '".');
          }
        }
        if (!isText(fx.hit)) {
          fail(file, rec + ' effects.hit', 'hit must be metal, splash or flash.');
        } else if (!own(HIT_KINDS, fx.hit)) {
          fail(file, rec + ' effects.hit', 'unknown hit effect "' + String(fx.hit) + '" (must be metal, splash or flash).');
        }
      }

      if (isObj(catalog.enemies)) {
        for (var vek in catalog.enemies) {
          if (!own(catalog.enemies, vek)) continue;
          var enemyArtRec = catalog.enemies[vek];
          if (!isObj(enemyArtRec)) continue;
          var enemyRecLabel = 'enemy "' + vek + '"';
          validateEnemyArtwork(catalogFile, enemyRecLabel, vek, enemyArtRec);
          validateEnemyEffects(catalogFile, enemyRecLabel, vek, enemyArtRec);
        }
      }

      /* Optional enemy presentation records: shape, counts and speaker refs. */
      var heroSpeakerSet = {};
      if (Array.isArray(catalog.heroes)) {
        for (var hsi = 0; hsi < catalog.heroes.length; hsi++) {
          var heroRec = catalog.heroes[hsi];
          if (isObj(heroRec) && isKey(heroRec.id)) heroSpeakerSet[heroRec.id] = true;
        }
      }
      if (isObj(catalog.enemies)) {
        for (var bsi in catalog.enemies) {
          if (!own(catalog.enemies, bsi)) continue;
          var bossRec = catalog.enemies[bsi];
          if (isObj(bossRec) && bossRec.boss === true) heroSpeakerSet[bsi] = true;
        }
        for (var pek in catalog.enemies) {
          if (!own(catalog.enemies, pek)) continue;
          var enemyRec = catalog.enemies[pek];
          if (!isObj(enemyRec) || enemyRec.presentation === undefined) continue;
          validatePresentation(catalogFile, 'enemy "' + pek + '" presentation',
            enemyRec.presentation, heroSpeakerSet);
        }
      }

      /* ---------------- pre-scan all fixed battle ids ---------------- */
      var battleIds = {};
      for (var pm in bookMaps) {
        if (!own(bookMaps, pm) || !isObj(bookMaps[pm])) continue;
        var pmap = bookMaps[pm];
        var pevs = Array.isArray(pmap.events) ? pmap.events : [];
        var pi;
        for (pi = 0; pi < pevs.length; pi++) {
          if (isObj(pevs[pi])) scanCasesForBattles(pevs[pi].cases, battleIds);
        }
        var pblds = Array.isArray(pmap.buildings) ? pmap.buildings : [];
        for (pi = 0; pi < pblds.length; pi++) {
          if (isObj(pblds[pi])) scanCasesForBattles(pblds[pi].cases, battleIds);
        }
        if (isObj(pmap.templates)) {
          for (var pt in pmap.templates) {
            if (own(pmap.templates, pt) && isObj(pmap.templates[pt])) {
              scanCasesForBattles(pmap.templates[pt].cases, battleIds);
            }
          }
        }
      }

      var ctx = {
        book: book,
        atlas: atlas,
        fail: fail,
        itemSet: itemSet,
        enemySet: enemySet,
        battleIds: battleIds,
        manifestMapSet: manifestMapSet,
        bookMaps: bookMaps,
        seenIds: {},
        mapDims: {}
      };

      function validatePresentationLine(file, record, line, speakers) {
        if (!isObj(line)) {
          fail(file, record, 'must be an object { speaker, text }.');
          return;
        }
        for (var lk in line) {
          if (own(line, lk) && lk !== 'speaker' && lk !== 'text') {
            fail(file, record, 'unknown field "' + lk + '". Allowed: speaker, text.');
          }
        }
        if (!isKey(line.speaker)) {
          fail(file, record, 'speaker must be a boss or hero id.');
        } else if (!own(speakers, line.speaker)) {
          fail(file, record, 'unknown speaker "' + line.speaker + '" (must be a catalog boss or hero id).');
        }
        if (!isText(line.text)) {
          fail(file, record, 'text must be a non-empty string.');
        }
      }

      function validatePresentationLines(file, record, list, speakers, maxLines, allowEmpty) {
        if (!Array.isArray(list)) {
          fail(file, record, 'must be an array of { speaker, text } lines.');
          return;
        }
        if (list.length === 0) {
          if (!allowEmpty) fail(file, record, 'must contain at least one { speaker, text } line.');
          return;
        }
        if (list.length > maxLines) {
          fail(file, record, 'may contain at most ' + maxLines + ' lines.');
        }
        for (var li = 0; li < list.length; li++) {
          validatePresentationLine(file, record + '[' + li + ']', list[li], speakers);
        }
      }

      function validatePresentation(file, record, pres, speakers) {
        if (!isObj(pres)) {
          fail(file, record, 'must be an object { scale, style, intro, victory, beats? }.');
          return;
        }
        var allowed = { scale: true, style: true, intro: true, victory: true, beats: true };
        for (var pk in pres) {
          if (own(pres, pk) && !own(allowed, pk)) {
            fail(file, record, 'unknown field "' + pk + '". Allowed: scale, style, intro, victory, beats.');
          }
        }
        if (!isInt(pres.scale) || pres.scale < 1 || pres.scale > 4) {
          fail(file, record + '.scale', 'scale must be an integer from 1 to 4.');
        }
        if (pres.style !== 'iron' && pres.style !== 'tide') {
          fail(file, record + '.style', 'style must be "iron" or "tide".');
        }
        validatePresentationLines(file, record + '.intro', pres.intro, speakers, 3);
        validatePresentationLines(file, record + '.victory', pres.victory, speakers, 2);
        if (pres.beats === undefined) return;
        if (!isObj(pres.beats)) {
          fail(file, record + '.beats', 'beats must be an object keyed by guard, summon, charge.');
          return;
        }
        var beatAllowed = { guard: true, summon: true, charge: true };
        for (var bk in pres.beats) {
          if (!own(pres.beats, bk)) continue;
          if (!own(beatAllowed, bk)) {
            fail(file, record + '.beats', 'unknown beat "' + bk + '". Allowed: guard, summon, charge.');
            continue;
          }
          validatePresentationLines(file, record + '.beats.' + bk, pres.beats[bk], speakers, 2, true);
        }
      }

      function validateCondition(file, record, when) {
        if (when === undefined || when === null) return;
        if (!isObj(when)) {
          fail(file, record, 'condition must be an object.');
          return;
        }
        for (var k in when) {
          if (!own(when, k)) continue;
          var v = when[k];
          if (!own(COND_KEYS, k)) {
            fail(file, record, 'unknown condition "' + k + '". Allowed: flag, unset, item, level, won, notWon, stage, map.');
            continue;
          }
          if (k === 'flag' || k === 'unset') {
            if (!isKey(v)) fail(file, record, k + ' must be a non-empty flag name.');
          } else if (k === 'item') {
            if (!isKey(v)) fail(file, record, 'item must be a non-empty item id.');
            else if (!own(itemSet, v)) {
              fail(file, record, 'item condition refers to unknown item "' + v + '" (not in catalog.items or manifest.questItems).');
            }
          } else if (k === 'level') {
            if (!isInt(v) || v < 1) fail(file, record, 'level must be a positive integer.');
          } else if (k === 'won' || k === 'notWon') {
            if (!isKey(v)) fail(file, record, k + ' must be a non-empty battle/encounter id.');
            else if (!own(battleIds, v)) {
              fail(file, record, k + ' refers to battle/encounter "' + v + '" but no battle effect defines that id.');
            }
          } else if (k === 'stage') {
            if (typeof v !== 'string' || !own(COND_STAGES, v)) {
              fail(file, record, 'stage condition must be one of arrive, accepted, return, done.');
            }
          } else if (k === 'map') {
            if (!isKey(v) || !isObj(bookMaps[v])) {
              fail(file, record, 'map condition refers to unknown map "' + String(v) + '".');
            }
          }
        }
      }

      function validateEffect(file, record, effect) {
        if (!isObj(effect)) {
          fail(file, record, 'effect must be a single-key object.');
          return;
        }
        var keys = [];
        for (var kk in effect) if (own(effect, kk)) keys.push(kk);
        if (keys.length === 0) {
          fail(file, record, 'effect object is empty.');
          return;
        }
        if (keys.length > 1) {
          fail(file, record, 'effect must contain exactly one key, found: ' + keys.join(', ') + '.');
        }
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          var val = effect[key];
          var rec = keys.length > 1 ? record + ' "' + key + '"' : record;
          if (!own(EFFECT_KEYS, key)) {
            fail(file, record, 'unknown effect "' + key + '". Allowed: say, go, battle, take, give, set, gold, xp, service, rest, stage, ending.');
            continue;
          }
          if (key === 'say') {
            if (!isText(val)) fail(file, rec, 'say must be a non-empty string.');
          } else if (key === 'go') {
            if (!isObj(val)) {
              fail(file, rec, 'go must be an object { map, spawn }.');
            } else {
              var gm = val.map, gs = val.spawn;
              var mapOk = isKey(gm) && isObj(bookMaps[gm]);
              if (!mapOk) fail(file, rec, 'go.map refers to unknown map "' + String(gm) + '".');
              if (!isKey(gs)) {
                fail(file, rec, 'go.spawn must be a non-empty spawn name.');
              } else if (mapOk) {
                var sp = atlas.spawn(gm, gs);
                if (!isObj(sp)) {
                  fail(file, rec, 'go.spawn "' + gs + '" does not exist on map "' + gm + '".');
                }
              }
            }
          } else if (key === 'battle') {
            if (!isObj(val)) {
              fail(file, rec, 'battle must be an object { id, ids }.');
            } else {
              if (!isKey(val.id)) fail(file, rec, 'battle.id must be a non-empty encounter id.');
              if (!Array.isArray(val.ids) || val.ids.length === 0) {
                fail(file, rec, 'battle.ids must be a non-empty array of enemy ids.');
              } else {
                if (val.ids.length > 5) fail(file, rec, 'battle.ids may contain at most 5 enemies.');
                for (var bi = 0; bi < val.ids.length; bi++) {
                  var foe = val.ids[bi];
                  if (!isKey(foe)) fail(file, rec, 'battle.ids[' + bi + '] must be an enemy id string.');
                  else if (!own(enemySet, foe)) {
                    fail(file, rec, 'battle enemy "' + foe + '" is not in catalog.enemies or enemyAliases.');
                  }
                }
              }
            }
          } else if (key === 'take' || key === 'give') {
            if (!isKey(val)) fail(file, rec, key + ' must be a non-empty item id.');
            else if (!own(itemSet, val)) {
              fail(file, rec, key + ' item "' + val + '" is not in catalog.items or manifest.questItems.');
            }
          } else if (key === 'set') {
            if (!isKey(val)) fail(file, rec, 'set must be a non-empty flag name.');
          } else if (key === 'gold' || key === 'xp') {
            if (!isInt(val) || val < 0) fail(file, rec, key + ' must be a non-negative integer.');
          } else if (key === 'service') {
            if (typeof val !== 'string' || !own(SERVICES, val)) {
              fail(file, rec, 'service must be one of inn, shop, smith, temple, tavern.');
            }
          } else if (key === 'rest') {
            if (val !== true) fail(file, rec, 'rest must be true.');
          } else if (key === 'stage') {
            if (typeof val !== 'string' || !own(EFFECT_STAGES, val)) {
              fail(file, rec, 'stage effect must be one of accepted, return, done.');
            }
          } else if (key === 'ending') {
            if (val !== true) fail(file, rec, 'ending must be true.');
          }
        }
      }

      function validateCases(file, record, cases) {
        if (!Array.isArray(cases)) {
          fail(file, record, 'cases must be an array.');
          return;
        }
        if (cases.length === 0) {
          fail(file, record, 'cases must contain at least one case.');
          return;
        }
        for (var i = 0; i < cases.length; i++) {
          var c = cases[i];
          var cr = record + ' case #' + (i + 1);
          if (!isObj(c)) {
            fail(file, cr, 'case must be an object.');
            continue;
          }
          if (own(c, 'when')) validateCondition(file, cr, c.when);
          if (!Array.isArray(c.effects)) {
            fail(file, cr, 'effects must be an array.');
            continue;
          }
          for (var j = 0; j < c.effects.length; j++) {
            validateEffect(file, cr + ' effect #' + (j + 1), c.effects[j]);
          }
        }
      }

      function templateDims(tpl) {
        var door = isObj(tpl && tpl.door) ? tpl.door : {};
        return {
          w: tpl && tpl.w !== undefined ? tpl.w : 5,
          h: tpl && tpl.h !== undefined ? tpl.h : 4,
          doorX: door.x !== undefined ? door.x : 2,
          doorY: door.y !== undefined ? door.y : 3
        };
      }

      function validateBuildingLook(file, record, obj) {
        if (obj.style !== undefined) {
          if (typeof obj.style !== 'string' || !own(BUILDING_STYLES, obj.style)) {
            fail(file, record, 'style "' + String(obj.style) +
              '" must be one of inn, apothecary, smith, temple, tavern, elder, warehouse, fisher, cottage, gate, stall.');
          }
        }
        if (obj.roof !== undefined) {
          if (typeof obj.roof !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(obj.roof)) {
            fail(file, record, 'roof must be a hex color string such as "#b5533c" when present.');
          }
        }
        if (obj.walls !== undefined) {
          if (typeof obj.walls !== 'string' || !own(BUILDING_WALLS, obj.walls)) {
            fail(file, record, 'walls must be "stone" or "timber" when present.');
          }
        }
        if (obj.sign !== undefined) {
          var signStyle = null;
          if (typeof obj.sign === 'string') signStyle = obj.sign;
          else if (isObj(obj.sign) && typeof obj.sign.style === 'string') signStyle = obj.sign.style;
          if (signStyle === null || !isText(signStyle) || !own(BUILDING_STYLES, signStyle)) {
            fail(file, record, 'sign must be a known style name when present (inn, apothecary, smith, temple, tavern, elder, warehouse, fisher, cottage, gate, stall).');
          }
        }
      }

      function validateMotion(file, record, ev, inBounds, width, height) {
        var motion = ev.motion;
        if (!isObj(motion)) {
          fail(file, record, 'motion must be an object { kind, radius, points }.');
          return;
        }
        for (var mk in motion) {
          if (!own(motion, mk)) continue;
          if (mk !== 'kind' && mk !== 'radius' && mk !== 'points') {
            fail(file, record, 'unknown motion field "' + mk + '". Allowed: kind, radius, points.');
          }
        }
        var kind = motion.kind;
        if (typeof kind !== 'string' || !own(MOTION_KINDS, kind)) {
          fail(file, record, 'motion.kind "' + String(kind) +
            '" must be one of wander, patrol, seated, working.');
        }
        var radius = null;
        if (motion.radius !== undefined) {
          if (!isInt(motion.radius) || motion.radius < 1) {
            fail(file, record, 'motion.radius must be a positive integer.');
          } else {
            radius = motion.radius;
          }
        } else if (kind === 'wander') {
          radius = 2;
        }
        if (kind === 'patrol') {
          if (!Array.isArray(motion.points) || motion.points.length === 0) {
            fail(file, record, 'motion.points must be a non-empty array of { x, y } points for patrol.');
          }
        } else if (motion.points !== undefined && !Array.isArray(motion.points)) {
          fail(file, record, 'motion.points must be an array of { x, y } points.');
        }
        if (Array.isArray(motion.points)) {
          for (var pi = 0; pi < motion.points.length; pi++) {
            var pt = motion.points[pi];
            var prec = record + ' motion.points[' + pi + ']';
            if (!isObj(pt)) {
              fail(file, prec, 'motion point must be an object { x, y }.');
              continue;
            }
            if (!isInt(pt.x) || !isInt(pt.y)) {
              fail(file, prec, 'motion point x and y must be integers.');
            } else if (!inBounds(pt.x, pt.y)) {
              fail(file, prec, 'motion point (' + pt.x + ',' + pt.y + ') is out of bounds for ' +
                width + 'x' + height + '.');
            }
          }
        }
        if ((kind === 'wander' || kind === 'patrol') && radius !== null &&
            isInt(ev.x) && isInt(ev.y) && inBounds(ev.x, ev.y)) {
          if (!inBounds(ev.x - radius, ev.y - radius) || !inBounds(ev.x + radius, ev.y + radius)) {
            fail(file, record, 'motion.radius ' + radius + ' around (' + ev.x + ',' + ev.y +
              ') extends outside map bounds ' + width + 'x' + height + '.');
          }
        }
      }

      function validateBusiness(file, record, business) {
        if (!isObj(business)) {
          fail(file, record, 'business must be an object { stock, cost, rumors }.');
          return;
        }
        for (var bk in business) {
          if (!own(business, bk)) continue;
          if (bk !== 'stock' && bk !== 'cost' && bk !== 'rumors') {
            fail(file, record, 'unknown business field "' + bk + '". Allowed: stock, cost, rumors.');
          }
        }
        if (business.stock !== undefined) {
          if (!Array.isArray(business.stock)) {
            fail(file, record, 'business.stock must be an array of { id, price } entries.');
          } else {
            for (var si = 0; si < business.stock.length; si++) {
              var entry = business.stock[si];
              var srec = record + ' business.stock[' + si + ']';
              if (!isObj(entry)) {
                fail(file, srec, 'stock entry must be an object { id, price }.');
                continue;
              }
              if (!isKey(entry.id)) {
                fail(file, srec, 'stock id must be a non-empty item or gear id.');
              } else if (!own(itemSet, entry.id) && !own(gearSet, entry.id)) {
                fail(file, srec, 'unknown stock id "' + entry.id +
                  '" (not in catalog.items, catalog.gear or manifest.questItems).');
              }
              if (!isInt(entry.price) || entry.price < 0) {
                fail(file, srec, 'stock price must be a non-negative integer.');
              }
            }
          }
        }
        if (business.cost !== undefined) {
          if (!isInt(business.cost) || business.cost < 0) {
            fail(file, record, 'business.cost must be a non-negative integer.');
          }
        }
        if (business.rumors !== undefined) {
          if (!Array.isArray(business.rumors)) {
            fail(file, record, 'business.rumors must be an array of [title, text] pairs.');
          } else {
            for (var ri = 0; ri < business.rumors.length; ri++) {
              var rumor = business.rumors[ri];
              var rrec = record + ' business.rumors[' + ri + ']';
              if (!Array.isArray(rumor) || rumor.length !== 2) {
                fail(file, rrec, 'rumor must be a [title, text] pair.');
                continue;
              }
              if (!isText(rumor[0])) fail(file, rrec, 'rumor title must be a non-empty string.');
              if (!isText(rumor[1])) fail(file, rrec, 'rumor text must be a non-empty string.');
            }
          }
        }
      }

      function registerId(file, record, id) {
        if (!isKey(id)) return;
        if (own(ctx.seenIds, id)) {
          fail(file, record, 'duplicate event/building id "' + id + '" (already used by ' +
            ctx.seenIds[id] + ').');
        } else {
          ctx.seenIds[id] = file + ': ' + record;
        }
      }

      function validateMap(mapId, map, file) {
        var record = 'map "' + mapId + '"';
        if (!isObj(map)) {
          fail(file, record, 'map definition must be a JSON object.');
          return;
        }
        if (map.id !== mapId) {
          fail(file, record, 'id must equal "' + mapId + '" (the map filename and manifest.maps entry).');
        }
        var profile = map.profile;
        if (typeof profile !== 'string' || !own(PROFILES, profile)) {
          fail(file, record, 'profile must be one of village, overworld, local, tower.');
        }
        if (typeof map.theme !== 'string' || !own(THEMES, map.theme)) {
          fail(file, record, 'theme must be one of wild, village, f1, f2, f3, f4, f5.');
        }
        var art = artSetsFor(book, profile);

        var width = null;
        var height = 0;
        if (!Array.isArray(map.rows) || map.rows.length === 0) {
          fail(file, record, 'rows must be a non-empty array of strings.');
        } else {
          height = map.rows.length;
          for (var ri = 0; ri < map.rows.length; ri++) {
            var row = map.rows[ri];
            if (typeof row !== 'string') {
              fail(file, record, 'rows[' + ri + '] must be a string.');
              continue;
            }
            if (row.length === 0) {
              fail(file, record, 'rows[' + ri + '] must not be empty.');
              continue;
            }
            if (width === null) width = row.length;
            else if (row.length !== width) {
              fail(file, record, 'row ' + ri + ' has width ' + row.length +
                ' but earlier rows have width ' + width + '.');
            }
          }
          if (width === null) width = 0;
        }

        if (!isObj(map.tiles)) {
          fail(file, record, 'tiles must be an object mapping single-character symbols to tile definitions.');
        } else {
          for (var sym in map.tiles) {
            if (!own(map.tiles, sym)) continue;
            var trec = record + ' tile "' + sym + '"';
            if (sym.length !== 1) {
              fail(file, trec, 'tile symbol key must be exactly one character.');
            }
            var def = map.tiles[sym];
            if (!isObj(def)) {
              fail(file, trec, 'tile definition must be an object { art, walk }.');
              continue;
            }
            if (!isText(def.art)) {
              fail(file, trec, 'tile art must be a non-empty art name.');
            } else if (!own(art.terrain, def.art)) {
              fail(file, trec, 'unknown ' + (profile || 'map') + ' terrain art "' + def.art + '".');
            }
            if (typeof def.walk !== 'boolean') {
              fail(file, trec, 'walk must be true or false.');
            }
            if (def.encounter !== undefined && typeof def.encounter !== 'boolean') {
              fail(file, trec, 'encounter must be true or false when present.');
            }
          }
        }

        if (Array.isArray(map.rows) && isObj(map.tiles) && width > 0 && height > 0) {
          if (map.width !== undefined && map.width !== width) {
            fail(file, record, 'declared width ' + map.width + ' does not match row width ' + width + '.');
          }
          if (map.height !== undefined && map.height !== height) {
            fail(file, record, 'declared height ' + map.height + ' does not match row count ' + height + '.');
          }
          var reportedSymbol = {};
          for (var ry = 0; ry < height; ry++) {
            if (typeof map.rows[ry] !== 'string') continue;
            for (var rx = 0; rx < width && rx < map.rows[ry].length; rx++) {
              var ch = map.rows[ry].charAt(rx);
              if (!own(map.tiles, ch) && !reportedSymbol[ch]) {
                reportedSymbol[ch] = true;
                fail(file, record, 'row ' + ry + ' col ' + rx + ' uses symbol "' + ch +
                  '" which is not defined in tiles.');
              }
            }
          }
        }
        ctx.mapDims[mapId] = { width: width || 0, height: height || 0 };

        function inBounds(x, y) {
          return isInt(x) && isInt(y) && x >= 0 && y >= 0 &&
            x < (width || 0) && y < (height || 0);
        }

        if (map.overlays !== undefined) {
          if (!Array.isArray(map.overlays)) {
            fail(file, record, 'overlays must be an array.');
          } else {
            for (var oi = 0; oi < map.overlays.length; oi++) {
              var o = map.overlays[oi];
              var orec = record + ' overlay #' + (oi + 1);
              if (!isObj(o)) { fail(file, orec, 'overlay must be an object.'); continue; }
              if (!inBounds(o.x, o.y)) {
                fail(file, orec, 'coordinates (' + String(o.x) + ',' + String(o.y) +
                  ') are out of bounds for ' + width + 'x' + height + '.');
              }
              if (typeof o.tile !== 'string' || o.tile.length !== 1 || !isObj(map.tiles) || !own(map.tiles, o.tile)) {
                fail(file, orec, 'tile "' + String(o.tile) + '" must name a single tile symbol defined in tiles.');
              }
              if (own(o, 'when')) validateCondition(file, orec, o.when);
            }
          }
        }

        if (!isObj(map.spawns)) {
          fail(file, record, 'spawns must be an object keyed by spawn name.');
        } else {
          for (var sn in map.spawns) {
            if (!own(map.spawns, sn)) continue;
            var screc = record + ' spawn "' + sn + '"';
            var sp = map.spawns[sn];
            if (!isKey(sn)) fail(file, screc, 'spawn name must be non-empty without whitespace.');
            if (!isObj(sp)) { fail(file, screc, 'spawn must be an object { x, y, facing }.'); continue; }
            if (!inBounds(sp.x, sp.y)) {
              fail(file, screc, 'coordinates (' + String(sp.x) + ',' + String(sp.y) +
                ') are out of bounds for ' + width + 'x' + height + '.');
            }
            if (typeof sp.facing !== 'string' || !own(FACINGS, sp.facing)) {
              fail(file, screc, 'facing must be one of up, down, left, right.');
            }
            if (inBounds(sp.x, sp.y)) {
              var st = atlas.tile(baseState(mapId), sp.x, sp.y);
              if (!st || st.walk !== true) {
                fail(file, screc, 'spawn at (' + sp.x + ',' + sp.y +
                  ') is not walkable (blocked tile, event, building or door).');
              }
            }
          }
        }

        if (map.events !== undefined) {
          if (!Array.isArray(map.events)) {
            fail(file, record, 'events must be an array.');
          } else {
            for (var ei = 0; ei < map.events.length; ei++) {
              var ev = map.events[ei];
              var erec = record + ' event #' + (ei + 1);
              if (!isObj(ev)) { fail(file, erec, 'event must be an object.'); continue; }
              if (!isKey(ev.id)) {
                fail(file, erec, 'id must be a non-empty id string.');
              } else {
                erec = record + ' event "' + ev.id + '"';
                registerId(file, erec, ev.id);
              }
              if (!inBounds(ev.x, ev.y)) {
                fail(file, erec, 'coordinates (' + String(ev.x) + ',' + String(ev.y) +
                  ') are out of bounds for ' + width + 'x' + height + '.');
              }
              if (!isText(ev.art)) {
                fail(file, erec, 'art must be a non-empty event art name.');
              } else if (!own(art.events, ev.art)) {
                fail(file, erec, 'unknown ' + (profile || 'map') + ' event art "' + ev.art + '".');
              }
              if (ev.art === 'prop') {
                if (!isKey(ev.prop)) {
                  fail(file, erec, 'prop must be a non-empty prop id when art is "prop".');
                } else if (!own(PROP_IDS, ev.prop)) {
                  fail(file, erec, 'unknown prop "' + ev.prop + '". Allowed: table, chair, wardrobe, shelf, bottle, forge, anvil, pew, altar, candle, lamp, barrel, crate, plant, painting, book, fireplace, partition, stairUp, stairDown, net, cart, stall, boat, fence, well, fountain, flower, tree, bush, rock, post, laundry, garden, sack.');
                }
              } else if (ev.prop !== undefined) {
                if (!isKey(ev.prop)) {
                  fail(file, erec, 'prop must be a non-empty prop id when present.');
                } else if (!own(PROP_IDS, ev.prop)) {
                  fail(file, erec, 'unknown prop "' + ev.prop + '".');
                }
              }
              if (ev.name !== undefined && typeof ev.name !== 'string') {
                fail(file, erec, 'name must be a string when present.');
              }
              if (ev.style !== undefined) {
                if (ev.art !== 'npc') {
                  fail(file, erec, 'style is only valid on art "npc" events.');
                } else if (typeof ev.style !== 'string' || !own(NPC_STYLES, ev.style)) {
                  fail(file, erec, 'unknown npc style "' + String(ev.style) +
                    '". Allowed: guard, sailor, worker, merchant, elder, priest, child, villager, smith, fisher, maren, cat, dog.');
                }
              }
              if (ev.motion !== undefined) {
                if (ev.art !== 'npc') {
                  fail(file, erec, 'motion is only valid on art "npc" events.');
                } else {
                  validateMotion(file, erec, ev, inBounds, width, height);
                }
              }
              if (ev.business !== undefined) {
                if (ev.art !== 'npc') {
                  fail(file, erec, 'business is only valid on art "npc" events.');
                } else {
                  validateBusiness(file, erec, ev.business);
                }
              }
              if (own(ev, 'when')) validateCondition(file, erec, ev.when);
              if (!own(ev, 'cases')) {
                fail(file, erec, 'cases must be an array.');
              } else {
                validateCases(file, erec, ev.cases);
              }
            }
          }
        }

        var templates = isObj(map.templates) ? map.templates : {};
        if (map.templates !== undefined && !isObj(map.templates)) {
          fail(file, record, 'templates must be an object keyed by template name.');
        }
        for (var tn in templates) {
          if (!own(templates, tn)) continue;
          var tpl = templates[tn];
          var trec2 = record + ' template "' + tn + '"';
          if (!isObj(tpl)) { fail(file, trec2, 'template must be an object.'); continue; }
          if (!isText(tpl.art)) {
            fail(file, trec2, 'art must be a non-empty building art name.');
          } else if (!own(BUILDING_ARTS, tpl.art)) {
            fail(file, trec2, 'unknown ' + (profile || 'map') + ' building art "' + tpl.art +
              '". Allowed: cottage, gate.');
          }
          var tplW = tpl.w === undefined ? 5 : tpl.w;
          var tplH = tpl.h === undefined ? 4 : tpl.h;
          if (!isInt(tplW) || tplW < 1) fail(file, trec2, 'w must be a positive integer (default 5).');
          if (!isInt(tplH) || tplH < 1) fail(file, trec2, 'h must be a positive integer (default 4).');
          if (tpl.door !== undefined && !isObj(tpl.door)) {
            fail(file, trec2, 'door must be an object { x, y } (default { "x": 2, "y": 3 }).');
          } else {
            var tplDoorX = (isObj(tpl.door) && tpl.door.x !== undefined) ? tpl.door.x : 2;
            var tplDoorY = (isObj(tpl.door) && tpl.door.y !== undefined) ? tpl.door.y : 3;
            if (!isInt(tplDoorX) || tplDoorX < 0 || (isInt(tplW) && tplW >= 1 && tplDoorX >= tplW)) {
              fail(file, trec2, 'door.x must be an integer within the template width (default 2).');
            }
            if (!isInt(tplDoorY) || tplDoorY < 0 || (isInt(tplH) && tplH >= 1 && tplDoorY >= tplH)) {
              fail(file, trec2, 'door.y must be an integer within the template height (default 3).');
            }
            if (isObj(tpl.door) && tpl.door.art !== undefined) {
              if (!isText(tpl.door.art)) fail(file, trec2, 'door.art must be a non-empty event art name.');
              else if (!own(art.events, tpl.door.art)) {
                fail(file, trec2, 'unknown ' + (profile || 'map') + ' door art "' + tpl.door.art + '".');
              }
            }
          }
          validateBuildingLook(file, trec2, tpl);
          if (tpl.cases !== undefined) validateCases(file, trec2, tpl.cases);
        }

        if (map.buildings !== undefined) {
          if (!Array.isArray(map.buildings)) {
            fail(file, record, 'buildings must be an array.');
          } else {
            for (var bi = 0; bi < map.buildings.length; bi++) {
              var b = map.buildings[bi];
              var brec = record + ' building #' + (bi + 1);
              if (!isObj(b)) { fail(file, brec, 'building must be an object.'); continue; }
              if (!isKey(b.id)) {
                fail(file, brec, 'id must be a non-empty building id string.');
              } else {
                brec = record + ' building "' + b.id + '"';
                registerId(file, brec, b.id);
              }
              var btpl = null;
              if (!isKey(b.template)) {
                fail(file, brec, 'template must name a template in map.templates.');
              } else if (!own(templates, b.template) || !isObj(templates[b.template])) {
                fail(file, brec, 'template "' + b.template + '" is not defined in map.templates.');
              } else {
                btpl = templates[b.template];
              }
              var btplSize = btpl ? templateDims(btpl) : null;
              if (!isInt(b.x) || !isInt(b.y)) {
                fail(file, brec, 'x and y must be integers.');
              } else if (btplSize && isInt(btplSize.w) && isInt(btplSize.h) && btplSize.w >= 1 && btplSize.h >= 1) {
                if (b.x < 0 || b.y < 0 || b.x + btplSize.w > (width || 0) || b.y + btplSize.h > (height || 0)) {
                  fail(file, brec, 'footprint (' + b.x + ',' + b.y + ' ' + btplSize.w + 'x' + btplSize.h +
                    ') extends outside map bounds ' + width + 'x' + height + '.');
                }
              }
              validateBuildingLook(file, brec, b);
              if (b.when !== undefined) validateCondition(file, brec, b.when);
              if (b.name !== undefined && typeof b.name !== 'string') {
                fail(file, brec, 'name must be a string when present.');
              }
              if (b.doorArt !== undefined) {
                if (!isText(b.doorArt)) fail(file, brec, 'doorArt must be a non-empty event art name.');
                else if (!own(art.events, b.doorArt)) fail(file, brec, 'unknown event art "' + b.doorArt + '".');
              }
              if (b.cases !== undefined) {
                validateCases(file, brec, b.cases);
              } else if (btpl && btpl.cases !== undefined) {
                /* template cases already validated above */
              } else {
                fail(file, brec, 'cases must be an array (or the template must define cases).');
              }
              if (isKey(b.id) && isInt(b.x) && isInt(b.y) && btpl && btplSize &&
                  isInt(btplSize.doorX) && isInt(btplSize.doorY)) {
                var rp = atlas.spawn(mapId, 'return-' + b.id);
                var defaultDoor = !isObj(btpl.door) || btpl.door.x === undefined || btpl.door.y === undefined;
                if (!isObj(rp) && defaultDoor) {
                  rp = {
                    x: b.x + btplSize.doorX,
                    y: b.y + btplSize.doorY + 1,
                    facing: 'down'
                  };
                }
                if (!isObj(rp)) {
                  fail(file, brec, 'auto return spawn "return-' + b.id + '" could not be resolved.');
                } else {
                  if (!inBounds(rp.x, rp.y)) {
                    fail(file, brec, 'auto return spawn "return-' + b.id +
                      '" at (' + rp.x + ',' + rp.y + ') is outside map bounds ' + width + 'x' + height + '.');
                  } else {
                    var rt = atlas.tile(baseState(mapId), rp.x, rp.y);
                    if (!rt || rt.walk !== true) {
                      fail(file, brec, 'auto return spawn "return-' + b.id +
                        '" at (' + rp.x + ',' + rp.y + ') is not walkable.');
                    }
                  }
                }
              }
            }
          }
        }

        if (map.encounters !== undefined) {
          if (!isObj(map.encounters)) {
            fail(file, record, 'encounters must be an object { chance, groups }.');
          } else {
            if (own(map.encounters, 'chance')) {
              var chn = map.encounters.chance;
              if (typeof chn !== 'number' || !isFinite(chn) || chn < 0 || chn > 100) {
                fail(file, record + ' encounters', 'chance must be a number from 0 to 100.');
              }
            }
            if (own(map.encounters, 'groups')) {
              if (!Array.isArray(map.encounters.groups)) {
                fail(file, record + ' encounters', 'groups must be an array of enemy id arrays.');
              } else {
                for (var gi = 0; gi < map.encounters.groups.length; gi++) {
                  var grp = map.encounters.groups[gi];
                  var grec = record + ' encounters group #' + (gi + 1);
                  if (!Array.isArray(grp) || grp.length === 0) {
                    fail(file, grec, 'must be a non-empty array of enemy ids.');
                    continue;
                  }
                  if (grp.length > 5) fail(file, grec, 'may contain at most 5 enemies.');
                  for (var gj = 0; gj < grp.length; gj++) {
                    if (!isKey(grp[gj]) || !own(enemySet, grp[gj])) {
                      fail(file, grec, 'unknown enemy "' + String(grp[gj]) + '".');
                    }
                  }
                }
              }
            }
          }
        }
      }

      function validateSpawnRef(file, record, ref) {
        if (!isObj(ref)) {
          fail(file, record, 'must be an object { map, spawn }.');
          return;
        }
        var mapOk = isKey(ref.map) && isObj(bookMaps[ref.map]);
        if (!mapOk) fail(file, record, 'map refers to unknown map "' + String(ref.map) + '".');
        if (!isKey(ref.spawn)) {
          fail(file, record, 'spawn must be a non-empty spawn name.');
        } else if (mapOk) {
          var pt = atlas.spawn(ref.map, ref.spawn);
          if (!isObj(pt)) {
            fail(file, record, 'spawn "' + ref.spawn + '" does not exist on map "' + ref.map + '".');
          }
        }
      }

      /* ---------------- maps ---------------- */
      var doneMaps = {};
      for (var l = 0; l < manifestMaps.length; l++) {
        var lid = manifestMaps[l];
        if (doneMaps[lid]) continue;
        doneMaps[lid] = true;
        if (!isObj(bookMaps[lid])) continue; /* already reported above */
        validateMap(lid, bookMaps[lid], sources.map(lid));
      }
      for (var key in bookMaps) {
        if (!own(bookMaps, key) || doneMaps[key]) continue;
        doneMaps[key] = true;
        validateMap(key, bookMaps[key], sources.map(key));
      }

      /* ---------------- manifest refs and objectives ---------------- */
      validateSpawnRef(manifestFile, 'manifest entry', manifest.entry);
      validateSpawnRef(manifestFile, 'manifest recovery', manifest.recovery);
      if (!isObj(manifest.legacy)) {
        fail(manifestFile, 'manifest legacy', 'legacy must be an object (may have an empty {} when no legacy save exists).');
      } else if (manifest.legacy.wild !== undefined) {
        validateSpawnRef(manifestFile, 'manifest legacy.wild', manifest.legacy.wild);
      }
      if (!Array.isArray(manifest.objectives)) {
        fail(manifestFile, 'manifest objectives', 'objectives must be an array.');
      } else {
        for (var oi2 = 0; oi2 < manifest.objectives.length; oi2++) {
          var obj = manifest.objectives[oi2];
          var orec2 = 'manifest objectives[' + oi2 + ']';
          if (!isObj(obj)) { fail(manifestFile, orec2, 'objective must be an object { when, text }.'); continue; }
          if (own(obj, 'when')) validateCondition(manifestFile, orec2, obj.when);
          if (!isText(obj.text)) fail(manifestFile, orec2, 'text must be a non-empty string.');
        }
      }
    } finally {
      try { root.Book = prevBook; } catch (ignore) {}
    }

    if (errors.length) throwErrors(errors);
    return true;
  }

  function throwErrors(errors) {
    var lines = ['Campaign content validation failed with ' + errors.length + ' error' +
      (errors.length === 1 ? '' : 's') + ':'];
    for (var i = 0; i < errors.length; i++) {
      var e = errors[i];
      lines.push('  ' + e.file + ': ' + e.record + ': ' + e.msg);
    }
    throw new Error(lines.join('\n'));
  }

  function registerArt(renderer, category, names) {
    if (!own(explicitRegistry, renderer)) explicitRegistry[renderer] = { terrain: {}, events: {} };
    if (category !== 'terrain' && category !== 'events') return;
    var set = explicitRegistry[renderer][category];
    collectArtNames(names, set);
  }

  var API = {
    validate: validate,
    registerArt: registerArt,
    art: explicitRegistry,
    fallbackTest: fallbackTest
  };

  root.IslandValidation = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
