// Reads the public job feeds that companies publish through Greenhouse, Lever and Ashby.
// No login, no scraping of pages: these are the same JSON feeds the companies' own careers pages use.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '-', hellip: '…', bull: '•' };

export function decodeEntities(s) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html) {
  return decodeEntities(String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|ul|ol|tr|section)>|<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const J = async (url) => {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
};

const toMs = (v) => { if (!v) return null; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };
const clip = (s) => String(s || '').slice(0, 9000);

export const FEEDS = {
  greenhouse: {
    list: (t) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs`,
    one: (t, id) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs/${encodeURIComponent(id)}`,
  },
  lever: {
    list: (t) => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}?mode=json`,
    one: (t, id) => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}/${encodeURIComponent(id)}`,
  },
  ashby: { list: (t) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t)}` },
};

function fromGreenhouse(board, j) {
  const loc = j.location?.name || '';
  return {
    id: `greenhouse:${board.token}:${j.id}`, ats: 'greenhouse', token: board.token, company: j.company_name || board.name,
    title: (j.title || '').trim(), location: loc, remote: /remote|anywhere/i.test(loc),
    url: j.absolute_url, formUrl: `https://job-boards.greenhouse.io/${board.token}/jobs/${j.id}`,
    postedAt: toMs(j.first_published) ?? toMs(j.updated_at), desc: j.content ? clip(htmlToText(decodeEntities(j.content))) : '',
  };
}
function fromLever(board, j) {
  const c = j.categories || {};
  const loc = [c.location, ...(c.allLocations || [])].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ');
  const lists = (j.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join('\n\n');
  return {
    id: `lever:${board.token}:${j.id}`, ats: 'lever', token: board.token, company: board.name,
    title: (j.text || '').trim(), location: loc, remote: j.workplaceType === 'remote' || /remote|anywhere/i.test(loc),
    url: j.hostedUrl, formUrl: j.applyUrl || `${j.hostedUrl}/apply`,
    postedAt: toMs(j.createdAt), desc: clip([j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n')),
  };
}
function fromAshby(board, j) {
  const loc = [j.location, ...(j.secondaryLocations || []).map((s) => s.location)].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ');
  return {
    id: `ashby:${board.token}:${j.id}`, ats: 'ashby', token: board.token, company: board.name,
    title: (j.title || '').trim(), location: loc, remote: !!j.isRemote || /remote|anywhere/i.test(loc),
    url: j.jobUrl, formUrl: j.applyUrl || `${j.jobUrl}/application`,
    postedAt: toMs(j.publishedAt), desc: clip(j.descriptionPlain || htmlToText(j.descriptionHtml)),
  };
}

/** All open jobs on one board, in one shape. Greenhouse lists come without the description. */
export async function fetchBoard(board) {
  const data = await J(FEEDS[board.ats].list(board.token));
  if (board.ats === 'greenhouse') return (data.jobs || []).map((j) => fromGreenhouse(board, j));
  if (board.ats === 'lever') return (Array.isArray(data) ? data : []).map((j) => fromLever(board, j));
  return (data.jobs || []).filter((j) => j.isListed !== false).map((j) => fromAshby(board, j));
}

/** The full posting for one job (used for Greenhouse descriptions and for pasted links). */
export async function fetchJob(board, jobId) {
  if (board.ats === 'greenhouse') return fromGreenhouse(board, await J(FEEDS.greenhouse.one(board.token, jobId)));
  if (board.ats === 'lever') return fromLever(board, await J(FEEDS.lever.one(board.token, jobId)));
  const all = await fetchBoard(board);
  const hit = all.find((j) => j.id.endsWith(`:${jobId}`));
  if (!hit) throw new Error('not found');
  return hit;
}

/** Works out which board (and job) a careers link points at. Returns null for sites we cannot read. */
export function parseJobUrl(raw) {
  let u; try { u = new URL(String(raw).trim()); } catch { return null; }
  const p = u.pathname.split('/').filter(Boolean); const h = u.hostname.toLowerCase();
  if (/(^|\.)greenhouse\.io$/.test(h)) {
    if (p[0] === 'embed') { const t = u.searchParams.get('for'); const id = u.searchParams.get('token'); return t ? { ats: 'greenhouse', token: t, jobId: id || null } : null; }
    if (p[0]) return { ats: 'greenhouse', token: p[0], jobId: p[1] === 'jobs' && p[2] ? p[2] : null };
  }
  if (h === 'jobs.lever.co' && p[0]) return { ats: 'lever', token: p[0], jobId: p[1] && p[1] !== 'apply' ? p[1] : null };
  if (h === 'jobs.ashbyhq.com' && p[0]) return { ats: 'ashby', token: decodeURIComponent(p[0]), jobId: p[1] && p[1] !== 'application' ? p[1] : null };
  const gh = u.searchParams.get('gh_jid');
  if (gh) return { ats: 'greenhouse', token: null, jobId: gh };
  return null;
}

export const prettyToken = (t) => String(t).replace(/[-_.]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
