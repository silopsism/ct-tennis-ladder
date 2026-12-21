// Visitors to the site, for the site admin's Traffic tab on the admin page (#/admin/traffic, on the owner key). No cookies and nothing personal is kept:
//   - each page someone opens is counted by day (the browser says which page, after the # in the address);
//   - a visitor is told apart only within one day, by a scrambled mix of their internet address and browser with a
//     random salt that's thrown away at midnight, so nobody can be followed from one day to the next;
//   - for players, only the days they open their own ladder page (their private link) are kept: first, last, how many;
//   - a phone or computer that has a player's link says so (it asks for his "My ladder page" count), so within the
//     day his phone and his computer count as one visitor. Which player a visitor was is forgotten at midnight too.
//   - visitors, page views, pages, profiles and videos are also split into players (a phone or computer with a
//     player's link; the browser says it has one, never which) and others (the public, and players on a device
//     without their link), in `k` of each day and hour;
//   - for each player, how many pages he has opened on the site in all (on a device with his link).
//   - what was opened inside a page (a Stats table, a Rules section, a shared result), and switching between them,
//     which is not another page view; how many people opened each page (each once a day);
//   - visits (a page load and the pages opened after it): where each came from (the browser says: a player's link,
//     a share link and its kind, Google, typed in), its first page, whether it went on from there, how long the
//     site took to show, and the hour it began (Cape Town time);
//   - the buttons that matter tapped (each once a day per visitor), problems (the ladder couldn't load, gave up
//     before it showed) and the browser's own error messages, by page.
// Kept in traffic.json next to the profiles. The Director's and owner's own phones aren't counted (the page says so).
'use strict';
const fs = require('fs');
const crypto = require('crypto');

// The pages counted: the site's sections, a player's public profile (p) and a player's own page (me).
// my: the "My ladder page" address on a device without the player's link; missing: an address that isn't a page.
const PAGES = ['home', 'ladder', 'fixtures', 'results', 'stats', 'guide', 'news', 'rules', 'about', 'join', 'credits', 'feedback', 'p', 'me', 'rankings', 'my', 'missing'];
// Where a visit came from: a player's own link, a share link of each kind (result, Round-up, profile, match,
// invite), Google, another website, or typed in / a bookmark / a link without a share preview.
const FROM = ['link', 'result', 'roundup', 'profile', 'match', 'invite', 'google', 'site', 'typed'];
// The buttons counted, each once a day per visitor. inv-join: WhatsApp Fin or the Join form sent, on a visit that
// came by a player's invite (the server works that one out).
const TAPS = ['join-form', 'join-start', 'join-wa', 'join-sent', 'inv-join', 'ch-open', 'ch-sent', 'invite', 'share-result', 'share-profile', 'share-match', 'share-roundup', 'share-article', 'activate', 'feedback', 'react'];
// Problems: the ladder couldn't load (nothing to show), or they left before the first page showed.
const PROBS = ['load', 'gaveup'];
// Counted by the day only, not also by the hour.
const DAY_ONLY = new Set(['hr']);
// Maps of counts kept in each day's and hour's box (and each side's), added up as they are for a period.
//   subs: page/what was opened inside it · sw: switches inside a page · pp: people a page · sp: people a page/sub ·
//   vis: n visits, on (went on past the first page), pv (page views while visits were counted) · from · land: the
//   first page of a visit · landOn: of those, went on · taps · probs · speed: p|c (phone, computer) and f (under
//   2 s), m (2–5 s), s (slower) · hr: visits by the hour they began, Cape Town time.
const FLAT = ['subs', 'sw', 'pp', 'sp', 'vis', 'from', 'land', 'landOn', 'taps', 'probs', 'speed', 'hr'];
const SUB_RE = /^[a-z0-9-]{1,30}$/;
const KEEP_DAYS = 400;
// The how-to videos: each counted once a day per visitor for each step: opened its page, pressed play, got
// halfway, watched to the end.
const VIDEO_STEPS = ['open', 'play', 'half', 'end'];
// News articles and Round-ups: opened, and read to the end (the end of it in view, a while after it opened).
const ARTICLE_STEPS = ['open', 'end'];
// Pages, profiles and videos are also counted by the hour (UTC) for the last 48 hours, for "Last 24 hours".
const KEEP_HOURS = 48;
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python|node-fetch/i;

const kindBox = () => ({ views: 0, visitors: 0, phones: 0, pages: {}, profiles: {}, videos: {}, articles: {} });
const kindOf = (box, kind) => { box.k = box.k || {}; return box.k[kind] || (box.k[kind] = kindBox()); };
const bump = (o, key, n = 1) => { o[key] = (o[key] || 0) + n; if (!o[key]) delete o[key]; };
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// An error message as kept: one line, short, with links, long codes and long numbers taken out.
const cleanErr = m => String(m || '').replace(/\s+/g, ' ').replace(/https?:\/\/\S+/g, '(link)').replace(/[A-Za-z0-9_-]{24,}/g, '…').replace(/\d{7,}/g, '…').trim().slice(0, 160);

function makeStore(file, { saveAfterMs = 20000, now = () => new Date() } = {}) {
  let st = null;
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  st = st && typeof st === 'object' ? st : {};
  st.days = st.days || {};
  st.players = st.players || {};
  st.hours = st.hours || {};
  // When counting players and others apart began (days before it have no split).
  if (!st.kindsFrom) st.kindsFrom = now().toISOString().slice(0, 10);
  // When players' page views began to be kept by day (before it, only his total: from viewsFrom to here).
  if (!st.vdFrom) st.vdFrom = now().toISOString().slice(0, 10);
  // When visits, taps, problems and what's opened inside pages began to be counted.
  if (!st.v2From) st.v2From = now().toISOString().slice(0, 10);
  // When counting by the hour began (before it, "Last 24 hours" has nothing to show).
  if (!st.hoursFrom) st.hoursFrom = Object.keys(st.hours).sort()[0] || now().toISOString().slice(0, 13);
  let timer = null;
  const saveNow = () => {
    clearTimeout(timer); timer = null;
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Traffic:', e.message); }
  };
  const save = () => { if (!timer) { timer = setTimeout(saveNow, saveAfterMs); if (timer.unref) timer.unref(); } };
  const dayOf = day => {
    if (!st.days[day]) {
      st.days[day] = { views: 0, visitors: 0, phones: 0, pages: {}, profiles: {}, k: { p: kindBox(), o: kindBox() } };
      const old = addDays(day, -KEEP_DAYS);
      for (const d of Object.keys(st.days)) if (d < old) delete st.days[d];
    }
    return st.days[day];
  };
  // Today's salt and the scrambled visitors seen today (kept in the file so a restart doesn't count everyone twice).
  const todays = day => {
    if (!st.today || st.today.day !== day) st.today = { day, salt: crypto.randomBytes(16).toString('hex'), seen: [] };
    st.today.dev = st.today.dev || {}; // scrambled visitor → { phone, player }, for today only
    return st.today;
  };
  const hourKey = (ago = 0) => new Date(now().getTime() - ago * 3600e3).toISOString().slice(0, 13);
  const hourOf = () => {
    const k = hourKey();
    if (!st.hours[k]) {
      st.hours[k] = { pages: {}, profiles: {}, videos: {}, k: { p: kindBox(), o: kindBox() } };
      const old = hourKey(KEEP_HOURS);
      for (const x of Object.keys(st.hours)) if (x < old) delete st.hours[x];
    }
    return st.hours[k];
  };
  const scramble = (t, h) => crypto.createHash('sha256').update(`${t.salt}|${h.ip || ''}|${h.ua || ''}`).digest('hex').slice(0, 16);
  // Once a day for this key (a visitor and what they did): true the first time.
  const firstToday = (t, key) => {
    const o = t.once || (t.once = {});
    if (o[key]) return false;
    if ((t.onceN = (t.onceN || 0) + 1) > 60000) return false; // a flood
    o[key] = 1;
    return true;
  };
  // A count in the day's box and the hour's, and in each one's players' or others' side. A device counted with the
  // others keeps a note of it, so it can move to the players' side if it turns out to be one (link()).
  const count = (day, kind, v, field, key, n = 1) => {
    const d = dayOf(day), boxes = [d, kindOf(d, kind)];
    if (!DAY_ONLY.has(field)) { const hr = hourOf(); boxes.push(hr, kindOf(hr, kind)); }
    for (const b of boxes) bump(b[field] || (b[field] = {}), key, n);
    if (v && kind === 'o') { const mv = v.mv || (v.mv = {}), f = mv[field] || (mv[field] = {}); f[key] = (f[key] || 0) + n; }
  };
  // Cape Town's hour now (it keeps no summer time: UTC+2 all year).
  const ctHour = () => String(new Date(now().getTime() + 2 * 3600e3).getUTCHours());
  // How far a visitor got with a video or an article: each step once per visitor a day, in `field` of the day's
  // and hour's boxes, and of the players' or others' side.
  const steps = (day, h, id, step, field, STEPS, idRe) => {
    if (!idRe.test(id || '') || !STEPS.includes(step) || BOTS.test(h.ua || '')) return false;
    const t = todays(day), seen = t.vids || (t.vids = []), who = scramble(t, h);
    const k = field === 'videos' ? `${who}|${id}|${step}` : `${field}|${who}|${id}|${step}`;
    if (seen.includes(k)) return false;
    if (seen.length > 20000) return false; // a flood
    seen.push(k);
    const dv = t.dev[who], kind = (dv && dv.player) || h.pl ? 'p' : 'o';
    for (const box of [dayOf(day), hourOf(), kindOf(dayOf(day), kind), kindOf(hourOf(), kind)]) {
      const v = (box[field] = box[field] || {})[id] || (box[field][id] = {});
      v[step] = (v[step] || 0) + 1;
    }
    save();
    return true;
  };
  // This player's other devices already counted today, besides `who`.
  const others = (t, id, who) => Object.entries(t.dev).filter(([w, v]) => v.player === id && w !== who && t.seen.includes(w));
  // Once: a player's page views from before they were kept by day (viewsFrom to vdFrom, only his total) put on their
  // days, as far as the records tell. All on vdFrom if he began then; all on the day(s) before if none of today's
  // phones or computers was his (only when vdFrom is still today); otherwise the players' total for the day before
  // (k.p) is shared out among those it can't tell, in proportion, and the rest is vdFrom's. The ones on vdFrom go
  // in its first hour for Last 24 hours. Close, though not exact when several players were on both days.
  const rebuild = () => {
    const vdFrom = st.vdFrom, before = addDays(vdFrom, -1);
    const onToday = new Set(st.today && st.today.day === vdFrom ? Object.values(st.today.dev || {}).map(v => v.player).filter(Boolean) : []);
    const early = Object.entries(st.players).map(([id, p]) => {
      const n = Math.max(0, (p.views || 0) - Object.values(p.vd || {}).reduce((a, b) => a + b, 0));
      return { id, p, n };
    }).filter(x => x.n && x.p.viewsFrom);
    const put = (x, day, n) => { if (!n) return; const vd = x.p.vd || (x.p.vd = {}); vd[day] = (vd[day] || 0) + n; };
    const unsure = [];
    let sure = 0;
    for (const x of early) {
      if (x.p.viewsFrom >= vdFrom) put(x, vdFrom, x.n);
      else if (!onToday.has(x.id) && st.today && st.today.day === vdFrom) { put(x, before, x.n); sure += x.n; }
      else unsure.push(x);
    }
    const dayBefore = ((st.days[before] || {}).k || {}).p;
    let left = Math.max(0, (dayBefore ? dayBefore.views : 0) - sure);
    const all = unsure.reduce((a, x) => a + x.n, 0);
    unsure.forEach((x, i) => {
      const share = Math.min(x.n, left, i === unsure.length - 1 ? left : Math.round(left * x.n / all));
      put(x, before, share);
      put(x, vdFrom, x.n - share);
      left -= share;
    });
    const firstHour = `${before}T22`; // Cape Town's midnight, in UTC
    for (const x of early) {
      const n = (x.p.vd || {})[vdFrom] || 0, later = Object.values(x.p.vh || {}).reduce((a, b) => a + b, 0);
      const add = Math.max(0, n - later);
      if (add) { const vh = x.p.vh || (x.p.vh = {}); vh[firstHour] = (vh[firstHour] || 0) + add; }
    }
    st.vdRebuilt = new Date().toISOString();
    saveNow();
  };
  if (!st.vdRebuilt && Object.keys(st.players).length) rebuild();
  else if (!st.vdRebuilt) st.vdRebuilt = 'nothing to rebuild';
  return {
    // A page opened: { page, arg (a player's key, for p), phone, ip, ua }, and sub (what was opened inside it), sw
    // (a switch inside the page that's open: not a page view), first (the first page since the browser loaded the
    // site), from (where that visit came from; reload: a reload, which carries on its visit) and ms (how long the
    // site took to show). Returns false when it isn't counted.
    hit(day, h) {
      if (!PAGES.includes(h.page) || BOTS.test(h.ua || '')) return false;
      const d = dayOf(day), t = todays(day), hr = hourOf(), who = scramble(t, h);
      const v = t.dev[who] || (t.dev[who] = {});
      // A player's device (it has his link), or another; which player, once the device has said (link()).
      const kind = v.player || h.pl ? 'p' : 'o';
      const prof = h.page === 'p' && /^[a-z0-9-]{1,60}$/.test(h.arg || '') ? h.arg : '';
      const sub = SUB_RE.test(h.sub || '') ? h.sub : '';
      // A visit begins at the first page a browser opens after loading the site; a reload carries on the visit it
      // was in. A device not seen on a visit today (after midnight, say) begins one here.
      const starts = !v.vl || (!!h.first && h.from !== 'reload');
      const ms = Number(h.ms);
      if (h.first && ms > 0 && ms < 120000) count(day, kind, v, 'speed', `${h.phone ? 'p' : 'c'}${ms < 2000 ? 'f' : ms < 5000 ? 'm' : 's'}`);
      // Went on past the first page of the visit (a reload of it doesn't count).
      if (!starts && h.from !== 'reload' && (v.vc = (v.vc || 0) + 1) === 2) { count(day, kind, v, 'vis', 'on'); count(day, kind, v, 'landOn', v.vl); }
      // Switching inside the page that's open (another Stats table, Rules section): what was opened, not a page view.
      if (h.sw && !starts) {
        count(day, kind, v, 'sw', h.page);
        if (sub) count(day, kind, v, 'subs', `${h.page}/${sub}`);
        if (sub && firstToday(t, `sp|${who}|${h.page}/${sub}`)) count(day, kind, v, 'sp', `${h.page}/${sub}`);
        save();
        return true;
      }
      if (sub) count(day, kind, v, 'subs', `${h.page}/${sub}`);
      if (firstToday(t, `pp|${who}|${h.page}`)) count(day, kind, v, 'pp', h.page);
      if (sub && firstToday(t, `sp|${who}|${h.page}/${sub}`)) count(day, kind, v, 'sp', `${h.page}/${sub}`);
      count(day, kind, v, 'vis', 'pv');
      if (starts) {
        const from = FROM.includes(h.from) ? h.from : 'typed', land = sub ? `${h.page}/${sub}` : h.page;
        for (const [f, k] of [['vis', 'n'], ['from', from], ['land', land], ['hr', ctHour()]]) count(day, kind, v, f, k);
        v.vl = land; v.vf = from; v.vc = 1;
      }
      for (const box of [d, kindOf(d, kind)]) { box.views++; bump(box.pages, h.page); if (prof) bump(box.profiles, prof); }
      for (const box of [hr, kindOf(hr, kind)]) { bump(box.pages, h.page); if (prof) bump(box.profiles, prof); }
      // Today's pages counted as an other's, so they can move to the players' side if the device turns out to be one.
      if (kind === 'o') { v.on = (v.on || 0) + 1; v.pg = v.pg || {}; bump(v.pg, h.page); if (prof) { v.pr = v.pr || {}; bump(v.pr, prof); } }
      if (v.player) this.viewed(v.player, day); else if (h.pl) v.pend = (v.pend || 0) + 1;
      if (!t.seen.includes(who)) {
        v.phone = !!h.phone; v.kind = kind;
        const same = v.player ? others(t, v.player, who) : [];
        t.seen.push(who);
        if (t.seen.length > 20000) delete t.dev[t.seen.shift()];
        // A second device of a player already counted today: the same person, so not another visitor.
        const k = kindOf(d, kind);
        if (same.length) { d.twice = (d.twice || 0) + 1; if (h.phone && !same.some(([, o]) => o.phone)) { d.phones++; k.phones++; } }
        else { d.visitors++; k.visitors++; if (h.phone) { d.phones++; k.phones++; } }
      }
      save();
      return true;
    },
    // A page opened by a player (on a device with his link): his total.
    // Also by day (vd, the last 60 days) and by hour (vh, the last 48 hours), for his visits a day and the time picked.
    viewed(id, day) {
      const p = st.players[id] || (st.players[id] = { first: '', last: '', days: 0 });
      p.views = (p.views || 0) + 1;
      if (!p.viewsFrom) p.viewsFrom = day;
      const vd = p.vd || (p.vd = {}), vh = p.vh || (p.vh = {}), hk = hourKey();
      vd[day] = (vd[day] || 0) + 1;
      vh[hk] = (vh[hk] || 0) + 1;
      const oldDay = addDays(day, -60), oldHour = hourKey(KEEP_HOURS);
      for (const d of Object.keys(vd)) if (d < oldDay) delete vd[d];
      for (const h of Object.keys(vh)) if (h < oldHour) delete vh[h];
    },
    // A player's page views: each of the last n days to `day` (oldest first), and in all for today, the last 24
    // hours, 7 days, 30 days and ever.
    playerViews(id, day, n = 30) {
      const p = st.players[id] || {}, vd = p.vd || {}, vh = p.vh || {};
      const daily = Array.from({ length: n }, (_, i) => vd[addDays(day, i - n + 1)] || 0);
      // Views from before they were kept by day (from viewsFrom to vdFrom): in a period that starts by viewsFrom.
      const early = Math.max(0, (p.views || 0) - Object.values(vd).reduce((a, b) => a + b, 0));
      const inside = k => early && p.viewsFrom && p.viewsFrom >= addDays(day, 1 - k) ? early : 0;
      const last = k => daily.slice(n - k).reduce((a, b) => a + b, 0) + inside(k);
      const hours = Array.from({ length: 24 }, (_, i) => vh[hourKey(i)] || 0).reduce((a, b) => a + b, 0);
      // Days he's known to have been on the site without a count by day: the days he opened his own page (first,
      // last, and every day between when he opened it on all of them), before views were kept by day.
      const known = new Set([p.first, p.last].filter(Boolean));
      if (p.first && p.last && p.days > 2 && p.days === Math.round((Date.parse(p.last) - Date.parse(p.first)) / 864e5) + 1) {
        for (let d = p.first; d <= p.last; d = addDays(d, 1)) known.add(d);
      }
      const seen = daily.map((c, i) => !c && known.has(addDays(day, i - n + 1)) && addDays(day, i - n + 1) < (st.vdFrom || day) ? 1 : 0);
      return { daily, seen, early, today: daily[n - 1], day: hours, week: last(7), month: last(Math.min(30, n)), all: p.views || 0 };
    },
    // A how-to video (its id) and how far this visitor got with it (step: open, play, half, end; { ip, ua }),
    // once per visitor a day for each step. Returns false when it isn't counted.
    video(day, h, id, step) { return steps(day, h, id, step, 'videos', VIDEO_STEPS, /^[a-z0-9-]{1,30}$/); },
    // A news article (its id) or a week's Round-up (ru-<its Sunday>), and how far this visitor got with it (open,
    // end: read to the end), once per visitor a day for each.
    article(day, h, id, step) { return steps(day, h, id, step, 'articles', ARTICLE_STEPS, /^[a-z0-9-]{1,80}$/); },
    // A button tapped (one of TAPS; { ip, ua, pl }), once a day per visitor. Returns false when it isn't counted.
    tap(day, h, id) {
      if (!TAPS.includes(id) || id === 'inv-join' || BOTS.test(h.ua || '')) return false;
      const t = todays(day), who = scramble(t, h), v = t.dev[who] || null;
      if (!firstToday(t, `tap|${who}|${id}`)) return false;
      const kind = (v && v.player) || h.pl ? 'p' : 'o';
      count(day, kind, v, 'taps', id);
      // On a visit that came by a player's invite: the invite worked.
      if ((id === 'join-wa' || id === 'join-sent') && v && v.vf === 'invite' && firstToday(t, `tap|${who}|inv-join`)) count(day, kind, v, 'taps', 'inv-join');
      save();
      return true;
    },
    // A problem (one of PROBS; { ip, ua, pl }), once a day per visitor.
    problem(day, h, id) {
      if (!PROBS.includes(id) || BOTS.test(h.ua || '')) return false;
      const t = todays(day), who = scramble(t, h), v = t.dev[who] || null;
      if (!firstToday(t, `prob|${who}|${id}`)) return false;
      count(day, (v && v.player) || h.pl ? 'p' : 'o', v, 'probs', id);
      save();
      return true;
    },
    // An error message from a browser, and the page it happened on: by the day, each message once a day per visitor,
    // at most 50 different ones a day.
    error(day, h, msg, page) {
      msg = cleanErr(msg);
      if (!msg || BOTS.test(h.ua || '')) return false;
      page = PAGES.includes(page) ? page : '';
      const t = todays(day), who = scramble(t, h), key = `${page}|${msg}`;
      const d = dayOf(day), e = d.errs || (d.errs = {});
      if (!e[key] && Object.keys(e).length >= 50) return false;
      if (!firstToday(t, `err|${who}|${key}`)) return false;
      e[key] = (e[key] || 0) + 1;
      save();
      return true;
    },
    // A phone or computer with this player's link ({ ip, ua }): if it's his second device counted today, he's one
    // visitor, not two. (It may say so before or after its first page is counted.)
    link(day, h, id) {
      if (!id || BOTS.test(h.ua || '')) return;
      const d = dayOf(day), t = todays(day), who = scramble(t, h);
      if (!t.dev[who] && Object.keys(t.dev).length > 25000) return; // a flood: don't let the file grow without end
      const v = t.dev[who] || (t.dev[who] = {});
      if (v.player) return;
      v.player = id;
      // Pages it opened today before it said whose it is: his.
      if (v.pend) { for (let i = 0; i < v.pend; i++) this.viewed(id, day); v.pend = 0; }
      if (!t.seen.includes(who)) return save(); // not counted yet: hit() sees it's his when it is
      // Counted as one of the others (its first page came before it said it has a link): over to the players.
      const o = kindOf(d, 'o'), p = kindOf(d, 'p');
      if (v.kind === 'o') {
        o.visitors = Math.max(0, o.visitors - 1); p.visitors++;
        if (v.phone) { o.phones = Math.max(0, o.phones - 1); p.phones++; }
        v.kind = 'p';
      }
      if (v.on) {
        o.views -= v.on; p.views += v.on;
        // In the day, and in this hour (it says whose it is moments after its first page).
        const hr = hourOf(), ho = kindOf(hr, 'o'), hp = kindOf(hr, 'p');
        for (const [pg, c] of Object.entries(v.pg || {})) { bump(o.pages, pg, -c); bump(p.pages, pg, c); bump(ho.pages, pg, -c); bump(hp.pages, pg, c); }
        for (const [pr, c] of Object.entries(v.pr || {})) { bump(o.profiles, pr, -c); bump(p.profiles, pr, c); bump(ho.profiles, pr, -c); bump(hp.profiles, pr, c); }
        for (let i = 0; i < v.on; i++) this.viewed(id, day);
        v.on = 0; v.pg = {}; v.pr = {};
      }
      // The rest it was counted for as one of the others (visits, taps, what it opened inside pages).
      if (v.mv) {
        const hr = hourOf();
        for (const [field, keys] of Object.entries(v.mv)) for (const [key, c] of Object.entries(keys)) {
          for (const box of DAY_ONLY.has(field) ? [d] : [d, hr]) {
            const o = kindOf(box, 'o'), p = kindOf(box, 'p');
            bump(o[field] || (o[field] = {}), key, -c);
            bump(p[field] || (p[field] = {}), key, c);
          }
        }
        v.mv = {};
      }
      const same = others(t, id, who);
      if (same.length) {
        const p = kindOf(d, 'p');
        d.visitors = Math.max(0, d.visitors - 1); p.visitors = Math.max(0, p.visitors - 1); d.twice = (d.twice || 0) + 1;
        if (v.phone && same.some(([, o]) => o.phone)) { d.phones = Math.max(0, d.phones - 1); p.phones = Math.max(0, p.phones - 1); }
      }
      save();
    },
    // A player opened their own page (by their link): the first and last day, and on how many days.
    opened(id, day) {
      const p = st.players[id] || (st.players[id] = { first: day, last: '', days: 0 });
      if (!p.first) p.first = day;
      if (p.last === day) return;
      p.last = day; p.days++;
      save();
    },
    rename(from, to) {
      from = String(from).toLowerCase(); to = String(to).toLowerCase();
      if (from === to || !st.players[from]) return;
      const a = st.players[from], b = st.players[to];
      const early = (x, y) => (!x ? y : !y ? x : x < y ? x : y);
      st.players[to] = b ? { first: early(a.first, b.first), last: a.last > b.last ? a.last : b.last, days: a.days + b.days, views: (a.views || 0) + (b.views || 0), viewsFrom: early(a.viewsFrom, b.viewsFrom) } : a;
      delete st.players[from];
      save();
    },
    player: id => st.players[id] || null,
    // The last `n` days to `day`, oldest first, plus totals for today, 7 and 30 days, and the pages and profiles
    // opened most in the last 30 days. periods: the pages, profiles and videos for today, the last 24 hours, 7 days
    // and 30 days (hoursSince: the first hour counted by the hour, as "Last 24 hours" is short until a day has gone).
    // kind: 'p' (players) or 'o' (others) for that side alone; with none, everyone, and byKind both sides.
    report(day, n = 30, kind = '') {
      const pick = x => (!x ? null : !kind ? x : (x.k && x.k[kind]) || null);
      const series = [];
      for (let i = n - 1; i >= 0; i--) {
        const d = addDays(day, -i), x = pick(st.days[d]);
        series.push({ day: d, views: x ? x.views : 0, visitors: x ? x.visitors : 0, phones: x ? x.phones : 0, twice: x ? x.twice || 0 : 0 });
      }
      const sum = (k, from) => series.slice(from).reduce((a, s) => a + s[k], 0);
      const span = k => ({ today: sum(k, n - 1), week: sum(k, n - 7), month: sum(k, 0) });
      const tally = what => {
        const out = {};
        for (const s of series) { const x = pick(st.days[s.day]); if (x) for (const [k, v] of Object.entries(x[what])) out[k] = (out[k] || 0) + v; }
        return Object.entries(out).sort((a, b) => b[1] - a[1]);
      };
      const since = Object.keys(st.days).sort()[0] || '';
      // Pages, profiles and videos added up over some days' or hours' boxes.
      const add = boxes => {
        const pages = {}, profiles = {}, videos = {}, articles = {}, more = Object.fromEntries(FLAT.map(f => [f, {}]));
        for (const x of boxes) {
          if (!x) continue;
          for (const f of FLAT) for (const [k, v] of Object.entries(x[f] || {})) more[f][k] = (more[f][k] || 0) + v;
          for (const [k, v] of Object.entries(x.pages || {})) pages[k] = (pages[k] || 0) + v;
          for (const [k, v] of Object.entries(x.profiles || {})) profiles[k] = (profiles[k] || 0) + v;
          for (const [k, v] of Object.entries(x.videos || {})) { const o = videos[k] || (videos[k] = {}); for (const s of VIDEO_STEPS) if (v[s]) o[s] = (o[s] || 0) + v[s]; }
          for (const [k, v] of Object.entries(x.articles || {})) { const o = articles[k] || (articles[k] = {}); for (const s of ARTICLE_STEPS) if (v[s]) o[s] = (o[s] || 0) + v[s]; }
        }
        const sort = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
        return { pages: sort(pages), profiles: sort(profiles), videos, articles, ...more };
      };
      const lastDays = k => add(series.slice(n - k).map(s => pick(st.days[s.day])));
      const periods = { today: lastDays(1), day: add(Array.from({ length: 24 }, (_, i) => pick(st.hours[hourKey(i)]))), week: lastDays(7), month: lastDays(Math.min(30, n)) };
      const hoursSince = st.hoursFrom;
      // Visits by weekday (Monday first) and the hour they began, Cape Town time, over the last 90 days.
      const busy = Array.from({ length: 7 }, () => Array(24).fill(0));
      for (let i = 0; i < 90; i++) {
        const d = addDays(day, -i), x = pick(st.days[d]);
        if (!x || !x.hr) continue;
        const wd = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
        for (const [h, c] of Object.entries(x.hr)) busy[wd][+h] += c;
      }
      // Visitors and page views by week (the last 13, Monday to Sunday) and by month (the last 12), from the days kept.
      const span2 = (from, to) => {
        let visitors = 0, views = 0;
        for (let d = from; d <= to; d = addDays(d, 1)) { const x = pick(st.days[d]); if (x) { visitors += x.visitors; views += x.views; } }
        return { visitors, views };
      };
      const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
      const weeks = Array.from({ length: 13 }, (_, i) => { const from = addDays(monday, (i - 12) * 7); return { from, ...span2(from, addDays(from, 6) < day ? addDays(from, 6) : day) }; });
      const months = Array.from({ length: 12 }, (_, i) => {
        const m = new Date(`${day.slice(0, 7)}-01T00:00:00Z`); m.setUTCMonth(m.getUTCMonth() + i - 11);
        const from = m.toISOString().slice(0, 10), end = new Date(m); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
        const to = end.toISOString().slice(0, 10);
        return { month: from.slice(0, 7), ...span2(from, to < day ? to : day) };
      });
      const out = { vdFrom: st.vdFrom, v2From: st.v2From, busy, weeks, months, series, views: span('views'), visitors: span('visitors'), phones: span('phones'), twice: span('twice'), pages: tally('pages'), profiles: tally('profiles'), since, periods, hoursSince };
      // Players and others apart (kindsFrom: when that began; days before it count only in everyone).
      if (!kind) Object.assign(out, { byKind: { p: this.report(day, n, 'p'), o: this.report(day, n, 'o') }, kindsFrom: st.kindsFrom });
      // Error messages from browsers, the last 30 days, most often first (everyone's: not split).
      if (!kind) {
        const errs = {};
        for (const s of series) for (const [k, c] of Object.entries((st.days[s.day] || {}).errs || {})) {
          const e = errs[k] || (errs[k] = { page: k.slice(0, k.indexOf('|')), msg: k.slice(k.indexOf('|') + 1), n: 0, last: '' });
          e.n += c; e.last = s.day;
        }
        out.errs = Object.values(errs).sort((a, b) => b.n - a.n || (a.last < b.last ? 1 : -1)).slice(0, 20);
      }
      return out;
    },
    flush: saveNow,
  };
}

module.exports = { makeStore, PAGES, VIDEO_STEPS, ARTICLE_STEPS, FROM, TAPS, PROBS };
