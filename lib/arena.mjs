// Arena schema, defaults and hard bounds. Every arena the model proposes goes
// through sanitizeArena() before any tool touches it: the model can only move
// knobs inside these limits, never write code.

export const W = 960, H = 640, P_RADIUS = 15;
export const PU_TYPES = ['aegis', 'ares', 'ambrosia', 'longbow'];
export const HAZARD_TYPES = ['water', 'fire']; // water: no walking, javelins fly over. fire: walkable, burns 1 hp per 40 ticks

// The default arena, used as the fallback and as the calibration baseline for the bots.
export const DEFAULT_ARENA = {
  name: 'Agora',
  description: 'The default arena: ten walls, four spawns, seven power-up altars.',
  theme: { floor: '#1a140c', wall: '#5a4a32', accent: '#c8a85a' },
  obstacles: [
    { x: 230, y: 150, w: 90, h: 22 }, { x: 640, y: 150, w: 90, h: 22 },
    { x: 400, y: 250, w: 160, h: 22 }, { x: 110, y: 360, w: 22, h: 120 },
    { x: 828, y: 360, w: 22, h: 120 }, { x: 265, y: 470, w: 110, h: 22 },
    { x: 585, y: 470, w: 110, h: 22 }, { x: 400, y: 360, w: 22, h: 90 },
    { x: 230, y: 310, w: 70, h: 22 }, { x: 660, y: 310, w: 70, h: 22 },
  ],
  spawns: [{ x: 160, y: 320 }, { x: 800, y: 320 }, { x: 480, y: 140 }, { x: 480, y: 500 }],
  altars: [
    { x: 480, y: 320 }, { x: 300, y: 220 }, { x: 660, y: 220 },
    { x: 300, y: 430 }, { x: 660, y: 430 }, { x: 480, y: 130 }, { x: 480, y: 510 },
  ],
  powerups: [...PU_TYPES],
  rules: { winScore: 10, maxHp: 5, playerSpeed: 3.4, bulletLife: 22, shootCd: 20, respawn: 180 },
};

// [min, max] for every tunable rule. Values outside are clamped, and the clamp is reported.
export const RULE_BOUNDS = {
  winScore: [3, 15], maxHp: [2, 8], playerSpeed: [2.5, 5],
  bulletLife: [15, 45], shootCd: [10, 40], respawn: [60, 300],
};
export const LIMITS = { obstacles: [0, 16], altars: [0, 8], hazards: [0, 12], minWall: 12, maxWall: 400, minHazard: 20, maxHazard: 300 };

const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const HEX = /^#[0-9a-f]{6}$/i;
const cleanText = (s, max) => String(s ?? '').replace(/[<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Coerce anything the model returns into a valid arena. Returns { arena, notes } where notes list every fix applied. */
export function sanitizeArena(raw, fallback = DEFAULT_ARENA) {
  const notes = [];
  const a = raw && typeof raw === 'object' ? raw : {};
  const out = {
    name: cleanText(a.name, 40) || fallback.name,
    description: cleanText(a.description, 200),
    theme: {},
    obstacles: [], hazards: [], spawns: [], altars: [], powerups: [], rules: {},
  };
  for (const k of ['floor', 'wall', 'accent']) {
    const v = a.theme?.[k];
    out.theme[k] = HEX.test(v) ? v : fallback.theme[k];
  }
  const rects = Array.isArray(a.obstacles) ? a.obstacles : fallback.obstacles;
  for (const r of rects.slice(0, LIMITS.obstacles[1])) {
    let w = clamp(Math.round(num(r?.w, 0)), LIMITS.minWall, LIMITS.maxWall);
    let h = clamp(Math.round(num(r?.h, 0)), LIMITS.minWall, LIMITS.maxWall);
    const x = clamp(Math.round(num(r?.x, 0)), 0, W - w);
    const y = clamp(Math.round(num(r?.y, 0)), 0, H - h);
    out.obstacles.push({ x, y, w, h });
  }
  if (Array.isArray(a.obstacles) && a.obstacles.length > LIMITS.obstacles[1]) notes.push(`trimmed obstacles to ${LIMITS.obstacles[1]}`);
  // Hazards are optional: an arena without them simply has none.
  const hz = Array.isArray(a.hazards) ? a.hazards.filter((h) => HAZARD_TYPES.includes(h?.type)) : [];
  for (const r of hz.slice(0, LIMITS.hazards[1])) {
    const w = clamp(Math.round(num(r.w, 0)), LIMITS.minHazard, LIMITS.maxHazard), h = clamp(Math.round(num(r.h, 0)), LIMITS.minHazard, LIMITS.maxHazard);
    out.hazards.push({ type: r.type, x: clamp(Math.round(num(r.x, 0)), 0, W - w), y: clamp(Math.round(num(r.y, 0)), 0, H - h), w, h });
  }
  if (hz.length > LIMITS.hazards[1]) notes.push(`trimmed hazards to ${LIMITS.hazards[1]}`);
  const pts = (arr, n, fb, label) => {
    const src = Array.isArray(arr) && arr.length ? arr : fb;
    if (src === fb && arr !== undefined) notes.push(`${label} missing, used default`);
    return src.slice(0, n).map((p) => ({
      x: clamp(Math.round(num(p?.x, W / 2)), P_RADIUS + 2, W - P_RADIUS - 2),
      y: clamp(Math.round(num(p?.y, H / 2)), P_RADIUS + 2, H - P_RADIUS - 2),
    }));
  };
  out.spawns = pts(a.spawns, 4, fallback.spawns, 'spawns');
  while (out.spawns.length < 4) out.spawns.push(fallback.spawns[out.spawns.length]);
  out.altars = pts(a.altars, LIMITS.altars[1], fallback.altars, 'altars');
  out.powerups = (Array.isArray(a.powerups) ? a.powerups : fallback.powerups).filter((t) => PU_TYPES.includes(t));
  out.powerups = [...new Set(out.powerups)];
  for (const [k, [lo, hi]] of Object.entries(RULE_BOUNDS)) {
    const v = num(a.rules?.[k], fallback.rules[k]);
    const c = clamp(v, lo, hi);
    if (c !== v) notes.push(`rule ${k}=${v} clamped to ${c}`);
    out.rules[k] = k === 'playerSpeed' ? Math.round(c * 10) / 10 : Math.round(c);
  }
  return { arena: out, notes };
}

// Compact URL-safe encoding so a published arena is just a link (no database).
export function encodeArena(arena) {
  const s = JSON.stringify(arena);
  return typeof Buffer !== 'undefined'
    ? Buffer.from(s, 'utf8').toString('base64url')
    : btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeArena(code) {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const s = typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64').toString('utf8') : decodeURIComponent(escape(atob(b64)));
  return sanitizeArena(JSON.parse(s)).arena;
}
