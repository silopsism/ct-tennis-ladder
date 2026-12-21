'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Reactions = require('../reactions.js');

const A = 'a'.repeat(32), B = 'b'.repeat(32);

test('reactions: one per browser per article, picking another moves it, tapped off again, kept in the file', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rx-')), 'reactions.json');
  const rx = Reactions.makeStore(file);
  assert.deepStrictEqual(rx.set('noah-julien', '🔥', A, true), { counts: { '🔥': 1 }, mine: ['🔥'] });
  rx.set('noah-julien', '🔥', A, true); // a second tap on is still one
  rx.set('noah-julien', '🔥', B, true);
  assert.deepStrictEqual(rx.countsOf('noah-julien'), { '🔥': 2 });
  // B picks another: it moves.
  assert.deepStrictEqual(rx.set('noah-julien', '🏆', B, true), { counts: { '🔥': 1, '🏆': 1 }, mine: ['🏆'] });
  // Only a hash of the browser's ID is kept.
  assert.ok(!fs.readFileSync(file, 'utf8').includes(A));
  assert.deepStrictEqual(Reactions.makeStore(file).counts(), { 'noah-julien': { '🔥': 1, '🏆': 1 } });
  // Off the last one, the article goes.
  rx.set('noah-julien', '🔥', A, false); rx.set('noah-julien', '🏆', B, false);
  assert.deepStrictEqual(rx.counts(), {});
});

test('reactions: only the set emoji, a real browser ID and an article ID; an article can be cleared', () => {
  const rx = Reactions.makeStore(null);
  assert.ok(rx.set('x', '💩', A, true).error);
  assert.ok(rx.set('x', '🔥', 'short', true).error);
  assert.ok(rx.set('../x', '🔥', A, true).error);
  rx.set('x', '👏', A, true);
  assert.strictEqual(rx.clear('x'), true);
  assert.strictEqual(rx.clear('x'), false);
  assert.deepStrictEqual(rx.counts(), {});
});

test('reactions: a tap from a phone with a personal link keeps the player, shown with the ones that have none', () => {
  const C = 'c'.repeat(32);
  const rx = Reactions.makeStore(null);
  rx.set('x', '👏', A, true, 'liam p');
  rx.set('x', '👏', B, true);
  rx.set('x', '🔥', C, true);
  assert.deepStrictEqual(rx.who(), { x: { '👏': { ids: ['liam p'], more: 1 } } });
  // B opens his link and taps the one he already gave: it's still one tap, now with his name.
  assert.deepStrictEqual(rx.set('x', '👏', B, true, 'sipho d'), { counts: { '🔥': 1, '👏': 2 }, mine: ['👏'] });
  assert.deepStrictEqual(rx.whoOf('x'), { '👏': { ids: ['liam p', 'sipho d'], more: 0 } });
  // Taken back with the name on it.
  assert.deepStrictEqual(rx.set('x', '👏', A, false), { counts: { '🔥': 1, '👏': 1 }, mine: [] });
  assert.deepStrictEqual(rx.whoOf('x'), { '👏': { ids: ['sipho d'], more: 0 } });
});

test('reactions: a player with the link open on two devices has one reaction, seen as theirs on both', () => {
  const rx = Reactions.makeStore(null), C = 'c'.repeat(32);
  rx.set('art', '🔥', A, true, 'fin-m'); // the phone
  // The computer, same link: the phone's reaction is its own too.
  assert.deepStrictEqual(rx.set('art', '🔥', B, true, 'fin-m'), { counts: { '🔥': 1 }, mine: ['🔥'] });
  // Picking another on the computer moves it: still one.
  assert.deepStrictEqual(rx.set('art', '🏆', B, true, 'fin-m'), { counts: { '🏆': 1 }, mine: ['🏆'] });
  // Someone else's browser isn't affected, and one with no link stays its own.
  rx.set('art', '🏆', C, true);
  assert.deepStrictEqual(rx.set('art', '🏆', A, false, 'fin-m'), { counts: { '🏆': 1 }, mine: [] });
  assert.deepStrictEqual(rx.whoOf('art'), {});
});

test('reactions: a player’s own, by their link, from any device', () => {
  const rx = Reactions.makeStore(null);
  rx.set('one', '🔥', A, true, 'fin-m');
  rx.set('two', '🏆', B, true, 'fin-m');
  rx.set('two', '🎾', 'c'.repeat(32), true, 'other');
  rx.set('three', '🎾', A, true); // no link open then: not known as theirs
  assert.deepStrictEqual(rx.mineOf('fin-m'), { one: '🔥', two: '🏆' });
  assert.deepStrictEqual(rx.mineOf(''), {});
});
