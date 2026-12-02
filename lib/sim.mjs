// The game's rules engine. One step() is one tick (60 per second). The playable
// page (play/index.html) and the headless playtester both run this same code,
// so what the bots measure is exactly what players get.
import { W, H, P_RADIUS } from './arena.mjs';

const FIRE_TICK = 40; // standing in fire costs 1 hp every 40 ticks (shield blocks it)
const BULLET_SPEED = 9, BULLET_LIFE_LONG = 110, SHIELD_DUR = 300, FURY_DUR = 300, LONGBOW_DUR = 300;
const FURY_SPEED = 5.0, DASH_SPEED = 11, DASH_FRAMES = 9, DASH_CD = 150, INVULN_T = 90;
export const TICKS_PER_SEC = 60;

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const circleVsRect = (cx, cy, r, o) => { const nx = Math.max(o.x, Math.min(cx, o.x + o.w)), ny = Math.max(o.y, Math.min(cy, o.y + o.h)); return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r; };
export const obsBlock = (arena, x, y, r) => arena.obstacles.some((o) => circleVsRect(x, y, r, o));
export const inBounds = (x, y, r) => x - r > 0 && x + r < W && y - r > 0 && y + r < H;
export const pointInWall = (arena, x, y) => arena.obstacles.some((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h);
// Hazards: water (ponds, deep water) blocks walking but not javelins; fire can be walked through but burns.
export const hazardTouch = (arena, x, y, r, type) => (arena.hazards || []).some((h) => h.type === type && circleVsRect(x, y, r, h));
export const inHazard = (arena, x, y, type) => (arena.hazards || []).some((h) => h.type === type && x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h);
export const moveBlock = (arena, x, y, r) => obsBlock(arena, x, y, r) || hazardTouch(arena, x, y, r, 'water');

export function makeMatch(arena, nPlayers, seed = 1, spawnOrder) {
  const order = spawnOrder || [...Array(nPlayers).keys()];
  const players = order.slice(0, nPlayers).map((slot, i) => {
    const sp = arena.spawns[slot % arena.spawns.length];
    return {
      id: i + 1, slot, x: sp.x, y: sp.y, startX: sp.x, startY: sp.y, angle: sp.x > W / 2 ? Math.PI : 0,
      hp: arena.rules.maxHp, score: 0, shootCD: 0, alive: true, respawnTimer: 0,
      shieldTimer: 0, furyTimer: 0, longbowTimer: 0, invulnTimer: 0, burn: 0, dashCD: 0, dashTimer: 0, dashVx: 0, dashVy: 0,
      keys: { up: false, down: false, left: false, right: false, shoot: false, dash: false },
      stats: { shots: 0, hits: 0, wallHits: 0, pickups: 0, deaths: 0 },
    };
  });
  return { arena, players, bullets: [], powerups: [], status: 'playing', winner: null, puSpawnTimer: 120, tick: 0, rand: rng(seed), puId: 0 };
}

/** Advance one tick. Returns event list (same event names as the game). */
export function step(m) {
  const { arena } = m, R = arena.rules, ev = [];
  m.tick++;
  if (m.status !== 'playing') return ev;
  if (m.powerups.length < 3 && arena.powerups.length && arena.altars.length && --m.puSpawnTimer <= 0) {
    m.puSpawnTimer = 360;
    const occ = new Set(m.powerups.map((p) => p.x + ',' + p.y));
    const free = arena.altars.filter((a) => !occ.has(a.x + ',' + a.y));
    if (free.length) {
      const a = free[Math.floor(m.rand() * free.length)];
      m.powerups.push({ id: ++m.puId, x: a.x, y: a.y, type: arena.powerups[Math.floor(m.rand() * arena.powerups.length)] });
    }
  }
  for (const p of m.players) {
    if (!p.alive) {
      if (--p.respawnTimer <= 0) { Object.assign(p, { alive: true, hp: R.maxHp, x: p.startX, y: p.startY, shieldTimer: 0, furyTimer: 0, longbowTimer: 0, invulnTimer: INVULN_T }); ev.push({ t: 'respawn', id: p.id }); }
      continue;
    }
    for (const k of ['shootCD', 'shieldTimer', 'furyTimer', 'longbowTimer', 'invulnTimer', 'dashCD']) if (p[k] > 0) p[k]--;
    const k = p.keys;
    let dx = (k.right ? 1 : 0) - (k.left ? 1 : 0), dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
    if (k.dash && p.dashCD === 0 && p.dashTimer === 0) {
      let ang = p.angle; if (dx || dy) ang = Math.atan2(dy, dx);
      p.dashTimer = DASH_FRAMES; p.dashCD = DASH_CD; p.dashVx = Math.cos(ang) * DASH_SPEED; p.dashVy = Math.sin(ang) * DASH_SPEED; p.angle = ang;
    }
    if (p.dashTimer > 0) { p.dashTimer--; dx = p.dashVx; dy = p.dashVy; }
    else if (dx || dy) { const len = Math.hypot(dx, dy), spd = p.furyTimer > 0 ? FURY_SPEED : R.playerSpeed; dx = dx / len * spd; dy = dy / len * spd; if (typeof k.aim !== 'number') p.angle = Math.atan2(dy, dx); }
    if (typeof k.aim === 'number') p.angle = k.aim; // bots aim independently of movement
    const nx = p.x + dx; if (inBounds(nx, p.y, P_RADIUS) && !moveBlock(arena, nx, p.y, P_RADIUS + 1)) p.x = nx;
    const ny = p.y + dy; if (inBounds(p.x, ny, P_RADIUS) && !moveBlock(arena, p.x, ny, P_RADIUS + 1)) p.y = ny;
    if (inHazard(arena, p.x, p.y, 'fire')) {
      if (++p.burn % FIRE_TICK === 0 && p.shieldTimer === 0 && p.invulnTimer === 0 && --p.hp <= 0) {
        p.alive = false; p.respawnTimer = R.respawn; p.stats.deaths++; // nobody scores a fire death
        ev.push({ t: 'death', killer: null, victim: p.id, cause: 'fire' });
        continue;
      }
    } else p.burn = 0;
    if (k.shoot && p.shootCD === 0) {
      p.shootCD = p.furyTimer > 0 ? Math.max(5, Math.round(R.shootCd / 2)) : R.shootCd; p.invulnTimer = 0; p.stats.shots++;
      const bx = p.x + Math.cos(p.angle) * (P_RADIUS + 7), by = p.y + Math.sin(p.angle) * (P_RADIUS + 7);
      m.bullets.push({ x: bx, y: by, vx: Math.cos(p.angle) * BULLET_SPEED, vy: Math.sin(p.angle) * BULLET_SPEED, ownerId: p.id, life: p.longbowTimer > 0 ? BULLET_LIFE_LONG : R.bulletLife });
    }
    for (let i = m.powerups.length - 1; i >= 0; i--) {
      const pu = m.powerups[i];
      if (Math.hypot(p.x - pu.x, p.y - pu.y) < P_RADIUS + 20) {
        if (pu.type === 'aegis') p.shieldTimer = SHIELD_DUR; if (pu.type === 'ares') p.furyTimer = FURY_DUR;
        if (pu.type === 'ambrosia') p.hp = Math.min(R.maxHp, p.hp + 2); if (pu.type === 'longbow') p.longbowTimer = LONGBOW_DUR;
        p.stats.pickups++; ev.push({ t: 'pickup', id: p.id, type: pu.type }); m.powerups.splice(i, 1);
      }
    }
  }
  for (let i = m.bullets.length - 1; i >= 0; i--) {
    const b = m.bullets[i];
    b.x += b.vx; b.y += b.vy; b.life--;
    let dead = b.life <= 0 || !inBounds(b.x, b.y, 5);
    if (!dead && pointInWall(arena, b.x, b.y)) { dead = true; m.players[b.ownerId - 1].stats.wallHits++; }
    if (!dead) for (const p of m.players) {
      if (p.id === b.ownerId || !p.alive || p.invulnTimer > 0) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) < P_RADIUS + 5) {
        dead = true;
        if (p.shieldTimer > 0) break;
        p.hp--; m.players[b.ownerId - 1].stats.hits++;
        if (p.hp <= 0) {
          p.alive = false; p.respawnTimer = R.respawn; p.stats.deaths++;
          const owner = m.players[b.ownerId - 1]; owner.score++;
          ev.push({ t: 'death', killer: owner.id, victim: p.id });
          if (owner.score >= R.winScore) { m.status = 'gameover'; m.winner = owner.id; }
        }
        break;
      }
    }
    if (dead) m.bullets.splice(i, 1);
  }
  return ev;
}
