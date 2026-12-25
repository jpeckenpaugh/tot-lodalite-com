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

for (const name of ['driftwood', 'pass']) {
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

console.log('validate.cjs: ' + passed + ' checks passed');
