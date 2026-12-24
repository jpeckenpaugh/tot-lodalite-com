'use strict';

/*
 * Campaign QA for the full Tower of Tides adventure.
 *
 * Classic browser scripts are loaded into a small vm browser-global shim.
 * Only Node built-ins are used.  The test targets the shared contract for
 * field/rpg.js, field/maps.js and field/fight.js (plus the existing
 * field/ui.js Pixel helpers they render with).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = __dirname;
const SCRIPT_FILES = ['field/ui.js', 'field/rpg.js', 'field/maps.js', 'field/foes.js', 'field/fight.js'];

const HERO_IDS = ['aldric', 'mira', 'orin', 'rowan'];
const HERO_NAMES = ['Aldric', 'Mira', 'Orin', 'Rowan'];
const BASE_HEROES = [
  { hp: 40, mp: 0, str: 9, def: 8, mag: 1, agi: 3 },
  { hp: 30, mp: 20, str: 5, def: 4, mag: 8, agi: 6 },
  { hp: 20, mp: 30, str: 2, def: 2, mag: 10, agi: 5 },
  { hp: 28, mp: 0, str: 7, def: 4, mag: 2, agi: 9 }
];
const LEVEL_XP = [0, 20, 60, 120, 220, 360, 550, 800, 1100, 1500];

const ITEM_KEYS = ['potion', 'greater', 'ether', 'antidote', 'leaf'];
const ENEMY_IDS = [
  'slime', 'blue', 'rat', 'bat', 'thorn', 'bear', 'crab', 'spirit',
  'scout', 'sentry', 'wisp', 'drone', 'crystal', 'construct', 'warden', 'tidekeeper'
];
const MAP_ORDER = ['wild', 'f1', 'f2', 'f3', 'f4', 'f5'];
const TOWN_KINDS = ['menu', 'inn', 'temple', 'smith', 'shop', 'tavern'];
const POSES = ['idle', 'attack', 'hit', 'down'];
const FACINGS = ['up', 'down', 'left', 'right'];
const ACTION_WORDS = new Set(['south', 'north', 'drain', 'fountain', 'crystal', 'pet', 'offering', 'shrine']);
const BASE_TILES = new Set(['wall', 'floor', 'woods', 'road']);
const WALKABLE_TILES = new Set(['floor', 'woods', 'road']);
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
 *  VM browser-global shim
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

let ENV = null;

function api() {
  if (ENV) return ENV;
  const missing = SCRIPT_FILES.filter(function (rel) {
    return !fs.existsSync(path.join(ROOT, rel));
  });
  assert.equal(missing.length, 0, 'Missing required classic scripts: ' + missing.join(', '));

  const built = buildSandbox();
  const context = built.context;
  for (const rel of SCRIPT_FILES) {
    const file = path.join(ROOT, rel);
    const code = fs.readFileSync(file, 'utf8');
    const script = new vm.Script(code, { filename: rel });
    script.runInContext(context, { timeout: 10000 });
  }

  const sandbox = built.sandbox;
  const contract = {
    RPG: ['newGame', 'gain', 'rest', 'random'],
    Town: ['open', 'input', 'draw'],
    AdventureFight: ['start', 'simulate', 'input', 'draw'],
    Pixel: ['box', 'text'],
    FoeArt: ['draw'],
    WorldMap: ['draw', 'tile', 'spawn', 'events']
  };
  for (const name of Object.keys(contract)) {
    const obj = sandbox[name];
    assert.ok(obj && (typeof obj === 'object' || typeof obj === 'function'), 'window.' + name + ' is missing');
    for (const method of contract[name]) {
      assert.equal(typeof obj[method], 'function', 'window.' + name + '.' + method + ' must be a function');
    }
  }

  ENV = {
    sandbox,
    context,
    RPG: sandbox.RPG,
    Town: sandbox.Town,
    AdventureFight: sandbox.AdventureFight,
    Pixel: sandbox.Pixel,
    FoeArt: sandbox.FoeArt,
    WorldMap: sandbox.WorldMap
  };
  return ENV;
}

/* ------------------------------------------------------------------ *
 *  Shared helpers
 * ------------------------------------------------------------------ */

function plain(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function freshGame() {
  return api().RPG.newGame();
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

function assertItemsOnly(g, itemKeysBefore, label) {
  assert.deepStrictEqual(Object.keys(g.items).sort(), itemKeysBefore,
    label + ': fight must not add or remove item keys');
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

function simulateFight(g, ids, label) {
  const env = api();
  const tag = label || ('simulate ' + ids.join(','));
  const beforeCore = coreState(g);
  const itemKeys = Object.keys(g.items).sort();
  const result = plain(env.AdventureFight.simulate(g, ids.slice()));
  assertFightResult(result, tag);
  assert.deepStrictEqual(coreState(g), beforeCore,
    tag + ': AdventureFight must only mutate hp, mp, items and rng');
  assertItemsOnly(g, itemKeys, tag);
  assertPartyNumbers(g, tag);
  return result;
}

function parseActionOrNull(action) {
  if (typeof action !== 'string') return null;
  if (ACTION_WORDS.has(action)) return { type: action, id: null, ids: null };
  if (/^chest:[^:]+$/.test(action)) {
    return { type: 'chest', id: action.slice(6), ids: null };
  }
  if (action.indexOf('fight:') === 0) {
    const parts = action.split(':');
    if (parts.length !== 3 || !parts[1]) return null;
    const ids = parts[2].split(',');
    if (ids.length < 1 || ids.length > 3) return null;
    for (const id of ids) {
      if (!ENEMY_IDS.includes(id)) return null;
    }
    return { type: 'fight', id: parts[1], ids };
  }
  return null;
}

function parseAction(action, label) {
  const parsed = parseActionOrNull(action);
  assert.ok(parsed, (label || 'action') + ': invalid action string "' + action + '"');
  return parsed;
}

function assertTileString(value, label) {
  assert.equal(typeof value, 'string', label + ': tile must be a string, got ' + typeof value);
  if (BASE_TILES.has(value)) return;
  assert.ok(parseActionOrNull(value), label + ': invalid tile/action string "' + value + '"');
}

function freshForMap(map, flags) {
  const env = api();
  const g = env.RPG.newGame();
  g.map = map;
  g.facing = 'up';
  const spawn = env.WorldMap.spawn(map, 'south');
  if (spawn && typeof spawn === 'object') {
    g.x = spawn.x;
    g.y = spawn.y;
  }
  if (flags) {
    for (const key of Object.keys(flags)) g.flags[key] = flags[key];
  }
  return g;
}

function eventsFor(map, flags, existingG) {
  const env = api();
  const g = existingG || freshForMap(map, flags);
  if (existingG && flags) {
    for (const key of Object.keys(flags)) g.flags[key] = flags[key];
  }
  g.map = map;
  const events = plain(env.WorldMap.events(g));
  assert.ok(Array.isArray(events), map + ': WorldMap.events(g) must return an array');
  return { g, events };
}

function findFightEvent(events, uniqueId) {
  return events.find(function (event) {
    const parsed = parseActionOrNull(event.action);
    return parsed && parsed.type === 'fight' && parsed.id === uniqueId;
  });
}

function northUsable(g) {
  const env = api();
  const events = plain(env.WorldMap.events(g));
  const north = events.find(function (event) { return event.action === 'north'; });
  if (!north) return { usable: false, event: null, tile: null };
  const tile = env.WorldMap.tile(g, north.x, north.y);
  return { usable: tile === 'north', event: north, tile };
}

function crystalUsable(g) {
  const env = api();
  const events = plain(env.WorldMap.events(g));
  const crystal = events.find(function (event) { return event.action === 'crystal'; });
  if (!crystal) return { usable: false, event: null, tile: null };
  const tile = env.WorldMap.tile(g, crystal.x, crystal.y);
  return { usable: tile === 'crystal', event: crystal, tile };
}

/* ------------------------------------------------------------------ *
 *  Tests: load + base state
 * ------------------------------------------------------------------ */

test('required classic scripts exist and load in a browser-like VM shim', function () {
  const missing = SCRIPT_FILES.filter(function (rel) {
    return !fs.existsSync(path.join(ROOT, rel));
  });
  assert.equal(missing.length, 0, 'Missing classic scripts: ' + missing.join(', '));
  const env = api();
  assert.equal(typeof env.sandbox.require, 'undefined', 'modules must be classic browser scripts (no require)');
  assert.equal(typeof env.sandbox.module, 'undefined', 'modules must be classic browser scripts (no module.exports)');
  assert.equal(env.sandbox.window, env.sandbox.window.window);
});

test('RPG.newGame returns the exact mutable starting contract and hero roster', function () {
  const env = api();
  const live = env.RPG.newGame();
  assert.equal(Object.isFrozen(live), false);
  assert.equal(Object.isFrozen(live.items), false);
  assert.equal(Object.isFrozen(live.flags), false);
  assert.equal(Object.isFrozen(live.heroes), false);

  const g = plain(live);
  assert.equal(g.map, 'village');
  assert.equal(g.x, 12);
  assert.equal(g.y, 24);
  assert.equal(g.facing, 'up');
  assert.equal(g.stage, 'arrive');
  assert.deepStrictEqual(g.flags, {});
  assert.equal(g.rng, 12345);
  assert.equal(g.gold, 0);
  assert.equal(g.xp, 0);
  assert.equal(g.level, 1);
  assert.deepStrictEqual(g.items, { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 });

  assert.ok(Array.isArray(g.heroes));
  assert.equal(g.heroes.length, 4);
  g.heroes.forEach(function (hero, index) {
    const base = BASE_HEROES[index];
    assert.equal(hero.id, HERO_IDS[index]);
    assert.equal(hero.name, HERO_NAMES[index]);
    assert.equal(hero.maxHp, base.hp);
    assert.equal(hero.hp, base.hp);
    assert.equal(hero.maxMp, base.mp);
    assert.equal(hero.mp, base.mp);
    assert.equal(hero.str, base.str);
    assert.equal(hero.def, base.def);
    assert.equal(hero.mag, base.mag);
    assert.equal(hero.agi, base.agi);
    if (hero.level !== undefined) assert.equal(hero.level, 1);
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

/* ------------------------------------------------------------------ *
 *  Tests: RPG rules
 * ------------------------------------------------------------------ */

test('RPG.random is a deterministic seeded generator returning floats in [0,1)', function () {
  const env = api();
  const a = env.RPG.newGame();
  const b = env.RPG.newGame();
  const before = plain(a);
  delete before.rng;

  const seqA = [];
  const seqB = [];
  for (let i = 0; i < 400; i++) {
    seqA.push(env.RPG.random(a));
    seqB.push(env.RPG.random(b));
  }
  assert.deepStrictEqual(seqA, seqB, 'same seed must reproduce the same sequence');
  for (const value of seqA) {
    assert.equal(typeof value, 'number');
    assert.ok(Number.isFinite(value));
    assert.ok(value >= 0 && value < 1, 'RPG.random out of range: ' + value);
  }
  assert.ok(new Set(seqA).size > 100, 'RNG should not be constant or tiny-cycle');
  assert.notEqual(a.rng, 12345, 'RPG.random must advance g.rng');
  const after = plain(a);
  delete after.rng;
  assert.deepStrictEqual(after, before, 'RPG.random should only mutate rng state');

  const other = env.RPG.newGame();
  other.rng = 987654321;
  const seqOther = [];
  for (let i = 0; i < 80; i++) seqOther.push(env.RPG.random(other));
  assert.notDeepStrictEqual(seqOther, seqA.slice(0, 80), 'different seeds should diverge');

  a.rng = 777;
  b.rng = 777;
  for (let i = 0; i < 40; i++) assert.equal(env.RPG.random(a), env.RPG.random(b));
});

test('RPG.gain updates xp, gold, level thresholds and hero stats', function () {
  const env = api();
  const g = env.RPG.newGame();
  const rngBefore = g.rng;
  const itemsBefore = plain(g.items);
  const flagsBefore = plain(g.flags);
  const baseStats = plain(g.heroes);

  env.RPG.gain(g, 0, 25);
  assert.equal(g.xp, 0);
  assert.equal(g.gold, 25);
  assert.equal(g.level, 1);

  env.RPG.gain(g, 20, 10);
  assert.equal(g.xp, 20);
  assert.equal(g.gold, 35);
  assert.equal(g.level, 2, '20 cumulative XP should reach level 2');
  let previous = plain(g.heroes);
  let grew = false;
  previous.forEach(function (hero, index) {
    const base = baseStats[index];
    assert.equal(hero.id, base.id);
    for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
      assert.ok(hero[stat] >= base[stat], 'level 2 ' + hero.id + '.' + stat + ' should not decrease');
      if (hero[stat] > base[stat]) grew = true;
    }
    assert.ok(hero.hp >= 0 && hero.hp <= hero.maxHp);
    assert.ok(hero.mp >= 0 && hero.mp <= hero.maxMp);
  });
  assert.ok(grew, 'level 2 should improve at least one hero stat');

  let expectedGold = 35;
  for (let level = 3; level <= 10; level++) {
    const target = LEVEL_XP[level - 1];
    env.RPG.gain(g, target - g.xp, 1);
    expectedGold += 1;
    assert.equal(g.xp, target);
    assert.equal(g.gold, expectedGold);
    assert.equal(g.level, level, target + ' cumulative XP should reach level ' + level);
    const current = plain(g.heroes);
    current.forEach(function (hero, index) {
      for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
        assert.ok(hero[stat] >= previous[index][stat],
          'level ' + level + ' ' + hero.id + '.' + stat + ' should not decrease');
      }
      assert.ok(hero.hp <= hero.maxHp && hero.mp <= hero.maxMp);
    });
    previous = current;
  }

  env.RPG.gain(g, 5000, 100);
  assert.equal(g.xp, 1500 + 5000);
  assert.equal(g.gold, expectedGold + 100);
  assert.equal(g.level, 10, 'level should cap at 10');
  const capStats = plain(g.heroes);
  capStats.forEach(function (hero, index) {
    for (const stat of ['maxHp', 'maxMp', 'str', 'def', 'mag', 'agi']) {
      assert.ok(Number.isFinite(hero[stat]) && Math.floor(hero[stat]) === hero[stat]);
      assert.ok(hero[stat] >= baseStats[index][stat]);
    }
  });

  assert.equal(g.map, 'village');
  assert.equal(g.stage, 'arrive');
  assert.equal(g.rng, rngBefore, 'RPG.gain must not consume RNG');
  assert.deepStrictEqual(plain(g.items), itemsBefore, 'RPG.gain must not change items');
  assert.deepStrictEqual(plain(g.flags), flagsBefore, 'RPG.gain must not change flags');
});

test('RPG.useItem heals an injured hero and decrements the potion stock', function () {
  const env = api();
  const g = env.RPG.newGame();
  const hero = g.heroes[0];
  hero.hp = 5;
  const potionsBefore = g.items.potion;
  const rngBefore = g.rng;
  const result = env.RPG.useItem(g, 'potion', hero.id);
  assert.equal(result.ok, true, 'potion should be usable on an injured hero');
  assert.equal(hero.hp, 35, 'potion should restore 30 HP');
  assert.equal(g.items.potion, potionsBefore - 1, 'potion stock should decrease by one');
  assert.equal(g.rng, rngBefore, 'useItem should leave RNG untouched');
});

test('RPG.rest restores every living hero HP and MP without touching progress', function () {
  const env = api();
  const g = env.RPG.newGame();
  env.RPG.gain(g, 120, 14);
  g.flags.marker = true;
  g.items.potion = 2;
  for (const hero of g.heroes) {
    hero.hp = Math.max(1, Math.floor(hero.maxHp / 3));
    if (hero.maxMp > 0) hero.mp = 0;
  }
  const keep = plain(g);
  env.RPG.rest(g);
  for (const hero of plain(g.heroes)) {
    assert.equal(hero.hp, hero.maxHp, hero.id + ' HP should be full after rest');
    assert.equal(hero.mp, hero.maxMp, hero.id + ' MP should be full after rest');
  }
  assert.equal(g.gold, keep.gold);
  assert.equal(g.xp, keep.xp);
  assert.equal(g.level, keep.level);
  assert.deepStrictEqual(plain(g.items), keep.items);
  assert.deepStrictEqual(plain(g.flags), keep.flags);
  assert.equal(g.rng, keep.rng, 'RPG.rest should not consume RNG');
});

/* ------------------------------------------------------------------ *
 *  Tests: Town overlay
 * ------------------------------------------------------------------ */

test('Town opens, draws and B-cancels menu/inn/temple/smith/shop/tavern without changing progress', function () {
  const env = api();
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
    assert.ok(rec.ctx.ops.length > 0, 'Town.draw ' + kind + ' should paint a panel');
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
    assert.equal(closed, 1, 'Town ' + kind + ' should close via B');
    assert.deepStrictEqual(plain(g), before, 'Town ' + kind + ' open/browse/cancel must not change game progress');
  }
});

/* ------------------------------------------------------------------ *
 *  Tests: Pixel + FoeArt rendering contract
 * ------------------------------------------------------------------ */

test('Pixel.box and Pixel.text draw 8px-advance text inside the 256x240 canvas', function () {
  const env = api();
  const rec = recordingCanvas(256, 240);
  env.Pixel.box(rec.ctx, 10, 20, 64, 32);
  let bounds = opsBounds(rec.ctx.ops);
  assert.ok(bounds.count > 0, 'Pixel.box should draw pixels');
  assertFiniteOps(rec.ctx.ops, 'Pixel.box');
  assert.ok(bounds.minX >= 10 && bounds.minY >= 20 && bounds.maxX <= 74 && bounds.maxY <= 52,
    'Pixel.box drawing escaped its rectangle');

  rec.ctx.ops.length = 0;
  env.Pixel.text(rec.ctx, 'AB', 8, 16, '#ffffff');
  assertFiniteOps(rec.ctx.ops, 'Pixel.text AB');
  assert.ok(rec.ctx.ops.length > 0, 'Pixel.text should draw glyph pixels');
  bounds = opsBounds(rec.ctx.ops);
  assert.ok(bounds.minX >= 8 && bounds.minY >= 16, 'Pixel.text must draw from top-left (x,y)');
  assert.ok(bounds.maxX <= 8 + 16 && bounds.maxY <= 16 + 8, 'Pixel.text must fit an 8x8 cell per character');
  assert.ok(rec.ctx.ops.some(function (op) {
    return op.fillStyle === '#ffffff' && op.op === 'fillRect';
  }), 'Pixel.text should use the requested color');
  assert.ok(rec.ctx.ops.some(function (op) {
    return op.bbox.minX >= 16 && op.bbox.minX < 24;
  }), 'second character should advance by 8px');

  rec.ctx.ops.length = 0;
  env.Pixel.text(rec.ctx, 'A'.repeat(32), 0, 0, '#ffffff');
  assertFiniteOps(rec.ctx.ops, 'Pixel.text 32 columns');
  bounds = opsBounds(rec.ctx.ops);
  assert.ok(bounds.minX >= 0 && bounds.maxX <= 256, '32 columns at 8px should fit 256px wide');
  assert.ok(bounds.minY >= 0 && bounds.maxY <= 8);
});

test('FoeArt draws every enemy id and pose feet-centered within 44x40, with distinct artwork', function () {
  const env = api();
  const x = 128;
  const y = 200;
  const signatures = new Set();
  for (const id of ENEMY_IDS) {
    for (const pose of POSES) {
      const rec = recordingCanvas(256, 240);
      env.FoeArt.draw(rec.ctx, id, x, y, pose, pose === 'idle' ? 0.25 : 0.4);
      assertFiniteOps(rec.ctx.ops, 'FoeArt ' + id + ' ' + pose);
      const bounds = opsBounds(rec.ctx.ops);
      const label = 'FoeArt ' + id + '/' + pose;
      assert.ok(bounds.count > 0, label + ' should draw artwork');
      assert.ok(bounds.width <= 44.01, label + ' width ' + bounds.width + ' exceeds 44px');
      assert.ok(bounds.height <= 40.01, label + ' height ' + bounds.height + ' exceeds 40px');
      assert.ok(bounds.minY >= y - 40.01, label + ' rises above 40px footprint');
      assert.ok(bounds.maxY <= y + 1.01, label + ' extends below the feet anchor');
      // Floating foes bob up by a few pixels and some poses hide their lower hover accent.
      const feetSlack = FLOATING_FOE_IDS.has(id) ? 8.01 : 4.01;
      assert.ok(bounds.maxY >= y - feetSlack, label + ' does not reach the feet anchor');
      const centerX = (bounds.minX + bounds.maxX) / 2;
      assert.ok(Math.abs(centerX - x) <= 8.01, label + ' is not horizontally feet-centered');
      assert.ok(bounds.minX >= x - 30.01 && bounds.maxX <= x + 30.01, label + ' anchor drifted too far');
      if (pose === 'idle') signatures.add(opsFingerprint(rec.ctx.ops));
    }
  }
  assert.ok(signatures.size >= 12, 'expected distinct artwork across enemy ids, got ' + signatures.size);
});

/* ------------------------------------------------------------------ *
 *  Tests: WorldMap contract
 * ------------------------------------------------------------------ */

test('WorldMap exposes valid spawns, exits, walkable tiles and OOB walls for wild and f1..f5', function () {
  const env = api();
  for (const map of MAP_ORDER) {
    const g = env.RPG.newGame();
    g.map = map;
    for (const side of ['south', 'north']) {
      const spawn = plain(env.WorldMap.spawn(map, side));
      assert.ok(spawn && typeof spawn === 'object', map + ': spawn(' + side + ') should return {x,y}');
      assert.ok(Number.isInteger(spawn.x) && Number.isInteger(spawn.y), map + ' spawn coords should be integers');
      assert.ok(spawn.x >= 0 && spawn.y >= 0, map + ' spawn coords should be non-negative');
      const tile = env.WorldMap.tile(g, spawn.x, spawn.y);
      assertTileString(tile, map + ' spawn ' + side);
      assert.ok(WALKABLE_TILES.has(tile),
        map + ' spawn ' + side + ' at (' + spawn.x + ',' + spawn.y + ') should be walkable, got ' + tile);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          assertTileString(env.WorldMap.tile(g, spawn.x + dx, spawn.y + dy),
            map + ' tile near spawn ' + side);
        }
      }
    }
    assert.equal(env.WorldMap.tile(g, -1, -1), 'wall', map + ': negative coordinates should be wall');
    assert.equal(env.WorldMap.tile(g, 9999, 9999), 'wall', map + ': far out-of-bounds should be wall');

    const { events } = eventsFor(map, {}, g);
    assert.ok(events.some(function (e) { return e.action === 'south'; }), map + ' needs a south exit');
    if (map === 'f2' || map === 'f3') {
      assert.ok(!events.some(function (e) { return e.action === 'north'; }),
        map + ' north exit should stay blocked until its gate flag is set');
    }
    const gateFlags = map === 'f2' ? { drain: true } : (map === 'f3' ? { warden: true } : {});
    const exitEvents = eventsFor(map, gateFlags, g).events;
    if (map !== 'f5') {
      assert.ok(exitEvents.some(function (e) { return e.action === 'north'; }),
        map + ' needs a north exit once its gate is open');
    } else {
      assert.ok(!exitEvents.some(function (e) { return e.action === 'north'; }),
        'f5 should not expose a north exit');
    }
  }
});

test('WorldMap events use the exact action grammar, unique flags, and clear chests/fights to floor', function () {
  const env = api();
  const idsSeen = new Set();
  const actionTypes = new Set();
  const perMap = {};
  let chestCount = 0;
  let fightCount = 0;

  for (const map of MAP_ORDER) {
    const data = eventsFor(map, {});
    const g = data.g;
    perMap[map] = [];

    for (const event of data.events) {
      assert.ok(Number.isInteger(event.x) && event.x >= 0, map + ': event x must be a non-negative integer');
      assert.ok(Number.isInteger(event.y) && event.y >= 0, map + ': event y must be a non-negative integer');
      const parsed = parseAction(event.action, map + ' event at ' + event.x + ',' + event.y);
      actionTypes.add(parsed.type);
      const tile = env.WorldMap.tile(g, event.x, event.y);
      assertTileString(tile, map + ' event ' + event.action);

      if (parsed.type === 'chest' || parsed.type === 'fight') {
        assert.ok(!idsSeen.has(parsed.id), 'duplicate uniqueID "' + parsed.id + '" across map events');
        idsSeen.add(parsed.id);
        assert.equal(tile, event.action,
          map + ': unopened ' + event.action + ' tile should return its action string');
        g.flags[parsed.id] = true;
        assert.equal(env.WorldMap.tile(g, event.x, event.y), 'floor',
          map + ': flagged ' + event.action + ' should become floor');
        delete g.flags[parsed.id];
        if (parsed.type === 'chest') chestCount++;
        if (parsed.type === 'fight') fightCount++;
      } else {
        const gated = (map === 'f2' && event.action === 'north') ||
          (map === 'f3' && event.action === 'north') ||
          (map === 'f5' && event.action === 'crystal');
        if (!gated) {
          assert.equal(tile, event.action,
            map + ': ' + event.action + ' tile should return its action string');
        }
      }
      perMap[map].push({ event, parsed });
    }

    const fights = perMap[map].filter(function (entry) { return entry.parsed.type === 'fight'; });
    assert.ok(fights.length >= 1, map + ' should contain at least one marked fight');
    assert.ok(perMap[map].some(function (entry) { return entry.parsed.type === 'south'; }),
      map + ' should expose south exit event');
  }

  assert.ok(fightCount >= 8, 'expected several marked battles across the adventure, got ' + fightCount);
  assert.ok(chestCount >= 4, 'expected chests across the adventure, got ' + chestCount);
  assert.ok(perMap.f1.some(function (entry) { return entry.parsed.type === 'chest'; }), 'f1 should have a chest');
  assert.ok(perMap.f2.some(function (entry) { return entry.parsed.type === 'drain'; }), 'f2 should have a drain action');
  assert.ok(perMap.f4.some(function (entry) { return entry.parsed.type === 'fountain'; }), 'f4 should have a fountain');
  assert.ok(findFightEvent(perMap.f3.map(function (x) { return x.event; }), 'warden'), 'f3 should define fight:warden:...');
  assert.ok(findFightEvent(perMap.f5.map(function (x) { return x.event; }), 'tidekeeper'), 'f5 should define fight:tidekeeper:...');
  for (const optional of ['pet', 'offering', 'shrine']) {
    assert.ok(actionTypes.has(optional), 'WorldMap should expose optional action "' + optional + '"');
  }
});

test('WorldMap blocks f2 north until drain, f3 north until warden, and f5 crystal until tidekeeper', function () {
  const env = api();

  // f2: drain opens the north exit.
  const f2Closed = freshForMap('f2', {});
  const f2Open = freshForMap('f2', { drain: true });
  const f2ClosedEvents = plain(env.WorldMap.events(f2Closed));
  const drain = f2ClosedEvents.find(function (e) { return e.action === 'drain'; });
  assert.ok(drain, 'f2 must expose a drain action');
  assert.equal(env.WorldMap.tile(f2Closed, drain.x, drain.y), 'drain');
  const f2OpenNorth = northUsable(f2Open);
  assert.ok(f2OpenNorth.event, 'f2 must have a north exit once drained');
  assert.equal(f2OpenNorth.tile, 'north');
  const f2ClosedNorth = northUsable(f2Closed);
  assert.equal(f2ClosedNorth.usable, false, 'f2 north must be blocked before flags.drain');
  if (f2ClosedNorth.tile !== null) assertTileString(f2ClosedNorth.tile, 'f2 blocked north');

  // f3: warden opens the north exit; warden fight uses uniqueID warden.
  const f3Closed = freshForMap('f3', {});
  const f3Open = freshForMap('f3', { warden: true });
  const f3ClosedEvents = plain(env.WorldMap.events(f3Closed));
  const warden = findFightEvent(f3ClosedEvents, 'warden');
  assert.ok(warden, 'f3 must define a fight with uniqueID warden');
  const wardenParsed = parseAction(warden.action, 'f3 warden');
  assert.ok(wardenParsed.ids.includes('warden'), 'f3 warden fight should include the warden enemy');
  assert.equal(env.WorldMap.tile(f3Closed, warden.x, warden.y), warden.action);
  assert.equal(env.WorldMap.tile(f3Open, warden.x, warden.y), 'floor',
    'flags.warden should clear the warden fight tile to floor');
  const f3OpenNorth = northUsable(f3Open);
  assert.ok(f3OpenNorth.event, 'f3 must have a north exit once warden is defeated');
  assert.equal(f3OpenNorth.tile, 'north');
  const f3ClosedNorth = northUsable(f3Closed);
  assert.equal(f3ClosedNorth.usable, false, 'f3 north must be blocked before flags.warden');
  if (f3ClosedNorth.tile !== null) assertTileString(f3ClosedNorth.tile, 'f3 blocked north');

  // f5: tidekeeper opens the crystal action; fight uses uniqueID tidekeeper.
  const f5Closed = freshForMap('f5', {});
  const f5Open = freshForMap('f5', { tidekeeper: true });
  const f5ClosedEvents = plain(env.WorldMap.events(f5Closed));
  const tidekeeper = findFightEvent(f5ClosedEvents, 'tidekeeper');
  assert.ok(tidekeeper, 'f5 must define a fight with uniqueID tidekeeper');
  const tideParsed = parseAction(tidekeeper.action, 'f5 tidekeeper');
  assert.ok(tideParsed.ids.includes('tidekeeper'), 'f5 tidekeeper fight should include the tidekeeper enemy');
  assert.equal(env.WorldMap.tile(f5Closed, tidekeeper.x, tidekeeper.y), tidekeeper.action);
  assert.equal(env.WorldMap.tile(f5Open, tidekeeper.x, tidekeeper.y), 'floor',
    'flags.tidekeeper should clear the tidekeeper fight tile to floor');
  const f5OpenCrystal = crystalUsable(f5Open);
  assert.ok(f5OpenCrystal.event, 'f5 must expose a crystal action after tidekeeper');
  assert.equal(f5OpenCrystal.tile, 'crystal');
  const f5ClosedCrystal = crystalUsable(f5Closed);
  assert.equal(f5ClosedCrystal.usable, false, 'f5 crystal must be blocked before flags.tidekeeper');
  if (f5ClosedCrystal.tile !== null) assertTileString(f5ClosedCrystal.tile, 'f5 blocked crystal');
});

test('WorldMap.draw renders every map at fractional positions without mutating state', function () {
  const env = api();
  for (const map of MAP_ORDER) {
    const spawn = plain(env.WorldMap.spawn(map, 'south'));
    const g = freshForMap(map, { drain: true, warden: true, tidekeeper: true });
    const before = plain(g);
    const rec = recordingCanvas(256, 240);
    let t = 0;
    for (const facing of FACINGS) {
      for (const step of [0, 1]) {
        rec.ctx.ops.length = 0;
        env.WorldMap.draw(rec.ctx, g, spawn.x + 0.35, spawn.y - 0.4, facing, step, t);
        t += 0.23;
        assertFiniteOps(rec.ctx.ops, 'WorldMap.draw ' + map);
        assert.ok(rec.ctx.ops.length > 0, 'WorldMap.draw ' + map + ' should paint the scene');
        assert.equal(rec.canvas.width, 256);
        assert.equal(rec.canvas.height, 240);
      }
    }
    assert.deepStrictEqual(plain(g), before, 'WorldMap.draw ' + map + ' must not mutate game state');
  }
});

/* ------------------------------------------------------------------ *
 *  Tests: AdventureFight
 * ------------------------------------------------------------------ */

function driveInteractiveFight(g, ids, maxInputs) {
  const env = api();
  const calls = [];
  const beforeCore = coreState(g);
  const itemKeys = Object.keys(g.items).sort();

  env.AdventureFight.start(g, ids.slice(), function (result) {
    calls.push(plain(result));
  });

  assert.deepStrictEqual(coreState(g), beforeCore,
    'AdventureFight.start must only mutate hp, mp, items and rng');
  assertItemsOnly(g, itemKeys, 'AdventureFight.start');
  assertPartyNumbers(g, 'AdventureFight.start');

  const rec = recordingCanvas(256, 240);
  env.AdventureFight.draw(rec.ctx, 0.1);
  assertFiniteOps(rec.ctx.ops, 'AdventureFight.draw');
  assert.ok(rec.ctx.ops.length > 0, 'AdventureFight.draw should paint the battle screen');
  assert.equal(rec.canvas.width, 256);
  assert.equal(rec.canvas.height, 240);

  const limit = maxInputs || 800;
  for (let i = 0; i < limit && calls.length === 0; i++) {
    env.AdventureFight.input('a');
  }
  assert.equal(calls.length, 1,
    'AdventureFight finish callback was not called after ' + limit + ' A presses for ' + ids.join(','));
  assertFightResult(calls[0], 'interactive ' + ids.join(','));

  env.AdventureFight.draw(rec.ctx, 0.8);
  assertFiniteOps(rec.ctx.ops, 'AdventureFight.draw end');
  assert.deepStrictEqual(coreState(g), beforeCore,
    'AdventureFight must only mutate hp, mp, items and rng through finish');
  assertItemsOnly(g, itemKeys, 'AdventureFight interactive');
  assertPartyNumbers(g, 'AdventureFight interactive');

  const frozen = plain(calls);
  env.AdventureFight.input('a');
  env.AdventureFight.input('b');
  env.AdventureFight.input('start');
  assert.equal(calls.length, 1, 'finish callback must fire exactly once');
  assert.deepStrictEqual(plain(calls), frozen, 'finished fight result must not change on later input');
  return calls[0];
}

test('AdventureFight.start drives a slime victory, paints, and calls finish exactly once with rewards', function () {
  const env = api();
  const g = env.RPG.newGame();
  const result = driveInteractiveFight(g, ['slime'], 800);
  assert.equal(result.status, 'victory');
  assert.ok(result.xp > 0, 'victory over slime should award xp');
  assert.ok(result.gold >= 0);
  // Fight must not have paid itself into persistent progression.
  assert.equal(g.xp, 0, 'AdventureFight must not apply xp directly to g');
  assert.equal(g.gold, 0, 'AdventureFight must not apply gold directly to g');
  assert.equal(g.level, 1);
});

test('AdventureFight.simulate handles every contract enemy id and mutates only hp/mp/items/rng', function () {
  const env = api();
  for (const id of ENEMY_IDS) {
    const g = env.RPG.newGame();
    const result = simulateFight(g, [id], 'enemy ' + id);
    assert.ok(['victory', 'defeat', 'escaped'].includes(result.status));
    // Rewards are meaningful only on victory; result shape was verified by simulateFight.
    if (result.status === 'victory') assert.ok(result.xp > 0, 'victory vs ' + id + ' should award xp');
  }
});

test('defeat returns no rewards and a zero-gold party can recover, rest and retry', function () {
  const env = api();
  const g = env.RPG.newGame();
  g.gold = 0;
  g.items.potion = 0;
  g.items.greater = 0;
  g.items.ether = 0;
  g.items.antidote = 0;
  g.items.leaf = 0;
  for (const hero of g.heroes) {
    hero.hp = 1;
    hero.mp = 0;
  }

  const result = driveInteractiveFight(g, ['warden', 'construct', 'crystal'], 1200);
  assert.equal(result.status, 'defeat');
  assert.equal(result.xp, 0);
  assert.equal(result.gold, 0);
  assert.equal(result.drop, null);
  assert.equal(g.gold, 0, 'defeat must leave gold at zero');
  assert.equal(g.xp, 0, 'defeat must not grant xp');
  assert.equal(g.level, 1);
  for (const hero of plain(g.heroes)) {
    assert.equal(hero.hp, 0, 'defeated party should have zero HP');
  }

  // Caller returns the party to town; recovery must work with zero gold.
  g.map = 'village';
  g.x = 12;
  g.y = 24;
  g.facing = 'up';
  env.RPG.rest(g);
  for (const hero of plain(g.heroes)) {
    assert.equal(hero.hp, hero.maxHp, 'recovered ' + hero.id + ' should have full HP');
    assert.equal(hero.mp, hero.maxMp, 'recovered ' + hero.id + ' should have full MP');
    assert.ok(hero.hp > 0);
  }
  assert.equal(g.gold, 0, 'free recovery must not require gold');
  assert.equal(g.xp, 0);

  const retry = simulateFight(g, ['slime'], 'retry slime after recovery');
  assert.equal(retry.status, 'victory', 'recovered party should be able to win a retry');
});

/* ------------------------------------------------------------------ *
 *  Optional item / gear table checks (only when the modules expose them)
 * ------------------------------------------------------------------ */

test('item and gear data/stats are validated when exposed by the modules', function (t) {
  const env = api();
  const roots = [
    ['RPG', env.RPG],
    ['Town', env.Town],
    ['WorldMap', env.WorldMap],
    ['AdventureFight', env.AdventureFight]
  ];
  const tables = [];
  const seen = new Set();

  function walk(obj, pathPrefix, depth) {
    if (!obj || (typeof obj !== 'object' && typeof obj !== 'function') || depth > 2 || seen.has(obj)) return;
    seen.add(obj);
    let keys = [];
    try { keys = Object.keys(obj); } catch (err) { return; }
    for (const key of keys) {
      if (key === 'prototype' || key === 'constructor') continue;
      let value;
      try { value = obj[key]; } catch (err) { continue; }
      if (!value || typeof value !== 'object') continue;
      const fullPath = pathPrefix + '.' + key;
      if (/item|consum|gear|equip|weapon|armor|access|shop|smith|stock/i.test(key)) {
        tables.push({ path: fullPath, value });
      }
      if (!Array.isArray(value) && depth < 2) walk(value, fullPath, depth + 1);
    }
  }
  for (const [name, obj] of roots) walk(obj, name, 0);

  function entriesOf(value) {
    if (Array.isArray(value)) return value.map(function (v, i) { return [String(i), v]; });
    if (value && typeof value === 'object') {
      return Object.keys(value).map(function (k) { return [k, value[k]]; });
    }
    return [];
  }

  const validatedItems = new Set();
  const validatedGear = new Set();
  let gearRecords = 0;
  let itemRecords = 0;

  function numericField(record, keys) {
    const found = [];
    if (!record || typeof record !== 'object') return found;
    for (const key of keys) {
      if (typeof record[key] === 'number' && Number.isFinite(record[key])) {
        found.push({ field: key, value: record[key] });
      }
    }
    if (record.effect && typeof record.effect === 'object') {
      for (const key of keys) {
        if (typeof record.effect[key] === 'number' && Number.isFinite(record.effect[key])) {
          found.push({ field: 'effect.' + key, value: record.effect[key] });
        }
      }
    }
    return found;
  }

  for (const table of tables) {
    const entries = entriesOf(table.value);
    const isItemPath = /item|consum/i.test(table.path);
    const isGearPath = /gear|equip|weapon|armor|access/i.test(table.path);
    const knownEntries = entries.filter(function (entry) { return ITEM_KEYS.includes(entry[0]); });
    const hasGearShape = entries.some(function (entry) {
      const rec = entry[1];
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
      if (rec.stats && typeof rec.stats === 'object') return true;
      return ['str', 'def', 'mag', 'agi', 'slot'].some(function (key) {
        return Object.prototype.hasOwnProperty.call(rec, key);
      });
    });

    if (knownEntries.length > 0) {
      if (isItemPath && !/shop|smith|stock/i.test(table.path) && knownEntries.length >= 2) {
        for (const key of ITEM_KEYS) {
          assert.ok(entries.some(function (entry) { return entry[0] === key; }),
            table.path + ' is missing item record "' + key + '"');
        }
      }
      for (const [key, record] of knownEntries) {
        validatedItems.add(key);
        itemRecords++;
        if (typeof record === 'number') {
          if (key === 'potion') assert.equal(record, 30, table.path + '.potion should heal 30 HP');
          if (key === 'greater') assert.equal(record, 100, table.path + '.greater should heal 100 HP');
          if (key === 'ether') assert.equal(record, 15, table.path + '.ether should restore 15 MP');
        } else if (record && typeof record === 'object') {
          if (key === 'potion' || key === 'greater') {
            const expected = key === 'potion' ? 30 : 100;
            const candidates = numericField(record, ['hp', 'heal', 'restoreHp', 'hpHeal', 'amount', 'value', 'power', 'effect']);
            for (const candidate of candidates) {
              assert.equal(candidate.value, expected,
                table.path + '.' + key + '.' + candidate.field + ' should heal ' + expected + ' HP');
            }
          } else if (key === 'ether') {
            const candidates = numericField(record, ['mp', 'mana', 'restoreMp', 'mpHeal', 'amount', 'value', 'power', 'effect']);
            for (const candidate of candidates) {
              assert.equal(candidate.value, 15,
                table.path + '.' + key + '.' + candidate.field + ' should restore 15 MP');
            }
          }
          for (const priceKey of ['price', 'cost', 'gold']) {
            if (typeof record[priceKey] === 'number') {
              assert.ok(Number.isFinite(record[priceKey]) && record[priceKey] >= 0,
                table.path + '.' + key + '.' + priceKey + ' should be a non-negative number');
            }
          }
        }
      }
    }

    if (isGearPath || hasGearShape) {
      for (const [key, rawRecord] of entries) {
        if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) continue;
        const stats = (rawRecord.stats && typeof rawRecord.stats === 'object') ? rawRecord.stats : rawRecord;
        const statKeys = ['str', 'def', 'mag', 'agi', 'hp', 'mp', 'maxHp', 'maxMp', 'attack', 'defense', 'speed', 'luck'];
        const presentStats = statKeys.filter(function (stat) {
          return typeof stats[stat] === 'number';
        });
        const hasSlot = typeof rawRecord.slot === 'string' && rawRecord.slot.length > 0;
        if (!presentStats.length && !hasSlot) continue;
        gearRecords++;
        validatedGear.add(table.path + '.' + key);
        if (hasSlot) assert.ok(!/[^a-z]/i.test(rawRecord.slot) || rawRecord.slot.length > 0);
        for (const stat of presentStats) {
          assert.ok(Number.isFinite(stats[stat]) && Math.floor(stats[stat]) === stats[stat],
            table.path + '.' + key + '.' + stat + ' should be an integer gear stat');
        }
        if (rawRecord.name !== undefined) assert.equal(typeof rawRecord.name, 'string');
        for (const priceKey of ['price', 'cost', 'gold']) {
          if (typeof rawRecord[priceKey] === 'number') {
            assert.ok(Number.isFinite(rawRecord[priceKey]) && rawRecord[priceKey] >= 0,
              table.path + '.' + key + '.' + priceKey + ' should be a non-negative number');
          }
        }
      }
    }
  }

  if (itemRecords === 0 && gearRecords === 0) {
    t.diagnostic('No public item/gear tables exposed; skipping optional data-stat checks.');
    return;
  }
  t.diagnostic('Validated item records: ' + itemRecords + ' (' + Array.from(validatedItems).join(',') + ')');
  t.diagnostic('Validated gear records: ' + gearRecords + ' from ' + validatedGear.size + ' ids');
});

/* ------------------------------------------------------------------ *
 *  Full campaign simulation
 * ------------------------------------------------------------------ */

function usePotionsBetweenFights(g, nextIds, report) {
  const env = api();
  const boss = nextIds.some(function (id) { return id === 'warden' || id === 'tidekeeper'; });
  const targetRatio = boss ? 0.9 : 0.65;

  // Revive fallen heroes with a Phoenix Leaf when needed.
  for (const hero of g.heroes) {
    if (hero.hp <= 0 && g.items.leaf > 0) {
      const revived = env.RPG.useItem(g, 'leaf', hero.id);
      if (revived && revived.ok) report.leafUses++;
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
        if (result && result.ok) {
          report.potionUses++;
          used = true;
          break;
        }
      }
      if ((hero.hp / hero.maxHp) < 0.35 && g.items.greater > 0 && missing >= 32) {
        const result = env.RPG.useItem(g, 'greater', hero.id);
        if (result && result.ok) {
          report.greaterUses++;
          used = true;
          break;
        }
      }
    }
    if (!used) break;
  }
}

function simulateCampaign() {
  const env = api();
  const RPG = env.RPG;
  const WorldMap = env.WorldMap;
  const g = RPG.newGame();
  const initial = plain(g);

  const report = {
    mapsVisited: [],
    fights: [],
    bosses: {},
    chestsOpened: 0,
    potionUses: 0,
    greaterUses: 0,
    leafUses: 0,
    fountainUsed: false,
    fountainMap: null,
    drainUsed: false,
    crystalRestored: false,
    optionalSeen: [],
    otherDrops: [],
    stageFlow: [g.stage]
  };

  // Leave the village after accepting Elder Maren's request.
  g.stage = 'accepted';
  report.stageFlow.push(g.stage);

  let fightsSoFar = 0;

  for (const map of MAP_ORDER) {
    g.map = map;
    const spawn = plain(WorldMap.spawn(map, 'south'));
    g.x = spawn.x;
    g.y = spawn.y;
    g.facing = 'up';

    const events = plain(WorldMap.events(g));
    if (map === 'f5') {
      assert.ok(!events.some(function (event) { return event.action === 'crystal'; }),
        'f5 crystal must stay blocked until the tidekeeper is defeated');
    }
    const actives = events
      .filter(function (event) { return event.action !== 'south' && event.action !== 'north'; })
      .slice()
      .sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });

    let crystalEvent = null;

    for (const event of actives) {
      const parsed = parseAction(event.action, 'campaign ' + map);
      const tile = WorldMap.tile(g, event.x, event.y);
      assertTileString(tile, 'campaign ' + map + ' ' + event.action);

      if (parsed.type === 'fight') {
        if (g.flags[parsed.id]) continue;
        assert.equal(tile, event.action,
          map + ': event ' + event.action + ' should be interactable before victory');
        if (fightsSoFar > 0) usePotionsBetweenFights(g, parsed.ids, report);
        assertPartyNumbers(g, 'before ' + parsed.id + ' on ' + map);

        const result = simulateFight(g, parsed.ids, map + ' ' + parsed.id + ' [' + parsed.ids.join(',') + ']');
        assert.equal(result.status, 'victory',
          'campaign battle ' + parsed.id + ' on ' + map + ' ended in ' + result.status);

        const levelBefore = g.level;
        const xpBefore = g.xp;
        const goldBefore = g.gold;
        RPG.gain(g, result.xp, result.gold);
        assert.equal(g.xp, xpBefore + result.xp, 'RPG.gain should add fight xp once');
        assert.equal(g.gold, goldBefore + result.gold, 'RPG.gain should add fight gold once');
        if (result.drop) {
          if (Object.prototype.hasOwnProperty.call(g.items, result.drop)) {
            g.items[result.drop] += 1;
          } else {
            report.otherDrops.push({ fight: parsed.id, drop: result.drop });
          }
        }

        g.flags[parsed.id] = true;
        assert.equal(WorldMap.tile(g, event.x, event.y), 'floor',
          map + ': defeated fight ' + parsed.id + ' should become floor');

        const info = {
          map,
          id: parsed.id,
          ids: parsed.ids.slice(),
          status: result.status,
          xp: result.xp,
          gold: result.gold,
          drop: result.drop,
          levelBefore,
          levelAfter: g.level,
          party: plain(g.heroes).map(function (hero) {
            return {
              id: hero.id, hp: hero.hp, maxHp: hero.maxHp,
              mp: hero.mp, maxMp: hero.maxMp,
              level: hero.level === undefined ? null : hero.level
            };
          })
        };
        report.fights.push(info);
        if (parsed.id === 'warden' || parsed.id === 'tidekeeper') report.bosses[parsed.id] = info;
        fightsSoFar++;
      } else if (parsed.type === 'chest') {
        if (!g.flags[parsed.id]) {
          g.flags[parsed.id] = true;
          report.chestsOpened++;
          assert.equal(WorldMap.tile(g, event.x, event.y), 'floor',
            map + ': opened chest ' + parsed.id + ' should become floor');
        }
      } else if (parsed.type === 'drain') {
        if (!g.flags.drain) {
          g.flags.drain = true;
          report.drainUsed = true;
        }
      } else if (parsed.type === 'fountain') {
        if (!report.fountainUsed) {
          RPG.rest(g);
          for (const hero of plain(g.heroes)) {
            assert.equal(hero.hp, hero.maxHp, 'f4 fountain should restore ' + hero.id + ' HP');
            assert.equal(hero.mp, hero.maxMp, 'f4 fountain should restore ' + hero.id + ' MP');
          }
          report.fountainUsed = true;
          report.fountainMap = map;
        }
      } else if (parsed.type === 'crystal') {
        crystalEvent = crystalEvent || event;
        if (!g.flags.tidekeeper) {
          assert.notEqual(tile, 'crystal', 'crystal must be blocked before tidekeeper in campaign');
        }
      } else if (parsed.type === 'pet' || parsed.type === 'offering' || parsed.type === 'shrine') {
        report.optionalSeen.push({ map, action: parsed.type, x: event.x, y: event.y });
      }
    }

    if (map === 'f5') {
      assert.ok(g.flags.tidekeeper, 'f5 crystal requires defeating the tidekeeper');
      if (!crystalEvent) {
        const postEvents = plain(WorldMap.events(g));
        crystalEvent = postEvents.find(function (event) { return event.action === 'crystal'; }) || null;
      }
      assert.ok(crystalEvent, 'f5 campaign must find the crystal action after defeating the tidekeeper');
      assert.equal(WorldMap.tile(g, crystalEvent.x, crystalEvent.y), 'crystal',
        'f5 crystal should be usable after tidekeeper is defeated');
      report.crystalRestored = true;
      g.stage = 'return';
      report.stageFlow.push(g.stage);
    } else {
      const north = northUsable(g);
      assert.ok(north.event, map + ': north exit must exist to continue the campaign');
      assert.equal(north.usable, true, map + ': north exit must be open before leaving');
      report.mapsVisited.push(map);
    }
  }

  // Return to Driftwood, report to the elder, and finish in the restored world.
  g.map = 'village';
  g.x = 12;
  g.y = 24;
  g.facing = 'up';
  g.stage = 'done';
  report.stageFlow.push(g.stage);

  const final = plain(g);
  return { initial, report, final };
}

test('full campaign simulation defeats every marked battle, levels, uses the fountain, and restores the crystal', function (t) {
  const sim = simulateCampaign();
  const report = sim.report;
  const g = sim.final;

  assert.ok(report.fights.length >= 8, 'campaign should include all marked battles');
  assert.ok(report.bosses.warden, 'campaign must include the warden boss fight');
  assert.ok(report.bosses.tidekeeper, 'campaign must include the tidekeeper boss fight');
  assert.equal(report.bosses.warden.status, 'victory');
  assert.equal(report.bosses.tidekeeper.status, 'victory');
  assert.equal(report.bosses.warden.map, 'f3');
  assert.equal(report.bosses.tidekeeper.map, 'f5');

  assert.deepStrictEqual(report.stageFlow, ['arrive', 'accepted', 'return', 'done']);
  assert.equal(report.crystalRestored, true);
  assert.equal(report.fountainUsed, true, 'campaign should use the f4 fountain once');
  assert.equal(report.fountainMap, 'f4');
  assert.equal(g.flags.drain, true);
  assert.equal(g.flags.warden, true);
  assert.equal(g.flags.tidekeeper, true);
  assert.equal(g.level > 1 && g.level <= 10, true, 'campaign should level heroes and respect the level cap');
  assert.ok(g.xp > 0 && g.gold > 0);
  assert.equal(sim.initial.level, 1);
  assert.equal(g.map, 'village');
  assert.equal(g.stage, 'done');
  assert.ok(report.fights.every(function (fight) { return fight.status === 'victory'; }));

  t.diagnostic('Campaign battles: ' + report.fights.length +
    ', chests opened: ' + report.chestsOpened +
    ', potions between fights: ' + report.potionUses +
    ', greater potions: ' + report.greaterUses +
    ', leaves: ' + report.leafUses);
  t.diagnostic('Fountain rest: ' + (report.fountainUsed ? 'used once on ' + report.fountainMap : 'not used'));
  t.diagnostic('Final level: ' + g.level + ', XP: ' + g.xp + ', gold: ' + g.gold +
    ', items: ' + JSON.stringify(g.items));
  for (const hero of g.heroes) {
    t.diagnostic('Final ' + hero.name + ' (' + hero.id + '): HP ' + hero.hp + '/' + hero.maxHp +
      ', MP ' + hero.mp + '/' + hero.maxMp +
      (hero.level !== undefined ? ', level ' + hero.level : ''));
  }
  for (const bossId of ['warden', 'tidekeeper']) {
    const boss = report.bosses[bossId];
    t.diagnostic('Boss ' + bossId + ': ' + boss.status +
      ', enemies [' + boss.ids.join(',') + ']' +
      ', xp +' + boss.xp + ', gold +' + boss.gold + ', drop ' + boss.drop +
      ', level ' + boss.levelBefore + '->' + boss.levelAfter +
      ', party HP ' + boss.party.map(function (h) { return h.hp + '/' + h.maxHp; }).join(' '));
  }
  t.diagnostic('Stage flow: ' + report.stageFlow.join(' -> '));
});

test('full campaign rerun is deterministic from a fresh newGame', function () {
  const first = simulateCampaign();
  const second = simulateCampaign();
  assert.deepStrictEqual(second.initial, first.initial, 'newGame initial state should be identical');
  assert.deepStrictEqual(second.final, first.final, 'final campaign state (including RNG) should be identical');
  assert.deepStrictEqual(second.report, first.report, 'campaign fight log and boss results should be identical');
});
