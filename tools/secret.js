// The secret folder: files only the site's owner may read (the badge rules, their tests and artwork).
// secret/ itself is never committed; the repo holds secret.enc, an encrypted copy, which the server
// unlocks at start with the key in BADGE_SECRET.
//
//   node tools/secret.js key      make a new key (once), saved in .badge-secret (never committed)
//   node tools/secret.js lock     secret/ → secret.enc   (run before committing a change to secret/)
//   node tools/secret.js unlock   secret.enc → secret/   (on a new computer, with the key)
//   node tools/secret.js status   says whether secret.enc matches secret/
//
// The key comes from BADGE_SECRET, or else from the .badge-secret file. Keep a copy of it somewhere safe
// (a password manager): without it, secret.enc can't be opened by anyone, you included.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'secret');
const ENC = path.join(ROOT, 'secret.enc');
const KEY_FILE = path.join(ROOT, '.badge-secret');
const MAGIC = 'ladder-secret-1:';

function keyFrom(text) {
  const k = Buffer.from(String(text || '').trim(), 'base64');
  if (k.length !== 32) throw new Error('The key should be 32 bytes, written as base64');
  return k;
}
function key() {
  if (process.env.BADGE_SECRET) return keyFrom(process.env.BADGE_SECRET);
  if (fs.existsSync(KEY_FILE)) return keyFrom(fs.readFileSync(KEY_FILE, 'utf8'));
  throw new Error('No key: set BADGE_SECRET, or put it in .badge-secret');
}

// Every file under dir, as { 'badges.js': Buffer, 'art/x.svg': Buffer }, in a fixed order.
function readDir(dir, base = dir, out = {}) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) readDir(full, base, out);
    else out[path.relative(base, full).split(path.sep).join('/')] = fs.readFileSync(full);
  }
  return out;
}

function lock(files, k) {
  const json = JSON.stringify(Object.fromEntries(Object.entries(files).map(([f, b]) => [f, b.toString('base64')])));
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(zlib.gzipSync(json)), c.final()]);
  return MAGIC + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64') + '\n';
}
function unlock(text, k) {
  const s = String(text).trim();
  if (!s.startsWith(MAGIC)) throw new Error('secret.enc isn\'t in the expected format');
  const raw = Buffer.from(s.slice(MAGIC.length), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  let plain;
  try { plain = Buffer.concat([d.update(raw.subarray(28)), d.final()]); } catch { throw new Error('secret.enc can\'t be opened with this key'); }
  const files = JSON.parse(zlib.gunzipSync(plain).toString('utf8'));
  return Object.fromEntries(Object.entries(files).map(([f, b]) => [f, Buffer.from(b, 'base64')]));
}
const same = (a, b) => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(f => b[f] && a[f].equals(b[f]));
};

if (require.main === module) {
  const cmd = process.argv[2];
  try {
    if (cmd === 'key') {
      if (fs.existsSync(KEY_FILE)) throw new Error('.badge-secret already exists: delete it first if you really want a new key');
      fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
      console.log('New key saved in .badge-secret. Put the same value in Coolify as BADGE_SECRET, and keep a copy in your password manager.');
    } else if (cmd === 'lock') {
      if (!fs.existsSync(DIR)) throw new Error('There is no secret/ folder to lock');
      const k = key(), files = readDir(DIR);
      if (fs.existsSync(ENC)) { try { if (same(unlock(fs.readFileSync(ENC, 'utf8'), k), files)) { console.log('secret.enc is already up to date'); process.exit(0); } } catch { /* rewrite it */ } }
      fs.writeFileSync(ENC, lock(files, k));
      console.log(`Locked ${Object.keys(files).length} files into secret.enc`);
    } else if (cmd === 'unlock') {
      const files = unlock(fs.readFileSync(ENC, 'utf8'), key());
      for (const [f, b] of Object.entries(files)) {
        const out = path.join(DIR, ...f.split('/'));
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, b);
      }
      console.log(`Unlocked ${Object.keys(files).length} files into secret/`);
    } else if (cmd === 'status') {
      if (!fs.existsSync(ENC)) { console.log('No secret.enc yet: run lock'); process.exit(1); }
      const ok = fs.existsSync(DIR) && same(unlock(fs.readFileSync(ENC, 'utf8'), key()), readDir(DIR));
      console.log(ok ? 'secret.enc matches secret/' : 'secret.enc is out of date: run lock');
      process.exit(ok ? 0 : 1);
    } else {
      console.log('Use: node tools/secret.js key | lock | unlock | status');
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { lock, unlock, keyFrom, readDir };
