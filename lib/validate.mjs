// Tool: deterministic geometry checks. Hard errors block playtesting; warnings go back to the designer.
import { W, H, P_RADIUS } from './arena.mjs';
import { obsBlock, hazardTouch, inHazard } from './sim.mjs';
import { buildGrid, distField, nearestWalkable, lineOfSight } from './nav.mjs';

export function validateArena(arena) {
  const errors = [], warnings = [];
  const g = buildGrid(arena);
  const open = g.walk.reduce((a, b) => a + b, 0) / g.walk.length;
  if (open < 0.45) errors.push(`only ${Math.round(open * 100)}% of the floor is walkable (need at least 45%)`);

  arena.spawns.forEach((s, i) => {
    if (obsBlock(arena, s.x, s.y, P_RADIUS + 2)) errors.push(`spawn ${i + 1} at (${s.x},${s.y}) is inside or touching a wall`);
    for (const t of ['water', 'fire']) if (hazardTouch(arena, s.x, s.y, P_RADIUS + 20, t)) errors.push(`spawn ${i + 1} at (${s.x},${s.y}) is within 20px of ${t}`);
  });
  for (let i = 0; i < arena.spawns.length; i++) for (let j = i + 1; j < arena.spawns.length; j++) {
    const a = arena.spawns[i], b = arena.spawns[j], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < 200) errors.push(`spawns ${i + 1} and ${j + 1} are only ${Math.round(d)}px apart (need 200)`);
    else if (d < 500 && lineOfSight(arena, a.x, a.y, b.x, b.y)) warnings.push(`spawns ${i + 1} and ${j + 1} can see each other at ${Math.round(d)}px (spawn-camping risk)`);
  }

  // Everything must be reachable from spawn 1.
  const field = distField(g, nearestWalkable(g, arena.spawns[0].x, arena.spawns[0].y));
  const reach = (p) => { const c = nearestWalkable(g, p.x, p.y); return c != null && field[c] >= 0 ? field[c] : -1; };
  const spawnDist = arena.spawns.map(reach);
  spawnDist.forEach((d, i) => { if (d < 0) errors.push(`spawn ${i + 1} cannot be reached from spawn 1`); });
  arena.altars.forEach((a, i) => {
    if (reach(a) < 0) errors.push(`power-up altar ${i + 1} at (${a.x},${a.y}) is unreachable`);
    else if (inHazard(arena, a.x, a.y, 'water') || inHazard(arena, a.x, a.y, 'fire')) errors.push(`power-up altar ${i + 1} at (${a.x},${a.y}) sits in water or fire`);
  });
  if (arena.powerups.length && !arena.altars.length) warnings.push('power-ups are enabled but there are no altars, so none will spawn');

  // Path length between the two duel spawns (1 and 2), in pixels.
  const duelPath = spawnDist[1] > 0 ? spawnDist[1] * 20 : null;
  return { ok: errors.length === 0, errors, warnings, stats: { walkable: Math.round(open * 100), duelPathPx: duelPath, obstacles: arena.obstacles.length } };
}
