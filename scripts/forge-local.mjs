// Run a real forge on this machine with Claude Opus through the local Claude Code CLI
// (uses the CLI's own sign-in; no key in the repo or on the server).
//   node scripts/forge-local.mjs "a tight maze with sniper power-ups"
import { spawnSync } from 'node:child_process';
import { forge } from '../lib/agent.mjs';
import { encodeArena } from '../lib/arena.mjs';

const prompt = process.argv.slice(2).join(' ') || 'A tight maze with sniper power-ups and quick games';
const model = process.env.FORGE_MODEL || 'opus';

// ponytail: the CLI is stateless per call, so the whole transcript is replayed each turn.
const llm = async (messages) => {
  const system = messages.find((m) => m.role === 'system').content;
  const convo = messages.filter((m) => m.role !== 'system').map((m) => `[${m.role}]\n${m.content}`).join('\n\n');
  const r = spawnSync('claude', ['-p', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'json', '--system-prompt', system],
    { input: `${convo}\n\n[assistant]\nReply with the JSON object only.`, encoding: 'utf8', maxBuffer: 1 << 24, timeout: 180000 });
  if (r.status !== 0) throw new Error(`claude CLI exited ${r.status}: ${(r.stderr || r.stdout || '').slice(0, 300)}`);
  const out = JSON.parse(r.stdout);
  if (out.is_error) throw new Error(String(out.result).slice(0, 300));
  return { text: out.result, model: `claude ${model} (local CLI)` };
};

let final;
await forge({ prompt }, {
  llm,
  emit: (e) => {
    if (e.type === 'step') console.log(`[${e.phase}${e.iteration ? ' ' + e.iteration : ''}] ${e.message}`);
    if (e.type === 'final') final = e;
  },
});
console.log(`\nstatus: ${final.status}${final.reason ? ` (${final.reason})` : ''} · model calls: ${final.llmCalls}`);
if (final.arena) {
  console.log(`arena: ${final.arena.name} · ${JSON.stringify(final.metrics)}`);
  console.log(`play: https://nova-arena-forge.vercel.app/play/#arena=${encodeArena(final.arena)}`);
}
