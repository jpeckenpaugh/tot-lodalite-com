/* Tower of Tides — field, sanctuary and duel integration.
   Classic script. All rendering uses the shared 256 x 240 picture. */
(function () {
  'use strict';

  var W = 256;
  var H = 240;
  var SAVE_KEY = 'tot-immersion-v1';
  var LEGACY_KEY = 'tot-save-v1';
  var STEP_TIME = 0.16;
  var TYPE_SPEED = 36;
  var SANCT_SPEED = 78;
  var BEAM_RAMP = 1.1;
  var BEAM_TOTAL = 2.2;

  var SPAWN = { x: 12, y: 24, facing: 'up' };
  var MAREN = { x: 12, y: 14 };
  var DOORS = [
    { x: 7, y: 13, kind: 'locked' },
    { x: 17, y: 13, kind: 'locked' },
    { x: 12, y: 5, kind: 'tower' }
  ];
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
  var HEROES = [
    { id: 'aldric', name: 'ALDRIC', cls: 'WARRIOR', maxHp: 40, maxMp: 0, color: '#d94a3d', hi: '#ff8064', lo: '#8e2a2e' },
    { id: 'mira', name: 'MIRA', cls: 'MONK', maxHp: 30, maxMp: 20, color: '#4fbd68', hi: '#93e88f', lo: '#276c46' },
    { id: 'orin', name: 'ORIN', cls: 'MAGE', maxHp: 20, maxMp: 30, color: '#8f58e3', hi: '#c79cff', lo: '#512e8d' },
    { id: 'rowan', name: 'ROWAN', cls: 'ARCHER', maxHp: 28, maxMp: 0, color: '#eab040', hi: '#ffe58c', lo: '#966222' }
  ];

  var canvas = document.getElementById('game');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (ctx) ctx.imageSmoothingEnabled = false;
  var stageEl = document.getElementById('stage');
  var controls = document.getElementById('touch-controls');

  /* Game state. */
  var mode = 'title';
  var dialogueReturn = 'field';
  var menuReturn = 'field';
  var gameStarted = false;
  var questStage = 'arrive';
  var crystalRestored = false;
  var metElder = false;
  var gold = 0;
  var xp = 0;
  var potions = 3;
  var party = freshParty();
  var lastRewards = { xp: 0, gold: 0 };
  var doneLineIndex = 0;

  var player = { x: SPAWN.x, y: SPAWN.y, facing: SPAWN.facing };
  var move = null;
  var stepFrame = 2;

  var sanct = { x: 128, y: 210, facing: 'up', step: 0, anim: 0 };

  var dialogue = null;
  var lines = [];
  var speaker = '';
  var chars = 0;
  var titleChoice = 1;
  var hasSave = false;

  var nowSec = 0;
  var lastNow = null;
  var beamElapsed = 0;
  var battleToken = 0;

  /* Input state. */
  var presses = [];
  var bufferedDir = null;
  var blockHeldMove = false;
  var pointerTokens = {};

  function freshParty() {
    return HEROES.map(function (h) {
      return { id: h.id, hp: h.maxHp, mp: h.maxMp };
    });
  }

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
    if (mode === 'battle') {
      duelInput(dir);
      return;
    }
    if (mode === 'title') {
      titleNavigate();
      return;
    }
    if (mode === 'field') {
      presses.push({ id: id, dir: dir });
      blockHeldMove = false;
      bufferedDir = dir;
      if (!move) continueMovement();
      return;
    }
    if (mode === 'sanctuary') {
      presses.push({ id: id, dir: dir });
      blockHeldMove = false;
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
   * Field collision and save data
   * ------------------------------------------------------------------ */
  function isWalkable(x, y) {
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return false;
    if (x !== Math.floor(x) || y !== Math.floor(y)) return false;
    if (x === MAREN.x && y === MAREN.y) return false;
    for (var i = 0; i < DOORS.length; i++) {
      if (DOORS[i].x === x && DOORS[i].y === y) return false;
    }
    if (!window.FieldArt || typeof window.FieldArt.walkable !== 'function') return false;
    return !!window.FieldArt.walkable(x, y);
  }

  function doorAt(x, y) {
    for (var i = 0; i < DOORS.length; i++) {
      if (DOORS[i].x === x && DOORS[i].y === y) return DOORS[i];
    }
    return null;
  }

  function normalizeParty(raw) {
    var out = freshParty();
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < HEROES.length; i++) {
      var h = HEROES[i];
      var src = null;
      for (var j = 0; j < raw.length; j++) {
        if (raw[j] && typeof raw[j] === 'object' && raw[j].id === h.id) {
          src = raw[j];
          break;
        }
      }
      if (!src && raw[i] && typeof raw[i] === 'object') src = raw[i];
      if (src) {
        out[i].hp = toInt(src.hp, 0, h.maxHp, h.maxHp);
        out[i].mp = toInt(src.mp, 0, h.maxMp, h.maxMp);
      }
    }
    return out;
  }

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

  function readNewSave() {
    var d = readJsonKey(SAVE_KEY);
    if (!d || typeof d !== 'object' || d.v !== 1) return null;
    if (!STAGES[d.stage]) return null;

    var st = d.stage;
    var restored = !!d.crystalRestored;
    if (st === 'return' || st === 'done') restored = true;
    else if (restored) st = 'return';

    var x = d.x;
    var y = d.y;
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y) ||
        x !== Math.floor(x) || y !== Math.floor(y) || !isWalkable(x, y)) {
      x = SPAWN.x;
      y = SPAWN.y;
    }
    var facing = d.facing;
    if (facing !== 'up' && facing !== 'down' && facing !== 'left' && facing !== 'right') facing = 'up';

    return {
      stage: st,
      crystalRestored: restored,
      metElder: !!d.metElder || st !== 'arrive',
      gold: toInt(d.gold, 0, 99999999, 0),
      xp: toInt(d.xp, 0, 99999999, 0),
      potions: toInt(d.potions, 0, 99, 3),
      party: normalizeParty(d.party),
      x: x,
      y: y,
      facing: facing
    };
  }

  /* Legacy tot-save-v1 records carry quest flags and rewards only.
     Position, scene and any old renderer state are deliberately discarded. */
  function readLegacySave() {
    var d = readJsonKey(LEGACY_KEY);
    if (!d || typeof d !== 'object' || d.v !== 1) return null;
    if (!STAGES[d.stage]) return null;

    var st = d.stage;
    var restored = !!d.crystalRestored;
    if (st === 'return' || st === 'done') restored = true;
    else if (restored) st = 'return';

    return {
      stage: st,
      crystalRestored: restored,
      metElder: !!d.metElder || st !== 'arrive',
      gold: toInt(d.gold, 0, 99999999, 0),
      xp: toInt(d.xp, 0, 99999999, 0),
      potions: toInt(d.potions, 0, 99, 3)
    };
  }

  function migrateLegacy(legacy) {
    return {
      stage: legacy.stage,
      crystalRestored: legacy.crystalRestored,
      metElder: legacy.metElder,
      gold: legacy.gold,
      xp: legacy.xp,
      potions: legacy.potions,
      party: freshParty(),
      x: SPAWN.x,
      y: SPAWN.y,
      facing: SPAWN.facing
    };
  }

  function buildSave() {
    return {
      v: 1,
      stage: questStage,
      crystalRestored: !!crystalRestored,
      metElder: !!metElder,
      gold: gold,
      xp: xp,
      potions: potions,
      party: HEROES.map(function (h, i) {
        var p = party[i] || { id: h.id, hp: h.maxHp, mp: h.maxMp };
        return {
          id: h.id,
          hp: toInt(p.hp, 0, h.maxHp, h.maxHp),
          mp: toInt(p.mp, 0, h.maxMp, h.maxMp)
        };
      }),
      x: player.x,
      y: player.y,
      facing: player.facing
    };
  }

  function writeSave(data) {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      return false;
    }
  }

  function saveGame() {
    if (!gameStarted) return false;
    var ok = writeSave(buildSave());
    if (ok) hasSave = true;
    return ok;
  }

  function saveIfStable() {
    if (!gameStarted) return;
    if (mode === 'field' || mode === 'sanctuary' || mode === 'menu' || mode === 'dialogue') {
      saveGame();
    }
  }

  function refreshHasSave() {
    var data = readNewSave();
    if (!data) data = readLegacySave();
    hasSave = !!data;
    if (!hasSave) titleChoice = 1;
    return data;
  }

  /* ------------------------------------------------------------------ *
   * Dialogue
   * ------------------------------------------------------------------ */
  function pageTotal(page) {
    var n = 0;
    for (var i = 0; i < page.lines.length; i++) n += page.lines[i].length;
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
    mode = 'dialogue';
    dialogueReturn = returnMode || 'field';
    dialogue = { pages: pages, index: 0, chars: 0, closable: !!closable, onDone: onDone || null };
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
    var ret = dialogueReturn;
    dialogue = null;
    syncDialogueUI();
    mode = ret;
    clearPresses();
    if (done) done();
  }

  function closeDialogue() {
    if (!dialogue || !dialogue.closable) return;
    var ret = dialogueReturn;
    dialogue = null;
    syncDialogueUI();
    mode = ret;
    clearPresses();
  }

  /* ------------------------------------------------------------------ *
   * Story and interactions
   * ------------------------------------------------------------------ */
  function currentObjective() {
    if (!crystalRestored) {
      if (questStage === 'accepted' || metElder) return 'GO NORTH. WAKE THE CRYSTAL.';
      return 'FIND MAREN IN DRIFTWOOD.';
    }
    if (questStage === 'done') return 'THE TIDE IS CALM. EXPLORE.';
    return 'RETURN TO MAREN.';
  }

  function buildMenuParty() {
    return HEROES.map(function (h, i) {
      var p = party[i] || { id: h.id, hp: h.maxHp, mp: h.maxMp };
      var hp = toInt(p.hp, 0, h.maxHp, h.maxHp);
      var mp = toInt(p.mp, 0, h.maxMp, h.maxMp);
      var hpBar = (h.maxHp > 0 && hp > 0) ? Math.max(1, Math.round(hp / h.maxHp * 8)) : 0;
      var mpBar = (h.maxMp > 0 && mp > 0) ? Math.max(1, Math.round(mp / h.maxMp * 6)) : 0;
      return {
        name: h.name,
        cls: h.cls,
        hp: hp + '/' + h.maxHp,
        mp: mp + '/' + h.maxMp,
        hpBar: hpBar,
        mpBar: mpBar,
        color: h.color,
        hi: h.hi,
        lo: h.lo
      };
    });
  }

  function buildUIState() {
    return {
      mode: mode,
      lines: lines,
      speaker: speaker,
      chars: chars,
      hasSave: hasSave,
      choice: titleChoice,
      objective: currentObjective(),
      party: buildMenuParty(),
      xp: xp,
      gold: gold,
      potions: potions,
      reward: lastRewards,
      stage: questStage,
      accepted: questStage === 'accepted'
    };
  }

  function talkMaren() {
    if (questStage === 'arrive') {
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
        }
      ], true, 'field', function () {
        metElder = true;
        questStage = 'accepted';
        saveGame();
      });
      return;
    }

    if (questStage === 'accepted') {
      beginDialogue([
        {
          speaker: 'Maren',
          lines: [
            'Take the north road.',
            'Wake the crystal before',
            'the next high tide.'
          ]
        }
      ], true, 'field', null);
      return;
    }

    if (questStage === 'return') {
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
      ], true, 'field', function () {
        metElder = true;
        questStage = 'done';
        saveGame();
      });
      return;
    }

    var doneLines = [
      ['The lamp in every window', 'burns bright tonight. Rest', 'awhile, heroes.'],
      ['Even the gulls have come', 'back to the harbor. Listen!'],
      ['Climb the tower again.', 'The crystal hums when happy.']
    ];
    var pick = doneLines[doneLineIndex % doneLines.length];
    doneLineIndex++;
    beginDialogue([{ speaker: 'Maren', lines: pick }], true, 'field', null);
  }

  function openDoor(door) {
    if (door.kind === 'tower') {
      enterSanctuary();
      return;
    }
    beginDialogue([{ speaker: '', lines: ['Locked.'] }], true, 'field', null);
  }

  function continueMovement() {
    if (mode !== 'field' || move) return;
    var dir = bufferedDir;
    bufferedDir = null;
    if (!dir) {
      if (blockHeldMove) return;
      dir = lastHeldDir();
      if (!dir) return;
    }
    tryStartMove(dir);
  }

  function tryStartMove(dir) {
    if (mode !== 'field' || move) return;
    player.facing = dir;
    var d = DIRS[dir];
    var nx = player.x + d.dx;
    var ny = player.y + d.dy;
    var door = doorAt(nx, ny);
    if (door) {
      openDoor(door);
      return;
    }
    if (!isWalkable(nx, ny)) return;
    stepFrame = stepFrame === 1 ? 2 : 1;
    move = { fx: player.x, fy: player.y, tx: nx, ty: ny, dir: dir, elapsed: 0, dur: STEP_TIME };
  }

  function fieldInteract() {
    if (mode !== 'field' || move) return;
    var d = DIRS[player.facing];
    var tx = player.x + d.dx;
    var ty = player.y + d.dy;
    if (tx === MAREN.x && ty === MAREN.y) {
      talkMaren();
      return;
    }
    var door = doorAt(tx, ty);
    if (door) openDoor(door);
  }

  function openMenu() {
    if (mode !== 'field' && mode !== 'sanctuary') return;
    menuReturn = mode;
    mode = 'menu';
    saveGame();
    clearPresses();
  }

  function closeMenu() {
    if (mode !== 'menu') return;
    mode = menuReturn || 'field';
    clearPresses();
    saveGame();
  }

  function confirmAction() {
    if (mode === 'title') {
      titleConfirm();
      return;
    }
    if (mode === 'confirm') {
      startNewGame();
      return;
    }
    if (mode === 'dialogue') {
      advanceDialogue();
      return;
    }
    if (mode === 'field') {
      fieldInteract();
      return;
    }
    if (mode === 'sanctuary') {
      sanctuaryInteract();
      return;
    }
    if (mode === 'battle') {
      duelInput('a');
      return;
    }
    if (mode === 'beam') {
      skipBeam();
      return;
    }
    if (mode === 'reward') closeReward();
  }

  function cancelAction() {
    if (mode === 'confirm') {
      mode = 'title';
      titleChoice = 1;
      clearPresses();
      return;
    }
    if (mode === 'dialogue') {
      closeDialogue();
      return;
    }
    if (mode === 'menu') {
      closeMenu();
      return;
    }
    if (mode === 'battle') {
      duelInput('b');
      return;
    }
    if (mode === 'beam') {
      skipBeam();
      return;
    }
    if (mode === 'reward') closeReward();
  }

  function startAction() {
    if (mode === 'title') {
      titleConfirm();
      return;
    }
    if (mode === 'confirm') return;
    if (mode === 'field' || mode === 'sanctuary') {
      openMenu();
      return;
    }
    if (mode === 'menu') {
      closeMenu();
      return;
    }
    if (mode === 'battle') {
      duelInput('start');
      return;
    }
    if (mode === 'beam') {
      skipBeam();
      return;
    }
    if (mode === 'reward') closeReward();
  }

  /* ------------------------------------------------------------------ *
   * New game, continue and migration
   * ------------------------------------------------------------------ */
  function titleConfirm() {
    refreshHasSave();
    if (hasSave && titleChoice === 0) {
      if (continueGame()) return;
      return;
    }
    if (!hasSave) {
      startNewGame();
      return;
    }
    mode = 'confirm';
    syncDialogueUI();
    clearPresses();
  }

  function startNewGame() {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch (err) {
      /* Storage may be unavailable; the game still runs for this session. */
    }
    gameStarted = true;
    questStage = 'arrive';
    crystalRestored = false;
    metElder = false;
    gold = 0;
    xp = 0;
    potions = 3;
    party = freshParty();
    lastRewards = { xp: 0, gold: 0 };
    doneLineIndex = 0;
    player.x = SPAWN.x;
    player.y = SPAWN.y;
    player.facing = SPAWN.facing;
    move = null;
    stepFrame = 2;
    sanct.x = 128;
    sanct.y = 210;
    sanct.facing = 'up';
    sanct.step = 0;
    sanct.anim = 0;
    dialogue = null;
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

  function applySave(data) {
    questStage = data.stage;
    crystalRestored = data.crystalRestored;
    metElder = data.metElder;
    gold = data.gold;
    xp = data.xp;
    potions = data.potions;
    party = normalizeParty(data.party);
    lastRewards = { xp: 0, gold: 0 };
    player.x = data.x;
    player.y = data.y;
    player.facing = data.facing;
    move = null;
    stepFrame = 2;
    sanct.x = 128;
    sanct.y = 210;
    sanct.facing = 'up';
    sanct.step = 0;
    sanct.anim = 0;
    dialogue = null;
    syncDialogueUI();
    gameStarted = true;
    mode = 'field';
    clearPresses();
    hasSave = true;
  }

  function continueGame() {
    var data = readNewSave();
    if (!data) {
      var legacy = readLegacySave();
      if (legacy) {
        data = migrateLegacy(legacy);
        writeSave(data);
      }
    }
    if (!data) {
      refreshHasSave();
      return false;
    }
    applySave(data);
    return true;
  }

  /* ------------------------------------------------------------------ *
   * Sanctuary, battle and victory sequence
   * ------------------------------------------------------------------ */
  function enterSanctuary() {
    mode = 'sanctuary';
    player.facing = 'up';
    move = null;
    bufferedDir = null;
    sanct.x = 128;
    sanct.y = 210;
    sanct.facing = 'up';
    sanct.step = 0;
    sanct.anim = 0;
    clearPresses();
    saveGame();
  }

  function exitSanctuary() {
    mode = 'field';
    player.x = 12;
    player.y = 6;
    player.facing = 'down';
    move = null;
    stepFrame = 2;
    clearPresses();
    saveGame();
  }

  function sanctuaryInteract() {
    var nearCrystal = Math.abs(sanct.x - 128) <= 40 && sanct.y <= 122;
    if (nearCrystal) {
      if (crystalRestored) {
        beginDialogue([
          {
            speaker: 'Orin',
            lines: [
              'The crystal sings again.',
              'Softly, like the tide heard',
              'from a warm room.'
            ]
          }
        ], true, 'sanctuary', null);
      } else {
        startBattle();
      }
      return;
    }
    if (sanct.y >= 216) exitSanctuary();
  }

  function updateSanctuary(dt) {
    var dir = lastHeldDir();
    if (!dir) {
      sanct.step = 0;
      return;
    }
    sanct.facing = dir;
    var d = DIRS[dir];
    var dist = SANCT_SPEED * dt;
    var nx = sanct.x + d.dx * dist;
    var ny = sanct.y + d.dy * dist;

    if (dir === 'down' && ny >= 224) {
      exitSanctuary();
      return;
    }
    if (nx < 72) nx = 72;
    if (nx > 184) nx = 184;
    if (ny < 72) ny = 72;
    if (ny > 224) ny = 224;

    if (Math.abs(nx - sanct.x) > 0.0001 || Math.abs(ny - sanct.y) > 0.0001) {
      if (sanct.step === 0) sanct.step = 1;
      sanct.anim += dt;
      if (sanct.anim >= 0.14) {
        sanct.anim = 0;
        sanct.step = sanct.step === 1 ? 2 : 1;
      }
    } else {
      sanct.step = 0;
    }
    sanct.x = nx;
    sanct.y = ny;
  }

  function duelInput(key) {
    if (window.Duel && typeof window.Duel.input === 'function') {
      window.Duel.input(key);
    }
  }

  function startBattle() {
    if (!window.Duel || typeof window.Duel.start !== 'function') {
      beginDialogue([{ speaker: '', lines: ['The guardian is stirring.'] }], true, 'sanctuary', null);
      return;
    }
    mode = 'battle';
    battleToken++;
    var token = battleToken;
    clearPresses();
    window.Duel.start(potions, function (state) {
      if (token !== battleToken) return;
      battleToken++;
      onBattleFinish(state || {});
    });
  }

  function syncPartyFromBattle(s) {
    if (!s || !Array.isArray(s.heroes)) return;
    for (var i = 0; i < HEROES.length; i++) {
      var h = HEROES[i];
      var bh = null;
      for (var j = 0; j < s.heroes.length; j++) {
        if (s.heroes[j] && s.heroes[j].id === h.id) {
          bh = s.heroes[j];
          break;
        }
      }
      if (!bh && s.heroes[i] && typeof s.heroes[i] === 'object') bh = s.heroes[i];
      if (!bh) continue;
      party[i].hp = toInt(bh.hp, 0, h.maxHp, party[i].hp);
      party[i].mp = toInt(bh.mp, 0, h.maxMp, party[i].mp);
    }
  }

  function battleStatus(s) {
    var st = s.status;
    if (st === 'victory' || st === 'defeat' || st === 'escaped') return st;
    if (st === 'escape' || st === 'fled' || st === 'flee') return 'escaped';
    var r = s.result;
    if (r === 'victory' || r === 'defeat' || r === 'escaped') return r;
    if (r === 'escape' || r === 'fled' || r === 'flee') return 'escaped';
    return 'defeat';
  }

  function onBattleFinish(s) {
    var status = battleStatus(s);
    if (status === 'victory') handleVictory(s);
    else if (status === 'escaped') handleEscape(s);
    else handleDefeat(s);
  }

  function handleVictory(s) {
    var first = !crystalRestored;
    if (first) {
      var gainedXp = toInt(s.xp, 0, 99999999, 0);
      var gainedGold = toInt(s.gold, 0, 99999999, 0);
      xp += gainedXp;
      gold += gainedGold;
      potions = toInt(s.potions, 0, 99, potions);
      crystalRestored = true;
      questStage = 'return';
      lastRewards = { xp: gainedXp, gold: gainedGold };
      player.x = SPAWN.x;
      player.y = SPAWN.y;
      player.facing = 'up';
    } else {
      potions = toInt(s.potions, 0, 99, potions);
      lastRewards = { xp: 0, gold: 0 };
    }
    syncPartyFromBattle(s);
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    saveGame(); /* Immediate victory save; rewards are applied once, before the beam. */
    mode = 'beam';
    beamElapsed = 0;
    clearPresses();
  }

  function handleEscape(s) {
    potions = toInt(s.potions, 0, 99, potions);
    syncPartyFromBattle(s);
    mode = 'sanctuary';
    sanct.x = 128;
    sanct.y = 204;
    sanct.facing = 'up';
    sanct.step = 0;
    sanct.anim = 0;
    clearPresses();
    saveGame();
  }

  function handleDefeat(s) {
    potions = 3;
    party = freshParty();
    if (questStage === 'arrive') {
      questStage = 'accepted';
      metElder = true;
    }
    player.x = 12;
    player.y = 15;
    player.facing = 'up';
    move = null;
    stepFrame = 2;
    bufferedDir = null;
    saveGame();
    beginDialogue([
      {
        speaker: 'Maren',
        lines: [
          'Easy now. You are safe.',
          'The guardian is strong, but',
          'you are stronger together.'
        ]
      },
      {
        speaker: 'Maren',
        lines: [
          'Rest, then climb the tower',
          'again. Slimes fear fire;',
          'bats fall to arrows.'
        ]
      }
    ], true, 'field', function () {
      saveGame();
    });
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
    mode = 'reward';
    player.x = SPAWN.x;
    player.y = SPAWN.y;
    player.facing = 'up';
    move = null;
    stepFrame = 2;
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
   * Update and draw
   * ------------------------------------------------------------------ */
  function visualPosition() {
    if (!move) return { x: player.x, y: player.y };
    var p = move.elapsed / move.dur;
    if (p < 0) p = 0;
    if (p > 1) p = 1;
    return {
      x: move.fx + (move.tx - move.fx) * p,
      y: move.fy + (move.ty - move.fy) * p
    };
  }

  function updateField(dt) {
    if (!move) return;
    move.elapsed += dt;
    if (move.elapsed >= move.dur) {
      var m = move;
      move = null;
      player.x = m.tx;
      player.y = m.ty;
      player.facing = m.dir;
      saveGame();
      continueMovement();
    }
  }

  function update(dt) {
    if (dialogue) {
      var page = dialogue.pages[dialogue.index];
      var total = pageTotal(page);
      if (dialogue.chars < total) {
        dialogue.chars = Math.min(total, dialogue.chars + TYPE_SPEED * dt);
        syncDialogueUI();
      }
    }
    if (mode === 'field') {
      updateField(dt);
    } else if (mode === 'sanctuary') {
      updateSanctuary(dt);
    } else if (mode === 'beam') {
      beamElapsed += dt;
      if (beamElapsed >= BEAM_TOTAL) enterReward();
    }
  }

  function renderFieldWorld(ctx) {
    var pos = visualPosition();
    var step = (mode === 'field' && move) ? stepFrame : 0;
    window.FieldArt.draw(ctx, pos.x, pos.y, player.facing, step, nowSec, !!crystalRestored);
  }

  function renderSanctuary(ctx, lit, beam) {
    ctx.fillStyle = '#050b16';
    ctx.fillRect(0, 0, W, H);
    window.Sanctuary.draw(ctx, nowSec, !!lit, beam);
    window.Sanctuary.leader(ctx, Math.round(sanct.x), Math.round(sanct.y), sanct.facing, sanct.step);
  }

  function render() {
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    if (mode === 'title' || mode === 'confirm') {
      window.FieldArt.title(ctx, nowSec);
      window.FieldUI.draw(ctx, buildUIState(), nowSec);
      return;
    }

    if (mode === 'field' || mode === 'reward' ||
        (mode === 'dialogue' && dialogueReturn === 'field') ||
        (mode === 'menu' && menuReturn === 'field')) {
      if (mode === 'reward') {
        window.FieldArt.draw(ctx, 12, 24, 'up', 0, nowSec, true);
      } else {
        renderFieldWorld(ctx);
      }
      if (mode !== 'field') window.FieldUI.draw(ctx, buildUIState(), nowSec);
      return;
    }

    if (mode === 'sanctuary' ||
        (mode === 'dialogue' && dialogueReturn === 'sanctuary') ||
        (mode === 'menu' && menuReturn === 'sanctuary')) {
      renderSanctuary(ctx, crystalRestored, crystalRestored ? 1 : 0);
      if (mode !== 'sanctuary') window.FieldUI.draw(ctx, buildUIState(), nowSec);
      return;
    }

    if (mode === 'battle') {
      window.Duel.draw(ctx, nowSec);
      return;
    }

    if (mode === 'beam') {
      renderSanctuary(ctx, true, beamStrength());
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
            if (mode === 'battle') duelInput(dir);
            else pressDir(dir, id);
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
