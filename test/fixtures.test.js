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
