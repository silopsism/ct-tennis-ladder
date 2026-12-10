// Visitors to the site, for the site admin's Traffic tab on the admin page (#/admin/traffic, on the owner key). No cookies and nothing personal is kept:
//   - each page someone opens is counted by day (the browser says which page, after the # in the address);
//   - a visitor is told apart only within one day, by a scrambled mix of their internet address and browser with a
//     random salt that's thrown away at midnight, so nobody can be followed from one day to the next;
//   - for players, only the days they open their own ladder page (their private link) are kept: first, last, how many;
//   - a phone or computer that has a player's link says so (it asks for his "My ladder page" count), so within the
//     day his phone and his computer count as one visitor. Which player a visitor was is forgotten at midnight too.
// Kept in traffic.json next to the profiles. The Director's and owner's own phones aren't counted (the page says so).
'use strict';
const fs = require('fs');
const crypto = require('crypto');

// The pages counted: the site's sections, a player's public profile (p) and a player's own page (me).
const PAGES = ['home', 'ladder', 'fixtures', 'results', 'stats', 'guide', 'news', 'rules', 'about', 'join', 'credits', 'feedback', 'p', 'me', 'rankings'];
const KEEP_DAYS = 400;
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python|node-fetch/i;

const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function makeStore(file, { saveAfterMs = 20000 } = {}) {
  let st = null;
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  st = st && typeof st === 'object' ? st : {};
  st.days = st.days || {};
  st.players = st.players || {};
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
      st.days[day] = { views: 0, visitors: 0, phones: 0, pages: {}, profiles: {} };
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
  const scramble = (t, h) => crypto.createHash('sha256').update(`${t.salt}|${h.ip || ''}|${h.ua || ''}`).digest('hex').slice(0, 16);
  // This player's other devices already counted today, besides `who`.
  const others = (t, id, who) => Object.entries(t.dev).filter(([w, v]) => v.player === id && w !== who && t.seen.includes(w));
  return {
    // A page opened: { page, arg (a player's key, for p), phone, ip, ua }. Returns false when it isn't counted.
    hit(day, h) {
      if (!PAGES.includes(h.page) || BOTS.test(h.ua || '')) return false;
      const d = dayOf(day), t = todays(day);
      d.views++;
      d.pages[h.page] = (d.pages[h.page] || 0) + 1;
      if (h.page === 'p' && /^[a-z0-9-]{1,60}$/.test(h.arg || '')) d.profiles[h.arg] = (d.profiles[h.arg] || 0) + 1;
      const who = scramble(t, h);
      if (!t.seen.includes(who)) {
        const v = t.dev[who] || (t.dev[who] = {});
        v.phone = !!h.phone;
        const same = v.player ? others(t, v.player, who) : [];
        t.seen.push(who);
        if (t.seen.length > 20000) delete t.dev[t.seen.shift()];
        // A second device of a player already counted today: the same person, so not another visitor.
        if (same.length) { d.twice = (d.twice || 0) + 1; if (h.phone && !same.some(([, o]) => o.phone)) d.phones++; }
        else { d.visitors++; if (h.phone) d.phones++; }
      }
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
      if (!t.seen.includes(who)) return save(); // not counted yet: hit() sees it's his when it is
      const same = others(t, id, who);
      if (same.length) {
        d.visitors = Math.max(0, d.visitors - 1); d.twice = (d.twice || 0) + 1;
        if (v.phone && same.some(([, o]) => o.phone)) d.phones = Math.max(0, d.phones - 1);
      }
      save();
    },
    // A player opened their own page (by their link): the first and last day, and on how many days.
    opened(id, day) {
      const p = st.players[id] || (st.players[id] = { first: day, last: '', days: 0 });
      if (p.last === day) return;
      p.last = day; p.days++;
      save();
    },
    rename(from, to) {
      from = String(from).toLowerCase(); to = String(to).toLowerCase();
      if (from === to || !st.players[from]) return;
      const a = st.players[from], b = st.players[to];
      st.players[to] = b ? { first: a.first < b.first ? a.first : b.first, last: a.last > b.last ? a.last : b.last, days: a.days + b.days } : a;
      delete st.players[from];
      save();
    },
    player: id => st.players[id] || null,
    // The last `n` days to `day`, oldest first, plus totals for today, 7 and 30 days, and the pages and profiles
    // opened most in the last 30 days.
    report(day, n = 30) {
      const series = [];
      for (let i = n - 1; i >= 0; i--) {
        const d = addDays(day, -i), x = st.days[d];
        series.push({ day: d, views: x ? x.views : 0, visitors: x ? x.visitors : 0, phones: x ? x.phones : 0, twice: x ? x.twice || 0 : 0 });
      }
      const sum = (k, from) => series.slice(from).reduce((a, s) => a + s[k], 0);
      const span = k => ({ today: sum(k, n - 1), week: sum(k, n - 7), month: sum(k, 0) });
      const tally = what => {
        const out = {};
        for (const s of series) { const x = st.days[s.day]; if (x) for (const [k, v] of Object.entries(x[what])) out[k] = (out[k] || 0) + v; }
        return Object.entries(out).sort((a, b) => b[1] - a[1]);
      };
      const since = Object.keys(st.days).sort()[0] || '';
      return { series, views: span('views'), visitors: span('visitors'), phones: span('phones'), twice: span('twice'), pages: tally('pages'), profiles: tally('profiles'), since };
    },
    flush: saveNow,
  };
}

module.exports = { makeStore, PAGES };
