// node --test. The public side of badges: the secret bundle, the Director's Badges tab, and what each player
// gets. Uses a made-up rules module: the real one is secret (secret/, or secret.enc).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const L = require('../ladder.js');
const Awards = require('../awards.js');
const Secret = require('../tools/secret.js');

const tabs = () => ({
  Players: [['ID', 'First Name', 'Last Name', 'Club', 'Joined', 'Entry Position'], ['P1', 'Ann', 'One', 'Claremont', '2026-10-01', 1], ['P2', 'Ben', 'Two', 'Claremont', '2026-10-01', 2]],
  Settings: [['Setting', 'Value'], ['Launch Date', '2026-10-01']],
});
const RULES = `module.exports = {
  BADGES: [{ id: 'alpha', name: 'Alpha', tier: 'club', how: 'Exists.' }, { id: 'beta', name: 'Beta', tier: 'slam', kind: 'held', how: 'Held.' }, { id: 'gamma', name: 'Gamma', tier: 'masters', how: 'Nobody.' }],
  award(model, ctx) { return new Map([['P1', [{ id: 'alpha', date: '2026-10-02' }, { id: 'beta', date: '2026-10-03' }]], ['P2', [{ id: 'alpha', date: '2026-10-04' }, ...ctx.manual.map(m => ({ id: m.badge, date: m.date }))]]]); },
};`;
const bundle = (extra = {}) => ({ 'badges.js': Buffer.from(RULES), ...extra });

test('lock and unlock round trip; the wrong key is refused', () => {
  const k = crypto.randomBytes(32);
  const files = bundle({ 'art/alpha.svg': Buffer.from('<svg/>') });
  const enc = Secret.lock(files, k);
  assert.ok(!enc.includes('Alpha'), 'nothing readable in the locked copy');
  const back = Secret.unlock(enc, k);
  assert.deepStrictEqual(Object.keys(back).sort(), ['art/alpha.svg', 'badges.js']);
  assert.ok(back['badges.js'].equals(files['badges.js']));
  assert.throws(() => Secret.unlock(enc, crypto.randomBytes(32)), /can't be opened/);
});

test('loadSecret reads secret.enc with the key, and nothing without it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-secret-'));
  const k = crypto.randomBytes(32);
  fs.writeFileSync(path.join(dir, 'secret.enc'), Secret.lock(bundle(), k));
  assert.strictEqual(Awards.loadSecret(dir, ''), null);
  const s = Awards.loadSecret(dir, k.toString('base64'));
  assert.strictEqual(s.rules.BADGES.length, 3);
  fs.rmSync(dir, { recursive: true });
});

test('each player gets only their own badges, with how many hold each', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-secret-'));
  const k = crypto.randomBytes(32);
  fs.writeFileSync(path.join(dir, 'secret.enc'), Secret.lock(bundle({ 'awards.json': Buffer.from('[{"player":"P2","badge":"gamma","date":"2026-10-05"}]') }), k));
  const secret = Awards.loadSecret(dir, k.toString('base64'));
  const model = L.build(tabs(), '2026-11-01');
  const by = Awards.compute(model, secret, [], { today: '2026-11-01' });
  assert.deepStrictEqual(by.get('P1').map(b => b.id), ['beta', 'alpha'], 'newest first');
  assert.strictEqual(by.get('P1').find(b => b.id === 'alpha').holders, 2);
  assert.strictEqual(by.get('P1').find(b => b.id === 'beta').top, 'baton');
  assert.ok(by.get('P2').some(b => b.id === 'gamma'), 'awards.json is passed to the rules');
  const cat = Awards.catalogue(model, secret, by);
  assert.strictEqual(cat.badges.length, 3);
  fs.rmSync(dir, { recursive: true });
});

test('the Director\'s Badges tab: tier defaults to Masters, unknown players are flagged', () => {
  const model = L.build(tabs(), '2026-11-01');
  const rows = [['Date', 'Player', 'Badge', 'Tier', 'Reason'], ['2026-10-20', 'Ann One', 'Club Spirit', '', 'Ran the end-of-year social'], ['2026-10-21', 'P2', 'Sportsman of the Year', 'Grand Slam', ''], ['2026-10-22', 'Nobody', 'X', '', '']];
  const by = Awards.compute(model, null, rows, { today: '2026-11-01' });
  assert.deepStrictEqual(by.get('P1')[0], { id: 'fin-club-spirit', name: 'Club Spirit', tier: 'masters', how: 'Ran the end-of-year social', date: '2026-10-20', top: undefined, fin: true, holders: 1 });
  assert.strictEqual(by.get('P2')[0].tier, 'slam');
  assert.ok(model.warnings.some(w => w.who === 'Nobody' && /unknown player/.test(w.text)));
});

test('no secret, no Badges tab: no badges at all', () => {
  const model = L.build(tabs(), '2026-11-01');
  assert.strictEqual(Awards.compute(model, null, undefined, {}).size, 0);
  assert.deepStrictEqual(Awards.catalogue(model, null, new Map()), { secret: false, badges: [], fin: [] });
});
