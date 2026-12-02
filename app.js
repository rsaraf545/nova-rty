import { encodeArena, decodeArena, sanitizeArena, DEFAULT_ARENA } from '/lib/arena.mjs';
import { drawHazards } from '/lib/draw.mjs';

const $ = (id) => document.getElementById(id);
const COLORS = ['#4fb8ff', '#ff4444', '#50e878', '#ffb833'];
const EXAMPLES = ['Tight maze, sniper power-ups, quick games', 'Open colosseum, no power-ups, long tactical duels', 'Two fortresses facing each other across a river', 'A Diwali night bazaar with lamp-lit stalls for cover'];
const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let iterations = []; // [{ arena, validation, report }]
let shown = 0, base = null, finalArena = null;
const MOCK = new URLSearchParams(location.search).has('mock');
if (MOCK) $('mock').hidden = false, $('mock').textContent = 'SCRIPTED DESIGNER: canned drafts stand in for the model. Validation and the 52 bot playtests are real and run in your browser.';

// Remix: #remix=<code>
const rm = location.hash.match(/remix=([\w-]+)/);
if (rm) { try { base = decodeArena(rm[1]); $('remix').hidden = false; $('remix').textContent = `Remixing: ${base.name}. Describe what to change.`; draw(base); } catch { /* bad link: ignore */ } }

for (const ex of EXAMPLES) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = ex;
  b.onclick = () => { $('prompt').value = ex; $('prompt').focus(); };
  $('examples').append(b);
}

function draw(a) {
  const c = $('cv').getContext('2d');
  c.fillStyle = '#0e0b06'; c.fillRect(0, 0, 960, 640);
  c.globalAlpha = 0.5; c.fillStyle = a.theme.floor; c.fillRect(0, 0, 960, 640); c.globalAlpha = 1;
  c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1;
  for (let x = 0; x <= 960; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 640); c.stroke(); }
  for (let y = 0; y <= 640; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(960, y); c.stroke(); }
  drawHazards(c, a.hazards);
  for (const o of a.obstacles) { c.fillStyle = a.theme.wall; c.fillRect(o.x, o.y, o.w, o.h); c.strokeStyle = a.theme.accent; c.lineWidth = 1.5; c.strokeRect(o.x + 0.75, o.y + 0.75, o.w - 1.5, o.h - 1.5); }
  for (const p of a.altars) { c.fillStyle = a.theme.accent; c.beginPath(); c.moveTo(p.x, p.y - 9); c.lineTo(p.x + 9, p.y); c.lineTo(p.x, p.y + 9); c.lineTo(p.x - 9, p.y); c.closePath(); c.fill(); }
  a.spawns.forEach((p, i) => {
    c.fillStyle = COLORS[i]; c.beginPath(); c.arc(p.x, p.y, 15, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#120e09'; c.font = '700 16px "JetBrains Mono", monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(i + 1, p.x, p.y + 1);
  });
  c.strokeStyle = a.theme.accent; c.lineWidth = 2; c.strokeRect(1, 1, 958, 638);
  $('aname').textContent = a.name;
  $('adesc').textContent = a.description || '';
  const r = a.rules;
  $('arules').textContent = `first to ${r.winScore} · ${r.maxHp} hp · range ${r.bulletLife * 9}px · ${a.powerups.length ? a.powerups.join(', ') : 'no power-ups'}`;
}

function showIteration(i) {
  shown = i;
  const it = iterations[i]; if (!it) return;
  [...$('tabs').children].forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
  draw(it.arena);
  const gb = $('gates').tBodies[0]; gb.innerHTML = '';
  if (it.report) {
    gb.innerHTML = '<tr><th>Check</th><th>Value</th><th>Target</th></tr>' + Object.entries(it.report.gates).map(([k, g]) =>
      `<tr><td><span class="tag ${g.ok ? 'pass' : 'fail'}">${g.ok ? 'PASS' : 'FAIL'}</span> ${esc(k)}</td><td class="num">${esc(g.value)}</td><td class="note">${esc(g.target)}</td></tr>`).join('');
    const m = it.report.metrics;
    const rows = [['Bot matches', m.matches], ['Projected match length', m.avgMatchSec + ' s'], ['Kills per minute', m.killsPerMin], ['Stalemate rate', m.stalemateRate],
      ['Duel win rate by spawn 1 to 4', m.slotDuelWinRate.map((x) => (x == null ? 'n/a' : x)).join(' / ')], ['Javelin accuracy', m.accuracy], ['Power-ups picked up per match', m.pickupsPerMatch], ['Playtest time', m.ms + ' ms']];
    $('metrics').tBodies[0].innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${esc(v)}</td></tr>`).join('');
  } else {
    gb.innerHTML = `<tr><td class="empty">${it.validation && !it.validation.ok ? 'Not playtested: the layout failed validation.' : 'Playtest pending.'}</td></tr>`;
    $('metrics').tBodies[0].innerHTML = '';
  }
  const v = it.validation;
  $('val').innerHTML = v ? `<h2 style="margin-top:18px">Layout check</h2>${v.errors.map((e) => `<p><span class="tag fail">ERROR</span> ${esc(e)}</p>`).join('')}${v.warnings.map((e) => `<p><span class="tag warn">WARN</span> ${esc(e)}</p>`).join('')}${v.ok && !v.warnings.length ? '<p class="note">No problems found.</p>' : ''}${it.notes?.length ? `<p class="note">Guardrail adjustments: ${esc(it.notes.join('; '))}</p>` : ''}` : '';
}

function log(phase, iteration, message) {
  const ol = $('log'); if (ol.querySelector('.empty')) ol.innerHTML = '';
  const li = document.createElement('li');
  li.innerHTML = `<span class="ph">${esc(phase)}</span>${iteration ? `<span class="it">#${iteration}</span> ` : ''}${esc(message)}`;
  ol.append(li); ol.scrollTop = ol.scrollHeight;
}

function onEvent(e) {
  if (e.type === 'step') log(e.phase, e.iteration, e.message);
  else if (e.type === 'arena') {
    iterations[e.iteration - 1] = { arena: e.arena, notes: e.notes };
    const b = document.createElement('button'); b.role = 'tab'; b.textContent = `Draft ${e.iteration}`; b.onclick = () => showIteration(e.iteration - 1);
    $('tabs').append(b); showIteration(e.iteration - 1);
  } else if (e.type === 'validation') { iterations[e.iteration - 1].validation = e; showIteration(e.iteration - 1); }
  else if (e.type === 'metrics') { iterations[e.iteration - 1].report = e; showIteration(e.iteration - 1); }
  else if (e.type === 'error') log('error', 0, e.message);
  else if (e.type === 'final') renderFinal(e);
}

function renderFinal(e) {
  const f = $('final'); f.hidden = false; f.className = `final ${e.status}`;
  finalArena = e.arena || null;
  if (e.status === 'refused') { f.innerHTML = `<h3>Request declined</h3><p>${esc(e.reason)}</p>`; return; }
  if (!e.arena) { f.innerHTML = `<h3>No arena produced</h3><p>${esc(e.reason || 'The loop stopped before it had a valid layout.')}</p>`; return; }
  const i = iterations.findIndex((x) => x && JSON.stringify(x.arena) === JSON.stringify(e.arena));
  if (i >= 0) showIteration(i);
  if (e.lesson) {
    const lessons = [e.lesson, ...store.get('forge.lessons').filter((l) => l !== e.lesson)].slice(0, 10);
    store.set('forge.lessons', lessons); renderMemory();
  }
  const code = encodeArena(e.arena);
  store.set('forge.history', [{ name: e.arena.name, code, status: e.status, at: Date.now() }, ...store.get('forge.history').filter((h) => h.code !== code)].slice(0, 12)); renderMemory();
  f.innerHTML = `<h3>${e.status === 'passed' ? 'Passed every playtest check' : `Did not pass all checks after ${e.iterations} draft(s)`}</h3>
    <p class="note">${e.iterations} draft(s), ${e.llmCalls} model call(s)${e.model ? `, designer model ${esc(e.model)}` : ''}.${e.status === 'failed' ? ' You can still try it, but it is labelled as failing.' : ''}</p>
    ${e.lesson ? `<p>Lesson saved to memory: <em>${esc(e.lesson)}</em></p>` : ''}
    <label class="approve"><input type="checkbox" id="ok"> <span>I've reviewed this arena and its playtest results, and I want a link to share it.</span></label>
    <button class="btn" id="pub" disabled>Publish play link</button>
    <div id="out" hidden>
      <div class="linkrow"><input id="url" readonly aria-label="Play link"><button class="btn ghost" id="copy" type="button">Copy</button></div>
      <p class="note">This link contains the whole arena. Nothing is uploaded. <a id="play" target="_blank" rel="noopener">Open and play</a> · <a id="rmx">Remix it</a></p>
    </div>`;
  $('ok').onchange = () => { $('pub').disabled = !$('ok').checked; };
  $('pub').onclick = () => {
    const url = `${location.origin}/play/#arena=${code}`;
    $('out').hidden = false; $('url').value = url; $('play').href = url; $('rmx').href = `/#remix=${code}`;
    $('rmx').onclick = () => setTimeout(() => location.reload(), 0);
  };
  $('copy').onclick = () => navigator.clipboard.writeText($('url').value).then(() => { $('copy').textContent = 'Copied'; });
}

function renderMemory() {
  const lessons = store.get('forge.lessons'); $('memcount').textContent = lessons.length;
  $('memlist').innerHTML = lessons.map((l) => `<li>${esc(l)}</li>`).join('') || '<li>No lessons yet. They come from passed playtests.</li>';
  const hist = store.get('forge.history'); $('histcount').textContent = hist.length;
  $('hist').innerHTML = hist.map((h) => `<li>${esc(h.name)} <span class="tag ${h.status === 'passed' ? 'pass' : 'warn'}">${h.status === 'passed' ? 'PASSED' : 'FAILED'}</span> <a href="/play/#arena=${h.code}" target="_blank" rel="noopener">Play</a> · <a href="/#remix=${h.code}" onclick="setTimeout(()=>location.reload())">Remix</a></li>`).join('') || '<li>None yet.</li>';
}
$('forget').onclick = () => { store.set('forge.lessons', []); renderMemory(); };

async function forgeRemote(body) {
  const res = await fetch('/api/forge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) { let msg = `HTTP ${res.status}`; try { msg = (await res.json()).error || msg; } catch {} throw new Error(msg); }
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onEvent(JSON.parse(line)); }
  }
}

// Scripted designer: real harness, canned model replies. Used for ?mock=1 and as a demo fallback.
async function forgeScripted(body) {
  const { forge } = await import('/lib/agent.mjs');
  const draft1 = { ...DEFAULT_ARENA, name: 'Sniper Maze', description: 'Narrow corridors, long sight lines, longbows on every altar.', pace: 'fast', theme: { floor: '#16212a', wall: '#2f4a5a', accent: '#9fd3e6' },
    spawns: [{ x: 240, y: 160 }, { x: 800, y: 320 }, { x: 480, y: 140 }, { x: 480, y: 500 }], powerups: ['longbow', 'aegis'], rules: { ...DEFAULT_ARENA.rules, winScore: 6 } };
  const draft2 = { ...draft1, spawns: DEFAULT_ARENA.spawns, change_summary: 'Moved spawn 1 out of the wall at (230,150) to (160,320), mirroring spawn 2.', lesson: 'Check every spawn against wall rectangles before shipping; mirror spawns across x = 480.' };
  const replies = [draft1, draft2, draft2, draft2];
  let i = 0;
  const llm = async () => { await new Promise((r) => setTimeout(r, 700)); return { text: JSON.stringify(replies[i++]), model: 'scripted (no model)' }; };
  await forge(body, { llm, emit: (e) => { onEvent(e); } });
}

$('form').onsubmit = async (ev) => {
  ev.preventDefault();
  const prompt = $('prompt').value.trim(); if (!prompt) return;
  $('go').disabled = true; $('go').textContent = 'Forging…';
  iterations = []; $('tabs').innerHTML = ''; $('log').innerHTML = ''; $('final').hidden = true;
  const body = { prompt, base, lessons: store.get('forge.lessons') };
  try { await (MOCK ? forgeScripted(body) : forgeRemote(body)); }
  catch (e) { log('error', 0, e.message); $('final').hidden = false; $('final').className = 'final failed'; $('final').innerHTML = `<h3>Could not run the forge</h3><p>${esc(e.message)}</p><p class="note">Try again in a minute: the free models are rate limited. Or open <a href="/?mock=1">the scripted demo</a>, which runs the real validator and playtests with canned designer replies.</p>`; }
  finally { $('go').disabled = false; $('go').textContent = 'Forge'; }
};

draw(base || sanitizeArena(DEFAULT_ARENA).arena);
renderMemory();
