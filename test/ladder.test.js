// node --test
const test = require('node:test');
const assert = require('node:assert');
const L = require('../ladder.js');

const P = n => `P${n}`;
function tabs({ players = 10, matches = [], freezes = [], challenges = [], adjustments = [] } = {}) {
  const rows = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position']];
  for (let i = 1; i <= players; i++) rows.push([P(i), `First${i}`, `Last${i}`, 'Claremont', '2026-10-01', i]);
  return {
    Players: rows,
    Matches: [['Date', 'Player 1', 'Player 2', 'Winner', 'Score', 'Type'], ...matches],
    Freezes: [['Player', 'Reason', 'From', 'To', 'Approved'], ...freezes],
    Challenges: [['ID', 'Issued', 'Challenger', 'Defender', 'Status'], ...challenges],
    Adjustments: [['Date', 'Player', 'Action', 'Spots', 'Reason'], ...adjustments],
    Settings: [['Setting', 'Value'], ['Launch Date', '2026-10-01']],
  };
}
const order = m => m.ladder.map(id => +id.slice(1));

test('challenger win leapfrogs: #8 beats #5', () => {
  const m = L.build(tabs({ matches: [['2026-10-05', P(8), P(5), P(8), '6-4 6-4', 'Challenge']] }), '2026-10-10');
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 8, 5, 6, 7, 9, 10]);
});

test('defender win changes nothing', () => {
  const m = L.build(tabs({ matches: [['2026-10-05', P(8), P(5), P(5), '6-4 6-4', 'Challenge']] }), '2026-10-10');
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('unavailable: only while away 7 days or more; away for less, still challengeable, but not on those days', () => {
  const k = n => `first${n}-l`;
  const view = day => L.publicView(L.build(tabs({ freezes: [[P(5), 'Holiday', '2026-10-01', '2026-10-14', 'TRUE'], [P(6), 'TSA tournament', '2026-10-06', '2026-10-09', 'TRUE']] }), day));
  // 5 Oct: #5 is back on 15 Oct (10 days): unavailable. #6 is away 6–9 Oct (a short event): not unavailable.
  const v = view('2026-10-05');
  assert.ok(v.players[k(5)].frozen && v.players[k(5)].frozen.free === '2026-10-09');
  assert.strictEqual(v.players[k(6)].frozen, null);
  assert.strictEqual(L.canChallenge(v, k(8), k(5)).ok, false);
  assert.strictEqual(L.canChallenge(v, k(8), k(6)).ok, true);
  // Booking leaves out the days he's away.
  assert.ok(!L.inWeeks(L.openWeeks(v, k(8), k(6)), '2026-10-07') && L.inWeeks(L.openWeeks(v, k(8), k(6)), '2026-10-10'));
  // 8 Oct: back in 7 days, still unavailable; 9 Oct: back in 6, available again.
  assert.ok(view('2026-10-08').players[k(5)].frozen);
  assert.strictEqual(view('2026-10-09').players[k(5)].frozen, null);
  assert.strictEqual(L.canChallenge(view('2026-10-09'), k(8), k(5)).ok, true);
});

test('the 4 places directly above count, unavailable or not; further only when none of them is available', () => {
  const k = n => `first${n}-l`;
  const away = ns => ns.map(n => [P(n), 'Injury', '2026-10-01', '2026-10-31', 'TRUE']);
  // One of the 4 above #8 unavailable: still only #4 to #7.
  const one = L.publicView(L.build(tabs({ freezes: away([5]) }), '2026-10-05'));
  assert.strictEqual(L.canChallenge(one, k(8), k(4)).ok, true);
  assert.strictEqual(L.canChallenge(one, k(8), k(3)).ok, false);
  // All 4 unavailable (#4 to #7): the nearest available above them, #3, and no further.
  const all = L.publicView(L.build(tabs({ freezes: away([4, 5, 6, 7]) }), '2026-10-05'));
  const c = L.canChallenge(all, k(8), k(3));
  assert.ok(c.ok && c.weeks.length, c.why);
  assert.strictEqual(L.canChallenge(all, k(8), k(2)).ok, false);
  // #3 already has a challenge he received booked this week, and next: not available then, so #2 is the nearest.
  const fx = (id, d) => ({ id, challenger: k(9), defender: k(3), status: 'confirmed', matchDate: d });
  const held = { ...all, fixtures: [fx('1', '2026-10-06'), fx('2', '2026-10-13')] };
  assert.strictEqual(L.canChallenge(held, k(8), k(3)).ok, false);
  assert.strictEqual(L.canChallenge(held, k(8), k(2)).ok, true);
  assert.strictEqual(L.canChallenge(held, k(8), k(1)).ok, false); // #1: only #2, in a Title Match
  // The sheet check agrees (from the day the rules began): a challenge to #3 made then isn't flagged; one to #2 is.
  const t = tabs({ freezes: [4, 5, 6, 7].map(n => [P(n), 'Injury', '2026-12-01', '2026-12-31', 'TRUE']) });
  t.Challenges.push(['C1', '2026-12-14', P(8), P(3), 'Requested'], ['C2', '2026-12-14', P(8), P(2), 'Requested']);
  const w = L.build(t, '2026-12-14').warnings.map(x => x.text || x.msg || JSON.stringify(x)).join('\n');
  assert.ok(!/\(#3\) from #8/.test(w) && /\(#2\) from #8/.test(w), w);
});

test('no new challenge while a reply is owed', () => {
  const k = n => `first${n}-l`;
  const v = L.publicView(L.build(tabs(), '2026-10-05'));
  const owing = { ...v, owes: { [k(8)]: [{ id: '7', other: k(3) }] } };
  const c = L.canChallenge(owing, k(8), k(6));
  assert.ok(!c.ok && /Reply to .* challenge first/.test(c.why), c.why);
  const moving = { ...v, owes: { [k(8)]: [{ id: '7', other: k(3), move: true }] } };
  assert.match(L.canChallenge(moving, k(8), k(6)).why, /request to move your match/);
  assert.strictEqual(L.canChallenge(owing, k(7), k(6)).ok, true); // someone else isn't held up
});

test('three forfeits in a row add a 5-spot drop', () => {
  const matches = [
    ['2026-10-05', P(4), P(3), P(3), '', 'Forfeit'],
    ['2026-10-12', P(6), P(3), P(3), '', 'Forfeit'],
    ['2026-10-19', P(7), P(3), P(3), '', 'Forfeit'],
  ];
  // #3 forfeits as challenger three times: no leapfrog (winner was higher), then 5 down.
  const m = L.build(tabs({ matches: matches.map(r => [r[0], r[1], r[2], r[1], '', 'Forfeit']) }), '2026-10-25');
  // P4 beats P3 by forfeit → P4 to #3; P6 then takes P3's #4; P7 takes P3's #5; then P3 drops 5 from #6 → #10 (bottom).
  assert.deepStrictEqual(order(m), [1, 2, 4, 6, 7, 5, 8, 9, 10, 3]);
});

test('an event freeze (TSA) blocks challenging too, but the event\'s own match against a ladder player still counts', () => {
  const t = tabs({ freezes: [[P(8), 'TSA', '2026-10-01', '2026-10-20', 'TRUE']], matches: [['2026-10-06', P(8), P(4), P(8), '6-4 6-4', 'TSA']] });
  const view = L.publicView(L.build(t, '2026-10-10'));
  const k = n => `first${n}-l`;
  assert.strictEqual(L.canChallenge(view, k(8), k(7)).ok, false); // can't challenge while frozen
  assert.strictEqual(L.canChallenge(view, k(9), k(8)).ok, false); // nor be challenged
  assert.strictEqual(view.ladder.indexOf(k(8)) + 1, 4);           // the TSA win over #4 counted
});

test('injury decay: 0 at 2 weeks, 2 a fortnight to 8 at 10 weeks, then 1 a fortnight', () => {
  const t = tabs({ players: 20, freezes: [[P(2), 'Injury', '2026-10-01', '', 'TRUE']] });
  const rank = day => L.build(t, day).ladder.indexOf(P(2)) + 1;
  assert.strictEqual(rank('2026-10-15'), 2);  // 2 weeks
  assert.strictEqual(rank('2026-10-28'), 2);
  assert.strictEqual(rank('2026-10-29'), 4);  // 4 weeks
  assert.strictEqual(rank('2026-11-12'), 6);  // 6 weeks
  assert.strictEqual(rank('2026-11-26'), 8);  // 8 weeks
  assert.strictEqual(rank('2026-12-10'), 10); // 10 weeks: 8 in all
  assert.strictEqual(rank('2026-12-24'), 11); // then 1 a fortnight
  assert.strictEqual(rank('2027-01-07'), 12);
});

test('Title Shot: only #2 can challenge #1, after 3 ladder wins in a row', () => {
  const key = n => `first${n}-l`;
  const win = (d, lo, hi) => [d, P(lo), P(hi), P(hi), '6-2 6-2', 'Challenge']; // the higher player defends
  const two = (matches, day) => L.publicView(L.build(tabs({ matches }), day));
  let v = two([], '2026-10-10');
  assert.strictEqual(L.canChallenge(v, key(3), key(1)).ok, false);
  assert.match(L.canChallenge(v, key(2), key(1)).why, /3 ladder wins/);
  v = two([win('2026-10-02', 3, 2), win('2026-10-09', 4, 2)], '2026-10-10');
  assert.strictEqual(L.canChallenge(v, key(2), key(1)).ok, false);
  v = two([win('2026-10-02', 3, 2), win('2026-10-09', 4, 2), win('2026-10-16', 5, 2)], '2026-10-20');
  assert.strictEqual(L.canChallenge(v, key(2), key(1)).ok, true);
  // Dropping from #2 resets the run: #3 beats #2.
  v = two([win('2026-10-02', 3, 2), win('2026-10-09', 4, 2), win('2026-10-16', 5, 2), ['2026-10-18', P(3), P(2), P(3), '6-4 6-4', 'Challenge']], '2026-10-20');
  assert.strictEqual(v.players[key(2)].titleRun, 0);
  assert.strictEqual(v.players[key(3)].rank, 2);
});

test('a personal Challenge Range of 1 limits matches to the next place, both ways', () => {
  const t = tabs();
  t.Players[0].push('Challenge Range');
  t.Players[8].push(1); // P8 plays only within 1 place
  const v = L.publicView(L.build(t, '2026-10-10'));
  const can = (a, b) => L.canChallenge(v, `first${a}-l`, `first${b}-l`).ok;
  assert.strictEqual(can(8, 7), true);
  assert.strictEqual(can(8, 6), false);
  assert.strictEqual(can(9, 8), true);
  assert.strictEqual(can(10, 8), false);
  assert.strictEqual(can(10, 7), true); // others keep the usual 4
});

test('external results count whatever the gap', () => {
  const m = L.build(tabs({ matches: [['2026-10-05', P(10), P(1), P(10), '7-6 6-4', 'TSA']] }), '2026-10-10');
  assert.strictEqual(m.ladder[0], P(10));
  assert.deepStrictEqual(m.warnings, []);
});

test('a walkover in an outside event changes nothing, and the checks say so', () => {
  const H = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Winner', 'Score', 'Type', 'Event'];
  const built = (status, score) => {
    const t = tabs(); delete t.Matches; delete t.Challenges;
    return L.build({ ...t, Fixtures: [H, ['1', '', P(10), P(1), status, '2026-10-05', P(10), score, 'TSA', 'Spring Open']] }, '2026-10-10');
  };
  for (const [status, score] of [['Played', 'w/o'], ['Played', 'Walkover'], ['Forfeit', ''], ['Walkover', '']]) {
    const m = built(status, score);
    assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], `${status} ${score}`);
    assert.strictEqual(m.matches.length, 0);
    assert.strictEqual(m.warnings.filter(w => /walkover in an outside event \(Spring Open\)/.test(w.text)).length, 1);
  }
  // Started and stopped is a match.
  assert.strictEqual(built('Played', '6-3 2-1 ret').ladder[0], P(10));
});

test('friendlies and incomplete matches never move anyone', () => {
  const m = L.build(tabs({ matches: [['2026-10-05', P(10), P(1), P(10), '6-0 6-0', 'Friendly'], ['2026-10-06', P(9), P(8), P(9), '6-4 3-2', 'Incomplete']] }), '2026-10-10');
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('a challenge more than 4 up is flagged for the Director', () => {
  const m = L.build(tabs({ matches: [['2026-10-05', P(9), P(2), P(9), '6-4 6-4', 'Challenge']] }), '2026-10-10');
  assert.ok(m.warnings.some(w => /more than 4 spots/.test(w.text)));
});

test('rows dated after today wait', () => {
  const m = L.build(tabs({ matches: [['2026-10-20', P(8), P(5), P(8), '6-4 6-4', 'Challenge']] }), '2026-10-10');
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('new players join at their entry position and others slide down', () => {
  const t = tabs();
  t.Players.push(['P11', 'New', 'Guy', 'Constantia', '2026-10-08', 4]);
  const m = L.build(t, '2026-10-10');
  assert.deepStrictEqual(order(m).slice(0, 6), [1, 2, 3, 11, 4, 5]);
  const view = L.publicView(m);
  assert.strictEqual(view.players['new-g'].placementDue, true);
});

test('names: first name and surname initial, longer when two would clash', () => {
  const names = L.displayNames([{ id: 1, first: 'David', last: 'Adams' }, { id: 2, first: 'David', last: 'Abrahams' }, { id: 3, first: 'Sipho', last: 'Dlamini' }]);
  const n = [1, 2, 3].map(id => names.get(id));
  assert.deepStrictEqual(n, ['David Ad.', 'David Ab.', 'Sipho D.']);
});

test('scores read from either side', () => {
  assert.strictEqual(L.parseScore('4-6 6-3 7-10').text, '6-4 3-6 [10-7]');
  assert.strictEqual(L.parseScore('7-6(5) 6-2').gamesW, 13);
  const tb = L.parseScore('6-4 3-6 7-10');  // a match tiebreak is one game, to whoever won it
  assert.deepStrictEqual([tb.gamesW, tb.gamesL], [11, 9]);  // read from the tiebreak winner's side: 4-6 6-3 [10-7]
  assert.deepStrictEqual([tb.setsW, tb.setsL, tb.mtbW, tb.mtbL], [1, 1, 1, 0], 'a match tiebreak isn’t a set');
  const two = L.parseScore('7-6(5) 1-6 10-8');  // a set tiebreak and a match tiebreak, neither's points as games
  assert.deepStrictEqual([two.setsW, two.setsL, two.gamesW, two.gamesL, two.tbW, two.tbL, two.mtbW, two.mtbL, two.text], [1, 1, 9, 12, 1, 0, 1, 0, '7-6 1-6 [10-8]']);
  const lost = L.parseScore('6-7 6-4 5-4');  // lost a set tiebreak, won a short-set tiebreak (at 4-4)
  assert.deepStrictEqual([lost.setsW, lost.setsL, lost.tbW, lost.tbL, lost.mtbW], [2, 1, 1, 1, 0]);
});

test('a 4-game short third set counts as a set, games and all, with its tiebreak at 4-4', () => {
  const s = L.parseScore('6-4 3-6 4-2');
  assert.deepStrictEqual([s.setsW, s.setsL, s.gamesW, s.gamesL, s.text], [2, 1, 13, 12, '6-4 3-6 4-2']);
  const tb = L.parseScore('4-6 6-3 4-5(3)');
  assert.deepStrictEqual([tb.setsW, tb.text], [2, '6-4 3-6 5-4']);
});

test('the festive break is optional: only players with a Festive row freeze, for the whole break by default', () => {
  const t = tabs({ freezes: [[P(1), 'Festive', '', '', 'TRUE'], [P(3), 'Injury', '2026-12-10', '', 'TRUE']] });
  const during = L.build(t, '2026-12-25');
  assert.strictEqual(during.frozenNow.size, 2);
  assert.strictEqual(during.frozenNow.get(P(1)).reason, 'festive');
  assert.strictEqual(during.frozenNow.get(P(1)).until, '2027-01-03');
  assert.strictEqual(during.frozenNow.get(P(3)).reason, 'injury');
  assert.strictEqual(during.frozenNow.has(P(2)), false);
  assert.strictEqual(during.warnings.length, 0);
  const after = L.build(t, '2027-01-04');
  assert.strictEqual(after.frozenNow.has(P(1)), false);
});

test('empty sheet rows holding only an unticked checkbox are ignored', () => {
  const t = tabs({ freezes: [['', '', '', '', 'FALSE'], ['', '', '', '', 'FALSE']] });
  const m = L.build(t, '2026-11-25');
  assert.strictEqual(m.warnings.length, 0);
  assert.strictEqual(m.freezes.length, 0);
});

test('Placements From: late entries before it are slotted in by the Director, with no placement match owed', () => {
  const t = tabs();
  t.Settings.push(['Placements From', '2027-01-01']);
  t.Players.push(['P11', 'Late', 'Entry', 'Constantia', '2026-12-05', 3]);
  t.Players.push(['P12', 'January', 'Joiner', 'Pinelands', '2027-01-10', 0]);
  const m = L.build(t, '2027-01-12');
  assert.deepStrictEqual(order(m).slice(0, 4), [1, 2, 11, 3]);
  assert.strictEqual(m.placementDue.has('P11'), false);
  assert.strictEqual(m.placementDue.has('P12'), true);
});

test('Off ladder: quietly off from the From date, back at the same place on the To date', () => {
  const off = (to) => [[P(8), 'Off ladder', '2026-12-05', to, 'TRUE']];
  const matches = [['2026-10-20', P(8), P(6), P(8), '6-4 6-4', 'Challenge'], ['2026-12-12', P(10), P(9), P(10), '6-3 6-3', 'Challenge']];
  // Before: P8 leapfrogged P6 in October, so P8 is #6.
  let m = L.build(tabs({ matches, freezes: off('2026-12-21') }), '2026-12-04');
  assert.strictEqual(m.ladder.indexOf(P(8)) + 1, 6);
  // While off: everyone below moves up, nothing is said in public, and the match history stays.
  m = L.build(tabs({ matches, freezes: off('2026-12-21') }), '2026-12-15');
  assert.strictEqual(m.ladder.includes(P(8)), false);
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 6, 7, 10, 9]);
  assert.strictEqual(m.movements.some(x => x.id === P(8)), true); // only the October climb, nothing about leaving
  assert.strictEqual(m.movements.some(x => /left|off/i.test(x.text)), false);
  assert.strictEqual(m.record.get(P(8)).length, 0);
  assert.strictEqual(m.stats.get(P(8)).wins, 1);
  assert.deepStrictEqual(m.offNow.map(o => [o.id, o.at, o.until]), [[P(8), 6, '2026-12-21']]);
  // The public feed leaves out his own lines while he's off; they're back once he is.
  const mine = model => L.publicView(model).movements.filter(x => x.p === model.players.get(P(8)).key).length;
  assert.strictEqual(mine(m), 0);
  assert.strictEqual(mine(L.build(tabs({ matches, freezes: off('2026-12-21') }), '2026-12-22')), 1);
  const v = L.publicView(m);
  assert.ok(!v.players['first8-l'].rank);
  assert.strictEqual(v.ladder.includes('first8-l'), false);
  // Back on the To date at #6, everyone from there down one.
  m = L.build(tabs({ matches, freezes: off('2026-12-21') }), '2026-12-21');
  assert.deepStrictEqual(order(m), [1, 2, 3, 4, 5, 8, 6, 7, 10, 9]);
  assert.strictEqual(m.offNow.length, 0);
  // A blank To keeps them off; a Move to on the return day still decides where they go.
  m = L.build(tabs({ matches, freezes: off('') }), '2027-02-01');
  assert.strictEqual(m.ladder.includes(P(8)), false);
  m = L.build(tabs({ matches, freezes: off('2026-12-21'), adjustments: [['2026-12-21', P(8), 'Move to', 9, 'Back']] }), '2026-12-22');
  assert.strictEqual(m.ladder.indexOf(P(8)) + 1, 9);
  // Unticked, it does nothing (but the Director is told).
  m = L.build(tabs({ matches, freezes: [[P(8), 'Off ladder', '2026-12-05', '', 'FALSE']] }), '2026-12-15');
  assert.strictEqual(m.ladder.includes(P(8)), true);
  assert.ok(m.warnings.some(w => /isn’t ticked Approved/.test(w.text)));
});

test('Move rows on the same date land exactly where written, in any row order', () => {
  const adjustments = [
    ['2026-10-05', P(1), 'Move to', 3, 'Reseed'],
    ['2026-10-05', P(10), 'Move to', 1, 'Reseed'],
    ['2026-10-05', P(5), 'Move to', 2, 'Reseed'],
  ];
  const m = L.build(tabs({ adjustments }), '2026-10-10');
  assert.deepStrictEqual(order(m), [10, 5, 1, 2, 3, 4, 6, 7, 8, 9]);
  assert.strictEqual(m.warnings.length, 0);
});

test('a Move to before Placements From is a quiet correction: no movement line, started and best count from there', () => {
  const t = tabs({
    matches: [['2026-10-03', P(6), P(5), P(6), '6-4 6-4', 'Challenge']],
    adjustments: [['2026-10-05', P(2), 'Move to', 7, 'place corrected']],
  });
  t.Players.push([P(11), 'First11', 'Last11', 'Claremont', '2026-10-02', 3]);
  t.Settings.push(['Placements From', '2026-11-01']);
  t.Adjustments.push(['2026-10-05', P(11), 'Move to', 9, 'place corrected']);
  const m = L.build(t, '2026-10-10');
  assert.deepStrictEqual(order(m), [1, 3, 4, 6, 5, 7, 2, 8, 11, 9, 10]);
  assert.deepStrictEqual(m.movements.map(x => x.text), ['joined at #9', 'beat First5 L.: #7 → #6']);  // his join line shows where he was put
  const h2 = m.history.get(P(2));
  assert.deepStrictEqual(h2[h2.length - 1], ['2026-10-05', 7]);
  assert.ok(h2[0][0] < '2026-10-05', 'his history from the day he joined stays');
  assert.strictEqual(m.history.get(P(11))[0][0], '2026-10-02', 'a late entry still starts on his Joined date');
  // Moved to the place he already had: no new history entry, but he still starts there.
  t.Adjustments.push(['2026-10-06', P(4), 'Move to', 3, 'place corrected']);
  const same = L.build(t, '2026-10-10');
  assert.strictEqual(same.stats.get(P(4)).startRank, 3);
  assert.deepStrictEqual(L.sinceRestart(same.history.get(P(4)), same.restart.get(P(4)))[0], ['2026-10-06', 3]);
  assert.strictEqual(m.stats.get(P(2)).startRank, 7);
  assert.strictEqual(m.stats.get(P(2)).bestRank, 7);
  // From Placements From on, a move is in the movements as before.
  t.Adjustments.push(['2026-11-05', P(1), 'Move to', 4, 'place corrected']);
  const later = L.build(t, '2026-11-10');
  assert.ok(later.movements.some(x => x.text === 'placed at #4 by the Ladder Director (place corrected)'));
  assert.strictEqual(later.history.get(P(1))[0][1], 1);
});

test('a player with no Joined date: the Launch Date for the founders, the day first seen for a newcomer', () => {
  const t = tabs({ players: 4, matches: [['2026-10-20', P(3), P(2), P(3), '6-4 6-4', 'Challenge']] });
  t.Players[3][4] = '';                                   // P3: a founder, blank date, has played
  t.Players.push([P(5), 'First5', 'Last5', 'Claremont', '', '']);  // P5: added later, blank date
  const seen = { [P(3)]: '2026-10-01', [P(1)]: '2026-10-01', [P(2)]: '2026-10-01', [P(4)]: '2026-10-01' };  // on the sheet at the first look
  const firstSeen = (id, active, launch) => (seen[id] ||= '2026-12-02');
  const m = L.build(t, '2026-12-02', { firstSeen });
  assert.strictEqual(m.players.get(P(3)).joined, '2026-10-01');
  assert.strictEqual(m.players.get(P(5)).joined, '2026-12-02');
  assert.ok(m.warnings.some(w => /Last5/.test(w.who) && w.text === 'Has no Joined date, so counts as joining on 2 Dec.'));
  assert.ok(!m.warnings.some(w => /no Joined date/.test(w.text) && !/Last5/.test(w.who)));   // founders aren't flagged
  // A week on it's still the day first seen; and a match entered with an earlier date moves the join back to it.
  assert.strictEqual(L.build(t, '2026-12-09', { firstSeen }).players.get(P(5)).joined, '2026-12-02');
  const t2 = { ...t, Matches: [...t.Matches, ['2026-12-01', P(5), P(4), P(5), '6-3 6-3', 'Placement']] };
  assert.strictEqual(L.build(t2, '2026-12-09', { firstSeen }).players.get(P(5)).joined, '2026-12-01');
  // Without a memory of when players were seen: the Launch Date, as before.
  assert.strictEqual(L.build(t, '2026-12-02').players.get(P(5)).joined, '2026-10-01');
});

test('Entry Positions that clash or leave gaps are flagged; the same position on different days is fine', () => {
  const t = tabs({ players: 5 });
  t.Players.push([P(6), 'First6', 'Last6', 'Claremont', '2026-11-01', 3]);   // a newcomer at #3: fine
  assert.ok(!L.build(t, '2026-12-02').warnings.some(w => /Entry Position|Starting order/.test(`${w.who} ${w.text}`)));
  t.Players[2][5] = 4;                                                       // P2 now shares 4 with P4, and 2 is missing
  const w = L.build(t, '2026-12-02').warnings.map(w => `${w.who}: ${w.text}`);
  assert.ok(w.includes('Entry Position 4: First2 Last2 and First4 Last4 all have it, joining 1 Oct. Only one can.'), w.join('\n'));
  assert.ok(w.includes('Starting order: Nobody has Entry Position 2, so the founders’ starting places skip a number.'), w.join('\n'));
});

test('a changed Entry Position is reported with who it moves', () => {
  const t = tabs({ players: 5 });
  const before = L.build(t, '2026-12-02');
  const placed = Object.fromEntries([...before.players.values()].map(p => [p.id, { joined: p.joined, entry: p.entry }]));
  assert.strictEqual(L.placementChanges(placed, t, '2026-12-02', {}, before), null);
  t.Players[5][5] = 1; t.Players[1][5] = 5;                                  // P5 and P1 swap starting places
  const after = L.build(t, '2026-12-02');
  const r = L.placementChanges(placed, t, '2026-12-02', {}, after);
  assert.deepStrictEqual(r.changes.map(c => c.what.join()), ['Entry Position 1 → 5', 'Entry Position 5 → 1']);
  assert.deepStrictEqual(r.moved.map(m => [m.was, m.now]), [[5, 1], [1, 5]]);
  // A new player isn't a change.
  t.Players.push([P(7), 'First7', 'Last7', 'Claremont', '2026-12-01', 2]);
  assert.strictEqual(L.placementChanges(Object.fromEntries([...after.players.values()].map(p => [p.id, { joined: p.joined, entry: p.entry }])), t, '2026-12-02', {}, L.build(t, '2026-12-02')), null);
});

test('a new row goes after the last row with anything in it, whatever stray spaces or gaps there are', () => {
  const head = ['First Name', 'Last Name'];
  assert.strictEqual(L.nextFreeRow([head, ['A', 'B']]), 3);
  assert.strictEqual(L.nextFreeRow([head, ['A', 'B'], ['', '', ' ']]), 3);            // a row of spaces is free
  assert.strictEqual(L.nextFreeRow([head, ['A', 'B'], [], ['C', 'D'], ['  ']]), 5);   // a gap mid-list: after the last real row
  assert.strictEqual(L.nextFreeRow([head]), 2);
  assert.strictEqual(L.nextFreeRow([head, ['A', 'B', 'TRUE'], ['', '', 'FALSE'], ['', '', 'FALSE']]), 3); // unticked checkboxes are free
});

test('▲▼ counts only places won or lost in your own matches, over 30 days', () => {
  const matches = [
    ['2026-10-05', P(8), P(5), P(8), '6-4 6-4', 'Challenge'], // P8 #8 → #5; P5 slides one; P6, P7 pushed down by others
    ['2026-10-08', P(6), P(4), P(6), '6-4 6-4', 'Challenge'], // P6 #7 → #4
  ];
  const adjustments = [['2026-10-09', P(10), 'Move', 1, 'Seeded']]; // pushes everyone down one: not personal
  const mv = day => { const s = L.build(tabs({ matches, adjustments }), day).stats; return n => s.get(P(n)).mv30; };
  const now = mv('2026-10-20');
  assert.deepStrictEqual([8, 5, 6, 4, 7, 1, 10].map(now), [3, -1, 3, -1, 0, 0, 0]);
  const later = mv('2026-11-10'); // both matches more than 30 days ago
  assert.deepStrictEqual([8, 5, 6, 4].map(later), [0, 0, 0, 0]);
  // Exactly 30 days: a result on 5 Oct counts on its 30th day (3 Nov) and is gone on its 31st (4 Nov).
  assert.deepStrictEqual([8, 5].map(mv('2026-11-03')), [3, -1]);
  assert.deepStrictEqual([8, 5].map(mv('2026-11-04')), [0, 0]);
  // A forfeit penalty counts against the player who forfeited.
  const f = L.build(tabs({ matches: [
    ['2026-10-05', P(4), P(3), P(4), '', 'Forfeit'],
    ['2026-10-12', P(6), P(3), P(6), '', 'Forfeit'],
    ['2026-10-19', P(7), P(3), P(7), '', 'Forfeit'],
  ] }), '2026-10-25');
  assert.strictEqual(f.stats.get(P(3)).mv30, -7); // slid one three times, then the penalty: #6 to the bottom (#10)
});

test('a placement win is where a newcomer goes in, not a climb; the player he beat still slides one', () => {
  const t = tabs({ matches: [
    ['2026-10-15', 'P11', P(3), 'P11', '6-3 6-3', 'Challenge'], // his first ladder match: his placement
    ['2026-10-20', 'P11', P(2), 'P11', '6-4 6-4', 'Challenge'], // then an ordinary climb
  ] });
  t.Players.push(['P11', 'New', 'Guy', 'Constantia', '2026-10-08', 0]); // joins at the bottom (#11)
  const m = L.build(t, '2026-10-25'), s = m.stats.get('P11');
  const [placing, climb] = m.matches.filter(x => x.w === 'P11');
  assert.deepStrictEqual([placing.placement, placing.placed, placing.moved || 0], [true, 3, 0]);
  assert.deepStrictEqual([climb.placement, climb.moved], [undefined, 1]);
  assert.deepStrictEqual([s.mv30, s.spotsGained, s.upsets, s.startRank, s.rank], [1, 1, 1, 3, 2]);
  assert.strictEqual(m.stats.get(P(3)).mv30, -1, 'beaten in a placement match: down one');
  assert.ok(m.movements.some(x => x.id === 'P11' && x.kind === 'move' && /placed at #3/.test(x.text)));
  assert.strictEqual(L.publicView(m).matches.find(x => x.wRank === 11).placed, 3);
});

test('challenges made before the new rules are checked by the old ones', () => {
  const t = tabs({ freezes: [[P(5), 'Holiday', '2026-10-01', '2026-10-14', 'TRUE']] });
  t.Challenges.push(['C1', '2026-10-05', P(8), P(3), 'Requested']); // #5 frozen: 7, 6, 4, 3 under the old rules
  const w = L.build(t, '2026-10-05').warnings.map(x => JSON.stringify(x)).join('\n');
  assert.ok(!/\(#3\) from #8/.test(w), w);
});

test('declining costs 14 days of your own challenges, 7 if you accept one after; never free, and they add up', () => {
  const k = n => `first${n}-l`;
  const base = { ...L.publicView(L.build(tabs(), '2026-12-15')), today: '2026-12-15' }; // Tue 15 Dec
  const dec = (id, by, endedOn) => ({ id, challenger: k(by), defender: k(8), status: 'declined', issued: endedOn, endedOn, deadline: L.addDays(endedOn, 10) });
  const spans = v => L.declineBlocks(v, k(8)).map(x => `${x.from}..${x.to}`);
  // One decline on Tue 15 Dec: 15 to 28 Dec.
  const one = { ...base, fixtures: [dec('1', 9, '2026-12-15')] };
  assert.deepStrictEqual(spans(one), ['2026-12-15..2026-12-28']);
  const c = L.canChallenge(one, k(8), k(6));
  assert.ok(!c.ok && /You refused .*'s challenge, so no challenge of your own can be played before 29 Dec/.test(c.why), c.why);
  assert.strictEqual(L.opensOn(one, k(8), k(6)).date, '2026-12-19'); // the window reaches 29 Dec on Sat 19 Dec
  // The same on a Sunday: still 14 days.
  assert.deepStrictEqual(spans({ ...base, today: '2026-12-20', fixtures: [dec('1', 9, '2026-12-20')] }), ['2026-12-20..2027-01-02']);
  // Accept a challenge after it: 7 days.
  const took = { ...one, fixtures: [...one.fixtures, { id: '2', challenger: k(10), defender: k(8), status: 'confirmed', issued: '2026-12-15', confirmedOn: '2026-12-16', matchDate: '2026-12-19' }] };
  assert.deepStrictEqual(spans(took), ['2026-12-15..2026-12-21']);
  assert.ok(L.inWeeks(L.openWeeks(took, k(8), k(6)), '2026-12-22'));
  // A challenge of his own already booked this week: this week's days don't count, so it runs 21 Dec to 3 Jan.
  const had = { ...one, fixtures: [...one.fixtures, { id: '3', challenger: k(8), defender: k(5), status: 'confirmed', issued: '2026-12-14', matchDate: '2026-12-17' }] };
  assert.deepStrictEqual(spans(had), ['2026-12-21..2027-01-03']);
  // Two declines: 28 days.
  assert.deepStrictEqual(spans({ ...one, fixtures: [dec('1', 9, '2026-12-15'), dec('4', 10, '2026-12-16')] }), ['2026-12-15..2026-12-28', '2026-12-29..2027-01-11']);
  // Turned into Cancelled by the Director, or declined before the rule began: nothing.
  assert.deepStrictEqual(spans({ ...one, fixtures: [{ ...dec('1', 9, '2026-12-15'), status: 'cancelled' }] }), []);
  assert.deepStrictEqual(spans({ ...one, fixtures: [dec('1', 9, '2026-12-10')] }), []);
  // Booking a challenge he made before the decline isn't stopped (only new ones are).
  assert.ok(L.openWeeks(one, k(8), k(5), { skip: '3' }).length);
});

test('Invited By: the inviter by full name, his key in public; an unknown name is a warning', () => {
  const t = tabs({ players: 4 });
  t.Players[0].push('Invited By');
  t.Players[3].push('First1 Last1');
  t.Players[4].push('Nobody Here');
  const m = L.build(t, '2026-12-15');
  assert.equal(m.players.get('P3').invitedBy, 'P1');
  assert.equal(m.players.get('P4').invitedBy, '');
  assert.ok(m.warnings.some(w => /Nobody Here/.test(w.text) && /Invited By/.test(w.where)));
  const v = L.publicView(m);
  const key = id => m.players.get(id).key;
  assert.equal(v.players[key('P3')].invitedBy, key('P1'));
  assert.equal(v.players[key('P2')].invitedBy, undefined);
});

test('a forfeit moves the ladder, but is no win or loss in the stats', () => {
  const matches = [['2026-10-05', P(6), P(5), P(6), '6-4 6-4', 'Challenge'], ['2026-10-12', P(6), P(3), P(6), '', 'Forfeit']];
  const m = L.build(tabs({ matches }), '2026-10-20'), id = n => `P${n}`;
  assert.strictEqual(m.ladder.indexOf(id(6)) + 1, 3); // up to #5, then #3
  const s = m.stats.get(id(6)), l = m.stats.get(id(3));
  assert.deepStrictEqual([s.wins, s.losses, s.fw, s.winRate, s.streak, s.bestStreak, s.form.join(''), s.upsets, s.recent], [1, 0, 1, 1, 1, 1, 'W', 1, 1]);
  assert.deepStrictEqual([l.losses, l.fl, l.winRate, l.streak, l.form.length, l.played], [0, 1, 0, 0, 0, 0]);
});

test('a forfeit cleared early takes up the week it was booked for, not the one it went in', () => {
  const v = L.publicView(L.build(tabs(), '2026-10-05')), k = n => `first${n}-l`; // a Monday
  const f = { id: '1', challenger: k(8), defender: k(6), status: 'forfeit', matchDate: '2026-10-05' };
  const weeks = x => L.openWeeks({ ...v, fixtures: [x] }, k(8), null).map(w => w.week);
  assert.ok(!weeks(f).includes('2026-10-05') && weeks(f).includes('2026-10-12'));
  assert.ok(weeks({ ...f, weekDate: '2026-10-13' }).includes('2026-10-05') && !weeks({ ...f, weekDate: '2026-10-13' }).includes('2026-10-12'));
});
