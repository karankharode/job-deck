// Pings every candidate board's public job feed and keeps the ones that answer with open jobs.
// Run: node tools/verify-boards.mjs   -> writes extension/data/boards.json
import fs from 'node:fs';
const lines = fs.readFileSync(new URL('./candidates.txt', import.meta.url), 'utf8').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
const RX = {
  india: /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|gurgaon|gurugram|noida|chennai|delhi|ahmedabad|kolkata)\b/i,
  europe: /\b(london|united kingdom|uk|berlin|munich|germany|paris|france|amsterdam|netherlands|dublin|ireland|madrid|barcelona|spain|lisbon|portugal|stockholm|sweden|copenhagen|denmark|zurich|switzerland|warsaw|poland|europe|emea)\b/i,
  us: /\b(united states|usa|u\.s\.|san francisco|new york|nyc|seattle|austin|boston|chicago|los angeles|denver|atlanta|california|texas|washington)\b|, [A-Z]{2}\b/,
  remote: /\b(remote|anywhere|worldwide|distributed)\b/i,
};
const url = (ats, t) => ats === 'greenhouse' ? `https://boards-api.greenhouse.io/v1/boards/${t}/jobs`
  : ats === 'lever' ? `https://api.lever.co/v0/postings/${t}?mode=json`
  : `https://api.ashbyhq.com/posting-api/job-board/${t}`;
const locs = (ats, data) => ats === 'greenhouse' ? (data.jobs || []).map(j => j.location?.name || '')
  : ats === 'lever' ? (Array.isArray(data) ? data : []).map(j => [j.categories?.location, ...(j.categories?.allLocations || [])].join(' ; '))
  : (data.jobs || []).filter(j => j.isListed !== false).map(j => [j.location, ...(j.secondaryLocations || []).map(s => s.location), j.isRemote ? 'Remote' : ''].join(' ; '));
async function check(line) {
  const [key, name] = line.split('|'); const i = key.indexOf(':'); const ats = key.slice(0, i), token = key.slice(i + 1);
  try {
    const r = await fetch(url(ats, token), { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
    if (!r.ok) return { ats, token, name, ok: false, why: r.status };
    const L = locs(ats, await r.json());
    const c = { n: L.length }; for (const k in RX) c[k] = L.filter(s => RX[k].test(s)).length;
    return { ats, token, name: name || token, ok: L.length > 0, ...c };
  } catch (e) { return { ats, token, name, ok: false, why: String(e.message || e).slice(0, 60) }; }
}
const out = []; let i = 0;
await Promise.all(Array.from({ length: 8 }, async () => { while (i < lines.length) { const l = lines[i++]; out.push(await check(l)); } }));
const seen = new Set(); const good = out.filter(b => b.ok).sort((a, b) => a.name.localeCompare(b.name)).filter(b => { const k = b.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
const bad = out.filter(b => !b.ok);
fs.writeFileSync(new URL('../extension/data/boards.json', import.meta.url), JSON.stringify({ checked: new Date().toISOString().slice(0, 10), boards: good.map(({ ok, why, ...b }) => b) }));
console.log(`live ${good.length} / ${lines.length}; jobs ${good.reduce((s, b) => s + b.n, 0)}; india ${good.filter(b => b.india).length} boards / ${good.reduce((s, b) => s + b.india, 0)} jobs; europe ${good.filter(b => b.europe).length}; us ${good.filter(b => b.us).length}; remote ${good.filter(b => b.remote).length}`);
console.log('dead:', bad.map(b => `${b.ats}:${b.token}(${b.why ?? 0})`).join(' '));
