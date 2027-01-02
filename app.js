// The site: one page, hash routes, everything drawn from /api/ladder.
//   #/                ladder            #/p/<player>[/<page>]  player profile
//   #/fixtures        challenges lined up                  #/results[/<n>]  results, newest first
//   #/stats[/<table>] alternate tables                     #/rules[/<part>]  full rules   #/rules/how-it-works  short version
//   #/about  #/join  #/credits                             #/admin   the Director's admin page (needs the key)
(() => {
  const $ = s => document.querySelector(s);
  const main = $('#main');
  const store = {
    get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
    set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private mode */ } },
  };

  let D = null;           // the ladder, as the server sent it
  let me = store.get('ladder-me');
  let lastRoute = '';
  const filters = JSON.parse(store.get('ladder-filters') || '{}');
  const showAll = { results: store.get('ladder-results-all') !== 'no' };
  let view = store.get('ladder-view') || 'detail'; // the ladder as the detailed table (default), or a compact full list

  // ---------- formatting ----------

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dt = iso => new Date(`${iso}T12:00:00Z`);
  // Dates read the same everywhere: "Sun 13 Dec", "13 Dec", "Sun 13 Dec 2026" (as the Round-up and News write them;
  // the en-ZA locale would put a comma after the day and a 0 before single-digit dates).
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const shortDate = iso => { if (!iso) return ''; const d = dt(iso); return `${d.getUTCDate()} ${MO[d.getUTCMonth()]}`; };
  const fmtDate = (iso, year) => iso ? `${WD[dt(iso).getUTCDay()]} ${shortDate(iso)}${year ? ` ${dt(iso).getUTCFullYear()}` : ''}` : '';
  // A moment (an ISO time) in Cape Town, the same way: "13 Dec, 17:05", or with the day, "Sun 13 Dec, 17:05".
  const stamp = (iso, day) => { if (!iso) return ''; const c = new Date(iso).toLocaleString('sv-SE', { timeZone: 'Africa/Johannesburg' }); return `${(day ? fmtDate : shortDate)(c.slice(0, 10))}, ${c.slice(11, 16)}`; };
  const days = (a, b) => Math.round((dt(b) - dt(a)) / 86400000);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : /(ch|sh|s|x)$/.test(w) ? 'es' : 's'}`; // 2 matches, 2 wins
  const pct = x => `${Math.round(x * 100)}%`;
  const first = () => window.Pages.first(D.settings);

  const CLUB_COLORS = {
    claremont: '#1f4f6e', constantia: '#7a3b69', pinelands: '#2f6d3a', 'camps-bay': '#0f5f93',
    'kelvin-grove': '#8a5a12', rondebosch: '#9b2f2f', milnerton: '#4b5e1a', bellville: '#5b4a8a', durbanville: '#2f6b6b',
  };
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function clubColor(club) {
    const k = slug(club);
    if (CLUB_COLORS[k]) return CLUB_COLORS[k];
    let h = 0;
    for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h} 45% 34%)`;
  }
  function clubShort(club) {
    const w = String(club).replace(/\(.*?\)/g, ' ').split(/\s+/).filter(x => /[a-z]/i.test(x)); // "Redhill Lawn (UK)" → RL
    return (w.length > 1 ? w.map(x => x[0]).join('') : String(club).slice(0, 3)).toUpperCase().slice(0, 3);
  }
  const badge = club => club ? `<span class="badge" style="--c:${clubColor(club)}" title="${esc(club)}">${esc(clubShort(club))}</span>` : '';
  const P = k => D.players[k] || { name: '?', club: '' };
  const link = (k, cls = '') => `<a class="pl ${cls}" href="#/p/${k}">${esc(P(k).name)}${courtMark(k)}</a>`;
  const formDots = form => `<span class="form" aria-label="Last ${form.length}: ${form.join(' ')}">${form.map(r => `<i class="${r === 'W' ? 'w' : 'l'}">${r}</i>`).join('')}</span>`;
  // ▲▼: places won or lost through a player's own results over the last 30 days (Ladder.stats: mv30). Moves
  // caused by others, such as a new player joining above, don't count.
  const moveTag = n => !n
    ? '<span class="mv same" title="No change from own matches in the last 30 days">–</span>'
    : n > 0
      ? `<span class="mv up" title="Won ${n} place${n === 1 ? '' : 's'} in own matches, last 30 days">▲${n}</span>`
      : `<span class="mv down" title="Lost ${-n} place${n === -1 ? '' : 's'} in own matches, last 30 days">▼${-n}</span>`;
  const canChallenge = (a, b) => D.startsOn
    ? { ok: false, why: `Challenges open when the ladder starts on ${fmtDate(D.startsOn)}` }
    : Ladder.canChallenge(D, a, b);
  // Away soon (a freeze that doesn't make him unavailable): from today to the end of the match window.
  const awaySoon = p => (p.away || []).filter(x => x.from <= Ladder.addDays(D.today, D.settings.matchWindowDays || 10) && (!x.to || x.to >= D.today));
  const frozenText = f => f ? `${f.label}${f.until ? ` until ${shortDate(f.until)}` : ''}` : '';
  // A freeze (the rules' and the sheet's word) shows as Unavailable, with a red no-entry sign.
  const UNAVAIL = '<svg class="ua-ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.7 12.3 12.3 3.7" stroke="currentColor" stroke-width="2"/></svg>';
  const uaText = f => f ? `Unavailable${f.label === 'Unavailable' ? '' : ` · ${f.label}`}${f.until ? ` until ${shortDate(f.until)}` : ''}` : '';
  const wa = text => window.Pages.wa(D.settings, text);
  // "Activate your profile": a WhatsApp to the Director asking for the player's personal link, for a device that
  // hasn't opened it (the ladder's button, and the button on his own profile).
  const activateLink = p => wa(`Hi ${first()}, it's ${p.name.replace(/\.$/, '')}. I'd like to activate my ladder profile. Please could you send me my link?`);
  // The player's link on this device (remembered when he opened it), if he's a player the site knows.
  const myLink = () => {
    let l = null;
    try { l = JSON.parse(store.get('ladder-link') || 'null'); } catch { /* old value */ }
    return l && l.code && D && D.players[l.key] ? l : null;
  };
  // The header's button: "Join the ladder", or, on a device that has opened a player's link, "My ladder page" with
  // how many things are waiting on him (a challenge to answer with a time, times to offer, a result to enter or
  // confirm), the same number as his Challenges tab. Looked up at most once a minute, and not counted as a visit.
  let headCount = { code: '', at: 0, n: 0, items: [] };
  let myRx = { code: '', rx: {}, quiet: false }; // this link's reactions from any of the player's devices, and whether its name is hidden
  const MOVE_WORDS = { pick: 'Pick a time', offer: 'Offer times', result: 'Enter the result', confirm: 'Confirm the result' };
  function setHeadCount(code, play) {
    const todo = play ? play.mine.filter(c => MOVE_GROUP[moveOf(c)] === 'you') : [];
    headCount = { code, at: Date.now(), n: todo.length, items: todo.map(c => `${MOVE_WORDS[moveOf(c)]} v ${P(c.you === 'challenger' ? c.defender : c.challenger).name}`) };
    headerBtn();
  }
  async function refreshCount(code) {
    headCount = { ...headCount, code, at: Date.now() };
    try {
      const res = await fetch(`/api/me/${encodeURIComponent(code)}/play`, { cache: 'no-store' });
      if (res.status === 404) { store.set('ladder-link', ''); render(false); return; } // a new link was sent: this one's gone
      if (res.ok) {
        const j = await res.json(), rx = { code, rx: j.rx || {}, quiet: !!j.quiet }, sig = x => JSON.stringify([x.code, x.rx, x.quiet]);
        const changed = sig(rx) !== sig(myRx);
        myRx = { ...rx, asked: myRx.asked }; setHeadCount(code, j.play);
        if (changed && route().page === 'news') render(false);
      }
    } catch { /* offline: try again next time */ }
  }
  // Admin looks like a site of its own: an Admin badge where My ladder page goes, no site menu, and a way back to
  // where you were. On the site, a device that has unlocked Admin has a link to it above My ladder page.
  let siteHash = '#/';
  function headerBtn() {
    const adm = route().page === 'admin';
    if (!adm) siteHash = location.hash || '#/';
    document.body.classList.toggle('in-admin', adm);
    if (!adm) adminNav('');
    const to = $('#to-admin');
    if (to) { to.hidden = !adm && !store.get('ladder-staff'); to.href = adm ? siteHash : '#/admin'; to.textContent = adm ? '← Back to the ladder' : 'Admin'; }
    const a = document.querySelector('.hero-btns .hbtn');
    if (!a) return;
    const l = myLink();
    if (!l) {
      a.href = '#/join'; a.dataset.nav = 'join'; a.className = 'hbtn'; a.textContent = 'Join the ladder';
      a.removeAttribute('title'); a.removeAttribute('aria-label');
      return;
    }
    const c = headCount.code === l.code ? headCount : { n: 0, items: [] };
    a.href = `#/me/${encodeURIComponent(l.code)}`; a.dataset.nav = 'me'; a.className = 'hbtn mine' + (route().page === 'me' ? ' on' : '');
    a.innerHTML = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 3v18M16 3v18M8 7h8M8 12h8M8 17h8"/></svg>My ladder page${c.n ? ` <span class="cnt" aria-hidden="true">${c.n}</span>` : ''}`;
    a.setAttribute('aria-label', c.n ? `My ladder page: ${plural(c.n, 'thing')} waiting on you` : 'My ladder page');
    if (c.n) a.title = c.items.join('\n'); else a.removeAttribute('title');
    if (headCount.code !== l.code || Date.now() - headCount.at > 60e3) refreshCount(l.code);
  }
  // The player's own page on this device (remembered when they opened their link), if it's the player picked.
  const myPage = () => {
    let l = null;
    try { l = JSON.parse(store.get('ladder-link') || 'null'); } catch { /* old value */ }
    return l && l.code && l.key === me ? `#/me/${encodeURIComponent(l.code)}` : '';
  };

  // quiet: no visible heading (the menu already says where you are); screen readers still hear the title.
  // big: the page's name drawn in big faint capitals at the top of the board, fading behind its first rows: true
  // for the title itself, filling the width (THE LADDER), or a word (FIXTURES) at the same size, from the left.
  // The real heading stays for screen readers, or in sight with bigKeep (a profile keeps the player's name).
  // fitBig() sizes the letters to the board's width.
  function panel({ kicker = '', title, tools = '', body, cls = '', quiet = false, big = false, bigKeep = false }) {
    const bigText = big === true ? title : big;
    const bigEl = big ? `<div class="big-title${big === true ? '' : ' left'}" aria-hidden="true"><span>${bigText}</span></div>` : '';
    if (quiet) return `<section class="panel ${cls}${big ? ' has-big big-bare' : ''}">${bigEl}<h2 class="sr-only">${title}</h2><div class="panel-body">${body}</div></section>`;
    const bare = big && !bigKeep && !kicker && !tools; // nothing left in the head: the big title is the head
    return `<section class="panel ${cls}${big ? ' has-big' : ''}${bare ? ' big-bare' : ''}">${bigEl}
      <div class="panel-head"><div class="title">${kicker ? `<p class="kicker">${kicker}</p>` : ''}<h2${big && !bigKeep ? ' class="sr-only"' : ''}>${title}</h2></div>${tools}</div>
      <div class="panel-body">${body}</div>
    </section>`;
  }
  // The big title fills the board edge to edge: measured at 100px, then scaled to the board's width.
  // Every page's word is the same size: the size at which THE LADDER fills its board. The Ladder's own title
  // fills the width; the other words are shorter and start from the left.
  function fitBig() {
    for (const b of document.querySelectorAll('.big-title')) {
      const s = b.firstElementChild, sec = b.parentElement, text = s.textContent;
      b.style.fontSize = '100px'; // on the box, so its letter-spacing (in em) scales too
      s.textContent = 'The Ladder';
      const w = s.getBoundingClientRect().width;
      s.textContent = text;
      b.style.fontSize = '';
      if (w) sec.style.setProperty('--big', `${(100 * (sec.clientWidth - 6) / w).toFixed(1)}px`);
    }
  }
  window.addEventListener('resize', fitBig);
  document.fonts?.ready.then(fitBig);
  document.fonts?.addEventListener?.('loadingdone', fitBig);

  // ---------- loading ----------

  let dataWas = ''; // the ladder as last fetched, without when it was fetched
  async function load(fresh) {
    try {
      const res = await fetch(`/api/ladder${fresh ? '?fresh' : ''}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || res.status);
      // Nothing new since last time: leave the page alone, so nobody loses their place in it.
      const now = JSON.stringify({ ...body, updated: 0, stale: 0 });
      if (!fresh && D && now === dataWas) { D.updated = body.updated; D.stale = body.stale; status(); return; }
      dataWas = now;
      D = body;
      if (me && !D.players[me]) { me = ''; store.set('ladder-me', ''); }
      // A device that has opened a player's own link is his: he's the one viewing.
      const mine = myLink();
      if (mine && me !== mine.key) { me = mine.key; store.set('ladder-me', me); }
      $('#ladder-name').alt = D.settings.ladderName; // the logo is the heading
      status();
      render(false, !fresh);
    } catch (e) {
      $('#status').innerHTML = `<span class="dot err"></span> Couldn't load the ladder (${esc(e.message)}). <button type="button" class="linkish" id="refresh">Try again</button>`;
      if (!D) { main.innerHTML = panel({ title: 'Ladder unavailable', body: '<p class="empty">The ladder sheet couldn\'t be read just now. Try again in a minute.</p>' }); shown = true; problem('load'); }
    }
  }
  // The line under the logo only shows when something's off: the sheet couldn't be read just now.
  function status() {
    if (!D.stale) { $('#status').innerHTML = ''; return; }
    const t = new Date(D.updated).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' });
    $('#status').innerHTML = `<span class="dot err"></span> Couldn't reach the ladder sheet just now: showing the ladder as of ${fmtDate(new Date(D.updated).toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' }))}, ${t} · <button type="button" class="linkish" id="refresh">Try again</button>`;
  }
  document.addEventListener('click', e => {
    if (e.target.id === 'refresh') { $('#status').textContent = 'Refreshing…'; load(true); }
  });
  setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
  // A match goes on court (and off it) as the clock ticks, not when the data changes: check each minute and redraw
  // the pages that show it (Fixtures, and the ladder's ribbon and poster) when that changes.
  let liveSig = null;
  setInterval(() => {
    if (document.hidden || !D) return;
    const sig = everyFx().map(f => f.id + courtState(f)).join();
    if (liveSig !== null && sig !== liveSig && ['fixtures', 'ladder', 'home', 'p', 'news', 'results', 'stats'].includes(route().page)) render(false, true);
    liveSig = sig;
  }, 60 * 1000);

  // ---------- routing ----------

  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    return { page: parts[0] || 'home', arg: parts[1] || '', arg2: parts[2] || '' };
  }
  // A shared link to a match (#/fixtures/<id>) or a result (#/results/m/<date~winner~loser>): open it, bring it
  // into view and light it up for a moment.
  function focusShared(r) {
    let el = null;
    if (r.page === 'fixtures' && r.arg) {
      el = main.querySelector(`[data-fx="${CSS.escape(r.arg)}"]`);
      const d = el && el.querySelector('details');
      if (d) d.open = true;
    } else if (r.page === 'results' && r.arg === 'm' && r.arg2) el = main.querySelector(`[data-m="${CSS.escape(r.arg2)}"]`);
    if (!el) return false;
    requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
    el.classList.add('flash');
    return true;
  }
  // A redraw nobody asked for (new data, or a match starting) keeps the reader where he was: what was open stays
  // open, and the first things in view stay at the same height on the screen even if something above them grew.
  let heldFor = 0;
  function keepPlace() {
    const y = window.scrollY, named = sel => {
      const seen = {};
      return [...main.querySelectorAll(sel)].map(el => {
        const t = `${el.tagName} ${(el.tagName === 'DETAILS' ? el.querySelector('summary') || el : el).textContent.trim()}`;
        return { el, id: `${t} ${seen[t] = (seen[t] || 0) + 1}` };
      });
    };
    const opened = new Map(named('details').map(d => [d.id, d.el.open]));
    const READ = 'h1,h2,h3,h4,p,li,tr,summary';
    const side = main.querySelector('.hl')?.scrollTop || 0; // the homepage's own ladder scrolls by itself
    const marks = y ? named(READ).map(x => ({ id: x.id, top: x.el.getBoundingClientRect().top, h: x.el.offsetHeight })).filter(x => x.h && x.top > 50 && x.top < innerHeight).slice(0, 12) : [];
    main.style.minHeight = `${main.offsetHeight}px`; // parts that load a moment later mustn't shorten the page meanwhile
    return () => {
      for (const d of named('details')) if (opened.has(d.id) && d.el.open !== opened.get(d.id)) d.el.open = opened.get(d.id);
      const hl = main.querySelector('.hl');
      if (hl) hl.scrollTop = side;
      window.scrollTo({ top: y, behavior: 'instant' });
      const after = marks.length ? new Map(named(READ).map(x => [x.id, x.el])) : null;
      const at = marks.find(x => after.get(x.id)?.offsetHeight);
      if (at) window.scrollBy({ top: after.get(at.id).getBoundingClientRect().top - at.top, behavior: 'instant' });
      clearTimeout(heldFor);
      heldFor = setTimeout(() => { main.style.minHeight = ''; }, 3000);
    };
  }
  // Pages you read are never redrawn while they're open: whatever changed elsewhere is there when the next page opens.
  const reading = r => (r.page === 'news' && !!r.arg) || ['rules', 'about', 'rankings', 'join', 'credits', 'guide'].includes(r.page);
  // The others are redrawn only when what they show has changed: each writes its whole page in one go, so the same
  // words as last time mean there's nothing to do (and what's on the screen isn't touched).
  const SAME_PAGE = {}, DRAWN_WHOLE = ['home', 'ladder', 'p', 'fixtures', 'results', 'stats', 'news'];
  let drawnHtml = '', skipSame = false;
  const inner = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  Object.defineProperty(main, 'innerHTML', {
    get() { return inner.get.call(main); },
    set(html) {
      if (skipSame && html === drawnHtml) throw SAME_PAGE;
      drawnHtml = html;
      inner.set.call(main, html);
    },
  });
  // On a page being read, a player who has come off court loses his ball, and his strip says so, without anything moving.
  function offCourt() {
    for (const el of main.querySelectorAll('[data-oc]')) {
      if (onCourt(el.dataset.oc)) continue;
      el.classList.add('oc-off');
      const b = el.matches('.oc-bar') && el.querySelector('b');
      if (b) b.textContent = `${P(el.dataset.oc).name} was on court`;
      el.removeAttribute('data-oc');
    }
  }
  // quiet: a redraw nobody asked for.
  function render(navigated = true, quiet = false) {
    if (!D) return;
    headerBtn();
    const r = route();
    const place = quiet && lastRoute === `${r.page}/${r.arg}` ? keepPlace : null;
    if (place && reading(r)) { offCourt(); return; }
    // Not while he's typing on the page or watching a video on it.
    if (place && (main.querySelector('input:focus, textarea:focus, select:focus') || [...main.querySelectorAll('video')].some(v => !v.paused))) return;
    if (navigated) { clearTimeout(heldFor); main.style.minHeight = ''; }
    // The 5-minute refresh mustn't wipe a profile form someone is filling in, nor the Approvals tab's WhatsApp buttons,
    // nor To do's WhatsApp buttons, nor an article being written (Admin → News).
    if (!navigated && (r.page === 'me' || r.page === 'feedback' || (r.page === 'join' && !r.arg) || (r.page === 'admin' && ['', 'todo', 'news', 'tracker'].includes(r.arg))) && lastRoute === `${r.page}/${r.arg}`) return; // nor the Join form
    // "How it works" and "Join" are buttons in the header; the rest are the nav bar.
    const nav = ['rules', 'about', 'rankings', 'credits', 'guide', 'feedback'].includes(r.page) || (r.page === 'join' && r.arg) ? 'guide' : { p: 'ladder', preview: 'home', admin: '', checks: '', badges: '', traffic: '' }[r.page] ?? r.page;
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === nav));
    showNavItem();
    // Feedback says which page it came from (a player's own page without its private code).
    if (r.page === 'feedback' && navigated && lastRoute && !lastRoute.startsWith('feedback')) feedbackFrom = /^(me|my|admin|badges)\//.test(lastRoute) ? `#/${lastRoute.split('/')[0]}` : `#/${lastRoute.replace(/\/$/, '')}`;
    const pages = { home: homePage, preview: homePage, ladder, p: profile, fixtures, results, stats, news: newsRoute, roundup: r => location.replace(r.arg ? `#/news/${r.arg}` : '#/'), rules: staticPage, about: staticPage, rankings: staticPage, join: staticPage, credits: staticPage, guide: guidePage, admin, checks: oldChecks, me: mePage, my: myLinkPage, badges: badgesPage, feedback: feedbackPage, traffic: trafficPage, invite: inviteLanding };
    // Before the first real fixture, Fixtures, Results and Stats (and the made-up players' profiles) show
    // example data from the server, clearly labelled. The ladder and the real players' profiles stay real.
    const ex = D.example && (['fixtures', 'results', 'stats'].includes(r.page) || (r.page === 'p' && !D.players[r.arg] && D.example.players[r.arg]));
    const real = D;
    if (ex) D = D.example;
    // A page's own tab row (Stats, Admin) is rebuilt on every pick; keep it where it was scrolled to, not back at the start.
    const tabsWas = lastRoute?.split('/')[0] === r.page ? main.querySelector('.tabs')?.scrollLeft : 0;
    exampleNow = !!ex;
    const putBack = place && place();
    skipSame = !!place && DRAWN_WHOLE.includes(r.page);
    document.body.classList.remove('in-welcome');
    try { (pages[r.page] || homePage)(r); } catch (e) {
      if (e !== SAME_PAGE) throw e;
      main.style.minHeight = '';
      return;
    } finally { D = real; exampleNow = false; skipSame = false; }
    fitBig();
    const tabs = main.querySelector('.tabs');
    if (tabs) { tabs.scrollLeft = tabsWas || 0; inView(tabs); }
    if (ex) main.insertAdjacentHTML('afterbegin', `<p class="example-note"><b>Example results, not real ones.</b> Until the first ladder match is lined up, these fixtures, results and stats are made up, to show how the site will work. They'll be cleared when the ladder starts. The <a href="#/ladder">ladder</a> itself is the real one.</p>`);
    const key = `${r.page}/${r.arg}`;
    countVisit(r, Object.prototype.hasOwnProperty.call(pages, r.page));
    if (navigated && key !== lastRoute) {
      if (r.page === 'rules' && r.arg && r.arg !== 'how-it-works') openSection(r.arg, true);
      else if (focusShared(r)) { /* a shared match or result, opened and in view */ }
      // A new page starts at its own top, just under the header (the menu bar is sticky, so its offsetTop moves as you scroll: measure the header).
      else if (lastRoute) window.scrollTo({ top: Math.min(window.scrollY, document.querySelector('.hero').offsetHeight) });
    } else if (!lastRoute) focusShared(r); // the site opened from a shared link
    if (putBack) putBack();
    lastRoute = key;
  }
  // The site has been updated since this page was opened: the next page he goes to loads the new version.
  let updateReady = false;
  window.addEventListener('hashchange', () => {
    if (!updateReady) return render(true);
    window.scrollTo({ top: Math.min(window.scrollY, document.querySelector('.hero').offsetHeight), behavior: 'instant' });
    location.reload();
  });
  // Each page opened is counted for the Site stats tab: which page (a player's private code never), whether it's a
  // phone, and whether this device has a player's link (pl; which player, the server knows only from the link
  // itself, when the header asks for his count). No cookies. The Director's and owner's phones aren't counted (set
  // when they unlock). Also what was opened inside the page (sub: a Stats table, a Rules section, a shared result;
  // never a player's code), and whether it was a switch inside the page that was open (sw: not another page view).
  // The first page since the site loaded carries where the visit came from and how long the site took to show.
  const COUNTED = ['home', 'ladder', 'fixtures', 'results', 'stats', 'guide', 'news', 'rules', 'about', 'join', 'credits', 'feedback', 'p', 'me', 'rankings', 'my', 'missing'];
  const SUB_OK = /^[a-z0-9-]{1,30}$/;
  function subOf(r) {
    const a = String(r.arg || '').toLowerCase(), b = String(r.arg2 || '');
    if (r.page === 'stats' || r.page === 'rules') return SUB_OK.test(a) ? a : '';
    if (r.page === 'results') return a === 'm' ? 'match' : /^\d+$/.test(a) && +a > 1 ? 'older' : '';
    if (r.page === 'fixtures') return a ? 'match' : '';
    if (r.page === 'guide') return a === 'videos' || a === 'activate' ? a : '';
    if (r.page === 'join') return a === 'more' ? 'more' : '';
    if (r.page === 'news') return !a ? '' : /^\d{4}-\d{2}-\d{2}$/.test(a) ? 'week' : 'article';
    if (r.page === 'p') return /^\d+$/.test(b) && +b > 1 ? 'older' : '';
    return '';
  }
  // Where this visit came from, read once as the site loads: a share link (its page leaves a note in this tab), a
  // reload, a player's own link, an invite, Google, another website, or typed in / a bookmark / a plain link.
  const visitFrom = (() => {
    let s = '';
    try { s = sessionStorage.getItem('ladder-from') || ''; sessionStorage.removeItem('ladder-from'); } catch { /* private mode */ }
    const share = { r: 'result', n: 'roundup', p: 'profile', f: 'match', i: 'invite' }[s.slice(2)];
    if (s.startsWith('s-') && share) return share;
    try { const nav = performance.getEntriesByType('navigation')[0]; if (nav && (nav.type === 'reload' || nav.type === 'back_forward')) return 'reload'; } catch { /* an old browser */ }
    if (/^#\/me\//.test(location.hash)) return 'link';
    if (/^#\/invite\//.test(location.hash)) return 'invite';
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* none */ }
    if (ref && ref !== location.hostname) return /(^|\.)google\./.test(ref) ? 'google' : 'site';
    return 'typed';
  })();
  let counted = '', countedPage = '', firstCount = true, shown = false;
  function countVisit(r, known) {
    shown = true;
    const page = known ? r.page : 'missing';
    if (!COUNTED.includes(page)) return;
    const ck = page === 'p' ? `p/${r.arg}/${r.arg2}` : page === 'me' ? 'me' : `${page}/${r.arg}`;
    if (ck === counted) return;
    // A switch: the same page as the last one counted (another profile, or a news article, is a page of its own).
    const sw = !firstCount && page === countedPage && page !== 'news' && (page !== 'p' || counted.split('/')[1] === r.arg);
    const o = { page, arg: page === 'p' ? r.arg : '', phone: matchMedia('(max-width: 700px)').matches };
    const sub = page === 'me' || page === 'missing' ? '' : subOf(r);
    if (sub) o.sub = sub;
    if (sw) o.sw = 1;
    if (firstCount) Object.assign(o, { first: 1, from: visitFrom, ms: Math.round(performance.now()) });
    firstCount = false; counted = ck; countedPage = page;
    sendCount(o);
  }
  function sendCount(o) {
    if (store.get('ladder-staff')) return;
    const body = JSON.stringify(myLink() ? { ...o, pl: 1 } : o);
    try { if (!(navigator.sendBeacon && navigator.sendBeacon('/api/hit', body))) fetch('/api/hit', { method: 'POST', body, keepalive: true }).catch(() => {}); } catch { /* not counted */ }
  }
  // The buttons that matter (the server counts each once a day per visitor): a [data-tap] button or link, a Share
  // button (by what it shares), and on Who can join a WhatsApp link (to the Ladder Director).
  const tapsSent = new Set();
  function tapped(id) { if (!tapsSent.has(id)) { tapsSent.add(id); sendCount({ tap: id }); } }
  document.addEventListener('click', e => {
    const el = e.target.closest && e.target.closest('[data-tap], [data-share], a[href*="wa.me/"]');
    if (!el) return;
    let id = el.dataset.tap || '';
    if (!id && el.dataset.share) id = { p: 'share-profile', i: 'invite', f: 'share-match', r: 'share-result', n: 'share-roundup' }[el.dataset.share.split('/')[2]] || '';
    if (!id && !el.dataset.share && route().page === 'join') id = 'join-wa';
    if (id) tapped(id);
  }, true);
  // Problems: the ladder couldn't be loaded at all, or they left before the first page showed.
  const probsSent = new Set();
  function problem(id) { if (!probsSent.has(id)) { probsSent.add(id); sendCount({ problem: id }); } }
  addEventListener('pagehide', () => { if (!shown) problem('gaveup'); });
  // The browser's own error messages from the site's scripts (not a browser add-on's), a few a page load at most.
  let errsSent = 0;
  const sendErr = msg => { if (msg && errsSent < 3) { errsSent++; sendCount({ err: String(msg).slice(0, 200), page: route().page }); } };
  addEventListener('error', e => { if (e.filename && e.filename.startsWith(location.origin)) sendErr(e.message); });
  addEventListener('unhandledrejection', e => { const x = e.reason; sendErr(x && x.message ? x.message : typeof x === 'string' ? x : ''); });
  // How far someone got with a how-to video (open, play, half, end), each once per page opened.
  function countVideo(vid, id) {
    const sent = new Set(), step = s => { if (!sent.has(s)) { sent.add(s); sendCount({ video: id, step: s }); } };
    step('open');
    vid.addEventListener('play', () => step('play'));
    vid.addEventListener('timeupdate', () => { if (vid.duration && vid.currentTime >= vid.duration / 2) step('half'); });
    vid.addEventListener('ended', () => step('end'));
  }

  // A news article or a week's Round-up (ru-<its Sunday>): opened, and read to the end (its end in view, at least
  // 15 seconds after it opened, while it's still on screen). Each once per visitor a day (the server sees to that).
  function countArticle(id, endEl) {
    sendCount({ article: id, step: 'open' });
    if (!endEl || !window.IntersectionObserver) return;
    const t0 = Date.now(), still = () => document.contains(endEl);
    let sent = false;
    const done = () => { if (!sent && still()) { sent = true; sendCount({ article: id, step: 'end' }); } };
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      io.disconnect();
      const wait = 15000 - (Date.now() - t0);
      if (wait <= 0) done(); else setTimeout(done, wait);
    });
    io.observe(endEl);
  }

  // The menu bar scrolls sideways on a phone. Keep the current page's item in view, and fade whichever edge
  // has more items past it, so Results and Stats don't just sit off-screen unnoticed.
  const navBar = $('#nav');
  // In Admin the menu bar holds Admin's tabs instead of the site's pages: same look, same scrolling.
  const SITE_NAV = navBar.innerHTML;
  function adminNav(html) {
    document.body.classList.toggle('adm-nav', !!html);
    if (html) { navBar.innerHTML = html; showNavItem(); }
    else if (navBar.innerHTML !== SITE_NAV) { navBar.innerHTML = SITE_NAV; navEdges(); }
  }
  function navEdges() {
    const max = navBar.scrollWidth - navBar.clientWidth;
    navBar.classList.toggle('more-l', navBar.scrollLeft > 4);
    navBar.classList.toggle('more-r', navBar.scrollLeft < max - 4);
  }
  // Scroll a sideways bar only if its current item is off (or nearly off) the edge.
  function inView(bar) {
    const a = bar.querySelector('a.on');
    if (a && bar.scrollWidth > bar.clientWidth) {
      const left = a.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft, right = left + a.offsetWidth;
      if (left < bar.scrollLeft + 24 || right > bar.scrollLeft + bar.clientWidth - 24) bar.scrollLeft = left - (bar.clientWidth - a.offsetWidth) / 2;
    }
  }
  function showNavItem() {
    inView(navBar);
    navEdges();
  }
  navBar.addEventListener('scroll', navEdges, { passive: true });
  window.addEventListener('resize', navEdges);

  // ---------- who am I ----------

  function mePicker(label = 'Viewing as') {
    const opts = Object.entries(D.players).filter(([, p]) => p.rank).sort((a, b) => a[1].name.localeCompare(b[1].name))
      .map(([k, p]) => `<option value="${k}"${k === me ? ' selected' : ''}>${esc(p.name)} (#${p.rank})</option>`).join('');
    return `<label class="me-pick"><span>${label}</span>
      <select data-me><option value="">Pick yourself…</option>${opts}</select></label>`;
  }
  document.addEventListener('change', e => {
    if (e.target.matches('[data-me]')) { me = e.target.value; store.set('ladder-me', me); render(false); }
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-me-clear]')) return;
    me = ''; store.set('ladder-me', '');
    render(false);
    main.querySelector('.me-box [data-me]')?.focus();
  });

  // ---------- ladder ----------

  // "You can challenge this player": a tennis ball (felt with a highlight and a shaded edge, white seams).
  const BALL_ICON = `<svg class="ball-ic" viewBox="0 0 64 64" aria-hidden="true">
      <defs><radialGradient id="ball-felt" cx="34%" cy="28%" r="74%"><stop offset="0" stop-color="#fbffc4"/><stop offset=".3" stop-color="#e8f45c"/><stop offset=".72" stop-color="#c3d22a"/><stop offset="1" stop-color="#8e9c14"/></radialGradient></defs>
      <circle cx="32" cy="32" r="30" fill="url(#ball-felt)"/>
      <path d="M11 13.5c11.5 8 11.5 29 0 37M53 13.5c-11.5 8-11.5 29 0 37" fill="none" stroke="#6f7a0e" stroke-opacity=".35" stroke-width="4.6" stroke-linecap="round" transform="translate(.8 1)"/>
      <path d="M11 13.5c11.5 8 11.5 29 0 37M53 13.5c-11.5 8-11.5 29 0 37" fill="none" stroke="#fffdf0" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse cx="23" cy="17" rx="9" ry="5" fill="#fff" opacity=".28" transform="rotate(-28 23 17)"/>
    </svg>`;
  // The ball by each player you can challenge. With online challenges on and your own link on this phone, it opens
  // your page with the challenge form for that player ready; otherwise it's their profile. Inside a row that's
  // already a link (the compact ladder) it can't be a link itself, so a click on it is caught below.
  const challengeTo = k => D.online && myPage() ? `${myPage()}/${encodeURIComponent(k)}` : '';
  const challengeBall = (k, why, tag = 'span') => {
    const go = challengeTo(k);
    const attrs = tag === 'a' ? ` href="${go || `#/p/${k}`}"` : go ? ` data-go="${go}" role="link" tabindex="0"` : '';
    return `<${tag}${attrs} class="can-tag ball${go ? ' go' : ''}" title="${esc(go ? `Challenge ${P(k).name}` : why)}" aria-label="Challenge ${esc(P(k).name)}">${BALL_ICON}</${tag}>`;
  };
  // Share: a link whose preview (in WhatsApp and the like) shows this player, match or result. On a phone, the
  // phone's own share sheet; where there's none, the link is copied (or, if it can't be, WhatsApp opens with it).
  const SHARE_IC = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="12" cy="3.5" r="2"/><circle cx="12" cy="12.5" r="2"/><circle cx="4" cy="8" r="2"/><path d="M5.8 7.1l4.4-2.6M5.8 8.9l4.4 2.6"/></svg>';
  let exampleNow = false; // made-up example data has nothing to share
  const shareBtn = (path, title, label = 'Share', cls = '') => exampleNow ? ''
    : `<button type="button" class="btn ghost small-btn share-btn${cls ? ` ${cls}` : ''}" data-share="${esc(path)}" data-share-title="${esc(title)}"${label ? '' : ` aria-label="Share ${esc(title)}" title="Share"`}>${SHARE_IC}${label ? `<span>${label}</span>` : ''}</button>`;
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-share]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const url = location.origin + b.dataset.share;
    const text = b.dataset.shareText; // an invite's message goes with its link
    if (navigator.share) { try { await navigator.share(text ? { title: b.dataset.shareTitle, text, url } : { title: b.dataset.shareTitle, url }); } catch { /* closed */ } return; }
    const said = b.querySelector('span');
    try { await navigator.clipboard.writeText(text ? `${text} ${url}` : url); } catch { window.open(`https://wa.me/?text=${encodeURIComponent(text ? `${text} ${url}` : url)}`, '_blank', 'noopener'); return; }
    if (said) { const was = said.textContent; said.textContent = 'Link copied'; setTimeout(() => { said.textContent = was; }, 2000); }
    else { b.classList.add('done'); b.title = 'Link copied'; setTimeout(() => b.classList.remove('done'), 2000); }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    e.preventDefault();
    location.hash = b.dataset.go;
  });
  document.addEventListener('keydown', e => {
    const b = e.key === 'Enter' && e.target.closest && e.target.closest('[data-go]');
    if (b) { e.preventDefault(); location.hash = b.dataset.go; }
  });

  // The key under the ladder: a row of its marks, a few words each. Detailed rows already spell out frozen, matches
  // and New, so that view only needs the arrows and the ball; Simple shows bare icons, so it lists them all. The
  // ball only shows for someone picked as Viewing as, and New only while a placement match is due.
  function tabsFade(nav) {
    if (!nav) return;
    const on = nav.querySelector('.on');
    if (on && on.offsetLeft + on.offsetWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - 24;
    const set = () => { nav.classList.toggle('more', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4); nav.classList.toggle('less', nav.scrollLeft > 4); };
    set(); nav.addEventListener('scroll', set, { passive: true });
  }

  function ladderKey(view, me) {
    const item = (mark, text) => `<li>${mark} ${text}</li>`;
    const ball = me ? item(`<span class="can-tag ball static" aria-hidden="true">${BALL_ICON}</span>`, 'You can challenge them') : '';
    const arrows = item('<span class="mv up">▲</span><span class="mv down">▼</span>', view === 'list' ? 'Places won or lost, last 30 days' : 'Places won or lost in their own matches, last 30 days');
    const marks = view === 'list' ? [
      item(`<span class="ic frozen">${UNAVAIL}</span>`, 'Unavailable'),
      item('<span class="ic match">⚔</span>', 'Match booked'),
      item('<span class="ic match pending">⚔</span>', 'Being arranged'),
      ball,
      D.ladder.some(k => P(k).placementDue) ? item('<span class="ic new">New</span>', 'Placement match due') : '',
    ] : [ball];
    return `<ul class="key-row">${arrows}${marks.join('')}</ul>`;
  }

  function ladder() {
    // Compact: the whole ladder at a glance, in columns on a wide screen.
    const items = D.ladder.map(k => {
      const p = P(k);
      const pend = shownFixture(k);
      const opp = pend ? (pend.challenger === k ? pend.defender : pend.challenger) : '';
      const can = me && me !== k ? canChallenge(me, k) : null;
      const marks = [
        p.frozen ? `<span class="ic frozen" title="${esc(uaText(p.frozen))}">${UNAVAIL}</span>` : '',
        // Gold: a confirmed match. Grey in a dashed ring: a challenge waiting for the Director to confirm it.
        pend ? `<span class="ic match${arranging(pend) || isMoving(pend) ? ' pending' : ''}" title="${isMoving(pend) ? 'Being moved' : arranging(pend) ? `Challenge ${STATUS[pend.status].toLowerCase()}` : 'Match lined up'} v ${esc(P(opp).name)}">⚔</span>` : '',
        p.placementDue ? '<span class="ic new" title="New: placement match due">New</span>' : '',
        can?.ok ? challengeBall(k, can.why) : '',
      ].join('');
      return `<li class="${k === me ? 'me' : ''}${p.frozen ? ' is-frozen' : ''}${can?.ok ? ' can' : ''}${onCourt(k) ? ' oncourt' : ''}"><a href="#/p/${k}">
        <span class="rank r${p.rank}">${p.rank}</span>${moveTag(p.mv30)}<span class="nm">${esc(p.name)}</span>${courtMark(k)}${badge(p.club)}${marks}</a></li>`;
    }).join('');
    // Form and W–L only once there's a ladder result to show: until then every row would read 0–0.
    const played = D.matches.some(m => m.counts);
    const rows = D.ladder.map(k => {
      const p = P(k), s = p.stats;
      const pend = shownFixture(k);
      const opp = pend ? (pend.challenger === k ? pend.defender : pend.challenger) : '';
      const can = me && me !== k ? canChallenge(me, k) : null;
      const tags = [
        p.frozen ? `<span class="chip frozen">${UNAVAIL} ${esc(uaText(p.frozen))}</span>` : '',
        // The date only once the Director has confirmed it.
        onCourt(k) ? `<span class="chip oc-chip">On court now v ${esc(P(onCourt(k).challenger === k ? onCourt(k).defender : onCourt(k).challenger).name)}</span>`
          : pend ? `<span class="chip match${arranging(pend) || isMoving(pend) ? ' pending' : ''}" title="${isMoving(pend) ? 'Being moved' : arranging(pend) ? `Challenge ${STATUS[pend.status].toLowerCase()}` : 'Match lined up'}">⚔ v ${esc(P(opp).name)}${isMoving(pend) ? ' · being moved' : arranging(pend) ? ' · being arranged' : pend.matchDate ? `, ${shortDate(pend.matchDate)}` : ''}</span>` : '',
        p.placementDue ? '<span class="chip new">New: placement match due</span>' : '',
      ].join('');
      return `<tr class="${k === me ? 'me' : ''}${p.frozen ? ' is-frozen' : ''}${can?.ok ? ' can' : ''}${onCourt(k) ? ' oncourt' : ''}" data-href="#/p/${k}">
        <td class="rank r${p.rank}">${p.rank}</td>
        <td class="mvc">${moveTag(p.mv30)}</td>
        <td><div class="who"><div>${link(k)}${badge(p.club)}${k === me ? ' <span class="you">you</span>' : ''}<div class="tags">${tags}</div>${played && s.form.length ? `<div class="form-sm">${formDots(s.form)}</div>` : ''}</div></div></td>
        ${played ? `<td class="hide-sm">${formDots(s.form)}</td>
        <td class="num wl">${s.wins + s.losses ? `${s.wins}–${s.losses}` : '<span class="muted" aria-label="No matches yet">–</span>'}</td>` : ''}
        <td class="cc">${can?.ok ? challengeBall(k, can.why, 'a') : ''}</td>
      </tr>`;
    }).join('');
    const myBit = D.startsOn ? `The ladder starts on ${fmtDate(D.startsOn)}. Challenges open then.` : me ? (() => {
      const targets = D.ladder.filter(k => k !== me && canChallenge(me, k).ok);
      const mine = P(me);
      if (shownFixture(me)) return ''; // his row on the ladder shows his match
      if (D.pending[me]) return `Your challenge is with the Ladder Director to confirm.`;
      if (mine.frozen && !mine.frozen.canIssue) return `You're marked unavailable (${esc(frozenText(mine.frozen))}).`;
      // Who you can challenge is shown by the tennis balls on the ladder itself, so nothing is said here.
      return targets.length ? '' : 'Nobody above you can be challenged right now. Tap a player to see why.';
    })() : '';
    const notice = !D.ladder.length ? '<p class="empty">Nobody is on the ladder yet: the Ladder Director is setting it up.</p>'
      : D.startsOn ? `<div class="banner new">The ladder starts on <b>${fmtDate(D.startsOn)}</b>. This is the starting order; challenges open on the day.</div>` : '';
    // A Title Match lined up gets a gold ribbon above the ladder, pointing to its poster on Fixtures.
    const tm = D.fixtures.find(f => confirmed(f) && (f.dRank || P(f.defender).rank) === 1);
    const ribbon = tm ? `<a class="tm-ribbon" href="#/fixtures"><span class="tm-ribbon-k">★ Title Match</span>
      <span>${esc(P(tm.challenger).name)} <small>#${P(tm.challenger).rank || '–'}</small> v ${esc(P(tm.defender).name)} <small>#1</small></span>
      <span class="tm-ribbon-when">${courtState(tm) === 'live' ? '<span class="live-dot"></span>On court now' : tm.matchDate ? fmtDate(tm.matchDate) : 'Date to be confirmed'} →</span></a>` : '';
    // Who's looking, under the ladder (the top of the board is the same for everyone). Once his phone has opened
    // his link it's his: no picker, just a note if there's something to say.
    const myBitP = myBit ? `<p class="me-box-note">${myBit}</p>` : '';
    const meBox = myPage() ? (myBit ? `<div class="me-box plain">${myBitP}</div>` : '')
      : me && P(me) ? `<div class="me-box"><p class="me-who">Viewing as <b>${esc(P(me).name)}</b>${P(me).rank ? ` (#${P(me).rank})` : ''}</p>
        <a class="btn small-btn" data-tap="activate" target="_blank" rel="noopener" href="${activateLink(P(me))}">Activate your profile</a> <a class="me-why" href="#/guide/activate">Why?</a>
        <button type="button" class="linkish me-change" data-me-clear>Not you? Change</button>${myBitP}</div>`
      : `<div class="me-box">${mePicker('On the ladder? Pick your name to see who you can challenge')}${myBitP}</div>`;
    main.innerHTML = ribbon + panel({
      title: 'The Ladder',
      cls: 'board-ladder',
      big: true,
      tools: `<div class="seg" role="group" aria-label="Ladder view"><button type="button" data-view="detail" class="${view === 'detail' ? 'on' : ''}">Detailed</button><button type="button" data-view="list" class="${view === 'list' ? 'on' : ''}">Simple</button></div>`,
      body: notice + (!D.ladder.length ? '' : view === 'list'
        ? `<ol class="ladder-list">${items}</ol>`
        : `<table class="ladder">
        <thead><tr><th>#</th><th class="mvc"><span class="sr">Move</span></th><th>Player</th>${played ? '<th class="hide-sm">Form</th><th class="num">W–L</th>' : ''}<th class="cc"></th></tr></thead>
        <tbody>${rows}</tbody></table>`) +
        (!D.ladder.length ? '' : meBox + ladderKey(view, me)),
    });
    // The Movements and Challenges boxes that sat under the ladder are gone until that summary is rebuilt.
  }
  main.addEventListener('submit', async e => {
    const form = e.target.closest('[data-lc-form]');
    if (!form) return;
    e.preventDefault();
    const fid = form.dataset.lcForm, msg = form.querySelector('.lc-msg'), btn = form.querySelector('button');
    const textEl = form.querySelector('[name=text]'), scoreEl = form.querySelector('[name=score]');
    const text = textEl ? textEl.value.trim() : '', score = scoreEl.value.trim() === liveScore(P2(fid)) ? '' : scoreEl.value.trim();
    if (!text && !score) { msg.textContent = 'That’s the score already.'; return; }
    btn.disabled = true; msg.textContent = 'Saving…';
    try {
      const r = await liveSend(encodeURIComponent(fid), 'POST', { text, score, serve: liveServe(P2(fid)), third: liveThird(P2(fid)) || undefined });
      if (!r) { msg.textContent = 'No connection: try again.'; return; }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = j.error || 'That didn’t save: try again.'; return; }
      if (textEl) textEl.value = '';
      await fetchLive(); patchLive();
      const m2 = main.querySelector(`[data-lc-form="${CSS.escape(fid)}"] .lc-msg`);
      if (m2) m2.textContent = 'Score saved.';
    } finally { btn.disabled = false; }
  });
  const P2 = fid => everyFx().find(x => x.id === fid) || {};
  main.addEventListener('click', async e => {
    const tap = e.target.closest('[data-pad-who], [data-pad-undo], [data-pad-serve], [data-pad-third]');
    if (!tap) return;
    const box = tap.closest('[data-pad]'), f = P2(box.dataset.pad);
    box.querySelectorAll('button').forEach(b => { b.disabled = true; });
    const id = encodeURIComponent(f.id);
    let r;
    if (tap.dataset.padWho !== undefined) {
      const next = padNext(f, +tap.dataset.padWho);
      if (next) r = await liveSend(id, 'POST', next);
    } else if (tap.dataset.padServe !== undefined) {
      const sets = padSets(f).length ? padSets(f) : [[0, 0]];
      if (liveServe(f) !== +tap.dataset.padServe) r = await liveSend(id, 'POST', { sets, serve: +tap.dataset.padServe, third: liveThird(f) || undefined });
    } else if (tap.dataset.padThird !== undefined) {
      r = await liveSend(id, 'POST', { sets: padSets(f), serve: liveServe(f), third: tap.dataset.padThird });
    } else {
      const last = lastPadPost(f);
      if (last) r = await liveSend(`${id}/${last.id}`, 'DELETE');
    }
    if (r && !r.ok) { const j = await r.json().catch(() => ({})); alert(j.error || 'That didn’t go through: try again.'); }
    if (r === null) alert('No connection: try again.');
    await fetchLive(); patchLive();
  });
  // "Update the score": the site checks this phone is at the courts, then shows it the score pad.
  main.addEventListener('click', async e => {
    const keep = e.target.closest('[data-lc-keep]');
    if (!keep) return;
    const fid = keep.dataset.lcKeep, msg = keep.parentNode.querySelector('.lc-msg');
    keep.disabled = true; msg.textContent = 'Checking you’re at the courts…';
    keep.parentNode.querySelectorAll('.lc-help').forEach(x => x.remove());
    const r = await liveSend(encodeURIComponent(fid), 'POST', { check: true });
    const j = r ? await r.json().catch(() => ({})) : {};
    keep.disabled = false;
    if (!r) { msg.textContent = 'No connection: try again.'; return; }
    if (!r.ok && geoBlocked) { msg.textContent = ''; msg.insertAdjacentHTML('afterend', blockedHelp()); return; }
    if (!r.ok) { msg.textContent = j.error || 'That didn’t work: try again.'; return; }
    scoring.add(fid);
    const box = keep.closest('.lc');
    if (box) box.outerHTML = lcBlock(P2(fid));
  });
  main.addEventListener('click', async e => {
    const del = e.target.closest('[data-lc-del]');
    if (!del) return;
    if (!confirm('Remove this post?')) return;
    const r = await liveSend(del.dataset.lcDel, 'DELETE');
    if (!r || !r.ok) { alert('Couldn’t remove it: try again.'); return; }
    await fetchLive(); patchLive();
  });
  main.addEventListener('click', e => {
    const v = e.target.closest('[data-view]');
    if (v) { view = v.dataset.view; store.set('ladder-view', view === 'detail' ? '' : view); render(false); return; }
    // Giant-killers: tapping a player's row (or its ▶) opens his list of upsets.
    const gk = e.target.closest('tr.gk-row');
    if (gk && !e.target.closest('a')) {
      const open = gk.classList.toggle('open');
      gk.nextElementSibling.hidden = !open;
      gk.querySelector('.gk-more').setAttribute('aria-expanded', open);
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,select')) location.hash = tr.dataset.href;
  });

  // ---------- fixtures ----------

  // A time as typed in the sheet, shown in 24-hour form: "10:30am" → 10:30, "5pm" → 17:00, and a slip
  // like "17:00pm" → 17:00. Anything else ("?", "after work") is shown as typed.
  function niceTime(t) {
    const m = String(t || '').trim().match(/^(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm)?$/i);
    if (!m) return String(t || '').trim();
    let h = +m[1];
    const ap = (m[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return h > 23 || (!m[2] && !ap) ? String(t).trim() : `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
  }
  const STATUS = { requested: 'Requested', finalising: 'Finalising', approval: 'Awaiting approval', confirmed: 'Confirmed', rain: 'Rained out' };
  const arranging = f => !!f && ['requested', 'finalising'].includes(f.status); // not confirmed yet
  // The challenges and the outside matches to come (league, TSA, club champs, club ladder: D.outside), for what any
  // match being played gets: the live score, the weather on court. Everything about challenges reads D.fixtures.
  const everyFx = () => [...D.fixtures, ...(D.outside || [])];
  const thirdSet = f => f.format ? esc(f.format.replace(/^3rd set:?\s*/i, '')) : '';
  // On court now: a confirmed match from its start time for 2½ hours (a full three-setter), Cape Town time. After
  // that, with no result yet, it waits with the played ones. A match with no time in the sheet never lights up.
  const LIVE_MINS = 150;
  const saNow = () => {
    const s = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Johannesburg' }); // "2026-12-06 16:05:00"
    return { day: s.slice(0, 10), mins: +s.slice(11, 13) * 60 + +s.slice(14, 16) };
  };
  // 'live' while it's being played, 'done' once its time is up (still no result), '' otherwise.
  const courtState = f => {
    if (!f || f.status !== 'confirmed' || !f.matchDate || (D.moving || []).includes(f.id)) return ''; // being moved: not on at its old time
    const t = niceTime(f.time), now = saNow();
    if (f.matchDate !== now.day || !/^\d\d:\d\d$/.test(t)) return '';
    const start = +t.slice(0, 2) * 60 + +t.slice(3);
    return now.mins < start ? '' : now.mins < start + LIVE_MINS ? 'live' : 'done';
  };
  // Who's on court now, by player key: { key: fixture }. Worked out once a minute (names are drawn all over a page).
  let ocAt = '', ocMap = {};
  const onCourt = k => {
    const n = saNow(), at = `${n.day} ${n.mins} ${D.updated}`;
    if (at !== ocAt || ocMap.d !== D) {
      ocAt = at; ocMap = { d: D, by: {} };
      for (const f of everyFx()) if (courtState(f) === 'live') for (const x of [f.challenger, f.defender]) if (x) ocMap.by[x] = f;
    }
    return ocMap.by[k] || null;
  };
  // Drawn for small sizes: flat felt and thick seams, so it still looks like a tennis ball at 14px.
  const OC_BALL = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="31" fill="#d6e63c"/><g fill="none" stroke-linecap="round"><path d="M12 9c15 11 15 35 0 46M52 9c-15 11-15 35 0 46" stroke="#6f7d12" stroke-width="11"/><path d="M12 9c15 11 15 35 0 46M52 9c-15 11-15 35 0 46" stroke="#fff" stroke-width="6"/></g></svg>';
  // The mark after his name wherever it's drawn while he's playing: a small tennis ball.
  const courtMark = k => {
    const f = onCourt(k);
    if (!f) return '';
    const o = P(f.challenger === k ? f.defender : f.challenger);
    const t = `On court now${o ? ` v ${o.name}` : ''}`;
    return `<span class="oc" data-oc="${esc(k)}" role="img" title="${esc(t)}" aria-label="${esc(t)}">${OC_BALL}</span>`;
  };
  // A line that says so and opens the match: on his profile and on a news article about him.
  const courtBar = k => {
    const f = onCourt(k);
    if (!f) return '';
    const o = f.challenger === k ? f.defender : f.challenger, sc = liveScore(f);
    return `<a class="oc-bar" data-oc="${esc(k)}" href="#/fixtures/${encodeURIComponent(f.id)}"><span class="oc" aria-hidden="true">${OC_BALL}</span><span><b>${esc(P(k).name)} is on court now</b> v ${esc(P(o).name)}${f.venue ? ` at ${esc(f.venue)}` : ''}${sc ? ` · <b>${esc(sc)}</b>` : ''}</span><span class="oc-go">${sc ? 'Live score' : 'See the match'} →</span></a>`;
  };
  // In an article's words, the mark goes after the first mention of a player in its match who's on court. Takes and
  // gives escaped text. done: the players already marked.
  const artPlayers = a => a.kind === 'Feature' && D.players[a.player] ? [a.player] : String(a.match || '').split('~').slice(1).filter(k => D.players[k]);
  const markNames = (html, a, done = new Set()) => {
    for (const k of artPlayers(a)) {
      if (done.has(k) || !onCourt(k)) continue;
      const w = P(k).name.split(/\s+/), first = esc(w.length > 2 ? w.slice(0, -1).join(' ') : w[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]');
      html = html.replace(new RegExp(`(^|[^\\w-])(${first})(?![\\w-])`), (m, b, n) => { done.add(k); return `${b}<span class="oc-nw">${n}${courtMark(k)}</span>`; });
    }
    return html;
  };
  const liveChip = f => `<span class="bn-live" data-live-chip="${esc(f.id)}"><span class="live-dot"></span>Playing now · started ${esc(niceTime(f.time))}${liveScore(f) ? ` · Live score <b>${esc(liveScore(f))}</b>` : ''}</span>`;

  // ---------- live commentary ----------
  // On a live match's banner, a small ball after the name of whoever is serving (kept up to date with the score).
  const srvBall = (f, w) => `<i class="ball-dot bn-srv" data-srv="${esc(f.id)}" data-w="${w}" title="Serving" aria-label="serving"${liveServe(f) === w ? '' : ' hidden'}></i>`;
  // Posts on a match being played, opened from its banner on Fixtures. Read by everyone, refreshed every 15 seconds
  // while Fixtures is open. Anyone at the courts can update the score: "Update the score" checks the phone's location
  // with the site, and each update sends it again (checked, never kept). The site admin (on a device unlocked on
  // the admin page) can score from anywhere.
  let LIVE = {}, liveAt = 0;
  const canPost = () => deskRole.get() === 'owner' && !!deskKey.get();
  // The matches this phone has been let update the score of today (after "Update the score" found it at the courts).
  const scoring = {
    get: () => { try { const v = JSON.parse(sessionStorage.getItem('live-scoring') || '{}'); return v.day === saNow().day ? v.ids : []; } catch { return []; } },
    add(id) { try { sessionStorage.setItem('live-scoring', JSON.stringify({ day: saNow().day, ids: [...new Set([...scoring.get(), id])] })); } catch {} },
  };
  const canScore = f => canPost() || scoring.get().includes(f.id);
  const pinned = f => (D.pins || []).some(k => k.toLowerCase() === Ladder.clubOf(f.venue).toLowerCase());
  // Where the phone is, for each update (a fix up to a minute old will do): { lat, lon, acc }, or {} if it can't say.
  // geoBlocked: the phone said no to the site having its location (it then stops asking: see blockedHelp).
  let geoBlocked = false;
  const herePos = () => new Promise(res => {
    if (deskKey.get() || !navigator.geolocation) return res({});
    navigator.geolocation.getCurrentPosition(p => { geoBlocked = false; res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }); },
      e => { geoBlocked = !!e && e.code === 1; res({}); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
  // How to let the site have the location again, for this kind of phone: once blocked, the phone won't ask again.
  const blockedHelp = () => {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const steps = ios ? ['Tap <span class="k">aA</span> in the address bar, then <b>Website Settings</b>', 'Set <b>Location</b> to <b>Allow</b>']
      : ['Tap the <span class="k">⚙︎</span> icon to the left of the web address', 'Tap <b>Permissions</b>, then switch on <b>Location</b>'];
    return `<div class="lc-help"><p><em>Location is blocked for this site on your ${ios || /Android/.test(ua) ? 'phone' : 'browser'}.</em> To turn it on:</p>
      <ol>${steps.map(x => `<li>${x}</li>`).join('')}</ol>
      <p class="then">Then tap Update the score again. It’s only checked while you keep the score; it isn’t saved.</p></div>`;
  };
  const liveSend = async (path, method, body) => fetch(`/api/live/${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-badges-key': deskKey.get(), 'x-admin-key': deskKey.get() }, body: JSON.stringify({ ...(body || {}), ...(await herePos()) }) }).catch(() => null);
  const liveScore = f => { const ps = LIVE[f.id] || []; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].score) return ps[i].score; return ''; };
  const showsCommentary = f => (LIVE[f.id] || []).length > 0 || ((canPost() || pinned(f)) && f.status === 'confirmed' && f.matchDate === D.today && courtState(f) === 'live'); // once its time is up, only if someone kept score
  const lcTime = iso => new Date(iso).toLocaleTimeString('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit' });
  const lcFeed = f => {
    // A tap on the score pad isn't a line of its own, unless it finished a set.
    const ps = (LIVE[f.id] || []).filter(p => p.text || !p.sets || setWonBy(p.sets[p.sets.length - 1], setKind(f, p.sets.length - 1)) >= 0).slice().reverse();
    if (!ps.length) return '<li class="lc-none">No commentary yet.</li>';
    return ps.map(p => `<li><span class="lc-t">${lcTime(p.at)}</span><span class="lc-x">${p.score ? `<b class="lc-s">${esc(p.score)}</b> ` : ''}${esc(p.text)}</span>${deskKey.get() ? `<button type="button" class="lc-del" data-lc-del="${esc(f.id)}/${esc(p.id)}" aria-label="Remove this post" title="Remove">×</button>` : ''}</li>`).join('');
  };
  // Live score only for now: the written commentary (the text box and the feed, lcFeed) is switched off.
  const lcBlock = f => !showsCommentary(f) ? '' : `<section class="lc" data-fid="${esc(f.id)}">
      <h4><span class="live-dot"></span>Live score</h4>
      ${!canScore(f) ? `<p class="lc-now"><b>${esc(liveScore(f) || 'No score yet')}</b><span>${esc(P(f.challenger).name)} first</span><span class="lc-srv"${liveServe(f) === null ? ' hidden' : ''}><i class="ball-dot"></i><span>${liveServe(f) === null ? '' : esc(P(liveServe(f) ? f.defender : f.challenger).name)}</span> serving</span></p>` : ''}
      ${!canScore(f) && pinned(f) && courtState(f) ? `<div class="lc-keep"><button type="button" class="btn small-btn" data-lc-keep="${esc(f.id)}">Update the score</button><span class="lc-msg" role="status">At the courts? Anyone there can update the live score.</span></div>` : ''}
      ${canScore(f) ? `${scorePad(f)}<form class="lc-form" data-lc-form="${esc(f.id)}">
        <details class="lc-fix"><summary>Fix the score by typing it</summary>
          <input name="score" maxlength="30" value="${esc(liveScore(f))}" placeholder="Games, challenger first: 6-4 2-1" autocomplete="off" aria-label="Score">
          <div class="lc-row"><button class="btn small-btn" type="submit">Save score</button><span class="lc-msg" role="status"></span></div>
        </details>
      </form>` : ''}
    </section>`;
  // The score pad: a +1 button for each player, challenger on the left. It knows when a set is won (6 games with a
  // 2-game lead, or 7; the 3rd set as the match's format says: a full set, a 4-game short set, or a 10-point
  // tiebreak) and when the match is over (two sets). Each tap posts the new score; Undo removes the last tap.
  const padSets = f => { const ps = LIVE[f.id] || []; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].sets) return ps[i].sets; return []; };
  // The deciding set: as chosen on the pad at one set all, else as booked (a full set if the booking doesn't say).
  const bookedThird = f => /4-game/i.test(f.format || '') ? 'short' : /tiebreak/i.test(f.format || '') ? 'tb' : /full/i.test(f.format || '') ? 'full' : '';
  const liveThird = f => { const ps = LIVE[f.id] || []; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].sets) return ps[i].third || ''; return ''; };
  const setKind = (f, i) => i < 2 ? 'full' : liveThird(f) || bookedThird(f) || 'full';
  const THIRD = { full: 'Full set', short: '4-game short set', tb: '10-point tiebreak' };
  // One set all and the decider not chosen yet: the pad asks.
  const needsDecider = f => { const s = padSets(f); return s.length === 2 && !liveThird(f) && setWonBy(s[1], 'full') >= 0 && setWonBy(s[0], 'full') !== setWonBy(s[1], 'full'); };
  const setWonBy = (s, kind) => {
    for (const [a, b, who] of [[s[0], s[1], 0], [s[1], s[0], 1]]) {
      if (kind === 'tb' ? a >= 10 && a - b >= 2 : kind === 'short' ? (a >= 4 && a - b >= 2) || a === 5 : (a >= 6 && a - b >= 2) || a === 7) return who;
    }
    return -1;
  };
  const matchWon = (f, sets) => { const w = [0, 0]; sets.forEach((s, i) => { const x = setWonBy(s, setKind(f, i)); if (x >= 0) w[x]++; }); return w[0] === 2 ? 0 : w[1] === 2 ? 1 : -1; };
  // Who's serving (0 the challenger, 1 the defender), once someone has said with the ball on the pad; null before.
  // It then swaps every game, and in a 10-point tiebreak after the first point and every two after that, until the
  // other ball is tapped to correct it.
  const liveServe = f => { const ps = LIVE[f.id] || []; for (let i = ps.length - 1; i >= 0; i--) if (ps[i].sets) return ps[i].serve === 0 || ps[i].serve === 1 ? ps[i].serve : null; return null; };
  function padNext(f, who) {
    const sets = padSets(f).map(s => s.slice());
    if (matchWon(f, sets) >= 0) return null;
    if (!sets.length || setWonBy(sets[sets.length - 1], setKind(f, sets.length - 1)) >= 0) sets.push([0, 0]);
    const cur = sets[sets.length - 1];
    cur[who]++;
    const sv = liveServe(f), tb = setKind(f, sets.length - 1) === 'tb';
    const swap = !tb || (cur[0] + cur[1]) % 2 === 1;
    return { sets, serve: sv === null ? null : swap ? 1 - sv : sv, third: liveThird(f) || undefined };
  }
  const lastPadPost = f => { const ps = LIVE[f.id] || []; const p = ps[ps.length - 1]; return p && p.sets && !p.text ? p : null; };
  const shortName = k => esc(P(k).name);
  const scorePad = f => {
    const sets = padSets(f), won = matchWon(f, sets), i = Math.max(sets.length - 1, 0);
    const cur = sets[i] || [0, 0], kind = setKind(f, sets.length && setWonBy(cur, setKind(f, i)) >= 0 ? i + 1 : i);
    const unit = kind === 'tb' ? 'point' : 'game';
    const line = sets.length ? sets.map(s => s.join('–')).join('  ') : '0–0';
    const note = won >= 0 ? `Match over: ${shortName(won ? f.defender : f.challenger)} wins`
      : sets.length && setWonBy(cur, setKind(f, i)) >= 0 ? `Set ${i + 1} to ${shortName(setWonBy(cur, setKind(f, i)) ? f.defender : f.challenger)} · next tap starts set ${i + 2}${setKind(f, i + 1) === 'tb' ? ' (10-point tiebreak)' : setKind(f, i + 1) === 'short' ? ' (4-game short set)' : ''}`
      : `Set ${sets.length || 1}${kind === 'tb' ? ': 10-point tiebreak, tap for each point' : ''}`;
    return `<div class="pad" data-pad="${esc(f.id)}">
        <p class="pad-score"><b>${line}</b><span>${needsDecider(f) ? 'One set all. What’s the deciding set?' : note}</span></p>
        ${needsDecider(f) ? `<div class="pad-third">${['full', 'short', 'tb'].map(k => `<button type="button" class="pad-btn${bookedThird(f) === k ? ' booked' : ''}" data-pad-third="${k}">${THIRD[k]}${bookedThird(f) === k ? '<small>as booked</small>' : ''}</button>`).join('')}</div>` : ''}
        <div class="pad-btns"${needsDecider(f) ? ' hidden' : ''}>
          ${[0, 1].map(w => { const k = w ? f.defender : f.challenger, on = liveServe(f) === w; return `<div class="pad-side">
            <button type="button" class="pad-btn" data-pad-who="${w}"${won >= 0 ? ' disabled' : ''}>${shortName(k)}<small>+1 ${unit}</small></button>
            <button type="button" class="pad-ball${on ? ' on' : ''}" data-pad-serve="${w}"${won >= 0 ? ' disabled' : ''} aria-pressed="${on}" aria-label="${shortName(k)} is serving" title="${on ? `${shortName(k)} is serving` : `Tap if ${shortName(k)} is serving`}"></button>
          </div>`; }).join('')}
        </div>
        <p class="pad-hint">${liveServe(f) === null ? 'Tap a ball to say who’s serving; it then swaps each game by itself.' : 'The ball swaps each game by itself. Tap the other ball if it’s wrong.'}</p>
        <button type="button" class="pad-undo" data-pad-undo${lastPadPost(f) ? '' : ' disabled'}>Undo last tap</button>
      </div>`;
  };
  async function fetchLive() {
    liveAt = Date.now();
    try { const r = await fetch('/api/live', { cache: 'no-store' }); if (r.ok) { LIVE = (await r.json()).posts || {}; return true; } } catch { /* offline: next time */ }
    return false;
  }
  // Updates the commentary already on the page; a match that now needs a box it hasn't got redraws Fixtures (unless
  // a banner is open, so nobody loses their place).
  function patchLive() {
    if (route().page !== 'fixtures') return;
    let missing = false;
    for (const f of everyFx()) {
      const box = main.querySelector(`.lc[data-fid="${CSS.escape(f.id)}"]`);
      const chip = main.querySelector(`[data-live-chip="${CSS.escape(f.id)}"]`);
      if (chip) chip.outerHTML = liveChip(f);
      main.querySelectorAll(`[data-srv="${CSS.escape(f.id)}"]`).forEach(b => { b.hidden = liveServe(f) !== +b.dataset.w; });
      const feed = box && box.querySelector('.lc-feed');
      if (feed) feed.innerHTML = lcFeed(f);
      const now = box && box.querySelector('.lc-now');
      if (now) {
        now.querySelector('b').textContent = liveScore(f) || 'No score yet';
        const srv = now.querySelector('.lc-srv'), sv = liveServe(f);
        srv.hidden = sv === null;
        if (sv !== null) srv.querySelector('span').textContent = P(sv ? f.defender : f.challenger).name;
      }
      // A finished match someone kept score on gets its box once the score arrives (it isn't drawn before).
      if (!box && showsCommentary(f) && main.querySelector(`[data-fx="${CSS.escape(f.id)}"]`)) missing = true;
      const pad = box && box.querySelector('.pad');
      if (pad) pad.outerHTML = scorePad(f);
      else if (canScore(f) && showsCommentary(f) && courtState(f) === 'live') missing = true;
    }
    if (missing && !main.querySelector('details[open]')) render(false, true);
  }
  setInterval(() => {
    if (!D || document.hidden || route().page !== 'fixtures') return;
    if (!everyFx().some(f => f.status === 'confirmed' && f.matchDate === D.today)) return;
    fetchLive().then(ok => { if (ok) patchLive(); });
  }, 15000);
  const soonText = f => {
    const cs = courtState(f);
    if (cs) return cs === 'live' ? ['live', 'On court now'] : ['over', 'Awaiting the result'];
    const n = f.matchDate ? days(D.today, f.matchDate) : null;
    return n === null ? null : n < 0 ? ['over', 'Awaiting the result'] : n === 0 ? ['soon', 'Today'] : n === 1 ? ['soon', 'Tomorrow'] : ['', `In ${plural(n, 'day')}`];
  };
  // When a fixture is played, with its status: Requested or Finalising (still being arranged), Confirmed, or
  // Rained out.
  function fxWhen(f, grouped) {
    const when = f.status === 'rain' ? `Replay by <b>${fmtDate(f.deadline)}</b>`
      : f.matchDate ? `${arranging(f) ? 'Proposed: ' : ''}<b>${fmtDate(f.matchDate)}</b>${f.time ? `, ${esc(niceTime(f.time))}` : ''}${f.venue ? ` · ${esc(f.venue)}` : ''}`
      : `${f.status === 'requested' ? 'Waiting on other player' : 'Date to be arranged'}${f.venue ? ` · ${esc(f.venue)}` : ''}`;
    // Being moved: the old time struck out, and no countdown to it (as on the Fixtures page).
    if (isMoving(f)) {
      const old = `${fmtDate(f.matchDate)}${f.time ? `, ${esc(niceTime(f.time))}` : ''}`;
      return `${grouped ? '' : `<span class="st st-finalising">Being moved</span>`}<span><span class="rs-was">${old}</span> · new time to be agreed${f.venue ? ` · ${esc(f.venue)}` : ''}</span>`;
    }
    const s = f.status === 'confirmed' ? soonText(f) : null; // no countdown to a date that isn't fixed
    const soon = s ? `<span class="due ${s[0]}">${s[0] === 'live' ? '<span class="live-dot"></span>' : ''}${s[1]}</span>${s[0] === 'live' ? wxTag('line', f.venue, f.matchDate, f.time, f.id) : ''}` : '';
    const third = f.format ? `<span class="fx-format">3rd set: ${thirdSet(f)}</span>` : '';
    return `${grouped ? '' : `<span class="st st-${f.status}">${STATUS[f.status] || ''}</span>`}${f.placement ? '<span class="chip new">Placement</span>' : ''}<span>${when}</span>${third}${soon}`;
  }
  // The posters' date line: big, at the top, so it's on the first screen of a phone.
  function posterWhen(f) {
    const s = soonText(f);
    if (!f.matchDate) return '<p class="poster-when"><span class="pw-day">Date to be confirmed</span></p>';
    return `<p class="poster-when">
      ${s ? `<span class="pw-soon ${s[0]}">${s[0] === 'live' ? '<span class="live-dot"></span>' : ''}${s[1]}</span>` : ''}
      <span class="pw-main"><span class="pw-day">${fmtDate(f.matchDate)}</span>${f.time ? `<span class="pw-time">${esc(niceTime(f.time))}</span>` : ''}</span>
      ${f.venue ? `<span class="pw-venue">${esc(f.venue)}</span>` : ''}
    </p>`;
  }
  // A Requested challenge waits on the player challenged: a small clock after their name.
  const waiting = name => `<span class="fx-wait" title="Waiting for ${esc(name)} to reply" aria-label="waiting for ${esc(name)} to reply"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#d9e64a" stroke="#17301f" stroke-width="1.2"/><path d="M8 3.8V8l2.9 1.9" fill="none" stroke="#17301f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
  // Ranks are today's, not the ones when the challenge was entered: two fixtures entered on different days would
  // otherwise show the same player at two different numbers. (Results keep the ranks at the time of the match.)
  function fixtureCard(f, grouped) {
    const c = P(f.challenger), d = P(f.defender);
    return `<li class="fx ${f.status}" data-fx="${esc(f.id)}">
      <div class="fx-players">
        <span class="fx-p"><span class="fx-rank">#${c.rank || '–'}</span> ${link(f.challenger)}${badge(c.club)}</span>
        <span class="v">v</span>
        <span class="fx-p"><span class="fx-rank">#${d.rank || '–'}</span> ${link(f.defender)}${badge(d.club)}${f.status === 'requested' ? waiting(d.name) : ''}</span>
      </div>
      <div class="fx-when">${fxWhen(f, grouped)}</div>
    </li>`;
  }
  // The fixtures the site shows: Requested, Finalising, Confirmed and Rained out.
  // Only Confirmed ones are billed on the posters and the Title Match ribbon.
  const live = f => f && ['requested', 'finalising', 'confirmed', 'rain'].includes(f.status);
  const confirmed = f => f && f.status === 'confirmed';
  const bySoonest = (a, b) => (a.matchDate || a.deadline).localeCompare(b.matchDate || b.deadline);
  const lined = () => D.fixtures.filter(live).sort(bySoonest);
  // A player's fixture to show: their confirmed match, else a challenge still being arranged.
  const shownFixture = k => {
    const id = D.pending[k] || ((D.awaiting || {})[k] || [])[0];
    const f = id ? D.fixtures.find(x => x.id === id) : null;
    return live(f) ? f : null;
  };
  function upcoming(limit, skip) {
    const list = lined().filter(f => f !== skip);
    return list.length ? `<ul class="fixtures">${list.slice(0, limit || 99).map(f => fixtureCard(f)).join('')}</ul>` : `<p class="empty">No ${skip ? 'other ' : ''}challenges lined up.</p>`;
  }
  // The Fixtures page: a banner for each match with a date, under a heading for its day, soonest first. The
  // names are the banner; when, where and the 3rd set go small underneath. A date still being agreed is a
  // dashed "pencilled in" banner on its day; challenges with no date yet (and rained-out ones) wait in a short
  // list at the bottom. The feature match is a gold banner that turns into its poster when tapped (on court, it
  // opens the live score like the rest); every other
  // banner opens a small panel underneath (the players side by side, head to head, what's at stake).
  const weekday = iso => dt(iso).toLocaleDateString('en-ZA', { weekday: 'long', timeZone: 'UTC' });
  const ICON = {
    pencil: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.6l2.8 2.8-7.8 7.8H2.8v-2.8z M9.2 4l2.8 2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    rain: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 10.5a3 3 0 0 1 .3-6 4 4 0 0 1 7.5 1.4 2.3 2.3 0 0 1-.3 4.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5.5 12.5l-.7 1.6M8.3 12.5l-.7 1.6M11.1 12.5l-.7 1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  };
  const isMoving = f => (D.moving || []).includes(f.id);
  const dated = f => !!f.matchDate && f.status !== 'rain' && !isMoving(f);
  function banner(f, feature, past, live) {
    const c = P(f.challenger), d = P(f.defender);
    const moved = (D.moving || []).includes(f.id);
    const pen = arranging(f) || moved;
    const info = [
      past ? fmtDate(f.matchDate) : '',
      arranging(f) ? (f.status === 'requested' ? `${waiting(d.name)} Waiting for ${esc(d.name)} to reply` : `<span class="bn-ic">${ICON.pencil}</span> Pencilled in`) : '',
      f.venue ? esc(f.venue) : '',
      moved ? `<span class="rs-tag">${ICON.pencil}Being moved</span>` : '',
      f.format ? `3rd set: ${thirdSet(f)}` : '',
      f.placement ? 'Placement' : '',
    ].filter(Boolean).join(' · ');
    const title = feature && isTitle(f);
    const body = `<span class="bn-time">${f.time ? esc(niceTime(f.time)) : '–'}</span>
      <span class="bn-main">
        ${feature ? `<span class="bn-tag">★ ${title ? 'Title match' : 'Feature match'}</span>` : ''}
        <span class="bn-p"><span class="bn-rank">#${c.rank || '–'}</span>${link(f.challenger)}${live ? srvBall(f, 0) : ''}</span>
        <span class="bn-p"><span class="bn-rank">#${d.rank || '–'}</span>${link(f.defender)}${live ? srvBall(f, 1) : ''}</span>
        ${live ? liveChip(f) : ''}
        ${live ? `<span class="bn-wx">${wxTag('line', f.venue, f.matchDate, f.time, f.id)}</span>` : ''}
        ${info ? `<span class="bn-info">${info}</span>` : ''}
        ${feature && !live ? '<span class="bn-more"><span class="bm-o">Tale of the tape</span><span class="bm-c">Close</span></span>' : ''}
      </span>${feature && !live ? '' : '<span class="bn-chev" aria-hidden="true"></span>'}`;
    // On court, the feature match opens like any match being played (the live score first), not into its poster:
    // it keeps its gold banner and tag.
    // With a live score, the opened match has a switch: the live score or the tale of the tape, one at a time (on
    // court, the score first). The banner stays put, so it's clear which match is open and a tap closes it all.
    const lc = lcBlock(f), show = lc ? ` class="fx-show-${courtState(f) === 'live' ? 'sc' : 'tp'}"` : '';
    if (!feature || live) return `<li class="bn-x" data-fx="${esc(f.id)}"><details${show}>
      <summary class="bn${feature ? ' ft' : ''}${pen ? ' pen' : ''}${past ? ' past' : ''}${live ? ' live' : ''}${f.outside ? ' ot' : ''}">${f.outside ? otTag(f) : ''}${body}</summary>
      ${matchPanel(f, lc)}
    </details></li>`;
    return `<li class="bn-feature${title ? ' tm' : ''}" data-fx="${esc(f.id)}"><details${show}${title ? ' open' : ''}>
      <summary class="bn ft${live ? ' live' : ''}${f.outside ? ' ot' : ''}">${f.outside ? otTag(f) : ''}${body}</summary>
      ${lc ? `${fxSwitch(f)}<div class="bn-det lc-ft fx-sc">${lc}</div>` : ''}<div class="fx-tp">${poster(f)}</div>
    </details></li>`;
  }
  const fxSwitch = f => { const sc = courtState(f) === 'live';
    return `<div class="fx-sw" role="group" aria-label="Show"><button type="button" data-fx-sw="sc" aria-pressed="${sc}">Live score</button><button type="button" data-fx-sw="tp" aria-pressed="${!sc}">Tale of the tape</button></div>`; };
  // An ordinary match opened on Fixtures: a small panel, not a poster. Record, win rate and form side by side,
  // then head to head and what the result would do to the ladder.
  function matchPanel(f, lc) {
    const c = P(f.challenger), d = P(f.defender), cr = c.rank || f.cRank, dr = d.rank || f.dRank;
    const first = p => esc(p.name);
    const stakes = f.placement ? 'Placement match: the Ladder Director places the winner'
      : cr && dr && cr > dr ? `A win for ${first(c)} takes #${dr}; a win for ${first(d)} keeps the order`
      : f.outside && cr && dr && dr > cr ? `A win for ${first(d)} takes #${cr}; a win for ${first(c)} keeps the order`
      : '';
    return `<div class="bn-det">${lc ? `${fxSwitch(f)}<div class="fx-sc">${lc}</div><div class="fx-tp">` : ''}
        ${tape(f.challenger, f.defender, ['Record', 'Win rate', 'Form'])}
        <p class="bn-det-line">${headToHead(f)}${stakes ? ` · ${stakes}` : ''}</p>
        <p class="bn-det-share">${shareBtn(`/s/f/${encodeURIComponent(f.id)}`, `${c.name} v ${d.name}`, 'Share this match')}</p>
      ${lc ? '</div>' : ''}</div>`;
  }
  function byDay(list, top) {
    if (!list.length) return '<p class="empty">No matches lined up.</p>';
    // On court now goes first, in a group of its own; once its time is up it waits with the played ones.
    const live = list.filter(f => courtState(f) === 'live' && !isMoving(f));
    const past = list.filter(f => dated(f) && (f.matchDate < D.today || courtState(f) === 'done'));
    const ahead = list.filter(f => dated(f) && f.matchDate >= D.today && !courtState(f));
    const open = [...list.filter(f => !dated(f) && !isMoving(f)), ...list.filter(isMoving)];
    const group = (head, fs, wasPast, isLive) => `<h3 class="day-head${isLive ? ' live' : ''}">${head}</h3><ul class="banners">${fs.map(f => banner(f, f === top, wasPast, isLive)).join('')}</ul>`;
    const dayHead = iso => {
      const n = days(D.today, iso);
      const name = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 7 ? weekday(iso) : fmtDate(iso);
      const small = n <= 1 ? fmtDate(iso) : n < 7 ? `${shortDate(iso)} · in ${plural(n, 'day')}` : `in ${plural(n, 'day')}`;
      return `${name} <small>${small}</small>`;
    };
    const daysList = [...new Set(ahead.map(f => f.matchDate))];
    const byTime = (a, b) => (niceTime(a.time) || '99').localeCompare(niceTime(b.time) || '99');
    const tray = open.map(f => {
      const c = P(f.challenger), d = P(f.defender);
      const [icon, note] = isMoving(f) ? [`<span class="bn-ic">${ICON.pencil}</span>`, `Being moved${f.matchDate ? ` from ${fmtDate(f.matchDate)}` : ''} · new date to be agreed`]
        : f.status === 'rain' ? [`<span class="bn-ic rain">${ICON.rain}</span>`, `Rained out · replay by ${fmtDate(f.deadline)}`]
        : f.status === 'requested' ? [waiting(d.name), 'Waiting for a reply']
        : [`<span class="bn-ic">${ICON.pencil}</span>`, 'Date to be agreed'];
      return `<li data-fx="${esc(f.id)}">${icon}<span><span class="bn-rank">#${c.rank || '–'}</span>${link(f.challenger)} challenged <span class="bn-rank">#${d.rank || '–'}</span>${link(f.defender)} <small>· ${note}</small></span></li>`;
    }).join('');
    const pens = list.some(f => dated(f) && arranging(f));
    const key = pens || open.length ? `<p class="bn-key"><span><i class="k-solid"></i>Confirmed</span>${pens ? '<span><i class="k-pen"></i>Pencilled in</span>' : ''}${list.some(f => f.status === 'requested') ? `<span>${waiting('the other player')} Waiting for a reply</span>` : ''}</p>` : '';
    return (live.length ? group('<span><span class="live-dot"></span>On court now</span>', live.sort(byTime), false, true) : '')
      + daysList.map(day => group(dayHead(day), ahead.filter(f => f.matchDate === day).sort(byTime))).join('')
      + (past.length ? group('Played, awaiting the result', past, true) : '')
      + (open.length ? `<h3 class="day-head">Still to be arranged</h3><ul class="tray">${tray}</ul>` : '')
      + key;
  }

  // The feature match: the biggest challenge lined up, billed like a tournament headliner with a mini profile of
  // each player. Biggest = the best average ranking of the two players (so #20 v #21 beats #2 v #30); on a tie,
  // the one with the best-ranked player. An external event match counts too; only a challenge is a Title match.
  const isTitle = f => !f.outside && (f.dRank || P(f.defender).rank) === 1;
  // Only a match still to come (or on court now): once its time is up it waits with the played ones, and the next
  // biggest takes over (the pages redraw each minute as matches go on and off court).
  function featureMatch() { return Ladder.featureMatch(everyFx().filter(f => courtState(f) !== 'done'), k => P(k).rank, D.today, D.moving); }
  // A poster's photo: the player's approved profile photo; if only the other player has one, a disc with
  // their initials keeps the two sides matched.
  const initials = name => { const w = String(name).trim().split(/\s+/); return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
  const hasPhoto = k => !!(P(k).profile && P(k).profile.photo);
  const billPhoto = (k, pair) => hasPhoto(k) ? avatar(P(k), 'bill-photo')
    : pair ? `<span class="bill-photo bill-initials" aria-hidden="true">${esc(initials(P(k).name))}</span>` : '';
  // One side of a poster: who they are. side is 'c' (challenger, on the left) or 'd' (defender, on the right).
  function billing(k, role, claim, pair, side) {
    const p = P(k);
    return `<a class="bill bill-${side}" href="#/p/${k}">
      ${billPhoto(k, pair)}
      ${role ? `<span class="bill-role">${role}</span>` : ''}
      <span class="bill-rank">#${p.rank || '–'}</span>
      <span class="bill-name">${esc(p.name)}</span>
      <span class="bill-club">${badge(p.club)}<span>${esc(p.club || 'No club')}</span></span>
      ${claim ? `<span class="bill-claim">${claim}</span>` : ''}
    </a>`;
  }
  // The tale of the tape: both players' numbers on one row each, what they are down the middle, and the better
  // figure lit (where there is a better one).
  function tape(a, b, only) {
    const played = s => s.wins + s.losses;
    const rows = [
      ['Record', (s) => `${s.wins}–${s.losses}`, (s) => played(s) ? s.wins - s.losses : null],
      ['Win rate', (s) => played(s) ? pct(s.winRate) : '–', (s) => played(s) ? s.winRate : null],
      ['Best', (s, p) => p.bestRank ? `#${p.bestRank}` : '–', (s, p) => p.bestRank ? -p.bestRank : null],
      ['Streak', (s) => s.streak > 0 ? `W${s.streak}` : s.streak < 0 ? `L${-s.streak}` : '–', (s) => s.streak || null],
      ['Form', (s) => s.form && s.form.length ? formDots(s.form) : '–', () => null],
    ];
    const A = P(a), B = P(b), shown = only ? rows.filter(r => only.includes(r[0])) : rows;
    return `<table class="tape${only ? ' mini' : ''}"><caption class="sr">${esc(A.name)} and ${esc(B.name)} compared</caption><tbody>${shown.map(([label, show, score]) => {
      const x = score(A.stats, A), y = score(B.stats, B), both = x != null && y != null && x !== y;
      return `<tr><td${both && x > y ? ' class="lead"' : ''}>${show(A.stats, A)}</td><th scope="row">${label}</th><td${both && y > x ? ' class="lead"' : ''}>${show(B.stats, B)}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  // The middle of a poster: the two sides, the ball and the date between them, the tape underneath.
  const posterCard = (f, roles, claims, vsClass = '') => {
    const pair = hasPhoto(f.challenger) || hasPhoto(f.defender);
    return `<div class="feature-card">
        ${billing(f.challenger, roles[0], claims[0], pair, 'c')}
        <div class="feature-vs ${vsClass}" aria-hidden="true">${BALL}<span>VS</span></div>
        ${posterWhen(f)}
        ${billing(f.defender, roles[1], claims[1], pair, 'd')}
        ${tape(f.challenger, f.defender)}
      </div>`;
  };
  const BALL = `<svg viewBox="0 0 64 64"><defs><radialGradient id="felt" cx="36%" cy="30%" r="75%"><stop offset="0" stop-color="#f4fb9c"/><stop offset=".5" stop-color="#d9e64a"/><stop offset="1" stop-color="#9fae1c"/></radialGradient></defs>
            <circle cx="32" cy="32" r="30" fill="url(#felt)"/>
            <path class="seam" d="M9 13c12 8 12 30 0 38M55 13c-12 8-12 30 0 38"/>
          </svg>`;
  const CUP = `<svg class="tm-cup" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#e9c55e"/><stop offset="1" stop-color="#a87b1e"/></linearGradient></defs>
      <path d="M19 13H10c0 10 4 15 10 16M45 13h9c0 10-4 15-10 16" fill="none" stroke="url(#gold)" stroke-width="4" stroke-linecap="round"/>
      <path d="M17 7h30v15c0 10-7 17-15 17S17 32 17 22z" fill="url(#gold)"/>
      <path d="M32 13l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8z" fill="#fff8e0" opacity=".9"/>
      <path d="M29 39h6v8h-6z" fill="url(#gold)"/><rect x="21" y="47" width="22" height="5" rx="1.5" fill="url(#gold)"/><rect x="17" y="52" width="30" height="7" rx="2" fill="#8a6418"/>
    </svg>`;
  function headToHead(f) {
    const met = D.matches.filter(m => m.counts && m.type !== 'forfeit' && [m.w, m.l].includes(f.challenger) && [m.w, m.l].includes(f.defender));
    const cw = met.filter(m => m.w === f.challenger).length;
    return met.length
      ? `Head to head: ${esc(P(f.challenger).name)} ${cw}–${met.length - cw} ${esc(P(f.defender).name)}`
      : 'Their first meeting on the ladder';
  }
  // How long the champion has held #1 (from their rank history), and how many times they've defended it.
  function reign(k) {
    const h = P(k).history || [];
    let from = '';
    h.forEach(([date, rank], i) => { if (rank === 1 && (i === 0 || h[i - 1][1] !== 1)) from = date; });
    const defences = from ? D.matches.filter(m => m.counts && m.type !== 'forfeit' && m.w === k && m.wRank === 1 && m.date >= from).length : 0;
    return { from, days: from ? days(from, D.today) : 0, defences };
  }
  // A challenge for #1 (only #2 can make it, after 3 ladder wins in a row) gets the full Title Match billing.
  function titlePoster(f) {
    const c = P(f.challenger), r = reign(f.defender);
    const run = c.titleRun || 0;
    const claimC = run >= 3 ? `Title Shot earned: ${plural(run, 'win')} in a row` : 'Title challenger';
    const claimD = r.from
      ? `Reigning #1 for ${plural(r.days, 'day')}${r.defences ? ` · ${plural(r.defences, 'defence')}` : ''}`
      : 'Reigning #1';
    return `<section class="feature title-match" aria-label="Title match">
      <div class="tm-glow" aria-hidden="true"></div>${POSTER_X}
      <div class="tm-head">
        ${CUP}
        <p class="tm-kicker"><span>★</span> Title Match <span>★</span></p>
        <p class="tm-sub">For #1 on the ${esc(D.settings.ladderName)}</p>
      </div>
      ${posterCard(f, ['Challenger', 'Champion'], [claimC, claimD], 'tm-vs')}
      <p class="tm-stakes">Winner takes <b>#1</b> · loser drops to <b>#2</b></p>
      ${posterFoot(f)}
    </section>`;
  }
  // Under the poster: head to head and the agreed 3rd set.
  const posterFoot = f => `<p class="feature-h2h">${headToHead(f)}${f.format ? ` · 3rd set: ${thirdSet(f)}` : ''}</p>`
    + `<p class="feature-share">${shareBtn(`/s/f/${encodeURIComponent(f.id)}`, `${P(f.challenger).name} v ${P(f.defender).name}`, 'Share this match')}</p>`
    + '<button type="button" class="poster-close">Close <span aria-hidden="true">▴</span></button>';
  // The poster opens under its banner on Fixtures; the banner and Close (bottom) fold it back (× is for elsewhere).
  const POSTER_X = '<button type="button" class="poster-close poster-x" aria-label="Close the poster">×</button>';
  function poster(f) {
    if (isTitle(f)) return titlePoster(f);
    return `<section class="feature" aria-label="Feature match">${POSTER_X}
      <p class="feature-kicker"><span>★</span> Feature match <span>★</span></p>${f.outside ? `<p class="feature-ev">${esc(matchWhat(f))}</p>` : ''}
      ${posterCard(f, f.outside ? ['', ''] : ['Challenger', 'Defender'], ['', ''])}
      ${posterFoot(f)}
    </section>`;
  }
  function resultRow(m, from) {
    const lead = !from ? '' : m.drawn ? '<span class="res nr" title="No result">–</span>' : m.w === from ? '<span class="res w">W</span>' : '<span class="res l">L</span>';
    const players = m.drawn
      ? (from ? `v ${link(m.w === from ? m.l : m.w)} <span class="at">#${(m.w === from ? m.lRank : m.wRank) || '–'}</span>`
        : `${link(m.w)} <span class="at">#${m.wRank || '–'}</span> <span class="beat">v</span> ${link(m.l)} <span class="at">#${m.lRank || '–'}</span>`)
      : from
      ? `${m.w === from ? 'beat' : 'lost to'} ${link(m.w === from ? m.l : m.w)} <span class="at">#${m.w === from ? m.lRank || '–' : m.wRank || '–'}</span>`
      : `${link(m.w)} <span class="at">#${m.wRank || '–'}</span> <span class="beat">${m.type === 'forfeit' ? 'w/o' : 'beat'}</span> ${link(m.l)} <span class="at">#${m.lRank || '–'}</span>`;
    const what = matchWhat(m);
    const tag = m.drawn ? '<span class="chip dim">No result</span>' : !m.counts ? `<span class="chip dim">${esc(m.label)} · doesn't count</span>` : m.type !== 'challenge' ? `<span class="chip">${esc(what)}</span>` : '';
    // On a profile, show the move from that player's side: the winner's climb, or the loser's one-place slide.
    const moved = m.placed ? (from && from === m.l ? `<span class="mv down" title="${esc(P(m.w).name)} was placed in this spot">▼1</span>` : `<span class="chip new" title="Their placement match: where they go in">Placed at #${m.placed}</span>`)
      : !m.moved ? '' : from && from === m.l
      ? `<span class="mv down" title="${esc(P(m.w).name)} took this spot">▼1</span>`
      : `<span class="mv up" title="${esc(P(m.w).name)} moved up ${m.moved}">▲${m.moved}</span>`;
    return `<li class="result${m.counts || m.drawn ? '' : ' nc'}">
      <span class="when">${shortDate(m.date)}</span>
      <span class="what">${lead}${players} ${tag}</span>
      <span class="score">${m.type === 'forfeit' ? 'Forfeit' : esc(m.drawn && from === m.l ? String(m.score).replace(/(\d+)-(\d+)/g, '$2-$1') : m.score)} ${moved}</span>
    </li>`;
  }
  function pager(base, page, pages) {
    if (pages <= 1) return '';
    return `<nav class="pager">${page > 1 ? `<a href="${base}/${page - 1}">← Newer</a>` : '<span></span>'}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${base}/${page + 1}">Older →</a>` : '<span></span>'}</nav>`;
  }
  function fixtures() {
    const list = [...lined(), ...(D.outside || [])].sort(bySoonest);
    if (Date.now() - liveAt > 10e3 && everyFx().some(f => f.status === 'confirmed' && f.matchDate === D.today)) fetchLive().then(ok => { if (ok) patchLive(); });
    main.innerHTML = panel({
      title: 'Fixtures',
      big: 'Fixtures',
      body: byDay(list, featureMatch()) + `<p class="foot-note">To challenge someone, open their profile. <a href="#/results">Results →</a></p>`,
    });
    // The switch on an opened match: the live score or the tale of the tape.
    main.querySelectorAll('[data-fx-sw]').forEach(b => b.addEventListener('click', () => {
      const d = b.closest('details'), v = b.dataset.fxSw;
      d.classList.toggle('fx-show-sc', v === 'sc'); d.classList.toggle('fx-show-tp', v === 'tp');
      d.querySelectorAll('[data-fx-sw]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    }));
    // Closing the poster brings its banner back; if the page was scrolled down the poster, the banner comes into view.
    main.querySelectorAll('.poster-close').forEach(b => b.addEventListener('click', () => {
      const d = b.closest('details');
      d.open = false;
      const s = d.querySelector('summary');
      if (s.getBoundingClientRect().top < 80) s.scrollIntoView({ block: 'center' }); // clear of the sticky menu
      s.focus({ preventScroll: true });
    }));
  }
  // The Results page: each result a small scoreboard under its day, newest first. Winner on top, the sets in
  // columns beside the names, the set winner's games lit. What else matters (a climb, the kind of match, a
  // retirement) goes small underneath.
  // A score as the ladder tidies it, winner's games first ("6-4 3-6 [10-7]", "6-3 ret."), as sets; null when it
  // can't be read, and then it's shown as written.
  function readScore(score) {
    const sets = [], notes = [];
    for (const t of String(score || '').trim().split(/\s+/).filter(Boolean)) {
      const m = t.match(/^\[?(\d{1,2})[-–](\d{1,2})\]?(?:\((\d{1,2})\))?$/);
      if (m) sets.push({ w: +m[1], l: +m[2], tb: m[3] || '', mtb: t.startsWith('[') });
      else if (sets.length && /^(ret|rtd|retired)\.?$/i.test(t)) notes.push('Retired');
      else return null;
    }
    return sets.length ? { sets, notes } : null;
  }
  // Games in a set from each side: a match tiebreak ([10-8]) is one game, to whoever won it, not its points.
  const setGames = s => s.mtb ? [s.w > s.l ? 1 : 0, s.l > s.w ? 1 : 0] : [s.w, s.l];
  // Where a winner from below landed: the loser's place, or short of it after a retirement (Ladder.retireJump).
  const landed = m => m.to || m.lRank;
  const mKey = m => `${m.date}~${m.w}~${m.l}`;
  const matchWhat = m => m.event && m.event.toLowerCase().includes(m.label.toLowerCase().split(' ').pop()) ? m.event : [m.label, m.event].filter(Boolean).join(' · ');
  // An outside match's card: a blue strip across the top with its event, on Fixtures and on Results.
  const OUTSIDE = ['league', 'tsa', 'clubchamps', 'clubladder'];
  const otTag = m => `<span class="ot-tag">${esc(matchWhat(m))}</span>`;
  function resultBanner(m) {
    const ot = m.counts && OUTSIDE.includes(m.type);
    const read = m.type === 'forfeit' ? null : readScore(m.score);
    const sets = read ? read.sets : [];
    const title = m.counts && m.type === 'challenge' && (m.lRank === 1 || m.wRank === 1);
    // Tiebreak points go with the set's loser, as written: 7-6(4) means the tiebreak was lost with 4.
    const cell = (s, side) => {
      const mine = side === 'w' ? s.w : s.l, theirs = side === 'w' ? s.l : s.w;
      return `<span class="sb-s${mine > theirs ? ' won' : ''}">${mine}${s.tb && mine < theirs ? `<sup>${esc(s.tb)}</sup>` : ''}</span>`;
    };
    const row = side => {
      const k = side === 'w' ? m.w : m.l, rank = side === 'w' ? m.wRank : m.lRank;
      const wo = side === 'w' && m.type === 'forfeit' ? '<span class="sb-s sb-wo" title="Walkover">W/O</span>' : '';
      return `<span class="sb-p ${m.drawn ? 'nr' : side}"><span class="bn-rank">#${rank || '–'}</span>${link(k)}${side === 'w' && !m.drawn ? '<span class="sb-tick" aria-label="won"></span>' : ''}</span>${sets.map(s => cell(s, side)).join('')}${wo}`;
    };
    const info = [
      title ? '<span class="bn-tag">★ Title match</span>' : '',
      m.moved ? `<span class="mv up">▲${m.moved}</span> ${landed(m) === 1 ? `${esc(P(m.w).name)} is the new #1` : `Climbs to #${landed(m)}`}` : '',
      m.jumpDue ? 'Places still to be decided' : m.stayed ? `Stays at #${m.wRank}` : '',
      m.placed ? `Placement match: ${esc(P(m.w).name)} goes in at #${m.placed}` : '',
      m.type === 'forfeit' ? 'Won by forfeit' : '',
      ...(read ? read.notes : []),
      !read && m.type !== 'forfeit' && m.score ? esc(m.score) : '',
      m.drawn ? 'No result – match to be continued' : !m.counts ? `${esc(m.label)} · doesn't count` : m.type !== 'challenge' && m.type !== 'forfeit' && !ot ? esc(matchWhat(m)) : '',
    ].filter(Boolean).join(' · ');
    const share = shareBtn(`/s/r/${[m.date, m.w, m.l].map(encodeURIComponent).join('/')}`, `${P(m.w).name} v ${P(m.l).name}`, '', 'rb-share');
    return `<li class="bn rb${m.counts || m.drawn ? '' : ' nc'}${m.moved ? ' up' : ''}${title ? ' tm' : ''}${ot ? ' ot' : ''}" data-m="${esc(mKey(m))}">${ot ? otTag(m) : ''}
      <div class="sb" style="--sets:${sets.length || (m.type === 'forfeit' ? 1 : 0)}">${row('w')}${row('l')}</div>
      ${info ? `<span class="bn-info">${info}</span>` : ''}${share}
    </li>`;
  }
  function resultsByDay(list) {
    const head = iso => {
      const n = days(iso, D.today);
      const name = n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? weekday(iso) : fmtDate(iso);
      const small = n <= 1 ? fmtDate(iso) : n < 7 ? `${shortDate(iso)} · ${n} days ago` : '';
      return `${name}${small ? ` <small>${small}</small>` : ''}`;
    };
    return [...new Set(list.map(m => m.date))].map(d =>
      `<h3 class="day-head">${head(d)}</h3><ul class="banners">${list.filter(m => m.date === d).map(resultBanner).join('')}</ul>`).join('');
  }
  function results(r) {
    const per = 15;
    // A no-result match (play stopped, its sets in the stats) shows with the rest; other non-counting ones on request.
    const hasIncomplete = D.matches.some(m => !m.counts && !m.drawn);
    // A shared result (#/results/m/<key>) opens on its page, even when it's one of the hidden incomplete ones.
    const shared = r.arg === 'm' ? r.arg2 : '';
    const list = D.matches.filter(m => showAll.results || m.counts || m.drawn || mKey(m) === shared);
    const pages = Math.max(1, Math.ceil(list.length / per));
    const at = shared ? list.findIndex(m => mKey(m) === shared) : -1;
    const page = at >= 0 ? Math.floor(at / per) + 1 : Math.min(Math.max(+r.arg || 1, 1), pages);
    main.innerHTML = panel({
      title: 'Results',
      big: 'Results',
      tools: hasIncomplete ? `<label class="check"><input type="checkbox" id="all-results"${showAll.results ? ' checked' : ''}> Include incomplete matches</label>` : '',
      body: list.length ? `${resultsByDay(list.slice((page - 1) * per, page * per))}${pager('#/results', page, pages)}` : '<p class="empty">No results yet.</p>',
    });
    $('#all-results')?.addEventListener('change', e => { showAll.results = e.target.checked; store.set('ladder-results-all', e.target.checked ? '' : 'no'); render(false); });
  }

  // ---------- profile ----------

  function rankChart(p) {
    // From a quiet correction of where he went in (or his placement win) on: before it was a place he never really had.
    const h = Ladder.sinceRestart(p.history, p.since).slice();
    if (!h.length) return '';
    // On their first day there's only one point to plot.
    if (h.length === 1 && h[0][0] >= D.today) return `<p class="empty">Started at #${h[0][1]} on ${shortDate(h[0][0])}. The chart draws itself as the ladder moves.</p>`;
    // A flat line says nothing: until the first move, say it in words.
    if (h.every(v => v[1] === h[0][1]) && (p.rank || h[0][1]) === h[0][1]) return `<p class="empty">At #${h[0][1]} since ${shortDate(h[0][0])}. The chart draws itself as the ladder moves.</p>`;
    if (h[h.length - 1][0] < D.today) h.push([D.today, p.rank || h[h.length - 1][1]]);
    const W = 640, H = 170, pad = { l: 34, r: 12, t: 12, b: 24 };
    const t0 = dt(h[0][0]).getTime(), t1 = Math.max(dt(D.today).getTime(), t0 + 86400000);
    const maxRank = Math.max(D.ladder.length, ...h.map(x => x[1]));
    const x = d => pad.l + (dt(d).getTime() - t0) / (t1 - t0) * (W - pad.l - pad.r);
    const y = r => pad.t + (r - 1) / Math.max(maxRank - 1, 1) * (H - pad.t - pad.b);
    let d = `M${x(h[0][0]).toFixed(1)} ${y(h[0][1]).toFixed(1)}`;
    for (let i = 1; i < h.length; i++) d += ` H${x(h[i][0]).toFixed(1)} V${y(h[i][1]).toFixed(1)}`;
    const ticks = [1, Math.ceil(maxRank / 2), maxRank].map(r => `<text x="${pad.l - 8}" y="${y(r) + 4}" text-anchor="end">#${r}</text><line x1="${pad.l}" x2="${W - pad.r}" y1="${y(r)}" y2="${y(r)}"/>`).join('');
    const best = Math.min(...h.map(v => v[1]));
    return `<figure class="chart">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ladder position over time: from #${h[0][1]} to #${p.rank || '–'}, best #${best}">
        <g class="grid">${ticks}</g>
        <path class="line" d="${d}"/>
        <circle class="now" cx="${x(D.today)}" cy="${y(h[h.length - 1][1])}" r="4.5"/>
        <text class="date" x="${pad.l}" y="${H - 6}">${shortDate(h[0][0])}</text>
        <text class="date" x="${W - pad.r}" y="${H - 6}" text-anchor="end">Today</text>
      </svg>
    </figure>`;
  }
  function challengeBox(k) {
    const p = P(k);
    if (!me) return `<div class="cbox"><p>Want to play ${esc(p.name)}? Pick yourself and we'll check whether you can challenge them.</p>${mePicker("I'm")}</div>`;
    if (me === k && myPage()) {
      return `<div class="cbox mine"><p><b>This is you.</b> ${D.online ? 'Challenges, bookings, results and your profile are all' : 'Your match results and your profile are'} on your own page.</p>
        <p class="btns"><a class="btn" href="${myPage()}">Your ladder page</a>
        <a class="btn ghost" target="_blank" rel="noopener" href="${wa(`Hi ${first()}, I'll be unavailable for the ladder (${p.name}).
Reason (holiday / injury / tournament): 
From: 
To: `)}">Mark me unavailable</a></p></div>`;
    }
    if (me === k) {
      return `<div class="cbox mine"><p><b>This is you.</b> Send results, and say when you'll be unavailable, to the Ladder Director:</p>
        <p class="btns"><a class="btn" target="_blank" rel="noopener" href="${wa(`Hi ${first()}, ladder result:\n${p.name} v \nWinner: \nScore: \nDate: \nType (challenge / league / TSA / club champs): \nBalls (brand, new tin or used): `)}">Report a result</a>
        <a class="btn ghost" target="_blank" rel="noopener" href="${wa(`Hi ${first()}, I'll be unavailable for the ladder (${p.name}).\nReason (holiday / injury / tournament): \nFrom: \nTo: `)}">Mark me unavailable</a>
        <a class="btn ghost" data-tap="activate" target="_blank" rel="noopener" href="${activateLink(p)}">Activate your profile</a></p></div>`;
    }
    const c = canChallenge(me, k);
    const mine = P(me);
    if (!c.ok) return `<div class="cbox no"><p><b>You can't challenge ${esc(p.name)} right now</b><br>${esc(c.why)}.</p><p class="small">Viewing as ${esc(mine.name)} · <a href="#/ladder" >change</a></p></div>`;
    // With online challenges on, the challenge is made on the player's own page.
    if (D.online && myPage()) {
      return `<div class="cbox yes"><p><b>You can challenge ${esc(p.name)}</b><br>${esc(c.why)}.</p>
        <p class="btns"><a class="btn" href="${myPage()}">Challenge from your ladder page</a></p></div>`;
    }
    // How a challenge happens: the players arrange it between themselves, then the Director checks and lists it.
    const number = `Hi ${first()}, could I have ${p.name}'s number? I'd like to challenge them on the ladder.`;
    const details = `Hi ${first()}, ladder challenge agreed${c.placement ? ' (my placement match)' : ''}:\n${mine.name} (#${mine.rank}) v ${p.name} (#${p.rank})\nDay: \nTime: \nVenue: \nBalls (who brings them): \n3rd set (full set / 4-game short set / 10-point tiebreak): `;
    return `<div class="cbox yes"><p><b>You can challenge ${esc(p.name)}</b><br>${esc(c.why)}.</p>
      <ol class="steps">
        <li>Contact ${esc(p.name)} and arrange the details of your game <span class="small">(contact details available from the Ladder Director: <a target="_blank" rel="noopener" href="${wa(number)}">ask for them</a>)</span>.</li>
        <li>Both of you confirm the day, time, balls and 3rd-set format to the Ladder Director once agreed. <a class="btn small-btn" target="_blank" rel="noopener" href="${wa(details)}">Send the details to ${esc(first())}</a></li>
        <li>The Ladder Director confirms that the challenge observes all the rules.</li>
        <li>Your fixture goes live on the site.</li>
      </ol></div>`;
  }
  // Under a player's club: whose invite brought him, and who his invites brought.
  function inviteLine(k, p) {
    const by = p.invitedBy && D.players[p.invitedBy] ? p.invitedBy : '';
    const brought = Object.keys(D.players).filter(x => D.players[x].invitedBy === k && D.players[x].joined && D.players[x].joined <= D.today);
    const parts = [by ? `invited by ${link(by)}` : '', brought.length ? `brought in: ${brought.map(link).join(', ')}` : ''].filter(Boolean);
    return parts.length ? `<span class="muted who-inv">${parts.join(' · ')}</span>` : '';
  }
  function profile(r) {
    if (!D.players[r.arg]) { main.innerHTML = panel({ title: 'Player not found', body: '<p class="empty">No player by that name. <a href="#/ladder">Back to the ladder</a>.</p>' }); return; }
    main.innerHTML = panel(profileView(r.arg, r.arg2));
  }
  // A player's profile, as panel() takes it. own: on his own page's Profile tab, which has its own head, so
  // without "Want to play him?" or "Is this you?".
  function profileView(k, pageArg, own) {
    const p = D.players[k];
    const s = p.stats;
    const mine = D.matches.filter(m => m.w === k || m.l === k);
    const per = 10, pages = Math.max(1, Math.ceil(mine.length / per)), page = Math.min(Math.max(+pageArg || 1, 1), pages);
    const pend = shownFixture(k);
    const h2h = new Map();
    for (const m of mine.filter(m => m.counts && m.type !== 'forfeit')) { // a forfeit isn't a win or a loss
      const o = m.w === k ? m.l : m.w;
      const e = h2h.get(o) || { w: 0, l: 0, last: m.date };
      m.w === k ? e.w++ : e.l++;
      h2h.set(o, e);
    }
    const decided = s.wins + s.losses;
    const rr = Ladder.replyRating(D, k);
    const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
    // How responsive he is (getting challenges agreed, then played): a chip under his name (taps through to the
    // tile), and a wide tile that opens to each challenge: how long it took to confirm, and what became of it.
    const rpLine = !p.rank && !rr.list.length ? '' : `<div class="reply-line"><button type="button" class="rp t-${rr.tone}" data-rp="${esc(k)}">${rr.word}</button><span>${esc(cap(rr.short))}</span></div>`;
    const rpRow = x => {
      let what, bad = false;
      if (x.never) { what = x.status === 'cancelled' ? 'cancelled before it was confirmed' : `not confirmed after ${plural(x.waited, 'day')}`; bad = x.counts; }
      else {
        const conf = x.confirmDays == null ? 'confirm date not known' : x.confirmDays === 0 ? 'confirmed the same day' : `confirmed in ${plural(x.confirmDays, 'day')}`;
        const md = x.matchDate ? shortDate(x.matchDate) : '';
        const then = x.status === 'played' ? `played${md ? ` ${md}` : ''}`
          : x.status === 'forfeit' ? (x.forfeited ? 'they forfeited' : x.parts.played === 1 ? 'won by forfeit' : 'forfeited')
          : x.status === 'cancelled' ? `then cancelled${md ? ` (was ${md})` : ''}`
          : md ? `booked for ${md}` : 'booked';
        what = `${conf} · ${then}`;
        bad = (x.parts.played != null && x.parts.played < 1) || (x.parts.confirm != null && x.parts.confirm <= 0.1);
      }
      const own = x.never && !x.counts ? ' <span class="muted">(their own challenge: not counted)</span>' : '';
      return `<li class="${bad ? 'bad' : ''}"><span>v ${esc(P(x.other).name)} · ${x.role === 'challenger' ? 'they challenged' : 'challenged'} ${shortDate(x.issued)}${own}</span><span>${what}</span></li>`;
    };
    const rpTile = p.rank || rr.list.length ? `<details class="tile wide rp-tile" id="rp-${esc(k)}"><summary><span class="tl">Responsiveness</span><span class="tv"><i class="rp-dot t-${rr.tone}"></i>${rr.word}</span>
        <span class="ts">${rr.tone === 'n' ? 'Shows once one of their challenges has a confirm date or a result' : esc(cap(rr.line))}${rr.list.length ? '<u> · See each one</u>' : ''}</span></summary>
        ${rr.list.length ? `<ul class="rp-list">${rr.list.map(rpRow).join('')}</ul>` : ''}
        <p class="rp-how">From their challenges over the last 12 months. Mostly how quickly a day and time were agreed (a day or less is best; a week or more counts for little), then whether the match was played (cancelled after it was agreed counts half against both players; forfeited by them counts fully against them), and a little how soon the match day was. Everyone starts with one typical challenge’s worth, so one bad or good challenge doesn’t define them. A challenge to them that goes a week without being confirmed, or is cancelled first, scores nothing (unless it was called off within the week); their own challenges that stall don’t count against them. Quick to reply is the best, then Responsive. Below that, Slow to reply or Often falls through, whichever is pulling them down. Try phoning: no challenge to them has been confirmed.</p></details>` : '';
    const tiles = [
      ['Record', `${s.wins}–${s.losses}`, s.fw + s.fl ? `${plural(s.fw + s.fl, 'walkover')} not counted` : ''],
      ['Win rate', decided ? pct(s.winRate) : '–', plural(decided, 'match')],
      ['Sets', `${s.setsW}–${s.setsL}`, s.setsW + s.setsL ? pct(s.setsW / (s.setsW + s.setsL)) : ''],
      ['Games', `${s.gamesW}–${s.gamesL}`, s.gamesW + s.gamesL ? pct(s.gamesW / (s.gamesW + s.gamesL)) : ''],
      ['Tie-breaks', `${s.tbW || 0}–${s.tbL || 0}`, s.tbW + s.tbL ? `in sets · ${pct(s.tbW / (s.tbW + s.tbL))}` : 'in sets: none yet'],
      ['Match tie-breaks', `${s.mtbW || 0}–${s.mtbL || 0}`, s.mtbW + s.mtbL ? `10-pointers · ${pct(s.mtbW / (s.mtbW + s.mtbL))}` : '10-pointers: none yet'],
      ['Best rank', p.bestRank ? `#${p.bestRank}` : '–', p.startRank ? `started #${p.startRank}` : ''],
      ['Streak', s.streak > 0 ? `W${s.streak}` : s.streak < 0 ? `L${-s.streak}` : '–', s.bestStreak ? `best W${s.bestStreak}` : ''],
      ['Upsets', s.upsets, s.spotsGained ? `${plural(s.spotsGained, 'place')} gained` : 'wins over higher-ranked'],
      ['Last 30 days', plural(s.recent, 'match'), s.lastPlayed ? `last ${shortDate(s.lastPlayed)}` : 'not played yet'],
    ].map(([l, v, sub]) => `<div class="tile"><span class="tl">${l}</span><span class="tv">${v}</span><span class="ts">${sub}</span></div>`).join('');
    const record = (p.record || []).slice().reverse();
    const kinds = { forfeit: 'Forfeit', penalty: 'Penalty', decay: 'Injury drop', note: 'Note', leave: 'Left' };
    return {
      kicker: `<a href="#/ladder">← Ladder</a>`,
      title: esc(p.name) + courtMark(k),
      cls: 'profile',
      big: 'Profile', bigKeep: true,
      tools: `<div class="big-rank${p.rank ? '' : ' off'}"><span>${p.rank ? `#${p.rank}` : 'Off'}</span><small>${p.rank ? (p.mv30 ? `${moveTag(p.mv30)} in 30 days` : '') : 'the ladder'}</small></div>`,
      body: `<div class="who-line">${badge(p.club)} <span>${esc(p.club || 'No club')}</span><span class="chip">${!p.member ? 'Visitor' : p.club === (D.settings.homeClub || 'Claremont') ? 'Member' : `${esc(D.settings.homeClub || 'Claremont')} member`}</span>${p.joined && p.joined > D.today ? `<span class="muted">joins ${shortDate(p.joined)}</span>` : D.startsOn ? `<span class="muted">starts ${shortDate(D.startsOn)}</span>` : !p.rank ? '<span class="muted">not on the ladder at the moment</span>' : p.joined ? `<span class="muted">joined ${shortDate(p.joined)}</span>` : ''}
        <span class="who-btns">${shareBtn(`/s/p/${encodeURIComponent(k)}`, p.name, own ? 'Share your profile' : 'Share')}${own || me === k ? inviteBtn(k) : ''}</span>${inviteLine(k, p)}</div>
        ${courtBar(k)}
        ${p.frozen ? `<div class="banner frozen">${UNAVAIL} <b>Unavailable</b>${p.frozen.label === 'Unavailable' ? '' : `: ${esc(p.frozen.label.toLowerCase().replace(/^tsa/, 'TSA').replace(/^singles league/, 'Singles League').replace(/^club champs/, 'Club Champs'))}`}${p.frozen.until ? ` until ${fmtDate(p.frozen.until)}` : ' (open-ended)'}.${['injury', 'illness'].includes(p.frozen.reason) ? ' Injury breaks over 2 weeks cost places.' : ''}</div>` : ''}
        ${!p.frozen && awaySoon(p).length ? `<div class="banner">Away ${esc(awaySoon(p).map(x => x.to ? (x.from === x.to ? shortDate(x.from) : `${shortDate(x.from)} to ${shortDate(x.to)}`) : `from ${shortDate(x.from)}`).join(', '))}: they can still challenge and be challenged, but matches can’t be booked on those days.</div>` : ''}
        ${p.placementDue ? '<div class="banner new">New to the ladder: placement match due (one challenge, capped at #2, approved by the Director).</div>' : ''}
        ${profileCard(k, p)}
        ${D.badges ? badgeShelf(k, p) : ''}
        ${pend ? `<ul class="fixtures inline">${fixtureCard(pend)}</ul>` : ''}
        ${p.rank && !own ? challengeBox(k) : ''}
        ${mine.length || rpTile ? `<div class="tiles">${rpTile}${mine.length ? tiles : ''}</div>` : ''}
        <h3 class="sub">Ladder position</h3>
        ${rankChart(p)}
        <h3 class="sub">Matches</h3>
        ${mine.length ? `<ul class="results">${mine.slice((page - 1) * per, page * per).map(m => resultRow(m, k)).join('')}</ul>${pager(`#/p/${k}`, page, pages)}` : `<p class="empty">No matches yet. Record, win rate and streaks appear here after ${esc(p.name.split(' ')[0])}'s first result.</p>`}
        ${h2h.size ? `<h3 class="sub">Head to head</h3><table class="h2h"><thead><tr><th>Opponent</th><th class="num">W–L</th><th class="num">Last</th></tr></thead><tbody>${[...h2h].sort((a, b) => b[1].last.localeCompare(a[1].last)).map(([o, e]) => `<tr><td>${link(o)}${badge(P(o).club)}</td><td class="num">${e.w}–${e.l}</td><td class="num">${shortDate(e.last)}</td></tr>`).join('')}</tbody></table>` : ''}
        <h3 class="sub">Ladder record</h3>
        ${record.length ? `<ul class="record">${record.map(e => `<li class="${e.kind}"><span class="when">${shortDate(e.date)}</span><span class="chip">${kinds[e.kind] || 'Note'}</span> ${esc(e.text)}</li>`).join('')}</ul>` : '<p class="empty">Clean record: no forfeits or penalties.</p>'}
        ${own ? '' : profileFoot(k, p)}`,
    };
  }

  // ---------- alternate tables ----------

  // Streak: the best run of wins, and under it the run he's on now (– for none).
  // Stats: Wins, Sets and Activity are tables of several columns, each one a sort (#/stats/<column>, tap its
  // heading); Upsets is a page of its own; the last tab is a mystery until there are enough results for it.
  // Forfeits count on the ladder, not here: they're no win or loss.
  const wonOf = s => s.wins, decidedOf = s => s.wins + s.losses;
  const rec = t => `<small class="st-rec">${t}</small>`;
  // Challenges made and received, by player key: only those played (like every other stat here, not cancelled,
  // forfeited or still to be played).
  const challengeCounts = () => {
    const out = {}, get = k => out[k] || (out[k] = { made: 0, received: 0 });
    for (const f of D.fixtures || []) if (!f.outside && f.challenger && f.defender && f.status === 'played') { get(f.challenger).made++; get(f.defender).received++; }
    return out;
  };
  const GROUPS = [
    { key: 'wins', label: 'Wins', any: s => decidedOf(s) > 0, cols: [
      { key: 'wins', label: 'Wins', min: s => decidedOf(s) > 0, value: s => wonOf(s), then: s => s.winRate, cell: s => wonOf(s) },
      { key: 'win-rate', label: 'Win rate', min: s => decidedOf(s) >= 3, value: s => s.winRate, then: s => wonOf(s), cell: s => pct(s.winRate) + rec(`${wonOf(s)}–${decidedOf(s) - wonOf(s)}`) },
      { key: 'streaks', label: 'Streak', min: s => decidedOf(s) > 0, value: s => s.bestStreak + (s.streak > 0 ? 0.5 : 0), then: s => wonOf(s), cell: s => (s.bestStreak ? `W${s.bestStreak}` : '–') + rec(s.streak > 0 ? `W${s.streak}` : '–') },
      { key: 'form', label: 'Form', min: s => s.form.length > 0, value: s => s.form.reduce((t, r, i) => t + (r === 'W' ? i + 1 : 0), 0) + s.form.length / 100, cell: s => formDots(s.form) },
    ] },
    { key: 'upsets', label: 'Upsets', page: true },
    { key: 'sets', label: 'Sets', any: s => s.setsW + s.setsL > 0, cols: [
      { key: 'sets', label: 'Sets', min: s => s.setsW + s.setsL >= 6, value: s => s.setsW / (s.setsW + s.setsL), then: s => s.setsW, cell: s => pct(s.setsW / (s.setsW + s.setsL)) + rec(`${s.setsW}–${s.setsL}`) },
      { key: 'games', label: 'Games', min: s => s.gamesW + s.gamesL >= 30, value: s => s.gamesW / (s.gamesW + s.gamesL), then: s => s.gamesW, cell: s => pct(s.gamesW / (s.gamesW + s.gamesL)) + rec(`${s.gamesW}–${s.gamesL}`) },
      { key: 'tiebreaks', label: 'Tie-breaks', min: s => s.tbW + s.tbL + s.mtbW + s.mtbL > 0, value: s => (s.tbW + s.mtbW) * 1000 - (s.tbL + s.mtbL), cell: s => s.tbW + s.tbL + s.mtbW + s.mtbL ? `${s.tbW + s.mtbW}–${s.tbL + s.mtbL}` : '–' },
    ] },
    { key: 'activity', label: 'Activity', any: (s, c) => decidedOf(s) > 0 || c.made > 0 || c.received > 0, cols: [
      { key: 'active', label: '30 days', min: s => s.recent > 0, value: s => s.recent, then: s => decidedOf(s), cell: s => s.recent + (s.lastPlayed ? rec(`last ${shortDate(s.lastPlayed)}`) : '') },
      { key: 'played', label: 'Season', min: s => decidedOf(s) > 0, value: s => decidedOf(s), then: s => s.recent, cell: s => decidedOf(s) },
      { key: 'made', label: 'Made', min: (s, c) => c.made > 0, value: (s, c) => c.made, then: (s, c) => c.received, cell: (s, c) => c.made },
      { key: 'received', label: 'Received', min: (s, c) => c.received > 0, value: (s, c) => c.received, then: (s, c) => c.made, cell: (s, c) => c.received },
    ] },
    { key: 'mystery', label: 'Mystery', page: true },
  ];
  // Upset chance: for results between two ladder players, how often the lower-ranked one won, by how many
  // places apart they were (ranks on the day).
  function gapBars(ms) {
    const B = [[1, '1 place'], [2, '2 places'], [3, '3 places'], [4, '4 places'], [5, '5+']];
    const n = B.map(() => [0, 0]);
    for (const m of ms) { const g = Math.min(5, Math.abs(m.wRank - m.lRank)); if (!g) continue; n[g - 1][0]++; if (m.wRank > m.lRank) n[g - 1][1]++; }
    if (!n.some(v => v[0])) return '';
    return `<h3 class="sub">Upset chance</h3>
      <div class="gap-bars" role="img" aria-label="How often the lower-ranked player won, by places apart">${B.map(([g, l], i) => {
        const [all, won] = n[i], p = all ? won / all : 0;
        return `<div class="gb-row"><span class="gb-l">${l}</span><span class="gb-bar"><i style="width:${Math.round(p * 100)}%"></i></span><span class="gb-v">${all ? `<b>${pct(p)}</b> ${won} of ${all}` : '<span class="muted">–</span>'}</span></div>`;
      }).join('')}</div>`;
  }
  // The mystery tab: it opens once the ladder has this many results.
  const MYSTERY_AT = 50;
  function mystery() {
    const n = Math.min(MYSTERY_AT, D.matches.filter(m => m.counts && m.type !== 'forfeit').length);
    return `<div class="mys"><div class="mys-q" aria-hidden="true">?</div>
      <h3>Something different is on its way</h3>
      <p>Stats you won't find on any other ladder. They need plenty of matches first.</p>
      <div class="mys-bar" role="img" aria-label="${n} of ${MYSTERY_AT} results"><i style="width:${Math.min(100, Math.round(100 * n / MYSTERY_AT))}%"></i></div>
      <p class="mys-n"><b>${n}</b> of ${MYSTERY_AT} results</p></div>`;
  }
  // Giant-killers: places taken by beating someone ranked above you (a lower-ranked winner takes the loser's spot).
  // The biggest single jump, four totals, the table (tap a row for that player's upsets), every upset, and the
  // other side: who's been beaten from below. Ranks are the ones on the day of each match.
  function giantKillers(keep) {
    const ms = D.matches.filter(m => m.counts && m.type !== 'forfeit' && m.wRank && m.lRank);
    const upsets = ms.filter(m => m.moved > 0).sort((a, b) => b.date.localeCompare(a.date));
    if (!upsets.length) return '<p class="empty">No upsets yet: nobody has beaten a higher-ranked player.</p>';
    const by = new Map();
    const get = k => by.get(k) || by.set(k, { k, ups: [], tries: 0, toppled: [] }).get(k);
    for (const m of ms) get(m.wRank > m.lRank ? m.w : m.l).tries++; // a match played against someone ranked above
    for (const m of upsets) { get(m.w).ups.push(m); get(m.l).toppled.push(m); }
    const kept = k => keep([k, P(k)]);
    const byRank = (a, b) => (P(a.k).rank || 999) - (P(b.k).rank || 999);
    const killers = [...by.values()].filter(s => s.ups.length && kept(s.k)).map(s => ({
      ...s, places: s.ups.reduce((t, m) => t + m.moved, 0),
      scalp: s.ups.reduce((b, m) => !b || m.lRank < b.lRank ? m : b, null),
    })).sort((a, b) => b.places - a.places || b.ups.length - a.ups.length || byRank(a, b));
    const shown = upsets.filter(m => kept(m.w) || kept(m.l));
    const big = upsets.reduce((b, m) => !b || m.moved > b.moved ? m : b, null);
    const total = upsets.reduce((t, m) => t + m.moved, 0);
    const size = Math.max(D.ladder.length, ...upsets.map(m => m.wRank), 2);
    const maxJump = Math.max(...upsets.map(m => m.moved));
    const tag = m => m.type !== 'challenge' ? ` <span class="chip">${esc(m.label)}</span>` : '';
    const score = m => esc(m.score || 'walkover');

    // The ladder as a rail from #1 (left) to the bottom; the jump drawn from where he started to where he landed.
    const arc = m => {
      const W = 460, x0 = 20, x1 = W - 20, y = 92, x = r => x0 + (x1 - x0) * (r - 1) / (size - 1);
      const a = x(m.wRank), b = x(landed(m)), h = Math.min(70, 18 + (a - b) * .45);
      const ticks = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].filter(r => r <= size);
      return `<svg viewBox="0 0 ${W} 120" role="img" aria-label="From #${m.wRank} to #${landed(m)}">
        <line class="rail" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>
        ${ticks.map(r => `<text class="tick" x="${x(r)}" y="${y + 22}" text-anchor="middle">${r}</text>`).join('')}
        <path class="path" d="M${a} ${y} C ${a} ${y - h}, ${b} ${y - h}, ${b} ${y}"/>
        <circle class="from" cx="${a}" cy="${y}" r="6"/><circle class="to" cx="${b}" cy="${y}" r="8"/>
        <text class="lbl" x="${a + 12}" y="${y - 10}">#${m.wRank}</text>
        <text class="lbl gold" x="${b - 14}" y="${y - 10}" text-anchor="end">#${landed(m)}</text>
      </svg>`;
    };
    const tile = (l, v, s) => `<div class="tile"><span class="tl">${l}</span><span class="tv">${v}</span><span class="ts">${s}</span></div>`;

    let pos = 0, prev = null;
    const rows = killers.map((s, i) => {
      if (s.places !== prev) { pos = i + 1; prev = s.places; }
      return `<tr class="gk-row">
          <td class="rank">${pos}</td>
          <td><div class="who"><button class="gk-more" type="button" aria-expanded="false" aria-label="Show ${esc(P(s.k).name)}'s upsets">▶</button><div>${link(s.k)}${badge(P(s.k).club)}</div></div></td>
          <td class="num big">+${s.places}</td>
          <td class="num">${s.ups.length}</td>
          <td class="hide-sm"><div class="gk-rate"><b>${s.ups.length} of ${s.tries}</b><span class="meter"><i style="width:${Math.round(100 * s.ups.length / s.tries)}%"></i></span></div></td>
          <td class="hide-sm"><span class="gk-scalp"><span class="r">#${s.scalp.lRank}</span>${esc(P(s.scalp.l).name)}</span></td>
          <td class="hide-sm"><div class="gk-bars">${[...s.ups].reverse().map(m => `<i style="height:${Math.max(4, Math.round(26 * m.moved / maxJump))}px" title="+${m.moved} v ${esc(P(m.l).name)}"></i>`).join('')}</div></td>
        </tr>
        <tr class="gk-detail" hidden><td colspan="7"><ul class="gk-mini">${s.ups.map(m => `<li><span class="d">${shortDate(m.date)}</span><span class="mv">+${m.moved}</span><span>beat ${esc(P(m.l).name)}, #${m.wRank} → #${landed(m)}${tag(m)}</span><span class="sc">${score(m)}</span></li>`).join('')}</ul></td></tr>`;
    }).join('');

    const log = shown.map(m => {
      const l = 100 * (landed(m) - 1) / (size - 1), r = 100 * (m.wRank - 1) / (size - 1);
      return `<li><span class="d">${shortDate(m.date)}</span>
        <span class="what">${link(m.w)}${badge(P(m.w).club)} <span class="muted">beat</span> ${esc(P(m.l).name)}${tag(m)}
          <span class="sc">#${m.wRank} → #${landed(m)} · ${score(m)}</span></span>
        <span class="scale" title="Up ${m.moved} places"><span class="span" style="left:${l}%;width:${Math.max(r - l, 2)}%"></span><span class="lab" style="left:${(l + r) / 2}%">+${m.moved}</span></span></li>`;
    }).join('');

    // The other side: the higher-ranked player who won, holding his place. Most held first, then the best record.
    const hold = new Map();
    for (const m of ms) {
      const hi = m.wRank < m.lRank ? m.w : m.l, h = hold.get(hi) || hold.set(hi, { k: hi, faced: 0, held: [] }).get(hi);
      h.faced++; if (hi === m.w) h.held.push(m);
    }
    const holders = [...hold.values()].filter(h => h.held.length && kept(h.k))
      .sort((a, b) => b.held.length - a.held.length || b.held.length / b.faced - a.held.length / a.faced || byRank(a, b));
    const tops = holders.slice(0, 6).map(h => `<div class="card"><div class="top">${link(h.k)}${badge(P(h.k).club)}<span class="n">${h.held.length}<small> of ${h.faced}</small></span></div>
      <p>Held off ${h.held.map(m => `${esc(P(m.l).name)} (#${m.lRank})`).join(', ')}</p></div>`).join('');

    return `<div class="gk-hero">
        <div><p class="kicker">Biggest upset</p>
          <h3>${esc(P(big.w).name)}${badge(P(big.w).club)}</h3>
          <p>Beat ${esc(P(big.l).name)} ${big.score ? esc(big.score) : 'by walkover'} on ${shortDate(big.date)}, and went from #${big.wRank} to #${landed(big)}.</p>
          <div class="jump">+${big.moved}<small>places in one match</small></div></div>
        <div class="gk-arc">${arc(big)}</div>
      </div>
      <div class="tiles">
        ${tile('Upsets', upsets.length, `of ${ms.length} results`)}
        ${tile('Upset rate', pct(upsets.length / ms.length), 'the lower-ranked player won')}
        ${tile('Places taken', total, 'by beating someone higher')}
        ${tile('Average jump', `+${(total / upsets.length).toFixed(1)}`, 'places per upset')}
      </div>
      ${gapBars(ms)}
      <h3 class="sub">The table</h3>
      ${killers.length ? `<table class="ladder stats gk-table"><thead><tr><th>#</th><th>Player</th><th class="num">Places</th><th class="num">Upsets</th><th class="hide-sm">v higher-ranked</th><th class="hide-sm">Biggest scalp</th><th class="hide-sm">Jumps</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="empty">Nobody with these filters has an upset yet.</p>'}
      ${log ? `<h3 class="sub">Every upset</h3>
      <ul class="gk-log">${log}</ul>` : ''}
      ${tops ? `<h3 class="sub">Best defences</h3>
      <div class="gk-toppled">${tops}</div>` : ''}`;
  }
  function stats(r) {
    const arg = r.arg === 'giant-killers' ? 'upsets' : r.arg; // the old address still opens Upsets
    const g = GROUPS.find(x => x.key === arg || (x.cols || []).some(c => c.key === arg)) || GROUPS[0];
    const t = g.cols ? g.cols.find(c => c.key === arg) || g.cols[0] : null;
    const ranked = D.ladder.map(k => [k, P(k)]);
    const clubs = [...new Set(ranked.map(([, p]) => p.club).filter(Boolean))].sort();
    const keep = ([, p]) => (!filters.club || p.club === filters.club) &&
      (!filters.member || (filters.member === 'member') === p.member);
    const cc = g.cols ? challengeCounts() : {};
    const S = ([k, p]) => [p.stats, cc[k] || { made: 0, received: 0 }];
    let table = '';
    if (t) {
      const order = (a, b) => t.value(...S(b)) - t.value(...S(a)) || (t.then ? t.then(...S(b)) - t.then(...S(a)) : 0) || a[1].rank - b[1].rank;
      const rows = ranked.filter(keep).filter(x => t.min(...S(x))).sort(order);
      // Everyone else with something in this tab follows, unranked (dimmed, no position), so a column with a minimum
      // (win rate, sets, games) isn't empty early in the season.
      const others = ranked.filter(keep).filter(x => !t.min(...S(x)) && g.any(...S(x))).sort(order);
      // The player's ladder place sits after his name (the club is in the filter above, so no club tag).
      const row = (x, pos) => `<tr data-href="#/p/${x[0]}"${pos ? '' : ' class="unranked"'}><td class="rank">${pos || '–'}</td><td><div class="who"><div>${link(x[0])}<span class="st-rk">#${x[1].rank || '–'}</span></div></div></td>`
        + g.cols.map(c => `<td class="num st-v${c === t ? ' big' : ''}${c.key === 'form' ? ' st-form' : ''}">${c.cell(...S(x))}</td>`).join('') + '</tr>';
      let pos = 0, prev = null;
      const body = rows.map((x, i) => { const v = t.value(...S(x)); if (v !== prev) { pos = i + 1; prev = v; } return row(x, pos); }).join('') + others.map(x => row(x, 0)).join('');
      // Each column's heading sorts by it.
      const th = c => `<th class="num st-sort${c === t ? ' on' : ''}"${c === t ? ' aria-sort="descending"' : ''}><a href="#/stats/${c.key}">${c.label}${c === t ? ' <span aria-hidden="true">▼</span>' : ''}</a></th>`;
      table = rows.length || others.length ? `<table class="ladder stats st-pair st-n${g.cols.length}"><thead><tr><th>#</th><th>Player</th>${g.cols.map(th).join('')}</tr></thead><tbody>${body}</tbody></table>`
        : '<p class="empty">Nobody qualifies for this table yet with these filters.</p>';
    }
    const sel = (id, label, opts, val) => `<label class="flt"><span>${label}</span><select id="${id}"><option value="">All</option>${opts.map(([v, l]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    main.innerHTML = panel({
      title: 'Stats',
      big: 'Stats',
      tools: `<nav class="tabs">${GROUPS.map(x => `<a href="#/stats/${x.key}" class="${x === g ? 'on' : ''}${x.key === 'mystery' ? ' st-mys' : ''}">${x.label}</a>`).join('')}</nav>
        ${g.key === 'mystery' ? '' : `<div class="filters">${sel('f-club', 'Club', clubs.map(c => [c, c]), filters.club)}${sel('f-member', 'Players', [['member', 'Claremont members'], ['visitor', 'Visitors']], filters.member)}</div>`}`,
      body: g.key === 'mystery' ? mystery()
        : !D.matches.some(m => m.counts) ? '<p class="empty">The tables fill up once the first ladder results are in.</p>'
        : g.key === 'upsets' ? giantKillers(keep) : table,
    });
    tabsFade($('.tabs'));
    for (const [id, f] of [['f-club', 'club'], ['f-member', 'member']]) {
      $(`#${id}`)?.addEventListener('change', e => { filters[f] = e.target.value; store.set('ladder-filters', JSON.stringify(filters)); render(false); });
    }
  }

  // ---------- fixed pages ----------

  // The Join page: WhatsApp the Director now, or leave your details for him (saved to the sheet's Join Requests
  // tab, which only the admin page reads back). The Director's own Join text is one link away, at #/join/more.
  const WA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3z"/></svg>';
  // Invite a friend: a player's invite link (/s/i/<him>) opens #/invite/<him>, which remembers on this phone who
  // sent it (for 60 days) and goes on to Join. The Join page then says so, and his name goes with the request.
  const INVITE_DAYS = 60;
  const invite = {
    get() {
      let v = null;
      try { v = JSON.parse(store.get('ladder-invite') || 'null'); } catch { /* old value */ }
      return v && D.players[v.key] && v.key !== me && days(v.on, D.today) <= INVITE_DAYS ? v.key : '';
    },
    set: k => store.set('ladder-invite', k ? JSON.stringify({ key: k, on: D.today }) : ''),
  };
  function inviteLanding(r) {
    if (D.players[r.arg]) invite.set(r.arg);
    location.replace('#/join');
  }
  const INVITE_IC = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5" r="2.6"/><path d="M1.5 14c0-2.6 2-4.4 4.5-4.4s4.5 1.8 4.5 4.4M13 5.5v5M10.5 8h5"/></svg>';
  // Invite a friend: on a player's own profile, beside Share. It shares his invite link, with a message.
  const inviteBtn = k => exampleNow ? '' : `<button type="button" class="btn ghost small-btn share-btn" data-share="/s/i/${esc(encodeURIComponent(k))}" data-share-title="${esc(`Join me on the ${D.settings.ladderName || 'Cape Town Challengers Ladder'}`)}" data-share-text="${esc(`Join me on the ${D.settings.ladderName || 'Cape Town Challengers Ladder'}: year-round singles, every club welcome.`)}">${INVITE_IC}<span>Invite a friend</span></button>`;
  const joinWA = () => {
    const s = D.settings, fin = window.Pages.first(s), by = invite.get();
    const msg = `I'd like to join The Challenger's Ladder.${by ? ` ${P(by).name} invited me.` : ''} What do I have to do?`;
    return `<a class="btn join-wa" href="${window.Pages.wa(s, msg)}" target="_blank" rel="noopener">${WA_ICON}WhatsApp ${esc(fin)}</a>`;
  };
  // The top of the Join page, for someone who came by a player's invite.
  const inviteBanner = k => {
    const p = P(k), fin = esc(window.Pages.first(D.settings)), first = esc(p.name.split(/\s+/)[0]);
    const photo = p.profile && p.profile.photo;
    const ini = p.name.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
    return `<div class="inv-box"><span class="inv-face">${photo ? `<img src="${esc(photo)}" alt="">` : esc(ini)}</span>
      <span><b>${esc(p.name)} invited you</b><br><span class="small">${p.rank ? `#${p.rank} on the ladder` : 'On the ladder'}${p.club ? ` · ${esc(p.club)}` : ''}. Message ${fin} or leave your details below: either way, he’ll know ${first} sent you.</span></span></div>`;
  };
  function joinPage() {
    const fin = esc(window.Pages.first(D.settings));
    const field = (name, label, input) => `<label class="jf-field"><span>${label}</span>${input}</label>`;
    const by = invite.get();
    return `<div class="join">
      ${by ? inviteBanner(by) : ''}
      <div class="join-fast">
        <p class="join-k">Message the Ladder Director directly, right now</p>
        ${joinWA()}
      </div>
      <div class="join-or"><span>or</span></div>
      <form class="join-form" id="join-form" novalidate>
        <p class="join-k">Leave your details</p>
        ${field('name', 'Name', '<input name="name" autocomplete="name" maxlength="80" required>')}
        ${field('phone', 'Phone number', '<input name="phone" type="tel" autocomplete="tel" maxlength="30" required>')}
        ${field('tennis', 'Tennis experience / strength', '<textarea name="tennis" rows="3" maxlength="600" placeholder="e.g. Division 2, 3rd seed. TSA Masters."></textarea>')}
        ${field('club', 'Location / club', '<input name="club" maxlength="120" placeholder="e.g. Claremont">')}
        <label class="jf-hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off"></label>
        ${by ? `<input type="hidden" name="invited" value="${esc(by)}"><p class="jf-inv">Invited by <b>${esc(P(by).name)}</b></p>` : ''}
        <button class="btn join-send" type="submit">Send</button>
        <p class="join-problem" id="join-problem" role="alert"></p>
        <p class="join-note">The Ladder Director will get back to you on WhatsApp. Your details stay with them.</p>
      </form>
      <p class="join-more"><a href="#/join/more">Who it's for and what it costs</a></p>
    </div>`;
  }
  function joinWire() {
    const form = $('#join-form');
    if (!form) return;
    const problem = $('#join-problem'), btn = form.querySelector('.join-send');
    // Counted for Site stats: the form came into view, they started filling it in, they sent it.
    if (window.IntersectionObserver) { const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); tapped('join-form'); } }, { threshold: 0.3 }); io.observe(form); }
    form.addEventListener('input', () => tapped('join-start'), { once: true });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      if (!f.name.trim() || !f.phone.trim()) { problem.textContent = 'Please add your name and phone number.'; (f.name.trim() ? form.phone : form.name).focus(); return; }
      btn.disabled = true; btn.textContent = 'Sending…'; problem.textContent = '';
      const res = await fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (!res || !res.ok) {
        btn.disabled = false; btn.textContent = 'Send';
        problem.textContent = body.error || "Your details couldn't be sent. Check your connection, or WhatsApp Fin instead.";
        return;
      }
      const fin = esc(window.Pages.first(D.settings));
      tapped('join-sent');
      if (f.invited) invite.set(''); // sent: the invite has done its job
      $('.join').innerHTML = `<div class="join-done">
          <p class="join-tick" aria-hidden="true">✓</p>
          <p class="join-k">Thanks, ${esc(f.name.trim().split(/\s+/)[0])}</p>
          <p>The Ladder Director will be in touch on WhatsApp soon.</p>
          <p class="muted">Can't wait? Message them now.</p>
          ${joinWA()}
        </div>`;
      $('.join-done').scrollIntoView({ block: 'center' });
    });
  }

  // Site feedback (footer link, foot of the Guide). It goes to the site's builder, not the Ladder Director: saved on
  // the server and read only with a private key. The page they came from and phone/PC go with it.
  let feedbackFrom = '';
  function feedbackPage(r) {
    if (r.arg === 'inbox') { location.replace('#/admin/feedback'); return; }
    const kinds = ['Something’s wrong', 'An idea', 'Other'];
    const field = (label, input) => `<label class="jf-field"><span>${label}</span>${input}</label>`;
    main.innerHTML = panel({ kicker: '<a href="#/guide">Guide</a>', title: 'Feedback on the site', cls: 'paper', body: `<div class="join">
      <form class="join-form fb-form" id="fb-form" novalidate>
        <p class="fb-lead">Something not working, hard to find or confusing? An idea that would make the site better? This goes to the people who build the site.</p>
        <div class="fb-kinds" role="radiogroup" aria-label="What it's about">${kinds.map((k, i) => `<label class="fb-kind"><input type="radio" name="kind" value="${esc(k)}"${i ? '' : ' checked'}> ${esc(k)}</label>`).join('')}</div>
        ${field('Your message', '<textarea name="message" rows="5" maxlength="2000" required placeholder="What happened, or what would help? Which page, if it\'s about one."></textarea>')}
        ${field('Name <span class="muted">(optional)</span>', `<input name="name" autocomplete="name" maxlength="80" value="${me && P(me).name ? esc(P(me).name) : ''}">`)}
        ${field('Phone or email, if you\'d like a reply <span class="muted">(optional)</span>', '<input name="contact" maxlength="80">')}
        <label class="jf-hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off"></label>
        <button class="btn join-send" type="submit">Send feedback</button>
        <p class="join-problem" id="fb-problem" role="alert"></p>
      </form></div>` });
    const form = $('#fb-form'), problem = $('#fb-problem'), btn = form.querySelector('.join-send');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      if (f.message.trim().length < 3) { problem.textContent = 'Please write a few words about it.'; form.message.focus(); return; }
      f.page = feedbackFrom;
      f.device = `${matchMedia('(max-width: 720px)').matches ? 'Phone' : 'PC'}, ${innerWidth}px wide`;
      btn.disabled = true; btn.textContent = 'Sending…'; problem.textContent = '';
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) }).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (!res || !res.ok) { btn.disabled = false; btn.textContent = 'Send feedback'; problem.textContent = body.error || "It couldn't be sent. Check your connection and try again."; return; }
      tapped('feedback');
      $('.join').innerHTML = `<div class="join-done"><p class="join-tick" aria-hidden="true">✓</p><p class="join-k">Thanks, we've got it</p><p>Every message is read.${f.contact.trim() ? ' We\'ll get back to you if it needs a reply.' : ''}</p><p><a href="${feedbackFrom || '#/'}">Back to where you were</a></p></div>`;
    });
  }
  // Site feedback, the site admin's tab on the admin page: newest first, with Done / Not done.
  async function feedbackBox(out, k) {
    out.innerHTML = '<p class="empty">Loading…</p>';
    const res = await fetch('/api/feedback', { headers: { 'x-badges-key': k } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { out.innerHTML = `<p class="pf-error">${esc(body.error || 'Not available')}</p>`; return; }
    const items = body.items || [];
    const when = iso => stamp(iso);
    out.innerHTML = items.length ? `<p class="muted">${items.filter(x => x.status === 'New').length} new of ${items.length}.</p><ul class="fb-list">${items.map(x => `<li class="fb-item${x.status === 'Done' ? ' done' : ''}">
        <div class="fb-top"><span class="chip">${esc(x.kind)}</span> <b>${esc(x.name || 'No name')}</b>${x.contact ? ` · ${esc(x.contact)}` : ''} <span class="muted small">${esc(when(x.at))}</span></div>
        <p class="fb-msg">${esc(x.message)}</p>
        <p class="small muted">${x.page ? `From <a href="${esc(x.page)}">${esc(x.page)}</a> · ` : ''}${esc(x.device || '')}</p>
        <button type="button" class="btn ghost small-btn" data-fb="${esc(x.id)}" data-to="${x.status === 'Done' ? 'New' : 'Done'}">${x.status === 'Done' ? 'Mark as new' : 'Done'}</button>
      </li>`).join('')}</ul>` : '<p class="empty">No feedback yet.</p>';
    out.onclick = async e => {
      const b = e.target.closest('[data-fb]');
      if (!b) return;
      b.disabled = true;
      const r2 = await fetch('/api/feedback/status', { method: 'POST', headers: { 'x-badges-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.fb, status: b.dataset.to }) });
      if (r2.ok) feedbackBox(out, k); else b.disabled = false;
    };
  }
  // The site admin's old addresses: their tabs are on the admin page now.
  function trafficPage() { location.replace('#/admin/traffic'); }
  function badgesPage() { location.replace('#/admin/badges'); }

  function staticPage(r) {
    const short = r.page === 'rules' && r.arg === 'how-it-works';
    if (short && r.arg2 !== 'full') { howPage(); return; }
    // Every page of the Guide says so above its heading, as a way back to it.
    const toGuide = '<a href="#/guide">Guide</a>';
    const titles = { rules: short ? [toGuide, 'How it works, in full'] : [toGuide, 'Rules'], about: [toGuide, 'Mission'], rankings: [toGuide, 'Behind the rankings'], join: r.arg === 'more' ? [toGuide, 'Who can join'] : [r.arg ? toGuide : 'Men\'s singles, all clubs', 'Join the ladder'], credits: [toGuide, 'Credits'] };
    let [kicker, title] = titles[r.page];
    const tools = ''; // How it works and Rules each have their own menu item now
    const bigRules = r.page === 'rules' && !short ? 'Rules' : false;
    // About, Join and How it works come from the Director's tabs in the sheet when they're there.
    if (r.page === 'join' && r.arg !== 'more') { main.innerHTML = panel({ kicker, title, body: joinPage() }); joinWire(); return; }
    const key = short ? 'how' : r.page;
    const own = D.pages && D.pages[key];
    if (own) {
      const pg = window.Pages.fromSheet(key, own, D.settings);
      // Mission and Who can join keep the site's own titles (as on the Guide); the tab's first line, if it's a
      // title, becomes the page's first heading instead.
      // Behind the rankings keeps the site's title too, and its tab's first line (the same words) isn't repeated.
      const fixed = key === 'about' || key === 'join' || key === 'rankings';
      const body = fixed && pg.title && key !== 'rankings' ? pg.body.replace(/^(<article[^>]*>)/, `$1\n<h3>${esc(pg.title)}</h3>`) : pg.body;
      main.innerHTML = panel({ kicker: toGuide, title: fixed ? title : esc(pg.title || title), tools, cls: 'paper', big: bigRules, body });
      sectionise(main.querySelector('.prose'));
      if (r.page === 'rules' && !short) addAskBox();
      return;
    }
    // Behind the rankings is only ever the Director's own words: without its tab there's nothing to show.
    if (r.page === 'rankings') { main.innerHTML = panel({ kicker, title, cls: 'paper', body: '<p class="empty">Nothing here yet.</p>' }); return; }
    // The full rules: from the Director's doc when the server has read it, else the built-in copy.
    const doc = r.page === 'rules' && !short ? docRules() : null;
    if (doc === undefined) { main.innerHTML = panel({ kicker, title, tools, cls: 'paper', big: bigRules, body: '<p class="empty">Loading the rules…</p>' }); return; }
    const glance = r.page === 'rules' && !short ? window.Pages.rulesGlance(D.settings) : '';
    main.innerHTML = panel({ kicker, title, tools, cls: 'paper', big: bigRules, body: glance + window.Pages[short ? 'howItWorks' : r.page](D.settings, doc) });
    sectionise(main.querySelector('.prose'));
    if (r.page === 'rules' && !short) { addAskBox(); const d = r.arg && document.getElementById(r.arg)?.closest('details'); if (d) d.open = true; } // the Rules page only, not How it works
  }

  // ---------- the Guide ----------
  // One page with everything in short (#/guide), each part one tap from its full version.
  // The button in "Activate your profile" for whoever is looking: their page if this phone has their link, the
  // WhatsApp to the Director if they've picked themselves, else the picker first.
  function activateAction() {
    if (myPage()) return `<p class="g-act-done"><a class="btn" href="${myPage()}">Your ladder page</a> <span class="muted">You're activated on this device.</span></p>`;
    if (me && P(me).rank !== undefined) return `<a class="btn" data-tap="activate" target="_blank" rel="noopener" href="${activateLink(P(me))}">Activate your profile</a>`;
    return `<div class="g-act-pick">${mePicker("First, who are you?")}</div>`;
  }
  // News in the menu opens the weekly Round-up (#/news; #/roundup links still open it). News articles can join it
  // later under the same menu item. The Round-up: the week told as stories, not a list (Results has the list). A headline (a new #1, else
  // the biggest climb, else the highest defence), the week in numbers, "moments" that show only when they
  // happened (an upset, a thriller, a statement win, a run of wins, a run ended), the rarest badges unlocked
  // (top 3, only while badges are public), who moved, and what's next. A week ends on the day picked
  // (#/news/<date>, else today) and starts 6 days before, like the admin page's WhatsApp round-up.
  // The week itself (its results, headline, numbers and movers) comes from roundup.js, shared with the share picture.
  const TIER_ORDER = ['club', 'challenger', 'special', 'masters', 'slam'];
  // The homepage: a ticker of the whole ladder, then News (the articles) and Latest on the ladder (the last 7 days, told like a Round-up), with the
  // ladder beside them on a wide screen. Each article opens on its own page in News.
  // Ticker versions of the homepage (the ticker on a computer too, no ladder column), at unlisted addresses to show
  // the Ladder Director: ticker1 has the Round-up under the news, ticker2 beside it (the first address is ticker2).
  const TICKER_PREVIEWS = { 'ticker1-8q3fz': 1, 'ticker2-8q3fz': 2, 'ticker-8q3fz': 2 };
  function ticker(always) {
    if (!D.ladder.length) return '';
    const items = D.ladder.map(k => {
      const p = P(k);
      return `<span class="tk-i"><span class="r">${p.rank}</span><span class="nm">${esc(p.name)}</span>${courtMark(k)}${badge(p.club)}${moveTag(p.mv30)}</span>`;
    }).join('');
    // The whole ticker is one link to the Ladder page. The list runs twice, so it loops without a gap; the copy is for
    // the eye only.
    return `<a class="tk${always ? ' tk-always' : ''}" href="#/ladder" aria-label="The Ladder">
      <div class="tk-win"><div class="tk-run" style="--tk-s:${Math.max(30, Math.round(D.ladder.length * 3.3))}s">${items}<span class="tk-copy" aria-hidden="true">${items}</span></div></div></a>`;
  }
  // Every article showing: written on the site (Admin → News; the server sends the ones showing, pinned first), or
  // articles.js where the site can't keep them. The homepage has the first six that aren't off Home (Admin → News).
  const allArticles = () => D.articles || (window.Articles || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const homeArticles = () => allArticles().filter(a => !a.offHome).slice(0, 6);
  const artHref = a => `#/news/a/${encodeURIComponent(a.id)}`;
  // One article in a list (the homepage's News box, the News page): its headline, its line and the start of the
  // text, all one link to the article's own page.
  // With a photo, a small square of it on the left of the summary; the headline keeps the full width.
  function artCard(a, cls = '') {
    const done = new Set(); // players marked as on court already
    const sum = `${a.line ? `<p class="hm-line">${markNames(esc(a.line), a, done)}</p>` : ''}${artLead(a) ? `<p class="hm-ex">${markNames(esc(artLead(a)), a, done)}</p>` : ''}`;
    const ph = artPhoto(a);
    return `<a class="hm-art${cls}" href="${artHref(a)}"><span class="hm-k">${a.pinned ? '📌 ' : ''}${esc(a.kind || 'News')} · ${ruDay(a.date)}</span>
      <h3>${esc(a.title)}</h3>${ph ? `<span class="art-ph"><img class="art-th${ph.tall ? ' tall' : ''}" src="${esc(ph.src)}" alt="" loading="lazy"><span class="art-tx">${sum}</span></span>` : sum}${rxSum(a)}</a>`;
  }
  // Reactions on an article: a fixed set of emoji (the server's reactions.js has the same). Anyone gives one per
  // article: picking another moves it, picking theirs again takes it back. Counted once per browser; this browser's
  // random ID and the one it gave are kept in its localStorage.
  const RX = ['🎾', '🔥', '👏', '😂', '😮', '💪', '🍿', '🐐', '🙌', '🍺', '🚀', '🏆'];
  const rxDevice = () => {
    try {
      let d = localStorage.getItem('rx-device');
      if (!/^[0-9a-f]{32}$/.test(d || '')) { d = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('rx-device', d); }
      return d;
    } catch { return ''; }
  };
  const rxMine = () => { try { return JSON.parse(localStorage.getItem('rx-mine') || '{}') || {}; } catch { return {}; } };
  const rxCounts = id => (D.reactions || {})[id] || {};
  // This browser's reaction on an article, if it's still counted (an admin may have cleared them since). One given
  // before reactions were one each may have several: the first.
  // With a player's link open, the one given from any of that player's phones or computers counts as this one's too.
  const rxLinked = id => {
    const l = myLink(), w = (D.reactors || {})[id] || {};
    if (l && myRx.code !== l.code && myRx.asked !== l.code) { myRx.asked = l.code; refreshCount(l.code); } // not fetched for this link yet
    const e = l && myRx.code === l.code && myRx.rx[id];
    if (e && (rxCounts(id)[e] || 0) > 0) return e;
    return (l && RX.find(e => w[e] && (w[e].keys || []).includes(l.key))) || null;
  };
  const rxMineOf = id => (rxMine()[id] || []).find(e => (rxCounts(id)[e] || 0) > 0) || rxLinked(id);
  const rxTop = c => RX.filter(e => c[e]).sort((x, y) => c[y] - c[x]);
  const rxTotal = c => Object.values(c).reduce((n, x) => n + x, 0);
  const RX_SMILE = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/></svg>';
  const RX_CHEV = '<svg class="rx-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  // Under the article, one line: on the left everyone's reactions (the three most given and how many), which opens
  // who gave each; on the right this browser's own, a React button until it gives one. Either opens under the line,
  // so nothing is ever covered: the twelve to pick from, or the names.
  const rxOpenOn = new Map(); // article → 'pick' or 'who'
  let rxPop = '';             // the article whose reaction was just given: it pops once
  const rxRow = a => {
    const c = rxCounts(a.id), total = rxTotal(c), mine = rxMineOf(a.id), open = rxOpenOn.get(a.id);
    const sum = total ? `<button type="button" class="rx-sum-b" data-rx-who aria-expanded="${open === 'who'}"><span class="rx-stack" aria-hidden="true">${rxTop(c).slice(0, 3).join('')}</span>${total} ${total === 1 ? 'reaction' : 'reactions'}${RX_CHEV}</button>` : '<span></span>';
    const me = `<button type="button" class="rx-me${mine ? ' on' : ''}${rxPop === a.id ? ' pop' : ''}" data-rx-open aria-expanded="${open === 'pick'}"${mine ? ` aria-label="Your reaction: ${mine}. Change it"` : ''}>${mine ? `<span class="rx-e">${mine}</span>You` : `${RX_SMILE}React`}</button>`;
    const pick = open === 'pick' ? `<div class="rx-pick" role="group" aria-label="Pick a reaction">${RX.map(e => `<button type="button" data-rx-e="${e}" class="${mine === e ? 'on' : ''}" aria-pressed="${mine === e}" aria-label="${e}${mine === e ? ', yours: tap to take it back' : ''}">${e}</button>`).join('')}</div>` : '';
    return `<div class="rx" data-rx="${esc(a.id)}"><div class="rx-bar">${sum}${me}</div>${pick}${open === 'who' ? rxWho(a) : ''}</div>`;
  };
  // Who gave each, most given first: "You" first, then the players who gave it on a phone that has opened their
  // personal link, then how many more gave it with no name. "You" is this browser's own tap, or one the player whose
  // link this device has open gave from any of his phones or computers.
  function rxWho(a) {
    const w = (D.reactors || {})[a.id] || {}, c = rxCounts(a.id), mine = rxMineOf(a.id), l = myLink(), me = l && l.key;
    const row = e => {
      const keys = w[e] ? w[e].keys : [], you = !myRx.quiet && (mine === e || (!!me && keys.includes(me)));
      const names = [...(you ? ['You'] : []), ...keys.filter(k => D.players[k] && k !== me).map(k => `<a href="#/p/${esc(k)}">${esc(P(k).name)}</a>`)];
      const more = Math.max(0, c[e] - names.length);
      return `<li><span class="rx-e">${e}</span><span>${names.join(', ')}${more ? `${names.length ? ' ' : ''}<span class="rx-more">${names.length ? '+' : ''}${more}</span>` : ''}</span></li>`;
    };
    return `<ul class="rx-who">${rxTop(c).map(row).join('')}</ul>`;
  }
  // On a card: the three most given and how many.
  const rxSum = a => {
    const c = rxCounts(a.id), total = rxTotal(c);
    return total ? `<span class="rx-sum" aria-label="${total} ${total === 1 ? 'reaction' : 'reactions'}"><span class="rx-stack" aria-hidden="true">${rxTop(c).slice(0, 3).join('')}</span>${total}</span>` : '';
  };
  const rxRedraw = id => { const now = document.querySelector(`[data-rx="${CSS.escape(id)}"]`); if (now) now.outerHTML = rxRow({ id }); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && rxOpenOn.size) { const ids = [...rxOpenOn.keys()]; rxOpenOn.clear(); ids.forEach(rxRedraw); } });
  const rxBusy = new Set(); // an article whose tap is still on its way: the next waits
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-rx-who],[data-rx-open],[data-rx-e]'), row = t && t.closest('[data-rx]');
    if (!row) return;
    const id = row.dataset.rx;
    // The summary opens the names; React (or yours) opens the twelve. One at a time; the same again closes it.
    if (!('rxE' in t.dataset)) {
      const want = 'rxWho' in t.dataset ? 'who' : 'pick';
      if (rxOpenOn.get(id) === want) rxOpenOn.delete(id); else rxOpenOn.set(id, want);
      rxRedraw(id);
      if (rxOpenOn.get(id) === 'pick') { const f = document.querySelector(`[data-rx="${CSS.escape(id)}"] .rx-pick button`); if (f) f.focus(); }
      return;
    }
    const emoji = t.dataset.rxE, device = rxDevice();
    if (rxBusy.has(id) || !device) return;
    const was = [...new Set([...(rxMine()[id] || []), rxLinked(id)])].filter(x => x && rxCounts(id)[x]), on = rxMineOf(id) !== emoji;
    const keep = (counts, mine, who) => {
      D.reactions = { ...(D.reactions || {}), [id]: counts };
      if (who) D.reactors = { ...(D.reactors || {}), [id]: who };
      const all = rxMine(); all[id] = mine; if (!mine.length) delete all[id];
      if (myLink()) { if (mine.length) myRx.rx[id] = mine[0]; else delete myRx.rx[id]; }
      try { localStorage.setItem('rx-mine', JSON.stringify(all)); } catch { /* not kept */ }
      rxRedraw(id); rxPop = '';
    };
    // Straight away on the page, then the server's own numbers. A new one takes the place of any this browser gave.
    const before = { ...rxCounts(id) }, counts = { ...before };
    for (const x of on ? was : [emoji]) { counts[x] -= 1; if (!counts[x]) delete counts[x]; }
    if (on) counts[emoji] = (counts[emoji] || 0) + 1;
    rxOpenOn.delete(id); rxPop = on ? id : '';
    keep(counts, on ? [emoji] : was.filter(x => x !== emoji));
    rxBusy.add(id);
    if (on) tapped('react');
    try {
      const r = await fetch(`/api/reactions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emoji, on, device, link: (myLink() || {}).code }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) keep(j.counts || {}, j.mine || [], j.who); else keep(before, was);
    } catch { keep(before, was); } finally { rxBusy.delete(id); }
  });
  // A feature article: a Q&A with one player, their stats set in between the answers. The stats were kept with it
  // when it was published (features.js); a draft's preview works them out now.
  const Features = window.Features;
  const artFeature = a => a.kind === 'Feature' && !!a.player;
  // The first words of an article, for its card: not a feature's questions or stats.
  const artLead = a => (a.body || []).find(t => !artFeature(a) || Features.part(t).text) || '';
  const artPhoto = a => a.photo ? { src: a.photo, tall: a.photoShape === 'tall' }
    : artFeature(a) && D.players[a.player] && P(a.player).profile && P(a.player).profile.photo ? { src: P(a.player).profile.photo, tall: true } : null;
  const ftName = k => D.players[k] ? P(k).name : 'a former player';
  const ftFirst = k => { const w = ftName(k).split(/\s+/); return D.players[k] ? w.find(x => x.length > 1) || w[0] : w.join(' '); }; // "I Fin M" is Fin
  const ftDate = iso => `${dt(iso).getUTCDate()} ${RU_MONTHS[dt(iso).getUTCMonth()]}`;
  const ftHead = (own, auto) => `<h3>${esc(own || auto)}</h3>`;
  const ftPhone = () => innerWidth <= 640;
  function ftClimb(c, head) {
    const W = ftPhone() ? 330 : 640, H = 230, l = 42, r = 16, t = 34, b = 30, h = c.h;
    const t0 = dt(h[0][0]).getTime(), t1 = Math.max(dt(h[h.length - 1][0]).getTime(), t0 + 864e5), span = Math.max(c.low - c.best, 1);
    const x = d => l + (dt(d).getTime() - t0) / (t1 - t0) * (W - l - r), y = k => t + (k - c.best) / span * (H - t - b - 26);
    const now = h[h.length - 1][1];
    let p = `M${x(h[0][0]).toFixed(1)} ${y(h[0][1]).toFixed(1)}`;
    for (const [d, k] of h.slice(1)) p += ` H${x(d).toFixed(1)} V${y(k).toFixed(1)}`;
    // The best and lowest places, and today's when it's clear of both.
    const ticks = [c.best, c.low, now].filter((k, i, all) => all.indexOf(k) === i && (i < 2 || all.slice(0, 2).every(v => Math.abs(y(v) - y(k)) > 15)));
    // Each win is a dot; its name goes above or below it, wherever it's clear of the others (else it's only a dot).
    const taken = [], line = [];
    for (let i = 1; i < h.length; i++) { const [a, b, u, v] = [x(h[i - 1][0]), x(h[i][0]), y(h[i - 1][1]), y(h[i][1])]; line.push([a, b, u - 2, u + 2], [b - 2, b + 2, Math.min(u, v), Math.max(u, v)]); }
    const hits = (box, all) => all.some(v => box[0] < v[1] && box[1] > v[0] && box[2] < v[3] && box[3] > v[2]);
    const names = c.wins.slice().reverse().map(w => {
      const s = `beat ${ftFirst(w.o)}`, half = s.length * 3.6;
      const dots = c.wins.filter(v => v !== w).map(v => [x(v.d) - 8, x(v.d) + 8, y(v.r) - 8, y(v.r) + 8]);
      // Above or below the ball, in the middle or to one side.
      const at = [0, 8 - half, half - 8].flatMap(dx => [y(w.r) - 14, y(w.r) + 25].map(cy => {
        const cx = Math.min(Math.max(x(w.d) + dx, l + half), W - r - half);
        return { cx, cy, box: [cx - half, cx + half, cy - 12, cy + 3] };
      })).filter(v => !hits(v.box, [...taken, ...dots]));
      // Clear of the line too, if it can be.
      const best = at.find(v => !hits(v.box, line)) || at[0];
      if (!best) return '';
      taken.push(best.box);
      return `<text class="nm" x="${best.cx.toFixed(1)}" y="${best.cy.toFixed(1)}" text-anchor="middle">${esc(s)}</text>`;
    }).join('');
    return `<section class="ft-st">${ftHead(head, `From #${h[0][1]} to #${now}`)}<p class="ft-sub">Best place #${c.best}, lowest #${c.low}.${c.wins.length ? ' Each ball is a win.' : ''}</p>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ladder position from #${h[0][1]} on ${ftDate(h[0][0])} to #${now}; best #${c.best}, lowest #${c.low}">
        ${ticks.map(k => `<line class="gr" x1="${l}" x2="${W - r}" y1="${y(k)}" y2="${y(k)}"/><text x="${l - 8}" y="${y(k) + 4}" text-anchor="end">#${k}</text>`).join('')}
        <path class="ln" d="${p}"/>${c.wins.map(w => `<circle class="wn" cx="${x(w.d).toFixed(1)}" cy="${y(w.r).toFixed(1)}" r="7"/>`).join('')}${names}
        <text x="${l}" y="${H - 6}">${shortDate(h[0][0])}</text><text x="${W - r}" y="${H - 6}" text-anchor="end">${shortDate(h[h.length - 1][0])}</text></svg></section>`;
  }
  function ftPressure(c, head) {
    const dots = n => `<span>${'<i></i>'.repeat(Math.min(n, 20))}</span>`;
    const more = c.won + c.lost - c.list.length;
    const subs = [more > 0 ? `The latest ${c.list.length} of ${c.won + c.lost}.` : '', c.back ? `Won ${c.back === 1 ? 'once' : c.back === 2 ? 'twice' : `${c.back} times`} after losing the first set.` : '', c.tbW + c.tbL ? `Tie-breaks in sets: ${c.tbW}–${c.tbL}.` : ''].filter(Boolean).join(' ');
    return `<section class="ft-st">${ftHead(head, `${c.won}–${c.lost} in deciding ${c.allTb ? 'tie-breaks' : 'sets'}`)}${subs ? `<p class="ft-sub">${subs}</p>` : ''}
      <ul class="ft-tb">${c.list.map(x => `<li><span class="o">v ${esc(ftName(x.o))}<small>${ftDate(x.d)}</small></span><span class="ft-dots" aria-hidden="true">${dots(x.us)}${dots(x.them)}</span><span class="s">${x.us}–${x.them}<small>${x.won ? 'won' : 'lost'}</small></span></li>`).join('')}</ul></section>`;
  }
  function ftWin(c, head, of) {
    const W = ftPhone() ? 330 : 640, y = 62, n = Math.max(of, c.from, c.to, 2), x = k => 20 + (W - 40) * (k - 1) / (n - 1), a = x(c.from), b = x(c.to);
    // The ladder's ends and tens, less any that would run into the two places that matter.
    const near = k => [c.from, c.to].some(v => Math.abs(x(v) - x(k)) < 44);
    const ticks = [1, ...[10, 20, 30, 40, 50, 60, 70, 80, 90].filter(k => k < n && x(n) - x(k) > 34), n].filter(k => !near(k));
    const jump = c.up > 0 ? `<svg viewBox="0 0 ${W} 92" role="img" aria-label="From #${c.from} to #${c.to}"><line class="rl" x1="20" x2="${W - 20}" y1="${y}" y2="${y}"/>
      ${ticks.map(k => `<text x="${x(k)}" y="${y + 24}" text-anchor="middle">#${k}</text>`).join('')}
      <text class="to" x="${b + 6}" y="${y + 24}" text-anchor="end">#${c.to}</text><text x="${a - 6}" y="${y + 24}" text-anchor="start">#${c.from}</text>
      <path class="jp" d="M${a} ${y} C${a} 12 ${b} 12 ${b} ${y}"/><circle class="fr" cx="${a}" cy="${y}" r="6"/><circle class="tt" cx="${b}" cy="${y}" r="8"/></svg>` : '';
    return `<section class="ft-st"><div class="ft-win"><div>${ftHead(head, 'Biggest win')}<div class="v">Beat ${esc(ftName(c.o))}</div><p>${[c.score && `<span class="nb">${esc(c.score)}</span>`, c.venue && `at ${esc(c.venue)}`].filter(Boolean).join(' ')}${c.score || c.venue ? ', ' : ''}<span class="nb">${ftDate(c.d)}</span></p></div>
      ${c.up > 0 ? `<div class="j">+${c.up}<small>${c.up === 1 ? 'place' : 'places'} in one match</small></div>` : c.to ? `<div class="j">#${c.to}<small>their place that day</small></div>` : ''}${jump}</div></section>`;
  }
  const ftOrd = n => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  const ftStanding = (c, head, st) => `<section class="ft-st">${ftHead(head, `Where ${ftFirst(st.player)} stands on the ladder`)}<p class="ft-sub">Out of ${st.of} players.</p>
      <ul class="ft-pl">${c.map(x => `<li><span class="p">${ftOrd(x.pos)}${x.tied ? '=' : ''}</span><span class="n">${esc(x.label)}</span><small>${esc(x.v)}</small></li>`).join('')}</ul></section>`;
  function ftStat(key, head, st) {
    const c = st && st[key];
    if (!c) return '';
    if (key === 'climb') return ftClimb(c, head);
    if (key === 'pressure') return ftPressure(c, head);
    if (key === 'win') return ftWin(c, head, st.of);
    if (key === 'standing') return ftStanding(c, head, st);
    return `<aside class="ft-big"><b>${esc(c)}</b><span>${esc(head || Features.NUMBERS.find(x => x.key === key).cap)}</span></aside>`;
  }
  // What a stat says in a few words, for the editor's list; '' when there isn't enough for it yet.
  function ftBrief(key, st) {
    const c = st && st[key];
    if (!c) return '';
    if (key === 'climb') return `#${c.h[0][1]} at the start, #${c.h[c.h.length - 1][1]} now, best #${c.best}`;
    if (key === 'pressure') return `${c.won}–${c.lost} in deciding ${c.allTb ? 'tie-breaks' : 'sets'}`;
    if (key === 'win') return `${ftName(c.o)}${c.up ? `, up ${plural(c.up, 'place')}` : c.to ? ` (#${c.to})` : ''}`;
    if (key === 'standing') return c.slice(0, 2).map(x => `${ftOrd(x.pos)}${x.tied ? '=' : ''} for ${x.label.charAt(0).toLowerCase()}${x.label.slice(1)}`).join(', ');
    return c;
  }
  const FT_WHY = { climb: 'They haven’t moved on the ladder yet', pressure: 'No match has gone to a deciding set yet', win: 'No win yet', standing: 'Not in the top ten for anything yet' };
  function featureHtml(a) {
    const k = a.player, p = D.players[k], st = a.stats || Features.stats(D, k), ph = artPhoto(a), done = new Set();
    const pf = p && p.profile || {};
    const parts = (a.body || []).map(Features.part);
    const facts = p ? [`<b>${link(k)}</b>`, st && st.rank ? `#${st.rank}` : '', esc(p.club || ''), esc([pf.hand, pf.backhand && `${pf.backhand.toLowerCase()} backhand`].filter(Boolean).join(', '))].filter(Boolean).join(' · ') : '';
    const used = st && parts.some(x => x.stat && st[x.stat]);
    return `<article class="story story-ft"><header class="ft-top${ph ? '' : ' nophoto'}">${ph ? `<figure class="${ph.tall ? 'tall' : 'wide'}"><img src="${esc(ph.src)}" alt="${esc((a.photo && a.photoCap) || (p ? p.name : ''))}">${a.photo && a.photoCap ? `<figcaption>${esc(a.photoCap)}</figcaption>` : ''}</figure>` : ''}
      <div><span class="hm-k">Feature · ${ruDay(a.date)}</span><h1 class="story-h">${esc(a.title)}</h1>${a.line ? `<p class="ft-stand">${esc(a.line)}</p>` : ''}${facts ? `<p class="ft-who">${facts}</p>` : ''}</div></header>
      ${p && onCourt(k) ? courtBar(k) : ''}<div class="ft-body">${parts.map(x => x.q ? `<h2 class="ft-q">${esc(x.q)}</h2>` : x.stat ? ftStat(x.stat, x.head, st) : `<p>${markNames(esc(x.text), a, done)}</p>`).join('')}</div>
      ${used ? `<p class="ft-asof">Stats as of ${ftDate(st.at)} ${st.at.slice(0, 4)}.</p>` : ''}</article>`;
  }
  // The whole article, on its own page (and the admin's preview).
  function articleHtml(a) {
    if (artFeature(a)) return featureHtml(a);
    const done = new Set(), words = t => markNames(esc(t), a, done);
    const line = a.match ? `<a href="#/results/m/${encodeURIComponent(a.match)}">${markNames(esc(a.line || ''), a)}</a>` : esc(a.line || '');
    const live = artPlayers(a).filter(onCourt).map(courtBar).join('');
    const ph = a.photo ? `<figure class="story-ph${a.photoShape === 'tall' ? ' tall' : ''}"><img src="${esc(a.photo)}" alt="${esc(a.photoCap || '')}">${a.photoCap ? `<figcaption>${esc(a.photoCap)}</figcaption>` : ''}</figure>` : '';
    // The photo goes in with the text (on a computer the text runs beside it; on a phone it moves to the top).
    return `<article class="story${ph ? ' story-wph' : ''}"><span class="hm-k">${esc(a.kind || 'News')} · ${ruDay(a.date)}</span><h1 class="story-h">${esc(a.title)}</h1>
      ${a.line ? `<p class="story-line">${line}</p>` : ''}${live}${ph}<div class="story-text">${(a.body || []).map(t => `<p>${words(t)}</p>`).join('')}</div></article>`;
  }
  function homePage(r) {
    const tkn = (r && r.page === 'preview' && TICKER_PREVIEWS[r.arg]) || 0, tkv = !!tkn;
    const arts = homeArticles();
    const ru = roundup('', 4, true), next = nextUp();
    const thisWeek = arts.filter(a => a.date >= Ladder.weekOf(D.today)); // News is of this week
    const newsMeta = thisWeek.length ? `${plural(thisWeek.length, thisWeek.every(a => /report/i.test(a.kind || '')) ? 'match report' : 'article')} this week` : '';
    const newsBody = arts.length ? arts.map(a => artCard(a)).join('') : '<p class="empty">No news yet. Match reports will appear here.</p>';

    // The weekly Round-ups are in News: the latest complete week's at the foot.
    const lastWeek = Roundup.latestEnd(D.today);

    // News has no button: each article opens on its own page, and "All news" opens the News page.
    const box = (key, title, meta, body) => `<section class="panel hm-box"><div class="hm-hd"><h2>${title}</h2>${meta ? `<span class="meta${key === 'ru' ? ' wk' : ''}">${meta}</span>` : ''}
      ${key === 'news' ? '<a class="hm-full" href="#/news">All news →</a>' : ''}</div><div class="hm-bd">${body}</div></section>`;
    // A narrow ladder beside them on a wide screen (it keeps its place as the page scrolls); on a phone, the ticker.
    const lad = D.ladder.length && !tkv ? `<aside class="panel hm-lad"><div class="hm-hd"><h2>The Ladder</h2><a class="hm-full" href="#/ladder">Full →</a></div>
      <ol class="hl">${D.ladder.map(k => { const p = P(k); return `<li class="${p.frozen ? 'is-frozen' : ''}${onCourt(k) ? ' oncourt' : ''}"><a href="#/p/${k}"><span class="r">${p.rank}</span><span class="nm">${esc(p.name)}</span>${courtMark(k)}${moveTag(p.mv30)}</a></li>`; }).join('')}</ol></aside>` : '';
    main.innerHTML = ticker(tkv) + `<div class="hm${tkn === 2 ? ' tkv' : tkn === 1 ? ' tkv1' : ''}"><div class="hm-main">${box('news', 'News', newsMeta, newsBody)}${next ? box('next', 'Playing soon', '', next) : ''}${box('ru', 'Latest on the ladder', ru.quiet && ru.quiet.label || 'Last 7 days', ruBody(ru, lastWeek >= ru.first ? `<a href="#/news/${lastWeek}">Weekly Round-ups →</a>` : ''))}</div>${lad}</div>`;
  }
  // A week's Round-up in News (any week), and the homepage's Latest on the ladder (the last 7 days, rolling), told
  // the same way: the headline, the numbers as blocks, the moments, the badges, the movers and the new players.
  // link: one at the foot.
  function ruBody(ru, link = '') {
    const inner = `<span class="hm-k">${ru.kick || (ru.rolling ? 'The last 7 days' : 'The week')}</span>
      <h3>${ru.headHtml || (ru.rolling ? 'Quiet days <em>on court</em>' : 'A quiet week <em>on court</em>')}</h3><p>${ru.subHtml || (ru.rolling ? 'No ladder results in the last 7 days.' : 'No ladder results that week.')}</p>`;
    const teaser = ru.heroHref ? `<a class="hm-ru" href="${ru.heroHref}">${inner}</a>` : `<div class="hm-ru">${inner}</div>`;
    // On a break the numbers are the break's own, if any: not "0 matches played".
    const nums = (ru.quiet ? ru.quiet.tiles : ru.res.length || ru.fresh.length) ? `<div class="rup-nums hm-tiles">${ru.nums}</div>` : '';
    const foot = ru.fresh.length || link ? `<div class="rup-foot">${ru.fresh.length ? `<span class="rup-new">👋 Welcome ${ru.fresh.map(k => { const by = P(k).invitedBy; return by && D.players[by] ? ru.L(k).replace(/<\/a>$/, ` <small>· invited by ${esc(P(by).name)}</small></a>`) : ru.L(k); }).join('')}</span>` : ''}
      ${link ? `<span class="rup-links">${link}</span>` : ''}</div>` : '';
    return `${teaser}${nums}<div class="rup hm-rest">${ru.momentsHtml}${ru.unlocked}${ru.movers ? `<div class="rup-row one">${ru.movers}</div>` : ''}${foot}</div>`;
  }
  // The week's Round-up in parts (ruBody puts them together); rolling: the last 7 days instead, for the homepage.
  function roundup(arg, medals = 4, rolling = false) {
    const N = k => esc(P(k).name), L = k => `<a href="#/p/${k}">${N(k)}</a>`;
    const wk = rolling ? Roundup.recent(D) : Roundup.week(D, arg), { end, from, current, all, res, fresh } = wk;
    const first = all.length ? all[0].date : D.today;
    const read = m => {
      const x = m.type === 'forfeit' ? null : readScore(m.score), sets = x ? x.sets : [];
      const tb = String(m.score || '').match(/\[(\d+)-(\d+)\]/);
      return { sets, tb, decider: sets.length >= 3 || !!tb, gap: sets.reduce((t, s) => t + (s.mtb ? 0 : Math.abs(s.w - s.l)), 0), games: sets.reduce((t, s) => t + setGames(s)[0] + setGames(s)[1], 0), lost: sets.reduce((t, s) => t + setGames(s)[1], 0), wo: m.type === 'forfeit' };
    };
    const sc = m => `<span class="rup-sc">${esc(m.type === 'forfeit' ? 'walkover' : m.score || '')}</span>`;
    const used = new Set();

    // The headline: a new #1, else the biggest climb, else the highest place defended, else any result.
    let headHtml = '', subHtml = '', kick = '';
    const top = wk.top, heroText = top ? top.text : '';
    if (top) {
      const m = top.m;
      used.add(m);
      // The last words of the headline in yellow; the score in bold.
      const head = `${esc(top.words[0])} <em>${esc(top.words[1])}</em>`;
      const sub = esc(Roundup.sub(top, n => plural(n, 'place'))).replace(esc(m.type === 'forfeit' ? '\u0000' : m.score || '\u0000'), sc(m));
      headHtml = head; subHtml = sub; kick = `★ Headline · ${ruDay(m.date)}`;
    }

    // The week in numbers.
    const numList = [
      [res.length, res.length === 1 ? 'match played' : 'matches played', true],
      [res.filter(m => read(m).decider).length, 'went the distance'],
      [wk.climbed, 'places climbed'],
      [res.reduce((t, m) => t + read(m).games, 0), 'games played'],
      [fresh.length, fresh.length === 1 ? 'new player' : 'new players'],
    ].filter(([n, , keep]) => n || keep).slice(0, 4); // four at most: one row of blocks
    const quiet = top ? null : Roundup.quiet(D, wk, rolling);
    if (quiet) {
      headHtml = `${esc(quiet.words[0])} <em>${esc(quiet.words[1])}</em>`; subHtml = esc(quiet.sub); kick = esc(quiet.kick);
    }
    const nums = (quiet && quiet.tiles || numList).map(([n, label]) => `<div><b>${n}</b><span>${label}</span></div>`).join('');

    // Moments, each from a match not already told.
    const moments = [];
    const free = list => list.filter(m => !used.has(m));
    const upset = free(res).filter(m => m.wRank && m.lRank && m.wRank - m.lRank >= 2).sort((a, b) => (b.wRank - b.lRank) - (a.wRank - a.lRank))[0];
    if (upset) {
      used.add(upset);
      moments.push(['upset', '⚡', 'Upset', `${N(upset.w)} stuns #${upset.lRank}`, `From #${upset.wRank}, beat ${L(upset.l)} ${sc(upset)}`, `Was ${upset.wRank - upset.lRank} places below · ${ruDay(upset.date)}`, `#/p/${upset.w}`]);
    }
    // The thriller: one that went to a decider first, then the closest sets (the games between them, added up over
    // the sets; a match tie-break isn't counted), then the most games, then the newest.
    const thrill = free(res).map(m => ({ m, x: read(m) })).filter(o => o.x.decider || o.x.sets.some(s => (s.w === 7 && s.l === 6) || (s.w === 6 && s.l === 7)))
      .sort((a, b) => (b.x.decider ? 1 : 0) - (a.x.decider ? 1 : 0) || a.x.gap - b.x.gap || b.x.games - a.x.games || b.m.date.localeCompare(a.m.date))[0];
    if (thrill) {
      const { m, x } = thrill;
      used.add(m);
      moments.push(['thriller', '🔥', 'Thriller', `${N(m.w)} hangs on`, `Beat ${L(m.l)} ${sc(m)}`, `${x.tb ? 'Match tie-break' : x.decider ? `Three sets, ${x.games} games` : 'A tie-break set'} · ${ruDay(m.date)}`, `#/p/${m.w}`]);
    }
    const rout = free(res).map(m => ({ m, x: read(m) })).filter(o => !o.x.wo && o.x.sets.length >= 2 && o.x.lost <= 4).sort((a, b) => a.x.lost - b.x.lost)[0];
    if (rout) {
      const { m, x } = rout;
      used.add(m);
      moments.push(['rout', '💥', 'Statement win', x.lost ? `${N(m.w)} drops ${plural(x.lost, 'game')}` : `${N(m.w)} drops no games`, `${sc(m)} over ${L(m.l)}${m.moved ? `, up to #${landed(m)}` : ''}`, ruDay(m.date), `#/p/${m.w}`]);
    }
    // Runs of wins: each player's results in order, up to the week's end.
    const runs = {};
    for (const m of all.filter(x => x.date <= end && x.type !== 'forfeit')) {
      const w = runs[m.w] || (runs[m.w] = { n: 0, since: '' }), l = runs[m.l] || (runs[m.l] = { n: 0, since: '' });
      if (m.date >= from && l.n >= 3) l.ended = { n: l.n, m };
      w.since = w.n ? w.since : m.date; w.n++; w.last = m;
      l.n = 0;
    }
    const roll = Object.entries(runs).filter(([, x]) => x.n >= 3 && x.last.date >= from).sort((a, b) => b[1].n - a[1].n)[0];
    if (roll) {
      const [k, x] = roll;
      moments.push(['fire', '📈', 'On a roll', `${N(k)}: ${x.n} in a row`, `Latest: ${sc(x.last)} over ${L(x.last.l)}`, `Unbeaten since ${ruDay(x.since)}`, `#/p/${k}`]);
    }
    const snap = Object.entries(runs).filter(([, x]) => x.ended && !used.has(x.ended.m)).sort((a, b) => b[1].ended.n - a[1].ended.n)[0];
    if (snap && moments.length < 4) {
      const [k, x] = snap, m = x.ended.m;
      used.add(m);
      moments.push(['snap', '✂️', 'Run ended', `${N(m.w)} ends the run`, `${L(k)} had won ${x.ended.n} in a row`, `${sc(m)} · ${ruDay(m.date)}`, `#/p/${m.w}`]);
    }
    const momentsHtml = moments.length ? `<div class="rup-moments">${moments.slice(0, 4).map(([cls, ico, tag, big, line, meta, href]) =>
      `<div class="rup-m ${cls}"><span class="ico" aria-hidden="true">${ico}</span><span class="tag">${tag}</span><a class="big" href="${href}">${big}</a><span class="line">${line}</span><span class="meta">${meta}</span></div>`).join('')}</div>` : '';

    // Badges unlocked this week: the rarest few (Masters or Grand Slam, or held by 3 players or fewer): three on the
    // Round-up page, four in two columns on the homepage.
    let unlocked = '';
    if (D.badges) {
      const earned = Object.keys(D.players).flatMap(k => (P(k).badges || []).map(b => ({ k, b })));
      const firstOf = {};
      for (const { b } of earned) if (b.date && (!firstOf[b.id] || b.date < firstOf[b.id])) firstOf[b.id] = b.date;
      const week = earned.filter(({ b }) => b.date && b.date >= from && b.date <= end);
      const tier = b => TIER_ORDER.indexOf(b.tier);
      const rare = week.filter(({ b }) => tier(b) >= 3 || b.holders <= 3)
        .sort((a, b) => tier(b.b) - tier(a.b) || a.b.holders - b.b.holders || (firstOf[a.b.id] === a.b.date ? -1 : 0) - (firstOf[b.b.id] === b.b.date ? -1 : 0));
      // One medal per badge: players who earned the same one this week (often in the same match) share it.
      const byBadge = new Map();
      for (const { k, b } of rare) (byBadge.get(b.id) || byBadge.set(b.id, { b, ks: [] }).get(b.id)).ks.push(k);
      const shown = [...byBadge.values()].slice(0, medals), more = week.length - shown.reduce((t, g) => t + g.ks.length, 0);
      const rarity = ({ b, ks }) => b.holders <= 1 ? 'The only player with it' : b.holders === ks.length ? `The only ${b.holders} with it`
        : firstOf[b.id] === b.date ? `The first ${ks.length > 1 ? `${ks.length} of ${b.holders}` : `of ${b.holders}`} to earn it` : `${b.holders} players have it`;
      if (shown.length) unlocked = `<section class="rup-unl"><div class="rup-unl-head"><span class="rup-kick">🏅 Unlocked ${rolling ? 'in the last 7 days' : 'that week'}</span>${more > 0 ? `<span class="rup-unl-more">+ ${plural(more, 'more badge')} earned</span>` : ''}</div>
        <div class="rup-unl-row">${shown.map(g => `<a class="rup-unl-it" href="#/p/${g.ks[0]}"><span class="rup-md">${medal(g.b, 76, { centre: true })}</span>
          <span class="rup-unl-tx"><span class="tier t-${esc(g.b.tier)}">${esc(TIER[g.b.tier] ? TIER[g.b.tier].label : '')}</span><span class="nm">${esc(g.b.name)}</span><span class="who">${andList(g.ks.map(N))}</span>
          <span class="rar">${rarity(g)}</span></span></a>`).join('')}</div></section>`;
    }

    // Movers: the week's biggest rises and falls, from their own matches only (roundup.js).
    const moves = wk.moves;
    const ups = moves.filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.rank - b.rank).slice(0, 3);
    const downs = moves.filter(x => x.n < 0).sort((a, b) => a.n - b.n || a.rank - b.rank).slice(0, 3);
    const most = Math.max(1, ...moves.map(x => Math.abs(x.n)));
    // Under a mover's name, his whole week when it differs from his own matches (someone climbing past, a new
    // player above, a break): "Up 3 on the week".
    const weekNote = x => x.week === null || x.week === x.n ? '' : `<span class="rup-wkn">${x.week > 0 ? `Up ${x.week}` : x.week < 0 ? `Down ${-x.week}` : 'Level'} ${rolling ? 'over the 7 days' : 'on the week'}</span>`;
    const mover = x => `<li class="${x.n > 0 ? 'up' : 'dn'}"><span class="t">${x.n > 0 ? '▲' : '▼'}${Math.abs(x.n)}</span><span class="n"><span class="bar" style="width:${Math.round(12 + 60 * Math.abs(x.n) / most)}px"></span><span>${L(x.k)} <small>#${x.rank}</small>${weekNote(x)}</span></span></li>`;
    const movers = ups.length || downs.length ? `<div class="rup-box"><h4 class="rup-h">Movers</h4><ul class="rup-mv">${ups.map(mover).join('')}${downs.map(mover).join('')}</ul></div>` : '';

    return { end, from, current, rolling, res, fresh, first, heroText, heroHref: top ? `#/p/${top.m.w}` : '', headHtml, subHtml, kick, quiet, numList, nums, momentsHtml, unlocked, movers, L };
  }
  // Next up, on the homepage (not part of the Round-up, which is of a week gone by): the feature match, else the
  // next dated one, with a countdown, and what else is coming.
  function nextUp() {
    const N = k => esc(P(k).name);
    let next = '';
    {
      const soon = everyFx().filter(f => f.status === 'confirmed' && !isMoving(f) && f.matchDate && f.matchDate >= D.today && f.matchDate <= Ladder.addDays(D.today, 7) && courtState(f) !== 'done')
        .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || (niceTime(a.time) || '99').localeCompare(niceTime(b.time) || '99'));
      const ft = featureMatch() || soon[0];
      const arranging = D.fixtures.filter(f => ['requested', 'finalising'].includes(f.status) || (f.status === 'confirmed' && isMoving(f))).length;
      if (ft) {
        const c = P(ft.challenger), d = P(ft.defender), title = isTitle(ft);
        const met = D.matches.some(m => (m.w === ft.challenger && m.l === ft.defender) || (m.w === ft.defender && m.l === ft.challenger));
        const days = ft.matchDate ? Ladder.daysBetween(D.today, ft.matchDate) : null;
        const cd = days === null ? 'Date to be confirmed' : courtState(ft) === 'live' ? 'On court now' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
        const others = soon.filter(f => f !== ft);
        const also = [others.length ? `Also coming up: ${others.slice(0, 3).map(f => `${N(f.challenger)} v ${N(f.defender)}`).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}` : '', arranging ? `${plural(arranging, 'challenge')} being arranged` : ''].filter(Boolean).join(' · ');
        next = `<a class="rup-next" href="#/fixtures/${encodeURIComponent(ft.id)}"><span class="rup-kick">${title ? 'Title match' : featureMatch() === ft ? 'Feature match' : 'The next match'}</span>
          <div class="vs">${met ? 'The rematch: ' : ''}<span class="vs-p">${esc(c.name)} <small>#${c.rank || '–'}</small></span> <span class="vs-p"><span class="vs-v">v</span> ${esc(d.name)} <small>#${d.rank || '–'}</small></span></div>
          <div class="when">${[ft.outside ? esc(ft.event || ft.label) : '', ft.matchDate ? ruDay(ft.matchDate) : '', ft.time ? esc(niceTime(ft.time)) : '', ft.venue ? esc(ft.venue) : ''].filter(Boolean).join(' · ')}</div>
          <span class="cd">${cd}</span>${also ? `<p class="also">${also}</p>` : ''}</a>`;
      }
    }

    return next;
  }
  // News: #/news is every article, newest first, by week, with a pick of any week's Round-up; #/news/a/<id> is one
  // article on its own page; #/news/<week's Sunday> is that week's Round-up (any day in it goes to its Sunday).
  function newsRoute(r) {
    if (r.arg === 'a') return articlePage(r);
    if (!/^\d{4}-\d\d-\d\d$/.test(r.arg || '')) return newsPage(r);
    // A week goes by its Sunday (any day in it goes there); a week not begun yet, to the latest Round-up.
    const sun = Roundup.sundayOf(r.arg), to = sun > Roundup.sundayOf(D.today) ? Roundup.latestEnd(D.today) : sun;
    if (to !== r.arg) { location.replace(`#/news/${to}`); return; }
    roundupPage(r);
  }
  // The weeks there's a Round-up of, newest first: [Sunday, its dates, its headline].
  function roundupWeeks() {
    const out = [], latest = Roundup.week(D, '').end;
    const all = D.matches.filter(m => m.counts), first = all.length ? all.reduce((a, m) => m.date < a ? m.date : a, all[0].date) : latest;
    for (let end = latest; (end >= first || !out.length) && out.length < 520; end = Ladder.addDays(end, -7)) {
      const wk = Roundup.week(D, end), q = wk.top ? null : Roundup.quiet(D, wk);
      out.push([end, ruRange(wk.from, end), wk.top ? wk.top.text : q ? q.words.join(' ') : 'A quiet week on court']);
    }
    return out;
  }
  // The weeks of News, newest first, for the week picker: every week with a Round-up or an article, each
  // { end: its Sunday, head: its Round-up's headline ('' for the week under way, whose Round-up isn't out), n: its
  // articles }.
  function newsWeeks() {
    const map = new Map(roundupWeeks().map(([end, , head]) => [end, { end, head, n: 0 }]));
    for (const a of allArticles()) {
      const end = Roundup.sundayOf(a.date);
      (map.get(end) || map.set(end, { end, head: '', n: 0 }).get(end)).n++;
    }
    return [...map.values()].sort((a, b) => b.end.localeCompare(a.end));
  }
  // A week in short, for the Round-ups list: "16–22 Nov", "30 Nov – 6 Dec".
  function shortRange(end) {
    const a = dt(Ladder.addDays(end, -6)), b = dt(end), m = d => RU_MONTHS[d.getUTCMonth()].slice(0, 3);
    return m(a) === m(b) ? `${a.getUTCDate()}–${b.getUTCDate()} ${m(b)}` : `${a.getUTCDate()} ${m(a)} – ${b.getUTCDate()} ${m(b)}`;
  }
  // The weeks of the News page: "This week", "Last week", else the dates (Monday to Sunday).
  const newsWeek = mon => mon === Ladder.weekOf(D.today) ? 'This week' : mon === Ladder.addDays(Ladder.weekOf(D.today), -7) ? 'Last week' : ruRange(mon, Ladder.addDays(mon, 6));
  const NEWS_KINDS = [['', 'All'], ['Match report', 'Match reports'], ['Feature', 'Features'], ['News', 'News'], ['Announcement', 'Announcements']];
  let newsKind = '';
  function newsPage() {
    const all = allArticles().slice().sort((a, b) => b.date.localeCompare(a.date));
    const kinds = NEWS_KINDS.filter(([k]) => !k || all.some(a => (a.kind || 'News') === k));
    if (!kinds.some(([k]) => k === newsKind)) newsKind = '';
    // The last four weeks (this one and the three before); older ones are a pick of the week away.
    const since = Ladder.addDays(Ladder.weekOf(D.today), -21);
    const list = all.filter(a => (!newsKind || (a.kind || 'News') === newsKind) && a.date >= since);
    // Grouped by week, the newest article first and bigger.
    const groups = [];
    for (const a of list) {
      const mon = Ladder.weekOf(a.date), g = groups[groups.length - 1];
      if (g && g.mon === mon) g.arts.push(a); else groups.push({ mon, arts: [a] });
    }
    const weeks = groups.map((g, i) => `<section class="nws-wk"><div class="nws-wk-hd"><h3>${newsWeek(g.mon)}</h3>${newsWeek(g.mon).includes('week') ? `<span>${ruRange(g.mon, Ladder.addDays(g.mon, 6))}</span>` : ''}</div>
      ${g.arts.map((a, j) => artCard(a, i === 0 && j === 0 ? ' nws-lead' : '')).join('')}</section>`).join('');
    const wks = newsWeeks(), older = wks.some(w => w.end < Ladder.addDays(since, 6));
    // The kinds, and a pick of any week: its Round-up and its articles.
    const pick = wks.length ? weekMenu(wks, '', 'Pick a week') : '';
    const chips = kinds.length > 2 ? `<div class="nws-chips" role="group" aria-label="Show">${kinds.map(([k, label]) => `<button type="button" class="${k === newsKind ? 'on' : ''}" data-nws-kind="${esc(k)}" aria-pressed="${k === newsKind}">${label}</button>`).join('')}</div>` : '';
    const bar = chips || pick ? `<div class="nws-bar">${chips}${pick ? `<div class="nws-pick">${pick}</div>` : ''}</div>` : '';
    const more = older ? `<p class="nws-older">Older news and Round-ups: <b>pick a week</b>.</p>` : '';
    const body = `<div class="nws">${bar}${weeks || '<p class="empty">No news in the last four weeks.</p>'}${more}</div>`;
    // On a wide screen, every week's Round-up down the right, like the ladder beside the homepage's news (it keeps
    // its place as the page scrolls); on a phone, the pick above the articles instead.
    const side = wks.length ? `<aside class="panel hm-lad nws-side"><div class="hm-hd"><h2>Weeks</h2></div>
      ${weekList(wks, '')}</aside>` : '';
    main.innerHTML = `<div class="hm nws-split"><div class="hm-main">${panel({ title: 'News', big: 'News', quiet: true, body })}</div>${side}</div>`;
  }
  // Every week's Round-up as a list, each its dates and headline, the one showing marked.
  // Every week as a list, each its dates, its Round-up's headline and its articles, the one showing marked.
  const weekList = (weeks, on) => `<ol class="nws-rl">${weeks.map(({ end, head, n }) => `<li><a href="#/news/${end}"${end === on ? ' class="on" aria-current="page"' : ''}><span class="d">${end === Roundup.sundayOf(D.today) ? 'This week · ' : ''}${shortRange(end)}</span><span class="h${head ? '' : ' soon'}">${esc(head || 'Round-up out on Sunday night')}</span>${n ? `<span class="c">${plural(n, 'article')}</span>` : ''}</a></li>`).join('')}</ol>`;
  // The same list as a menu that drops down from a button (styled like the list, not the phone's own picker).
  const weekMenu = (weeks, on, label) => `<details class="wkdd"><summary><span>${label}</span><span class="wkdd-c" aria-hidden="true"></span></summary><div class="wkdd-pop">${weekList(weeks, on)}</div></details>`;
  // A menu closes when you tap anywhere else, or press Escape.
  document.addEventListener('click', e => { for (const d of document.querySelectorAll('.wkdd[open]')) if (!d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') for (const d of document.querySelectorAll('.wkdd[open]')) { d.open = false; d.querySelector('summary').focus(); } });
  main.addEventListener('click', e => {
    const b = e.target.closest('[data-nws-kind]');
    if (!b) return;
    newsKind = b.dataset.nwsKind;
    newsPage();
  });
  // One article on its own page: the whole of it, a WhatsApp share, and the other news of its week (else the newest).
  function articlePage(r) {
    const all = allArticles(), a = all.find(x => x.id === r.arg2);
    if (!a) { main.innerHTML = panel({ title: 'News', big: 'News', quiet: true, body: `<p class="empty">That article isn't here any more. <a href="#/news">All the news →</a></p>` }); return; }
    const share = `📰 ${a.title}\n${location.origin}/${artHref(a)}`;
    const mon = Ladder.weekOf(a.date);
    let more = all.filter(x => x !== a && Ladder.weekOf(x.date) === mon), moreH = newsWeek(mon) === 'This week' ? 'Also this week' : 'Also that week';
    if (!more.length) { more = all.filter(x => x !== a).sort((x, y) => y.date.localeCompare(x.date)); moreH = 'More news'; }
    const body = `<div class="story-page"><a class="story-back" href="#/news">← News</a>${articleHtml(a)}
      ${rxRow(a)}<div class="story-tools"><a class="btn ghost" data-tap="share-article" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(share)}">Share in WhatsApp</a>${a.match ? `<a class="btn ghost" href="#/results/m/${encodeURIComponent(a.match)}">The match →</a>` : ''}${artFeature(a) && D.players[a.player] ? `<a class="btn ghost" href="#/p/${esc(encodeURIComponent(a.player))}">${esc(ftFirst(a.player))}’s profile →</a>` : ''}</div>
<i class="read-end" aria-hidden="true"></i>
      ${more.length ? `<section class="story-more"><h3>${moreH}</h3>${more.slice(0, 3).map(x => artCard(x)).join('')}</section>` : ''}</div>`;
    main.innerHTML = panel({ title: 'News', big: 'News', quiet: true, body });
    countArticle(a.id, main.querySelector('.story-page .read-end'));
  }
  // A week's Round-up in News: the same as the homepage's, with the week's dates to step through or pick, and a
  // WhatsApp share; every week's Round-up down the right on a wide screen, like the News page.
  function roundupPage(r) {
    const end = r.arg, now = end > Roundup.latestEnd(D.today), from = Ladder.addDays(end, -6);
    const ru = now ? null : roundup(end);
    const share = ru && `🎾 ${ru.heroText ? `${ru.heroText}: ` : ''}the week on the ${D.settings.ladderName}\n${location.origin}/s/n${ru.current ? '' : `/${end}`}`;
    const prev = Ladder.addDays(end, -7), later = Ladder.addDays(end, 7);
    const arrows = (to, label, on, glyph) => on ? `<a class="arr" href="${to}" aria-label="${label}">${glyph}</a>` : `<span class="arr off" aria-hidden="true">${glyph}</span>`;
    const weeks = (wks => wks.some(w => w.end === end) ? wks : wks.concat([{ end, head: '', n: 0 }]).sort((x, y) => y.end.localeCompare(x.end)))(newsWeeks());
    const oldest = weeks[weeks.length - 1].end;
    // The week under way: no Round-up yet.
    const soon = `<div class="hm-ru rup-soon"><span class="hm-k">The Round-up</span><h3>Out on <em>Sunday night</em></h3><p>This week’s Round-up comes out after 10pm on Sunday. Until then, <a href="#/">Latest on the ladder</a> on the homepage has the last 7 days.</p></div>`;
    // The week's articles, under its Round-up.
    const arts = allArticles().filter(a => Roundup.sundayOf(a.date) === end).sort((a, b) => b.date.localeCompare(a.date));
    const news = arts.length ? `<section class="nws-wk nws-wkarts"><div class="nws-wk-hd"><h3>${now ? 'This' : 'That'} week’s news</h3><span>${plural(arts.length, 'article')}</span></div>
      ${arts.map(a => artCard(a)).join('')}</section>` : '';
    const body = `<a class="story-back" href="#/news">← News</a>
      <div class="rup-week">
        ${arrows(`#/news/${prev}`, 'The week before', prev >= oldest, '‹')}
        <div class="rup-wk"><span class="lbl">Week · </span>${weekMenu(weeks, end, ruRange(from, end))}</div>
        ${arrows(`#/news/${later}`, 'The week after', later <= Roundup.sundayOf(D.today), '›')}
        ${share ? `<a class="btn ghost rup-share" data-tap="share-roundup" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(share)}">Share in WhatsApp</a>` : ''}
      </div>${ru ? ruBody(ru) : soon}<i class="read-end" aria-hidden="true"></i>${news}`;
    const side = `<aside class="panel hm-lad nws-side"><div class="hm-hd"><h2>Weeks</h2></div>
      ${weekList(weeks, end)}</aside>`;
    main.innerHTML = `<div class="hm nws-split"><div class="hm-main">${panel({ title: now ? 'This week' : 'Round-up', big: now ? 'This week' : 'Round-up', quiet: true, body })}</div>${side}</div>`;
    if (ru) countArticle(`ru-${end}`, main.querySelector('.hm-main .read-end'));
  }
  function guidePage(r) {
    if (r && r.arg === 'videos') return videosPage(r);
    // Activate your profile starts folded, open from the ladder's "Why?" or if it was open before a re-render
    // (picking yourself in it).
    const was = $('#g-activate');
    const open = (r && r.arg === 'activate') || !!(was && was.open);
    main.innerHTML = panel({ title: 'Guide', big: 'Guide', quiet: true, body: window.Pages.guide(D.settings, { online: D.online, action: activateAction(), open, activated: !!myPage() }) });
    // #/guide/activate (the ladder's "Why?"): straight to that part.
    if (r && r.arg === 'activate') { const el = $('#g-activate'); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' })); } // after render() puts the page at its top
  }
  // How-to videos: short phone walkthroughs of the site (videos drawn by drafts/howto/build.py from real screens).
  // #/guide/videos lists them; #/guide/videos/<id> opens one, with the phone's own player (pause, seek, full screen).
  const VIDEOS = [
    { id: 'activate', title: 'Activating your ladder page', len: '1 min', src: 'howto-activate.mp4?v=1', poster: 'howto-activate-poster.webp?v=1',
      desc: 'Pieter picks his name, asks the Ladder Director for his link on WhatsApp and opens it, then a look round his page: Challenges, Profile and Edit profile.' },
    { id: 'challenge', title: 'Making a challenge', len: '1½ min', src: 'howto-challenge.mp4?v=2', poster: 'howto-challenge-poster.webp?v=5',
      desc: 'Daniel challenges Greg: checking the weather, offering times and the tiebreak, the WhatsApp messages, and Greg picking a time.' },
    { id: 'result', title: 'Entering a result', len: '1 min', src: 'howto-result.mp4?v=2', poster: 'howto-result-poster.webp?v=3',
      desc: 'After the match: the winner types the score and picks the balls used, Greg confirms it on his page, and the ladder moves.' },
  ];
  function videosPage(r) {
    const i = VIDEOS.findIndex(x => x.id === r.arg2), v = VIDEOS[i];
    if (!v) {
      main.innerHTML = panel({ kicker: '<a href="#/guide">Guide</a>', title: 'How-to videos', body: `<div class="vids">
        <p class="vid-intro">Short walkthroughs of the site on a phone. Pick one to watch.</p>
        <ul class="vid-list">${VIDEOS.map(x => `<li><a class="vid-pick" href="#/guide/videos/${x.id}">
          <span class="vid-t">${esc(x.title)}</span><span class="vid-len">${esc(x.len)}</span><span class="vid-d">${esc(x.desc)}</span><span class="vid-go">▶ Watch</span></a></li>`).join('')}</ul></div>` });
      return;
    }
    const next = VIDEOS[i + 1];
    main.innerHTML = panel({ kicker: '<a href="#/guide">Guide</a> · <a href="#/guide/videos">How-to videos</a>', title: esc(v.title), body: `<div class="vids">
      <a class="vid-back" href="#/guide/videos">← All videos</a>
      <p class="vid-intro">${esc(v.desc)}</p>
      <figure class="vid-player">
        <video controls playsinline preload="metadata" poster="${esc(v.poster)}" width="420" height="900"><source src="${esc(v.src)}" type="video/mp4"></video>
        <figcaption>About ${esc(v.len)}. Pause, or drag along the bar to go back or skip ahead.</figcaption>
      </figure>
      ${next ? `<a class="vid-next" href="#/guide/videos/${next.id}">Next: ${esc(next.title)} →</a>` : ''}</div>` });
    // Once it plays, bring all of it (and its controls) into view.
    const vid = $('.vid-player video');
    vid.addEventListener('play', () => { const r = vid.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight) vid.scrollIntoView({ block: 'end', behavior: 'smooth' }); });
    countVideo(vid, v.id);
  }
  function howPage() {
    main.innerHTML = panel({ kicker: '<a href="#/guide">Guide</a>', title: 'How it works', body: window.Pages.howPictures(D.settings) });
    climb($('#climb'));
  }
  // The format: the picture plays who's in range, the challenge, the win (the names slide) and a defended place, and
  // beside it the tips take turns, each on its own clock (slower: they're for reading). Neither plays for anyone
  // who has asked for less motion: they see the first picture and every tip.
  function climb(box) {
    if (!box) return;
    const r = +box.dataset.range, names = [...box.querySelectorAll('.cl-n')], caps = [...box.querySelectorAll('.climb-caps li')];
    const ROW = 44, bracket = box.querySelector('.climb-bracket');
    // Where each name (0 Sam … 5 Tom) sits at each step: after the win, You (4) takes #6 and Lee, Max, Ben drop one.
    const order = [[0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [0, 2, 3, 4, 1, 5], [0, 1, 2, 3, 4, 5]];
    const show = n => {
      names.forEach((el, i) => {
        el.style.transform = `translateY(${order[n][i] * ROW}px)`;
        el.classList.toggle('target', i === 1 && n >= 1);
        el.classList.toggle('vs', i === 4 && n === 1);
        el.classList.toggle('won', (i === 4 && n === 2) || (i === 1 && n === 3));
        el.classList.toggle('down', [1, 2, 3].includes(i) && n === 2);
      });
      bracket.style.transform = `translateY(${(4 - r) * ROW}px)`; bracket.style.height = `${r * ROW}px`;
      bracket.classList.toggle('on', n === 0);
    };
    const tip = n => caps.forEach((c, i) => c.classList.toggle('on', i === n));
    show(0);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { box.classList.add('still'); return; }
    tip(0);
    let pic = 0, cap = 0;
    const every = (ms, fn) => { const t = setInterval(() => { if (!document.contains(box)) clearInterval(t); else fn(); }, ms); };
    every(3000, () => show(pic = (pic + 1) % order.length));
    every(5500, () => tip(cap = (cap + 1) % caps.length));
  }
  // A long page in folds: each heading opens its own section, showing its first line until it's opened. The
  // Director's pages and the rules all fold the same way; "Open all" is there for reading straight through.
  function sectionise(art) {
    if (!art) return;
    let cur = null;
    for (const el of [...art.children]) {
      if (el.tagName === 'H3') {
        cur = document.createElement('details'); cur.className = 'sec';
        const sum = document.createElement('summary');
        el.replaceWith(cur); sum.appendChild(el); cur.appendChild(sum);
      } else if (cur) cur.appendChild(el);
    }
    const secs = [...art.querySelectorAll(':scope > details.sec')];
    if (secs.length < 2) { secs.forEach(d => { d.open = true; }); return; }
    for (const d of secs) {
      const first = [...d.children].find(x => x.tagName !== 'SUMMARY');
      const text = first ? first.textContent.replace(/\s+/g, ' ').trim() : '';
      if (!text) continue;
      const cut = text.length > 120 ? `${text.slice(0, 120).replace(/\s+\S*$/, '')}…` : text;
      d.querySelector('summary').insertAdjacentHTML('beforeend', `<span class="sec-peek">${esc(cut)}</span>`);
    }
    const bar = document.createElement('p'); bar.className = 'sec-all';
    bar.innerHTML = '<button type="button" class="linkish">Open all</button>';
    secs[0].before(bar);
    bar.firstChild.addEventListener('click', () => {
      const open = !secs.every(d => d.open);
      secs.forEach(d => { d.open = open; });
      bar.firstChild.textContent = open ? 'Close all' : 'Open all';
    });
  }
  // Open the section holding an id (a rules link like #/rules/seeding), and bring it into view.
  function openSection(id, smooth) {
    const el = document.getElementById(id);
    if (!el) return;
    const d = el.closest('details'); if (d) d.open = true;
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }

  // ---------- ask about the rules ----------
  // A question box at the top of the Rules page, answered on the server from the official
  // rules (by Google's Gemini, when the site has a key for it). The answer says which sections it comes from;
  // when the rules don't cover the question, the player is offered the Director on WhatsApp instead.
  // Under each answer: did it help? Yes, Partly or No, and for the last two what was wrong. It goes with the question
  // to the Site stats tab, never who asked. Drawn here, not emoji, as some computers' browsers show none.
  let lastAsk = null; // the last question { q } with its answer or err, and what they said of it (help, why): kept while moving between pages
  const HELP_IC = {
    yes: '<svg class="qx-i qx-yes" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8"/><path d="M6.3 10.3l2.5 2.5 4.9-5.2"/></svg>',
    part: '<svg class="qx-i qx-part" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="8"/><path d="M10 2a8 8 0 0 0 0 16z" fill="currentColor" stroke="none"/></svg>',
    no: '<svg class="qx-i qx-no" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M7.2 7.2l5.6 5.6M12.8 7.2l-5.6 5.6"/></svg>',
    none: '<svg class="qx-i qx-none" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 3"><circle cx="10" cy="10" r="8"/></svg>',
  };
  const HELP_L = { yes: 'Yes', part: 'Partly', no: 'No' };
  const WHY_L = { missed: 'Didn’t answer my question', unclear: 'Hard to follow', wrong: 'Looks wrong' };
  function askHtml(x) {
    const toFin = `<a class="btn ghost small-btn" data-ask-wa target="_blank" rel="noopener" href="${wa(`Hi ${first()}, a question about the ladder rules: ${x.q}`)}">Ask ${esc(first())} on WhatsApp</a>`;
    if (x.err) return `<div class="ask-a"><p class="ask-err">${esc(x.err)}</p><p>${toFin}</p></div>`;
    const from = x.sections && x.sections.length ? `<p class="ask-from">From the rules: ${x.sections.map(s => `<a href="#/rules/${esc(s.id)}">${esc(s.title)}</a>`).join(' · ')}</p>` : '';
    const unsure = x.help === 'part' || x.help === 'no';
    const help = !x.id ? '' : `<div class="qx-help" role="group" aria-label="Did this answer help?"><span>Did this answer help?</span>${Object.entries(HELP_L).map(([k, l]) => `<button type="button" class="qx-b ${k}" data-help="${k}" aria-pressed="${x.help === k}">${HELP_IC[k]}${l}</button>`).join('')}</div>
      <div class="qx-next" aria-live="polite">${x.lost ? '<p class="ask-err">That didn’t go through. Check your connection and tap again.</p>' : x.help === 'yes' ? '<p>Thanks, good to know.</p>'
        : unsure ? `<p>Thanks. ${x.why ? 'That helps us fix it.' : 'What was the problem? <span class="muted">(optional)</span>'}</p><div class="qx-why">${Object.entries(WHY_L).map(([k, l]) => `<button type="button" data-why="${k}" aria-pressed="${x.why === k}">${l}</button>`).join('')}</div>` : ''}</div>`;
    // The Director on WhatsApp: when the rules don't cover it, or it didn't fully help.
    return `<div class="ask-a"><p>${esc(x.answer)}</p>${from}${x.covered ? '' : `<p>${toFin}</p>`}${help}${x.covered && (unsure || !x.id) ? `<p class="qx-fin">${toFin}</p>` : ''}${x.own ? '<p class="ask-from">This browser has had the admin page open, so your questions and taps aren’t saved.</p>' : ''}</div>`;
  }
  const askSay = body => fetch('/api/ask/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
  document.addEventListener('click', async e => {
    const x = lastAsk, el = e.target.closest && e.target.closest('#ask-out [data-help], #ask-out [data-why], #ask-out [data-ask-wa]');
    if (!el || !x || !x.id) return;
    if ('askWa' in el.dataset) { if (!x.own) askSay({ id: x.id, wa: true }).catch(() => {}); return; }
    const was = { help: x.help, why: x.why }, key = el.dataset.help ? 'help' : 'why', val = el.dataset[key];
    if (x[key] === val && !x.lost) return;
    x[key] = val; x.lost = false;
    if (x.help === 'yes') x.why = '';
    const draw = focus => { const out = $('#ask-out'); if (!out || lastAsk !== x) return; out.innerHTML = askHtml(x); if (focus) out.querySelector(`[data-${key}="${val}"]`)?.focus({ preventScroll: true }); };
    draw(true);
    if (x.own) return;
    const ok = await askSay({ id: x.id, help: x.help, why: x.why }).then(r => r.ok).catch(() => false);
    if (!ok && x[key] === val) { Object.assign(x, was, { lost: true }); draw(); }
  });
  function addAskBox() {
    if (!D.ask) return;
    const art = main.querySelector('article');
    if (!art) return;
    const at = art.querySelector('.lede');
    (at || art).insertAdjacentHTML(at ? 'afterend' : 'afterbegin', `<form class="ask" id="ask-form">
      <label class="ask-label" for="ask-q">Ask about the rules</label>
      <div class="ask-row"><input id="ask-q" maxlength="300" autocomplete="off" placeholder="e.g. How long do I have to play a challenge?" value="${esc(lastAsk ? lastAsk.q : '')}"><button class="btn" type="submit">Ask</button></div>
      <div class="ask-out" id="ask-out" aria-live="polite">${lastAsk ? askHtml(lastAsk) : ''}</div>
      <p class="ask-note">Answered from the official rules by an AI assistant (Google Gemini). It can get things wrong: the rules and the Ladder Director have the final say. Questions are saved without your name, to help improve the rules. Please don't include personal details.</p>
    </form>`);
  }
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'ask-form') return;
    e.preventDefault();
    const input = $('#ask-q'), out = $('#ask-out'), btn = e.target.querySelector('button');
    const q = input.value.trim();
    if (q.length < 4) { out.innerHTML = '<p class="ask-err">Type a question first.</p>'; input.focus(); return; }
    btn.disabled = true; btn.textContent = 'Thinking…'; out.innerHTML = '';
    let x;
    try {
      const res = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, own: !!store.get('ladder-staff') }) });
      const a = await res.json().catch(() => ({}));
      if (!res.ok || !a.answer) throw new Error(a.error || "The rules assistant couldn't answer just now.");
      x = { q, ...a };
      if (store.get('ladder-staff')) Object.assign(x, { id: 'own', own: true }); // the Director's and the site admin's own try-outs: the buttons work, nothing is kept
    } catch (err) {
      x = { q, err: err instanceof TypeError ? 'No connection just now. Try again in a moment.' : err.message };
    }
    lastAsk = x;
    // They may have gone to another part of the rules meanwhile: the box there gets it.
    if ($('#ask-out')) $('#ask-out').innerHTML = askHtml(x);
    btn.disabled = false; btn.textContent = 'Ask';
  });
  // The rules as the server last read them from the Director's doc: the HTML, null when there's none (so the
  // built-in copy shows), or undefined while they're being fetched (fetched again whenever he updates them).
  let rulesDoc = { at: null, html: null, loading: false };
  function docRules() {
    if (!D.rulesAt) return null;
    if (rulesDoc.at === D.rulesAt) return rulesDoc.html;
    if (!rulesDoc.loading) {
      rulesDoc.loading = true;
      const at = D.rulesAt;
      fetch('/api/rules').then(x => x.ok ? x.json() : null).catch(() => null).then(j => {
        rulesDoc = { at, html: (j && j.html) || null, loading: false };
        const r = route();
        if (r.page === 'rules' && r.arg !== 'how-it-works') { render(false); if (r.arg) document.getElementById(r.arg)?.scrollIntoView(); }
      });
    }
    return undefined;
  }

  // ---------- the Director's admin page ----------

  // Four tabs, one per job: Checks (who's off the ladder, and anything in the sheet that breaks a rule), Players
  // (adding and editing them), Profiles (what's waiting for approval, and the players' profile links) and Updates
  // (when the site last read the sheet and the rules doc, and re-reading them).
  let updateNote = ''; // the last re-read's or save's result, shown once after the admin page redraws
  const deskKey = {
    get: () => { try { return sessionStorage.getItem('ladder-key') || ''; } catch { return ''; } },
    set: k => { try { if (k) sessionStorage.setItem('ladder-key', k); else sessionStorage.removeItem('ladder-key'); } catch { /* fine */ } if (k) store.set('ladder-staff', '1'); },
  };
  // Whose key unlocked it: 'owner' (the site admin) or 'director'.
  const deskRole = {
    get: () => { try { return sessionStorage.getItem('ladder-role') || ''; } catch { return ''; } },
    set: v => { try { if (v) sessionStorage.setItem('ladder-role', v); else sessionStorage.removeItem('ladder-role'); } catch { /* fine */ } },
  };
  // What's new on the site (news.js), newest first. This browser remembers the newest entry it has shown on the
  // Updates tab: anything above it is new, and the tab carries a dot until it's opened. A browser that has never
  // looked counts only the latest day's entries as new.
  const NEWS = (window.News || []).map(n => ({ ...n, id: `${n.date} ${n.title}` }));
  const newsSeen = {
    get: () => { try { return localStorage.getItem('ladder-news-seen') || ''; } catch { return ''; } },
    set: id => { try { localStorage.setItem('ladder-news-seen', id); } catch { /* fine */ } },
  };
  const unseenNews = () => {
    const at = NEWS.findIndex(n => n.id === newsSeen.get());
    return at >= 0 ? NEWS.slice(0, at) : NEWS.filter(n => NEWS.length && n.date === NEWS[0].date);
  };
  // Traffic: visitors a day for the last 30 days, the pages and profiles opened most, and which players open their
  // own page (their link). The site admin's tab on the admin page.
  const PAGE_NAMES = { home: 'Home', ladder: 'Ladder', fixtures: 'Fixtures', results: 'Results', stats: 'Stats', guide: 'Guide', news: 'Round-up', rules: 'Rules', about: 'Mission', rankings: 'Behind the rankings', join: 'Who can join', credits: 'Credits', feedback: 'Feedback', p: 'Player profiles', me: 'Players’ own pages', my: 'My ladder page, without the link', missing: 'A page that doesn’t exist' };
  // What was opened inside a page (Site stats), in words: a Stats table, a Rules section, a shared result.
  const pretty = k => { const w = String(k).replace(/-/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
  function subName(page, sub) {
    if (page === 'stats') {
      const g = GROUPS.find(x => x.key === sub || (x.cols || []).some(c => c.key === sub));
      const c = g && (g.cols || []).find(x => x.key === sub);
      return g ? (c && c.label !== g.label ? `${g.label} · ${c.label}` : g.label) : pretty(sub);
    }
    if (page === 'rules') {
      if (sub === 'how-it-works') return 'How it works';
      const m = rulesDoc.html && new RegExp(`id="${sub}"[^>]*>([^<]{1,80})<`).exec(rulesDoc.html);
      return m ? m[1].replace(/^\s*\d+\.\s*/, '').replace(/&amp;/g, '&') : pretty(sub);
    }
    return ({ 'results/match': 'A shared result', 'results/older': 'Older results (page 2 on)', 'fixtures/match': 'A shared match',
      'guide/videos': 'How-to videos', 'guide/activate': 'Activate your profile', 'join/more': 'Who it’s for and what it costs',
      'news/article': 'An article', 'news/week': 'A past Round-up', 'p/older': 'Older matches (page 2 on)' })[`${page}/${sub}`] || pretty(sub);
  }
  // A visit's first page (page, or page/what was opened inside it), in words.
  const landName = k => { const [pg, sub] = k.split('/'); return sub ? `${PAGE_NAMES[pg] || pretty(pg)} · ${subName(pg, sub)}` : PAGE_NAMES[pg] || pretty(pg); };
  // Where visits came from, in words (and a line under some).
  const FROM_NAMES = {
    link: ['A player’s own link', 'from the Ladder Director’s WhatsApp, or a bookmark of it'],
    typed: ['Typed in, a bookmark or a plain link', 'also the home-screen icon, and a link sent without its preview'],
    result: ['A shared result'], roundup: ['A shared Round-up'], profile: ['A shared profile'], match: ['A shared match'],
    invite: ['An invite from a player', 'their Invite a friend link'], google: ['Google'], site: ['Another website'],
  };
  // The buttons counted, in words, and where they are.
  const TAP_NAMES = [
    ['share-result', 'Share a result', 'Results, Home'], ['share-profile', 'Share a profile', 'Profiles'], ['share-match', 'Share a match', 'Fixtures'],
    ['share-roundup', 'Share the Round-up', 'News'], ['share-article', 'Share an article in WhatsApp', 'News articles'], ['invite', 'Invite a friend', 'Own profile'],
    ['join-wa', 'WhatsApp the Ladder Director', 'Who can join'], ['join-sent', 'Join form sent', 'Who can join'], ['activate', 'Activate your profile', 'Guide, Ladder, profiles'],
    ['ch-open', 'Opened a challenge', 'Own ladder page'], ['ch-sent', 'Sent a challenge', 'Own ladder page'], ['react', 'Reacted to an article', 'News'], ['feedback', 'Feedback sent', 'Feedback'],
  ];
  // The visitors chart: by day (last 30), by week (last 13) or by month (last 12).
  let trTrend = 'days';
  // Site adoption: the steps a player takes on the site, each lit once he has done it. Drawn here, not emoji, as
  // some computers' browsers show no emoji at all.
  const AD_IC = {
    eye: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 10S5 4.5 10 4.5 18.2 10 18.2 10 15 15.5 10 15.5 1.8 10 1.8 10z"/><circle cx="10" cy="10" r="2.6"/></svg>',
    card: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="16" height="12" rx="2"/><circle cx="7" cy="9" r="1.9"/><path d="M4.6 13.3c.5-1.4 1.4-2 2.4-2s1.9.6 2.4 2M11.5 8.5h4M11.5 11.5h3"/></svg>',
    ball: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7.5"/><path d="M4.2 5.2c2.6 2.6 2.6 7 0 9.6M15.8 5.2c-2.6 2.6-2.6 7 0 9.6"/></svg>',
    cal: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="15" height="13" rx="2"/><path d="M2.5 8h15M6.5 2.3v3.2M13.5 2.3v3.2M6 11.2h2M9.5 11.2h2M13 11.2h1.5M6 14h2M9.5 14h2"/></svg>',
    pin: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 18s5.5-5.3 5.5-9.5a5.5 5.5 0 0 0-11 0C4.5 12.7 10 18 10 18z"/><circle cx="10" cy="8.5" r="2"/></svg>',
    tick: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7.5"/><path d="M6.6 10.2l2.3 2.3 4.6-4.8"/></svg>',
    bell: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2.8a4.7 4.7 0 0 0-4.7 4.7c0 4.4-1.8 5.8-1.8 5.8h13s-1.8-1.4-1.8-5.8A4.7 4.7 0 0 0 10 2.8zM8.5 16.2a1.7 1.7 0 0 0 3 0"/></svg>',
  };
  // Whose push service a device's notifications go through, in words (all the site knows about the device).
  const NT_VIA = { apple: 'Apple (iPhone, iPad or Mac)', google: 'Android or Chrome', mozilla: 'Firefox', windows: 'Windows (Edge)' };
  const AD_STEPS = [
    ['opened', AD_IC.eye, 'Opened their page', p => p.days > 0],
    ['profile', AD_IC.card, 'Profile up', p => p.did && p.did.profile, p => p.did && p.did.photo], // the last: with a photo (a dot on the card)
    ['challenged', AD_IC.ball, 'Challenged on the site', p => p.did && p.did.challenged],
    ['offered', AD_IC.cal, 'Offered times', p => p.did && p.did.offered],
    ['picked', AD_IC.pin, 'Picked a time', p => p.did && p.did.picked],
    ['result', AD_IC.tick, 'Entered or confirmed a result', p => p.did && p.did.result],
    ['notify', AD_IC.bell, 'Notifications on', p => !!p.nt],
  ];
  const TR_PERIODS = [['month', 'Last 30 days'], ['week', 'Last 7 days'], ['day', 'Last 24 hours'], ['today', 'Today']];
  let trPeriod = 'month';
  // Whose visits the pages, profiles and videos are: everyone, players (a device with a player's link) or others.
  const TR_WHO = [['', 'Everyone'], ['p', 'Players'], ['o', 'Others']];
  let trWho = '';
  // The Site adoption table's order: a column, and which way (each column starts its own natural way).
  let trSort = { by: 'rank', desc: false };
  // Rules questions (Site stats): the questions asked of the rules assistant, the same question together. Needs a look:
  // not in the rules, or it helped only partly or not at all, until marked Done (asked again later, it's back).
  let rqAll = false; // the whole Needs a look list, not just the first few
  function rulesQuestions(box, k, items, from, tile) {
    const norm = q => q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const asked = x => !x.err, open = x => asked(x) && !x.done && (!x.covered || x.help === 'part' || x.help === 'no');
    const together = list => {
      const by = new Map();
      for (const x of list) { const n = norm(x.q) || x.id; (by.get(n) || by.set(n, []).get(n)).push(x); }
      return [...by.values()].map(g => { const last = g[g.length - 1]; return { g, last, worst: ['no', 'part', 'yes'].find(h => g.some(x => x.help === h)) || 'none' }; }).sort((a, b) => (a.last.at < b.last.at ? 1 : -1));
    };
    const secOf = x => !asked(x) ? 'No answer' : !x.covered ? 'Not in the rules' : (x.sections[0] || {}).title || 'No section named';
    const row = ({ g, last, worst }, done) => {
      const why = [...new Set(g.map(x => x.why).filter(Boolean))].map(w => `“${WHY_L[w]}”`).join(', ');
      const when = shortDate(ctDay(last.at));
      const bits = [asked(last) && last.covered ? esc(secOf(last)) : `<b>${secOf(last)}</b>`, asked(last) ? `Helped? <b>${HELP_L[worst] || 'Didn’t say'}</b>` : '', why, g.some(x => x.wa) ? `then asked ${esc(first())} on WhatsApp` : '', `${g.length > 1 ? `asked ${g.length} times, last ` : ''}${when}`].filter(Boolean);
      return `<li>${HELP_IC[worst]}<div><div class="qx-q">${esc(last.q)}</div><div class="qx-m">${bits.join(' · ')}</div>${asked(last) ? `<details><summary>The answer they got</summary><p>${esc(last.a)}</p></details>` : `<div class="qx-m">${esc(last.err)}</div>`}</div><div class="qx-acts" data-ids="${esc(g.map(x => x.id).join(' '))}">${done ? '<button type="button" class="qx-done">Done</button>' : ''}<button type="button" class="qx-done" data-rq-remove>Remove</button></div></li>`;
    };
    const ctDay = at => new Date(Date.parse(at) + 2 * 3600e3).toISOString().slice(0, 10);
    const draw = () => {
      const now = items.filter(from), ok = now.filter(asked), said = ok.filter(x => x.help), n = h => said.filter(x => x.help === h).length, failed = now.length - ok.length;
      const look = together(items.filter(open)), show = rqAll ? look : look.slice(0, 5);
      const secs = new Map();
      for (const x of ok) { const t = secOf(x), id = x.covered && x.sections[0] ? x.sections[0].id : t, e = secs.get(id) || secs.set(id, { n: 0, yes: 0, part: 0, no: 0 }).get(id); e.t = t; e.n++; if (x.help) e[x.help]++; }
      const bar = e => { const u = e.n - e.yes - e.part - e.no, l = `${e.yes} Yes, ${e.part} Partly, ${e.no} No, ${u} didn’t say`; return `<span class="qx-bar" role="img" aria-label="${l}" title="${l}">${[['y', e.yes], ['p', e.part], ['n', e.no], ['u', u]].filter(x => x[1]).map(([c, v]) => `<i class="${c}" style="flex:${v}"></i>`).join('')}</span>`; };
      box.innerHTML = !items.length ? '<p class="empty">No questions yet. They’re kept from 24 December 2026.</p>' : `<div class="tiles">
          ${tile('Asked', now.length, `${said.length} said whether it helped${failed ? ` · ${failed} got no answer` : ''}`)}
          ${tile('Helped', said.length ? pct(n('yes') / said.length) : '–', said.length ? `${n('yes')} of the ${said.length} said Yes` : 'nobody has said yet')}
          ${tile('Partly or No', n('part') + n('no'), `${n('part')} Partly, ${n('no')} No`)}
          ${tile('Not in the rules', ok.filter(x => !x.covered).length, 'the assistant found no rule for it')}
        </div>
        <h4 class="qx-h">Needs a look <span class="small muted">${look.length ? `${look.length} to go: not in the rules, or it didn’t fully help (from any time)` : ''}</span></h4>
        ${look.length ? `<ul class="qx-list">${show.map(x => row(x, true)).join('')}</ul>${look.length > show.length ? `<p class="qx-foot"><button type="button" class="qx-done" data-rq-all>Show the other ${look.length - show.length}</button></p>` : ''}` : '<p class="empty">Nothing to look at.</p>'}
        ${secs.size ? `<h4 class="qx-h">By rules section <span class="small muted">where the wording works, and where it doesn’t</span></h4>
        <table class="h2h tr-table"><thead><tr><th>Section</th><th class="num">Asked</th><th>Did it help?</th></tr></thead><tbody>${[...secs.values()].sort((a, b) => b.n - a.n).map(e => `<tr><td>${esc(e.t)}</td><td class="num">${e.n}</td><td>${bar(e)}</td></tr>`).join('')}</tbody></table>
        <p class="qx-key"><span>${HELP_IC.yes}Yes</span><span>${HELP_IC.part}Partly</span><span>${HELP_IC.no}No</span><span><em></em>Didn’t say</span></p>` : ''}
        ${now.length ? `<details class="qx-every"><summary>Every question in this time (${now.length})</summary><ul class="qx-list">${together(now).map(x => row(x)).join('')}</ul></details>` : ''}
        <p class="small muted qx-foot">Kept for 12 months, without who asked. Questions from a browser that has had this admin page open aren’t kept.</p>`;
    };
    draw();
    box.onclick = async e => {
      const b = e.target.closest('.qx-done');
      if (!b) return;
      if ('rqAll' in b.dataset) { rqAll = true; draw(); return; }
      const ids = b.parentElement.dataset.ids.split(' ');
      if ('rqRemove' in b.dataset) {
        if (!confirm(`Remove “${b.closest('li').querySelector('.qx-q').textContent}”${ids.length > 1 ? `, all ${ids.length} times it was asked` : ''}? This can’t be undone.`)) return;
        b.disabled = true;
        const res = await fetch('/api/admin/questions/remove', { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
        b.disabled = false;
        if (!res || !res.ok) { b.textContent = 'Didn’t remove: try again'; return; }
        items = items.filter(x => !ids.includes(x.id));
        const every = box.querySelector('.qx-every')?.open;
        draw();
        if (every && box.querySelector('.qx-every')) box.querySelector('.qx-every').open = true;
        return;
      }
      const li = b.closest('li'), undo = li.classList.contains('done');
      b.disabled = true;
      const res = await fetch('/api/admin/questions/done', { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, done: !undo }) }).catch(() => null);
      b.disabled = false;
      if (!res || !res.ok) { b.textContent = 'Didn’t save: try again'; return; }
      for (const x of items) if (ids.includes(x.id)) x.done = !undo;
      li.classList.toggle('done', !undo); b.textContent = undo ? 'Done' : 'Undo'; // it stays put, to undo, until the tab is next opened
    };
  }
  async function trafficAdmin(box, k) {
    box.innerHTML = '<p class="empty">Loading…</p>';
    const asks = fetch('/api/admin/questions', { headers: { 'x-admin-key': k } }).then(r => r.ok ? r.json() : null).catch(() => null);
    const res = await fetch('/api/traffic', { headers: { 'x-admin-key': k } });
    const t = await res.json().catch(() => ({}));
    if (!res.ok) { box.innerHTML = `<p class="pf-error">${esc(t.error || 'The visitor counts couldn’t be loaded.')}</p>`; return; }
    const tile = (l, v, s) => `<div class="tile"><span class="tl">${l}</span><span class="tv">${v}</span><span class="ts">${s}</span></div>`;
    const ph = t.visitors.month ? pct(t.phones.month / t.visitors.month) : '–';
    // Of the visitors, how many were players (from when counting them apart began).
    const kp = (t.byKind && t.byKind.p) || null, ko = (t.byKind && t.byKind.o) || null;
    const split = span => {
      if (!kp) return '';
      const part = t.kindsFrom && days(t.kindsFrom, t.today) < { today: 0, week: 6, month: 29 }[span];
      return `<br>${kp.visitors[span]} players · ${ko.visitors[span]} others${part ? ` <span class="muted">(since ${shortDate(t.kindsFrom)})</span>` : ''}`;
    };
    const top = Math.max(0, ...t.series.map(s => s.visitors));
    const bars = t.series.map((s, i) => {
      const ps = kp && t.kindsFrom && s.day >= t.kindsFrom ? kp.series[i].visitors : null;
      const tip = `${fmtDate(s.day)}: ${plural(s.visitors, 'visitor')}${ps !== null ? ` (${ps} players)` : ''}, ${plural(s.views, 'page view')}`;
      return `<li class="tr-bar${s.day === t.today ? ' now' : ''}" tabindex="0" aria-label="${esc(tip)}" data-tip="${esc(tip)}"><i style="height:${s.visitors ? Math.max(3, Math.round(s.visitors / top * 100)) : 0}%"></i>${i % 7 === 1 || s.day === t.today ? `<span>${s.day === t.today ? 'Today' : shortDate(s.day)}</span>` : ''}</li>`;
    }).join('');
    // Pages, profiles and videos for the period picked (kept while the admin page is open).
    const tw = (trWho && t.byKind && t.byKind[trWho]) || t;
    const per = (tw.periods || {})[trPeriod] || { pages: tw.pages, profiles: tw.profiles, videos: {} };
    const num = (o, k) => (o && o[k]) || 0;
    // Counted only since visits, taps and the rest began (v2From): say so while the period picked starts before it.
    const periodStart = { today: t.today, day: Ladder.addDays(t.today, -1), week: Ladder.addDays(t.today, -6), month: Ladder.addDays(t.today, -29) }[trPeriod];
    const newNote = t.v2From && t.v2From > periodStart ? ` <span class="small muted">· counted since ${shortDate(t.v2From)}</span>` : '';
    // Pages opened: views and people, with what was opened inside each page under it.
    const subsOf = p => Object.entries(per.subs || {}).filter(([k]) => k.startsWith(`${p}/`)).sort((a, b) => b[1] - a[1]);
    const pages = per.pages.length ? `<table class="h2h tr-table"><thead><tr><th>Page</th><th class="num">Views</th><th class="num">People</th></tr></thead><tbody>${per.pages.map(([p, n]) => `<tr><td>${esc(PAGE_NAMES[p] || p)}</td><td class="num">${n}</td><td class="num">${num(per.pp, p) || ''}</td></tr>${p === 'me' ? '' : subsOf(p).map(([k, c]) => `<tr class="tx-sub"><td>${esc(subName(p, k.split('/')[1]))}</td><td class="num">${c}</td><td class="num">${num(per.sp, k) || ''}</td></tr>`).join('')}`).join('')}</tbody></table>
        <p class="small muted">Views: each time a page was opened. People: each person once a day. Under a page, what was opened inside it, on arriving or by switching to it.</p>` : '<p class="empty">No pages opened in this time.</p>';
    const swList = Object.entries(per.sw || {}).sort((a, b) => b[1] - a[1]);
    const switches = swList.length ? `<table class="h2h tr-table"><thead><tr><th>Page</th><th class="num">Switches</th><th class="num">Each person</th></tr></thead><tbody>${swList.map(([p, n]) => `<tr><td>${esc(PAGE_NAMES[p] || p)}</td><td class="num">${n}</td><td class="num">${num(per.pp, p) ? (n / per.pp[p]).toFixed(1) : ''}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">Another Stats table, Rules section or page of results opened while on the page: not counted as another page view.</p>` : `<p class="empty">No switching inside pages in this time.${newNote}</p>`;
    // 1 · How people arrive: where visits came from (players, others, all), and their first page.
    const sideP = ((t.byKind && t.byKind.p && t.byKind.p.periods) || {})[trPeriod] || {}, sideO = ((t.byKind && t.byKind.o && t.byKind.o.periods) || {})[trPeriod] || {};
    const allFrom = ((t.periods || {})[trPeriod] || {}).from || {};
    const fromRows = Object.keys(FROM_NAMES).filter(k => num(allFrom, k) || num(sideP.from, k) || num(sideO.from, k)).sort((a, b) => num(allFrom, b) - num(allFrom, a));
    const arrivals = fromRows.length ? `<table class="h2h tr-table"><thead><tr><th>From</th><th class="num">Players</th><th class="num">Others</th><th class="num">All</th></tr></thead><tbody>${fromRows.map(k => `<tr><td class="tx-src">${esc(FROM_NAMES[k][0])}${FROM_NAMES[k][1] ? `<small>${esc(FROM_NAMES[k][1])}</small>` : ''}</td><td class="num">${num(sideP.from, k)}</td><td class="num">${num(sideO.from, k)}</td><td class="num">${num(allFrom, k)}</td></tr>`).join('')}</tbody></table>`
      : `<p class="empty">No visits counted in this time.${newNote}</p>`;
    const lands = Object.entries(per.land || {}).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const landing = lands.length ? `<table class="h2h tr-table"><thead><tr><th>Page</th><th class="num">Visits began</th><th class="num">Left after it</th></tr></thead><tbody>${lands.map(([k, n]) => `<tr><td>${esc(landName(k))}</td><td class="num">${n}</td><td class="num">${pct(Math.max(0, n - num(per.landOn, k)) / n)}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">Left after it: the visit opened nothing else (switching inside the page counts as going on).</p>` : `<p class="empty">No visits counted in this time.${newNote}</p>`;
    // 2 · Where people drop off: joining, challenging, inviting.
    const tp = per.taps || {}, ch = (t.chLog || {})[trPeriod] || { sent: 0, agreed: 0, result: 0 };
    const funnel = (title, steps, note) => {
      const top = Math.max(1, ...steps.filter(x => !x[2]).map(x => x[1]));
      return `<div class="tx-fun"><h4>${title}</h4>${steps.map(([l, n, lost]) => lost ? (n ? `<div class="tx-step lost"><div class="r"><span>${l}</span><b>${n}</b></div></div>` : '')
        : `<div class="tx-step"><div class="r"><span>${l}</span><b>${n}</b></div><i style="width:${Math.round(n / top * 100)}%"></i></div>`).join('')}<p class="small muted">${note}</p></div>`;
    };
    const funnels = `<div class="tx-funnels">
        ${funnel('Joining', [['Opened Who can join', num(per.pp, 'join')], ['The form came into view', num(tp, 'join-form')], ['WhatsApped the Ladder Director', num(tp, 'join-wa')], ['Sent the form', num(tp, 'join-sent')], ['Started the form, didn’t send it', Math.max(0, num(tp, 'join-start') - num(tp, 'join-sent')), true]], 'People, each once a day. A WhatsApp can’t be followed once it opens.')}
        ${funnel('Challenging', [['Opened a challenge', num(tp, 'ch-open')], ['Sent it', num(tp, 'ch-sent')], ['Opened it, didn’t send', Math.max(0, num(tp, 'ch-open') - num(tp, 'ch-sent')), true]], `People, each once a day. Of the ${plural(ch.sent, 'challenge')} made on the site in this time, ${ch.agreed} have a time agreed and ${ch.result} a result (everyone’s, from the challenge log).`)}
        ${funnel('Inviting', [['Tapped Invite a friend', num(tp, 'invite')], ['Invite links opened', num(per.from, 'invite')], ['Then WhatsApped or sent the form', num(tp, 'inv-join')]], 'More can be opened than sent: one invite sent to a group can be opened by several people.')}
      </div>`;
    // 3 · Buttons tapped: players and others.
    const taps = `<table class="h2h tr-table"><thead><tr><th>Button</th><th class="tx-where">Where</th><th class="num">Players</th><th class="num">Others</th></tr></thead><tbody>${TAP_NAMES.map(([k, l, w]) => `<tr><td>${esc(l)}</td><td class="muted tx-where">${esc(w)}</td><td class="num">${num(sideP.taps, k)}</td><td class="num">${num(sideO.taps, k)}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">People, each once a day for each button.</p>`;
    // 5 · Problems: couldn't load, gave up, how quickly the site showed (phones and computers), the browsers' errors.
    const sp = per.speed || {}, spd = (side, band) => num(sp, side + band), spAll = side => ['f', 'm', 's'].reduce((a, b) => a + spd(side, b), 0);
    const spPct = (bands, sides = ['p', 'c']) => { const all = sides.reduce((a, x) => a + spAll(x), 0); return all ? pct(sides.reduce((a, x) => a + bands.reduce((b, y) => b + spd(x, y), 0), 0) / all) : '–'; };
    const probs = `<div class="tiles">
        ${tile('Couldn’t load the ladder', num(per.probs, 'load'), 'people who saw “Ladder unavailable”')}
        ${tile('Gave up before it showed', num(per.probs, 'gaveup'), 'left before the first page appeared')}
        ${tile('Showed in under 2 s', spPct(['f']), `phones ${spPct(['f'], ['p'])} · computers ${spPct(['f'], ['c'])}`)}
        ${tile('Slower than 5 s', spPct(['s']), `phones ${spPct(['s'], ['p'])} · computers ${spPct(['s'], ['c'])}`)}
      </div>`;
    const errs = (t.errs || []).length ? `<table class="h2h tr-table tx-err"><thead><tr><th>Error</th><th>Page</th><th class="num">People</th><th class="num">Last</th></tr></thead><tbody>${t.errs.map(e => `<tr><td><code>${esc(e.msg)}</code></td><td>${esc(PAGE_NAMES[e.page] || e.page || '–')}</td><td class="num">${e.n}</td><td class="num">${shortDate(e.last)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="empty">No errors in the last 30 days.</p>';
    // 6 · When people visit: weekday by hour, last 90 days.
    const busy = tw.busy || [], bTop = Math.max(0, ...busy.flat());
    const WK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let peak = null;
    busy.forEach((row, d) => row.forEach((n, h) => { if (n && (!peak || n > peak.n)) peak = { d, h, n }; }));
    const heat = bTop ? `<div class="tx-heat" role="img" aria-label="Visits by weekday and hour, last 90 days"><span></span>${Array.from({ length: 24 }, (_, h) => `<span class="hh">${h % 3 ? '' : h}</span>`).join('')}${busy.map((row, d) => `<span>${WK[d]}</span>${row.map((n, h) => `<i title="${WK[d]} ${h}:00–${h + 1}:00: ${plural(n, 'visit')}" style="opacity:${n ? (0.15 + 0.85 * n / bTop).toFixed(2) : 0.05}"></i>`).join('')}`).join('')}</div>
        <p class="small muted">Visits by the hour they began, Cape Town time, the last 90 days${t.v2From && Ladder.addDays(t.today, -89) < t.v2From ? ` (counted since ${shortDate(t.v2From)})` : ''}. Darker is busier${peak ? `; busiest: ${['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][peak.d]} ${peak.h}:00–${peak.h + 1}:00` : ''}.</p>` : '<p class="empty">No visits counted by the hour yet.</p>';
    // The visitors chart, by day, week or month.
    const trendBars = list => { const most = Math.max(1, ...list.map(x => x.visitors)); return list.map((x, i) => `<li class="tr-bar${i === list.length - 1 ? ' now' : ''}" tabindex="0" data-tip="${esc(`${x.label}: ${plural(x.visitors, 'visitor')}, ${plural(x.views, 'page view')}`)}" aria-label="${esc(`${x.label}: ${plural(x.visitors, 'visitor')}`)}"><i style="height:${x.visitors ? Math.max(3, Math.round(x.visitors / most * 100)) : 0}%"></i>${x.tick ? `<span>${x.tick}</span>` : ''}</li>`).join(''); };
    const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trend = trTrend === 'weeks' ? { n: 13, cap: 'last 13 weeks, Monday to Sunday', bars: trendBars((t.weeks || []).map((w, i, a) => ({ ...w, label: `Week of ${shortDate(w.from)}`, tick: i % 3 === 0 || i === a.length - 1 ? shortDate(w.from) : '' }))) }
      : trTrend === 'months' ? { n: 12, cap: 'last 12 months', bars: trendBars((t.months || []).map((m, i, a) => ({ ...m, label: `${MONS[+m.month.slice(5) - 1]} ${m.month.slice(0, 4)}`, tick: i % 2 === 0 || i === a.length - 1 ? MONS[+m.month.slice(5) - 1] : '' }))) }
      : null;
    const trendTabs = `<span class="tx-tabs" role="group" aria-label="Show by">${[['days', 'Days'], ['weeks', 'Weeks'], ['months', 'Months']].map(([k, l]) => `<button type="button" data-trend="${k}"${k === trTrend ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}>${l}</button>`).join('')}</span>`;
    // Visits: pages a visit, and visits that opened one page and left (everyone, players, others), last 30 days.
    const vis = x => ((x && x.periods && x.periods.month) || {}).vis || {};
    const perVisit = x => vis(x).n ? (vis(x).pv / vis(x).n).toFixed(1) : '–', oneAndGone = x => vis(x).n ? pct(Math.max(0, vis(x).n - (vis(x).on || 0)) / vis(x).n) : '–';
    const v30 = t.v2From && t.v2From > Ladder.addDays(t.today, -29) ? `, since ${shortDate(t.v2From)}` : ', last 30 days';
    const profs = per.profiles.filter(([key]) => D.players[key]).slice(0, 8);
    const profList = profs.length ? `<table class="h2h tr-table"><thead><tr><th>Player</th><th class="num">Views</th></tr></thead><tbody>${profs.map(([key, n]) => `<tr><td><a href="#/p/${esc(key)}">${esc(P(key).name)}</a></td><td class="num">${n}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No profiles opened in this time.</p>';
    const vn = (id, s) => (per.videos[id] || {})[s] || 0;
    const vids = `<table class="h2h tr-table tr-vids"><thead><tr><th>Video</th><th class="num">Opened</th><th class="num">Played</th><th class="num">Halfway</th><th class="num">To the end</th></tr></thead><tbody>${VIDEOS.map(v => `<tr><td><a href="#/guide/videos/${v.id}">${esc(v.title)}</a></td>${['open', 'play', 'half', 'end'].map(s => `<td class="num">${vn(v.id, s)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    // News read: each article and week's Round-up opened, and read to the end (people, once a day each).
    const arts = Object.entries(per.articles || {}).sort((a, b) => (b[1].open || 0) - (a[1].open || 0) || (b[1].end || 0) - (a[1].end || 0));
    const artName = id => {
      const ru = /^ru-(\d{4}-\d{2}-\d{2})$/.exec(id);
      if (ru) return `<a href="#/news/${ru[1]}">Round-up · ${esc(shortRange(ru[1]))}</a>`;
      const a = allArticles().find(x => x.id === id);
      return a ? `<a href="${artHref(a)}">${esc(a.title)}</a>` : `${esc(id)} <span class="muted">(not showing now)</span>`;
    };
    const news = arts.length ? `<table class="h2h tr-table tr-news"><thead><tr><th>Article</th><th class="num">Opened</th><th class="num">Read to the end</th></tr></thead><tbody>${arts.map(([id, v]) => `<tr><td>${artName(id)}</td><td class="num">${v.open || 0}</td><td class="num">${v.end || 0}</td></tr>`).join('')}</tbody></table>
        <p class="small muted">Read to the end: the end of it was on screen at least 15 seconds after it opened. Latest on the ladder, on the homepage, counts as a Home visit.</p>` : '<p class="empty">No articles or Round-ups opened in this time.</p>';
    const since = t.hoursSince ? new Date(`${t.hoursSince}:00:00Z`) : null;
    const short24 = trPeriod === 'day' && since && Date.now() - since < 24 * 3600e3;
    const picker = `<label class="tr-period">Showing <select class="tr-who" aria-label="Whose visits">${TR_WHO.map(([k, l]) => `<option value="${k}"${k === trWho ? ' selected' : ''}>${l}</option>`).join('')}</select><select class="tr-when" aria-label="When">${TR_PERIODS.map(([k, l]) => `<option value="${k}"${k === trPeriod ? ' selected' : ''}>${l}</option>`).join('')}</select></label>${short24 ? `<p class="small muted">Counting by the hour started ${since.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, so until a full day has gone this shows only what's been opened since then. Today counts from midnight.</p>` : ''}`;
    const steps = p => `<span class="su-steps">${AD_STEPS.map(([, ic, label, ok, ph]) => {
      const t = `${label}${ok(p) ? (ph && ph(p) ? ', with a photo' : '') : ': not yet'}`;
      return `<span class="su-s${ok(p) ? ' on' : ''}${ph && ph(p) ? ' ph' : ''}" title="${esc(t)}" aria-label="${esc(t)}">${ic}</span>`;
    }).join('')}</span>`;
    // When he last opened his page: its own column on a computer; on a phone, under his name when his row is tapped.
    // When he last opened his own page: just the date.
    const lastOpened = p => p.days ? shortDate(p.last) : 'Not yet';
    // His page views for the time picked above (Last 24 hours: by the hour), and on each of the last 30 days.
    const pvOf = p => (p.pv || {})[trPeriod] || 0;
    const dayMax = Math.max(1, ...t.players.map(p => Math.max(0, ...((p.pv || {}).daily || []))));
    // Days on the site: a day with pages counted, or one he opened his own page on before pages were counted by day.
    const daysOn = p => { const pv = p.pv || {}, sn = pv.seen || []; return (pv.daily || []).filter((n, i) => n || sn[i]).length; };
    const strip = p => {
      const dl = (p.pv || {}).daily || [], sn = (p.pv || {}).seen || [];
      const on = daysOn(p);
      const early = (p.pv || {}).early || 0;
      const label = (on ? `On the site ${plural(on, 'day')} of the last 30` : 'No days on the site to show') + (early ? `, plus ${plural(early, 'page')} from before ${fmtDate(t.vdFrom)}, by day not known` : '');
      return `<span class="su-days" role="img" aria-label="${label}" title="${label}">${dl.map((n, i) => {
        const d = Ladder.addDays(t.today, i - dl.length + 1);
        const was = !n && sn[i];
        return `<i class="${n ? 'on' : was ? 'on was' : ''}${d === t.today ? ' now' : ''}" style="height:${n ? Math.max(25, Math.round(n / dayMax * 100)) : was ? 25 : 12}%" title="${esc(`${fmtDate(d)}: ${was ? 'opened their own page (pages weren’t counted by day yet)' : plural(n, 'page')}`)}"></i>`;
      }).join('')}</span><span class="su-dn">${on || ''}</span>`;
    };
    const prow = p => `<tr class="${p.days ? '' : 'tr-not'}"><td class="num">${p.rank}</td><td><a href="#/p/${esc(p.key)}">${esc(p.name)}</a><span class="su-last">Page views: ${pvOf(p)} · Last opened: ${lastOpened(p)}<span class="su-days-m">${strip(p)}</span></span></td><td>${steps(p)}</td><td class="num su-viewcol">${pvOf(p) || ''}</td><td class="su-lastcol su-dayscol">${strip(p)}</td><td class="su-lastcol">${lastOpened(p)}</td></tr>`;
    // Sorting: the steps done (a photo counts a little), page views, days on the site, last opened, name or place.
    const doneN = p => AD_STEPS.filter(([, , , ok]) => ok(p)).length + (p.did && p.did.photo ? 0.5 : 0);
    const SORTS = { rank: [p => p.rank, false], name: [p => p.name.toLowerCase(), false], done: [doneN, true], views: [pvOf, true], days: [daysOn, true], last: [p => p.last || '', true] };
    const sorted = () => {
      const [f] = SORTS[trSort.by];
      return t.players.slice().sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * (trSort.desc ? -1 : 1) || a.rank - b.rank; });
    };
    const th = (by, label, cls = '') => `<th class="${cls}"${trSort.by === by ? ` aria-sort="${trSort.desc ? 'descending' : 'ascending'}"` : ''}><button type="button" class="tr-sort${trSort.by === by ? ' on' : ''}" data-sort="${by}">${label}${trSort.by === by ? `<i>${trSort.desc ? '▼' : '▲'}</i>` : ''}</button></th>`;
    const phead = () => `<tr>${th('rank', '#', 'num')}${th('name', 'Player')}${th('done', 'Done')}${th('views', 'Page views', 'num su-viewcol')}${th('days', 'Last 30 days', 'su-lastcol')}${th('last', 'Last opened', 'su-lastcol')}</tr>`;
    // Who has notifications on, the newest first.
    const ntOn = t.players.filter(p => p.nt).sort((a, b) => (a.nt.since < b.nt.since ? 1 : -1));
    const ntDay = at => shortDate(new Date(Date.parse(at) + 2 * 3600e3).toISOString().slice(0, 10)); // the day in Cape Town
    const ntDevices = list => Object.entries(list.reduce((o, x) => { const l = NT_VIA[x.via] + (x.ok ? '' : ', not confirmed yet'); o[l] = (o[l] || 0) + 1; return o; }, {})).map(([l, n]) => esc(l) + (n > 1 ? ` × ${n}` : '')).join('<br>');
    const ntList = ntOn.length ? `<div class="nt-scroll"><table class="h2h tr-table nt-who"><thead><tr><th>Player</th><th>Since</th><th>Device</th><th>Also gets</th></tr></thead><tbody>${ntOn.map(p => `<tr><td><a href="#/p/${esc(p.key)}">${esc(p.name)}</a></td><td>${ntDay(p.nt.since)}</td><td>${ntDevices(p.nt.devices)}</td><td>${(t.ntKinds || []).filter(x => p.nt.kinds.includes(x.key)).map(x => esc(x.label)).join('<br>') || '<span class="muted">–</span>'}</td></tr>`).join('')}</tbody></table></div>
        <p class="small muted">Everyone here hears about their own challenges. Since: when the device they’ve had on longest was last turned on. Someone who turns them off, or gets a new personal link, drops off the list. Not confirmed yet: no notification to that device has been recorded as delivered (recorded since 2 January 2027).</p>` : '<p class="empty">Nobody has notifications on yet.</p>';
    box.innerHTML = `
      <div class="tiles tx-six">
        ${tile('Today', plural(t.visitors.today, 'visitor'), plural(t.views.today, 'page view') + split('today'))}
        ${tile('Last 7 days', plural(t.visitors.week, 'visitor'), plural(t.views.week, 'page view') + split('week'))}
        ${tile('Last 30 days', plural(t.visitors.month, 'visitor'), plural(t.views.month, 'page view') + split('month'))}
        ${tile('On a phone', ph, 'of visitors, last 30 days')}
        ${tile('Pages a visit', perVisit(t), kp ? `players ${perVisit(kp)} · others ${perVisit(ko)}${v30}` : v30.slice(2))}
        ${tile('One page and gone', oneAndGone(t), kp ? `players ${oneAndGone(kp)} · others ${oneAndGone(ko)}${v30}` : v30.slice(2))}
      </div>
      <section class="desk-section"><h3 class="sub">Visitors ${trendTabs} <span class="small muted">${trend ? `${trend.cap} · each counted once a day` : `a day, last 30 days · busiest: ${plural(top, 'visitor')}`}</span></h3>
        ${trend ? `<ol class="tr-chart" style="grid-template-columns:repeat(${trend.n},minmax(0,1fr))" aria-label="Visitors, ${trend.cap}">${trend.bars}</ol>` : `<ol class="tr-chart" aria-label="Visitors a day, last 30 days">${bars}</ol>`}
      </section>
      <div class="tr-per">${picker}${trWho && t.kindsFrom && days(t.kindsFrom, t.today) < 30 ? `<p class="small muted">Players and others have been counted apart since ${fmtDate(t.kindsFrom)}; before that, only Everyone.</p>` : ''}</div>
      <div class="tr-two">
        <section class="desk-section"><h3 class="sub">Where visits came from${newNote}</h3>${arrivals}</section>
        <section class="desk-section"><h3 class="sub">First page of a visit</h3>${landing}</section>
      </div>
      <section class="desk-section"><h3 class="sub">Where people drop off${newNote}</h3>${funnels}</section>
      <div class="tr-two">
        <section class="desk-section"><h3 class="sub">Pages opened</h3>${pages}</section>
        <div>
          <section class="desk-section"><h3 class="sub">Switching inside a page</h3>${switches}</section>
          <section class="desk-section"><h3 class="sub">Profiles looked at most</h3>${profList}</section>
        </div>
      </div>
      <section class="desk-section"><h3 class="sub">Buttons tapped${newNote}</h3>${taps}</section>
      <section class="desk-section"><h3 class="sub">Problems people hit${newNote}</h3>${probs}
        <h3 class="sub tx-errh">Errors on people’s phones and computers <span class="small muted">last 30 days, everyone</span></h3>${errs}</section>
      <section class="desk-section"><h3 class="sub">When people visit</h3>${heat}</section>
      <section class="desk-section"><h3 class="sub">Rules questions <span class="small muted">asked of the rules assistant, everyone’s</span></h3><div class="qx-admin" id="rq-box"><p class="empty">Loading…</p></div></section>
      <section class="desk-section"><h3 class="sub">News read <span class="small muted">people, each counted once a day</span></h3>${news}</section>
      <section class="desk-section"><h3 class="sub">How-to videos <span class="small muted">people, each counted once a day</span></h3>${vids}</section>
      <section class="desk-section"><h3 class="sub">Notifications <span class="small muted">${ntOn.length} of ${plural(t.players.length, 'player')} ${ntOn.length === 1 ? 'has' : 'have'} them on</span></h3>${ntList}</section>
      <section class="desk-section"><h3 class="sub">Site adoption</h3>
        <ul class="su-sum">${AD_STEPS.map(([, ic, label, ok, ph]) => { const c = t.players.filter(ok).length; return `<li><span class="su-s on${ph ? ' ph' : ''}" aria-hidden="true">${ic}</span><span class="su-l">${label}${ph ? ` <small class="muted">(${t.players.filter(ph).length} with a photo)</small>` : ''}</span><b>${c}<small> of ${t.players.length}</small></b><i style="width:${t.players.length ? Math.round(c / t.players.length * 100) : 0}%"></i></li>`; }).join('')}</ul>
        <table class="h2h tr-table tr-players"><thead>${phead()}</thead><tbody>${sorted().map(prow).join('')}</tbody></table>
        <p class="small muted">Page views: the pages a player opened in the time picked above (${esc((TR_PERIODS.find(x => x[0] === trPeriod) || [, ''])[1].toLowerCase())}), on a phone or computer with their link. Last 30 days: a bar for each day they were on the site, taller the more pages they opened; the number is how many days. Last opened: the last day they opened their own page. Page views are counted from ${fmtDate(t.kindsFrom || t.today)}; the days before that show the days they opened their own page (a short bar). Tap a column to sort by it.</p>
      </section>`;
    const rq = box.querySelector('#rq-box'), qs = await asks;
    if (!qs) rq.innerHTML = '<p class="pf-error">The questions couldn’t be loaded.</p>';
    else rulesQuestions(rq, k, qs.items, trPeriod === 'day' ? x => Date.now() - Date.parse(x.at) < 24 * 3600e3 : x => new Date(Date.parse(x.at) + 2 * 3600e3).toISOString().slice(0, 10) >= periodStart, tile);
    const redraw = () => { const y = scrollY; trafficAdmin(box, k).then(() => scrollTo(0, y)); };
    box.querySelector('.tr-when').addEventListener('change', e => { trPeriod = e.target.value; redraw(); });
    box.querySelector('.tr-who').addEventListener('change', e => { trWho = e.target.value; redraw(); });
    box.querySelectorAll('[data-trend]').forEach(b => b.addEventListener('click', () => { trTrend = b.dataset.trend; redraw(); }));
    box.querySelector('.tr-players').addEventListener('click', e => {
      const b = e.target.closest('[data-sort]');
      if (b) {
        const by = b.dataset.sort;
        trSort = trSort.by === by ? { by, desc: !trSort.desc } : { by, desc: SORTS[by][1] };
        const tb = box.querySelector('.tr-players');
        tb.tHead.innerHTML = phead(); tb.tBodies[0].innerHTML = sorted().map(prow).join('');
        return;
      }
      const tr = e.target.closest('tbody tr'); if (tr && !e.target.closest('a')) tr.classList.toggle('open');
    });
  }

  // Locked: one sentence on what the tab is for, a key, Unlock. The key says who it is: the Ladder Director's opens
  // his tabs; the site admin's (the owner key) opens those and his own. Unlocked: a status line with Lock, then the tab.
  const FIN_TABS = { todo: 'To do', tracker: 'Challenges', players: 'Players', news: 'News', sheet: 'Sheet & rules', stats: 'Site stats' };
  const OWNER_TABS = { site: 'Site' };
  // The tabs before they were grouped: old addresses (in WhatsApp messages and bookmarks) open the tab that holds them now.
  const OLD_TABS = { checks: 'sheet', approvals: 'todo', joins: 'players', profiles: 'players', roundup: 'news', traffic: 'stats', feedback: 'site', badges: 'site' };
  const whoIs = k => fetch('/api/admin/whoami', { headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).then(b => b && b.role).catch(() => null);
  async function admin(r) {
    let saved = deskKey.get();
    if (saved && !deskRole.get()) { const who = await whoIs(saved); if (who) deskRole.set(who); else { deskKey.set(''); saved = ''; } }
    const role = saved ? deskRole.get() : '';
    if (OLD_TABS[r.arg]) { location.replace(`#/admin/${OLD_TABS[r.arg]}`); return; }
    if (role === 'director' && OWNER_TABS[r.arg]) { location.replace('#/admin'); return; }
    const TABS = role === 'owner' ? { ...FIN_TABS, ...OWNER_TABS } : FIN_TABS;
    // What's new isn't a tab: a link by Lock opens it.
    const tab = TABS[r.arg] || r.arg === 'updates' || (!role && OWNER_TABS[r.arg]) ? r.arg : 'todo';
    const dot = () => unseenNews().length ? '<span class="tab-dot" id="news-dot"><span class="sr-only"> (new)</span></span>' : '';
    // Locked, it is only a key box: no tabs until the key says whose they are.
    adminNav(!role ? '' : Object.entries(TABS).map(([t, label]) => `<a href="#/admin${t === 'todo' ? '' : `/${t}`}"${t === tab ? ' class="on"' : ''}${t === 'todo' ? ' id="tab-todo"' : ''}>${esc(label)}</a>`).join(''));
    // The banner says Admin and the menu bar has the tabs: the panel is just the tab.
    main.innerHTML = panel({ title: 'Admin', quiet: true, cls: 'adm-panel', body: '<div id="checks" class="desk"></div>' });
    const out = $('#checks');
    // To do shows, from any tab, how many things wait on you: results and times to approve, join requests, profiles.
    const n = { ap: 0, jr: 0, pf: 0, ch: 0 };
    const tdLines = () => {
      const el = $('#td-lines');
      if (el) el.innerHTML = (n.jr ? `<p class="jr-alert"><a href="#/admin/players/joins">${plural(n.jr, 'new join request')}</a></p>` : '')
        + (n.pf ? `<p class="jr-alert"><a href="#/admin/players/profiles">${n.pf === 1 ? 'A profile' : `${n.pf} profiles`} waiting for approval</a></p>` : '');
    };
    const todoCount = () => { const t = $('#tab-todo'), s = n.ap + n.jr + n.pf + n.ch; if (t) t.textContent = s ? `To do · ${s}` : 'To do'; tdLines(); tdTiles(); };
    const count = v => { n.pf = v; todoCount(); };
    const joinCount = v => { n.jr = v; todoCount(); };
    const approvalCount = v => { n.ap = v; todoCount(); };
    // The numbers at the top of To do: what needs you (all of To do), and from the tracker, waiting on a player and booked.
    let more = null;
    const tdTiles = () => {
      const el = $('#td-tiles'), s = n.ap + n.jr + n.pf + n.ch;
      if (el) el.innerHTML = `<div class="trk-tile${s ? ' you' : ''}"><b>${s}</b><span>For you to do</span></div>`
        + (more ? `<div class="trk-tile"><b>${more.wait}</b><span>Waiting on a player</span></div><div class="trk-tile"><b>${more.booked}</b><span>Booked, to be played</span></div>` : '');
    };
    const chaseCount = (v, x) => { n.ch = v; if (x) more = x; todoCount(); };
    const when = iso => iso ? `${shortDate(iso.slice(0, 10))}, ${new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : '';
    const time = iso => new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' });

    const gate = (problem = '') => {
      out.innerHTML = `<form class="gate" id="gate">
          <label class="gate-field" for="gate-key">Key</label>
          <div class="gate-row"><input type="password" id="gate-key" autocomplete="current-password" aria-describedby="gate-problem">
            <button class="btn" type="submit">Unlock</button></div>
          <p class="gate-problem" id="gate-problem" role="alert">${esc(problem)}</p>
        </form>`;
      const input = $('#gate-key');
      input.focus();
      $('#gate').addEventListener('submit', async e => {
        e.preventDefault();
        const k = input.value.trim();
        if (!k) { $('#gate-problem').textContent = 'Type your key first.'; return; }
        const who = await whoIs(k);
        if (!who) { gate("That key didn't work. Check it and try again."); return; }
        deskKey.set(k);
        deskRole.set(who);
        admin(r); // again, with this key's tabs
      });
    };
    const lock = () => { deskKey.set(''); deskRole.set(''); updateNote = ''; admin(r); };

    const open = async k => {
      out.innerHTML = '<p class="empty">Opening…</p>';
      const lockOnly = note => `<div class="desk-status"><p class="small" id="desk-read">${note || ''}</p><div class="desk-status-tools"><a class="desk-new" href="#/admin/updates">What’s new${dot()}</a><button type="button" class="linkish desk-lock" id="desk-lock">Lock</button></div></div>`;
      // Tabs that don't read the checks themselves still keep To do's count up to date.
      const counts = () => {
        fetch('/api/checks', { headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).then(b => { if (b) { joinCount(b.joins || 0); approvalCount((b.approvals || 0) + (b.toConfirm || 0)); } }).catch(() => {});
        if (tab !== 'tracker') fetch('/api/admin/tracker', { headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).then(b => b && chaseCount(toChase(b.rows).length)).catch(() => {});
        if (tab !== 'players') fetch('/api/admin/profiles', { headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).then(p => p && count(p.waiting.length)).catch(() => {});
      };
      if (!['todo', 'sheet', 'updates'].includes(tab)) counts();
      if (OWNER_TABS[tab]) {
        out.innerHTML = lockOnly() + `<section class="desk-section"><h3 class="ck-h">Site feedback</h3><div id="ow-feedback"></div></section>
          <details class="desk-section ow-more"><summary class="ck-h">All badges</summary><div id="ow-badges"></div></details>`;
        $('#desk-lock').addEventListener('click', lock);
        feedbackBox($('#ow-feedback'), k);
        badgesBox($('#ow-badges'), k);
        return;
      }
      // Site stats: visitors, what they open and read, and how far each player has taken to the site. Both keys.
      if (tab === 'stats') {
        out.innerHTML = lockOnly() + '<div id="ow-traffic"><p class="empty">Loading…</p></div>';
        $('#desk-lock').addEventListener('click', lock);
        trafficAdmin($('#ow-traffic'), k);
        return;
      }
      if (tab === 'tracker') {
        out.innerHTML = lockOnly() + '<div id="trk-admin"><p class="empty">Loading…</p></div>';
        $('#desk-lock').addEventListener('click', lock);
        trackerAdmin($('#trk-admin'), k, 'all', chaseCount);
        return;
      }
      // News: the articles on Home, then the round-up message for WhatsApp groups.
      if (tab === 'news') {
        out.innerHTML = lockOnly() + `<div id="nw-admin"><p class="empty">Loading…</p></div>
          <section class="desk-section ru-sec"><h3 class="ck-h">Round-up message for WhatsApp</h3><div id="ru-admin"></div></section>`;
        $('#desk-lock').addEventListener('click', lock);
        newsAdmin($('#nw-admin'), k);
        roundupAdmin($('#ru-admin'));
        return;
      }
      // Players: join requests, adding or changing a player, profiles to approve, profile links. Each opens and
      // closes on its title, so the page stays short; one with something waiting starts open.
      if (tab === 'players') {
        const sec = (id, title, inner) => `<details class="pl-sec" id="${id}"><summary><span class="pl-t">${title}</span><span class="pl-n" id="${id}-n"></span></summary><div class="pl-body">${inner}</div></details>`;
        out.innerHTML = lockOnly(updateNote) + sec('pl-joins', 'Join requests', '<div id="jr-admin"><p class="empty">Loading…</p></div>')
          + sec('pl-add', 'Add or change a player', addPlayerBox()) + '<div id="pf-admin"></div>';
        updateNote = '';
        $('#desk-lock').addEventListener('click', lock);
        const to = { joins: 'pl-joins', add: 'pl-add', profiles: 'pl-waiting', links: 'pl-links' }[r.arg2];
        const show = () => { const el = to && $(`#${to}`); if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); } };
        joinAdmin($('#jr-admin'), k, v => { joinCount(v); const c = $('#pl-joins-n'); if (c) c.textContent = v || ''; if (v) $('#pl-joins').open = true; });
        if (to === 'pl-add' || joinPrefill) $('#pl-add').open = true;
        addPlayerForm(k);
        profileAdmin($('#pf-admin'), k, count).then(show);
        return;
      }
      const res = await fetch(`/api/checks${tab === 'sheet' ? '?fresh' : ''}`, { headers: { 'x-admin-key': k } });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) { deskKey.set(''); gate('That key no longer works. Type it again.'); return; }
      if (!res.ok) { out.innerHTML = `<p class="pf-error">The admin page couldn't be loaded (${esc(body.error || res.status)}). Try again in a minute.</p>`; return; }
      fetch('/api/admin/profiles', { headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).then(p => p && count(p.waiting.length)).catch(() => {});
      joinCount(body.joins || 0);
      approvalCount((body.approvals || 0) + (body.toConfirm || 0));
      const sheetLine = body.error ? `<span class="pf-error-inline">The sheet couldn't be read just now (${esc(body.error)}).</span>` : `Sheet read at ${time(body.loadedAt)}.`;

      if (tab === 'updates') {
        const fresh = new Set(unseenNews().map(x => x.id));
        out.innerHTML = lockOnly() + newsBox(fresh);
        if (NEWS.length) newsSeen.set(NEWS[0].id); // seen now: the dot goes, the New labels stay until next time
        const d = $('#news-dot'); if (d) d.remove();
        $('#desk-lock').addEventListener('click', lock);
        const more = $('#news-more');
        if (more) more.addEventListener('click', () => { for (const li of document.querySelectorAll('.news li[hidden]')) li.hidden = false; more.remove(); });
        return;
      }
      // To do: everything waiting on you, with its buttons. The sheet's rule warnings are a line at the end.
      if (tab === 'todo') {
        out.innerHTML = lockOnly() + `<div class="trk-tiles" id="td-tiles"></div><div id="td-lines"></div>
          <div id="ap-admin"><p class="empty">Loading…</p></div>
          <section class="desk-section"><h3 class="desk-count">Chase or decide</h3><div id="trk-admin"><p class="empty">Loading…</p></div></section>
          `;
        $('#desk-lock').addEventListener('click', lock);
        tdLines();
        approvalAdmin($('#ap-admin'), k, approvalCount);
        trackerAdmin($('#trk-admin'), k, 'todo', chaseCount);
        return;
      }

      ck = { k, body, sheetLine, lockOnly };
      drawChecks();
    };
    // "OK, clear" takes a check off the list (on every device); "Bring back" in Cleared puts it back.
    let ck = null;
    out.addEventListener('click', async e => {
        const b = e.target.closest('[data-ck-clear], [data-ck-back], [data-ck-clear-changes]');
        if (!b || !ck) return;
        const { k, body } = ck;
        const back = !!b.dataset.ckBack;
        // Clear all: every change in the sheet listed now.
        const keys = b.dataset.ckClearChanges !== undefined ? body.warnings.filter(w => w.kind === 'change').map(w => w.key) : [b.dataset.ckClear || b.dataset.ckBack];
        b.disabled = true;
        const r = await fetch('/api/checks/clear', { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys, back }) }).catch(() => null);
        if (!r || !r.ok) { b.disabled = false; alert('That didn’t go through: try again.'); return; }
        const from = back ? body.cleared : body.warnings, to = back ? body.warnings : body.cleared;
        for (const key of keys) { const i = from.findIndex(w => w.key === key); if (i >= 0) to.push(...from.splice(i, 1)); }
        body.warnings.sort((a, c) => (c.date || '').localeCompare(a.date || ''));
        drawChecks();
      });
    // The Checks tab: what breaks a rule (a card each: who, what's wrong, what to do, the sheet row, OK, clear),
    // what changed in the sheet lately (just so he knows), who's off the ladder, and what he's cleared.
    function drawChecks() {
      const { k, body, sheetLine, lockOnly } = ck;
      const tabs = (body.sheet && body.sheet.tabs) || {};
      // "Fixtures row 18" → a link to that row of the sheet; "Players tab" → that tab.
      const rowLink = where => {
        const m = /^(.+?) (?:rows? (\d+)|tab)/.exec(where || '');
        if (!body.sheet || !m) return where ? `<span class="ck-where">${esc(where)}</span>` : '';
        const gid = Object.entries(tabs).find(([t]) => t.toLowerCase() === m[1].toLowerCase());
        const url = `${body.sheet.url}${gid ? `#gid=${gid[1]}${m[2] ? `&range=A${m[2]}` : ''}` : ''}`;
        return `<a class="ck-where" href="${esc(url)}" target="_blank" rel="noopener">${esc(where)} ↗</a>`;
      };
      const byDate = (a, b) => (b.date || '').localeCompare(a.date || '');
      const act = body.warnings.filter(w => w.kind !== 'change').sort(byDate);
      const changes = body.warnings.filter(w => w.kind === 'change').sort(byDate);
      const cleared = (body.cleared || []).slice().sort(byDate);
      const off = body.off || [];
      const card = w => `<li class="ck-card">
          <div class="ck-top"><b class="ck-who">${esc(w.who || (w.where || 'The sheet').replace(/ row.*$/, ''))}</b><span class="ck-date">${shortDate(w.date)}</span></div>
          <p class="ck-what">${esc(w.text)}</p>
          ${w.fix ? `<p class="ck-fix">${esc(w.fix)}</p>` : ''}
          <div class="ck-foot">${rowLink(w.where)}<button type="button" class="ck-ok" data-ck-clear="${esc(w.key)}">OK, clear</button></div>
        </li>`;
      const bits = [act.length ? `<b>${act.length} to look at</b>` : '<b>Nothing to look at</b>'];
      if (changes.length) bits.push(`${changes.length} ${changes.length === 1 ? 'change' : 'changes'} in the sheet lately`);
      if (off.length) bits.push(`${off.length} off the ladder`);
      out.innerHTML = `
        ${lockOnly(updateNote || sheetLine)}
        <p class="ck-sum">${bits.join(' · ')}</p>
        <section class="desk-section">
          <h3 class="ck-h">To look at</h3>
          ${act.length ? `
            <ul class="ck-list">${act.map(card).join('')}</ul>` : '<p class="empty">Nothing in the sheet breaks the rules.</p>'}
        </section>
        ${changes.length ? `<section class="desk-section">
          <div class="ck-head"><h3 class="ck-h">Changed in the sheet <span class="ck-sub">· last 2 weeks</span></h3>${changes.length > 1 ? '<button type="button" class="ck-ok" data-ck-clear-changes>Clear all</button>' : ''}</div>
          <ul class="ck-log">${changes.map(w => `<li class="ck-chg"><span><span class="ck-d">${shortDate(w.date)}${w.where ? ` · ${esc(w.where)}` : ''}</span>${esc(w.text)}</span><button type="button" class="ck-ok" data-ck-clear="${esc(w.key)}">Clear</button></li>`).join('')}</ul>
        </section>` : ''}
        ${off.length ? `<section class="desk-section">
          <h3 class="ck-h">Off the ladder</h3>
          <ul class="ck-log">${off.map(o => `<li><b>${esc(o.name)}</b> <span class="muted">left #${o.at} on ${shortDate(o.from)} · ${o.until ? `back on ${fmtDate(o.until)}, at #${o.at}` : 'until further notice'}</span></li>`).join('')}</ul>
        </section>` : ''}
        ${cleared.length ? `<details class="desk-section ck-cleared"><summary>Cleared (${cleared.length})</summary>
          <ul class="ck-log">${cleared.map(w => `<li><span class="ck-d">${shortDate(w.date)} · ${esc(w.who || w.where)}</span>${esc(w.text)} <button type="button" class="ck-back" data-ck-back="${esc(w.key)}">Bring back</button></li>`).join('')}</ul>
        </details>` : ''}
        ${updatesBox(body, sheetLine, when)}`;
      updateNote = '';
      $('#desk-lock').addEventListener('click', lock);
      updatesActions(k, time, when);
    }

    if (saved) open(saved); else gate();
  }

  // ---------- approvals (admin) ----------
  // Results entered on the players' pages (from the moment one player enters it, with a tick for each player who
  // has confirmed it), then match times they've agreed, oldest first. A result: Finalise (into the sheet, the
  // ladder moves) or Not approved (back to them to enter again). A time: Approve (Confirmed) or Not approved (back
  // to them to agree another). Then a WhatsApp to each player.
  // The challenge tracker: a line per challenge, its five steps as dots (filled: done on the site; hollow-filled:
  // done in the sheet by hand; a cross where it was called off), and where it is now. Tapping a line shows who did
  // each step and when.
  // The Challenges tab: every open challenge in one of three groups, by whose move it is. For you (he has
  // something to do: approve, confirm, sort out, chase or decide, or it's his own match), Waiting on a player, and
  // Booked (just to be played). One line each: when, who, what happens next, and a button only where he can act.
  // Tapping a line opens its steps (who did each, and when) and its row in the sheet. Finished ones fold away.
  // ---------- weekly round-up (admin) ----------
  // A message for club and league WhatsApp groups: the feature match first (WhatsApp shows a picture for the first
  // link in a message only, so the message arrives with the match's picture), then the results, the closest match,
  // what's coming up, new players and the join link. Made from the site's own data; Fin can edit it before copying.
  const RU_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const RU_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ruDay = iso => { const d = dt(iso); return `${RU_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${RU_MONTHS[d.getUTCMonth()].slice(0, 3)}`; };
  function ruRange(a, b) {
    const x = dt(a), y = dt(b);
    if (a === b) return `${RU_DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${RU_MONTHS[x.getUTCMonth()]}`;
    return x.getUTCMonth() === y.getUTCMonth()
      ? `${RU_DAYS[x.getUTCDay()]} ${x.getUTCDate()} – ${RU_DAYS[y.getUTCDay()]} ${y.getUTCDate()} ${RU_MONTHS[y.getUTCMonth()]}`
      : `${ruDay(a)} – ${ruDay(b)}`;
  }
  const andList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
  function roundupText(from, until) {
    const N = k => P(k).name, site = location.origin;
    const lines = [`🎾 *${D.settings.ladderName} – the week*`, `_${ruRange(from, D.today)}_`];
    // The feature match, first: its link is the message's picture.
    const ft = featureMatch();
    if (ft) {
      const c = P(ft.challenger), d = P(ft.defender);
      const what = isTitle(ft) ? 'Title match' : 'Feature match';
      lines.push('', `⭐ *${what}: ${[ft.matchDate ? ruDay(ft.matchDate) : '', ft.time ? niceTime(ft.time) : '', ft.venue].filter(Boolean).join(', ')}*`,
        `#${c.rank} ${c.name} v #${d.rank} ${d.name}${ft.outside ? ` – ${ft.event || ft.label}` : ''}`, `${site}/s/f/${encodeURIComponent(ft.id)}`);
    }
    // Results: the climbs first, then the rest, newest first.
    const res = D.matches.filter(m => m.counts && m.date >= from && m.date <= D.today)
      .sort((a, b) => (b.moved ? 1 : 0) - (a.moved ? 1 : 0) || b.date.localeCompare(a.date));
    if (res.length) {
      lines.push('', '*Results*');
      for (const m of res) {
        const score = m.type === 'forfeit' ? 'by walkover' : m.score || '';
        const kind = m.type === 'challenge' || m.type === 'forfeit' ? '' : ` (${String(m.label || '').toLowerCase()})`;
        lines.push(m.placed ? `• ${N(m.w)} beat ${N(m.l)} ${score} – placed at #${m.placed} (placement match)`
          : m.moved
          ? `▲ ${N(m.w)} (#${m.wRank}) beat ${N(m.l)} ${score} – ${landed(m) === 1 ? 'the new #1' : `climbs to #${landed(m)}`}${kind}`
          : `• ${N(m.w)} beat ${N(m.l)} ${score}${m.type === 'challenge' && m.wRank && m.lRank && m.wRank < m.lRank ? ` – holds #${m.wRank}` : ''}${kind}`);
      }
      // The closest match: one that went to a deciding set or a tiebreak, the tightest of them.
      const close = res.filter(m => m.type !== 'forfeit').map(m => {
        const r = readScore(m.score), sets = r ? r.sets : [];
        const games = sets.reduce((t, x) => t + setGames(x)[0] - setGames(x)[1], 0);
        const decider = sets.length >= 3 || /\[\d+-\d+\]/.test(m.score);
        return { m, decider, tb: sets.some(x => (x.w === 7 && x.l === 6) || (x.w === 6 && x.l === 7)), score: (decider ? 100 : 0) - games };
      }).filter(x => x.decider || x.tb).sort((a, b) => b.score - a.score)[0];
      if (close) {
        const m = close.m, mtb = String(m.score).match(/\[(\d+)-(\d+)\]/);
        const won = m.moved || m.placed ? `took #${landed(m)}` : `beat ${N(m.l)}`;
        lines.push('', `🔥 *Closest match:* ${N(m.w)} ${mtb ? `${won} in a match tie-break, ${mtb[1]}-${mtb[2]}` : close.decider ? `${won} in three sets, ${m.score}` : `${won} ${m.score}`}`);
      }
    }
    // Coming up: confirmed matches not yet on court, to the chosen day; the ones still being arranged, counted.
    const next = everyFx().filter(f => f !== ft && f.status === 'confirmed' && !isMoving(f) && f.matchDate && f.matchDate >= D.today && f.matchDate <= until && !courtState(f))
      .sort((a, b) => a.matchDate.localeCompare(b.matchDate) || (niceTime(a.time) || '99').localeCompare(niceTime(b.time) || '99'));
    const arranging = D.fixtures.filter(f => ['requested', 'finalising'].includes(f.status) || (f.status === 'confirmed' && isMoving(f))).length;
    if (next.length || arranging) {
      lines.push('', '*Coming up*');
      for (const f of next) {
        const c = P(f.challenger), d = P(f.defender);
        lines.push(`${ruDay(f.matchDate)}${f.time ? `, ${niceTime(f.time)}` : ''} – #${c.rank} ${c.name} v #${d.rank} ${d.name}${f.outside ? ` – ${f.event || f.label}` : ''}${f.venue ? ` (${f.venue})` : ''}`);
      }
      if (arranging) lines.push(`${next.length ? 'Plus ' : ''}${plural(arranging, `${next.length ? 'more ' : ''}challenge`)} being arranged.`);
    }
    const fresh = Object.values(D.players).filter(p => p.rank && p.joined && p.joined >= from && p.joined <= D.today).map(p => p.name);
    if (fresh.length) lines.push('', `👋 *Welcome* ${andList(fresh)}`);
    const on = Object.values(D.players).filter(p => p.rank);
    const clubs = new Set(on.map(p => p.club).filter(Boolean)).size;
    lines.push('', `${on.length} players from ${plural(clubs, 'club')}. Year-round men’s singles, players from every club welcome.`,
      `Join: ${site}/#/join`, `Full ladder: ${site}`);
    return lines.join('\n');
  }
  function roundupAdmin(box) {
    const from0 = Ladder.addDays(D.today, -6), until0 = Ladder.addDays(D.today, 7);
    box.innerHTML = `<div class="ru">
        <div class="ru-dates">
          <label>Results from <input type="date" id="ru-from" value="${from0}" max="${D.today}"></label>
          <label>Matches up to <input type="date" id="ru-until" value="${until0}" min="${D.today}"></label>
        </div>
        <textarea id="ru-text" class="ru-text" rows="22" aria-label="The round-up message"></textarea>
        <p class="btns"><button type="button" class="btn" id="ru-copy">Copy</button>
          <a class="btn ghost" id="ru-wa" target="_blank" rel="noopener">Send in WhatsApp</a></p>
      </div>`;
    const text = $('#ru-text'), from = $('#ru-from'), until = $('#ru-until'), waBtn = $('#ru-wa');
    const sync = () => { waBtn.href = `https://wa.me/?text=${encodeURIComponent(text.value)}`; };
    const write = () => { text.value = roundupText(from.value || from0, until.value || until0); sync(); };
    from.addEventListener('change', write);
    until.addEventListener('change', write);
    text.addEventListener('input', sync);
    $('#ru-copy').addEventListener('click', async e => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(text.value); } catch { text.select(); document.execCommand('copy'); }
      b.textContent = 'Copied';
      setTimeout(() => { b.textContent = 'Copy'; }, 2000);
    });
    write();
  }

  // The Challenges tab: every challenge (open, and finished in the last 45 days), to find and edit. Edit opens one
  // under its line: when and where, a result (for a player not on the site), or closing it. Check shows exactly what
  // goes into its Fixtures row; Save writes it, then offers a WhatsApp to each player.
  function challengeEditor(box, k, data, h) {
    const api = body => fetch('/api/admin/challenge', { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(async x => { const b = await x.json().catch(() => ({})); if (!x.ok) throw new Error(b.error || x.status); return b; });
    const all = x => [...x.rows, ...(x.outside || [])]; // the challenges, and the outside matches (Add a match)
    venueSet(data);
    let rows = all(data), filter = 'open', find = '', openId = '', step = null, act = {}; // step: { plan } once saved; act: the action picked, by challenge
    const booked = r => ['confirmed', 'approval', 'rain'].includes(r.status) && !r.end;
    const moving = r => /^(Being moved|Move with)/.test(r.now || '');
    const toClear = r => r.open && /^Cancelled by .* for you to clear$/.test(r.now || '');
    const isBooked = r => r.open && r.status === 'confirmed' && !moving(r) && !toClear(r); // a time agreed, nothing to sort out: the rest are Open
    const pill = r => r.voided ? ['Void', 'done'] : r.end ? [h.ends(r), 'done'] : !r.open ? [r.status === 'forfeit' ? 'Forfeit' : /^No result/.test(r.now) ? 'No result' : 'Played', 'done']
      : toClear(r) ? ['Cancelled: to clear', 'wait'] : moving(r) ? ['Being moved', 'move'] : r.status === 'approval' ? ['To approve', 'wait'] : r.status === 'rain' ? ['Rained out', 'wait']
      : r.status === 'confirmed' ? ['Booked', 'book'] : ['No time yet', 'wait'];
    const line = r => `${r.outside ? `${esc(matchWhat(r))} · ` : ''}${lineOf(r)}`;
    const lineOf = r => !r.open ? esc(r.now) : booked(r) && r.matchDate
      ? `${fmtDate(r.matchDate)}${r.time ? `, ${esc(niceTime(r.time))}` : ''}${r.venue ? ` · ${esc(r.venue)}` : ''}${r.format ? ` · ${esc(r.format)}` : ''}` : esc(r.now);
    const shown = () => rows.filter(r => r.id === openId || (filter === 'all' || (filter === 'open' ? r.open && !isBooked(r) : filter === 'booked' ? isBooked(r) : !r.open))
      && (!find || `#${r.id} ${r.challenger} ${r.defender} ${r.outside ? matchWhat(r) : ''}`.toLowerCase().includes(find)))
      // Done: the most recently played first (by the day it was played, else the day it ended).
      .sort(filter === 'done' ? (x, y) => doneDay(y).localeCompare(doneDay(x)) || String(y.time || '').localeCompare(String(x.time || '')) : () => 0);
    const doneDay = r => r.matchDate || r.endedOn || r.opened || '';
    const nice = v => /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v;
    const opt = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
    // One match open: what it is, then one thing to do at a time (enter the result, change the time, or close it),
    // picked from buttons, the likely one already picked. As Fin fills it in, what will go into the sheet shows
    // under it (and who moves), and one button saves it.
    const ACTS = { result: 'Enter the result', when: 'Change the time', close: 'Close it' };
    const actOf = r => act[r.id] || ((['played', 'forfeit'].includes(r.status) && !r.end) || (booked(r) && r.matchDate && r.matchDate <= D.today) ? 'result' : 'when');
    const HINT = { result: 'Fill in the score. What goes into the sheet shows here before you save.', when: 'Change what you need. What goes into the sheet shows here before you save.', close: 'Pick how it ended. What goes into the sheet shows here before you save.' };
    const editor = r => {
      if (step && step.plan && step.plan.saved) {
        const p = step.plan;
        const tell = (p.messages || []).map(m => `<a class="btn ${p.quiet ? 'ghost ' : ''}small-btn" target="_blank" rel="noopener" href="${esc(m.whatsapp)}">Tell ${esc(m.to.split(' ')[0])} on WhatsApp</a>`).join('');
        return `<div class="ce-check"><div class="pl-flash" role="status"><p><b>Saved.</b> ${esc(p.said || '')}</p>${p.quiet ? '<p class="small muted">No message is needed for a test. If they should know, tell them:</p>' : ''}<p class="btns">${tell}</p></div>
            <p class="btns"><button type="button" class="btn ghost btn-small" data-ce-done>Done</button></p></div>`;
      }
      const played = ['played', 'forfeit'].includes(r.status) && !r.end, now = actOf(r);
      // The balls already in ("Dunlop Fort, new tin", "Other brand, used balls"), picked in the menus.
      const ballBrand = brandOf(r.balls, data.balls);
      const label = k => r.outside && k !== 'result' ? (k === 'when' ? 'Edit the match' : 'Remove it') : k === 'result' && played ? 'Change the result' : k === 'when' && played ? 'Edit the match' : k === 'when' && !r.matchDate ? 'Set the time' : ACTS[k];
      const acts = `<div class="ce-acts" role="group" aria-label="What to do">${Object.keys(ACTS).map(k => `<button type="button" data-ce-act="${k}" aria-pressed="${k === now}"${k === now ? ' class="on"' : ''}>${label(k)}</button>`).join('')}</div>`;
      const will = `<div class="ce-will" aria-live="polite"><p class="muted small">${HINT[now]}</p></div>`;
      const am = r.outside ? amFields(r, data.balls, true) : null;
      const seg = (v, t, on) => `<label><input type="radio" name="winner" value="${esc(v)}"${on ? ' checked' : ''}><span>${esc(t)}</span></label>`, fn = n => String(n || '').split(/\s+/)[0];
      const form = r.outside && now === 'when' ? `<form class="ce-form am-bare am-edit" data-ce="when">
          <div class="am-grid">${typeSeg(r.type, true)}${am.event.replace('placeholder="e.g.', 'placeholder="Event, e.g.')}<div class="am-when">${am.date}${am.time}</div><div class="pf-field"><span>Location</span>${venuePick('venue', r.venue || '', 'Venue')}</div>${ballsRow(data.balls, r.balls)}</div>${will}
          <p class="btns"><button class="btn">Save the match</button></p></form>`
        : r.outside && now === 'close' ? `<form class="ce-form tf-bare" data-ce="close">
          <div class="ce-stack"><label class="pf-field"><span>How</span><select name="how">${opt('cancelled', 'It’s off', true)}${opt('void', 'Void: entered by mistake or a test')}</select></label>
          <label class="pf-field"><span>Why</span><input name="why" maxlength="200" placeholder="Why? (optional, the players see it)"></label></div>${will}
          <p class="btns"><button class="btn ce-warn">Remove the match</button></p></form>`
        : now === 'when' ? `<form class="ce-form tf-bare am-bare am-edit ce-when" data-ce="when">
          <div class="am-grid">${typeSeg('ladder', true)}${amFields({}, data.balls).event.replace('placeholder="e.g.', 'placeholder="Event, e.g.')}</div>
          <div class="pl-slot">
            <label class="pf-field"><span>Date</span><input type="date" name="date" value="${esc(r.matchDate || '')}"></label>
            ${timeField('time')}
            <div class="pf-field"><span>Venue</span>${venuePick('venue', r.venue || D.settings.homeClub || '', 'Venue')}</div>
          </div><div class="ce-fmt">${formatField(data.formats, r.format)}</div>${will}
          <p class="btns"><button class="btn">${played ? 'Save the match' : r.matchDate ? 'Save the new time' : 'Save the time'}</button></p></form>`
        : now === 'result' ? `<form class="ce-form tf-bare rp-form" data-ce="result">
          ${scoreBoxes([{ label: esc(r.challenger), short: fn(r.challenger), win: 'challenger' }, { label: esc(r.defender), short: fn(r.defender), win: 'defender' }], bookedThird(r), false, true)}
          <div class="pf-field pl-format pl-winner"><span>Won by</span><span class="seg" role="radiogroup" aria-label="Who won">${seg('challenger', fn(r.challenger), r.winner === r.challenger)}${seg('defender', fn(r.defender), r.winner === r.defender)}${seg('none', 'No result', played && !r.winner)}</span></div>
          <label class="pf-field pl-format pl-day"><span>Played</span><input type="date" name="date" value="${esc(r.matchDate && r.matchDate <= D.today ? r.matchDate : D.today)}" max="${D.today}"></label>
          ${ballsRow(data.balls, r.balls, !r.outside)}${will}
          <p class="btns"><button class="btn">${played ? 'Save the new result' : 'Save the result'}</button></p></form>`
        : `<form class="ce-form tf-bare" data-ce="close">
          <div class="ce-stack">
            <label class="pf-field"><span>How it ended</span><select name="how">${opt('', 'How did it end?')}${opt('withdrew', `Withdrawn by ${r.challenger}`)}${opt('declined', `Declined by ${r.defender}`)}${opt('cancelled', 'Cancelled')}${opt('forfeit-d', `Forfeit: ${r.defender} didn’t play`)}${opt('forfeit-c', `Forfeit: ${r.challenger} didn’t play`)}${opt('void', 'Void: entered by mistake or a test')}</select></label>
            <label class="pf-field"><span>Why</span><input name="why" maxlength="200" placeholder="Why? (the players see it)"></label>
          </div>${will}
          <p class="btns"><button class="btn ce-warn">Close the challenge</button></p></form>`;
      return `<div class="ce-edit">${r.outside ? '' : h.stepLine(r)}${acts}<div class="ce-body">${form}</div>
        <p class="small muted ce-row-link">${h.rowLink(r)}</p></div>`;
    };
    const item = r => {
      const [label, cls] = pill(r);
      return `<li class="ce-it${r.id === openId ? ' on' : ''}" data-ce-id="${esc(r.id)}"><div class="ce-row"><span class="trk-id">#${esc(r.id)}</span>
        <span class="ce-mid"><b>${esc(r.challenger)} ${r.outside ? 'v' : '→'} ${esc(r.defender)}</b><span class="ce-pill ${cls}">${esc(label)}</span><span class="ce-line">${line(r)}</span></span>
        <button type="button" class="btn ghost btn-small" data-ce-edit>${r.id === openId ? 'Close' : 'Edit'}</button></div>
        ${r.id === openId ? `<div class="ce-pane">${editor(r)}</div>` : ''}</li>`;
    };
    const count = f => rows.filter(r => f === 'open' ? r.open && !isBooked(r) : f === 'booked' ? isBooked(r) : !r.open).length;
    const chips = () => [['open', 'Open'], ['booked', 'Booked'], ['done', 'Done'], ['all', 'All']].map(([f, l]) => `<button type="button" data-ce-f="${f}"${f === filter ? ' class="on"' : ''}>${l}${f === 'all' ? '' : ` · ${count(f)}`}</button>`).join('');
    const drawList = () => {
      const list = shown();
      $('#ce-chips').innerHTML = chips();
      $('#ce-list').innerHTML = list.length ? list.map(item).join('') : '<li class="pl-none">–</li>';
      const r = rows.find(x => x.id === openId);
      if (r && !step) { const f = box.querySelector('[data-ce="when"]'); if (f) setTime(f, 'time', /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : ''); }
      // A result already in goes into the boxes, the challenger's games first (the sheet has it from the winner's side).
      const rf = r && !step && box.querySelector('[data-ce="result"]');
      if (rf) scoreFill(rf, r.winner === r.defender ? String(r.score || '').replace(/(\d{1,2})\s*[-–:\/]\s*(\d{1,2})/g, '$2-$1') : r.score);
    };
    box.innerHTML = `<div class="ce-bar"><div class="ce-chips" id="ce-chips"></div>
      <input type="search" id="ce-find" placeholder="Find a player or #" aria-label="Find a challenge"></div>
      <div id="ce-new">${amBar(true)}</div>
      <ul class="ce-list" id="ce-list"></ul>`;
    drawList();
    $('#ce-find').addEventListener('input', e => { find = e.target.value.trim().toLowerCase().replace(/^#/, '#'); drawList(); });
    const reload = async () => {
      const x = await fetch('/api/admin/tracker', { headers: { 'x-admin-key': k } }).then(r => r.ok ? r.json() : null).catch(() => null);
      if (x) rows = all(x);
    };
    box.onclick = async e => {
      const f = e.target.closest('[data-ce-f]');
      if (f) { filter = f.dataset.ceF; drawList(); return; }
      const add = e.target.closest('[data-ce-add]');
      if (add) {
        const open = add.dataset.ceAdd === 'am-open';
        $('#ce-new').innerHTML = open ? amForm({ admin: true, balls: data.balls }) : amBar(true);
        calmFocus($('#ce-new').querySelector(open ? '.am-type input' : 'button'));
        return;
      }
      const li = e.target.closest('[data-ce-id]');
      if (!li) return;
      if (e.target.closest('[data-ce-edit]')) { openId = openId === li.dataset.ceId ? '' : li.dataset.ceId; step = null; drawList(); return; }
      const pickAct = e.target.closest('[data-ce-act]');
      if (pickAct) { act[li.dataset.ceId] = pickAct.dataset.ceAct; drawList(); return; }
      if (e.target.closest('[data-ce-back]')) { step = null; drawList(); return; }
      if (e.target.closest('[data-ce-done]')) { step = null; openId = ''; rows = rows.filter(r => !r.voided); drawList(); return; }
      const save = e.target.closest('[data-ce-save]');
      if (save) {
        save.disabled = true;
        try { step.plan = await api({ ...step.body, confirm: true }); await reload(); drawList(); load(true); }
        catch (err) { save.disabled = false; save.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
      }
    };
    box.onsubmit = async e => {
      const made = e.target.closest('[data-ce-new]');
      if (made) {
        e.preventDefault();
        const btn = made.querySelector('[type=submit]'), m = amRead(made);
        const err = t => { made.querySelectorAll('.am-err').forEach(x => x.remove()); if (t) made.querySelector('.btns').insertAdjacentHTML('beforebegin', `<p class="am-err" role="alert">${esc(t)}</p>`); };
        err(m.error);
        if (m.error) return;
        btn.disabled = true;
        try {
          const x = await fetch('/api/admin/add-match', { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(m) });
          const out = await x.json().catch(() => ({}));
          if (!x.ok) throw new Error(out.error || x.status);
          await reload();
          $('#ce-new').innerHTML = `<div class="pl-flash" role="status"><p>${esc(out.said)}</p><p class="btns">${out.messages.map(t => `<a class="btn small-btn" target="_blank" rel="noopener" href="${esc(t.whatsapp)}">Tell ${esc(t.to.split(' ')[0])} on WhatsApp</a>`).join('')}</p></div>${amBar(true)}`;
          filter = 'booked'; step = null; openId = out.over ? out.id : ''; // already played: its score is next
          drawList();
          load(true);
        } catch (e2) { btn.disabled = false; err(e2.message); }
        return;
      }
      const form = e.target.closest('[data-ce]');
      if (!form) return;
      e.preventDefault();
      // One button: it goes straight into the sheet (the server checks it again against the sheet as it is now).
      const body = { id: openId, kind: form.dataset.ce, ...Object.fromEntries(new FormData(form)), confirm: true };
      const btn = form.querySelector('.btns .btn');
      btn.disabled = true;
      form.querySelectorAll('.pf-error-inline').forEach(x => x.remove());
      try {
        step = { plan: await api(body) };
        const was = rows.find(x => x.id === openId);
        await reload();
        if (was && !rows.some(x => x.id === openId)) rows.push({ ...was, voided: true }); // void: off the tracker now
        drawList(); load(true);
      }
      catch (err) { btn.disabled = false; btn.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
    };
    // What will go into the sheet, worked out by the server as Fin fills it in (nothing is saved until he taps Save).
    let wait = null, asked = 0;
    const willOf = form => {
      const v = Object.fromEntries(new FormData(form)), box2 = form.querySelector('.ce-will');
      if (!box2) return;
      const hint = HINT[form.dataset.ce];
      if (form.dataset.ce === 'result' && (!v.score || !v.winner)) { box2.innerHTML = `<p class="muted small">${!v.score ? hint : 'Pick who won.'}</p>`; return; }
      if (form.dataset.ce === 'close' && !v.how) { box2.innerHTML = `<p class="muted small">${hint}</p>`; return; }
      const n = ++asked;
      api({ id: openId, kind: form.dataset.ce, ...v }).then(p => {
        if (n !== asked) return;
        box2.innerHTML = `<p class="ce-will-h">Goes into the sheet</p><ul class="ce-diff">${p.changes.map(c => `<li><span>${esc(c.what)}</span><span>${c.was ? `<s>${esc(nice(c.was))}</s>${c.now ? ' → ' : ''}` : ''}${c.now ? `<b>${esc(nice(c.now))}</b>` : ''}</span></li>`).join('')}</ul>
          ${p.note ? `<p class="small ce-note">${esc(p.note.replace(/\.\.$/, '.'))}</p>` : ''}${p.canWrite ? '' : '<p class="small pf-error">The site can’t write to the sheet: change the Fixtures tab by hand.</p>'}`;
      }).catch(err => { if (n === asked) box2.innerHTML = `<p class="small muted">${/Nothing would change/.test(err.message) ? 'Nothing has changed yet.' : esc(err.message)}</p>`; });
    };
    const soon = e => { const form = e.target.closest && e.target.closest('[data-ce]'); if (!form) return; clearTimeout(wait); wait = setTimeout(() => willOf(form), 350); };
    box.addEventListener('input', soon);
    box.addEventListener('change', soon);
  }

  // What To do lists from the tracker: what needs you, less results and times to approve (To do lists those itself).
  const toChase = rows => rows.filter(r => r.board && r.board.group === 'you' && !(r.board.act && r.board.act.kind === 'approvals'));
  async function trackerAdmin(box, k, mode = 'all', onCount = () => {}) {
    const res = await fetch('/api/admin/tracker', { headers: { 'x-admin-key': k } });
    if (!res.ok) { box.innerHTML = '<p class="empty">The tracker isn’t available just now.</p>'; return; }
    const { rows, outside = [], steps, sheet, formats = [], balls = [], venues = [], clubs = [] } = await res.json();
    const at = iso => iso ? (iso.length > 10 ? `${shortDate(iso.slice(0, 10))}, ${iso.slice(11, 16)}` : shortDate(iso)) : '';
    const day = iso => iso === D.today ? 'Today' : fmtDate(iso).replace(/,.*$/, '') + ` ${+iso.slice(8, 10)}`;
    const ends = r => r.end === 'declined' ? 'Declined' : r.end === 'withdrew' ? 'Withdrawn' : 'Cancelled';
    // The steps as a line of dots with who and when under each.
    const stepLine = r => {
      const last = r.steps.reduce((n, x, i) => (x.done ? i : n), -1);
      return `<ol class="trk-tl">${r.steps.map((x, i) => {
        const cur = !r.end && r.open && i === last + 1, cut = r.end && i === last + 1;
        if (r.end && i > last + 1) return '';
        const sub = cut ? `${esc(r.endBy || 'in the sheet')}${r.endAt ? `<br>${at(r.endAt)}` : ''}` : x.done ? (x.hand ? `in the sheet${x.at ? `<br>${at(x.at)}` : ''}` : `${esc(x.by)}<br>${at(x.at)}`) : cur ? 'next' : '';
        return `<li class="${cut ? 'x' : x.done ? (x.hand ? 'h' : 'd') : cur ? 'cur' : ''}">${cut ? ends(r) : esc(steps[i])}<em>${sub}</em></li>`;
      }).join('')}</ol>`;
    };
    const rowLink = r => sheet && r.row ? `<a class="trk-sheet" href="${esc(sheet)}${sheet.includes('#gid') ? `&range=A${r.row}` : ''}" target="_blank" rel="noopener">Fixtures row ${r.row} ↗</a>` : '';
    const btn = (a, i) => {
      if (!a) return '';
      if (a.kind === 'approvals') return `<a class="btn btn-small" href="#/admin/approvals">${esc(a.label)}</a>`;
      if (a.kind === 'link') return `<button type="button" class="btn ghost btn-small" data-trk-link="${esc(a.key)}" data-name="${esc(a.name)}">${esc(a.label)}</button>`;
      if (a.wa && a.wa.length) return a.wa.length === 1 ? `<a class="btn ghost btn-small" target="_blank" rel="noopener" href="${esc(a.wa[0].url)}">${esc(a.label)} ${esc(a.wa[0].to.split(' ')[0])}</a>`
        : `<details class="trk-wa"><summary class="btn ghost btn-small">${esc(a.label)}</summary>${a.wa.map(w => `<a target="_blank" rel="noopener" href="${esc(w.url)}">${WA_ICON}${esc(w.to)}</a>`).join('')}</details>`;
      return '';
    };
    const tag = t => `<span class="trk-tag ${esc(t.k)}">${esc(t.t)}</span>`;
    const card = (r, group) => {
      const b = r.board;
      const left = group === 'booked'
        ? `<b>${day(r.matchDate)}</b>${r.time ? esc(niceTime(r.time)) : ''}`
        : group === 'player' ? `<b>${r.board.since ? plural(r.board.since, 'day') : 'Today'}</b>waiting`
        : ['requested', 'finalising', 'rain'].includes(r.status) && b.left !== null && b.left !== undefined ? `<b>${b.left < 0 ? 'Over' : b.left === 0 ? 'Last day' : plural(b.left, 'day')}</b>${b.left < 0 ? 'window ended' : 'left in window'}`
        : r.matchDate ? `<b>${day(r.matchDate)}</b>${r.time ? esc(niceTime(r.time)) : ''}` : '<b>–</b>';
      const next = [b.b ? `<b>${esc(b.b)}</b>` : '', esc(b.t || '')].filter(Boolean).join(' ');
      return `<li class="trk-c trk-${group}"><details><summary>
          <span class="trk-when">${left}</span>
          <span class="trk-mid"><span class="trk-who"><span class="trk-id">#${esc(r.id)}</span>${esc(r.challenger)} → ${esc(r.defender)}${b.tags.filter(x => x.k !== 'me').map(tag).join('')}</span>
            <span class="trk-next">${next}</span></span>
          </summary>
        <div class="trk-more">${stepLine(r)}<p class="small muted">${r.site ? 'Made on the site.' : 'Made in the sheet.'}${b.deadline ? ` To be played by ${fmtDate(b.deadline)}.` : ''} ${rowLink(r)}</p></div>
      </details>${b.act ? `<span class="trk-act">${btn(b.act)}</span>` : ''}</li>`;
    };
    const by = g => rows.filter(r => r.board && r.board.group === g);
    const you = by('you').sort((a, b) => a.board.urgent - b.board.urgent);
    const wait = by('player').sort((a, b) => b.board.since - a.board.since);
    const booked = by('booked').sort((a, b) => (a.matchDate || '9').localeCompare(b.matchDate || '9') || (a.time || '').localeCompare(b.time || ''));
    const done = rows.filter(r => !r.open && !(r.board && r.board.group === 'you'));
    const count = done.reduce((o, r) => { const w = r.end ? ends(r).toLowerCase() : /^No result/.test(r.now) ? 'no result' : r.status === 'forfeit' ? 'forfeit' : 'played'; o[w] = (o[w] || 0) + 1; return o; }, {});
    const tile = (n, label, cls = '') => `<div class="trk-tile${cls}"><b>${n}</b><span>${label}</span></div>`;
    const group = (title, sub, hint, list, g, empty) => `<section class="trk-g">
        <h3 class="ck-h trk-h">${title} <small>${sub}</small></h3><p class="ck-hint">${hint}</p>
        ${list.length ? `<ul class="trk-list">${list.map(r => card(r, g)).join('')}</ul>` : `<p class="empty">${empty}</p>`}</section>`;
    const finished = r => `<li><span class="trk-id">#${esc(r.id)}</span>${esc(r.challenger)} → ${esc(r.defender)} <span class="muted">· ${esc(r.now)}</span></li>`;
    // On To do: only what needs you, less results and times to approve (To do lists those above, with their buttons).
    const todoList = () => {
      const mine = toChase(you);
      return mine.length ? `
        <ul class="trk-list">${mine.map(r => card(r, 'you')).join('')}</ul>` : '<p class="empty">Nothing to chase.</p>';
    };
    onCount(toChase(you).length, { wait: wait.length, booked: booked.length });
    if (mode !== 'todo') { challengeEditor(box, k, { rows, outside, formats, balls, venues, clubs }, { stepLine, day, ends, rowLink }); return; }
    box.innerHTML = todoList();
    box.onclick = async e => {
      const b = e.target.closest('[data-trk-link]');
      if (!b) return;
      if (!confirm(`Send ${b.dataset.name} a new link? Their old one stops working.`)) return;
      b.disabled = true;
      const r = await fetch(`/api/admin/link/${encodeURIComponent(b.dataset.trkLink)}`, { method: 'POST', headers: { 'x-admin-key': k } }).then(x => x.ok ? x.json() : null).catch(() => null);
      if (!r) { b.disabled = false; alert('That didn’t go through: try again.'); return; }
      window.open(r.whatsapp, '_blank', 'noopener');
      b.textContent = 'Link made: send the WhatsApp';
    };
  }

  async function approvalAdmin(box, k, approvalCount) {
    const api = (path, body) => fetch(path, body ? { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { 'x-admin-key': k } })
      .then(async x => { const b = await x.json().catch(() => ({})); if (!x.ok) throw new Error(b.error || x.status); return b; });
    let list = [], checks = [], canWrite = false;
    const done = []; // answered on this visit, with their messages
    try { ({ approvals: list, checks = [], canWrite } = await api('/api/admin/approvals')); }
    catch (e) { box.innerHTML = `<p class="pf-error">The approvals couldn't be loaded (${esc(e.message)}). Try again in a minute.</p>`; return; }
    const card = (a, i) => {
      const f1 = n => esc(String(n || '').split(/\s+/)[0]);
      const what = a.stage === 'jump'
        ? `<p class="jr-tennis"><b>${esc(a.winner)} won ${esc(a.score)}</b> <span class="muted">· played ${shortDate(a.played)}</span></p>
           <p class="jr-phone">${esc(a.loser)} retired ${a.rule === 'ahead' ? `with ${f1(a.winner)} ahead` : `when ${f1(a.winner)} wasn’t ahead`}, so ${f1(a.winner)} chooses how far up to go. Until then they stay at #${a.from}. <a target="_blank" rel="noopener" href="${esc(a.ask)}">Ask ${f1(a.winner)} on WhatsApp</a>, then put it in here:</p>`
        : a.stage === 'cancel'
        ? `<p class="jr-tennis"><b>${fmtDate(a.matchDate)}</b>${a.time ? ` at ${esc(niceTime(a.time))}` : ''}${a.venue ? `, ${esc(a.venue)}` : ''}</p>
           <p class="jr-phone"><b>${esc(a.by)} cancelled</b>${a.why ? ` (${esc(a.why)})` : ''}, ${(() => { const n = days(a.on, a.matchDate); return n < 0 ? '<b>after the match day</b>' : n === 0 ? '<b>on the day</b>' : n === 1 ? '<b>the day before</b>' : `${n} days before`; })()}.</p>
           <p class="jr-phone">As a forfeit, ${f1(a.other)} wins and ${esc(a.moves)}.${/claremont/i.test(a.venue || '') ? ' At Claremont: the court booking needs cancelling too.' : ''}</p>`
        : a.stage === 'move'
        ? `<p class="jr-tennis"><span class="rs-was">${fmtDate(a.matchDate)}${a.time ? ` at ${esc(niceTime(a.time))}` : ''}</span> → <b>${fmtDate(a.to.date)}</b> at ${esc(niceTime(a.to.time))}, ${esc(a.to.venue)}${a.format ? ` <span class="muted">· 3rd set: ${esc(a.format)}</span>` : ''}</p>
           <p class="jr-phone">Asked by ${esc(a.by)}${a.why ? ` (${esc(a.why)})` : ''}, ${(() => { const n = days(a.asked, a.matchDate); return n <= 0 ? '<b>on the day</b>' : n === 1 ? '<b>the day before</b>' : `${n} days before`; })()}.${/claremont/i.test(`${a.venue} ${a.to.venue}`) ? ' At Claremont: move the court booking, then approve.' : ''}</p>`
        : a.stage === 'external'
        ? `<p class="jr-tennis"><b>${fmtDate(a.matchDate)}</b>${a.time ? ` at ${esc(niceTime(a.time))}` : ''}${a.venue ? `, ${esc(a.venue)}` : ''}${a.balls ? ` <span class="muted">· balls: ${esc(a.balls)}</span>` : ''}</p>
           <p class="jr-phone">${a.by ? `Added by ${esc(a.by)}, ${enteredWhen(a.at)}. ` : ''}${a.matchDate < D.today ? 'Approve it and they can enter the score.' : 'Approve it and it goes on Fixtures.'}</p>`
        : a.stage === 'booking'
        ? `<p class="jr-tennis"><b>${fmtDate(a.matchDate)}</b>${a.time ? ` at ${esc(niceTime(a.time))}` : ''}${a.venue ? `, ${esc(a.venue)}` : ''}${a.format ? ` <span class="muted">· 3rd set: ${esc(a.format)}</span>` : ''}</p>
           ${a.held ? `<p class="jr-phone">Needs you: ${esc(a.held)}.</p>` : /claremont/i.test(a.venue || '') ? '<p class="jr-phone">At Claremont: book the court, then approve.</p>' : ''}`
        : `<p class="jr-tennis"><b>${a.winner ? `${esc(a.winner)} won ${esc(a.score)}` : `No result at ${esc(a.score)}`}</b>${a.winner ? '' : ` <span class="muted">(${esc(a.challenger)}'s games first; nobody moves)</span>`} <span class="muted">· played ${shortDate(a.played)}</span>${a.balls ? ` <span class="muted">· balls: ${esc(a.balls)}</span>` : ''}${a.jump ? ` <span class="muted">· chose ${esc(a.jump)}</span>` : ''}</p>
           <ul class="jr-cfs">${a.players.map(p => `<li class="jr-cf${p.confirmed ? ' yes' : ''}"><span class="jr-box" aria-hidden="true">${p.confirmed ? '✓' : ''}</span>${p.wl ? `<b class="jr-wl">${p.wl}</b>` : ''}<span class="jr-who">${esc(p.name)}</span>
             <span class="muted">${p.entered ? `entered it ${enteredWhen(a.enteredAt)}` : p.confirmed ? 'confirmed it' : a.dispute ? `says it's wrong${a.dispute.why ? `: “${esc(a.dispute.why)}”` : ''}` : p.onSite ? "hasn't confirmed yet" : "isn't on the site"}</span><span class="sr-only">${p.confirmed ? ' (confirmed)' : ' (not confirmed)'}</span></li>`).join('')}</ul>
           <p class="jr-phone">${a.players.every(p => p.confirmed) ? 'Both players have confirmed it.'
             : a.dispute ? 'Sort it out with them, then finalise it or send it back.'
             : `Waiting for ${esc((a.players.find(p => !p.confirmed) || {}).name || '')} to confirm. Once you've checked it with them, you can finalise it now.`}</p>`;
      return `<li class="jr">
          <div class="jr-top"><b>${esc(a.challenger)} v ${esc(a.defender)}</b> <span class="chip">${['external', 'jump'].includes(a.stage) ? esc(matchWhat(a)) : a.stage === 'booking' ? 'Match time' : a.stage === 'move' ? 'Moved' : a.stage === 'cancel' ? 'Cancelled' : 'Result'}</span>${a.placement ? '<span class="chip new">Placement</span>' : ''}<span class="when">Fixtures row ${a.row}</span></div>
          ${what}
          ${canWrite && a.stage === 'jump' ? `<div class="btns">${a.options.map(o => `<button type="button" class="btn ghost btn-small" data-jp="${o.v}" data-i="${i}">${!o.places ? `Stay at #${a.from}` : `${o.v === 'Full' ? 'Full jump' : `Up ${o.places}`}: #${a.from - o.places}`}</button>`).join(' ')}</div>`
          : canWrite && a.stage === 'cancel' ? `<div class="btns"><button type="button" class="btn btn-small" data-cx="forfeit" data-i="${i}">Forfeit: ${f1(a.other)} wins</button> <button type="button" class="btn ghost btn-small" data-cx="cancel" data-i="${i}">Cancel, no forfeit</button> <button type="button" class="btn ghost btn-small" data-cx="keep" data-i="${i}">Keep it on</button></div>`
          : canWrite ? `<div class="btns"><button type="button" class="btn btn-small" data-ok="1" data-i="${i}">${a.stage === 'result' ? 'Finalise: send to the sheet' : 'Approve'}</button>
            <button type="button" class="btn ghost btn-small" data-ok="0" data-i="${i}">${a.stage === 'move' ? `Not approved: keep ${esc(fmtDate(a.matchDate).replace(',', ''))}` : 'Not approved'}</button></div>` : ''}
        </li>`;
    };
    // What went through on the site without him: OK, or Not OK (undone, with a message for each player).
    const chk = (c, i) => {
      let what = c.stage === 'booking'
        ? `<p class="jr-tennis"><b>${fmtDate(c.matchDate)}</b>${c.time ? ` at ${esc(niceTime(c.time))}` : ''}${c.venue ? `, ${esc(c.venue)}` : ''}${c.format ? ` <span class="muted">· 3rd set: ${esc(c.format)}</span>` : ''}</p>
           <p class="jr-phone">${c.how === 'whatsapp' ? `Agreed on WhatsApp and put in by ${esc(c.by)}` : `Picked on the site by ${esc(c.by)}`}, ${enteredWhen(c.at)}.</p>`
        : c.stage === 'move'
        ? `<p class="jr-tennis"><span class="rs-was">${fmtDate(c.from.date)}${c.from.time ? ` at ${esc(niceTime(c.from.time))}` : ''}</span> → <b>${fmtDate(c.to.date)}</b> at ${esc(niceTime(c.to.time))}, ${esc(c.to.venue)}</p>
           <p class="jr-phone">Asked by ${esc(c.askedBy)}${c.why ? ` (${esc(c.why)})` : ''}; the new time picked by ${esc(c.by)}, ${enteredWhen(c.at)}.</p>`
        : `<p class="jr-tennis"><b>${c.winner ? `${esc(c.winner)} won ${esc(c.score)}` : `No result at ${esc(c.score)}`}</b> <span class="muted">· played ${shortDate(c.played)}</span></p>
           <p class="jr-phone">Entered by ${esc(c.by)}${c.confirmedBy ? `, confirmed by ${esc(c.confirmedBy)}` : ''}. In the ladder since ${enteredWhen(c.at)}.</p>`;
      if (c.must) what += `<p class="jr-phone"><b>${esc(c.other)} isn't on the site: confirm it with them.</b></p>`;
      const undo = c.stage === 'booking' ? 'Not OK: take it back' : c.stage === 'move' ? `Not OK: back to ${esc(fmtDate(c.from.date).replace(',', ''))}` : 'Not OK: take it out';
      return `<li class="jr">
          <div class="jr-top"><b>${esc(c.challenger)} v ${esc(c.defender)}</b> <span class="chip">${c.stage === 'booking' ? 'Booked' : c.stage === 'move' ? 'Moved' : 'Result'}</span>${c.placement ? '<span class="chip new">Placement</span>' : ''}${c.label ? `<span class="chip">${esc(matchWhat(c))}</span>` : ''}<span class="when">Fixtures row ${c.row}</span></div>
          ${what}
          <div class="btns"><button type="button" class="btn btn-small" data-so="1" data-i="${i}">${c.must ? `Confirmed with ${esc(c.other.split(' ')[0])}` : 'OK'}</button>${c.undo && canWrite ? ` <button type="button" class="btn ghost btn-small" data-so="0" data-i="${i}">${undo}</button>` : ''}</div>
          ${c.undo ? '' : `<p class="small muted">It has moved on since (played, or changed in the sheet), so it can’t be undone here, only ${c.must ? 'confirmed' : 'marked OK'}.</p>`}
        </li>`;
    };
    const enteredWhen = iso => stamp(iso, true);
    // On To do, an empty list isn't shown at all: only what's waiting.
    const section = (title, items) => !items.length ? '' : `<section class="desk-section">
          <h3 class="desk-count">${title}${items.length ? ` · ${items.length} waiting` : ''}</h3>
          <ul class="jr-list">${items.map(a => card(a, list.indexOf(a))).join('')}</ul>
        </section>`;
    const draw = () => {
      const must = checks.filter(c => c.must), easy = checks.filter(c => !c.must);
      approvalCount(list.length + must.length);
      const results = list.filter(a => a.stage === 'result'), external = list.filter(a => a.stage === 'external'), times = list.filter(a => !['result', 'external', 'cancel', 'jump'].includes(a.stage));
      box.innerHTML = `
        ${done.map(x => `<div class="pl-flash" role="status"><p>${esc(x.said)}</p><p class="btns">${x.messages.map(m => `<a class="btn small-btn" target="_blank" rel="noopener" href="${esc(m.whatsapp)}">Tell ${esc(m.to)} on WhatsApp</a>`).join(' ')}</p></div>`).join('')}
        ${section('Cancelled by a player', list.filter(a => a.stage === 'cancel'))}
        ${section('Retired: how far up?', list.filter(a => a.stage === 'jump'))}
        ${section('Results', results)}
        ${section('Match times', times)}
        ${section('External event matches', external)}
        ${!list.length && !checks.length ? '<p class="empty">Nothing to approve or check.</p>' : ''}
        ${must.length ? `<section class="desk-section">
          <h3 class="desk-count">To confirm · ${must.length}</h3>
          <p class="small muted">Put in by one player only: check each with the other player.</p>
          <ul class="jr-list">${must.map(c => chk(c, checks.indexOf(c))).join('')}</ul>
        </section>` : ''}
        ${!easy.length ? '' : `<section class="desk-section">
          <div class="ck-head"><h3 class="desk-count">Done without you · ${easy.length}</h3>${easy.length > 1 ? '<button type="button" class="btn ghost btn-small" data-so-all>All OK</button>' : ''}</div>
          ${easy.length ? `<ul class="jr-list">${easy.map(c => chk(c, checks.indexOf(c))).join('')}</ul>` : ''}
        </section>`}`;
    };
    draw();
    box.addEventListener('click', async e => {
      const so = e.target.closest('[data-so], [data-so-all]');
      if (so) {
        const all = so.dataset.soAll !== undefined, c = all ? null : checks[+so.dataset.i], ok = all || so.dataset.so === '1';
        let why = '';
        if (!ok) { why = prompt(`Why? This goes in the message to ${c.challenger} and ${c.defender} (you can leave it blank).`); if (why === null) return; }
        so.disabled = true;
        try {
          const r = await api('/api/admin/signoff', all ? { all: true } : { id: c.id, stage: c.stage, ok, why });
          if (r.said) done.unshift(r);
          checks = all ? checks.filter(x => x.must) : checks.filter(x => x !== c);
          draw();
        } catch (err) { so.disabled = false; so.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
        return;
      }
      const jp = e.target.closest('[data-jp]');
      if (jp) {
        const a = list[+jp.dataset.i];
        if (!confirm(`${a.winner}: ${jp.textContent}? The ladder changes straight away.`)) return;
        jp.disabled = true;
        try {
          done.unshift(await api('/api/admin/approve', { id: a.id, stage: 'jump', ok: true, how: jp.dataset.jp }));
          list = list.filter(x => x !== a);
          draw();
        } catch (err) { jp.disabled = false; jp.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
        return;
      }
      const cx = e.target.closest('[data-cx]');
      if (cx) {
        const a = list[+cx.dataset.i], how = cx.dataset.cx;
        let why = '';
        if (how === 'forfeit') { if (!confirm(`${a.by} forfeits to ${a.other}? On the ladder, ${a.moves}.`)) return; }
        else { why = prompt(`Why? This goes in the message to ${a.challenger} and ${a.defender} (you can leave it blank).`); if (why === null) return; }
        cx.disabled = true;
        try {
          done.unshift(await api('/api/admin/approve', { id: a.id, stage: 'cancel', how, why }));
          list = list.filter(x => x !== a);
          draw();
        } catch (err) { cx.disabled = false; cx.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
        return;
      }
      const b = e.target.closest('[data-ok]');
      if (!b) return;
      const a = list[+b.dataset.i], ok = b.dataset.ok === '1';
      let why = '';
      if (!ok) { why = prompt(`Why not? This goes in the message to ${a.challenger} and ${a.defender} (you can leave it blank).`); if (why === null) return; }
      b.disabled = true;
      try {
        const r = await api('/api/admin/approve', { id: a.id, stage: a.stage, ok, why });
        done.unshift(r);
        list = list.filter(x => x !== a);
        draw(); // no reload of the ladder here: it would redraw the page and lose the WhatsApp buttons
      } catch (err) { b.disabled = false; b.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
    });
  }

  // ---------- join requests (admin) ----------
  // Everyone who left their details on the Join page, newest first: WhatsApp him, add him to the ladder (the Players
  // tab's form, filled in), or mark him Done / Not for us, which writes the Status column of the Join Requests tab.
  let joinPrefill = null;
  // The News tab: the homepage's articles. Write one (a match report can take its line from a result), show, hide,
  // pin or delete. Saved on the site (stories.js), so Home has it straight away.
  async function newsAdmin(box, k) {
    const api = (path, body) => fetch(path, body ? { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { 'x-admin-key': k } })
      .then(async x => { const b = await x.json().catch(() => ({})); if (!x.ok) throw new Error(b.error || x.status); return b; });
    let list = [], kinds = ['Match report', 'News', 'Announcement'], shown = 6, editing = null, flash = '';
    try { ({ articles: list, kinds, shown } = await api('/api/admin/articles')); }
    catch (e) { box.innerHTML = `<p class="pf-error">The articles couldn't be loaded (${esc(e.message)}). Try again in a minute.</p>`; return; }
    const first = k2 => esc(P(k2).name.split(/\s+/)[0]);
    // Recent results, newest first, for a match report: its line is written from the result.
    const results = D.matches.filter(m => m.counts && m.date >= Ladder.addDays(D.today, -45)).sort((a, b) => b.date.localeCompare(a.date));
    const mkey = m => `${m.date}~${m.w}~${m.l}`;
    const lineFor = m => m.type === 'forfeit' ? `${P(m.w).name.split(/\s+/)[0]} beat ${P(m.l).name.split(/\s+/)[0]} by walkover`
      : `${P(m.w).name.split(/\s+/)[0]} beat ${P(m.l).name.split(/\s+/)[0]} ${m.score || ''}`.trim() + (m.placed ? ` · ${P(m.w).name.split(/\s+/)[0]} placed at #${m.placed}` : m.moved ? ` · ${P(m.w).name.split(/\s+/)[0]} moves up to #${landed(m)}` : '');
    const LABEL = { showing: 'Showing', draft: 'Draft', hidden: 'Hidden' };
    // Where a showing one is: on the homepage and the News page, or only the News page (taken off the homepage, or
    // older than the newest few the homepage has room for).
    const chip = a => a.status !== 'showing' ? LABEL[a.status] : onHome.has(a.id) ? 'Homepage + News' : 'News only';
    // Home in this tab follows straight away (the server's list is already in Home's order).
    const toHome = () => { D.articles = list.filter(a => a.status === 'showing').map(({ status, made, edited, ...a }) => a); };
    const onHome = new Set();
    const card = a => {
      const acts = [`<button type="button" class="btn ghost btn-small" data-nw="edit" data-id="${esc(a.id)}">Edit</button>`,
        a.status === 'showing' ? `<button type="button" class="btn ghost btn-small" data-nw="hide" data-id="${esc(a.id)}">Hide from site</button>`
          : `<button type="button" class="btn btn-small" data-nw="show" data-id="${esc(a.id)}">${a.status === 'draft' ? 'Publish' : 'Show again'}</button>`,
        a.status === 'showing' ? `<button type="button" class="btn btn-small nw-home${a.offHome ? ' off' : ''}" data-nw="${a.offHome ? 'onhome' : 'offhome'}" data-id="${esc(a.id)}" aria-pressed="${!a.offHome}" title="${a.offHome ? 'Put it on the homepage' : 'Take it off the homepage (it stays on the News page)'}">Home: ${a.offHome ? 'Off' : 'On'}</button>` : '',
        a.status === 'showing' && !a.offHome ? `<button type="button" class="btn ghost btn-small" data-nw="pin" data-id="${esc(a.id)}">${a.pinned ? 'Unpin' : '📌 Pin to top'}</button>` : '',
        a.status !== 'showing' ? `<button type="button" class="linkish" data-nw="delete" data-id="${esc(a.id)}">Delete</button>` : '',
        rxSum(a) ? `<button type="button" class="linkish" data-nw="rxclear" data-id="${esc(a.id)}">Clear reactions</button>` : ''].join('');
      const note = a.status === 'showing' && !a.offHome && !onHome.has(a.id) ? ` <span class="muted">· off the homepage: it only has room for the newest ${shown}</span>` : '';
      return `<li class="jr nw-it nw-${a.status}${a.status === 'showing' && a.offHome ? ' nw-offhome' : ''}"><div class="jr-top"><span class="nw-k">${a.pinned ? '📌 ' : ''}${esc(a.kind)} · ${ruDay(a.date)}</span><span class="chip nw-st">${chip(a)}</span></div>
        <p class="nw-t">${esc(a.title)}</p>${a.line ? `<p class="jr-phone">${esc(a.line)}${note}</p>` : note ? `<p class="jr-phone">${note}</p>` : ''}${rxSum(a)}<div class="btns">${acts}</div></li>`;
    };
    const val = f => { const v = new FormData(f); return { id: editing && editing.id || '', kind: v.get('kind'), date: v.get('date'), match: v.get('match') || '', player: v.get('player') || '', line: String(v.get('line') || '').trim(), title: String(v.get('title') || '').trim(), body: String(v.get('body') || ''), photoShape: v.get('photoShape') || 'wide', photoCap: String(v.get('photoCap') || '').trim() }; };
    // The photo being written: a new one cropped here (crop), the one it had (kept unless off), and the cropped
    // picture the preview shows (made when a move or zoom settles, not on every drag).
    const FRAME = { wide: [300, 200, 1500], tall: [216, 270, 1080] };
    let ph = { crop: null, off: false, shot: '' };
    const cropping = () => !!(ph.crop && ph.crop.has());
    const photoNow = () => cropping() ? ph.shot : !ph.off && editing && editing.photo || '';
    const photoUi = f => {
      const has = cropping() || !!photoNow();
      f.querySelector('#nw-ph-now').hidden = !(editing.photo && !ph.off && !cropping());
      f.querySelector('#nw-shape').hidden = !cropping();
      f.querySelector('#nw-cap').hidden = !has;
      f.querySelector('[data-nw=phoff]').hidden = !has;
      f.querySelector('#nw-file-l').textContent = has ? 'Choose another photo' : 'Choose a photo';
    };
    const paras = t => String(t).replace(/\r/g, '').split(/\n\s*\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const preview = f => {
      const a = val(f), el = box.querySelector('#nw-preview');
      const photo = photoNow(), photoShape = cropping() ? a.photoShape : editing.photoShape;
      const stats = keptStats(a);
      el.innerHTML = a.title || a.body.trim() ? articleHtml({ ...a, title: a.title || 'Your title', body: paras(a.body), photo, photoShape, stats }) : '<p class="empty">–</p>';
    };
    // A Feature: its player instead of a match, and their stats to put in the text. One already on the site keeps
    // the stats it was published with, until the Director asks for today's.
    let newStats = false, caret = false;
    const keptStats = a => !newStats && a.kind === 'Feature' && editing.stats && editing.stats.player === a.player ? editing.stats : undefined;
    const featureUi = f => {
      const a = val(f), on = a.kind === 'Feature', pick = f.querySelector('#nw-stats');
      f.querySelector('#nw-match').hidden = on; f.querySelector('#nw-player').hidden = !on; pick.hidden = !on;
      f.querySelector('#nw-write').classList.toggle('two', on);
      f.querySelector('#nw-line-l').textContent = on ? 'Introduction under the title' : 'Line under the title';
      if (!on) return;
      if (!a.player) { pick.innerHTML = '<h4>Insert a stat</h4><p>Pick the player first.</p>'; return; }
      const kept = keptStats(a), st = kept || window.Features.stats(D, a.player);
      const btn = b => { const s = ftBrief(b.key, st); return `<button type="button" data-nw="stat" data-stat="${b.key}"${s ? '' : ' disabled'}>${b.label}<small>${esc(s || FT_WHY[b.key])}</small></button>`; };
      const nums = window.Features.NUMBERS.filter(b => st && st[b.key]);
      pick.innerHTML = `<h4>Insert a stat</h4><p>It goes in where the cursor is.</p>${window.Features.BLOCKS.map(btn).join('')}
        <h4>One big number</h4>${nums.length ? `<div class="nw-nums">${nums.map(btn).join('')}</div>` : '<p>No results yet.</p>'}
        <p>For your own heading, add it after a line: <code>[stat: climb | Always climbing]</code></p>
        ${kept ? `<p>These are the stats from ${shortDate(kept.at)}, when it was published or last updated. <button type="button" class="linkish" data-nw="newstats">Use today’s stats</button></p>`
          : newStats ? '<p><b>Today’s stats</b> go on the site when you save.</p>' : '<p>The stats are fixed on the day you publish.</p>'}`;
    };
    const putStat = (f, key) => {
      const t = f.body, at = caret ? t.selectionStart : t.value.length, m = `[stat: ${key}]`;
      const pre = t.value.slice(0, at).replace(/\s+$/, ''), post = t.value.slice(caret ? t.selectionEnd : at).replace(/^\s+/, '');
      t.value = [pre, m, post].filter(Boolean).join('\n\n');
      t.focus(); t.selectionStart = t.selectionEnd = (pre ? pre.length + 2 : 0) + m.length;
      preview(f);
    };
    const form = a => `<form class="desk-form nw-form" id="nw-form">
        <h3>${a.id ? 'Edit the article' : 'New article'}</h3>
        <div class="nw-two"><label class="pf-field"><span>Kind</span><select name="kind">${kinds.map(x => `<option${x === a.kind ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="pf-field"><span>Date</span><input type="date" name="date" value="${esc(a.date || D.today)}"></label></div>
        <label class="pf-field" id="nw-player" hidden><span>Player</span><select name="player"><option value="">Pick the player</option>
          ${Object.keys(D.players).sort((x, y) => P(x).name.localeCompare(P(y).name)).map(x => `<option value="${esc(x)}"${x === a.player ? ' selected' : ''}>${esc(P(x).name)}${P(x).rank ? ` (#${P(x).rank})` : ''}</option>`).join('')}</select></label>
        <label class="pf-field" id="nw-match"><span>Match</span><select name="match"><option value="">None</option>
          ${results.map(m => `<option value="${esc(mkey(m))}"${mkey(m) === a.match ? ' selected' : ''}>${ruDay(m.date)} · ${esc(P(m.w).name)} beat ${esc(P(m.l).name)} ${esc(m.type === 'forfeit' ? 'by walkover' : m.score || '')}</option>`).join('')}
          ${a.match && !results.some(m => mkey(m) === a.match) ? `<option value="${esc(a.match)}" selected>${esc(a.match)}</option>` : ''}</select></label>
        <label class="pf-field"><span id="nw-line-l">Line under the title</span><input name="line" maxlength="220" value="${esc(a.line || '')}"></label>
        <label class="pf-field"><span>Title</span><input name="title" maxlength="140" value="${esc(a.title || '')}" required></label>
        <div id="nw-write"><label class="pf-field"><span>Article</span><textarea name="body" rows="14">${esc((a.body || []).join('\n\n'))}</textarea></label>
          <div class="nw-stats" id="nw-stats" hidden></div></div>
        <div class="pf-field nw-photo"><span>Photo (optional)</span>
          <div class="nw-ph-now" id="nw-ph-now" hidden>${a.photo ? `<img src="${esc(a.photo)}" alt="">` : ''}</div>
          <div class="nw-shape" id="nw-shape" hidden>
            ${['wide', 'tall'].map(x => `<label><input type="radio" name="photoShape" value="${x}"${x === (a.photoShape || 'wide') ? ' checked' : ''}> ${x === 'wide' ? 'Wide' : 'Tall'}</label>`).join('')}
            <span class="muted">Drag the photo to move it; slide to zoom.</span></div>
          <div id="nw-crop" hidden></div>
          <p class="btns"><label class="btn ghost btn-small nw-file"><span id="nw-file-l">Choose a photo</span><input type="file" id="nw-file" accept="image/*" hidden></label>
            <button type="button" class="linkish" data-nw="phoff" hidden>Take the photo off</button></p></div>
        <label class="pf-field" id="nw-cap" hidden><span>Under the photo (optional)</span><input name="photoCap" maxlength="160" value="${esc(a.photoCap || '')}" placeholder="e.g. Noah serving at Claremont"></label>
        <p class="pf-error" id="nw-err" role="alert"></p>
        <p class="btns"><button type="submit" class="btn" data-status="showing">${a.status === 'showing' ? 'Save' : 'Publish'}</button>
          ${a.status === 'showing' ? '' : `<button type="submit" class="btn ghost" data-status="${a.status === 'hidden' ? 'hidden' : 'draft'}">${a.status === 'hidden' ? 'Save, still hidden' : 'Save as draft'}</button>`}
          <button type="button" class="btn ghost" data-nw="cancel">Cancel</button></p>
        <h4 class="nw-ph">Preview: how it looks on its page</h4><section class="panel hm-box nw-prev"><div class="hm-bd" id="nw-preview"></div></section>
      </form>`;
    const draw = () => {
      onHome.clear(); list.filter(a => a.status === 'showing' && !a.offHome).slice(0, shown).forEach(a => onHome.add(a.id));
      box.innerHTML = editing ? form(editing) : `<div class="nw-head">
          <button type="button" class="btn" data-nw="new">+ New article</button></div>
        <p class="small muted nw-how">The homepage shows the newest ${shown} articles; the News page shows them all. <b>Home: On</b> or <b>Off</b> puts an article on the homepage or keeps it on the News page only. <b>Hide from site</b> takes it off both.</p>
        ${flash ? `<p class="banner">${flash}</p>` : ''}
        ${list.length ? `<ul class="jr-list">${list.map(card).join('')}</ul>` : '<p class="empty">No articles yet.</p>'}`;
      const f = box.querySelector('#nw-form');
      ph = { crop: null, off: false, shot: '' };
      if (f) {
        const [w, h, out] = FRAME[editing.photoShape || 'wide'];
        ph.crop = cropper(f.querySelector('#nw-crop'), { w, h, out, max: 1150000, onChange: () => { ph.shot = cropping() ? ph.crop.result() : ''; preview(f); } });
        newStats = false; caret = false;
        photoUi(f); featureUi(f); preview(f);
      }
    };
    box.addEventListener('focusin', e => { if (e.target.name === 'body') caret = true; });
    box.addEventListener('input', e => { const f = e.target.closest('#nw-form'); if (f) preview(f); });
    box.addEventListener('change', e => {
      const f = e.target.closest('#nw-form');
      if (f && e.target.id === 'nw-file') {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        ph.crop.load(file).then(() => { ph.off = false; photoUi(f); }, err => { box.querySelector('#nw-err').textContent = err.message; });
        return;
      }
      if (f && e.target.name === 'photoShape') { ph.crop.shape(...FRAME[e.target.value]); return; }
      if (f && (e.target.name === 'kind' || e.target.name === 'player')) { featureUi(f); preview(f); return; }
      if (!f || e.target.name !== 'match') return;
      const m = results.find(x => mkey(x) === e.target.value);
      if (m) { f.line.value = lineFor(m); if (!f.date.value || f.date.value === D.today) f.date.value = m.date; f.kind.value = 'Match report'; }
      preview(f);
    });
    box.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, btn = e.submitter, a = val(f);
      if (!a.title) { box.querySelector('#nw-err').textContent = 'Give it a title.'; return; }
      if (a.kind === 'Feature' && !a.player) { box.querySelector('#nw-err').textContent = 'Pick the player it’s about.'; return; }
      if (!paras(a.body).length) { box.querySelector('#nw-err').textContent = 'Write the article first.'; return; }
      btn.disabled = true;
      try {
        const photo = cropping() ? ph.crop.result() : ph.off ? '' : 'keep';
        if (photo === 'keep' && editing.photoShape) a.photoShape = editing.photoShape;
        const r = await api('/api/admin/articles', { ...a, photo, status: btn.dataset.status, ...(newStats ? { newStats } : {}) });
        list = r.articles; editing = null;
        flash = btn.dataset.status === 'showing' ? `Saved: “${esc(a.title)}” is ${r.article && r.article.offHome ? 'on the News page (not the homepage)' : 'on the homepage and the News page'}.` : `Saved: “${esc(a.title)}” as ${btn.dataset.status === 'draft' ? 'a draft' : 'hidden'}.`;
        draw(); toHome();
      } catch (err) { box.querySelector('#nw-err').textContent = `That didn't save: ${err.message}`; btn.disabled = false; }
    });
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-nw]');
      if (!b) return;
      const what = b.dataset.nw, a = list.find(x => x.id === b.dataset.id);
      if (what === 'new') { editing = { kind: 'Match report', date: D.today, status: 'draft', body: [] }; flash = ''; draw(); box.querySelector('[name=match]').focus(); return; }
      if (what === 'cancel') { editing = null; draw(); return; }
      if (what === 'stat') { putStat(b.closest('#nw-form'), b.dataset.stat); return; }
      if (what === 'newstats') { const f = b.closest('#nw-form'); newStats = true; featureUi(f); preview(f); return; }
      if (what === 'phoff') { const f = b.closest('#nw-form'); ph.crop.clear(); ph.shot = ''; ph.off = true; photoUi(f); preview(f); return; }
      if (what === 'edit' && a) { editing = { ...a }; flash = ''; draw(); return; }
      if (!a) return;
      if (what === 'rxclear') {
        if (!confirm(`Clear the reactions on “${a.title}”? The counts go back to nothing.`)) return;
        b.disabled = true;
        try {
          await api(`/api/reactions/${encodeURIComponent(a.id)}`, { clear: true });
          D.reactions = { ...(D.reactions || {}) }; delete D.reactions[a.id];
          D.reactors = { ...(D.reactors || {}) }; delete D.reactors[a.id];
          flash = `Cleared the reactions on “${esc(a.title)}”.`; draw();
        } catch (err) { b.disabled = false; alert(`That didn't go through: ${err.message}`); }
        return;
      }
      if (what === 'delete' && !confirm(`Delete “${a.title}”? It can’t be brought back.`)) return;
      b.disabled = true;
      try {
        const r = what === 'delete' ? await api('/api/admin/articles/delete', { id: a.id })
          : await api('/api/admin/articles/set', what === 'pin' ? { id: a.id, pinned: !a.pinned } : what === 'offhome' || what === 'onhome' ? { id: a.id, home: what === 'onhome' } : { id: a.id, status: what === 'hide' ? 'hidden' : 'showing' });
        list = r.articles;
        flash = what === 'delete' ? `Deleted “${esc(a.title)}”.` : what === 'hide' ? `“${esc(a.title)}” is hidden: off the homepage and the News page. Show it again any time.` : what === 'offhome' ? `“${esc(a.title)}” is off the homepage. It’s still on the News page.` : what === 'onhome' ? `“${esc(a.title)}” is back on the homepage.` : what === 'pin' ? (a.pinned ? `Unpinned “${esc(a.title)}”.` : `“${esc(a.title)}” is pinned first on the homepage.`) : a.offHome ? `“${esc(a.title)}” is back on the News page (not the homepage).` : `“${esc(a.title)}” is back on the homepage and the News page.`;
        draw(); toHome();
      } catch (err) { b.disabled = false; alert(`That didn't go through: ${err.message}`); }
    });
    draw();
  }

  async function joinAdmin(box, k, joinCount) {
    const api = (path, body) => fetch(path, body ? { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { 'x-admin-key': k } })
      .then(async x => { const b = await x.json().catch(() => ({})); if (!x.ok) throw new Error(b.error || x.status); return b; });
    let list = [], canWrite = false;
    try { ({ requests: list, canWrite } = await api('/api/admin/join-requests')); }
    catch (e) { box.innerHTML = `<p class="pf-error">The join requests couldn't be loaded (${esc(e.message)}). Try again in a minute.</p>`; return; }
    const fin = window.Pages.first(D.settings);
    const ago = d => { if (!d) return ''; const n = Math.round((Date.parse(D.today) - Date.parse(d)) / 864e5); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? `${n} days ago` : shortDate(d); };
    const waNum = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('27') ? d : d.startsWith('0') ? `27${d.slice(1)}` : d; };
    const card = (j, i) => {
      const first = j.name.split(/\s+/)[0];
      const msg = `Hi ${first}, it's ${fin} from the Cape Town Challengers Ladder. Thanks for getting in touch about joining!`;
      const btns = j.status === 'New'
        ? `<a class="btn btn-small" href="https://wa.me/${waNum(j.phone)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp ${esc(first)}</a>
           <button type="button" class="btn ghost btn-small" data-add="${i}">Add to the ladder</button>
           ${canWrite ? `<button type="button" class="btn ghost btn-small" data-set="Done" data-i="${i}">Done</button>
           <button type="button" class="btn ghost btn-small" data-set="Not for us" data-i="${i}">Not for us</button>` : ''}`
        : (canWrite ? `<button type="button" class="linkish" data-set="New" data-i="${i}">Back to new</button>` : '');
      return `<li class="jr${j.status === 'New' ? '' : ' handled'}">
          <div class="jr-top"><b>${esc(j.name)}</b>${j.club ? ` <span class="muted">· ${esc(j.club)}</span>` : ''}<span class="when">${ago(j.date)}</span>${j.status === 'New' ? '' : `<span class="chip">${esc(j.status)}</span>`}</div>
          ${j.invited ? `<p class="jr-inv"><span class="chip">Invited by ${esc(j.invited)}</span></p>` : ''}
          ${j.tennis ? `<p class="jr-tennis">${esc(j.tennis)}</p>` : ''}
          <p class="jr-phone">${esc(j.phone)}${j.notes ? ` <span class="muted">· ${esc(j.notes)}</span>` : ''}</p>
          <div class="btns">${btns}</div>
        </li>`;
    };
    const draw = () => {
      const fresh = list.filter(j => j.status === 'New'), done = list.filter(j => j.status !== 'New');
      joinCount(fresh.length);
      box.innerHTML = `
        ${fresh.length ? `<ul class="jr-list">${fresh.map(j => card(j, list.indexOf(j))).join('')}</ul>` : '<p class="pl-none">–</p>'}
        ${canWrite ? '' : '<p class="small muted">The site can’t write to the sheet, so change the Status column there by hand.</p>'}
        ${done.length ? `<details class="desk-section jr-done"><summary>Handled (${done.length})</summary><ul class="jr-list">${done.map(j => card(j, list.indexOf(j))).join('')}</ul></details>` : ''}`;
    };
    draw();
    box.addEventListener('click', async e => {
      const add = e.target.closest('[data-add]'), set = e.target.closest('[data-set]');
      if (add) {
        const j = list[+add.dataset.add], parts = j.name.split(/\s+/);
        joinPrefill = { first: parts[0], last: parts.slice(1).join(' '), club: j.club, phone: j.phone, invited: j.invited || '' };
        if (location.hash === '#/admin/players/add') render(); else location.hash = '#/admin/players/add';
      }
      if (set) {
        const j = list[+set.dataset.i];
        set.disabled = true;
        try { await api('/api/admin/join-request', { row: j.row, name: j.name, status: set.dataset.set }); j.status = set.dataset.set; draw(); }
        catch (err) { set.disabled = false; set.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">${esc(err.message)}</span>`); }
      }
    });
  }

  // The page was called Checks, at #/checks: old links land on the same tab of Admin.
  function oldChecks(r) { location.replace(`#/admin${r.arg ? `/${r.arg}` : ''}`); }

  // The top of the Updates tab: what's new on the site, the newest five, with the rest one click away.
  function newsBox(fresh) {
    if (!NEWS.length) return '';
    const SHOW = 5;
    const item = (n, i) => `<li${i >= SHOW ? ' hidden' : ''}><span class="when">${shortDate(n.date)}</span><div>
        <p class="news-title">${esc(n.title)}${fresh.has(n.id) ? ' <span class="news-new">New</span>' : ''}</p>
        <p class="small muted">${esc(n.text)}${n.link ? ` <a href="${esc(n.link[0])}">${esc(n.link[1])}</a>` : ''}</p></div></li>`;
    return `<section class="desk-section up-list up-news">
        <h3 class="sub">What's new on the site</h3>
        <ul class="news">${NEWS.map(item).join('')}</ul>
        ${NEWS.length > SHOW ? `<button type="button" class="linkish news-more" id="news-more">Show ${NEWS.length - SHOW} older</button>` : ''}
      </section>`;
  }

  // The Updates tab: each thing the site reads, when it last read it, and a button where pressing one helps.
  // The sheet (and its About, Join and How it Works tabs) is read every minute by itself; the rules doc only
  // when the Director asks, as it changes rarely and a half-edited doc shouldn't go live by accident.
  function updatesBox(body, sheetLine, when) {
    const ru = body.rules || {};
    const rules = !ru.linked
      ? `<p>No rules doc linked (Settings tab, Rules Doc).</p>`
      : `<p id="up-rules-status">${ru.error ? `<span class="pf-error-inline">Your rules doc couldn't be read (${esc(ru.error)}).</span> ${ru.at ? `The Rules page still shows the copy read ${when(ru.at)}.` : "The Rules page shows the site's own copy."}`
          : ru.at ? `Last read ${when(ru.at)}: that's the version on the Rules page.` : "Not read yet: the Rules page shows the site's own copy."}</p>
        <p><button type="button" class="btn" id="up-rules">Re-read the rules</button></p>`;
    return `<section class="desk-section up-list">
        <div class="up-item">
          <h3 class="sub">Rules doc</h3>
          ${rules}
        </div>
      </section>`;
  }
  function updatesActions(k, time, when) {
    const run = (id, what, busy, idle, note) => {
      const b = $(id);
      if (!b) return;
      b.addEventListener('click', async () => {
        b.disabled = true; b.textContent = busy;
        try {
          const x = await fetch(`/api/admin/update?what=${what}`, { method: 'POST', headers: { 'x-admin-key': k } });
          const u = await x.json();
          if (!x.ok) throw new Error(u.error || x.status);
          // Reloading the site's own copy (so every page shows the update) redraws this tab: keep the message.
          updateNote = note(u);
          await load(true);
        } catch (err) { b.disabled = false; b.textContent = idle; b.insertAdjacentHTML('afterend', ` <span class="pf-error-inline">That didn't work: ${esc(err.message)}</span>`); }
      });
    };
    run('#up-rules', 'rules', 'Reading…', 'Re-read the rules', u => u.rules.error
      ? `<span class="pf-error-inline">Your rules doc couldn't be read (${esc(u.rules.error)}).</span> The Rules page is unchanged.`
      : `<b>Rules read again</b> at ${time(u.rules.at)}: the Rules page now shows your doc as it is.`);
    run('#up-sheet', 'sheet', 'Reading…', 'Read it now', u => u.sheet.error
      ? `<span class="pf-error-inline">The sheet couldn't be read (${esc(u.sheet.error)}).</span>`
      : `<b>Sheet read again</b> at ${time(u.sheet.at)}.`);
  }

  // The Players tab. One form for both jobs: a picker at the top says whose details it holds (New player, or anyone
  // on the ladder, found by typing part of a name, club or place). Adding writes one new row to the Players tab and
  // touches nobody else's row: everyone from his place down moves down one by itself. Editing changes only the
  // cells of his row that differ (never his Joined date), and a new name is carried into every other tab that names
  // him. A new place corrects his Entry Position, or adds an Adjustments row once results have been played since he
  // joined (server.js planPlace). Check always shows exactly what will be written before anything is.
  function addPlayerBox() {
    return `<section class="desk-form" id="add-player">
      <div class="pick" id="pp">
        <label class="pick-label" for="pp-input">Whose details</label>
        <div class="pick-box">
          <input id="pp-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pp-list" autocomplete="off" spellcheck="false" value="New player">
          <button type="button" class="pick-toggle" id="pp-toggle" tabindex="-1" aria-label="Show every player"><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
        </div>
        <ul class="pick-list" id="pp-list" role="listbox" aria-label="Players" hidden></ul>
      </div>
      <h3 class="sub" id="ap-title">Add a player</h3>
      <form id="ap-form" novalidate>
        <div class="pf-grid">
          <label class="pf-field"><span>First name</span><input name="first" autocomplete="off" required></label>
          <label class="pf-field"><span>Last name</span><input name="last" autocomplete="off" required></label>
          <label class="pf-field"><span>Display name</span><input name="display" autocomplete="off" placeholder="Blank: like Sam T."></label>
          <label class="pf-field"><span>Club</span><input name="club" autocomplete="off"></label>
          <label class="pf-field" data-only="add"><span>Goes in at</span><input name="position" type="number" min="1" inputmode="numeric" placeholder="Blank for the bottom"></label>
          <label class="pf-field" data-only="edit" hidden><span>Place on the ladder</span><input name="place" type="number" min="1" inputmode="numeric"></label>
          <label class="pf-field"><span>Phone (private)</span><input name="phone" type="tel" autocomplete="off"></label>
          <label class="pf-field"><span>Visitor pass until (non-members)</span><input name="passUntil" type="date"></label>
          <label class="pf-field" data-only="add"><span>Invited by (optional)</span><input name="invitedBy" list="ap-inv-list" autocomplete="off" placeholder="The player whose invite brought them"></label>
          <datalist id="ap-inv-list">${D.ladder.map(x => `<option value="${esc(D.players[x].name)}">`).join('')}</datalist>
        </div>
        <label class="pf-consent"><input type="checkbox" name="member"> Claremont member</label>
        <div class="btns"><button type="submit" class="btn">Check</button><button type="button" class="btn ghost" id="ap-clear">Clear</button></div>
        <div class="ap-remove" data-only="edit" hidden>
          <h4 class="pl-sub">Take them off the ladder</h4>
          <p class="small muted" id="ap-rm-state"></p>
          <label class="pf-field"><span>Reason (optional, private)</span><input name="rmReason" maxlength="120" autocomplete="off"></label>
          <p class="btns" id="ap-rm-btns"></p>
        </div>
        <div id="ap-result" aria-live="polite"></div>
      </form></section>`;
  }
  async function addPlayerForm(k) {
    const form = $('#ap-form'), result = $('#ap-result');
    if (!form) return;
    const input = $('#pp-input'), list = $('#pp-list'), title = $('#ap-title'), clear = $('#ap-clear');
    let players = [], editing = null, memberTouched = false, planned = null;
    const api = (path, body) => fetch(path, body ? { method: 'POST', headers: { 'x-admin-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: { 'x-admin-key': k } })
      .then(async x => { const b = await x.json().catch(() => ({})); if (!x.ok) { const e = new Error(b.error || x.status); e.body = b; throw e; } return b; });
    const label = p => p ? `#${p.rank || '–'} ${p.first} ${p.last}` : 'New player';
    const forget = () => { planned = null; result.innerHTML = ''; };

    // Add mode or edit mode: which fields show, what the heading and buttons say, what's filled in.
    const setMode = p => {
      editing = p || null;
      form.reset(); forget();
      memberTouched = !!p;
      for (const el of form.querySelectorAll('[data-only]')) el.hidden = el.dataset.only !== (p ? 'edit' : 'add');
      title.textContent = p ? `Editing ${p.first} ${p.last}${p.rank ? ` (#${p.rank})` : ''}` : 'Add a player';
      clear.textContent = p ? 'Back to a new player' : 'Clear';
      input.value = label(p);
      form.display.placeholder = 'Blank: like Sam T.';
      if (p) {
        form.first.value = p.first; form.last.value = p.last; form.display.value = p.display || ''; form.club.value = p.club || '';
        form.phone.value = p.phone || ''; form.passUntil.value = p.passUntil || ''; form.member.checked = !!p.member;
        form.place.value = p.rank || ''; form.place.disabled = !p.rank; // not on the ladder today: nothing to move
        form.display.placeholder = `Blank: shown as ${p.name}`;
        // Taking him off: quietly for now, for good, or (named nowhere else in the sheet) deleting him; or back.
        const b = (what, label) => `<button type="button" class="btn ghost small-btn" data-rm="${what}">${label}</button>`;
        $('#ap-rm-state').textContent = p.off ? `Off the ladder since ${shortDate(p.off)}.`
          : p.rank ? (p.canDelete ? 'Nothing in the sheet names them yet, so they can also be deleted.' : '')
          : 'Not on the ladder today: they have left, or haven’t joined yet.';
        $('#ap-rm-btns').innerHTML = p.off ? b('back', 'Bring them back')
          : [p.rank ? b('off', 'Off the ladder for now') + ' ' + b('leave', 'Left the ladder') : '', p.canDelete ? b('delete', 'Delete them') : ''].join(' ');
      }
    };

    // The picker: a text box that narrows the list as he types, and opens like a dropdown.
    let shown = [], active = -1;
    const options = () => [null, ...players];
    const matches = q => {
      const words = q.toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean);
      if (!words.length || q === label(editing)) return options();
      return players.filter(p => { const hay = `${p.rank} ${p.first} ${p.last} ${p.name} ${p.club}`.toLowerCase(); return words.every(w => hay.includes(w)); });
    };
    const render = () => {
      list.innerHTML = shown.length ? shown.map((p, i) => `<li role="option" id="pp-${i}" data-i="${i}" aria-selected="${p === editing}"${i === active ? ' class="active"' : ''}>${p
        ? `<span class="pick-rank">${p.rank || '–'}</span><span class="pick-name">${esc(p.first)} ${esc(p.last)}</span><span class="pick-club">${esc(p.club || '')}</span>`
        : '<span class="pick-rank">+</span><span class="pick-name">New player</span>'}</li>`).join('')
        : '<li class="pick-none">Nobody by that name. Clear the box to see everyone.</li>';
      input.setAttribute('aria-activedescendant', active >= 0 ? `pp-${active}` : '');
      const a = list.querySelector('.active');
      if (a) a.scrollIntoView({ block: 'nearest' });
    };
    const openList = (q = input.value) => {
      shown = matches(q);
      active = shown.length ? Math.max(0, shown.indexOf(editing)) : -1;
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      render();
    };
    const closeList = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const pick = i => { const p = shown[i]; closeList(); if (p !== undefined) setMode(p); form.first.focus(); };
    input.addEventListener('focus', () => { input.select(); openList(); });
    input.addEventListener('click', () => { if (list.hidden) openList(); });
    input.addEventListener('input', () => { shown = matches(input.value); active = shown.length ? 0 : -1; list.hidden = false; input.setAttribute('aria-expanded', 'true'); render(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) return openList();
        if (shown.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; render(); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!list.hidden && active >= 0) pick(active);
      } else if (e.key === 'Escape') {
        if (!list.hidden) { e.preventDefault(); closeList(); input.value = label(editing); input.select(); }
      }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (!$('#pp').contains(document.activeElement)) { closeList(); input.value = label(editing); } }, 120));
    list.addEventListener('mousedown', e => e.preventDefault()); // keep the focus in the box while choosing
    list.addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) pick(+li.dataset.i); });
    $('#pp-toggle').addEventListener('mousedown', e => e.preventDefault());
    $('#pp-toggle').addEventListener('click', () => { if (list.hidden) { input.focus(); openList(''); } else closeList(); });

    const fields = () => {
      const f = Object.fromEntries(new FormData(form));
      const out = { first: f.first, last: f.last, display: f.display, club: f.club, phone: f.phone, passUntil: f.passUntil, member: form.member.checked };
      return editing ? { ...out, edit: editing.id, place: f.place && +f.place !== editing.rank ? f.place : '' } : { ...out, position: f.position, invitedBy: f.invitedBy };
    };
    form.member.addEventListener('change', () => { memberTouched = true; });
    form.addEventListener('input', e => {
      if (e.target.name === 'club' && !memberTouched) form.member.checked = /claremont/i.test(e.target.value);
      if (planned) forget(); // anything changed: check again
    });
    clear.addEventListener('click', () => { setMode(null); form.first.focus(); });

    const confirmButton = (text, busy, done) => {
      const b = $('#ap-go');
      if (b) b.addEventListener('click', async () => {
        b.disabled = true; b.textContent = busy;
        try { const r = await api('/api/admin/player', { ...planned, confirm: true }); updateNote = done(r); await load(true); }
        catch (err) { b.disabled = false; b.textContent = text; result.insertAdjacentHTML('beforeend', `<p class="pf-error">${esc(err.message)}</p>`); }
      });
    };
    const showAdd = p => {
      const n = p.moved.length;
      const who = n ? `${n === 1 ? '1 player moves' : `${n} players move`} down one: ${esc(p.moved.slice(0, 6).join(', '))}${n > 6 ? ` and ${n - 6} more` : ''}.` : 'Nobody else moves.';
      result.innerHTML = `<p><b>${esc(p.name)}</b>${p.shown ? ` (shown as ${esc(p.shown)})` : ''} goes in at <b>#${p.rank}</b> on ${fmtDate(p.joined)}. ${who}</p>`
        + (p.canWrite ? '<p><button type="button" class="btn" id="ap-go">Add them to the sheet</button></p>'
          : `<p class="small muted">The site can't write to this sheet: add their row by hand: Joined ${p.joined}, Entry Position ${p.rank}${form.display.value.trim() ? `, Display name ${esc(form.display.value.trim())}` : ''}.</p>`);
      confirmButton('Add them to the sheet', 'Adding…', r => `<b>Added ${esc(r.name)}</b> at #${r.rank}: a new row at the end of the sheet's Players tab.`);
    };
    const showEdit = p => {
      const refs = Object.entries(p.refs || {}), nRefs = refs.reduce((s, [, n]) => s + n, 0);
      const shownAs = v => v ? esc(v) : '<span class="muted">blank</span>';
      const pl = p.place, n = pl ? pl.moved.length : 0;
      const whoMoves = !pl ? '' : n ? ` ${n === 1 ? '1 player moves' : `${n} players move`}: ${esc(pl.moved.slice(0, 6).map(m => `${m.name} #${m.was} → #${m.now}`).join(', '))}${n > 6 ? ` and ${n - 6} more` : ''}.` : ' Nobody else moves.';
      const placeText = !pl ? '' : pl.how === 'entry'
        ? `<p><b>#${pl.from} → #${pl.to}</b>, as if they'd gone in there on ${fmtDate(pl.joined)}: their Entry Position ${shownAs(String(pl.entry.was))} → ${pl.entry.now}. No result and nobody else's history changes, and nothing on the site says they were moved.${pl.cleared ? ' Today’s Move to row for them on the Adjustments tab is cleared.' : ''}${whoMoves}</p>`
        : `<p><b>#${pl.from} → #${pl.to}</b> from today, with a row on the Adjustments tab (Move to ${pl.to}, “place corrected”). Changing where they went in would change other players’ results or history, so that stays as it was, ${pl.quiet ? 'but as it’s before Placements From, nothing on the site says they were moved, and their “started” and “best” count from their new place. Their Joined date and their history before it stay' : 'and the ladder\'s movements show the move'}.${whoMoves}</p>`;
      result.innerHTML = placeText + (p.changes.length ? `<p>This changes ${p.changes.length === 1 ? 'one thing' : `${p.changes.length} things`} in their row of the Players tab:</p>` : pl ? '' : '<p>Their row of the Players tab stays as it is.</p>')
        + (p.changes.length ? `<ul class="ap-changes">${p.changes.map(c => `<li><span>${esc(c.field)}</span> ${shownAs(c.was)} <span class="muted">→</span> ${shownAs(c.now)}</li>`).join('')}</ul>` : '')
        + (nRefs ? `<p>Their name is also changed to <b>${esc(p.name)}</b> in ${nRefs === 1 ? '1 row' : `${nRefs} rows`} that name them: ${refs.map(([t, n]) => `${esc(t)} ${n}`).join(', ')}.</p>` : '')
        + (p.canWrite ? '<p><button type="button" class="btn" id="ap-go">Save changes</button></p>'
          : '<p class="small muted">The site can’t write to this sheet: make these changes in their row by hand.</p>');
      confirmButton('Save changes', 'Saving…', r => {
        const fields = [...r.changes.map(c => c.field.toLowerCase()), ...(r.place && r.place.how === 'entry' ? ['Entry Position'] : [])];
        const place = r.place ? `Now #${r.place.to}${r.place.how === 'adjust' ? ', with a Move to row on the Adjustments tab' : ''}. ` : '';
        const row = fields.length ? `Changed ${fields.join(', ')} in their row` : r.place ? '' : 'Their row is unchanged';
        return `<b>Saved ${esc(r.name)}.</b> ${place}${row}${Object.keys(r.refs || {}).length ? `${row ? ', and' : 'Changed'} their name in the other tabs.` : row ? '.' : ''}`;
      });
    };
    // Taking him off the ladder (or back): Check first, as with every other change.
    const showRemove = p => {
      const n = p.moved || 0, ones = x => `${x === 1 ? '1 player' : `${x} players`}`;
      const up = n ? ` ${ones(n)} below them move up one.` : '';
      const text = {
        off: `<b>${esc(p.name)}</b> comes off the ladder today, quietly: a row on the Freezes tab (Off ladder, from today, no end date). They were #${p.from}.${up} Nothing shows in public, and their results and profile stay. To bring them back, pick them here and press Bring them back: they go back in at #${p.from}.`,
        leave: `<b>${esc(p.name)}</b> leaves the ladder today, for good: a row on the Adjustments tab (Leave). They were #${p.from}.${up} The ladder's movements show “left the ladder (was #${p.from})”. Their results and profile stay.`,
        back: `<b>${esc(p.name)}</b> comes back today at <b>#${p.to}</b>, where they were: today goes in as the To date of their Off ladder row on the Freezes tab.${n ? ` ${ones(n)} move down one.` : ''}`,
        delete: `<b>${esc(p.name)}</b>'s row is deleted from the Players tab, as if they'd never been added: nothing else in the sheet names them.${p.from ? ` They're #${p.from} now.${up}` : ''} Their personal link stops working. To undo it, add them again.`,
      }[p.what];
      const go = { off: 'Take them off', leave: 'They have left', back: 'Bring them back', delete: 'Delete them' }[p.what];
      result.innerHTML = `<p>${text}</p>${p.note ? `<p class="small">${esc(p.note.trim())}</p>` : ''}`
        + (p.canWrite ? `<p><button type="button" class="btn" id="ap-go">${go}</button></p>` : '<p class="small muted">The site can’t write to this sheet: make this change by hand.</p>');
      confirmButton(go, 'Saving…', r => `<b>${esc(r.name)}</b>: ${{ off: 'off the ladder', leave: 'has left the ladder', back: `back at #${r.to}`, delete: 'deleted from the Players tab' }[r.what]}.`);
    };
    $('#ap-rm-btns').addEventListener('click', async e => {
      const b = e.target.closest('[data-rm]');
      if (!b || !editing) return;
      const f = { edit: editing.id, remove: b.dataset.rm, reason: form.rmReason.value };
      result.innerHTML = '<p class="small muted">Checking…</p>';
      try { const p = await api('/api/admin/player', f); planned = f; showRemove(p); }
      catch (err) { planned = null; result.innerHTML = `<p class="pf-error">${esc(err.message)}</p>`; }
    });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = fields();
      result.innerHTML = '<p class="small muted">Checking…</p>';
      try {
        const p = await api('/api/admin/player', f);
        planned = f;
        (editing ? showEdit : showAdd)(p);
      } catch (err) {
        planned = null;
        result.innerHTML = `<p class="pf-error">${esc(err.message)}</p>`;
        const there = err.body && err.body.existing && players.find(x => x.id === err.body.existing);
        if (there) {
          result.insertAdjacentHTML('beforeend', `<p><button type="button" class="btn ghost" id="ap-instead">Edit ${esc(there.first)} instead</button></p>`);
          $('#ap-instead').addEventListener('click', () => { setMode(there); form.first.focus(); });
        }
      }
    });

    setMode(null);
    // Arrived from a join request's "Add to the ladder": his details filled in, ready for a place and Check.
    if (joinPrefill) {
      const j = joinPrefill; joinPrefill = null;
      form.first.value = j.first; form.last.value = j.last; form.club.value = j.club; form.phone.value = j.phone; form.invitedBy.value = j.invited;
      form.position.focus();
    }
    try { players = (await api('/api/admin/players')).players; }
    catch (err) { $('#pp').insertAdjacentHTML('beforeend', `<p class="pf-error">The player list couldn't be loaded (${esc(err.message)}), so only adding works just now.</p>`); }
  }

  // ---------- badges ----------
  // Which badges exist is secret: the server only sends the ones a player has earned. Each is drawn as a medal
  // whose frame says how rare it is (Club, Challenger, Masters, Grand Slam): see medal.js.

  // Medals are drawn by medal.js (window.Medal). Until a badge has its own artwork, the local copy of the site
  // fills the middle with placeholder art (to judge the look); elsewhere it shows the badge's initials.
  const TIER = Object.fromEntries(Object.entries(window.Medal.TIERS).map(([k, v]) => [k, { label: v.label }]));
  const PREVIEW_ART = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const medal = (b, size = 56, opts) => window.Medal.draw(!b.art && !b.artSvg && PREVIEW_ART ? { ...b, artSvg: window.Medal.placeholder(b.id) } : b, size, opts);
  const badgeMeta = b => [TIER[b.tier] ? TIER[b.tier].label : '', b.fin ? `awarded by ${D.settings.director || 'the Ladder Director'}` : '', b.top === 'baton' ? 'passes on when someone beats it' : '', b.top === 'once' ? 'once ever' : ''].filter(Boolean).join(' · ');
  function badgeShelf(k, p) {
    const list = p.badges || [];
    const more = '<span class="medal-more" title="More badges to find">?</span>';
    if (!list.length) return `<h3 class="sub">Badges</h3><div class="medals">${more}<p class="small muted medal-none">No badges yet. They're secret until someone earns one.</p></div>`;
    return `<h3 class="sub">Badges <span class="muted small">· ${list.length} earned</span></h3>
      <div class="medals" data-shelf="${esc(k)}">${list.map((b, i) => `<button type="button" class="medal" data-medal="${i}" aria-label="${esc(b.name)}" title="${esc(b.name)}">${medal(b, 60, { centre: true })}</button>`).join('')}${more}</div>
      <div class="medal-detail" id="medal-detail" hidden></div>`;
  }
  function badgeDetail(b) {
    const others = b.holders > 1 ? `${b.holders} players have this` : b.top === 'baton' ? 'Held by one player' : 'The only player with this';
    return `<div class="medal-big">${medal(b, 136)}</div><div>
      <p class="medal-name">${esc(b.name)}</p><p class="small muted">${esc(badgeMeta(b))}</p>
      ${b.how ? `<p class="medal-how">${esc(b.how)}</p>` : ''}
      <p class="small muted">${b.date ? `${b.top === 'baton' ? 'Since' : 'Earned'} ${fmtDate(b.date, true)} · ` : ''}${others}</p></div>`;
  }
  document.addEventListener('click', e => {
    const chip = e.target.closest('button[data-rp]');
    if (!chip) return;
    const tile = document.getElementById(`rp-${chip.dataset.rp}`);
    if (tile) { tile.open = true; tile.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-medal]');
    if (!btn) return;
    const k = btn.closest('[data-shelf]').dataset.shelf, b = (P(k).badges || [])[+btn.dataset.medal], box = $('#medal-detail');
    if (!b || !box) return;
    const same = btn.classList.contains('on');
    document.querySelectorAll('.medal.on').forEach(x => x.classList.remove('on'));
    box.hidden = same;
    if (!same) { btn.classList.add('on'); box.innerHTML = badgeDetail(b); }
  });

  // All badges, the site admin's tab on the admin page: every badge, who has it, and the ones nobody has yet.
  async function badgesBox(out, k) {
    out.innerHTML = '<p class="empty">Loading…</p>';
    const res = await fetch('/api/badges', { headers: { 'x-badges-key': k } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { out.innerHTML = `<p class="pf-error">${esc(body.error || 'Not available')}</p>`; return; }
    const kinds = { once: 'once ever', held: 'held', limited: 'limited edition', manual: 'given by hand' };
    const row = b => `<li class="ab-row${b.holders.length ? '' : ' nobody'}">${medal(b, 60)}<div>
      <p class="ab-name">${esc(b.name)} <span class="muted small">${esc([b.series, kinds[b.kind]].filter(Boolean).join(' · '))}</span></p>
      <p class="small">${esc(b.how || '')}</p>
      <p class="small muted">${b.holders.length ? b.holders.map(h => `<a href="#/p/${esc(h.p)}">${esc(h.name)}</a> ${esc(shortDate(h.date))}`).join(', ') : 'Nobody yet'}</p></div></li>`;
    const total = body.badges.length, earned = body.badges.filter(b => b.holders.length).length;
    // The switch: whether players see badges on their profiles. Off, they're still worked out for this page.
    const sw = `<div class="update-box badge-switch">
      <p><b>Badges on players' profiles: ${body.public ? '<span class="sw-on">on</span>' : '<span class="sw-off">off</span>'}</b>${body.changed ? ` <span class="small muted">(changed ${esc(shortDate(body.changed.slice(0, 10)))})</span>` : ''}</p>
      <p><button type="button" class="btn${body.public ? ' ghost' : ''}" id="badge-switch">${body.public ? 'Hide badges from players' : 'Show badges to players'}</button></p>
    </div>`;
    out.innerHTML = sw + (body.secret ? `<p class="small muted">${earned} of ${total} badges earned by someone so far.</p>` : '<p class="empty">The secret badge rules aren\'t loaded on this server (BADGE_SECRET isn\'t set).</p>') +
      Object.entries(TIER).map(([t, info]) => {
        const list = body.badges.filter(b => b.tier === t);
        return list.length ? `<h3 class="sub">${info.label}</h3><ul class="all-badges">${list.map(row).join('')}</ul>` : '';
      }).join('') +
      (body.fin.length ? `<h3 class="sub">Awarded by the Ladder Director</h3><ul class="all-badges">${body.fin.map(row).join('')}</ul>` : '');
    out.onclick = async e => {
      if (e.target.id !== 'badge-switch') return;
      const turnOn = /Show/.test(e.target.textContent);
      if (turnOn && !confirm('Show badges to every player now? They will see the badges they have earned on their profiles straight away.')) return;
      e.target.disabled = true;
      const r2 = await fetch('/api/badges/public', { method: 'POST', headers: { 'x-badges-key': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ on: turnOn }) });
      if (!r2.ok) { e.target.disabled = false; alert("That didn't work. Try again."); return; }
      await load(true);
      badgesBox(out, k);
    };
  }

  // ---------- player profiles ----------
  // Players fill in their own profile through a personal link from the Ladder Director (#/me/<code>).
  // Everything they send waits for his approval; the site only ever shows approved profiles.

  const adminKey = () => { try { return sessionStorage.getItem('ladder-key') || ''; } catch { return ''; } };
  const PROFILE_ROWS = [['since', 'Playing since'], ['nationality', 'Nationality'], ['plays', 'Plays'], ['racquet', 'Racquet']];
  const playsText = pr => [pr.hand, pr.backhand && `${pr.backhand.toLowerCase()} backhand`].filter(Boolean).join(', ');
  const avatar = (p, cls = '') => p.profile && p.profile.photo ? `<img class="avatar ${cls}" src="${esc(p.profile.photo)}" alt="" loading="lazy">` : '';

  function profileCard(k, p) {
    const pr = p.profile || {};
    const rows = PROFILE_ROWS.map(([key, label]) => [label, key === 'plays' ? playsText(pr) : pr[key]]).filter(([, v]) => v);
    const words = [['times', 'Ladder availability'], ['achievements', 'Tennis achievements'], ['summary', 'Personal summary']].filter(([key]) => pr[key]);
    if (!rows.length && !words.length && !pr.photo) return '';
    return `<div class="pcard">
      ${pr.photo ? `<img class="pcard-photo" src="${esc(pr.photo)}" alt="${esc(p.name)}">` : ''}
      <div class="pcard-body">
        ${rows.length ? `<dl class="pcard-facts">${rows.map(([l, v]) => `<div><dt>${l}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
        ${words.map(([key, label]) => `<p class="pcard-words"><b>${label}</b> ${esc(pr[key])}</p>`).join('')}
      </div>
    </div>`;
  }
  // Asking Fin for your profile link: a button in your own "This is you" box, or, for a visitor who hasn't
  // picked themselves yet, a quiet link at the foot of the profile.
  const askLink = p => wa(`Hi ${first()}, it's ${p.name}. Please could you send me my link to ${p.profile ? 'update' : 'fill in'} my ladder profile?`);
  const profileFoot = (k, p) =>
    (!me ? `<p class="profile-ask"><a class="linkish" target="_blank" rel="noopener" href="${askLink(p)}">Is this you? Get your profile link</a></p>` : '') +
    (adminKey() ? `<p class="director-bar"><span>Ladder Director</span> <button type="button" class="btn ghost small-btn" data-send-link="${k}" data-name="${esc(p.name)}">Send ${esc(p.name)} a profile link</button></p>` : '');

  // The Director's "Send profile link": makes a new link (cancelling the player's old one) and opens WhatsApp.
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-send-link]');
    if (!b) return;
    // A player who already has a link loses it when a new one is made: check first.
    if (b.dataset.hasLink && !confirm(`${b.dataset.name || 'This player'} already has a link. Sending a new one cancels it. Send a new one?`)) return;
    // Open the WhatsApp tab now, inside the click, so the browser doesn't block it as a pop-up.
    const win = window.open('', '_blank');
    b.disabled = true; const label = b.textContent; b.textContent = 'Making the link…';
    try {
      const res = await fetch(`/api/admin/link/${encodeURIComponent(b.dataset.sendLink)}`, { method: 'POST', headers: { 'x-admin-key': adminKey() } });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (win) win.location.href = body.whatsapp; else location.href = body.whatsapp;
      b.textContent = 'Send a new link';
      b.dataset.hasLink = '1';
      const status = b.closest('li') && b.closest('li').querySelector('.pf-status');
      if (status) status.textContent = 'link sent just now';
    } catch (err) {
      if (win) win.close();
      alert(err.message || 'That didn\'t work');
      b.textContent = label;
    } finally { b.disabled = false; }
  });

  // A photo picker: drag to move, slide to zoom. Made in the browser, so the original (and its hidden location
  // data) never leaves the phone. Profiles: a circle, giving back a 600×600 JPEG. With { w, h, out }: a w×h frame
  // (shape() changes it), giving back a JPEG out pixels wide; onChange runs when a move or zoom settles.
  function cropper(box, opt = {}) {
    const round = !opt.w, OUT = opt.out || 600, MAX = opt.max || 560000;
    let W = opt.w || 260, H = opt.h || 260;
    box.innerHTML = `<div class="crop${round ? '' : ' crop-rect'}"><canvas></canvas>
      <label class="crop-zoom">Zoom <input type="range" min="1" max="3" step="0.01" value="1"></label></div>`;
    const cv = box.querySelector('canvas'), ctx = cv.getContext('2d'), zoom = box.querySelector('input');
    let img = null, z = 1, x = 0, y = 0, base = 1, drag = null;
    const size = () => { cv.width = W * 2; cv.height = H * 2; cv.style.width = `${W}px`; cv.style.height = `${H}px`; };
    const clamp = () => { const w = img.width * base * z, h = img.height * base * z; x = Math.min(0, Math.max(W - w, x)); y = Math.min(0, Math.max(H - h, y)); };
    const fit = () => { base = Math.max(W / img.width, H / img.height); z = 1; zoom.value = 1; x = (W - img.width * base) / 2; y = (H - img.height * base) / 2; };
    const draw = () => {
      ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.drawImage(img, x, y, img.width * base * z, img.height * base * z);
      if (round) { ctx.fillStyle = 'rgba(16,37,26,.55)'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2, true); ctx.fill(); }
    };
    const changed = () => { if (opt.onChange) opt.onChange(); };
    size();
    zoom.addEventListener('input', () => {
      if (!img) return;
      const old = z; z = +zoom.value;
      x = W / 2 - (W / 2 - x) * (z / old); y = H / 2 - (H / 2 - y) * (z / old); clamp(); draw();
    });
    zoom.addEventListener('change', changed);
    cv.addEventListener('pointerdown', ev => { if (!img) return; drag = { px: ev.clientX, py: ev.clientY, x, y }; cv.setPointerCapture(ev.pointerId); });
    cv.addEventListener('pointermove', ev => { if (!drag) return; x = drag.x + ev.clientX - drag.px; y = drag.y + ev.clientY - drag.py; clamp(); draw(); });
    cv.addEventListener('pointerup', () => { if (drag) { drag = null; changed(); } });
    return {
      load(file) {
        return new Promise((ok, fail) => {
          const u = URL.createObjectURL(file), im = new Image();
          im.onload = () => { img = im; fit(); draw(); box.hidden = false; ok(); changed(); };
          im.onerror = () => fail(new Error("That photo couldn't be opened: try a JPEG or PNG"));
          im.src = u;
        });
      },
      shape(w, h) { W = w; H = h; size(); if (img) { fit(); draw(); changed(); } },
      has: () => !!img,
      clear() { img = null; box.hidden = true; },
      result() {
        const out = document.createElement('canvas'), k = OUT / W; out.width = OUT; out.height = Math.round(H * k);
        const o = out.getContext('2d');
        o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
        o.drawImage(img, x * k, y * k, img.width * base * z * k, img.height * base * z * k);
        for (const q of [0.86, 0.75, 0.62]) { const d = out.toDataURL('image/jpeg', q); if (d.length < MAX) return d; }
        return out.toDataURL('image/jpeg', 0.5);
      },
    };
  }

  // The player's own page, opened from their personal link (#/me/<code>), in tabs:
  //   Challenges (#/me/<code>)       their matches by whose move it is, then who to challenge. Where online
  //                                  challenges are off it's Matches: just their scheduled matches, for results.
  //   Profile (#/me/<code>/profile)  the profile everyone sees from the ladder.
  //   Notifications (…/notifications)  on or off on this device, and what to hear about (where d.push).
  //   Edit profile (…/edit)          the form; the Ladder Director approves what they send.
  // #/me/<code>/<player>, from a ball on the ladder, opens Challenges with the challenge form for that player.
  // The first time a link is opened on a device, a welcome comes before the page: what the link is, whose it is, and
  // Yes to be remembered here. Nothing is kept on the device, and the link doesn't count as opened, until they say yes.
  let meYes = ''; // the link said yes to, for a browser that can't remember it (private mode)
  const deviceWord = () => !matchMedia('(pointer: coarse)').matches ? 'computer' : matchMedia('(max-width: 700px)').matches ? 'phone' : 'device';
  function welcomePage(w, code) {
    const p = D.players[w.key], name = (p ? p.name : w.name).replace(/\.$/, ''), fn = esc(name.split(/\s+/)[0]), dev = deviceWord();
    const was = myLink(); // another player's link, on this device until now
    const photo = p && p.profile && p.profile.photo;
    main.innerHTML = `<section class="panel welcome"><div class="panel-body">
      <p class="wl-k">Your private link</p>
      <div class="wl-ph">${photo ? `<img src="${esc(photo)}" alt="">` : `<span aria-hidden="true">${esc(initials(name))}</span>`}</div>
      <h2>Are you ${esc(name)}?</h2>
      ${p && p.rank ? `<p class="wl-rk">#${p.rank} on the ladder</p>` : ''}
      <p class="wl-lead">This link opens your own ladder page. Tap Yes and this ${dev} will remember you. No password, nothing to install.</p>
      <button type="button" class="btn wl-yes" id="wl-yes">Yes, I’m ${fn}</button>
      ${was ? `<p class="wl-was">This ${dev} is set up for ${esc(P(was.key).name)} now. Yes changes it to ${fn}.</p>` : ''}
      <div class="wl-what"><p>On your page you can</p>
        <ul class="g-ticks">
          ${w.online ? '<li>Challenge players and agree when to play</li>' : ''}
          <li>Enter and confirm your match results</li>
          <li>Add a photo and fill in your profile</li>
        </ul></div>
      <p class="wl-foot">Keep this link to yourself: anyone who has it can act as you.</p>
      <p class="wl-foot"><b>Not ${fn}?</b> Don’t tap Yes. <a target="_blank" rel="noopener" href="${wa(`Hi ${first()}, please could you send me my ladder link?`)}">Ask ${esc(first())} for your own link</a> or <a href="#/ladder">see the ladder</a>.</p>
    </div></section>`;
    $('#wl-yes').addEventListener('click', () => {
      meYes = code;
      document.body.classList.remove('in-welcome');
      window.scrollTo(0, 0);
      mePage(route());
    });
  }
  let meCache = null; // { code, d, at }: switching tabs doesn't load the page again (for a minute)
  async function mePage(r) {
    const code = r.arg, base = `#/me/${encodeURIComponent(code)}`;
    let d = meCache && meCache.code === code && Date.now() - meCache.at < 60 * 1000 ? meCache.d : null;
    const known = myLink();
    if (!d && meYes !== code && !(known && known.code === code)) {
      document.body.classList.add('in-welcome'); // no menu or buttons around it (render() takes this off again)
      main.innerHTML = '<p class="empty">Loading your page…</p>';
      const res = await fetch(`/api/me/${encodeURIComponent(code)}/who`, { cache: 'no-store' });
      const w = await res.json();
      const now = route();
      if (now.page !== 'me' || now.arg !== code) return; // moved on while it loaded
      // A new link for the player this device already remembers: nothing to ask.
      if (res.ok && !(known && known.key === w.key)) { welcomePage(w, code); return; }
      document.body.classList.remove('in-welcome'); // (a link that doesn't work says so below)
    }
    if (!d) {
      main.innerHTML = panel({ kicker: 'Your ladder page', title: 'Loading…', body: '<p class="empty">Loading your page…</p>' });
      const res = await fetch(`/api/me/${encodeURIComponent(code)}`);
      const got = await res.json();
      if (!res.ok) { main.innerHTML = panel({ kicker: 'Your ladder page', title: 'Link not working', body: `<p class="empty">${esc(got.error)}</p>` }); return; }
      d = got;
      // This device remembers the link, so #/my (the address in the players' WhatsApp messages) and the ladder's
      // "Your ladder page" button open it without hunting for the message.
      store.set('ladder-link', JSON.stringify({ code, key: d.key }));
      if (D.players[d.key] && me !== d.key) { me = d.key; store.set('ladder-me', me); }
      if (d.play) {
        // Suggestions and challenge checks read the public ladder: make sure it's this minute's.
        try { const lr = await fetch('/api/ladder?fresh', { cache: 'no-store' }); if (lr.ok) D = await lr.json(); } catch { /* keep the one we have */ }
      }
      meCache = { code, d, at: Date.now() };
      const now = route();
      if (now.page !== 'me' || now.arg !== code) return; // moved on while it loaded
    }
    const tab = ['profile', 'edit', d.push && 'notifications'].includes(r.arg2) ? r.arg2 : d.play ? 'challenges' : 'profile';
    const p = D.players[d.key];
    const tabs = [d.play && ['challenges', d.play.mode === 'off' ? 'Matches' : 'Challenges'], ['profile', 'Profile'], d.push && ['notifications', 'Notifications']].filter(Boolean);
    const onTab = tab === 'edit' ? 'profile' : tab;
    main.innerHTML = panel({
      cls: 'me-page play',
      // His photo (or initials, which open his profile), name and club, and his rank as the page's one big number.
      title: `<span class="me-id"><a class="me-ph" href="${base}/profile" aria-label="Your profile">${p && p.profile && p.profile.photo ? `<img src="${esc(p.profile.photo)}" alt="">` : `<span>${esc((p ? p.name : d.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span>`}</a><span class="me-nm">${esc(p ? p.name : d.name)}${p && p.club ? `<small>${esc(p.club)}</small>` : ''}</span>${p && p.rank ? `<span class="me-rk" aria-label="Rank ${p.rank}">${p.rank}<small>on the ladder</small></span>` : ''}</span>`,
      tools: `<nav class="tabs me-tabs">${tabs.map(([t, label]) => `<a href="${base}${t === 'challenges' ? '' : `/${t}`}"${t === onTab ? ' class="on"' : ''}>${label}${t === 'challenges' ? '<span class="n" hidden></span>' : ''}</a>`).join('')}</nav>`,
      body: '<div id="me-tab"></div>',
    });
    const box = $('#me-tab');
    if (d.push) notifyTab(tab === 'notifications' ? box : null, d, code);
    if (d.play) moveCount(d.play);
    ntAsk = null;
    if (!r.arg2 && ntFirst(d)) ntWelcome(box, d, code, () => mePage(route()));
    else if (tab === 'challenges') playSection(box, d, code);
    else if (tab === 'profile') box.innerHTML = `<p class="me-edit"><a class="btn ghost small-btn" href="${base}/edit">Edit profile</a></p>${p ? profileView(d.key, '', true).body : '<p class="empty">Your profile shows here once you’re on the ladder.</p>'}`;
    else if (tab === 'edit') profileSection(box, d, code);
    // From a ball on the ladder: open the challenge form for that player (or, if there's no button for him, show
    // him in the list), and drop the player from the address so a reload doesn't do it again.
    if (r.arg2 && tab === 'challenges') {
      history.replaceState(null, '', base);
      const btn = box.querySelector(`[data-pl="challenge"][data-opp="${CSS.escape(r.arg2)}"]`);
      if (btn) {
        const more = btn.closest('details'); if (more) more.open = true;
        btn.click();
        const form = box.querySelector('[data-pl-form="challenge"]');
        (form || btn).scrollIntoView({ block: 'center' });
      } else {
        const li = [...box.querySelectorAll(`a[href="#/p/${CSS.escape(r.arg2)}"]`)].map(a => a.closest('li')).find(Boolean);
        if (li) { const more = li.closest('details'); if (more) more.open = true; li.scrollIntoView({ block: 'center' }); li.classList.add('pl-flag'); }
      }
    }
  }

  // ---------- notifications ----------
  // Three ways in (d.push: the site's public key, what they can hear about and whether each is on, and whether any of
  // their devices has them on): the Notifications tab of their own page, an offer after they send or answer a challenge
  // (ntOffer), and on an iPhone the first thing they see when the Home Screen app opens (ntWelcome). The phone shows
  // them through sw.js. An iPhone only allows it once the site is on the Home Screen, so in its browser there are steps
  // for that; the Home Screen app opens on the player's own link (its manifest), as it can't see what Safari remembers.
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const asApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const iosOld = () => { const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent); return !!m && (+m[1] < 16 || (+m[1] === 16 && +m[2] < 4)); };
  const ntDev = () => !isIOS() ? deviceWord() : /iPhone|iPod/.test(navigator.userAgent) ? 'iPhone' : 'iPad';
  const ntCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ntKey = k => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const ntSame = (sub, k) => { const a = sub.options && sub.options.applicationServerKey; return !a || [...new Uint8Array(a)].join() === [...ntKey(k)].join(); };
  let ntKept = ''; // told the site once per visit that this device is still on
  // Turning this device on and off, for the three places above. x.sub: what the browser signed up with, null while off.
  function ntDevice(d, code) {
    const x = { sub: null };
    x.tell = async body => {
      const r = await fetch(`/api/me/${encodeURIComponent(code)}/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That didn’t go through. Try again.');
      return j;
    };
    // Signs this device up and waits until the first notification has got through. The browser can hand back an address
    // that's dead (Chrome, when it was turned off before): then a new one, up to twice. Gives back whether it got through.
    const signUp = async () => {
      const reg = await navigator.serviceWorker.ready;
      let s = await reg.pushManager.getSubscription();
      if (s && !ntSame(s, d.push.key)) { await s.unsubscribe(); s = null; }
      for (let go = 0; go < 3; go++) {
        s = s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ntKey(d.push.key) });
        store.set('ladder-nt', d.key);
        let { state } = await x.tell({ do: 'on', sub: s.toJSON() });
        for (let i = 0; i < 20 && state === 'wait'; i++) {
          await new Promise(r => setTimeout(r, 2000));
          ({ state } = await x.tell({ do: 'check', sub: s.toJSON() }).catch(() => ({ state: 'wait' })));
        }
        if (state !== 'dead') { x.sub = s; ntKept = code; d.push.on = true; return state === 'ok'; }
        await s.unsubscribe(); s = null;
      }
      store.set('ladder-nt', '');
      throw new Error('That didn’t work: this browser’s notification service isn’t answering. Try again in a few minutes.');
    };
    // Is this device on already? Tells the site so, in case it has lost it.
    x.find = async () => {
      try {
        const reg = ntCan() && Notification.permission === 'granted' ? await navigator.serviceWorker.getRegistration('/') : null;
        const had = reg && await reg.pushManager.getSubscription();
        // Another player's until now (a shared computer), or from an old key: off.
        if (had && (store.get('ladder-nt') !== d.key || !ntSame(had, d.push.key))) await had.unsubscribe();
        else if (had) {
          x.sub = had;
          // Still on, but the site has found its address dead: sign up again, out of sight (it was allowed before).
          if (ntKept !== code) { ntKept = code; x.tell({ do: 'keep', sub: had.toJSON() }).then(async r => { if (r.state === 'dead') { await had.unsubscribe(); await signUp(); } }).catch(() => { ntKept = ''; }); }
        }
      } catch { /* shown as off */ }
    };
    // From a tap on btn. say(text, bad) shows how it's going. Gives back whether it's on.
    x.on = async (btn, say) => {
      const was = btn.textContent;
      btn.disabled = true; btn.textContent = 'Turning on…'; say('');
      // Signing up with Google or Apple is usually a few seconds, but can be half a minute the first time.
      const slow = setTimeout(() => { if (Notification.permission === 'granted') say('Still turning on. The first time can take up to a minute.'); }, 7000);
      try {
        // Asked first, inside the tap: an iPhone won't ask otherwise.
        if (await Notification.requestPermission() !== 'granted') throw Object.assign(new Error('Not turned on: tap Allow when it asks.'), { blocked: Notification.permission === 'denied' });
        await navigator.serviceWorker.register('/sw.js');
        const got = await signUp();
        say(got ? '' : 'The first one is taking a while to get through.');
        return true;
      } catch (err) {
        btn.disabled = false; btn.textContent = was;
        say(err.blocked ? `They’re blocked on this ${ntDev()}. The Notifications tab on your page shows how to allow them.` : err.name === 'AbortError' || err.name === 'NotAllowedError' ? 'This browser wouldn’t turn them on. Private windows can’t have them.' : err.message, true);
        return false;
      } finally { clearTimeout(slow); }
    };
    x.off = async () => {
      const was = x.sub.toJSON();
      await x.sub.unsubscribe(); // off here whatever the site says next
      x.sub = null; store.set('ladder-nt', '');
      await x.tell({ do: 'off', sub: was }).then(r => { d.push.on = !!r.on; }).catch(() => {}); // the push service tells the site too, next time
    };
    return x;
  }
  const NT_BELL = '<svg class="nt-bell" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5a5 5 0 0 0-5 5c0 4.5-1.8 5.8-1.8 6.5h13.6c0-.7-1.8-2-1.8-6.5a5 5 0 0 0-5-5ZM8.2 16.2a1.9 1.9 0 0 0 3.6 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const NT_TICK = '<svg class="nt-bell nt-ok" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.6 10.2l2.3 2.3 4.6-4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const NT_WHAT = 'New challenges, times and bookings, cancellations and results to confirm';
  // The big button, and what to tap next (not once it's been allowed here before: it isn't asked again).
  const ntButton = () => `<button type="button" class="btn ball nt-big" data-nt="on">Turn on</button>${Notification.permission === 'granted' ? '' : `<p class="nt-then">Then tap <b>Allow</b> ${isIOS() ? `when your ${ntDev()} asks` : deviceWord() === 'computer' ? 'if your browser asks' : 'if your phone asks'}</p>`}<p class="nt-msg" role="status"></p>`;
  const ntSay = el => (text, bad = false) => { const m = el.querySelector('.nt-msg'); if (m) { m.textContent = text; m.classList.toggle('bad', bad); } };
  // Apple's own Share and Add to Home Screen pictures, so they're easy to find.
  const NT_SHARE = '<span class="nt-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 9.5H6.5v10.5h11V9.5H16M12 15V3.5M8.6 6.7 12 3.3l3.4 3.4"/></svg></span>';
  const NT_ADD = '<span class="nt-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.3v7.4M8.3 12h7.4"/></svg></span>';
  const ntSteps = () => `<ol class="nt-steps">
      <li><div><b>Tap Share</b><small>Can’t see it? Tap ••• first</small></div>${NT_SHARE}</li>
      <li><div><b>Scroll down, tap Add to Home Screen</b><small>Not there? Tap Edit Actions at the bottom</small></div>${NT_ADD}</li>
      <li><div><b>Tap Add</b><small>If you see Open as Web App, leave it on</small></div></li>
      <li><div><b>Open Ladder from your Home Screen</b><small>It takes you to part 2</small></div><img class="nt-ic" src="/icon-180.png" alt=""></li>
    </ol><p class="nt-already"><b>Already added it?</b> Open Ladder from your Home Screen.</p>`;

  // After sending or answering a challenge: offered where they have them on nowhere, this browser can (or is an iPhone
  // that can from its Home Screen), and they haven't said Not now on it. ntAsk: { what, id }, the match it's about.
  let ntAsk = null;
  const ntOfferable = d => !!d.push && !d.push.on && store.get('ladder-nt-no') !== d.key
    && (isIOS() && !asApp() ? !iosOld() : ntCan() && Notification.permission !== 'denied');
  function ntOffer(box, d, code) {
    if (!ntAsk || !ntOfferable(d)) return;
    const steps = isIOS() && !asApp(), tab = `#/me/${encodeURIComponent(code)}/notifications`;
    const el = document.createElement('div');
    el.className = 'nt nt-card nt-offer';
    el.innerHTML = `<p class="nt-t">${NT_BELL}Know when they answer</p><p class="nt-s">Get a notification on this ${ntDev()} ${esc(ntAsk.what)}.${steps ? ' Setting it up takes about a minute.' : ''}</p>
      ${steps ? `<a class="btn ball nt-big" href="${tab}">Show me how</a>` : ntButton()}<button type="button" class="nt-no" data-nt="no">Not now</button>`;
    if (ntAsk.title) el.querySelector('.nt-t').lastChild.textContent = ntAsk.title;
    // Under the match it's about while that's open (a new challenge, at Let them know), or under what was just said.
    const card = box.querySelector(`.mv-card[data-id="${CSS.escape(String(ntAsk.id))}"]`), flash = box.querySelector('.pl-flash');
    if (ntAsk.sent && card) { const li = document.createElement('li'); li.className = 'nt-li'; li.append(el); card.after(li); } else if (flash) flash.after(el); else box.prepend(el);
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-nt]');
      if (!b || b.disabled) return;
      if (b.dataset.nt === 'no') { store.set('ladder-nt-no', d.key); ntAsk = null; (el.closest('.nt-li') || el).remove(); return; }
      if (await ntDevice(d, code).on(b, ntSay(el))) { ntAsk = null; el.innerHTML = `<p class="nt-t">${NT_TICK}Notifications are on</p><a class="nt-no" href="${tab}">Also get articles or all results</a>`; }
    });
  }

  // The Home Screen app on an iPhone, until they're turned on or Not now: part 2, before anything else on the page.
  const ntFirst = d => !!d.push && isIOS() && asApp() && ntCan() && Notification.permission === 'default' && store.get('ladder-nt-no') !== d.key;
  function ntWelcome(box, d, code, go) {
    const fn = (P(d.key).name || d.name || '').split(/\s+/)[0];
    box.innerHTML = `<div class="nt nt-card" id="me-nt"><p class="nt-k">Part 2 of 2</p><p class="nt-t">Hi ${esc(fn)}, turn on notifications</p><p class="nt-s">${NT_WHAT}.</p>${ntButton()}<button type="button" class="nt-no" data-nt="no">Not now</button></div>`;
    const el = $('#me-nt');
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-nt]');
      if (!b || b.disabled) return;
      if (b.dataset.nt === 'no') { store.set('ladder-nt-no', d.key); go(); return; }
      if (b.dataset.nt === 'go') { go(); return; }
      if (await ntDevice(d, code).on(b, ntSay(el))) el.innerHTML = `<p class="nt-t">${NT_TICK}Notifications are on</p><button type="button" class="btn ball nt-big" data-nt="go">Go to my ${d.play && d.play.mode !== 'off' ? 'challenges' : 'page'}</button><a class="nt-no" href="#/me/${encodeURIComponent(code)}/notifications">Also get articles or all results</a>`;
    });
  }

  // The Notifications tab. box is null on the page's other tabs: nothing to draw, but the site is still told this device
  // is on, and the page can be added to a Home Screen.
  async function notifyTab(box, d, code) {
    if (box) box.innerHTML = '<div class="nt" id="me-nt" hidden></div><div id="nt-kinds" hidden></div>';
    const el = box && $('#me-nt'), pick = box && $('#nt-kinds');
    const dev = ntDev(), x = ntDevice(d, code);
    if (!document.querySelector('link[rel="manifest"]')) {
      document.head.insertAdjacentHTML('beforeend', `<link rel="manifest" href="/api/me/${esc(encodeURIComponent(code))}/app.webmanifest"><link rel="apple-touch-icon" href="/icon-180.png"><meta name="apple-mobile-web-app-title" content="Ladder">`);
    }
    // What they hear about, once it's on here: their own challenges always, the others as they choose (the same on all
    // their devices). Saved as each is switched.
    const drawKinds = () => {
      pick.hidden = !x.sub;
      if (pick.innerHTML) return;
      pick.innerHTML = `<h3 class="sx-h">What you hear about</h3><ul class="nt-list">${d.push.kinds.map(k => `<li><label><span><b>${esc(k.label)}</b><small>${esc(k.what)}</small>${k.always ? '<small class="nt-lock"><svg viewBox="0 0 12 14" aria-hidden="true"><path d="M3.5 6V4a2.5 2.5 0 0 1 5 0v2M2 6h8v6.5H2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>Always on with notifications</small>' : ''}</span><input type="checkbox" role="switch" data-kind="${esc(k.key)}"${k.on ? ' checked' : ''}${k.always ? ' disabled' : ''}></label></li>`).join('')}</ul><p class="nt-note" role="status">The same on every device you turn on.</p>`;
      pick.addEventListener('change', async e => {
        const i = e.target, k = d.push.kinds.find(y => y.key === i.dataset.kind), note = pick.querySelector('.nt-note');
        i.disabled = true;
        try { await x.tell({ do: 'choose', kind: k.key, on: i.checked }); k.on = i.checked; note.classList.remove('bad'); note.textContent = `Saved: ${k.label} ${k.on ? 'on' : 'off'}.`; }
        catch (err) { i.checked = k.on; note.classList.add('bad'); note.textContent = err instanceof TypeError ? 'Not saved: no connection. Try again.' : `Not saved. ${err.message}`; }
        i.disabled = false;
      });
    };
    const draw = (said = '', bad = false) => {
      if (!el || !document.contains(el)) return;
      drawKinds();
      const row = (state, btn = '') => `<div class="nt-row">${NT_BELL}<p><b>Notifications</b><small>${state}</small></p>${btn}</div>`;
      const how = (title, list, then) => `<details class="nt-how" open><summary>${title}</summary><ol>${list.map(y => `<li>${y}</li>`).join('')}</ol><p>${then}</p></details>`;
      let card = false;
      if (isIOS() && iosOld()) el.innerHTML = row(`This ${dev} needs iOS 16.4 or later. Update it in Settings, then General`);
      else if (isIOS() && !asApp()) {
        const part1 = `<p class="nt-k">Part 1 of 2</p><p class="nt-t">Put Ladder on your Home Screen</p><p class="nt-s">${dev}s only allow notifications from there.</p>${ntSteps()}`;
        card = !d.push.apple;
        el.innerHTML = card ? part1 : row('On for one of your Apple devices') + `<details class="nt-how"><summary>Set up this ${dev}</summary>${part1}</details>`;
      } else if (!ntCan()) el.innerHTML = row(isIOS() ? `This ${dev} can’t show them. Update it in Settings, then General` : 'This browser can’t show them. Try Chrome');
      else if (Notification.permission === 'denied') {
        el.innerHTML = row(`Blocked on this ${dev}`) + how('How to allow them', isIOS() ? ['Open <b>Settings</b>, then <b>Notifications</b>', 'Tap <b>Ladder</b> and switch on <b>Allow Notifications</b>']
          : ['Tap the icon to the left of the web address', 'Tap <b>Permissions</b> or <b>Site settings</b>, then allow <b>Notifications</b>'], 'Then close this page and open it again.');
      } else if (x.sub) el.innerHTML = row(`On for this ${dev}`, '<button type="button" class="btn ghost small-btn" data-nt="off">Turn off</button>') + '<p class="nt-msg" role="status"></p>';
      else { card = true; el.innerHTML = `<p class="nt-t">${NT_BELL}Turn on notifications</p><p class="nt-s">${NT_WHAT}, on this ${dev}.</p>${ntButton()}`; }
      el.classList.toggle('nt-card', card);
      ntSay(el)(said, bad);
      el.hidden = false;
    };
    if (el) el.addEventListener('click', async e => {
      const b = e.target.closest('[data-nt]');
      if (!b || b.disabled) return;
      if (b.dataset.nt === 'on') {
        let said = '';
        const ok = await x.on(b, (t, bad) => { said = t; ntSay(el)(t, bad); });
        if (ok || Notification.permission === 'denied') draw(ok ? said : '');
        return;
      }
      b.disabled = true; b.textContent = 'Turning off…';
      try { await x.off(); draw('Turned off.'); } catch (err) { draw(err.message, true); }
    });
    await x.find();
    draw();
  }
  // The site can be added to a Home Screen, but Android isn't to ask people to on its own.
  addEventListener('beforeinstallprompt', e => e.preventDefault());
  // A notification tapped while the site is open: to the player's page, or the article or result, with what's there now.
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    const go = String((e.data && e.data.ladderGo) || '');
    if (/^#\/(news|results)\b/.test(go)) { load(true).catch(() => {}).then(() => { location.hash = go; }); return; }
    if (go !== '#/my') return;
    meCache = null;
    if (route().page === 'me' && D) mePage({ ...route(), arg2: '' }); else location.hash = '#/my';
  });

  // #/my: the player's own page, on a phone where they've opened their personal link before. It's the address the
  // online-challenge WhatsApp messages give, as a message can't carry the other player's own link.
  function myLinkPage() {
    let l = null;
    try { l = JSON.parse(store.get('ladder-link') || 'null'); } catch { /* an old value */ }
    if (l && l.code) { location.replace(`#/me/${encodeURIComponent(l.code)}`); return; }
    // The Home Screen app, without the link it was made with: a link tapped in WhatsApp opens in the browser, not here,
    // so it's pasted in.
    if (asApp() && new URLSearchParams(location.search).has('app')) {
      main.innerHTML = panel({ kicker: 'Your ladder page', title: 'Paste your personal link', cls: 'paper',
        body: `<p>Copy the link ${esc(first())} sent you on WhatsApp, and paste it here. You only do this once.</p>
          <form class="nt-paste" id="nt-paste"><input name="link" aria-label="Your personal link" placeholder="https://…/#/me/…" autocomplete="off" required><button class="btn">Open my page</button></form><p class="pf-error" id="nt-bad" hidden>That isn’t a personal link. It has /#/me/ in it.</p>` });
      $('#nt-paste').addEventListener('submit', e => {
        e.preventDefault();
        const m = /#\/me\/([\w-]+)/.exec(e.target.link.value);
        if (m) location.hash = `#/me/${m[1]}`; else $('#nt-bad').hidden = false;
      });
      return;
    }
    main.innerHTML = panel({
      kicker: 'Your ladder page', title: 'Open your personal link', cls: 'paper',
      body: `<p>Your ladder page opens from the personal link ${esc(first())} sent you on WhatsApp. Find that message and tap the link. After that, this address takes you straight to your page on this phone.</p>
        <p>Can't find it, it says it isn't valid any more, or you haven't got one yet?</p>
        ${window.Pages.activate(D.settings, { online: D.online, action: me && P(me).rank !== undefined ? activateAction() : `<a class="btn" data-tap="activate" target="_blank" rel="noopener" href="${wa(`Hi ${first()}, please could you send me my ladder link?`)}">Activate your profile</a>` })}`,
    });
  }

  function profileSection(box, d, code) {
    const field = f => {
      const v = d.answers[f.key] || '';
      const input = f.choices ? `<select name="${f.key}"><option value="">–</option>${f.choices.map(c => `<option${c === v ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`
        : f.long ? `<textarea name="${f.key}" maxlength="${f.max}" rows="${f.rows || 3}" placeholder="${esc(f.hint || '')}">${esc(v)}</textarea>`
        : `<input name="${f.key}" value="${esc(v)}" maxlength="${f.max}" ${f.year ? 'inputmode="numeric" pattern="[0-9]{4}"' : ''} placeholder="${esc(f.hint || '')}">`;
      return `<label class="pf-field${f.long ? ' wide' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
    };
    box.innerHTML = `<div class="paper-sheet"><form class="pform" id="pform">
        ${d.waiting ? `<div class="banner new">Your last changes are waiting for the Ladder Director to approve. Saving again replaces them.</div>` : ''}
        <p class="muted">Fill in as much or as little as you like. Everything you save is checked by the Ladder Director before it appears on your profile.</p>
        <div class="pf-photo">
          ${d.photo ? `<img class="pf-current" src="${esc(d.photo)}" alt="Your photo">` : d.hasPhoto ? '<p class="muted">Your photo is waiting for approval.</p>' : ''}
          <label class="btn ghost small-btn">${d.hasPhoto ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" id="pf-file" hidden></label>
          ${d.hasPhoto ? '<label class="pf-remove"><input type="checkbox" id="pf-remove"> Remove my photo</label>' : ''}
          <p class="small muted">A clear head-and-shoulders photo works best. Drag it into the circle and zoom to fit.</p>
          <div id="pf-crop" hidden></div>
        </div>
        <div class="pf-grid">${d.fields.map(field).join('')}</div>
        <label class="pf-consent"><input type="checkbox" id="pf-consent"> I'm happy for this to appear on the public ladder website. If I'm under 18, a parent or guardian has agreed.</label>
        <p class="pf-error" id="pf-error" hidden></p>
        <p class="btns"><button class="btn" type="submit">Save for approval</button></p>
      </form></div>`;
    const crop = cropper($('#pf-crop'));
    $('#pf-file').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f) return;
      try { await crop.load(f); if ($('#pf-remove')) $('#pf-remove').checked = false; } catch (err) { showErr(err.message); }
    });
    const showErr = t => { const el = $('#pf-error'); el.textContent = t; el.hidden = !t; };
    $('#pform').addEventListener('submit', async e => {
      e.preventDefault();
      showErr('');
      const form = new FormData(e.target);
      const body = Object.fromEntries(d.fields.map(f => [f.key, String(form.get(f.key) || '')]));
      body.consent = $('#pf-consent').checked;
      if (!body.consent) { showErr("Tick the box to say you're happy for this to appear on the website."); return; }
      if (crop.has()) body.photo = crop.result();
      if ($('#pf-remove') && $('#pf-remove').checked) body.removePhoto = true;
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const res2 = await fetch(`/api/me/${encodeURIComponent(code)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const out = await res2.json();
        if (!res2.ok) throw new Error(out.error);
        meCache = null; // it's waiting for approval now
        box.innerHTML = `<div class="paper-sheet"><h3 class="sub">Saved, thank you</h3><p>The Ladder Director will check it, and it appears on your profile once it’s approved.</p><p>You can come back to this tab any time to make changes.</p></div>`;
        box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        showErr(err instanceof TypeError ? "That didn't save: check your connection and try again." : err.message || "That didn't save. Try again.");
        btn.disabled = false; btn.textContent = 'Save for approval';
      }
    });
  }

  // ---------- the weather (from the server's /api/weather, which asks Open-Meteo) ----------
  // The forecast at a venue's courts: { venue, known, from (the first hour), days: { date: [[temp, wind, from,
  // gusts, rain %], …] } }, asked for again after half an hour. null when there's none.
  const wxCache = {};
  const wxFor = venue => {
    const k = Ladder.clubOf(venue).toLowerCase(), hit = wxCache[k];
    if (hit && Date.now() - hit.at < 30 * 60000) return hit.p;
    const p = fetch(`/api/weather?venue=${encodeURIComponent(k)}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    wxCache[k] = { at: Date.now(), p };
    return p;
  };
  const hourOf = t => { const m = String(niceTime(t) || '').match(/^(\d{1,2}):\d{2}$/); return m ? +m[1] : null; };
  // A match's weather: the hour it starts and the one after (as the server keeps it once played): { t, w, d, g, r }.
  const wxSlot = (p, date, hour) => {
    const day = p && p.days[date], a = day && day[hour - p.from], b = day && day[hour + 1 - p.from];
    if (!a || !b || a[0] == null || b[0] == null || a[1] == null || b[1] == null) return null;
    const max = (x, y) => (x == null ? y : y == null ? x : Math.max(x, y));
    return { t: Math.round((a[0] + b[0]) / 2), w: Math.round((a[1] + b[1]) / 2), d: a[2], g: max(a[3], b[3]), r: max(a[4], b[4]) };
  };
  // One hour's weather (for the hour a match is on court now): { t, w, d, g, r }.
  const wxHour = (p, date, hour) => {
    const a = p && p.days[date] && p.days[date][hour - p.from];
    return a && a[0] != null && a[1] != null ? { t: a[0], w: a[1], d: a[2], g: a[3], r: a[4] } : null;
  };
  const WX_ICON = {
    temp: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 9.6V3.2a1.5 1.5 0 0 1 3 0v6.4a2.9 2.9 0 1 1-3 0z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="12" r="1.3" fill="currentColor"/></svg>',
    wind: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h8.2a2 2 0 1 0-2-2M2 9.5h11a2 2 0 1 1-2 2M2 13h5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    rain: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2S4 7 4 9.6a4 4 0 0 0 8 0C12 7 8 2.2 8 2.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  };
  // Wind: under 20 km/h fine, 20 or more breezy, 34 or more very windy (the windiest 2% of playing hours).
  const windLvl = w => (w >= 34 ? 'vhi' : w >= 20 ? 'hi' : '');
  const tempWord = t => (t >= 30 ? 'hot' : t >= 25 ? 'warm' : t >= 18 ? 'mild' : 'cool');
  const windWord = s => (s.w >= 20 && s.d === 'SE' ? 'south-easter' : s.w >= 34 ? 'very windy' : s.w >= 20 ? 'breezy' : s.w >= 10 ? 'light' : 'calm');
  // One line: 27° · 36 km/h SE · 5%. played: what it was ("Played in"), from the Fixtures tab.
  const wxLine = (s, played) => `<span class="wx">${played ? `<span class="wx-tag">${played === true ? 'Played in' : esc(played)}</span>` : ''}<span title="Temperature">${WX_ICON.temp}<b>${s.t}°</b></span><span class="${windLvl(s.w)}" title="Wind">${WX_ICON.wind}<b>${s.w}</b> km/h${s.d ? ` ${s.d}` : ''}</span>${s.r == null ? '' : `<span class="${s.r >= 40 ? 'wet' : ''}" title="Chance of rain">${WX_ICON.rain}<b>${s.r}%</b></span>`}</span>`;
  const wxBox = (s, title, foot = 'Forecast from Open-Meteo · it can still change') => {
    const word = windWord(s);
    return `<div class="wx-box"><h5>${title}</h5><div class="wx-cells">
      <div><b>${s.t}°C</b><span>${tempWord(s.t)}</span></div>
      <div class="${windLvl(s.w)}"><b>${s.w} km/h</b><span>${word}${s.d && word !== 'south-easter' ? ` from the ${s.d}` : ''}</span></div>
      <div class="${s.r >= 40 ? 'wet' : ''}"><b>${s.r ?? '–'}%</b><span>chance of rain</span></div></div>
      <p class="wx-foot">${foot}</p></div>`;
  };
  // A place for a match's forecast, filled in once it's on the page (fillWx): a line, or a box with more. Only for
  // a match from today to 15 days ahead, with a time.
  const wxSoon = date => !!date && date >= D.today && date <= Ladder.addDays(D.today, 15);
  // id: a booked match's, so once it's started the place shows the weather on court now (courtState).
  const wxTag = (kind, venue, date, time, id) => {
    if (!wxSoon(date) || hourOf(time) == null) return '';
    const tag = kind === 'box' ? 'div' : 'span';
    return `<${tag} class="wx-ph" data-wx="${kind}" data-v="${esc(venue || '')}" data-d="${esc(date)}" data-t="${hourOf(time)}" data-at="${esc(niceTime(time))}"${id ? ` data-id="${esc(id)}"` : ''}></${tag}>`;
  };
  // The weather table on the offer and challenge forms: each day he could play (today to the last day of the
  // window), morning, afternoon and evening. Days in a week he can't use are left out. It starts hidden (Show opens
  // it), and stays open on this device once he's opened it, until he hides it again.
  const OL_SLOTS = [[8, 'Morning', '8–10'], [13, 'Afternoon', '1–3'], [17, 'Evening', '5–7']];
  const outlook = (play, o) => {
    const last = [o.deadline || Ladder.addDays(play.today, D.settings.matchWindowDays || 10), Ladder.addDays(play.today, 15)].sort()[0];
    return `<details class="ol" data-ol data-from="${play.today}" data-to="${last}"${o.weeks ? ` data-weeks="${esc(JSON.stringify(o.weeks))}"` : ''}${store.get('ladder-outlook') === 'open' ? ' open' : ''}>
      <summary hidden><b>Weather</b><span class="ol-span">today to ${esc(fmtDate(last))}</span><span class="ol-tog" aria-hidden="true"></span></summary>
      <div class="ol-body"><p class="small muted">Getting the forecast…</p></div></details>`;
  };
  const capeHour = () => +new Date().toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', hour12: false }).slice(0, 2);
  function drawOutlook(ol) {
    ol.dataset.done = '1';
    if (!ol.dataset.bound) {
      ol.dataset.bound = '1';
      ol.addEventListener('toggle', () => store.set('ladder-outlook', ol.open ? 'open' : ''));
    }
    const f = ol.closest('form'), venue = (f && f.querySelector('[name=venue0]') || {}).value || D.settings.homeClub || '';
    const weeks = ol.dataset.weeks ? JSON.parse(ol.dataset.weeks) : null;
    const free = d => !weeks || weeks.some(w => d >= w.from && d <= w.to);
    wxFor(venue).then(p => {
      const body = ol.querySelector('.ol-body');
      if (!p) { body.innerHTML = '<p class="small muted">No forecast just now.</p>'; return; }
      if (!p.known) { body.innerHTML = `<p class="small muted">No forecast for ${esc(venue)}: it isn’t on the site’s map.</p>`; return; }
      const list = [];
      for (let d = ol.dataset.from; d <= ol.dataset.to && p.days[d]; d = Ladder.addDays(d, 1)) list.push(d);
      const now = capeHour();
      const rows = list.map(d => {
        if (!free(d)) return ''; // a week he can't use: not shown at all
        const wd = dt(d).toLocaleDateString('en-ZA', { weekday: 'short', timeZone: 'UTC' });
        const cells = OL_SLOTS.map(([h]) => {
          // Today's slots that have started stay in (to compare with what it's like out there) but can't be
          // picked; the one going on now shows this hour's.
          const started = d === D.today && h <= now, isNow = started && now < h + 2;
          const s = isNow ? wxHour(p, d, now) : wxSlot(p, d, h);
          if (!s) return '<td></td>';
          return `<td><button type="button" class="c w${windLvl(s.w) === 'vhi' ? 3 : windLvl(s.w) ? 2 : 1}${s.r >= 40 ? ' wet' : ''}${isNow ? ' now' : started ? ' past' : ''}" data-d="${d}" data-h="${h}"${started ? ' disabled' : ''} title="${esc(`${isNow ? `Now (${now}:00)` : `${fmtDate(d)} ${h}:00`}: ${s.t}°C, wind ${s.w} km/h${s.d ? ` from the ${s.d}` : ''}${s.r != null ? `, ${s.r}% chance of rain` : ''}`)}">${isNow ? '<em>Now</em>' : ''}<b>${s.t}°</b><span><b>${s.w}</b><i> km/h ${s.d || ''}</i></span></button></td>`;
        }).join('');
        if (!cells.includes('<button')) return ''; // nothing left of the day
        return `<tr><td class="d${/^(Sat|Sun)/.test(wd) ? ' we' : ''}">${wd}<small>${esc(shortDate(d))}</small></td>${cells}</tr>`;
      }).join('');
      if (!rows) { body.innerHTML = '<p class="small muted">No days you can use in the forecast.</p>'; return; }
      body.innerHTML = `<p class="ol-head">°C · wind km/h · ${esc(p.venue)}</p>
        <table><thead><tr><th class="d"></th>${OL_SLOTS.map(([, n, span]) => `<th>${n}<small>${span}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
        <p class="ol-key"><span><i class="w1"></i>Under 20 km/h</span><span><i class="w2"></i>Breezy 20+</span><span><i class="w3"></i>Very windy 34+</span><span><i class="wet"></i>Rain likely</span></p>
        <p class="small muted ol-msg" aria-live="polite"></p>`;
    });
  }
  // The forecast under each time on an offer or challenge form, once it has a day and a time.
  function slotWx(f) {
    let venue = '';
    f.querySelectorAll('.pl-slot-wx').forEach(el => {
      const i = el.dataset.i, val = n => (f.querySelector(`[name=${n}${i}]`) || {}).value || '';
      venue = val('venue').trim() || venue || D.settings.homeClub || '';
      const date = val('date'), time = val('time');
      el.dataset.done = '1';
      if (!wxSoon(date) || hourOf(time) == null) { el.innerHTML = ''; return; }
      wxFor(venue).then(p => { const s = wxSlot(p, date, hourOf(time)); el.innerHTML = s ? wxLine(s) : ''; });
    });
  }
  let wxQueued = false;
  function fillWx() {
    wxQueued = false;
    document.querySelectorAll('.wx-ph:not([data-done])').forEach(el => {
      el.dataset.done = '1';
      wxFor(el.dataset.v).then(p => {
        const at = el.dataset.at, end = `${String(+at.slice(0, 2) + 2).padStart(2, '0')}${at.slice(2)}`;
        // A booked match that's started: the weather on court this hour; once it's over, the hours it was played.
        const f = el.dataset.id && everyFx().find(x => x.id === el.dataset.id), cs = f ? courtState(f) : '';
        if (cs === 'live') {
          const h = capeHour(), s = wxHour(p, el.dataset.d, h);
          if (!s) return;
          el.innerHTML = el.dataset.wx === 'box' ? wxBox(s, `On court now · ${h}:00 · ${esc(p.venue)}`, 'Open-Meteo’s figures for this hour') : wxLine(s, 'Conditions now');
          return;
        }
        const s = wxSlot(p, el.dataset.d, +el.dataset.t);
        if (!s) return;
        if (cs === 'done') { el.innerHTML = el.dataset.wx === 'box' ? wxBox(s, `Played in · ${esc(at)} to ${esc(end)} · ${esc(p.venue)}`, 'Open-Meteo’s figures for those hours') : wxLine(s, true); return; }
        el.innerHTML = el.dataset.wx === 'box' ? wxBox(s, `Forecast · ${esc(at)} to ${esc(end)} · ${esc(p.venue)}`) : wxLine(s);
      });
    });
    document.querySelectorAll('.ol[data-ol]:not([data-done])').forEach(drawOutlook);
    document.querySelectorAll('form[data-pl-form]').forEach(f => { if (f.querySelector('.pl-slot-wx:not([data-done])')) slotWx(f); });
  }
  new MutationObserver(() => { if (!wxQueued) { wxQueued = true; requestAnimationFrame(fillWx); } }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('change', e => {
    const f = e.target.closest('form[data-pl-form]');
    if (!f || !/^(date|time|venue)\d$/.test(e.target.name || '')) return;
    slotWx(f);
    const ol = f.querySelector('.ol[data-ol]');
    if (ol && e.target.name === 'venue0') drawOutlook(ol);
  });
  // A day picked in a week that can't be used (one between free ones: the box can't leave it out): said right
  // under it, and cleared. Runs before the forecast line, so that goes too.
  document.addEventListener('change', e => {
    const f = e.target.closest('form[data-weeks]'), m = /^date(\d)$/.exec(e.target.name || '');
    if (!f || !m) return;
    const slot = f.querySelector(`.pl-slot-wx[data-i="${m[1]}"]`);
    let err = f.querySelector(`.pl-slot-err[data-i="${m[1]}"]`);
    const day = e.target.value, weeks = JSON.parse(f.dataset.weeks);
    if (!day || Ladder.inWeeks(weeks, day)) { if (err) err.remove(); return; }
    const why = weekWhy(f.dataset.c, f.dataset.d, day, f.dataset.skip, (meCache && meCache.d.key) || me);
    if (!err) { err = document.createElement('p'); err.className = 'pl-slot-err'; err.dataset.i = m[1]; slot.after(err); }
    err.textContent = `${shortDate(day)}: ${why ? `${why.replace(/^You/, 'you')} ${why.includes('away') ? 'then' : 'that week'}` : 'not a day this challenge can be played'}. ${weeks.length ? `Pick a day in ${weeks.map(w => spanText(w.from, w.to)).join(' or ')}.` : ''}`.trim();
    e.target.value = '';
  }, true);
  // Tapping a time in the weather table puts it in the first empty day on the form.
  document.addEventListener('click', e => {
    const b = e.target.closest('.ol button.c');
    if (!b) return;
    const f = b.closest('form'), i = [0, 1, 2].find(n => !(f.querySelector(`[name=date${n}]`) || {}).value);
    const msg = f.querySelector('.ol-msg');
    if (i == null) { if (msg) msg.textContent = 'All three times are filled in: clear one first.'; return; }
    f.querySelector(`[name=date${i}]`).value = b.dataset.d;
    setTime(f, `time${i}`, `${String(b.dataset.h).padStart(2, '0')}:00`);
    showSlot(f, i);
    b.classList.add('on');
    slotWx(f);
  });

  // ---------- online challenges (on the player's own page) ----------

  const isoText = t => String(t).replace(/\d{4}-\d{2}-\d{2}/g, m => shortDate(m));
  const slotText = s => `${fmtDate(s.date)} at ${esc(niceTime(s.time))}, ${esc(s.venue)}`;
  // A calendar entry for a booked match (two hours, Cape Town time), as a file the phone opens in its calendar.
  function icsLink(c, opp) {
    const t = niceTime(c.time);
    if (!c.matchDate || !/^\d{2}:\d{2}$/.test(t)) return '';
    const day = c.matchDate.replace(/-/g, '');
    const start = `${day}T${t.replace(':', '')}00`;
    const end = `${day}T${String(Math.min(23, +t.slice(0, 2) + 2)).padStart(2, '0')}${t.slice(3)}00`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Challengers Ladder//EN', 'BEGIN:VEVENT', `UID:ladder-${c.id}-${start}@challengersladder.co.za`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART;TZID=Africa/Johannesburg:${start}`, `DTEND;TZID=Africa/Johannesburg:${end}`,
      `SUMMARY:${c.kind ? 'Match' : 'Ladder match'} v ${P(opp).name}`, `LOCATION:${c.venue || ''}`, c.kind ? `DESCRIPTION:${matchWhat({ label: KIND[c.kind], event: c.event })}` : `DESCRIPTION:3rd set: ${c.format || 'to agree'}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return `<a class="bk-ic" download="ladder-match.ics" href="data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}" title="Add to my calendar" aria-label="Add to my calendar">${BK_ICON.cal}</a>`;
  }
  // The small icons on a booked match: add to calendar, the court to book, and its Move and Cancel buttons.
  const BK_ICON = {
    cal: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4M10 11v4M8 13h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    court: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="2.5" width="14" height="15" rx="1" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 10h14M6 2.5v15M14 2.5v15M6 6h8M6 14h8" stroke="currentColor" stroke-width="1.1"/></svg>',
    move: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7h11l-3-3M16 13H5l3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cancel: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  // A time as an hour and minutes (on the hour by default, or quarter past, half past, quarter to), kept in a hidden
  // field the form reads. Not the browser's own time box: that starts at the current minute (17:49) and offers it.
  const HOURS = Array.from({ length: 17 }, (_, i) => String(i + 5).padStart(2, '0')); // 05 to 21
  const timeField = name => `<div class="pf-field"><span>Time</span><span class="pf-time">
      <select data-time="${name}" data-part="h" aria-label="Hour"><option value="">Hour</option>${HOURS.map(h => `<option>${h}</option>`).join('')}</select>
      <select data-time="${name}" data-part="m" aria-label="Minutes">${['00', '15', '30', '45'].map(m => `<option>${m}</option>`).join('')}</select>
      <input type="hidden" name="${name}"></span></div>`;
  const setTime = (f, name, hhmm) => {
    const [h, m] = String(hhmm || '').split(':');
    f.querySelector(`select[data-time="${name}"][data-part="h"]`).value = h || '';
    f.querySelector(`select[data-time="${name}"][data-part="m"]`).value = m || '00';
    f.querySelector(`[name="${name}"]`).value = h ? `${h}:${m || '00'}` : '';
  };
  document.addEventListener('change', e => {
    const sel = e.target.closest('select[data-time]');
    if (!sel) return;
    const f = sel.form, name = sel.dataset.time, part = p => f.querySelector(`select[data-time="${name}"][data-part="${p}"]`).value;
    setTime(f, name, part('h') ? `${part('h')}:${part('m')}` : '');
    if (f.matches('[data-pl-form]')) slotWx(f);
  });

  // The 3rd set as three buttons (one of the formats), not a menu.
  const FORMAT_SHORT = { 'Full 3rd set': 'Full set', '4-game short set': '4-game', '10-point tiebreak': 'Tiebreak' };
  const formatField = (formats, cur) => `<div class="pf-field pl-format"><span>3rd set</span><span class="seg" role="radiogroup" aria-label="3rd set">${formats.map(x => `<label><input type="radio" name="format" value="${esc(x)}"${x === cur ? ' checked' : ''}><span>${esc(FORMAT_SHORT[x] || x)}</span></label>`).join('')}</span></div>`;
  // A second or third time, tucked away until Add another time (or a tap on the weather table) brings it out.
  const showSlot = (f, i) => {
    const row = f.querySelector(`.pl-slot[data-i="${i}"]`);
    if (row) row.hidden = false;
    const add = f.querySelector('[data-pl-add]');
    if (add && !f.querySelector('.pl-slot[hidden]')) add.hidden = true;
  };
  document.addEventListener('click', e => {
    const add = e.target.closest('[data-pl-add]');
    if (add) {
      const f = add.closest('form'), next = f.querySelector('.pl-slot[hidden]');
      if (next) { showSlot(f, next.dataset.i); calmFocus(next.querySelector('input')); }
      return;
    }
    const wx = e.target.closest('[data-ol-tog]');
    if (wx) { const ol = wx.closest('form').querySelector('.ol[data-ol]'); ol.open = !ol.open; wx.setAttribute('aria-expanded', String(ol.open)); }
  });
  // Up to three times and venues, and the 3rd-set format: for offering times, or for making a challenge with them.
  // One time shows to start; a venue left blank is the same as the one above.
  function timesForm(play, o) {
    const uid = esc(o.uid);
    // Only the days he can use: the box starts at the first free day and ends at the last (a week ruled out in
    // between is caught as soon as it's picked, with why).
    const ws = Array.isArray(o.weeks) && o.weeks.length ? o.weeks : null;
    const lo = ws ? [play.today, ws[0].from].sort().pop() : play.today;
    const hi = [o.deadline, ws && ws[ws.length - 1].to].filter(Boolean).sort()[0] || '';
    const pair = o.pair ? ` data-weeks="${esc(JSON.stringify(o.weeks || []))}" data-c="${esc(o.pair.c)}" data-d="${esc(o.pair.d)}" data-skip="${esc(o.pair.skip || '')}"` : '';
    const row = i => `<div class="pl-slot" data-i="${i}"${i ? ' hidden' : ''}>
        <label class="pf-field"><span>Day</span><input type="date" name="date${i}" min="${lo}"${hi ? ` max="${hi}"` : ''}></label>
        ${timeField(`time${i}`)}
        <div class="pf-field"><span>Venue</span>${venuePick(`venue${i}`, i === 0 ? o.venue || D.settings.homeClub || '' : '', i ? 'Venue (same as above)' : 'Venue')}</div>
      </div><p class="pl-slot-wx" data-i="${i}"></p>`;
    return `<form class="pl-form${o.bare ? ' tf-bare' : ''}" data-pl-form="${o.kind}" ${o.attrs}${pair}>
      ${o.lead || ''}${o.intro ? `<p class="small muted">${o.intro}</p>` : ''}
      ${[0, 1, 2].map(row).join('')}
      <p class="pl-adds"><button type="button" class="linkish" data-pl-add>+ Add another time</button><button type="button" class="btn ghost small-btn pl-wx" data-ol-tog aria-expanded="${store.get('ladder-outlook') === 'open'}">☀ Weather</button></p>
      ${outlook(play, o)}
      ${o.move ? '' : formatField(play.formats, o.format)}
      ${o.why ? `<label class="pf-field pl-why"><span>Why <span class="muted">(optional, ${esc(o.who)} sees it)</span></span><select name="why"><option value="">${o.bare ? `Why? (optional, ${esc(o.who)} sees it)` : 'Not saying'}</option><option value="clash">A clash (work, family)</option><option value="injury">Injured or ill</option><option value="weather">The weather</option><option value="other">Something else</option></select></label>` : ''}
      <p class="btns"><button class="btn" type="submit">${o.button}</button>${o.cancel ? ' <button type="button" class="btn ghost" data-pl="cancel">Cancel</button>' : ''}</p>
      ${o.foot || ''}
    </form>`;
  }
  // Why a day can't be used for a challenge between these two (the weekly limits, or someone away), as the start of a
  // sentence: "You already have a challenge", "Sipho D. is away". '' for anything else (a decline, the range).
  function weekWhy(ch, df, day, skip, viewer) {
    const wk = Ladder.weekOf(day), moving = new Set(D.moving || []);
    const has = (id, side) => (D.fixtures || []).some(x => x.id !== skip && !moving.has(x.id) && x[side] === id && Ladder.holdsWeek(x) && Ladder.weekOf(Ladder.weekDay(x)) === wk);
    const away = id => ((D.players[id] || {}).away || []).some(x => x.from <= day && (!x.to || x.to >= day));
    const who = (id, you, he) => id === viewer ? you : `${P(id).name} ${he}`;
    if (has(ch, 'challenger') || has(df, 'defender')) return who(has(ch, 'challenger') ? ch : df, 'You already have a challenge', 'already has a challenge');
    if (away(ch) || away(df)) return who(away(ch) ? ch : df, 'You’re away', 'is away');
    return '';
  }
  // The weekly limits (one challenge made and one received a week): when a week in the window is ruled out, the
  // form says which days are left.
  // short: one line, "Pick times in 21–27 Dec", for the compact forms.
  const weeksNote = (challenger, defender, opts, from, to, short) => {
    if (!to) return '';
    const weeks = opts.weeks || Ladder.openWeeks(D, challenger, defender, opts);
    const dw = opts.skip ? [] : Ladder.declineBlocks(D, challenger).filter(x => x.from <= to && x.to >= from);
    const decl = dw.length ? `<p class="small">You refused ${esc([...new Set(dw.map(x => P(x.by).name))].join(' and '))}’s challenge, so no challenge you make can be played ${esc(dw.map(x => x.from <= from ? `before ${fmtDate(Ladder.addDays(x.to, 1))}` : `from ${fmtDate(x.from)} to ${fmtDate(x.to)}`).join(', or '))}.</p>` : '';
    const lead = ws => { const w = ws.length && ws[0].from > from ? weekWhy(challenger, defender, from, opts.skip, opts.me) : ''; return w ? `${esc(w)} ${Ladder.weekOf(from) === Ladder.weekOf(D.today) ? 'this week' : 'that week'}. ` : ''; };
    const shortLine = ws => ws.length ? `<p class="tf-wk">${lead(ws)}Pick times in <b>${esc(ws.map(w => spanText(w.from, w.to)).join(' or '))}</b></p>` : '<p class="tf-wk"><b>There’s no free week left to play it in.</b></p>';
    if (opts.weeks && short) return decl + shortLine(weeks);
    if (opts.weeks) return decl + `<p class="small"><b>Pick times from ${esc(weeks.map(w => w.from === w.to ? fmtDate(w.from) : `${fmtDate(w.from)} to ${fmtDate(w.to)}`).join(', or '))}</b>: ${esc(P(defender).name)} is more than ${D.settings.challengeRange || 4} places up, so he’s only in range when none of the ${D.settings.challengeRange || 4} above you is available.</p>`;
    const days = weeks.reduce((n, w) => n + Ladder.daysBetween(w.from, w.to) + 1, 0);
    if (days >= Ladder.daysBetween(from, to) + 1) return decl;
    if (short) return decl + shortLine(weeks);
    const spans = weeks.map(w => w.from === w.to ? fmtDate(w.from) : `${fmtDate(w.from)} to ${fmtDate(w.to)}`).join(', or ');
    return decl + `<p class="small">${weeks.length ? `<b>Pick times from ${esc(spans)}</b>, a week you're both free` : '<b>There’s no free week left to play it in</b>'} (one challenge made and one received a week).</p>`;
  };
  // A time agreed on WhatsApp with a player who isn't on the site: put in here, it's booked (the Ladder Director
  // checks it later). It can be a day just gone, for a match already played: its result goes in next.
  const putForm = (c, play) => {
    const uid = esc(c.id), min = [c.opened || '', Ladder.addDays(play.today, -14)].sort().pop();
    return `<form class="pl-form tf-bare" data-pl-form="put-time" data-id="${uid}">
      <div class="pl-slot">
        <label class="pf-field"><span>Day</span><input type="date" name="date" min="${min}"${c.deadline ? ` max="${c.deadline}"` : ''}></label>
        ${timeField('time')}
        <div class="pf-field"><span>Venue</span>${venuePick('venue', c.venue || D.settings.homeClub || '', 'Venue')}</div>
      </div>
      ${formatField(play.formats, c.format)}
      <label class="pl-agree"><input type="checkbox" name="agreed" value="1"> ${esc(P(c.you === 'challenger' ? c.defender : c.challenger).name)} agreed to all of this on WhatsApp</label>
      <p class="btns"><button class="btn" type="submit">Book it</button></p>
    </form>`;
  };
  const offerForm = (c, play) => timesForm(play, {
    lead: c.kind ? '' : weeksNote(c.challenger, c.defender, { skip: c.id, end: c.deadline, me: play.me }, play.today, c.deadline, true),
    kind: 'offer', uid: c.id, attrs: `data-id="${esc(c.id)}"`, deadline: c.deadline, venue: c.venue, format: c.format, bare: true,
    weeks: c.kind ? null : Ladder.openWeeks(D, c.challenger, c.defender, { skip: c.id, end: c.deadline }),
    pair: c.kind ? null : { c: c.challenger, d: c.defender, skip: c.id },
    who: P(c.you === 'challenger' ? c.defender : c.challenger).name, button: 'Send',
  });
  // Calling off a challenge before it's booked, at any step up to the Director's approval: the player challenged
  // refuses it (it costs him days of his own challenges), the challenger withdraws it (free). A reason if he likes; the other player sees it.
  const END_WHY = [['', 'Rather not say'], ['injury', 'Injured or ill'], ['away', 'Away or travelling'], ['busy', 'No time in the match window'], ['break', 'Taking a break from the ladder'], ['other', 'Something else']];
  // What declining this challenge would cost (Ladder.declineBlocks): the days no challenge of his own can be played.
  const declineCost = c => {
    const me = c.defender, today = D.today;
    const days = list => new Set(list.flatMap(x => { const o = []; for (let d = x.from; d <= x.to; d = Ladder.addDays(d, 1)) o.push(d); return o; }));
    const was = days(Ladder.declineBlocks(D, me));
    const sim = { ...D, fixtures: D.fixtures.map(f => (f.id === c.id ? { ...f, status: 'declined', endedOn: today } : f)) };
    const add = [...days(Ladder.declineBlocks(sim, me))].filter(d => !was.has(d)).sort();
    if (!add.length) return 'Declining moves nobody on the ladder.';
    // The new days as stretches (a week he's already playing one of his own is skipped, so there can be two).
    const spans = [];
    for (const d of add) { const l = spans[spans.length - 1]; if (l && Ladder.addDays(l[1], 1) === d) l[1] = d; else spans.push([d, d]); }
    const say = ([a, b]) => (a === today ? `before ${shortDate(Ladder.addDays(b, 1))}` : `from ${shortDate(a)} to ${shortDate(b)}`);
    const half = add[Ladder.DECLINE_DAYS / 2 - 1];
    return `Refusing costs you ${Ladder.DECLINE_DAYS} days of your own challenges: no challenge you make can be played ${spans.map(say).join(', or ')}. Accept a challenge after this and it’s ${Ladder.DECLINE_DAYS / 2} days${half ? `: free again from ${shortDate(Ladder.addDays(half, 1))}` : ''}.`;
  };
  const endForm = c => {
    if (c.kind) return '';
    const dec = c.you === 'defender', on = esc(P(dec ? c.challenger : c.defender).name);
    return `<details class="pl-more pl-end"><summary>${dec ? 'Can’t play? Refuse this challenge' : 'Withdraw this challenge (no penalty)'}</summary>
      <form class="pl-form" data-pl-form="end" data-id="${esc(c.id)}" data-how="${dec ? 'decline' : 'withdraw'}"${dec ? ` data-until="${esc(declineCost(c))}"` : ''}>
        ${dec ? `<p class="small"><b>${esc(declineCost(c))}</b></p>` : ''}
        <p class="small muted">${dec ? `Refusing moves nobody on the ladder. ${on} sees your reason, and can challenge again.` : `${on} sees your reason.`}</p>
        <label class="pf-field"><span>Why</span><select name="why">${END_WHY.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label class="pf-field"><span>Anything to add <span class="muted">(optional, ${on} sees it)</span></span><input name="note" maxlength="80"></label>
        ${dec ? '<p class="small muted">Injured, or taking a break? Tell the Ladder Director you’re unavailable too, so new challenges stop meanwhile.</p>' : ''}
        <p class="btns"><button class="btn ghost" type="submit">${dec ? 'Refuse the challenge' : 'Withdraw the challenge'}</button></p>
      </form></details>`;
  };
  // Cancelling a match once its time is agreed: the Ladder Director rules on it, normally as a forfeit by whoever cancelled.
  // What that does to both their places, in words.
  const CANCEL_WHY = [['', 'Pick…'], ['injury', 'Injured or ill'], ['clash', 'Work, family or travel'], ['emergency', 'A personal emergency'], ['other', 'Something else']];
  const forfeitCost = c => {
    const dec = c.you === 'defender', o = P(dec ? c.challenger : c.defender), mine = P(dec ? c.defender : c.challenger).rank;
    return mine && o.rank && mine < o.rank ? `${o.name} wins and takes your place: they go to #${mine} and you go to #${mine + 1}.` : `${o.name} wins. You keep your place, as they’re already above you.`;
  };
  const cancelForm = c => {
    const on = esc(P(c.you === 'defender' ? c.challenger : c.defender).name);
    return `<details class="bk-pane" data-pane="cx-me"><summary hidden></summary>
      <form class="pl-form" data-pl-form="cancel-match" data-id="${esc(c.id)}" data-cost="${esc(forfeitCost(c))}">
        <div class="cx-rule"><p><b>If you cancel, expect to forfeit.</b> The Ladder Director rules on it. As a forfeit, ${esc(forfeitCost(c))}</p>
          <p class="small">A forfeit counts on the ladder as if it had been played, but not in your win/loss stats. Injury, illness and personal emergencies normally count as one too. Three forfeits in a row cost you 5 more places.</p></div>
        <label class="pf-field"><span>Why</span><select name="why">${CANCEL_WHY.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label class="pf-field"><span>Anything to add <span class="muted">(optional, ${on} sees it)</span></span><input name="note" maxlength="80"></label>
        <p class="btns"><button class="btn" type="submit">Cancel this match</button></p>
        <p class="small muted">Until the ruling, the match stays as it is and you can change your mind.</p>
      </form></details>`;
  };
  // Both agree not to play it as booked (rain, the court, something that affects everyone): one of them asks the Ladder
  // Director on WhatsApp, and nothing changes here until he rules on it.
  const BOTH_WHY = [['rain', 'Rained out', 'It was rained out, so we’d like a new date (within 7 days).'],
    ['court', 'Court closed or not available', 'The court is closed or not available.'],
    ['all', 'Something affecting everyone (roads, power, unrest)', 'It’s something that affects everyone (roads, power or unrest).'],
    ['other', 'Something else we both agree is fair', 'We both agree it’s fair to call it off.']];
  const bothText = (c, why) => {
    const me2 = P(c.you === 'challenger' ? c.challenger : c.defender), o = P(c.you === 'challenger' ? c.defender : c.challenger);
    return `Hi ${first()}, ${o.name} and I both agree we can't play our ladder match: ${P(c.challenger).name} v ${P(c.defender).name}, ${fmtDate(c.matchDate)}${c.time ? ` at ${niceTime(c.time)}` : ''}${c.venue ? `, ${c.venue}` : ''}. ${(BOTH_WHY.find(x => x[0] === why) || BOTH_WHY[0])[2]} Please could you make a ruling?\n${me2.name}`;
  };
  const bothForm = c => `<details class="bk-pane" data-pane="cx-both"><summary hidden></summary>
      <div class="pl-form" data-both='${esc(JSON.stringify(Object.fromEntries(BOTH_WHY.map(([k]) => [k, wa(bothText(c, k))]))))}'>
        <p class="small">Only if you’ve both agreed. Either of you can ask. The match stays as it is, with no forfeit, until the Ladder Director rules on it.</p>
        <label class="pf-field"><span>Why</span><select>${BOTH_WHY.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <p class="btns"><a class="btn ghost small-btn" target="_blank" rel="noopener" href="${esc(wa(bothText(c, 'rain')))}">${WA_ICON}Ask the Ladder Director</a></p>
      </div></details>`;
  document.addEventListener('change', e => {
    const box = e.target.closest && e.target.closest('[data-both]');
    if (box) box.querySelector('a').href = JSON.parse(box.dataset.both)[e.target.value];
  });
  // Moving a booked match: new times up to the end of the match window; the time it has stands until one's agreed.
  const oldTime = c => `${fmtDate(c.matchDate)}${c.time ? ` at ${esc(niceTime(c.time))}` : ''}`;
  // The Court step: once the court is booked, its club and number (they go in the venue: "Claremont, court 2").
  const courtForm = c => `<form class="pl-form ct-form" data-pl-form="court" data-id="${esc(c.id)}">
      <label class="pf-field"><span>Club</span><input name="club" value="${esc(c.court.club || '')}" maxlength="50" autocomplete="off"></label>
      <label class="pf-field"><span>Court</span><input name="court" inputmode="numeric" maxlength="3" placeholder="No." autocomplete="off"></label>
      <button class="btn small-btn" type="submit">Booked</button></form>`;
  const moveForm = (c, play) => {
    const who = P(c.you === 'challenger' ? c.defender : c.challenger).name, first = !c.move;
    const weeks = Ladder.openWeeks(D, c.challenger, c.defender, { skip: c.id, end: c.deadline });
    if (!weeks.length) {
      const why = c.deadline && c.deadline < play.today ? `The window to play this ended on ${fmtDate(c.deadline)}` : 'There’s no free day left in the window';
      return `<p class="tf-wk">${why}: only ${esc(window.Pages.first(D.settings))} can move it.</p>`;
    }
    return timesForm(play, {
      // The venue without the old court: a new time needs its court booked again.
      kind: 'move', uid: `mv-${c.id}`, attrs: `data-id="${esc(c.id)}"`, deadline: c.deadline, venue: Ladder.clubOf(c.venue), who, move: true, why: first, bare: true,
      weeks, pair: { c: c.challenger, d: c.defender, skip: c.id }, button: 'Send',
    });
  };
  // A move under way, on the card: picked and with the Director; new times waiting on the other player; or new
  // times for him to pick from.
  function moveBlock(c, play, btn, remind) {
    const mv = c.move, o = P(c.you === 'challenger' ? c.defender : c.challenger), on = esc(o.name), first = esc(o.name.split(' ')[0]);
    const why = mv.why ? ` <span class="muted">(${esc(mv.why)})</span>` : '';
    const gone = c.matchDate < play.today || (c.matchDate === play.today && c.resultOpen);
    const keepLabel = gone ? `We played ${esc(fmtDate(c.matchDate).replace(',', ''))} after all` : `Keep ${esc(fmtDate(c.matchDate).replace(',', ''))}`;
    const stays = gone ? `It has no time until ${on} picks one (it was ${oldTime(c)}).` : `Until ${on} picks one, it stays ${oldTime(c)}.`;
    const opts = s => `${slotText(s)} ${wxTag('line', s.venue, s.date, s.time)}`;
    if (mv.agreed) return `<p class="pl-move"><span class="rs-tag">${ICON.pencil}Moving</span> to <b>${slotText(mv.agreed)}</b>: with the Ladder Director to approve. Until then it stays ${oldTime(c)}.</p>`;
    const of = mv.offer;
    if (of && of.byYou) {
      return `<div class="pl-move"><p>${mv.byYou ? `You asked to move this match${why}.` : `You offered other times for moving this match.`} You offered:</p>
        <ul class="pl-offered">${of.slots.map(s => `<li>${opts(s)}</li>`).join('')}</ul>
        <p class="small muted">${stays}</p>
        <p class="btns">${remind(`a reminder: I need to move our ladder match on ${fmtDate(c.matchDate)}. Please pick a new time on your ladder page:`).trim()} ${btn('move-keep', `${keepLabel}${mv.byYou && !gone ? ' after all' : ''}`, true)}</p></div>`;
    }
    return `<div class="pl-ask pl-move"><form class="pl-form" data-pl-form="move-pick" data-id="${esc(c.id)}">
        <p>${mv.byYou ? `<b>${on} offered other times</b> for moving your match from ${oldTime(c)}. Pick one:` : `<b>${on} needs to move your match</b> on <span class="rs-was">${oldTime(c)}</span>${why}. Pick a new time:`}</p>
        <div class="pl-picks">${of.slots.map((s, i) => `<label class="pl-pick"><input type="radio" name="slot" value="${i}"${s.date < play.today ? ' disabled' : ''}> ${slotText(s)}${wxTag('line', s.venue, s.date, s.time)}</label>`).join('')}</div>
        <p class="btns"><button class="btn" type="submit">Move it to this time</button></p></form>
      <details class="pl-more"><summary>None of these work? Offer other times</summary>${moveForm(c, play)}</details>
      <p class="btns">${btn('move-keep', keepLabel, true)}</p>
      <p class="small muted">${mv.byYou ? `Keep it if none of these suit you after all.` : `Keep it if you can’t move it.`}</p></div>`;
  }
  // viaWA: the opponent isn't on the site, so the challenge and its times go to the Ladder Director on WhatsApp.
  // Days as a short span: "21–27 Dec", "30 Dec–3 Jan", or one day.
  const spanText = (a, b) => a === b ? shortDate(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${shortDate(b)}` : `${shortDate(a)}–${shortDate(b)}`;
  // The challenge form, inside the player's card (his name is right above it): no labels, a short line for the days
  // it can be played on when that's not the whole window, and Send challenge.
  const challengeForm = (k, play, viaWA) => {
    const cw = canChallenge(play.me, k).weeks, to = play.newDeadline;
    return timesForm(play, {
      kind: 'challenge', uid: `new-${k}`, attrs: `data-opp="${esc(k)}"${viaWA ? ' data-wa="1"' : ''}`, deadline: to, who: P(k).name, cancel: true, bare: true,
      weeks: cw || Ladder.openWeeks(D, play.me, k, {}), pair: { c: play.me, d: k }, lead: weeksNote(play.me, k, { weeks: cw, me: play.me }, play.today, to, true), button: viaWA ? `${WA_ICON}Send challenge` : 'Send challenge',
    });
  };
  // The WhatsApp to the Ladder Director for a challenge made on the site to someone who isn't on it.
  const challengeWA = (play, k, slots, format) => wa([
    `Hi ${first()}, please check and activate my challenge:`,
    `${P(play.me).name} (#${P(play.me).rank}) v ${P(k).name} (#${P(k).rank})`,
    slots.length ? `Times I can play:\n${slots.map(s => `- ${fmtDate(s.date)}${s.time ? ` at ${niceTime(s.time)}` : ''}${s.venue ? `, ${s.venue}` : ''}`).join('\n')}` : 'Times: still to arrange',
    `3rd set: ${format || 'to agree'}`,
    `${P(k).name} isn't on the site yet.`,
  ].join('\n'));

  // A result entered on the site, in words: "Jean Claude B. won 6-4 6-3", or no result with the challenger's games first.
  const rpText = (rp, c) => rp.winner ? `${esc(P(rp.winner).name)} won ${esc(rp.score)}`
    : `no result at ${esc(rp.score)} <span class="muted">(${esc(P(c.challenger).name)}'s games first)</span>`;

  // The other player retired from an outside match and the winner was ranked below him (rules, section 7): how far he
  // goes up is his choice. What he can pick, from the score (his games first), or null when there's nothing to choose.
  function jumpFor(c, w, l, score, date) {
    if (!c.kind || !(date >= Ladder.RETIRE_RULES_FROM) || !P(w).rank || !P(l).rank) return null;
    const j = Ladder.retireJump(Ladder.parseScore(score), P(w).rank - P(l).rank);
    return j && j.options.length > 1 ? j : null;
  }
  const jumpLabel = (o, from) => !o.places ? `<b>Stay where I am</b> <span>#${from}</span>` : `<b>${o.v === 'Full' ? `Full jump: ${o.places}` : `Up ${o.places}`} place${o.places === 1 ? '' : 's'}</b> <span>to #${from - o.places}</span>`;
  const jumpBox = (j, w, l) => `<fieldset class="jp"><legend>${esc(P(l).name.split(/\s+/)[0])} retired ${j.rule === 'ahead' ? 'when you were ahead' : 'when you weren’t ahead'}. How far up do you go?</legend>
      ${j.options.map(o => `<label><input type="radio" name="jump" value="${o.v}"><span>${jumpLabel(o, P(w).rank)}</span></label>`).join('')}
      <p class="small muted">You choose, from what the <a href="#/rules/external">rules</a> allow.</p></fieldset>`;
  // On the result form: asked as soon as the score says the other player retired.
  function jumpUpdate(form, score, winner) {
    const box = form.querySelector('[data-jump]');
    if (!box) return;
    const { me: mine, opp } = box.dataset, other = winner === mine ? opp : mine;
    const j = score && [mine, opp].includes(winner) ? jumpFor({ kind: 1 }, winner, other, score, (form.elements.date || {}).value || '') : null;
    const key = !j ? '' : winner !== mine ? 'theirs' : `${j.rule}${j.options.length}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.hidden = !key;
    box.innerHTML = !key ? '' : key === 'theirs' ? `<p class="small muted">${esc(P(opp).name.split(/\s+/)[0])} chooses how far up they go when they confirm the result.</p>` : jumpBox(j, mine, opp);
  }

  function resultForm(c, play) {
    const opp = c.you === 'challenger' ? c.defender : c.challenger;
    const day = c.matchDate && c.matchDate <= play.today ? c.matchDate : play.today;
    const first = k => P(k).name.split(/\s+/)[0];
    // The compact look of the booking forms: the score boxes, then rows that each start with what they are (Won by,
    // Played), the balls as two menus that say what they're for, and Send the result. Who won is picked from the
    // score; tapping a name is for a match someone retired from, No result for one the Director has called off.
    const seg = (v, t) => `<label><input type="radio" name="winner" value="${esc(v)}"><span>${esc(t)}</span></label>`;
    return `<form class="pl-form tf-bare rp-form" data-pl-form="report" data-id="${esc(c.id)}">
      ${scoreBoxes([{ label: `${esc(first(play.me))} <small>(you)</small>`, short: first(play.me), win: play.me }, { label: esc(P(opp).name), short: first(opp), win: opp }], bookedThird(c), true, true)}
      <div class="pf-field pl-format pl-winner"><span>Won by</span><span class="seg" role="radiogroup" aria-label="Who won">${seg(play.me, 'Me')}${seg(opp, first(opp))}${seg('none', 'No result')}</span></div>
      <label class="pf-field pl-format pl-day"><span>Played</span><input type="date" name="date" value="${day}" max="${play.today}"></label>
      ${c.kind ? `<div data-jump data-me="${esc(play.me)}" data-opp="${esc(opp)}" data-key="" hidden></div>` : ''}
      ${ballsFields(play, c, true)}
      <p class="btns"><button class="btn" type="submit">Send the result</button></p>
    </form>`;
  }
  // The score as boxes: a row for each player (rows: [{ label (HTML), short (a first name), win (the winner value
  // that player has in the form) }]), a box for each set; third: the booked 3rd set ('tb', 'short', 'full' or '').
  // you: the first row is the person filling it in. The hidden score is the first row's games first; the server
  // turns it round to the winner's side.
  // bare: the compact form, with no title and no line until there is something to say.
  function scoreBoxes(rows, third, you, bare) {
    const row = ({ label, short }, r) => `<span class="sc-nm">${label}</span>${[0, 1, 2].map(i => `<input class="sc-in" data-r="${r}" data-s="${i}" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" aria-label="${you && !r ? 'Your' : `${esc(short)}’s`} ${i === 2 && third === 'tb' ? 'tiebreak points' : `games, set ${i + 1}`}">`).join('')}`;
    return `<div class="sc" data-sc data-third="${third}" data-you="${you ? 1 : 0}" data-n0="${esc(rows[0].short)}" data-n1="${esc(rows[1].short)}" data-w0="${esc(rows[0].win)}" data-w1="${esc(rows[1].win)}">
        ${bare ? '' : '<p class="sc-t">The score</p>'}
        <div class="sc-grid">
          <span></span><span class="sc-h">Set 1</span><span class="sc-h">Set 2</span><span class="sc-h">${third === 'tb' ? 'Tiebreak' : third === 'short' ? 'Short set' : 'Set 3'}</span>
          ${row(rows[0], 0)}${row(rows[1], 1)}
        </div>
        <p class="sc-sum" aria-live="polite">${bare ? '' : 'Fill in the games, set by set.'}</p>
        <input type="hidden" name="score">
      </div>`;
  }
  // A score already in (the first row's games first) put into the boxes.
  function scoreFill(form, text) {
    const box = form.querySelector('[data-sc]'), sets = [...String(text || '').matchAll(/(\d{1,2})\s*[-–:\/]\s*(\d{1,2})/g)].slice(0, 3);
    sets.forEach((m, i) => { box.querySelector(`.sc-in[data-r="0"][data-s="${i}"]`).value = m[1]; box.querySelector(`.sc-in[data-r="1"][data-s="${i}"]`).value = m[2]; });
    scoreUpdate(form);
  }
  function scoreRead(box) {
    const v = (r, i) => box.querySelector(`.sc-in[data-r="${r}"][data-s="${i}"]`).value;
    const sets = [];
    for (let i = 0; i < 3; i++) if (v(0, i) !== '' && v(1, i) !== '') sets.push([+v(0, i), +v(1, i)]); else break;
    const won = side => sets.filter((st, i) => Ladder.setDone(st, i) && st[side] > st[1 - side]).length;
    // The 3rd set is a match tiebreak if it was booked as one, or (not booked as anything) if it went to 10 or more.
    const tbAt = ([a, b], i) => i === 2 && (box.dataset.third === 'tb' || (!box.dataset.third && Math.max(a, b) >= 10));
    const odd = sets.findIndex((st, i) => tbAt(st, i) ? false : Math.max(...st) > 7 || (Math.max(...st) === 7 && Math.min(...st) < 5));
    // text(1): from the second row's side, for when that player won.
    const text = (side = 0) => sets.map((st, i) => { const [a, b] = side ? [st[1], st[0]] : st; return tbAt(st, i) ? `[${a}-${b}]` : `${a}-${b}`; }).join(' ');
    return { sets, w0: won(0), w1: won(1), odd, text };
  }
  // Each set's bigger number lit, the winner picked from the score (radios or a menu, named winner), and under the
  // boxes what the result will say. A winner picked for a score that stops short is a retirement.
  function scoreUpdate(form) {
    const box = form.querySelector('[data-sc]'), sc = scoreRead(box), sum = box.querySelector('.sc-sum');
    for (const i of [0, 1, 2]) {
      const a = box.querySelector(`.sc-in[data-r="0"][data-s="${i}"]`), b = box.querySelector(`.sc-in[data-r="1"][data-s="${i}"]`);
      a.classList.toggle('won', a.value !== '' && b.value !== '' && +a.value > +b.value);
      b.classList.toggle('won', a.value !== '' && b.value !== '' && +b.value > +a.value);
    }
    const wc = form.elements.winner, pick = wc ? wc.value : '', you = box.dataset.you === '1';
    const { n0, n1, w0, w1 } = box.dataset;
    let say = form.classList.contains('tf-bare') ? '' : 'Fill in the games, set by set.', ret = false, cls = '';
    if (sc.odd >= 0) { say = `Set ${sc.odd + 1} doesn’t look right: ${sc.sets[sc.odd].join('-')}.`; cls = 'bad'; }
    else if (sc.w0 >= 2 || sc.w1 >= 2) {
      const first = sc.w0 >= 2;
      if (wc && pick !== 'none') wc.value = first ? w0 : w1;
      say = `${first ? (you ? 'You' : n0) : n1} won ${sc.text(first ? 0 : 1)}`; cls = 'ok';
    } else if (sc.sets.length && (pick === w0 || pick === w1)) {
      ret = true; cls = 'ok';
      say = pick === w0 ? `${n1} retired: ${you ? 'you' : n0} won at ${sc.text(0)}` : `${you ? 'You' : n0} retired: ${n1} won at ${sc.text(1)}`;
    } else if (sc.sets.length) say = `So far: ${sc.text()}. Nobody has won two sets yet.`;
    sum.className = `sc-sum ${cls}`;
    sum.textContent = (cls === 'ok' ? '✓ ' : '') + say;
    form.querySelector('input[name=score]').value = sc.sets.length ? sc.sets.map(st => st.join('-')).join(' ') + (ret ? ' ret' : '') : '';
    jumpUpdate(form, ret ? `${sc.text(pick === w1 ? 1 : 0)} ret` : '', pick);
  }
  main.addEventListener('input', e => {
    const inp = e.target.closest('.sc-in');
    if (!inp) return;
    const form = inp.closest('form'), box = inp.closest('[data-sc]'), s = +inp.dataset.s, r = +inp.dataset.r;
    // Games are one digit; tiebreak points up to two (a 1 waits for the next digit). Any more go on to the next box.
    const tb = s === 2 && ['tb', ''].includes(box.dataset.third), d = inp.value.replace(/\D/g, ''); // not booked: it may be a tiebreak
    const keep = tb ? (d.length >= 2 || (d && d[0] !== '1') ? d.slice(0, d[0] === '1' ? 2 : 1) : d) : d.slice(0, 1), rest = d.slice(keep.length);
    inp.value = keep;
    scoreUpdate(form);
    if (keep && (!tb || keep.length === 2 || keep[0] !== '1')) {
      const next = r === 0 ? box.querySelector(`.sc-in[data-r="1"][data-s="${s}"]`) : box.querySelector(`.sc-in[data-r="0"][data-s="${s + 1}"]`);
      if (!next) { inp.blur(); return; }
      next.focus();
      if (rest) { next.value = rest; next.dispatchEvent(new Event('input', { bubbles: true })); }
    }
  });
  main.addEventListener('change', e => { if (['winner', 'date'].includes(e.target.name) && e.target.form && e.target.form.querySelector('[data-sc]')) scoreUpdate(e.target.form); });
  main.addEventListener('focusin', e => { if (e.target.classList && e.target.classList.contains('sc-in')) e.target.select(); });

  // The balls a match was played with (optional): the ladder's balls, or Other, and a new tin or used balls. On the
  // result form, and on confirming a result the other player entered without them.
  // The brand in "Dunlop Fort, new tin", as the menus have it: the brand, 'other', or ''.
  const brandOf = (balls, list) => !balls ? '' : (list || []).find(b => balls.toLowerCase().startsWith(b.toLowerCase())) || (/^other/i.test(balls) ? 'other' : '');
  // An external event match is always played with new balls, so only the brand is asked.
  const eventBallsField = (list, balls, none = 'Not sure yet') => `<label class="pf-field"><span>Balls <span class="muted">(new, optional)</span></span><select name="ballBrand"><option value="">${none}</option>${(list || []).map(b => `<option${brandOf(balls, list) === b ? ' selected' : ''}>${esc(b)}</option>`).join('')}<option value="other"${brandOf(balls, list) === 'other' ? ' selected' : ''}>Other</option></select></label>`;
  // bare: no labels, so each menu's first choice says what it's for.
  const ballsFields = (play, c, bare) => c && c.kind ? `<div class="pl-slot pl-balls">${eventBallsField(play.balls, c.balls, bare ? 'Which balls?' : 'Not saying')}</div>` : `<div class="pl-slot pl-balls">
        <label class="pf-field"><span>Balls used <span class="muted">(optional)</span></span><select name="ballBrand"><option value="">${bare ? 'Which balls?' : 'Not saying'}</option>${(play.balls || []).map(b => `<option>${esc(b)}</option>`).join('')}<option value="other">Other</option></select></label>
        ${bare ? `<label class="pl-new"><input type="checkbox" name="ballState" value="new"><span>New tin</span></label>` : `<label class="pf-field"><span>New or used <span class="muted">(optional)</span></span><select name="ballState"><option value="">Not saying</option><option value="new">New tin</option><option value="used">Used balls</option></select></label>`}
      </div>`;

  // A match's day, time and venue in one line, with (for one still to come) the calendar icon on the right. Under it,
  // one line: the forecast (or the weather on court, once it's started), the 3rd set and the balls as tags.
  function whenLine(c, opp, play, cal = true) {
    const moving = !!(c.move && !c.move.agreed && !c.report); // its time is being changed: show the old one struck out
    // The steps above already show the day and time once it's set, and the court once it's booked: not again here.
    const onSteps = !!c.matchDate && !moving && (['confirmed', 'approval'].includes(c.status) || c.resultOnly || c.status === 'rain');
    const when = onSteps ? '' : c.matchDate ? `<b${moving ? ' class="rs-was"' : ''}>${fmtDate(c.matchDate)}${c.time ? ` · ${esc(niceTime(c.time))}` : ''}</b>` : 'Date to be arranged';
    const venue = c.venue ? (onSteps && c.court && c.court.no ? Ladder.clubOf(c.venue) : c.venue) : '';
    const ics = cal && !moving && c.matchDate && c.matchDate >= play.today ? icsLink(c, opp) : '';
    const wx = c.matchDate && !moving && !c.report && ['confirmed', 'approval'].includes(c.status) ? wxTag('line', c.venue, c.matchDate, c.time, c.id) : '';
    const tags = [c.format ? `<span class="mv-chip" title="3rd set: ${thirdSet(c)}">3rd: ${esc(FORMAT_SHORT[c.format] || thirdSet(c))}</span>` : '',
      c.kind && c.balls ? `<span class="mv-chip" title="Balls">${esc(c.balls)}</span>` : ''].join('');
    return `<div class="pl-when"><p class="pl-booked">${[when, venue ? esc(venue) : ''].filter(Boolean).join(' · ')}</p>${ics}</div>${wx || tags ? `<div class="bk-meta">${wx}${tags}</div>` : ''}`;
  }

  // One of the player's challenges, with what happens next.
  const KIND = { league: 'CT Singles League', tsa: 'TSA tournament', clubchamps: 'Club Champs', clubladder: 'Club ladder' };
  // Whose move a match is, on the player's own page: his (pick a time, offer times, enter or confirm the result),
  // booked (a time agreed, or played and with the other player or the Director), or waiting on the other player.
  // It follows the steps in cardBody.
  function moveOf(c) {
    const rp = c.report;
    if (c.cancel) return 'booked'; // cancelled by one of them: it stands until the Director clears it
    if (c.kind && c.status === 'approval') return 'waiting'; // an external match he or the other player added: the Director checks it first
    if (c.move && !c.move.agreed && c.move.offer && !c.move.offer.byYou && !rp) return 'pick';
    if (c.move && !c.move.agreed && !rp) return 'waiting'; // being moved: not booked until the other player picks a time
    if (c.status === 'confirmed' || c.resultOnly || (c.status === 'rain' && rp)) {
      if (rp && rp.agreed) return 'booked';
      if (rp && !rp.byYou) return c.dispute && c.dispute.byYou ? 'booked' : 'confirm';
      if (rp) return 'booked';
      // Booked: next the court, by whoever books it (Court step), unless the result can already go in.
      return c.resultOpen ? 'result' : c.court && !c.court.no && !c.court.past && c.court.by !== 'them' ? 'court' : 'booked';
    }
    if (c.status === 'approval') return 'booked';
    if (!c.oppLinked && !c.kind) return 'arrange'; // agree it with him on WhatsApp, then put it in
    if (tellDue(c)) return 'tell'; // a new challenge: let him know first
    if (c.offers) return c.offers.byYou ? 'waiting' : 'pick';
    return c.you === 'defender' ? 'offer' : 'waiting';
  }
  // A challenge he's just made, still waiting on the other player, who hasn't been told about it yet.
  const tellOn = c => !!(c.tell && ['requested', 'finalising'].includes(c.status) && c.offers && c.offers.byYou);
  const tellDue = c => tellOn(c) && c.tell.state !== 'done';
  const MOVE_GROUP = { tell: 'you', pick: 'you', offer: 'you', arrange: 'you', court: 'you', result: 'you', confirm: 'you', booked: 'booked', waiting: 'waiting' };
  // The number on the Challenges tab: what's waiting on him.
  const moveCount = play => {
    const n = play.mine.filter(c => MOVE_GROUP[moveOf(c)] === 'you').length, el = $('.me-tabs .n');
    if (el) { el.textContent = n; el.hidden = !n; }
    const l = myLink();
    if (l) setHeadCount(l.code, play);
  };
  // A match on the player's own page, with no sentences: a racquet (he challenged) or a shield (he was challenged),
  // who it's against, small chips for what needs saying (the window, rain, a move, waiting on the Ladder Director),
  // and its three steps: When, Score, Confirm. Lime: his move; an hourglass: theirs; a tick: done; grey: not yet.
  // Tapping it opens what to do (cardBody). One that's his move has its button underneath, which opens it too.
  const SHORT_KIND = { league: 'League', tsa: 'TSA', clubchamps: 'Club Champs', clubladder: 'Club ladder' };
  const MOVE_BUTTON = { tell: 'Let them know', pick: 'Choose when', offer: 'Choose when', arrange: 'Choose when', court: 'Book court', result: 'Enter score', confirm: 'Check score' };
  // Its group on the page: his move, booked (a time set, nothing for anyone to do yet), or theirs (the other player's
  // or the Ladder Director's).
  const groupOf = (c, m) => MOVE_GROUP[m] === 'you' ? 'you'
    : m === 'booked' && !c.cancel && !c.report && !c.move && c.status !== 'approval' && !courtTheirs(c) ? 'booked' : 'theirs';
  // The other player still has to book the court.
  const courtTheirs = c => !!(c.court && !c.court.no && !c.court.past && c.court.by === 'them' && !c.report && c.status === 'confirmed');
  function stagesOf(c, m) {
    const rp = c.report, moving = !!(c.move && !c.move.agreed && !rp);
    const set = !!c.matchDate && !moving && (['confirmed', 'approval'].includes(c.status) || c.resultOnly || (c.status === 'rain' && !!rp));
    // This week's day by name (Today, Fri), a later or earlier one by its date.
    const away = Math.round((Date.parse(c.matchDate) - Date.parse(D.today)) / 864e5);
    const day = away === 0 ? 'Today' : away > 0 && away < 7 ? new Date(`${c.matchDate}T12:00`).toLocaleDateString('en-GB', { weekday: 'short' }) : shortDate(c.matchDate);
    const when = set ? { cls: 'done', t: `${day}${c.time ? ` ${niceTime(c.time)}` : ''}` }
      : { cls: ['pick', 'offer', 'arrange'].includes(m) ? 'mine' : m === 'tell' ? '' : 'theirs', t: 'When' };
    const told = c.tell ? [m === 'tell' ? { cls: 'mine', t: 'Tell them' } : { cls: 'done', t: 'Told' }] : [];
    const score = rp ? { cls: 'done', t: rp.score || '✓' } : { cls: m === 'result' ? 'mine' : '', t: 'Score' };
    const confirm = !rp ? { cls: '', t: 'Confirm' } : rp.agreed && !rp.solo ? { cls: 'done', t: 'Confirmed' }
      : m === 'confirm' ? { cls: 'mine', t: 'Confirm' } : { cls: 'theirs', t: 'Confirm' };
    // A ladder match's court, once its time is set: booked (its number), or whose move it is to book it.
    const ct = c.court;
    // Every ladder match has it, so the steps don't change as it goes: grey until the time is set; one shown for its
    // result only (or a time set before courts were asked for) counts it as done.
    if (!ct) return c.kind ? [when, score, confirm] : [...told, when, { cls: set || rp ? 'done' : '', t: 'Court' }, score, confirm];
    const court = ct.no ? { cls: 'done', t: `Court ${ct.no}` } : ct.past || rp ? { cls: 'done', t: 'Court' }
      : { cls: moving ? '' : m === 'court' ? 'mine' : courtTheirs(c) ? 'theirs' : '', t: 'Court' };
    return [...told, when, court, score, confirm];
  }
  function chipsOf(c) {
    const rp = c.report, ld = first(), out = [];
    const chip = (t, title, cls = '') => out.push(`<span class="mv-chip${cls ? ` ${cls}` : ''}" title="${esc(title)}">${t}</span>`);
    if (c.kind) chip(esc(SHORT_KIND[c.kind] || 'Match'), matchWhat({ label: KIND[c.kind] || 'Match', event: c.event }));
    if (c.placement) chip('Placement', 'A placement match');
    if (c.cancel) chip('Cancelled', `${c.cancel.byYou ? 'You' : P(c.you === 'challenger' ? c.defender : c.challenger).name} cancelled it: the Ladder Director rules on it`, 'late');
    if (c.status === 'rain' && !rp) chip('☔', 'Rained out: it needs a new time');
    if (c.move && !c.move.agreed && !rp) chip(`${ICON.pencil}Moving`, 'Being moved to a new time');
    if (c.dispute) chip('⚠ Disputed', 'The result is disputed: the Ladder Director sorts it out', 'late');
    if (overdue(c)) chip(`⚠ ${esc(shortDate(c.deadline))}`, `The window to play this ended on ${fmtDate(c.deadline)}: ask the Ladder Director to extend it`, 'late');
    else if (c.deadline && (['requested', 'finalising'].includes(c.status) || (c.status === 'rain' && !rp)) && !c.kind) chip(`by ${esc(shortDate(c.deadline))}`, `To be played by ${fmtDate(c.deadline)}`);
    const withLd = c.cancel || c.status === 'approval' || (rp && rp.agreed) || (c.move && c.move.agreed) || (!c.oppLinked && !c.kind && !rp && ['requested', 'finalising'].includes(c.status) && c.offers && c.offers.byYou);
    if (withLd) chip(`⏳ ${esc(ld)}`, `With the Ladder Director`);
    return out.join('');
  }
  function matchBanner(c, m, play) {
    const opp = c.you === 'challenger' ? c.defender : c.challenger, o = P(opp);
    const g = groupOf(c, m), mine = g === 'you';
    // The steps as a row of short lines with a word under each: green as far as he's got, gold for his move, and the
    // next one in white when it's nobody's move yet.
    const st = stagesOf(c, m), next = st.findIndex(s => s.cls !== 'done');
    const steps = st.map((s, i) => `<b class="${s.cls || (i === next ? 'nx' : '')}">${esc(s.t)}</b>`).join('');
    const firstName = esc(o.name.split(' ')[0]);
    const btns = mine ? `<span class="mv-btns">${c.waOpp ? `<a class="btn ghost mv-wa" target="_blank" rel="noopener" href="https://wa.me/${esc(c.waOpp)}" aria-label="WhatsApp ${firstName}" title="WhatsApp ${firstName}">${WA_ICON}</a>` : ''}<button type="button" class="btn mv-go" data-pl="open">${MOVE_BUTTON[m] || 'Open'}</button></span>` : '';
    const note = footNote(c, m, g, firstName);
    const foot = note || btns ? `<div class="mv-foot">${note ? `<span class="mv-note">${note}</span>` : ''}${btns}</div>` : '';
    return `<li class="mv-card${mine ? ' mine' : ''}" data-id="${esc(c.id)}"><details>
      <summary class="mv-sum"><span class="mv-top"><span class="mv-p"><em>#${o.rank || '–'}</em>${link(opp)}${badge(o.club)}</span><span class="mv-chips">${chipsOf(c)}</span><span class="mv-chev" aria-hidden="true"></span></span>
        <span class="mv-pipe" style="--n:${st.length}">${steps}</span></summary>
      <div class="mx-det">${cardBody(c, play)}</div>
    </details>${foot}</li>`;
  }
  // The line at the foot of a closed card: what's happening, in a few words. Not when or where: the steps above
  // already say the day and the court.
  function footNote(c, m, g, fn) {
    if (g === 'booked') return '';
    const of = c.offers, rp = c.report;
    if (m === 'tell' && of && of.slots[0]) return `Sent: ${fmtDate(of.slots[0].date)}, ${esc(niceTime(of.slots[0].time))}`;
    if (m === 'pick') return `${fn} offered times`;
    if (m === 'offer') return `${fn} challenged you`;
    if (m === 'confirm') return `${fn} entered the score`;
    if (g !== 'theirs' || c.cancel || c.status === 'approval') return '';
    if (rp && rp.byYou && !rp.agreed) return `${fn} confirms the score`;
    if (courtTheirs(c)) return `${fn} books the court`;
    if (['requested', 'finalising'].includes(c.status) && of && of.byYou) return `${fn} picks one of your times`;
    if (['requested', 'finalising'].includes(c.status) && !of && c.you === 'challenger') return `${fn} offers times`;
    return '';
  }

  // A challenge he's just made, as three steps: sent, let him know, he picks a time. Letting him know is a WhatsApp
  // from the challenger, or (no number for him) one to the Ladder Director, who passes it on; then the challenger
  // says once he has (or messages him himself after all).
  function tellSteps(c, play, o, remind) {
    const of = c.offers, fn = esc(o.name.split(' ')[0]), ld = first(), opp = c.you === 'challenger' ? c.defender : c.challenger;
    const unopened = (play.unopened || []).includes(opp);
    const toHim = `Hi ${o.name.split(' ')[0]}, I've challenged you on the ${D.settings.ladderName}. These times suit me (3rd set: ${of.format}):\n${of.slots.map(s => `• ${fmtDate(s.date)} at ${niceTime(s.time)}, ${s.venue}`).join('\n')}\nPick one on your ladder page${unopened ? `. If you haven't opened it yet, use the personal link ${ld} sent you on WhatsApp (or ask for it). After that, this works too` : ', or offer others'}:\n${location.origin}/#/my`;
    const toFin = `Hi ${ld}, I've challenged ${o.name} on the site (ID ${c.id}), but I don't have their number. Please could you let them know${unopened ? ' and send them their ladder link' : ''}?`;
    const waHim = (label, ghost) => `<a class="btn${ghost ? ' ghost' : ''} tl-btn" target="_blank" rel="noopener" data-pl="tell" data-how="wa" data-id="${esc(c.id)}" href="https://wa.me/${esc(c.waOpp || '')}?text=${encodeURIComponent(toHim)}">${WA_ICON}${label}</a>`;
    const st = c.tell.state, done = st === 'done';
    const step = (cls, dot, title, sub, more = '') => `<li class="${cls}"><span class="tl-dot">${dot}</span><div><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}${more}</div></li>`;
    // The site never has his number (WhatsApp opens with the message, and he picks him from his contacts), so it asks.
    const acts = st === 'fin'
      ? `<div class="tl-acts">${waHim(`I have ${fn}’s number`)}<button type="button" class="btn ghost tl-btn" data-pl="tell" data-how="findone" data-id="${esc(c.id)}">He’s been told</button></div>`
      : `<div class="tl-acts">${waHim('Yes, WhatsApp them')}<a class="btn ghost tl-btn" target="_blank" rel="noopener" data-pl="tell" data-how="fin" data-id="${esc(c.id)}" href="${esc(wa(toFin))}">No, ask the Ladder Director</a></div>`;
    return `<ul class="tl-steps">
      ${step('ok', '✓', 'Challenge sent', of.slots.map(s => slotText(s)).join('<br>'))}
      ${done ? step('ok', '✓', `${fn} knows`, c.tell.by === 'fin' ? 'The Ladder Director let them know' : 'On WhatsApp')
        : step('now', '', `Let ${fn} know`, st === 'fin' ? 'You’ve asked the Ladder Director to pass it on' : 'Do you have their number?', acts)}
      ${step(done ? 'now' : 'later', '', `${fn} picks a time`, 'One of your times, or others', done && remind('') ? `<p class="btns">${remind(`a reminder about our ladder match: I've offered some times. Please pick one on your ladder page:`).trim()}</p>` : '')}
    </ul>`;
  }

  // What to do in a match, under its banner: the step it's at, with its form or buttons.
  function cardBody(c, play) {
    const opp = c.you === 'challenger' ? c.defender : c.challenger, o = P(opp), on = esc(o.name);
    const btn = (act, label, ghost) => `<button type="button" class="btn${ghost ? ' ghost' : ''} small-btn" data-pl="${act}" data-id="${esc(c.id)}">${label}</button>`;
    // solo: the opponent isn't on the site, so the Ladder Director arranges it and checks the result with him.
    const solo = !c.oppLinked && !c.kind;
    // Remind: the same WhatsApp the site offered after the step, again, for when the other player goes quiet.
    const remind = text => solo ? '' : ` <a class="btn ghost small-btn" target="_blank" rel="noopener" href="https://wa.me/${esc(c.waOpp || '')}?text=${encodeURIComponent(`Hi ${o.name.split(' ')[0]}, ${text}\n${location.origin}/#/my`)}">Remind ${on}</a>`;
    let body = '';
    // A booked ladder match can be moved or cancelled until a result is entered.
    const movable = !c.cancel && !c.resultOnly && !c.kind && !c.report && ['confirmed', 'approval'].includes(c.status);
    const moving = movable && c.move ? moveBlock(c, play, btn, remind) : '';
    const moveLink = movable && !c.move ? `<details class="bk-pane" data-pane="move"><summary hidden></summary>${moveForm(c, play)}</details>` : '';
    if (c.cancel) {
      const why = c.cancel.why ? ` (${esc(c.cancel.why)})` : '';
      body += `${whenLine(c, opp, play, false)}<div class="cx-state">${c.cancel.byYou
        ? `<p><b>You cancelled this match</b>${why}.</p><p class="small">The Ladder Director will rule on it: expect it to be a forfeit. Until then you can change your mind.</p><p class="btns">${btn('cancel-undo', 'I can play after all', true)}</p>`
        : `<p><b>${on} cancelled this match</b>${why}.</p><p class="small">The Ladder Director will rule on it: normally you win by forfeit. Don’t go to the court unless you hear it’s back on.</p>`}</div>`;
    } else if (c.kind && c.status === 'approval') {
      body += `${whenLine(c, opp, play, false)}<p class="small muted pl-next">The Ladder Director checks it first. Once it’s approved, ${c.resultOpen ? 'you can enter the score here' : 'it goes on Fixtures'}.</p>`;
    } else if (c.status === 'confirmed' || c.resultOnly || (c.status === 'rain' && c.report)) {
      body += whenLine(c, opp, play) + moving;
      if (c.toConfirm && !c.report) body += `<p class="small muted">Agreed on WhatsApp. The Ladder Director confirms it with ${on}.</p>`;
      const ct = c.court;
      if (ct && !ct.no && !ct.past && !c.report && !(c.move && !c.move.agreed) && c.status === 'confirmed') {
        body += ct.by === 'them' ? `<p class="pl-court">${BK_ICON.court}${esc(ct.who)} books the court</p>` : courtForm(c);
      }
      const rp = c.report;
      if (rp && rp.agreed && rp.solo) {
        body += `<p>Result sent: <b>${rpText(rp, c)}</b> (${shortDate(rp.date)}).</p><p class="small muted">The Ladder Director checks it with ${on}, then approves it. ${rp.winner ? 'The ladder updates then.' : 'It goes into the stats then. Nobody moves.'}</p>`;
      } else if (rp && rp.agreed) {
        body += `<p>Result agreed: <b>${rpText(rp, c)}</b> (${shortDate(rp.date)}).</p><p class="small muted">Waiting for the Ladder Director to approve it. ${rp.winner ? 'The ladder updates then.' : 'It goes into the stats then. Nobody moves.'}</p>`;
      } else if (rp && !rp.byYou) {
        if (c.dispute && c.dispute.byYou) body += `<p class="small muted">You said ${esc(P(rp.winner).name)} winning ${esc(rp.score)} is wrong. The Ladder Director will sort it out. You can also enter the right result:</p>${resultForm(c, play)}`;
        else body += `<div class="pl-ask"><p><b>${on} entered the result:</b> ${rpText(rp, c)} (${shortDate(rp.date)})${rp.balls ? `, balls: ${esc(rp.balls)}` : ''}. Is that right?</p>
          ${(() => { const j = rp.winner === play.me ? jumpFor(c, play.me, opp, rp.score, rp.date) : null; return j ? jumpBox(j, play.me, opp) : ''; })()}
          ${rp.balls ? '' : `<p class="small muted">${on} didn’t say which balls you used. You can add them:</p>${ballsFields(play, c)}`}
          <p class="btns">${btn('confirm', 'Yes, confirm it')} ${btn('dispute', "No, it's wrong", true)}</p></div>`;
      } else if (rp) {
        body += `<p>You entered: <b>${rpText(rp, c)}</b> (${shortDate(rp.date)})${rp.balls ? `, balls: ${esc(rp.balls)}` : ''}.${c.dispute ? '' : ` Waiting for ${on} to confirm it.`}</p>`;
        if (!c.dispute && remind('')) body += `<p class="btns">${remind(`a reminder to confirm our ladder result (${rp.winner ? `${P(rp.winner).name} won ${rp.score}` : `no result at ${rp.score}`}) on your ladder page:`).trim()}</p>`;
        if (c.dispute) body += `<div class="banner new">${on} says that's wrong${c.dispute.why ? `: “${esc(c.dispute.why)}”` : ''}. The Ladder Director will sort it out.</div>`;
        body += `<details class="pl-more"><summary>Change the result</summary>${resultForm(c, play)}</details>`;
      } else if (c.move && !c.move.agreed) {
        // Being moved: no result until it's played at its new time (or kept at the old one).
      } else if (c.resultOpen) {
        body += resultForm(c, play);
      }
      // Otherwise the result can't go in yet: the Score step says from when.
    } else if (c.status === 'approval') {
      body += `${whenLine(c, opp, play, false)}${moving}
        <p class="small muted pl-next">You've both agreed this time. ${c.held ? `It needs the Ladder Director first: ${esc(c.held)}. Once it’s approved, it's confirmed.` : `The Ladder Director approves it next, then it's confirmed.`}</p>`;
    } else {
      const of = c.offers;
      if (overdue(c)) body += `<p class="pl-over">The window to play this ended on ${fmtDate(c.deadline)}. Message the Ladder Director, who can extend it or cancel it.</p>`;
      if (solo) {
        body += putForm(c, play);
      } else if (of && !of.byYou) {
        body += `<form class="pl-form" data-pl-form="accept" data-id="${esc(c.id)}"><p><b>${c.you === 'defender' ? `${on} has challenged you and offered these times` : `${on} offered these times`}</b> (3rd set: ${esc(of.format)}). Pick one to book it:</p>
          <div class="pl-picks">${of.slots.map((s, i) => `<label class="pl-pick"><input type="radio" name="slot" value="${i}"${s.date < play.today ? ' disabled' : ''}> ${slotText(s)}${wxTag('line', s.venue, s.date, s.time)}</label>`).join('')}</div>
          <p class="btns"><button class="btn" type="submit">Book this time</button></p></form>
          <details class="pl-more"><summary>None of these work? Offer other times</summary>${offerForm(c, play)}</details>`;
      } else if (of && tellOn(c)) {
        body += tellSteps(c, play, o, remind) + `<details class="pl-more"><summary>Offer different times</summary>${offerForm(c, play)}</details>`;
      } else if (of) {
        body += `<p>You offered:</p><ul class="pl-offered">${of.slots.map(s => `<li>${slotText(s)} ${wxTag('line', s.venue, s.date, s.time)}</li>`).join('')}</ul><p class="small muted">3rd set: ${esc(of.format)}. Waiting for ${on} to pick one.</p>
          <p class="btns">${remind(`a reminder about our ladder match: I've offered some times. Please pick one on your ladder page:`).trim()}</p>
          <details class="pl-more"><summary>Offer different times</summary>${offerForm(c, play)}</details>`;
      } else if (c.you === 'defender') {
        body += `<p><b>${on} has challenged you.</b> Offer up to three times that suit you.</p>${offerForm(c, play)}`;
      } else {
        body += `<p>Waiting for ${on} to offer some times.</p><p class="btns">${remind(`a reminder: I've challenged you on the ladder. Please offer some times on your ladder page:`).trim()}</p><details class="pl-more"><summary>Offer times yourself</summary>${offerForm(c, play)}</details>`;
      }
      if (['requested', 'finalising'].includes(c.status)) body += endForm(c);
    }
    // A booked match: Move, Cancel and the Ladder Director as one row of buttons, each opening its own form under
    // them. Cancel asks who can't play first: just him (normally a forfeit) or neither of them (a ruling).
    const ld = esc(first());
    if (movable) {
      body += `<div class="bk-acts">${moveLink ? `<button type="button" class="btn ghost small-btn" data-bk="move">${BK_ICON.move}Move</button>` : ''}<button type="button" class="btn ghost small-btn" data-bk="cx">${BK_ICON.cancel}Cancel</button>${'{{LD}}'}</div>
        ${moveLink}<details class="bk-pane bk-cx" data-pane="cx"><summary hidden></summary><p class="bk-q">Who can’t play?</p>
          <button type="button" class="bk-opt" data-bk="cx-me"><b>Just me</b><span>Expect a forfeit. ${ld} rules on it.</span></button>
          <button type="button" class="bk-opt" data-bk="cx-both"><b>Neither of us</b><span>Rain, a closed court… ${ld} rules, normally with no forfeit.</span></button></details>
        ${cancelForm(c)}${bothForm(c)}`;
    }
    // An outside match: either player can take it off until a result is in (to change it, remove it and add it again).
    if (c.kind && !c.report) body += `<p class="small muted pl-rm">Wrong day or place? <button type="button" class="linkish" data-pl="remove-match" data-id="${esc(c.id)}">Remove this match</button> and add it again.</p>`;
    // On every card: for whatever doesn't fit the steps (no reply, rain, injury, a move, a no-show), with the match filled in.
    const where = c.matchDate ? `, ${fmtDate(c.matchDate)}${c.time ? ` at ${niceTime(c.time)}` : ''}${c.venue ? `, ${c.venue}` : ''}` : '';
    const about = `Hi ${first()}, about my ladder match: ${P(c.challenger).name} (#${P(c.challenger).rank || '–'}) v ${P(c.defender).name} (#${P(c.defender).rank || '–'}). ${c.kind ? (c.status === 'approval' ? 'Waiting for approval' : 'Scheduled') : STATUS[c.status] || ''}${where}.\n`;
    if (movable) return body.replace('{{LD}}', () => `<a class="btn ghost small-btn bk-ld" target="_blank" rel="noopener" href="${wa(about)}" title="Message the Ladder Director on WhatsApp">${WA_ICON}${ld}</a>`);
    body += `<p class="pl-ld"><a target="_blank" rel="noopener" href="${wa(about)}">${WA_ICON}Message the Ladder Director</a></p>`;
    return body;
  }

  // Still being arranged after its window has ended: the Ladder Director extends it or cancels it.
  const overdue = c => !!c.deadline && c.deadline < D.today && ['requested', 'finalising'].includes(c.status) && !c.kind;

  // The two kinds of challenge as symbols, the same everywhere on the player's page: a racquet for one he made, a
  // shield for one he received. Solid, or an outline (a slot still open).
  let sideN = 0;
  const RQ_HEAD = 'cx="14.8" cy="9.2" rx="5" ry="7.2" transform="rotate(45 14.8 9.2)"';
  const RQ_STRINGS = 'M7 7l10 10M9.5 4.5l10 10M12 2l10 10M5 10l9 9M12 3 3 12M15 4l-9 9M18 5l-9 9M20.5 7.5l-9 9';
  const sideIcon = (side, solid, label = '') => {
    const a = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
    if (side === 'defender') {
      return `<svg class="side-ic" viewBox="0 0 24 24"${a}><path d="M12 3.2 19.5 6v5.2c0 4.7-3.2 8.1-7.5 9.5-4.3-1.4-7.5-4.8-7.5-9.5V6z" ${solid ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"'}/>${solid ? '<path d="M12 6.5v11" stroke="#17301f" stroke-width="1.2" opacity=".45"/>' : ''}</svg>`;
    }
    const id = `rqc${++sideN}`;
    return `<svg class="side-ic" viewBox="0 0 24 24"${a}><clipPath id="${id}"><ellipse ${RQ_HEAD}/></clipPath>${solid ? `<ellipse ${RQ_HEAD} fill="currentColor"/>` : ''}
      <path clip-path="url(#${id})" d="${RQ_STRINGS}" stroke="${solid ? '#17301f' : 'currentColor'}" stroke-width=".9" opacity="${solid ? '.5' : '.7'}"/><ellipse ${RQ_HEAD} fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="M9.4 14.6 8.3 12.2M9.4 14.6 11.8 15.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M9.4 14.6 3.8 20.2" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" fill="none"/></svg>`;
  };

  // Your week: the two weekly slots (one challenge made, one received), this week and next. A racquet and a shield
  // each: a grey outline while the slot is open, solid gold once a match fills it (a dashed edge: agreed, with the
  // Ladder Director to approve). Who it's with, and any refusal that rules out a challenge of his own, are in the
  // tile's title. A match being moved holds no week until its new time is picked, so it's a note underneath instead.
  function weekStrip(k) {
    const w0 = Ladder.weekOf(D.today), weeks = [[w0, 'This week'], [Ladder.addDays(w0, 7), 'Next week']];
    const blocked = Ladder.declineBlocks(D, k);
    const slot = (w, side) => {
      const f = D.fixtures.find(x => x[side] === k && !isMoving(x) && Ladder.holdsWeek(x) && Ladder.weekOf(Ladder.weekDay(x)) === w);
      const opp = f && (side === 'challenger' ? f.defender : f.challenger);
      // Days a decline has cost him this week: none of his own challenges then.
      const end = Ladder.addDays(w, 6), bl = !f && side === 'challenger' && blocked.find(x => x.from <= end && x.to >= w && x.to >= D.today);
      let cls = 'open', say = side === 'challenger' ? 'Your challenge: still open' : 'Being challenged: still open';
      if (bl) {
        const all = bl.from <= (w > D.today ? w : D.today) && bl.to >= end;
        cls = 'no';
        say = `${all ? 'No challenge of yours this week' : `No challenge of yours ${bl.from > w && bl.from > D.today ? `from ${shortDate(bl.from)} to ${shortDate(bl.to)}` : `before ${shortDate(Ladder.addDays(bl.to, 1))}`}`}: you refused ${P(bl.by).name}’s`;
      } else if (f) {
        cls = f.agreed ? 'bk pen' : 'bk';
        say = `${side === 'challenger' ? 'You challenged' : 'Challenged by'} ${P(opp).name}${f.agreed ? ', with the Ladder Director to approve' : ''}`;
      }
      return `<span class="wk-t ${cls}" title="${esc(say)}">${sideIcon(side, cls.startsWith('bk'), say)}</span>`;
    };
    const moving = D.fixtures.filter(x => (x.challenger === k || x.defender === k) && isMoving(x) && Ladder.holdsWeek(x));
    const note = moving.map(x => `<p class="small muted wk-mv">Your match against ${esc(P(x.challenger === k ? x.defender : x.challenger).name)} is being moved: it takes up a week again once its new time is picked.</p>`).join('');
    return `<div class="wk" title="Each week you can play one challenge you made and one you received">${weeks.map(([w, label]) => `<div><h4>${label}</h4><div class="wk-sl">${slot(w, 'challenger')}${slot(w, 'defender')}</div></div>`).join('')}</div>${note}`;
  }

  // A challenge the other player called off in the last week: who, at what step and why.
  const ENDED_STAGE = { none: 'before any times were offered', theirs: 'with your times offered', own: 'after offering their own times', agreed: 'after a time was agreed' };
  const endedNote = e => {
    const o = esc(P(e.opp).name), why = e.why && e.why !== 'something else' ? e.why : '';
    const said = [why ? esc(why) : '', e.note ? `“${esc(e.note)}”` : ''].filter(Boolean).join(', ');
    const what = e.how === 'declined' ? `${o} refused your challenge` : `${o} withdrew their challenge`;
    return `<div class="banner pl-ended"><p><b>${what}</b> on ${fmtDate(e.at)}, ${ENDED_STAGE[e.stage] || ''}.${said ? ` Why: ${said}.` : ''}</p>
      <p class="small muted">${e.how === 'declined' ? 'It doesn’t count against you. You can challenge someone else now, or them again later.' : 'Nothing counts against you.'}</p></div>`;
  };
  // ---------- Add a match: one outside the ladder (league, TSA, club champs, club ladder) ----------
  // On a player's own ladder page (me: him; he picks his opponent) and on the Director's Challenges tab (both players).
  const amBar = admin => `<div class="am-top">${admin ? '<button type="button" class="btn ghost small-btn" data-ce-add="am-open">+ Add a match</button>'
    : '<button type="button" class="btn ghost am-ext" data-pl="am-open" title="A league, TSA, club champs or club ladder match against another ladder player">+ Add external game</button>'}</div>`;
  // Its fields: what it is, where and when. m: what's in them already (editing one).
  // The type as buttons: a player's four outside kinds. The Ladder Director's puts Ladder challenge on its own, wide, and
  // under "or an external match" the four kinds, so a ladder challenge isn't one choice among events.
  const tyBtn = (t, txt, cur) => `<label title="${esc(t === 'ladder' ? 'Ladder challenge' : KIND[t])}"><input type="radio" name="type" value="${t}"${t === cur ? ' checked' : ''}><span>${esc(txt)}</span></label>`;
  const typeSeg = (cur, ladder) => ladder ? `<div class="pf-field am-type am-type2"><span>Type</span><div role="radiogroup" aria-label="Type">
      <div class="ty-lad">${tyBtn('ladder', 'Ladder challenge', cur)}</div><p class="ty-or">or an external match</p>
      <div class="ty-ext">${OUTSIDE.map(t => tyBtn(t, t === 'clubladder' ? 'Other club ladder' : SHORT_KIND[t] || KIND[t], cur)).join('')}</div></div></div>` : `<div class="pf-field am-type"><span>Type</span><span class="seg" role="radiogroup" aria-label="Type">${(ladder ? ['ladder', ...OUTSIDE] : OUTSIDE).map(t => `<label title="${esc(t === 'ladder' ? 'Ladder challenge' : KIND[t])}"><input type="radio" name="type" value="${t}"${t === cur ? ' checked' : ''}><span>${esc(t === 'ladder' ? 'Ladder' : t === 'clubladder' ? 'Other ladder' : SHORT_KIND[t] || KIND[t])}</span></label>`).join('')}</span></div>`;
  // The balls as the result form has them: the brand, and New tin to tick (state: false for an event's, always new).
  const ballsRow = (list, balls, state = true) => `<div class="am-bl"><label class="pf-field"><span>Balls</span><select name="ballBrand"><option value="">Which balls?</option>${(list || []).map(b => `<option${brandOf(balls, list) === b ? ' selected' : ''}>${esc(b)}</option>`).join('')}<option value="other"${brandOf(balls, list) === 'other' ? ' selected' : ''}>Other</option></select></label>${state ? `<label class="pl-new"><input type="checkbox" name="ballState" value="new"${/new tin/i.test(balls || '') ? ' checked' : ''}><span>New tin</span></label>` : ''}</div>`;
  // ladder: the Ladder Director's form, which can also add (or turn a match into) a ladder challenge.
  const amFields = (m = {}, balls = [], ladder = false) => ({
    balls: eventBallsField(balls, m.balls),
    type: `<label class="pf-field"><span>Type</span><select name="type"><option value="">Pick…</option>${ladder ? '<option value="ladder">Ladder challenge</option>' : ''}${OUTSIDE.map(t => `<option value="${t}"${m.type === t ? ' selected' : ''}>${KIND[t]}</option>`).join('')}</select></label>`,
    // Free text, with the events already used to pick from as he types (the same list as the venues').
    event: `<div class="pf-field am-ev"><span>Event</span>${venuePick('event', m.event || '', 'e.g. Meadowridge Club Champs').replace('data-vp ', 'data-vp="ev" ').replace('aria-label="Show venues"', 'aria-label="Show past events"')}</div>`,
    where: wide => `<label class="pf-field${wide ? ' wide' : ''}"><span>Location</span><input name="venue" maxlength="60" autocomplete="off" placeholder="e.g. Meadowridge, court 2" value="${esc(m.venue || '')}"></label>`,
    date: `<label class="pf-field"><span>Date</span><input type="date" name="date" value="${esc(m.matchDate || '')}"></label>`,
    time: timeField('time'),
  });
  // Focus for a form that has just opened: only on a computer. On a phone a box you type in would bring the keyboard
  // up over the page before he's touched anything (and anything else would just wear a focus ring).
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  const calmFocus = el => {
    if (!el) return;
    if (TOUCH) return; // nothing is picked out on a phone until he taps it
    el.focus({ preventScroll: true });
  };
  // A venue box with an arrow: type any venue, or tap the arrow (no keyboard) for the list: his own recent venues
  // first, then every club the site knows, A to Z. Typing narrows it.
  let venueList = [], evMore = [];
  const venueSet = play => {
    venueList = [...new Set([...(play.venues || []).map(v => Ladder.clubOf(v)), ...(play.clubs || [])].filter(Boolean))];
    // Events in matches the public ladder doesn't show yet (waiting for approval, or not played).
    evMore = [...(play.mine || []), ...(play.rows || []), ...(play.outside || [])].map(x => ({ e: x.event, d: x.matchDate || x.date || '' }));
  };
  // Every event name used before, latest first, each once (however it was capitalised).
  const eventList = () => {
    const all = [...(D.matches || []).map(x => ({ e: x.event, d: x.date })), ...(D.fixtures || []).map(x => ({ e: x.event, d: x.matchDate || x.issued || '' })), ...evMore]
      .filter(x => x.e && String(x.e).trim()).sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')));
    const seen = new Map();
    for (const x of all) { const t = String(x.e).trim(); if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t); }
    return [...seen.values()];
  };
  const venuePick = (name, value, hint) => `<div class="pick vp"><div class="pick-box">
      <input name="${name}" data-vp role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="${esc(hint)}" maxlength="60" autocomplete="off" spellcheck="false" placeholder="${esc(hint)}" value="${esc(value)}">
      <button type="button" class="pick-toggle" data-vp-toggle tabindex="-1" aria-label="Show venues"><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button></div>
      <ul class="pick-list" role="listbox" hidden></ul></div>`;
  const vpHide = but => document.querySelectorAll('[data-vp]').forEach(i => { if (i === but) return; i.closest('.pick').querySelector('.pick-list').hidden = true; i.setAttribute('aria-expanded', 'false'); });
  const vpList = (inp, all) => {
    const ul = inp.closest('.pick').querySelector('.pick-list'), q = all ? '' : inp.value.trim().toLowerCase();
    // Part of a club's name, or its name with more after it ("Hartenbosh Tennis Club", "Claremont, court 2"), or
    // another spelling of it (Ladder.clubOf knows them): all find the club.
    const qc = Ladder.clubOf(q).toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    // An event: every word typed is somewhere in its name ("eden mast" finds Eden Super 6 Masters).
    const hit = inp.dataset.vp === 'ev' ? eventList().filter(v => words.every(w => v.toLowerCase().includes(w)) && v.toLowerCase() !== q)
      : venueList.filter(v => { const l = v.toLowerCase(); return l.includes(q) || l.includes(qc) || (q && q.startsWith(l)); });
    if (!hit.length) { vpHide(); return; }
    ul.innerHTML = hit.map(v => `<li role="option" data-vp-v="${esc(v)}" aria-selected="${Ladder.clubOf(inp.value).toLowerCase() === v.toLowerCase()}"><span class="pick-name">${esc(v)}</span></li>`).join('');
    ul.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
  };
  document.addEventListener('input', e => { if (e.target.matches('[data-vp]')) vpList(e.target); });
  document.addEventListener('mousedown', e => { if (e.target.closest('[data-vp-v], [data-vp-toggle]')) e.preventDefault(); });
  document.addEventListener('click', e => {
    const li = e.target.closest('[data-vp-v]'), t = e.target.closest('[data-vp-toggle]');
    if (li) {
      const inp = li.closest('.pick').querySelector('input');
      inp.value = li.dataset.vpV;
      vpHide();
      if (inp.dataset.typing) inp.blur(); // a phone: the keyboard goes away
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (t) { const inp = t.parentNode.querySelector('input'); if (inp.getAttribute('aria-expanded') === 'true') vpHide(); else { vpHide(inp); amHide(); vpList(inp, true); } return; }
    if (!e.target.closest('.vp')) vpHide();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.matches && e.target.matches('[data-vp]')) vpHide(); });
  // On a phone the keyboard covers a picker's list, so a tap on the box opens the list only (the box is read-only
  // until then). A second tap is for typing: the keyboard comes up and the box moves to the top of the screen, so the
  // list shows between it and the keyboard. Picking from the list puts the keyboard away.
  const PICK_BOX = '[data-vp]:not([data-vp="ev"]), [data-am-pick]';
  document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches('[data-vp="ev"]') && matchMedia('(pointer: coarse)').matches) setTimeout(() => e.target.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350); });
  document.addEventListener('pointerdown', e => {
    const inp = e.target.closest && e.target.closest(PICK_BOX);
    if (!inp || e.pointerType !== 'touch') return;
    if (document.activeElement !== inp) { inp.readOnly = true; delete inp.dataset.typing; delete inp.dataset.again; }
    else if (inp.readOnly) inp.dataset.again = '1';
  }, true);
  document.addEventListener('click', e => {
    const inp = e.target.closest && e.target.closest(PICK_BOX);
    if (!inp || !inp.readOnly) return;
    if (!inp.dataset.again) { if (inp.matches('[data-vp]')) { vpHide(inp); amHide(); vpList(inp, true); } return; }
    delete inp.dataset.again;
    inp.readOnly = false;
    inp.blur(); inp.focus(); // focused again, not read-only: the keyboard comes up
    inp.dataset.typing = '1';
    setTimeout(() => inp.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350);
  });
  document.addEventListener('focusout', e => { if (e.target.matches && e.target.matches(PICK_BOX) && !e.target.dataset.again) { e.target.readOnly = false; delete e.target.dataset.typing; } });
  // A player, found by typing part of his name. Only someone on the ladder can be picked.
  const amPick = (name, label, not = '', hint = 'Select a player') => `<div class="pf-field"><span id="am-${name}-l">${label}</span><div class="pick"><div class="pick-box">
      <input id="am-${name}" data-am-pick="${name}" data-not="${esc(not)}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="am-${name}-list" aria-labelledby="am-${name}-l" autocomplete="off" spellcheck="false" placeholder="${esc(hint)}">
      <button type="button" class="pick-toggle" data-am-toggle tabindex="-1" aria-label="Show everyone"><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button></div>
      <ul class="pick-list" id="am-${name}-list" role="listbox" aria-labelledby="am-${name}-l" hidden></ul></div></div>`;
  function amForm({ me: mine, admin, balls }) {
    const f = amFields({}, balls, admin);
    // A player's: no labels (each box's hint names it, and the labels stay for screen readers), the type as buttons, the
    // day and time on one row, and the balls behind + Balls. It goes to the Ladder Director, so no note is needed.
    if (!admin) {
      return `<form class="am-form am-bare" novalidate data-pl-form="add-match"><h4 class="pl-ch">External game</h4><div class="am-grid">
        ${typeSeg('')}${f.event.replace('placeholder="e.g.', 'placeholder="Event, e.g.')}${amPick('p2', 'Opponent', mine, 'Opponent: select a player')}
        <div class="am-when">${f.date}${f.time}</div><div class="pf-field"><span>Location</span>${venuePick('venue', '', 'Venue, e.g. Meadowridge, court 2')}</div><div class="am-balls" hidden>${f.balls.replace('>Not sure yet<', '>Balls: not sure yet<')}</div></div>
        <p class="btns am-btns"><button type="button" class="linkish am-addb" data-am-balls>+ Balls</button><button class="btn" type="submit">Send to ${esc(first())}</button><button type="button" class="btn ghost" data-pl="am-shut">Cancel</button></p></form>`;
    }
    if (admin) return `<form class="am-form am-bare" novalidate data-ce-new><h4 class="pl-ch">Add a match</h4><div class="am-grid">
        ${typeSeg('', true)}${f.event.replace('placeholder="e.g.', 'placeholder="Event, e.g.')}${amPick('p1', 'Player 1', '', 'Player 1: select a player')}${amPick('p2', 'Player 2', '', 'Player 2: select a player')}
        <div class="am-when">${f.date}${f.time}</div><div class="pf-field"><span>Location</span>${venuePick('venue', '', 'Venue, e.g. Meadowridge, court 2')}</div>${ballsRow(balls, '')}</div>
        <p class="btns am-btns"><button class="btn" type="submit">Add the match</button><button type="button" class="btn ghost" data-ce-add="am-shut">Cancel</button></p></form>`;
    return `<form class="am-form" novalidate ${admin ? 'data-ce-new' : 'data-pl-form="add-match"'}>${admin ? '<h3>Add a match</h3>' : ''}<div class="am-grid">
        ${f.type}${f.event}${admin ? amPick('p1', 'Player 1') + amPick('p2', 'Player 2') : amPick('p2', 'Opponent', mine) + f.where()}${f.date}${f.time}${admin ? f.where() : ''}${f.balls}</div>
      <p class="am-note">${admin ? 'Both players' : 'Your opponent'} must be on the ladder, and the result counts on it. ${admin ? 'Already played? Pick the day, then enter the score.' : 'The Ladder Director approves the match before it goes on Fixtures. Already played? Pick the day, and enter the score once it’s approved.'}</p>
      <p class="btns"><button class="btn" type="submit">${admin ? 'Add the match' : 'Send for approval'}</button> <button type="button" class="btn ghost" data-${admin ? 'ce-add' : 'pl'}="am-shut">Cancel</button></p></form>`;
  }
  const amKey = v => { const q = String(v || '').replace(/\s+/g, ' ').trim().toLowerCase(); return q ? D.ladder.find(k => P(k).name.toLowerCase() === q) || '' : ''; };
  // What's in the form, or { error }: the first thing missing, top to bottom.
  function amRead(form) {
    const v = Object.fromEntries(new FormData(form)), one = n => form.querySelector(`[data-am-pick="${n}"]`);
    const m = { type: v.type, event: v.event.trim(), venue: v.venue.trim(), date: v.date, time: v.time, ballBrand: v.ballBrand || '', p1: one('p1') ? amKey(one('p1').value) : '', p2: amKey(one('p2').value) };
    const admin = !!one('p1');
    const error = !m.type ? 'Pick the type of match.' : !m.event && m.type !== 'ladder' ? 'Say which event it is.'
      : (admin && !m.p1) || !m.p2 ? 'Pick a player from the list: they must be on the ladder.'
      : admin && m.p1 === m.p2 ? 'Pick two different players.' : m.p2 === one('p2').dataset.not ? 'Pick who you’re playing.'
      : !admin && !m.venue ? 'Say where it is.' : !m.date ? 'Pick the date.' : m.date >= D.today && !m.time ? 'Pick the time.' : !m.venue ? 'Say where it is.' : '';
    return error ? { error } : m;
  }
  // The name boxes: typing narrows the list; tap one, or the arrow keys and Enter.
  const amList = (inp, all) => {
    const ul = inp.closest('.pick').querySelector('.pick-list'), q = all ? '' : inp.value.trim().toLowerCase(), now = amKey(inp.value);
    const hit = D.ladder.filter(k => k !== inp.dataset.not && P(k).name.toLowerCase().includes(q));
    ul.innerHTML = hit.length ? hit.map((k, i) => `<li role="option" id="${ul.id}-${i}" data-am-k="${esc(k)}" aria-selected="${k === now}"><span class="pick-rank">#${P(k).rank}</span><span class="pick-name">${esc(P(k).name)}</span></li>`).join('') : '<li class="pick-none">Not on the ladder</li>';
    ul.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
    inp.removeAttribute('aria-activedescendant');
  };
  const amHide = but => document.querySelectorAll('[data-am-pick]').forEach(i => {
    if (i === but) return;
    i.closest('.pick').querySelector('.pick-list').hidden = true;
    i.setAttribute('aria-expanded', 'false');
    i.removeAttribute('aria-activedescendant');
  });
  const amSet = li => { const inp = li.closest('.pick').querySelector('input'); inp.value = P(li.dataset.amK).name; amHide(); if (inp.dataset.typing) inp.blur(); };
  document.addEventListener('input', e => { if (e.target.matches('[data-am-pick]')) amList(e.target); });
  // The Ladder Director's Add a match: a ladder challenge has a challenger and a defender, not players 1 and 2.
  document.addEventListener('change', e => {
    if (!e.target.matches('.am-form [name=type]')) return;
    const f = e.target.closest('form'), lad = e.target.value === 'ladder';
    [['p1', 'Challenger', 'Player 1'], ['p2', 'Defender', 'Player 2']].forEach(([n, a, b]) => { const l = f.querySelector(`#am-${n}-l`), i = f.querySelector(`#am-${n}`); if (l && f.querySelector('#am-p1')) { l.textContent = lad ? a : b; i.placeholder = `${lad ? a : b}: select a player`; } });
  });
  // + Balls on a player's external game: the balls box comes out.
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-am-balls]');
    if (!b) return;
    const box = b.closest('form').querySelector('.am-balls');
    box.hidden = false;
    b.remove();
    box.querySelector('select').focus();
  });
  document.addEventListener('focusin', e => { const on = e.target.matches('[data-am-pick]'); if (on) amList(e.target, true); if (!e.target.closest('.pick-list')) amHide(on ? e.target : null); });
  document.addEventListener('mousedown', e => { if (e.target.closest('[data-am-k], [data-am-toggle]')) e.preventDefault(); }); // keep the typing where it is
  document.addEventListener('click', e => {
    const li = e.target.closest('[data-am-k]'), t = e.target.closest('[data-am-toggle]');
    if (li) { amSet(li); return; }
    if (t) { const inp = t.parentNode.querySelector('input'), open = inp.getAttribute('aria-expanded') === 'true'; if (open) amHide(); else { amHide(inp); amList(inp, true); } return; } // no focus: no keyboard until he taps the box
    if (e.target.matches('[data-am-pick]')) { if (e.target.getAttribute('aria-expanded') !== 'true') amList(e.target, true); return; }
    if (!e.target.closest('.pick-list')) amHide();
  });
  document.addEventListener('keydown', e => {
    const inp = e.target;
    if (!inp.matches || !inp.matches('[data-am-pick]')) return;
    const ul = inp.closest('.pick').querySelector('.pick-list');
    if (e.key === 'Escape') { if (!ul.hidden) { e.preventDefault(); amHide(); } return; }
    if (e.key === 'Enter' && !ul.hidden) {
      const li = ul.querySelector('.active') || (ul.querySelectorAll('[data-am-k]').length === 1 && ul.querySelector('[data-am-k]'));
      e.preventDefault();
      if (li) amSet(li);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (ul.hidden) { amList(inp, true); return; }
    const all = [...ul.querySelectorAll('[data-am-k]')], at = all.findIndex(x => x.classList.contains('active'));
    if (!all.length) return;
    const to = all[(at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + all.length) % all.length];
    if (at >= 0) all[at].classList.remove('active');
    to.classList.add('active');
    to.scrollIntoView({ block: 'nearest' });
    inp.setAttribute('aria-activedescendant', to.id);
  });

  function playSection(box, d, code, flash) {
    const play = d.play;
    venueSet(play);
    // Without online challenges, the page only has the player's scheduled matches, for their results.
    const off = play.mode === 'off';
    const mine = play.mine;
    // Suggestions read the public ladder.
    // Everyone he can challenge, best pick first, then anyone locked for now (and when they open up).
    const sugg = off || D.startsOn ? [] : Ladder.suggest(D, play.me, { limit: 99 });
    const above = P(play.me).rank > 1 ? D.ladder[P(play.me).rank - 2] : '';
    const blocked = !sugg.length && above ? canChallenge(play.me, above).why : '';
    // Nobody gets a second challenge button for someone they're already playing or arranging with.
    const openWith = new Set(mine.filter(c => !c.kind).map(c => (c.you === 'challenger' ? c.defender : c.challenger)));
    // (Someone without his link can't answer on the site: the same form, but it goes to the Ladder Director on WhatsApp.)
    // Each match in one of three groups: his move, booked, and theirs (the other player's or the Ladder Director's),
    // soonest first.
    const groups = { you: [], booked: [], theirs: [] };
    for (const c of mine) { const m = moveOf(c); groups[groupOf(c, m)].push({ c, m }); }
    const soon = x => x.c.matchDate || x.c.deadline || '9';
    for (const g of Object.values(groups)) g.sort((a, b) => soon(a).localeCompare(soon(b)));
    // Each group is its own section, under a small plain heading with a count.
    const group = (g, title, list) => list.length ? `<section class="sx sx-${g}"><h3 class="sx-h">${title}</h3><ul class="mv-list">${list.map(x => matchBanner(x.c, x.m, play)).join('')}</ul></section>` : '';
    // A row each: rank and name, and on the right how many places a win is worth and the Challenge button (someone
    // locked for now: the day he opens up instead, with why in its title). Under the name, how good a pick he is (dots)
    // and how quickly he replies (on its own: not part of the pick). Tapping the row shows his recent results.
    const dots = (n, word) => `<span class="fit-dots" role="img" aria-label="${esc(word)}" title="${esc(word)}">${[1, 2, 3].map(i => `<i${i > n ? ' class="off"' : ''}></i>`).join('')}</span>`;
    const recent = k => {
      const ms = (D.matches || []).filter(x => x.w === k || x.l === k).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
      return `${ms.length ? ms.map(x => {
        const won = x.w === k;
        return `<span class="pr-row"><span class="pr-d">${esc(shortDate(x.date))}</span><span class="pr-wl ${won ? 'pr-win' : 'pr-loss'}">${won ? 'W' : 'L'}</span><span class="pr-o">${esc(P(won ? x.l : x.w).name)}</span><span class="pr-sc">${esc(x.score || (x.forfeit ? 'Forfeit' : ''))}</span></span>`;
      }).join('') : '<span class="pr-none">No results yet</span>'}<a class="pr-full" href="#/p/${esc(k)}">Full profile ›</a>`;
    };
    const recRow = s => {
      const k = s.key, o = P(k), climb = P(play.me).rank - o.rank, wa = play.linked && !play.linked.includes(k);
      const gain = s.title ? 'Title' : s.placement ? 'Placement' : `▲${climb}`;
      const act = s.opens ? `<span class="from" title="${esc(isoText(s.lock))}">From ${shortDate(s.opens)}</span>`
        : openWith.has(k) ? '<span class="from">Open</span>'
        : `<button type="button" class="btn small-btn pick-go" data-pl="challenge" data-opp="${esc(k)}" aria-label="Challenge ${esc(o.name)}${wa ? ' (via the Ladder Director)' : ''}" title="${wa ? 'Challenge: not on the site yet, so it goes via the Ladder Director' : 'Challenge'}"${wa ? ' data-wa="1"' : ''}>${wa ? WA_ICON : ''}Challenge</button>`;
      // Just his name (and when he can be challenged, if not yet); a tap opens the rest: how good a pick he is, how
      // quickly he replies, the places to gain, the Challenge button and his recent results.
      const btn = act.startsWith('<button') ? act : '';
      return `<li class="rec pickrow${s.opens ? ' lock' : ''}" data-pl-row><span class="n"><em>#${o.rank}</em><span class="pl">${esc(o.name)}${courtMark(k)}</span>${badge(o.club)}</span>
        ${btn ? '' : act}<span class="pk-chev" aria-hidden="true"></span>
        <span class="pick-res" hidden><span class="pk-top"><span class="fit">${dots(s.dots, s.word)}<a class="rp sm t-${s.reply.tone}" href="#/p/${esc(k)}" title="Responsiveness">${s.reply.word}</a></span>
          <span class="gain">${gain}</span>${btn}</span>${recent(k)}</span></li>`;
    };
    const free = sugg.filter(x => !x.opens).length;
    const ext = play.canWrite && !off;
    // While he fills in a challenge, the other players fold away (styles.css), and All players brings them back.
    const recs = off ? '' : `<h3 class="sx-h mk-t">Make a challenge</h3><section class="mk" data-mk="lad"><button type="button" class="mk-back" data-pl="mk-back"><svg viewBox="0 0 8 12" aria-hidden="true"><path d="M6.5 1 1.5 6l5 5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>All players</button>
      ${ext ? `<div class="mk-sw" role="group" aria-label="What kind"><button type="button" data-pl="mk" data-to="lad" aria-pressed="true">Ladder challenge</button><button type="button" data-pl="mk" data-to="ext" aria-pressed="false">External match</button></div>` : ''}
      <div class="mk-pane" data-pane="lad">${sugg.length ? `${free ? '' : '<p class="small muted">Nobody you can challenge today. These are the first you can, and when.</p>'}<ul class="recs picks">${sugg.map(recRow).join('')}</ul>`
        : `<p class="empty">${D.startsOn ? 'Challenges open when the ladder starts.' : blocked ? `Nobody to suggest just now: ${esc(isoText(blocked))}.` : 'Nobody you can challenge just now.'}</p>`}</div>
      ${ext ? `<div class="mk-pane" data-pane="ext" data-am hidden>${amForm({ me: play.me, balls: play.balls })}</div>` : ''}</section>`;
    box.innerHTML = `${flash ? `<div class="pl-flash" role="status"><p>${esc(String(flash.said || '').replace(/\.\./g, '.'))}</p>${flash.whatsapp ? `<p class="btns"><a class="btn small-btn" target="_blank" rel="noopener" href="${esc(flash.whatsapp)}">Tell ${esc(flash.to || 'them')} on WhatsApp</a>${flash.also && flash.also.whatsapp ? ` <a class="btn ghost small-btn" target="_blank" rel="noopener" href="${esc(flash.also.whatsapp)}">Tell ${esc(flash.also.to || 'them')} on WhatsApp</a>` : ''}</p>` : ''}</div>` : ''}
      ${!play.canWrite ? '<div class="banner frozen">The site can’t write to the ladder sheet just now, so nothing here can be saved.</div>' : ''}
      ${(play.ended || []).map(endedNote).join('')}
      ${off || D.startsOn ? '' : weekStrip(play.me)}
      ${group('you', 'Your move', groups.you)}${group('booked', 'Booked', groups.booked)}${group('theirs', 'Waiting on them', groups.theirs)}
      ${mine.length || !off ? '' : `<p class="empty">No matches scheduled. Once the Ladder Director has one of yours in the fixtures, you'll enter its result here.</p>`}
      ${recs}
      ${play.canWrite && off ? `<section class="am-sec"><div data-am>${amBar()}</div></section>` : ''}
      <p class="pf-error" id="pl-error" hidden></p>`;
    moveCount(play);
    // An error shows under the button that caused it (else at the bottom), so it's seen where the player is looking.
    const showErr = (t, near) => {
      const el = $('#pl-error');
      if (near) near.after(el);
      el.textContent = t; el.hidden = !t;
      if (t) el.scrollIntoView({ block: 'nearest' });
    };
    const closeChallenge = f => {
      const b = box.querySelector(`[data-pl="challenge"][data-opp="${CSS.escape(f.dataset.opp)}"]`);
      if (b) b.hidden = false;
      const err = $('#pl-error');
      const holder = f.closest('.rec-form') || f;
      const card = holder.closest('.pickrow');
      if (card) card.classList.remove('cf-on');
      if (f.contains(err)) { err.hidden = true; holder.after(err); }
      holder.remove();
    };
    const act = async (action, payload, btn) => {
      showErr('');
      const was = btn && btn.textContent;
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      try {
        const res = await fetch(`/api/me/${encodeURIComponent(code)}/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error);
        if (action === 'challenge' || action === 'whatsapp-challenge') tapped('ch-sent');
        await load(true); // the public ladder and fixtures change too: the week strip and suggestions read them
        if (meCache && meCache.code === code) { meCache.d = { ...meCache.d, play: out.play }; meCache.at = Date.now(); }
        // Nothing to say (a court booked: the card shows it): no message at the top, and the page stays put.
        const flash = out.said || out.whatsapp ? out : null;
        playSection(box, { ...d, play: out.play }, code, flash);
        // Notifications, offered once they've sent or answered a challenge, and kept there as they tell them on WhatsApp.
        const c = payload.id && play.mine.find(y => String(y.id) === String(payload.id)), them = k => (P(k).name || 'they').split(/\s+/)[0];
        const other = c ? them(c.you === 'defender' ? c.challenger : c.defender) : '';
        if (action === 'challenge') ntAsk = { sent: true, id: (out.play.mine.find(y => y.defender === payload.opponent) || {}).id, what: `when ${them(payload.opponent)} picks a time` };
        else if (action === 'offer') ntAsk = { id: payload.id, what: `when ${other} picks a time` };
        else if (['accept', 'put-time'].includes(action)) ntAsk = { id: payload.id, title: 'Know if anything changes', what: `if ${other} moves or cancels the match, or enters the result` };
        else if (action !== 'tell') ntAsk = null;
        ntOffer(box, d, code);
        if (flash) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // A new challenge opens at Let him know, and stays open as he goes through it.
        const made = action === 'challenge' ? out.play.mine.find(x => x.tell && x.defender === payload.opponent) : action === 'tell' ? { id: payload.id } : null;
        const card = made && box.querySelector(`.mv-card[data-id="${made.id}"] details`);
        if (card) { card.open = true; card.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      } catch (err) {
        showErr(err instanceof TypeError ? "That didn't go through: check your connection and try again." : err.message || "That didn't work. Try again.", btn && (btn.closest('p') || btn));
        if (btn) { btn.disabled = false; btn.textContent = was; }
      }
    };
    box.onclick = e => {
      // A booked match's Move and Cancel (and, under Cancel, who can't play): each opens its pane and shuts the others.
      const bk = e.target.closest('[data-bk]');
      if (bk) {
        const det = bk.closest('.mx-det'), want = bk.dataset.bk, pane = n => det.querySelector(`.bk-pane[data-pane="${n}"]`);
        const opening = !(pane(want) || {}).open;
        det.querySelectorAll('.bk-pane').forEach(p => { p.open = false; });
        if (want.startsWith('cx-')) { pane('cx').open = true; if (opening) pane(want).open = true; }
        else if (opening && pane(want)) pane(want).open = true;
        det.querySelectorAll('[data-bk]').forEach(x => x.classList.toggle('on', !!(pane(x.dataset.bk) || {}).open));
        return;
      }
      const b = e.target.closest('[data-pl]');
      if (!b) {
        // A tap anywhere on a player in Make a challenge (his name isn’t a link: Full profile is, once open): his card opens.
        const row = e.target.closest('[data-pl-row]');
        if (row && !e.target.closest('a, button, form, .pick-res')) {
          const res = row.querySelector('.pick-res');
          res.hidden = !res.hidden;
          row.classList.toggle('open', !res.hidden);
        }
        return;
      }
      const a = b.dataset.pl;
      if (a === 'tell') {
        act('tell', { id: b.dataset.id, how: b.dataset.how }, b.tagName === 'BUTTON' ? b : null);
        return;
      }
      if (a === 'open') {
        // A match that's his move: its button opens the card at what to do.
        const det = b.closest('.mv-card').querySelector('details');
        det.open = true;
        const go = det.querySelector('.mx-det form input:not([type=hidden]), .mx-det form select, .mx-det .pl-ask button, .mx-det form button');
        if (go) calmFocus(go);
        det.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (a === 'mk' || (a === 'am-shut' && b.closest('.mk'))) {
        // The switch: a ladder challenge or an external match, in the same place. Cancel on the form goes back.
        const mk = b.closest('.mk'), to = a === 'mk' ? b.dataset.to : 'lad', err = $('#pl-error');
        if (mk.contains(err)) { err.hidden = true; mk.after(err); }
        mk.dataset.mk = to;
        mk.querySelectorAll('.mk-sw button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.to === to)));
        mk.querySelectorAll('.mk-pane').forEach(x => { x.hidden = x.dataset.pane !== to; });
        if (a === 'am-shut') mk.querySelector('[data-pane="ext"]').innerHTML = amForm({ me: play.me, balls: play.balls });
        return;
      }
      if (a === 'am-open' || a === 'am-shut') {
        const at = b.closest('[data-am]'), err = $('#pl-error');
        if (at.contains(err)) { err.hidden = true; at.after(err); }
        at.innerHTML = a === 'am-open' ? amForm({ me: play.me, balls: play.balls }) : amBar();
        calmFocus(a === 'am-open' ? at.querySelector('.am-type input') : at.querySelector('button'));
        if (a === 'am-open') at.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      if (a === 'challenge') {
        // The times form opens in place; sending it makes the challenge.
        tapped('ch-open');
        box.querySelectorAll('[data-pl-form="challenge"]').forEach(closeChallenge);
        b.hidden = true;
        const row = b.closest('.rec');
        let f;
        const res = row && row.querySelector('.pick-res');
        if (res) { res.insertAdjacentHTML('beforeend', `<div class="rec-form in-card">${challengeForm(b.dataset.opp, play, !!b.dataset.wa)}</div>`); row.classList.add('cf-on'); f = res.lastElementChild.firstElementChild; }
        else if (row) { row.insertAdjacentHTML('afterend', `<li class="rec-form">${challengeForm(b.dataset.opp, play, !!b.dataset.wa)}</li>`); f = row.nextElementSibling.firstElementChild; }
        else { const at = b.closest('p') || b; at.insertAdjacentHTML('afterend', challengeForm(b.dataset.opp, play, !!b.dataset.wa)); f = at.nextElementSibling; }
        // The other players fold away, so the panel's top is where the form starts.
        const mk = f.closest('.mk');
        (mk || f).scrollIntoView({ behavior: 'smooth', block: mk ? 'start' : 'nearest' });
        calmFocus(f.querySelector('input'));
      } else if (a === 'mk-back') {
        box.querySelectorAll('[data-pl-form="challenge"]').forEach(closeChallenge);
        b.closest('.mk').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else if (a === 'cancel') {
        closeChallenge(b.closest('form'));
      } else if (a === 'withdraw') {
        if (confirm('Withdraw this challenge? It will be marked Cancelled.')) act('withdraw', { id: b.dataset.id }, b);
      } else if (a === 'confirm') {
        const ask = b.closest('.pl-ask'), pick = n => (ask && ask.querySelector(`[name=${n}]`) || {}).value || '';
        const jp = ask && ask.querySelector('.jp'), jump = jp ? (jp.querySelector('input:checked') || {}).value || '' : '';
        if (jp && !jump) { showErr('Choose how far up you go.', b.closest('p')); return; }
        if (confirm('Confirm this result? It goes into the sheet and the ladder updates.')) act('confirm', { id: b.dataset.id, ballBrand: pick('ballBrand'), ballState: pick('ballState'), jump }, b);
      } else if (a === 'remove-match') {
        if (confirm('Remove this match? It goes for both of you.')) act('remove-match', { id: b.dataset.id }, b);
      } else if (a === 'cancel-undo') {
        act('cancel-undo', { id: b.dataset.id }, b);
      } else if (a === 'move-keep') {
        act('move-keep', { id: b.dataset.id }, b);
      } else if (a === 'dispute') {
        const why = prompt(`What's wrong with it? The Ladder Director will see this.`);
        if (why !== null) act('dispute', { id: b.dataset.id, why }, b);
      }
    };
    box.onsubmit = e => {
      const f = e.target.closest('[data-pl-form]');
      if (!f) return;
      e.preventDefault();
      const v = new FormData(f), id = f.dataset.id, btn = f.querySelector('button[type=submit]');
      const kind = f.dataset.plForm;
      if (kind === 'add-match') {
        const m = amRead(f);
        if (m.error) { showErr(m.error, btn.closest('p')); return; }
        act('add-match', { ...m, opponent: m.p2 }, btn);
      } else if (kind === 'offer' || kind === 'challenge') {
        const slots = [0, 1, 2].map(i => ({ date: v.get(`date${i}`), time: v.get(`time${i}`), venue: String(v.get(`venue${i}`) || '').trim() })).filter(s => s.date || s.time);
        // A venue left blank on a later time is the same as the one above it.
        slots.forEach((s, i) => { if (!s.venue && i) s.venue = slots[i - 1].venue; });
        if (kind === 'challenge' && f.dataset.wa) {
          if (slots.some(s => !s.date)) { showErr('Each time needs a day.', btn.closest('p')); return; }
          // WhatsApp opens now (a phone only allows it straight from the tap); the sheet gets its row alongside.
          window.open(challengeWA(play, f.dataset.opp, slots, v.get('format') || ''), '_blank', 'noopener');
          act('whatsapp-challenge', { opponent: f.dataset.opp, slots, format: v.get('format') || '' }, btn);
        } else if (kind === 'challenge') act('challenge', { opponent: f.dataset.opp, slots, format: v.get('format') || '' }, btn);
        else act('offer', { id, slots, format: v.get('format') || '' }, btn);
      } else if (kind === 'move') {
        const slots = [0, 1, 2].map(i => ({ date: v.get(`date${i}`), time: v.get(`time${i}`), venue: String(v.get(`venue${i}`) || '').trim() })).filter(s => s.date || s.time);
        slots.forEach((s, i) => { if (!s.venue && i) s.venue = slots[i - 1].venue; });
        act('move', { id, slots, why: v.get('why') || '' }, btn);
      } else if (kind === 'end') {
        const dec = f.dataset.how === 'decline';
        const after = dec && f.dataset.until ? ` ${f.dataset.until}` : '';
        if (confirm(dec ? `Refuse this challenge?${after}` : 'Withdraw this challenge? There’s no penalty.')) act(f.dataset.how, { id, why: v.get('why') || '', note: v.get('note') || '' }, btn);
      } else if (kind === 'cancel-match') {
        if (!v.get('why')) { showErr('Pick why you’re cancelling.', btn.closest('p')); return; }
        if (confirm(`Cancel this match? The Ladder Director rules on it, and it’s normally a forfeit: ${f.dataset.cost}`)) act('cancel-match', { id, why: v.get('why'), note: v.get('note') || '' }, btn);
      } else if (kind === 'move-pick') {
        if (v.get('slot') === null) { showErr('Pick one of the times.', btn.closest('p')); return; }
        act('move-pick', { id, slot: +v.get('slot') }, btn);
      } else if (kind === 'put-time') {
        if (!v.get('date') || !v.get('time')) { showErr('Put in the day and the time.', btn.closest('p')); return; }
        if (!v.get('agreed')) { showErr('Tick the box to say they agreed to this on WhatsApp.', btn.closest('p')); return; }
        act('put-time', { id, slot: { date: v.get('date'), time: v.get('time'), venue: String(v.get('venue') || '').trim() }, format: v.get('format') || '', agreed: true }, btn);
      } else if (kind === 'court') {
        if (!String(v.get('club') || '').trim()) { showErr('Put in the club.', f); return; }
        if (!/^\s*\d{1,2}[a-z]?\s*$/i.test(v.get('court') || '')) { showErr('Put in the court number.', f); return; }
        act('court', { id, club: v.get('club'), court: v.get('court') }, btn);
      } else if (kind === 'accept') {
        if (v.get('slot') === null) { showErr('Pick one of the times.', btn.closest('p')); return; }
        act('accept', { id, slot: +v.get('slot') }, btn);
      } else if (kind === 'report') {
        if (!v.get('score')) { showErr('Fill in the score.', btn.closest('p')); return; }
        if (!v.get('winner')) { showErr('Pick who won.', btn.closest('p')); return; }
        if (f.querySelector('.jp') && !v.get('jump')) { showErr('Choose how far up you go.', btn.closest('p')); return; }
        act('report', { id, jump: v.get('jump') || '', winner: v.get('winner'), score: v.get('score'), date: v.get('date'), ballBrand: v.get('ballBrand'), ballState: v.get('ballState') }, btn);
      }
    };
  }

  // On the Director's admin page: profiles waiting for approval, and the players' link buttons.
  async function profileAdmin(box, k, count = () => {}) {
    const res = await fetch('/api/admin/profiles', { headers: { 'x-admin-key': k } });
    if (!res.ok) { box.innerHTML = '<p class="empty">Profiles aren\'t switched on for this site.</p>'; return; }
    const d = await res.json();
    count(d.waiting.length);
    const label = Object.fromEntries(d.fields.map(f => [f.key, f.label]));
    const diff = w => {
      const keys = d.fields.map(f => f.key).filter(key => (w.pending[key] || '') !== ((w.live || {})[key] || ''));
      return keys.length ? `<dl class="pf-diff">${keys.map(key => `<div><dt>${esc(label[key])}</dt><dd>${w.pending[key] ? esc(w.pending[key]) : '<i>(removed)</i>'}${w.live && w.live[key] ? `<s>${esc(w.live[key])}</s>` : ''}</dd></div>`).join('')}</dl>` : '<p class="muted">No changes to the answers.</p>';
    };
    const status = p => [p.hasProfile ? 'profile up' : p.hasLink ? 'link sent' : 'no link yet', !p.phone && d.players.some(x => x.phone) ? 'no number: you pick the chat' : ''].filter(Boolean).join(' · ');
    box.innerHTML = `<details class="pl-sec" id="pl-waiting"${d.waiting.length ? ' open' : ''}><summary><span class="pl-t">Profiles to approve</span><span class="pl-n" title="Waiting for you">${d.waiting.length || ''}</span></summary><div class="pl-body">
      ${d.waiting.length ? `<ul class="pf-waiting">${d.waiting.map(w => `<li data-key="${esc(w.key)}">
        <div class="pf-who"><b>${esc(w.name)}</b> <span class="muted">sent ${stamp(w.pending.submitted)}</span></div>
        ${w.pending.photo !== ((w.live || {}).photo || '') ? (w.pending.photo ? `<img class="pf-check-photo" data-photo="${esc(w.pending.photo)}" alt="New photo">` : '<p class="muted">Photo removed.</p>') : ''}
        ${diff(w)}
        <p><button class="btn small-btn" type="button" data-approve="${esc(w.key)}">Approve</button> <button class="btn ghost small-btn" type="button" data-reject="${esc(w.key)}">Reject</button></p>
      </li>`).join('')}</ul>` : '<p class="pl-none">–</p>'}
      </div></details>
      <details class="pl-sec" id="pl-links"><summary><span class="pl-t">Profile links</span><span class="pl-n soft" title="No link sent yet">${d.players.filter(p => !p.hasLink).length || ''}</span></summary><div class="pl-body">
        <ul class="pf-links pf-one"><li>
          <select id="pf-who" aria-label="Player">${d.players.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select>
          <button type="button" class="btn ghost small-btn" id="pf-send"></button>
          <span class="muted pf-status"></span>
        </li></ul>
      </div></details>`;
    // The one Send button follows the player picked (the click itself is handled for the whole site, below).
    const who = box.querySelector('#pf-who'), send = box.querySelector('#pf-send');
    const pickWho = () => {
      const p = d.players[+who.value];
      if (!p) return;
      Object.assign(send.dataset, { sendLink: p.key, name: p.name });
      if (p.hasLink) send.dataset.hasLink = '1'; else delete send.dataset.hasLink;
      send.textContent = p.hasLink ? 'Send a new link' : 'Send link';
      send.disabled = false;
      box.querySelector('.pf-status').textContent = status(p);
    };
    if (who) { who.addEventListener('change', pickWho); send.addEventListener('click', () => { const p = d.players[+who.value]; if (p) setTimeout(() => { p.hasLink = true; const c = box.querySelector('#pl-links .pl-n'); if (c) c.textContent = d.players.filter(x => !x.hasLink).length || ''; }, 0); }); pickWho(); }
    // Photos waiting for approval aren't public: fetch them with the key.
    for (const img of box.querySelectorAll('[data-photo]')) {
      fetch(`/photos/${img.dataset.photo}`, { headers: { 'x-admin-key': k } }).then(r => r.ok ? r.blob() : null).then(b => { if (b) img.src = URL.createObjectURL(b); });
    }
    box.onclick = async e => {
      const b = e.target.closest('[data-approve],[data-reject]');
      if (!b) return;
      const key = b.dataset.approve || b.dataset.reject, act = b.dataset.approve ? 'approve' : 'reject';
      b.disabled = true;
      const r2 = await fetch(`/api/admin/profiles/${encodeURIComponent(key)}/${act}`, { method: 'POST', headers: { 'x-admin-key': k } });
      if (r2.ok) { await profileAdmin(box, k, count); load(); } else { b.disabled = false; alert('That didn\'t work'); }
    };
  }


  // A tab left open keeps the code it was opened with. When it comes back into view (and every half hour
  // while it's open), ask which version is live; if it's newer, reload, but only from the top of the page: someone
  // reading further down keeps his place, and gets the new version with the next page he opens. If something has
  // been typed on the page, or the live score pad is open, offer a Reload button instead so nothing is lost.
  (() => {
    const mine = (document.querySelector('meta[name=build]') || {}).content;
    if (!mine || mine.includes('{{')) return;
    let typed = false, asked = 0, offered = false;
    document.addEventListener('input', () => { typed = true; }, true);
    addEventListener('hashchange', () => { typed = false; });
    const check = async () => {
      if (offered || Date.now() - asked < 60000) return;
      asked = Date.now();
      try {
        const { build } = await (await fetch('/api/version', { cache: 'no-store' })).json();
        if (!build || build === mine) return;
        updateReady = true;
        if (!typed && !document.querySelector('.lc-form')) { if (window.scrollY < 40) location.reload(); return; }
        offered = true;
        const bar = document.createElement('div');
        bar.className = 'new-version';
        bar.innerHTML = 'The site has been updated. <button type="button">Reload</button>';
        bar.querySelector('button').onclick = () => location.reload();
        document.body.append(bar);
      } catch { /* ask again next time */ }
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    addEventListener('pageshow', e => { if (e.persisted) check(); });
    addEventListener('focus', check);
    setInterval(() => { if (document.visibilityState === 'visible') check(); }, 30 * 60000);
  })();

  // Every dropdown opens the site's own list, not the phone's or browser's: the menu stays a real <select> (its
  // look, its value, the code that reads it, the keyboard), but taps pass through it (CSS) to here, and Enter,
  // Space or Alt+Down open this list in place of the system one.
  (() => {
    let pop = null, sel = null;
    const close = (back = true) => {
      if (!pop) return;
      pop.remove(); pop = null;
      if (sel && back) sel.focus({ preventScroll: true });
      sel = null;
    };
    const pick = (s, i) => {
      if (s.selectedIndex !== i) {
        s.selectedIndex = i;
        s.dispatchEvent(new Event('input', { bubbles: true }));
        s.dispatchEvent(new Event('change', { bubbles: true }));
      }
      close();
    };
    const open = s => {
      close(false);
      if (s.disabled || !s.options.length) return;
      sel = s;
      pop = document.createElement('div');
      pop.className = 'sel-pop';
      pop.setAttribute('role', 'listbox');
      pop.innerHTML = [...s.options].map((o, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${o.selected}"${o.disabled ? ' disabled' : ''}${o.hidden ? ' hidden' : ''}>${esc(o.label || o.textContent)}</button>`).join('');
      document.body.appendChild(pop);
      const r = s.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const w = Math.min(Math.max(r.width, 160), vw - 16);
      pop.style.width = `${w}px`;
      pop.style.left = `${Math.max(8, Math.min(r.left, vw - w - 8))}px`;
      const below = vh - r.bottom - 8, above = r.top - 8, h = Math.min(pop.scrollHeight, 320);
      if (below >= h || below >= above) { pop.style.top = `${r.bottom + 4}px`; pop.style.maxHeight = `${Math.max(below - 4, 120)}px`; }
      else { pop.style.bottom = `${vh - r.top + 4}px`; pop.style.maxHeight = `${above - 4}px`; }
      const cur = pop.querySelector('[aria-selected="true"]') || pop.querySelector('button:not([disabled])');
      if (cur) { cur.scrollIntoView({ block: 'center' }); cur.focus({ preventScroll: true }); }
    };
    // A tap lands on whatever is under the menu (it lets taps through): find the menu at that spot.
    const menuAt = e => {
      for (let el = e.target, up = 0; el && el !== document && up < 4; el = el.parentElement, up++) {
        for (const s of el.querySelectorAll ? el.querySelectorAll('select:not([multiple])') : []) {
          const r = s.getBoundingClientRect();
          if (r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return s;
        }
      }
      return null;
    };
    document.addEventListener('click', e => {
      if (pop && pop.contains(e.target)) {
        const b = e.target.closest('button[data-i]');
        if (b && !b.disabled) pick(sel, +b.dataset.i);
        return;
      }
      if (pop) { close(false); e.preventDefault(); e.stopPropagation(); return; } // a tap outside only closes it
      const s = menuAt(e);
      if (!s) return;
      e.preventDefault(); e.stopPropagation();
      open(s);
    }, true);
    document.addEventListener('keydown', e => {
      if (pop) {
        const items = [...pop.querySelectorAll('button:not([disabled]):not([hidden])')], at = items.indexOf(document.activeElement);
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) n.focus(); }
        else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const n = items[e.key === 'Home' ? 0 : items.length - 1]; if (n) n.focus(); }
        return;
      }
      const s = e.target;
      if (!(s instanceof HTMLSelectElement) || s.multiple) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) { e.preventDefault(); open(s); }
    }, true);
    // The page moving or resizing leaves the list behind it: close it (a scroll inside the list is fine).
    window.addEventListener('scroll', e => { if (pop && !pop.contains(e.target)) close(false); }, true);
    window.addEventListener('resize', () => close(false));
    window.addEventListener('hashchange', () => close(false));
  })();

  load();
})();
