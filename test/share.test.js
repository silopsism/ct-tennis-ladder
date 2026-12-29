'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Share = require('../share.js');

const view = {
  today: '2026-12-09',
  players: {
    a: { name: 'Ann A.', club: 'Claremont', rank: 3, bestRank: 2, stats: { played: 2, wins: 1, losses: 1, winRate: 0.5, form: ['L', 'W'], streak: 1, upsets: 1 }, mv30: 2, profile: { photo: '/photos/x.jpg' } },
    b: { name: 'Ben B.', club: 'Wynberg', rank: 1, joined: '2026-11-29', stats: { played: 0 } },
    c: { name: 'Cal C.', rank: 7, stats: {} },
    d: { name: 'Dan D.', rank: 6, stats: {} },
  },
  fixtures: [
    { id: 'C1', challenger: 'a', defender: 'b', status: 'confirmed', matchDate: '2026-12-13', time: '2pm', venue: 'Claremont' },
    { id: 'C3', challenger: 'c', defender: 'd', status: 'confirmed', matchDate: '2026-12-12', time: '17:00' },
    { id: 'C2', challenger: 'b', defender: 'a', status: 'played', issued: '2026-12-01', matchDate: '2026-12-03' },
  ],
  matches: [{ date: '2026-12-03', w: 'a', l: 'b', score: '6-4 6-3', counts: true, moved: 2, wRank: 3, lRank: 1 }],
};

test('a player: rank, club, record, photo', () => {
  const c = Share.card(['p', 'a'], view, []);
  assert.equal(c.title, '#3 Ann A. · Claremont');
  assert.equal(c.line, 'Won 1 of 2 (50%) · form L W · up 2 in 30 days · best #2 · 1 upset');
  assert.equal(Share.card(['p', 'b'], view, []).line, 'No matches yet, on the ladder since 29 Nov');
  assert.equal(c.photo, '/photos/x.jpg');
  assert.equal(c.to, '#/p/a');
  assert.deepEqual(c.pic.tiles.map(t => t[1]), ['1–1', '50%', '0–0', '#2']);
  assert.equal(c.pic.chip, 'Visitor');
});

test('a match: the feature (here the Title match) says so; day and time; being moved', () => {
  assert.equal(Share.card(['f', 'C1'], view, []).title, '★ Title match: #3 Ann A. v #1 Ben B.');
  assert.equal(Share.card(['f', 'C3'], view, []).title, '#7 Cal C. v #6 Dan D.');
  assert.equal(Share.card(['f', 'C3'], view, ['C1']).title, '★ Feature match: #7 Cal C. v #6 Dan D.');
  assert.match(Share.card(['f', 'C1'], view, []).line, /^Sun 13 Dec, 14:00 · Claremont/);
  assert.match(Share.card(['f', 'C1'], view, ['C1']).line, /^Being moved/);
});

test('a played match shows its result; a result links to its place on Results', () => {
  const c = Share.card(['f', 'C2'], view, []);
  assert.equal(c.title, 'Ann A. beat Ben B. 6-4 6-3');
  assert.match(c.line, /Ann A\. is the new #1/);
  assert.equal(c.to, '#/results/m/2026-12-03~a~b');
  assert.equal(c.pic.note, 'THE NEW #1');
  assert.deepEqual(c.pic.sides.map(x => x.rank), [3, 1]); // the ranks going into the match
  assert.deepEqual(Share.card(['r', '2026-12-03', 'a', 'b'], view, []), c);
});

test('unknown links fall back to the site card, and the page escapes', () => {
  assert.equal(Share.card(['p', 'nobody'], view, []), null);
  const html = Share.page({ title: '<b>"x"</b>', line: 'y', to: '#/p/a' }, 'https://s', '/s/p/a', '/card.jpg');
  assert.match(html, /&lt;b&gt;&quot;x&quot;&lt;\/b&gt;/);
  assert.match(html, /og:image" content="https:\/\/s\/card.jpg"/);
  assert.match(Share.page(null, 'https://s', '/s/x', '/card.jpg'), /location.replace\("\/"\)/);
  const drawn = Share.page({ title: 't', line: 'l', to: '#/p/a', photo: '/photos/x.jpg' }, 'https://s', '/s/p/a', '/card.jpg', '/s/p/a/pic.jpg?v=1');
  assert.match(drawn, /og:image" content="https:\/\/s\/s\/p\/a\/pic.jpg\?v=1"/);
  assert.match(drawn, /summary_large_image/);
});

test('an invite: who sends it, the ladder in numbers, and it opens the Join page', () => {
  const v = { ...view, ladder: ['b', 'a', 'c', 'd'] };
  const c = Share.card(['i', 'a'], v, []);
  assert.equal(c.title, 'Ann A. invites you to the Cape Town Challengers Ladder');
  assert.equal(c.to, '#/invite/a');
  assert.equal(c.photo, '/photos/x.jpg');
  assert.equal(c.pic.kind, 'invite');
  assert.deepEqual(c.pic.tiles, [['Players', '4'], ['Matches', '1'], ['Clubs', '2']]);
  assert.equal(Share.card(['i', 'nobody'], v, []), null);
});

test('an external match between the best-ranked pair is the feature, never the Title match', () => {
  const v = { ...view, outside: [{ id: 'X1', challenger: 'a', defender: 'b', outside: true, label: 'TSA tournament', event: 'Eden Masters', status: 'confirmed', matchDate: view.fixtures.find(f => f.id === 'C1').matchDate, time: '09:00', venue: 'George TC' }], fixtures: view.fixtures.filter(f => f.id !== 'C1') };
  const c = Share.card(['f', 'X1'], v, []);
  assert.equal(c.title, '★ Feature match: #3 Ann A. v #1 Ben B.');
  assert.match(c.line, /^Eden Masters · Sun 13 Dec/);
});

test('one address: pages at the others move to it, with their path; files, the API and local copies stay', () => {
  const to = (host, p, h = {}, method = 'GET') => Share.moveTo(method, { host, ...h }, new URL(p, 'http://x'));
  assert.equal(to('ladder.salwood.co.za', '/'), 'https://challengersladder.co.za/');
  assert.equal(to('www.challengersladder.co.za', '/s/p/ann-a?x=1'), 'https://challengersladder.co.za/s/p/ann-a?x=1');
  assert.equal(to('challengersladder.co.za', '/', { 'cf-visitor': '{"scheme":"http"}' }), 'https://challengersladder.co.za/');
  assert.equal(to('challengersladder.co.za', '/', { 'cf-visitor': '{"scheme":"https"}' }), '');
  assert.equal(to('challengersladder.co.za', '/', { 'x-forwarded-proto': 'http' }), ''); // the proxies' own http: never a loop
  assert.equal(to('ladder.salwood.co.za', '/api/ladder'), '');
  assert.equal(to('ladder.salwood.co.za', '/', {}, 'POST'), '');
  assert.equal(to('ladder.salwood.co.za', '//evil.example/'), 'https://challengersladder.co.za/'); // never off the site
  assert.equal(to('localhost:8419', '/'), '');
});

test('share pages stay out of search results', () => {
  assert.match(Share.page(null, 'https://s', '/s/x', '/card.jpg'), /name="robots" content="noindex"/);
});
