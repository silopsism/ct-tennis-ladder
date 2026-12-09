'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Share = require('../share.js');

const view = {
  players: {
    a: { name: 'Ann A.', club: 'Claremont', rank: 3, bestRank: 2, stats: { played: 2, wins: 1, losses: 1 }, profile: { photo: '/photos/x.jpg' } },
    b: { name: 'Ben B.', club: 'Wynberg', rank: 1, stats: { played: 0 } },
  },
  fixtures: [
    { id: 'C1', challenger: 'a', defender: 'b', status: 'confirmed', matchDate: '2026-12-13', time: '2pm', venue: 'Claremont' },
    { id: 'C2', challenger: 'b', defender: 'a', status: 'played', issued: '2026-12-01', matchDate: '2026-12-03' },
  ],
  matches: [{ date: '2026-12-03', w: 'a', l: 'b', score: '6-4 6-3', counts: true, moved: 2, wRank: 3, lRank: 1 }],
};

test('a player: rank, club, record, photo', () => {
  const c = Share.card(['p', 'a'], view, []);
  assert.equal(c.title, '#3 Ann A. · Claremont');
  assert.match(c.line, /^1 win, 1 loss · best #2 · /);
  assert.equal(c.photo, '/photos/x.jpg');
  assert.equal(c.to, '#/p/a');
});

test('a match: title match, day and time; being moved', () => {
  assert.equal(Share.card(['f', 'C1'], view, []).title, 'Title match: #3 Ann A. v #1 Ben B.');
  assert.match(Share.card(['f', 'C1'], view, []).line, /^Sun 13 Dec, 14:00 · Claremont/);
  assert.match(Share.card(['f', 'C1'], view, ['C1']).line, /^Being moved/);
});

test('a played match shows its result; a result links to its place on Results', () => {
  const c = Share.card(['f', 'C2'], view, []);
  assert.equal(c.title, 'Ann A. beat Ben B. 6-4 6-3');
  assert.match(c.line, /Ann A\. is the new #1/);
  assert.equal(c.to, '#/results/m/2026-12-03~a~b');
  assert.deepEqual(Share.card(['r', '2026-12-03', 'a', 'b'], view, []), c);
});

test('unknown links fall back to the site card, and the page escapes', () => {
  assert.equal(Share.card(['p', 'nobody'], view, []), null);
  const html = Share.page({ title: '<b>"x"</b>', line: 'y', to: '#/p/a' }, 'https://s', '/s/p/a', '/card.jpg');
  assert.match(html, /&lt;b&gt;&quot;x&quot;&lt;\/b&gt;/);
  assert.match(html, /og:image" content="https:\/\/s\/card.jpg"/);
  assert.match(Share.page(null, 'https://s', '/s/x', '/card.jpg'), /location.replace\("\/"\)/);
});
