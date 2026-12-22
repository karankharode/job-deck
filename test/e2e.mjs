// End-to-end check in a real Chromium with the extension loaded. It fills forms and never submits.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
// Needs playwright-core. Point JD_NODE_MODULES at a folder that has it, and JD_CHROMIUM at a Chromium or Chrome for Testing binary.
const require = createRequire(process.env.JD_NODE_MODULES || import.meta.url);
const { chromium } = require('playwright-core');
const here = path.dirname(new URL(import.meta.url).pathname); const ext = path.resolve(here, '../extension'); const out = path.join(here, 'out');
const step = process.argv[2] || 'all';
const profileDir = process.env.JD_PROFILE || path.join(os.tmpdir(), 'jobdeck-e2e');
if (step === 'all' || step === 'fresh') fs.rmSync(profileDir, { recursive: true, force: true });
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: false, viewport: { width: 1360, height: 860 },
  executablePath: process.env.JD_CHROMIUM || undefined,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const log = (...a) => console.log(...a);
try {
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(sw.url()).host; const base = `chrome-extension://${id}`; log('extension id', id);
  const errors = []; const watch = (p) => { p.on('pageerror', (e) => errors.push(`${p.url().slice(0, 60)}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${p.url().slice(0, 60)}: ${m.text()}`); }); };
  ctx.on('page', watch);
  const helper = await ctx.newPage(); await helper.goto(`${base}/popup.html`);
  const store = (keys) => helper.evaluate((k) => chrome.storage.local.get(k), keys);

  if (step === 'all' || step === 'fresh' || step === 'setup') {
    await new Promise((r) => setTimeout(r, 1500));
    log('pages after install:', ctx.pages().map((p) => p.url().replace(base, '')).join(' | '));
    const p = await ctx.newPage(); await p.goto(`${base}/setup.html`);
    await p.fill('#importBox', 'Here is your setup:\n```json\n' + fs.readFileSync(path.join(here, 'demo-setup.json'), 'utf8') + '\n```\nCopy this block.');
    await p.click('#importBtn'); await p.waitForFunction(() => document.querySelector('#importMsg').className === 'ok', null, { timeout: 60000 });
    log('import says:', (await p.textContent('#importMsg')).replace(/\n/g, ' / '));
    await p.setInputFiles('#resumeFile', path.join(here, 'demo-cv.pdf'));
    await p.waitForFunction(() => /demo-cv/.test(document.querySelector('#resumeName').textContent));
    await p.screenshot({ path: path.join(out, '1-setup.png'), fullPage: true });
    await p.click('#saveScan'); await p.waitForURL(/deck\.html/);
    const t0 = Date.now();
    for (let i = 0; i < 300; i++) { const z = await store(['scan', 'progress']); if (z.scan && !z.progress) break; if (i % 10 === 0) log('  progress', JSON.stringify(z.progress)); await p.waitForTimeout(1000); }
    const s = (await store(['scan'])).scan; log(`scan took ${Math.round((Date.now() - t0) / 1000)}s:`, JSON.stringify({ ...s, failed: s.failed.length + ' failed: ' + s.failed.slice(0, 12).join(', ') }));
    await p.waitForTimeout(600); await p.screenshot({ path: path.join(out, '2-deck.png') });
    log('run line:', (await p.innerText('#run')).replace(/\n/g, ' '));
    log('tabs:', (await p.innerText('#tabs')).replace(/\n/g, ' '));
    log('rows:', (await p.locator('#rows button').allInnerTexts()).map((t) => t.replace(/\n/g, ' ')).join(' || '));
    log('card:', (await p.innerText('#stage')).replace(/\n+/g, ' | ').slice(0, 900));
    await p.close();
  }
  if (step === 'all' || step === 'practice') {
    const p = await ctx.newPage(); await p.goto(`${base}/practice.html`);
    await p.locator('#go').click(); await p.waitForSelector('.box');
    const vals = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('input,select,textarea')].map((e) => [e.id || e.name + ':' + e.value, e.type === 'radio' || e.type === 'checkbox' ? e.checked : e.type === 'file' ? [...e.files].map((f) => `${f.name} ${f.size}b`).join() : e.value])));
    log('practice values:', JSON.stringify(vals));
    log('panel:', (await p.locator('.box').innerText()).replace(/\n+/g, ' | '));
    await p.screenshot({ path: path.join(out, '3-practice.png'), fullPage: true });
    await p.locator('#sent').click(); await p.waitForTimeout(700); log('after sent:', (await store(['jobs'])).jobs ? Object.values((await store(['jobs'])).jobs).filter((j) => j.status === 'applied').map((j) => j.title + ' / ' + j.company).join(';') : '');
    await p.close();
  }
  if (step === 'all' || step === 'real') {
    const { jobs } = await store(['jobs']); const list = Object.values(jobs || {});
    for (const ats of ['greenhouse', 'lever', 'ashby']) {
      const j = list.filter((x) => x.ats === ats).sort((a, b) => b.score - a.score)[0];
      if (!j) { log(ats, ': no job in the deck to try'); continue; }
      const p = await ctx.newPage();
      try {
        await p.goto(j.formUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForTimeout(5000);
        log(`\n${ats}: ${j.title} @ ${j.company}\n  form: ${j.formUrl}\n  landed: ${p.url()}`);
        let frame = null;
        for (let i = 0; i < 20 && !frame; i++) { for (const f of p.frames()) { if (await f.locator('#go').count().catch(() => 0)) { frame = f; break; } } if (!frame) await p.waitForTimeout(1000); }
        if (!frame) { log('  no pill appeared. frames:', p.frames().map((f) => f.url().slice(0, 70)).join(' | ')); await p.screenshot({ path: path.join(out, `4-${ats}.png`) }); continue; }
        await frame.locator('#go').click(); await frame.waitForSelector('.box', { timeout: 60000 });
        log('  panel:', (await frame.locator('.box').innerText()).replace(/\n+/g, ' | ').slice(0, 1200));
        const filled = await frame.evaluate(() => (window.__jobDeck?.last?.done || []).map((d) => `${d.name}=${(d.el.value || '').slice(0, 40)}`));
        log('  filled:', filled.join(' ; '));
        const files = await frame.evaluate(() => [...document.querySelectorAll('input[type=file]')].map((f) => `${f.id || f.name}:${[...f.files].map((x) => x.name).join()}`));
        log('  file inputs:', files.join(' ; '));
        await p.screenshot({ path: path.join(out, `4-${ats}.png`), fullPage: true });
      } catch (e) { log(`  ${ats} error:`, e.message.split('\n')[0]); } finally { await p.close(); }
    }
  }
  if (step === 'url') {
    const p = await ctx.newPage(); await p.goto(process.argv[3], { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#go', { timeout: 30000 });
    await p.locator('#go').click(); await p.waitForSelector('.box', { timeout: 60000 });
    log('panel:', (await p.locator('.box').innerText()).replace(/\n+/g, ' | ').slice(0, 1500));
    log('fields:', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('input,textarea,select')].filter((e) => e.getAttribute('aria-hidden') !== 'true' && !/iti__|recaptcha/.test(e.className + e.id) && !['hidden', 'checkbox'].includes(e.type)).map((e) => { const c = e.closest('.select__control'); return `${(e.labels?.[0]?.innerText || e.id).slice(0, 38)} = ${e.type === 'file' ? [...e.files].map((f) => f.name).join() : c ? (c.querySelector('[class*=single-value]')?.innerText || '') : e.value.slice(0, 40)}`; }))));
    await p.setViewportSize({ width: 1360, height: 860 }); await p.evaluate(() => window.scrollTo(0, 500)); await p.waitForTimeout(400); await p.screenshot({ path: path.join(out, '6-url.png') });
    await p.close();
  }
  if (step === 'paste') {
    const r1 = await helper.evaluate((u) => chrome.runtime.sendMessage({ type: 'addByUrl', url: u }), 'https://job-boards.greenhouse.io/anthropic/jobs/4976314008');
    log('paste greenhouse:', JSON.stringify({ title: r1.job?.title, company: r1.job?.company, status: r1.job?.status, fits: r1.job?.fits?.slice(0, 4), err: r1.error, already: r1.already }));
    const r2 = await helper.evaluate((u) => chrome.runtime.sendMessage({ type: 'addByUrl', url: u }), 'https://www.example.com/careers/some-job-123');
    log('paste other site:', JSON.stringify({ title: r2.job?.title, company: r2.job?.company, manual: r2.job?.manual, err: r2.error }));
    const r3 = await helper.evaluate(() => chrome.runtime.sendMessage({ type: 'addByUrl', url: 'not a link' })); log('paste junk:', JSON.stringify(r3));
    const p = await ctx.newPage(); await p.goto(`${base}/deck.html`); await p.click('text=Saved'); await p.waitForTimeout(400);
    await p.click('text=Hand to Claude'); await p.waitForTimeout(300); log('toast:', await p.innerText('.toast'));
    await p.check('#blur'); await p.waitForTimeout(300); await p.screenshot({ path: path.join(out, '7-saved-blur.png') }); await p.uncheck('#blur'); await p.close();
  }
  if (step === 'popup') {
    const p = await ctx.newPage(); await p.setViewportSize({ width: 340, height: 300 }); await p.goto(`${base}/popup.html`); await p.waitForTimeout(500); await p.screenshot({ path: path.join(out, '5-popup.png') }); await p.close();
  }
  log('\npage errors:', errors.length ? errors.slice(0, 15).join('\n  ') : 'none');
} finally { await ctx.close(); }
