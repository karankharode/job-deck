// Job Deck: fills an application form from the details saved in this browser.
// It types into fields and attaches the CV. It never clicks Submit, never ticks consent boxes,
// never touches a captcha, and leaves demographic questions alone. Those belong to the person.
(() => {
  if (window.__jobDeck) return;
  const JD = (window.__jobDeck = { ran: false });
  const isExt = location.protocol === 'chrome-extension:';
  const send = (type, payload = {}) => { try { return chrome.runtime.sendMessage({ type, ...payload }); } catch { return Promise.resolve({}); } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').replace(/[*✱]/g, ' ').replace(/\((required|optional)\)/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const words = (s) => norm(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-\[\].]+/g, ' '));
  const SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'password', 'search', 'range', 'color', 'checkbox', 'radio', 'file']);
  const PERSONAL = /\b(gender|sex|race|racial|ethnic|ethnicity|veteran|disab|hispanic|latino|orientation|pronoun|date of birth|birthday|\bage\b|marital|religio|caste|nationality|transgender)/;

  function visible(el) { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none'; }

  function labelOf(el) {
    const bits = [];
    if (el.labels) for (const l of el.labels) bits.push(l.innerText || l.textContent);
    const lb = el.getAttribute('aria-labelledby');
    if (lb) for (const id of lb.split(/\s+/)) { const n = document.getElementById(id); if (n) bits.push(n.innerText || n.textContent); }
    if (!bits.join('').trim() && el.getAttribute('aria-label')) bits.push(el.getAttribute('aria-label'));
    if (!bits.join('').trim()) {
      let p = el.parentElement;
      for (let i = 0; i < 4 && p; i++, p = p.parentElement) {
        const lab = [...p.querySelectorAll('label, legend, [class*="label" i], [class*="question" i]')].find((n) => !n.contains(el) && (n.innerText || '').trim());
        if (lab) { bits.push(lab.innerText); break; }
      }
    }
    const uniq = []; for (const b of bits.map(norm)) if (b && !uniq.includes(b)) uniq.push(b);
    return uniq.join(' ').slice(0, 300);
  }
  function groupLabel(el) {
    const fs = el.closest('fieldset'); const lg = fs && fs.querySelector('legend');
    if (lg && lg.innerText.trim()) return norm(lg.innerText);
    const rg = el.closest('[role=radiogroup],[role=group]');
    if (rg) { const lb = rg.getAttribute('aria-labelledby'); const n = lb && document.getElementById(lb.split(/\s+/)[0]); if (n) return norm(n.innerText); if (rg.getAttribute('aria-label')) return norm(rg.getAttribute('aria-label')); }
    let p = el.parentElement;
    for (let i = 0; i < 5 && p; i++, p = p.parentElement) {
      const lab = [...p.querySelectorAll('label, legend, [class*="label" i], [class*="question" i], p, h3, h4')].find((n) => !n.contains(el) && !n.querySelector('input') && !(n.htmlFor && document.getElementById(n.htmlFor)?.type === 'radio') && (n.innerText || '').trim().length > 3);
      if (lab) return norm(lab.innerText).slice(0, 300);
    }
    return '';
  }

  const AUTO = { 'given-name': 'first', 'family-name': 'last', name: 'fullName', email: 'email', tel: 'phone', 'tel-national': 'phone', organization: 'company', 'organization-title': 'title', 'address-level2': 'location', 'country-name': 'country' };
  const RULES = [
    ['first', /\b(first|given)[ -]?name\b|\bforename\b|preferred (first )?name/],
    ['last', /\b(last|family)[ -]?name\b|\bsurname\b/],
    ['fullName', /^(your |full |legal |candidate |applicant )*name\b(?! of)|\bfull name\b|\blegal name\b/, /company|school|employer|reference|emergency|manager|recruiter|user ?name|university|referr/],
    ['email', /\be-?mail\b/],
    ['phone', /\b(phone|mobile|telephone|contact number|cell)\b/],
    ['linkedin', /linkedin/],
    ['github', /github/],
    ['portfolio', /portfolio|personal (web)?site|\bwebsite\b|\bblog\b/],
    ['company', /(current|most recent|last|present) (company|employer|organi[sz]ation)|current or (most recent|last|previous) (company|employer)|^(company|employer|organi[sz]ation)( name)?$|^org$/],
    ['title', /(current|most recent|last|present) (job )?(title|role|position|designation)|^(job )?title$|^designation$/],
    ['years', /years of (total |overall |professional |relevant |work |working |full[- ]time |industry )*experience|total (work |professional )?experience|experience \(?(in )?years/, /experience (with|in|using|working|building|as|of|on)\b/],
    ['notice', /notice period|when (can|could|would) you (be able to )?(start|join)|available to start|earliest (start|joining)|\bstart date\b|availability to (start|join)|how soon/],
    ['salary', /(expected|desired|target|expecting)[^.?]{0,24}(salary|ctc|compensation|pay)\b|(salary|compensation|pay|ctc) (expectation|requirement|range)/, /current (salary|ctc|compensation)/],
    ['auth', /authori[sz]ed to work|legally (able|allowed|permitted|eligible|entitled)|right to work|eligib(le|ility) to work|work authori[sz]ation/],
    ['sponsor', /sponsor/],
    ['hear', /how did you (first )?(hear|find|learn|come across)|where did you (hear|find|see)|how you heard/],
    ['country', /^country\b|country of residence|which country/],
    ['location', /\b(current )?location\b|\bcity\b|where are you (currently )?(based|located)|current residence/, /relocat|office location|preferred location|which location|work location/],
  ];
  const SAFE_BY_NAME = new Set(['first', 'last', 'fullName', 'email', 'phone', 'linkedin', 'github', 'portfolio', 'company']);

  function custom(label, P) {
    for (const a of P.answers || []) {
      const hit = String(a.q).split('|').map((t) => norm(t)).filter(Boolean).some((t) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(label));
      if (hit && a.a) return a.a;
    }
    return null;
  }
  function keyFor(text, { byName = false } = {}) {
    for (const [k, re, not] of RULES) { if (byName && !SAFE_BY_NAME.has(k)) continue; if (re.test(text) && !(not && not.test(text))) return k; }
    return null;
  }
  // two questions in one label (or a question plus an instruction) need a person, not a saved answer
  const compound = (label) => { const l = label.replace(/\([^)]*\)/g, ' ').replace(/\b(e\.g|i\.e|etc|approx)\./g, '').trim(); return /[?.!:]\s+\S/.test(l) || l.length > 160; };
  function valueFor(el, label, P) {
    if (compound(label)) return [null, null];
    if (el.type === 'email') return ['email', P.email];
    if (el.type === 'tel') return ['phone', P.phone];
    const c = custom(label, P); if (c) return ['answer', c];
    let k = keyFor(label);
    if (!k) { const ac = (el.getAttribute('autocomplete') || '').trim().toLowerCase().split(/\s+/).pop(); if (AUTO[ac]) k = AUTO[ac]; }
    if (!k) k = keyFor(words(`${el.name || ''} ${el.id || ''}`), { byName: true }) || (label ? null : keyFor(norm(el.placeholder || ''), { byName: true }));
    return k ? [k, P[k]] : [null, null];
  }

  function setNative(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setSelect(el, value) {
    const v = norm(value); if (!v) return false; const opts = [...el.options].filter((o) => o.value !== '' || norm(o.text) === v);
    const o = opts.find((x) => norm(x.text) === v) || opts.find((x) => norm(x.text).startsWith(v)) || (v.length > 3 ? opts.find((x) => norm(x.text).includes(v)) : null);
    if (!o) return false; el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }
  const isCombo = (el) => el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || el.getAttribute('aria-haspopup') === 'listbox';
  const fire = (t, type) => t.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, button: 0 }));
  function comboOptions(el) {
    const id = el.getAttribute('aria-controls') || el.getAttribute('aria-owns'); const box = id && document.getElementById(id);
    if (box) return [...box.querySelectorAll('[role=option]')];
    let p = el.parentElement;
    for (let i = 0; i < 7 && p; i++, p = p.parentElement) { const o = [...p.querySelectorAll('[role=option]')].filter((x) => !/iti__/.test(x.className)); if (o.length) return o; }
    return [];
  }
  function comboMatch(el, v, loose) {
    const opts = comboOptions(el); const t = (o) => norm(o.innerText);
    const exact = opts.filter((o) => t(o) === v); if (exact.length) return exact[0];
    const starts = opts.filter((o) => t(o).startsWith(v)); if (starts.length === 1 || (loose && starts.length)) return starts[0];
    if (loose) { const head = v.split(',')[0]; const inc = opts.filter((o) => t(o).includes(head)); if (inc.length) return inc[0]; }
    return null;
  }
  // Opens a custom dropdown the way a click does, picks the one option that matches, or backs out.
  async function setCombo(el, value, loose) {
    const v = norm(value); if (!v) return false;
    fire(el, 'mousedown'); fire(el, 'mouseup'); fire(el, 'click'); await sleep(250);
    let pick = comboMatch(el, v, loose);
    if (!pick) { setNative(el, value); for (let i = 0; i < 10 && !pick; i++) { await sleep(300); pick = comboMatch(el, v, loose); } }
    if (!pick) { if (el.value) setNative(el, ''); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); el.blur(); return false; }
    fire(pick, 'mousedown'); fire(pick, 'mouseup'); fire(pick, 'click'); await sleep(180);
    return true;
  }
  function attach(input, resume) {
    const bin = atob(resume.dataUrl.split(',')[1]); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([bytes], resume.name, { type: resume.type || 'application/pdf' }));
    input.files = dt.files; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.files.length === 1;
  }

  const textFields = () => [...document.querySelectorAll('input, textarea, select')].filter((el) => el.getAttribute('aria-hidden') !== 'true' && !/iti__search|recaptcha|captcha/.test(`${el.className} ${el.id}`) && !el.disabled && !el.readOnly && !SKIP.has((el.type || '').toLowerCase()) && (visible(el) || (isCombo(el) && visible(el.closest('[class*="control"]') || el.parentElement))));
  const looksLikeForm = () => { const f = textFields(); return f.length >= 3 && (f.some((el) => el.type === 'email' || /e-?mail/.test(labelOf(el))) || !!document.querySelector('input[type=file]')); };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; const beat = () => (calm ? null : sleep(85));
  const mark = (el, color, dash) => { const box = el.closest('.select__control') || el; box.style.outline = `2px ${dash ? 'dashed' : 'solid'} ${color}`; box.style.outlineOffset = '2px'; };

  async function fill() {
    const st = await chrome.storage.local.get(['profile']); const P = st.profile || {};
    if (!P.fullName && !P.email) return { setup: true };
    const done = []; const left = []; let personal = 0;
    for (const el of textFields()) {
      const label = labelOf(el); const name = (label || words(el.name || el.id || el.placeholder || 'a field')).slice(0, 70);
      if (PERSONAL.test(label)) { personal++; continue; }
      const ctl = isCombo(el) ? el.closest('[class*="control"]') : null;
      const had = el.tagName === 'SELECT' ? el.selectedIndex > 0 : ctl ? !!ctl.querySelector('[class*="single-value"],[class*="multi-value"]') : !!el.value.trim();
      if (had) continue;
      let [k, v] = valueFor(el, label, P); let ok = false;
      if (v != null && String(v).trim()) {
        v = String(v).trim();
        if (el.tagName === 'SELECT') ok = setSelect(el, v);
        else if (isCombo(el)) ok = await setCombo(el, v, k === 'location' || k === 'country');
        else { if (el.type === 'number') v = (v.match(/[\d.]+/) || [''])[0]; if (v) { setNative(el, v); ok = el.value === v; } }
      }
      if (ok) { done.push({ el, name }); mark(el, '#5E9C7F'); await beat(); } else { left.push({ el, name, why: k && !P[k] ? 'not in your setup' : '' }); }
    }
    // yes / no radio groups
    const groups = {};
    for (const r of document.querySelectorAll('input[type=radio]')) if (!r.disabled && r.name) (groups[r.name] ||= []).push(r);
    for (const radios of Object.values(groups)) {
      if (radios.some((r) => r.checked)) continue;
      const q = groupLabel(radios[0]); if (!q) continue;
      if (PERSONAL.test(q)) { personal++; continue; }
      const k = compound(q) ? null : keyFor(q); const v = (compound(q) ? null : custom(q, P)) || (k && ['auth', 'sponsor'].includes(k) ? P[k] : null);
      const want = norm(v); const hit = want && radios.find((r) => { const t = norm((r.labels && r.labels[0] && r.labels[0].innerText) || r.value); return t === want || t.startsWith(`${want} `) || t.startsWith(`${want},`); });
      if (hit) { hit.click(); done.push({ el: hit, name: q.slice(0, 70) }); mark(hit.closest('label') || hit, '#5E9C7F'); } else left.push({ el: radios[0], name: q.slice(0, 70), why: '' });
    }
    for (const yes of [...document.querySelectorAll('button')].filter((b) => norm(b.innerText) === 'yes' && visible(b))) {
      const no = [...(yes.parentElement?.children || [])].find((b) => b.tagName === 'BUTTON' && norm(b.innerText) === 'no'); if (!no) continue;
      const q = groupLabel(yes); if (!q) continue;
      if (PERSONAL.test(q)) { personal++; continue; }
      const k = compound(q) ? null : keyFor(q); const v = norm((compound(q) ? null : custom(q, P)) || (k && ['auth', 'sponsor'].includes(k) ? P[k] : ''));
      if (v === 'yes' || v === 'no') { const b = v === 'yes' ? yes : no; b.click(); done.push({ el: b, name: q.slice(0, 70) }); mark(b, '#5E9C7F'); } else left.push({ el: yes, name: q.slice(0, 70), why: '' });
    }
    // CV file
    let cv = 'none';
    const files = [...document.querySelectorAll('input[type=file]')].filter((f) => !f.disabled);
    if (files.length) {
      const tag = (f) => words(`${f.name} ${f.id} ${f.getAttribute('aria-label') || ''} ${f.accept || ''}`) + ' ' + labelOf(f) + ' ' + norm((f.closest('div,section,fieldset,li') || f).innerText || '').slice(0, 120);
      const own = (f) => words(`${f.name} ${f.id}`); const isCv = /resume|résumé|\bcv\b|curriculum/;
      const ok = (f) => !/cover|photo|avatar|transcript/.test(own(f)) && !/autofill|auto-fill|parse|import from/.test(tag(f));
      const target = files.find((f) => isCv.test(own(f)) && !/cover/.test(own(f))) || files.find((f) => isCv.test(tag(f)) && ok(f)) || (files.length === 1 && ok(files[0]) ? files[0] : null);
      if (target && !target.files.length) {
        if (P.resume?.dataUrl) { try { cv = attach(target, P.resume) ? 'attached' : 'failed'; } catch { cv = 'failed'; } } else cv = 'missing';
      } else if (target) cv = 'already';
    }
    const boxes = [...document.querySelectorAll('input[type=checkbox]')].filter((c) => !c.disabled && visible(c.closest('label') || c)).length;
    const seenLeft = new Set(); for (let i = left.length - 1; i >= 0; i--) { if (seenLeft.has(left[i].name)) left.splice(i, 1); else seenLeft.add(left[i].name); }
    for (const x of left) mark(x.el, '#FFCB3C', true);
    JD.ran = true;
    if (!isExt) send('started', { url: location.href });
    return { done, left, personal, cv, cvName: P.resume?.name, boxes };
  }

  // ---------- the small panel in the corner ----------
  let host; let root;
  function ui() {
    if (host) return root;
    host = document.createElement('div'); host.style.cssText = 'all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483646';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      *{box-sizing:border-box;margin:0;padding:0;font-family:"Avenir Next","Avenir","Segoe UI",system-ui,sans-serif}
      .pill{display:flex;align-items:center;gap:10px;height:50px;padding:0 8px 0 16px;border-radius:25px;background:#141416;color:#F4F1EA;border:2px solid #FFCB3C;box-shadow:0 10px 28px rgba(0,0,0,.35);font-weight:700;font-size:15px}
      .pill b{width:10px;height:10px;border-radius:50%;background:#FFCB3C}
      button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}
      .go{height:36px;padding:0 14px;border-radius:18px;background:#FFCB3C;color:#141416;font-weight:800}
      .x{width:28px;height:28px;border-radius:14px;color:#9A978F;font-size:18px}
      .x:hover{color:#F4F1EA}
      .box{width:330px;max-height:70vh;overflow:auto;background:#F4F1EA;color:#141416;border-radius:18px;padding:18px;box-shadow:0 18px 44px rgba(0,0,0,.4);font-size:14px;line-height:1.4;font-weight:500}
      .box h3{font-size:20px;font-weight:800;line-height:1.15;letter-spacing:-.01em}
      .box .top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
      .box .x{color:#6A6760}.box .x:hover{color:#141416}
      .box p{margin-top:8px;color:#3d3b36}
      .box .sec{margin-top:14px;padding-top:12px;border-top:2px dashed #D6D0C1}
      .box .sec b{font-weight:800}
      .box ul{list-style:none;margin-top:6px;display:grid;gap:2px}
      .box li button{text-align:left;padding:5px 8px;border-radius:8px;width:100%;font-weight:600;color:#141416}
      .box li button:hover{background:#E8E3D6}
      .box li small{color:#6A6760;font-weight:500}
      .box .acts{margin-top:14px;display:flex;gap:8px;flex-wrap:wrap}
      .box .acts button{height:38px;padding:0 14px;border-radius:10px;font-weight:700}
      .box .acts .main{background:#141416;color:#F4F1EA}.box .acts .ghost{border:2px solid #141416}
      .rule{margin-top:12px;background:#E8E3D6;border-radius:10px;padding:10px 12px;font-weight:700;color:#141416}
      :focus-visible{outline:3px solid #5E9C7F;outline-offset:2px}
    </style><div id="v"></div>`;
    (document.body || document.documentElement).append(host);
    return root;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function showPill() {
    const v = ui().getElementById('v');
    v.innerHTML = '<div class="pill"><b></b><span>Job Deck</span><button class="go" id="go">Fill from my profile</button><button class="x" id="x" aria-label="Hide">×</button></div>';
    v.querySelector('#go').onclick = run; v.querySelector('#x').onclick = () => host.remove();
  }
  function showResult(r) {
    const v = ui().getElementById('v');
    if (r.setup) { v.innerHTML = '<div class="box"><div class="top"><h3>Set up Job Deck first</h3><button class="x" id="x" aria-label="Close">×</button></div><p>It needs your name and email before it can fill a form.</p><div class="acts"><button class="main" id="setup">Open setup</button></div></div>'; v.querySelector('#setup').onclick = () => send('openSetup'); v.querySelector('#x').onclick = showPill; return; }
    const cvLine = { attached: `Your CV is attached: ${esc(r.cvName || '')}.`, missing: 'This form wants a CV. Add your CV file in Setup, or attach it here by hand.', failed: 'I could not attach your CV here. Attach it by hand.', already: '', none: '' }[r.cv];
    const yours = [r.boxes ? 'tick boxes' : '', 'any captcha', r.personal ? 'personal questions' : '', 'Submit'].filter(Boolean).join(', ');
    v.innerHTML = `<div class="box"><div class="top"><h3>${r.done.length ? `Filled ${r.done.length} ${r.done.length === 1 ? 'field' : 'fields'}` : 'Nothing here I could fill'}</h3><button class="x" id="x" aria-label="Close">×</button></div>
      ${cvLine ? `<p>${cvLine}</p>` : ''}
      ${r.left.length ? `<div class="sec"><b>Left for you: ${r.left.length}</b><ul>${r.left.slice(0, 14).map((x, i) => `<li><button data-i="${i}">${esc(x.name)}${x.why ? ` <small>(${x.why})</small>` : ''}</button></li>`).join('')}</ul>${r.left.length > 14 ? `<p>and ${r.left.length - 14} more, marked in yellow on the page.</p>` : ''}</div>` : ''}
      <div class="rule">Read every answer. Yours to do: ${yours}.</div>
      <div class="acts"><button class="main" id="sent">I sent it</button><button class="ghost" id="deck">Open my deck</button></div></div>`;
    v.querySelectorAll('li button').forEach((b) => { b.onclick = () => { const el = r.left[Number(b.dataset.i)].el; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); try { el.focus({ preventScroll: true }); } catch { /* fine */ } }; });
    v.querySelector('#x').onclick = showPill;
    v.querySelector('#deck').onclick = () => send('openDeck');
    v.querySelector('#sent').onclick = async () => { if (isExt) { v.innerHTML = '<div class="pill"><b style="background:#5E9C7F"></b><span>On a real form, this moves the card to Applied</span><button class="x" id="x" aria-label="Hide">×</button></div>'; v.querySelector('#x').onclick = showPill; return; } await send('applied', { url: location.href, page: { title: document.title.slice(0, 120) } }); v.innerHTML = '<div class="pill"><b style="background:#5E9C7F"></b><span>Marked as applied in your deck</span><button class="x" id="x" aria-label="Hide">×</button></div>'; v.querySelector('#x').onclick = () => host.remove(); };
  }
  let busy = false;
  async function run() {
    if (busy) return; busy = true;
    try { const v = ui().getElementById('v'); v.innerHTML = '<div class="pill"><b></b><span>Filling from your profile…</span></div>'; const r = await fill(); showResult(r); JD.last = r; return r; } finally { busy = false; }
  }
  JD.run = run;

  try { chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m?.type !== 'jobdeck-fill') return false; if (!textFields().length) { reply({ skipped: true }); return false; } run().then((r) => reply({ done: r?.done?.length || 0, left: r?.left?.length || 0, setup: !!r?.setup })); return true; }); } catch { /* not in an extension context */ }

  // show the pill once an application form is on the page (forms often render late)
  // wait until the page has finished loading and settling, so the page's own scripts are not disturbed
  let tries = 0; let settled = 0;
  const watch = setInterval(() => { tries++; if (host || tries > 50) { clearInterval(watch); return; } if (document.readyState !== 'complete') return; if (++settled < 3) return; if (looksLikeForm()) { clearInterval(watch); showPill(); } }, 700);
  if (isExt) JD.ready = true;
})();
