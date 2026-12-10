'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Roundup = require('../roundup.js');

// Four players; in the week Cy (#3) beats Al (#1) and takes #1: Al and Bo are pushed down one each.
// A week earlier Al had climbed from #2 to #1 over Bo. Di didn't play at all, but drops for a break.
const view = {
  today: '2026-12-10',
  matches: [
    { date: '2026-12-01', w: 'al', l: 'bo', wRank: 2, lRank: 1, moved: 1, counts: true, type: 'challenge', score: '6-4 6-4' },
    { date: '2026-12-08', w: 'cy', l: 'al', wRank: 3, lRank: 1, moved: 2, counts: true, type: 'challenge', score: '6-4 4-6 [10-8]' },
    { date: '2026-12-09', w: 'bo', l: 'di', wRank: 3, lRank: 4, moved: 0, counts: false, type: 'friendly', score: '6-0 6-0' },
  ],
  players: {
    al: { name: 'Al A.', joined: '2026-11-01', history: [['2026-11-01', 2], ['2026-12-01', 1], ['2026-12-08', 2]] },
    bo: { name: 'Bo B.', joined: '2026-11-01', history: [['2026-11-01', 1], ['2026-12-01', 2], ['2026-12-08', 3]] },
    cy: { name: 'Cy C.', joined: '2026-11-01', history: [['2026-11-01', 3], ['2026-12-08', 1]] },
    di: { name: 'Di D.', joined: '2026-12-05', history: [['2026-12-05', 4], ['2026-12-09', 5]] },
  },
};

test('the headline is the new #1, and how long the old one held it', () => {
  const wk = Roundup.week(view);
  assert.equal(wk.end, '2026-12-10');
  assert.equal(wk.from, '2026-12-04');
  assert.equal(wk.res.length, 1);
  assert.equal(wk.top.kind, 'top');
  assert.equal(wk.top.text, 'Cy C. is the new #1');
  assert.equal(wk.top.days, 7);
  assert.equal(Roundup.sub(wk.top, n => `${n} places`), 'Came from #3 to knock Al A. off the top after 7 days, in a match tie-break, 6-4 4-6 [10-8].');
});

test('movers count only players\' own matches', () => {
  const moves = Object.fromEntries(Roundup.week(view).moves.map(x => [x.k, x.n]));
  // Bo was pushed down by Cy's climb and Di by a break, without playing a ladder match: neither is a mover.
  assert.deepEqual(moves, { cy: 2, al: -1 });
});

test('an earlier week, and new players', () => {
  const wk = Roundup.week(view, '2026-12-03');
  assert.equal(wk.current, false);
  assert.equal(wk.top.kind, 'top');
  assert.equal(wk.top.text, 'Al A. is the new #1');
  assert.deepEqual(Roundup.week(view).fresh, ['di']);
  assert.equal(Roundup.range('2026-11-28', '2026-12-04'), 'Sat 28 Nov – Fri 4 Dec');
});

test('each mover carries his whole week, knock-ons included, when it can be told', () => {
  // Xa climbs one place over Yo, but a new player came in above both earlier in the week: Xa is level on the
  // week, Yo down two. Zu's history starts again mid-week (the Director placed him), so his week can't be told.
  const v = {
    today: '2026-12-10',
    matches: [
      { date: '2026-12-08', w: 'xa', l: 'yo', wRank: 4, lRank: 3, moved: 1, counts: true, type: 'challenge', score: '6-3 6-3' },
      { date: '2026-12-09', w: 'xa', l: 'zu', wRank: 3, lRank: 2, moved: 1, counts: true, type: 'challenge', score: '6-3 6-3' },
    ],
    players: {
      xa: { name: 'Xa X.', joined: '2026-11-01', history: [['2026-11-01', 3], ['2026-12-05', 4], ['2026-12-08', 3], ['2026-12-09', 2]] },
      yo: { name: 'Yo Y.', joined: '2026-11-01', history: [['2026-11-01', 2], ['2026-12-05', 3], ['2026-12-08', 4]] },
      zu: { name: 'Zu Z.', joined: '2026-11-01', history: [['2026-12-07', 2], ['2026-12-09', 3]] },
      nu: { name: 'Nu N.', joined: '2026-12-05', history: [['2026-12-05', 1]] },
    },
  };
  const moves = Object.fromEntries(Roundup.week(v).moves.map(x => [x.k, [x.n, x.week]]));
  assert.deepEqual(moves, { xa: [2, 1], yo: [-1, -2], zu: [-1, null] });
});
