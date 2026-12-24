(function () {
  'use strict';

  var W = 256;
  var H = 240;
  var SAVE_KEY = 'field-preview-v1';
  var STEP_TIME = 0.16;
  var TYPE_SPEED = 36;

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

  var CONFIRM_LINES = ['START A NEW GAME?', 'ERASE YOUR SAVE?'];

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  if (ctx) ctx.imageSmoothingEnabled = false;
  var stage = document.getElementById('stage');
  var controls = document.getElementById('touch-controls');

  // Game state.
  var mode = 'title';
  var player = { x: SPAWN.x, y: SPAWN.y, facing: SPAWN.facing };
  var move = null;
  var stepFrame = 2;
  var dialogue = null;
  var lines = [];
  var speaker = '';
  var chars = 0;
  var titleChoice = 1;
  var hasSave = false;
  var questAccepted = false;
  var marenHelped = false;
  var gameStarted = false;
  var nowSec = 0;
  var lastNow = null;

  // Input state.
  var presses = [];
  var bufferedDir = null;
  var blockHeldMove = false;
  var pointerTokens = {};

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

  function pressDir(dir, id) {
    releaseDir(id);
    presses.push({ id: id, dir: dir });
    blockHeldMove = false;
    if (mode === 'field') {
      bufferedDir = dir;
      if (!move) continueMovement();
    } else if (mode === 'title') {
      titleNavigate();
    }
  }

  function titleNavigate() {
    if (!hasSave) {
      titleChoice = 1;
      return;
    }
    titleChoice = titleChoice === 0 ? 1 : 0;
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

  function readSave() {
    var raw = null;
    try {
      raw = window.localStorage.getItem(SAVE_KEY);
    } catch (err) {
      return null;
    }
    if (!raw) return null;
    var data = null;
    try {
      data = JSON.parse(raw);
    } catch (err2) {
      return null;
    }
    if (!data || typeof data !== 'object' || data.v !== 1) return null;
    if (typeof data.x !== 'number' || typeof data.y !== 'number') return null;
    if (!isFinite(data.x) || !isFinite(data.y)) return null;
    if (data.x !== Math.floor(data.x) || data.y !== Math.floor(data.y)) return null;
    if (!isWalkable(data.x, data.y)) return null;
    var facing = data.facing;
    if (facing !== 'up' && facing !== 'down' && facing !== 'left' && facing !== 'right') facing = 'up';
    return {
      x: data.x,
      y: data.y,
      facing: facing,
      accepted: !!data.accepted,
      helped: !!data.helped
    };
  }

  function refreshHasSave() {
    var data = readSave();
    hasSave = !!data;
    if (!hasSave) titleChoice = 1;
    return data;
  }

  function saveGame() {
    if (!gameStarted) return;
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1,
        x: player.x,
        y: player.y,
        facing: player.facing,
        accepted: questAccepted,
        helped: marenHelped
      }));
    } catch (err) {
      // Storage may be unavailable; the game still runs for this session.
    }
    refreshHasSave();
  }

  function saveIfExploring() {
    if (mode === 'field') saveGame();
  }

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

  function beginDialogue(modeName, pages, closable, onDone) {
    mode = modeName;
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
    dialogue = null;
    syncDialogueUI();
    mode = 'field';
    clearPresses();
    if (done) done();
  }

  function closeDialogue() {
    if (!dialogue || !dialogue.closable) return;
    dialogue = null;
    syncDialogueUI();
    mode = 'field';
    clearPresses();
  }

  function startMarenTalk() {
    var pages;
    if (!marenHelped) {
      pages = [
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
      ];
    } else {
      pages = [
        {
          speaker: 'Maren',
          lines: [
            'Take the north road.',
            'Wake the crystal before',
            'the next high tide.'
          ]
        }
      ];
    }
    beginDialogue('talk', pages, true, function () {
      marenHelped = true;
      questAccepted = true;
      saveGame();
    });
  }

  function beginMessage(kind, textLines) {
    beginDialogue(kind, [{ speaker: '', lines: textLines }], true, null);
  }

  function openDoor(door) {
    if (door.kind === 'tower') beginMessage('tower', ['The way opens soon.']);
    else beginMessage('locked', ['Locked.']);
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
      startMarenTalk();
      return;
    }
    var door = doorAt(tx, ty);
    if (door) openDoor(door);
  }

  function openMenu() {
    if (mode !== 'field') return;
    saveGame();
    mode = 'menu';
    clearPresses();
  }

  function closeMenu() {
    if (mode !== 'menu') return;
    saveGame();
    mode = 'field';
    clearPresses();
  }

  function startNewGame() {
    questAccepted = false;
    marenHelped = false;
    player.x = SPAWN.x;
    player.y = SPAWN.y;
    player.facing = SPAWN.facing;
    move = null;
    stepFrame = 2;
    gameStarted = true;
    beginDialogue('intro', [
      { speaker: 'Rowan', lines: ["The beacon's dark."] },
      { speaker: 'Rowan', lines: ["Let's find the elder."] }
    ], false, function () {
      saveGame();
    });
  }

  function continueGame() {
    var data = readSave();
    if (!data) {
      refreshHasSave();
      return false;
    }
    questAccepted = data.accepted;
    marenHelped = data.helped;
    player.x = data.x;
    player.y = data.y;
    player.facing = data.facing;
    move = null;
    stepFrame = 2;
    dialogue = null;
    syncDialogueUI();
    gameStarted = true;
    mode = 'field';
    clearPresses();
    return true;
  }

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
    lines = CONFIRM_LINES.slice();
    speaker = '';
    chars = CONFIRM_LINES[0].length + CONFIRM_LINES[1].length;
    clearPresses();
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
    if (mode === 'intro' || mode === 'talk' || mode === 'locked' || mode === 'tower') {
      advanceDialogue();
      return;
    }
    if (mode === 'field') fieldInteract();
  }

  function startAction() {
    if (mode === 'title') {
      titleConfirm();
      return;
    }
    if (mode === 'confirm') return;
    if (mode === 'field') {
      openMenu();
      return;
    }
    if (mode === 'menu') closeMenu();
  }

  function cancelAction() {
    if (mode === 'menu') {
      closeMenu();
      return;
    }
    if (mode === 'confirm') {
      mode = 'title';
      syncDialogueUI();
      clearPresses();
      return;
    }
    if (mode === 'talk' || mode === 'locked' || mode === 'tower') closeDialogue();
  }

  function update(dt) {
    if (dialogue) {
      var page = dialogue.pages[dialogue.index];
      var total = pageTotal(page);
      if (dialogue.chars < total) {
        dialogue.chars = Math.min(total, dialogue.chars + TYPE_SPEED * dt);
      }
      syncDialogueUI();
    }
    if (mode === 'field' && move) {
      move.elapsed += dt;
      if (move.elapsed >= move.dur) {
        var m = move;
        move = null;
        player.x = m.tx;
        player.y = m.ty;
        player.facing = m.dir;
        continueMovement();
      }
    }
  }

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

  function buildUIState() {
    return {
      mode: mode,
      lines: lines,
      speaker: speaker,
      chars: chars,
      accepted: questAccepted,
      hasSave: hasSave,
      choice: titleChoice
    };
  }

  function render() {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    if (mode === 'title' || mode === 'confirm') {
      window.FieldArt.title(ctx, nowSec);
    } else {
      var pos = visualPosition();
      var step = (mode === 'field' && move) ? stepFrame : 0;
      window.FieldArt.draw(ctx, pos.x, pos.y, player.facing, step, nowSec, false);
    }
    if (mode !== 'field') {
      window.FieldUI.draw(ctx, buildUIState(), nowSec);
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

  // Touch controls outside the picture.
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
            try { btn.setPointerCapture(e.pointerId); } catch (err) {}
          }
          var dir = btn.getAttribute('data-dir');
          btn.classList.add('active');
          if (dir) {
            pointerTokens[id] = { type: 'dir', el: btn };
            pressDir(dir, id);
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
    if (!stage || !canvas) return;
    var vw = window.innerWidth || document.documentElement.clientWidth || W;
    var vh = window.innerHeight || document.documentElement.clientHeight || H;
    var cs = window.getComputedStyle(stage);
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
    window.addEventListener('beforeunload', saveIfExploring);
    window.addEventListener('pagehide', saveIfExploring);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveIfExploring();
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
    } catch (err) {}
    if (coarse || (('ontouchstart' in window) && (navigator.maxTouchPoints || 0) > 0)) {
      enableTouchMode();
    }
    fitCanvas();

    mode = 'title';
    var data = refreshHasSave();
    titleChoice = data ? 0 : 1;

    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
  }

  boot();
})();
