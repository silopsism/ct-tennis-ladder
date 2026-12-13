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
// Kept in traffic.json next to the profiles. The Director's and owner's own phones aren't counted (the page says so).
'use strict';
const fs = require('fs');
const crypto = require('crypto');

// The pages counted: the site's sections, a player's public profile (p) and a player's own page (me).
const PAGES = ['home', 'ladder', 'fixtures', 'results', 'stats', 'guide', 'news', 'rules', 'about', 'join', 'credits', 'feedback', 'p', 'me', 'rankings'];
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
    // A page opened: { page, arg (a player's key, for p), phone, ip, ua }. Returns false when it isn't counted.
    hit(day, h) {
      if (!PAGES.includes(h.page) || BOTS.test(h.ua || '')) return false;
      const d = dayOf(day), t = todays(day), hr = hourOf(), who = scramble(t, h);
      const v = t.dev[who] || (t.dev[who] = {});
      // A player's device (it has his link), or another; which player, once the device has said (link()).
      const kind = v.player || h.pl ? 'p' : 'o';
      const prof = h.page === 'p' && /^[a-z0-9-]{1,60}$/.test(h.arg || '') ? h.arg : '';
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
        const pages = {}, profiles = {}, videos = {}, articles = {};
        for (const x of boxes) {
          if (!x) continue;
          for (const [k, v] of Object.entries(x.pages || {})) pages[k] = (pages[k] || 0) + v;
          for (const [k, v] of Object.entries(x.profiles || {})) profiles[k] = (profiles[k] || 0) + v;
          for (const [k, v] of Object.entries(x.videos || {})) { const o = videos[k] || (videos[k] = {}); for (const s of VIDEO_STEPS) if (v[s]) o[s] = (o[s] || 0) + v[s]; }
          for (const [k, v] of Object.entries(x.articles || {})) { const o = articles[k] || (articles[k] = {}); for (const s of ARTICLE_STEPS) if (v[s]) o[s] = (o[s] || 0) + v[s]; }
        }
        const sort = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
        return { pages: sort(pages), profiles: sort(profiles), videos, articles };
      };
      const lastDays = k => add(series.slice(n - k).map(s => pick(st.days[s.day])));
      const periods = { today: lastDays(1), day: add(Array.from({ length: 24 }, (_, i) => pick(st.hours[hourKey(i)]))), week: lastDays(7), month: lastDays(Math.min(30, n)) };
      const hoursSince = st.hoursFrom;
      const out = { vdFrom: st.vdFrom, series, views: span('views'), visitors: span('visitors'), phones: span('phones'), twice: span('twice'), pages: tally('pages'), profiles: tally('profiles'), since, periods, hoursSince };
      // Players and others apart (kindsFrom: when that began; days before it count only in everyone).
      if (!kind) Object.assign(out, { byKind: { p: this.report(day, n, 'p'), o: this.report(day, n, 'o') }, kindsFrom: st.kindsFrom });
      return out;
    },
    flush: saveNow,
  };
}

module.exports = { makeStore, PAGES, VIDEO_STEPS, ARTICLE_STEPS };
