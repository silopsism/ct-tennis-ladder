// Push notifications to a player's phone or computer ("New challenge from David A."), with no dependencies.
// A browser that says yes gives the site an address at its maker's push service (Apple, Google, Mozilla, Microsoft)
// and two keys. A message is encrypted for that browser (RFC 8291), signed with the site's own key (VAPID, RFC 8292)
// and posted to that address; the service wakes the phone, and sw.js shows it. Only the phone can read it.
// Kept in PROFILE_DIR/push.json: the site's key pair (made the first time) and each player's devices.
const fs = require('fs');
const crypto = require('crypto');

const b64 = b => Buffer.from(b).toString('base64url');
// What a player can choose to hear about, on their page's Notifications tab. On unless they say otherwise, except the
// ones marked off. Chosen once for all their devices.
const KINDS = [
  { key: 'challenge', label: 'New challenges', what: 'Someone challenges you' },
  { key: 'times', label: 'Times and bookings', what: 'Times offered, and matches booked or moved' },
  { key: 'off', label: 'Cancellations', what: 'A match or challenge is cancelled, withdrawn or refused' },
  { key: 'result', label: 'Results to confirm', what: 'Your opponent enters the result' },
  { key: 'director', label: 'Ladder Director', what: 'Changes the Ladder Director makes to your matches' },
  { key: 'news', label: 'New articles', what: 'A match report or other article goes up on News', off: true },
  { key: 'results', label: 'All match results', what: 'Any other players’ result goes on the ladder', off: true },
];
const MAX_DEVICES = 6; // a player's newest
const TTL = 3 * 24 * 3600; // a phone that's off still gets it within three days

// The push services browsers use. The address comes from the browser, so nothing else is ever posted to.
const HOSTS = /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/;
// What a browser sent, checked: { endpoint, p256dh, auth }, or null.
function checkSub(s) {
  const k = (s && s.keys) || {};
  let u;
  try { u = new URL(String(s && s.endpoint)); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || !HOSTS.test(u.hostname) || u.href.length > 1000) return null;
  const pub = Buffer.from(String(k.p256dh || ''), 'base64url'), auth = Buffer.from(String(k.auth || ''), 'base64url');
  if (pub.length !== 65 || pub[0] !== 4 || auth.length !== 16) return null;
  try { crypto.ECDH.convertKey(pub, 'prime256v1'); } catch { return null; } // not a point on the curve
  return { endpoint: u.href, p256dh: b64(pub), auth: b64(auth) };
}

const hkdf = (salt, key, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, n));
// One message as the push service takes it (aes128gcm). fixed: { salt, priv }, for the standard's own example in the tests.
function encrypt(sub, text, fixed) {
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.priv); else ecdh.generateKeys();
  const mine = ecdh.getPublicKey(), theirs = Buffer.from(sub.p256dh, 'base64url');
  const salt = fixed ? fixed.salt : crypto.randomBytes(16);
  const ikm = hkdf(Buffer.from(sub.auth, 'base64url'), ecdh.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(5); size.writeUInt32BE(4096, 0); size[4] = mine.length;
  return Buffer.concat([salt, size, mine, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

const makeKeys = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
const publicKey = jwk => b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
// The Authorization header that says who's sending: about is the site's address.
function signed(jwk, endpoint, about, now = Date.now()) {
  const part = o => b64(JSON.stringify(o));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: about })}`;
  const sig = crypto.sign('sha256', Buffer.from(head), { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${b64(sig)}, k=${publicKey(jwk)}`;
}

// file: where it's kept. about: the site's address, for the push services. post and wait: stand-ins for the tests.
function makeStore(file, about, { post = fetch, wait = 20000, soon = 3000 } = {}) {
  let db = {};
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    // Starting again with a new key would cut off every phone that said yes, so only when there's no file.
    if (file && e.code !== 'ENOENT') throw new Error(`push.json can't be read: ${e.message}`);
  }
  db.players = db.players || {};
  db.choices = db.choices || {}; // { player: { kind: true or false } }, only what they've set
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1), { mode: 0o600 }); fs.renameSync(tmp, file);
  };
  if (!db.key) { db.key = makeKeys(); save(); }
  const low = id => String(id).toLowerCase();
  const of = id => db.players[low(id)] || [];
  const put = (id, list) => { if (list.length) db.players[low(id)] = list; else delete db.players[low(id)]; };
  const drop = endpoint => {
    let n = 0;
    for (const id of Object.keys(db.players)) { const left = of(id).filter(s => s.endpoint !== endpoint); n += of(id).length - left.length; put(id, left); }
    return n;
  };
  // Google says a device is gone (410) for the first seconds after it says yes, so a new one is tried again for a while,
  // and isn't forgotten for that.
  const isNew = s => Date.now() - Date.parse(s.at) < 5 * 60000;
  async function one(s, text) {
    for (let go = 0, early = 0; go < 2; go++) {
      let status = 0;
      try {
        const r = await post(s.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: encrypt(s, text),
          headers: { Authorization: signed(db.key, s.endpoint, about), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(TTL), Urgency: 'high' } });
        status = r.status;
      } catch { /* no answer: try once more */ }
      if (status >= 200 && status < 300) return true;
      if ((status === 404 || status === 410) && isNew(s)) {
        if (++early > 8) { console.error(`Notifications: ${new URL(s.endpoint).hostname} still said ${status} to a new device`); return false; }
        go--; await new Promise(r => setTimeout(r, soon)); continue;
      }
      if (status === 404 || status === 410) { if (drop(s.endpoint)) save(); console.log(`Notifications: ${new URL(s.endpoint).hostname} said ${status}, so that device is forgotten`); return false; } // switched off, or the site's gone from that phone
      if ((status && status < 500 && status !== 429) || go) { console.error(`Notifications: ${new URL(s.endpoint).hostname} said ${status || 'nothing'}`); return false; }
      await new Promise(r => setTimeout(r, wait));
    }
  }
  const wants = (id, kind) => { const k = KINDS.find(x => x.key === kind), c = (db.choices[low(id)] || {})[kind]; return !!k && (typeof c === 'boolean' ? c : !k.off); };
  return {
    key: publicKey(db.key),
    wants,
    choices: id => KINDS.map(({ key, label, what }) => ({ key, label, what, on: wants(id, key) })),
    choose(id, kind, on) {
      if (!KINDS.some(k => k.key === kind) || typeof on !== 'boolean') return false;
      db.choices[low(id)] = { ...db.choices[low(id)], [kind]: on }; save();
      return true;
    },
    count: id => of(id).length,
    // A device is one player's at a time: saying yes as someone else moves it.
    add(id, sub) {
      const s = checkSub(sub);
      if (!s) return false;
      const had = of(id).find(x => x.endpoint === s.endpoint);
      if (had && had.p256dh === s.p256dh && had.auth === s.auth) return true;
      drop(s.endpoint);
      put(id, [...of(id), { ...s, at: new Date().toISOString() }].slice(-MAX_DEVICES));
      save();
      return true;
    },
    remove(id, endpoint) { put(id, of(id).filter(s => s.endpoint !== endpoint)); save(); },
    // Which of these results ([{ key, date }]) players haven't been told about yet: each one once, and only from the last
    // week, so an old one added late isn't news. The first time, everything there already counts as told.
    newResults(list, day) {
      const ago = n => new Date(Date.parse(day) - n * 86400000).toISOString().slice(0, 10);
      const first = !db.results, told = new Set(db.results || []);
      const fresh = list.filter(r => !told.has(r.key) && r.date >= ago(7));
      if (!first && !fresh.length) return [];
      db.results = [...told, ...fresh.map(r => r.key)].filter(k => k.slice(0, 10) >= ago(30));
      save();
      return first ? [] : fresh;
    },
    clear(id) { if (of(id).length) { put(id, []); save(); } },
    rename(from, to) {
      if (low(from) === low(to)) return;
      if (db.choices[low(from)]) { db.choices[low(to)] = db.choices[low(from)]; delete db.choices[low(from)]; save(); }
      const list = of(from);
      if (!list.length) return;
      put(from, []); put(to, [...of(to), ...list].slice(-MAX_DEVICES)); save();
    },
    // note: { title, body, tag, url }. To all the player's devices (or just one); resolves to how many took it.
    async send(id, note, endpoint) {
      const text = JSON.stringify({ ...note, title: String(note.title).slice(0, 120), body: String(note.body || '').slice(0, 600) });
      const got = await Promise.all(of(id).filter(s => !endpoint || s.endpoint === endpoint).map(s => one(s, text)));
      return got.filter(Boolean).length;
    },
  };
}

module.exports = { makeStore, KINDS, encrypt, signed, makeKeys, publicKey, checkSub };
