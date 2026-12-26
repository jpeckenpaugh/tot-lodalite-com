'use strict';

/*
 * Campaign QA for the full Tower of Tides adventure and the isolated alternate
 * pass campaign.  Classic browser scripts are loaded into a small vm shim
 * together with the real JSON campaign Book produced from content/.
 *
 * Tests cover the shared Book/Atlas contract, content validation, real
 * AdventureFight balance runs, items/stats, all three renderers, Driftwood
 * progression (including the repaired crossing and tower gates), data-only
 * inn relocation and tower insertion, and the alternate campaign fixture.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = __dirname;
/* Same order as field/loader.js so renderer overrides match production. */
const SCRIPT_ORDER = [
  'field/props.js',
  'field/settlement.js',
  'field/atlas.js',
  'field/world.js',
  'field/ui.js',
  'field/duel.js',
  'field/rpg.js',
  'field/maps.js',
  'field/island.js',
  'field/foes.js',
  'field/backdrops.js',
  'field/fight.js',
  'field/validation.js'
];

/* Optional animated residents module is loaded when present. */
function scriptOrder() {
  const order = SCRIPT_ORDER.slice();
  if (fs.existsSync(path.join(ROOT, 'field', 'residents.js'))) {
    const idx = order.indexOf('field/fight.js');
    order.splice(idx < 0 ? order.length : idx, 0, 'field/residents.js');
  }
  return order;
}

const TOWN_KINDS = ['menu', 'inn', 'temple', 'smith', 'shop', 'tavern'];
const SERVICE_KINDS = ['inn', 'shop', 'smith', 'temple', 'tavern'];
const DRIFTWOOD_SERVICE_ROOMS = ['inn', 'store', 'smith', 'temple', 'tavern', 'elder', 'warehouse', 'fisher', 'cottage'];
const ROOM_SERVICES = { inn: 'inn', store: 'shop', smith: 'smith', temple: 'temple', tavern: 'tavern' };
const POSES = ['idle', 'attack', 'hit', 'down'];
const FACINGS = ['up', 'down', 'left', 'right'];
const EVENT_COND_KEYS = new Set(['flag', 'unset', 'item', 'level', 'won', 'notWon']);
const OBJECTIVE_COND_KEYS = new Set(['flag', 'unset', 'item', 'level', 'won', 'notWon', 'stage', 'map']);
const EFFECT_KEYS = new Set(['say', 'go', 'battle', 'take', 'give', 'set', 'gold', 'xp', 'service', 'rest', 'stage', 'ending']);
/* Matches float:true in field/foes.js; these sprites hover and bob above the feet line. */
const FLOATING_FOE_IDS = new Set(['spirit', 'scout', 'wisp', 'drone']);

/* ------------------------------------------------------------------ *
 *  Plain browser-ish canvas / ctx shim used for rendering tests
 * ------------------------------------------------------------------ */

let canvasSequence = 0;

function makeRecordingContext(canvas) {
  const STYLE_KEYS = [
    'fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'miterLimit',
    'font', 'textAlign', 'textBaseline', 'globalAlpha', 'globalCompositeOperation',
    'imageSmoothingEnabled', 'shadowBlur', 'shadowColor', 'shadowOffsetX',
    'shadowOffsetY', 'filter'
  ];
  const STYLE_DEFAULTS = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt',
    lineJoin: 'miter', miterLimit: 10, font: '8px monospace', textAlign: 'left',
    textBaseline: 'top', globalAlpha: 1, globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: false, shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)',
    shadowOffsetX: 0, shadowOffsetY: 0, filter: 'none'
  };

  let matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const ops = [];
  let pathPts = [];

  const ctx = {
    canvas,
    ops,
    fillStyle: STYLE_DEFAULTS.fillStyle,
    strokeStyle: STYLE_DEFAULTS.strokeStyle,
    lineWidth: STYLE_DEFAULTS.lineWidth,
    lineCap: STYLE_DEFAULTS.lineCap,
    lineJoin: STYLE_DEFAULTS.lineJoin,
    miterLimit: STYLE_DEFAULTS.miterLimit,
    font: STYLE_DEFAULTS.font,
    textAlign: STYLE_DEFAULTS.textAlign,
    textBaseline: STYLE_DEFAULTS.textBaseline,
    globalAlpha: STYLE_DEFAULTS.globalAlpha,
    globalCompositeOperation: STYLE_DEFAULTS.globalCompositeOperation,
    imageSmoothingEnabled: STYLE_DEFAULTS.imageSmoothingEnabled,
    shadowBlur: STYLE_DEFAULTS.shadowBlur,
    shadowColor: STYLE_DEFAULTS.shadowColor,
    shadowOffsetX: STYLE_DEFAULTS.shadowOffsetX,
    shadowOffsetY: STYLE_DEFAULTS.shadowOffsetY,
    filter: STYLE_DEFAULTS.filter
  };

  function colorName(value) {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') return value.__color || '[paint]';
    return String(value);
  }

  function point(x, y) {
    const px = Number(x);
    const py = Number(y);
    const m = matrix;
    return {
      x: m.a * px + m.c * py + m.e,
      y: m.b * px + m.d * py + m.f
    };
  }

  function bboxOfPoints(points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  function transformedBBox(x, y, w, h) {
    const x2 = Number(x) + Number(w);
    const y2 = Number(y) + Number(h);
    return bboxOfPoints([
      point(x, y), point(x2, y), point(x, y2), point(x2, y2)
    ]);
  }

  function record(op, bbox, extra) {
    const rec = Object.assign({ op, bbox }, extra || {});
    ops.push(rec);
  }

  function multiply(m, n) {
    return {
      a: m.a * n.a + m.c * n.b,
      b: m.b * n.a + m.d * n.b,
      c: m.a * n.c + m.c * n.d,
      d: m.b * n.c + m.d * n.d,
      e: m.a * n.e + m.c * n.f + m.e,
      f: m.b * n.e + m.d * n.f + m.f
    };
  }

  ctx.save = function () {
    const style = {};
    for (const key of STYLE_KEYS) style[key] = ctx[key];
    stack.push({ matrix: Object.assign({}, matrix), style });
  };
  ctx.restore = function () {
    const saved = stack.pop();
    if (!saved) return;
    matrix = Object.assign({}, saved.matrix);
    for (const key of STYLE_KEYS) ctx[key] = saved.style[key];
  };
  ctx.translate = function (x, y) {
    matrix = multiply(matrix, { a: 1, b: 0, c: 0, d: 1, e: Number(x) || 0, f: Number(y) || 0 });
  };
  ctx.scale = function (x, y) {
    matrix = multiply(matrix, { a: Number(x), b: 0, c: 0, d: Number(y), e: 0, f: 0 });
  };
  ctx.rotate = function (angle) {
    const a = Number(angle) || 0;
    const c = Math.cos(a), s = Math.sin(a);
    matrix = multiply(matrix, { a: c, b: s, c: -s, d: c, e: 0, f: 0 });
  };
  ctx.transform = function (a, b, c, d, e, f) {
    matrix = multiply(matrix, { a, b, c, d, e, f });
  };
  ctx.setTransform = function (a, b, c, d, e, f) {
    matrix = { a: Number(a), b: Number(b), c: Number(c), d: Number(d), e: Number(e), f: Number(f) };
  };
  ctx.resetTransform = function () {
    matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  };
  ctx.getTransform = function () {
    return Object.assign({}, matrix);
  };

  ctx.fillRect = function (x, y, w, h) {
    record('fillRect', transformedBBox(x, y, w, h), {
      fillStyle: colorName(ctx.fillStyle), x, y, w, h
    });
  };
  ctx.strokeRect = function (x, y, w, h) {
    record('strokeRect', transformedBBox(x, y, w, h), {
      strokeStyle: colorName(ctx.strokeStyle), x, y, w, h
    });
  };
  ctx.clearRect = function (x, y, w, h) {
    record('clearRect', transformedBBox(x, y, w, h), { x, y, w, h });
  };

  ctx.beginPath = function () { pathPts = []; };
  ctx.moveTo = function (x, y) { pathPts.push(point(x, y)); };
  ctx.lineTo = function (x, y) { pathPts.push(point(x, y)); };
  ctx.closePath = function () {};
  ctx.rect = function (x, y, w, h) {
    const x2 = Number(x) + Number(w), y2 = Number(y) + Number(h);
    pathPts.push(point(x, y), point(x2, y), point(x2, y2), point(x, y2));
  };
  ctx.roundRect = function (x, y, w, h) {
    const x2 = Number(x) + Number(w), y2 = Number(y) + Number(h);
    pathPts.push(point(x, y), point(x2, y), point(x2, y2), point(x, y2));
  };
  ctx.arc = function (cx, cy, r) {
    const radius = Number(r) || 0;
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      pathPts.push(point(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius));
    }
  };
  ctx.ellipse = function (cx, cy, rx, ry) {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      pathPts.push(point(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry));
    }
  };
  ctx.arcTo = function (x1, y1, x2, y2) { pathPts.push(point(x1, y1), point(x2, y2)); };
  ctx.quadraticCurveTo = function (cx, cy, x, y) { pathPts.push(point(cx, cy), point(x, y)); };
  ctx.bezierCurveTo = function (c1x, c1y, c2x, c2y, x, y) {
    pathPts.push(point(c1x, c1y), point(c2x, c2y), point(x, y));
  };
  ctx.fill = function () {
    if (!pathPts.length) return;
    record('fill', bboxOfPoints(pathPts), { fillStyle: colorName(ctx.fillStyle) });
  };
  ctx.stroke = function () {
    if (!pathPts.length) return;
    record('stroke', bboxOfPoints(pathPts), { strokeStyle: colorName(ctx.strokeStyle) });
  };
  ctx.clip = function () {};

  ctx.drawImage = function (img) {
    const args = Array.prototype.slice.call(arguments);
    let dx = 0, dy = 0, dw = 0, dh = 0;
    if (args.length === 3) {
      dx = Number(args[1]) || 0; dy = Number(args[2]) || 0;
      dw = Number(img && img.width) || 0; dh = Number(img && img.height) || 0;
    } else if (args.length === 5) {
      dx = Number(args[1]) || 0; dy = Number(args[2]) || 0;
      dw = Number(args[3]) || 0; dh = Number(args[4]) || 0;
    } else if (args.length >= 9) {
      dx = Number(args[5]) || 0; dy = Number(args[6]) || 0;
      dw = Number(args[7]) || 0; dh = Number(args[8]) || 0;
    }
    record('drawImage', transformedBBox(dx, dy, dw, dh), {
      imgId: img && img.__id ? img.__id : 0,
      x: dx, y: dy, w: dw, h: dh
    });
  };

  ctx.fillText = function (text, x, y) {
    const width = String(text == null ? '' : text).length * 8;
    record('fillText', transformedBBox(x, Number(y) - 8, width, 8), {
      fillStyle: colorName(ctx.fillStyle), text: String(text)
    });
  };
  ctx.strokeText = function (text, x, y) {
    const width = String(text == null ? '' : text).length * 8;
    record('strokeText', transformedBBox(x, Number(y) - 8, width, 8), {
      strokeStyle: colorName(ctx.strokeStyle), text: String(text)
    });
  };
  ctx.measureText = function (text) {
    const width = String(text == null ? '' : text).length * 8;
    return { width, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
  };

  ctx.createLinearGradient = function () {
    let id = ++canvasSequence;
    return { __color: '[linear-gradient:' + id + ']', addColorStop: function () {} };
  };
  ctx.createRadialGradient = function () {
    let id = ++canvasSequence;
    return { __color: '[radial-gradient:' + id + ']', addColorStop: function () {} };
  };
  ctx.createConicGradient = function () {
    let id = ++canvasSequence;
    return { __color: '[conic-gradient:' + id + ']', addColorStop: function () {} };
  };
  ctx.createPattern = function () {
    let id = ++canvasSequence;
    return { __color: '[pattern:' + id + ']', setTransform: function () {} };
  };

  ctx.getImageData = function (x, y, w, h) {
    const width = Math.max(0, Math.floor(Number(w) || 0));
    const height = Math.max(0, Math.floor(Number(h) || 0));
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  };
  ctx.createImageData = function (w, h) {
    const width = Math.max(0, Math.floor(Number(w) || 0));
    const height = Math.max(0, Math.floor(Number(h) || 0));
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  };
  ctx.putImageData = function (imageData, x, y) {
    const width = Number(imageData && imageData.width) || 0;
    const height = Number(imageData && imageData.height) || 0;
    record('putImageData', transformedBBox(x, y, width, height), { x, y, w: width, h: height });
  };
  ctx.setLineDash = function () {};
  ctx.getLineDash = function () { return []; };
  ctx.isPointInPath = function () { return false; };
  ctx.isPointInStroke = function () { return false; };
  ctx.drawFocusIfNeeded = function () {};
  ctx.scrollPathIntoView = function () {};

  return new Proxy(ctx, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      if (typeof prop === 'string') return function () { return undefined; };
      return undefined;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    }
  });
}

function makeCanvas(width, height) {
  const canvas = {
    width: Number.isFinite(Number(width)) ? Number(width) : 0,
    height: Number.isFinite(Number(height)) ? Number(height) : 0,
    style: {},
    className: '',
    __id: ++canvasSequence,
    addEventListener: function () {},
    removeEventListener: function () {},
    setAttribute: function (key, value) { canvas[key] = value; },
    getAttribute: function (key) { return canvas[key]; },
    getBoundingClientRect: function () {
      return { left: 0, top: 0, right: canvas.width, bottom: canvas.height, width: canvas.width, height: canvas.height };
    },
    toDataURL: function () { return 'data:image/png;base64,'; }
  };
  let context2d = null;
  canvas.getContext = function (type) {
    if (type && type !== '2d') return null;
    if (!context2d) context2d = makeRecordingContext(canvas);
    return context2d;
  };
  return canvas;
}

function recordingCanvas(width, height) {
  const canvas = makeCanvas(width == null ? 256 : width, height == null ? 240 : height);
  return { canvas, ctx: canvas.getContext('2d') };
}

function opsBounds(ops) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  for (const op of ops) {
    if (!op.bbox) continue;
    const b = op.bbox;
    if (!(b.minX < Infinity && b.maxX > -Infinity)) continue;
    count++;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { count, minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function assertFiniteOps(ops, label) {
  for (const op of ops) {
    if (!op.bbox) continue;
    for (const key of ['minX', 'minY', 'maxX', 'maxY', 'width', 'height']) {
      assert.ok(Number.isFinite(op.bbox[key]), label + ': non-finite draw coordinate in ' + op.op + ' (' + key + '=' + op.bbox[key] + ')');
    }
  }
}

function opsFingerprint(ops) {
  return ops.map(function (op) {
    const b = op.bbox || { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return [
      op.op,
      Math.round(b.minX), Math.round(b.minY), Math.round(b.maxX), Math.round(b.maxY),
      op.imgId || '', op.fillStyle || '', op.strokeStyle || '', op.text || ''
    ].join(',');
  }).join('|');
}

/* ------------------------------------------------------------------ *
 *  VM browser-global shim and real Book loading
 * ------------------------------------------------------------------ */

function buildSandbox() {
  const store = new Map();
  const sandbox = {
    console,
    document: {
      documentElement: { style: {}, clientWidth: 256, clientHeight: 240 },
      body: { style: {}, appendChild: function () {}, removeChild: function () {} },
      head: { appendChild: function () {}, removeChild: function () {} },
      createElement: function (tag) {
        const name = String(tag || '').toLowerCase();
        if (name === 'canvas') return makeCanvas(0, 0);
        return {
          style: {}, className: '', width: 0, height: 0,
          appendChild: function () {}, removeChild: function () {},
          setAttribute: function () {}, getAttribute: function () { return null; },
          addEventListener: function () {}, removeEventListener: function () {},
          getContext: function () { return null; },
          getBoundingClientRect: function () { return { left: 0, top: 0, width: 0, height: 0 }; }
        };
      },
      createElementNS: function (ns, tag) { return sandbox.document.createElement(tag); },
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      addEventListener: function () {},
      removeEventListener: function () {}
    },
    localStorage: {
      getItem: function (key) { return store.has(String(key)) ? store.get(String(key)) : null; },
      setItem: function (key, value) { store.set(String(key), String(value)); },
      removeItem: function (key) { store.delete(String(key)); },
      clear: function () { store.clear(); },
      key: function (i) { return Array.from(store.keys())[i] || null; },
      get length() { return store.size; }
    },
    navigator: { userAgent: 'tower-of-tides-campaign-test' },
    location: { href: 'https://tot.lodalite.com/', protocol: 'https:', search: '', hash: '' },
    innerWidth: 256,
    innerHeight: 240,
    devicePixelRatio: 1,
    performance: { now: function () { return 0; } },
    requestAnimationFrame: function () { return 1; },
    cancelAnimationFrame: function () {},
    setTimeout: function () { return 1; },
    clearTimeout: function () {},
    setInterval: function () { return 1; },
    clearInterval: function () {},
    addEventListener: function () {},
    removeEventListener: function () {},
    Audio: function () {
      this.play = function () {};
      this.pause = function () {};
      this.addEventListener = function () {};
    }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.OffscreenCanvas = function (w, h) { return makeCanvas(w, h); };
  const context = vm.createContext(sandbox);
  vm.runInContext('window = globalThis; self = globalThis;', context, { timeout: 2000 });
  return { sandbox, context };
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/* Mirrors field/loader.js: manifest + catalog + named map JSON files -> Book. */
function loadCampaign(name) {
  const dir = path.join(ROOT, 'content', name);
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = readJsonFile(manifestFile);
  assert.ok(manifest && typeof manifest === 'object', name + ': manifest must exist and be a JSON object');
  assert.ok(Array.isArray(manifest.maps), name + ': manifest.maps must be an array');
  const catalogFile = path.resolve(dir, (typeof manifest.catalog === 'string' && manifest.catalog) ? manifest.catalog : '../catalog.json');
  const catalog = readJsonFile(catalogFile);
  const maps = {};
  for (const id of manifest.maps) {
    maps[id] = readJsonFile(path.join(dir, id + '.json'));
  }
  return { manifest, maps, catalog };
}

function createEnv(book) {
  const order = scriptOrder();
  const missing = SCRIPT_ORDER.filter(function (rel) {
    return !fs.existsSync(path.join(ROOT, rel));
  });
  assert.equal(missing.length, 0, 'Missing required classic scripts: ' + missing.join(', '));

  const built = buildSandbox();
  const sandbox = built.sandbox;
  const context = built.context;
  sandbox.Book = book;
  for (const rel of order) {
    const file = path.join(ROOT, rel);
    const code = fs.readFileSync(file, 'utf8');
    const script = new vm.Script(code, { filename: rel });
    script.runInContext(context, { timeout: 30000 });
  }

  return {
    sandbox,
    context,
    Book: book,
    Atlas: sandbox.Atlas,
    RPG: sandbox.RPG,
    Town: sandbox.Town,
    AdventureFight: sandbox.AdventureFight,
    Pixel: sandbox.Pixel,
    FoeArt: sandbox.FoeArt,
    VillageArt: sandbox.VillageArt,
    IslandArt: sandbox.IslandArt,
    TowerArt: sandbox.TowerArt,
    TownProps: sandbox.TownProps,
    SettlementArt: sandbox.SettlementArt,
    Residents: sandbox.Residents || sandbox.ResidentArt,
    IslandValidation: sandbox.IslandValidation
  };
}

const ENV_CACHE = new Map();
function campaignEnv(name) {
  if (!ENV_CACHE.has(name)) ENV_CACHE.set(name, createEnv(loadCampaign(name)));
  return ENV_CACHE.get(name);
}
function driftwoodEnv() { return campaignEnv('driftwood'); }
function passEnv() { return campaignEnv('pass'); }

/* ------------------------------------------------------------------ *
 *  Shared state, fight, event and map helpers
 * ------------------------------------------------------------------ */

function plain(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function itemKeysOf(env) {
  const cat = env.Book.catalog;
  return (Array.isArray(cat.itemKeys) && cat.itemKeys.length ? cat.itemKeys.slice() : Object.keys(cat.items || {})).sort();
}

function questItemKeysOf(env) {
  return Array.isArray(env.Book.manifest.questItems) ? env.Book.manifest.questItems.slice() : [];
}

function allItemKeysOf(env) {
  return Array.from(new Set(itemKeysOf(env).concat(questItemKeysOf(env)))).sort();
}

function freshGame(env) {
  return env.RPG.newGame();
}

function spawnState(env, mapId, spawnName, extra) {
  const g = freshGame(env);
  g.map = mapId;
  const sp = env.Atlas.spawn(mapId, spawnName);
  assert.ok(sp && Number.isInteger(sp.x) && Number.isInteger(sp.y), mapId + '/' + spawnName + ': spawn resolves');
  g.x = sp.x;
  g.y = sp.y;
  g.facing = sp.facing;
  g.flags = {};
  g.won = {};
  g.stage = 'arrive';
  if (extra) {
    if (extra.flags) Object.assign(g.flags, extra.flags);
    if (extra.items) for (const k of Object.keys(extra.items)) g.items[k] = extra.items[k];
    if (extra.won) Object.assign(g.won, extra.won);
    if (extra.stage) g.stage = extra.stage;
    if (extra.level) setPartyLevel(env, g, extra.level);
    if (Number.isInteger(extra.x) && Number.isInteger(extra.y)) { g.x = extra.x; g.y = extra.y; }
    if (extra.facing) g.facing = extra.facing;
  }
  return g;
}

function entryState(env, extra) {
  const entry = env.Book.manifest.entry;
  return spawnState(env, entry.map, entry.spawn, extra);
}

function setPartyLevel(env, g, level) {
  const table = env.Book.catalog.xpTable;
  const target = table[Math.min(Math.max(level, 1), table.length) - 1];
  if (g.xp < target) env.RPG.gain(g, target - g.xp, 0);
  env.RPG.rest(g);
  return g;
}

function coreState(g) {
  const copy = plain(g);
  delete copy.rng;
  delete copy.items;
  if (copy.heroes) {
    for (const hero of copy.heroes) {
      delete hero.hp;
      delete hero.mp;
    }
  }
  return copy;
}

function assertPartyNumbers(g, label) {
  for (const hero of plain(g.heroes)) {
    assert.ok(Number.isFinite(hero.hp) && hero.hp >= 0 && hero.hp <= hero.maxHp,
      label + ': ' + hero.id + ' hp out of range (' + hero.hp + '/' + hero.maxHp + ')');
    assert.ok(Number.isFinite(hero.mp) && hero.mp >= 0 && hero.mp <= hero.maxMp,
      label + ': ' + hero.id + ' mp out of range (' + hero.mp + '/' + hero.maxMp + ')');
  }
}

function assertItemsOnly(env, g, itemKeysBefore, label) {
  const keys = Object.keys(g.items).sort();
  assert.deepStrictEqual(keys, itemKeysBefore, label + ': fight must not add or remove item keys');
  for (const key of itemKeysBefore) {
    const value = g.items[key];
    assert.ok(Number.isFinite(value) && value >= 0 && Math.floor(value) === value,
      label + ': items.' + key + ' must stay a non-negative integer');
  }
}

function assertFightResult(result, label) {
  assert.ok(result && typeof result === 'object', label + ': fight result object missing');
  assert.ok(['victory', 'defeat', 'escaped'].includes(result.status),
    label + ': invalid status ' + result.status);
  assert.ok(Number.isInteger(result.xp) && result.xp >= 0, label + ': xp must be a non-negative integer');
  assert.ok(Number.isInteger(result.gold) && result.gold >= 0, label + ': gold must be a non-negative integer');
  assert.ok(result.drop === null || (typeof result.drop === 'string' && result.drop.length > 0),
    label + ': drop must be an item key string or null');
  if (result.status !== 'victory') {
    assert.equal(result.xp, 0, label + ': non-victory must not grant xp');
    assert.equal(result.gold, 0, label + ': non-victory must not grant gold');
    assert.equal(result.drop, null, label + ': non-victory must not drop an item');
  }
}

function simulateFight(env, g, ids, label) {
  const tag = label || ('simulate ' + ids.join(','));
  const beforeCore = coreState(g);
  const itemKeys = Object.keys(g.items).sort();
  const result = plain(env.AdventureFight.simulate(g, ids.slice()));
  assertFightResult(result, tag);
  assert.deepStrictEqual(coreState(g), beforeCore,
    tag + ': AdventureFight must only mutate hp, mp, items and rng');
  assertItemsOnly(env, g, itemKeys, tag);
  assertPartyNumbers(g, tag);
  return result;
}

function usePotionsBetweenFights(env, g, nextIds, report) {
  const boss = nextIds.some(function (id) { return id === 'warden' || id === 'tidekeeper'; });
  const targetRatio = boss ? 0.9 : 0.65;
  for (const hero of g.heroes) {
    if (hero.hp <= 0 && g.items.leaf > 0) {
      const revived = env.RPG.useItem(g, 'leaf', hero.id);
      if (revived && revived.ok) report.leafUses = (report.leafUses || 0) + 1;
    }
  }
  for (let guard = 0; guard < 64; guard++) {
    const wounded = g.heroes
      .map(function (hero, index) { return { hero, index }; })
      .filter(function (entry) {
        return entry.hero.hp > 0 && entry.hero.hp < entry.hero.maxHp &&
          (entry.hero.hp / entry.hero.maxHp) < targetRatio;
      })
      .sort(function (a, b) {
        return (a.hero.hp / a.hero.maxHp) - (b.hero.hp / b.hero.maxHp) || a.index - b.index;
      });
    if (!wounded.length) break;
    let used = false;
    for (const entry of wounded) {
      const hero = entry.hero;
      const missing = hero.maxHp - hero.hp;
      if (missing < 10) continue;
      if (g.items.potion > 0) {
        const result = env.RPG.useItem(g, 'potion', hero.id);
        if (result && result.ok) { report.potionUses = (report.potionUses || 0) + 1; used = true; break; }
      }
      if ((hero.hp / hero.maxHp) < 0.35 && g.items.greater > 0 && missing >= 32) {
        const result = env.RPG.useItem(g, 'greater', hero.id);
        if (result && result.ok) { report.greaterUses = (report.greaterUses || 0) + 1; used = true; break; }
      }
    }
    if (!used) break;
  }
}

function chooseCase(env, g, ev) {
  const cases = ev && Array.isArray(ev.cases) ? ev.cases : [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    if (c && env.Atlas.test(g, c.when)) return { index: i, case: c };
  }
  return null;
}

function eventEffects(ev) {
  const out = [];
  for (const c of (ev && Array.isArray(ev.cases) ? ev.cases : [])) {
    if (!c || !Array.isArray(c.effects)) continue;
    for (const ef of c.effects) out.push(ef);
  }
  return out;
}

function eventHasBattle(ev) {
  return eventEffects(ev).some(function (ef) { return ef && hasOwn(ef, 'battle'); });
}

function battleSpecsOf(ev) {
  const out = [];
  for (const ef of eventEffects(ev)) {
    if (ef && ef.battle && typeof ef.battle === 'object') out.push(ef.battle);
  }
  return out;
}

/* Data-level faithful event runner for progression tests.  Real battles always
   go through AdventureFight.simulate; victory-only effects and won commit
   only after a victory result. */
function runEvent(env, g, ev, opts) {
  opts = opts || {};
  const picked = chooseCase(env, g, ev);
  if (!picked) return { status: 'none', eventId: ev && ev.id };
  const effects = Array.isArray(picked.case.effects) ? picked.case.effects : [];
  const needed = {};
  for (const ef of effects) {
    if (ef && hasOwn(ef, 'take')) needed[ef.take] = (needed[ef.take] || 0) + 1;
  }
  for (const key of Object.keys(needed)) {
    const have = g.items && typeof g.items[key] === 'number' ? g.items[key] : 0;
    if (have < needed[key]) return { status: 'blocked', eventId: ev && ev.id, caseIndex: picked.index };
  }

  const battles = effects.filter(function (ef) { return ef && hasOwn(ef, 'battle'); });
  const rewardLog = [];
  for (const ef of battles) {
    const battle = ef.battle;
    assert.ok(battle && typeof battle.id === 'string' && battle.id, ev.id + ': battle id required');
    assert.ok(Array.isArray(battle.ids) && battle.ids.length > 0, ev.id + ': battle ids required');
    if (opts.heal && opts.report) usePotionsBetweenFights(env, g, battle.ids, opts.report);
    const levelBefore = g.level;
    const result = simulateFight(env, g, battle.ids, (ev.id || 'event') + ' ' + battle.id);
    if (result.status !== 'victory') {
      return {
        status: result.status, eventId: ev && ev.id, caseIndex: picked.index,
        battleId: battle.id, committed: false
      };
    }
    const xpBefore = g.xp, goldBefore = g.gold;
    env.RPG.gain(g, result.xp, result.gold);
    if (result.drop) {
      if (!hasOwn(g.items, result.drop)) g.items[result.drop] = 0;
      g.items[result.drop] += 1;
    }
    if (!g.won || typeof g.won !== 'object') g.won = {};
    g.won[battle.id] = true;
    const info = {
      map: g.map, id: battle.id, ids: battle.ids.slice(), status: result.status,
      xp: result.xp, gold: result.gold, drop: result.drop,
      levelBefore, levelAfter: g.level,
      party: plain(g.heroes).map(function (h) {
        return { id: h.id, hp: h.hp, maxHp: h.maxHp, mp: h.mp, maxMp: h.maxMp };
      })
    };
    rewardLog.push(info);
    if (opts.report) {
      opts.report.fights.push(info);
      if (battle.id === 'warden' || battle.id === 'tidekeeper') opts.report.bosses[battle.id] = info;
    }
    assert.equal(g.xp, xpBefore + result.xp, ev.id + ': xp reward applied once');
    assert.equal(g.gold, goldBefore + result.gold, ev.id + ': gold reward applied once');
  }

  const lines = [];
  let ended = false;
  for (const ef of effects) {
    if (!ef) continue;
    if (hasOwn(ef, 'say')) { lines.push(String(ef.say)); continue; }
    if (hasOwn(ef, 'battle')) continue;
    if (hasOwn(ef, 'take')) {
      assert.ok((g.items[ef.take] || 0) > 0, ev.id + ': take precondition ' + ef.take);
      g.items[ef.take] -= 1;
      continue;
    }
    if (hasOwn(ef, 'give')) {
      if (!g.items || typeof g.items !== 'object') g.items = {};
      g.items[ef.give] = (g.items[ef.give] || 0) + 1;
      continue;
    }
    if (hasOwn(ef, 'set')) {
      if (!g.flags || typeof g.flags !== 'object') g.flags = {};
      g.flags[ef.set] = true;
      continue;
    }
    if (hasOwn(ef, 'gold')) { env.RPG.gain(g, 0, ef.gold); continue; }
    if (hasOwn(ef, 'xp')) { env.RPG.gain(g, ef.xp, 0); continue; }
    if (hasOwn(ef, 'rest')) {
      env.RPG.rest(g);
      if (opts.report) opts.report.restUsed = (opts.report.restUsed || 0) + 1;
      continue;
    }
    if (hasOwn(ef, 'stage')) { g.stage = ef.stage; continue; }
    if (hasOwn(ef, 'service')) {
      assert.ok(SERVICE_KINDS.includes(ef.service), ev.id + ': known service ' + ef.service);
      continue;
    }
    if (hasOwn(ef, 'go')) {
      const sp = env.Atlas.spawn(ef.go.map, ef.go.spawn);
      assert.ok(sp, ev.id + ': go target ' + ef.go.map + '/' + ef.go.spawn + ' resolves');
      g.map = ef.go.map;
      g.x = sp.x;
      g.y = sp.y;
      g.facing = sp.facing;
      continue;
    }
    if (hasOwn(ef, 'ending')) {
      const lf = env.Book.manifest.lightFlag;
      if (typeof lf === 'string' && lf) {
        if (!g.flags || typeof g.flags !== 'object') g.flags = {};
        g.flags[lf] = true;
      }
      const entry = env.Book.manifest.entry;
      const sp = env.Atlas.spawn(entry.map, entry.spawn);
      g.map = entry.map;
      g.x = sp.x;
      g.y = sp.y;
      g.facing = sp.facing;
      ended = true;
      continue;
    }
  }
  return {
    status: 'ok', victory: battles.length > 0 ? true : undefined,
    eventId: ev && ev.id, caseIndex: picked.index, effects,
    lines, ended, fights: rewardLog
  };
}

function activeEventOn(env, g, mapId, id) {
  g.map = mapId;
  return env.Atlas.events(g).find(function (ev) { return ev.id === id; }) || null;
}

function runEventById(env, g, mapId, id, opts) {
  const ev = activeEventOn(env, g, mapId, id);
  assert.ok(ev, mapId + ': active event "' + id + '" should exist');
  return runEvent(env, g, ev, opts);
}

function floodTiles(env, g, start) {
  const map = env.Book.maps[g.map];
  const h = map.rows.length;
  const w = map.rows[0].length;
  const sx = start ? start.x : g.x;
  const sy = start ? start.y : g.y;
  const seen = new Set();
  const queue = [{ x: sx, y: sy }];
  const startTile = env.Atlas.tile(g, sx, sy);
  if (!startTile || !startTile.walk) return seen;
  seen.add(sx + ',' + sy);
  while (queue.length) {
    const p = queue.shift();
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = p.x + d[0], ny = p.y + d[1];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const key = nx + ',' + ny;
      if (seen.has(key)) continue;
      const tile = env.Atlas.tile(g, nx, ny);
      if (!tile || !tile.walk) continue;
      seen.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return seen;
}

function canTouch(seen, x, y) {
  if (seen.has(x + ',' + y)) return true;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) {
    return seen.has((x + d[0]) + ',' + (y + d[1]));
  });
}

function objectiveFor(env, g) {
  const list = Array.isArray(env.Book.manifest.objectives) ? env.Book.manifest.objectives : [];
  function matches(when) {
    if (!when || typeof when !== 'object') return true;
    if (hasOwn(when, 'flag') && !(g.flags && g.flags[when.flag])) return false;
    if (hasOwn(when, 'unset') && g.flags && g.flags[when.unset]) return false;
    if (hasOwn(when, 'item') && !((g.items && Number(g.items[when.item])) > 0)) return false;
    if (hasOwn(when, 'level') && (Number(g.level) || 0) < Number(when.level)) return false;
    if (hasOwn(when, 'won') && !(g.won && g.won[when.won])) return false;
    if (hasOwn(when, 'notWon') && g.won && g.won[when.notWon]) return false;
    if (hasOwn(when, 'stage') && g.stage !== when.stage) return false;
    if (hasOwn(when, 'map') && g.map !== when.map) return false;
    return true;
  }
  for (const o of list) {
    if (o && matches(o.when)) return String(o.text || '');
  }
  return '';
}

function collectAllIds(book) {
  const info = {
    maps: new Set(), events: new Set(), buildings: new Set(),
    battles: new Set(), flags: new Set(), itemsGiven: new Set()
  };
  function scanCondition(when) {
    if (!when || typeof when !== 'object') return;
    if (hasOwn(when, 'flag')) info.flags.add(when.flag);
    if (hasOwn(when, 'unset')) info.flags.add(when.unset);
  }
  function scanCases(cases) {
    for (const c of (Array.isArray(cases) ? cases : [])) {
      if (!c) continue;
      scanCondition(c.when);
      for (const ef of (Array.isArray(c.effects) ? c.effects : [])) {
        if (!ef) continue;
        if (hasOwn(ef, 'set')) info.flags.add(ef.set);
        if (hasOwn(ef, 'give')) info.itemsGiven.add(ef.give);
        if (hasOwn(ef, 'take')) info.itemsGiven.add(ef.take);
        if (hasOwn(ef, 'battle') && ef.battle && typeof ef.battle.id === 'string') {
          info.battles.add(ef.battle.id);
        }
      }
    }
  }
  for (const id of (Array.isArray(book.manifest.maps) ? book.manifest.maps : [])) {
    info.maps.add(id);
    const map = book.maps[id];
    if (!map) continue;
    for (const ev of (Array.isArray(map.events) ? map.events : [])) {
      if (!ev) continue;
      if (typeof ev.id === 'string') info.events.add(ev.id);
      scanCondition(ev.when);
      scanCases(ev.cases);
      if (Array.isArray(ev.effects)) scanCases([{ effects: ev.effects }]);
    }
    for (const b of (Array.isArray(map.buildings) ? map.buildings : [])) {
      if (!b) continue;
      if (typeof b.id === 'string') { info.buildings.add(b.id); info.events.add(b.id); }
      scanCondition(b.when);
      scanCases(b.cases);
    }
    for (const ov of (Array.isArray(map.overlays) ? map.overlays : [])) {
      if (ov) scanCondition(ov.when);
    }
  }
  return info;
}

/* ------------------------------------------------------------------ *
 *  Tests: loading, content contract, Atlas, RPG, town, art primitives
 * ------------------------------------------------------------------ */

test('required classic scripts load with real Book and shared runtime APIs', function () {
  for (const rel of SCRIPT_ORDER) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), 'missing classic script ' + rel);
  }
  for (const rel of scriptOrder()) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), 'missing loaded script ' + rel);
  }
  for (const name of ['driftwood', 'pass']) {
    const env = campaignEnv(name);
    assert.equal(typeof env.sandbox.require, 'undefined', name + ': scripts must be classic, no require');
    assert.equal(typeof env.sandbox.module, 'undefined', name + ': scripts must be classic, no module');
    assert.ok(env.sandbox.window && typeof env.sandbox.window === 'object', name + ': window global');
    const Book = env.Book;
    assert.ok(Book && Book.manifest && Book.maps && Book.catalog, name + ': window.Book shape {manifest,maps,catalog}');
    assert.equal(Book.manifest.id, name, name + ': manifest.id matches campaign folder');
    assert.deepStrictEqual(Object.keys(Book.maps).sort(), Book.manifest.maps.slice().sort(),
      name + ': Book.maps keys match manifest.maps');
    for (const id of Book.manifest.maps) {
      assert.equal(Book.maps[id].id, id, name + ': map file id matches manifest id ' + id);
    }
    for (const method of ['test', 'tile', 'events', 'spawn']) {
      assert.equal(typeof env.Atlas[method], 'function', name + ': Atlas.' + method + ' must be a function');
    }
    for (const method of ['draw']) {
      assert.equal(typeof env.VillageArt[method], 'function', name + ': VillageArt.' + method);
      assert.equal(typeof env.IslandArt[method], 'function', name + ': IslandArt.' + method);
      assert.equal(typeof env.TowerArt[method], 'function', name + ': TowerArt.' + method);
    }
    for (const method of ['newGame', 'gain', 'rest', 'random', 'useItem']) {
      assert.equal(typeof env.RPG[method], 'function', name + ': RPG.' + method);
    }
    for (const method of ['open', 'input', 'draw']) {
      assert.equal(typeof env.Town[method], 'function', name + ': Town.' + method);
    }
    for (const method of ['start', 'simulate', 'input', 'draw']) {
      assert.equal(typeof env.AdventureFight[method], 'function', name + ': AdventureFight.' + method);
    }
    assert.equal(typeof env.Pixel.box, 'function', name + ': Pixel.box');
    assert.equal(typeof env.Pixel.text, 'function', name + ': Pixel.text');
    assert.equal(typeof env.FoeArt.draw, 'function', name + ': FoeArt.draw');
    assert.ok(env.TownProps && typeof env.TownProps.prop === 'function' && typeof env.TownProps.npc === 'function',
      name + ': TownProps art module loaded');
    assert.ok(env.SettlementArt && typeof env.SettlementArt.building === 'function',
      name + ': SettlementArt building module loaded');
    assert.equal(typeof env.IslandValidation.validate, 'function', name + ': IslandValidation.validate');
  }
});

function assertValidCondition(when, allowedKeys, label) {
  if (when === undefined || when === null) return;
  assert.ok(when && typeof when === 'object' && !Array.isArray(when), label + ': condition must be an object');
  for (const key of Object.keys(when)) {
    assert.ok(allowedKeys.has(key), label + ': unknown condition key "' + key + '"');
    if (key === 'level') {
      assert.ok(Number.isInteger(when[key]) && when[key] >= 1, label + ': level must be a positive integer');
    } else {
      assert.ok(typeof when[key] === 'string' && when[key].length > 0,
        label + ': condition ' + key + ' must be a non-empty string');
    }
  }
}

function assertValidCases(cases, label, checkWhenFn, checkEffectsFn) {
  assert.ok(Array.isArray(cases), label + ': cases must be an array');
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    assert.ok(c && typeof c === 'object', label + ': case #' + (i + 1) + ' must be an object');
    checkWhenFn(c.when, label + ' case #' + (i + 1));
    assert.ok(Array.isArray(c.effects), label + ': case #' + (i + 1) + ' effects must be an array');
    assert.ok(c.effects.length >= 1, label + ': case #' + (i + 1) + ' must have effects');
    for (let j = 0; j < c.effects.length; j++) {
      const ef = c.effects[j];
      assert.ok(ef && typeof ef === 'object' && !Array.isArray(ef), label + ': effect must be an object');
      const keys = Object.keys(ef);
      assert.equal(keys.length, 1, label + ': effect must be single-key ' + JSON.stringify(ef));
      assert.ok(EFFECT_KEYS.has(keys[0]), label + ': unknown effect "' + keys[0] + '"');
      checkEffectsFn(ef, label + ' ' + keys[0]);
    }
  }
}

test('campaign JSON and manifests validate and all references resolve through Book/Atlas', function () {
  for (const name of ['driftwood', 'pass']) {
    const env = campaignEnv(name);
    const Book = env.Book;
    const manifest = Book.manifest;
    const catalog = Book.catalog;
    const Atlas = env.Atlas;
    assert.doesNotThrow(function () { env.IslandValidation.validate(Book); },
      name + ': IslandValidation.validate(Book) should accept the real campaign');

    const mapIds = new Set(manifest.maps);
    const knownItems = new Set(Object.keys(catalog.items || {}).concat(manifest.questItems || []));
    const knownStock = new Set(Array.from(knownItems).concat(Object.keys(catalog.gear || {})));
    const knownEnemies = new Set(Object.keys(catalog.enemies || {}));
    const knownProfiles = new Set(['village', 'overworld', 'local', 'tower']);
    const knownMotionKinds = new Set(['wander', 'patrol', 'seated', 'working']);
    const knownBuildingStyles = new Set(['inn', 'apothecary', 'smith', 'temple', 'tavern', 'elder', 'warehouse', 'fisher', 'cottage', 'gate', 'stall']);
    const knownNpcStyles = new Set(['guard', 'sailor', 'worker', 'merchant', 'elder', 'priest', 'child', 'villager', 'smith', 'fisher', 'maren', 'cat', 'dog']);
    const knownBuildingArts = new Set(['cottage', 'gate']);
    const knownWalls = new Set(['stone', 'timber']);
    const knownThemes = new Set(['wild', 'village', 'f1', 'f2', 'f3', 'f4', 'f5']);
    const knownStages = new Set(['accepted', 'return', 'done']);

    assert.equal(typeof manifest.lightFlag, 'string', name + ': lightFlag');
    assert.ok(manifest.lightFlag.length > 0, name + ': lightFlag non-empty');
    assert.ok(Array.isArray(manifest.objectives) && manifest.objectives.length > 0, name + ': objectives');
    for (const o of manifest.objectives) {
      assert.ok(o && typeof o === 'object', name + ': objective object');
      assert.equal(typeof o.text, 'string', name + ': objective text string');
      assert.ok(o.text.trim().length > 0, name + ': objective text non-empty');
      assertValidCondition(o.when, OBJECTIVE_COND_KEYS, name + ' objective');
    }
    assert.ok(Array.isArray(manifest.questItems), name + ': manifest.questItems array');
    assert.equal(new Set(manifest.questItems).size, manifest.questItems.length, name + ': questItems unique');
    for (const q of manifest.questItems) {
      assert.ok(typeof q === 'string' && q.trim().length > 0, name + ': questItem key non-empty');
    }

    const baseState = function (mapId) {
      return { map: mapId, flags: {}, items: {}, won: {}, level: 1, stage: 'arrive' };
    };
    const refs = [['entry', manifest.entry], ['recovery', manifest.recovery]];
    if (manifest.legacy && manifest.legacy.wild) refs.push(['legacy.wild', manifest.legacy.wild]);
    for (const pair of refs) {
      const ref = pair[1];
      assert.ok(mapIds.has(ref.map), name + ': ' + pair[0] + ' map exists');
      const sp = Atlas.spawn(ref.map, ref.spawn);
      assert.ok(sp, name + ': ' + pair[0] + ' spawn resolves');
      const tile = Atlas.tile(baseState(ref.map), sp.x, sp.y);
      assert.equal(tile.walk, true, name + ': ' + pair[0] + ' spawn tile walkable');
    }

    const seenIds = new Map();
    const registerId = function (id, record) {
      assert.ok(typeof id === 'string' && id.length > 0, name + ': id must be non-empty string at ' + record);
      assert.ok(!seenIds.has(id), name + ': duplicate event/building id "' + id + '" at ' + record + ' and ' + seenIds.get(id));
      seenIds.set(id, record);
    };

    const checkEffect = function (ef, label) {
      const key = Object.keys(ef)[0];
      const val = ef[key];
      if (key === 'say') {
        assert.ok(typeof val === 'string' && val.length > 0, label + ': say text');
      } else if (key === 'go') {
        assert.ok(val && typeof val === 'object', label + ': go object');
        assert.ok(mapIds.has(val.map), label + ': go map "' + val.map + '" exists');
       assert.ok(Atlas.spawn(val.map, val.spawn), label + ': go spawn "' + val.map + '/' + val.spawn + '" resolves');
      } else if (key === 'battle') {
        assert.ok(val && typeof val === 'object', label + ': battle object');
        assert.ok(typeof val.id === 'string' && val.id.length > 0, label + ': battle.id');
        assert.ok(Array.isArray(val.ids) && val.ids.length >= 1 && val.ids.length <= 5, label + ': battle.ids 1-5');
        for (const foe of val.ids) assert.ok(knownEnemies.has(foe), label + ': known enemy "' + foe + '"');
      } else if (key === 'give' || key === 'take') {
        assert.ok(knownItems.has(val), label + ': known item "' + val + '"');
      } else if (key === 'set') {
        assert.ok(typeof val === 'string' && val.length > 0, label + ': set flag key');
      } else if (key === 'gold' || key === 'xp') {
        assert.ok(Number.isInteger(val) && val > 0, label + ': positive integer ' + key);
      } else if (key === 'service') {
        assert.ok(SERVICE_KINDS.includes(val), label + ': known service "' + val + '"');
      } else if (key === 'rest' || key === 'ending') {
        assert.equal(val, true, label + ': ' + key + ' must be true');
      } else if (key === 'stage') {
        assert.ok(knownStages.has(val), label + ': known stage "' + val + '"');
      }
    };

    for (const id of manifest.maps) {
      const map = Book.maps[id];
      assert.equal(map.id, id, name + '/' + id + ': map id matches file');
      assert.ok(knownProfiles.has(map.profile), name + '/' + id + ': known profile');
      assert.ok(knownThemes.has(map.theme), name + '/' + id + ': known theme');
      assert.ok(Array.isArray(map.rows) && map.rows.length > 0, name + '/' + id + ': rows non-empty');
      const w = map.rows[0].length;
      const h = map.rows.length;
      assert.ok(w > 0, name + '/' + id + ': non-empty row width');
      for (const row of map.rows) {
        assert.equal(typeof row, 'string', name + '/' + id + ': row string');
        assert.equal(row.length, w, name + '/' + id + ': rectangular rows');
        for (const ch of row) {
          assert.ok(hasOwn(map.tiles || {}, ch), name + '/' + id + ': legend defines symbol "' + ch + '"');
        }
      }
      for (const sym of Object.keys(map.tiles || {})) {
        const def = map.tiles[sym];
        assert.equal(sym.length, 1, name + '/' + id + ': tile symbol single character');
        assert.ok(def && typeof def.art === 'string' && def.art.length > 0, name + '/' + id + ': tile art');
        assert.equal(typeof def.walk, 'boolean', name + '/' + id + ': tile walk boolean');
        if (def.encounter !== undefined) assert.equal(typeof def.encounter, 'boolean', name + '/' + id + ': tile encounter boolean');
      }
      for (const ov of (map.overlays || [])) {
        assert.ok(Number.isInteger(ov.x) && ov.x >= 0 && ov.x < w, name + '/' + id + ': overlay x in bounds');
        assert.ok(Number.isInteger(ov.y) && ov.y >= 0 && ov.y < h, name + '/' + id + ': overlay y in bounds');
        assert.equal(typeof ov.tile, 'string', name + '/' + id + ': overlay tile string');
        assert.ok(hasOwn(map.tiles, ov.tile), name + '/' + id + ': overlay tile symbol defined');
        assertValidCondition(ov.when, EVENT_COND_KEYS, name + '/' + id + ' overlay');
      }
      for (const spawnName of Object.keys(map.spawns || {})) {
        const sp = map.spawns[spawnName];
        assert.ok(Number.isInteger(sp.x) && sp.x >= 0 && sp.x < w, name + '/' + id + '/' + spawnName + ': spawn x bounds');
        assert.ok(Number.isInteger(sp.y) && sp.y >= 0 && sp.y < h, name + '/' + id + '/' + spawnName + ': spawn y bounds');
        assert.ok(FACINGS.includes(sp.facing), name + '/' + id + '/' + spawnName + ': spawn facing');
        const resolved = Atlas.spawn(id, spawnName);
        assert.ok(resolved && resolved.x === sp.x && resolved.y === sp.y && resolved.facing === sp.facing,
          name + '/' + id + '/' + spawnName + ': Atlas.spawn matches JSON');
        assert.equal(Atlas.tile(baseState(id), sp.x, sp.y).walk, true,
          name + '/' + id + '/' + spawnName + ': spawn tile walkable');
      }
      for (const ev of (map.events || [])) {
        const label = name + '/' + id + '/' + ev.id;
        registerId(ev.id, label);
        assert.ok(Number.isInteger(ev.x) && ev.x >= 0 && ev.x < w, label + ': x in bounds');
        assert.ok(Number.isInteger(ev.y) && ev.y >= 0 && ev.y < h, label + ': y in bounds');
        assert.ok(typeof ev.art === 'string' && ev.art.length > 0, label + ': art name');
        if (ev.name !== undefined) assert.equal(typeof ev.name, 'string', label + ': speaker name');
        if (ev.art === 'prop') {
          assert.ok(typeof ev.prop === 'string' && ev.prop.length > 0, label + ': prop art requires a prop id');
        }
        if (ev.style !== undefined) {
          assert.equal(ev.art, 'npc', label + ': style applies to npc events');
          assert.ok(knownNpcStyles.has(ev.style), label + ': known npc style');
        }
        if (ev.motion !== undefined) {
          assert.equal(ev.art, 'npc', label + ': motion applies to npc events');
          assert.ok(ev.motion && typeof ev.motion === 'object' && !Array.isArray(ev.motion),
            label + ': motion object');
          assert.ok(knownMotionKinds.has(ev.motion.kind), label + ': known motion kind');
          if (ev.motion.radius !== undefined) {
            assert.ok(Number.isInteger(ev.motion.radius) && ev.motion.radius >= 1, label + ': motion radius positive');
          }
          if (ev.motion.points !== undefined) {
            assert.ok(Array.isArray(ev.motion.points), label + ': motion points array');
            for (const pt of ev.motion.points) {
              assert.ok(pt && Number.isInteger(pt.x) && Number.isInteger(pt.y), label + ': motion point ints');
            }
          }
        }
        if (ev.business !== undefined) {
          assert.equal(ev.art, 'npc', label + ': business applies to npc events');
          assert.ok(ev.business && typeof ev.business === 'object' && !Array.isArray(ev.business),
            label + ': business object');
          if (ev.business.cost !== undefined) {
            assert.ok(Number.isInteger(ev.business.cost) && ev.business.cost >= 0, label + ': business cost');
          }
          if (ev.business.stock !== undefined) {
            assert.ok(Array.isArray(ev.business.stock), label + ': business stock array');
            for (const entry of ev.business.stock) {
              assert.ok(entry && typeof entry.id === 'string' && knownStock.has(entry.id),
                label + ': business stock known id');
              assert.ok(Number.isInteger(entry.price) && entry.price >= 0, label + ': business stock price');
            }
          }
          if (ev.business.rumors !== undefined) {
            assert.ok(Array.isArray(ev.business.rumors), label + ': business rumors array');
            for (const rumor of ev.business.rumors) {
              assert.ok(Array.isArray(rumor) && rumor.length === 2 &&
                typeof rumor[0] === 'string' && rumor[0].trim() && typeof rumor[1] === 'string' && rumor[1].trim(),
              label + ': business rumor pair');
            }
          }
        }
        assertValidCondition(ev.when, EVENT_COND_KEYS, label);
        assertValidCases(ev.cases, label, function (when, l) {
          assertValidCondition(when, EVENT_COND_KEYS, l);
        }, checkEffect);
      }
      for (const b of (map.buildings || [])) {
        const label = name + '/' + id + '/' + b.id;
        registerId(b.id, label);
        assert.ok(typeof b.template === 'string' && b.template.length > 0, label + ': template name');
        const tpl = map.templates && map.templates[b.template];
        assert.ok(tpl && typeof tpl === 'object', label + ': template "' + b.template + '" exists');
        assert.ok(typeof tpl.art === 'string' && knownBuildingArts.has(tpl.art), label + ': building template art');
        const tw = tpl.w === undefined ? 5 : tpl.w;
        const th = tpl.h === undefined ? 4 : tpl.h;
        const tdx = tpl.door && tpl.door.x !== undefined ? tpl.door.x : 2;
        const tdy = tpl.door && tpl.door.y !== undefined ? tpl.door.y : 3;
        assert.ok(Number.isInteger(tw) && tw >= 1 && Number.isInteger(th) && th >= 1, label + ': template footprint');
        assert.ok(Number.isInteger(tdx) && tdx >= 0 && tdx < tw, label + ': door x within template');
        assert.ok(Number.isInteger(tdy) && tdy >= 0 && tdy < th, label + ': door y within template');
        for (const look of [tpl, b]) {
          if (look.style !== undefined) assert.ok(knownBuildingStyles.has(look.style), label + ': known building style');
          if (look.roof !== undefined) {
            assert.ok(typeof look.roof === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(look.roof),
              label + ': roof is a hex color');
          }
          if (look.walls !== undefined) assert.ok(knownWalls.has(look.walls), label + ': known wall material');
          if (look.sign !== undefined) {
            const signStyle = typeof look.sign === 'string' ? look.sign : (look.sign && look.sign.style);
            assert.ok(look.sign && knownBuildingStyles.has(signStyle), label + ': known sign style');
          }
        }
        assert.ok(Number.isInteger(b.x) && Number.isInteger(b.y) && b.x >= 0 && b.y >= 0, label + ': building placement ints');
        assert.ok(b.x + tw <= w && b.y + th <= h, label + ': building footprint in bounds');
        if (b.when !== undefined) assertValidCondition(b.when, EVENT_COND_KEYS, label);
        assertValidCases(Array.isArray(b.cases) ? b.cases : tpl.cases, label, function (when, l) {
          assertValidCondition(when, EVENT_COND_KEYS, l);
        }, checkEffect);
        const auto = Atlas.spawn(id, 'return-' + b.id);
        const door = Atlas.events(baseState(id)).find(function (e) { return e.id === b.id; });
        assert.ok(door, label + ': building door event active');
        assert.equal(door.x, b.x + tdx, label + ': door x derived from placement');
        assert.equal(door.y, b.y + tdy, label + ': door y derived from placement');
        assert.ok(auto && auto.x === door.x && auto.y === door.y + 1 && auto.facing === 'down',
          label + ': auto return spawn one below door facing down');
        assert.equal(Atlas.tile(baseState(id), auto.x, auto.y).walk, true, label + ': auto return spawn walkable');
      }
      const enc = map.encounters || { chance: 0, groups: [] };
      assert.ok(typeof enc.chance === 'number' && enc.chance >= 0 && enc.chance <= 100, name + '/' + id + ': encounter chance 0..100');
      assert.ok(Array.isArray(enc.groups), name + '/' + id + ': encounter groups array');
      for (const group of enc.groups) {
        assert.ok(Array.isArray(group) && group.length >= 1, name + '/' + id + ': encounter group non-empty');
        for (const foe of group) assert.ok(knownEnemies.has(foe), name + '/' + id + ': encounter enemy "' + foe + '" known');
      }
    }
  }
});

test('Atlas evaluates conditions, overlays, active building doors and auto return spawns from Book', function () {
  const env = driftwoodEnv();
  const Atlas = env.Atlas;
  const base = function (mapId, extra) {
    return Object.assign({ map: mapId, flags: {}, items: {}, won: {}, level: 1, stage: 'accepted' }, extra || {});
  };
  const g = base('village', {
    flags: { a: true }, items: { offering: 2 }, won: { fight_a: true }, level: 3
  });
  assert.equal(Atlas.test(g, {}), true);
  assert.equal(Atlas.test(g, undefined), true);
  assert.equal(Atlas.test(g, { flag: 'a' }), true);
  assert.equal(Atlas.test(g, { flag: 'missing' }), false);
  assert.equal(Atlas.test(g, { unset: 'a' }), false);
  assert.equal(Atlas.test(g, { unset: 'missing' }), true);
  assert.equal(Atlas.test(g, { item: 'offering' }), true);
  assert.equal(Atlas.test(g, { item: 'potion' }), false);
  assert.equal(Atlas.test(base('village', { items: { offering: 0 } }), { item: 'offering' }), false);
  assert.equal(Atlas.test(g, { level: 3 }), true);
  assert.equal(Atlas.test(g, { level: 4 }), false);
  assert.equal(Atlas.test(g, { won: 'fight_a' }), true);
  assert.equal(Atlas.test(g, { won: 'fight_b' }), false);
  assert.equal(Atlas.test(g, { notWon: 'fight_b' }), true);
  assert.equal(Atlas.test(g, { notWon: 'fight_a' }), false);
  assert.equal(Atlas.test(g, { flag: 'a', item: 'offering', level: 2, won: 'fight_a', notWon: 'fight_b' }), true);
  assert.equal(Atlas.test(g, { flag: 'a', item: 'offering', level: 9, won: 'fight_a' }), false);

  const village = base('village');
  const active = Atlas.events(village);
  const map = env.Book.maps.village;
  for (const b of map.buildings) {
    const tpl = map.templates[b.template];
    const door = active.find(function (e) { return e.id === b.id; });
    assert.ok(door, 'village: building door event ' + b.id + ' is active');
    assert.equal(door.x, b.x + tpl.door.x, 'village: door x for ' + b.id);
    assert.equal(door.y, b.y + tpl.door.y, 'village: door y for ' + b.id);
    assert.ok(Array.isArray(door.cases) && door.cases.length >= 1, 'village: door event carries cases for ' + b.id);
    assert.equal(Atlas.tile(village, door.x, door.y).walk, false, 'village: door tile blocked ' + b.id);
    assert.equal(Atlas.tile(village, b.x, b.y).walk, false, 'village: footprint top-left blocked ' + b.id);
    const ret = Atlas.spawn('village', 'return-' + b.id);
    assert.ok(ret && ret.x === door.x && ret.y === door.y + 1 && ret.facing === 'down',
      'village: auto return-' + b.id + ' derived from door');
    assert.equal(Atlas.tile(village, ret.x, ret.y).walk, true, 'village: auto return-' + b.id + ' is walkable');
  }
  assert.equal(Atlas.tile(village, -1, -1).walk, false, 'out-of-bounds negative tile blocked');
  assert.equal(Atlas.tile(village, 9999, 9999).walk, false, 'out-of-bounds far tile blocked');

  const islandOpen = base('island');
  assert.equal(Atlas.tile(islandOpen, 26, 25).art, 'broken', 'broken bridge art before crossing');
  assert.equal(Atlas.tile(islandOpen, 26, 25).walk, false, 'broken bridge blocks before crossing');
  assert.ok(Atlas.events(islandOpen).some(function (e) { return e.id === 'isl_bridge_south'; }),
    'south bridge inspection event active before crossing');
  assert.ok(Atlas.events(islandOpen).some(function (e) { return e.id === 'isl_bridge_north'; }),
    'north bridge inspection event active before crossing');

  const islandCrossed = base('island', { flags: { crossing: true } });
  assert.equal(Atlas.tile(islandCrossed, 26, 25).art, 'bridge', 'repaired bridge art after crossing');
  assert.equal(Atlas.tile(islandCrossed, 26, 25).walk, true, 'repaired bridge walkable after crossing');
  assert.ok(!Atlas.events(islandCrossed).some(function (e) { return e.id === 'isl_bridge_south'; }),
    'south bridge inspection event inactive after crossing');
  assert.ok(!Atlas.events(islandCrossed).some(function (e) { return e.id === 'isl_bridge_north'; }),
    'north bridge inspection event inactive after crossing');

  const f2Closed = base('f2');
  assert.ok(!Atlas.events(f2Closed).some(function (e) { return e.id === 'f2_north'; }),
    'f2 north exit inactive before drain');
  const f2Drained = base('f2', { flags: { drain: true } });
  assert.ok(Atlas.events(f2Drained).some(function (e) { return e.id === 'f2_north'; }),
    'f2 north exit active after drain');
  assert.equal(Atlas.tile(f2Drained, 4, 5).walk, true, 'drained overlay opens f2 floor');

  const shrineClosed = base('shrine');
  const shrineLit = base('shrine', { flags: { crossing: true } });
  assert.equal(Atlas.tile(shrineClosed, 17, 10).walk, false, 'shrine footbridge broken before crossing');
  assert.equal(Atlas.tile(shrineLit, 17, 10).walk, true, 'shrine footbridge mended after crossing');
});

test('RPG.newGame returns the mutable starting contract and catalog hero roster', function () {
  const env = driftwoodEnv();
  const cat = env.Book.catalog;
  const live = env.RPG.newGame();
  assert.equal(Object.isFrozen(live), false);
  assert.equal(Object.isFrozen(live.items), false);
  assert.equal(Object.isFrozen(live.flags), false);
  assert.equal(Object.isFrozen(live.heroes), false);

  const g = plain(live);
  const entry = env.Book.manifest.entry;
  const entrySpawn = env.Atlas.spawn(entry.map, entry.spawn);
  assert.ok(entrySpawn, 'manifest entry spawn resolves');
  assert.equal(g.map, entry.map);
  assert.equal(g.x, entrySpawn.x);
  assert.equal(g.y, entrySpawn.y);
  assert.equal(g.facing, entrySpawn.facing);
  assert.equal(g.stage, 'arrive');
  assert.deepStrictEqual(g.flags, {});
  assert.deepStrictEqual(g.won, {});
  assert.equal(g.rng, 12345);
  assert.equal(g.gold, 0);
  assert.equal(g.xp, 0);
  assert.equal(g.level, 1);
  for (const key of itemKeysOf(env)) {
    assert.equal(g.items[key], cat.startingItems[key] || 0, 'starting item ' + key);
  }
  assert.ok(Array.isArray(g.heroes), 'heroes array');
  assert.equal(g.heroes.length, cat.heroes.length, 'hero roster length matches catalog');
  g.heroes.forEach(function (hero, index) {
    const def = cat.heroes[index];
    assert.equal(hero.id, def.id);
    assert.equal(hero.name, def.name);
    assert.equal(hero.cls, def.cls);
    assert.equal(hero.maxHp, def.hp);
    assert.equal(hero.hp, def.hp);
    assert.equal(hero.maxMp, def.mp);
    assert.equal(hero.mp, def.mp);
    assert.equal(hero.str, def.str);
    assert.equal(hero.def, def.def);
    assert.equal(hero.mag, def.mag);
    assert.equal(hero.agi, def.agi);
    assert.equal(hero.level, 1);
    assert.ok(Array.isArray(hero.abilities) && hero.abilities.length >= 1, hero.id + ': abilities unlocked at level 1');
    assert.ok(hero.equip && typeof hero.equip === 'object', hero.id + ': equip slots present');
  });

  live.gold = 9;
  live.flags.sample = true;
  live.items.potion += 1;
  live.heroes[0].hp = 1;
  assert.equal(live.gold, 9);
  assert.equal(live.flags.sample, true);
  assert.equal(live.items.potion, 4);
  assert.equal(live.heroes[0].hp, 1);
});

test('RPG.random is a deterministic seeded generator returning floats in [0,1)', function () {
  const env = driftwoodEnv();
  const a = env.RPG.newGame();
  const b = env.RPG.newGame();
  const before = plain(a);
  delete before.rng;
  const seqA = [], seqB = [];
  for (let i = 0; i < 400; i++) {
    seqA.push(env.RPG.random(a));
    seqB.push(env.RPG.random(b));
  }
  assert.deepStrictEqual(seqA, seqB, 'same seed reproduces sequence');
  for (const value of seqA) {
    assert.equal(typeof value, 'number');
    assert.ok(Number.isFinite(value));
    assert.ok(value >= 0 && value < 1, 'RPG.random out of range: ' + value);
  }
  assert.ok(new Set(seqA).size > 100, 'RNG sequence not degenerate');
  assert.notEqual(a.rng, 12345, 'RPG.random advances g.rng');
  const after = plain(a);
  delete after.rng;
  assert.deepStrictEqual(after, before, 'RPG.random only mutates rng');

  const other = env.RPG.newGame();
  other.rng = 987654321;
  const seqOther = [];
  for (let i = 0; i < 80; i++) seqOther.push(env.RPG.random(other));
  assert.notDeepStrictEqual(seqOther, seqA.slice(0, 80), 'different seeds diverge');
});

test('RPG.gain follows catalog XP thresholds, grows stats monotonically, caps level and equips gear', function () {
  const env = driftwoodEnv();
  const cat = env.Book.catalog;
  const entry = env.Book.manifest.entry;
  const g = env.RPG.newGame();
  const rngBefore = g.rng;
  const itemsBefore = plain(g.items);
  const flagsBefore = plain(g.flags);
  const baseStats = plain(g.heroes);

  env.RPG.gain(g, 0, 25);
  assert.equal(g.xp, 0);
  assert.equal(g.gold, 25);
  assert.equal(g.level, 1);

  env.RPG.gain(g, cat.xpTable[1], 10);
  assert.equal(g.xp, cat.xpTable[1]);
  assert.equal(g.gold, 35);
  assert.equal(g.level, 2);
  let previous = plain(g.heroes);
  previous.forEach(function (hero, index) {
    const base = baseStats[index];
    assert.equal(hero.id, base.id);
    for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
      assert.ok(hero[stat] >= base[stat], 'level 2 ' + hero.id + '.' + stat + ' did not decrease');
    }
    assert.ok(hero.hp >= 0 && hero.hp <= hero.maxHp);
    assert.ok(hero.mp >= 0 && hero.mp <= hero.maxMp);
  });
  assert.ok(previous.some(function (hero, index) {
    return ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi'].some(function (stat) {
      return hero[stat] > baseStats[index][stat];
    });
  }), 'level 2 improves at least one stat');

  let expectedGold = 35;
  for (let level = 3; level <= cat.maxLevel; level++) {
    const target = cat.xpTable[level - 1];
    env.RPG.gain(g, target - g.xp, 1);
    expectedGold += 1;
    assert.equal(g.xp, target);
    assert.equal(g.gold, expectedGold);
    assert.equal(g.level, level, target + ' cumulative XP reaches level ' + level);
    const current = plain(g.heroes);
    current.forEach(function (hero, index) {
      assert.ok(hero.hp >= 0 && hero.hp <= hero.maxHp);
      assert.ok(hero.mp >= 0 && hero.mp <= hero.maxMp);
      for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
        assert.ok(hero[stat] >= previous[index][stat], 'level ' + level + ' ' + hero.id + '.' + stat + ' decreased');
      }
    });
    previous = current;
  }

  env.RPG.gain(g, 5000, 100);
  assert.equal(g.xp, cat.xpTable[cat.maxLevel - 1] + 5000);
  assert.equal(g.gold, expectedGold + 100);
  assert.equal(g.level, cat.maxLevel, 'level caps at catalog maxLevel');
  for (const hero of plain(g.heroes)) {
    for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
      assert.ok(Number.isFinite(hero[stat]) && Math.floor(hero[stat]) === hero[stat]);
    }
  }
  assert.equal(g.map, entry.map);
  assert.equal(g.stage, 'arrive');
  assert.equal(g.rng, rngBefore, 'RPG.gain does not consume RNG');
  assert.deepStrictEqual(plain(g.items), itemsBefore, 'RPG.gain does not change items');
  assert.deepStrictEqual(plain(g.flags), flagsBefore, 'RPG.gain does not change flags');

  const gearId = 'iron_sword';
  const gearDef = cat.gear[gearId];
  assert.ok(gearDef, 'catalog exposes iron_sword gear');
  const fighter = g.heroes.find(function (h) { return h.id === 'aldric'; });
  const beforeStr = fighter.str;
  g.gear[gearId] = 1;
  assert.equal(env.RPG.equip(g, 'aldric', gearId), true, 'equip iron_sword on aldric');
  assert.equal(fighter.str, beforeStr + gearDef.stats.str, 'gear str applies to stats');
  assert.equal(g.gear[gearId] || 0, 0, 'equipped gear leaves inventory');
  assert.equal(env.RPG.equip(g, 'mira', gearId), false, 'wrong hero cannot equip restricted gear');
  assert.equal(env.RPG.unequip(g, 'aldric', gearDef.slot), true, 'unequip returns gear');
  assert.equal(fighter.str, beforeStr, 'unequip restores str');
  assert.equal(g.gear[gearId], 1, 'unequipped gear returned to inventory');
});

test('RPG.useItem handles potions, ether, antidote, phoenix leaf and custom quest items', function () {
  const env = driftwoodEnv();
  const g = env.RPG.newGame();
  const rngBefore = g.rng;

  // Potion restores 30 HP and consumes one.
  const warrior = g.heroes[0];
  warrior.hp = Math.max(1, warrior.maxHp - 35);
  const potionsBefore = g.items.potion;
  const healed = env.RPG.useItem(g, 'potion', warrior.id);
  assert.equal(healed.ok, true);
  assert.equal(warrior.hp, warrior.maxHp - 5);
  assert.equal(g.items.potion, potionsBefore - 1);
  warrior.hp = warrior.maxHp;
  assert.equal(env.RPG.useItem(g, 'potion', warrior.id).ok, false, 'potion refused at full HP');

  // Greater potion restores 100 HP.
  const monk = g.heroes[1];
  monk.hp = 1;
  g.items.greater = 1;
  const greater = env.RPG.useItem(g, 'greater', monk.id);
  assert.equal(greater.ok, true);
  assert.equal(monk.hp, Math.min(monk.maxHp, 101));
  assert.equal(g.items.greater, 0);

  // Ether restores 15 MP.
  const mage = g.heroes[2];
  mage.mp = 5;
  g.items.ether = 1;
  const ether = env.RPG.useItem(g, 'ether', mage.id);
  assert.equal(ether.ok, true);
  assert.equal(mage.mp, 20);
  assert.equal(g.items.ether, 0);
  mage.mp = mage.maxMp;
  g.items.ether = 1;
  assert.equal(env.RPG.useItem(g, 'ether', mage.id).ok, false, 'ether refused at full MP');

  // Antidote clears poison.
  const archer = g.heroes[3];
  archer.poison = true;
  g.items.antidote = 1;
  const cured = env.RPG.useItem(g, 'antidote', archer.id);
  assert.equal(cured.ok, true);
  assert.equal(!!archer.poison, false);
  assert.equal(g.items.antidote, 0);
  g.items.antidote = 1;
  assert.equal(env.RPG.useItem(g, 'antidote', archer.id).ok, false, 'antidote refused when not poisoned');

  // Phoenix leaf revives a fallen ally.
  warrior.hp = 0;
  g.items.leaf = 1;
  const revived = env.RPG.useItem(g, 'leaf', warrior.id);
  assert.equal(revived.ok, true);
  assert.ok(warrior.hp > 0 && warrior.hp <= warrior.maxHp, 'leaf revives with positive HP');
  assert.equal(g.items.leaf, 0);
  g.items.leaf = 1;
  assert.equal(env.RPG.useItem(g, 'leaf', warrior.id).ok, false, 'leaf refused on living ally');

  // Custom quest items are content inventory, not consumables.
  const custom = questItemKeysOf(env)[0];
  if (custom) {
    g.items[custom] = 1;
    const customUse = env.RPG.useItem(g, custom, warrior.id);
    assert.equal(customUse.ok, false, 'custom quest item is not a usable consumable');
    assert.equal(g.items[custom], 1, 'custom quest item count unchanged');
  }
  assert.equal(g.rng, rngBefore, 'RPG.useItem leaves RNG untouched');
});

test('RPG.rest restores living and fallen heroes, clears ailments and preserves progress', function () {
  const env = driftwoodEnv();
  const g = env.RPG.newGame();
  env.RPG.gain(g, 120, 14);
  g.flags.marker = true;
  g.items.potion = 2;
  for (const hero of g.heroes) {
    hero.hp = Math.max(1, Math.floor(hero.maxHp / 3));
    if (hero.maxMp > 0) hero.mp = 0;
    hero.poison = true;
  }
  g.heroes[0].hp = 0;
  const keep = plain(g);
  env.RPG.rest(g);
  for (const hero of plain(g.heroes)) {
    assert.equal(hero.hp, hero.maxHp, hero.id + ' HP restored');
    assert.equal(hero.mp, hero.maxMp, hero.id + ' MP restored');
    assert.equal(!!hero.poison, false, hero.id + ' poison cleared');
  }
  assert.equal(g.gold, keep.gold);
  assert.equal(g.xp, keep.xp);
  assert.equal(g.level, keep.level);
  assert.deepStrictEqual(plain(g.items), keep.items);
  assert.deepStrictEqual(plain(g.flags), keep.flags);
  assert.equal(g.rng, keep.rng, 'RPG.rest does not consume RNG');
});

test('Town opens, draws and B-cancels every service without changing progress', function () {
  const env = driftwoodEnv();
  for (const kind of TOWN_KINDS) {
    const g = env.RPG.newGame();
    g.heroes[0].hp = 7;
    g.heroes[1].mp = 1;
    const before = plain(g);
    let closed = 0;
    env.Town.open(g, kind, function () { closed++; });
    const rec = recordingCanvas(256, 240);
    env.Town.draw(rec.ctx, 0.2);
    assertFiniteOps(rec.ctx.ops, 'Town.draw ' + kind);
    assert.ok(rec.ctx.ops.length > 0, 'Town.draw ' + kind + ' paints a panel');
    assert.equal(rec.canvas.width, 256);
    assert.equal(rec.canvas.height, 240);
    env.Town.input('up');
    env.Town.input('down');
    env.Town.input('left');
    env.Town.input('right');
    rec.ctx.ops.length = 0;
    env.Town.draw(rec.ctx, 0.7);
    assertFiniteOps(rec.ctx.ops, 'Town.draw ' + kind + ' after browsing');
    for (let i = 0; i < 12 && closed === 0; i++) env.Town.input('b');
    assert.equal(closed, 1, 'Town ' + kind + ' closes via B');
    assert.deepStrictEqual(plain(g), before, 'Town ' + kind + ' must not change progress');
  }
});

function closeTownUi(env) {
  for (let i = 0; i < 24; i++) {
    if (typeof env.Town.isOpen === 'function' && !env.Town.isOpen()) break;
    env.Town.input('b');
  }
}

function townDraw(env, rec, label, t) {
  rec.ctx.ops.length = 0;
  env.Town.draw(rec.ctx, t == null ? 0.35 : t);
  assertFiniteOps(rec.ctx.ops, label);
  assert.ok(rec.ctx.ops.length > 0, label + ' paints the service UI');
  return opsFingerprint(rec.ctx.ops);
}

function serviceDefaultCost(env, kind) {
  const cat = env.Book.catalog;
  const prices = cat.prices && typeof cat.prices === 'object' ? cat.prices : {};
  const services = cat.services && typeof cat.services === 'object' ? cat.services : {};
  if (Number.isFinite(Number(prices[kind]))) return Math.floor(Number(prices[kind]));
  if (services[kind] && Number.isFinite(Number(services[kind].cost))) {
    return Math.floor(Number(services[kind].cost));
  }
  return null;
}

function expectedSellPrice(basePrice, overridePrice) {
  const base = Math.max(0, Math.floor(Number(basePrice) || 0));
  if (overridePrice === undefined || overridePrice === null) return Math.floor(base / 2);
  const override = Math.max(0, Math.floor(Number(overridePrice) || 0));
  return Math.min(Math.floor(Math.min(base, override) / 2), Math.max(0, override - 1));
}

test('Town merchant stock overrides buy distinct items and gear at custom prices without leaking', function () {
  const env = driftwoodEnv();
  const Town = env.Town;
  const catalog = env.Book.catalog;
  const catalogBefore = plain(catalog);

  const business = {
    stock: [
      { id: 'antidote', price: 5 },
      { id: 'iron_sword', price: 9 },
      { id: 'ether', price: 13 }
    ]
  };
  const businessBefore = plain(business);
  const g = env.RPG.newGame();
  const rec = recordingCanvas(256, 240);
  let closed = 0;

  // Antidote costs 5 here instead of its catalog price; 4 gold must fail.
  g.gold = 4;
  const antidoteBefore = g.items.antidote || 0;
  const itemsBefore = plain(g.items);
  Town.open(g, 'shop', function () { closed++; }, business);
  townDraw(env, rec, 'shop stock override list');
  Town.input('a');
  townDraw(env, rec, 'shop stock override buy confirm');
  assert.deepStrictEqual(plain(g.items), itemsBefore, 'opening buy confirm does not grant items');
  Town.input('a');
  townDraw(env, rec, 'shop insufficient custom price');
  assert.equal(g.gold, 4, 'insufficient gold leaves gold unchanged');
  assert.equal(g.items.antidote || 0, antidoteBefore, 'insufficient gold does not grant item');
  assert.equal(closed, 0, 'insufficient purchase stays in the shop');
  Town.input('a');
  assert.equal(closed, 0, 'dismissing failure message keeps shop overlay open');
  closeTownUi(env);
  assert.equal(closed, 1, 'shop closes once after failed purchase');

  // Exactly 5 gold buys the antidote at the override price, not catalog price.
  g.gold = 5;
  closed = 0;
  Town.open(g, 'shop', function () { closed++; }, business);
  townDraw(env, rec, 'shop antidote stock list');
  Town.input('a');
  Town.input('a');
  townDraw(env, rec, 'shop antidote bought');
  assert.equal(g.gold, 0, 'buying antidote deducts override price 5');
  assert.equal(g.items.antidote, antidoteBefore + 1, 'buying antidote grants one antidote');
  assert.equal(g.items.potion, catalog.startingItems.potion, 'unrelated items remain unchanged');
  assert.deepStrictEqual(plain(g.gear || {}), {}, 'item purchase does not add gear');
  Town.input('a');
  townDraw(env, rec, 'shop after antidote purchase');
  assert.equal(closed, 0, 'shop remains open after purchase message');
  Town.input('b');
  assert.equal(closed, 1, 'shop closes once');
  assert.ok(!Town.isOpen || Town.isOpen() === false, 'shop UI closed');

  // Reopen with 9 gold; second stock entry is gear sold by the merchant.
  g.gold = 9;
  const equipBefore = plain(g.heroes.map(function (h) { return h.equip; }));
  closed = 0;
  Town.open(g, 'shop', function () { closed++; }, business);
  townDraw(env, rec, 'shop gear list');
  Town.input('down');
  townDraw(env, rec, 'shop gear selected');
  Town.input('a');
  townDraw(env, rec, 'shop gear buy confirm');
  Town.input('a');
  townDraw(env, rec, 'shop gear bought');
  assert.equal(g.gold, 0, 'iron_sword deducts override price 9');
  assert.equal(g.gear && g.gear.iron_sword, 1, 'merchant sells gear from stock override');
  assert.equal(g.items.antidote, antidoteBefore + 1, 'gear purchase leaves items unchanged');
  assert.deepStrictEqual(plain(g.heroes.map(function (h) { return h.equip; })), equipBefore,
    'buying gear does not auto-equip it');
  Town.input('a');
  Town.input('b');
  assert.equal(closed, 1);

  // Third stock entry costs 13; 12 gold is refused, 13 succeeds.
  g.gold = 12;
  const etherBefore = g.items.ether || 0;
  closed = 0;
  Town.open(g, 'shop', function () { closed++; }, business);
  Town.input('down');
  Town.input('down');
  Town.input('a');
  Town.input('a');
  townDraw(env, rec, 'shop ether insufficient custom price');
  assert.equal(g.gold, 12, 'ether override price 13 refuses 12 gold');
  assert.equal(g.items.ether || 0, etherBefore, 'failed ether purchase grants nothing');
  closeTownUi(env);
  assert.equal(closed, 1, 'ether refusal closes cleanly');
  g.gold = 13;
  closed = 0;
  Town.open(g, 'shop', function () { closed++; }, business);
  Town.input('down');
  Town.input('down');
  Town.input('a');
  Town.input('a');
  townDraw(env, rec, 'shop ether bought');
  assert.equal(g.gold, 0, 'ether override price 13 deducts exactly 13');
  assert.equal(g.items.ether, etherBefore + 1, 'ether purchased from override stock');
  Town.input('a');
  Town.input('b');
  assert.equal(closed, 1);

  // Default merchant inventory is not polluted by business stock or purchases.
  g.gold = 0;
  closed = 0;
  Town.open(g, 'shop', function () { closed++; });
  const defaultList = townDraw(env, rec, 'default shop after overrides');
  Town.input('a');
  const defaultBuy = townDraw(env, rec, 'default shop buy confirm');
  assert.notEqual(defaultList, defaultBuy, 'default shop still offers the full catalog');
  const defaultGold = g.gold;
  Town.input('a');
  assert.equal(g.gold, defaultGold, 'zero gold cannot buy from default shop');
  closeTownUi(env);
  assert.equal(closed, 1, 'default shop closes once after refusal');

  assert.deepStrictEqual(plain(business), businessBefore, 'business override object is not mutated');
  assert.deepStrictEqual(plain(catalog), catalogBefore, 'catalog is not mutated by stock overrides or purchases');
  closeTownUi(env);
});

test('Town merchant sell mode sells items and gear with scoped pricing and no leakage', function () {
  const env = driftwoodEnv();
  const Town = env.Town;
  const catalog = env.Book.catalog;
  const items = catalog.items;
  const gearCatalog = catalog.gear;
  const g = env.RPG.newGame();
  const rec = recordingCanvas(256, 240);
  const potionData = items.potion;
  const swordData = gearCatalog.iron_sword;
  assert.ok(potionData && swordData, 'catalog exposes potion and iron_sword for sell test');

  const business = { stock: [{ id: 'potion', price: 7 }, { id: 'iron_sword', price: 40 }] };
  g.gold = 0;
  for (const key of Object.keys(g.items)) g.items[key] = 0;
  g.items.potion = 2;
  g.gear = { iron_sword: 1 };
  let closed = 0;
  Town.open(g, 'shop', function () { closed++; }, business);
  townDraw(env, rec, 'shop buy list before selling');
  Town.input('right');
  townDraw(env, rec, 'shop sell list');
  const stateBeforeSell = plain({ gold: g.gold, items: g.items, gear: g.gear });
  Town.input('a');
  townDraw(env, rec, 'shop sell item confirm');
  assert.deepStrictEqual(plain({ gold: g.gold, items: g.items, gear: g.gear }), stateBeforeSell,
    'sell confirmation does not mutate inventory');
  Town.input('a');
  townDraw(env, rec, 'shop after item sale');
  const potionSell = expectedSellPrice(potionData.price, 7);
  assert.equal(g.gold, potionSell, 'selling potion uses scoped override sell price');
  assert.equal(g.items.potion, 1, 'selling potion consumes exactly one item');
  assert.equal(g.gear.iron_sword, 1, 'selling potion leaves gear unchanged');
  Town.input('a');

  Town.input('down');
  townDraw(env, rec, 'shop gear selected in sell list');
  Town.input('a');
  townDraw(env, rec, 'shop sell gear confirm');
  Town.input('a');
  townDraw(env, rec, 'shop after gear sale');
  const swordSell = expectedSellPrice(swordData.price, 40);
  assert.equal(g.gold, potionSell + swordSell, 'selling gear adds scoped gear sell price');
  assert.ok(!g.gear.iron_sword, 'selling gear removes it from inventory');
  assert.equal(g.items.potion, 1, 'selling gear leaves items unchanged');
  Town.input('a');
  Town.input('b');
  assert.equal(closed, 1, 'sell shop closes once');

  // Fresh default merchant sells remaining potion at the catalog-derived price.
  g.gold = 0;
  closed = 0;
  Town.open(g, 'shop', function () { closed++; });
  Town.input('right');
  townDraw(env, rec, 'default shop sell list');
  Town.input('a');
  Town.input('a');
  const defaultSell = expectedSellPrice(potionData.price);
  assert.equal(g.gold, defaultSell, 'default sell price is not affected by previous merchant override');
  assert.ok(defaultSell > potionSell, 'override sell price was genuinely lower than default');
  assert.equal(g.items.potion, 0, 'default sale consumes last potion');
  Town.input('a');
  Town.input('b');
  assert.equal(closed, 1);
  closeTownUi(env);
});

test('Town inn and temple business costs override service prices and do not leak', function () {
  const env = driftwoodEnv();
  const Town = env.Town;
  const rec = recordingCanvas(256, 240);
  const baseInn = serviceDefaultCost(env, 'inn');
  const baseTemple = serviceDefaultCost(env, 'temple');
  const customInn = 37;
  const customTemple = 43;

  // Inn: insufficient gold at custom cost, then exact custom cost restores party.
  const g = env.RPG.newGame();
  g.heroes[0].hp = 1;
  g.heroes[1].mp = 0;
  g.gold = customInn - 1;
  let closed = 0;
  Town.open(g, 'inn', function () { closed++; }, { cost: customInn });
  townDraw(env, rec, 'inn custom cost prompt');
  Town.input('a');
  townDraw(env, rec, 'inn insufficient custom cost');
  assert.equal(g.gold, customInn - 1, 'inn refusal leaves gold unchanged');
  assert.equal(g.heroes[0].hp, 1, 'inn refusal does not heal');
  assert.equal(g.heroes[1].mp, 0, 'inn refusal does not restore MP');
  Town.input('a');
  assert.equal(closed, 0, 'dismissing inn refusal keeps confirmation open');
  Town.input('b');
  assert.equal(closed, 1, 'cancelling inn confirmation closes service');

  closed = 0;
  g.gold = customInn;
  Town.open(g, 'inn', function () { closed++; }, { cost: customInn });
  townDraw(env, rec, 'inn enough custom cost');
  Town.input('a');
  townDraw(env, rec, 'inn rest applied');
  assert.equal(g.gold, 0, 'inn deducts custom cost exactly');
  assert.equal(g.heroes[0].hp, g.heroes[0].maxHp, 'inn rest heals party');
  assert.equal(g.heroes[1].mp, g.heroes[1].maxMp, 'inn rest restores MP');
  assert.equal(closed, 0, 'inn stays open on rest message');
  Town.input('a');
  assert.equal(closed, 1);

  // Temple: fallen hero revive uses custom cost, refuses short gold, then revives.
  const t = env.RPG.newGame();
  t.heroes[0].hp = 0;
  t.gold = customTemple - 1;
  closed = 0;
  Town.open(t, 'temple', function () { closed++; }, { cost: customTemple });
  townDraw(env, rec, 'temple custom cost list');
  Town.input('a');
  townDraw(env, rec, 'temple custom revive confirm');
  Town.input('a');
  townDraw(env, rec, 'temple insufficient custom cost');
  assert.equal(t.gold, customTemple - 1, 'temple refusal leaves gold unchanged');
  assert.equal(t.heroes[0].hp, 0, 'temple refusal does not revive');
  assert.equal(closed, 0, 'temple stays open after refusal');
  Town.input('a');
  assert.equal(closed, 0, 'dismissing temple refusal keeps confirmation open');
  Town.input('b');
  assert.equal(closed, 0, 'cancelling temple confirmation returns to temple list');
  Town.input('b');
  assert.equal(closed, 1, 'temple closes from list after refusal');

  closed = 0;
  t.gold = customTemple;
  Town.open(t, 'temple', function () { closed++; }, { cost: customTemple });
  Town.input('a');
  Town.input('a');
  townDraw(env, rec, 'temple revived with custom cost');
  assert.equal(t.gold, 0, 'temple deducts custom cost exactly');
  assert.ok(t.heroes[0].hp > 0, 'temple revives fallen hero');
  Town.input('a');
  Town.input('b');
  assert.equal(closed, 1);

  // Default service costs are unaffected by prior custom cost overrides.
  if (baseInn !== null) {
    const g2 = env.RPG.newGame();
    g2.heroes[0].hp = 1;
    g2.gold = baseInn;
    Town.open(g2, 'inn', function () {});
    Town.input('a');
    assert.equal(g2.gold, 0, 'default inn cost is used after custom cost closes');
    assert.equal(g2.heroes[0].hp, g2.heroes[0].maxHp, 'default inn rest heals');
    Town.input('a');
  }
  if (baseTemple !== null) {
    const t2 = env.RPG.newGame();
    t2.heroes[0].hp = 0;
    t2.gold = baseTemple;
    Town.open(t2, 'temple', function () {});
    Town.input('a');
    Town.input('a');
    assert.equal(t2.gold, 0, 'default temple cost is used after custom cost closes');
    assert.ok(t2.heroes[0].hp > 0, 'default temple revives');
    Town.input('a');
    Town.input('b');
  }
  closeTownUi(env);
});

test('Town tavern business rumors are scoped, browsable and render without leaking', function () {
  const env = driftwoodEnv();
  const Town = env.Town;
  const rec = recordingCanvas(256, 240);
  const g = env.RPG.newGame();
  const stateBefore = plain(g);
  const catalogRumorsBefore = plain(env.Book.catalog.rumors);
  const rumorsA = {
    rumors: [
      ['HARBOR LIGHT', 'A CUSTOM RUMOR ABOUT THE LAMP BY THE PIER.'],
      ['SMITH STORY', 'A CUSTOM RUMOR ABOUT THE FORGE AND STORM IRON.']
    ]
  };
  const rumorsB = {
    rumors: [['GUARD TIP', 'ANOTHER NPC KEEPS DIFFERENT WATCH NOTES.']]
  };
  const aBefore = plain(rumorsA);
  const bBefore = plain(rumorsB);
  let closedA = 0, closedB = 0;

  Town.open(g, 'tavern', function () { closedA++; }, rumorsA);
  const listA = townDraw(env, rec, 'tavern custom rumors A');
  Town.input('a');
  const rumorA1 = townDraw(env, rec, 'tavern custom rumor A first');
  assert.notEqual(rumorA1, listA, 'opening a rumor changes tavern screen');
  Town.input('right');
  const rumorA2 = townDraw(env, rec, 'tavern custom rumor A second');
  assert.notEqual(rumorA2, rumorA1, 'browsing next rumor changes tavern screen');
  Town.input('b');
  Town.input('b');
  assert.equal(closedA, 1, 'custom tavern closes once');
  assert.equal(closedB, 0);

  // Opening another tavern replaces first UI, closes it once, and shows its own rumors.
  closedA = 0;
  Town.open(g, 'tavern', function () { closedA++; }, rumorsA);
  const listA2 = townDraw(env, rec, 'tavern custom rumors A reopened');
  Town.open(g, 'tavern', function () { closedB++; }, rumorsB);
  assert.equal(closedA, 1, 'reopening tavern closes previous overlay once');
  assert.equal(closedB, 0, 'replacement tavern remains open');
  const listB = townDraw(env, rec, 'tavern custom rumors B');
  assert.notEqual(listB, listA2, 'different NPC business rumors do not leak into each other');
  Town.input('b');
  assert.equal(closedB, 1, 'replacement tavern closes once');

  // Default tavern returns to catalog rumors rather than the prior custom NPC.
  Town.open(g, 'tavern', function () {});
  const defaultList = townDraw(env, rec, 'tavern default catalog rumors');
  assert.notEqual(defaultList, listA2, 'custom rumors do not replace default tavern rumors');
  assert.notEqual(defaultList, listB, 'second custom rumors do not replace default tavern rumors');
  Town.input('a');
  const defaultRumor = townDraw(env, rec, 'tavern default rumor view');
  assert.notEqual(defaultRumor, defaultList, 'default tavern rumor view paints');
  Town.input('b');
  Town.input('b');

  assert.deepStrictEqual(plain(g), stateBefore, 'browsing tavern business does not mutate game state');
  assert.deepStrictEqual(plain(rumorsA), aBefore, 'tavern business rumors object not mutated');
  assert.deepStrictEqual(plain(rumorsB), bBefore, 'second tavern business rumors object not mutated');
  assert.deepStrictEqual(plain(env.Book.catalog.rumors), catalogRumorsBefore, 'catalog rumors not mutated');
  closeTownUi(env);
});

test('Pixel.box/text and FoeArt draw every catalog enemy pose feet-centered with distinct art', function () {
  const env = driftwoodEnv();
  const rec = recordingCanvas(256, 240);
  env.Pixel.box(rec.ctx, 10, 20, 64, 32);
  let bounds = opsBounds(rec.ctx.ops);
  assert.ok(bounds.count > 0, 'Pixel.box draws pixels');
  assertFiniteOps(rec.ctx.ops, 'Pixel.box');
  assert.ok(bounds.minX >= 10 && bounds.minY >= 20 && bounds.maxX <= 74 && bounds.maxY <= 52,
    'Pixel.box stays within requested rect');

  rec.ctx.ops.length = 0;
  env.Pixel.text(rec.ctx, 'AB', 8, 16, '#ffffff');
  assertFiniteOps(rec.ctx.ops, 'Pixel.text');
  bounds = opsBounds(rec.ctx.ops);
  assert.ok(bounds.minX >= 8 && bounds.minY >= 16);
  assert.ok(bounds.maxX <= 24 && bounds.maxY <= 24);
  assert.ok(rec.ctx.ops.some(function (op) { return op.fillStyle === '#ffffff' && op.op === 'fillRect'; }));
  assert.ok(rec.ctx.ops.some(function (op) { return op.bbox.minX >= 16 && op.bbox.minX < 24; }),
    'second glyph advances by 8px');

  const enemyIds = Object.keys(env.Book.catalog.enemies);
  const x = 128, y = 200;
  const signatures = new Set();
  for (const id of enemyIds) {
    for (const pose of POSES) {
      const r = recordingCanvas(256, 240);
      env.FoeArt.draw(r.ctx, id, x, y, pose, pose === 'idle' ? 0.25 : 0.4);
      assertFiniteOps(r.ctx.ops, 'FoeArt ' + id + ' ' + pose);
      const b = opsBounds(r.ctx.ops);
      const label = 'FoeArt ' + id + '/' + pose;
      assert.ok(b.count > 0, label + ' draws artwork');
      assert.ok(b.width <= 44.01, label + ' width ' + b.width + ' exceeds 44px');
      assert.ok(b.height <= 40.01, label + ' height ' + b.height + ' exceeds 40px');
      assert.ok(b.minY >= y - 40.01, label + ' rises above 40px footprint');
      assert.ok(b.maxY <= y + 1.01, label + ' extends below feet anchor');
      const feetSlack = FLOATING_FOE_IDS.has(id) ? 8.01 : 4.01;
      assert.ok(b.maxY >= y - feetSlack, label + ' does not reach feet anchor');
      const centerX = (b.minX + b.maxX) / 2;
      assert.ok(Math.abs(centerX - x) <= 8.01, label + ' is not horizontally feet-centered');
      if (pose === 'idle') signatures.add(opsFingerprint(r.ctx.ops));
    }
  }
  assert.equal(signatures.size, enemyIds.length,
    'expected distinct idle artwork for every catalog enemy id, got ' + signatures.size + ' of ' + enemyIds.length);
});

/* ------------------------------------------------------------------ *
 *  Tests: renderer registries, art rendering and data-only edits
 * ------------------------------------------------------------------ */

test('renderer registries cover every terrain, event and building art used by both campaigns', function () {
  for (const name of ['driftwood', 'pass']) {
    const env = campaignEnv(name);
    for (const renderer of [env.VillageArt, env.IslandArt, env.TowerArt]) {
      assert.ok(Array.isArray(renderer.terrain) && renderer.terrain.length > 0, name + ': renderer terrain array');
      assert.ok(Array.isArray(renderer.arts) && renderer.arts.length > 0, name + ': renderer arts array');
      assert.equal(new Set(renderer.terrain).size, renderer.terrain.length, name + ': terrain names unique');
      assert.equal(new Set(renderer.arts).size, renderer.arts.length, name + ': event art names unique');
    }
    for (const id of env.Book.manifest.maps) {
      const map = env.Book.maps[id];
      let renderer = env.IslandArt;
      if (map.profile === 'village') renderer = env.VillageArt;
      else if (map.profile === 'tower') renderer = env.TowerArt;
      const terrain = new Set(renderer.terrain);
      const arts = new Set(renderer.arts);
      for (const sym of Object.keys(map.tiles)) {
        assert.ok(terrain.has(map.tiles[sym].art),
          name + '/' + id + ': terrain art "' + map.tiles[sym].art + '" is supported by ' + map.profile + ' renderer');
      }
      for (const ev of map.events) {
        if (map.profile === 'tower' && !arts.has(ev.art)) {
          /* TowerArt draws generic fallback for reused room art such as sign/stairs on the pass vault; its own maps still require listed tower art. */
          if (name === 'driftwood') {
            assert.ok(arts.has(ev.art),
              name + '/' + id + '/event ' + ev.id + ': tower art "' + ev.art + '" is supported');
          }
          continue;
        }
        assert.ok(arts.has(ev.art),
          name + '/' + id + '/event ' + ev.id + ': art "' + ev.art + '" is supported by ' + map.profile + ' renderer');
      }
      for (const tplName of Object.keys(map.templates || {})) {
        const tpl = map.templates[tplName];
        assert.ok(terrain.has(tpl.art) || arts.has(tpl.art),
          name + '/' + id + '/template ' + tplName + ': art "' + tpl.art + '" is supported');
        if (tpl.door && tpl.door.art) {
          assert.ok(arts.has(tpl.door.art), name + '/' + id + '/template ' + tplName + ': door art supported');
        }
      }
      for (const b of (map.buildings || [])) {
        if (b.doorArt) assert.ok(arts.has(b.doorArt), name + '/' + id + '/building ' + b.id + ': doorArt supported');
      }
    }
  }
});

test('all renderers paint every map at fractional positions without mutating state', function () {
  for (const name of ['driftwood', 'pass']) {
    const env = campaignEnv(name);
    for (const id of env.Book.manifest.maps) {
      const map = env.Book.maps[id];
      const spawnName = Object.keys(map.spawns || {})[0];
      assert.ok(spawnName, name + '/' + id + ': has a spawn for render test');
      let renderer = env.IslandArt;
      if (map.profile === 'village') renderer = env.VillageArt;
      else if (map.profile === 'tower') renderer = env.TowerArt;
      const g = spawnState(env, id, spawnName, { stage: 'accepted' });
      const before = plain(g);
      const rec = recordingCanvas(256, 240);
      let t = 0;
      for (const facing of FACINGS) {
        for (const step of [0, 1, 2]) {
          rec.ctx.ops.length = 0;
          renderer.draw(rec.ctx, g, g.x + 0.35, g.y + 0.4, facing, step, t);
          t += 0.23;
          assertFiniteOps(rec.ctx.ops, name + '/' + id + ' ' + facing + ' step ' + step);
          assert.ok(rec.ctx.ops.length > 0, name + '/' + id + ' should paint a scene');
          assert.equal(rec.canvas.width, 256, 'viewport width');
          assert.equal(rec.canvas.height, 240, 'viewport height');
        }
      }
      assert.deepStrictEqual(plain(g), before, name + '/' + id + ': draw must not mutate game state');
    }
  }
});

test('village, island overworld, local and tower pictures are distinct; lightFlag changes village art', function () {
  const env = driftwoodEnv();
  function drawFingerprint(renderer, mapId, spawnName, flags, t) {
    const g = spawnState(env, mapId, spawnName, { flags: flags || {} });
    const rec = recordingCanvas(256, 240);
    renderer.draw(rec.ctx, g, g.x + 0.4, g.y + 0.4, 'down', 1, t == null ? 0.5 : t);
    assertFiniteOps(rec.ctx.ops, mapId + ' fingerprint draw');
    assert.ok(rec.ctx.ops.length > 0, mapId + ' fingerprint draw paints');
    return opsFingerprint(rec.ctx.ops);
  }
  const village = drawFingerprint(env.VillageArt, 'village', 'pier', {}, 0.5);
  const overworld = drawFingerprint(env.IslandArt, 'island', 'town', {}, 0.5);
  const local = drawFingerprint(env.IslandArt, 'woods', 'south', {}, 0.5);
  const tower = drawFingerprint(env.TowerArt, 'f1', 'south', {}, 0.5);
  assert.notEqual(village, overworld, 'village and island overworld pictures differ');
  assert.notEqual(overworld, local, 'overworld miniature and local full-tile scale differ');
  assert.notEqual(local, tower, 'local island and tower pictures differ');
  assert.notEqual(village, tower, 'village and tower pictures differ');

  const flagsLit = {};
  flagsLit[env.Book.manifest.lightFlag] = true;
  const villageLit = drawFingerprint(env.VillageArt, 'village', 'pier', flagsLit, 0.5);
  assert.notEqual(villageLit, village, 'village lightFlag visibly changes the painted village');
});

test('inn relocation moves footprint, door, art and auto return spawn together via data alone', function () {
  const baseEnv = driftwoodEnv();
  const beforeBook = plain(baseEnv.Book);
  const afterBook = plain(baseEnv.Book);
  const beforeEnv = createEnv(beforeBook);
  const inn = afterBook.maps.village.buildings.find(function (b) { return b.id === 'inn'; });
  assert.ok(inn, 'village has inn building instance');
  const original = plain(inn);
  const tplBefore = plain(afterBook.maps.village.templates[inn.template]);
  inn.x = 10;
  inn.y = 7;
  assert.deepStrictEqual(plain(afterBook.maps.village.templates[inn.template]), tplBefore,
    'relocation changes only the placement record, not its template');
  const afterEnv = createEnv(afterBook);
  assert.doesNotThrow(function () { afterEnv.IslandValidation.validate(afterBook); },
    'moved inn campaign still validates');

  const vBefore = spawnState(beforeEnv, 'village', 'pier');
  const vAfter = spawnState(afterEnv, 'village', 'pier');
  const oldDoor = beforeEnv.Atlas.events(vBefore).find(function (e) { return e.id === 'inn'; });
  const newDoor = afterEnv.Atlas.events(vAfter).find(function (e) { return e.id === 'inn'; });
  assert.equal(oldDoor.x, original.x + tplBefore.door.x, 'original door derives from original placement');
  assert.equal(oldDoor.y, original.y + tplBefore.door.y, 'original door derives from original placement');
  assert.equal(newDoor.x, inn.x + tplBefore.door.x, 'moved door derives from new placement');
  assert.equal(newDoor.y, inn.y + tplBefore.door.y, 'moved door derives from new placement');
  assert.notEqual(newDoor.x + ',' + newDoor.y, oldDoor.x + ',' + oldDoor.y, 'door coordinates moved');
  assert.ok(!afterEnv.Atlas.events(vAfter).some(function (e) {
    return e.id === 'inn' && e.x === oldDoor.x && e.y === oldDoor.y;
  }), 'old door coordinate no longer hosts inn interaction');
  assert.deepStrictEqual(plain(newDoor.cases), plain(oldDoor.cases), 'door behavior cases unchanged by move');

  const oldReturn = plain(beforeEnv.Atlas.spawn('village', 'return-inn'));
  const newReturn = plain(afterEnv.Atlas.spawn('village', 'return-inn'));
  assert.deepStrictEqual(oldReturn, { x: oldDoor.x, y: oldDoor.y + 1, facing: 'down' });
  assert.deepStrictEqual(newReturn, { x: newDoor.x, y: newDoor.y + 1, facing: 'down' });
  assert.notDeepStrictEqual(newReturn, oldReturn, 'auto return spawn moved with the door');
  assert.equal(afterEnv.Atlas.tile(vAfter, newReturn.x, newReturn.y).walk, true, 'new auto return spawn tile walkable');
  assert.equal(beforeEnv.Atlas.tile(vBefore, 11, 7).walk, true, 'new footprint cell was walkable before move');
  assert.equal(afterEnv.Atlas.tile(vAfter, 11, 7).walk, false, 'new footprint blocks tile after move');
  assert.equal(afterEnv.Atlas.tile(vAfter, newDoor.x, newDoor.y).walk, false, 'new door tile blocked');

  const innMapBefore = spawnState(beforeEnv, 'inn', 'south');
  const innExit = beforeEnv.Atlas.events(innMapBefore).find(function (e) { return e.id === 'inn-exit'; });
  const go = plain(eventEffects(innExit).find(function (ef) { return ef.go; }).go);
  assert.deepStrictEqual(go, { map: 'village', spawn: 'return-inn' }, 'inn exit still targets auto return by building id');
  assert.deepStrictEqual(plain(afterEnv.Atlas.spawn(go.map, go.spawn)), newReturn,
    'unchanged inn exit link resolves to relocated auto return spawn');

  const recBefore = recordingCanvas(256, 240);
  const recAfter = recordingCanvas(256, 240);
  beforeEnv.VillageArt.draw(recBefore.ctx, vBefore, newReturn.x, newReturn.y, 'down', 0, 0.5);
  afterEnv.VillageArt.draw(recAfter.ctx, vAfter, newReturn.x, newReturn.y, 'down', 0, 0.5);
  assertFiniteOps(recBefore.ctx.ops, 'village before inn move');
  assertFiniteOps(recAfter.ctx.ops, 'village after inn move');
  assert.notEqual(opsFingerprint(recAfter.ctx.ops), opsFingerprint(recBefore.ctx.ops),
    'village artwork changes with the moved inn placement');
});

test('a new tower floor can be inserted between f2 and f3 using map data alone', function () {
  const baseEnv = driftwoodEnv();
  const book = plain(baseEnv.Book);
  const originalMaps = book.manifest.maps.slice();
  const f4 = book.maps.f4;
  const inserted = {
    id: 'f2_mid',
    profile: 'tower',
    theme: 'f2',
    rows: f4.rows.slice(),
    tiles: plain(f4.tiles),
    spawns: {
      south: { x: 9, y: 18, facing: 'up' },
      north: { x: 9, y: 1, facing: 'down' }
    },
    events: [
      {
        id: 'f2_mid_south', x: 9, y: 19, art: 'stairsDown',
        cases: [{ effects: [{ go: { map: 'f2', spawn: 'north' } }] }]
      },
      {
        id: 'f2_mid_north', x: 9, y: 0, art: 'stairsUp', when: { flag: 'drain' },
        cases: [{ effects: [{ go: { map: 'f3', spawn: 'south' } }] }]
      }
    ],
    buildings: [],
    templates: {},
    overlays: [],
    encounters: { chance: 0, groups: [] }
  };
  book.maps.f2_mid = inserted;
  const f2Index = book.manifest.maps.indexOf('f2');
  book.manifest.maps.splice(f2Index + 1, 0, 'f2_mid');
  const f2North = book.maps.f2.events.find(function (e) { return e.id === 'f2_north'; });
  f2North.cases[0].effects[0].go = { map: 'f2_mid', spawn: 'south' };

  assert.deepStrictEqual(baseEnv.Book.manifest.maps, originalMaps,
    'insertion mutates only the in-memory Book, not the loaded source campaign');
  assert.ok(!fs.existsSync(path.join(ROOT, 'content/driftwood/f2_mid.json')),
    'insertion requires no new JSON file on disk or engine edit');

  const env = createEnv(book);
  assert.doesNotThrow(function () { env.IslandValidation.validate(book); },
    'data-only inserted floor passes validation with unique IDs and valid links');
  assert.equal(book.manifest.maps.indexOf('f2_mid'), f2Index + 1, 'new floor appears between f2 and f3');
  for (const side of ['south', 'north']) {
    const sp = env.Atlas.spawn('f2_mid', side);
    assert.ok(sp, 'f2_mid ' + side + ' spawn resolves');
    assert.equal(env.Atlas.tile({ map: 'f2_mid', flags: { drain: true }, items: {}, won: {}, level: 1 }, sp.x, sp.y).walk,
      true, 'f2_mid ' + side + ' spawn walkable');
  }
  const gMid = { map: 'f2_mid', flags: { drain: true }, items: {}, won: {}, level: 1, stage: 'accepted' };
  const seen = floodTiles(env, gMid, env.Atlas.spawn('f2_mid', 'south'));
  assert.ok(canTouch(seen, 9, 0), 'inserted floor is traversable south to north exit');
  const rec = recordingCanvas(256, 240);
  env.TowerArt.draw(rec.ctx, gMid, 9, 18, 'up', 1, 0.4);
  assertFiniteOps(rec.ctx.ops, 'inserted tower floor render');
  assert.ok(rec.ctx.ops.length > 0, 'TowerArt renders inserted floor from data');

  const g = spawnState(env, 'f2', 'south', { stage: 'accepted' });
  assert.equal(activeEventOn(env, g, 'f2', 'f2_north'), null, 'f2 north still gated by drain');
  const closedSeen = floodTiles(env, g, env.Atlas.spawn('f2', 'south'));
  assert.ok(!canTouch(closedSeen, 9, 0), 'f2 north exit not reachable before drain');
  const drainResult = runEventById(env, g, 'f2', 'drain');
  assert.equal(drainResult.status, 'ok');
  assert.equal(g.flags.drain, true);
  runEventById(env, g, 'f2', 'f2_north');
  assert.equal(g.map, 'f2_mid', 'f2 north now leads to inserted floor');
  assert.deepStrictEqual([g.x, g.y], [9, 18], 'arrives at inserted south spawn');
  runEventById(env, g, 'f2_mid', 'f2_mid_north');
  assert.equal(g.map, 'f3', 'inserted floor north leads on to f3');
  const f3South = env.Atlas.spawn('f3', 'south');
  assert.deepStrictEqual([g.x, g.y], [f3South.x, f3South.y], 'arrives at f3 south spawn');
});

/* ------------------------------------------------------------------ *
 *  Tests: Driftwood progression and geography
 * ------------------------------------------------------------------ */

test('Driftwood map links connect village, island, locals, tower floors and auto returns', function () {
  const env = driftwoodEnv();
  const manifest = env.Book.manifest;
  assert.deepStrictEqual(manifest.entry, { map: 'village', spawn: 'pier' });
  assert.deepStrictEqual(manifest.recovery, { map: 'village', spawn: 'gate' });
  assert.deepStrictEqual(manifest.legacy.wild, { map: 'island', spawn: 'town' });
  for (const id of ['village', 'island', 'woods', 'beach', 'shrine', 'f1', 'f2', 'f3', 'f4', 'f5'].concat(DRIFTWOOD_SERVICE_ROOMS)) {
    assert.ok(env.Book.maps[id], 'Driftwood map "' + id + '" present');
  }
  for (const roomId of DRIFTWOOD_SERVICE_ROOMS) {
    assert.equal(env.Book.maps[roomId].profile, 'local', roomId + ' is a local interior room');
  }
  assert.equal(env.Book.maps.island.profile, 'overworld');

  function runGo(env, g, mapId, eventId, expected, opts) {
    if (opts && opts.flags) Object.assign(g.flags, opts.flags);
    g.map = mapId;
    const res = runEventById(env, g, mapId, eventId);
    assert.equal(res.status, 'ok', mapId + '/' + eventId + ' runs');
    assert.ok(res.effects.some(function (ef) { return ef.go; }), mapId + '/' + eventId + ' has go effect');
    const sp = env.Atlas.spawn(expected.map, expected.spawn);
    assert.ok(sp, 'expected destination ' + expected.map + '/' + expected.spawn + ' resolves');
    assert.equal(g.map, expected.map, mapId + '/' + eventId + ' map destination');
    assert.deepStrictEqual([g.x, g.y, g.facing], [sp.x, sp.y, sp.facing],
      mapId + '/' + eventId + ' destination spawn');
  }

  const g = entryState(env);
  const entrySpawn = env.Atlas.spawn(manifest.entry.map, manifest.entry.spawn);
  assert.deepStrictEqual([g.map, g.x, g.y, g.facing],
    [manifest.entry.map, entrySpawn.x, entrySpawn.y, entrySpawn.facing]);
  runGo(env, g, 'village', 'gate', { map: 'island', spawn: 'town' });
  runGo(env, g, 'island', 'isl_to_woods', { map: 'woods', spawn: 'south' });
  runGo(env, g, 'woods', 'woods_exit', { map: 'island', spawn: 'woods' });
  runGo(env, g, 'island', 'isl_to_beach', { map: 'beach', spawn: 'south' });
  runGo(env, g, 'beach', 'beach_exit', { map: 'island', spawn: 'beach' });
  runGo(env, g, 'island', 'isl_to_shrine', { map: 'shrine', spawn: 'south' });
  runGo(env, g, 'shrine', 'shrine_exit', { map: 'island', spawn: 'shrine' });
  runGo(env, g, 'island', 'isl_to_village', { map: 'village', spawn: 'gate' });

  const village = env.Book.maps.village;
  const villageState = spawnState(env, 'village', manifest.entry.spawn, { stage: 'accepted' });
  const roomEntrances = {};
  for (const roomId of DRIFTWOOD_SERVICE_ROOMS) {
    const building = village.buildings.find(function (b) { return b.id === roomId; });
    assert.ok(building, 'village has building instance "' + roomId + '"');
    assert.equal(building.id, roomId, 'building id matches interior map id ' + roomId);
    const door = env.Atlas.events(villageState).find(function (ev) { return ev.id === roomId; });
    assert.ok(door, 'village building door event "' + roomId + '" is active');
    const doorGoEffect = eventEffects(door).find(function (ef) { return ef.go && ef.go.map === roomId; });
    assert.ok(doorGoEffect, roomId + ' building leads into its same-id interior map');
    const dest = env.Atlas.spawn(roomId, doorGoEffect.go.spawn);
    assert.ok(dest, roomId + ' entrance spawn resolves');
    roomEntrances[roomId] = doorGoEffect.go.spawn;
    runGo(env, g, 'village', roomId, { map: roomId, spawn: doorGoEffect.go.spawn });

    const inside = spawnState(env, roomId, doorGoEffect.go.spawn, { stage: 'accepted' });
    const exit = env.Atlas.events(inside).find(function (ev) {
      return eventEffects(ev).some(function (ef) {
        return ef.go && ef.go.map === 'village' && ef.go.spawn === 'return-' + roomId;
      });
    });
    assert.ok(exit, roomId + ' has an exit back to village return-' + roomId);
    runGo(env, g, roomId, exit.id, { map: 'village', spawn: 'return-' + roomId });

    const services = new Set();
    for (const ev of env.Atlas.events(inside)) {
      for (const ef of eventEffects(ev)) if (ef.service) services.add(ef.service);
    }
    const expectedService = ROOM_SERVICES[roomId];
    if (expectedService) {
      assert.deepStrictEqual(Array.from(services).sort(), [expectedService],
        roomId + ' is the dedicated interior for service "' + expectedService + '"');
    } else {
      assert.equal(services.size, 0, roomId + ' has no town service NPC');
    }
  }
  assert.ok(env.Book.maps.smith.events.some(function (ev) { return ev.id === 'store-smith'; }),
    'former store-smith event is in smith');
  assert.ok(!env.Book.maps.store.events.some(function (ev) { return ev.id === 'store-smith'; }),
    'store no longer hosts the smith');
  assert.ok(env.Book.maps.temple.events.some(function (ev) { return ev.id === 'inn-priest'; }),
    'former inn-priest event is in temple');
  assert.ok(!env.Book.maps.inn.events.some(function (ev) { return ev.id === 'inn-priest'; }),
    'inn no longer hosts the temple priest');
  assert.ok(env.Book.maps.tavern.events.some(function (ev) { return ev.id === 'inn-tavernkeeper'; }),
    'former inn-tavernkeeper event is in tavern');
  assert.ok(!env.Book.maps.inn.events.some(function (ev) { return ev.id === 'inn-tavernkeeper'; }),
    'inn no longer hosts the tavern keeper');

  runGo(env, g, 'island', 'isl_to_tower', { map: 'f1', spawn: 'south' });
  runGo(env, g, 'f1', 'f1_south', { map: 'island', spawn: 'tower' });
  runGo(env, g, 'f1', 'f1_north', { map: 'f2', spawn: 'south' });
  runGo(env, g, 'f2', 'f2_north', { map: 'f3', spawn: 'south' }, { flags: { drain: true } });
  runGo(env, g, 'f3', 'f3_north', { map: 'f4', spawn: 'south' }, { flags: { warden: true } });
  runGo(env, g, 'f4', 'f4_north', { map: 'f5', spawn: 'south' });
  runGo(env, g, 'f5', 'f5_south', { map: 'f4', spawn: 'north' });
  runGo(env, g, 'f4', 'f4_south', { map: 'f3', spawn: 'north' });
  runGo(env, g, 'f3', 'f3_south', { map: 'f2', spawn: 'north' });
  runGo(env, g, 'f2', 'f2_south', { map: 'f1', spawn: 'north' });

  const innHeal = spawnState(env, 'inn', roomEntrances.inn, { stage: 'accepted' });
  innHeal.heroes[0].hp = 1;
  innHeal.heroes[1].mp = 0;
  const bed = env.Atlas.events(innHeal).find(function (ev) {
    return eventEffects(ev).some(function (ef) { return ef.rest === true; });
  });
  assert.ok(bed, 'inn has a rest event');
  const rested = runEvent(env, innHeal, bed);
  assert.equal(rested.status, 'ok');
  assert.equal(innHeal.heroes[0].hp, innHeal.heroes[0].maxHp, 'inn bed restores HP');
  assert.equal(innHeal.heroes[1].mp, innHeal.heroes[1].maxMp, 'inn bed restores MP');
});

test('Old Stone Bridge crossing reachability before and after repair works from both banks', function () {
  const env = driftwoodEnv();
  const island = env.Book.maps.island;
  const evById = {};
  for (const ev of island.events) evById[ev.id] = ev;
  const southBridge = evById.isl_bridge_south;
  const northBridge = evById.isl_bridge_north;
  const towerExit = evById.isl_to_tower;
  const exits = ['isl_to_woods', 'isl_to_beach', 'isl_to_shrine'].map(function (id) { return evById[id]; });
  const bridgeOverlays = island.overlays.filter(function (o) { return o.tile === '='; });
  const brokenCells = [];
  for (let y = 0; y < island.rows.length; y++) {
    const row = island.rows[y];
    for (let x = 0; x < row.length; x++) {
      const def = island.tiles[row.charAt(x)];
      if (def && def.art === 'broken') brokenCells.push({ x, y });
    }
  }
  assert.ok(brokenCells.length > 0, 'island has broken bridge cells to repair');
  assert.equal(bridgeOverlays.length, brokenCells.length,
    'every broken bridge cell has one crossing overlay');
  for (const cell of brokenCells) {
    assert.ok(bridgeOverlays.some(function (o) { return o.x === cell.x && o.y === cell.y; }),
      'broken bridge cell ' + cell.x + ',' + cell.y + ' has crossing overlay');
  }
  assert.ok(southBridge && northBridge && towerExit && exits.every(Boolean), 'bridge/tower/island exits exist');

  const beforeSouth = spawnState(env, 'island', 'town', { stage: 'accepted' });
  const beforeNorth = spawnState(env, 'island', 'tower', { stage: 'accepted' });
  for (const ov of bridgeOverlays) {
    assert.equal(env.Atlas.tile(beforeSouth, ov.x, ov.y).art, 'broken', 'overlay ' + ov.x + ',' + ov.y + ' broken before crossing');
    assert.equal(env.Atlas.tile(beforeSouth, ov.x, ov.y).walk, false, 'overlay ' + ov.x + ',' + ov.y + ' blocked before crossing');
  }
  const seenBeforeSouth = floodTiles(env, beforeSouth);
  for (const ev of exits) {
    assert.ok(canTouch(seenBeforeSouth, ev.x, ev.y), 'south bank reaches ' + ev.id + ' before crossing');
  }
  assert.ok(canTouch(seenBeforeSouth, southBridge.x, southBridge.y),
    'south bank can inspect broken bridge');
  assert.ok(!canTouch(seenBeforeSouth, northBridge.x, northBridge.y),
    'south bank cannot inspect north bridge break before crossing');
  assert.ok(!canTouch(seenBeforeSouth, towerExit.x, towerExit.y),
    'tower door unreachable from south before crossing');
  assert.ok(!seenBeforeSouth.has(env.Atlas.spawn('island', 'tower').x + ',' + env.Atlas.spawn('island', 'tower').y),
    'tower spawn on north bank unreachable from south before crossing');

  const seenBeforeNorth = floodTiles(env, beforeNorth);
  assert.ok(canTouch(seenBeforeNorth, northBridge.x, northBridge.y),
    'north bank can inspect broken bridge');
  assert.ok(canTouch(seenBeforeNorth, towerExit.x, towerExit.y),
    'north bank can reach tower door');
  assert.ok(!canTouch(seenBeforeNorth, southBridge.x, southBridge.y),
    'north bank cannot reach south bridge break before crossing');
  assert.ok(!seenBeforeNorth.has(env.Atlas.spawn('island', 'town').x + ',' + env.Atlas.spawn('island', 'town').y),
    'town spawn on south bank unreachable from north before crossing');
  for (const ev of exits) {
    assert.ok(!canTouch(seenBeforeNorth, ev.x, ev.y), 'north bank cannot reach ' + ev.id + ' before crossing');
  }

  const afterG = spawnState(env, 'island', 'town', { flags: { crossing: true }, stage: 'accepted' });
  for (const ov of bridgeOverlays) {
    assert.equal(env.Atlas.tile(afterG, ov.x, ov.y).art, 'bridge', 'overlay ' + ov.x + ',' + ov.y + ' bridge after crossing');
    assert.equal(env.Atlas.tile(afterG, ov.x, ov.y).walk, true, 'overlay ' + ov.x + ',' + ov.y + ' walkable after crossing');
  }
  const activeAfter = env.Atlas.events(afterG);
  assert.ok(!activeAfter.some(function (e) { return e.id === 'isl_bridge_south' || e.id === 'isl_bridge_north'; }),
    'bridge inspection events disappear after repair');
  const seenAfterSouth = floodTiles(env, afterG);
  assert.ok(canTouch(seenAfterSouth, towerExit.x, towerExit.y), 'south reaches tower door after crossing');
  assert.ok(seenAfterSouth.has(env.Atlas.spawn('island', 'tower').x + ',' + env.Atlas.spawn('island', 'tower').y),
    'south reaches north bank tower spawn after crossing');
  assert.ok(seenAfterSouth.has(northBridge.x + ',' + northBridge.y), 'south reaches north bridge bank after crossing');
  for (const ev of exits) {
    assert.ok(canTouch(seenAfterSouth, ev.x, ev.y), 'south reaches ' + ev.id + ' after crossing');
  }

  const afterNorth = spawnState(env, 'island', 'tower', { flags: { crossing: true } });
  const seenAfterNorth = floodTiles(env, afterNorth);
  assert.ok(seenAfterNorth.has(env.Atlas.spawn('island', 'town').x + ',' + env.Atlas.spawn('island', 'town').y),
    'north reaches south bank town spawn after crossing');
  assert.ok(seenAfterNorth.has(southBridge.x + ',' + southBridge.y), 'north reaches south bridge bank after crossing');
  assert.ok(canTouch(seenAfterNorth, towerExit.x, towerExit.y), 'north keeps tower door access');
  for (const ev of exits) {
    assert.ok(canTouch(seenAfterNorth, ev.x, ev.y), 'north reaches ' + ev.id + ' after crossing');
  }
});

test('early visits and repeats: woods offering/shortcut, shrine bridge repair, pet/fisher reward and objectives', function () {
  const env = driftwoodEnv();

  // Woods: early boulder, guarded offering, then shortcut; later repeats do nothing.
  const woods = spawnState(env, 'woods', 'south', { stage: 'accepted' });
  const shortcutEarly = runEventById(env, woods, 'woods', 'woods_shortcut');
  assert.equal(shortcutEarly.status, 'ok');
  assert.ok(!woods.flags.woodsShortcut, 'shortcut stays closed before taking the offering');
  assert.ok(shortcutEarly.lines.some(function (line) { return /boulder|offering/i.test(line); }), 'shortcut hints at offering');
  const gotOffering = runEventById(env, woods, 'woods', 'woods_offering');
  assert.equal(gotOffering.status, 'ok');
  assert.equal(woods.items.offering, 1, 'woods offering added once');
  assert.equal(woods.flags.offeringTaken, true, 'offeringTaken flag set');
  assert.equal(activeEventOn(env, woods, 'woods', 'woods_offering'), null, 'offering event gone after taking');
  assert.equal(env.Atlas.tile(woods, 19, 3).walk, true, 'offering pedestal tile becomes walkable');
  const shortcutAfter = runEventById(env, woods, 'woods', 'woods_shortcut');
  assert.equal(shortcutAfter.status, 'ok');
  assert.equal(woods.flags.woodsShortcut, true, 'shortcut opens after offeringTaken');
  assert.equal(activeEventOn(env, woods, 'woods', 'woods_shortcut'), null, 'shortcut event gone once opened');
  assert.equal(woods.items.offering, 1, 'opening shortcut does not duplicate offering');

  // Shrine: early visit, then consume offering once, repeat gives no duplicate rewards.
  const shrineEarly = spawnState(env, 'shrine', 'south', { stage: 'accepted' });
  const earlyRes = runEventById(env, shrineEarly, 'shrine', 'shrine_altar');
  assert.equal(earlyRes.status, 'ok');
  assert.ok(earlyRes.lines.some(function (line) { return /waits for an offering/i.test(line); }), 'early shrine explains requirement');
  assert.ok(!shrineEarly.flags.crossing, 'early shrine does not set crossing');
  assert.equal(shrineEarly.items.offering || 0, 0, 'early shrine consumes nothing');
  const earlyAgain = runEventById(env, shrineEarly, 'shrine', 'shrine_altar');
  assert.equal(earlyAgain.status, 'ok');
  assert.ok(!shrineEarly.flags.crossing, 'repeat early shrine still closed');

  const shrine = spawnState(env, 'shrine', 'south', { stage: 'accepted', items: { offering: 1 } });
  const xp0 = shrine.xp, gold0 = shrine.gold;
  const offerRes = runEventById(env, shrine, 'shrine', 'shrine_altar');
  assert.equal(offerRes.status, 'ok');
  assert.equal(shrine.items.offering, 0, 'shrine consumes the offering');
  assert.equal(shrine.flags.crossing, true, 'shrine repair flag sets crossing');
  assert.equal(shrine.xp, xp0 + 15, 'shrine awards xp once');
  assert.equal(shrine.gold, gold0 + 20, 'shrine awards gold once');
  const islandCrossed = spawnState(env, 'island', 'town', { flags: { crossing: true }, stage: 'accepted' });
  assert.equal(env.Atlas.tile(islandCrossed, 26, 25).art, 'bridge', 'island bridge overlay changes when crossing flag set');
  const repeatRes = runEventById(env, shrine, 'shrine', 'shrine_altar');
  assert.equal(repeatRes.status, 'ok');
  assert.ok(repeatRes.lines.some(function (line) { return /stands whole|mended/i.test(line); }), 'repeat shrine describes mended world');
  assert.equal(shrine.xp, xp0 + 15, 'repeat shrine never duplicates xp');
  assert.equal(shrine.gold, gold0 + 20, 'repeat shrine never duplicates gold');
  assert.equal(shrine.items.offering || 0, 0, 'repeat shrine consumes no extra item');

  // Beach pet can be found before talking to fisher; reward is one-time and dialogue changes.
  const fisherEarly = spawnState(env, 'village', 'gate', { stage: 'accepted' });
  const fisherBefore = fisherEarly.items.greater || 0;
  const fisherGold = fisherEarly.gold, fisherXp = fisherEarly.xp;
  const earlyFisher = runEventById(env, fisherEarly, 'village', 'village-fisher');
  assert.equal(earlyFisher.status, 'ok');
  assert.ok(!fisherEarly.flags.petReturned, 'fisher cannot reward before pet found');
  assert.equal(fisherEarly.items.greater || 0, fisherBefore);
  assert.equal(fisherEarly.gold, fisherGold);

  const beach = spawnState(env, 'beach', 'south', { stage: 'accepted' });
  const petRes = runEventById(env, beach, 'beach', 'beach_pet');
  assert.equal(petRes.status, 'ok');
  assert.equal(beach.flags.pet, true, 'pet flag set');
  assert.equal(activeEventOn(env, beach, 'beach', 'beach_pet'), null, 'pet event disappears after finding');
  assert.equal(beach.flags.pet, true, 'repeat pet visit cannot alter flag');

  const fisher = spawnState(env, 'village', 'gate', { stage: 'accepted', flags: { pet: true } });
  const g0 = fisher.gold, x0 = fisher.xp, greater0 = fisher.items.greater || 0;
  const reward = runEventById(env, fisher, 'village', 'village-fisher');
  assert.equal(reward.status, 'ok');
  assert.equal(fisher.flags.petReturned, true, 'fisher reward sets petReturned');
  assert.equal(fisher.items.greater, greater0 + 1, 'fisher gives greater potion once');
  assert.equal(fisher.gold, g0 + 30, 'fisher gives 30 gold once');
  assert.equal(fisher.xp, x0 + 10, 'fisher gives 10 xp once');
  const rewardAgain = runEventById(env, fisher, 'village', 'village-fisher');
  assert.equal(rewardAgain.status, 'ok');
  assert.equal(fisher.items.greater, greater0 + 1, 'repeat fisher no duplicate greater potion');
  assert.equal(fisher.gold, g0 + 30, 'repeat fisher no duplicate gold');
  assert.equal(fisher.xp, x0 + 10, 'repeat fisher no duplicate xp');
  assert.ok(/naps by my nets/i.test(rewardAgain.lines.join(' ')), 'fisher repeat dialogue acknowledges returned pet');

  // Objectives derive from the same progress state and first matching entry.
  const obj = spawnState(env, 'village', 'pier', { stage: 'arrive' });
  assert.match(objectiveFor(env, obj), /Maren/i, 'arrive village objective points to Maren');
  obj.stage = 'accepted';
  assert.match(objectiveFor(env, obj), /path across|river/i, 'accepted objective mentions river route');
  obj.flags.offeringTaken = true;
  assert.match(objectiveFor(env, obj), /offering/i, 'offering objective');
  obj.map = 'shrine'; obj.items.offering = 1;
  assert.match(objectiveFor(env, obj), /Place the offering/i, 'shrine offering objective');
  obj.items.offering = 0; obj.flags.crossing = true;
  assert.match(objectiveFor(env, obj), /Cross the old bridge/i, 'crossing objective');
  obj.flags.tidekeeper = true;
  assert.match(objectiveFor(env, obj), /Wake the crystal/i, 'tidekeeper objective');
  obj.flags.crystalRestored = true;
  assert.match(objectiveFor(env, obj), /Return to Maren/i, 'restored crystal objective');
  obj.stage = 'done';
  assert.match(objectiveFor(env, obj), /Explore the island/i, 'done objective allows continued exploration');
});

test('tower flags gate drain, warden and crystal; effects persist and ending restores entry', function () {
  const env = driftwoodEnv();

  // f2 drain switch and overlay.
  const f2 = spawnState(env, 'f2', 'south', { stage: 'accepted' });
  const drainOverlay = env.Book.maps.f2.overlays.find(function (o) { return o.tile === 'F'; });
  assert.ok(drainOverlay, 'f2 has drained overlay tiles');
  assert.equal(env.Atlas.tile(f2, drainOverlay.x, drainOverlay.y).walk, false, 'f2 overlay flooded before drain');
  assert.equal(activeEventOn(env, f2, 'f2', 'f2_north'), null, 'f2 north event inactive before drain');
  const f2SeenClosed = floodTiles(env, f2, env.Atlas.spawn('f2', 'south'));
  assert.ok(!canTouch(f2SeenClosed, 9, 0), 'f2 north stairs unreachable before drain');
  const drainRes = runEventById(env, f2, 'f2', 'drain');
  assert.equal(drainRes.status, 'ok');
  assert.equal(f2.flags.drain, true);
  assert.equal(activeEventOn(env, f2, 'f2', 'drain'), null, 'drain switch consumed after use');
  assert.equal(env.Atlas.tile(f2, drainOverlay.x, drainOverlay.y).walk, true, 'f2 overlay drained after switch');
  assert.equal(env.Atlas.tile(f2, drainOverlay.x, drainOverlay.y).art, 'drained');
  assert.ok(activeEventOn(env, f2, 'f2', 'f2_north'), 'f2 north exit active after drain');
  const f2SeenOpen = floodTiles(env, f2, env.Atlas.spawn('f2', 'south'));
  assert.ok(canTouch(f2SeenOpen, 9, 0), 'f2 north stairs reachable after drain');
  assert.ok(f2SeenOpen.has('9,1'), 'f2 north spawn reachable after drain');

  // f3 warden and gate.
  const f3 = spawnState(env, 'f3', 'south', { stage: 'accepted' });
  const wardenEvent = activeEventOn(env, f3, 'f3', 'warden');
  assert.ok(wardenEvent, 'f3 warden event active before victory');
  const wardenBattle = battleSpecsOf(wardenEvent).find(function (b) { return b.id === 'warden'; });
  assert.ok(wardenBattle && wardenBattle.ids.includes('warden'), 'warden event contains real warden battle');
  const wardenEffects = chooseCase(env, f3, wardenEvent).case.effects;
  assert.ok(wardenEffects.findIndex(function (ef) { return ef.battle; }) <
    wardenEffects.findIndex(function (ef) { return ef.set; }), 'warden battle precedes flag commit in event data');
  assert.equal(activeEventOn(env, f3, 'f3', 'f3_north'), null, 'f3 north event inactive before warden flag');
  const f3SeenClosed = floodTiles(env, f3, env.Atlas.spawn('f3', 'south'));
  assert.ok(!canTouch(f3SeenClosed, 9, 0), 'f3 north stairs unreachable before warden');
  f3.flags.warden = true;
  assert.equal(activeEventOn(env, f3, 'f3', 'warden'), null, 'defeated warden event cleared by flag');
  assert.ok(activeEventOn(env, f3, 'f3', 'f3_north'), 'f3 north exit active after warden flag');
  const f3GateOverlay = env.Book.maps.f3.overlays.find(function (o) { return o.tile === 'g'; });
  assert.ok(f3GateOverlay, 'f3 has gateOpen overlay');
  assert.equal(env.Atlas.tile(f3, f3GateOverlay.x, f3GateOverlay.y).walk, true, 'f3 gate overlay opens after warden');
  const f3SeenOpen = floodTiles(env, f3, env.Atlas.spawn('f3', 'south'));
  assert.ok(canTouch(f3SeenOpen, 9, 0), 'f3 north stairs reachable after warden');
  assert.ok(f3SeenOpen.has('9,1'), 'f3 north spawn reachable after warden');

  // f5 tidekeeper then crystal ending.
  const f5 = spawnState(env, 'f5', 'south', { stage: 'accepted' });
  const tideEvent = activeEventOn(env, f5, 'f5', 'tidekeeper');
  assert.ok(tideEvent, 'f5 tidekeeper event active before victory');
  assert.ok(battleSpecsOf(tideEvent).some(function (b) { return b.id === 'tidekeeper' && b.ids.includes('tidekeeper'); }),
    'tidekeeper event contains real tidekeeper battle');
  assert.equal(activeEventOn(env, f5, 'f5', 'crystal'), null, 'f5 crystal inactive before tidekeeper');
  const crystalOverlay = env.Book.maps.f5.overlays.find(function (o) { return o.tile === 'k' && o.when && o.when.flag === 'crystalRestored'; });
  assert.ok(crystalOverlay, 'f5 has lit crystal overlay for crystalRestored');
  f5.flags.tidekeeper = true;
  const crystalEv = activeEventOn(env, f5, 'f5', 'crystal');
  assert.ok(crystalEv, 'f5 crystal active after tidekeeper flag');
  const crystalCase = chooseCase(env, f5, crystalEv).case;
  assert.ok(crystalCase.effects.some(function (ef) { return ef.set === 'crystalRestored'; }), 'crystal sets light flag');
  assert.ok(crystalCase.effects.some(function (ef) { return ef.stage === 'return'; }), 'crystal sets return stage');
  assert.ok(crystalCase.effects.some(function (ef) { return ef.ending === true; }), 'crystal plays ending');
  const crystalRes = runEventById(env, f5, 'f5', 'crystal');
  assert.equal(crystalRes.status, 'ok');
  assert.equal(crystalRes.ended, true, 'crystal ending triggers');
  assert.equal(f5.flags.crystalRestored, true, 'manifest lightFlag set by ending');
  assert.equal(f5.stage, 'return', 'stage becomes return');
  assert.equal(f5.map, env.Book.manifest.entry.map, 'ending returns to manifest entry map');
  assert.deepStrictEqual([f5.x, f5.y], [env.Atlas.spawn(env.Book.manifest.entry.map, env.Book.manifest.entry.spawn).x,
    env.Atlas.spawn(env.Book.manifest.entry.map, env.Book.manifest.entry.spawn).y], 'ending returns to entry spawn');
  f5.map = 'f5';
  assert.equal(activeEventOn(env, f5, 'f5', 'crystal'), null, 'crystal event cleared once restored');
  assert.equal(env.Atlas.tile(f5, crystalOverlay.x, crystalOverlay.y).art, 'crystalLit', 'lit crystal tile after restoration');
  assert.equal(env.Atlas.tile(f5, crystalOverlay.x, crystalOverlay.y).walk, false, 'lit crystal remains solid scenery');

  // f4 fountain repeatable rest is not a one-shot reward.
  const f4 = spawnState(env, 'f4', 'south', { stage: 'accepted' });
  f4.heroes[0].hp = 1;
  const fountain = runEventById(env, f4, 'f4', 'fountain');
  assert.equal(fountain.status, 'ok');
  assert.equal(f4.heroes[0].hp, f4.heroes[0].maxHp, 'fountain restores party');
  assert.ok(activeEventOn(env, f4, 'f4', 'fountain'), 'fountain remains available for repeat rest');
});

test('optional trial has configurable level-5 gate and visible alternate chest/encounter activity', function () {
  const env = driftwoodEnv();
  const low = spawnState(env, 'island', 'town', { stage: 'accepted' });
  setPartyLevel(env, low, 4);
  const trial = activeEventOn(env, low, 'island', 'isl_trial');
  assert.ok(trial, 'island trial event present');
  const lowPick = chooseCase(env, low, trial);
  assert.ok(lowPick, 'trial has matching case at level 4');
  assert.equal(lowPick.case.when && lowPick.case.when.level, undefined, 'level 4 selects fallback case');
  const lowText = lowPick.case.effects.map(function (ef) { return ef.say || ''; }).join(' ');
  assert.match(lowText, /level 5/i, 'fallback text displays visible level 5 requirement');
  assert.match(lowText, /chest|ridge/i, 'fallback text points to alternate activities');
  const lowXp = low.xp, lowGold = low.gold;
  const lowRes = runEvent(env, low, trial);
  assert.equal(lowRes.status, 'ok');
  assert.ok(!low.won.isl_trial, 'low-level visit does not clear trial');
  assert.equal(low.xp, lowXp);
  assert.equal(low.gold, lowGold);

  // Alternate activity is available immediately at level 1.
  const chestG = spawnState(env, 'island', 'town', { stage: 'accepted' });
  const chest = activeEventOn(env, chestG, 'island', 'isl_chest_north');
  assert.ok(chest, 'northern chest is available without level requirement');
  const chestWhen = chooseCase(env, chestG, chest);
  assert.ok(chestWhen, 'chest has matching case');
  const greatBefore = chestG.items.greater || 0;
  const chestRes = runEvent(env, chestG, chest);
  assert.equal(chestRes.status, 'ok');
  assert.equal(chestG.items.greater, greatBefore + 1, 'chest gives greater potion');
  assert.equal(chestG.gold, 60, 'chest gives 60 gold');
  assert.equal(activeEventOn(env, chestG, 'island', 'isl_chest_north'), null, 'chest cannot be reopened');
  const islandEnc = env.Book.maps.island.encounters;
  assert.ok(islandEnc.chance > 0 && islandEnc.groups.some(function (grp) {
    return grp.length <= 2 && grp.every(function (id) { return ['rat', 'slime', 'bat'].includes(id); });
  }), 'island encounter table includes safer alternate fights');

  const high = spawnState(env, 'island', 'town', { stage: 'accepted' });
  setPartyLevel(env, high, 5);
  const highTrial = activeEventOn(env, high, 'island', 'isl_trial');
  const highPick = chooseCase(env, high, highTrial);
  assert.equal(highPick.case.when && highPick.case.when.level, 5, 'level 5 selects challenge case');
  const battle = highPick.case.effects.find(function (ef) { return ef.battle; }).battle;
  assert.equal(battle.id, 'isl_trial');
  assert.deepStrictEqual(battle.ids, ['construct', 'wisp']);
  assert.ok(highPick.case.effects.some(function (ef) { return ef.xp === 60; }));
  assert.ok(highPick.case.effects.some(function (ef) { return ef.gold === 80; }));
  const report = { fights: [], bosses: {} };
  const highRes = runEvent(env, high, highTrial, { heal: true, report });
  assert.equal(highRes.status, 'ok');
  assert.equal(highRes.victory, true, 'level 5 optional trial is winnable with real combat');
  assert.equal(high.won.isl_trial, true, 'trial won committed after victory');
  assert.ok(report.fights.some(function (f) { return f.id === 'isl_trial' && f.status === 'victory'; }));
  assert.equal(activeEventOn(env, high, 'island', 'isl_trial'), null, 'cleared trial disappears');
});

test('every f1-f5 chest grants its reward with matching say text once across a save roundtrip', function () {
  const env = driftwoodEnv();
  const chestTotal = ['f1', 'f2', 'f3', 'f4', 'f5'].reduce(function (sum, floor) {
    return sum + env.Book.maps[floor].events.filter(function (ev) { return ev.art === 'chest'; }).length;
  }, 0);
  assert.equal(chestTotal, 10, 'five floors have ten chests');
  for (const floor of ['f1', 'f2', 'f3', 'f4', 'f5']) {
    const chests = env.Book.maps[floor].events.filter(function (ev) { return ev.art === 'chest'; });
    assert.equal(chests.length, 2, floor + ' has two chests');
    for (const chest of chests) {
      const label = floor + '/' + chest.id;
      const g = spawnState(env, floor, 'south', { stage: 'accepted', flags: { drain: true } });
      const picked = chooseCase(env, g, chest);
      assert.ok(picked, label + ': chest has matching case');
      const effects = picked.case.effects;
      const give = effects.find(function (ef) { return hasOwn(ef, 'give'); });
      const gold = effects.find(function (ef) { return hasOwn(ef, 'gold'); });
      assert.ok(give || gold, label + ': chest grants an item or gold');
      const beforeItems = plain(g.items);
      const beforeGold = g.gold;
      const res = runEvent(env, g, chest);
      assert.equal(res.status, 'ok', label + ': chest resolves');
      const said = res.lines.join(' ');
      assert.ok(said.trim().length > 0, label + ': chest says visible text');
      if (give) {
        assert.equal(g.items[give.give], (beforeItems[give.give] || 0) + 1, label + ': gives ' + give.give);
        assert.match(said, new RegExp(give.give, 'i'), label + ': say text names ' + give.give);
      }
      if (gold) {
        assert.equal(g.gold, beforeGold + gold.gold, label + ': gives ' + gold.gold + ' gold');
        assert.match(said, /gold/i, label + ': say text mentions gold');
        assert.match(said, new RegExp('\\b' + gold.gold + '\\b'), label + ': say text states ' + gold.gold + ' gold');
      }
      const reloaded = plain(g);
      assert.equal(activeEventOn(env, reloaded, floor, chest.id), null, label + ': one-shot after save roundtrip');
    }
  }
});

/* ------------------------------------------------------------------ *
 *  Tests: alternate campaign, full campaign and combat
 * ------------------------------------------------------------------ */

test('alternate pass campaign uses real content with isolated IDs and completes its own route', function () {
  const env = passEnv();
  const drift = driftwoodEnv();
  const manifest = env.Book.manifest;
  const dManifest = drift.Book.manifest;
  assert.equal(manifest.id, 'pass');
  assert.deepStrictEqual(manifest.entry, { map: 'pass_island', spawn: 'dock' });
  assert.deepStrictEqual(manifest.recovery, { map: 'pass_island', spawn: 'dock' });
  assert.ok(manifest.legacy && typeof manifest.legacy === 'object', 'pass manifest has legacy object');
  if (manifest.legacy.wild) {
    const lw = manifest.legacy.wild;
    assert.ok(env.Atlas.spawn(lw.map, lw.spawn), 'pass legacy.wild resolves through Atlas');
  }
  assert.deepStrictEqual(manifest.questItems, ['pass']);
  assert.equal(manifest.lightFlag, 'passBeaconLit');
  assert.deepStrictEqual(manifest.maps, ['pass_island', 'pass_office', 'pass_vault']);
  assert.equal(env.Book.maps.pass_island.profile, 'overworld');
  assert.equal(env.Book.maps.pass_office.profile, 'local');
  assert.equal(env.Book.maps.pass_vault.profile, 'tower');

  // Reused cottage as ferry office and auto return spawn.
  const island = env.Book.maps.pass_island;
  const office = island.buildings.find(function (b) { return b.id === 'pass_ferryOffice'; });
  assert.ok(office, 'pass_island has ferry office building instance');
  assert.equal(office.template, 'cottage', 'cottage template reused as ferry office');
  const tpl = island.templates[office.template];
  const officeDoor = env.Atlas.events(entryState(env)).find(function (e) { return e.id === 'pass_ferryOffice'; });
  assert.ok(officeDoor, 'ferry office door event active');
  assert.equal(officeDoor.x, office.x + tpl.door.x);
  assert.equal(officeDoor.y, office.y + tpl.door.y);
  const officeReturn = plain(env.Atlas.spawn('pass_island', 'return-pass_ferryOffice'));
  assert.deepStrictEqual(officeReturn, { x: officeDoor.x, y: officeDoor.y + 1, facing: 'down' });
  assert.equal(env.Atlas.tile(entryState(env), officeReturn.x, officeReturn.y).walk, true,
    'ferry office auto return spawn walkable');

  // Real IDs are globally unique per campaign and disjoint from Driftwood.
  const dIds = collectAllIds(drift.Book);
  const pIds = collectAllIds(env.Book);
  for (const category of ['maps', 'events', 'buildings', 'battles', 'flags']) {
    const shared = Array.from(pIds[category]).filter(function (id) { return dIds[category].has(id); });
    assert.deepStrictEqual(shared, [], 'pass and driftwood share no ' + category);
  }
  assert.ok(pIds.events.has('pass_quinn') && pIds.events.has('pass_gate') && pIds.events.has('pass_vaultBeacon'),
    'alternate campaign has its own event IDs');
  assert.ok(pIds.buildings.has('pass_ferryOffice'));
  assert.ok(pIds.battles.has('pass_trial'));
  assert.ok(!pIds.flags.has('crystalRestored') && !pIds.flags.has('crossing'),
    'alternate campaign does not use Driftwood flags');
  assert.ok(!pIds.itemsGiven.has('offering') && pIds.itemsGiven.has('pass'));
  assert.deepStrictEqual(manifest.questItems.filter(function (id) { return dIds.itemsGiven.has(id); }), [],
    'custom quest items are campaign-specific');
  assert.equal(dManifest.id, 'driftwood');
  assert.notDeepStrictEqual(drift.Book.manifest.maps, env.Book.manifest.maps);

  // Early gate visit without pass and no side effect.
  const g = entryState(env);
  assert.equal(g.map, 'pass_island');
  assert.equal(env.Atlas.tile(g, g.x, g.y).walk, true, 'pass entry dock walkable');
  const earlyGate = runEventById(env, g, 'pass_island', 'pass_gate');
  assert.equal(earlyGate.status, 'ok');
  assert.ok(!g.flags.passGateOpen, 'sealed gate does not open without pass');
  assert.equal(g.items.pass || 0, 0);
  assert.match(earlyGate.lines.join(' '), /ferry office|sealed/i);

  // Enter ferry office via building event and earn pass from a real fight.
  const enterOffice = runEventById(env, g, 'pass_island', 'pass_ferryOffice');
  assert.equal(enterOffice.status, 'ok');
  assert.equal(g.map, 'pass_office');
  assert.deepStrictEqual([g.x, g.y], [env.Atlas.spawn('pass_office', 'south').x, env.Atlas.spawn('pass_office', 'south').y]);
  const quinn = activeEventOn(env, g, 'pass_office', 'pass_quinn');
  assert.ok(quinn, 'Quinn event active in ferry office');
  const quinnCase = chooseCase(env, g, quinn);
  const quinnBattle = quinnCase.case.effects.find(function (ef) { return ef.battle; }).battle;
  assert.equal(quinnBattle.id, 'pass_trial');
  assert.deepStrictEqual(quinnBattle.ids, ['slime', 'rat']);
  assert.ok(quinnCase.case.effects.findIndex(function (ef) { return ef.battle; }) <
    quinnCase.case.effects.findIndex(function (ef) { return ef.give === 'pass'; }),
  'battle precedes pass grant in Quinn event data');
  const report = { fights: [], bosses: {} };
  const trialRes = runEvent(env, g, quinn, { heal: true, report });
  assert.equal(trialRes.status, 'ok');
  assert.equal(trialRes.victory, true, 'Quinn pass trial is winnable via real combat');
  assert.equal(g.won.pass_trial, true, 'pass trial win committed');
  assert.equal(g.items.pass, 1, 'pass granted on victory');
  assert.equal(g.flags.passGranted, true, 'passGranted flag set');
  assert.ok(report.fights.some(function (f) { return f.id === 'pass_trial' && f.status === 'victory'; }));

  const beforeRepeatGold = g.gold, beforeRepeatXp = g.xp;
  const repeatQuinn = runEventById(env, g, 'pass_office', 'pass_quinn');
  assert.equal(repeatQuinn.status, 'ok');
  assert.equal(repeatQuinn.victory, undefined, 'repeat Quinn does not replay trial');
  assert.equal(g.items.pass, 1, 'repeat Quinn does not duplicate pass');
  assert.equal(g.gold, beforeRepeatGold);
  assert.equal(g.xp, beforeRepeatXp);
  assert.match(repeatQuinn.lines.join(' '), /pass is good|mountain gate/i);

  // Exit auto-returns beside ferry office and then use pass at mountain gate.
  const exitRes = runEventById(env, g, 'pass_office', 'pass_officeExit');
  assert.equal(exitRes.status, 'ok');
  assert.equal(g.map, 'pass_island');
  assert.deepStrictEqual([g.x, g.y, g.facing], [officeReturn.x, officeReturn.y, officeReturn.facing]);
  assert.equal(env.Atlas.tile(g, 15, 10).walk, false, 'mountain gate blocks before opening');
  const gateRes = runEventById(env, g, 'pass_island', 'pass_gate');
  assert.equal(gateRes.status, 'ok');
  assert.equal(g.items.pass, 0, 'gate consumes the pass');
  assert.equal(g.flags.passGateOpen, true, 'gate opens');
  assert.equal(activeEventOn(env, g, 'pass_island', 'pass_gate'), null, 'opened gate event cleared');
  assert.equal(env.Atlas.tile(g, 15, 10).walk, true, 'gate tile walkable once opened');

  // Reused vault room has its own chest and beacon ending.
  const vaultRes = runEventById(env, g, 'pass_island', 'pass_vaultDoor');
  assert.equal(vaultRes.status, 'ok');
  assert.equal(g.map, 'pass_vault');
  assert.deepStrictEqual([g.x, g.y], [env.Atlas.spawn('pass_vault', 'south').x, env.Atlas.spawn('pass_vault', 'south').y]);
  const vaultGreater = g.items.greater || 0;
  const vaultGold = g.gold;
  const chestRes = runEventById(env, g, 'pass_vault', 'pass_vaultChest');
  assert.equal(chestRes.status, 'ok');
  assert.equal(g.items.greater, vaultGreater + 1, 'vault chest gives greater potion');
  assert.equal(g.gold, vaultGold + 50, 'vault chest gives 50 gold');
  assert.equal(g.flags.passVaultChest, true);
  assert.equal(activeEventOn(env, g, 'pass_vault', 'pass_vaultChest'), null, 'vault chest one-shot');
  const beaconRes = runEventById(env, g, 'pass_vault', 'pass_vaultBeacon');
  assert.equal(beaconRes.status, 'ok');
  assert.equal(beaconRes.ended, true, 'beacon ending triggers');
  assert.equal(g.flags.passBeaconLit, true, 'pass lightFlag set');
  assert.equal(g.map, manifest.entry.map, 'pass ending returns to pass entry map');
  assert.deepStrictEqual([g.x, g.y], [env.Atlas.spawn(manifest.entry.map, manifest.entry.spawn).x,
    env.Atlas.spawn(manifest.entry.map, manifest.entry.spawn).y]);
  const keepGold = g.gold, keepGreater = g.items.greater;
  g.map = 'pass_vault';
  const beaconRepeat = runEventById(env, g, 'pass_vault', 'pass_vaultBeacon');
  assert.equal(beaconRepeat.status, 'ok');
  assert.equal(beaconRepeat.ended, false, 'beacon repeat does not replay ending');
  assert.equal(g.gold, keepGold, 'beacon repeat no reward');
  assert.equal(g.items.greater, keepGreater, 'beacon repeat no item');
  assert.ok(!(g.flags.crystalRestored || g.flags.crossing || g.items.offering),
    'pass progress has no Driftwood state');
});

function floorSideEffect(ev) {
  return eventEffects(ev).some(function (ef) {
    return hasOwn(ef, 'battle') || hasOwn(ef, 'give') || hasOwn(ef, 'take') ||
      hasOwn(ef, 'set') || hasOwn(ef, 'gold') || hasOwn(ef, 'xp') ||
      hasOwn(ef, 'rest') || hasOwn(ef, 'stage') || hasOwn(ef, 'ending');
  });
}

function processFloorSideEvents(env, g, mapId, report, processed) {
  let guard = 0;
  while (g.map === mapId && guard++ < 100) {
    const evs = env.Atlas.events(g).filter(function (ev) {
      if (processed.has(ev.id)) return false;
      if (eventEffects(ev).some(function (ef) { return ef.go; })) return false;
      return floorSideEffect(ev);
    });
    if (!evs.length) break;
    evs.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    const ev = evs[0];
    processed.add(ev.id);
    const res = runEvent(env, g, ev, { heal: true, report });
    assert.equal(res.status, 'ok', 'tower ' + mapId + ' event ' + ev.id + ' should resolve, got ' + res.status);
    if (res.ended) break;
  }
}

function simulateDriftwoodCampaign() {
  const env = driftwoodEnv();
  const RPG = env.RPG;
  const g = entryState(env);
  const initial = plain(g);
  const report = {
    mapsVisited: [], fights: [], bosses: {}, restUsed: 0,
    potionUses: 0, greaterUses: 0, leafUses: 0,
    stageFlow: [g.stage], objectives: []
  };
  function noteObjective() {
    report.objectives.push({ stage: g.stage, map: g.map, text: objectiveFor(env, g) });
  }
  noteObjective();

  // Start in Driftwood, accept Maren's request, leave via the north gate.
  const maren = runEventById(env, g, 'village', 'village-maren', { heal: true, report });
  assert.equal(maren.status, 'ok');
  assert.equal(g.stage, 'accepted', 'Maren accepts quest');
  assert.equal(g.flags.questAccepted, true);
  report.mapsVisited.push('village');
  report.stageFlow.push(g.stage);
  noteObjective();

  runEventById(env, g, 'village', 'gate', { heal: true, report });
  assert.equal(g.map, 'island');
  report.mapsVisited.push('island');
  noteObjective();

  // Whispering Woods: guarded fights, offering and shortcut.
  runEventById(env, g, 'island', 'isl_to_woods', { heal: true, report });
  assert.equal(g.map, 'woods');
  report.mapsVisited.push('woods');
  for (const id of ['woods_guard', 'woods_offering', 'woods_shortcut', 'woods_west', 'woods_chest']) {
    const ev = activeEventOn(env, g, 'woods', id);
    assert.ok(ev, 'woods event ' + id + ' active for route');
    const res = runEvent(env, g, ev, { heal: true, report });
    assert.equal(res.status, 'ok', 'woods ' + id + ' resolves');
    assert.equal(res.victory === undefined || res.victory === true, true, 'woods ' + id + ' battle if any is won');
    if (res.ended) break;
  }
  assert.equal(g.items.offering, 1, 'route carries woods offering');
  assert.equal(g.flags.offeringTaken, true);
  assert.equal(g.flags.woodsShortcut, true);
  noteObjective();
  runEventById(env, g, 'woods', 'woods_exit', { heal: true, report });
  assert.equal(g.map, 'island');

  // Eastern Beach: find pet before returning to fisher for one-time reward.
  runEventById(env, g, 'island', 'isl_to_beach', { heal: true, report });
  assert.equal(g.map, 'beach');
  report.mapsVisited.push('beach');
  runEventById(env, g, 'beach', 'beach_pet', { heal: true, report });
  assert.equal(g.flags.pet, true);
  runEventById(env, g, 'beach', 'beach_exit', { heal: true, report });
  assert.equal(g.map, 'island');
  runEventById(env, g, 'island', 'isl_to_village', { heal: true, report });
  assert.equal(g.map, 'village');
  const fisherGold = g.gold;
  runEventById(env, g, 'village', 'village-fisher', { heal: true, report });
  assert.equal(g.flags.petReturned, true);
  assert.equal(g.gold, fisherGold + 30, 'fisher reward granted once');
  runEventById(env, g, 'village', 'gate', { heal: true, report });
  assert.equal(g.map, 'island');

  // Abandoned Shrine: place offering, repair bridge, optional garden chest.
  runEventById(env, g, 'island', 'isl_to_shrine', { heal: true, report });
  assert.equal(g.map, 'shrine');
  report.mapsVisited.push('shrine');
  const altar = runEventById(env, g, 'shrine', 'shrine_altar', { heal: true, report });
  assert.equal(altar.status, 'ok');
  assert.equal(g.items.offering, 0, 'shrine consumes offering on route');
  assert.equal(g.flags.crossing, true, 'shrine repairs bridge on route');
  report.mapsVisited.push('shrine_garden');
  const gardenChest = activeEventOn(env, g, 'shrine', 'shrine_gardenChest');
  if (gardenChest) {
    const gc = runEvent(env, g, gardenChest, { heal: true, report });
    assert.equal(gc.status, 'ok');
    assert.equal(g.flags.shrineGardenChest, true);
  }
  noteObjective();
  runEventById(env, g, 'shrine', 'shrine_exit', { heal: true, report });
  assert.equal(g.map, 'island');

  // Tower: all five floors, optional fights/chests, fountain, bosses and crystal.
  runEventById(env, g, 'island', 'isl_to_tower', { heal: true, report });
  assert.equal(g.map, 'f1');
  const floors = ['f1', 'f2', 'f3', 'f4', 'f5'];
  const processed = new Set();
  for (let i = 0; i < floors.length; i++) {
    const floor = floors[i];
    assert.equal(g.map, floor, 'route arrives on ' + floor);
    report.mapsVisited.push(floor);
    processFloorSideEvents(env, g, floor, report, processed);
    if (floor === 'f5') {
      assert.equal(g.flags.tidekeeper, true, 'tidekeeper defeated before crystal');
      assert.equal(g.flags.crystalRestored, true, 'crystal restored by ending');
      assert.equal(g.stage, 'return', 'crystal sets return stage');
      break;
    }
    const next = floors[i + 1];
    const exitEv = env.Atlas.events(g).find(function (ev) {
      return eventEffects(ev).some(function (ef) { return ef.go && ef.go.map === next; });
    });
    assert.ok(exitEv, floor + ' has active exit event to ' + next);
    const transition = runEvent(env, g, exitEv, { heal: true, report });
    assert.equal(transition.status, 'ok');
    assert.equal(g.map, next, floor + ' exit transfers to ' + next);
  }
  assert.equal(g.map, env.Book.manifest.entry.map, 'ending returns to Driftwood entry');
  report.stageFlow.push(g.stage);
  noteObjective();

  // Return to Maren in Driftwood; repeated talk is safe.
  const finalMaren = runEventById(env, g, 'village', 'village-maren', { heal: true, report });
  assert.equal(finalMaren.status, 'ok');
  assert.equal(g.stage, 'done', 'Maren acknowledges completed adventure');
  assert.equal(g.flags.marenDone, true);
  report.stageFlow.push(g.stage);
  noteObjective();
  const doneGold = g.gold, doneXp = g.xp;
  const again = runEventById(env, g, 'village', 'village-maren', { heal: true, report });
  assert.equal(again.status, 'ok');
  assert.equal(g.gold, doneGold, 'repeat Maren does not grant gold');
  assert.equal(g.xp, doneXp, 'repeat Maren does not grant xp');
  assert.match(again.lines.join(' '), /lamp|bright|calm/i, 'repeat Maren acknowledges restored island');

  return { initial, final: plain(g), report };
}

test('full Driftwood campaign simulation wins every marked battle and completes the route', function (t) {
  const env = driftwoodEnv();
  const sim = simulateDriftwoodCampaign();
  const report = sim.report;
  const g = sim.final;
  const contentBattleIds = collectAllIds(env.Book).battles;
  assert.ok(report.fights.length > 0, 'campaign includes battles, got ' + report.fights.length);
  assert.equal(new Set(report.fights.map(function (f) { return f.id; })).size, report.fights.length,
    'each route battle id is won once');
  for (const fight of report.fights) {
    assert.ok(contentBattleIds.has(fight.id), 'route battle "' + fight.id + '" is defined by content');
  }
  assert.ok(report.bosses.warden, 'warden boss fought');
  assert.ok(report.bosses.tidekeeper, 'tidekeeper boss fought');
  assert.equal(report.bosses.warden.status, 'victory');
  assert.equal(report.bosses.tidekeeper.status, 'victory');
  assert.equal(report.bosses.warden.map, 'f3');
  assert.equal(report.bosses.tidekeeper.map, 'f5');
  assert.ok(report.fights.every(function (fight) { return fight.status === 'victory'; }),
    'every simulated route battle is a real victory');
  assert.deepStrictEqual(report.stageFlow, ['arrive', 'accepted', 'return', 'done']);
  assert.equal(g.stage, 'done');
  assert.equal(g.map, 'village');
  assert.equal(g.flags.drain, true);
  assert.equal(g.flags.warden, true);
  assert.equal(g.flags.tidekeeper, true);
  assert.equal(g.flags.crystalRestored, true);
  assert.equal(g.flags.crossing, true);
  assert.equal(g.flags.offeringTaken, true);
  assert.equal(g.flags.pet, true);
  assert.equal(g.flags.petReturned, true);
  assert.equal(g.flags.woodsShortcut, true);
  assert.equal(g.flags.marenDone, true);
  assert.equal(g.items.offering, 0);
  assert.ok(g.level > 1 && g.level <= env.Book.catalog.maxLevel,
    'route levels party within catalog maxLevel, got ' + g.level);
  assert.ok(g.gold > 0 && g.xp > 0);
  assert.ok(report.restUsed >= 1, 'at least one rest (f4 fountain/inn) occurred');
  assert.ok(report.mapsVisited.includes('woods'));
  assert.ok(report.mapsVisited.includes('beach'));
  assert.ok(report.mapsVisited.includes('shrine'));
  for (const floor of ['f1', 'f2', 'f3', 'f4', 'f5']) assert.ok(report.mapsVisited.includes(floor), 'visited ' + floor);
  assert.ok(report.objectives.some(function (o) { return /Explore the island/i.test(o.text); }),
    'done objective reflects completed state');
  assert.ok(report.objectives.some(function (o) { return /Cross the old bridge/i.test(o.text); }),
    'midgame objective reflects repaired crossing');

  t.diagnostic('Driftwood battles: ' + report.fights.length +
    ', rest events: ' + report.restUsed +
    ', potions: ' + report.potionUses + ', greater: ' + report.greaterUses + ', leaves: ' + report.leafUses);
  t.diagnostic('Final level ' + g.level + ', XP ' + g.xp + ', gold ' + g.gold + ', items ' + JSON.stringify(g.items));
  for (const bossId of ['warden', 'tidekeeper']) {
    const b = report.bosses[bossId];
    t.diagnostic('Boss ' + bossId + ': ' + b.status + ' [' + b.ids.join(',') + '], level ' +
      b.levelBefore + '->' + b.levelAfter + ', party ' +
      b.party.map(function (h) { return h.hp + '/' + h.maxHp; }).join(' '));
  }
});

test('full campaign rerun is deterministic from fresh newGame', function () {
  const first = simulateDriftwoodCampaign();
  const second = simulateDriftwoodCampaign();
  assert.deepStrictEqual(second.initial, first.initial, 'fresh state deterministic');
  assert.deepStrictEqual(second.report, first.report, 'fight report deterministic');
  assert.deepStrictEqual(second.final, first.final, 'final campaign state and RNG deterministic');
});

function driveInteractiveFight(env, g, ids, maxInputs) {
  const calls = [];
  const beforeCore = coreState(g);
  const itemKeys = Object.keys(g.items).sort();
  env.AdventureFight.start(g, ids.slice(), function (result) { calls.push(plain(result)); });
  assert.deepStrictEqual(coreState(g), beforeCore, 'AdventureFight.start mutates only hp/mp/items/rng');
  assertItemsOnly(env, g, itemKeys, 'AdventureFight.start');
  assertPartyNumbers(g, 'AdventureFight.start');
  const rec = recordingCanvas(256, 240);
  env.AdventureFight.draw(rec.ctx, 0.1);
  assertFiniteOps(rec.ctx.ops, 'AdventureFight.draw start');
  assert.ok(rec.ctx.ops.length > 0, 'AdventureFight.draw paints battle screen');
  const limit = maxInputs || 800;
  for (let i = 0; i < limit && calls.length === 0; i++) env.AdventureFight.input('a');
  assert.equal(calls.length, 1, 'finish callback fires after ' + limit + ' A presses for ' + ids.join(','));
  assertFightResult(calls[0], 'interactive ' + ids.join(','));
  env.AdventureFight.draw(rec.ctx, 0.8);
  assertFiniteOps(rec.ctx.ops, 'AdventureFight.draw end');
  assert.deepStrictEqual(coreState(g), beforeCore, 'interactive fight commits only hp/mp/items/rng');
  assertItemsOnly(env, g, itemKeys, 'AdventureFight interactive');
  assertPartyNumbers(g, 'AdventureFight interactive');
  const frozen = plain(calls);
  env.AdventureFight.input('a');
  env.AdventureFight.input('b');
  env.AdventureFight.input('start');
  assert.equal(calls.length, 1, 'finish callback fires exactly once');
  assert.deepStrictEqual(plain(calls), frozen, 'finished fight result immutable to later input');
  return calls[0];
}

test('AdventureFight.start drives a real slime victory, paints and finishes once', function () {
  const env = driftwoodEnv();
  const g = env.RPG.newGame();
  const result = driveInteractiveFight(env, g, ['slime'], 800);
  assert.equal(result.status, 'victory');
  assert.ok(result.xp > 0, 'victory awards xp');
  assert.ok(result.gold >= 0);
  assert.equal(g.xp, 0, 'AdventureFight does not apply xp directly');
  assert.equal(g.gold, 0, 'AdventureFight does not apply gold directly');
  assert.equal(g.level, 1);
});

test('AdventureFight.simulate handles every catalog enemy and mutates only battle state', function () {
  const env = driftwoodEnv();
  const enemyIds = Object.keys(env.Book.catalog.enemies);
  assert.ok(enemyIds.length > 0, 'catalog defines enemies');
  for (const id of enemyIds) {
    const g = env.RPG.newGame();
    const result = simulateFight(env, g, [id], 'enemy ' + id);
    assert.ok(['victory', 'defeat', 'escaped'].includes(result.status));
    if (result.status === 'victory') assert.ok(result.xp > 0, 'victory vs ' + id + ' awards xp');
  }
});

test('defeat commits nothing, returns no rewards and zero-gold recovery restores the party', function () {
  const env = driftwoodEnv();
  const g = spawnState(env, 'f3', 'south', { stage: 'accepted' });
  for (const hero of g.heroes) { hero.hp = 1; hero.mp = 0; }
  for (const key of itemKeysOf(env)) g.items[key] = 0;
  for (const key of questItemKeysOf(env)) delete g.items[key];
  const wardenEv = activeEventOn(env, g, 'f3', 'warden');
  assert.ok(wardenEv, 'warden event active before weakened attempt');
  const failed = runEvent(env, g, wardenEv);
  assert.equal(failed.status, 'defeat', 'weakened party really loses to warden');
  assert.equal(failed.committed, false, 'defeat does not commit event');
  assert.equal(g.won.warden, undefined, 'defeat does not set won');
  assert.equal(g.flags.warden, undefined, 'defeat does not set warden flag');
  assert.equal(g.gold, 0);
  assert.equal(g.xp, 0);
  assert.equal(g.level, 1);
  for (const hero of plain(g.heroes)) assert.equal(hero.hp, 0, 'defeated party has zero hp');
  assert.ok(activeEventOn(env, g, 'f3', 'warden'), 'warden event remains available after defeat');

  // Manifest recovery point and free rest work with zero gold.
  const rec = env.Book.manifest.recovery;
  const sp = env.Atlas.spawn(rec.map, rec.spawn);
  assert.ok(sp, 'manifest recovery spawn resolves');
  g.map = rec.map; g.x = sp.x; g.y = sp.y; g.facing = sp.facing;
  assert.equal(env.Atlas.tile(g, g.x, g.y).walk, true, 'recovery spawn is walkable');
  env.RPG.rest(g);
  for (const hero of plain(g.heroes)) {
    assert.equal(hero.hp, hero.maxHp, 'recovered ' + hero.id + ' full HP');
    assert.equal(hero.mp, hero.maxMp, 'recovered ' + hero.id + ' full MP');
  }
  assert.equal(g.gold, 0, 'free recovery requires no gold');
  assert.equal(g.xp, 0);
  const retry = simulateFight(env, g, ['slime'], 'retry slime after recovery');
  assert.equal(retry.status, 'victory', 'recovered party wins retry');
});

test('content validation rejects malformed fixture with file and record diagnostics', function () {
  const env = driftwoodEnv();
  const invalid = readJsonFile(path.join(ROOT, 'tests', 'invalid.json'));
  let err = null;
  try { env.IslandValidation.validate(invalid); } catch (e) { err = e; }
  assert.ok(err, 'tests/invalid.json must fail validation synchronously');
  assert.equal(typeof err.message, 'string');
  for (const part of [
    'tests/invalid.json', 'manifest', 'map "island"', 'event "dup"', 'bogus_art',
    'unknown effect "teleport"', 'not_an_item', 'dragon', 'missing_map',
    'duplicate event/building id "dup"', 'spawn "nowhere"'
  ]) {
    assert.ok(err.message.includes(part), 'invalid fixture diagnostic includes "' + part + '"');
  }
  assert.ok(err.message.split('\n').length > 10, 'many actionable diagnostics reported');
});
