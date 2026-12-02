// Playtest bots. They follow the game's own control limits: aim snaps to the
// 8 directions a keyboard player can face, and they obey the same cooldowns.
import { distField, nextStep, nearestWalkable, lineOfSight, cellOf } from './nav.mjs';
import { inHazard } from './sim.mjs';

const BULLET_SPEED = 9;
const snap8 = (a) => Math.round(a / (Math.PI / 4)) * (Math.PI / 4);

// styles: rusher = chase nearest enemy; skirmisher = keep mid range + grab power-ups; camper = hold cover, shoot on sight
export const STYLES = ['rusher', 'skirmisher', 'camper'];

export function makeBrain(style, rand) {
  return { style, rand, target: null, field: null, fieldFor: null, repath: 0, wander: null };
}

function fieldTo(brain, g, x, y, key) {
  if (brain.fieldFor !== key || brain.repath <= 0) {
    brain.field = distField(g, nearestWalkable(g, x, y)); brain.fieldFor = key; brain.repath = 20;
  }
  return brain.field;
}

export function think(brain, me, m, g) {
  thinkRaw(brain, me, m, g);
  // Don't step into fire from outside it (paths already avoid it; this covers sidesteps and back-offs).
  const k = me.keys, a = m.arena;
  if (!me.alive || !a.hazards?.length || inHazard(a, me.x, me.y, 'fire')) return;
  const dx = (k.right ? 1 : 0) - (k.left ? 1 : 0), dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
  if ((dx || dy) && inHazard(a, me.x + dx * 22, me.y + dy * 22, 'fire')) k.up = k.down = k.left = k.right = k.dash = false;
}

function thinkRaw(brain, me, m, g) {
  const k = me.keys; k.up = k.down = k.left = k.right = k.shoot = k.dash = false; k.aim = undefined;
  if (!me.alive) return;
  brain.repath--;
  const R = m.arena.rules, range = (me.longbowTimer > 0 ? 110 : R.bulletLife) * BULLET_SPEED;
  const foes = m.players.filter((p) => p !== me && p.alive);
  let foe = null, best = Infinity;
  for (const f of foes) { const d = Math.hypot(f.x - me.x, f.y - me.y); if (d < best) { best = d; foe = f; } }

  // Shoot if a foe is in range, in line of sight, and lines up with one of the 8 aim directions.
  if (foe && best < range * 0.95 && lineOfSight(m.arena, me.x, me.y, foe.x, foe.y)) {
    const ang = Math.atan2(foe.y - me.y, foe.x - me.x), s = snap8(ang);
    const miss = Math.abs(Math.sin(ang - s)) * best; // perpendicular miss distance
    if (miss < 18) { k.aim = s; k.shoot = brain.rand() < 0.85; }
  }

  // Movement goal by style.
  let goal = null;
  const pu = m.powerups.length ? m.powerups.reduce((a, b) => (Math.hypot(a.x - me.x, a.y - me.y) < Math.hypot(b.x - me.x, b.y - me.y) ? a : b)) : null;
  if (brain.style === 'rusher') goal = foe;
  else if (brain.style === 'skirmisher') goal = pu && Math.hypot(pu.x - me.x, pu.y - me.y) < 300 ? pu : foe && best > range * 0.7 ? foe : null;
  else if (brain.style === 'camper') goal = me.hp <= 2 && pu ? pu : foe && best > range * 1.6 ? foe : null;
  if (!goal) { // drift randomly so nobody stands still forever
    if (!brain.wander || brain.rand() < 0.01) brain.wander = { x: 60 + brain.rand() * 840, y: 60 + brain.rand() * 520 };
    goal = brain.wander;
  }
  if (k.shoot && brain.style !== 'rusher') return; // non-rushers plant and shoot
  if (foe && best < 90) { // too close: javelins spawn past the target, so back off along the 8-way grid
    const away = snap8(Math.atan2(me.y - foe.y, me.x - foe.x) + (brain.rand() < 0.5 ? 0.6 : -0.6));
    const ax = Math.cos(away), ay = Math.sin(away);
    k.right = ax > 0.3; k.left = ax < -0.3; k.down = ay > 0.3; k.up = ay < -0.3;
    return;
  }
  if (k.shoot && best < range * 0.6) return; // rusher in comfortable range: hold and throw
  if (foe && !k.shoot && best < range * 0.9 && lineOfSight(m.arena, me.x, me.y, foe.x, foe.y)) {
    // in range but not lined up on an 8-way axis: sidestep onto the foe's row or column
    const dx = foe.x - me.x, dy = foe.y - me.y;
    if (Math.abs(dx) < Math.abs(dy)) { k.right = dx > 3; k.left = dx < -3; } else { k.down = dy > 3; k.up = dy < -3; }
    if (k.right || k.left || k.up || k.down) return;
  }
  const [gc, gr] = cellOf(goal.x, goal.y);
  const wp = nextStep(g, fieldTo(brain, g, goal.x, goal.y, gc + ',' + gr), me.x, me.y);
  if (!wp) return;
  const dx = wp.x - me.x, dy = wp.y - me.y;
  k.right = dx > 2; k.left = dx < -2; k.down = dy > 2; k.up = dy < -2;
  if (brain.style === 'rusher' && foe && best > 220 && brain.rand() < 0.02) k.dash = true;
}
