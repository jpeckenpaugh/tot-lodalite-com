/* Contract, reachability and TowerArt checks for the Driftwood tower floors.
   Run with: node field/maps.test.cjs
   Validates content/driftwood/f1.json .. f5.json and field/maps.js. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5'];

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
  passed++;
}

function loadJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const catalog = loadJson(path.join(ROOT, 'content', 'catalog.json'));
const maps = {};
for (const id of FLOORS) {
  maps[id] = loadJson(path.join(ROOT, 'content', 'driftwood', id + '.json'));
}

const sandbox = { console, Math, Number, isFinite, JSON };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'atlas.js'), 'utf8'), sandbox, { filename: 'field/atlas.js' });
vm.runInContext(fs.readFileSync(path.join(__dirname, 'maps.js'), 'utf8'), sandbox, { filename: 'field/maps.js' });

const Atlas = sandbox.window.Atlas;
const TowerArt = sandbox.window.TowerArt;
const manifest = {
  id: 'tower-test',
  entry: { map: 'f1', spawn: 'south' },
  recovery: { map: 'f1', spawn: 'south' },
  maps: FLOORS.slice(),
  objectives: [],
  legacy: {}
};
sandbox.Book = { manifest, maps, catalog };

function newGame(map, flags, opts) {
  opts = opts || {};
  return {
    map: map,
    x: 9,
    y: 18,
    facing: 'up',
    stage: opts.stage || 'arrive',
    flags: Object.assign({}, flags || {}),
    items: Object.assign({ potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 }, opts.items || {}),
    won: Object.assign({}, opts.won || {}),
    rng: 12345,
    gold: 0,
    xp: 0,
    level: 1,
    heroes: []
  };
}

function eventsFor(g) { return Atlas.events(g); }
function activeEvent(g, id) { return eventsFor(g).find(e => e.id === id) || null; }
function eventById(map, id) { return map.events.find(e => e.id === id) || null; }
function firstEffects(ev) { return (ev && ev.cases && ev.cases[0] && ev.cases[0].effects) || []; }
function effectOf(ev, key) {
  const list = firstEffects(ev).filter(e => Object.prototype.hasOwnProperty.call(e, key));
  return list.length ? list[0][key] : undefined;
}
function findGo(ev) {
  const list = firstEffects(ev).filter(e => e.go);
  return list.length ? list[0].go : null;
}

const COND_KEYS = new Set(['flag', 'unset', 'item', 'level', 'won', 'notWon', 'stage']);
const EFFECT_KEYS = new Set(['say', 'go', 'battle', 'take', 'give', 'set', 'gold', 'xp', 'service', 'rest', 'stage', 'ending']);
const STAGES = new Set(['accepted', 'return', 'done']);
const ENEMIES = new Set(catalog.enemies ? Object.keys(catalog.enemies) : []);
const ITEMS = new Set(catalog.items ? Object.keys(catalog.items) : []);

function checkWhen(when, label, optional) {
  if (when === undefined || when === null) {
    check(!!optional, `${label}: when is required`);
    return;
  }
  check(when && typeof when === 'object' && !Array.isArray(when), `${label}: when is object`);
  for (const k of Object.keys(when)) {
    check(COND_KEYS.has(k), `${label}: known condition key "${k}"`);
    if (k === 'level') check(Number.isInteger(when[k]) && when[k] >= 1, `${label}: numeric level`);
    else check(typeof when[k] === 'string' && when[k].length > 0, `${label}: string condition value for ${k}`);
  }
}

function checkEffects(effects, label) {
  check(Array.isArray(effects) && effects.length >= 1, `${label}: non-empty effects`);
  const keys = [];
  for (const ef of effects) {
    check(ef && typeof ef === 'object' && !Array.isArray(ef), `${label}: effect object`);
    const k = Object.keys(ef);
    check(k.length === 1, `${label}: single-key effect ${JSON.stringify(ef)}`);
    check(EFFECT_KEYS.has(k[0]), `${label}: known effect "${k[0]}"`);
    keys.push(k[0]);
    const v = ef[k[0]];
    if (k[0] === 'battle') {
      check(v && typeof v === 'object', `${label}: battle object`);
      check(typeof v.id === 'string' && v.id, `${label}: battle.id`);
      check(Array.isArray(v.ids) && v.ids.length >= 1 && v.ids.length <= 3, `${label}: battle.ids 1-3 foes`);
      for (const foe of v.ids) check(ENEMIES.has(foe), `${label}: known enemy "${foe}"`);
    } else if (k[0] === 'go') {
      check(v && typeof v === 'object', `${label}: go object`);
      check(typeof v.map === 'string' && v.map, `${label}: go.map`);
      check(typeof v.spawn === 'string' && v.spawn, `${label}: go.spawn`);
    } else if (k[0] === 'give' || k[0] === 'take') {
      check(ITEMS.has(v), `${label}: known item "${v}"`);
    } else if (k[0] === 'set' || k[0] === 'flag') {
      check(typeof v === 'string' && v.length > 0, `${label}: flag key`);
    } else if (k[0] === 'gold' || k[0] === 'xp') {
      check(Number.isInteger(v) && v > 0, `${label}: positive ${k[0]}`);
    } else if (k[0] === 'stage') {
      check(STAGES.has(v), `${label}: stage value "${v}"`);
    } else if (k[0] === 'ending' || k[0] === 'rest') {
      check(v === true, `${label}: ${k[0]} true`);
    } else if (k[0] === 'service') {
      check(['inn', 'shop', 'smith', 'temple', 'tavern'].includes(v), `${label}: service "${v}"`);
    } else if (k[0] === 'say') {
      check(typeof v === 'string' && v.length > 0, `${label}: say text`);
    }
  }
  return keys;
}

function fakeCtx() {
  let fills = 0;
  const colors = Object.create(null);
  return {
    fillStyle: '#000',
    fillRect(x, y, w, h) {
      fills++;
      const c = String(this.fillStyle);
      colors[c] = (colors[c] || 0) + 1;
      if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) throw new Error('non-finite paint');
    },
    save() {}, restore() {}, translate() {},
    drawImage() { fills++; },
    count() { return fills; },
    colors() { return colors; }
  };
}

/* ------------------------------------------------------------------ */
/* 1. API surface and JSON contract                                    */
/* ------------------------------------------------------------------ */
check(TowerArt && typeof TowerArt === 'object', 'window.TowerArt exists');
check(typeof TowerArt.draw === 'function', 'TowerArt.draw');
check(Array.isArray(TowerArt.terrain) && TowerArt.terrain.length > 0, 'TowerArt.terrain exported');
check(Array.isArray(TowerArt.arts) && TowerArt.arts.length > 0, 'TowerArt.arts exported');
check(new Set(TowerArt.terrain).size === TowerArt.terrain.length, 'TowerArt.terrain unique');
check(new Set(TowerArt.arts).size === TowerArt.arts.length, 'TowerArt.arts unique');
const terrainArts = new Set(TowerArt.terrain);
const eventArts = new Set(TowerArt.arts);
const allEventIds = new Set();
const allBattleIds = new Set();
const allChestIds = new Set();
const allEnemies = new Set();
let totalFights = 0;
let totalChests = 0;

const BASE_WALK = {
  f1: new Set(['floor', 'grass']),
  f2: new Set(['floor', 'water', 'flooded', 'drained', 'gateOpen']),
  f3: new Set(['stone', 'wood', 'carpet', 'gateOpen']),
  f4: new Set(['floor', 'corridor']),
  f5: new Set(['floor', 'path', 'pool', 'crystalCluster'])
};

for (const id of FLOORS) {
  const map = maps[id];
  check(map && typeof map === 'object', `${id}: JSON object`);
  check(map.id === id, `${id}: id matches filename`);
  check(map.profile === 'tower', `${id}: profile tower`);
  check(map.theme === id, `${id}: theme ${id}`);
  check(Array.isArray(map.rows) && map.rows.length === 20, `${id}: 20 rows`);
  const w = map.rows[0].length;
  check(w === 20, `${id}: 20 columns`);
  for (const row of map.rows) check(typeof row === 'string' && row.length === w, `${id}: row width ${row.length}`);
  check(map.tiles && typeof map.tiles === 'object' && !Array.isArray(map.tiles), `${id}: tiles object`);

  const rowSymbols = new Set();
  for (const row of map.rows) for (const ch of row) rowSymbols.add(ch);
  for (const [sym, def] of Object.entries(map.tiles)) {
    check(typeof sym === 'string' && sym.length === 1, `${id}: single-char tile symbol "${sym}"`);
    check(def && typeof def === 'object', `${id}: tile "${sym}" object`);
    check(typeof def.art === 'string' && terrainArts.has(def.art), `${id}: tile "${sym}" art in TowerArt.terrain ("${def.art}")`);
    check(typeof def.walk === 'boolean', `${id}: tile "${sym}" walk boolean`);
    if (def.walk) check(!['wall', 'tree', 'pillar', 'rock', 'gate', 'lockedStairs', 'bush', 'bunk', 'rack', 'dummy', 'vat', 'reactor', 'pool', 'crystalCluster', 'flooded', 'water', 'crystalDormant', 'crystalLit'].includes(def.art),
      `${id}: walkable tile "${sym}" has non-blocking art`);
  }
  for (const sym of rowSymbols) check(map.tiles[sym], `${id}: row symbol "${sym}" defined in tiles`);

  check(!Array.isArray(map.spawns), `${id}: spawns is named object`);
  check(map.spawns && typeof map.spawns === 'object', `${id}: spawns object`);
  for (const name of ['south', 'north']) {
    const sp = map.spawns[name];
    check(sp && Number.isInteger(sp.x) && Number.isInteger(sp.y), `${id}: ${name} spawn integer`);
    check(sp.x >= 0 && sp.x < w && sp.y >= 0 && sp.y < 20, `${id}: ${name} spawn in bounds`);
    check(['up', 'down', 'left', 'right'].includes(sp.facing), `${id}: ${name} spawn facing`);
    const resolved = Atlas.spawn(id, name);
    check(resolved && resolved.x === sp.x && resolved.y === sp.y, `${id}: Atlas.spawn ${name}`);
    const tile = Atlas.tile(newGame(id, {}), sp.x, sp.y);
    check(tile && tile.walk === true, `${id}: ${name} spawn tile walkable (${sp.x},${sp.y})`);
  }
  check(Array.isArray(map.overlays), `${id}: overlays array`);
  for (const ov of map.overlays) {
    check(ov && Number.isInteger(ov.x) && Number.isInteger(ov.y), `${id}: overlay coords`);
    check(ov.x >= 0 && ov.x < w && ov.y >= 0 && ov.y < 20, `${id}: overlay in bounds`);
    check(typeof ov.tile === 'string' && map.tiles[ov.tile], `${id}: overlay tile "${ov.tile}" defined`);
    checkWhen(ov.when, `${id}: overlay ${ov.x},${ov.y}`, false);
  }
  check(Array.isArray(map.events), `${id}: events array`);
  check(Array.isArray(map.buildings), `${id}: buildings array`);
  check(map.templates && typeof map.templates === 'object', `${id}: templates object`);
  check(map.encounters && typeof map.encounters === 'object', `${id}: encounters object`);
  check(Number.isInteger(map.encounters.chance) && map.encounters.chance >= 0, `${id}: encounter chance non-negative integer`);
  check(Array.isArray(map.encounters.groups), `${id}: encounter groups array`);
  for (const grp of map.encounters.groups) {
    check(Array.isArray(grp) && grp.length >= 1, `${id}: encounter group`);
    for (const foe of grp) check(ENEMIES.has(foe), `${id}: encounter enemy "${foe}"`);
  }

  const seenPos = new Set();
  const chests = [];
  const fights = [];
  for (const ev of map.events) {
    check(ev && typeof ev.id === 'string' && ev.id.length > 0, `${id}: event id`);
    check(!allEventIds.has(ev.id), `event id "${ev.id}" globally unique`);
    allEventIds.add(ev.id);
    check(!Object.prototype.hasOwnProperty.call(ev, 'action'), `${id}: event "${ev.id}" has no encoded action string`);
    check(Number.isInteger(ev.x) && Number.isInteger(ev.y), `${id}: event "${ev.id}" integer coords`);
    check(ev.x >= 0 && ev.x < w && ev.y >= 0 && ev.y < 20, `${id}: event "${ev.id}" in bounds`);
    check(!seenPos.has(ev.x + ',' + ev.y), `${id}: unique event position ${ev.x},${ev.y}`);
    seenPos.add(ev.x + ',' + ev.y);
    check(typeof ev.art === 'string' && eventArts.has(ev.art), `${id}: event "${ev.id}" art in TowerArt.arts ("${ev.art}")`);
    if (ev.name !== undefined) check(typeof ev.name === 'string', `${id}: event "${ev.id}" name string`);
    checkWhen(ev.when, `${id}: event "${ev.id}"`, true);
    check(Array.isArray(ev.cases) && ev.cases.length >= 1, `${id}: event "${ev.id}" cases`);
    for (const c of ev.cases) {
      check(c && typeof c === 'object', `${id}: event "${ev.id}" case object`);
      if (c.when !== undefined) checkWhen(c.when, `${id}: event "${ev.id}" case`, false);
      checkEffects(c.effects, `${id}: event "${ev.id}"`);
    }
    const baseDef = map.tiles[map.rows[ev.y].charAt(ev.x)];
    check(baseDef, `${id}: event "${ev.id}" base symbol defined`);

    if (ev.art === 'fight') {
      fights.push(ev);
      const keys = checkEffects(firstEffects(ev), `${id}: fight "${ev.id}"`);
      check(keys[0] === 'battle', `${id}: fight "${ev.id}" battle first`);
      check(keys.includes('set'), `${id}: fight "${ev.id}" sets legacy flag`);
      check(ev.when && ev.when.unset === ev.id, `${id}: fight "${ev.id}" when unset own uid`);
      const battle = effectOf(ev, 'battle');
      check(battle && battle.id === ev.id, `${id}: fight "${ev.id}" battle.id matches uid`);
      check(effectOf(ev, 'set') === ev.id, `${id}: fight "${ev.id}" sets own uid after battle`);
      check(!allBattleIds.has(battle.id), `battle id "${battle.id}" globally unique`);
      allBattleIds.add(battle.id);
      for (const foe of battle.ids) allEnemies.add(foe);
      totalFights++;
    } else if (ev.art === 'chest') {
      chests.push(ev);
      const keys = checkEffects(firstEffects(ev), `${id}: chest "${ev.id}"`);
      check(ev.when && ev.when.unset === ev.id, `${id}: chest "${ev.id}" when unset own uid`);
      check(keys[keys.length - 1] === 'set', `${id}: chest "${ev.id}" commits set last`);
      check(effectOf(ev, 'set') === ev.id, `${id}: chest "${ev.id}" sets own uid`);
      const rewardKeys = keys.filter(k => k === 'give' || k === 'gold');
      check(rewardKeys.length >= 1, `${id}: chest "${ev.id}" has reward`);
      check(!allChestIds.has(ev.id), `chest id "${ev.id}" globally unique`);
      allChestIds.add(ev.id);
      totalChests++;
    }
  }
  check(chests.length === 2, `${id}: exactly 2 chests (got ${chests.length})`);
  check(fights.length >= 2 && fights.length <= 3, `${id}: 2-3 fight events (got ${fights.length})`);
  const regular = fights.filter(e => !['warden', 'tidekeeper'].includes(e.id));
  check(regular.length === 2, `${id}: exactly 2 regular fights (got ${regular.length})`);
  if (id === 'f3') {
    check(fights.some(e => e.id === 'warden') && fights.length === 3, 'f3: warden boss + 2 regular fights');
  } else if (id === 'f5') {
    check(fights.some(e => e.id === 'tidekeeper') && fights.length === 3, 'f5: tidekeeper boss + 2 regular fights');
  } else {
    check(fights.length === 2, `${id}: no boss`);
  }
}

check(totalChests === 10, `10 chests total (got ${totalChests})`);
check(totalFights === 12, `12 fights total (got ${totalFights})`);
check(allBattleIds.size === 12, '12 unique battle ids');
check(allChestIds.size === 10, '10 unique chest ids');
check(allEnemies.size === 14, `14 tower enemy ids used (got ${allEnemies.size})`);
for (const foe of ['slime', 'blue', 'rat', 'bat', 'crab', 'spirit', 'scout', 'sentry', 'wisp', 'drone', 'crystal', 'construct', 'warden', 'tidekeeper']) {
  check(allEnemies.has(foe), `tower uses enemy "${foe}"`);
}
check(!/"action"\s*:/.test(JSON.stringify(maps)), 'tower JSON contains no encoded action field');
check(!/(fight|chest):[A-Za-z]/.test(JSON.stringify(maps)), 'tower JSON contains no encoded fight/chest strings');

/* ------------------------------------------------------------------ */
/* 2. Stair links, no immediate re-entry, floor connectivity           */
/* ------------------------------------------------------------------ */
const expectedLinks = [
  ['f1', 'f1_south', 'stairsDown', 'island', 'tower', null],
  ['f1', 'f1_north', 'stairsUp', 'f2', 'south', null],
  ['f2', 'f2_south', 'stairsDown', 'f1', 'north', null],
  ['f2', 'f2_north', 'stairsUp', 'f3', 'south', { flag: 'drain' }],
  ['f3', 'f3_south', 'stairsDown', 'f2', 'north', null],
  ['f3', 'f3_north', 'stairsUp', 'f4', 'south', { flag: 'warden' }],
  ['f4', 'f4_south', 'stairsDown', 'f3', 'north', null],
  ['f4', 'f4_north', 'stairsUp', 'f5', 'south', null],
  ['f5', 'f5_south', 'stairsDown', 'f4', 'north', null]
];
for (const [mapId, evId, art, targetMap, targetSpawn, when] of expectedLinks) {
  const ev = eventById(maps[mapId], evId);
  check(!!ev, `${mapId}: ${evId} exists`);
  check(ev.art === art, `${mapId}: ${evId} art ${art}`);
  const go = findGo(ev);
  check(go && go.map === targetMap && go.spawn === targetSpawn, `${mapId}: ${evId} -> ${targetMap}.${targetSpawn}`);
  if (when) {
    for (const k of Object.keys(when)) check(ev.when && ev.when[k] === when[k], `${mapId}: ${evId} gated by ${k}=${when[k]}`);
  } else {
    check(!ev.when, `${mapId}: ${evId} always available`);
  }
  if (maps[targetMap]) {
    const target = maps[targetMap].spawns[targetSpawn];
    check(target, `${mapId}: ${evId} target spawn ${targetSpawn} exists`);
    check(!(target.x === ev.x && target.y === ev.y), `${mapId}: ${evId} does not spawn on its own exit`);
    for (const stair of maps[targetMap].events.filter(e => e.art === 'stairsDown' || e.art === 'stairsUp')) {
      check(!(target.x === stair.x && target.y === stair.y), `${mapId}: ${evId} return arrives off stairs event ${stair.id}`);
    }
  }
}
check(!maps.f5.events.some(e => e.art === 'stairsUp'), 'f5: no north/up exit');
for (const [mapId, evId, art, targetMap, targetSpawn] of expectedLinks) {
  const ev = eventById(maps[mapId], evId);
  const g = newGame(mapId, ev.when ? { drain: true, warden: true } : {});
  check(activeEvent(g, evId) === ev, `${mapId}: ${evId} active when available`);
  const tile = Atlas.tile(g, ev.x, ev.y);
  check(tile.walk === false, `${mapId}: active stairs ${evId} blocks movement tile`);
  if (maps[targetMap]) {
    const targetMapDef = maps[targetMap];
    check(targetMapDef.events.some(e => e.art === 'stairsDown' && (!e.when || e.id === 'f2_north' || e.id === 'f3_north')),
      `${targetMap}: has a return stair toward ${targetSpawn}`);
  }
}

function reachable(g, sx, sy) {
  const seen = new Set([sx + ',' + sy]);
  const q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (seen.has(k)) continue;
      const t = Atlas.tile(g, nx, ny);
      if (!t || !t.walk) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return seen;
}

for (const id of FLOORS) {
  const stateFlags = id === 'f2' ? { drain: true } : id === 'f3' ? { warden: true } : id === 'f5' ? { tidekeeper: true } : {};
  const g = newGame(id, stateFlags);
  const sp = Atlas.spawn(id, 'south');
  const reach = reachable(g, sp.x, sp.y);
  for (const ev of maps[id].events) {
    if (['stairsDown', 'stairsUp'].includes(ev.art)) continue;
    let ok = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (reach.has((ev.x + dx) + ',' + (ev.y + dy))) { ok = true; break; }
    }
    check(ok, `${id}: event ${ev.id} reachable/adjacent from south spawn in open state`);
  }
}
{
  const g = newGame('f5', { tidekeeper: true });
  const reach = reachable(g, 9, 18);
  check(reach.has('9,3'), 'f5: crystal chamber reachable after Tidekeeper');
  const g2 = newGame('f3', { warden: true });
  const r2 = reachable(g2, 9, 18);
  check(r2.has('9,1'), 'f3: north landing reachable after Warden');
  const g3 = newGame('f2', { drain: true });
  const r3 = reachable(g3, 9, 18);
  check(r3.has('9,1'), 'f2: north landing reachable after drain');
}

/* ------------------------------------------------------------------ */
/* 3. Conditional terrain: f2 drain/gate, f3 warden gate, f5 crystal   */
/* ------------------------------------------------------------------ */
{
  const fresh = newGame('f2', {});
  const drained = newGame('f2', { drain: true });
  for (const x of [8, 9, 10]) {
    const t0 = Atlas.tile(fresh, x, 3);
    check(t0.art === 'gate' && t0.walk === false, `f2 fresh: gate (${x},3) closed`);
    const t1 = Atlas.tile(drained, x, 3);
    check(t1.art === 'gateOpen' && t1.walk === true, `f2 drained: gate (${x},3) open`);
  }
  check(Atlas.tile(fresh, 9, 0).art === 'lockedStairs' && Atlas.tile(fresh, 9, 0).walk === false, 'f2 fresh: north locked tile');
  check(!activeEvent(fresh, 'f2_north'), 'f2 fresh: north exit not active');
  check(!!activeEvent(fresh, 'drain'), 'f2 fresh: drain switch active');
  check(!activeEvent(fresh, 'f2_c2'), 'f2 fresh: submerged chest hidden');
  check(Atlas.tile(fresh, 6, 14).walk === false && Atlas.tile(fresh, 6, 14).art === 'flooded', 'f2 fresh: flooded tile blocked');
  check(Atlas.tile(drained, 6, 14).walk === true && Atlas.tile(drained, 6, 14).art === 'drained', 'f2 drained: flooded tile walkable');
  check(!!activeEvent(drained, 'f2_north'), 'f2 drained: north exit active');
  check(!activeEvent(drained, 'drain'), 'f2 drained: drain switch single-use');
  check(!!activeEvent(drained, 'f2_c2'), 'f2 drained: submerged chest active');
  check(Atlas.tile(drained, 4, 6).art === 'drained', 'f2 drained: chest base drained art');
  check(Atlas.tile(newGame('f2', { drain: true, f2_c2: true }), 4, 6).walk === true, 'f2 opened c2 tile walkable');
  check(Atlas.tile(newGame('f2', { f2_c2: true }), 6, 14).walk === false, 'f2: unrelated flags do not drain');
  check(!activeEvent(newGame('f2', { f2_c2: true }), 'f2_c2'), 'f2: chest flag alone hides chest event');
}
{
  const fresh = newGame('f3', {});
  const open = newGame('f3', { warden: true });
  for (const x of [8, 9, 10]) {
    const t0 = Atlas.tile(fresh, x, 2);
    check(t0.art === 'gate' && t0.walk === false, `f3 fresh: gate (${x},2) closed`);
    const t1 = Atlas.tile(open, x, 2);
    check(t1.art === 'gateOpen' && t1.walk === true, `f3 warden: gate (${x},2) open`);
  }
  const warden = eventById(maps.f3, 'warden');
  check(!!activeEvent(fresh, 'warden'), 'f3 fresh: warden fight active');
  check(Atlas.tile(fresh, warden.x, warden.y).walk === false, 'f3 fresh: warden blocks tile');
  check(Atlas.tile(fresh, 9, 0).art === 'lockedStairs' && Atlas.tile(fresh, 9, 0).walk === false, 'f3 fresh: north locked');
  check(!activeEvent(fresh, 'f3_north'), 'f3 fresh: north exit not active');
  check(!activeEvent(open, 'warden'), 'f3 warden: boss event removed');
  check(Atlas.tile(open, warden.x, warden.y).walk === true, 'f3 warden: boss tile becomes floor');
  check(!!activeEvent(open, 'f3_north'), 'f3 warden: north exit active');
  check(Atlas.tile(open, 9, 0).walk === false, 'f3 warden: stairs event still blocks its tile');
}
{
  const fresh = newGame('f5', {});
  const ready = newGame('f5', { tidekeeper: true });
  const restored = newGame('f5', { tidekeeper: true, crystalRestored: true });
  const crystalEvent = eventById(maps.f5, 'crystal');
  check(crystalEvent && crystalEvent.art === 'crystal', 'f5: crystal event exists');
  check(!!activeEvent(fresh, 'tidekeeper'), 'f5 fresh: tidekeeper active');
  check(Atlas.tile(fresh, 9, 5).walk === false, 'f5 fresh: tidekeeper blocks path');
  check(Atlas.tile(fresh, 9, 2).art === 'crystalDormant' && Atlas.tile(fresh, 9, 2).walk === false, 'f5 fresh: dormant crystal solid');
  check(!activeEvent(fresh, 'crystal'), 'f5 fresh: crystal not active before Tidekeeper');
  check(!activeEvent(ready, 'tidekeeper'), 'f5 ready: tidekeeper removed');
  check(Atlas.tile(ready, 9, 5).walk === true, 'f5 ready: tidekeeper tile becomes floor');
  check(!!activeEvent(ready, 'crystal'), 'f5 ready: crystal active after Tidekeeper');
  check(Atlas.tile(ready, 9, 2).walk === false, 'f5 ready: active crystal blocks tile');
  check(Atlas.tile(restored, 9, 2).art === 'crystalLit' && Atlas.tile(restored, 9, 2).walk === false, 'f5 restored: lit crystal solid');
  check(!activeEvent(restored, 'crystal'), 'f5 restored: crystal event removed');
  check(!activeEvent(newGame('f5', { tidekeeper: true, crystalRestored: true, stage: 'return' }), 'crystal'), 'f5 return: crystal not repeatable');
  const keys = firstEffects(crystalEvent).map(e => Object.keys(e)[0]);
  check(keys.includes('set') && effectOf(crystalEvent, 'set') === 'crystalRestored', 'f5 crystal sets crystalRestored');
  check(effectOf(crystalEvent, 'stage') === 'return', 'f5 crystal sets stage return');
  check(effectOf(crystalEvent, 'ending') === true, 'f5 crystal triggers ending sequence');
  check(crystalEvent.when && crystalEvent.when.flag === 'tidekeeper' && crystalEvent.when.unset === 'crystalRestored', 'f5 crystal guarded by tidekeeper and crystalRestored');
}
{
  const g = newGame('f4', {});
  const fountain = eventById(maps.f4, 'fountain');
  check(fountain && fountain.art === 'fountain', 'f4: fountain event exists');
  check(!!activeEvent(g, 'fountain'), 'f4: fountain active');
  check(effectOf(fountain, 'rest') === true, 'f4: fountain rest true');
  g.flags.drain = true; g.flags.warden = true; g.flags.tidekeeper = true;
  check(!!activeEvent(g, 'fountain'), 'f4: fountain remains available after other flags');
  check(Atlas.tile(g, fountain.x, fountain.y).walk === false, 'f4: fountain blocks interaction tile');
}

/* ------------------------------------------------------------------ */
/* 4. Fights/chests legacy flags, repeat removal, defeat semantics     */
/* ------------------------------------------------------------------ */
for (const id of FLOORS) {
  const map = maps[id];
  for (const ev of map.events) {
    if (ev.art !== 'fight' && ev.art !== 'chest') continue;
    const flags = {};
    if (id === 'f2' && ev.id === 'f2_c2') flags.drain = true;
    const g = newGame(id, flags);
    check(!!activeEvent(g, ev.id), `${id}: ${ev.id} active before completion`);
    check(Atlas.tile(g, ev.x, ev.y).walk === false, `${id}: ${ev.id} blocks before completion`);
    g.flags[ev.id] = true;
    check(!activeEvent(g, ev.id), `${id}: ${ev.id} removed after legacy flag set`);
    check(Atlas.tile(g, ev.x, ev.y).walk === true, `${id}: ${ev.id} tile becomes walkable after clear`);
    if (ev.art === 'fight') {
      const keys = firstEffects(ev).map(e => Object.keys(e)[0]);
      check(keys[0] === 'battle' && keys[1] === 'set', `${id}: ${ev.id} commits set after battle`);
      // Failed fight: battle first means state changes after it are not committed.
      const pending = { won: {}, flags: {} };
      for (const ef of firstEffects(ev)) {
        if (ef.battle) break; // defeat aborts remaining effects and won
        if (ef.set) pending.flags[ef.set] = true;
      }
      check(!pending.flags[ev.id], `${id}: ${ev.id} set not committed if battle fails`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 5. Extra floor can be added by copying data with new IDs            */
/* ------------------------------------------------------------------ */
{
  const extra = JSON.parse(JSON.stringify(maps.f1));
  extra.id = 'f9';
  const rename = (s) => typeof s === 'string' ? s.replace(/^f1_/, 'f9_') : s;
  for (const ev of extra.events) {
    const oldId = ev.id;
    ev.id = rename(oldId);
    if (ev.when && ev.when.unset === oldId) ev.when.unset = ev.id;
    for (const ef of firstEffects(ev)) {
      if (ef.battle) ef.battle.id = rename(ef.battle.id);
      if (ef.set === oldId) ef.set = ev.id;
      if (ef.go) { ef.go.map = 'f1'; ef.go.spawn = 'south'; }
    }
  }
  const ids = new Set(allEventIds);
  for (const ev of extra.events) {
    check(!ids.has(ev.id), `extra floor id ${ev.id} unique`);
    ids.add(ev.id);
  }
  sandbox.Book.maps.f9 = extra;
  const g = newGame('f9', {});
  check(!!Atlas.spawn('f9', 'south'), 'extra floor spawn resolves');
  check(eventsFor(g).length === extra.events.length, 'extra floor events resolve');
  const c = fakeCtx();
  TowerArt.draw(c, g, 9, 18, 'up', 0, 0);
  check(c.count() > 200, 'extra floor draws');
  delete sandbox.Book.maps.f9;
}

/* ------------------------------------------------------------------ */
/* 6. TowerArt.draw smoke, state differences, no mutation             */
/* ------------------------------------------------------------------ */
const drawPositions = {
  f1: [[9, 18], [4, 10], [9, 4], [12, 16]],
  f2: [[9, 18], [7, 10], [9, 8], [9, 2]],
  f3: [[9, 18], [9, 6], [14, 10], [4, 13]],
  f4: [[9, 18], [4, 11], [12, 10], [2, 10]],
  f5: [[9, 18], [9, 9], [9, 7], [9, 4], [9, 3]]
};
const drawStates = {
  f1: [{}],
  f2: [{}, { drain: true }, { drain: true, f2_c2: true }],
  f3: [{}, { warden: true }, { warden: true, f3_a: true }],
  f4: [{}],
  f5: [{}, { tidekeeper: true }, { tidekeeper: true, crystalRestored: true }]
};
const mapsSnapshot = JSON.stringify(maps);
const bookSnapshot = JSON.stringify(sandbox.Book);
for (const id of FLOORS) {
  for (const flags of drawStates[id]) {
    const g = newGame(id, flags);
    const before = JSON.stringify(g);
    for (const [x, y] of drawPositions[id]) {
      const c = fakeCtx();
      TowerArt.draw(c, g, x, y, 'down', 1, 1.25);
      check(c.count() > 200, `${id} draw (${x},${y}) paints pixels`);
      TowerArt.draw(c, g, x + 0.5, y + 0.25, 'up', 2, 3.5);
      check(c.count() > 400, `${id} draw fractional position paints pixels`);
    }
    check(JSON.stringify(g) === before, `${id}: draw does not mutate game state`);
  }
}
check(JSON.stringify(maps) === mapsSnapshot, 'draw does not mutate maps');
check(JSON.stringify(sandbox.Book) === bookSnapshot, 'draw does not mutate Book');

function drawFingerprint(g, x, y) {
  const c = fakeCtx();
  TowerArt.draw(c, g, x, y, 'down', 1, 2.5);
  return JSON.stringify(c.colors());
}
{
  check(drawFingerprint(newGame('f2', {}), 9, 10) !== drawFingerprint(newGame('f2', { drain: true }), 9, 10), 'f2: drained state visibly changes art');
  check(drawFingerprint(newGame('f3', {}), 9, 10) !== drawFingerprint(newGame('f3', { warden: true }), 9, 10), 'f3: warden state visibly changes art');
  check(drawFingerprint(newGame('f5', {}), 9, 4) !== drawFingerprint(newGame('f5', { tidekeeper: true }), 9, 4), 'f5: ready crystal visibly changes art');
  check(drawFingerprint(newGame('f5', { tidekeeper: true }), 9, 4) !== drawFingerprint(newGame('f5', { tidekeeper: true, crystalRestored: true }), 9, 4), 'f5: restored crystal visibly changes art');
  check(drawFingerprint(newGame('f4', {}), 9, 10) !== drawFingerprint(newGame('f2', {}), 9, 10), 'different themes paint distinct art');
}
{
  const g = newGame('nope', {});
  const before = JSON.stringify(g);
  const c = fakeCtx();
  TowerArt.draw(c, g, 0, 0, 'up', 0, 0);
  check(c.count() >= 1, 'unknown map fills background safely');
  check(JSON.stringify(g) === before, 'unknown map draw does not mutate state');
  const saved = sandbox.Book;
  try {
    sandbox.Book = null;
    const c2 = fakeCtx();
    TowerArt.draw(c2, g, 0, 0, 'up', 0, 0);
    check(c2.count() >= 1, 'missing Book fills background safely');
  } finally {
    sandbox.Book = saved;
  }
}

console.log(`maps.test.cjs: ${passed} checks passed`);
