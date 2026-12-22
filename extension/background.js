// Job Deck: the part that runs in the background.
// Once a day it reads the public job feeds of the watched companies, keeps the listings that match
// the user's roles and places, notices the ones that closed, and deals a small stack of cards for today.
// It never opens, fills or submits anything by itself.

import { fetchBoard, fetchJob, parseJobUrl, prettyToken } from './lib/ats.js';
import { titleOk, locationOk, ageDays, analyse, parseVocab } from './lib/match.js';

export const DEFAULT_PREFS = { titles: [], avoid: ['Intern', 'Internship'], places: [], remote: 'mine', maxAgeDays: 30, dailyCap: 5, scanHour: 8, useStarter: true };

const get = (keys) => chrome.storage.local.get(keys);
const set = (obj) => chrome.storage.local.set(obj);
const today = () => new Date().toLocaleDateString('en-CA');
const key = (b) => `${b.ats}:${String(b.token).toLowerCase()}`;

let starterCache = null; let vocabCache = null;
async function starterBoards() {
  if (!starterCache) starterCache = (await (await fetch(chrome.runtime.getURL('data/boards.json'))).json()).boards;
  return starterCache;
}
async function vocab() {
  if (!vocabCache) vocabCache = parseVocab(await (await fetch(chrome.runtime.getURL('data/skills.txt'))).text());
  return vocabCache;
}

async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

async function watched(prefs, mine) {
  const starter = prefs.useStarter === false ? [] : await starterBoards();
  const seen = new Set(); const out = [];
  for (const b of [...(mine || []), ...starter]) { const k = key(b); if (!seen.has(k)) { seen.add(k); out.push(b); } }
  return out;
}

/** Picks today's cards: best score first, at most two from one company. */
function deal(jobs, prefs, day, extra = 0) {
  const list = Object.values(jobs);
  const mine = list.filter((j) => j.day === day);
  let room = Math.max(0, (prefs.dailyCap || 5) - mine.filter((j) => !j.manual).length) + extra;
  const perCo = {}; for (const j of mine) perCo[j.company] = (perCo[j.company] || 0) + 1;
  const pile = list.filter((j) => j.status === 'new' && !j.day).sort((a, b) => (b.score - a.score) || ((b.postedAt || 0) - (a.postedAt || 0)));
  let dealt = 0;
  for (const j of pile) {
    if (room <= 0) break;
    if ((perCo[j.company] || 0) >= 2) continue;
    if (list.some((x) => x.day === day && x.company === j.company && x.title === j.title)) continue;   // same role posted twice
    j.day = day; perCo[j.company] = (perCo[j.company] || 0) + 1; room--; dealt++;
  }
  return dealt;
}

async function badge(jobs) {
  const d = today();
  const n = Object.values(jobs || {}).filter((j) => j.day === d && j.status === 'new').length;
  await chrome.action.setBadgeBackgroundColor({ color: '#FFCB3C' });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#141416' });
  await chrome.action.setBadgeText({ text: n ? String(n) : '' });
}

let running = false;
async function scan() {
  if (running) return { busy: true };
  running = true;
  try {
    const st = await get(['prefs', 'profile', 'boards', 'jobs']);
    const prefs = { ...DEFAULT_PREFS, ...(st.prefs || {}) }; const profile = st.profile || {}; const jobs = st.jobs || {};
    if (!prefs.titles.length) return { error: 'setup' };
    const boards = await watched(prefs, st.boards); const V = await vocab();
    const now = Date.now(); const day = today();
    const stats = { day, startedAt: now, boards: boards.length, boardsOk: 0, checked: 0, matched: 0, added: 0, closed: 0, failed: [] };
    const okBoards = new Set(); const openIds = new Set(); const fresh = [];
    let done = 0;
    await set({ progress: { done: 0, total: boards.length } });
    await pool(boards, 6, async (b) => {
      try {
        const list = await fetchBoard(b);
        okBoards.add(key(b)); stats.boardsOk++; stats.checked += list.length;
        for (const j of list) {
          openIds.add(j.id);
          if (!titleOk(j.title, prefs) || !locationOk(j, prefs)) continue;
          const known = jobs[j.id]; const age = ageDays(j, now);
          if (!known && age != null && age > prefs.maxAgeDays) continue;
          stats.matched++;
          if (known) {
            known.lastSeen = now; known.title = j.title; known.location = j.location;
            if (known.status === 'closed') { known.status = known.prev || 'new'; delete known.closedAt; }
          } else fresh.push(j);
        }
      } catch (e) { stats.failed.push(b.name || b.token); }
      done++;
      if (done % 3 === 0 || done === boards.length) await set({ progress: { done, total: boards.length, checked: stats.checked, matched: stats.matched } });   // also keeps this worker awake
    });

    for (const j of Object.values(jobs)) {
      if (j.manual || !okBoards.has(key(j)) || openIds.has(j.id)) continue;
      if (['new', 'saved', 'started'].includes(j.status)) { j.prev = j.status; j.status = 'closed'; j.closedAt = now; stats.closed++; }
    }

    fresh.sort((a, b) => (b.postedAt || 0) - (a.postedAt || 0));
    const needDesc = fresh.filter((j) => !j.desc && j.ats === 'greenhouse').slice(0, 80);
    await pool(needDesc, 5, async (j) => { try { j.desc = (await fetchJob({ ats: j.ats, token: j.token, name: j.company }, j.id.split(':')[2])).desc; } catch { /* card still works without it */ } });
    for (const j of fresh) { Object.assign(j, analyse(j, profile, V)); j.status = 'new'; j.firstSeen = now; j.lastSeen = now; jobs[j.id] = j; stats.added++; }

    // keep the pile small: drop old closed/skipped cards and the weakest of a very long backlog
    for (const [id, j] of Object.entries(jobs)) if (['closed', 'skipped'].includes(j.status) && now - (j.closedAt || j.touchedAt || j.lastSeen || now) > 45 * 864e5) delete jobs[id];
    const backlog = Object.values(jobs).filter((j) => j.status === 'new' && !j.day).sort((a, b) => b.score - a.score);
    for (const j of backlog.slice(500)) delete jobs[j.id];

    stats.dealt = deal(jobs, prefs, day);
    stats.finishedAt = Date.now();
    await set({ jobs, scan: stats, progress: null });
    await badge(jobs);
    return stats;
  } finally { running = false; }
}

function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }

async function boardFor(ref) {
  const st = await get(['boards']); const starter = await starterBoards();
  return [...(st.boards || []), ...starter].find((b) => key(b) === key(ref)) || { ats: ref.ats, token: ref.token, name: prettyToken(ref.token) };
}

async function addByUrl(url, page) {
  const st = await get(['prefs', 'profile', 'boards', 'jobs']); const jobs = st.jobs || {}; const profile = st.profile || {};
  const ref = parseJobUrl(url); const now = Date.now(); let job = null; let watching = false;
  if (ref && ref.token && ref.jobId) {
    const board = await boardFor(ref);
    try { job = await fetchJob(board, ref.jobId); } catch { job = null; }
    if (job) {
      const boards = st.boards || []; const starter = await starterBoards();
      if (![...boards, ...starter].some((b) => key(b) === key(board))) { boards.push(board); await set({ boards }); watching = true; }
    }
  }
  if (!job) {
    let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return { error: 'That does not look like a link.' }; }
    job = { id: `web:${hash(url)}`, ats: 'web', token: host, manual: true, company: page?.company || host, title: page?.title || 'Saved job link', location: page?.location || '', remote: false, url, formUrl: url, postedAt: page?.postedAt || null, desc: (page?.desc || '').slice(0, 9000) };
  }
  const known = jobs[job.id];
  if (known) { known.day = today(); if (['new', 'closed', 'skipped'].includes(known.status)) known.status = 'saved'; await set({ jobs }); return { job: known, already: true }; }
  Object.assign(job, analyse(job, profile, await vocab()), { status: 'saved', firstSeen: now, lastSeen: now, day: today(), pasted: true });
  jobs[job.id] = job; await set({ jobs }); await badge(jobs);
  return { job, watching };
}

function findByUrl(jobs, url) {
  const ref = parseJobUrl(url); const list = Object.values(jobs);
  if (ref && ref.jobId) { const hit = list.find((j) => j.ats === ref.ats && j.id.endsWith(`:${ref.jobId}`) && (!ref.token || String(j.token).toLowerCase() === String(ref.token).toLowerCase())); if (hit) return hit; }
  const clean = String(url).split(/[?#]/)[0].replace(/\/(apply|application)\/?$/, '');
  return list.find((j) => [j.url, j.formUrl].some((u) => u && u.split(/[?#]/)[0].replace(/\/(apply|application)\/?$/, '') === clean)) || null;
}

async function setStatus(id, status) {
  const { jobs = {} } = await get(['jobs']); const j = jobs[id]; if (!j) return { error: 'gone' };
  j.status = status; j.touchedAt = Date.now();
  if (status === 'applied') j.appliedAt = Date.now();
  if (status !== 'applied') delete j.appliedAt;
  await set({ jobs }); await badge(jobs); return { job: j };
}

async function verifyBoards(list) {
  const out = [];
  await pool((list || []).slice(0, 60), 5, async (b) => {
    const board = { ats: b.ats, token: b.token, name: b.name || prettyToken(b.token) };
    try { const jobs = await fetchBoard(board); out.push({ ...board, ok: true, n: jobs.length }); } catch { out.push({ ...board, ok: false }); }
  });
  return out;
}

const handlers = {
  scan: () => scan(),
  dealMore: async () => { const st = await get(['jobs', 'prefs']); const jobs = st.jobs || {}; const prefs = { ...DEFAULT_PREFS, ...(st.prefs || {}) }; const n = deal(jobs, prefs, today(), prefs.dailyCap || 5); await set({ jobs }); await badge(jobs); return { dealt: n }; },
  addByUrl: (m) => addByUrl(m.url, m.page),
  setStatus: (m) => setStatus(m.id, m.status),
  applied: async (m) => { const { jobs = {} } = await get(['jobs']); const j = findByUrl(jobs, m.url); if (j) return setStatus(j.id, 'applied'); const r = await addByUrl(m.url, m.page); return r.job ? setStatus(r.job.id, 'applied') : r; },
  started: async (m) => { const { jobs = {} } = await get(['jobs']); const j = m.id ? jobs[m.id] : findByUrl(jobs, m.url); if (j && ['new', 'saved'].includes(j.status)) return setStatus(j.id, 'started'); return { job: j || null }; },
  jobForUrl: async (m) => { const { jobs = {} } = await get(['jobs']); return { job: findByUrl(jobs, m.url) }; },
  reanalyse: async () => { const st = await get(['jobs', 'profile']); const jobs = st.jobs || {}; const V = await vocab(); for (const j of Object.values(jobs)) Object.assign(j, analyse(j, st.profile || {}, V)); await set({ jobs }); return { n: Object.keys(jobs).length }; },
  verifyBoards: async (m) => ({ boards: await verifyBoards(m.boards) }),
  boardFromUrl: async (m) => { const ref = parseJobUrl(m.url); if (!ref || !ref.token) return { error: 'I can read Greenhouse, Lever and Ashby careers links. This one is something else.' }; const [b] = await verifyBoards([{ ...ref, name: m.name }]); return b.ok ? { board: b } : { error: 'That board did not answer. Check the link.' }; },
  starter: async () => ({ boards: await starterBoards() }),
  openDeck: async () => { await chrome.tabs.create({ url: chrome.runtime.getURL('deck.html') }); return {}; },
  openSetup: async () => { await chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') }); return {}; },
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const fn = handlers[msg?.type];
  if (!fn) return false;
  Promise.resolve().then(() => fn(msg)).then((r) => reply(r ?? {}), (e) => reply({ error: String(e?.message || e) }));
  return true;
});

async function maybeScan() {
  const st = await get(['prefs', 'scan']); const prefs = { ...DEFAULT_PREFS, ...(st.prefs || {}) };
  if (!prefs.titles.length) return;
  if (st.scan?.day === today()) return;
  if (new Date().getHours() < (prefs.scanHour ?? 8)) return;
  await scan();
}

chrome.runtime.onInstalled.addListener(async (d) => {
  chrome.alarms.create('tick', { periodInMinutes: 60, delayInMinutes: 1 });
  const { prefs } = await get(['prefs']);
  if (d.reason === 'install' && !(prefs?.titles || []).length) chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') });
});
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create('tick', { periodInMinutes: 60, delayInMinutes: 1 }); maybeScan(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') maybeScan(); });
