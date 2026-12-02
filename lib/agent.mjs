// The Arena Forge loop: guard -> design -> validate -> playtest -> critique/revise,
// until every gate passes or the budget runs out. The model only ever proposes
// arena JSON; every number the user sees comes from the deterministic tools.
import { DEFAULT_ARENA, RULE_BOUNDS, sanitizeArena, W, H } from './arena.mjs';
import { validateArena } from './validate.mjs';
import { playtest, PACE } from './playtest.mjs';
import { checkPrompt, checkOutputText, cleanLessons } from './guard.mjs';

export const MAX_ITERATIONS = 4;
export const MAX_LLM_CALLS = 5;

// Long-term memory shipped with the repo: what we learned calibrating the bots on the original arena.
export const BUILTIN_LESSONS = [
  'Players throw javelins in 8 directions only, so long straight sight lines decide fights; break them with walls.',
  'Javelin range is bulletLife x 9 px (default 198 px). Arenas wider than ~3 ranges of open floor drag out.',
  'Mirror the layout left/right (x -> 960 - x) and put spawn pairs opposite each other: it is the easiest way to keep spawns fair.',
  'Spawns in direct view of each other within 500 px get spawn-camped.',
];

const SYSTEM = `You design arenas for Arena Forge, a top-down 2 to 4 player javelin arena game.
World: ${W} x ${H} px, origin top-left. Players are circles of radius 15 that move in 8 directions and throw javelins in the direction they face.
Return ONLY a JSON object, no prose, with this shape:
{"name": str (<= 40 chars), "description": str (<= 200 chars), "pace": "fast"|"medium"|"slow",
 "theme": {"floor": "#rrggbb", "wall": "#rrggbb", "accent": "#rrggbb"},
 "obstacles": [{"x":int,"y":int,"w":int,"h":int}] (0 to 16 rectangles, sides 12 to 400 px, inside the world),
 "hazards": [{"type":"water"|"fire","x":int,"y":int,"w":int,"h":int}] (optional, 0 to 12, sides 20 to 300 px; water = ponds and deep water nobody can walk through but javelins fly over; fire = walkable but burns 1 hp every 40 ticks; keep both at least 20 px from spawns and off altars; mirror them like walls),
 "spawns": [{"x":int,"y":int}] (exactly 4, at least 200 px apart, not touching walls),
 "altars": [{"x":int,"y":int}] (0 to 8 power-up spots, reachable),
 "powerups": subset of ["aegis","ares","ambrosia","longbow"] (aegis = shield, ares = speed and fire rate, ambrosia = heal, longbow = 5x range),
 "rules": {${Object.entries(RULE_BOUNDS).map(([k, [lo, hi]]) => `"${k}": ${lo} to ${hi}`).join(', ')}},
 "change_summary": str (what you changed and why, cite the numbers), "lesson": str (one general, reusable design lesson, <= 160 chars)}
Spawns 1 and 2 face off in duels, as do 3 and 4. Pace targets for projected match length: ${Object.entries(PACE).map(([k, [a, b]]) => `${k} ${a}-${b}s`).join(', ')}.
Every player gets identical rules: there are no per-player or per-team rules, and you must never design anything about real people or groups of people.
If the request asks for harmful content or content about real people, return {"refuse": "short reason"} instead.
Be honest: do not claim an arena is fair or tested; the harness will test it.`;

function extractJson(text) {
  const s = String(text ?? '').replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('model reply had no JSON object');
  return JSON.parse(s.slice(a, b + 1));
}

/**
 * @param {object} input { prompt, base?, lessons? }
 * @param {object} deps { llm(messages) -> {text, model}, emit(event) }
 */
export async function forge({ prompt, base, lessons }, { llm, emit }) {
  let llmCalls = 0;
  const say = (phase, iteration, message) => emit({ type: 'step', phase, iteration, message });

  // 1. Guard the input before the model sees it.
  const g = checkPrompt(prompt);
  if (!g.ok) { say('guard', 0, `Refused (${g.rule}). Nothing was sent to the model.`); emit({ type: 'final', status: 'refused', reason: g.reason, iterations: 0, llmCalls }); return; }
  say('guard', 0, 'Prompt passed the safety and fairness checks.');
  const memory = [...BUILTIN_LESSONS, ...cleanLessons(lessons)];
  const baseArena = base ? sanitizeArena(base).arena : null;

  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Design memory (lessons from earlier playtests):\n- ${memory.join('\n- ')}\n\n${baseArena ? `Remix this existing arena (keep what works):\n${JSON.stringify(baseArena)}\n\n` : ''}Request: ${prompt}` },
  ];

  let best = null; // { arena, report, pace }
  for (let it = 1; it <= MAX_ITERATIONS; it++) {
    if (llmCalls >= MAX_LLM_CALLS) { say('critic', it, `Stopped: model call budget (${MAX_LLM_CALLS}) used up.`); break; }
    say('design', it, it === 1 ? 'Asking the designer model for a first draft.' : 'Asking the designer model to revise using the test results.');
    let raw, model;
    try {
      llmCalls++;
      const r = await llm(messages);
      model = r.model;
      messages.push({ role: 'assistant', content: r.text });
      raw = extractJson(r.text);
    } catch (e) {
      say('design', it, `Model call failed: ${e.message}`);
      if (!best) { emit({ type: 'error', message: `The designer model could not be reached or returned something unusable (${e.message}). No arena was produced.` }); emit({ type: 'final', status: 'failed', reason: 'model unavailable', iterations: it, llmCalls }); return; }
      break;
    }
    if (raw.refuse) { say('guard', it, 'The model declined the request.'); emit({ type: 'final', status: 'refused', reason: String(raw.refuse).slice(0, 200), iterations: it, llmCalls, model }); return; }

    const pace = PACE[raw.pace] ? raw.pace : 'medium';
    const { arena, notes } = sanitizeArena(raw, baseArena || DEFAULT_ARENA);
    if (!checkOutputText(`${arena.name}. ${arena.description}`)) { arena.name = 'Untitled arena'; arena.description = ''; notes.push('name/description removed by the output filter'); }
    if (raw.change_summary && it > 1) say('critic', it, `Designer: ${String(raw.change_summary).slice(0, 300)}`);
    emit({ type: 'arena', iteration: it, arena, notes, pace, model });
    if (notes.length) say('validate', it, `Guardrails adjusted the draft: ${notes.join('; ')}.`);

    // 2. Geometry tool.
    const v = validateArena(arena);
    emit({ type: 'validation', iteration: it, ...v });
    if (!v.ok) {
      say('validate', it, `Layout broken: ${v.errors.length} error(s). Sending them back to the designer.`);
      messages.push({ role: 'user', content: `The validator rejected this layout. Fix every error and return the full JSON again.\nErrors:\n- ${v.errors.join('\n- ')}${v.warnings.length ? `\nWarnings:\n- ${v.warnings.join('\n- ')}` : ''}` });
      continue;
    }
    say('validate', it, `Layout valid: ${v.stats.walkable}% walkable, ${v.stats.obstacles} walls${v.warnings.length ? `, ${v.warnings.length} warning(s)` : ''}.`);

    // 3. Playtest tool.
    say('playtest', it, 'Running 52 bot matches (48 mirrored duels, 4 free-for-alls).');
    await new Promise((r) => setTimeout(r, 30)); // let the browser paint the log before ~5 s of simulation
    const report = playtest(arena, { pace, seed: it });
    emit({ type: 'metrics', iteration: it, ...report });
    const failed = Object.entries(report.gates).filter(([, x]) => !x.ok);
    say('playtest', it, report.passed ? `All ${Object.keys(report.gates).length} checks passed in ${report.metrics.ms} ms.` : `${failed.length} check(s) failed: ${failed.map(([k, x]) => `${k} = ${x.value} (want ${x.target})`).join('; ')}.`);
    const score = failed.length;
    if (!best || score < best.score) best = { arena, report, pace, score, model, lesson: raw.lesson };
    if (report.passed) { best = { arena, report, pace, score, model, lesson: raw.lesson }; break; }

    // 4. Critique: feed the measured numbers back.
    messages.push({ role: 'user', content: `Playtest results (52 bot matches, measured, not estimated):\n${JSON.stringify(report.metrics)}\nFailed checks:\n${failed.map(([k, x]) => `- ${k}: ${x.value}, target ${x.target}`).join('\n')}${v.warnings.length ? `\nValidator warnings:\n- ${v.warnings.join('\n- ')}` : ''}\nRevise the arena to pass every check while keeping the user's request. Return the full JSON with change_summary and lesson.` });
  }

  if (!best) { emit({ type: 'final', status: 'failed', reason: 'No valid layout was produced within the budget.', iterations: MAX_ITERATIONS, llmCalls }); return; }
  const lesson = best.lesson && checkOutputText(best.lesson) ? String(best.lesson).replace(/\s+/g, ' ').slice(0, 160) : undefined;
  say('done', 0, best.report.passed ? 'Done. Review the arena and its results, then decide whether to publish.' : 'Done, but the arena did not pass every check. Showing the best attempt with its real numbers.');
  emit({ type: 'final', status: best.report.passed ? 'passed' : 'failed', arena: best.arena, metrics: best.report.metrics, gates: best.report.gates, pace: best.pace, lesson, iterations: messages.filter((m) => m.role === 'assistant').length, llmCalls, model: best.model });
}

/** OpenRouter client with model fallback. Free models rate-limit often, so try each in turn. */
export function openRouterLLM({ apiKey, models, timeoutMs = 60000, fetchImpl = fetch }) {
  return async (messages) => {
    const errors = [];
    for (const model of models) {
      try {
        const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'Arena Forge (RTY Buildathon)' },
          body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 2500, response_format: { type: 'json_object' } }),
        });
        if (!res.ok) { errors.push(`${model}: HTTP ${res.status}`); continue; }
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (!text) { errors.push(`${model}: empty reply`); continue; }
        extractJson(text); // make sure it parses before accepting this model
        return { text, model };
      } catch (e) { errors.push(`${model}: ${e.name === 'TimeoutError' ? 'timed out' : e.message}`); }
    }
    throw new Error(errors.join('; '));
  };
}
