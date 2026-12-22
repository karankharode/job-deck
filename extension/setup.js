import { $, h, send, toast, copy, chips, exportBundle } from './lib/ui.js';
import { parseJobUrl } from './lib/ats.js';

const TEXT = ['fullName', 'email', 'phone', 'location', 'country', 'years', 'company', 'title', 'linkedin', 'github', 'portfolio', 'cvText', 'headline', 'pitch', 'notice', 'salary', 'auth', 'sponsor', 'hear'];
const DEFAULT_PREFS = { titles: [], avoid: ['Intern', 'Internship'], places: [], remote: 'mine', maxAgeDays: 30, dailyCap: 5, scanHour: 8, useStarter: true };
const ROLE_IDEAS = ['Software Engineer', 'AI Engineer', 'Frontend', 'Backend', 'Full Stack', 'Data Analyst', 'Data Scientist', 'Product Manager', 'Product Designer', 'Marketing', 'Customer Success', 'Solutions Engineer'];
const AVOID_IDEAS = ['Junior', 'Senior', 'Staff', 'Principal', 'Manager', 'Director', 'Lead', 'Contract'];
const PLACE_IDEAS = ['India', 'Bengaluru', 'United States', 'New York', 'San Francisco', 'London', 'United Kingdom', 'Germany', 'Canada', 'Singapore', 'Europe'];

let st = await chrome.storage.local.get(['prefs', 'profile', 'boards']);
let prefs = { ...DEFAULT_PREFS, ...(st.prefs || {}) }; let profile = st.profile || {}; let boards = st.boards || [];
let resume = profile.resume || null; let dirty = false;

const C = {};
function fill() {
  C.titles = chips($('#titles'), prefs.titles, { placeholder: 'Type a role and press Enter', suggestions: ROLE_IDEAS, onChange: touch });
  C.avoid = chips($('#avoid'), prefs.avoid, { placeholder: 'Type a word and press Enter', suggestions: AVOID_IDEAS, onChange: touch });
  C.places = chips($('#places'), prefs.places, { placeholder: 'Type a place and press Enter', suggestions: PLACE_IDEAS, onChange: touch });
  C.skills = chips($('#skills'), profile.skills, { placeholder: 'Type a skill and press Enter', onChange: touch });
  $('#remote').value = prefs.remote; $('#maxAgeDays').value = String(prefs.maxAgeDays); $('#dailyCap').value = String(prefs.dailyCap);
  $('#useStarter').checked = prefs.useStarter !== false;
  for (const k of TEXT) $(`#${k}`).value = profile[k] ?? '';
  drawResume(); drawAnswers(profile.answers || []); drawMine();
}
function touch() { dirty = true; $('#saveMsg').textContent = 'You have changes that are not saved yet.'; }

function drawResume() { $('#resumeName').textContent = resume ? `${resume.name} (${Math.round(resume.size / 1024)} KB)` : 'No file yet'; $('#resumeDrop').hidden = !resume; }
$('#resumeFile').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > 4 * 1024 * 1024) { toast('That file is over 4 MB. Save a smaller PDF and try again.'); return; }
  const r = new FileReader(); r.onload = () => { resume = { name: f.name, type: f.type || 'application/pdf', size: f.size, dataUrl: r.result }; drawResume(); touch(); }; r.readAsDataURL(f);
});
$('#resumeDrop').addEventListener('click', () => { resume = null; drawResume(); touch(); });

function qaRow(a = { q: '', a: '' }) {
  const row = h('div', { class: 'qa' }, h('input', { type: 'text', value: a.q, placeholder: 'relocate|relocation', 'aria-label': 'Words in the question' }), h('input', { type: 'text', value: a.a, placeholder: 'Your answer', 'aria-label': 'Your answer' }), h('button', { type: 'button', 'aria-label': 'Remove this question', onclick: () => { row.remove(); touch(); } }, '×'));
  return row;
}
function drawAnswers(list) { $('#answers').replaceChildren(...list.map(qaRow)); }
$('#addQa').addEventListener('click', () => { $('#answers').append(qaRow()); $('#answers').lastElementChild.querySelector('input').focus(); });
const readAnswers = () => [...$('#answers').children].map((r) => { const [q, a] = r.querySelectorAll('input'); return { q: q.value.trim(), a: a.value.trim() }; }).filter((x) => x.q && x.a);

async function drawMine() {
  const { boards: starter } = await send('starter');
  const data = await (await fetch(chrome.runtime.getURL('data/boards.json'))).json();
  $('#starterLine').textContent = `Watch the starter list of ${starter.length} companies`;
  $('#starterNote').textContent = `Every one answered with open jobs when the list was checked on ${data.checked}. Your roles and places decide which of their listings become cards.`;
  $('#mine').replaceChildren(...boards.map((b) => h('div', {}, h('span', {}, `${b.name} `, h('span', { class: 'quiet' }, `on ${b.ats[0].toUpperCase()}${b.ats.slice(1)}`)), h('button', { class: 'link', type: 'button', onclick: () => { boards = boards.filter((x) => x !== b); drawMine(); touch(); } }, 'Remove'))));
}
$('#addCo').addEventListener('submit', async (e) => {
  e.preventDefault(); const url = $('#coUrl').value.trim(); if (!url) return;
  const r = await send('boardFromUrl', { url });
  if (r.error) { toast(r.error); return; }
  if (boards.some((b) => b.ats === r.board.ats && b.token.toLowerCase() === r.board.token.toLowerCase())) { toast('Already on your list.'); return; }
  const { ok, n, ...board } = r.board; boards.push(board); $('#coUrl').value = ''; drawMine(); touch(); toast(`${board.name} added. ${n} open jobs right now.`);
});

function read() {
  const p = { ...profile };
  for (const k of TEXT) p[k] = $(`#${k}`).value.trim();
  const parts = p.fullName.split(/\s+/).filter(Boolean);
  p.first = parts[0] || ''; p.last = parts.length > 1 ? parts.slice(1).join(' ') : '';
  p.skills = C.skills.get(); p.answers = readAnswers(); if (resume) p.resume = resume; else delete p.resume;
  const pr = { ...prefs, titles: C.titles.get(), avoid: C.avoid.get(), places: C.places.get(), remote: $('#remote').value, maxAgeDays: Number($('#maxAgeDays').value), dailyCap: Number($('#dailyCap').value), useStarter: $('#useStarter').checked };
  return { p, pr };
}
async function save() {
  const { p, pr } = read();
  if (!pr.titles.length) { toast('Add at least one role you want.'); $('#titles input').focus(); return false; }
  profile = p; prefs = pr;
  await chrome.storage.local.set({ profile, prefs, boards });
  await send('reanalyse');
  dirty = false; $('#saveMsg').textContent = 'Saved in this browser.';
  return true;
}
$('#saveOnly').addEventListener('click', async () => { if (await save()) toast('Saved.'); });
$('#saveScan').addEventListener('click', async () => { if (await save()) location.href = 'deck.html?scan=1'; });
document.addEventListener('input', (e) => { if (e.target.closest('section.step')) touch(); });
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

// ---- Let Claude set it up ----
$('#copyPrompt').addEventListener('click', async () => { const txt = await (await fetch(chrome.runtime.getURL('data/setup-prompt.md'))).text(); await copy(txt); toast('Prompt copied. Paste it into Claude.'); });

function pullJson(text) {
  const t = String(text || ''); const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  const body = fence ? fence[1] : t; const a = body.indexOf('{'); const b = body.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('I could not find the setup block. Copy the whole answer from Claude, from the first { to the last }.');
  try { return JSON.parse(body.slice(a, b + 1)); } catch { throw new Error('The setup block is cut off or damaged. Copy it again from Claude.'); }
}
const strs = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

async function importBundle(raw) {
  const msg = $('#importMsg'); msg.className = ''; msg.textContent = 'Reading…';
  let data; try { data = pullJson(raw); } catch (e) { msg.textContent = e.message; return; }
  if (!data || typeof data !== 'object' || (!data.prefs && !data.profile)) { msg.textContent = 'That is JSON, but not a Job Deck setup. Ask Claude for the block again.'; return; }
  const ip = data.prefs || {}; const pp = data.profile || {};
  prefs = { ...prefs, titles: strs(ip.titles).length ? strs(ip.titles) : prefs.titles, avoid: Array.isArray(ip.avoid) ? strs(ip.avoid) : prefs.avoid, places: Array.isArray(ip.places) ? strs(ip.places) : prefs.places,
    remote: ['any', 'mine', 'none'].includes(ip.remote) ? ip.remote : prefs.remote, maxAgeDays: [7, 14, 30, 60, 365].includes(Number(ip.maxAgeDays)) ? Number(ip.maxAgeDays) : prefs.maxAgeDays, dailyCap: [3, 5, 8, 10].includes(Number(ip.dailyCap)) ? Number(ip.dailyCap) : prefs.dailyCap };
  const next = { ...profile };
  for (const k of TEXT) if (pp[k] != null && String(pp[k]).trim()) next[k] = String(pp[k]).trim();
  if (Array.isArray(pp.skills)) next.skills = strs(pp.skills);
  if (Array.isArray(pp.answers)) next.answers = pp.answers.filter((a) => a && a.q && a.a).map((a) => ({ q: String(a.q), a: String(a.a) }));
  profile = next;
  // companies: keep the ones whose public board answers
  const wanted = [...(Array.isArray(data.boards) ? data.boards : []), ...(Array.isArray(data.companies) ? data.companies : []).map((c) => { const ref = parseJobUrl(c.careers_url || c.url || ''); return ref && ref.token ? { ...ref, name: c.name } : { miss: c.name || c.careers_url }; })];
  const misses = wanted.filter((w) => w.miss).map((w) => w.miss); const refs = wanted.filter((w) => w.ats && w.token);
  let added = 0; const dead = [];
  if (refs.length) {
    msg.textContent = 'Checking the companies…';
    const { boards: checked } = await send('verifyBoards', { boards: refs });
    for (const b of checked) {
      if (!b.ok) { dead.push(b.name); continue; }
      if (!boards.some((x) => x.ats === b.ats && x.token.toLowerCase() === b.token.toLowerCase())) { boards.push({ ats: b.ats, token: b.token, name: b.name }); added++; }
    }
  }
  fill(); touch();
  const skipped = [...misses, ...dead].filter(Boolean);
  msg.className = 'ok';
  msg.textContent = `Imported. Check the three parts below, then press Save and scan.${refs.length || misses.length ? `\n${added} of your companies added.` : ''}${skipped.length ? ` Not readable yet: ${skipped.slice(0, 8).join(', ')}. You can still paste job links from them into the deck.` : ''}`;
  $('section.step').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('#importBtn').addEventListener('click', () => importBundle($('#importBox').value));
$('#importFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) importBundle(await f.text()); e.target.value = ''; });

$('#exportBtn').addEventListener('click', () => {
  const { p, pr } = read(); const blob = new Blob([JSON.stringify(exportBundle({ profile: p, prefs: pr, boards }), null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'job-deck-setup.json' }); document.body.append(a); a.click(); a.remove(); toast('Saved as job-deck-setup.json. Your CV file is not inside it.');
});
$('#wipeBtn').addEventListener('click', async () => {
  if (!confirm('Erase your details, your cards and your list from this browser? This cannot be undone.')) return;
  await chrome.storage.local.clear(); dirty = false; location.reload();
});

fill();
