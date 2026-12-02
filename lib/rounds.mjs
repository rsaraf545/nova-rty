// Rounds get tougher: each new round adds a mirrored set of four ponds or fires,
// and once the hazard cap is reached the existing ones spread. Every candidate is
// re-validated, and hazards are mirrored on both axes so no spawn gets the worse side.
import { W, H, LIMITS, sanitizeArena } from './arena.mjs';
import { validateArena } from './validate.mjs';
import { rng } from './sim.mjs';

const mirror4 = (h) => [h, { ...h, x: W - h.x - h.w }, { ...h, y: H - h.y - h.h }, { ...h, x: W - h.x - h.w, y: H - h.y - h.h }];

/** The arena for `round` (2, 3, ...), built from the previous round's arena. Returns { arena, change }. */
export function nextRound(prev, round, seed = 1) {
  const r = rng(seed * 977 + round * 131);
  const hazards = prev.hazards || [];
  if (hazards.length + 4 <= LIMITS.hazards[1]) {
    const type = round % 2 === 0 ? 'water' : 'fire';
    const max = 50 + round * 15;
    for (let i = 0; i < 80; i++) {
      const w = Math.round(30 + r() * max), h = Math.round(30 + r() * max);
      const x = Math.round(10 + r() * Math.max(1, W / 2 - w - 10)), y = Math.round(10 + r() * Math.max(1, H / 2 - h - 10));
      const cand = sanitizeArena({ ...prev, hazards: [...hazards, ...mirror4({ type, x, y, w, h })] }, prev).arena;
      if (validateArena(cand).ok) return { arena: cand, change: `${type === 'water' ? 'Four ponds' : 'Four fires'} appeared` };
    }
  }
  // Cap reached (or nothing new fits): every hazard spreads 15% around its centre.
  const grown = sanitizeArena({ ...prev, hazards: hazards.map((h) => {
    const gw = Math.round(h.w * 0.075), gh = Math.round(h.h * 0.075);
    return { ...h, x: h.x - gw, y: h.y - gh, w: h.w + 2 * gw, h: h.h + 2 * gh };
  }) }, prev).arena;
  if (hazards.length && validateArena(grown).ok) return { arena: grown, change: 'The water and fire spread' };
  // Nothing more fits safely: speed the game up instead.
  const rules = { ...prev.rules, shootCd: Math.max(10, prev.rules.shootCd - 2), respawn: Math.max(60, prev.rules.respawn - 15) };
  return { arena: { ...prev, rules }, change: 'Faster throws and respawns' };
}
