/* ════════════════════════════════════════════════════════════
   The Tower of Tides — first playable route
   Exploration, story, battle interface and endings.
   Rendering sprites: Art.draw (art.js) · Rules: Battle (battle.js)
   ════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── tiny helpers ───────────────────────────────────────── */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2;
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  function hash(x, y) {
    let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /* ── DOM references ─────────────────────────────────────── */
  const el = {
    shell: $('game-shell'), canvas: $('island'),
    locName: $('loc-name'), questBox: $('quest-box'), questText: $('quest-text'),
    goldCount: $('gold-count'), potionCount: $('potion-count'),
    prompt: $('prompt'), promptText: $('prompt-text'), promptKey: $('prompt-key'),
    dialogue: $('dialogue'), portraitWrap: document.querySelector('.portrait-wrap'),
    portrait: $('dialogue-portrait'), speakerName: $('speaker-name'), speakerRole: $('speaker-role'),
    dialogueText: $('dialogue-text'), dialogueHint: $('dialogue-hint'),
    toast: $('toast'), title: $('title-screen'), btnContinue: $('btn-continue'),
    continueDetail: $('continue-detail'), btnNew: $('btn-new'), btnNewLabel: $('btn-new-label'),
    titleWarning: $('title-warning'), btnCancelNew: $('btn-confirm-cancel'),
    battle: $('battle'), enemyRow: $('enemy-row'), heroRow: $('hero-row'),
    battleLog: $('battle-log'), battlePanel: $('battle-panel'), battleRound: $('battle-round'),
    battleFlash: $('battle-flash'), battleFoeTitle: $('battle-foe-title'),
    ending: $('ending'), endingText: $('ending-text'), endingXp: $('ending-xp'), endingGold: $('ending-gold'),
    btnEndingReturn: $('btn-ending-return'),
    touch: $('touch-controls'), btnAction: $('btn-action'), btnActionLabel: $('btn-action-label'),
    dpadBtns: Array.from(document.querySelectorAll('.dpad-btn'))
  };
  const ctx = el.canvas.getContext('2d');
  const portraitCtx = el.portrait.getContext('2d');

  /* ── world data ─────────────────────────────────────────── */
  const TILE = 48, COLS = 24, ROWS = 16, MAP_W = COLS * TILE, MAP_H = ROWS * TILE;
  const MAP_ROWS = [
    '~~~~~~~~~~~~~~~~~~~~~~~~',
    '~~~~~~~~gggggggg~~~~~~~~',
    '~~~~~~~gssssssssg~~~~~~~',
    '~~~~~~ggssssssssgg~~~~~~',
    '~~~~~gggssssssssggg~~~~~',
    '~~~~ggggssssssssgggg~~~~',
    '~~~ggggggggppgggggggg~~~',
    '~~gggggggggppggggggggg~~',
    '~~gggggggppppppggggggg~~',
    '~~gggggggppppppggggggg~~',
    '~~ggggggggppppgggggggg~~',
    '~~~ggggggggppgggggggg~~~',
    '~~~~gggggggppggggggg~~~~',
    '~~~~~~gggggppggggg~~~~~~',
    '~~~~~~gggggddggggg~~~~~~',
    '~~~~~~~~~~~dd~~~~~~~~~~~'
  ];
  const TOWER_TILES = { x0: 10, x1: 13, y0: 1, y1: 4 };
  const TOWER_SPRITE = { x: 466, y: 20, size: 220 };
  const HOUSES = [{ x: 5, y: 7 }, { x: 16, y: 7 }];
  const ELDER = { x: 9, y: 9 };
  const TREES = [
    [4, 5], [5, 5], [18, 5], [19, 5],
    [3, 6], [4, 6], [8, 6], [15, 6], [19, 6], [20, 6],
    [2, 7], [3, 7], [9, 7], [14, 7], [19, 7], [20, 7],
    [2, 8], [3, 8], [18, 8], [20, 8], [21, 8],
    [2, 9], [3, 9], [6, 9], [7, 9], [18, 9], [20, 9], [21, 9],
    [2, 10], [3, 10], [4, 10], [18, 10], [19, 10], [20, 10], [21, 10],
    [4, 11], [5, 11], [6, 11], [18, 11], [19, 11], [20, 11],
    [4, 12], [5, 12], [6, 12], [17, 12], [18, 12], [19, 12],
    [6, 13], [7, 13], [16, 13], [17, 13],
    [7, 14], [16, 14]
  ];
  const ROOM = { cols: 13, rows: 10, ox: 264, oy: 132, w: 624, h: 480 };
  const ROOM_CRYSTAL = { x: ROOM.ox + 6.5 * TILE, y: ROOM.oy + 2.35 * TILE, size: 132 };
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const SAVE_KEY = 'tot-save-v1';
  const BATTLE_SEED = 20260624;

  /* ── mutable state ──────────────────────────────────────── */
  const profile = { stage: 'arrive', crystalRestored: false, gold: 0, xp: 0, potions: 3, metElder: false };
  const G = {
    scene: 'island', title: true, ending: false, cutscene: false, dialogue: null,
    battle: false, path: null, pendingInteract: false, landAt: 0, restoring: false
  };
  let B = null;
  let keyStack = [], padStack = [], padPtrs = new Map();
  let cam = { x: 576, y: 384, ready: false };
  let view = { scale: 1, camX: 576, camY: 384, top: 84, availH: 600, W: 1000, H: 700 };
  let tileCache = null, roomCache = null, crystalCache = null;
  let saveTimer = null, pendingConfirm = false, titleHideTimer = null, introTimer = null, restoreTimer = null;
  let lastRewards = { xp: 0, gold: 0 };

  function makeWalker(tx, ty, facing) {
    return { tx: tx, ty: ty, px: tx * TILE, py: ty * TILE, facing: facing || 'down', moving: false, fx: 0, fy: 0, tt: 0, dur: 0.145 };
  }
  const walkers = { island: makeWalker(11, 14, 'up'), room: makeWalker(6, 8, 'up') };
  const currentWalker = () => (G.scene === 'tower' ? walkers.room : walkers.island);
  function placeWalker(m, tx, ty, facing) {
    m.tx = tx; m.ty = ty; m.px = tx * TILE; m.py = ty * TILE;
    m.moving = false; m.tt = 0; if (facing) m.facing = facing;
  }

  /* ── collision ──────────────────────────────────────────── */
  const BLOCKED = new Set();
  for (let y = TOWER_TILES.y0; y <= TOWER_TILES.y1; y++) {
    for (let x = TOWER_TILES.x0; x <= TOWER_TILES.x1; x++) BLOCKED.add(x + ',' + y);
  }
  HOUSES.forEach(function (h) {
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) BLOCKED.add((h.x + dx) + ',' + (h.y + dy));
  });
  TREES.forEach(function (t) { BLOCKED.add(t[0] + ',' + t[1]); });
  BLOCKED.add(ELDER.x + ',' + ELDER.y);

  function tileAt(x, y) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return '~';
    return MAP_ROWS[y].charAt(x);
  }
  function isWalkableIsland(x, y) {
    return 'gpsd'.indexOf(tileAt(x, y)) >= 0 && !BLOCKED.has(x + ',' + y);
  }
  function isWalkableRoom(x, y) {
    return x >= 0 && x < ROOM.cols && y >= 4 && y <= 9;
  }
  function inTowerTiles(x, y) {
    return x >= TOWER_TILES.x0 && x <= TOWER_TILES.x1 && y >= TOWER_TILES.y0 && y <= TOWER_TILES.y1;
  }

  /* ── journal & locations ────────────────────────────────── */
  const QUEST_TEXT = {
    arrive: 'Find the elder in Driftwood Village.',
    accepted: 'Climb the northern tower and wake the crystal.',
    return: 'Return to Driftwood Village and tell the Elder.',
    done: 'The tide is calm. Explore the island at your leisure.'
  };
  const LOCATION_NAMES = ['South Harbor', 'Driftwood Village', 'Whispering Woods', 'Tower Approach', 'The Crystal Tower', 'Crystal Sanctuary'];
  function locationFor(x, y) {
    if (y >= 13) return 'South Harbor';
    if (y >= 11) return 'Harbor Road';
    if (y >= 7 && x >= 8 && x <= 15) return 'Driftwood Village';
    if (y <= 5) return 'The Crystal Tower';
    if (y === 6 && x >= 10 && x <= 13) return 'Tower Approach';
    return 'Whispering Woods';
  }

  /* ── canvas, caches & camera ────────────────────────────── */
  const TILE_ID = { g: 'grass', p: 'path', s: 'stone', d: 'dock', '~': 'water' };

  function buildCaches() {
    if (tileCache) return;
    tileCache = document.createElement('canvas');
    tileCache.width = MAP_W * 2; tileCache.height = MAP_H * 2;
    const tc = tileCache.getContext('2d');
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        Art.draw(tc, TILE_ID[tileAt(x, y)] || 'grass', x * TILE * 2, y * TILE * 2, TILE * 2);
      }
    }
    roomCache = document.createElement('canvas');
    roomCache.width = ROOM.w * 2; roomCache.height = ROOM.h * 2;
    const rc = roomCache.getContext('2d');
    for (let y = 0; y < ROOM.rows; y++) {
      for (let x = 0; x < ROOM.cols; x++) {
        const inPool = y <= 2;
        const onDais = y >= 1 && y <= 2 && x >= 5 && x <= 7;
        const id = (inPool && !onDais) ? 'water' : 'stone';
        Art.draw(rc, id, x * TILE * 2, y * TILE * 2, TILE * 2);
      }
    }
    crystalCache = document.createElement('canvas');
    crystalCache.width = ROOM_CRYSTAL.size * 2; crystalCache.height = ROOM_CRYSTAL.size * 2;
    Art.draw(crystalCache.getContext('2d'), 'crystal', 0, 0, ROOM_CRYSTAL.size * 2);
  }

  function resizeCanvas() {
    const W = Math.max(300, window.innerWidth), H = Math.max(300, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.W = W; view.H = H; view.dpr = dpr;
    el.canvas.width = Math.round(W * dpr); el.canvas.height = Math.round(H * dpr);
    cam.ready = false;
    updateView(0, true);
  }

  function updateView(dt, snap) {
    const W = view.W, H = view.H;
    const top = clamp(H * 0.105, 72, 96);
    const availH = H - top;
    if (G.scene === 'tower') {
      const scale = Math.max(0.35, Math.min((W - 16) / ROOM.w, (availH - 26) / ROOM.h));
      view.scale = scale; view.top = top; view.availH = availH;
      view.camX = ROOM.ox + ROOM.w / 2; view.camY = ROOM.oy + ROOM.h / 2;
      cam.x = view.camX; cam.y = view.camY; cam.ready = true;
      return;
    }
    let scale;
    if (G.title) {
      scale = Math.max(0.25, Math.min(W / (MAP_W * 0.9), availH / (MAP_H * 0.9)));
    } else if (W / H < 0.85) {
      scale = Math.max(0.3, Math.min(W / 430, availH / 560));
    } else {
      scale = Math.max(0.54, Math.min(W / MAP_W, availH / MAP_H));
    }
    const vw = W / scale, vh = availH / scale;
    const m = currentWalker();
    let tx, ty;
    if (G.title) { tx = MAP_W / 2; ty = MAP_H / 2; }
    else { tx = m.px + TILE / 2; ty = m.py + TILE / 2; }
    let dx = vw >= MAP_W ? MAP_W / 2 : clamp(tx, vw / 2, MAP_W - vw / 2);
    let dy = vh >= MAP_H ? MAP_H / 2 : clamp(ty, vh / 2, MAP_H - vh / 2);
    if (snap || !cam.ready) { cam.x = dx; cam.y = dy; cam.ready = true; }
    else {
      const k = 1 - Math.exp(-Math.min(dt, 0.05) * 9);
      cam.x += (dx - cam.x) * k; cam.y += (dy - cam.y) * k;
    }
    view.scale = scale; view.top = top; view.availH = availH; view.camX = cam.x; view.camY = cam.y;
  }

  function applyViewTransform() {
    const dpr = view.dpr || 1, s = view.scale * dpr;
    ctx.setTransform(s, 0, 0, s,
      dpr * (view.W / 2 - view.camX * view.scale),
      dpr * (view.top + view.availH / 2 - view.camY * view.scale));
  }
  function screenToWorld(sx, sy) {
    const v = view;
    return { x: v.camX + (sx - v.W / 2) / v.scale, y: v.camY + (sy - v.top - v.availH / 2) / v.scale };
  }
  function visibleWorld() {
    const v = view;
    const hw = v.W / (2 * v.scale), hh = v.availH / (2 * v.scale);
    return { x0: v.camX - hw, x1: v.camX + hw, y0: v.camY - hh, y1: v.camY + hh };
  }

  /* ── environment painting helpers ───────────────────────── */
  let FOAM = null;
  function buildFoam() {
    FOAM = [];
    const sides = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if ('gpsd'.indexOf(tileAt(x, y)) < 0) continue;
        const px = x * TILE, py = y * TILE;
        sides.forEach(function (s) {
          const nx = x + s[0], ny = y + s[1];
          if (tileAt(nx, ny) !== '~') return;
          let f;
          if (s[1] === -1) f = { x1: px, y1: py, x2: px + TILE, y2: py, nx: 0, ny: -1 };
          else if (s[1] === 1) f = { x1: px, y1: py + TILE, x2: px + TILE, y2: py + TILE, nx: 0, ny: 1 };
          else if (s[0] === -1) f = { x1: px, y1: py, x2: px, y2: py + TILE, nx: -1, ny: 0 };
          else f = { x1: px + TILE, y1: py, x2: px + TILE, y2: py + TILE, nx: 1, ny: 0 };
          f.h = hash(x * 7 + s[0] + 3, y * 13 + s[1] + 5);
          FOAM.push(f);
        });
      }
    }
  }

  function paintSeaBackdrop(t) {
    const dpr = view.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, view.H);
    g.addColorStop(0, '#11436d'); g.addColorStop(0.55, '#0c3157'); g.addColorStop(1, '#071e3b');
    ctx.fillStyle = g; ctx.fillRect(0, 0, view.W, view.H);
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const h = hash(i, 17);
      const y = (((h * 1.25 + t * 0.006 * (0.3 + h)) % 1.2) - 0.1) * view.H;
      const x = (((hash(i, 41) + t * 0.004 * (0.4 + h)) % 1.15) - 0.08) * view.W;
      const w = 36 + h * 90;
      ctx.strokeStyle = 'rgba(160,220,248,' + (0.035 + h * 0.055).toFixed(3) + ')';
      ctx.lineWidth = 1.8 + h * 2.2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + w / 2, y - 5, x + w, y); ctx.stroke();
    }
    ctx.restore();
  }

  function drawFoam(t, vis) {
    if (!FOAM) return;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < FOAM.length; i++) {
      const f = FOAM[i];
      if (f.x1 < vis.x0 - 40 || f.x1 > vis.x1 + 40 || f.y1 < vis.y0 - 40 || f.y1 > vis.y1 + 40) continue;
      const pulse = (Math.sin(t * 1.8 + f.h * TAU) + 1) / 2;
      const off = 1.5 + pulse * 4.5;
      ctx.strokeStyle = 'rgba(224,248,255,' + (0.14 + pulse * 0.32).toFixed(3) + ')';
      ctx.lineWidth = 2.2 + pulse * 1.2;
      ctx.beginPath();
      ctx.moveTo(f.x1 + f.nx * off, f.y1 + f.ny * off);
      ctx.lineTo(f.x2 + f.nx * off, f.y2 + f.ny * off);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawIslandOverlays(t, vis) {
    const x0 = Math.max(0, Math.floor(vis.x0 / TILE) - 1), x1 = Math.min(COLS - 1, Math.ceil(vis.x1 / TILE) + 1);
    const y0 = Math.max(0, Math.floor(vis.y0 / TILE) - 1), y1 = Math.min(ROWS - 1, Math.ceil(vis.y1 / TILE) + 1);
    const petals = ['#ffe37a', '#ffb07a', '#f8f2e3', '#d9a8ff'];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const ch = tileAt(x, y), px = x * TILE, py = y * TILE;
        if (ch === '~') {
          const h = hash(x * 5 + 11, y * 7 + 3);
          const tw = (Math.sin(t * 1.5 + h * TAU) + 1) / 2;
          if (h < 0.72) {
            ctx.fillStyle = 'rgba(212,244,255,' + (0.07 + tw * 0.2).toFixed(3) + ')';
            const wx = ((t * 7 * (0.4 + h) + h * 53) % (TILE - 14));
            ctx.fillRect(px + 7 + wx, py + 10 + Math.floor(h * 3) * 11, 10 + h * 9, 1.7);
          }
          if (h > 0.83) {
            ctx.fillStyle = 'rgba(255,255,255,' + (0.07 + tw * 0.16).toFixed(3) + ')';
            ctx.beginPath(); ctx.arc(px + 12 + ((x * 17 + y * 29) % 28), py + 10 + ((x * 11 + y * 7) % 28), 1.4, 0, TAU); ctx.fill();
          }
        } else if (ch === 'g') {
          const fh = hash(x * 13 + 5, y * 17 + 9);
          if (fh > 0.86) {
            const fx = px + 10 + Math.floor(fh * 20), fy = py + 12 + ((x * 7 + y * 3) % 18);
            for (let k = 0; k < 3; k++) {
              ctx.fillStyle = petals[Math.floor(hash(x + k * 3, y + Math.floor(fh * 30)) * petals.length) % petals.length];
              ctx.fillRect(fx + (k - 1) * 4, fy + (k === 1 ? -3 : 2), 2.2, 2.2);
            }
            ctx.fillStyle = 'rgba(38,98,58,.7)'; ctx.fillRect(fx, fy + 4, 1.3, 4);
          }
        }
      }
    }
    drawFoam(t, vis);
  }

  /* ── island props & characters ──────────────────────────── */
  function drawArt(id, x, y, size) {
    if (!window.Art || typeof Art.draw !== 'function') return false;
    return Art.draw(ctx, id, x, y, size);
  }
  function drawShadow(cx, cy, rx, ry, alpha) {
    ctx.save(); ctx.fillStyle = 'rgba(3,10,22,' + (alpha === undefined ? 0.28 : alpha) + ')';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.fill(); ctx.restore();
  }
  function drawTree(tx, ty, t) {
    const x = tx * TILE - 8, y = ty * TILE - 16, size = 66;
    drawShadow(tx * TILE + 24, ty * TILE + 42, 17, 6, 0.25);
    ctx.save();
    const sway = Math.sin(t * 1.05 + tx * 0.9 + ty * 0.6) * 0.02;
    ctx.translate(x + size / 2, y + size);
    ctx.transform(1, 0, sway, 1, 0, 0);
    drawArt('tree', -size / 2, -size, size);
    ctx.restore();
  }
  function drawHouse(h, t) {
    const x = h.x * TILE - 8, y = h.y * TILE - 16, size = 112;
    drawShadow(x + size / 2, h.y * TILE + 95, 48, 11, 0.3);
    drawArt('house', x, y, size);
  }
  function drawTower(t) {
    drawShadow(576, 244, 92, 20, 0.36);
    drawArt('tower', TOWER_SPRITE.x, TOWER_SPRITE.y, TOWER_SPRITE.size);
  }
  function drawElder(t) {
    const x = ELDER.x * TILE, y = ELDER.y * TILE, bob = Math.sin(t * 1.8) * 1;
    drawShadow(x + 24, y + 44, 14, 5, 0.26);
    drawArt('elder', x, y + bob, 48);
  }
  function drawPartyLeader(m, t) {
    const bob = m.moving ? -Math.abs(Math.sin(m.tt * Math.PI)) * 3.4 : Math.sin(t * 2.2) * 1.1;
    drawShadow(m.px + 24, m.py + 44, 14, 5, 0.28);
    drawArt('warrior', m.px, m.py + bob, 48);
  }
  function drawBoat(t) {
    const bx = 664, by = 742 + Math.sin(t * 1.5) * 2.2;
    ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.sin(t * 1.05) * 0.035);
    ctx.fillStyle = 'rgba(4,16,34,.34)'; ctx.beginPath(); ctx.ellipse(0, 6, 34, 7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#6b4128'; ctx.fillRect(-2, -42, 4, 40);
    ctx.fillStyle = '#f1e2c2'; ctx.beginPath(); ctx.moveTo(2, -40); ctx.lineTo(27, -10); ctx.lineTo(2, -8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d9bf98'; ctx.beginPath(); ctx.moveTo(-2, -34); ctx.lineTo(-20, -10); ctx.lineTo(-2, -8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a13e2f'; ctx.fillRect(-1, -44, 6, 5);
    ctx.fillStyle = '#6b4128'; ctx.beginPath(); ctx.moveTo(-33, -7); ctx.quadraticCurveTo(0, 15, 33, -7); ctx.lineTo(27, -12); ctx.lineTo(-27, -12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9894a'; ctx.fillRect(-28, -12, 56, 5);
    ctx.restore();
  }

  function questMarkerTarget() {
    if (profile.stage === 'arrive' || profile.stage === 'return') {
      return { x: ELDER.x * TILE + 24, y: ELDER.y * TILE - 22 };
    }
    if (profile.stage === 'accepted' && !profile.crystalRestored) {
      return { x: 576, y: 5 * TILE - 22 };
    }
    return null;
  }
  function drawMarker(t) {
    const m = questMarkerTarget();
    if (!m) return;
    const bob = Math.sin(t * 3.1) * 4.5, x = m.x, y = m.y + bob;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 1, x, y, 34);
    g.addColorStop(0, 'rgba(255,225,145,.55)'); g.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 34, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.save(); ctx.translate(x, y + 4); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(8,18,36,.4)'; ctx.fillRect(-6, -4, 16, 16);
    ctx.fillStyle = '#ffe09a'; ctx.strokeStyle = '#fff8e2'; ctx.lineWidth = 2;
    ctx.fillRect(-8, -8, 16, 16); ctx.strokeRect(-8, -8, 16, 16);
    ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }

  function drawTowerMagic(t, vis) {
    const cx = 576;
    if (!profile.crystalRestored) {
      const pulse = (Math.sin(t * 1.7) + 1) / 2;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      let g = ctx.createRadialGradient(cx, 70, 2, cx, 70, 72 + pulse * 14);
      g.addColorStop(0, 'rgba(186,134,255,' + (0.34 + pulse * 0.18).toFixed(3) + ')');
      g.addColorStop(0.45, 'rgba(108,68,208,.17)');
      g.addColorStop(1, 'rgba(60,40,160,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, 70, 80 + pulse * 14, 0, TAU); ctx.fill();
      for (let i = 0; i < 6; i++) {
        const h = hash(i, 7), ph = (t * 0.2 * (0.6 + h) + h) % 1;
        ctx.fillStyle = 'rgba(158,108,255,' + (0.3 * (1 - ph) * (0.4 + pulse)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx + (h - 0.5) * 74 + Math.sin(t * 1.2 + i * 2) * 12, 74 - ph * 64, 2.2 + 2.2 * (1 - ph), 0, TAU); ctx.fill();
      }
      g = ctx.createRadialGradient(cx, 74, 0, cx, 74, 22);
      g.addColorStop(0, 'rgba(255,116,150,' + (0.22 + pulse * 0.22).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,116,150,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, 74, 22, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(32,16,70,.22)'; ctx.beginPath(); ctx.ellipse(cx, 246, 120, 28, 0, 0, TAU); ctx.fill();
      return;
    }
    const pulse = (Math.sin(t * 1.4) + 1) / 2;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    let g = ctx.createRadialGradient(cx, 82, 4, cx, 82, 176 + pulse * 16);
    g.addColorStop(0, 'rgba(255,238,184,' + (0.48 + pulse * 0.16).toFixed(3) + ')');
    g.addColorStop(0.24, 'rgba(255,205,120,.34)');
    g.addColorStop(0.6, 'rgba(120,210,255,.15)');
    g.addColorStop(1, 'rgba(80,160,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, 82, 186 + pulse * 16, 0, TAU); ctx.fill();
    const top = Math.min(vis.y0 - 30, -40);
    g = ctx.createLinearGradient(cx - 36, 0, cx + 36, 0);
    g.addColorStop(0, 'rgba(130,220,255,0)'); g.addColorStop(0.3, 'rgba(160,230,255,' + (0.24 + pulse * 0.12).toFixed(3) + ')');
    g.addColorStop(0.5, 'rgba(255,247,218,' + (0.66 + pulse * 0.22).toFixed(3) + ')');
    g.addColorStop(0.7, 'rgba(160,230,255,' + (0.24 + pulse * 0.12).toFixed(3) + ')'); g.addColorStop(1, 'rgba(130,220,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - 13, 52); ctx.lineTo(cx + 13, 52); ctx.lineTo(cx + 48, top); ctx.lineTo(cx - 48, top); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,251,232,' + (0.5 + pulse * 0.26).toFixed(3) + ')';
    ctx.beginPath(); ctx.moveTo(cx - 5, 54); ctx.lineTo(cx + 5, 54); ctx.lineTo(cx + 14, top); ctx.lineTo(cx - 14, top); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,238,190,' + (0.45 + 0.3 * Math.sin(t * 2.2)).toFixed(3) + ')'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(cx, 62, 34 + pulse * 6, 9, 0, 0, TAU); ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI * 0.18 - i * (Math.PI * 0.64 / 8) + Math.sin(t * 0.4 + i) * 0.03;
      const len = 62 + (i % 3) * 16 + pulse * 10;
      ctx.strokeStyle = 'rgba(255,226,164,' + (0.06 + 0.06 * ((i + 1) % 2)) + ')'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 18, 62 + Math.sin(a) * 8);
      ctx.lineTo(cx + Math.cos(a) * len, 62 + Math.sin(a) * len * 0.72); ctx.stroke();
    }
    g = ctx.createRadialGradient(cx, 740, 2, cx, 740, 156);
    g.addColorStop(0, 'rgba(255,228,160,' + (0.2 + pulse * 0.08).toFixed(3) + ')');
    g.addColorStop(0.5, 'rgba(140,220,255,.1)'); g.addColorStop(1, 'rgba(140,220,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, 742, 162, 42, 0, 0, TAU); ctx.fill();
    for (let i = 0; i < 26; i++) {
      const h = hash(i, 91), h2 = hash(i, 53), life = (t * (0.12 + h * 0.12) + h2) % 1;
      ctx.fillStyle = 'rgba(255,238,184,' + (0.55 * (1 - life)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx + (h - 0.5) * 120 + Math.sin(t * 1.3 + i) * 10 * (1 - life), 58 + life * 430, 1.2 + h2 * 1.6, 0, TAU); ctx.fill();
    }
    HOUSES.forEach(function (h, i) {
      const hx = h.x * TILE + 34, hy = h.y * TILE + 46;
      const wg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 42);
      wg.addColorStop(0, 'rgba(255,212,116,' + (0.3 + 0.07 * Math.sin(t * 3 + i)).toFixed(3) + ')'); wg.addColorStop(1, 'rgba(255,212,116,0)');
      ctx.fillStyle = wg; ctx.beginPath(); ctx.arc(hx, hy, 42, 0, TAU); ctx.fill();
    });
    ctx.restore();
  }

  function drawMotes(t, vis) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 24; i++) {
      const bx = hash(i, 3) * MAP_W, by = 360 + hash(i, 9) * 380;
      if (bx < vis.x0 - 20 || bx > vis.x1 + 20 || by < vis.y0 - 20 || by > vis.y1 + 20) continue;
      const x = bx + Math.sin(t * 0.55 + i * 1.9) * 20, y = by + Math.cos(t * 0.7 + i * 1.3) * 14;
      const a = 0.22 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.7));
      ctx.fillStyle = 'rgba(255,236,178,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(x, y, 1.5 + (i % 3) * 0.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawBirds(t) {
    ctx.save(); ctx.strokeStyle = 'rgba(238,247,255,.55)'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const h = hash(i, 21), h2 = hash(i, 33);
      const x = ((t * (9 + h * 7) + h2 * MAP_W) % (MAP_W + 160)) - 80;
      const y = 60 + h * 120 + Math.sin(t * 0.7 + i * 2) * 8;
      const flap = Math.sin(t * 5.2 + i * 1.8) * 3.2;
      ctx.beginPath(); ctx.moveTo(x - 6, y - flap); ctx.quadraticCurveTo(x - 2, y - 2, x, y); ctx.quadraticCurveTo(x + 2, y - 2, x + 6, y - flap); ctx.stroke();
    }
    ctx.restore();
  }

  function renderIsland(t) {
    paintSeaBackdrop(t);
    applyViewTransform();
    ctx.imageSmoothingEnabled = false;
    const vis = visibleWorld();
    ctx.drawImage(tileCache, 0, 0, MAP_W, MAP_H);
    drawIslandOverlays(t, vis);
    const items = [];
    TREES.forEach(function (tr) {
      const tx = tr[0], ty = tr[1];
      if (tx * TILE + 70 < vis.x0 || tx * TILE - 20 > vis.x1 || ty * TILE + 66 < vis.y0 || ty * TILE - 24 > vis.y1) return;
      items.push({ y: ty * TILE + 42, draw: function () { drawTree(tx, ty, t); } });
    });
    HOUSES.forEach(function (h) { items.push({ y: h.y * TILE + 96, draw: function () { drawHouse(h, t); } }); });
    items.push({ y: 240, draw: function () { drawTower(t); } });
    items.push({ y: ELDER.y * TILE + 48, draw: function () { drawElder(t); } });
    items.push({ y: 752, draw: function () { drawBoat(t); } });
    if (!G.title) {
      const m = walkers.island;
      items.push({ y: m.py + TILE, draw: function () { drawPartyLeader(m, t); } });
    }
    items.sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < items.length; i++) items[i].draw();
    drawTowerMagic(t, vis);
    if (!G.title) drawMarker(t);
    if (profile.crystalRestored) drawMotes(t, vis);
    drawBirds(t);
    ctx.fillStyle = profile.crystalRestored ? 'rgba(255,208,138,.045)' : 'rgba(9,18,48,.12)';
    ctx.fillRect(vis.x0 - 4, vis.y0 - 4, (vis.x1 - vis.x0) + 8, (vis.y1 - vis.y0) + 8);
  }

  /* ── crystal sanctuary (tower room) ─────────────────────── */
  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }

  function drawRoomShimmer(t) {
    for (let y = 0; y <= 2; y++) {
      for (let x = 0; x < ROOM.cols; x++) {
        if (y >= 1 && y <= 2 && x >= 5 && x <= 7) continue;
        const px = ROOM.ox + x * TILE, py = ROOM.oy + y * TILE;
        const h = hash(x * 3 + 7, y * 5 + 1), tw = (Math.sin(t * 1.8 + h * TAU) + 1) / 2;
        if (h < 0.82) {
          ctx.fillStyle = 'rgba(210,244,255,' + (0.06 + tw * 0.18).toFixed(3) + ')';
          const wx = (t * 6 * (0.4 + h) + h * 47) % (TILE - 14);
          ctx.fillRect(px + 6 + wx, py + 12 + Math.floor(h * 3) * 10, 9 + h * 9, 1.7);
        }
      }
    }
    const lit = profile.crystalRestored;
    ctx.save(); ctx.lineCap = 'round';
    const pulse = (Math.sin(t * 1.9) + 1) / 2;
    ctx.strokeStyle = lit ? 'rgba(255,236,180,' + (0.2 + pulse * 0.2).toFixed(3) + ')' : 'rgba(140,230,255,' + (0.16 + pulse * 0.16).toFixed(3) + ')';
    ctx.lineWidth = 2;
    for (let seg = 0; seg < 2; seg++) {
      const xa = ROOM.ox + (seg === 0 ? 0 : 8 * TILE), xb = ROOM.ox + (seg === 0 ? 5 * TILE : 13 * TILE);
      const yy = ROOM.oy + 3 * TILE;
      ctx.beginPath(); ctx.moveTo(xa + 6, yy); ctx.lineTo(xb - 6, yy); ctx.stroke();
    }
    ctx.restore();
  }

  function drawRuneRing(t) {
    const lit = profile.crystalRestored;
    const cx = ROOM.ox + 6.5 * TILE, cy = ROOM.oy + 3.86 * TILE;
    const pulse = (Math.sin(t * 2) + 1) / 2;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, 0.42);
    ctx.strokeStyle = lit ? 'rgba(255,224,150,' + (0.5 + pulse * 0.28).toFixed(3) + ')' : 'rgba(126,102,224,' + (0.32 + pulse * 0.2).toFixed(3) + ')';
    ctx.lineWidth = 3.4; ctx.setLineDash([16, 10]); ctx.lineDashOffset = lit ? -t * 22 : t * 8;
    ctx.beginPath(); ctx.arc(0, 0, 106, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2; ctx.setLineDash([4, 12]); ctx.lineDashOffset = t * (lit ? 16 : -6);
    ctx.strokeStyle = lit ? 'rgba(140,230,255,.55)' : 'rgba(120,150,240,.28)';
    ctx.beginPath(); ctx.arc(0, 0, 82, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8 + (lit ? t * 0.22 : -t * 0.07);
      const dx = Math.cos(a) * 94, dy = Math.sin(a) * 94;
      ctx.save(); ctx.translate(dx, dy); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = lit ? 'rgba(255,236,180,' + (0.55 + pulse * 0.3).toFixed(3) + ')' : 'rgba(150,128,245,.5)';
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4); ctx.restore();
    }
    ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 130);
    if (lit) { g.addColorStop(0, 'rgba(255,224,150,.2)'); g.addColorStop(1, 'rgba(255,224,150,0)'); }
    else { g.addColorStop(0, 'rgba(104,80,200,.16)'); g.addColorStop(1, 'rgba(104,80,200,0)'); }
    ctx.fillStyle = g; ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.42); ctx.beginPath(); ctx.arc(0, 0, 130, 0, TAU); ctx.fill(); ctx.restore();
    ctx.restore();
  }

  function drawBrazier(wx, wy, t, i) {
    const lit = profile.crystalRestored, pulse = (Math.sin(t * 2.4 + i * 1.7) + 1) / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(2,6,16,.4)'; ctx.beginPath(); ctx.ellipse(wx, wy + 22, 14, 5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2a3b52'; ctx.fillRect(wx - 4, wy - 2, 8, 22);
    ctx.fillStyle = '#536b86'; ctx.fillRect(wx - 11, wy - 7, 22, 6);
    ctx.fillStyle = '#8ba3ba'; ctx.fillRect(wx - 11, wy - 7, 22, 2);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(wx, wy - 14, 0, wx, wy - 14, 40 + pulse * 8);
    if (lit) { g.addColorStop(0, 'rgba(255,238,180,.85)'); g.addColorStop(.25, 'rgba(255,190,90,' + (0.5 + pulse * 0.15) + ')'); g.addColorStop(1, 'rgba(255,170,70,0)'); }
    else { g.addColorStop(0, 'rgba(160,240,255,.8)'); g.addColorStop(.25, 'rgba(80,190,240,' + (0.45 + pulse * 0.15) + ')'); g.addColorStop(1, 'rgba(60,150,230,0)'); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(wx, wy - 14, 44 + pulse * 8, 0, TAU); ctx.fill();
    ctx.fillStyle = lit ? 'rgba(255,240,190,.95)' : 'rgba(190,246,255,.92)';
    ctx.beginPath(); ctx.ellipse(wx, wy - 14, 5 + pulse * 1.5, 8 + pulse * 2.5, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawRoomCrystal(t, vis) {
    const lit = profile.crystalRestored, pulse = (Math.sin(t * 1.8) + 1) / 2;
    const cx = ROOM_CRYSTAL.x, cy = ROOM_CRYSTAL.y, size = ROOM_CRYSTAL.size;
    const bob = Math.sin(t * (lit ? 1.1 : 1.45)) * (lit ? 5 : 4);
    const x = cx - size / 2, y = cy - size / 2 + bob;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    let g = ctx.createRadialGradient(cx, cy + 8, 4, cx, cy + 8, lit ? 172 + pulse * 20 : 118 + pulse * 12);
    if (lit) {
      g.addColorStop(0, 'rgba(255,240,190,' + (0.56 + pulse * 0.16).toFixed(3) + ')');
      g.addColorStop(0.28, 'rgba(255,200,110,.3)'); g.addColorStop(0.62, 'rgba(122,212,255,.16)'); g.addColorStop(1, 'rgba(80,150,255,0)');
    } else {
      g.addColorStop(0, 'rgba(144,112,244,' + (0.36 + pulse * 0.12).toFixed(3) + ')');
      g.addColorStop(0.4, 'rgba(80,60,184,.16)'); g.addColorStop(1, 'rgba(40,20,110,0)');
    }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy + 8, lit ? 184 : 126, 0, TAU); ctx.fill();
    if (lit) {
      ctx.save(); ctx.translate(cx, cy + bob * 0.4); ctx.rotate(t * 0.16);
      for (let i = 0; i < 10; i++) {
        const a = i * TAU / 10, len = 92 + (i % 3) * 20 + pulse * 10;
        ctx.strokeStyle = 'rgba(255,234,176,' + (0.055 + 0.055 * ((i + 1) % 2)) + ')'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 44, Math.sin(a) * 44); ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(2,6,16,.42)'; ctx.beginPath(); ctx.ellipse(cx, ROOM.oy + 3 * TILE - 4, 54, 12, 0, 0, TAU); ctx.fill();
    ctx.save(); ctx.imageSmoothingEnabled = false;
    if (!lit) {
      if ('filter' in ctx) ctx.filter = 'brightness(.5) saturate(.55) hue-rotate(6deg)';
      ctx.globalAlpha = 0.94;
    }
    ctx.drawImage(crystalCache, x, y, size, size);
    ctx.restore();
    if (lit) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const top = Math.min(vis.y0 - 40, ROOM.oy - 260);
      g = ctx.createLinearGradient(cx - 26, 0, cx + 26, 0);
      g.addColorStop(0, 'rgba(130,220,255,0)'); g.addColorStop(0.32, 'rgba(160,232,255,' + (0.22 + pulse * 0.1).toFixed(3) + ')');
      g.addColorStop(0.5, 'rgba(255,248,222,' + (0.6 + pulse * 0.2).toFixed(3) + ')');
      g.addColorStop(0.68, 'rgba(160,232,255,' + (0.22 + pulse * 0.1).toFixed(3) + ')'); g.addColorStop(1, 'rgba(130,220,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - 12, cy - 4); ctx.lineTo(cx + 12, cy - 4); ctx.lineTo(cx + 42, top); ctx.lineTo(cx - 42, top); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,236,180,' + (0.3 + 0.25 * Math.sin(t * 2.3)).toFixed(3) + ')'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(cx, cy + bob, 60 + pulse * 6, 17, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 20; i++) {
        const h = hash(i, 31), h2 = hash(i, 47), life = (t * (0.14 + h * 0.12) + h2) % 1;
        ctx.fillStyle = 'rgba(255,234,178,' + (0.65 * (1 - life)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx + (h - 0.5) * 96 * (0.4 + life), cy + 42 - life * 175, 1.2 + h2 * 1.5, 0, TAU); ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      g = ctx.createRadialGradient(cx, cy + bob, 0, cx, cy + bob, 22 + pulse * 4);
      g.addColorStop(0, 'rgba(216,188,255,' + (0.55 + pulse * 0.2).toFixed(3) + ')'); g.addColorStop(0.45, 'rgba(140,100,255,.25)'); g.addColorStop(1, 'rgba(80,40,180,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy + bob, 24, 0, TAU); ctx.fill(); ctx.restore();
      for (let i = 0; i < 12; i++) {
        const h = hash(i, 5), h2 = hash(i, 13), life = (t * (0.11 + h * 0.1) + h2) % 1;
        ctx.fillStyle = 'rgba(150,112,255,' + (0.26 * (1 - life)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx + (h - 0.5) * 110 + Math.sin(t * 1.5 + i) * 10, cy + 44 - life * 92, 1.8 + 2.4 * (1 - life), 0, TAU); ctx.fill();
      }
    }
  }

  function drawRoomDoor(t) {
    const dx = ROOM.ox + 6 * TILE, dy = ROOM.oy + 9 * TILE, lit = profile.crystalRestored;
    const near = walkers.room.tx === 6 && walkers.room.ty === 9;
    ctx.save();
    const g = ctx.createLinearGradient(0, dy, 0, dy + TILE);
    g.addColorStop(0, lit ? 'rgba(255,222,150,.36)' : 'rgba(120,220,255,.32)');
    g.addColorStop(1, lit ? 'rgba(255,222,150,.07)' : 'rgba(120,220,255,.05)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(dx + 5, dy + TILE); ctx.lineTo(dx + 5, dy + 20);
    ctx.quadraticCurveTo(dx + 24, dy - 5, dx + 43, dy + 20); ctx.lineTo(dx + 43, dy + TILE); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = near ? '#fff0c4' : (lit ? 'rgba(255,230,170,.65)' : 'rgba(130,225,250,.65)');
    ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = 'rgba(3,8,18,.4)'; ctx.fillRect(dx + 5, dy + TILE - 5, 38, 5);
    ctx.restore();
  }

  function renderRoom(t) {
    const W = view.W, H = view.H, dpr = view.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#040a18'); g.addColorStop(0.5, '#0a1934'); g.addColorStop(1, '#030812');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) {
      const sx = hash(i, 4) * W, sy = hash(i, 8) * H * 0.8;
      const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * (0.8 + hash(i, 6) * 1.4) + i));
      ctx.fillStyle = 'rgba(190,224,255,' + (tw * 0.6).toFixed(3) + ')';
      const sz = 1 + (i % 3) * 0.6;
      ctx.fillRect(sx, sy, sz, sz);
    }
    const halo = ctx.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, Math.max(W, H) * 0.55);
    if (profile.crystalRestored) { halo.addColorStop(0, 'rgba(255,205,120,.16)'); halo.addColorStop(0.5, 'rgba(110,170,230,.06)'); }
    else { halo.addColorStop(0, 'rgba(110,90,220,.15)'); halo.addColorStop(0.5, 'rgba(50,90,170,.05)'); }
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);

    applyViewTransform();
    ctx.imageSmoothingEnabled = false;
    const vis = visibleWorld();
    ctx.save(); ctx.fillStyle = 'rgba(1,4,12,.55)';
    roundRectPath(ctx, ROOM.ox - 10, ROOM.oy + 10, ROOM.w + 20, ROOM.h + 14, 32); ctx.fill(); ctx.restore();

    ctx.save(); roundRectPath(ctx, ROOM.ox, ROOM.oy, ROOM.w, ROOM.h, 24); ctx.clip();
    ctx.drawImage(roomCache, ROOM.ox, ROOM.oy, ROOM.w, ROOM.h);
    drawRoomShimmer(t);
    g = ctx.createLinearGradient(ROOM.ox, 0, ROOM.ox + 48, 0); g.addColorStop(0, 'rgba(2,6,16,.62)'); g.addColorStop(1, 'rgba(2,6,16,0)');
    ctx.fillStyle = g; ctx.fillRect(ROOM.ox, ROOM.oy, 48, ROOM.h);
    g = ctx.createLinearGradient(ROOM.ox + ROOM.w - 48, 0, ROOM.ox + ROOM.w, 0); g.addColorStop(0, 'rgba(2,6,16,0)'); g.addColorStop(1, 'rgba(2,6,16,.62)');
    ctx.fillStyle = g; ctx.fillRect(ROOM.ox + ROOM.w - 48, ROOM.oy, 48, ROOM.h);
    g = ctx.createLinearGradient(0, ROOM.oy, 0, ROOM.oy + 82); g.addColorStop(0, 'rgba(2,6,16,.68)'); g.addColorStop(1, 'rgba(2,6,16,0)');
    ctx.fillStyle = g; ctx.fillRect(ROOM.ox, ROOM.oy, ROOM.w, 82);
    g = ctx.createLinearGradient(0, ROOM.oy + ROOM.h - 52, 0, ROOM.oy + ROOM.h); g.addColorStop(0, 'rgba(2,6,16,0)'); g.addColorStop(1, 'rgba(2,6,16,.55)');
    ctx.fillStyle = g; ctx.fillRect(ROOM.ox, ROOM.oy + ROOM.h - 52, ROOM.w, 52);
    ctx.restore();

    ctx.save(); roundRectPath(ctx, ROOM.ox, ROOM.oy, ROOM.w, ROOM.h, 24);
    ctx.strokeStyle = profile.crystalRestored ? 'rgba(255,224,160,.4)' : 'rgba(130,200,255,.26)';
    ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();

    drawBrazier(ROOM.ox + 4.15 * TILE, ROOM.oy + 2.82 * TILE, t, 0);
    drawBrazier(ROOM.ox + 8.85 * TILE, ROOM.oy + 2.82 * TILE, t, 1);
    drawRuneRing(t);
    drawRoomDoor(t);
    drawRoomCrystal(t, vis);

    const m = walkers.room;
    const wx = ROOM.ox + m.px, wy = ROOM.oy + m.py;
    const bob = m.moving ? -Math.abs(Math.sin(m.tt * Math.PI)) * 3.2 : Math.sin(t * 2.2) * 1.0;
    drawShadow(wx + 24, wy + 44, 14, 5, 0.32);
    drawArt('warrior', wx, wy + bob, 48);

    if (profile.crystalRestored) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      g = ctx.createLinearGradient(0, vis.y0, 0, ROOM.oy + ROOM.h);
      g.addColorStop(0, 'rgba(255,230,170,.14)'); g.addColorStop(0.55, 'rgba(255,220,150,.03)'); g.addColorStop(1, 'rgba(255,220,150,0)');
      ctx.fillStyle = g; ctx.fillRect(ROOM.ox, vis.y0, ROOM.w, ROOM.oy + ROOM.h - vis.y0);
      ctx.restore();
    }
  }

  /* ── movement, paths & interaction ──────────────────────── */
  const nearElder = (m) => Math.abs(m.tx - ELDER.x) + Math.abs(m.ty - ELDER.y) <= 1 && !(m.tx === ELDER.x && m.ty === ELDER.y);
  const nearTowerDoor = (m) => m.ty === 5 && (m.tx === 11 || m.tx === 12);
  const nearCrystal = (m) => m.ty >= 4 && m.ty <= 5 && m.tx >= 4 && m.tx <= 8;
  const atRoomDoor = (m) => m.tx === 6 && m.ty === 9;

  function heldDirection() {
    if (padStack.length) return padStack[padStack.length - 1];
    if (keyStack.length) return keyStack[keyStack.length - 1];
    return null;
  }
  function startStep(m, dir, scene) {
    const d = DIRS[dir]; if (!d) return false;
    m.facing = dir;
    if (scene === 'room' && m.tx === 6 && m.ty === 9 && dir === 'down') { exitTower(); return true; }
    const nx = m.tx + d[0], ny = m.ty + d[1];
    const ok = scene === 'room' ? isWalkableRoom(nx, ny) : isWalkableIsland(nx, ny);
    if (!ok) return false;
    m.fx = m.px; m.fy = m.py; m.tx = nx; m.ty = ny; m.moving = true; m.tt = 0;
    return true;
  }
  function onArrive(scene) {
    if (scene === 'island') updateLocation();
    saveSoon();
    if (G.pendingInteract && (!G.path || G.path.length === 0)) {
      G.pendingInteract = false;
      G.path = null;
      interact();
    }
  }
  function updateExploration(dt) {
    if (G.title || G.ending || G.battle || G.cutscene) return;
    const scene = G.scene === 'tower' ? 'room' : 'island';
    const m = walkers[scene];
    if (m.moving) {
      m.tt += dt / m.dur;
      if (m.tt >= 1) {
        m.px = m.tx * TILE; m.py = m.ty * TILE; m.moving = false; m.tt = 0;
        onArrive(scene);
      } else {
        m.px = lerp(m.fx, m.tx * TILE, m.tt); m.py = lerp(m.fy, m.ty * TILE, m.tt);
      }
      return;
    }
    if (G.dialogue) return;
    if (G.path && G.path.length) {
      const next = G.path[0], dx = next.x - m.tx, dy = next.y - m.ty;
      if (Math.abs(dx) + Math.abs(dy) !== 1) { G.path = null; G.pendingInteract = false; return; }
      const dir = dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
      if (startStep(m, dir, scene)) G.path.shift();
      else { G.path = null; G.pendingInteract = false; }
      return;
    }
    if (G.path) G.path = null;
    const dir = heldDirection();
    if (dir) startStep(m, dir, scene);
  }

  function findPath(scene, sx, sy, tx, ty, allowBlocked) {
    if (sx === tx && sy === ty) return [];
    const walk = scene === 'room' ? isWalkableRoom : isWalkableIsland;
    const q = [{ x: sx, y: sy, path: [] }];
    const seen = new Set([sy * 64 + sx]);
    let best = null, bestScore = Infinity, bestLen = Infinity;
    for (let head = 0; head < q.length && head < 900; head++) {
      const cur = q[head];
      if (allowBlocked) {
        const dist = Math.abs(cur.x - tx) + Math.abs(cur.y - ty);
        if (dist < bestScore || (dist === bestScore && cur.path.length < bestLen)) {
          best = cur.path; bestScore = dist; bestLen = cur.path.length;
          if (dist <= 1) return cur.path;
        }
      } else if (cur.x === tx && cur.y === ty) return cur.path;
      const dirs = ['down', 'right', 'left', 'up'];
      for (let k = 0; k < dirs.length; k++) {
        const d = DIRS[dirs[k]], nx = cur.x + d[0], ny = cur.y + d[1];
        if (!walk(nx, ny)) continue;
        const id = ny * 64 + nx;
        if (seen.has(id)) continue;
        seen.add(id);
        q.push({ x: nx, y: ny, path: cur.path.concat([{ x: nx, y: ny }]) });
      }
    }
    return allowBlocked ? best : null;
  }

  function beginPath(path, pending) {
    if (!path) return;
    if (!path.length) { if (pending) interact(); return; }
    G.path = path; G.pendingInteract = !!pending;
  }
  function handleIslandTap(wx, wy) {
    const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return;
    const m = walkers.island;
    let allow = false, pending = false;
    if (tx === ELDER.x && ty === ELDER.y) { allow = true; pending = true; }
    else if (inTowerTiles(tx, ty)) {
      const doorX = tx <= 11 ? 11 : 12;
      beginPath(findPath('island', m.tx, m.ty, doorX, 5, false), true);
      return;
    }
    else if (isWalkableIsland(tx, ty)) { allow = false; }
    else return;
    beginPath(findPath('island', m.tx, m.ty, tx, ty, allow), pending);
  }
  function handleRoomTap(wx, wy) {
    const tx = Math.floor((wx - ROOM.ox) / TILE), ty = Math.floor((wy - ROOM.oy) / TILE);
    if (tx < 0 || ty < 0 || tx >= ROOM.cols || ty >= ROOM.rows) return;
    const m = walkers.room;
    let allow = false, pending = false;
    if (ty <= 3) { allow = true; pending = true; }
    else if (tx === 6 && ty === 9) { allow = false; pending = true; }
    else if (isWalkableRoom(tx, ty)) { allow = false; }
    else return;
    beginPath(findPath('room', m.tx, m.ty, tx, ty, allow), pending);
  }

  /* ── HUD, prompts, toasts & autosave ────────────────────── */
  let lastLocation = '', lastPromptLabel = '', lastPromptBtn = '', toastTimer = null;

  function updateLocation() {
    const name = G.scene === 'tower' ? 'Crystal Sanctuary' : locationFor(walkers.island.tx, walkers.island.ty);
    if (name !== lastLocation) { lastLocation = name; el.locName.textContent = name; }
  }
  function currentAction() {
    if (G.title || G.ending || G.cutscene || G.battle || G.dialogue) return null;
    if (G.scene === 'island') {
      const m = walkers.island;
      if (nearElder(m)) return { label: 'Talk to Elder Maren', btn: 'Talk' };
      if (nearTowerDoor(m)) return { label: profile.crystalRestored ? 'Enter the crystal tower' : 'Enter the dark tower', btn: 'Enter' };
      if (m.ty === 15 && (m.tx === 11 || m.tx === 12)) return { label: 'Gaze toward the tower', btn: 'Look' };
    } else {
      const m = walkers.room;
      if (nearCrystal(m)) return { label: profile.crystalRestored ? 'Admire the crystal' : 'Touch the dark crystal', btn: 'Crystal' };
      if (atRoomDoor(m)) return { label: 'Leave the tower', btn: 'Leave' };
    }
    return null;
  }
  function updatePrompt() {
    const a = currentAction();
    if (!a) {
      if (lastPromptLabel !== null) { lastPromptLabel = null; lastPromptBtn = ''; el.prompt.classList.add('is-hidden'); el.btnActionLabel.textContent = 'Interact'; el.btnAction.classList.add('is-idle'); }
      return;
    }
    if (a.label !== lastPromptLabel) { lastPromptLabel = a.label; el.promptText.textContent = a.label; el.prompt.classList.remove('is-hidden'); }
    if (a.btn !== lastPromptBtn) { lastPromptBtn = a.btn; el.btnActionLabel.textContent = a.btn; el.btnAction.classList.remove('is-idle'); }
  }
  function updateHUD() {
    el.goldCount.textContent = String(profile.gold);
    el.potionCount.textContent = String(profile.potions);
    const qt = QUEST_TEXT[profile.stage] || '';
    if (el.questText.textContent !== qt) el.questText.textContent = qt;
  }
  function pulseQuest() {
    el.questBox.classList.remove('pulse'); void el.questBox.offsetWidth; el.questBox.classList.add('pulse');
  }
  function setStage(stage) {
    if (profile.stage === stage) return;
    profile.stage = stage; updateHUD(); pulseQuest(); saveSoon();
  }
  function toast(msg, ms) {
    clearTimeout(toastTimer);
    el.toast.textContent = msg;
    el.toast.classList.remove('is-hidden');
    toastTimer = setTimeout(function () { el.toast.classList.add('is-hidden'); }, ms || 2700);
  }
  function updateStageClass() {
    el.shell.classList.toggle('is-title', !!G.title);
    el.shell.classList.toggle('dialogue-open', !!G.dialogue);
    el.shell.classList.toggle('is-battle', !!G.battle);
    el.shell.classList.toggle('is-ending', !!G.ending);
  }

  function readSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY); if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || d.v !== 1 || !QUEST_TEXT[d.stage]) return null;
      if (!Number.isInteger(d.tx) || !Number.isInteger(d.ty) || !isWalkableIsland(d.tx, d.ty)) return null;
      return {
        stage: d.stage, crystalRestored: !!d.crystalRestored,
        gold: Math.max(0, Math.floor(Number(d.gold) || 0)), xp: Math.max(0, Math.floor(Number(d.xp) || 0)),
        potions: clamp(Math.floor(Number(d.potions) || 0), 0, 99), metElder: !!d.metElder,
        tx: d.tx, ty: d.ty, facing: ['up', 'down', 'left', 'right'].indexOf(d.facing) >= 0 ? d.facing : 'down'
      };
    } catch (err) { return null; }
  }
  function writeSave(force) {
    if (G.title) return;
    if (!force && (G.battle || G.ending || G.cutscene)) return;
    try {
      const m = walkers.island;
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1, stage: profile.stage, crystalRestored: profile.crystalRestored,
        gold: profile.gold, xp: profile.xp, potions: profile.potions, metElder: profile.metElder,
        tx: m.tx, ty: m.ty, facing: m.facing
      }));
    } catch (err) { /* storage unavailable — play continues */ }
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeSave, 220);
  }
  function applyProfile(data) {
    profile.stage = data.stage; profile.crystalRestored = data.crystalRestored;
    profile.gold = data.gold; profile.xp = data.xp; profile.potions = data.potions; profile.metElder = data.metElder;
    updateHUD();
  }

  /* ── dialogue system ────────────────────────────────────── */
  const SPEAKERS = {
    Elder: { name: 'Elder Maren', role: 'Keeper of Driftwood', tone: 'gold', portrait: 'elder' },
    Aldric: { name: 'Aldric', role: 'Warrior', tone: 'red', portrait: 'warrior' },
    Mira: { name: 'Mira', role: 'Monk', tone: 'green', portrait: 'monk' },
    Orin: { name: 'Orin', role: 'Mage', tone: 'purple', portrait: 'mage' },
    Rowan: { name: 'Rowan', role: 'Archer', tone: 'gold', portrait: 'archer' },
    Narrator: { name: 'The Island', role: 'South Harbor', tone: 'blue', portrait: 'narrator' }
  };
  let dlg = null;

  function say(who, text, roleOverride) {
    const s = SPEAKERS[who] || SPEAKERS.Narrator;
    return { name: s.name, role: roleOverride || s.role, tone: s.tone, portrait: s.portrait, text: text };
  }
  function plainText(text) { return text.replace(/\*/g, ''); }
  function richAt(text, n) {
    let out = '', count = 0, inEm = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charAt(i);
      if (ch === '*') { out += inEm ? '</span>' : '<span class="em">'; inEm = !inEm; continue; }
      if (count < n) { out += ch; count++; }
    }
    if (inEm) out += '</span>';
    return out;
  }
  function paintPortrait(line) {
    const cv = el.portrait, c = portraitCtx;
    c.clearRect(0, 0, cv.width, cv.height);
    if (line.portrait === 'narrator' || !line.portrait) {
      c.save(); c.translate(80, 80);
      const g = c.createRadialGradient(0, 0, 2, 0, 0, 60);
      g.addColorStop(0, 'rgba(175,235,255,.8)'); g.addColorStop(0.55, 'rgba(90,160,240,.24)'); g.addColorStop(1, 'rgba(60,110,220,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, 62, 0, TAU); c.fill();
      for (let i = 0; i < 8; i++) {
        c.save(); c.rotate(i * TAU / 8); c.fillStyle = i % 2 ? 'rgba(255,224,160,.85)' : 'rgba(140,230,255,.75)';
        c.fillRect(-2, i % 2 ? -52 : -44, 4, i % 2 ? 14 : 9); c.restore();
      }
      c.rotate(Math.PI / 4); c.fillStyle = '#ffe2a0'; c.fillRect(-16, -16, 32, 32);
      c.strokeStyle = '#fff8e4'; c.lineWidth = 4; c.strokeRect(-16, -16, 32, 32);
      c.fillStyle = '#fffdf4'; c.fillRect(-6, -6, 12, 12);
      c.restore();
    } else {
      c.imageSmoothingEnabled = false;
      drawArtOn(c, line.portrait, 10, 10, 140);
    }
    el.portraitWrap.dataset.tone = line.tone || 'blue';
  }
  function drawArtOn(c, id, x, y, size) {
    if (window.Art && typeof Art.draw === 'function') return Art.draw(c, id, x, y, size);
    return false;
  }
  function renderDialogueLine() {
    const line = dlg.lines[dlg.idx];
    dlg.total = plainText(line.text).length;
    el.speakerName.textContent = line.name || '';
    el.speakerRole.textContent = line.role || '';
    paintPortrait(line);
    el.dialogueText.innerHTML = richAt(line.text, Math.floor(dlg.reveal));
    el.dialogue.classList.toggle('is-done', dlg.reveal >= dlg.total);
  }
  function startDialogue(lines, onDone) {
    if (!lines || !lines.length) { if (onDone) onDone(); return; }
    G.path = null; G.pendingInteract = false;
    dlg = { lines: lines, idx: 0, reveal: 0, total: 0, onDone: onDone || null };
    G.dialogue = dlg;
    updateStageClass();
    el.dialogue.classList.remove('is-hidden');
    renderDialogueLine();
    updatePrompt();
  }
  function updateDialogue(dt) {
    if (!dlg) return;
    const line = dlg.lines[dlg.idx];
    if (dlg.reveal < dlg.total) {
      dlg.reveal = Math.min(dlg.total, dlg.reveal + dt * 66);
      el.dialogueText.innerHTML = richAt(line.text, Math.floor(dlg.reveal));
      if (dlg.reveal >= dlg.total) el.dialogue.classList.add('is-done');
    }
  }
  function advanceDialogue() {
    if (!dlg) return;
    if (dlg.reveal < dlg.total) {
      dlg.reveal = dlg.total;
      el.dialogueText.innerHTML = richAt(dlg.lines[dlg.idx].text, dlg.total);
      el.dialogue.classList.add('is-done');
      return;
    }
    dlg.idx++;
    if (dlg.idx >= dlg.lines.length) {
      const cb = dlg.onDone;
      dlg = null; G.dialogue = null;
      el.dialogue.classList.add('is-hidden');
      updateStageClass(); updatePrompt();
      if (cb) cb();
      return;
    }
    dlg.reveal = 0;
    el.dialogue.classList.remove('is-done');
    renderDialogueLine();
  }

  /* ── story beats ────────────────────────────────────────── */
  let hintIndex = 0, doneIndex = 0;

  function beginIntro(after) {
    startDialogue([
      say('Narrator', 'For a *hundred years*, the crystal atop the northern tower has held back the sea.', 'South Harbor'),
      say('Narrator', 'Three nights ago, its light went out. The tide has crept closer ever since.', 'Three nights ago'),
      say('Aldric', 'So this is South Harbor... and that must be the tower. Come on — let\'s find someone who knows what happened.'),
      say('Rowan', 'Elder first, heroics later. The village is just up the road.')
    ], function () {
      toast('Objective · Find the Elder in Driftwood Village');
      saveSoon();
      if (after) after();
    });
  }

  function acceptQuest() {
    profile.metElder = true;
    setStage('accepted');
    toast('Quest accepted · Relight the Tower of Tides');
    saveSoon();
  }

  function talkElder() {
    const s = profile.stage;
    if (s === 'arrive') {
      startDialogue([
        say('Elder', 'Travelers! You came on a dark tide. Three nights ago our crystal went dark, and the sea has grown bolder with every ebb.'),
        say('Elder', 'The tower stands to the north. Wake the crystal there, and the island will breathe easy again.'),
        say('Elder', 'Beware its guardian — the tower is guarded by slimes and bats. Slimes fear *fire*, and bats are best brought down with *arrows*. And keep to the road; the woods are restless.'),
        say('Aldric', 'We\'ll relight it. Keep the lanterns burning for us.'),
        say('Elder', 'Then go with the tide at your back. I will watch the tower from here.')
      ], acceptQuest);
      return;
    }
    if (s === 'accepted') {
      const hints = [
        'The tower is north of the village. Follow the stone road — it climbs straight to the door.',
        'The creatures in the woods are frightened, not wicked. A sharp blade settles most things, and the slimes loathe *fire*.',
        'Bats are best brought down with *arrows* — keep your bow ready.',
      ];
      startDialogue([say('Elder', hints[hintIndex++ % hints.length])]);
      return;
    }
    if (s === 'return') {
      const lines = profile.metElder ? [
        say('Elder', 'Look there — a beam of light above the tower! The harbor is shining again. *You did it!*'),
        say('Mira', 'The tide is already turning. The crystal will hold.'),
        say('Elder', 'Driftwood will remember your names. Rest tonight; every lantern is lit for you.')
      ] : [
        say('Elder', 'You... you carry the crystal\'s light! We saw that golden beam reach all the way to the harbor. I had nearly given up hope.'),
        say('Aldric', 'The guardian is quiet. The tower is lit again.'),
        say('Elder', 'Then Driftwood owes you a debt we cannot repay. Come — let the whole village see its heroes.')
      ];
      startDialogue(lines, function () {
        profile.metElder = true;
        setStage('done');
        toast('Quest complete · The Tower of Tides');
        saveSoon();
      });
      return;
    }
    const doneLines = [
      'The lamp in every window burns bright tonight. Rest awhile, heroes — you have earned it.',
      'Even the gulls have come back to the harbor. Listen to them!',
      'If you climb the tower again, look in on the crystal for me. It hums when it is happy.'
    ];
    startDialogue([say('Elder', doneLines[doneIndex++ % doneLines.length])]);
  }

  function harborGaze() {
    if (profile.crystalRestored) {
      startDialogue([
        say('Narrator', 'From the end of the dock, a golden beam climbs from the tower and touches the clouds. Its light spills across the harbor like a second sunrise.', 'South Harbor'),
        say('Aldric', 'A good sight to sail home by.')
      ]);
    } else {
      startDialogue([
        say('Narrator', 'From the end of the dock, the northern tower stands black against the clouds. The sea pulls at the pilings, restless.', 'South Harbor'),
        say('Mira', 'That tower is where we are meant to go.')
      ]);
    }
  }

  function enterTower() {
    G.scene = 'tower'; G.path = null; G.pendingInteract = false;
    placeWalker(walkers.room, 6, 8, 'up');
    cam.ready = false;
    updateView(0, true); updateLocation(); updatePrompt(); saveSoon();
  }
  function exitTower() {
    G.scene = 'island'; G.path = null; G.pendingInteract = false;
    placeWalker(walkers.island, 11, 5, 'down');
    cam.ready = false;
    updateView(0, true); updateLocation(); updatePrompt(); saveSoon();
  }

  function touchCrystal() {
    if (profile.crystalRestored) {
      startDialogue([
        say('Orin', 'The crystal is singing again. Softly — like the tide heard from a warm room.'),
        say('Mira', 'It will hold. And if it ever dims again, we know the way back.')
      ]);
      return;
    }
    startDialogue([
      say('Narrator', 'The crystal hangs dark above the tide pool. As you draw near, the water begins to boil.', 'Crystal Sanctuary'),
      say('Aldric', 'Stand ready — something is waking!'),
      say('Narrator', 'Three creatures of the tide rise to guard the fallen light.', 'Crystal Sanctuary')
    ], function () { startBattle(); });
  }

  function interact() {
    if (G.title || G.ending || G.cutscene || G.battle || G.dialogue) return;
    G.path = null; G.pendingInteract = false;
    if (G.scene === 'island') {
      const m = walkers.island;
      if (nearElder(m)) { talkElder(); return; }
      if (nearTowerDoor(m)) { enterTower(); return; }
      if (m.ty === 15 && (m.tx === 11 || m.tx === 12)) { harborGaze(); return; }
    } else {
      const m = walkers.room;
      if (nearCrystal(m)) { touchCrystal(); return; }
      if (atRoomDoor(m)) { exitTower(); return; }
    }
  }

  /* ══════════════════════════════════════════════════════════
     BATTLE — presentation around the deterministic rules core
     ══════════════════════════════════════════════════════════ */
  const HERO_COLORS = { aldric: '#f26a5e', mira: '#67cd80', orin: '#ad90ff', rowan: '#f4c457' };
  const HERO_ART = { aldric: 'warrior', mira: 'monk', orin: 'mage', rowan: 'archer' };
  const FOE_ART = { green_slime: 'slime', night_bat: 'bat' };
  const WEAK_LABEL = { fire: 'Fire', physical: 'Physical', arrows: 'Arrows' };
  const CMD_META = {
    attack: { label: 'Attack', sub: 'Strike a foe' },
    defend: { label: 'Defend', sub: 'Halve damage' },
    skill: { label: 'Skill', sub: 'Signature move' },
    potion: { label: 'Potion', sub: 'Heal 30 HP' },
    escape: { label: 'Escape', sub: 'Flee the fight' }
  };
  const RAT_GRID = [
    '................', '..........bb.bb.', '.........bppbppb', '.........baaaabb',
    '........baaaaaab', '........baaakbab', '.......baaaaaakb', '.b....baaaaaaaab',
    'bpb..baaaaaaaaab', 'bpb..baaaaaaaabb', '.b..baaaaaaaab.b', '....baaaaaaaab..',
    '...baaaaaaaaab..', '..bcaaaaaaaab...', '..bppbbbbbbpp...', '...pp.....pp....'
  ];
  const RAT_PALETTE = { a: '#8d6b55', b: '#4f392d', c: '#c9a88e', p: '#e8a79b', k: '#1c1418' };

  function paintRatArt(c) {
    const size = 144, block = size / 16, ox = 8, oy = 8;
    for (let y = 0; y < 16; y++) {
      const row = RAT_GRID[y];
      for (let x = 0; x < 16; x++) {
        const col = RAT_PALETTE[row.charAt(x)];
        if (!col) continue;
        c.fillStyle = col; c.fillRect(ox + x * block, oy + y * block, block + 0.5, block + 0.5);
      }
    }
  }
  function paintHeroArt(canvas, id) {
    const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height); c.imageSmoothingEnabled = false;
    drawArtOn(c, HERO_ART[id] || 'warrior', 4, 4, 136);
  }
  function paintFoeArt(canvas, id) {
    const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height); c.imageSmoothingEnabled = false;
    if (id === 'wild_rat') paintRatArt(c);
    else drawArtOn(c, FOE_ART[id] || 'slime', 8, 8, 144);
  }
  function viewFromState() {
    const s = B.state;
    return {
      round: s.round, potions: s.potions,
      heroes: s.heroes.map(function (h) { return { hp: h.hp, mp: h.mp, alive: h.alive, defending: false, protectTarget: null }; }),
      enemies: s.enemies.map(function (e) { return { hp: e.hp, alive: e.alive }; })
    };
  }
  function buildBattleCards() {
    const s = B.state;
    el.enemyRow.innerHTML = ''; el.heroRow.innerHTML = '';
    B.cards = { enemies: [], heroes: [] };
    s.enemies.forEach(function (e, i) {
      const card = document.createElement('div');
      card.className = 'actor enemy'; card.dataset.side = 'enemy'; card.dataset.index = String(i); card.dataset.foe = e.id;
      card.innerHTML = '<div class="actor-art"><canvas width="160" height="160"></canvas></div>' +
        '<div class="actor-name"></div><div class="meter hp"><i></i></div>' +
        '<div class="actor-stats"><span class="hp-text"></span><span class="weak-tag"></span></div>' +
        '<div class="float-layer"></div>';
      paintFoeArt(card.querySelector('canvas'), e.id);
      card.querySelector('.actor-name').textContent = e.name;
      card.querySelector('.weak-tag').textContent = 'Weak: ' + (WEAK_LABEL[e.weakness] || e.weakness);
      card.addEventListener('click', function () { onActorClick('enemy', i); });
      el.enemyRow.appendChild(card);
      B.cards.enemies.push({ root: card, fill: card.querySelector('.meter.hp i'), hpText: card.querySelector('.hp-text'), float: card.querySelector('.float-layer') });
    });
    s.heroes.forEach(function (h, i) {
      const card = document.createElement('div');
      card.className = 'actor hero'; card.dataset.side = 'hero'; card.dataset.index = String(i); card.dataset.hero = h.id;
      card.style.setProperty('--accent', HERO_COLORS[h.id] || '#86e6ff');
      card.innerHTML = '<div class="actor-art"><canvas width="144" height="144"></canvas></div>' +
        '<div class="actor-info"><div class="actor-name"></div>' +
        '<div class="meter hp"><i></i></div><div class="meter mp"><i></i></div>' +
        '<div class="actor-stats"><span class="hp-text"></span><span class="mp-text"></span></div>' +
        '<div class="status-tags"></div></div><div class="float-layer"></div>';
      paintHeroArt(card.querySelector('canvas'), h.id);
      const nameEl = card.querySelector('.actor-name');
      nameEl.appendChild(document.createTextNode(h.name + ' '));
      const cls = document.createElement('span'); cls.textContent = h.className; nameEl.appendChild(cls);
      card.addEventListener('click', function () { onActorClick('hero', i); });
      el.heroRow.appendChild(card);
      B.cards.heroes.push({
        root: card, hpFill: card.querySelector('.meter.hp i'), mpFill: card.querySelector('.meter.mp i'),
        hpMeter: card.querySelector('.meter.hp'), hpText: card.querySelector('.hp-text'), mpText: card.querySelector('.mp-text'),
        tags: card.querySelector('.status-tags'), float: card.querySelector('.float-layer')
      });
    });
  }

  function updateBattleCards() {
    if (!B) return;
    const s = B.state, v = B.view, cards = B.cards;
    el.battleRound.textContent = String(Math.max(1, v.round || 1));
    for (let i = 0; i < s.enemies.length; i++) {
      const e = s.enemies[i], ve = v.enemies[i], ref = cards.enemies[i], card = ref.root;
      const pct = clamp(ve.hp / e.maxHp * 100, 0, 100);
      ref.fill.style.width = pct + '%';
      ref.hpText.textContent = Math.max(0, ve.hp) + '/' + e.maxHp;
      card.classList.toggle('dead', !ve.alive);
      card.classList.remove('targetable', 'targeted');
      if (B.phase === 'target' && B.targetMode && B.targetMode.side === 'enemy') {
        const pos = B.targetMode.candidates.indexOf(i);
        if (pos >= 0) { card.classList.add('targetable'); if (pos === B.targetPos) card.classList.add('targeted'); }
      }
    }
    for (let i = 0; i < s.heroes.length; i++) {
      const h = s.heroes[i], vh = v.heroes[i], ref = cards.heroes[i], card = ref.root;
      const hpPct = clamp(vh.hp / h.maxHp * 100, 0, 100);
      const mpPct = h.maxMp > 0 ? clamp(vh.mp / h.maxMp * 100, 0, 100) : 0;
      ref.hpFill.style.width = hpPct + '%'; ref.mpFill.style.width = mpPct + '%';
      ref.hpMeter.classList.toggle('low', hpPct <= 35 && vh.alive);
      ref.hpText.textContent = Math.max(0, vh.hp) + '/' + h.maxHp;
      ref.mpText.textContent = 'MP ' + Math.max(0, vh.mp) + '/' + h.maxMp;
      card.classList.toggle('dead', !vh.alive);
      card.classList.remove('acting', 'targetable', 'targeted');
      if ((B.phase === 'select' || B.phase === 'target') && i === B.active && vh.alive) card.classList.add('acting');
      if (B.phase === 'target' && B.targetMode && B.targetMode.side === 'hero') {
        const pos = B.targetMode.candidates.indexOf(i);
        if (pos >= 0) { card.classList.add('targetable'); if (pos === B.targetPos) card.classList.add('targeted'); }
      }
      let tags = '';
      if (B.showGuards) {
        if (vh.defending) tags += '<span class="status-tag">Defending</span>';
        if (vh.protectTarget !== null && vh.protectTarget !== undefined) {
          const ward = s.heroes[vh.protectTarget];
          tags += '<span class="status-tag protect">Protecting ' + (ward ? ward.name : 'ally') + '</span>';
        }
        for (let k = 0; k < v.heroes.length; k++) {
          if (k !== i && v.heroes[k].alive && v.heroes[k].protectTarget === i && s.heroes[k].id === 'aldric') {
            tags += '<span class="status-tag protect">Protected</span>';
          }
        }
      }
      if (ref.tags.dataset.html !== tags) { ref.tags.dataset.html = tags; ref.tags.innerHTML = tags; }
    }
  }

  function floatOn(side, index, text, cls) {
    if (!B) return;
    const list = side === 'enemy' ? B.cards.enemies : B.cards.heroes;
    const ref = list[index]; if (!ref) return;
    const span = document.createElement('span');
    span.className = 'float-num' + (cls ? ' ' + cls : '');
    span.textContent = text;
    const n = ref.float.children.length;
    span.style.marginLeft = (n * 9 - 4) + 'px';
    ref.float.appendChild(span);
    setTimeout(function () { if (span.parentNode) span.parentNode.removeChild(span); }, 980);
  }
  function flashCard(side, index, cls, ms) {
    if (!B) return;
    const ref = (side === 'enemy' ? B.cards.enemies : B.cards.heroes)[index]; if (!ref) return;
    const card = ref.root;
    card.classList.remove(cls); void card.offsetWidth; card.classList.add(cls);
    setTimeout(function () { card.classList.remove(cls); }, ms || 550);
  }
  function flashArena() {
    el.battleFlash.classList.remove('flash'); void el.battleFlash.offsetWidth; el.battleFlash.classList.add('flash');
  }

  /* ── battle command panel ───────────────────────────────── */
  function heroAvail(h) {
    const s = B.state;
    const livingAllies = s.heroes.filter(function (x) { return x.alive; });
    const livingFoes = s.enemies.some(function (e) { return e.alive; });
    let skill = false;
    if (h.id === 'aldric') skill = livingAllies.length > 1;
    else if (h.id === 'mira') skill = h.mp >= h.skillCost && livingAllies.some(function (x) { return x.hp < x.maxHp; });
    else if (h.id === 'orin') skill = h.mp >= h.skillCost && livingFoes;
    else if (h.id === 'rowan') skill = livingFoes;
    const potion = s.potions > 0 && livingAllies.some(function (x) { return x.hp < x.maxHp; });
    return { skill: skill, potion: potion };
  }
  function targetSpec(action, hero) {
    const s = B.state;
    if (action === 'attack') {
      return { side: 'enemy', candidates: s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; }),
        label: 'Attack', prompt: 'Choose an enemy to <b>strike</b>.' };
    }
    if (hero.id === 'aldric') {
      return { side: 'hero', candidates: s.heroes.filter(function (h) { return h.alive && h.index !== hero.index; }).map(function (h) { return h.index; }),
        label: 'Protect', prompt: 'Choose an ally for Aldric to <b>protect</b>. He will intercept the next blow aimed at them.' };
    }
    if (hero.id === 'mira') {
      return { side: 'hero', candidates: s.heroes.filter(function (h) { return h.alive && h.hp < h.maxHp; }).map(function (h) { return h.index; }),
        label: 'Heal', prompt: 'Choose a wounded ally to <b>heal</b>.' };
    }
    if (hero.id === 'orin') {
      return { side: 'enemy', candidates: s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; }),
        label: 'Fire', prompt: 'Choose an enemy to scorch with <b>Fire</b>. Slimes burn brightest!' };
    }
    return { side: 'enemy', candidates: s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; }),
      label: 'Double Shot', prompt: 'Choose an enemy for Rowan\'s <b>Double Shot</b>.' };
  }
  function actionText(hero, cmd) {
    const s = B.state;
    let verb = '', targetName = '';
    if (cmd.action === 'attack') { verb = 'Attack'; targetName = s.enemies[cmd.target] ? s.enemies[cmd.target].name : ''; }
    else if (cmd.action === 'defend') verb = 'Defend';
    else if (cmd.action === 'escape') verb = 'Escape';
    else if (cmd.action === 'potion') { verb = 'Potion'; targetName = s.heroes[cmd.target] ? s.heroes[cmd.target].name : ''; }
    else if (cmd.action === 'skill') {
      verb = hero.skill;
      targetName = hero.id === 'aldric' || hero.id === 'mira'
        ? (s.heroes[cmd.target] ? s.heroes[cmd.target].name : '')
        : (s.enemies[cmd.target] ? s.enemies[cmd.target].name : '');
    }
    return verb + (targetName ? ' → ' + targetName : '');
  }

  function bindPanel() {
    const p = el.battlePanel;
    p.querySelectorAll('.cmd-btn').forEach(function (btn) { btn.addEventListener('click', function () { chooseCommand(btn.dataset.action); }); });
    p.querySelectorAll('.auto-btn').forEach(function (btn) { btn.addEventListener('click', autoFill); });
    p.querySelectorAll('.target-chip[data-pos]').forEach(function (btn) { btn.addEventListener('click', function () { chooseTargetAt(Number(btn.dataset.pos)); }); });
    p.querySelectorAll('[data-act]').forEach(function (btn) {
      const act = btn.dataset.act;
      if (act === 'back') btn.addEventListener('click', cancelTarget);
      else if (act === 'commit') btn.addEventListener('click', commitRound);
      else if (act === 'edit') btn.addEventListener('click', editLast);
      else if (act === 'victory') btn.addEventListener('click', onVictoryClick);
      else if (act === 'defeat') btn.addEventListener('click', onDefeatClick);
      else if (act === 'escape') btn.addEventListener('click', onEscapeClick);
    });
  }

  function renderBattlePanel() {
    if (!B) return;
    const s = B.state;
    let html = '';
    if (B.phase === 'select') {
      const hero = s.heroes[B.active];
      const av = heroAvail(hero);
      const accent = HERO_COLORS[hero.id] || '#ffd67c';
      const cd = CMD_META;
      const skillSub = hero.skillCost > 0 ? hero.skillCost + ' MP' : 'Signature';
      const done = B.commands.filter(function (c) { return c; }).length;
      const total = s.heroes.filter(function (h) { return h.alive; }).length;
      html += '<div class="panel-head"><div class="panel-title" style="--accent:' + accent + '"><span class="who-dot"></span>' + hero.name + '\'s turn <small>' + hero.className + '</small></div>' +
        '<div class="panel-meta"><span>Order <b>' + Math.min(done + 1, total) + '/' + total + '</b></span><button class="auto-btn" data-act="auto" type="button">✦ Auto</button></div></div>';
      html += '<div class="cmd-grid">' +
        '<button class="cmd-btn" data-action="attack" type="button"><kbd>1</kbd><strong>' + cd.attack.label + '</strong><small>' + cd.attack.sub + '</small></button>' +
        '<button class="cmd-btn" data-action="defend" type="button"><kbd>2</kbd><strong>' + cd.defend.label + '</strong><small>' + cd.defend.sub + '</small></button>' +
        '<button class="cmd-btn accent" data-action="skill" type="button"' + (av.skill ? '' : ' disabled') + '><kbd>3</kbd><strong>' + hero.skill + '</strong><small>' + skillSub + '</small></button>' +
        '<button class="cmd-btn" data-action="potion" type="button"' + (av.potion ? '' : ' disabled') + '><kbd>4</kbd><strong>Potion ×' + s.potions + '</strong><small>' + cd.potion.sub + '</small></button>' +
        '<button class="cmd-btn" data-action="escape" type="button"><kbd>5</kbd><strong>' + cd.escape.label + '</strong><small>' + cd.escape.sub + '</small></button>' +
        '</div>';
      B._avail = av;
    } else if (B.phase === 'target') {
      const tm = B.targetMode, hero = s.heroes[B.active];
      const accent = HERO_COLORS[hero.id] || '#ffd67c';
      let chips = '';
      tm.candidates.forEach(function (idx, pos) {
        const unit = tm.side === 'enemy' ? s.enemies[idx] : s.heroes[idx];
        const vlist = tm.side === 'enemy' ? B.view.enemies : B.view.heroes;
        const hp = vlist[idx] ? vlist[idx].hp : unit.hp;
        chips += '<button class="target-chip' + (tm.side === 'enemy' ? ' enemy' : '') + '" data-pos="' + pos + '" type="button">' + unit.name + ' <small>HP ' + Math.max(0, hp) + '/' + unit.maxHp + '</small></button>';
      });
      chips += '<button class="target-chip back" data-act="back" type="button">← Back</button>';
      html += '<div class="panel-head"><div class="panel-title" style="--accent:' + accent + '"><span class="who-dot"></span>' + hero.name + ' · ' + tm.label + '</div>' +
        '<div class="panel-meta"><span>←/→ choose · Enter confirm</span></div></div>' +
        '<div class="panel-prompt">' + tm.prompt + '</div><div class="target-list">' + chips + '</div>';
    } else if (B.phase === 'review') {
      let pills = '';
      s.heroes.forEach(function (h) {
        const cmd = B.commands[h.index];
        if (!h.alive || !cmd) return;
        pills += '<span class="order-pill" style="--accent:' + (HERO_COLORS[h.id] || '#ffd67c') + '"><i></i><b>' + h.name + '</b> ' + actionText(h, cmd) + '</span>';
      });
      html += '<div class="panel-head"><div class="panel-title">✦ Round ' + (s.round + 1) + ' orders ready</div><div class="panel-meta"><span>Edit, then let the tide turn.</span></div></div>' +
        '<div class="order-list">' + pills + '</div>' +
        '<div class="panel-actions"><button class="act-btn" data-act="edit" type="button">← Edit last</button>' +
        '<button class="act-btn primary" data-act="commit" type="button">Begin Round ⚔</button></div>';
    } else if (B.phase === 'resolving') {
      html = '<div class="panel-resolving"><span class="spinner"></span><span>Round ' + Math.max(1, B.view.round) + ' unfolds…</span></div>';
    } else if (B.phase === 'result') {
      if (B.result === 'victory') {
        html = '<div class="panel-result"><div class="result-copy"><div class="result-title">Victory</div>' +
          '<div class="result-sub">The guardian\'s grip on the crystal breaks.</div>' +
          '<div class="result-rewards"><span class="reward-chip">+' + s.xp + ' XP</span><span class="reward-chip">+' + s.gold + ' gold</span><span class="reward-chip">' + s.potions + ' potions left</span></div></div>' +
          '<div class="result-actions"><button class="act-btn primary" data-act="victory" type="button">Claim the Light ✦</button></div></div>';
      } else if (B.result === 'defeat') {
        html = '<div class="panel-result"><div class="result-copy"><div class="result-title lose">Defeat</div>' +
          '<div class="result-sub">The tide sweeps you back to Driftwood. Your gold is safe.</div></div>' +
          '<div class="result-actions"><button class="act-btn primary" data-act="defeat" type="button">Return to Driftwood</button></div></div>';
      } else {
        html = '<div class="panel-result"><div class="result-copy"><div class="result-title">Escaped</div>' +
          '<div class="result-sub">You slip back to the tower door. No rewards earned.</div></div>' +
          '<div class="result-actions"><button class="act-btn primary" data-act="escape" type="button">Back to the Door</button></div></div>';
      }
    }
    el.battlePanel.innerHTML = html;
    bindPanel();
  }

  /* ── collecting orders ──────────────────────────────────── */
  function nextOpenHero(after) {
    const hs = B.state.heroes;
    for (let i = after + 1; i < hs.length; i++) if (hs[i].alive && !B.commands[i]) return i;
    return -1;
  }
  function advanceHero() {
    B.targetMode = null;
    const next = nextOpenHero(B.active);
    if (next >= 0) { B.active = next; B.phase = 'select'; B.showGuards = false; }
    else { B.phase = 'review'; }
    renderBattlePanel(); updateBattleCards();
  }
  function chooseCommand(action) {
    if (!B || B.phase !== 'select') return;
    const hero = B.state.heroes[B.active];
    if (!hero || !hero.alive) return;
    const av = heroAvail(hero);
    if (action === 'skill' && !av.skill) return;
    if (action === 'potion' && !av.potion) return;
    if (action === 'defend' || action === 'escape') {
      B.commands[B.active] = { action: action, target: null };
      advanceHero(); return;
    }
    let spec;
    if (action === 'potion') {
      spec = { side: 'hero', candidates: B.state.heroes.filter(function (h) { return h.alive && h.hp < h.maxHp; }).map(function (h) { return h.index; }),
        label: 'Potion', prompt: 'Choose an ally for the <b>Potion</b>.' };
    } else spec = targetSpec(action, hero);
    if (!spec || !spec.candidates.length) return;
    B.phase = 'target';
    B.targetMode = { action: action, side: spec.side, candidates: spec.candidates, label: spec.label, prompt: spec.prompt };
    B.targetPos = 0;
    renderBattlePanel(); updateBattleCards();
  }
  function cancelTarget() {
    if (!B || B.phase !== 'target') return;
    B.phase = 'select'; B.targetMode = null;
    renderBattlePanel(); updateBattleCards();
  }
  function chooseTargetAt(pos) {
    if (!B || B.phase !== 'target' || !B.targetMode) return;
    const tm = B.targetMode;
    if (!Number.isInteger(pos) || pos < 0 || pos >= tm.candidates.length) return;
    B.commands[B.active] = { action: tm.action, target: tm.candidates[pos] };
    advanceHero();
  }
  function onActorClick(side, index) {
    if (!B || B.phase !== 'target' || !B.targetMode) return;
    if (B.targetMode.side !== side) return;
    const pos = B.targetMode.candidates.indexOf(index);
    if (pos >= 0) chooseTargetAt(pos);
  }
  function cycleTarget(delta) {
    if (!B || B.phase !== 'target' || !B.targetMode) return;
    const n = B.targetMode.candidates.length;
    B.targetPos = (B.targetPos + delta + n) % n;
    renderBattlePanel(); updateBattleCards();
  }
  function editLast() {
    if (!B || B.phase !== 'review') return;
    let found = -1;
    for (let i = B.state.heroes.length - 1; i >= 0; i--) if (B.commands[i]) { found = i; break; }
    if (found < 0) return;
    B.commands[found] = null; B.active = found;
    B.phase = 'select'; B.targetMode = null; B.showGuards = false;
    renderBattlePanel(); updateBattleCards();
  }

  function autoCommand(i) {
    const s = B.state, h = s.heroes[i];
    const foes = s.enemies.filter(function (e) { return e.alive; });
    const allies = s.heroes.filter(function (x) { return x.alive; });
    const firstFoe = foes.length ? foes[0].index : null;
    const hurtRatio = function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); };
    if (h.id === 'aldric') {
      const ward = allies.filter(function (x) { return x.index !== h.index && x.hp < x.maxHp * 0.72; }).sort(hurtRatio)[0];
      if (ward) return { action: 'skill', target: ward.index };
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'mira') {
      const hurt = allies.filter(function (x) { return x.hp < x.maxHp * 0.68; }).sort(hurtRatio)[0];
      if (hurt && h.mp >= h.skillCost) return { action: 'skill', target: hurt.index };
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'orin') {
      if (h.mp >= h.skillCost && foes.length) {
        const slime = foes.filter(function (e) { return e.weakness === 'fire'; })[0];
        return { action: 'skill', target: (slime || foes[0]).index };
      }
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'rowan' && foes.length) {
      const weakest = foes.slice().sort(function (a, b) { return a.hp - b.hp; })[0];
      return { action: 'skill', target: weakest.index };
    }
    return { action: 'attack', target: firstFoe };
  }
  function autoFill() {
    if (!B || B.phase !== 'select') return;
    for (let i = 0; i < B.state.heroes.length; i++) {
      if (B.state.heroes[i].alive && !B.commands[i]) B.commands[i] = autoCommand(i);
    }
    B.phase = 'review'; B.targetMode = null; B.showGuards = false;
    renderBattlePanel(); updateBattleCards();
  }
  function sanitizeCommands() {
    const s = B.state;
    const livingFoes = s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; });
    for (let i = 0; i < s.heroes.length; i++) {
      const h = s.heroes[i];
      if (!h.alive) { B.commands[i] = null; continue; }
      let c = B.commands[i] || { action: 'attack', target: null };
      if (['attack', 'defend', 'skill', 'potion', 'escape'].indexOf(c.action) < 0) c = { action: 'attack', target: livingFoes[0] };
      if (c.action === 'defend' || c.action === 'escape') c.target = null;
      else if (c.action === 'attack') { if (livingFoes.indexOf(c.target) < 0) c.target = livingFoes[0]; }
      else if (c.action === 'skill') {
        const av = heroAvail(h);
        if (!av.skill) c = { action: 'attack', target: livingFoes[0] };
        else if (h.id === 'aldric') {
          if (!s.heroes.some(function (x) { return x.alive && x.index !== h.index && x.index === c.target; })) {
            const cand = s.heroes.filter(function (x) { return x.alive && x.index !== h.index; });
            c.target = cand.length ? cand[0].index : null;
            if (c.target === null) c = { action: 'attack', target: livingFoes[0] };
          }
        } else if (h.id === 'mira') {
          if (!s.heroes.some(function (x) { return x.alive && x.hp < x.maxHp && x.index === c.target; })) {
            const cand = s.heroes.filter(function (x) { return x.alive && x.hp < x.maxHp; });
            c.target = cand.length ? cand[0].index : null;
            if (c.target === null) c = { action: 'attack', target: livingFoes[0] };
          }
        } else if (livingFoes.indexOf(c.target) < 0) c.target = livingFoes[0];
      } else if (c.action === 'potion') {
        const av = heroAvail(h);
        const ok = s.potions > 0 && s.heroes.some(function (x) { return x.alive && x.hp < x.maxHp && x.index === c.target; });
        if (!av.potion || !ok) c = { action: 'attack', target: livingFoes[0] };
      }
      if (c.target === undefined) c.target = null;
      B.commands[i] = c;
    }
  }

  /* ── battle flow ────────────────────────────────────────── */
  function appendLog(text, cls) {
    const div = document.createElement('div');
    div.className = 'log-line' + (cls ? ' ' + cls : '');
    div.textContent = text;
    el.battleLog.appendChild(div);
    while (el.battleLog.children.length > 70) el.battleLog.removeChild(el.battleLog.firstChild);
    el.battleLog.scrollTop = el.battleLog.scrollHeight;
  }
  function firstAliveHero() {
    for (let i = 0; i < B.state.heroes.length; i++) if (B.state.heroes[i].alive) return i;
    return 0;
  }
  function startBattle() {
    const state = Battle.create(BATTLE_SEED);
    B = {
      state: state, phase: 'select', active: 0, commands: new Array(state.heroes.length).fill(null),
      targetMode: null, targetPos: 0, view: null, renderedLog: state.log.length, result: null,
      claimed: false, showGuards: false, resolving: false, _avail: null
    };
    B.view = viewFromState();
    G.battle = true; G.path = null; G.pendingInteract = false;
    keyStack = []; padStack = []; clearPadClasses();
    el.battle.classList.remove('is-hidden');
    el.battleLog.innerHTML = '';
    buildBattleCards();
    appendLog('The Tidebound Trio guards the fallen crystal!', 'system');
    updateStageClass(); updatePrompt();
    B.active = firstAliveHero();
    renderBattlePanel(); updateBattleCards();
    el.battlePanel.scrollTop = 0;
  }

  function commitRound() {
    if (!B || B.phase !== 'review' || B.resolving) return;
    sanitizeCommands();
    const s = B.state;
    B.phase = 'resolving'; B.resolving = true; B.targetMode = null; B.showGuards = false;
    B.view.heroes.forEach(function (h) { h.defending = false; h.protectTarget = null; });
    renderBattlePanel(); updateBattleCards();
    const beforeLog = s.log.length;
    Battle.step(s, B.commands);
    const fresh = s.log.slice(beforeLog);
    B.renderedLog = s.log.length;
    (async function () {
      for (let i = 0; i < fresh.length; i++) await playLogLine(fresh[i]);
      if (!B) return;
      B.showGuards = false;
      B.view = viewFromState();
      updateBattleCards();
      B.resolving = false;
      if (s.status === 'victory') { B.phase = 'result'; B.result = 'victory'; renderBattlePanel(); }
      else if (s.status === 'defeat') { B.phase = 'result'; B.result = 'defeat'; renderBattlePanel(); }
      else if (s.status === 'escaped') { B.phase = 'result'; B.result = 'escaped'; renderBattlePanel(); }
      else {
        B.phase = 'select'; B.commands = new Array(s.heroes.length).fill(null);
        B.active = firstAliveHero(); B.view = viewFromState();
        updateBattleCards(); renderBattlePanel();
      }
      el.battlePanel.scrollTop = 0;
    })();
  }

  async function playLogLine(line) {
    if (!B) return;
    const v = B.view, s = B.state;
    const heroByName = function (n) { return s.heroes.filter(function (h) { return h.name === n; })[0]; };
    const foeByName = function (n) { return s.enemies.filter(function (e) { return e.name === n; })[0]; };
    let m;
    if ((m = line.match(/^Round (\d+)$/))) {
      v.round = Number(m[1]); appendLog(line, 'round'); updateBattleCards(); await sleep(220); return;
    }
    if ((m = line.match(/^(.+?) attacks (.+?), but (.+?) intercepts!$/))) {
      appendLog(line, 'system');
      const guard = heroByName(m[3]);
      if (guard) { floatOn('hero', guard.index, 'Intercept!', 'info'); flashCard('hero', guard.index, 'healed', 520); }
      updateBattleCards(); await sleep(420); return;
    }
    let dm = null, kind = '';
    if ((m = line.match(/^(.+?) attacks (.+?) for (\d+) damage\.$/))) { dm = m; kind = 'attack'; }
    else if ((m = line.match(/^(.+?) casts Fire on (.+?) for (\d+) damage\.$/))) { dm = m; kind = 'fire'; }
    else if ((m = line.match(/^(.+?) fires Double Shot at (.+?) for (\d+) damage\.$/))) { dm = m; kind = 'shot'; }
    if (dm) {
      const targetName = dm[2], dmg = Number(dm[3]);
      const targetHero = heroByName(targetName), targetFoe = foeByName(targetName);
      appendLog(line, 'hurt');
      if (targetFoe) {
        const ve = v.enemies[targetFoe.index]; ve.hp = Math.max(0, ve.hp - dmg);
        updateBattleCards();
        floatOn('enemy', targetFoe.index, '-' + dmg, kind === 'fire' && targetFoe.weakness === 'fire' ? 'weak' : '');
        flashCard('enemy', targetFoe.index, 'hit', 360);
        if (kind === 'fire' && targetFoe.weakness === 'fire') floatOn('enemy', targetFoe.index, 'Weakness!', 'info');
      } else if (targetHero) {
        const vh = v.heroes[targetHero.index]; vh.hp = Math.max(0, vh.hp - dmg);
        updateBattleCards();
        floatOn('hero', targetHero.index, '-' + dmg, '');
        flashCard('hero', targetHero.index, 'hit', 360);
      }
      await sleep(410); return;
    }
    if ((m = line.match(/^(.+?) is defeated\.$/))) {
      appendLog(line, 'good');
      const foe = foeByName(m[1]), hero = heroByName(m[1]);
      if (foe) {
        v.enemies[foe.index].alive = false; updateBattleCards();
        const ref = B.cards.enemies[foe.index];
        if (ref) { ref.root.classList.add('dying'); setTimeout(function () { if (ref.root) ref.root.classList.remove('dying'); }, 640); }
        floatOn('enemy', foe.index, 'Defeated', 'info');
      } else if (hero) {
        v.heroes[hero.index].alive = false; updateBattleCards();
        const ref = B.cards.heroes[hero.index];
        if (ref) { ref.root.classList.add('dying'); setTimeout(function () { if (ref.root) ref.root.classList.remove('dying'); }, 640); }
        floatOn('hero', hero.index, 'Fallen', 'info');
      }
      await sleep(380); return;
    }
    if ((m = line.match(/^(.+?) casts Heal on (.+?), restoring (\d+) HP\.$/))) {
      appendLog(line, 'heal');
      const targetHero = heroByName(m[2]), amt = Number(m[3]);
      if (targetHero) {
        const vh = v.heroes[targetHero.index]; vh.hp = Math.min(targetHero.maxHp, vh.hp + amt);
        updateBattleCards(); floatOn('hero', targetHero.index, '+' + amt, 'heal'); flashCard('hero', targetHero.index, 'healed', 580);
      }
      await sleep(440); return;
    }
    if ((m = line.match(/^(.+?) uses a Potion on (.+?), restoring (\d+) HP\.$/))) {
      v.potions = Math.max(0, v.potions - 1); appendLog(line, 'heal');
      const targetHero = heroByName(m[2]), amt = Number(m[3]);
      if (targetHero) {
        const vh = v.heroes[targetHero.index]; vh.hp = Math.min(targetHero.maxHp, vh.hp + amt);
        updateBattleCards(); floatOn('hero', targetHero.index, '+' + amt, 'heal'); flashCard('hero', targetHero.index, 'healed', 580);
      }
      await sleep(440); return;
    }
    if ((m = line.match(/^(.+?) defends\.$/))) {
      appendLog(line, 'system'); const hero = heroByName(m[1]);
      if (hero) { v.heroes[hero.index].defending = true; B.showGuards = true; updateBattleCards(); floatOn('hero', hero.index, 'Guard', 'info'); }
      await sleep(340); return;
    }
    if ((m = line.match(/^(.+?) moves to protect (.+)\.$/))) {
      appendLog(line, 'system'); const guard = heroByName(m[1]), ward = heroByName(m[2]);
      if (guard && ward) { v.heroes[guard.index].protectTarget = ward.index; B.showGuards = true; updateBattleCards(); floatOn('hero', guard.index, 'Shield ' + ward.name, 'info'); }
      await sleep(380); return;
    }
    if (/^Victory! Gained/.test(line)) { appendLog(line, 'good'); flashArena(); updateBattleCards(); await sleep(600); return; }
    if (/^Defeat\./.test(line)) { appendLog(line, 'system'); await sleep(520); return; }
    if (/leads the party to safety/.test(line)) { appendLog(line, 'good'); await sleep(420); return; }
    appendLog(line, /does not have enough|has no ally|cannot |No potions|tries to escape/.test(line) ? 'system' : '');
    await sleep(360);
  }

  /* ── leaving battle, restoration & defeat recovery ──────── */
  function closeBattle() {
    G.battle = false; B = null;
    el.battle.classList.add('is-hidden'); el.battleLog.innerHTML = '';
    keyStack = []; padStack = []; clearPadClasses();
    updateStageClass(); updatePrompt();
  }
  function onVictoryClick() {
    if (!B || B.phase !== 'result' || B.result !== 'victory' || B.claimed) return;
    B.claimed = true;
    const s = B.state;
    if (!profile.crystalRestored) {
      profile.gold += s.gold; profile.xp += s.xp; profile.potions = s.potions; profile.crystalRestored = true;
      lastRewards = { xp: s.xp, gold: s.gold };
    }
    updateHUD();
    closeBattle();
    setStage('return');
    beginRestoration();
    writeSave(true); /* safe boundary: crystal lit, even if reloaded during the ending */
  }
  function beginRestoration() {
    G.cutscene = true; G.scene = 'tower';
    placeWalker(walkers.room, 6, 6, 'up');
    cam.ready = true; updateView(0, true);
    updateLocation(); updatePrompt(); updateStageClass(); saveSoon();
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(function () { G.cutscene = false; showEnding(); }, 1750);
  }
  function showEnding() {
    G.ending = true;
    el.endingXp.textContent = '+' + lastRewards.xp + ' XP';
    el.endingGold.textContent = '+' + lastRewards.gold;
    el.endingText.textContent = 'The dark tide breaks. A golden beam climbs from the tower and reaches all the way to South Harbor. The crystal is singing again — and the whole island can hear it.';
    el.ending.classList.remove('is-hidden');
    updateStageClass(); updatePrompt();
  }
  function closeEndingToIsland() {
    if (!G.ending) return;
    G.ending = false; G.cutscene = false;
    el.ending.classList.add('is-hidden');
    G.scene = 'island'; G.path = null; G.pendingInteract = false;
    placeWalker(walkers.island, 11, 5, 'down');
    cam.ready = false; updateView(0, true);
    updateLocation(); updateHUD(); updatePrompt(); updateStageClass(); writeSave();
    toast('A golden beam shines over the island', 3200);
  }
  function onDefeatClick() {
    if (!B || B.phase !== 'result' || B.result !== 'defeat' || B.claimed) return;
    B.claimed = true;
    closeBattle();
    profile.potions = 3; updateHUD();
    G.scene = 'island'; G.path = null; G.pendingInteract = false;
    placeWalker(walkers.island, 11, 10, 'up');
    cam.ready = false; updateView(0, true);
    updateLocation(); updatePrompt(); saveSoon();
    const wasArrive = profile.stage === 'arrive';
    startDialogue([
      say('Narrator', 'The guardian\'s tide hurls you back through the tower door and down the road. When you open your eyes, Driftwood\'s lanterns are close.', 'Driftwood Village'),
      say('Elder', 'Easy now — you are safe. The guardian is strong, but you are stronger together.'),
      say('Elder', 'Rest a moment, then climb the tower again. Remember: slimes fear *fire*, and bats fall to *arrows*.')
    ], function () {
      if (wasArrive) acceptQuest();
    });
  }
  function onEscapeClick() {
    if (!B || B.phase !== 'result' || B.result !== 'escaped' || B.claimed) return;
    B.claimed = true;
    closeBattle();
    G.scene = 'tower'; G.path = null; G.pendingInteract = false;
    placeWalker(walkers.room, 6, 8, 'down');
    cam.ready = false; updateView(0, true);
    updateLocation(); updatePrompt(); saveSoon();
  }

  const CMD_KEYS = {
    Digit1: 'attack', Digit2: 'defend', Digit3: 'skill', Digit4: 'potion', Digit5: 'escape',
    Numpad1: 'attack', Numpad2: 'defend', Numpad3: 'skill', Numpad4: 'potion', Numpad5: 'escape'
  };
  const CMD_ORDER = ['attack', 'defend', 'skill', 'potion', 'escape'];
  function handleBattleKey(e) {
    if (!B) return false;
    if (B.phase === 'select') {
      if (CMD_KEYS[e.code]) {
        e.preventDefault();
        const btns = el.battlePanel.querySelectorAll('.cmd-btn');
        const idx = CMD_ORDER.indexOf(CMD_KEYS[e.code]);
        if (btns[idx] && !btns[idx].disabled) chooseCommand(CMD_KEYS[e.code]);
        return true;
      }
      if (e.code === 'KeyA' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); autoFill(); return true; }
    } else if (B.phase === 'target') {
      if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); cancelTarget(); return true; }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') { e.preventDefault(); cycleTarget(-1); return true; }
      if (e.code === 'ArrowRight' || e.code === 'ArrowDown') { e.preventDefault(); cycleTarget(1); return true; }
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) chooseTargetAt(B.targetPos); return true; }
      if (e.code.indexOf('Digit') === 0) {
        const num = Number(e.code.slice(5));
        if (num >= 1 && num <= B.targetMode.candidates.length) { e.preventDefault(); chooseTargetAt(num - 1); return true; }
      }
    } else if (B.phase === 'review') {
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) commitRound(); return true; }
      if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); editLast(); return true; }
    } else if (B.phase === 'result') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault(); if (e.repeat) return true;
        if (B.result === 'victory') onVictoryClick();
        else if (B.result === 'defeat') onDefeatClick();
        else onEscapeClick();
        return true;
      }
    } else if (B.phase === 'resolving') {
      if (['Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) { e.preventDefault(); return true; }
    }
    return false;
  }

  /* ── title, new game & continue ─────────────────────────── */
  function refreshTitle() {
    const save = readSave();
    pendingConfirm = false;
    el.titleWarning.classList.add('is-hidden');
    el.btnCancelNew.classList.add('is-hidden');
    if (save) {
      el.btnContinue.classList.remove('is-hidden');
      el.continueDetail.textContent = save.crystalRestored
        ? (save.stage === 'done' ? 'Epilogue · Driftwood Village' : 'Crystal lit · Tell the Elder')
        : (save.stage === 'accepted' ? 'The tower awaits · ' + save.gold + ' gold' : 'South Harbor · Fresh arrival');
      el.btnNewLabel.textContent = 'New Journey';
    } else {
      el.btnContinue.classList.add('is-hidden');
      el.btnNewLabel.textContent = 'Begin the Journey';
    }
  }
  function showTitle() {
    G.title = true; G.scene = 'island'; G.dialogue = null; dlg = null;
    G.battle = false; G.ending = false; G.cutscene = false; G.path = null; G.pendingInteract = false;
    B = null;
    el.dialogue.classList.add('is-hidden'); el.battle.classList.add('is-hidden'); el.ending.classList.add('is-hidden');
    el.title.classList.remove('is-hidden', 'is-leaving');
    refreshTitle();
    updateStageClass();
    cam.ready = false; updateView(0, true);
    clearInputs();
  }
  function hideTitle() {
    el.title.classList.add('is-leaving');
    clearTimeout(titleHideTimer);
    titleHideTimer = setTimeout(function () { if (!G.title) el.title.classList.add('is-hidden'); }, 470);
  }
  function confirmOrStartNew() {
    if (G.title && !el.title.classList.contains('is-leaving')) {
      const save = readSave();
      if (save && !pendingConfirm) {
        pendingConfirm = true;
        el.btnNewLabel.textContent = 'Start Over & Erase Save';
        el.titleWarning.classList.remove('is-hidden');
        el.btnCancelNew.classList.remove('is-hidden');
        return;
      }
    }
    startNewGame();
  }
  function startNewGame() {
    try { localStorage.removeItem(SAVE_KEY); } catch (err) { /* ignore */ }
    pendingConfirm = false;
    profile.stage = 'arrive'; profile.crystalRestored = false; profile.gold = 0; profile.xp = 0; profile.potions = 3; profile.metElder = false;
    G.title = false; G.scene = 'island'; G.ending = false; G.battle = false; G.cutscene = false;
    G.path = null; G.pendingInteract = false; G.dialogue = null; dlg = null;
    placeWalker(walkers.island, 11, 14, 'up'); placeWalker(walkers.room, 6, 8, 'up');
    lastLocation = ''; lastPromptLabel = null; lastPromptBtn = '';
    updateHUD(); updateLocation(); hideTitle(); updateStageClass();
    cam.ready = false; updateView(0, true); updatePrompt();
    clearInputs();
    clearTimeout(introTimer);
    introTimer = setTimeout(function () { if (!G.title) beginIntro(); }, 430);
  }
  function continueGame() {
    const data = readSave();
    if (!data) { refreshTitle(); return; }
    applyProfile(data);
    G.title = false; G.scene = 'island'; G.ending = false; G.battle = false; G.cutscene = false;
    G.path = null; G.pendingInteract = false; G.dialogue = null; dlg = null;
    placeWalker(walkers.island, data.tx, data.ty, data.facing); placeWalker(walkers.room, 6, 8, 'up');
    lastLocation = ''; lastPromptLabel = null; lastPromptBtn = '';
    updateHUD(); updateLocation(); hideTitle(); updateStageClass();
    cam.ready = false; updateView(0, true); updatePrompt();
    clearInputs();
    clearTimeout(introTimer);
    if (data.crystalRestored) toast(data.stage === 'done' ? 'Welcome back to Driftwood' : 'The crystal is lit — tell the Elder', 2600);
    else if (data.stage === 'accepted') toast('The tower awaits to the north', 2400);
    else toast('Welcome back to South Harbor', 2200);
  }

  /* ── input: keyboard, touch, pointer ────────────────────── */
  const KEY_DIRS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
  };
  function clearPadClasses() {
    el.dpadBtns.forEach(function (b) { b.classList.remove('is-pressed'); });
  }
  function clearInputs() {
    keyStack = []; padStack = []; padPtrs.clear(); clearPadClasses();
  }

  window.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code;
    if (code === 'Tab') return;
    if (G.title) {
      if (code === 'Escape' && pendingConfirm) { e.preventDefault(); refreshTitle(); return; }
      if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        e.preventDefault();
        if (readSave()) continueGame(); else startNewGame();
      }
      return;
    }
    if (G.ending) {
      if (code === 'Enter' || code === 'Space' || code === 'KeyE') { e.preventDefault(); if (!e.repeat) closeEndingToIsland(); }
      return;
    }
    if (G.battle) {
      if (handleBattleKey(e)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(code) >= 0) e.preventDefault();
      return;
    }
    if (G.dialogue) {
      if (code === 'Space' || code === 'Enter' || code === 'KeyE') { e.preventDefault(); if (!e.repeat) advanceDialogue(); }
      return;
    }
    if (G.cutscene) return;
    const dir = KEY_DIRS[code];
    if (dir) {
      e.preventDefault();
      if (keyStack.indexOf(dir) < 0) keyStack.push(dir);
      G.path = null; G.pendingInteract = false;
      return;
    }
    if (code === 'KeyE' || code === 'Space' || code === 'Enter') {
      e.preventDefault();
      if (!e.repeat) interact();
    }
  });
  window.addEventListener('keyup', function (e) {
    const dir = KEY_DIRS[e.code];
    if (dir) {
      const i = keyStack.lastIndexOf(dir);
      if (i >= 0) keyStack.splice(i, 1);
    }
  });

  el.dpadBtns.forEach(function (btn) {
    const dir = btn.dataset.dir;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (G.title || G.ending || G.battle || G.dialogue || G.cutscene) return;
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      padPtrs.set(e.pointerId, dir);
      const old = padStack.indexOf(dir);
      if (old >= 0) padStack.splice(old, 1);
      padStack.push(dir);
      btn.classList.add('is-pressed');
      G.path = null; G.pendingInteract = false;
    });
    function release(e) {
      const held = padPtrs.get(e.pointerId);
      if (held === undefined) return;
      padPtrs.delete(e.pointerId);
      if (held === dir) {
        const i = padStack.lastIndexOf(dir);
        if (i >= 0) padStack.splice(i, 1);
        btn.classList.remove('is-pressed');
      }
    }
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  });

  el.canvas.addEventListener('click', function (e) {
    if (G.title || G.ending || G.battle || G.dialogue || G.cutscene) return;
    const rect = el.canvas.getBoundingClientRect();
    const p = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    if (G.scene === 'island') handleIslandTap(p.x, p.y); else handleRoomTap(p.x, p.y);
  });
  el.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  el.btnNew.addEventListener('click', confirmOrStartNew);
  el.btnContinue.addEventListener('click', continueGame);
  el.btnCancelNew.addEventListener('click', refreshTitle);
  el.btnEndingReturn.addEventListener('click', closeEndingToIsland);
  el.prompt.addEventListener('click', interact);
  el.btnAction.addEventListener('click', interact);
  el.dialogue.addEventListener('click', function () { if (dlg) advanceDialogue(); });

  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { clearInputs(); writeSave(); }
  });
  window.addEventListener('pagehide', function () { writeSave(); });
  window.addEventListener('resize', resizeCanvas);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeCanvas);

  /* ── main loop & boot ───────────────────────────────────── */
  let lastFrame = 0, elapsed = 0;
  function frame(now) {
    if (!lastFrame) lastFrame = now;
    let dt = (now - lastFrame) / 1000; lastFrame = now;
    if (dt > 0.08) dt = 0.08; if (dt < 0) dt = 0;
    elapsed += dt;
    if (dlg) updateDialogue(dt);
    if (!G.title && !G.battle && !G.ending) updateExploration(dt);
    updateView(dt, false);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (G.scene === 'tower' && !G.title) renderRoom(elapsed); else renderIsland(elapsed);
    if (!G.title && !G.battle && !G.ending && G.scene === 'island') updateLocation();
    updatePrompt();
    requestAnimationFrame(frame);
  }

  function init() {
    updateHUD();
    buildCaches(); buildFoam();
    resizeCanvas();
    showTitle();
    updatePrompt();
    requestAnimationFrame(frame);
  }
  init();
})();
