'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Features = require('../features.js');

const stats = o => ({ wins: 0, losses: 0, winRate: 0, setsW: 0, setsL: 0, gamesW: 0, gamesL: 0, tbW: 0, tbL: 0, bestStreak: 0, spotsGained: 0, ...o });
const m = (date, w, l, score, o = {}) => ({ date, w, l, score, type: 'challenge', counts: true, wRank: 3, lRank: 2, moved: 0, ...o });
const view = () => ({
  today: '2026-12-25', ladder: ['a', 'b', 'c'],
  players: {
    a: { name: 'Ann A', rank: 1, history: [['2026-11-29', 3], ['2026-12-10', 1]], stats: stats({ wins: 2, losses: 1, winRate: 2 / 3, setsW: 5, setsL: 3, gamesW: 30, gamesL: 28, bestStreak: 2, spotsGained: 2 }) },
    b: { name: 'Bo B', rank: 2, history: [['2026-11-29', 1], ['2026-12-10', 2]], stats: stats({ wins: 1, losses: 2, winRate: 1 / 3, setsW: 3, gamesW: 28 }) },
    c: { name: 'Cy C', rank: 3, history: [['2026-11-29', 3]], stats: stats() },
  },
  // Newest first, as the site has them.
  matches: [
    m('2026-12-20', 'b', 'a', '6-4 4-6 [11-9]'),
    m('2026-12-15', 'a', 'b', '6-0 ret.', { wRank: 1 }),
    m('2026-12-12', 'a', 'c', '', { type: 'forfeit', moved: 9 }),
    m('2026-12-10', 'a', 'b', '3-6 6-3 7-5', { lRank: 1, moved: 2 }),
    m('2026-12-01', 'a', 'b', '3-6 6-3 1-0', { counts: false }),
  ],
  fixtures: [{ status: 'played', matchDate: '2026-12-10', challenger: 'a', defender: 'b', venue: 'Claremont' }],
});

test('the text of a feature: questions, stats (with a heading of the Director’s own) and answers', () => {
  assert.deepEqual(Features.part('Q: Why tennis?'), { q: 'Why tennis?' });
  assert.deepEqual(Features.part('[stat: climb]'), { stat: 'climb', head: '' });
  assert.deepEqual(Features.part('[Stat:games | Lost more, won anyway ]'), { stat: 'games', head: 'Lost more, won anyway' });
  assert.deepEqual(Features.part('[stat: nonsense]'), { text: '[stat: nonsense]' });
  assert.deepEqual(Features.part('Quite: a lot.'), { text: 'Quite: a lot.' });
});

test('how a match was decided', () => {
  assert.deepEqual(Features.decider('3-6 7-5 [10-3]'), { a: 10, b: 3, tb: true });
  assert.deepEqual(Features.decider('3-6 6-3 7-5'), { a: 7, b: 5, tb: false });
  assert.equal(Features.decider('6-3 6-3'), null);
  assert.equal(Features.decider('3-6 6-3 2-2 ret.'), null, 'stopped before it was decided');
});

test('one player’s stats: forfeits and results that don’t count are left out', () => {
  const s = Features.stats(view(), 'a');
  assert.deepEqual([s.at, s.rank, s.of, s.record, s.places], ['2026-12-25', 1, 3, '2–1', '+2']);
  assert.deepEqual(s.climb.h, [['2026-11-29', 3], ['2026-12-10', 1], ['2026-12-25', 1]]);
  assert.deepEqual(s.climb.wins, [{ d: '2026-12-10', o: 'b', r: 1 }, { d: '2026-12-15', o: 'b', r: 1 }]);
  assert.deepEqual([s.pressure.won, s.pressure.lost, s.pressure.allTb, s.pressure.back], [1, 1, false, 1]);
  assert.deepEqual(s.pressure.list[1], { d: '2026-12-20', o: 'b', won: false, us: 9, them: 11, tb: true });
  assert.deepEqual([s.win.o, s.win.up, s.win.from, s.win.to, s.win.venue], ['b', 2, 3, 1, 'Claremont']);
  assert.equal(s.standing.length, 4);
  assert.ok(s.standing.every(x => x.pos === 1));
});

test('nothing to show yet: each stat is null, and no such player is null', () => {
  const s = Features.stats(view(), 'c');
  for (const k of Features.KEYS) assert.equal(s[k], null, k);
  assert.equal(Features.stats(view(), 'nobody'), null);
});
