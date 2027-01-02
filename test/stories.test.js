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

test('off Home: still in News, not on Home; pinning or putting it back brings it home', () => {
  const s = Stories.makeStore(tmp(), seed);
  s.set('a', { pinned: true });
  s.set('a', { home: false });
  const a = s.all().find(x => x.id === 'a');
  assert.deepEqual([a.status, a.offHome, a.pinned], ['showing', true, false], 'off Home unpins and stays showing');
  assert.ok(s.showing().some(x => x.id === 'a' && x.offHome), 'News still has it, marked');
  assert.ok(!s.shown().some(x => x.id === 'a'), 'Home doesn’t');
  s.set('a', { home: true });
  assert.ok(s.shown().some(x => x.id === 'a'), 'back on Home');
  s.set('a', { home: false });
  s.set('a', { pinned: true });
  assert.equal(s.all().find(x => x.id === 'a').offHome, undefined, 'pinning puts it back on Home');
  s.set('b', { home: false });
  s.save({ id: 'b', title: 'B again', date: '2026-12-01', body: 'x', status: 'showing' });
  assert.equal(s.all().find(x => x.id === 'b').offHome, true, 'editing keeps it off Home');
});

test('a photo: kept beside the articles, replaced, taken off, and gone when its article is deleted', async () => {
  const file = tmp(), dir = path.join(path.dirname(file), 'news-photos');
  const s = Stories.makeStore(file, seed, dir);
  const jpeg = n => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2000, n)]).toString('base64')}`;
  const form = { kind: 'Match report', date: '2026-12-10', title: 'With a photo', body: 'Text.', status: 'showing' };
  const a = s.save({ ...form, photo: jpeg(1), photoShape: 'tall', photoCap: '  Noah   serving ' });
  assert.match(a.photo, /^\/news-photos\/[a-f0-9]{24}\.jpg$/);
  assert.equal(a.photoShape, 'tall');
  assert.equal(a.photoCap, 'Noah serving');
  const firstUrl = a.photo, first = firstUrl.slice(13);
  assert.ok(s.photoFile(first));
  const shown = s.showing().find(x => x.id === a.id);
  assert.deepEqual([shown.photo, shown.photoShape, shown.photoCap], [a.photo, 'tall', 'Noah serving']);
  // Saved again without a new one: it keeps it.
  assert.equal(s.save({ ...form, id: a.id, photo: 'keep', photoShape: 'tall' }).photo, firstUrl);
  // A new one replaces it; the old file goes.
  const b = s.save({ ...form, id: a.id, photo: jpeg(2), photoShape: 'wide' });
  assert.notEqual(b.photo, firstUrl);
  assert.equal(b.photoShape, 'wide');
  await new Promise(r => setTimeout(r, 50));
  assert.ok(!fs.existsSync(path.join(dir, first)));
  // Taken off: no photo, no caption, and nothing about it in the News list.
  const c = s.save({ ...form, id: a.id, photo: '', photoCap: 'gone' });
  assert.equal(c.photo, undefined);
  assert.equal(c.photoCap, undefined);
  assert.ok(!('photo' in s.showing().find(x => x.id === a.id)));
  // Not a JPEG, or no photo folder: refused.
  assert.match(s.save({ ...form, photo: 'data:image/jpeg;base64,AAAA' }).error, /couldn’t be read/);
  assert.match(Stories.makeStore(tmp(), seed).save({ ...form, photo: jpeg(3) }).error, /can’t be kept/);
  // Deleting the article deletes its photo.
  const d = s.save({ ...form, title: 'Another', photo: jpeg(4) });
  const dFile = path.join(dir, d.photo.slice(13));
  assert.ok(fs.existsSync(dFile));
  assert.ok(s.remove(d.id));
  await new Promise(r => setTimeout(r, 50));
  assert.ok(!fs.existsSync(dFile));
  assert.equal(s.photoFile('../articles.json'), null);
});

test('a corrected result: the score in a who-beat-whom line follows it; any other line stays', () => {
  const s = Stories.makeStore(null, [
    { id: 'r', date: '2026-12-18', kind: 'Match report', title: 'R', line: 'Francios beat Fin 6-3 3-6 2-2 ret. · Francios moves up to #29', match: '2026-12-18~francios-vr~i-fin-m', body: ['x'] },
    { id: 'h', date: '2026-12-18', kind: 'Match report', title: 'H', line: 'A thriller at Eden', match: '2026-12-18~francios-vr~i-fin-m', body: ['x'] },
    { id: 'n', date: '2026-12-18', kind: 'News', title: 'N', line: 'Francios beat Fin 6-3', match: '', body: ['x'] },
    { id: 'd', date: '2026-12-18', kind: 'Match report', title: 'D', line: 'Francios beat Fin 6-3 6-7 7-6 7-6', match: '2026-12-18~francios-vr~i-fin-m', body: ['x'] },
  ]);
  const want = a => a.match === '2026-12-18~francios-vr~i-fin-m' ? { score: '3-6 6-3 2-2 ret.' } : null;
  assert.equal(s.fixScores(want), 1);
  const line = id => s.all().find(a => a.id === id).line;
  assert.equal(line('r'), 'Francios beat Fin 3-6 6-3 2-2 ret. · Francios moves up to #29');
  assert.equal(line('h'), 'A thriller at Eden');
  assert.equal(line('n'), 'Francios beat Fin 6-3');
  assert.equal(line('d'), 'Francios beat Fin 6-3 6-7 7-6 7-6'); // not the same number of sets: not a correction
  assert.equal(s.fixScores(want), 0); // already right
});

test('a Feature keeps its player’s stats from the day it’s published', () => {
  let n = 0;
  const s = Stories.makeStore(tmp(), [], '', k => k === 'lev-p' || k === 'noah-s' ? { player: k, at: `day ${++n}` } : null);
  const f = { kind: 'Feature', title: 'Lev', date: '2026-12-25', body: 'Q: Why?\n\nWhy not.\n\n[stat: climb]', match: '2026-12-08~noah-s~julien-g' };
  assert.match(s.save(f).error, /Pick the player/);
  const a = s.save({ ...f, player: 'lev-p' });
  assert.equal(a.stats, undefined, 'a draft has none yet');
  assert.equal(a.match, '', 'a player instead of a match');
  s.set(a.id, { status: 'showing' });
  assert.equal(s.showing()[0].stats.at, 'day 1');
  // Editing, hiding and showing again leave them be; asking brings them up to date.
  s.save({ ...f, id: a.id, player: 'lev-p', title: 'Lev P', status: 'showing' });
  s.set(a.id, { status: 'hidden' }); s.set(a.id, { status: 'showing' });
  assert.equal(s.showing()[0].stats.at, 'day 1');
  s.save({ ...f, id: a.id, player: 'lev-p', status: 'showing', newStats: true });
  assert.equal(s.showing()[0].stats.at, 'day 2');
  // Another player, another set of stats; no longer a Feature, none.
  s.save({ ...f, id: a.id, player: 'noah-s', status: 'showing' });
  assert.deepEqual(s.showing()[0].stats, { player: 'noah-s', at: 'day 3' });
  s.save({ ...f, id: a.id, player: 'noah-s', kind: 'News', status: 'showing' });
  assert.ok(!('stats' in s.showing()[0]) && !('player' in s.showing()[0]));
});

test('stories: an article is news once, the first time it goes up', () => {
  const s = Stories.makeStore(null, [{ id: 'old', date: '2026-12-01', kind: 'News', title: 'Old', body: ['x'] }]);
  const a = s.save({ kind: 'News', date: '2027-01-02', title: 'New', body: 'Text', status: 'draft' });
  assert.strictEqual(s.firstShown(a.id, ''), false); // a draft
  s.set(a.id, { status: 'showing' }); assert.strictEqual(s.firstShown(a.id, 'draft'), true);
  assert.strictEqual(s.firstShown(a.id, 'showing'), false); // edited
  s.set(a.id, { status: 'draft' }); s.firstShown(a.id, 'showing');
  s.set(a.id, { status: 'showing' }); assert.strictEqual(s.firstShown(a.id, 'draft'), false);
  // One from before this was kept: taken off (or back to a draft) and put back.
  s.set('old', { status: 'draft' }); assert.strictEqual(s.firstShown('old', 'showing'), false);
  s.set('old', { status: 'showing' }); assert.strictEqual(s.firstShown('old', 'draft'), false);
  const b = s.save({ kind: 'News', date: '2027-01-02', title: 'Straight up', body: 'Text', status: 'showing' });
  assert.strictEqual(s.firstShown(b.id, ''), true);
});
