// node test/harness.test.mjs  — no network, no API key needed.
import assert from 'node:assert/strict';
import { DEFAULT_ARENA, sanitizeArena, encodeArena, decodeArena } from '../lib/arena.mjs';
import { validateArena } from '../lib/validate.mjs';
import { playtest } from '../lib/playtest.mjs';
import { forge } from '../lib/agent.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// Guardrail: out-of-bounds numbers are clamped and reported.
{ const { arena, notes } = sanitizeArena({ ...DEFAULT_ARENA, rules: { ...DEFAULT_ARENA.rules, maxHp: 99, winScore: -4 } });
  assert.equal(arena.rules.maxHp, 8); assert.equal(arena.rules.winScore, 3); assert.ok(notes.length >= 2); ok('rules are clamped to bounds'); }

// Arena links round-trip.
assert.deepEqual(decodeArena(encodeArena(DEFAULT_ARENA)), sanitizeArena(DEFAULT_ARENA).arena); ok('arena encodes into a link and back');

// Validator tool catches broken layouts.
{ const boxed = { ...DEFAULT_ARENA, spawns: [{ x: 160, y: 320 }, { x: 800, y: 320 }, { x: 480, y: 140 }, { x: 480, y: 500 }],
    obstacles: [...DEFAULT_ARENA.obstacles, { x: 100, y: 260, w: 120, h: 12 }, { x: 100, y: 380, w: 120, h: 12 }, { x: 100, y: 260, w: 12, h: 132 }, { x: 208, y: 260, w: 12, h: 132 }] };
  const v = validateArena(sanitizeArena(boxed).arena);
  assert.equal(v.ok, false); assert.ok(v.errors.some((e) => /cannot be reached/.test(e)), v.errors.join(' | ')); ok('validator rejects a boxed-in spawn'); }
{ const v = validateArena(sanitizeArena({ ...DEFAULT_ARENA, spawns: [{ x: 240, y: 160 }, ...DEFAULT_ARENA.spawns.slice(1)] }).arena);
  assert.equal(v.ok, false); ok('validator rejects a spawn inside a wall'); }

// Playtest tool: the default arena passes; a wall-less void with 1-hp players is too fast for "slow".
{ const r = playtest(DEFAULT_ARENA); assert.equal(r.passed, true, JSON.stringify(r.gates)); ok(`default arena passes all gates (${r.metrics.ms} ms)`); }
{ const r = playtest(sanitizeArena({ ...DEFAULT_ARENA, obstacles: [], rules: { ...DEFAULT_ARENA.rules, maxHp: 2, winScore: 3 } }).arena, { pace: 'slow' });
  assert.equal(r.gates.pace.ok, false); ok('playtest flags an arena that misses its pace target'); }
// Determinism: same seed, same numbers.
assert.deepEqual({ ...playtest(DEFAULT_ARENA, { seed: 5 }).metrics, ms: 0 }, { ...playtest(DEFAULT_ARENA, { seed: 5 }).metrics, ms: 0 }); ok('playtests are reproducible');

// The loop: a scripted model sends a broken draft, gets the validator errors back, then fixes it.
async function run(script, input = { prompt: 'a fair arena' }) {
  const events = [], seen = [];
  let i = 0;
  const llm = async (messages) => { seen.push(messages.at(-1).content); const r = script[i++]; if (r instanceof Error) throw r; return { text: JSON.stringify(r), model: 'fake' }; };
  await forge(input, { llm, emit: (e) => events.push(e) });
  return { events, seen, final: events.find((e) => e.type === 'final') };
}
{ const broken = { ...DEFAULT_ARENA, spawns: [{ x: 240, y: 160 }, ...DEFAULT_ARENA.spawns.slice(1)], pace: 'medium' };
  const { events, seen, final } = await run([broken, { ...DEFAULT_ARENA, pace: 'medium', lesson: 'keep spawns clear of walls' }]);
  assert.equal(final.status, 'passed'); assert.equal(final.llmCalls, 2);
  assert.ok(seen[1].includes('validator rejected'), 'validator errors were fed back to the model');
  assert.ok(events.some((e) => e.type === 'validation' && !e.ok)); ok('loop feeds validator errors back and recovers'); }
{ const { final, events } = await run([new Error('HTTP 429')]);
  assert.equal(final.status, 'failed'); assert.ok(events.some((e) => e.type === 'error')); assert.equal(final.arena, undefined); ok('model outage is reported honestly, no fake arena'); }
{ const { final, seen } = await run([], { prompt: 'make it harder for girls' });
  assert.equal(final.status, 'refused'); assert.equal(seen.length, 0); ok('unfair request refused before any model call'); }
{ const { final } = await run([{ refuse: 'about a real person' }]);
  assert.equal(final.status, 'refused'); ok('model-side refusal is respected'); }
{ const drafts = Array(6).fill({ ...DEFAULT_ARENA, obstacles: [], rules: { ...DEFAULT_ARENA.rules, maxHp: 2, winScore: 3 }, pace: 'slow' });
  const { final } = await run(drafts);
  assert.equal(final.status, 'failed'); assert.ok(final.llmCalls <= 5); assert.ok(final.arena); ok('budget caps the loop and the best failing attempt is labelled failed'); }

console.log(`\nall ${n} checks passed`);
