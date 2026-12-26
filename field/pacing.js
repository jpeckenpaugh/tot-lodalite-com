/* Tower of Tides — Pacing
   Classic script. Exposes window.Pacing.

   Pacing owns the presentation timings for scene cuts and enemy defeats.
   Pacing.cut(key) -> seconds
   Pacing.kill(id, kind, enemyRecord) -> { effect, duration }
*/
(function (root) {
  'use strict';

  var hasOwn = Object.prototype.hasOwnProperty;

  function own(o, k) { return !!o && hasOwn.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object'; }

  /* ================================================================== *
   *  Pacing
   * ================================================================== */
  var CUT_TIMES = {
    random: 1.1,
    fixed: 1.3,
    boss: 2.2,
    victory: 1.1,
    escape: 0.9,
    defeat: 2.5,
    building: 0.8,
    stairs: 0.9,
    region: 1.2,
    magic: 1.8,
    local: 0.8
  };

  var EFFECT_DURATIONS = {
    slice: 1,
    pixel: 1.2,
    shatter: 1.3,
    ash: 1.5,
    collapse: 1.2,
    liquid: 1.2,
    spectral: 1.6,
    mechanical: 1.5
  };

  var KIND_EFFECTS = {
    default: 'default',
    slash: 'slice',
    slice: 'slice',
    blow: 'collapse',
    physical: 'collapse',
    heavy: 'collapse',
    collapse: 'collapse',
    fire: 'ash',
    ash: 'ash',
    ice: 'shatter',
    shatter: 'shatter',
    lightning: 'pixel',
    pixel: 'pixel',
    water: 'liquid',
    liquid: 'liquid',
    tidal: 'liquid',
    holy: 'spectral',
    spectral: 'spectral',
    magic: 'spectral',
    star: 'spectral',
    arrows: 'default',
    shot: 'default',
    poison: 'default',
    enemy: 'default',
    item: 'default',
    spark: 'pixel'
  };

  var BOSS_DEATHS = {
    warden: { effect: 'mechanical', duration: 4.5 },
    tidekeeper: { effect: 'liquid', duration: 5.5 }
  };

  var FALLBACK_ALIASES = {
    green_slime: 'slime', blue_slime: 'blue', wild_rat: 'rat', night_bat: 'bat',
    thorn_beast: 'thorn', forest_bear: 'bear', reef_crab: 'crab',
    water_spirit: 'spirit', scout_bot: 'scout', iron_sentry: 'sentry',
    arcane_wisp: 'wisp', repair_drone: 'drone', crystal_slime: 'crystal',
    ancient_construct: 'construct', iron_warden: 'warden'
  };

  var FALLBACK_DEATHS = {
    slime: 'liquid', blue: 'liquid', rat: 'slice', bat: 'slice',
    thorn: 'ash', bear: 'collapse', crab: 'shatter', spirit: 'spectral',
    scout: 'pixel', sentry: 'mechanical', wisp: 'spectral', drone: 'pixel',
    crystal: 'shatter', construct: 'mechanical', warden: 'mechanical',
    tidekeeper: 'liquid'
  };

  /* Limited material handling: gelatinous creatures do not slice in half,
     and incorporeal spirits simply disperse back into spectral light. */
  var MATERIAL_OF = {
    slime: 'slime', blue: 'slime', crystal: 'slime',
    spirit: 'spirit', wisp: 'spirit'
  };

  var MATERIAL_EXCEPTIONS = {
    slime: { slash: 'default' },
    spirit: { slash: 'spectral' }
  };

  function bookCatalog() {
    var b = root && root.Book;
    return b && isObj(b.catalog) ? b.catalog : null;
  }

  function resolveId(rawId) {
    var id = String(rawId === null || rawId === undefined ? '' : rawId)
      .trim().toLowerCase().replace(/[\s-]+/g, '_');
    var cat = bookCatalog();
    var enemies = cat && isObj(cat.enemies) ? cat.enemies : null;
    var aliases = cat && isObj(cat.enemyAliases) ? cat.enemyAliases : null;
    if (enemies && own(enemies, id)) return id;
    if (aliases && typeof aliases[id] === 'string' && aliases[id]) return aliases[id];
    if (own(FALLBACK_ALIASES, id)) return FALLBACK_ALIASES[id];
    return id;
  }

  function enemyRecordFor(id, explicit) {
    if (isObj(explicit)) return explicit;
    var cat = bookCatalog();
    var enemies = cat && isObj(cat.enemies) ? cat.enemies : null;
    if (enemies) {
      if (own(enemies, id) && isObj(enemies[id])) return enemies[id];
      for (var k in enemies) {
        if (own(enemies, k) && isObj(enemies[k]) && String(enemies[k].id) === id) return enemies[k];
      }
    }
    if (own(FALLBACK_DEATHS, id)) {
      return {
        id: id,
        boss: id === 'warden' || id === 'tidekeeper',
        effects: { death: FALLBACK_DEATHS[id] }
      };
    }
    return null;
  }

  function validEffect(v) {
    return typeof v === 'string' && own(EFFECT_DURATIONS, v);
  }

  function defaultEffect(id, record) {
    var fx = record && record.effects;
    if (isObj(fx) && validEffect(fx.death)) return fx.death;
    if (own(FALLBACK_DEATHS, id)) return FALLBACK_DEATHS[id];
    return 'slice';
  }

  function effectDuration(effect) {
    var table = Pacing.effectDurations || Pacing.durations || EFFECT_DURATIONS;
    var v = table && Number(table[effect]);
    if (isFinite(v) && v > 0) return v;
    v = Number(EFFECT_DURATIONS[effect]);
    return isFinite(v) && v > 0 ? v : 1;
  }

  function overrideFor(id, material, kind, enemy) {
    if (enemy && isObj(enemy.overrides) && own(enemy.overrides, kind)) return enemy.overrides[kind];
    if (enemy && isObj(enemy.materialOverrides) && own(enemy.materialOverrides, kind)) return enemy.materialOverrides[kind];
    var tables = [];
    if (isObj(Pacing.materialExceptions)) tables.push(Pacing.materialExceptions);
    if (isObj(Pacing.materialRules) && Pacing.materialRules !== Pacing.materialExceptions) {
      tables.push(Pacing.materialRules);
    }
    var i, t, row;
    for (i = 0; i < tables.length; i++) {
      t = tables[i];
      if (own(t, id) && isObj(t[id]) && own(t[id], kind)) return t[id][kind];
      if (material && own(t, material) && isObj(t[material]) && own(t[material], kind)) {
        return t[material][kind];
      }
    }
    return null;
  }

  function resolveKindEffect(kind, id, record) {
    var rawKind = String(kind === null || kind === undefined || kind === '' ? 'default' : kind)
      .trim().toLowerCase();
    var table = isObj(Pacing.kindEffects) ? Pacing.kindEffects
      : (isObj(Pacing.kindMap) ? Pacing.kindMap : (isObj(Pacing.kinds) ? Pacing.kinds : KIND_EFFECTS));
    var mapped = own(table, rawKind) ? table[rawKind] : null;
    if (!mapped) mapped = own(KIND_EFFECTS, rawKind) ? KIND_EFFECTS[rawKind] : 'default';
    if (validEffect(mapped)) return mapped;
    if (mapped === 'default' || mapped === null || mapped === undefined) return defaultEffect(id, record);
    return defaultEffect(id, record);
  }

  var Pacing = {
    cuts: CUT_TIMES,
    effectDurations: EFFECT_DURATIONS,
    kindEffects: KIND_EFFECTS,
    bosses: BOSS_DEATHS,
    materials: MATERIAL_OF,
    materialExceptions: MATERIAL_EXCEPTIONS,

    cut: function (key) {
      var k = String(key === null || key === undefined ? '' : key).trim().toLowerCase();
      var table = isObj(Pacing.cuts) ? Pacing.cuts : CUT_TIMES;
      var t = own(table, k) ? Number(table[k]) : NaN;
      if (!isFinite(t) || t < 0) t = 0.8;
      return t;
    },

    kill: function (id, kind, enemyRecord) {
      var key = resolveId(id);
      var record = enemyRecordFor(key, enemyRecord);
      var bossId = key === 'warden' || key === 'tidekeeper' ? key : null;
      if (!bossId && record && own(record, 'id')) {
        var rid = resolveId(record.id);
        if (rid === 'warden' || rid === 'tidekeeper') bossId = rid;
      }
      /* Dedicated boss defeats take precedence over attack-kind styling. */
      if (bossId && own(BOSS_DEATHS, bossId)) {
        var bd = BOSS_DEATHS[bossId];
        return { effect: bd.effect, duration: bd.duration };
      }

      var rawKind = String(kind === null || kind === undefined || kind === '' ? 'default' : kind)
        .trim().toLowerCase();
      var material = record && typeof record.material === 'string' && record.material
        ? record.material.toLowerCase()
        : null;
      if (!material) {
        var mats = isObj(Pacing.materials) ? Pacing.materials : MATERIAL_OF;
        if (own(mats, key)) material = typeof mats[key] === 'string' ? mats[key] : key;
        else if (own(MATERIAL_OF, key)) material = MATERIAL_OF[key];
        else if (key.indexOf('slime') >= 0) material = 'slime';
      }

      var effect = null;
      var overrideValue = overrideFor(key, material, rawKind, record);
      if (overrideValue === 'default' || overrideValue === 'auto' || overrideValue === true) {
        effect = defaultEffect(key, record);
      } else if (validEffect(overrideValue)) {
        effect = overrideValue;
      }
      if (!effect) effect = resolveKindEffect(rawKind, key, record);

      /* Generic bosses keep their own defeat style and an explicit or
         effect-appropriate full duration. */
      if (record && record.boss === true) {
        effect = defaultEffect(key, record);
      }
      var duration = effectDuration(effect);
      if (record && record.boss === true && record.effects &&
          isFinite(Number(record.effects.deathDuration)) &&
          Number(record.effects.deathDuration) > 0 &&
          key !== 'warden' && key !== 'tidekeeper') {
        duration = Number(record.effects.deathDuration);
      }
      return { effect: effect, duration: duration };
    }
  };

  function aliasProp(target, name, get, set) {
    try {
      Object.defineProperty(target, name, {
        configurable: true, enumerable: true,
        get: get, set: set
      });
    } catch (err) {
      try { target[name] = get(); } catch (e2) {}
    }
  }
  aliasProp(Pacing, 'cutTimes', function () { return Pacing.cuts; },
    function (v) { if (isObj(v)) Pacing.cuts = v; });
  aliasProp(Pacing, 'durations', function () { return Pacing.effectDurations; },
    function (v) { if (isObj(v)) Pacing.effectDurations = v; });
  aliasProp(Pacing, 'kindMap', function () { return Pacing.kindEffects; },
    function (v) { if (isObj(v)) Pacing.kindEffects = v; });
  aliasProp(Pacing, 'kinds', function () { return Pacing.kindEffects; },
    function (v) { if (isObj(v)) Pacing.kindEffects = v; });
  aliasProp(Pacing, 'exceptions', function () { return Pacing.materialExceptions; },
    function (v) { if (isObj(v)) Pacing.materialExceptions = v; });
  aliasProp(Pacing, 'overrides', function () { return Pacing.materialExceptions; },
    function (v) { if (isObj(v)) Pacing.materialExceptions = v; });
  aliasProp(Pacing, 'materialRules', function () { return Pacing.materialExceptions; },
    function (v) { if (isObj(v)) Pacing.materialExceptions = v; });

  root.Pacing = Pacing;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      Pacing: Pacing,
      cut: Pacing.cut.bind(Pacing),
      kill: Pacing.kill.bind(Pacing)
    };
  }
})(typeof window !== 'undefined' ? window
  : (typeof globalThis !== 'undefined' ? globalThis : this));
