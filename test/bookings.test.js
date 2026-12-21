// node --test test/bookings.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../ladder.js');
const B = require('../bookings.js');

const P = n => `P${n}`;
const HEAD = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Time', 'Venue', 'Format', 'Winner', 'Score', 'Type', 'Event', 'Notes'];
function tabs(fixtures = [], settings = []) {
  const players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position']];
  for (let i = 1; i <= 10; i++) players.push([P(i), `First${i}`, `Last${i}`, 'Claremont', '2026-10-01', i]);
  return { Players: players, Fixtures: [HEAD, ...fixtures], Settings: [['Setting', 'Value'], ['Launch Date', '2026-10-01'], ...settings] };
}
const TODAY = '2026-11-10';

test('the Settings value decides who can use online challenges', () => {
  assert.strictEqual(B.mode('').on, false);
  assert.strictEqual(B.mode('Off').on, false);
  assert.strictEqual(B.mode('Test: First2 Last2').on, false); // the old test setting now reads as off
  assert.ok(B.allowed(B.mode('On')) && B.allowed(B.mode(' on ')));
});

test('old Test rows are left out of the ladder and the bookings', () => {
  const rows = [
    ['1', '2026-11-01', 'First6 Last6', 'First2 Last2', 'Played', '2026-11-05', '', '', '', 'First6 Last6', '6-1 6-1', 'Test'],
    ['2', '2026-11-08', 'First9 Last9', 'First7 Last7', 'Requested', '', '', '', '', '', '', 'Test', '', 'Test of online challenges'],
  ];
  const m = L.build(tabs(rows), TODAY);
  assert.deepStrictEqual(m.ladder, ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10']); // #6 beating #2 in a test moves nobody
  assert.strictEqual(m.challenges.length, 0);
  assert.strictEqual(m.matches.length, 0);
  assert.strictEqual(m.warnings.length, 0);
  assert.deepStrictEqual(B.fixtures(tabs(rows), m), []);
});

test('challenge rows: real ones found by name, outside matches marked, next ID after the biggest', () => {
  const rows = [
    ['7', '2026-11-01', 'First6 Last6', 'First2 Last2', 'Confirmed', '2026-11-12', '17:00', 'Claremont', 'Full 3rd set'],
    ['12', '2026-11-02', 'First8 Last8', 'First5 Last5', 'Finalising'],
    ['13', '2026-11-03', 'First9 Last9', 'First1 Last1', 'Played', '2026-11-04', '', '', '', 'First1 Last1', '6-0 6-0', 'League'],
  ];
  const t = tabs(rows), m = L.build(t, TODAY);
  const f = B.fixtures(t, m);
  assert.deepStrictEqual(f.map(x => [x.id, x.status, x.matchDate, x.outside]), [['7', 'confirmed', '2026-11-12', false], ['12', 'finalising', '', false], ['13', 'played', '2026-11-04', true]]);
  assert.strictEqual(f[0].row, 2);
  assert.strictEqual(B.nextId(t), '14');
  assert.strictEqual(B.nextId(tabs()), '1');
});

test('times offered: dated from today to the deadline, with a time and a venue', () => {
  const ok = B.checkSlots([{ date: '2026-11-12', time: '17:30', venue: 'Claremont' }, { date: '2026-11-13', time: '9:00', venue: 'Kelvin Grove' }], TODAY, '2026-11-15');
  assert.strictEqual(ok.slots.length, 2);
  assert.match(B.checkSlots([], TODAY, '').error, /at least one/);
  assert.match(B.checkSlots([{ date: '2026-11-09', time: '17:30', venue: 'C' }], TODAY, '').error, /already gone/);
  assert.match(B.checkSlots([{ date: '2026-11-20', time: '17:30', venue: 'C' }], TODAY, '2026-11-15').error, /by 2026-11-15/);
  assert.match(B.checkSlots([{ date: '2026-11-12', time: '', venue: 'C' }], TODAY, '').error, /time/);
  assert.match(B.checkSlots([{ date: '2026-11-12', time: '17:00', venue: '' }], TODAY, '').error, /venue/);
  assert.match(B.checkSlots(Array(4).fill({ date: '2026-11-12', time: '17:00', venue: 'C' }), TODAY, '').error, /up to three/);
});

test('results open an hour before the match, whichever way the time is typed', () => {
  assert.deepStrictEqual(['10:30am', '17:00pm', '16:00', '5pm', '12:00pm', '12am', '', 'after work', '25:00'].map(B.minutesOf), [630, 1020, 960, 1020, 720, 0, null, null, null]);
  assert.strictEqual(B.resultFrom({ matchDate: '2026-12-06', time: '16:00' }), '2026-12-06T15:00');
  assert.strictEqual(B.resultFrom({ matchDate: '2026-12-06', time: '12:30am' }), '2026-12-05T23:30');
  assert.strictEqual(B.resultFrom({ matchDate: '2026-12-06', time: '' }), '2026-12-06T00:00');
  assert.strictEqual(B.resultFrom({ matchDate: '', time: '16:00' }), '');
});

test('every scheduled match shows on both players’ pages for its result, whatever online challenges are set to', () => {
  const rows = [
    ['1', '2026-11-01', 'First2 Last2', 'First5 Last5', 'Confirmed', '2026-11-12', '16:00', 'C', '', '', '', 'Challenge'], // booked (Fin typed it in)
    ['2', '2026-11-01', 'First2 Last2', 'First7 Last7', 'Confirmed', '2026-11-12', '16:00', 'C', '', '', '', 'Challenge'],
    ['3', '2026-11-01', 'First2 Last2', 'First5 Last5', 'Requested', '', '', '', '', '', '', 'Challenge'], // not booked yet
    ['4', '2026-11-08', 'First5 Last5', 'First2 Last2', 'Finalising', '', '', '', '', '', '', 'Test'],
    ['5', '', 'First2 Last2', 'First9 Last9', '', '2026-11-14', '10:00', 'Kelvin Grove', '', '', '', 'League', 'WP League'], // an outside match with a date
    ['6', '', 'First2 Last2', 'First9 Last9', '', '2026-11-01', '', '', '', 'First2 Last2', '6-1 6-1', 'League'], // already played
    ['7', '', 'First2 Last2', 'Someone Else', '', '2026-11-14', '', '', '', '', '', 'TSA'], // not a ladder player: nobody to confirm it
    ['8', '', 'First2 Last2', 'First9 Last9', '', '', '', '', '', '', '', 'League'], // no date yet
  ];
  const t = tabs(rows), m = L.build(t, TODAY), list = B.fixtures(t, m);
  const ids = (md, id) => B.shown(list, md, id).map(x => [x.f.id, x.resultOnly]);
  assert.deepStrictEqual(ids(B.mode('Off'), 'P2'), [['1', true], ['2', true], ['5', true]]);
  assert.deepStrictEqual(ids(B.mode('Off'), 'P9'), [['5', true]]);
  assert.deepStrictEqual(ids(B.mode('On'), 'P2'), [['1', false], ['2', false], ['3', false], ['5', true]]);
  assert.strictEqual(list.find(f => f.id === '5').event, 'WP League');
});

test('scores are written from the winner’s side', () => {
  assert.deepStrictEqual(B.checkScore('6-4 3-6 10-7'), { score: '6-4 3-6 10-7' });
  assert.deepStrictEqual(B.checkScore('4-6 6-3 7-10'), { score: '6-4 3-6 10-7' });
  assert.deepStrictEqual(B.checkScore('6-3 6-2'), { score: '6-3 6-2' });
  assert.ok(B.checkScore('won easily').error);
  assert.ok(B.checkScore('6-4 4-6').error);
  // A retirement: its sets can't say who won, so the side the winner's games are on is given.
  assert.deepStrictEqual(B.checkScore('6-3 3-6 2-2 ret', false), { score: '3-6 6-3 2-2 ret.' });
  assert.deepStrictEqual(B.checkScore('3-6 6-3 2-2 ret', true), { score: '3-6 6-3 2-2 ret.' });
  assert.deepStrictEqual(B.checkScore('3-6 1-0 ret', true), { score: '3-6 1-0 ret.' });
});

test('a no-result score is kept as played, turned to the challenger’s side, and can’t have a winner', () => {
  assert.deepStrictEqual(B.checkNoResult('6-4 4-6', false), { score: '6-4 4-6' });
  assert.deepStrictEqual(B.checkNoResult('6-4, 4-6, 2-1', true), { score: '4-6 6-4 1-2' });
  assert.deepStrictEqual(B.checkNoResult('6-4 5-3', false), { score: '6-4 5-3' }, 'the second set was never finished');
  assert.match(B.checkNoResult('6-4 6-3', false).error, /winner/);
  assert.ok(B.checkNoResult('', false).error);
});

test('the store keeps offers, a result and a dispute, and settles them', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bookings-')), 'bookings.json');
  const s = B.makeStore(file);
  s.offer('7', 'P6', [{ date: '2026-11-12', time: '17:00', venue: 'Claremont' }], 'Full 3rd set');
  s.report('7', 'P2', 'P2', '6-4 6-4', '2026-11-12');
  s.dispute('7', 'P6', 'I won');
  const again = B.makeStore(file); // read back from disk
  assert.strictEqual(again.get('7').offers.by, 'P6');
  assert.strictEqual(again.get('7').report.winner, 'P2');
  assert.strictEqual(again.get('7').dispute.why, 'I won');
  again.rename('P6', 'P66');
  assert.strictEqual(again.get('7').offers.by, 'P66');
  again.settle('7');
  assert.ok(!again.get('7').report && !again.get('7').offers && !again.get('7').dispute);
});

test('suggestions: only players you can challenge, best first, with reasons', () => {
  const m = L.build(tabs(), TODAY);
  const view = L.publicView(m);
  const me = view.ladder[7]; // #8
  const s = L.suggest(view, me, { limit: 5 });
  assert.deepStrictEqual(s.map(x => x.rank), [4, 5, 6, 7]); // the 4 above, the biggest climb first when all else is equal
  assert.ok(s[0].why.includes("Hasn't played a ladder match yet"));
  assert.ok(s[0].why.includes("You haven't played each other"));
  assert.strictEqual(L.suggest(view, me, { limit: 2 }).length, 2);
  // Someone already arranging another challenge goes down the list.
  const busy = { ...view, awaiting: { [view.ladder[3]]: ['9'] } };
  assert.notStrictEqual(L.suggest(busy, me)[0].key, view.ladder[3]);
  // A challenge of your own booked this week doesn't stop you lining up next week's.
  const fx = (id, challenger, defender, status, matchDate) => ({ id, challenger, defender, status, matchDate });
  const lined = { ...view, fixtures: [fx('5', me, view.ladder[0], 'confirmed', '2026-11-12')] };
  assert.strictEqual(L.suggest(lined, me).length, 3);
  // With four being arranged there's nobody, unless the preview leaves your own limits out.
  const full = { ...view, fixtures: [0, 1, 2, 3].map(i => fx(String(5 + i), me, view.ladder[i], 'requested', '')) };
  assert.strictEqual(L.suggest(full, me).length, 0);
  assert.strictEqual(L.suggest(full, me, { ignoreOwn: true }).length, 3);
});

test('suggestions fill up to three with players locked out for now, and the day each opens up', () => {
  const m = L.build(tabs(), TODAY);
  const view = L.publicView(m);
  const me = view.ladder[7]; // #8: #4 to #7 are in range
  // Fewer than three free today: rematch cooldowns fill the gap, soonest first, from the day each one ends.
  const cool = view.settings.rematchCooldownDays, pair = i => [me, view.ladder[i]].sort().join('|');
  const met = { ...view, lastMet: { [pair(3)]: L.addDays(TODAY, -5), [pair(4)]: L.addDays(TODAY, -1), [pair(5)]: L.addDays(TODAY, -3) } };
  const s = L.suggest(met, me);
  assert.deepStrictEqual(s.map(x => [x.rank, x.opens || '']), [[7, ''], [4, L.addDays(TODAY, cool - 5)], [6, L.addDays(TODAY, cool - 3)]]);
  assert.match(s[1].lock, /rematch cooldown/);
  // An unavailable player with an end date opens up when he's back in under 7 days (free: 6 days before he's back).
  const until = L.addDays(TODAY, 10), free = L.addDays(until, -5);
  const frozen = { ...view, players: { ...view.players, [view.ladder[6]]: { ...view.players[view.ladder[6]], frozen: { label: 'Injury', until, free, canIssue: true } } } };
  assert.strictEqual(L.opensOn(frozen, me, view.ladder[6]).date, free);
  // Nobody free today because you've made one this week and next (Tue 10 Nov: the window runs to Fri 20 Nov): all
  // three open the day the window reaches a free week (Fri 13 Nov, to Mon 23 Nov), with the reason.
  const booked = { ...view, fixtures: [['5', '2026-11-12'], ['6', '2026-11-18']].map(([id, d], i) => ({ id, challenger: me, defender: view.ladder[i], status: 'confirmed', matchDate: d })) };
  const t = L.suggest(booked, me);
  assert.strictEqual(t.length, 3);
  assert.ok(t.every(x => x.opens === '2026-11-13' && /One challenge you make a week/.test(x.lock)), JSON.stringify(t));
  // A freeze with no end date, or a rule that never lifts (below you), isn't suggested.
  const open = { ...view, players: { ...view.players, [view.ladder[6]]: { ...view.players[view.ladder[6]], frozen: { label: 'Injury', canIssue: true } } } };
  assert.ok(!L.suggest(open, me, { limit: 9 }).some(x => x.key === view.ladder[6]));
  assert.strictEqual(L.opensOn(view, me, view.ladder[9]), null);
});

test('suggestions notice when two players are free at the same times', () => {
  const m = L.build(tabs(), TODAY);
  const view = L.publicView(m);
  const me = view.ladder[7], them = view.ladder[6];
  view.players[me] = { ...view.players[me], profile: { times: 'Weekday evenings after 6' } };
  view.players[them] = { ...view.players[them], profile: { times: 'Tues and Thurs evenings, Saturday mornings' } };
  const s = L.suggest(view, me, { limit: 5 }).find(x => x.key === them);
  assert.ok(s.why.includes("You're both free weekday evenings"), s.why.join('; '));
  assert.deepStrictEqual([...L.timeTags('Saturday mornings')].sort(), ['morning', 'weekend']);
});

test('a time awaiting approval is still being arranged; an agreed result waits for the Director, not the checks', () => {
  const rows = [['7', '2026-11-08', 'First6 Last6', 'First4 Last4', 'Awaiting approval', '2026-11-12', '17:00', 'Claremont', 'Full 3rd set', '', '', 'Challenge']];
  const t = tabs(rows), m = L.build(t, TODAY);
  assert.strictEqual(m.challenges[0].status, 'finalising'); // public pages: not confirmed yet, nobody blocked
  const [f] = B.fixtures(t, m);
  assert.strictEqual(f.status, 'approval');
  assert.ok(!B.scheduled(f)); // no result until the time is approved
  assert.strictEqual(B.shown([f], B.mode('On', m), 'P6').length, 1);

  const s = B.makeStore('');
  s.report('7', 'P6', 'P6', '6-4 6-4', '2026-11-05');
  s.agree('7');
  assert.ok(s.get('7').report.agreed);
  const done = { ...f, status: 'confirmed' };
  assert.strictEqual(B.checks(s, [done], x => x, '2026-11-20').length, 0); // with the Director, not stale
  s.unreport('7');
  assert.ok(!s.get('7').report);
});

test('the pick score: out of 10, and its parts add up to it', () => {
  const m = L.build(tabs(), TODAY);
  const view = L.publicView(m);
  const me = view.ladder[7]; // #8: #4 to #7 in range
  const s = L.suggest(view, me, { limit: 9 });
  for (const x of s) {
    assert.ok(x.pick >= 0 && x.pick <= 10, String(x.pick));
    assert.strictEqual(Math.round(x.parts.reduce((t, p) => t + p.pts, 0) * 10) / 10, x.score);
  }
  // The biggest climb in range is worth the full 5; someone arranging another challenge loses 3.
  assert.deepStrictEqual(s[0].parts.find(p => /^Climb/.test(p.label)), { label: 'Climb 4 places', pts: 5 });
  // Shown as dots and a word, never a number; how responsive he is isn't part of it.
  for (const x of s) { assert.ok([1, 2, 3].includes(x.dots) && /pick$/.test(x.word)); assert.ok(!x.parts.some(p => /reply|Responsive|phoning|falls through/.test(p.label))); }
  const busy = L.suggest({ ...view, awaiting: { [view.ladder[3]]: ['9'] } }, me, { limit: 9 }).find(x => x.key === view.ladder[3]);
  assert.strictEqual(busy.score, s.find(x => x.key === view.ladder[3]).score - 3);
});

test('responsiveness: mostly the days to confirm, then whether it was played, a little the days to the match', () => {
  const T = '2026-12-08';
  const fx = (id, issued, challenger, defender, status, matchDate = '', confirmedOn = '', forfeitBy = '') => ({ id, issued, challenger, defender, status, matchDate, time: matchDate && '17:00', confirmedOn, forfeitBy });
  const state = { today: T, fixtures: [
    fx('1', '2026-11-29', 'con', 'dave', 'played', '2026-12-02', '2026-11-30'), // confirmed in a day, played
    fx('2', '2026-11-30', 'con', 'jesse', 'played', '2026-12-05', '2026-11-30'),
    fx('6', '2026-11-30', 'rob', 'michal', 'played', '2026-12-04', '2026-12-03'), // 3 days
    fx('8', '2026-11-30', 'fin', 'rob', 'requested'), // 8 days, no date: against Rob, not Fin
    fx('3', '2026-11-30', 'fran', 'steven', 'requested'),
    fx('9', '2026-12-02', 'fran', 'lev', 'confirmed', '2026-12-11'), // no Confirmed On: only the days to the match are known
    fx('7', '2026-11-30', 'doug', 'seb', 'cancelled'), // cancelled with no date: against Seb
    fx('5', '2026-11-20', 'fin', 'julien', 'cancelled', '2026-12-01', '2026-11-28'), // 8 days to confirm, then cancelled
    fx('4', '2026-12-01', 'noah', 'julien', 'confirmed', '2026-12-08', '2026-12-04'), // 3 days, still to come
    fx('10', '2026-11-25', 'sam', 'pat', 'forfeit', '2026-12-01', '2026-11-26', 'pat'),
    fx('11', '2026-11-25', 'ann', 'bob', 'cancelled', '2026-11-30', '2026-11-25'), // confirmed the same day, then cancelled
    fx('20', '2026-12-05', 'x', 'y', 'requested'), // 3 days: still in good time
  ] };
  const r = k => L.replyRating(state, k);
  assert.deepStrictEqual([r('con').word, r('con').score, r('con').line], ['Quick to reply', 9.3, 'confirms in about 1 day, 2 of 2 played']);
  assert.strictEqual(r('dave').word, 'Quick to reply');
  // Confirmed in 3 days (0.75) and played: 0.65 x 0.75 + 0.3 + 0.05, with the prior (7 at 0.65): 1.29 over 1.65.
  assert.deepStrictEqual([r('michal').score, r('michal').word], [7.8, 'Responsive']);
  // Rob: one confirmed in 3 days and played, one to him with no date after 8 days.
  assert.strictEqual(r('rob').word, 'Slow to reply');
  assert.match(r('rob').line, /a challenge to them has gone 8 days without being confirmed/);
  assert.deepStrictEqual([r('fin').word, r('fin').score], ['Slow to reply', 4.2]); // 8 days to confirm, then cancelled (half); his own stalled one doesn't count
  assert.strictEqual(r('fin').never, 0);
  assert.deepStrictEqual([r('steven').word, r('steven').score], ['Try phoning', 3.5]);
  assert.match(r('seb').line, /cancelled before it was confirmed/);
  assert.strictEqual(r('doug').word, 'Not rated yet'); // his own challenge never got a date
  assert.deepStrictEqual([r('lev').word, r('fran').word], ['Not rated yet', 'Not rated yet']); // a match day alone isn't enough
  assert.deepStrictEqual([r('nobody').word, r('nobody').line], ['No challenges yet', 'hasn’t been in a ladder challenge yet']);
  assert.strictEqual(r('doug').score, null);
  assert.deepStrictEqual([r('noah').word, r('noah').score], ['Responsive', 7.4]); // 3 days to confirm, not played yet
  // A forfeit counts against the player who forfeited, not the other.
  assert.ok(r('pat').score < r('sam').score, `${r('pat').score} ${r('sam').score}`);
  assert.strictEqual(r('y').word, 'Not rated yet');
  // One match confirmed, then cancelled, doesn't sink either player.
  assert.deepStrictEqual([r('ann').word, r('bob').word, r('bob').score], ['Responsive', 'Responsive', 7.9]);
});

test('the Checks tab asks for Confirmed On where a ladder challenge has a date but no confirm day', () => {
  const nm = x => x.toUpperCase();
  const f = (row, opened, matchDate, confirmedOn = '', outside = false) => ({ row, id: String(row), opened, matchDate, time: matchDate && '17:00', confirmedOn, outside, challenger: 'a', defender: 'b' });
  const list = [f(3, '2026-12-01', '2026-12-05'), f(4, '2026-12-01', '2026-12-05', '2026-12-02'), f(5, '2026-12-02', ''), f(6, '2026-12-01', '2026-12-04', '', true), f(2, '2025-10-01', '2025-10-05')];
  const c = B.confirmChecks(list, nm, '2026-12-08', true);
  assert.strictEqual(c.length, 1);
  assert.match(c[0].text, /^A ladder challenge has a match date but no Confirmed On .*row 3: A v B, challenged 1 Dec, match 5 Dec.$/);
  assert.strictEqual(c[0].where, 'Fixtures row 3');
  assert.match(B.confirmChecks(list, nm, '2026-12-08', false)[0].fix, /^Add a Confirmed On column/);
  assert.deepStrictEqual(B.confirmChecks([list[1]], nm, '2026-12-08', true), []);
  // The column is read by its header, Confirmed On.
  assert.strictEqual(B.columns(['ID', 'OpenedDate', 'Notes', 'Confirmed On']).confirmed, 3);
});

test('the balls a match was played with, from the result form (optional)', () => {
  assert.strictEqual(B.checkBalls('Dunlop Fort', 'new'), 'Dunlop Fort, new tin');
  assert.strictEqual(B.checkBalls('wilson us open', 'used'), 'Wilson US Open, used balls');
  assert.strictEqual(B.checkBalls('other', 'used'), 'Other brand, used balls');
  assert.strictEqual(B.checkBalls('', 'new'), 'new tin');
  assert.strictEqual(B.checkBalls('Slazenger Wimbledon', ''), 'Slazenger Wimbledon');
  assert.strictEqual(B.checkBalls('', ''), '');
  assert.strictEqual(B.checkBalls('<b>x</b>', 'shiny'), ''); // only the listed choices
  assert.strictEqual(B.columns(['ID', 'Confirmed On', 'Balls']).balls, 2);
});

test('"Flexible" or "any time" is free whenever the other player is', () => {
  const m = L.build(tabs(), TODAY);
  const view = L.publicView(m);
  const me = view.ladder[7], them = view.ladder[6];
  const set = (a, b) => { view.players[me] = { ...view.players[me], profile: { times: a } }; view.players[them] = { ...view.players[them], profile: { times: b } }; };
  const why = () => L.suggest(view, me, { limit: 9 }).find(x => x.key === them).why;
  set('Weekday evenings', 'Flexible');
  assert.ok(why().includes("They're flexible: any time you're free"), why().join('; '));
  set('Flexible', 'Weekday evenings');
  assert.ok(why().includes("You're flexible: any of their times suit you"), why().join('; '));
  // "Any time" with a day is that day only, and a day and a time pair only when said together.
  set('Weekdays after 5pm, Sunday any time', 'Weekday mornings');
  assert.ok(!why().some(w => /free|flexible/.test(w)), why().join('; '));
  set('Weekdays after 5pm, Sunday any time', 'Sunday mornings');
  assert.ok(why().includes("You're both free weekend mornings"), why().join('; '));
  set('Weekdays after 5pm, Sunday any time', 'Tuesday evenings');
  assert.ok(why().includes("You're both free weekday evenings"), why().join('; '));
  set('Any time', 'flexible');
  assert.ok(why().includes("You're both flexible"));
  set('', 'Flexible');
  assert.ok(!why().some(w => /free|flexible/.test(w)));
  assert.strictEqual(L.timeTags('Not flexible').size, 0);
});

test('confirming a result adds the balls only when the first player left them out', () => {
  const s = B.makeStore('');
  s.report('7', 'P6', 'P6', '6-4 6-4', '2026-11-05');
  s.agree('7', false, 'Dunlop Fort, used balls');
  assert.strictEqual(s.get('7').report.balls, 'Dunlop Fort, used balls');
  s.report('8', 'P6', 'P6', '6-4 6-4', '2026-11-05', 'Wilson US Open, new tin');
  s.agree('8', false, 'Other brand');
  assert.strictEqual(s.get('8').report.balls, 'Wilson US Open, new tin');
  assert.strictEqual(B.checkBalls('other', 'new'), 'Other brand, new tin');
});

test('moving a booked match: asked, other times offered, picked, kept or settled', () => {
  const s = B.makeStore('');
  const a = [{ date: '2026-12-14', time: '18:00', venue: 'Claremont' }], b = [{ date: '2026-12-16', time: '17:30', venue: 'Claremont' }];
  s.move('9', 'P2', a, 'clash');
  assert.strictEqual(s.get('9').move.by, 'P2');
  assert.strictEqual(s.get('9').move.why, 'clash');
  assert.deepStrictEqual(s.get('9').move.offer.slots, a);
  s.moveOffer('9', 'P6', b); // the other player offers others; it's still P2's move
  assert.strictEqual(s.get('9').move.by, 'P2');
  assert.strictEqual(s.get('9').move.offer.by, 'P6');
  s.moveAgree('9', 'P2', b[0]);
  assert.strictEqual(s.get('9').move.agreed.date, '2026-12-16');
  s.rename('P2', 'P3');
  assert.strictEqual(s.get('9').move.by, 'P3');
  assert.strictEqual(s.get('9').move.agreed.by, 'P3');
  s.unmove('9');
  assert.strictEqual(s.get('9').move, undefined);
  s.move('9', 'P6', a, '');
  s.settle('9');
  assert.strictEqual(s.get('9').move, undefined);
  assert.strictEqual(B.MOVE_WHY.clash, 'a clash');
});

test('calling off a challenge: Declined is its own status; the step and reason are kept, and survive settling', () => {
  const t = tabs([['1', '2026-11-08', 'First2 Last2', 'First1 Last1', 'Declined'], ['2', '2026-11-08', 'First3 Last3', 'First2 Last2', 'Cancelled']]), v = L.build(t, TODAY);
  assert.deepStrictEqual(v.challenges.map(c => c.status), ['declined', 'cancelled']);
  assert.deepStrictEqual(B.fixtures(t, v).map(f => f.status), ['declined', 'cancelled']);
  // the step it was at, for the player calling it off
  const f = { status: 'finalising' };
  assert.deepStrictEqual([B.stageOf(f, {}, 'a'), B.stageOf(f, { offers: { by: 'b' } }, 'a'), B.stageOf(f, { offers: { by: 'a' } }, 'a'), B.stageOf({ status: 'approval' }, {}, 'a')], ['none', 'theirs', 'own', 'agreed']);
  const s = B.makeStore('');
  s.offer('7', 'a', [{ date: '2026-11-12', time: '17:00', venue: 'X' }], 'Full 3rd set');
  s.settle('7');
  s.end('7', 'b', 'declined', 'away', 'back on the 20th', 'theirs');
  s.rename('b', 'bb');
  assert.deepStrictEqual({ ...s.get('7').ended, at: undefined }, { by: 'bb', how: 'declined', why: 'away', note: 'back on the 20th', stage: 'theirs', at: undefined });
  assert.strictEqual(s.get('7').offers, undefined);
  assert.strictEqual(B.END_WHY.away, 'away or travelling');
});

test('reliability: a challenge he declined does not count either way', () => {
  const fx = (id, issued, challenger, defender, status, matchDate = '', confirmedOn = '') => ({ id, issued, challenger, defender, status, matchDate, confirmedOn });
  const state = { today: '2026-12-08', fixtures: [fx('1', '2026-11-20', 'a', 'b', 'declined'), fx('2', '2026-11-20', 'c', 'b', 'cancelled')] };
  const r = L.replyRating(state, 'b');
  assert.strictEqual(r.never, 1, 'only the cancelled one counts against him');
  assert.strictEqual(L.replyRating({ ...state, fixtures: state.fixtures.slice(0, 1) }, 'b').word, 'Not rated yet');
});

test('the challenge tracker: five steps with who and when, by hand or on the site, and how it ended', () => {
  const s = B.makeStore('');
  const nm = x => x.toUpperCase();
  const f = (id, status, extra = {}) => ({ id, status, opened: '2026-12-01', challenger: 'a', defender: 'b', matchDate: '', time: '', ...extra });
  s.log('1', 'a', 'challenged b, offering 2026-12-05 17:00 X (Full 3rd set)'); s.offer('1', 'a', [{ date: '2026-12-05', time: '17:00', venue: 'X' }], 'Full 3rd set');
  s.log('2', 'a', 'challenged b, offering 2026-12-05 17:00 X (Full 3rd set)'); s.end('2', 'b', 'declined', 'busy', '', 'theirs');
  const rows = B.tracker([f('1', 'finalising'), f('2', 'declined'), f('3', 'played', { matchDate: '2026-12-04', winner: 'b', score: '6-4 6-4' }), f('4', 'played', { opened: '2026-09-01' }), { ...f('5', 'requested'), outside: true }], s, nm, '2026-12-09');
  assert.deepStrictEqual(rows.map(r => r.id), ['1', '3', '2'], 'open first, then newest; old finished ones and outside matches left out');
  const dots = r => r.steps.map(x => (x.done ? (x.hand ? 'h' : 'o') : '.')).join('');
  assert.deepStrictEqual(rows.map(dots), ['oo...', 'hhhhh', 'oo...']);
  assert.deepStrictEqual(rows.map(r => r.now), ['Waiting on B to pick a time', 'B won 6-4 6-4', 'Declined by B: no time in the match window']);
  assert.deepStrictEqual([rows[2].end, rows[2].endBy, rows[0].end], ['declined', 'B', undefined]);
});

test('heldFor: Fin is needed for a visitor without a pass, or two visitors at the home club', () => {
  const m = { name: 'M', member: true }, v = { name: 'V', member: false, passUntil: '2027-06-01' }, v2 = { name: 'W', member: false, passUntil: '2027-06-01' };
  const noPass = { name: 'N', member: false }, ran = { name: 'R', member: false, passUntil: '2026-12-01' };
  assert.equal(B.heldFor('Claremont', '2026-12-12', [m, v], 'Claremont'), null);
  assert.equal(B.heldFor('Claremont', '2026-12-12', [m, m], 'Claremont'), null);
  assert.deepEqual(B.heldFor('Claremont TC', '2026-12-12', [v, v2], 'Claremont'), { why: 'court' });
  assert.equal(B.heldFor('Meadowridge', '2026-12-12', [v, v2], 'Claremont'), null);
  assert.equal(B.heldFor('Meadowridge', '2026-12-12', [m, noPass], 'Claremont').why, 'pass');
  assert.equal(B.heldFor('Claremont', '2026-12-12', [ran, m], 'Claremont').who, ran);
  assert.equal(B.heldFor('Claremont', '2026-11-30', [ran, m], 'Claremont'), null);
});

test('store: what went through without the Director is kept until he signs it off', () => {
  const st = B.makeStore('');
  st.review('7', 'booking', { by: 'a', how: 'site' });
  st.review('7', 'result', { by: 'a', confirmedBy: 'b', score: '6-4 6-4' });
  st.settle('7');
  assert.equal(st.get('7').review.booking.by, 'a');
  st.rename('b', 'c');
  assert.equal(st.get('7').review.result.confirmedBy, 'c');
  assert.equal(st.signOff('7', 'booking'), true);
  assert.equal(st.signOff('7', 'booking'), false);
  assert.ok(st.get('7').review.result);
  st.signOff('7', 'result');
  assert.equal(st.get('7').review, undefined);
});

test('board: each open challenge by whose move it is', () => {
  const nm = x => ({ a: 'Al B', b: 'Bo C', f: 'Fin M' }[x] || x);
  const o = { today: '2026-12-09', windowDays: 10, onSite: id => id !== 'x', opened: id => id !== 'b' };
  const f = (status, extra = {}) => ({ id: '1', status, opened: '2026-12-08', challenger: 'a', defender: 'b', matchDate: '', time: '', venue: 'Claremont', ...extra });
  const offers = at => ({ offers: { by: 'a', slots: [], at } });
  let r = B.board(f('finalising'), offers('2026-12-08T10:00:00Z'), nm, o);
  assert.deepStrictEqual([r.group, r.b, r.act && r.act.kind], ['player', 'Bo to pick one of Al’s times.', 'link'], 'not opened his page: resend his link');
  r = B.board(f('finalising'), offers('2026-12-05T10:00:00Z'), nm, { ...o, opened: () => true });
  assert.deepStrictEqual([r.group, r.tags.map(t => t.t)], ['you', ['Waiting 4 days']]);
  r = B.board(f('finalising', { opened: '2026-11-30' }), offers('2026-12-08T10:00:00Z'), nm, { ...o, opened: () => true });
  assert.deepStrictEqual([r.group, r.tags.map(t => t.t)], ['you', ['Ends 10 Dec']], 'the window nearly over');
  r = B.board(f('requested', { opened: '2026-11-28' }), {}, nm, { ...o, opened: () => true });
  assert.deepStrictEqual([r.group, r.b, r.t, r.tags.map(t => t.t)], ['you', 'Window ended 8 Dec: get a date booked, or cancel it.', 'Bo to offer times.', ['Overdue']], 'past its window: the Director decides');
  r = B.board(f('confirmed', { opened: '2026-11-28', matchDate: '2026-12-12' }), {}, nm, o);
  assert.deepStrictEqual([r.group, r.tags.map(t => t.t)], ['booked', ['After its window (ended 8 Dec)']], 'booked after the window: noted, not to do');
  r = B.board(f('requested', { challenger: 'x', defender: 'y' }), {}, nm, { ...o, onSite: () => false });
  assert.deepStrictEqual([r.group, r.b, r.act.kind], ['you', 'No time agreed yet.', 'wa-both']);
  r = B.board(f('requested', { challenger: 'f', defender: 'x' }), {}, nm, { ...o, me: 'f' });
  assert.deepStrictEqual([r.group, r.b, r.tags[0].t], ['you', 'Agree a time with x on WhatsApp.', 'You’re playing']);
  r = B.board(f('confirmed', { matchDate: '2026-12-12' }), {}, nm, o);
  assert.deepStrictEqual([r.group, r.tags.length], ['booked', 0]);
  r = B.board(f('confirmed', { matchDate: '2026-12-09' }), {}, nm, o);
  assert.deepStrictEqual(r.tags.map(t => t.t), ['Result due today']);
  r = B.board(f('confirmed', { matchDate: '2026-12-06' }), {}, nm, o);
  assert.deepStrictEqual([r.group, r.act.msg], ['you', 'result']);
  r = B.board(f('approval', { matchDate: '2026-12-12' }), {}, nm, { ...o, held: () => 'Bo has no pass' });
  assert.deepStrictEqual([r.group, r.act.kind], ['you', 'approvals']);
  assert.strictEqual(B.board(f('played'), {}, nm, o), null);
});

test('board: a booked match being moved is waiting on a player, not booked', () => {
  const nm = x => ({ a: 'Al B', b: 'Bo C' }[x] || x);
  const o = { today: '2026-12-09', windowDays: 10 };
  const f = { id: '15', status: 'confirmed', opened: '2026-12-06', challenger: 'a', defender: 'b', matchDate: '2026-12-09', time: '17:00', venue: 'Claremont' };
  const it = { move: { by: 'a', why: 'clash', at: '2026-12-09T08:00:00Z', offer: { by: 'a', slots: [], at: '2026-12-09T08:00:00Z' } } };
  let r = B.board(f, it, nm, o);
  assert.deepStrictEqual([r.group, r.b, r.tags.map(t => t.t)], ['player', 'Bo to pick a new time.', ['Being moved']]);
  r = B.board({ ...f, matchDate: '2026-12-01' }, { move: { ...it.move, at: '2026-12-05T08:00:00Z', offer: { ...it.move.offer, at: '2026-12-05T08:00:00Z' } } }, nm, o);
  assert.strictEqual(r.group, 'you', 'kept waiting 4 days, not "no result 8 days after the match"');
  assert.match(r.t, /it was/);
});

test('rescheduling: Finalising in the sheet, but a booked match with a move on it for the booking steps; not pending on the ladder', () => {
  const t = tabs([['1', '2026-11-08', 'First2 Last2', 'First1 Last1', 'Finalising', '2026-11-12', '17:00', 'Claremont'], ['2', '2026-11-08', 'First3 Last3', 'First4 Last4', 'Finalising']]), v = L.build(t, TODAY);
  assert.deepStrictEqual(B.fixtures(t, v).map(f => f.status), ['finalising', 'finalising']); // nothing being moved
  const f = B.fixtures(t, v, ['1']);
  assert.deepStrictEqual(f.map(x => [x.status, !!x.unconfirmed]), [['confirmed', true], ['finalising', false]]);
  // the ladder reads the sheet: being rescheduled, it's not the player's match lined up
  assert.strictEqual(Object.values(v.pending).includes('1'), false);
});

test('Add a match: what is typed is checked, and the day decides whether the time is needed', () => {
  const ok = { type: 'clubchamps', event: ' Meadowridge  Club Champs ', venue: 'Meadowridge, court 2', date: '2026-11-14', time: '14:30' };
  const o = { today: TODAY, launch: '2026-10-01', back: B.OUTSIDE_BACK };
  const err = (x, opts = o) => B.checkOutside({ ...ok, ...x }, opts).error || '';
  assert.deepStrictEqual(B.checkOutside(ok, o), { type: 'clubchamps', event: 'Meadowridge Club Champs', venue: 'Meadowridge, court 2', date: '2026-11-14', time: '14:30', balls: '' });
  const balls = (ballBrand, ballState) => B.checkOutside({ ...ok, ballBrand, ballState }, o).balls;
  assert.deepStrictEqual([balls('Dunlop Fort'), balls('Dunlop Fort', 'used'), balls('other'), balls('')], ['Dunlop Fort, new tin', 'Dunlop Fort, new tin', 'Other brand, new tin', ''], 'always new balls');
  assert.match(err({ type: 'friendly' }), /type/);
  assert.match(err({ type: 'challenge' }), /type/);
  assert.match(err({ event: ' ' }), /event/);
  assert.match(err({ venue: '' }), /where/);
  assert.match(err({ date: '' }), /date/);
  assert.match(err({ time: '' }), /time/);
  assert.match(err({ date: TODAY, time: '' }), /time/);
  assert.match(err({ time: '25:00' }), /time/);
  assert.match(err({ event: 'x'.repeat(61) }), /60/);
  assert.strictEqual(err({ date: '2026-11-09', time: '' }), '', 'already played: the time can be left out');
  assert.match(err({ date: '2026-10-20', time: '' }), /14 days/);
  assert.strictEqual(err({ date: '2026-10-20', time: '' }, { today: TODAY, launch: '2026-10-01' }), '', 'the Director can go further back');
  assert.match(err({ date: '2026-09-20', time: '' }, { today: TODAY, launch: '2026-10-01' }), /started/);
  assert.match(err({ date: '2027-11-14' }), /six months/);
});

test('an outside match to come shows on Fixtures in a list of its own, and touches nothing about challenges', () => {
  const row = (id, status, date, type = 'Club Champs', winner = '', score = '', p2 = 'First8 Last8') => [id, '', 'First3 Last3', p2, status, date, '14:30', 'Meadowridge', '', winner, score, type, 'Meadowridge Club Champs'];
  const rows = [row('1', 'Confirmed', '2026-11-14'), row('2', '', '2026-11-12', 'League'), row('3', 'Cancelled', '2026-11-13'), row('4', 'Confirmed', '2026-10-20'),
    row('5', 'Confirmed', '2026-11-15', 'TSA', '', '', 'Someone Else'), row('6', 'Confirmed', ''), row('7', 'Played', '2026-11-05', 'Club Ladder', 'First8 Last8', '6-4 6-4')];
  const t = tabs(rows), m = L.build(t, TODAY), v = L.publicView(m), bare = L.publicView(L.build(tabs([rows[6]]), TODAY));
  assert.deepStrictEqual(v.outside.map(x => [x.id, x.type, x.label, x.status, x.matchDate]), [['2', 'league', 'CT Singles League', 'confirmed', '2026-11-12'], ['1', 'clubchamps', 'Club Champs', 'confirmed', '2026-11-14']]);
  assert.strictEqual(m.warnings.length, 0);
  for (const k of ['ladder', 'fixtures', 'pending', 'awaiting', 'active', 'lastMet', 'matches']) assert.deepStrictEqual(v[k], bare[k], k);
  assert.strictEqual(v.ladder.indexOf(v.matches[0].w), 2, 'and its result still counts: #8 beat #3');
  const list = B.fixtures(t, m);
  assert.strictEqual(B.sameOutside(list, 'P8', 'P3', '2026-11-14').id, '1', 'either way round');
  assert.ok(!B.sameOutside(list, 'P3', 'P8', '2026-11-13'), 'one taken off can be added again');
  assert.ok(!B.sameOutside(list, 'P3', 'P8', '2026-11-14', '1'));
  assert.deepStrictEqual(B.outsideRows(list, { get: () => null }, x => x, TODAY).map(r => [r.id, r.open, r.end]), [['6', true, undefined], ['4', true, undefined], ['2', true, undefined], ['1', true, undefined], ['3', false, 'cancelled'], ['7', false, undefined]]);
  for (const [k, label] of Object.entries(B.OUTSIDE_TYPE)) assert.strictEqual(L.matchType(label), k, `${label} reads back as ${k}`);
});

test('an outside match a player added waits for the Director: on both players’ pages, nowhere public, no result yet', () => {
  const row = ['1', '', 'First3 Last3', 'First8 Last8', 'Awaiting approval', '2026-11-14', '14:30', 'Meadowridge', '', '', '', 'Club Champs', 'Meadowridge Club Champs'];
  const t = tabs([row]), m = L.build(t, TODAY), v = L.publicView(m), list = B.fixtures(t, m);
  assert.deepStrictEqual([v.outside, v.fixtures, m.warnings], [[], [], []]);
  for (const p of ['P3', 'P8']) assert.deepStrictEqual(B.shown(list, B.mode('On'), p).map(x => [x.f.id, x.f.status, x.resultOnly]), [['1', 'approval', true]]);
  assert.deepStrictEqual(B.shown(list, B.mode('On'), 'P5'), []);
  assert.strictEqual(B.scheduled(list[0]), false, 'so a result is refused');
  assert.deepStrictEqual(B.outsideRows(list, { get: () => null }, x => x, TODAY).map(r => [r.open, r.status]), [[true, 'approval']]);
  row[4] = 'Confirmed';
  assert.strictEqual(L.publicView(L.build(tabs([row]), TODAY)).outside.length, 1, 'approved: on Fixtures');
});

test('a cancelled match: for the Director to clear, gone once the match is settled', () => {
  const s = B.makeStore(null), nm = id => id.toUpperCase();
  const f = { id: '9', challenger: 'a', defender: 'b', status: 'confirmed', matchDate: '2026-12-18', time: '17:00', venue: 'Claremont', opened: '2026-12-14' };
  s.cancel('9', 'a', 'injury', 'calf');
  assert.strictEqual(B.cancelWhy(s.get('9').cancel), 'injured or ill: “calf”');
  assert.strictEqual(B.cancelWhy({ why: 'other', note: '' }), 'something else');
  const [r] = B.tracker([f], s, nm, '2026-12-16');
  assert.match(r.now, /^Cancelled by A, for you to clear$/);
  assert.strictEqual(r.board.group, 'you');
  assert.strictEqual(r.board.act.kind, 'approvals');
  s.rename('a', 'aa');
  assert.strictEqual(s.get('9').cancel.by, 'aa');
  s.settle('9');
  assert.strictEqual(s.get('9').cancel, undefined);
});

test('reliability: a challenge called off within the week is not held against the player challenged', () => {
  const fx = (id, issued, status, endedOn) => ({ id, issued, challenger: 'a', defender: 'b', status, endedOn });
  const rate = list => L.replyRating({ today: '2026-12-16', fixtures: list }, 'b').list.length;
  assert.strictEqual(rate([fx('1', '2026-12-01', 'cancelled', '2026-12-04')]), 0);
  assert.strictEqual(rate([fx('1', '2026-12-01', 'cancelled', '2026-12-09')]), 1); // he left it over a week first
  assert.strictEqual(rate([fx('1', '2026-12-01', 'cancelled')]), 1); // cancelled in the sheet: no day to go by
});

test('reliability: a day pencilled in with no time is not agreed', () => {
  const f = { id: '25', issued: '2026-12-13', challenger: 'a', defender: 'b', status: 'cancelled', matchDate: '', confirmedOn: '' };
  const r = (x, today = '2026-12-16', more = {}) => L.replyRating({ today, fixtures: [{ ...f, ...x }], ...more }, 'b');
  assert.strictEqual(r({ endedOn: '2026-12-16' }).list.length, 0); // called off in 3 days: counts for neither
  assert.strictEqual(r({ status: 'finalising', matchDate: '2026-12-20' }).list.length, 0); // in good time still
  assert.strictEqual(r({ status: 'finalising', matchDate: '2026-12-30' }, '2026-12-23').never, 1); // ten days, no time
  assert.strictEqual(r({ status: 'finalising', matchDate: '2026-12-20', time: '17:00' }, '2026-12-23').never, 0); // awaiting approval
  assert.strictEqual(r({ status: 'finalising', confirmedOn: '2026-12-14' }, '2026-12-30').confirmed, 1); // agreed once, then fell through
  assert.deepStrictEqual(B.confirmChecks([{ ...f, row: 3, opened: f.issued, status: 'finalising', matchDate: '2026-12-20', confirmedOn: '' }], x => x, '2026-12-16', true), []);
});
