// node --test: a retirement in an outside match (rules, section 7, from 1 January 2027)
const test = require('node:test');
const assert = require('node:assert');
const L = require('../ladder.js');

const build = (w, l, score, jump = '', { type = 'TSA', date = '2027-01-05' } = {}) => {
  const rows = [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position', 'Member']];
  for (let i = 1; i <= 20; i++) rows.push([`P${i}`, `First${i}`, `Last${i}`, 'Claremont', '2026-10-01', i, 'Y']);
  const m = L.build({ Players: rows, Freezes: [], Adjustments: [], Settings: [['Setting', 'Value'], ['Launch Date', '2026-10-01']],
    Fixtures: [['ID', 'OpenedDate', 'Player 1', 'Player 2', 'Status', 'Match Date', 'Winner', 'Score', 'Type', 'Jump'],
      ['1', '', `P${w}`, `P${l}`, 'Played', date, `P${w}`, score, type, jump]] }, '2027-01-10');
  return { m, x: m.matches[0], at: n => m.ladder.indexOf(`P${n}`) + 1, view: L.publicView(m).matches[0] };
};
const opts = (score, gap) => { const j = L.retireJump(L.parseScore(score), gap); return j && `${j.rule}: ${j.options.map(o => `${o.v}=${o.places}`).join(' ')}`; };

test('what the winner can choose, from the score', () => {
  assert.strictEqual(opts('6-3 2-1 ret', 11), 'ahead: Full=11 8=8 7=7 6=6 5=5');
  assert.strictEqual(opts('6-3 1-4 ret', 11), 'ahead: Full=11 8=8 7=7 6=6 5=5', 'a set up, behind in the second');
  assert.strictEqual(opts('6-3 3-6 3-1 ret', 7), 'ahead: Full=7 6=6 5=5', 'two games up in the final set');
  assert.strictEqual(opts('6-3 3-6 3-2 ret', 11), 'behind: 4=4 Stay=0', 'one game up is not enough');
  assert.strictEqual(opts('3-6 6-3 2-2 ret', 11), 'behind: 4=4 Stay=0');
  assert.strictEqual(opts('3-6 1-2 ret', 11), 'behind: 4=4 Stay=0');
  assert.strictEqual(opts('3-6 4-1 ret', 11), 'behind: 4=4 Stay=0', 'a set down');
  assert.strictEqual(opts('5-0 ret', 11), 'behind: 4=4 Stay=0', 'no set finished');
  assert.strictEqual(opts('3-6 1-2 ret', 2), 'behind: 4=2 Stay=0', 'never past the player beaten');
  assert.strictEqual(opts('6-3 2-1 ret', 5), 'ahead: Full=5', 'nothing to choose');
  assert.strictEqual(opts('6-3 6-2', 11), null);
  assert.strictEqual(opts('6-3 2-1 ret', -3), null, 'the higher-ranked player won');
});

test('the ladder moves by the choice, and not before it is made', () => {
  const due = build(15, 4, '3-6 1-2 ret');
  assert.ok(due.x.jumpDue && due.view.jumpDue); assert.strictEqual(due.at(15), 15); assert.strictEqual(due.at(4), 4);
  const four = build(15, 4, '3-6 1-2 ret', '4');
  assert.strictEqual(four.at(15), 11); assert.strictEqual(four.at(11), 12); assert.strictEqual(four.at(4), 4);
  assert.strictEqual(four.view.moved, 4); assert.strictEqual(four.view.to, 11);
  assert.strictEqual(four.m.stats.get('P4').mv30, 0, 'the player beaten has not moved');
  const stay = build(15, 4, '3-6 1-2 ret', 'Stay');
  assert.strictEqual(stay.at(15), 15); assert.ok(stay.view.stayed && !stay.view.jumpDue);
  assert.strictEqual(build(15, 4, '6-3 2-1 ret', 'Full').at(15), 4);
  assert.strictEqual(build(15, 4, '6-3 2-1 ret', '6').at(15), 9);
  const wrong = build(15, 4, '3-6 1-2 ret', 'Full');
  assert.ok(wrong.x.jumpDue); assert.ok(wrong.m.warnings.some(w => /doesn’t allow/.test(w.text)));
});

test('only outside matches, only from 1 January 2027; finished matches as before', () => {
  assert.strictEqual(build(15, 4, '3-6 6-3 2-2 ret', '', { date: '2026-12-18' }).at(15), 4);
  assert.strictEqual(build(7, 4, '3-6 1-2 ret', '', { type: 'Challenge' }).at(7), 4);
  assert.strictEqual(build(15, 4, '6-3 6-2').at(15), 4);
  assert.strictEqual(build(4, 15, '3-6 1-2 ret').at(4), 4);
});

test('a retirement keeps the winner’s games first', () => {
  const { x } = build(15, 4, '3-6 1-2 ret', '4');
  assert.strictEqual(x.score.text, '3-6 1-2 ret.');
  assert.strictEqual(x.score.gamesW, 4);
});
