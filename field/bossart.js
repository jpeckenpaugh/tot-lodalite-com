/* Tower of Tides — BossArt
   Classic script. Exposes window.BossArt.

   BossArt.draw(ctx, id, x, y, pose, t, presentation, form, death, hp)
     Thin compatibility wrapper around window.SpriteRig.draw.
     (x, y) is the feet pixel position. presentation is accepted for legacy
     callers only: presentation.scale never enlarges the native artwork.
     form is 1..3; death is null while alive or 0..1 defeat progress; the
     trailing hp is an optional 0..1 health ratio (default 1) used for damage
     stages. Returns true when SpriteRig handled the enemy, false otherwise.
*/
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  function knownEnemy(id) {
    if (id === 'warden' || id === 'tidekeeper') return true;
    var book = root && root.Book;
    var catalog = book && book.catalog;
    var enemies = catalog && catalog.enemies;
    if (enemies && Object.prototype.hasOwnProperty.call(enemies, id)) return true;
    var aliases = catalog && catalog.enemyAliases;
    if (aliases && typeof aliases[id] === 'string' &&
        enemies && Object.prototype.hasOwnProperty.call(enemies, aliases[id])) return true;
    return false;
  }

  function drawBoss(ctx, id, x, y, pose, t, presentation, form, death, hp) {
    if (!ctx || id === null || id === undefined || id === '') return false;
    id = String(id);
    var rig = root && root.SpriteRig;
    if (!rig || typeof rig.draw !== 'function') return false;
    var handled = typeof rig.hasSprite === 'function' ? !!rig.hasSprite(id) : knownEnemy(id);
    if (!handled) return false;
    var health = (hp === undefined || hp === null) ? 1 : hp;
    /* presentation is intentionally unused: native art is never scaled. */
    rig.draw(ctx, id, x, y, pose, t, health, form, death);
    return true;
  }

  var BossArt = { draw: drawBoss };
  if (root) root.BossArt = BossArt;
  if (typeof module !== 'undefined' && module.exports) module.exports = BossArt;
})();
