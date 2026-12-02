// Tool: run headless bot matches on an arena and measure fairness and fun.
import { makeMatch, step, rng, TICKS_PER_SEC } from './sim.mjs';
import { buildGrid } from './nav.mjs';
import { makeBrain, think } from './bots.mjs';

const CAP_SEC = 180;
export const PACE = { fast: [30, 90], medium: [60, 150], slow: [90, 180] };
export const DUEL_SEEDS = 4; // mirrored duel pairs per style pair and spawn pair: 24 duels per spawn pair
// Fair spawns still lose streaks by chance. A spawn only fails if it wins further from 50% than
// chance explains: z = 2.24 per spawn pair (about a 5% false-alarm rate across both pairs).
const FAIR_Z = 2.24;

export function playMatch(arena, { styles, spawnOrder, seed }, g = buildGrid(arena)) {
  const m = makeMatch(arena, styles.length, seed, spawnOrder);
  const r = rng(seed * 7919 + 13);
  const brains = styles.map((s) => makeBrain(s, r));
  const cap = CAP_SEC * TICKS_PER_SEC;
  let lastKill = 0, maxGap = 0;
  while (m.status === 'playing' && m.tick < cap) {
    m.players.forEach((p, i) => think(brains[i], p, m, g));
    if (step(m).some((e) => e.t === 'death')) { maxGap = Math.max(maxGap, m.tick - lastKill); lastKill = m.tick; }
  }
  maxGap = Math.max(maxGap, m.tick - lastKill);
  const timedOut = m.status === 'playing';
  const ranked = [...m.players].sort((a, b) => b.score - a.score);
  const leader = timedOut ? (ranked[0].score > ranked[1].score ? ranked[0] : null) : m.players[m.winner - 1];
  const seconds = m.tick / TICKS_PER_SEC;
  return {
    winnerSlot: leader ? leader.slot : null, // on time-out, the leader counts as the winner
    timedOut,
    seconds,
    // projected length to reach winScore at the leader's kill rate
    projectedSec: timedOut ? (ranked[0].score ? seconds * arena.rules.winScore / ranked[0].score : 999) : seconds,
    stalemate: maxGap / TICKS_PER_SEC > 45,
    kills: m.players.reduce((a, p) => a + p.score, 0),
    shots: m.players.reduce((a, p) => a + p.stats.shots, 0),
    hits: m.players.reduce((a, p) => a + p.stats.hits, 0),
    wallHits: m.players.reduce((a, p) => a + p.stats.wallHits, 0),
    pickups: m.players.reduce((a, p) => a + p.stats.pickups, 0),
  };
}

/** The fixed test plan: mirrored duels (same seed, spawns swapped) isolate spawn fairness from bot luck. */
export function testPlan(seed = 1) {
  const plan = [];
  const pairs = [['rusher', 'rusher'], ['skirmisher', 'camper'], ['rusher', 'skirmisher']];
  let s = seed;
  for (const spawns of [[0, 1], [2, 3]]) for (const styles of pairs) for (let k = 0; k < DUEL_SEEDS; k++) {
    s++;
    plan.push({ kind: 'duel', styles, spawnOrder: spawns, seed: s, mirror: s });
    plan.push({ kind: 'duel', styles, spawnOrder: [spawns[1], spawns[0]], seed: s, mirror: s });
  }
  for (let i = 0; i < 4; i++) plan.push({ kind: 'ffa', styles: ['rusher', 'skirmisher', 'camper', 'rusher'], spawnOrder: [i % 4, (i + 1) % 4, (i + 2) % 4, (i + 3) % 4], seed: ++s });
  return plan;
}

export function playtest(arena, { pace = 'medium', seed = 1 } = {}) {
  const t0 = Date.now(), g = buildGrid(arena);
  const runs = testPlan(seed).map((p) => ({ ...p, result: playMatch(arena, p, g) }));
  const n = runs.length, sum = (f) => runs.reduce((a, r) => a + f(r.result), 0);

  // Spawn-slot fairness: wins per slot across all decided matches, normalised by games played from that slot.
  const slotGames = [0, 0, 0, 0], slotWins = [0, 0, 0, 0];
  for (const r of runs) { r.spawnOrder.forEach((s) => slotGames[s]++); if (r.result.winnerSlot != null) slotWins[r.result.winnerSlot]++; }
  const decided = runs.filter((r) => r.result.winnerSlot != null);
  const duels = decided.filter((r) => r.kind === 'duel');
  // In a duel each side should win ~50%. Gap = |winrate - 0.5| * 2 for the worse slot.
  const slotDuelRate = [0, 1, 2, 3].map((s) => {
    const played = runs.filter((r) => r.kind === 'duel' && r.spawnOrder.includes(s) && r.result.winnerSlot != null);
    return played.length ? played.filter((r) => r.result.winnerSlot === s).length / played.length : null;
  });
  const fairnessGap = Math.max(0, ...slotDuelRate.filter((x) => x != null).map((x) => Math.abs(x - 0.5) * 2));
  // Allowed gap shrinks as the sample grows; use the smaller of the two spawn pairs' samples.
  const pairN = Math.min(...[[0, 1], [2, 3]].map((pr) => duels.filter((r) => pr.includes(r.spawnOrder[0])).length));
  const fairnessLimit = pairN ? Math.min(1, (2 * FAIR_Z * 0.5) / Math.sqrt(pairN)) : 0;

  const metrics = {
    matches: n,
    stalemateRate: +(sum((r) => (r.stalemate ? 1 : 0)) / n).toFixed(2),
    timeoutRate: +(sum((r) => (r.timedOut ? 1 : 0)) / n).toFixed(2),
    avgMatchSec: Math.round(sum((r) => Math.min(r.projectedSec, 600)) / n),
    killsPerMin: +(sum((r) => r.kills) / (sum((r) => r.seconds) / 60)).toFixed(2),
    accuracy: +(sum((r) => r.hits) / Math.max(1, sum((r) => r.shots))).toFixed(2),
    wallHitShare: +(sum((r) => r.wallHits) / Math.max(1, sum((r) => r.shots))).toFixed(2),
    pickupsPerMatch: +(sum((r) => r.pickups) / n).toFixed(1),
    slotDuelWinRate: slotDuelRate.map((x) => (x == null ? null : +x.toFixed(2))),
    fairnessGap: +fairnessGap.toFixed(2),
    fairnessLimit: +fairnessLimit.toFixed(2),
    decidedDuels: duels.length,
    ms: Date.now() - t0,
  };
  const [lo, hi] = PACE[pace] || PACE.medium;
  const gates = {
    noStalemates: { ok: metrics.stalemateRate <= 0.2, value: metrics.stalemateRate, target: '<= 0.2 of matches have a 45s stretch with no kill' },
    spawnFairness: { ok: fairnessGap <= fairnessLimit && pairN >= 12, value: metrics.fairnessGap, target: `<= ${metrics.fairnessLimit} (no spawn wins further from 50% than chance explains over ${pairN} mirrored duels; needs >= 12 decided per spawn pair)` },
    pace: { ok: metrics.avgMatchSec >= lo && metrics.avgMatchSec <= hi, value: metrics.avgMatchSec, target: `${lo}-${hi}s projected match length (${pace})` },
    action: { ok: metrics.killsPerMin >= 1, value: metrics.killsPerMin, target: '>= 1 kill per minute' },
  };
  if (arena.powerups.length) gates.powerupsUsed = { ok: metrics.pickupsPerMatch >= 1, value: metrics.pickupsPerMatch, target: '>= 1 power-up picked up per match' };
  return { metrics, gates, passed: Object.values(gates).every((x) => x.ok) };
}
