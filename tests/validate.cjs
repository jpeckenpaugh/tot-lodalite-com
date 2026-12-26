#!/usr/bin/env node
/* Content validation checks for the Driftwood campaign, the alternate pass
   campaign and the intentionally malformed fixture tests/invalid.json.

   Run with: node tests/validate.cjs */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;

function loadScript(rel) {
  const file = path.join(ROOT, rel);
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: rel });
}

loadScript('field/atlas.js');
loadScript('field/validation.js');

const Atlas = globalThis.Atlas;
const IslandValidation = globalThis.IslandValidation;
const validate = IslandValidation && IslandValidation.validate;

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
  passed++;
}

function loadCampaign(name) {
  const dir = path.join(ROOT, 'content', name);
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const catalogFile = path.resolve(dir, manifest.catalog || '../catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  const maps = {};
  for (const id of manifest.maps) {
    maps[id] = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'));
  }
  return { manifest, maps, catalog };
}

function baseState(mapId) {
  return { map: mapId, flags: {}, items: {}, won: {}, level: 1, stage: 'arrive' };
}

function exerciseCampaign(label, book) {
  globalThis.Book = book;
  let result;
  try {
    result = validate(book);
  } catch (err) {
    throw new Error('FAIL: ' + label + ' did not validate:\n' + (err && err.stack ? err.stack : err));
  }
  check(result === true, label + ': validate returns true synchronously');
  check(typeof result.then !== 'function', label + ': validate does not return a promise');

  const manifest = book.manifest;
  check(manifest && typeof manifest.id === 'string' && manifest.id.length > 0,
    label + ': manifest has an id');
  check(Array.isArray(manifest.maps) && manifest.maps.length > 0,
    label + ': manifest lists maps');
  for (const id of manifest.maps) {
    check(book.maps[id] && book.maps[id].id === id,
      label + ': map ' + id + ' matches its manifest id');
    const map = book.maps[id];
    for (const name of Object.keys(map.spawns || {})) {
      const pt = Atlas.spawn(id, name);
      check(!!pt, label + ': spawn ' + id + '/' + name + ' resolves through Atlas.spawn');
      const tile = Atlas.tile(baseState(id), pt.x, pt.y);
      check(tile && tile.walk === true,
        label + ': spawn ' + id + '/' + name + ' is walkable through Atlas.tile');
    }
    for (const b of map.buildings || []) {
      const auto = 'return-' + b.id;
      const pt = Atlas.spawn(id, auto);
      check(!!pt, label + ': auto return ' + id + '/' + auto + ' resolves through Atlas.spawn');
      const tile = Atlas.tile(baseState(id), pt.x, pt.y);
      check(tile && tile.walk === true,
        label + ': auto return ' + id + '/' + auto + ' is walkable through Atlas.tile');
    }
  }
  const spawnRefs = [
    ['entry', manifest.entry],
    ['recovery', manifest.recovery]
  ];
  if (manifest.legacy && manifest.legacy.wild !== undefined) {
    spawnRefs.push(['legacy.wild', manifest.legacy.wild]);
  }
  for (const [name, ref] of spawnRefs) {
    check(ref && typeof ref.map === 'string' && typeof ref.spawn === 'string',
      label + ': ' + name + ' has map and spawn');
    const pt = Atlas.spawn(ref.map, ref.spawn);
    check(!!pt, label + ': ' + name + ' resolves through Atlas.spawn');
    const tile = Atlas.tile(baseState(ref.map), pt.x, pt.y);
    check(tile && tile.walk === true, label + ': ' + name + ' is walkable through Atlas.tile');
  }
  return result;
}

check(typeof validate === 'function', 'IslandValidation.validate is a function');
check(typeof IslandValidation.registerArt === 'function', 'IslandValidation.registerArt is available');

const campaignDirs = ['driftwood', 'pass'];
if (fs.existsSync(path.join(ROOT, 'content', 'stonehaven', 'manifest.json'))) {
  campaignDirs.push('stonehaven');
}
for (const name of campaignDirs) {
  let book;
  try {
    book = loadCampaign(name);
  } catch (err) {
    throw new Error('FAIL: could not load content/' + name + ': ' + (err && err.message ? err.message : err));
  }
  exerciseCampaign(name, book);
}

/* Deliberately malformed fixture: must throw synchronously with file + record diagnostics. */
const invalidFile = path.join(ROOT, 'tests', 'invalid.json');
const invalidBook = JSON.parse(fs.readFileSync(invalidFile, 'utf8'));
let invalidError = null;
try {
  validate(invalidBook);
} catch (err) {
  invalidError = err;
}
check(!!invalidError, 'tests/invalid.json throws');
check(typeof invalidError.message === 'string' && invalidError.message.length > 0,
  'invalid fixture error has a message');

const msg = invalidError.message;
const expected = [
  'tests/invalid.json',
  'manifest',
  'map "island"',
  'event "dup"',
  'bogus_art',
  'unknown effect "teleport"',
  'not_an_item',
  'dragon',
  'missing_map',
  'duplicate event/building id "dup"',
  'spawn "nowhere"'
];
for (const part of expected) {
  check(msg.includes(part), 'invalid fixture diagnostic includes "' + part + '"');
}
check(msg.split('\n').length > 10, 'invalid fixture reports many actionable errors with file + record');
check(/tests\/invalid\.json: map "island":/.test(msg),
  'invalid fixture diagnostics combine file and record id');

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeFeaturesBook() {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'catalog.json'), 'utf8'));
  const openTown = [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................'
  ];
  const roomRows = [
    '............',
    '............',
    '............',
    '............',
    '............',
    '............',
    '............',
    '............',
    '............',
    '............'
  ];
  return {
    manifest: {
      id: 'features',
      entry: { map: 'town', spawn: 'start' },
      recovery: { map: 'town', spawn: 'start' },
      maps: ['town', 'room'],
      catalog: '../catalog.json',
      questItems: [],
      objectives: [{ when: {}, text: 'Explore the test town.' }],
      lightFlag: 'lit',
      legacy: {}
    },
    catalog: cloneJson(catalog),
    maps: {
      town: {
        id: 'town',
        profile: 'village',
        theme: 'village',
        rows: openTown,
        tiles: {
          '.': { art: 'grass', walk: true },
          '#': { art: 'wall', walk: false }
        },
        spawns: {
          start: { x: 1, y: 1, facing: 'down' }
        },
        templates: {
          house: { art: 'cottage' },
          gate: { art: 'gate', w: 5, h: 4, door: { x: 2, y: 3, art: 'gate' } }
        },
        buildings: [
          {
            id: 'inn',
            template: 'house',
            x: 3,
            y: 2,
            style: 'inn',
            roof: '#b5533c',
            walls: 'stone',
            sign: 'inn',
            cases: [{ effects: [{ say: 'Welcome to the inn.' }] }]
          },
          {
            id: 'gate',
            template: 'gate',
            x: 10,
            y: 2,
            style: 'gate',
            roof: '#b5533c',
            walls: 'timber',
            sign: 'gate',
            cases: [{ effects: [{ say: 'The town gate stands open.' }] }]
          }
        ],
        events: [
          {
            id: 'prop-table',
            x: 9,
            y: 3,
            art: 'prop',
            prop: 'table',
            cases: [{ effects: [{ say: 'A sturdy table.' }] }]
          },
          {
            id: 'npc-guard',
            x: 1,
            y: 4,
            art: 'npc',
            name: 'Gate Guard',
            style: 'guard',
            motion: { kind: 'patrol', points: [{ x: 1, y: 5 }, { x: 2, y: 5 }] },
            cases: [{ effects: [{ say: 'Halt.' }] }]
          },
          {
            id: 'npc-merchant',
            x: 2,
            y: 8,
            art: 'npc',
            name: 'Merchant',
            style: 'merchant',
            motion: { kind: 'wander', radius: 2 },
            business: {
              stock: [
                { id: 'potion', price: 12 },
                { id: 'iron_sword', price: 100 }
              ],
              cost: 5,
              rumors: [['SAFE ROADS', 'The southern road is quiet this season.']]
            },
            cases: [{ effects: [{ service: 'shop' }] }]
          }
        ],
        overlays: [],
        encounters: { chance: 0, groups: [] }
      },
      room: {
        id: 'room',
        profile: 'local',
        theme: 'wild',
        rows: roomRows,
        tiles: {
          '.': { art: 'floor', walk: true },
          '#': { art: 'wall', walk: false }
        },
        spawns: {
          south: { x: 6, y: 8, facing: 'up' }
        },
        events: [
          {
            id: 'room-wardrobe',
            x: 2,
            y: 2,
            art: 'prop',
            prop: 'wardrobe',
            cases: [{ effects: [{ say: 'Winter coats line the wardrobe.' }] }]
          },
          {
            id: 'room-child',
            x: 5,
            y: 2,
            art: 'npc',
            name: 'Child',
            style: 'child',
            motion: { kind: 'seated' },
            cases: [{ effects: [{ say: 'I am reading.' }] }]
          },
          {
            id: 'room-sign',
            x: 8,
            y: 2,
            art: 'sign',
            cases: [{ effects: [{ say: 'Room rules.' }] }]
          }
        ],
        buildings: [],
        templates: {},
        overlays: [],
        encounters: { chance: 0, groups: [] }
      }
    }
  };
}

const featuresBook = makeFeaturesBook();
globalThis.Book = featuresBook;
let featuresResult;
try {
  featuresResult = validate(featuresBook);
} catch (err) {
  throw new Error('FAIL: new town/prop/npc/business fixture did not validate:\n' + (err && err.stack ? err.stack : err));
}
check(featuresResult === true, 'new town/prop/npc/business fixture validates');
check(Atlas.spawn('town', 'return-inn') && Atlas.spawn('town', 'return-inn').x === 5 && Atlas.spawn('town', 'return-inn').y === 6,
  'default 5x4 door 2,3 resolves auto return spawn through Atlas');

const badFeatures = cloneJson(featuresBook);
const badTown = badFeatures.maps.town;
badTown.templates.house.art = 'tower';
const badInn = badTown.buildings.find(function (b) { return b.id === 'inn'; });
badInn.style = 'castle';
badInn.roof = 'gambrel';
badInn.walls = 'glass';
badInn.sign = 'fortress';
const badTable = badTown.events.find(function (e) { return e.id === 'prop-table'; });
badTable.prop = 'sofa';
badTable.business = { cost: 1 };
const badGuard = badTown.events.find(function (e) { return e.id === 'npc-guard'; });
badGuard.style = 'wizard';
const badMerchant = badTown.events.find(function (e) { return e.id === 'npc-merchant'; });
badMerchant.business.stock[0].id = 'super_potion';
badMerchant.business.stock[1].price = -5;
badMerchant.business.cost = -2;
badMerchant.business.rumors[0][1] = '';
badMerchant.business.rumors.push(['missing text']);
function addBadEvent(ev) {
  ev.cases = [{ effects: [{ say: 'Bad event.' }] }];
  badTown.events.push(ev);
}
addBadEvent({ id: 'prop-missing', x: 9, y: 4, art: 'prop' });
addBadEvent({
  id: 'npc-motion-bad',
  x: 1,
  y: 9,
  art: 'npc',
  style: 'guard',
  motion: { kind: 'patrol', points: [{ x: 99, y: 0 }, { x: 1, y: 10 }] }
});
addBadEvent({
  id: 'npc-wander-bad',
  x: 1,
  y: 9,
  art: 'npc',
  style: 'cat',
  motion: { kind: 'wander', radius: 20 }
});
addBadEvent({
  id: 'npc-kind-bad',
  x: 2,
  y: 9,
  art: 'npc',
  style: 'dog',
  motion: { kind: 'dance' }
});
addBadEvent({
  id: 'npc-business-bad',
  x: 3,
  y: 9,
  art: 'npc',
  style: 'merchant',
  business: 'open'
});
addBadEvent({
  id: 'npc-motion-type',
  x: 4,
  y: 9,
  art: 'npc',
  style: 'guard',
  motion: 'wander'
});

let badFeaturesError = null;
try {
  validate(badFeatures);
} catch (err) {
  badFeaturesError = err;
}
check(!!badFeaturesError, 'malformed town/prop/npc/business fixture throws');
const badMsg = badFeaturesError ? badFeaturesError.message : '';
const badExpected = [
  'template "house"',
  'unknown village building art "tower"',
  'building "inn"',
  'style "castle"',
  'roof must be a hex color',
  'walls must be "stone" or "timber"',
  'sign must be a known style name',
  'event "prop-table"',
  'unknown prop "sofa"',
  'business is only valid on art "npc" events',
  'event "prop-missing"',
  'prop must be a non-empty prop id',
  'event "npc-guard"',
  'unknown npc style "wizard"',
  'event "npc-merchant"',
  'unknown stock id "super_potion"',
  'stock price must be a non-negative integer',
  'business.cost must be a non-negative integer',
  'rumor text must be a non-empty string',
  'rumor must be a [title, text] pair',
  'event "npc-motion-bad"',
  'motion point (99,0) is out of bounds',
  'event "npc-wander-bad"',
  'motion.radius 20',
  'event "npc-kind-bad"',
  'motion.kind "dance"',
  'event "npc-business-bad"',
  'business must be an object',
  'event "npc-motion-type"',
  'motion must be an object'
];
for (const part of badExpected) {
  check(badMsg.includes(part), 'malformed new records diagnostic includes "' + part + '"');
}
check(/content\/features\/town\.json: map "town"/.test(badMsg),
  'malformed new records diagnostics include source file and map record');

/* Presentation mid-fight beats are optional; provided beats and lines stay strict. */
const noBeatsBook = cloneJson(featuresBook);
delete noBeatsBook.catalog.enemies.warden.presentation.beats;
let noBeatsResult;
try {
  noBeatsResult = validate(noBeatsBook);
} catch (err) {
  throw new Error('FAIL: presentation without beats did not validate:\n' + (err && err.stack ? err.stack : err));
}
check(noBeatsResult === true, 'presentation without beats validates');

const emptyBeatsBook = cloneJson(featuresBook);
emptyBeatsBook.catalog.enemies.warden.presentation.beats = {};
let emptyBeatsResult;
try {
  emptyBeatsResult = validate(emptyBeatsBook);
} catch (err) {
  throw new Error('FAIL: presentation with empty beats did not validate:\n' + (err && err.stack ? err.stack : err));
}
check(emptyBeatsResult === true, 'presentation with empty beats validates');

const badPresentationBook = cloneJson(featuresBook);
const badPresentation = badPresentationBook.catalog.enemies.warden.presentation;
badPresentation.style = 'stone';
badPresentation.intro = [
  { speaker: 'ghost', text: 'Boo.' },
  { speaker: 'aldric', text: '   ' },
  'malformed line',
  { speaker: 'warden', text: 'Hold.', extra: true }
];
badPresentation.beats = {
  guard: [{ speaker: 'nobody', text: '' }, 42],
  bogus: [{ speaker: 'aldric', text: 'Should not be here.' }]
};
let badPresentationError = null;
try {
  validate(badPresentationBook);
} catch (err) {
  badPresentationError = err;
}
check(!!badPresentationError, 'malformed presentation throws');
const presMsg = badPresentationError ? badPresentationError.message : '';
const presExpected = [
  'content/catalog.json: enemy "warden" presentation',
  'presentation.style: style must be "iron" or "tide"',
  'presentation.intro[0]: unknown speaker "ghost"',
  'presentation.intro[1]: text must be a non-empty string',
  'presentation.intro[2]: must be an object { speaker, text }',
  'presentation.intro[3]: unknown field "extra"',
  'presentation.beats: unknown beat "bogus"',
  'presentation.beats.guard[0]: unknown speaker "nobody"',
  'presentation.beats.guard[1]: must be an object { speaker, text }'
];
for (const part of presExpected) {
  check(presMsg.includes(part), 'malformed presentation diagnostic includes "' + part + '"');
}

/* Catalog artwork, damage thresholds, effects, references and transitions. */
const badCatalogBook = cloneJson(featuresBook);
const wardenArt = badCatalogBook.catalog.enemies.warden.artwork;
wardenArt.sprite = 'ghost_sprite';
wardenArt.width = 90;
wardenArt.height = 70;
wardenArt.damageStates = [50, 75, 25];
wardenArt.extra = true;
const slimeArt = badCatalogBook.catalog.enemies.slime.artwork;
slimeArt.width = 0;
slimeArt.damageStates = [50];
const wardenFx = badCatalogBook.catalog.enemies.warden.effects;
wardenFx.death = 'explode';
wardenFx.deathDuration = 1;
wardenFx.entrance = 'teleport';
wardenFx.hit = 'spark';
wardenFx.trail = true;
const slimeFx = badCatalogBook.catalog.enemies.slime.effects;
slimeFx.death = 'ash';
slimeFx.entrance = 'mosaic';
let badCatalogError = null;
try {
  validate(badCatalogBook);
} catch (err) {
  badCatalogError = err;
}
check(!!badCatalogError, 'malformed catalog artwork/effects fixture throws');
const catMsg = badCatalogError ? badCatalogError.message : '';
const catExpected = [
  'content/catalog.json: enemy "warden" artwork.sprite',
  'refers to unknown sprite "ghost_sprite"',
  'enemy "warden" artwork.width',
  'width must be 88 for "warden"',
  'enemy "warden" artwork.height',
  'height must be 80 for "warden"',
  'enemy "warden" artwork.damageStates[1]',
  'thresholds must be strictly descending',
  'must be [75, 50, 25] for "warden"',
  'unknown field "extra"',
  'enemy "slime" artwork.width',
  'width must be a positive integer',
  'enemy "slime" artwork.damageStates',
  'must be [] for ordinary enemies',
  'enemy "warden" effects.death',
  'unknown death effect "explode"',
  'enemy "warden" effects.deathDuration',
  'must be 4.5 for "warden"',
  'enemy "warden" effects.entrance',
  'unknown entrance transition "teleport"',
  'enemy "warden" effects.hit',
  'unknown hit effect "spark"',
  'unknown field "trail"',
  'enemy "slime" effects.death',
  'must be "liquid" for "slime"',
  'enemy "slime" effects.deathDuration',
  'must be 1.5 seconds for "ash" death effect',
  'enemy "slime" effects.entrance',
  'must be "blinds" for "slime"'
];
for (const part of catExpected) {
  check(catMsg.includes(part), 'malformed catalog diagnostic includes "' + part + '"');
}

const badTransitionsBook = cloneJson(featuresBook);
delete badTransitionsBook.catalog.transitions.stairs;
badTransitionsBook.catalog.transitions.bogus = 'tile';
badTransitionsBook.catalog.transitions.random = 'teleport';
badTransitionsBook.catalog.transitions.fixed = 'radial';
let badTransitionsError = null;
try {
  validate(badTransitionsBook);
} catch (err) {
  badTransitionsError = err;
}
check(!!badTransitionsError, 'malformed catalog transitions fixture throws');
const trMsg = badTransitionsError ? badTransitionsError.message : '';
const trExpected = [
  'content/catalog.json: catalog transitions',
  'unknown transition key "bogus"',
  'catalog transitions["stairs"]',
  'missing transition (must be "wipe")',
  'catalog transitions["random"]',
  'unknown transition kind "teleport"',
  'catalog transitions["fixed"]',
  'must be "blinds"'
];
for (const part of trExpected) {
  check(trMsg.includes(part), 'malformed transitions diagnostic includes "' + part + '"');
}

const badRefsBook = cloneJson(featuresBook);
badRefsBook.catalog.enemyAliases.ghost = 'missing_enemy';
let badRefsError = null;
try {
  validate(badRefsBook);
} catch (err) {
  badRefsError = err;
}
check(!!badRefsError, 'invalid catalog reference fixture throws');
check(badRefsError && badRefsError.message.includes('enemyAliases["ghost"] refers to unknown enemy "missing_enemy"'),
  'invalid enemy alias reference is reported');

console.log('validate.cjs: ' + passed + ' checks passed');
