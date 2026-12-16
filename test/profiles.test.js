// node --test test/profiles.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeStore, publicProfile } = require('../profiles.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'profiles-'));
// A tiny but real JPEG header, padded past the minimum size.
const jpeg = n => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 1)]).toString('base64')}`;
const files = dir => fs.readdirSync(path.join(dir, 'photos'));

test('a link opens only its own player, and a new link cancels the old one', () => {
  const s = makeStore(tmp());
  const a = s.newLink('Kyler Hugo'), b = s.newLink('Usman Kushimo');
  assert.strictEqual(s.whoseLink(a), 'kyler hugo');
  assert.strictEqual(s.whoseLink(b), 'usman kushimo');
  assert.strictEqual(s.whoseLink('x'.repeat(32)), null);
  assert.strictEqual(s.whoseLink('../../etc/passwd'), null);
  const a2 = s.newLink('Kyler Hugo');
  assert.strictEqual(s.whoseLink(a), null);
  assert.strictEqual(s.whoseLink(a2), 'kyler hugo');
});

test('links are stored as hashes, not the codes themselves', () => {
  const dir = tmp(); const s = makeStore(dir);
  const code = s.newLink('Kyler Hugo');
  assert.ok(!fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8').includes(code));
});

test('everything waits for approval, and only approved profiles are public', () => {
  const dir = tmp(); const s = makeStore(dir);
  assert.deepStrictEqual(s.submit('Kyler Hugo', { racquet: 'Babolat Pure Aero', hand: 'Left-handed', consent: true, photo: jpeg(5000) }), { ok: true });
  assert.strictEqual(s.live('Kyler Hugo'), null);
  assert.strictEqual(s.waiting().length, 1);
  const photo = s.pending('Kyler Hugo').photo;
  assert.match(photo, /^[a-f0-9]{24}\.jpg$/);
  assert.strictEqual(s.isLivePhoto(photo), false);
  assert.ok(s.approve('Kyler Hugo'));
  assert.strictEqual(s.live('Kyler Hugo').racquet, 'Babolat Pure Aero');
  assert.strictEqual(s.isLivePhoto(photo), true);
  assert.deepStrictEqual(publicProfile(s.live('Kyler Hugo')), { hand: 'Left-handed', racquet: 'Babolat Pure Aero', photo: `/photos/${photo}` });
  // A change waits too, while the approved version stays up.
  s.submit('Kyler Hugo', { racquet: 'Something rude', consent: true });
  assert.strictEqual(s.live('Kyler Hugo').racquet, 'Babolat Pure Aero');
  assert.ok(s.reject('Kyler Hugo'));
  assert.strictEqual(s.live('Kyler Hugo').racquet, 'Babolat Pure Aero');
  assert.strictEqual(s.pending('Kyler Hugo'), null);
  assert.deepStrictEqual(files(dir), [photo]); // the approved photo is kept
});

test('a replaced or rejected photo is deleted from disk', async () => {
  const dir = tmp(); const s = makeStore(dir);
  // Deleted in the background: give a busy disk up to 3 seconds.
  const gone = async name => { for (let i = 0; i < 150 && files(dir).includes(name); i++) await new Promise(r => setTimeout(r, 20)); };
  s.submit('Kyler Hugo', { consent: true, photo: jpeg(5000) }); s.approve('Kyler Hugo');
  const first = s.live('Kyler Hugo').photo;
  s.submit('Kyler Hugo', { consent: true, photo: jpeg(6000) });
  const second = s.pending('Kyler Hugo').photo;
  s.submit('Kyler Hugo', { consent: true, photo: jpeg(7000) }); // replaces the waiting one
  await gone(second);
  assert.ok(!files(dir).includes(second));
  s.approve('Kyler Hugo');
  await gone(first);
  assert.ok(!files(dir).includes(first));
  assert.deepStrictEqual(files(dir), [s.live('Kyler Hugo').photo]);
});

test('submissions are checked: consent, choices, years, lengths, and real JPEGs only', () => {
  const s = makeStore(tmp());
  const err = body => { const r = s.submit('X Y', body); return r.ok ? '' : r.errors.join(' | '); };
  assert.match(err({ racquet: 'Head' }), /Tick the box/);
  assert.match(err({ consent: true, hand: 'Both' }), /pick one/);
  assert.match(err({ consent: true, since: '1890' }), /a year/);
  assert.match(err({ consent: true, racquet: 'x'.repeat(61) }), /60 characters/);
  assert.match(err({ consent: true, photo: 'data:image/png;base64,iVBORw0KGgo=' }), /couldn't be read/);
  assert.match(err({ consent: true, photo: `data:image/jpeg;base64,${Buffer.from('<script>alert(1)</script>'.repeat(60)).toString('base64')}` }), /couldn't be read/);
  assert.match(err({ consent: true, photo: jpeg(500 * 1024) }), /too big/);
  assert.strictEqual(err({ consent: true, unknown: 'ignored', racquet: '  Wilson   Blade ' }), '');
  assert.strictEqual(s.pending('X Y').racquet, 'Wilson Blade');
  assert.strictEqual(s.pending('X Y').unknown, undefined);
});

test('photo names are checked before any file is touched', () => {
  const s = makeStore(tmp());
  assert.strictEqual(s.photoFile('../profiles.json'), null);
  assert.strictEqual(s.photoFile('abc.jpg'), null);
});

test('a player renamed straight in the sheet is recognised, and only when it plainly is him', () => {
  const { matchRenames } = require('../profiles.js');
  const players = [
    { id: 'Michal Barrish', joined: '2026-11-29', entry: '18' },
    { id: 'Jean Claude Barrish', joined: '2026-11-29', entry: '42' },
    { id: 'Thabo Nkosi', joined: '2026-11-29', entry: '5' },
    { id: 'Sam Jones', joined: '2026-12-01', entry: '9' },
  ];
  const seen = { 'Michael Barrish': { joined: '2026-11-29', entry: '18' }, 'Peter Smith': { joined: '2026-11-29', entry: '9' } };
  const wasOf = id => { const k = Object.keys(seen).find(x => x.toLowerCase() === id); return k ? { id: k, ...seen[k] } : null; };
  // His old name is kept; another Barrish and Thabo have nothing kept, so the place decides it.
  assert.deepEqual(matchRenames(['michael barrish', 'thabo nkosi'], players, wasOf), [{ from: 'Michael Barrish', to: 'Michal Barrish' }]);
  // Never seen by the site: two Barrishes fit, so nothing moves.
  assert.deepEqual(matchRenames(['michael barrish'], players, () => null), []);
  // Someone who left isn't handed to a newcomer with a different name or place.
  assert.deepEqual(matchRenames(['peter smith'], players, wasOf), []);
  // A name that has its own profile already isn't overwritten.
  assert.deepEqual(matchRenames(['michael barrish', 'michal barrish'], players, wasOf), []);
  // A slip of a few letters with no record: still him, if he's the only one close.
  assert.deepEqual(matchRenames(['thabo nkozi'], players, () => null), [{ from: 'thabo nkozi', to: 'Thabo Nkosi' }]);
});

test('a renamed player keeps his profile and link, and nobody else is overwritten', () => {
  const dir = tmp(); const s = makeStore(dir);
  const code = s.newLink('Liam Petersen');
  s.newLink('Thabo Nkosi');
  assert.equal(s.rename('Liam Petersen', 'Liam Peterson'), true);
  assert.equal(s.whoseLink(code), 'liam peterson');
  assert.equal(s.hasLink('Liam Petersen'), false);
  assert.equal(s.rename('Liam Peterson', 'Thabo Nkosi'), false); // that name already has a profile
  assert.equal(makeStore(dir).hasLink('Liam Peterson'), true);   // and it was saved
});

test('opening a link is remembered; a new link has to be opened again; old openings are found from what he did', () => {
  const dir = tmp(), s = makeStore(dir);
  s.newLink('Kyler Hugo');
  assert.strictEqual(s.hasOpened('Kyler Hugo'), false);
  s.opened('kyler hugo', '2026-12-08');
  assert.strictEqual(s.hasOpened('Kyler Hugo'), true);
  assert.strictEqual(makeStore(dir).hasOpened('kyler hugo'), true); // kept in the file
  s.newLink('Kyler Hugo');
  assert.strictEqual(s.hasOpened('Kyler Hugo'), false);
  // Before this was kept: a visit or a step on a challenge after the link was made counts; one before it doesn't.
  const today = new Date().toISOString().slice(0, 10);
  s.newLink('Usman Kushimo'); s.newLink('Jaden Peterson');
  s.backfillOpened([{ id: 'Usman Kushimo', at: `${today}T09:00:00Z` }, { id: 'jaden peterson', at: '2020-01-01' }, { id: 'nobody', at: today }]);
  assert.deepStrictEqual([s.hasOpened('usman kushimo'), s.hasOpened('jaden peterson'), s.hasOpened('nobody')], [true, false, false]);
});
