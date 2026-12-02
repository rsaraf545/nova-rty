// POST /api/forge  { prompt, base?, lessons? }  ->  NDJSON stream of harness events.
import { forge, openRouterLLM } from '../lib/agent.mjs';

const DEFAULT_MODELS = ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function POST(request) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return json(503, { error: 'The server has no OPENROUTER_API_KEY set, so the designer model is unavailable.' });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send JSON: { "prompt": "..." }' }); }
  if (JSON.stringify(body).length > 20000) return json(413, { error: 'Request too large.' });

  const models = (process.env.OPENROUTER_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const llm = openRouterLLM({ apiKey, models: models.length ? models : DEFAULT_MODELS });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e) => controller.enqueue(enc.encode(JSON.stringify(e) + '\n'));
      try { await forge({ prompt: body.prompt, base: body.base, lessons: body.lessons }, { llm, emit }); }
      catch (e) { emit({ type: 'error', message: `Harness error: ${e.message}` }); }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
