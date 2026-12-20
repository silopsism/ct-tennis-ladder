// The Fixtures tab (Challenges and Matches in one) must give the same ladder as the two old tabs did.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../ladder.js');
const { mergeTabs, parseCSV } = require('../tools/fixtures.js');

const SAMPLE = path.join(__dirname, '..', 'sample');
const TWO_TABS = path.join(__dirname, 'two-tabs'); // the sample's Challenges and Matches, as they were before the merge
const readIn = (dir, n) => { const f = path.join(dir, `${n}.csv`); return fs.existsSync(f) ? parseCSV(fs.readFileSync(f, 'utf8')) : []; };
const read = n => readIn(SAMPLE, n);
const TODAY = '2026-11-28';

// The sample in its old two-tab form.
function oldTabs() {
  const base = Object.fromEntries(['Players', 'Freezes', 'Adjustments', 'Settings'].map(n => [n, read(n)]));
  return { ...base, Challenges: readIn(TWO_TABS, 'Challenges'), Matches: readIn(TWO_TABS, 'Matches') };
}
const summary = view => ({
  ladder: view.ladder,
  matches: view.matches.map(m => [m.date, m.w, m.l, m.score, m.type]).sort(),
  // A played challenge's one Match Date is the day it was played (the old tab could hold the day first booked).
  // A rained-out one keeps the rain-out day as its Match Date (the old tab had it in Rain Date); the deadline is what counts.
  fixtures: view.fixtures.map(f => [f.challenger, f.defender, f.status, ['played', 'forfeit', 'rain'].includes(f.status) ? '' : f.matchDate || '', f.status === 'rain' ? f.deadline : '']).sort(),
  pending: view.pending,
  warnings: view.warnings ? view.warnings.length : 0,
});

test('the Fixtures tab gives the same ladder, results and fixtures as Challenges + Matches', () => {
  const old = oldTabs();
  const merged = { ...old, Fixtures: mergeTabs(old, TODAY), Challenges: [], Matches: [] };
  const a = L.build(old, TODAY), b = L.build(merged, TODAY);
  assert.deepStrictEqual(summary(L.publicView(b)), summary(L.publicView(a)));
  assert.deepStrictEqual(b.warnings.map(w => w.text).sort(), a.warnings.map(w => w.text).sort());
});

test('a Fixtures row: open challenge, then its result in the same row; outside matches have rows of their own', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ['P1', 'Ann', 'A', 'Claremont', '2026-11-01', 1], ['P2', 'Ben', 'B', 'Claremont', '2026-11-01', 2], ['P3', 'Cal', 'C', 'Claremont', '2026-11-01', 3]];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Time', 'Venue', 'Format', 'Winner', 'Score', 'Type', 'Event', 'Notes'];
  const open = ['1', '2026-11-10', 'P3', 'P2', 'Confirmed', '2026-11-14', '17:00', 'Claremont', 'Full 3rd set', '', '', '', '', ''];
  const league = ['', '', 'P1', 'P3', '', '2026-11-12', '', '', '', 'P1', '6-2 6-3', 'League', 'CT Singles League R1', ''];
  // Before the match: one confirmed fixture, and the league result counted.
  let m = L.build({ Players, Settings, Fixtures: [H, open, league] }, '2026-11-13');
  let v = L.publicView(m);
  assert.deepStrictEqual(v.fixtures.map(f => [f.status, f.matchDate, f.time]), [['confirmed', '2026-11-14', '17:00']]);
  assert.strictEqual(v.matches.length, 1);
  assert.strictEqual(v.matches[0].type, 'league');
  // After: the same row gets the winner and score; the challenger climbs and the challenge is played.
  const played = open.slice(); played[9] = 'P3'; played[10] = '6-4 6-4';
  m = L.build({ Players, Settings, Fixtures: [H, played, league] }, '2026-11-15');
  v = L.publicView(m);
  assert.strictEqual(m.challenges[0].status, 'played');
  assert.strictEqual(v.matches.length, 2);
  assert.deepStrictEqual(v.ladder.map(k => v.players[k].name.split(' ')[0]), ['Ann', 'Cal', 'Ben']);
  // Its Status still says Confirmed: the Checks tab asks for Played. Once it says Played, or for an outside
  // match with no Status, there's nothing to ask.
  assert.ok(m.warnings.some(w => w.who === 'P3 v P2' && w.text === 'Has a winner, but its Status still says Confirmed.' && w.fix === 'Change the Status to Played.' && w.where === 'Fixtures row 2'));
  assert.strictEqual(m.warnings.filter(w => /Has a winner, but its Status/.test(w.text)).length, 1);
  const done = played.slice(); done[4] = 'Played';
  m = L.build({ Players, Settings, Fixtures: [H, done, league] }, '2026-11-15');
  assert.ok(!m.warnings.some(w => /Has a winner, but its Status/.test(w.text)));
  // A challenge row with no OpenedDate (and no result yet) is flagged with its Fixtures row.
  const noDate = open.slice(); noDate[1] = '';
  m = L.build({ Players, Settings, Fixtures: [H, noDate] }, '2026-11-13');
  assert.ok(m.warnings.some(w => /no OpenedDate/.test(w.text) && /Fixtures row 2/.test(w.where)));
});

test('without a Fixtures tab (or with an empty one) the old Challenges and Matches tabs are read', () => {
  const old = oldTabs();
  const a = L.build(old, TODAY), b = L.build({ ...old, Fixtures: [['ID', 'Winner']] }, TODAY);
  assert.deepStrictEqual(L.publicView(b).ladder, L.publicView(a).ladder);
});

test('sample/Fixtures.csv is the merged sample', () => {
  const old = oldTabs();
  const a = L.build(old, TODAY), b = L.build({ ...old, Challenges: [], Matches: [], Fixtures: read('Fixtures') }, TODAY);
  assert.deepStrictEqual(summary(L.publicView(b)), summary(L.publicView(a)));
});

test('rained out: the replay window is 7 days from the Match Date', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ['P1', 'Ann', 'A', 'Claremont', '2026-11-01', 1], ['P2', 'Ben', 'B', 'Claremont', '2026-11-01', 2]];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score'];
  const m = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-10', 'P2', 'P1', 'Rain', '2026-11-14', '', '']] }, '2026-11-15');
  assert.strictEqual(m.challenges[0].status, 'rain');
  assert.strictEqual(m.challenges[0].deadline, '2026-11-21');
});

test('no result: play stopped, nobody wins or moves, the finished sets and the games go into the stats', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ['P1', 'Ann', 'A', 'Claremont', '2026-11-01', 1], ['P2', 'Ben', 'B', 'Claremont', '2026-11-01', 2], ['P3', 'Cat', 'C', 'Claremont', '2026-11-01', 3]];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score', 'Type'];
  // P3 challenged P2; stopped at a set all (and 2-1 in the third, which isn't a finished set).
  const m = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-10', 'P3', 'P2', 'No result', '2026-11-14', '', '4-6 6-3 2-1', 'Challenge']] }, '2026-11-20');
  assert.deepStrictEqual(m.warnings, []);
  assert.strictEqual(m.challenges[0].status, 'played');
  const v = L.publicView(m);
  const key = first => v.ladder.find(k => v.players[k].name.startsWith(first));
  assert.deepStrictEqual(v.ladder.map(k => v.players[k].name[0]), ['A', 'B', 'C'], 'nobody moves');
  const r = v.matches[0];
  assert.ok(r.drawn && !r.counts && r.label === 'No result');
  assert.strictEqual(r.score, '4-6 6-3 2-1');
  assert.strictEqual(r.w, key('Cat'), 'the score is from Player 1’s side');
  const b = v.players[key('Cat')].stats, a = v.players[key('Ben')].stats;
  assert.deepStrictEqual([b.wins, b.losses, b.setsW, b.setsL, b.gamesW, b.gamesL], [0, 0, 1, 1, 12, 10]);
  assert.deepStrictEqual([a.wins, a.losses, a.setsW, a.setsL, a.gamesW, a.gamesL], [0, 0, 1, 1, 10, 12]);
  // They can play it again when they like: no 4-week rematch wait (only one a week).
  const later = L.publicView(L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-10', 'P3', 'P2', 'No result', '2026-11-14', '', '4-6 6-3', 'Challenge']] }, '2026-11-20'));
  assert.ok(L.canChallenge(later, key('Cat'), key('Ben')).ok, JSON.stringify(L.canChallenge(later, key('Cat'), key('Ben'))));
  // A score with Player 1 behind is kept from Player 1's side too; Type Incomplete with no Winner reads the same.
  const m2 = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-10', 'P3', 'P2', 'Played', '2026-11-14', '', '2-6 3-4', 'Incomplete']] }, '2026-11-20');
  const v2 = L.publicView(m2);
  assert.ok(v2.matches[0].drawn);
  const b2 = v2.players[key('Cat')].stats;
  assert.deepStrictEqual([b2.setsW, b2.setsL, b2.gamesW, b2.gamesL], [0, 1, 5, 10]);
});

test('a no-result match finished later: the same row gets a Winner and a best-of-five score, and counts', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ['P1', 'Ann', 'A', 'Claremont', '2026-11-01', 1], ['P2', 'Ben', 'B', 'Claremont', '2026-11-01', 2], ['P3', 'Cat', 'C', 'Claremont', '2026-11-01', 3]];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score', 'Type'];
  const m = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-10', 'P3', 'P2', 'Played', '2026-11-18', 'P3', '3-6 7-6 6-4 4-6 10-8', 'Challenge']] }, '2026-11-20');
  const v = L.publicView(m);
  const key = first => v.ladder.find(k => v.players[k].name.startsWith(first));
  assert.deepStrictEqual(v.ladder.map(k => v.players[k].name[0]), ['A', 'C', 'B'], 'Cat climbs');
  assert.strictEqual(v.matches[0].score, '3-6 7-6 6-4 4-6 [10-8]', 'a 5th-set match tiebreak');
  const c = v.players[key('Cat')].stats;
  assert.deepStrictEqual([c.wins, c.setsW, c.setsL, c.gamesW, c.gamesL], [1, 2, 2, 21, 22], 'the match tiebreak is one game to Cat, not a set');
  assert.deepStrictEqual([c.tbW, c.tbL, c.mtbW, c.mtbL], [1, 0, 1, 0], 'a set tiebreak (7-6) and the match tiebreak');
});

test('the weekly limits: one challenge made and one received a week, by the day it is played', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((x, i) => [`P${i + 1}`, x + 'nn', x, 'Claremont', '2026-11-01', i + 1])];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score'];
  // Monday 23 Nov: the 10-day window runs to Thu 3 Dec, so this week and next.
  const build = (rows, settings = []) => { const m = L.build({ Players, Settings: [...Settings, ...settings], Fixtures: [H, ...rows] }, '2026-11-23'); return { m, v: L.publicView(m) }; };
  const key = (v, first) => v.ladder.find(k => v.players[k].name.startsWith(first));
  const can = (v, a, b) => L.canChallenge(v, key(v, a), key(v, b));
  // Being arranged holds nobody: P5 can challenge P4 and P3 while they arrange theirs.
  let { m, v } = build([['1', '2026-11-21', 'P4', 'P3', 'Open', '', '', '']]);
  assert.strictEqual(m.challenges[0].status, 'requested', 'an old Open reads as Requested');
  assert.ok(can(v, 'Enn', 'Cnn').ok && can(v, 'Enn', 'Dnn').ok);
  assert.deepStrictEqual(m.warnings, []);
  // P4 v P3 booked for Wed 25 Nov: P3 can still be challenged for next week, P4 can make next week's, and P3
  // can make one of his own (a separate count).
  ({ m, v } = build([['1', '2026-11-21', 'P4', 'P3', 'Confirmed', '2026-11-25', '', '']]));
  assert.ok(can(v, 'Enn', 'Cnn').ok);
  assert.deepStrictEqual(L.openWeeks(v, key(v, 'Enn'), key(v, 'Cnn')), [{ week: '2026-11-30', from: '2026-11-30', to: '2026-12-03' }]);
  assert.ok(can(v, 'Dnn', 'Bnn').ok && can(v, 'Cnn', 'Bnn').ok);
  assert.strictEqual(L.openWeeks(v, key(v, 'Dnn'), key(v, 'Bnn'))[0].week, '2026-11-30');
  // A time agreed on the site (Awaiting approval) holds its week too: P3 has received one this week and next.
  ({ m, v } = build([['1', '2026-11-21', 'P4', 'P3', 'Confirmed', '2026-11-25', '', ''], ['2', '2026-11-22', 'P5', 'P3', 'Awaiting approval', '2026-12-01', '', '']]));
  assert.ok(v.fixtures.find(f => f.id === '2').agreed);
  assert.match(can(v, 'Fnn', 'Cnn').why, /^One challenge received a week: Cnn C already has one this week and next/);
  // Free again once the window reaches the week after (Fri 27 Nov: its 10 days run to Mon 7 Dec).
  assert.strictEqual(L.opensOn(v, key(v, 'Fnn'), key(v, 'Cnn')).date, '2026-11-27');
  // P5 has made one each week: he can't make another, but can still be challenged.
  ({ m, v } = build([['1', '2026-11-21', 'P5', 'P4', 'Confirmed', '2026-11-24', '', ''], ['2', '2026-11-22', 'P5', 'P3', 'Confirmed', '2026-12-01', '', '']]));
  assert.match(can(v, 'Enn', 'Bnn').why, /^One challenge you make a week: you've already got one this week and next/);
  assert.ok(can(v, 'Fnn', 'Enn').ok);
  // A booked match being moved holds no week until its new time is picked: P5 can make one this week again.
  assert.ok(can({ ...v, moving: ['1'] }, 'Enn', 'Bnn').ok);
  assert.strictEqual(L.openWeeks({ ...v, moving: ['1'] }, key(v, 'Enn'), null)[0].week, '2026-11-23');
  m = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-21', 'P5', 'P4', 'Confirmed', '2026-11-24', '', ''], ['2', '2026-11-22', 'P5', 'P3', 'Confirmed', '2026-11-26', '', '']] }, '2026-11-23', { moving: ['1'] });
  assert.deepStrictEqual(m.warnings, [], 'no two-a-week check while one of them is being moved');
  // Up to four being arranged at once; a fifth waits.
  const asks = ['P5', 'P4', 'P3', 'P7'].map((d, i) => [String(i + 1), '2026-11-22', 'P6', d, 'Requested', '', '', '']);
  ({ m, v } = build(asks.slice(0, 3)));
  assert.ok(can(v, 'Fnn', 'Bnn').ok, 'three out: a fourth is fine');
  ({ m, v } = build(asks));
  assert.match(can(v, 'Fnn', 'Bnn').why, /4 challenges being arranged/);
  assert.strictEqual(L.opensOn(v, key(v, 'Fnn'), key(v, 'Bnn')), null, 'no date: it waits for one to be booked');
  ({ m, v } = build(asks, [['Open Requests Max', '5']]));
  assert.ok(can(v, 'Fnn', 'Bnn').ok, 'the limit is a Settings row');
  // The sheet decides what stands: a fifth being arranged, or two made in one week, is flagged for the Director.
  ({ m } = build([...asks, ['5', '2026-11-22', 'P7', 'P6', 'Requested', '', '', ''], ['6', '2026-11-22', 'P6', 'P5', 'Requested', '', '', '']]));
  assert.ok(m.warnings.some(w => /^Fnn/.test(w.who) && w.text === '5 challenges being arranged. The limit is 4.' && w.where === 'Fixtures row 7'), JSON.stringify(m.warnings));
  ({ m } = build([['1', '2026-11-21', 'P5', 'P4', 'Confirmed', '2026-11-24', '', ''], ['2', '2026-11-22', 'P5', 'P3', 'Confirmed', '2026-11-28', '', '']]));
  assert.ok(m.warnings.some(w => /^Enn/.test(w.who) && w.text === 'Two challenges made in the week of 23 Nov (1 and 2). The limit is one.' && w.where === 'Fixtures row 3'), JSON.stringify(m.warnings));
  assert.ok(!m.warnings.some(w => /received in the week/.test(w.text)));
});

test('Requested and Finalising (or Finalizing) are still being arranged: they hold nobody; Confirmed does', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ...['A', 'B', 'C', 'D', 'E', 'F'].map((x, i) => [`P${i + 1}`, x + 'nn', x, 'Claremont', '2026-11-01', i + 1])];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score'];
  const m = L.build({ Players, Settings, Fixtures: [H,
    ['1', '2026-11-18', 'P3', 'P2', 'Requested', '', '', ''],
    ['2', '2026-11-18', 'P5', 'P4', 'Finalizing', '2026-11-22', '', ''],
    ['3', '2026-11-18', 'P6', 'P5', 'Finalising', '', '', ''],
    ['4', '2026-11-18', 'P2', 'P1', 'Confirmed', '2026-11-23', '', '']] }, '2026-11-20');
  const st = id => m.challenges.find(c => c.id === id).status;
  assert.deepStrictEqual(['1', '2', '3', '4'].map(st), ['requested', 'finalising', 'finalising', 'confirmed']);
  assert.deepStrictEqual(m.awaiting.P5.sort(), ['2', '3']);
  assert.ok(!m.pending.P3 && !m.pending.P5, 'being arranged holds nobody');
  assert.strictEqual(m.pending.P1, '4');
  const v = L.publicView(m);
  assert.deepStrictEqual(v.fixtures.map(f => f.status).sort(), ['confirmed', 'finalising', 'finalising', 'requested']);
});

test('Type Void (entered by mistake or a test): the row counts for nothing, a result on it included', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ...['A', 'B', 'C', 'D'].map((x, i) => [`P${i + 1}`, x + 'nn', x, 'Claremont', '2026-11-01', i + 1])];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score', 'Type'];
  const rows = type => [H,
    ['1', '2026-11-10', 'P3', 'P1', 'Played', '2026-11-12', 'P3', '6-1 6-1', type],
    ['2', '2026-11-18', 'P4', 'P2', 'Confirmed', '2026-11-22', '', '', type]];
  const real = L.build({ Players, Settings, Fixtures: rows('Challenge') }, '2026-11-20');
  assert.strictEqual(real.ladder[0], 'P3', 'the real result moves P3 to the top');
  assert.strictEqual(real.pending.P4, '2');
  const m = L.build({ Players, Settings, Fixtures: rows('Void') }, '2026-11-20');
  assert.deepStrictEqual(m.ladder, ['P1', 'P2', 'P3', 'P4'], 'the voided result comes off');
  assert.strictEqual(m.challenges.length, 0);
  assert.ok(!m.pending.P4 && !m.pending.P2, 'a voided challenge holds nobody');
  assert.strictEqual(L.matchType('Void'), 'test');
});
