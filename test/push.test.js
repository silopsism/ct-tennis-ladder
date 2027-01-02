const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Push = require('../push.js');

const un = s => Buffer.from(s, 'base64url');
const ABOUT = 'https://challengersladder.co.za';
// A browser: its keys, and how it reads what it's sent.
function browser(name = 'a', host = 'fcm.googleapis.com') {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const auth = crypto.randomBytes(16), pub = e.getPublicKey();
  const kd = (salt, key, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, n));
  return {
    sub: { endpoint: `https://${host}/send/${name}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') } },
    read(buf) {
      const salt = buf.subarray(0, 16), from = buf.subarray(21, 86), body = buf.subarray(86);
      const ikm = kd(auth, e.computeSecret(from), Buffer.concat([Buffer.from('WebPush: info\0'), pub, from]), 32);
      const d = crypto.createDecipheriv('aes-128-gcm', kd(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), kd(salt, ikm, 'Content-Encoding: nonce\0', 12));
      d.setAuthTag(body.subarray(-16));
      const out = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]);
      assert.strictEqual(out[out.length - 1], 2);
      return JSON.parse(out.subarray(0, -1));
    },
  };
}
const service = (...statuses) => { const sent = []; return { sent, post: async (url, o) => { sent.push({ url, ...o }); return { status: statuses.length > 1 ? statuses.shift() : statuses[0] }; } }; };

test('push: encrypts as the standard’s own example does (RFC 8291, section 5)', () => {
  const out = Push.encrypt({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    'When I grow up, I want to be a watermelon', { salt: un('DGv6ra1nlYgDCS1FRnbzlw'), priv: un('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  assert.strictEqual(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('push: the signature says who it’s for and from, and checks out with the key the browser was given', () => {
  const key = Push.makeKeys(), h = Push.signed(key, 'https://web.push.apple.com/abc', ABOUT, 1e12);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h), [head, claims, sig] = t.split('.');
  assert.deepStrictEqual(JSON.parse(un(claims)), { aud: 'https://web.push.apple.com', exp: 1e9 + 12 * 3600, sub: ABOUT });
  assert.strictEqual(k, Push.publicKey(key));
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: key.x, y: key.y }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: 'ieee-p1363' }, un(sig)));
});

test('push: only real push services are ever posted to', () => {
  const ok = browser().sub, at = endpoint => Push.checkSub({ ...ok, endpoint });
  for (const h of ['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com']) assert.ok(at(`https://${h}/x`), h);
  for (const u of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.com/fcm.googleapis.com', 'https://evilpush.apple.com.evil.com/x', 'https://notpush.apple.com/x', 'https://fcm.googleapis.com:8080/x', 'https://a@fcm.googleapis.com/x', '', null]) assert.strictEqual(at(u), null, String(u));
  assert.strictEqual(Push.checkSub({ ...ok, keys: { p256dh: 'abc', auth: ok.keys.auth } }), null);
  assert.strictEqual(Push.checkSub({ ...ok, keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'), auth: ok.keys.auth } }), null); // not on the curve
  assert.strictEqual(Push.checkSub(null), null);
});

test('push: goes to all of a player’s devices, readable there, and nobody else’s', async () => {
  const s = service(201), a = browser('a'), b = browser('b', 'web.push.apple.com'), c = browser('c');
  const p = Push.makeStore(null, ABOUT, s);
  p.add('David A', a.sub); p.add('david a', b.sub); p.add('Fin M', c.sub); p.add('david a', a.sub); // again: still one
  assert.strictEqual(p.count('DAVID A'), 2);
  assert.strictEqual(await p.send('david a', { title: 'New challenge', body: 'Pick a time', tag: 'C1', url: '/#/my' }), 2);
  assert.deepStrictEqual(s.sent.map(x => x.url).sort(), [a.sub.endpoint, b.sub.endpoint]);
  const got = a.read(s.sent.find(x => x.url === a.sub.endpoint).body);
  assert.deepStrictEqual(got, { title: 'New challenge', body: 'Pick a time', tag: 'C1', url: '/#/my' });
  assert.strictEqual(await p.send('nobody', { title: 'x' }), 0);
});

test('push: a phone that’s gone is forgotten; one refused or unanswered is kept, tried again only when it might help', async () => {
  const a = browser('a'), now = Date.now;
  for (const [statuses, tries, left, took] of [[[410], 1, 0, 0], [[404], 1, 0, 0], [[403], 1, 1, 0], [[503, 201], 2, 1, 1], [[500], 2, 1, 0]]) {
    const s = service(...statuses), p = Push.makeStore(null, ABOUT, { ...s, wait: 1 });
    p.add('x', a.sub);
    Date.now = () => now() + 3600e3; // it said yes an hour ago
    try { assert.strictEqual(await p.send('x', { title: 't' }), took); } finally { Date.now = now; }
    assert.deepStrictEqual([s.sent.length, p.count('x')], [tries, left], String(statuses));
  }
});

test('push: a device that has only just said yes is tried again when the service says it’s gone; one that never comes right is dead', async () => {
  for (const [statuses, tries, took] of [[[410, 410, 201], 3, 1], [[410], 6, 0]]) {
    const s = service(...statuses), p = Push.makeStore(null, ABOUT, { ...s, soon: 1 });
    p.add('x', browser('a').sub);
    assert.strictEqual(await p.send('x', { title: 't' }), took);
    const e = browser('a').sub.endpoint;
    assert.deepStrictEqual([s.sent.length, p.count('x'), p.state('x', e)], [tries, took, took ? 'ok' : 'dead']);
    assert.strictEqual(p.add('x', browser('a').sub), !!took); // the same address again
    assert.ok(p.add('x', browser('b').sub)); // a new one
    assert.strictEqual(p.state('x', browser('b').sub.endpoint), 'wait');
  }
});

test('push: a device is one player’s at a time; renaming, switching off and a new link', () => {
  const p = Push.makeStore(null, ABOUT), a = browser('a'), b = browser('b');
  p.add('one', a.sub); p.add('two', a.sub);
  assert.deepStrictEqual([p.count('one'), p.count('two')], [0, 1]);
  p.rename('Two', 'Three'); assert.deepStrictEqual([p.count('two'), p.count('three')], [0, 1]);
  p.rename('three', 'THREE'); assert.strictEqual(p.count('three'), 1);
  p.add('three', b.sub); p.remove('three', a.sub.endpoint); assert.strictEqual(p.count('three'), 1);
  p.clear('three'); assert.strictEqual(p.count('three'), 0);
});

test('push: what a player hears about: their own challenges always, the rest once they choose, kept through a rename', () => {
  const p = Push.makeStore(null, ABOUT);
  assert.deepStrictEqual(p.choices('one').map(k => [k.key, k.on, !!k.always]), [['mine', true, true], ['news', false, false], ['results', false, false]]);
  assert.ok(p.choose('One', 'news', true) && p.choose('one', 'results', true) && p.choose('one', 'results', false));
  assert.deepStrictEqual([p.wants('one', 'news'), p.wants('ONE', 'results'), p.wants('two', 'news'), p.wants('one', 'nope')], [true, false, false, false]);
  assert.ok(!p.choose('one', 'mine', false) && !p.choose('one', 'nope', true) && !p.choose('one', 'news', 'yes') && !p.choose('one', '__proto__', true));
  assert.strictEqual(p.wants('one', 'mine'), true);
  p.rename('one', 'three'); p.clear('three');
  assert.deepStrictEqual([p.wants('three', 'news'), p.wants('one', 'news')], [true, false]);
});

test('push: who has them on, for the admin page', () => {
  const p = Push.makeStore(null, ABOUT);
  assert.strictEqual(p.about('one'), null);
  p.choose('one', 'news', true);
  assert.strictEqual(p.about('one'), null); // a choice alone isn't a device
  p.add('one', browser('a').sub); p.add('one', { ...browser('b').sub, endpoint: 'https://web.push.apple.com/x' });
  const a = p.about('ONE');
  assert.deepStrictEqual([a.devices.map(d => d.via).sort(), a.devices.some(d => d.ok), a.kinds], [['apple', 'google'], false, ['news']]);
  assert.ok(!JSON.stringify(a).includes('https')); // never a device's address
  p.clear('one');
  assert.strictEqual(p.about('one'), null);
});

test('push: each result is news once, from when it starts, and only if it’s recent', () => {
  const p = Push.makeStore(null, ABOUT), r = (date, who) => ({ key: `${date}~${who}`, date }), keys = l => l.map(x => x.key);
  const old = r('2027-01-01', 'a~b'), now = r('2027-01-02', 'a~c'), late = r('2026-12-20', 'c~d');
  assert.deepStrictEqual(p.newResults([old], '2027-01-02'), []); // there already
  assert.deepStrictEqual(keys(p.newResults([old, now, late], '2027-01-02')), [now.key]);
  assert.deepStrictEqual(p.newResults([old, now, late], '2027-01-03'), []);
  p.newResults([old, late], '2027-01-03'); // taken out, then put back
  assert.deepStrictEqual(p.newResults([old, now], '2027-01-03'), []);
  const q = Push.makeStore(null, ABOUT); // starting with no results at all
  q.newResults([], '2027-01-02'); assert.deepStrictEqual(keys(q.newResults([now], '2027-01-02')), [now.key]);
});

test('push: the site’s key and the devices survive a restart; a damaged file stops it rather than making a new key', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-')), file = path.join(dir, 'push.json');
  const p = Push.makeStore(file, ABOUT); p.add('one', browser().sub);
  const again = Push.makeStore(file, ABOUT);
  assert.deepStrictEqual([again.key, again.count('one')], [p.key, 1]);
  fs.writeFileSync(file, '{oops');
  assert.throws(() => Push.makeStore(file, ABOUT));
  fs.rmSync(dir, { recursive: true });
});
