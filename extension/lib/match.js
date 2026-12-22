// Decides which listings become cards, and what each card says about fit.
// Everything here is plain text matching against what the user typed. Nothing is guessed or invented.

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B0 = '(^|[^a-z0-9+#])'; const B1 = '(?![a-z0-9+#])';

export function termRe(term) {
  const t = String(term || '').trim().toLowerCase();
  if (!t) return null;
  return new RegExp(B0 + esc(t).replace(/\s+/g, '[\\s\\-/]+') + B1, 'i');
}
const any = (terms, text) => (terms || []).some((t) => { const re = termRe(t); return re && re.test(text); });

export function titleOk(title, prefs) {
  if (!(prefs.titles || []).length) return false;
  return any(prefs.titles, title) && !any(prefs.avoid, title);
}

const OPEN_REMOTE = /^(remote|anywhere|worldwide|global|distributed|remote[\s\-–,]*(worldwide|global|anywhere))$/i;

/** places: words the user accepts. remote: 'any' | 'mine' | 'none'. */
export function locationOk(job, prefs) {
  const loc = job.location || '';
  const places = prefs.places || [];
  const inPlace = any(places, loc);
  const isRemote = job.remote || /remote|anywhere|worldwide/i.test(loc);
  if (!places.length) return prefs.remote === 'none' ? !isRemote : true;
  if (inPlace) return !(isRemote && prefs.remote === 'none' && !/hybrid|on-?site/i.test(loc));
  if (isRemote && prefs.remote === 'any') return true;
  if (isRemote && prefs.remote === 'mine') return loc.split(/[·;|]/).some((part) => OPEN_REMOTE.test(part.trim())) || !loc.trim();
  return false;
}

export function ageDays(job, now = Date.now()) {
  return job.postedAt ? Math.max(0, Math.floor((now - job.postedAt) / 864e5)) : null;
}

export function parseVocab(txt) {
  return txt.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const [name, ...alias] = l.split('|');
    return { name, res: [name, ...alias].map(termRe).filter(Boolean) };
  });
}

const firstHit = (entry, text) => { let best = -1; for (const re of entry.res) { const m = re.exec(text); if (m && (best < 0 || m.index < best)) best = m.index; } return best; };

/** Skills the posting names, split into the ones the user's CV also names (fits) and the rest (gaps). */
export function analyse(job, profile, vocab) {
  const jd = `${job.title}\n${job.desc || ''}`;
  const mine = `${profile.cvText || ''}\n${(profile.skills || []).join('\n')}\n${profile.headline || ''}`;
  const found = [];
  for (const e of vocab) { const at = firstHit(e, jd); if (at >= 0) found.push({ name: e.name, at, have: firstHit(e, mine) >= 0 }); }
  found.sort((a, b) => a.at - b.at);
  const fits = found.filter((f) => f.have).map((f) => f.name);
  const gaps = found.filter((f) => !f.have).map((f) => f.name);
  let asksYears = null;
  const ym = /(\d{1,2})\s*\+?\s*(?:(?:-|to|–)\s*\d{1,2}\s*\+?\s*)?(?:years|yrs)/i.exec(job.desc || '');
  if (ym) { const n = parseInt(ym[1], 10); if (n > 0 && n < 30) asksYears = n; }
  const have = Number(profile.years) || null;
  const total = fits.length + gaps.length;
  let score = 40;                                             // it already passed the title filter
  score += total ? Math.round(40 * (fits.length / total)) : 15; // unknown description sits in the middle
  const age = ageDays(job);
  score += age == null ? 5 : age <= 3 ? 15 : age <= 10 ? 10 : age <= 21 ? 5 : 0;
  if (asksYears && have) score += have >= asksYears ? 5 : have + 2 >= asksYears ? 0 : -15;
  return { fits, gaps, asksYears, score: Math.max(0, Math.min(100, score)) };
}

export function ago(ms, now = Date.now()) {
  if (!ms) return 'date not shown';
  const d = Math.floor((now - ms) / 864e5);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : d < 60 ? 'a month ago' : `${Math.floor(d / 30)} months ago`;
}
