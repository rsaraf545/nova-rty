// Navigation grid shared by the validator (reachability) and the bots (pathing).
import { W, H, P_RADIUS } from './arena.mjs';
import { moveBlock, hazardTouch, inBounds, pointInWall } from './sim.mjs';

export const CELL = 20;
const COLS = W / CELL, ROWS = H / CELL;
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function buildGrid(arena) {
  const walk = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
    // fire is walkable for players, but paths (bots, reachability) route around it
    walk[r * COLS + c] = inBounds(x, y, P_RADIUS) && !moveBlock(arena, x, y, P_RADIUS + 1) && !hazardTouch(arena, x, y, P_RADIUS, 'fire') ? 1 : 0;
  }
  return { walk, cols: COLS, rows: ROWS };
}
export const cellOf = (x, y) => [Math.min(COLS - 1, Math.max(0, Math.floor(x / CELL))), Math.min(ROWS - 1, Math.max(0, Math.floor(y / CELL)))];

/** Nearest walkable cell to (x,y) within a small radius, or null. */
export function nearestWalkable(g, x, y) {
  const [c0, r0] = cellOf(x, y);
  for (let d = 0; d <= 2; d++) for (let dr = -d; dr <= d; dr++) for (let dc = -d; dc <= d; dc++) {
    const c = c0 + dc, r = r0 + dr;
    if (c >= 0 && r >= 0 && c < COLS && r < ROWS && g.walk[r * COLS + c]) return r * COLS + c;
  }
  return null;
}

/** BFS distance field (in cells) from a start index. -1 = unreachable. */
export function distField(g, start) {
  const dist = new Int16Array(COLS * ROWS).fill(-1);
  if (start == null) return dist;
  const q = new Int32Array(COLS * ROWS); let h = 0, t = 0;
  q[t++] = start; dist[start] = 0;
  while (h < t) {
    const i = q[h++], c = i % COLS, r = (i / COLS) | 0;
    for (const [dc, dr] of N8) {
      const nc = c + dc, nr = r + dr, j = nr * COLS + nc;
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || !g.walk[j] || dist[j] >= 0) continue;
      if (dc && dr && (!g.walk[r * COLS + nc] || !g.walk[nr * COLS + c])) continue; // no corner cutting
      dist[j] = dist[i] + 1; q[t++] = j;
    }
  }
  return dist;
}

/** Next waypoint (pixel centre) when walking down a distance field toward its source. */
export function nextStep(g, dist, x, y) {
  const from = nearestWalkable(g, x, y); if (from == null || dist[from] < 0) return null;
  const c = from % COLS, r = (from / COLS) | 0; let best = from;
  for (const [dc, dr] of N8) {
    const nc = c + dc, nr = r + dr, j = nr * COLS + nc;
    if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || dist[j] < 0) continue;
    if (dist[j] < dist[best]) best = j;
  }
  return { x: (best % COLS) * CELL + CELL / 2, y: ((best / COLS) | 0) * CELL + CELL / 2 };
}

export function lineOfSight(arena, x1, y1, x2, y2) {
  const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 6);
  for (let i = 1; i < n; i++) if (pointInWall(arena, x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n)) return false;
  return true;
}
