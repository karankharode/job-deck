import { $, send, today } from './lib/ui.js';

const st = await chrome.storage.local.get(['jobs', 'prefs', 'scan']);
const fresh = Object.values(st.jobs || {}).filter((j) => j.day === today() && j.status === 'new').length;
const ready = (st.prefs?.titles || []).length > 0;
$('#n').firstChild.textContent = ready ? String(fresh) : '';
$('#n small').textContent = ready ? (st.scan ? 'fresh for today' : 'no scan yet. Open your deck to start') : 'Not set up yet';
const say = (t) => { $('#msg').textContent = t; };
const tab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

$('#deck').addEventListener('click', () => { chrome.tabs.create({ url: chrome.runtime.getURL(ready ? 'deck.html' : 'setup.html') }); window.close(); });

$('#fill').addEventListener('click', async () => {
  const t = await tab(); if (!t?.id || !/^https?:/.test(t.url || '')) { say('Open an application form first.'); return; }
  say('Filling…');
  try {
    await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['fill.js'] });
    const frames = await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: async () => { const r = await window.__jobDeck?.run?.(); return r ? { done: r.done?.length || 0, left: r.left?.length || 0, setup: !!r.setup, fields: document.querySelectorAll('input,textarea,select').length } : null; } });
    const best = frames.map((f) => f.result).filter(Boolean).sort((a, b) => (b.done + b.left) - (a.done + a.left))[0];
    say(!best ? 'I found no form on this page.' : best.setup ? 'Set up your details first.' : `Filled ${best.done}. Left for you: ${best.left}. Read every answer before you submit.`);
  } catch (e) { say('This page does not let extensions in. Fill it by hand.'); }
});

$('#save').addEventListener('click', async () => {
  const t = await tab(); if (!t?.id || !/^https?:/.test(t.url || '')) { say('Open a job posting first.'); return; }
  let page = null;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => {
      const out = { title: '', company: '', location: '', desc: '', postedAt: null };
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try { const d = JSON.parse(s.textContent); const list = Array.isArray(d) ? d : d['@graph'] || [d];
          const jp = list.find((x) => x && (x['@type'] === 'JobPosting' || (Array.isArray(x['@type']) && x['@type'].includes('JobPosting'))));
          if (jp) { out.title = jp.title || ''; out.company = jp.hiringOrganization?.name || ''; const loc = [].concat(jp.jobLocation || [])[0]?.address; out.location = loc ? [loc.addressLocality, loc.addressRegion, loc.addressCountry?.name || loc.addressCountry].filter((v) => typeof v === 'string' && v).join(', ') : (jp.jobLocationType === 'TELECOMMUTE' ? 'Remote' : '');
            const div = document.createElement('div'); div.innerHTML = jp.description || ''; out.desc = div.innerText || div.textContent || ''; out.postedAt = Date.parse(jp.datePosted) || null; break; }
        } catch { /* next block */ }
      }
      if (!out.title) out.title = (document.querySelector('h1')?.innerText || document.title || '').trim().slice(0, 140);
      if (!out.company) out.company = document.querySelector('meta[property="og:site_name"]')?.content || '';
      if (!out.desc) out.desc = (document.querySelector('main, article, [role=main]')?.innerText || '').slice(0, 9000);
      return out;
    } });
    page = r?.result || null;
  } catch { /* the link alone is enough */ }
  const res = await send('addByUrl', { url: t.url, page });
  say(res.error ? res.error : res.already ? 'Already in your deck.' : `Saved: ${res.job.title}.`);
});
