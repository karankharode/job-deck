import { $, h, send, toast, copy, today, noteFor, peopleNote, peopleUrl, claudeBrief } from './lib/ui.js';
import { ago } from './lib/match.js';

const S = { jobs: {}, prefs: {}, profile: {}, scan: null, progress: null, tab: 'today', sel: null };
const fmt = (n) => Number(n || 0).toLocaleString('en-US');

const PILES = {
  today: { name: 'Today', pick: (j) => j.day === today() && ['new', 'started', 'saved'].includes(j.status), sort: (a, b) => (b.score - a.score) },
  matches: { name: 'Matches', pick: (j) => j.status === 'new', sort: (a, b) => (b.score - a.score) || ((b.postedAt || 0) - (a.postedAt || 0)) },
  saved: { name: 'Saved', pick: (j) => ['saved', 'started'].includes(j.status), sort: (a, b) => (b.touchedAt || b.firstSeen) - (a.touchedAt || a.firstSeen) },
  applied: { name: 'Applied', pick: (j) => j.status === 'applied', sort: (a, b) => (b.appliedAt || 0) - (a.appliedAt || 0) },
  closed: { name: 'Closed', pick: (j) => ['closed', 'skipped'].includes(j.status), sort: (a, b) => (b.closedAt || b.touchedAt || 0) - (a.closedAt || a.touchedAt || 0) },
};
const pile = (tab) => Object.values(S.jobs).filter(PILES[tab].pick).sort(PILES[tab].sort);

const shown = {}; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function num(key, to, cls, label) {
  const out = h('span', {}); const from = calm ? to : (shown[key] ?? 0); const t0 = performance.now(); const ms = Math.abs(to - from) > 40 ? 700 : 350;
  const tick = (t) => { if (!out.isConnected && t !== t0) return; const k = Math.max(0, Math.min(1, (t - t0) / ms)); const v = Math.round(from + (to - from) * (1 - (1 - k) ** 3)); shown[key] = v; out.textContent = fmt(v); if (k < 1) requestAnimationFrame(tick); };
  out.textContent = fmt(from); if (from !== to) requestAnimationFrame(tick); else shown[key] = to;
  return h('div', { class: `n ${cls}` }, out, h('small', {}, label));
}
function drawRun() {
  const run = $('#run'); const sc = S.scan; const bar = $('#bar');
  if (S.progress) {
    const p = S.progress;
    bar.hidden = false; bar.firstElementChild.style.width = `${Math.round(100 * p.done / Math.max(1, p.total))}%`;
    run.replaceChildren(
      num('checked', p.checked || 0, '', 'listings read so far'),
      num('matched', p.matched || 0, '', 'match your roles'),
      h('div', { class: 'when' }, `Reading the job feed of company ${fmt(Math.min(p.done + 1, p.total))} of ${fmt(p.total)}.`));
    return;
  }
  bar.hidden = true;
  if (!(S.prefs.titles || []).length) { run.replaceChildren(h('div', { class: 'n' }, 'Not set up yet')); return; }
  if (!sc) { run.replaceChildren(h('div', { class: 'n' }, 'No scan yet', h('small', {}, 'press Scan now'))); return; }
  const fresh = pile('today').filter((j) => j.status === 'new').length;
  const when = new Date(sc.finishedAt); const sameDay = sc.day === today();
  run.replaceChildren(
    num('checked', sc.checked, '', 'listings checked'),
    num('matched', pile('matches').length, '', 'match your roles'),
    num('fresh', fresh, 'new', 'fresh for today'),
    h('div', { class: 'when' }, `Last scan ${sameDay ? 'today' : when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. ${fmt(sc.boardsOk)} of ${fmt(sc.boards)} companies answered.${sc.closed ? ` ${fmt(sc.closed)} of your cards closed since the scan before.` : ''}`),
  );
}

function drawTabs() {
  $('#tabs').replaceChildren(...Object.entries(PILES).map(([k, p]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === k), onclick: () => { S.tab = k; S.sel = null; draw(); } }, p.name, h('span', {}, String(pile(k).length)))));
}

function drawRows(list) {
  const rows = $('#rows');
  rows.replaceChildren(...list.map((j) => h('button', { type: 'button', 'aria-current': String(j.id === S.sel), 'data-id': j.id, onclick: () => { S.sel = j.id; draw(); } },
    h('i', { class: `dot ${j.status}` }),
    h('span', { class: 't' }, j.title, ' ', h('em', { class: 'co' }, j.company)),
    h('span', { class: 'a' }, j.status === 'applied' ? `applied ${ago(j.appliedAt)}` : ago(j.postedAt)))));
  rows.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
}

function tabLabel(j) {
  if (j.status === 'applied') { const d = Math.floor((Date.now() - j.appliedAt) / 864e5); return [d >= 7 ? `Applied ${ago(j.appliedAt)}. Time to follow up` : `Applied ${ago(j.appliedAt)}`, 'sage']; }
  if (j.status === 'closed') return ['This posting closed', 'quiet'];
  if (j.status === 'skipped') return ['Skipped', 'quiet'];
  if (j.status === 'started') return ['Form opened, not sent yet', ''];
  if (j.status === 'saved') return [j.pasted ? 'Added by you' : 'Saved', ''];
  return [j.day === today() ? 'New today' : 'Match', ''];
}

function card(j) {
  const [label, tone] = tabLabel(j); const note = noteFor(S.blur ? { ...j, company: 'your company' } : j, S.profile);
  const have = Number(S.profile.years) || null;
  const yearsMet = j.asksYears && have && have >= j.asksYears;
  const gapBits = [j.gaps?.slice(0, 5).join(', '), j.asksYears && !yearsMet ? `asks ${j.asksYears}+ years${have ? `, you have ${have}` : ''}` : ''].filter(Boolean);
  const fitBits = [j.fits?.slice(0, 7).join(', '), yearsMet ? `asks ${j.asksYears}+ years, you have ${have}` : ''].filter(Boolean);
  const act = (text, fn) => h('button', { class: 'link', type: 'button', onclick: fn }, text);
  return h('article', { class: 'card' },
    h('div', { class: `tab ${tone}` }, label),
    h('h2', {}, j.title),
    h('p', { class: 'org' }, h('b', { class: 'co' }, j.company), j.location ? ` · ${j.location}` : '', ` · posted ${ago(j.postedAt)}`),
    h('div', { class: 'rows' },
      j.desc
        ? [h('div', { class: 'row fit' }, h('b', {}, 'Fits'), h('span', {}, fitBits.length ? fitBits.join(' · ') : 'Nothing from your CV is named in this posting.')),
          gapBits.length ? h('div', { class: 'row gap' }, h('b', {}, 'Gap'), h('span', {}, gapBits.join(' · '))) : null]
        : h('div', { class: 'row gap' }, h('b', {}, 'Fits'), h('span', {}, 'This feed gave no description. Open the posting to read it.'))),
    h('div', { class: 'note' }, h('small', {}, note ? 'Your note, ready to paste' : 'No note yet'), h('p', {}, note || 'Add a short pitch in Setup and it shows here on every card.')),
    j.status === 'closed' ? h('p', { class: 'flag' }, 'The company took this posting down. No need to spend time on it.') : null,
    h('div', { class: 'acts' },
      h('button', { class: 'btn ghost', type: 'button', disabled: !note, onclick: () => doCopy(j) }, 'Copy note'),
      h('button', { class: 'btn go', type: 'button', onclick: () => openForm(j) }, 'Open apply page')),
    h('div', { class: 'more' },
      j.status === 'applied' ? act('Not applied yet', () => mark(j, 'started')) : act('I applied', () => mark(j, 'applied')),
      ['saved', 'started'].includes(j.status) ? null : act('Save', () => mark(j, 'saved')),
      j.status === 'skipped' ? act('Bring back', () => mark(j, 'new')) : act('Skip', () => mark(j, 'skipped')),
      act('Hand to Claude', async () => { await copy(claudeBrief(j, S.profile)); toast('Brief copied. Paste it into Claude in Chrome.'); }),
      act('Find people', async () => { await copy(peopleNote(j, S.profile)); toast('A short note is copied. LinkedIn search is opening.'); chrome.tabs.create({ url: peopleUrl(j) }); }),
      h('a', { class: 'link', href: j.url, target: '_blank', rel: 'noopener' }, 'See the posting')));
}

function drawStage(list) {
  const stage = $('#stage'); const j = S.jobs[S.sel];
  $('#keys').hidden = !j;
  if (j) { stage.replaceChildren(card(j)); return; }
  const setup = !(S.prefs.titles || []).length;
  const box = h('div', { class: 'empty' });
  if (S.progress) box.append(h('b', {}, 'Reading the job feeds'), 'Your cards land here when the scan ends. About half a minute.');
  else if (setup) box.append(h('b', {}, 'Tell Job Deck what you are looking for'), 'Two minutes: the roles you want, the places you accept, and your details for the forms.', h('a', { class: 'btn go', href: 'setup.html' }, 'Start setup'));
  else if (!S.scan) box.append(h('b', {}, 'Ready for the first scan'), 'It reads the public job feeds of the companies on your list. About a minute.', h('button', { class: 'btn go', type: 'button', onclick: runScan }, 'Scan now'));
  else if (S.tab === 'today') box.append(h('b', {}, list.length ? 'Pick a card' : 'Today\u2019s cards are done'), `${fmt(pile('matches').filter((x) => !x.day).length)} more listings match your roles.`, h('button', { class: 'btn go', type: 'button', onclick: async () => { const r = await send('dealMore'); toast(r.dealt ? `${r.dealt} more cards dealt.` : 'No more matches right now.'); } }, 'Deal me more'));
  else box.append(h('b', {}, 'Nothing here yet'), { matches: 'Matches fill up after a scan.', saved: 'Cards you save or open land here.', applied: 'Press "I applied" on a card after you submit the form.', closed: 'Postings that close, and cards you skip, land here.' }[S.tab]);
  stage.replaceChildren(box);
}

function draw() {
  document.body.classList.toggle('blur', !!S.blur); $('#blur').checked = !!S.blur;
  drawRun(); drawTabs();
  const list = pile(S.tab);
  if (!S.sel || !list.some((j) => j.id === S.sel)) S.sel = list[0]?.id || null;
  drawRows(list); drawStage(list);
  $('#scan').disabled = !!S.progress || !(S.prefs.titles || []).length;
  document.title = `Job Deck${pile('today').filter((j) => j.status === 'new').length ? ` (${pile('today').filter((j) => j.status === 'new').length})` : ''}`;
}

async function doCopy(j) { const n = noteFor(j, S.profile); if (!n) return; await copy(n); toast('Note copied.'); }
async function openForm(j) { chrome.tabs.create({ url: j.formUrl || j.url }); await send('started', { id: j.id }); }
async function mark(j, status) {
  const list = pile(S.tab); const i = list.findIndex((x) => x.id === j.id);
  await send('setStatus', { id: j.id, status });
  toast({ applied: 'Marked as applied.', saved: 'Saved.', skipped: 'Skipped.', new: 'Back in the pile.', started: 'Moved back to Saved.' }[status]);
  const next = list[i + 1] || list[i - 1]; if (next) S.sel = next.id;
}
async function runScan() {
  $('#scan').disabled = true;
  const r = await send('scan');
  if (r?.error === 'setup') toast('Set up your roles first.');
  else if (r?.busy) toast('A scan is already running.');
  else if (r?.finishedAt) toast(`${fmt(r.checked)} listings checked. ${fmt(r.added)} new matches.${r.failed?.length ? ` ${r.failed.length} companies did not answer.` : ''}`);
}

$('#scan').addEventListener('click', runScan);
$('#blur').addEventListener('change', (e) => chrome.storage.local.set({ blur: e.target.checked }));
$('#paste').addEventListener('submit', async (e) => {
  e.preventDefault(); const url = $('#url').value.trim(); if (!url) return;
  const r = await send('addByUrl', { url });
  if (r.error) { toast(r.error); return; }
  $('#url').value = ''; S.tab = 'saved'; S.sel = r.job.id;
  toast(r.already ? 'That job is already in your deck.' : r.job.manual ? 'Card added. This site has no feed I can read, so open it to see the details.' : r.watching ? `Card added. I will also watch ${r.job.company} from now on.` : 'Card added.');
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  const list = pile(S.tab); const i = list.findIndex((x) => x.id === S.sel); const j = S.jobs[S.sel]; const k = e.key.toLowerCase();
  if ((k === 'arrowdown' || k === 'j') && list[i + 1]) { S.sel = list[i + 1].id; draw(); e.preventDefault(); }
  else if ((k === 'arrowup' || k === 'k') && list[i - 1]) { S.sel = list[i - 1].id; draw(); e.preventDefault(); }
  else if (!j) return;
  else if (k === 'o') openForm(j); else if (k === 'c') doCopy(j); else if (k === 's') mark(j, 'saved'); else if (k === 'x') mark(j, 'skipped'); else if (k === 'a') mark(j, 'applied');
});

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  for (const k of ['jobs', 'prefs', 'profile', 'scan', 'progress', 'blur']) if (k in ch) S[k] = ch[k].newValue ?? (k === 'jobs' || k === 'prefs' || k === 'profile' ? {} : null);
  draw();
});
Object.assign(S, await chrome.storage.local.get(['jobs', 'prefs', 'profile', 'scan', 'progress', 'blur']));
S.jobs ||= {}; S.prefs ||= {}; S.profile ||= {};
draw();
if (new URLSearchParams(location.search).get('scan') === '1' && (S.prefs.titles || []).length) runScan();
