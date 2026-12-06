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
  assert.deepStrictEqual([c.wins, c.setsW, c.setsL, c.gamesW, c.gamesL], [1, 3, 2, 20, 22]);
});

test('a confirmed match holds its players from being challenged, but not from challenging; two open at most', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ...['A', 'B', 'C', 'D', 'E'].map((x, i) => [`P${i + 1}`, x + 'nn', x, 'Claremont', '2026-11-01', i + 1])];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score'];
  const build = rows => { const m = L.build({ Players, Settings, Fixtures: [H, ...rows] }, '2026-11-20'); return { m, v: L.publicView(m) }; };
  const key = (v, first) => v.ladder.find(k => v.players[k].name.startsWith(first));
  // P4 has an open challenge against P3: P5 can still challenge either of them.
  let { m, v } = build([['1', '2026-11-18', 'P4', 'P3', 'Open', '', '', '']]);
  assert.ok(L.canChallenge(v, key(v, 'Enn'), key(v, 'Cnn')).ok);
  assert.ok(L.canChallenge(v, key(v, 'Enn'), key(v, 'Dnn')).ok);
  assert.deepStrictEqual(v.awaiting[key(v, 'Cnn')], ['1']);
  assert.ok(!m.warnings.some(w => /challenges open/.test(w.text)));
  // P4 v P3 confirmed: P3 can't be challenged, but P4 (the challenger, booked in) can line up his next one.
  ({ m, v } = build([['1', '2026-11-10', 'P4', 'P3', 'Confirmed', '2026-11-22', '', '']]));
  assert.strictEqual(L.canChallenge(v, key(v, 'Enn'), key(v, 'Cnn')).ok, false);
  assert.match(L.canChallenge(v, key(v, 'Enn'), key(v, 'Cnn')).why, /match lined up/);
  assert.ok(L.canChallenge(v, key(v, 'Dnn'), key(v, 'Bnn')).ok);
  assert.ok(L.canChallenge(v, key(v, 'Cnn'), key(v, 'Bnn')).ok);
  // P3 with two open (one confirmed, one being arranged) can't make a third, nor be challenged.
  ({ m, v } = build([['1', '2026-11-10', 'P4', 'P3', 'Confirmed', '2026-11-22', '', ''], ['2', '2026-11-19', 'P3', 'P2', 'Open', '', '', '']]));
  assert.strictEqual(m.challenges.find(c => c.id === '2').status, 'requested', 'an old Open reads as Requested');
  assert.deepStrictEqual(v.active[key(v, 'Cnn')], ['1', '2']);
  assert.match(L.canChallenge(v, key(v, 'Cnn'), key(v, 'Ann')).why, /two challenges open/);
  // P2 has one being arranged: still free to be challenged by P4 (who is booked in) and to challenge.
  assert.ok(L.canChallenge(v, key(v, 'Dnn'), key(v, 'Bnn')).ok);
  assert.ok(!m.warnings.some(w => /challenges open/.test(w.text)));
  // Three open for one player stands (the sheet decides), flagged for the Director.
  ({ m, v } = build([['1', '2026-11-10', 'P4', 'P3', 'Confirmed', '2026-11-22', '', ''], ['2', '2026-11-19', 'P3', 'P2', 'Open', '', '', ''], ['3', '2026-11-19', 'P5', 'P3', 'Open', '', '', '']]));
  assert.ok(m.warnings.some(w => /^Cnn.* has 3 challenges open, over the limit of 2/.test(w.text) && w.where === 'Fixtures row 4'), JSON.stringify(m.warnings));
  // The limit is a Settings row.
  const m3 = L.build({ Players, Settings: [...Settings, ['Open Challenges Max', '3']], Fixtures: [H, ['1', '2026-11-18', 'P4', 'P3', 'Open', '', '', ''], ['2', '2026-11-19', 'P3', 'P2', 'Open', '', '', '']] }, '2026-11-20');
  const v3 = L.publicView(m3);
  assert.ok(L.canChallenge(v3, key(v3, 'Enn'), key(v3, 'Cnn')).ok, 'P3 has 2 of 3');
});

test('opensOn: a player at the limit opens up the day after his soonest open match', () => {
  const Players = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'],
    ...['A', 'B', 'C', 'D', 'E', 'F'].map((x, i) => [`P${i + 1}`, x + 'nn', x, 'Claremont', '2026-11-01', i + 1])];
  const Settings = [['Setting', 'Value'], ['Launch Date', '2026-11-01']];
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score'];
  // P3 (unconfirmed) is in two: v P2 being arranged (due by 11-28), and P5 v P3 being arranged with a date 11-24.
  const m = L.build({ Players, Settings, Fixtures: [H, ['1', '2026-11-18', 'P3', 'P2', 'Requested', '', '', ''], ['2', '2026-11-14', 'P5', 'P3', 'Finalising', '2026-11-24', '', '']] }, '2026-11-20');
  const v = L.publicView(m);
  const key = first => v.ladder.find(k => v.players[k].name.startsWith(first));
  assert.match(L.canChallenge(v, key('Dnn'), key('Cnn')).why, /two challenges open/);
  assert.strictEqual(L.opensOn(v, key('Dnn'), key('Cnn')).date, '2026-11-25');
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
