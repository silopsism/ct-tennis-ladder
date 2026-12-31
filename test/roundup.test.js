'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Roundup = require('../roundup.js');

// Four players; in the week Cy (#3) beats Al (#1) and takes #1: Al and Bo are pushed down one each.
// A week earlier Al had climbed from #2 to #1 over Bo. Di didn't play at all, but drops for a break.
// Monday 14 Dec: the latest complete week is Mon 7 – Sun 13 Dec.
const view = {
  today: '2026-12-14',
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
  assert.equal(wk.end, '2026-12-13');
  assert.equal(wk.from, '2026-12-07');
  assert.equal(wk.current, true);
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
  const wk = Roundup.week(view, '2026-12-03'); // any day in it: the week is Mon 30 Nov – Sun 6 Dec
  assert.deepEqual([wk.from, wk.end, wk.current], ['2026-11-30', '2026-12-06', false]);
  assert.equal(wk.top.kind, 'top');
  assert.equal(wk.top.text, 'Al A. is the new #1');
  assert.deepEqual(wk.fresh, ['di']);
  assert.deepEqual(Roundup.week(view).fresh, []);
  assert.equal(Roundup.week(view, '2026-12-20').end, '2026-12-13', 'a week not over yet: the latest');
  assert.equal(Roundup.range('2026-11-28', '2026-12-04'), 'Sat 28 Nov – Fri 4 Dec');
});

test('the last 7 days roll day by day, across the weeks', () => {
  // Monday 14 Dec: Tue 8 – Mon 14 Dec, so Cy's win on the 8th is in, and the 1st isn't.
  const r = Roundup.recent(view);
  assert.deepEqual([r.from, r.end, r.current], ['2026-12-08', '2026-12-14', true]);
  assert.equal(r.top.text, 'Cy C. is the new #1');
  // A day later the 8th has rolled out: a quiet few days, though the week's Round-up still has it.
  const next = Roundup.recent({ ...view, today: '2026-12-15' });
  assert.deepEqual([next.from, next.res.length, next.top], ['2026-12-09', 0, null]);
  assert.equal(Roundup.week({ ...view, today: '2026-12-15' }).top.text, 'Cy C. is the new #1');
});

test('each mover carries his whole week, knock-ons included, when it can be told', () => {
  // Xa climbs one place over Yo, but a new player came in above both earlier in the week: Xa is level on the
  // week, Yo down two. Zu's history starts again mid-week (the Director placed him), so his week can't be told.
  const v = {
    today: '2026-12-14',
    matches: [
      { date: '2026-12-08', w: 'xa', l: 'yo', wRank: 4, lRank: 3, moved: 1, counts: true, type: 'challenge', score: '6-3 6-3' },
      { date: '2026-12-09', w: 'xa', l: 'zu', wRank: 3, lRank: 2, moved: 1, counts: true, type: 'challenge', score: '6-3 6-3' },
    ],
    players: {
      xa: { name: 'Xa X.', joined: '2026-11-01', history: [['2026-11-01', 3], ['2026-12-07', 4], ['2026-12-08', 3], ['2026-12-09', 2]] },
      yo: { name: 'Yo Y.', joined: '2026-11-01', history: [['2026-11-01', 2], ['2026-12-07', 3], ['2026-12-08', 4]] },
      zu: { name: 'Zu Z.', joined: '2026-11-01', history: [['2026-12-07', 2], ['2026-12-09', 3]] },
      nu: { name: 'Nu N.', joined: '2026-12-07', history: [['2026-12-07', 1]] },
    },
  };
  const moves = Object.fromEntries(Roundup.week(v).moves.map(x => [x.k, [x.n, x.week]]));
  assert.deepEqual(moves, { xa: [2, 1], yo: [-1, -2], zu: [-1, null] });
});

test('the Round-up rolls over at 10pm on Sunday, Cape Town time', () => {
  const at = (day, hhmm) => ({ day, mins: +hhmm.slice(0, 2) * 60 + +hhmm.slice(3) });
  assert.equal(Roundup.latestEnd('2026-12-10', at('2026-12-10', '12:00')), '2026-12-06', 'Thursday: last week');
  assert.equal(Roundup.latestEnd('2026-12-13', at('2026-12-13', '21:59')), '2026-12-06', 'Sunday before 10pm: still last week');
  assert.equal(Roundup.latestEnd('2026-12-13', at('2026-12-13', '22:00')), '2026-12-13', 'Sunday from 10pm: the week just ending');
  assert.equal(Roundup.latestEnd('2026-12-14', at('2026-12-14', '00:30')), '2026-12-13');
});

test('a new player is welcomed in the week of his Joined date, whatever the Director corrects later', () => {
  const v = { today: '2026-12-14', matches: [], settings: { launchDate: '2026-11-29' }, players: {
    ch: { name: 'Ch C.', joined: '2026-11-29', history: [['2026-11-29', 16], ['2026-12-08', 14]] },
    ja: { name: 'Ja J.', joined: '2026-12-05', history: [['2026-12-05', 46], ['2026-12-08', 17]] },
  } };
  assert.deepEqual(Roundup.week(v, '2026-12-06').fresh, ['ja']);
  assert.deepEqual(Roundup.week(v).fresh, []);
});

test('no welcome for someone who left the ladder before playing a match', () => {
  const gone = { ...view, players: { ...view.players, di: { ...view.players.di, rank: 0, stats: { played: 0 } } } };
  assert.deepEqual(Roundup.week(gone, '2026-12-03').fresh, []);
  const played = { ...view, players: { ...view.players, di: { ...view.players.di, rank: 0, stats: { played: 1 } } } };
  assert.deepEqual(Roundup.week(played, '2026-12-03').fresh, ['di'], 'he played before leaving: he did join');
});

test('days without a result: the festive break looks back at its month, then the new year until its first result', () => {
  const p = (joined, club) => ({ name: 'X', joined, club, history: [] });
  const m = (date, w, l, type = 'challenge') => ({ date, w, l, wRank: 1, lRank: 2, moved: 0, counts: true, type, score: '6-4 6-4' });
  const v = {
    today: '2026-12-31', settings: { festiveFrom: '2026-12-19', festiveTo: '2027-01-03', launchDate: '2026-11-29' },
    ladder: ['a', 'b', 'c', 'd'], players: { a: p('2026-11-29', 'Claremont'), b: p('2026-11-29', 'claremont '), c: p('2026-12-02', 'Fish Hoek'), d: p('2026-12-31', '') },
    matches: [m('2026-12-03', 'c', 'a'), m('2026-12-05', 'c', 'b'), m('2026-12-08', 'c', 'a'), m('2026-12-09', 'a', 'd', 'forfeit')],
  };
  const home = x => Roundup.quiet(x, Roundup.recent(x), true);
  // d lost, if only by forfeit: the newcomers aren't unbeaten.
  assert.deepEqual(home(v).tiles, [[3, 'played a match'], [1, 'won a match'], [2, 'clubs'], [3, 'matches']]);
  const w = { ...v, matches: v.matches.slice(0, 3) }, q = home(w);
  assert.deepEqual(q.words, ['Enjoying the', 'festive break']);
  assert.equal(q.kick, 'Festive break · 19 Dec – 3 Jan');
  assert.equal(q.label, 'December');
  assert.equal(q.sub, '4 players after our first full month, and December’s newcomers haven’t lost yet.');
  assert.deepEqual(q.tiles[3], ['3/3', 'newcomer wins']);
  // On the last day of the break, and the day after.
  assert.equal(home({ ...w, today: '2027-01-03' }).label, 'December');
  const jan = home({ ...w, today: '2027-01-04' });
  assert.deepEqual(jan.words, ['New year,', 'new climbs']);
  assert.equal(jan.tiles, undefined);
  assert.equal(jan.sub, 'The festive break is over. The first results of 2027 will show here.');
  // A result takes over, and the new year's words don't come back after it, nor run on for ever.
  assert.equal(home({ ...w, matches: [...w.matches, m('2026-12-30', 'a', 'b')] }), null);
  assert.equal(home({ ...w, today: '2027-01-20', matches: [...w.matches, m('2027-01-05', 'a', 'b')] }), null);
  assert.equal(home({ ...w, today: '2027-02-15' }), null);
  assert.equal(home({ ...w, today: '2026-12-18' }), null);
  // The weekly Round-ups: a week in the break says so, the one after doesn't; no dates set, no break.
  const wk = end => Roundup.quiet({ ...w, today: '2027-01-20' }, Roundup.week({ ...w, today: '2027-01-20' }, end));
  assert.deepEqual(wk('2027-01-03').words, ['Enjoying the', 'festive break']);
  assert.equal(wk('2027-01-10'), null);
  assert.equal(home({ ...w, settings: {} }), null);
});

test('any result makes the headline when nobody climbed or defended', () => {
  const p = name => ({ name, joined: '2026-11-01', history: [] });
  const base = { w: 'a', l: 'b', wRank: 4, lRank: 11, moved: 0, counts: true, type: 'tsa', date: '2027-01-06', score: '6-0 6-3', event: 'Eden Super 6 Masters' };
  const say = (...ms) => {
    const wk = Roundup.week({ today: '2027-01-12', matches: ms.map(m => ({ ...base, ...m })), players: { a: p('Al A.'), b: p('Bo B.'), c: p('Cy C.') } });
    return [wk.top.kind, wk.top.text, Roundup.sub(wk.top, n => `${n} places`)];
  };
  assert.deepEqual(say({}), ['win', 'Al A. beats Bo B.', '6-0 6-3 at the Eden Super 6 Masters.']);
  assert.deepEqual(say({ type: 'clubladder', event: '', label: 'Club ladder', score: '6-1 4-6 [10-7]' }), ['win', 'Al A. beats Bo B.', 'In a match tie-break, 6-1 4-6 [10-7] in the Club ladder.']);
  const placed = { w: 'c', wRank: 50, lRank: 40, placed: 40, type: 'placement', event: '', score: '6-4 6-3' };
  const wo = { type: 'forfeit', event: '', score: '', wRank: 2 };
  assert.deepEqual(say(wo), ['walkover', 'Al A. goes through', 'By walkover against Bo B.']);
  assert.deepEqual(say({ ...placed, type: 'forfeit', score: '' }), ['placed', 'Cy C. comes in at #40', 'By walkover against Bo B. in their placement match.']);
  // A placement first, then the highest-ranked winner, a walkover last; a place defended still beats them all.
  assert.deepEqual(say(wo, {}, placed), ['placed', 'Cy C. comes in at #40', 'Beat Bo B. 6-4 6-3 in their placement match.']);
  assert.equal(say(wo, { w: 'c', wRank: 9 }, {})[1], 'Al A. beats Bo B.');
  assert.equal(say(placed, {}, { type: 'challenge', event: '', w: 'c', wRank: 20, lRank: 22 })[1], 'Cy C. holds #20');
});
