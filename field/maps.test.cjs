/* Event reachability + contract checks for field/maps.js (WorldMap).
   Run with: node field/maps.test.cjs                                              */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const mapsSrc = fs.readFileSync(path.join(__dirname, 'maps.js'), 'utf8');
const sandbox = { window: {}, console, Math };
vm.createContext(sandbox);
vm.runInContext(mapsSrc, sandbox, { filename: 'field/maps.js' });
const W = sandbox.window.WorldMap;

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
  passed++;
}

const ALLOWED_TILES = new Set(['wall', 'floor', 'road', 'woods']);
const ENEMY_IDS = new Set(['slime', 'blue', 'rat', 'bat', 'thorn', 'bear', 'crab', 'spirit',
  'scout', 'sentry', 'wisp', 'drone', 'crystal', 'construct', 'warden', 'tidekeeper']);
const BASIC_ACTIONS = new Set(['south', 'north', 'drain', 'fountain', 'crystal', 'pet', 'offering', 'shrine']);
const ACTION_RE = /^(south|north|drain|fountain|crystal|pet|offering|shrine|chest:[A-Za-z0-9_]+|fight:[A-Za-z0-9_]+:[a-z]+(,[a-z]+){0,2})$/;
const MAPS = ['wild', 'f1', 'f2', 'f3', 'f4', 'f5'];
const FULL_FLAGS = { drain: true, warden: true, tidekeeper: true };

function newGame(map, flags, stage) {
  return {
    map: map || 'village', x: 12, y: 24, facing: 'up', stage: stage || 'arrive',
    flags: Object.assign({}, flags || {}), rng: 12345, gold: 0, xp: 0, level: 1,
    items: { potion: 3, greater: 0, ether: 1, antidote: 0, leaf: 1 },
    heroes: [
      { id: 'aldric', name: 'Aldric', hp: 40, maxHp: 40, mp: 0, maxMp: 0, str: 9, def: 8, mag: 1, agi: 3 },
      { id: 'mira', name: 'Mira', hp: 30, maxHp: 30, mp: 20, maxMp: 20, str: 5, def: 4, mag: 8, agi: 6 },
      { id: 'orin', name: 'Orin', hp: 20, maxHp: 20, mp: 30, maxMp: 30, str: 2, def: 2, mag: 10, agi: 5 },
      { id: 'rowan', name: 'Rowan', hp: 28, maxHp: 28, mp: 0, maxMp: 0, str: 7, def: 4, mag: 2, agi: 9 }
    ]
  };
}
function isWalk(t) { return t === 'floor' || t === 'road' || t === 'woods'; }

function bfs(g, sx, sy) {
  const seen = new Set();
  const q = [[sx, sy]];
  seen.add(sx + ',' + sy);
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (seen.has(k)) continue;
      if (nx < -1 || ny < -1 || nx > 40 || ny > 40) continue;
      if (!isWalk(W.tile(g, nx, ny))) continue;
      seen.add(k);
      q.push([nx, ny]);
    }
  }
  return seen;
}
function parseFight(action) {
  const m = /^fight:([A-Za-z0-9_]+):([a-z]+(?:,[a-z]+)*)$/.exec(action);
  if (!m) return null;
  return { id: m[1], foes: m[2].split(',') };
}
function validateEvents(g, label, opts) {
  opts = opts || {};
  const events = W.events(g);
  const seenPos = new Set();
  for (const ev of events) {
    check(ev && typeof ev === 'object', `${label}: event object`);
    check(Number.isInteger(ev.x) && Number.isInteger(ev.y), `${label}: integer event coords ${JSON.stringify(ev)}`);
    check(!seenPos.has(ev.x + ',' + ev.y), `${label}: duplicate event position ${ev.x},${ev.y}`);
    seenPos.add(ev.x + ',' + ev.y);
    check(typeof ev.action === 'string' && ACTION_RE.test(ev.action), `${label}: bad action "${ev.action}"`);
    check(!ALLOWED_TILES.has(ev.action), `${label}: action is terrain "${ev.action}"`);
    check(W.tile(g, ev.x, ev.y) === ev.action, `${label}: tile(${ev.x},${ev.y}) matches event action`);
  }
  if (opts.from) {
    const reach = bfs(g, opts.from.x, opts.from.y);
    for (const ev of events) {
      let ok = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (reach.has((ev.x + dx) + ',' + (ev.y + dy))) { ok = true; break; }
      }
      check(ok, `${label}: event ${ev.action} at (${ev.x},${ev.y}) is not reachable from (${opts.from.x},${opts.from.y})`);
    }
    return { events, reach };
  }
  return { events };
}
function activeTiles(g) {
  const seen = new Set();
  for (let y = -2; y < 40; y++) for (let x = -2; x < 40; x++) {
    const t = W.tile(g, x, y);
    check(typeof t === 'string', 'tile returns string');
    check(ALLOWED_TILES.has(t) || ACTION_RE.test(t), `unexpected tile value "${t}" at ${x},${y}`);
    if (!ALLOWED_TILES.has(t)) {
      check(W.tile(g, x, y) === t, 'tile deterministic');
      seen.add(x + ',' + y);
    }
  }
  return seen;
}
function fakeCtx() {
  let fills = 0;
  return {
    fillStyle: '#000',
    fillRect() { fills++; },
    save() {}, restore() {}, translate() {},
    drawImage() { fills++; },
    count() { return fills; }
  };
}

/* ------------------------------------------------------------------ */
/* 1. API surface                                                       */
/* ------------------------------------------------------------------ */
check(W && typeof W === 'object', 'window.WorldMap exists');
check(typeof W.draw === 'function', 'WorldMap.draw');
check(typeof W.tile === 'function', 'WorldMap.tile');
check(typeof W.spawn === 'function', 'WorldMap.spawn');
check(typeof W.events === 'function', 'WorldMap.events');

/* ------------------------------------------------------------------ */
/* 2. Per-map spawn, events, reachability                               */
/* ------------------------------------------------------------------ */
const mapState = {
  wild: newGame('wild', {}),
  f1: newGame('f1', {}),
  f2: newGame('f2', { drain: true }),
  f3: newGame('f3', {}),
  f4: newGame('f4', {}),
  f5: newGame('f5', {})
};

const allChestIds = new Set();
const allFightIds = new Set();
const allFoes = new Set();
const allChestCounts = {};
const allRegularFightCounts = {};

for (const mapId of MAPS) {
  const g = mapState[mapId];
  const south = W.spawn(mapId, 'south');
  const north = W.spawn(mapId, 'north');
  check(Number.isInteger(south.x) && Number.isInteger(south.y), `${mapId}: south spawn integers`);
  check(Number.isInteger(north.x) && Number.isInteger(north.y), `${mapId}: north spawn integers`);
  check(isWalk(W.tile(g, south.x, south.y)), `${mapId}: south spawn tile walkable (${south.x},${south.y})`);
  check(isWalk(W.tile(g, north.x, north.y)), `${mapId}: north spawn tile walkable (${north.x},${north.y})`);

  // out of bounds = wall
  check(W.tile(g, -1, 0) === 'wall' && W.tile(g, 0, -1) === 'wall' && W.tile(g, 999, 999) === 'wall', `${mapId}: bounds are wall`);
  check(W.tile(g, south.x + 0.9, south.y + 0.9) === W.tile(g, south.x, south.y), `${mapId}: tile floors fractional coords`);

  const { events } = validateEvents(g, mapId, { from: south });
  // from the north spawn once any separating gate/boss is out of the way
  if (mapId !== 'f3' && mapId !== 'f5') validateEvents(g, mapId + ' (north spawn)', { from: north });

  const chests = events.filter(e => e.action.startsWith('chest:'));
  const fights = events.filter(e => e.action.startsWith('fight:'));
  check(chests.length >= 1 && chests.length <= 3, `${mapId}: 1-3 chests (got ${chests.length})`);
  allChestCounts[mapId] = chests.length;

  for (const e of chests) {
    const id = e.action.slice(6);
    check(!allChestIds.has(id), `chest uniqueID "${id}" is globally unique`);
    allChestIds.add(id);
  }
  let regular = 0, bosses = 0;
  for (const e of fights) {
    const f = parseFight(e.action);
    check(!!f, `${mapId}: parse fight action ${e.action}`);
    check(f.foes.length >= 1 && f.foes.length <= 3, `${mapId}: fight 1-3 foes`);
    for (const foe of f.foes) {
      check(ENEMY_IDS.has(foe), `${mapId}: valid enemy id "${foe}"`);
      allFoes.add(foe);
    }
    check(!allFightIds.has(f.id), `fight uniqueID "${f.id}" is globally unique`);
    allFightIds.add(f.id);
    if (f.id === 'warden' || f.id === 'tidekeeper') bosses++;
    else regular++;
  }
  allRegularFightCounts[mapId] = regular;
  check(regular === 2, `${mapId}: exactly 2 marked monster encounters (got ${regular})`);
  if (mapId === 'f3') check(bosses === 1 && fights.some(e => e.action === 'fight:warden:warden'), 'f3: Warden boss uses uniqueID warden');
  else if (mapId === 'f5') check(bosses === 1 && fights.some(e => e.action === 'fight:tidekeeper:tidekeeper'), 'f5: Tidekeeper boss uses uniqueID tidekeeper');
  else check(bosses === 0, `${mapId}: no bosses`);

  // exits
  check(events.some(e => e.action === 'south'), `${mapId}: has south exit`);
  if (mapId === 'f3') check(!events.some(e => e.action === 'north'), 'f3 locked: north exit not offered before Warden');
  else if (mapId === 'f5') check(!events.some(e => e.action === 'north'), 'f5: no north exit');
  else check(events.some(e => e.action === 'north'), `${mapId}: has north exit`);
  if (mapId === 'wild') {
    for (const act of ['pet', 'offering', 'shrine']) {
      check(events.some(e => e.action === act), `wild: has ${act} event`);
    }
  }
  if (mapId === 'f4') check(events.some(e => e.action === 'fountain'), 'f4: has fountain');
  check(!events.some(e => e.action === 'drain'), 'drain switch never appears once used');
  if (mapId === 'f5') check(!events.some(e => e.action === 'crystal'), 'f5: crystal hidden until Tidekeeper is defeated');

  // unreachable action tiles are none (tile scan sanity)
  activeTiles(g);
}

check(allFightIds.size === 14, `14 total fights (2 wild, 10 regular floor fights, 2 bosses), got ${allFightIds.size}`);
check(allFoes.size === 16, `all 16 enemy ids appear in encounters, got ${allFoes.size}`);
check(allChestCounts.wild === 3, 'wild has 3 chests');
for (const mapId of ['f1', 'f2', 'f3', 'f4', 'f5']) check(allRegularFightCounts[mapId] === 2, `${mapId} has 2 regular encounters`);

/* ------------------------------------------------------------------ */
/* 3. Wild progression                                                  */
/* ------------------------------------------------------------------ */
{
  const g = newGame('wild', {});
  const south = W.spawn('wild', 'south');
  const { events } = validateEvents(g, 'wild fresh', { from: south });
  const chests = events.filter(e => e.action.startsWith('chest:')).map(e => ({ x: e.x, y: e.y, id: e.action.slice(6) }));
  const fights = events.filter(e => e.action.startsWith('fight:')).map(e => ({ x: e.x, y: e.y, id: parseFight(e.action).id }));
  for (const c of chests) {
    g.flags[c.id] = true;
    check(W.tile(g, c.x, c.y) === 'floor', `wild: opened chest ${c.id} becomes floor`);
  }
  for (const f of fights) {
    g.flags[f.id] = true;
    check(W.tile(g, f.x, f.y) === 'floor', `wild: defeated fight ${f.id} becomes floor`);
  }
  const after = W.events(g);
  for (const c of chests) check(!after.some(e => e.x === c.x && e.y === c.y), `wild: opened chest ${c.id} removed from events`);
  for (const f of fights) check(!after.some(e => e.x === f.x && e.y === f.y), `wild: defeated fight ${f.id} removed from events`);
  validateEvents(g, 'wild after chests+fights', { from: south });

  // optional events are single-use and never softlock
  g.flags.pet = true; g.flags.offering = true;
  const petEv = after.find(e => e.action === 'pet');
  const offEv = after.find(e => e.action === 'offering');
  check(!!petEv && !!offEv, 'wild: pet and offering available before completion');
  // re-fetch after clearing
  // (pet/offering were still in `after`; grab coordinates from the fresh event list)
  const freshPet = events.find(e => e.action === 'pet');
  const freshOff = events.find(e => e.action === 'offering');
  check(W.tile(g, freshPet.x, freshPet.y) === 'floor', 'wild: pet becomes floor once found');
  check(W.tile(g, freshOff.x, freshOff.y) === 'floor', 'wild: offering becomes floor once picked');
  const shrineEv = events.find(e => e.action === 'shrine');
  g.flags.shrine = true;
  check(W.tile(g, shrineEv.x, shrineEv.y) === 'wall', 'wild: completed shrine stays solid');
  const done = W.events(g);
  check(!done.some(e => e.action === 'pet' || e.action === 'offering' || e.action === 'shrine'), 'wild: optional events removed when flagged');
  validateEvents(g, 'wild completed', { from: south });
}

/* ------------------------------------------------------------------ */
/* 4. f1: chests/fights -> floor, exits always open                     */
/* ------------------------------------------------------------------ */
{
  const g = newGame('f1', {});
  const south = W.spawn('f1', 'south');
  const north = W.spawn('f1', 'north');
  const { events } = validateEvents(g, 'f1 fresh', { from: south });
  check(events.some(e => e.action === 'north'), 'f1: north exit open');
  for (const e of events) {
    if (e.action.startsWith('chest:')) g.flags[e.action.slice(6)] = true;
    if (e.action.startsWith('fight:')) g.flags[parseFight(e.action).id] = true;
    if (e.action.startsWith('chest:') || e.action.startsWith('fight:')) check(W.tile(g, e.x, e.y) === 'floor', `f1: cleared ${e.action} -> floor`);
  }
  const left = W.events(g);
  check(left.length === 2 && left.every(e => e.action === 'south' || e.action === 'north'), 'f1: only exits remain after clearing');
  validateEvents(g, 'f1 cleared', { from: south });
  validateEvents(g, 'f1 cleared from north', { from: north });
}

/* ------------------------------------------------------------------ */
/* 5. f2: north + gate blocked until drain; flooded events hidden      */
/* ------------------------------------------------------------------ */
{
  const g = newGame('f2', {});
  const south = W.spawn('f2', 'south');
  const { events } = validateEvents(g, 'f2 fresh', { from: south });
  check(W.tile(g, 9, 0) === 'wall', 'f2 fresh: north exit tile blocked');
  check(!events.some(e => e.action === 'north'), 'f2 fresh: north exit not offered');
  for (const x of [8, 9, 10]) check(W.tile(g, x, 3) === 'wall', `f2 fresh: gate cell (${x},3) blocked`);
  const drainEv = events.find(e => e.action === 'drain');
  check(!!drainEv, 'f2 fresh: drain switch available');
  check(events.some(e => /^fight:f2_b:/.test(e.action)), 'f2 fresh: both regular fights visible (f2_b on the spine)');
  check(!events.some(e => e.action === 'chest:f2_c2'), 'f2 fresh: submerged chest f2_c2 hidden');
  check(W.tile(g, 6, 14) === 'wall', 'f2 fresh: flooded floor tile blocked');
  check(W.tile(g, 4, 6) === 'wall', 'f2 fresh: submerged chest tile blocked');
  check(events.some(e => /^fight:f2_a:/.test(e.action)), 'f2 fresh: fight f2_a visible');

  // uniqueID flags become floor even for submerged tiles; the gate stays shut
  const gSub = newGame('f2', { f2_c2: true });
  check(W.tile(gSub, 4, 6) === 'floor', 'f2: flags.f2_c2 puts the chest tile on floor');
  check(W.tile(gSub, 9, 0) === 'wall' && W.tile(gSub, 9, 3) === 'wall', 'f2: submerged flags alone do not open the north gate');
  check(!W.events(gSub).some(e => e.action === 'north'), 'f2: submerged flags alone do not offer north');
  check(W.events(gSub).some(e => e.action === 'drain'), 'f2: drain switch still available with submerged flags set');

  g.flags.drain = true;
  check(W.tile(g, drainEv.x, drainEv.y) === 'floor', 'f2 drained: switch becomes floor');
  for (const x of [8, 9, 10]) check(isWalk(W.tile(g, x, 3)), `f2 drained: gate cell (${x},3) opens`);
  check(W.tile(g, 9, 0) === 'north', 'f2 drained: north exit becomes action');
  const after = validateEvents(g, 'f2 drained', { from: south }).events;
  check(after.some(e => e.action === 'north'), 'f2 drained: north exit offered');
  check(after.some(e => /^fight:f2_b:/.test(e.action)), 'f2 drained: fight f2_b still available');
  check(after.some(e => e.action === 'chest:f2_c2'), 'f2 drained: chest f2_c2 appears');
  check(isWalk(W.tile(g, 6, 14)), 'f2 drained: flooded floor becomes walkable');
  check(!after.some(e => e.action === 'drain'), 'f2 drained: drain switch single-use');
  validateEvents(g, 'f2 drained from north', { from: W.spawn('f2', 'north') });

  for (const e of after) {
    if (e.action.startsWith('chest:')) {
      g.flags[e.action.slice(6)] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f2: opened ${e.action} -> floor`);
    }
    if (e.action.startsWith('fight:')) {
      g.flags[parseFight(e.action).id] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f2: defeated ${e.action} -> floor`);
    }
  }
  validateEvents(g, 'f2 cleared', { from: south });
}

/* ------------------------------------------------------------------ */
/* 6. f3: north + gate blocked until warden                            */
/* ------------------------------------------------------------------ */
{
  const g = newGame('f3', {});
  const south = W.spawn('f3', 'south');
  const { events } = validateEvents(g, 'f3 fresh', { from: south });
  check(W.tile(g, 9, 0) === 'wall', 'f3 fresh: north exit tile blocked');
  check(!events.some(e => e.action === 'north'), 'f3 fresh: north exit not offered');
  for (const x of [8, 9, 10]) check(W.tile(g, x, 2) === 'wall', `f3 fresh: gate cell (${x},2) blocked`);
  const warden = events.find(e => /^fight:warden:/.test(e.action));
  check(!!warden && warden.action === 'fight:warden:warden', 'f3 fresh: Warden fight offered at uniqueID warden');
  check(W.tile(g, warden.x, warden.y) === 'fight:warden:warden', 'f3 fresh: Warden tile is fight action');

  g.flags.warden = true;
  check(W.tile(g, warden.x, warden.y) === 'floor', 'f3 warden defeated: boss tile -> floor');
  for (const x of [8, 9, 10]) check(isWalk(W.tile(g, x, 2)), `f3 warden defeated: gate cell (${x},2) opens`);
  check(W.tile(g, 9, 0) === 'north', 'f3 warden defeated: north exit becomes action');
  const after = validateEvents(g, 'f3 warden defeated', { from: south }).events;
  check(after.some(e => e.action === 'north'), 'f3 warden defeated: north exit offered');
  check(!after.some(e => /^fight:warden:/.test(e.action)), 'f3 warden defeated: boss removed');
  validateEvents(g, 'f3 warden defeated from north', { from: W.spawn('f3', 'north') });

  for (const e of after) {
    if (e.action.startsWith('chest:')) g.flags[e.action.slice(6)] = true;
    if (e.action.startsWith('fight:')) g.flags[parseFight(e.action).id] = true;
  }
  validateEvents(g, 'f3 cleared', { from: south });
}

/* ------------------------------------------------------------------ */
/* 7. f4: fountain + open exits                                        */
/* ------------------------------------------------------------------ */
{
  const g = newGame('f4', {});
  const south = W.spawn('f4', 'south');
  const { events } = validateEvents(g, 'f4 fresh', { from: south });
  const fountain = events.find(e => e.action === 'fountain');
  check(!!fountain && W.tile(g, fountain.x, fountain.y) === 'fountain', 'f4: fountain tile returns fountain');
  check(events.some(e => e.action === 'north'), 'f4: north exit open');
  for (const e of events) {
    if (e.action.startsWith('chest:')) {
      g.flags[e.action.slice(6)] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f4: opened ${e.action} -> floor`);
    }
    if (e.action.startsWith('fight:')) {
      g.flags[parseFight(e.action).id] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f4: defeated ${e.action} -> floor`);
    }
  }
  const after = W.events(g);
  check(after.some(e => e.action === 'fountain'), 'f4: fountain remains available');
  check(W.tile(g, fountain.x, fountain.y) === 'fountain', 'f4: fountain stays usable');
  validateEvents(g, 'f4 cleared', { from: south });
}

/* ------------------------------------------------------------------ */
/* 8. f5: crystal gated by Tidekeeper                                  */
/* ------------------------------------------------------------------ */
{
  const g = newGame('f5', {});
  const south = W.spawn('f5', 'south');
  const { events } = validateEvents(g, 'f5 fresh', { from: south });
  const crystalEv = events.find(e => e.action === 'crystal');
  check(!crystalEv, 'f5 fresh: crystal not offered before Tidekeeper');
  check(W.tile(g, 9, 2) === 'wall', 'f5 fresh: crystal tile blocked');
  const boss = events.find(e => /^fight:tidekeeper:/.test(e.action));
  check(!!boss && boss.action === 'fight:tidekeeper:tidekeeper', 'f5 fresh: Tidekeeper fight uses uniqueID tidekeeper');

  // unrelated flags must not unlock the crystal
  const gWeird = newGame('f5', { warden: true, drain: true, crystal: true, tidekeeper: false });
  // (crystal flag set here represents restored crystal; tile still must not be walkable)
  check(W.tile(gWeird, 9, 2) === 'wall', 'f5: crystal tile is never walkable');

  g.flags.tidekeeper = true;
  check(W.tile(g, boss.x, boss.y) === 'floor', 'f5: Tidekeeper tile -> floor once defeated');
  check(W.tile(g, 9, 2) === 'crystal', 'f5: crystal becomes usable after Tidekeeper');
  const after = validateEvents(g, 'f5 tidekeeper defeated', { from: south }).events;
  check(after.some(e => e.action === 'crystal'), 'f5: crystal event offered after Tidekeeper');
  validateEvents(g, 'f5 tidekeeper defeated from north', { from: W.spawn('f5', 'north') });

  // restore via flag
  const gRestored = newGame('f5', { tidekeeper: true, crystal: true });
  check(W.tile(gRestored, 9, 2) === 'wall', 'f5: restored crystal tile solid');
  check(!W.events(gRestored).some(e => e.action === 'crystal'), 'f5: restored crystal removed from events');
  validateEvents(gRestored, 'f5 restored', { from: south });

  // restore via stage progression (return / done)
  for (const stage of ['return', 'done']) {
    const gs = newGame('f5', { tidekeeper: true }, stage);
    check(W.tile(gs, 9, 2) === 'wall', `f5: stage ${stage} counts as restored`);
    check(!W.events(gs).some(e => e.action === 'crystal'), `f5: stage ${stage} removes crystal event`);
  }
  const gReadyStage = newGame('f5', { tidekeeper: true }, 'accepted');
  check(W.tile(gReadyStage, 9, 2) === 'crystal', 'f5: accepted stage with Tidekeeper defeated leaves crystal usable');

  for (const e of after) {
    if (e.action.startsWith('chest:')) {
      g.flags[e.action.slice(6)] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f5: opened ${e.action} -> floor`);
    }
    if (e.action.startsWith('fight:') && !/^fight:tidekeeper:/.test(e.action)) {
      g.flags[parseFight(e.action).id] = true;
      check(W.tile(g, e.x, e.y) === 'floor', `f5: defeated ${e.action} -> floor`);
    }
  }
  validateEvents(g, 'f5 cleared', { from: south });
}

/* ------------------------------------------------------------------ */
/* 9. Unknown / village maps and draw smoke tests                      */
/* ------------------------------------------------------------------ */
{
  const gv = newGame('village', {});
  check(W.tile(gv, 12, 24) === 'wall', 'village is not handled by WorldMap.tile');
  check(W.events(gv).length === 0, 'village has no WorldMap events');
  check(W.spawn('nope', 'south').x === 0 && W.spawn('nope', 'south').y === 0, 'unknown spawn is safe');
  const c0 = fakeCtx();
  W.draw(c0, gv, 12, 24, 'up', 0, 0);
  check(c0.count() >= 1, 'draw on unhandled map fills background safely');

  const positions = {
    wild: [[12, 28], [7, 24], [9, 17], [19, 20], [12, 12], [12, 6], [12, 2]],
    f1: [[9, 18], [4, 10], [9, 4]],
    f2: [[9, 18], [7, 10], [9, 8], [9, 2]],
    f3: [[9, 18], [9, 6], [14, 10]],
    f4: [[9, 18], [4, 11], [12, 10]],
    f5: [[9, 18], [9, 9], [9, 7], [9, 4]]
  };
  const flagSets = [
    {},
    { drain: true },
    { tidekeeper: true },
    { tidekeeper: true, crystal: true, stage: 'return' },
    { drain: true, warden: true, tidekeeper: true, crystal: true, stage: 'done' }
  ];
  for (const mapId of MAPS) {
    for (const flags of flagSets) {
      const st = flags.stage; const fl = Object.assign({}, flags); delete fl.stage;
      const g = newGame(mapId, fl, st);
      const before = JSON.stringify(g);
      for (const [x, y] of positions[mapId]) {
        const c = fakeCtx();
        W.draw(c, g, x, y, 'down', 1, 1.25);
        check(c.count() > 200, `${mapId} draw (${x},${y}) paints pixels`);
        W.draw(c, g, x + 0.5, y + 0.25, 'up', 2, 3.5);
        check(c.count() > 400, `${mapId} draw fractional position paints pixels`);
      }
      check(JSON.stringify(g) === before, `${mapId}: draw does not mutate game state`);
    }
  }
  // tile/events/spawn do not mutate state
  const g = newGame('wild', {});
  const snap = JSON.stringify(g);
  W.tile(g, 12, 28); W.events(g); W.spawn('wild', 'south');
  check(JSON.stringify(g) === snap, 'queries do not mutate game state');
}

console.log(`maps.test.cjs: ${passed} checks passed`);
