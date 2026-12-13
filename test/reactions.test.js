'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Reactions = require('../reactions.js');

const A = 'a'.repeat(32), B = 'b'.repeat(32);

test('reactions: once per browser per emoji, tapped off again, kept in the file', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rx-')), 'reactions.json');
  const rx = Reactions.makeStore(file);
  assert.deepStrictEqual(rx.set('noah-julien', '🔥', A, true), { counts: { '🔥': 1 }, mine: ['🔥'] });
  rx.set('noah-julien', '🔥', A, true); // a second tap on is still one
  rx.set('noah-julien', '🔥', B, true);
  rx.set('noah-julien', '🎾', B, true);
  assert.deepStrictEqual(rx.countsOf('noah-julien'), { '🎾': 1, '🔥': 2 });
  assert.deepStrictEqual(rx.set('noah-julien', '🔥', B, false), { counts: { '🎾': 1, '🔥': 1 }, mine: ['🎾'] });
  // Only a hash of the browser's ID is kept.
  assert.ok(!fs.readFileSync(file, 'utf8').includes(A));
  assert.deepStrictEqual(Reactions.makeStore(file).counts(), { 'noah-julien': { '🎾': 1, '🔥': 1 } });
  // Off the last one, the article goes.
  rx.set('noah-julien', '🔥', A, false); rx.set('noah-julien', '🎾', B, false);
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
