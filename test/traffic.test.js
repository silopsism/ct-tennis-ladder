'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Traffic = require('../traffic.js');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'traffic-')), 'traffic.json');
const phone = { ip: '1.2.3.4', ua: 'Mozilla/5.0 (iPhone)', phone: true };
const laptop = { ip: '5.6.7.8', ua: 'Mozilla/5.0 (Windows)', phone: false };

test('visitors count once a day each; every page opened is a view', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-07', { ...phone, page: 'ladder' });
  t.hit('2026-12-07', { ...phone, page: 'fixtures' });
  t.hit('2026-12-07', { ...phone, page: 'p', arg: 'kyle-j' });
  t.hit('2026-12-07', { ...laptop, page: 'ladder' });
  t.hit('2026-12-08', { ...phone, page: 'ladder' });
  const r = t.report('2026-12-08');
  assert.deepStrictEqual(r.views, { today: 1, week: 5, month: 5 });
  assert.deepStrictEqual(r.visitors, { today: 1, week: 3, month: 3 });
  assert.deepStrictEqual(r.phones, { today: 1, week: 2, month: 2 });
  assert.deepStrictEqual(r.pages, [['ladder', 3], ['fixtures', 1], ['p', 1]]);
  assert.deepStrictEqual(r.profiles, [['kyle-j', 1]]);
  assert.strictEqual(r.series.length, 30);
  assert.strictEqual(r.series[29].day, '2026-12-08');
  assert.strictEqual(r.since, '2026-12-07');
});

test('bots, admin pages and odd page names are not counted; nothing personal is stored', () => {
  const file = tmp();
  const t = Traffic.makeStore(file, { saveAfterMs: 0 });
  assert.strictEqual(t.hit('2026-12-07', { ...laptop, ua: 'WhatsApp/2.23', page: 'ladder' }), false);
  assert.strictEqual(t.hit('2026-12-07', { ...laptop, page: 'admin' }), false);
  assert.strictEqual(t.hit('2026-12-07', { ...laptop, page: 'p', arg: '<script>' }), true);
  t.flush();
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(!saved.includes('5.6.7.8') && !saved.includes('Windows') && !saved.includes('script'));
  assert.deepStrictEqual(JSON.parse(saved).days['2026-12-07'].profiles, {});
});

test('a restart the same day does not count the same visitor again; the next day it does', () => {
  const file = tmp();
  let t = Traffic.makeStore(file);
  t.hit('2026-12-07', { ...phone, page: 'ladder' });
  t.flush();
  t = Traffic.makeStore(file);
  t.hit('2026-12-07', { ...phone, page: 'results' });
  t.hit('2026-12-08', { ...phone, page: 'results' });
  const r = t.report('2026-12-08');
  assert.deepStrictEqual(r.visitors, { today: 1, week: 2, month: 2 });
  assert.strictEqual(r.views.week, 3);
});

test('players opening their own page: first and last day, days counted once each, and renames follow', () => {
  const t = Traffic.makeStore('');
  t.opened('kyle j', '2026-12-05');
  t.opened('kyle j', '2026-12-05');
  t.opened('kyle j', '2026-12-07');
  assert.deepStrictEqual(t.player('kyle j'), { first: '2026-12-05', last: '2026-12-07', days: 2 });
  t.rename('Kyle J', 'Kyle Jones');
  assert.strictEqual(t.player('kyle j'), null);
  assert.deepStrictEqual(t.player('kyle jones'), { first: '2026-12-05', last: '2026-12-07', days: 2 });
});

test("a player's phone and computer (both with his link) count as one visitor, in either order", () => {
  const t = Traffic.makeStore('');
  // Phone opens a page, then says it's Kyle's; laptop says it's Kyle's before its first page.
  t.hit('2026-12-08', { ...phone, page: 'ladder' });
  t.link('2026-12-08', phone, 'kyle-j');
  t.link('2026-12-08', laptop, 'kyle-j');
  t.hit('2026-12-08', { ...laptop, page: 'ladder' });
  let r = t.report('2026-12-08');
  assert.deepStrictEqual([r.visitors.today, r.phones.today, r.twice.today], [1, 1, 1]);
  // Both counted first, then linked: still one.
  const u = Traffic.makeStore('');
  u.hit('2026-12-08', { ...laptop, page: 'ladder' });
  u.hit('2026-12-08', { ...phone, page: 'ladder' });
  u.link('2026-12-08', laptop, 'kyle-j');
  u.link('2026-12-08', phone, 'kyle-j');
  u.link('2026-12-08', phone, 'kyle-j'); // said again: no change
  r = u.report('2026-12-08');
  assert.deepStrictEqual([r.visitors.today, r.phones.today, r.twice.today], [1, 1, 1]);
  // Two different players, and a visitor with no link: three.
  u.hit('2026-12-08', { ...phone, ip: '9.9.9.9', page: 'ladder' });
  u.link('2026-12-08', { ...phone, ip: '9.9.9.9' }, 'ann-b');
  u.hit('2026-12-08', { ...laptop, ip: '7.7.7.7', page: 'ladder' });
  r = u.report('2026-12-08');
  assert.deepStrictEqual([r.visitors.today, r.twice.today], [3, 1]);
  // The next day starts afresh: his devices are linked again when they say so.
  u.hit('2026-12-09', { ...phone, page: 'ladder' });
  u.hit('2026-12-09', { ...laptop, page: 'ladder' });
  assert.strictEqual(u.report('2026-12-09').visitors.today, 2);
});

test('videos: each step once a day per visitor; pages and videos by period, the last 24 hours by the hour', () => {
  let clock = new Date('2026-12-10T20:00:00Z');
  const t = Traffic.makeStore(tmp(), { saveAfterMs: 0, now: () => clock });
  const a = { ip: '1.1.1.1', ua: 'Mozilla/5.0 (iPhone)' }, b = { ip: '2.2.2.2', ua: 'Mozilla/5.0 (Windows)' };
  t.hit('2026-12-10', { page: 'guide', ...a });
  assert.strictEqual(t.video('2026-12-10', a, 'challenge', 'open'), true);
  assert.strictEqual(t.video('2026-12-10', a, 'challenge', 'open'), false); // the same person again
  t.video('2026-12-10', a, 'challenge', 'play'); t.video('2026-12-10', a, 'challenge', 'end');
  assert.strictEqual(t.video('2026-12-10', a, 'challenge', 'skip'), false);
  assert.strictEqual(t.video('2026-12-10', { ip: '3.3.3.3', ua: 'Googlebot' }, 'challenge', 'open'), false);
  clock = new Date('2026-12-11T09:00:00Z');
  t.hit('2026-12-11', { page: 'ladder', ...b });
  t.video('2026-12-11', b, 'challenge', 'open'); t.video('2026-12-11', b, 'result', 'play');
  const r = t.report('2026-12-11');
  assert.deepStrictEqual(r.periods.today.videos, { challenge: { open: 1 }, result: { play: 1 } });
  assert.deepStrictEqual(r.periods.week.videos, { challenge: { open: 2, play: 1, end: 1 }, result: { play: 1 } });
  assert.deepStrictEqual(r.periods.today.pages, [['ladder', 1]]);
  assert.deepStrictEqual(r.periods.day.pages.sort(), [['guide', 1], ['ladder', 1]]); // 13 hours ago counts in the last 24
  clock = new Date('2026-12-11T21:00:00Z');
  assert.deepStrictEqual(t.report('2026-12-11').periods.day.pages, [['ladder', 1]]); // 25 hours ago doesn't
  assert.deepStrictEqual(t.report('2026-12-11').periods.month.pages.sort(), [['guide', 1], ['ladder', 1]]);
});

test('players and others: a device with a player\'s link is a player\'s, its first page moved over once it says whose; each player\'s page views', () => {
  const now = new Date('2026-12-12T08:00:00Z');
  const s = Traffic.makeStore('', { now: () => now });
  const day = '2026-12-12', phone = { ip: '1.1.1.1', ua: 'Mozilla/5.0 (iPhone)' }, pc = { ip: '2.2.2.2', ua: 'Mozilla/5.0 (Windows)' }, anon = { ip: '3.3.3.3', ua: 'Mozilla/5.0 (Mac)' };
  s.hit(day, { page: 'me', phone: true, ...phone }); // opened his link: its first page comes before it says whose
  s.link(day, phone, 'p001');
  s.hit(day, { page: 'ladder', phone: true, pl: true, ...phone });
  s.hit(day, { page: 'home', pl: true, ...pc }); // his computer: the same person
  s.link(day, pc, 'p001');
  s.hit(day, { page: 'p', arg: 'kyle-j', ...anon });
  s.hit(day, { page: 'home', ...anon });
  s.video(day, { ...pc, pl: true }, 'activate', 'open');
  const r = s.report(day, 30), p = r.byKind.p, o = r.byKind.o;
  assert.deepStrictEqual([r.visitors.today, r.views.today], [2, 5]);
  assert.deepStrictEqual([p.visitors.today, p.views.today, p.phones.today, o.visitors.today, o.views.today, o.phones.today], [1, 3, 1, 1, 2, 0]);
  assert.deepStrictEqual(Object.fromEntries(p.periods.today.pages), { me: 1, ladder: 1, home: 1 });
  assert.deepStrictEqual(Object.fromEntries(o.periods.today.profiles), { 'kyle-j': 1 });
  assert.deepStrictEqual(Object.fromEntries(p.periods.day.pages), { me: 1, ladder: 1, home: 1 }, 'the hour too');
  assert.deepStrictEqual([p.periods.today.videos.activate, o.periods.today.videos.activate], [{ open: 1 }, undefined]);
  assert.strictEqual(r.kindsFrom, day);
  assert.deepStrictEqual([s.player('p001').views, s.player('p001').viewsFrom], [3, day]);
  s.opened('p001', day);
  assert.strictEqual(s.player('p001').first, day, 'his first day opening his page, though his views came first');
});

test('news read: each article and Round-up opened and read to the end, once per visitor a day, on each side', () => {
  const now = new Date('2026-12-12T08:00:00Z');
  const s = Traffic.makeStore('', { now: () => now });
  const day = '2026-12-12', a = { ip: '1.1.1.1', ua: 'Mozilla/5.0 (iPhone)' }, b = { ip: '2.2.2.2', ua: 'Mozilla/5.0 (Windows)' };
  assert.ok(s.article(day, { ...a, pl: true }, 'noah-julien-2026-12-08', 'open'));
  assert.ok(!s.article(day, { ...a, pl: true }, 'noah-julien-2026-12-08', 'open'), 'once a day');
  s.article(day, { ...a, pl: true }, 'noah-julien-2026-12-08', 'end');
  s.article(day, b, 'noah-julien-2026-12-08', 'open');
  s.article(day, b, 'ru-2026-12-06', 'open');
  assert.ok(!s.article(day, b, 'ru-2026-12-06', 'half'), 'only open and end');
  const r = s.report(day, 30);
  assert.deepStrictEqual(r.periods.today.articles, { 'noah-julien-2026-12-08': { open: 2, end: 1 }, 'ru-2026-12-06': { open: 1 } });
  assert.deepStrictEqual(r.byKind.p.periods.today.articles, { 'noah-julien-2026-12-08': { open: 1, end: 1 } });
  assert.deepStrictEqual(r.byKind.o.periods.day.articles, { 'noah-julien-2026-12-08': { open: 1 }, 'ru-2026-12-06': { open: 1 } });
});

test('a player\'s page views by day for the last 30 days, and for today, 24 hours, 7 and 30 days', () => {
  let now = new Date('2026-12-01T08:00:00Z');
  const s = Traffic.makeStore('', { now: () => now });
  s.viewed('p001', '2026-12-01'); s.viewed('p001', '2026-12-01');
  now = new Date('2026-12-10T08:00:00Z'); s.viewed('p001', '2026-12-10');
  now = new Date('2026-12-13T07:00:00Z'); s.viewed('p001', '2026-12-13');
  now = new Date('2026-12-13T09:00:00Z');
  const v = s.playerViews('p001', '2026-12-13');
  assert.strictEqual(v.daily.length, 30);
  assert.deepStrictEqual([v.daily[29], v.daily[26], v.daily[17], v.daily.filter(Boolean).length], [1, 1, 2, 3]);
  assert.deepStrictEqual([v.today, v.day, v.week, v.month, v.all], [1, 1, 2, 4, 4]);
  assert.deepStrictEqual(s.playerViews('nobody', '2026-12-13').daily.filter(Boolean), []);
});

test('page views counted before they were kept by day still count in 7 and 30 days', () => {
  const now = new Date('2026-12-13T09:00:00Z');
  const s = Traffic.makeStore('', { now: () => now });
  // As on the live site: totals from 12 Dec, by day only from 13 Dec.
  s.viewed('p001', '2026-12-13');
  const st = s.player('p001'); st.views += 5; st.viewsFrom = '2026-12-12';
  const v = s.playerViews('p001', '2026-12-13');
  assert.deepStrictEqual([v.early, v.today, v.week, v.month, v.all, v.daily.filter(Boolean).length], [5, 1, 6, 6, 6, 1]);
  assert.strictEqual(s.playerViews('p001', '2027-01-20').month, 0, 'gone once 12 Dec is out of the 30 days');
});

test('once: a player\'s views from before they were kept by day are put on their days, as the records tell', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tr-')), 'traffic.json');
  fs.writeFileSync(file, JSON.stringify({
    kindsFrom: '2026-12-12', vdFrom: '2026-12-13',
    days: { '2026-12-12': { views: 20, k: { p: { views: 11 }, o: { views: 9 } } } },
    today: { day: '2026-12-13', salt: 'x', seen: ['d1'], dev: { d1: { player: 'a' } } },
    players: {
      a: { first: '2026-12-08', last: '2026-12-13', days: 6, views: 10, viewsFrom: '2026-12-12', vd: { '2026-12-13': 2 }, vh: { '2026-12-13T08': 2 } }, // on both days
      b: { first: '2026-12-07', last: '2026-12-10', days: 2, views: 5, viewsFrom: '2026-12-12' }, // not on today: all on the 12th
      c: { first: '', last: '', days: 0, views: 3, viewsFrom: '2026-12-13' }, // began on the 13th
    },
  }));
  const now = new Date('2026-12-13T10:30:00Z');
  const s = Traffic.makeStore(file, { now: () => now });
  const v = id => s.playerViews(id, '2026-12-13');
  // a: the 12th's players' total (11) less b's 5 is a's 6 on the 12th; the other 2 on the 13th, with the 2 after.
  assert.deepStrictEqual([v('a').daily[28], v('a').daily[29], v('a').early, v('a').today, v('a').day], [6, 4, 0, 4, 4]);
  assert.deepStrictEqual([v('b').daily[28], v('b').daily[29], v('c').daily[29], v('c').day], [5, 0, 3, 3]);
  // Days known from his own page, before views were kept by day: a opened it on each day 8–13 Dec, b on 7 and 10 Dec.
  assert.deepStrictEqual(v('a').seen.slice(24, 28), [1, 1, 1, 1]);
  assert.deepStrictEqual([v('b').seen[23], v('b').seen[24], v('b').seen[26]], [1, 0, 1]);
  // Only once: loading the file again changes nothing.
  const again = Traffic.makeStore(file, { now: () => now });
  assert.strictEqual(again.playerViews('a', '2026-12-13').daily[28], 6);
});

test('inside a page: what was opened is listed under it; switching is not another view; people count once a day', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-21', { ...phone, page: 'stats', sub: 'wins', first: true, from: 'typed' });
  t.hit('2026-12-21', { ...phone, page: 'stats', sub: 'upsets', sw: true });
  t.hit('2026-12-21', { ...phone, page: 'stats', sub: 'wins', sw: true });
  t.hit('2026-12-21', { ...phone, page: 'stats', sub: 'BAD sub!', sw: true });
  t.hit('2026-12-21', { ...laptop, page: 'stats', first: true, from: 'typed' });
  const r = t.report('2026-12-21'), m = r.periods.month;
  assert.deepStrictEqual(r.views, { today: 2, week: 2, month: 2 });
  assert.deepStrictEqual(m.subs, { 'stats/wins': 2, 'stats/upsets': 1 });
  assert.deepStrictEqual(m.sw, { stats: 3 });
  assert.deepStrictEqual(m.pp, { stats: 2 });
  assert.deepStrictEqual(m.sp, { 'stats/wins': 1, 'stats/upsets': 1 });
  assert.deepStrictEqual(r.periods.day.subs, { 'stats/wins': 2, 'stats/upsets': 1 }); // by the hour too
});

test('visits: where each came from, its first page, whether it went on; a reload carries on its visit', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-21', { ...phone, page: 'results', sub: 'match', first: true, from: 'result', ms: 1500 });
  t.hit('2026-12-21', { ...phone, page: 'ladder' });
  t.hit('2026-12-21', { ...phone, page: 'ladder', first: true, from: 'reload', ms: 900 });
  t.hit('2026-12-21', { ...laptop, page: 'home', first: true, from: 'nonsense', ms: 6000 });
  t.hit('2026-12-21', { ...laptop, page: 'home', first: true, from: 'google', ms: 3000 });
  const m = t.report('2026-12-21').periods.month;
  assert.deepStrictEqual(m.vis, { n: 3, on: 1, pv: 5 });
  assert.deepStrictEqual(m.from, { result: 1, typed: 1, google: 1 });
  assert.deepStrictEqual(m.land, { 'results/match': 1, home: 2 });
  assert.deepStrictEqual(m.landOn, { 'results/match': 1 });
  assert.deepStrictEqual(m.speed, { pf: 2, cs: 1, cm: 1 });
});

test('a device the server has no visit for today begins one, even without saying so (after midnight)', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-21', { ...phone, page: 'ladder' });
  t.hit('2026-12-21', { ...phone, page: 'fixtures', sw: true }); // a different page: not a switch it can trust
  const m = t.report('2026-12-21').periods.month;
  assert.deepStrictEqual(m.vis, { n: 1, on: 1, pv: 1 });
  assert.deepStrictEqual(m.sw, { fixtures: 1 });
});

test('taps: each once a day per visitor, players and others apart; an invite that worked; problems', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-21', { ...phone, page: 'join', first: true, from: 'invite' });
  assert.strictEqual(t.tap('2026-12-21', phone, 'join-wa'), true);
  assert.strictEqual(t.tap('2026-12-21', phone, 'join-wa'), false);
  assert.strictEqual(t.tap('2026-12-21', phone, 'join-sent'), true);
  assert.strictEqual(t.tap('2026-12-21', phone, 'inv-join'), false); // the server's own
  assert.strictEqual(t.tap('2026-12-21', phone, 'made-up'), false);
  assert.strictEqual(t.tap('2026-12-21', { ...laptop, pl: true }, 'ch-open'), true);
  assert.strictEqual(t.tap('2026-12-21', { ...laptop, ua: 'Googlebot' }, 'ch-open'), false);
  assert.strictEqual(t.problem('2026-12-21', laptop, 'gaveup'), true);
  assert.strictEqual(t.problem('2026-12-21', laptop, 'gaveup'), false);
  assert.strictEqual(t.problem('2026-12-21', laptop, 'other'), false);
  const r = t.report('2026-12-21');
  assert.deepStrictEqual(r.periods.month.taps, { 'join-wa': 1, 'join-sent': 1, 'inv-join': 1, 'ch-open': 1 });
  assert.deepStrictEqual(r.byKind.p.periods.month.taps, { 'ch-open': 1 });
  assert.deepStrictEqual(r.byKind.o.periods.month.taps, { 'join-wa': 1, 'join-sent': 1, 'inv-join': 1 });
  assert.deepStrictEqual(r.periods.month.probs, { gaveup: 1 });
});

test('errors: one line, short, links and long codes taken out; once a day per visitor; most often first', () => {
  const file = tmp();
  const t = Traffic.makeStore(file, { saveAfterMs: 0 });
  const msg = "Cannot read properties of undefined (reading 'rank') at https://x.co/app.js?code=abcdefghijklmnopqrstuvwxyz123 0821234567";
  assert.strictEqual(t.error('2026-12-20', phone, msg, 'p'), true);
  assert.strictEqual(t.error('2026-12-20', phone, msg, 'p'), false);
  assert.strictEqual(t.error('2026-12-21', laptop, msg, 'p'), true);
  assert.strictEqual(t.error('2026-12-21', laptop, 'Failed to fetch', 'nowhere'), true);
  assert.strictEqual(t.error('2026-12-21', laptop, '   ', 'p'), false);
  const r = t.report('2026-12-21');
  assert.deepStrictEqual(r.errs, [
    { page: 'p', msg: "Cannot read properties of undefined (reading 'rank') at (link) …", n: 2, last: '2026-12-21' },
    { page: '', msg: 'Failed to fetch', n: 1, last: '2026-12-21' },
  ]);
  assert.strictEqual(r.byKind.p.errs, undefined);
  t.flush();
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(!saved.includes('0821234567') && !saved.includes('abcdefghijklmnop') && !saved.includes('x.co'));
});

test('a device that turns out to be a player\'s takes its visit, taps and pages opened over to the players\' side', () => {
  const t = Traffic.makeStore('');
  t.hit('2026-12-21', { ...phone, page: 'me', first: true, from: 'link' });
  t.tap('2026-12-21', phone, 'ch-open');
  t.link('2026-12-21', phone, 'kyle-j');
  const r = t.report('2026-12-21');
  assert.deepStrictEqual(r.byKind.p.periods.month.from, { link: 1 });
  assert.deepStrictEqual(r.byKind.p.periods.month.taps, { 'ch-open': 1 });
  assert.deepStrictEqual(r.byKind.p.periods.day.pp, { me: 1 });
  assert.deepStrictEqual(r.byKind.o.periods.month.from, {});
  assert.deepStrictEqual(r.byKind.o.periods.month.taps, {});
  assert.deepStrictEqual(r.byKind.o.periods.day.vis, {});
});

test('busy times by weekday and Cape Town hour; visitors by week and by month', () => {
  let at = new Date('2026-12-21T17:30:00Z'); // a Monday, 19:30 in Cape Town
  const t = Traffic.makeStore('', { now: () => at });
  t.hit('2026-12-21', { ...phone, page: 'home', first: true, from: 'typed' });
  at = new Date('2026-12-13T06:10:00Z'); // a Sunday, 08:10
  t.hit('2026-12-13', { ...laptop, page: 'home', first: true, from: 'typed' });
  t.hit('2026-11-02', { ...laptop, page: 'home', first: true, from: 'typed' });
  const r = t.report('2026-12-21');
  assert.strictEqual(r.busy[0][19], 1);
  assert.strictEqual(r.busy[6][8], 1);
  assert.strictEqual(r.busy.flat().reduce((a, b) => a + b, 0), 3);
  assert.strictEqual(r.weeks.length, 13);
  assert.deepStrictEqual(r.weeks[12], { from: '2026-12-21', visitors: 1, views: 1 });
  assert.deepStrictEqual(r.weeks[11], { from: '2026-12-14', visitors: 0, views: 0 });
  assert.deepStrictEqual(r.weeks[10], { from: '2026-12-07', visitors: 1, views: 1 });
  assert.strictEqual(r.months.length, 12);
  assert.deepStrictEqual(r.months.slice(-2), [{ month: '2026-11', visitors: 1, views: 1 }, { month: '2026-12', visitors: 2, views: 2 }]);
});
