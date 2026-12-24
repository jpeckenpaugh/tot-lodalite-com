/* Tower of Tides — original hand-pixeled canvas sprites.
   window.Art.draw(ctx, id, x, y, size) paints one square sprite at (x, y).
   Terrain tiles (grass, water, path, dock, stone) are opaque;
   every character, creature and structure has a transparent background. */
(function () {
  'use strict';

  var sprites = Object.create(null);
  var IDS = ['warrior', 'monk', 'mage', 'archer', 'elder', 'slime', 'bat',
    'sentry', 'tower', 'crystal', 'house', 'tree', 'grass', 'water', 'path',
    'dock', 'stone'];

  function put(id, p, r) { sprites[id] = { p: p, r: r }; }

  /* ---------- terrain tiles (opaque, 16 x 16) ---------- */
  put('grass', {
    g: '#4da35a', G: '#67b967', l: '#8bd66c', d: '#3a8650', t: '#2f7048',
    y: '#ffd75e', o: '#ff9a4d', w: '#fff2c8', b: '#6cc4ff', c: '#ffe37a'
  }, [
    'gglggggdggggGggg',
    'glGggggddggGGggd',
    'gGGggdggdgglGggd',
    'gggggddgggglggdd',
    'ggdgggggggggggdg',
    'gddggGggggdgggtg',
    'gggglGggggddgGgg',
    'ggggggdgggggggGg',
    'ggdggggggwgggggg',
    'gddggggggwyggdgg',
    'gggggggggwwggddg',
    'ggggdggggggggggg',
    'gGggddggbgggGggg',
    'GGgggdggbcgglGdg',
    'ggggggggbbgggddg',
    'ggdggggggggggggg'
  ]);

  put('water', {
    w: '#1f76ad', W: '#2f8fc4', l: '#5cbfe3', h: '#b5effb', d: '#175d8f',
    t: '#114a75', f: '#8bd9ef'
  }, [
    'wwwwwwwWwwwwwwww',
    'wwWwwwwWwwwwWwww',
    'wWlWwwwllwwWlWww',
    'wwlWwwwwwwwwlWww',
    'wwwwwwwdwwwwwwwd',
    'wdwwwwwwwwwwwwww',
    'wwwwWwwwwwwWwwww',
    'wwwWlWwwwwwWlWww',
    'wwwllWwwwwwllWww',
    'wwwwwwwwdwwwwwww',
    'wwwwwwwdwwwwwdww',
    'wwWwwwwwwwwwWwww',
    'wWlWwwwwwwWlWwww',
    'wwlWwwwwwWllWwww',
    'wwwwwwwwwwwwwwww',
    'dwwwwwwwwdwwwwww'
  ]);

  put('path', {
    p: '#bb8a57', P: '#d2a56d', l: '#e3bd86', d: '#946744', D: '#714b33',
    s: '#d9c493', S: '#a89066', g: '#6fa35a', G: '#8dc26c', t: '#5a3c2a'
  }, [
    'pppPppppdppppppP',
    'pPpppdpppppSpppp',
    'ppppDpppPppppdpp',
    'pdppppPpplpppDpp',
    'pppPpppppppPpppp',
    'pppppdppdpppppPp',
    'pPppDppppppSpppp',
    'ppppppPppppDppdp',
    'ppdpppppplpppppp',
    'ppppPppdpppPpppp',
    'pSppppppppDpppdp',
    'ppppdppPpppppppp',
    'ppPpppppppplppPp',
    'pppppDppppppdppp',
    'pdppppppSppppppp',
    'ppppPppppppPppdp'
  ]);

  put('dock', {
    l: '#d9a36a', W: '#bd8350', w: '#96623c', d: '#6b442b', D: '#4a2c1c',
    n: '#efd9a9', a: '#1b5573', b: '#2f8bb0'
  }, [
    'llllllllllllllll',
    'WnWWwwwwWnWWwwww',
    'wwdwwwwwwwwdwwww',
    'aaaaaaaaaaaaaaaa',
    'llllllllllllllll',
    'WWwwwwnWWwwwwwnW',
    'wwwwdwwwwwwwwdww',
    'bbabbbbaabbabbba',
    'llllllllllllllll',
    'WnWWwwwwWnWWwwww',
    'wwdwwwwwwwwdwwww',
    'aaaaaaaaaaaaaaaa',
    'llllllllllllllll',
    'WWwwwnWWWWwwwnWW',
    'wwwwdwwwwwwwwdww',
    'aabbbbaabbbbaabb'
  ]);

  put('stone', {
    d: '#4d5866', s: '#8e99a6', S: '#b4bfca', l: '#dbe3e8', D: '#707c8b',
    c: '#525e6c', g: '#6f9c62', G: '#96c47a', t: '#4c7c53'
  }, [
    'dgGddddddddddddd',
    'gGSSSllDdSSlSSSD',
    'gSSSSSSDdSlSSSSD',
    'dSSSDSSDdSSSScSD',
    'dSlSSSSDdSSSScSD',
    'dSSSSSlDdSScSSSD',
    'dDSSSSSDdSlSSSSD',
    'ddDDDDDdddDDDDDd',
    'dddddddddddddddd',
    'dGgSSlSDdSSSSSlD',
    'dGSSSSSDdSSSSSSD',
    'dSScSSSDdSScSSSD',
    'dSSSSSSDdSSScSSD',
    'dSlSSSSDdSSSSSSD',
    'dSSSSSSDdSSSlSSD',
    'dDDDDDDddDDDDDDd'
  ]);

  /* ---------- heroes (transparent, 20 x 20) ---------- */
  put('warrior', {
    R: '#d83b32', r: '#9c2430', O: '#ff7a4d', S: '#f6cb9d', s: '#cf936b',
    H: '#5b3526', A: '#e6edf4', a: '#a4b2c2', D: '#5e6d82', Y: '#ffd25a',
    y: '#b9822f', W: '#fff6dc', E: '#3ba4bd', B: '#7b4a2e', b: '#45281d'
  }, [
    '..................W.',
    '..................WA',
    '......ORRRRRrr....WA',
    '.....AAAYYYYAAA...WA',
    '.....AaAAaaaaAD...AW',
    '....DAAaSSSSaAAD..WA',
    '....DAASHSSHSAAD..AW',
    '....DAASsSSsSAAD..WA',
    '....DDAASsssAADD..AW',
    '.......DDSSDD.....WA',
    '..AaADDRRRRRRDAaD.WA',
    '.YYYY.RRROORRDAaD.AW',
    'yYEEYyRRRRRRrDDaYYYY',
    'yERREyrRROORrDDaBbBb',
    'yERREyDYYYYYYD..BbBb',
    '.yyyy.DrRRRRrD....YY',
    '......Bbb..Bbb......',
    '......BBB..BBB......',
    '.....bBBb..bBBb.....',
    '.....bbbb..bbbb.....'
  ]);

  put('monk', {
    G: '#4fae62', g: '#2f7d4c', d: '#1e5a3e', l: '#8fe08a', S: '#f6cb9f',
    s: '#d2956e', H: '#5a3526', h: '#35201b', A: '#fff2d0', a: '#d9c18f',
    Y: '#ffd35a', W: '#fffbe8', C: '#a8f7e0', c: '#4fd3b0', B: '#8a5a36',
    b: '#4f2e20'
  }, [
    '........HHHH........',
    '.......HHYYHH....W..',
    '......HHHHHHHH..WCW.',
    '.....HHHHHHHHHH.CcC.',
    '.....HHSSSSSSHH.CcC.',
    '.....HHSSSSSSHH..c..',
    '.....HHSHSSHSHH..B..',
    '.....HHSSssSSHH..B..',
    '......HHSSSSHH...B..',
    '........SsSS.....B..',
    '....dGGGGllGGGGd.B..',
    '..gGdGGgllllGGgdgB..',
    '..dGlGGgllllGGgldB..',
    '..dGlGGgllllGGgdSBb.',
    '..dGgaAAAAAAaggd.Bb.',
    '....dGGgAAAAgGGd.Bb.',
    '...dGGggAAAAggGGdBb.',
    '..dGGgAAaaAAgGGGdBb.',
    '.....dBBd..dBBd.....',
    '.....bbbb..bbbb.....'
  ]);

  put('mage', {
    P: '#8f55e0', p: '#5f31a8', d: '#3a1c70', l: '#c89bff', G: '#6f3fc4',
    Y: '#ffd45a', y: '#b8842e', S: '#f7cfa4', s: '#d29a72', E: '#2a1838',
    W: '#f4f0ff', w: '#c7bfe0', C: '#9ff6ff', c: '#54b9ff', B: '#8a5838',
    b: '#4b2c20', T: '#2c1f38'
  }, [
    '.............PPp....',
    '.W.........PlPPp....',
    'WCW......PPlPPPP....',
    'CcC.....PPlPPPPPp...',
    'CcC....PPlPPPPPPpp..',
    '.c..dPPPPPlPPPPPPpp.',
    '..B..WWdSSSSSSdWW...',
    '..B..WdSSESSESSdW...',
    '..B..WwSSSSSSSSwW...',
    '..B..WWwSSssSSwWW...',
    '..B..dPPWWWWWWWWPPd.',
    '..B..dPPpWWWWWWpPPd.',
    '..B.dPPPpWWWWWWpPPd.',
    '.SB.dGPPpPWWWWPpPPd.',
    '..B.dGPPppYYYYppPPpd',
    '..b.dGPPPppYYppPPPpd',
    '..b.dGGPPPppppPPPPpd',
    '..b.dGPPPppYYppPPPPd',
    '......dbbd...dbbd...',
    '......bbbb...bbbb...'
  ]);

  put('archer', {
    O: '#ffe08a', Y: '#ffcc4d', y: '#c78a2b', R: '#e0573f', r: '#9e2f2f',
    G: '#4c9a5a', g: '#2f6b45', l: '#7cc66b', S: '#f6c79b', s: '#d0936a',
    H: '#9c4f2a', B: '#8a5a36', b: '#4f2e20', A: '#f3ead0', T: '#2c1f1a'
  }, [
    '.............ORr....',
    '...........ORRRr....',
    '...BA....yYYOYYy....',
    '..bBA...yYYOOYYYy...',
    '..BBA..yyYYOYYYYYy..',
    '.bB.A.HHySSSSSSyHH..',
    '.BB.A..HHSHSSHSHH...',
    'bB..A..HHSSssSSHH...',
    'bB..A...HHSSSSHH....',
    'bBS.A.....SSSS......',
    'bBS.A.gGGGGYYGGGGg..',
    'bBS.A.gGGlGYYGlGGGg.',
    'bB..A.gGGgGYYGgGGg..',
    '.BB.A.gGGgYYYYGGGg..',
    '.bB.A.gGGgGGGGgGGg..',
    '..BBA...BBB..BBB....',
    '..bBA...GgG..GgG....',
    '...BA...bBB..bBB....',
    '.......bBBB..bBBB...',
    '.......TTTT..TTTT...'
  ]);

  put('elder', {
    S: '#f2c59a', s: '#c98e67', W: '#f4f1e8', w: '#c9c5be', B: '#3c92a0',
    b: '#256b7d', d: '#174a5e', l: '#6fc1bd', A: '#f2e3bc', a: '#cdb98b',
    Y: '#ffd05a', y: '#b57f2c', H: '#8a5a36', h: '#4f3020', T: '#3b251c',
    E: '#2e1d18'
  }, [
    '........SSSS........',
    '.....WWSSSSSS....HH.',
    '.....WSSSSSSSSW.H..H',
    '.....WSSSSSSSSW.H.H.',
    '.....WWSESSESWW..HH.',
    '....WWSSssssSSWW.Hh.',
    '....WWWSSSSSSWWW.Hh.',
    '....WWWWssssWWWW.Hh.',
    '....WWWWWWWWWWWW.Hh.',
    '..dBBbWWWWWWWWbBBHh.',
    '...dBbbWWWWWWbBb.Hh.',
    '...dBbWWWWWWWbBb.Hh.',
    '...dBBbWWWWWbBBb.Hh.',
    '...dBYYWWWWYYBBb.Hh.',
    '..dBbBYYYYYYYbBBbHh.',
    '..dBBbYYYYYbBBbdSHh.',
    '..dBBbYYaaYYbBBd.Hh.',
    '.dBbbAaaAAaaAbbBBHh.',
    '.....dTTd...dTTd.hh.',
    '.....TTTT...TTTT....'
  ]);

  /* ---------- creatures & constructs (transparent, 20 x 20) ---------- */
  put('slime', {
    o: '#1d4d3e', d: '#2f9753', g: '#57c95c', G: '#8be86a', l: '#d6ff9c',
    w: '#ffffff', E: '#122c26', m: '#7c2f55', P: '#ff9aa0'
  }, [
    '....................',
    '....................',
    '....................',
    '....................',
    '........oooo........',
    '.......oGGggo.......',
    '......oGllGGgo......',
    '.....oGlllGGggo.....',
    '....oGlllllGGggo....',
    '...oGlllllwGGggggo..',
    '..oGlllllwGGggggggo.',
    '..oGllllllGGggggggo.',
    '.oGllllllGGgggggggo.',
    '.oGlllllEwlGGlEwggo.',
    '.oGllPPEEllGGlEEPPo.',
    '..oGllGGllllllGGgo..',
    '..oGlllllmmllllggo..',
    '..oGGggggggggggggo..',
    '...oGgggggggggggo...',
    '....oooooooooooo....'
  ]);

  put('bat', {
    o: '#231639', P: '#7b4fc4', p: '#4b2f89', d: '#33205f', l: '#b48af0',
    B: '#5d3f9c', b: '#34215c', f: '#7a57b8', E: '#ffe15c', e: '#ff9e3d',
    W: '#fff6e0'
  }, [
    '....................',
    '.....oo......oo.....',
    '....oPPo....oPPo....',
    '...oPPPo....oPPPo...',
    '..oPPPoobbbbooPPPo..',
    'oPP.oPoobbbbooPo.PPo',
    '.oPPPooBBbbBBooPPPo.',
    'oPPPPPoBEbbEBoPPPPPo',
    'oPlPPPoBebbeBoPPPlPo',
    'oPdPPPoBfWWfBoPPPdPo',
    'oPdPPdPbWffWbPdPPdPo',
    'oPdPpdPbffffbPdpPdPo',
    'oPPpdPdbffffbdPdpPPo',
    '..dPPdobfbbfbodPPd..',
    '.....oPobffboPo.....',
    '.......oP..Po.......',
    '....................',
    '....................',
    '....................',
    '....................'
  ]);

  put('sentry', {
    o: '#1b222e', D: '#4a5668', S: '#7d8a9c', A: '#b8c4d2', T: '#2a303c',
    b: '#7a4a24', B: '#b87832', Y: '#f0b24c', C: '#6ff5ff', e: '#2ca9d8',
    O: '#ff7a3a'
  }, [
    '....oo........oo....',
    '...oYBo......oBYo...',
    '..oBBooDDDDDDooBBo..',
    '.oYBBoSDDDDDDSoBBYo.',
    '..oYBoSAAAAAASoBYo..',
    '..oBoDSSSSSSSSDoBo..',
    '..oDoDSSCCCCSSDoDo..',
    '..oDoDDCCeeCCDDoDo..',
    '..oDoDSSDDDDSSDoDo..',
    'oYYBBSDDSSSSDDSBBYYo',
    'oYYBBoDSSSSSSDoBBYYo',
    'oYBBSoDSCOOCSDoSBBYo',
    'oYBbToDSSOOSSDoTbBYo',
    'oDBbToDDSYYSDDoTbBDo',
    'oBTSSoDDYYYYDDoSSTBo',
    '.oBDDoDDDTTDDDoDDBo.',
    '....oDDTo..oTDDo....',
    '....oDSSo..oSSDo....',
    '...oDTTTo..oTTTDo...',
    '...oTTTTo..oTTTTo...'
  ]);

  /* ---------- island structures (transparent, 20 x 20) ---------- */
  put('tower', {
    o: '#162231', d: '#33475e', s: '#4f6882', S: '#7892aa', l: '#b4cbd9',
    R: '#1b3f56', r: '#2a6278', t: '#428a98', T: '#7ac9c2', y: '#a9742c',
    Y: '#f0be55', v: '#6d47c9', V: '#b389ff', W: '#fff4c2', B: '#6b4128',
    b: '#3c251b'
  }, [
    '.........YY.........',
    '....yY...YY...Yy....',
    '....YY..yYYy..YY....',
    '...yYYoyYYYYyoYYy...',
    '.......rTtTtr.......',
    '.....rTtTttrrtR.....',
    '....rTttTttrrttR....',
    '...rTttTttrrttrrR...',
    '.yRRrttTttrrttrrRRy.',
    '..ySSdSSdSSdSSdSSy..',
    '...dsSSssssssssSd...',
    '...dSssdovvodssSd...',
    '...dSdsdoVWodsdSd...',
    '...dsSsdovvoddsSd...',
    '...dsssdSSSSdsssd...',
    '...dSSdSSSsSSdSSd...',
    '...dSsdoyYYyodSsd...',
    '...dsSoBbBBbBoSsd...',
    '...dsdoBbYYbBodSd...',
    '..dSSsdBbbbBdssSSd..'
  ]);

  put('crystal', {
    o: '#12384c', d: '#145f86', b: '#1f8fbc', C: '#3fd0ea', c: '#8cf2ff',
    W: '#ffffff', P: '#cf9bff', y: '#a9742c', g: '#e0a83e', Y: '#ffe08a'
  }, [
    '....W..........W....',
    '.........cW.........',
    '..W.....cCCd.....W..',
    '......dcCCCCbd......',
    '.....dcCcCCCCbd.....',
    '.W..dccCCWCCCCbd..W.',
    '....dcCCWCCCbbbd....',
    '....dcCWCCCCbbPd....',
    '...dccCWCCCCbPPbd...',
    '...dccCWCCCCbbPbd...',
    '....dcCWCCCCbbbd....',
    '....dccCWCCCbbbd....',
    '.....dccCWCCbbd.....',
    '..W..dcCcWCCbbd..W..',
    '......dccCWbbd......',
    '.......dcCbbd.......',
    '........dCbd........',
    '.......yYggYy.......',
    '......oYggggYo......',
    '.....oyYggggYyo.....'
  ]);

  put('house', {
    o: '#2b1b1a', R: '#a13e2f', r: '#7e2d27', O: '#db6843', T: '#f4a35e',
    B: '#5a3524', b: '#3a2219', W: '#f3e3c2', s: '#d6bf98', D: '#1f5f6e',
    d: '#2f8f99', C: '#6fc9c4', Y: '#ffd35a', L: '#ffe28a', E: '#4a2a20',
    g: '#4f9a5a', G: '#86cc6f', P: '#ff8fa8', k: '#8b7560', c: '#b59e82',
    m: '#f4f2ea', M: '#d8d6d0'
  }, [
    '...............mMM..',
    '...............cMc..',
    '.....oRRrrrRo..ckc..',
    '....oRRrOTTrrrockc..',
    '...oRRrOTTrrrRrro...',
    '..oRRrrOTTrrrRrrro..',
    '.oRRrrrOTTrrrRrrrro.',
    'oRRrrrrOTTrrrrRrrrro',
    '..bBBBBBBBBBBBBBBb..',
    '..BWWWWWWWWWWWWWWB..',
    '..BWWbWWWWWWbWWWWB..',
    '..BWbWWWWWWELLLEWB..',
    '..BWbWWWWWWELELEWB..',
    '..BWWoDdDoWELELEWB..',
    '..BWWoDCdoWELLLEWB..',
    '..BWWoDCdoWgGPGgGB..',
    '..BWWoDCYoWWbBbWWB..',
    '..BWWoDdDoWWWWWWWB..',
    '..kccoDdDocccccccck.',
    '....................'
  ]);

  put('tree', {
    o: '#12382c', d: '#1b5740', g: '#2d8050', G: '#52b158', l: '#a5e36c',
    t: '#4e2f22', T: '#80502f', h: '#b27c4b', r: '#3a211a', P: '#ff9ab5',
    Y: '#ffd95a'
  }, [
    '......oooooooo......',
    '....ooGGGllGGgoo....',
    '..ooGGGlllllGGGgoo..',
    '.oGGGllllllGGGGgggo.',
    'oGGGlllllGGGGGggggdo',
    'oGGllPllGGGGGGggggdo',
    'oGlllllGGYGGGgggggdo',
    'oGGllllGGGGGggggggdo',
    '.oGGlllGGGGggggggdo.',
    '.oGGllPlGGGGgggggdo.',
    '..oGGllGGGYgggggdo..',
    '..oGGlllGGGgggggdo..',
    '..oGGllGtThtGgggdo..',
    '..ooGGdotThtogGdoo..',
    '....dGtTThhTtGgd....',
    '.....rTtThhTtTr.....',
    '......rTThhTTr......',
    '....rTTtThhTtTTr....',
    '...rTTTtThtTtTTTr...',
    '...rTThTr..rThTTr...'
  ]);

  function draw(ctx, id, x, y, size) {
    var s = sprites[id];
    if (!s || !ctx || typeof ctx.fillRect !== 'function') return false;
    x = Number(x) || 0;
    y = Number(y) || 0;
    size = Number(size) || 0;
    if (size <= 0) return false;
    var rows = s.r, h = rows.length, w = rows[0].length;
    var pw = size / w, ph = size / h;
    for (var j = 0; j < h; j++) {
      var row = rows[j], i = 0;
      while (i < w) {
        var ch = row.charAt(i), col = s.p[ch];
        if (!col) { i++; continue; }
        var k = i + 1;
        while (k < w && row.charAt(k) === ch) k++;
        ctx.fillStyle = col;
        ctx.fillRect(x + i * pw, y + j * ph, (k - i) * pw, ph);
        i = k;
      }
    }
    return true;
  }

  window.Art = { draw: draw, ids: IDS.slice() };
})();

