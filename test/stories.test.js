'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Stories = require('../stories.js');

const seed = [
  { id: 'a', date: '2026-12-08', kind: 'Match report', title: 'Noah wins', line: 'Noah beat Julien', match: '2026-12-08~noah-s~julien-g', body: ['One.', 'Two.'] },
  { id: 'b', date: '2026-12-07', kind: 'Match report', title: 'Paul wins', line: '', match: '', body: ['Three.'] },
];
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stories-')), 'articles.json');

test('it starts with the seed articles, all showing, newest first, and keeps them', () => {
  const file = tmp();
  const s = Stories.makeStore(file, seed);
  assert.deepEqual(s.shown().map(a => a.id), ['a', 'b']);
  s.set('b', { status: 'hidden' });
  // Read again from the file: the seed isn't used a second time.
  assert.deepEqual(Stories.makeStore(file, seed).shown().map(a => a.id), ['a']);
});

test('writing one: checked and tidied, a draft until published', () => {
  const s = Stories.makeStore(tmp(), seed);
  assert.equal(s.save({ title: '', date: '2026-12-11', body: 'x' }).error, 'Give it a title.');
  assert.equal(s.save({ title: 'T', date: 'soon', body: 'x' }).error, 'Pick a date.');
  assert.equal(s.save({ title: 'T', date: '2026-12-11', body: '  \n\n ' }).error, 'Write the article first.');
  const a = s.save({ title: '  Courts   closed ', date: '2026-12-11', kind: 'News', body: 'First  para.\r\n\r\nSecond\npara.', match: 'nonsense' });
  assert.equal(a.id, '2026-12-11-courts-closed');
  assert.deepEqual([a.title, a.status, a.match, a.body], ['Courts closed', 'draft', '', ['First para.', 'Second para.']]);
  assert.ok(!s.shown().some(x => x.id === a.id), 'a draft isn’t on Home');
  s.set(a.id, { status: 'showing' });
  assert.equal(s.shown()[0].id, a.id, 'published, and the newest');
  assert.equal(s.save({ title: 'Courts closed', date: '2026-12-11', body: 'Again' }).id, '2026-12-11-courts-closed-2');
  // Editing keeps the id.
  const e = s.save({ id: a.id, title: 'Courts closed on the 19th', date: '2026-12-11', kind: 'News', body: 'New.', status: 'showing' });
  assert.equal(e.id, a.id);
  assert.equal(s.all().find(x => x.id === a.id).title, 'Courts closed on the 19th');
});

test('pinning keeps one first, and Home shows six at most', () => {
  const s = Stories.makeStore(tmp(), seed);
  s.set('b', { pinned: true });
  assert.deepEqual(s.shown().map(a => a.id), ['b', 'a']);
  assert.equal(s.shown()[0].pinned, true);
  s.set('a', { pinned: true });
  assert.deepEqual(s.shown().map(a => [a.id, !!a.pinned]), [['a', true], ['b', false]], 'one pinned at a time');
  s.set('a', { status: 'hidden' });
  assert.equal(s.all().find(a => a.id === 'a').pinned, false, 'hiding unpins');
  for (let i = 1; i <= 8; i++) s.set(s.save({ title: `T${i}`, date: `2026-12-1${i % 10}`, body: 'x' }).id, { status: 'showing' });
  assert.equal(s.shown().length, Stories.SHOWN);
  assert.equal(s.showing().length, 9, 'the News page has every one showing');
  assert.deepEqual(s.shown(), s.showing().slice(0, Stories.SHOWN), 'Home has the first of them');
  assert.ok(s.remove('b'));
  assert.ok(!s.remove('b'));
});
