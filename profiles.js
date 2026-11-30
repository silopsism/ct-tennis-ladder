// Player profiles: what players tell us about themselves (playing since, racquet, best memory, a photo…).
// Kept on the server in a folder of its own, not in the sheet, and shown only once the Ladder Director has
// approved them. Every submission waits for him, text and photo alike.
//
// Each player edits their profile through a personal link (…/#/me/<code>). The code is long and random;
// only a hash of it is stored, so the files on disk can't be turned back into working links. Making a new
// link for a player cancels their old one.
//
// Storage (PROFILE_DIR): profiles.json, plus photos/<random>.jpg. Photos arrive already cropped and shrunk
// by the player's browser (which also drops the photo's hidden data, such as GPS location); here they're
// only checked: a real JPEG, and not too big.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const THIS_YEAR = new Date().getFullYear();
// The questions, in order. Choices are fixed lists; anything else is free text up to the length given.
const FIELDS = [
  { key: 'since', label: 'Playing tennis since', hint: 'The year, e.g. 2008', max: 4, year: true },
  { key: 'hand', label: 'Plays', choices: ['Right-handed', 'Left-handed'] },
  { key: 'backhand', label: 'Backhand', choices: ['One-handed', 'Two-handed'] },
  { key: 'shot', label: 'Favourite shot', max: 60 },
  { key: 'surface', label: 'Favourite surface', choices: ['Hard court', 'Clay', 'Grass', 'Artificial grass', 'No preference'] },
  { key: 'racquet', label: 'Racquet', hint: 'e.g. Babolat Pure Aero', max: 60 },
  { key: 'strings', label: 'Strings', max: 60 },
  { key: 'shoes', label: 'Shoes', max: 60 },
  { key: 'idol', label: 'Favourite player', max: 60 },
  { key: 'memory', label: 'Best tennis memory', max: 500, long: true },
  { key: 'goal', label: 'Goal for this season', max: 200, long: true },
  { key: 'fact', label: "Something people don't know about you", max: 200, long: true },
];
const PHOTO_MAX_BYTES = 450 * 1024;

function makeStore(dir) {
  const file = path.join(dir, 'profiles.json');
  const photos = path.join(dir, 'photos');
  fs.mkdirSync(photos, { recursive: true });
  let db = { players: {} };
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  db.players = db.players || {};
  const save = () => { // write then rename, so a crash mid-write can't leave a half-written file
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
  };
  const slot = id => (db.players[id.toLowerCase()] = db.players[id.toLowerCase()] || {});
  const get = id => db.players[id.toLowerCase()];
  const hash = code => crypto.createHash('sha256').update(String(code)).digest('hex');
  const photoPath = name => path.join(photos, name);
  const inUse = name => Object.values(db.players).some(p => (p.live && p.live.photo === name) || (p.pending && p.pending.photo === name));
  const drop = name => { if (name && !inUse(name)) fs.rm(photoPath(name), { force: true }, () => {}); };

  return {
    FIELDS,
    // A new personal link for a player (cancelling any earlier one). Returns the code to put in the link.
    newLink(id) {
      const code = crypto.randomBytes(24).toString('base64url');
      Object.assign(slot(id), { link: hash(code), linkMade: new Date().toISOString() });
      save();
      return code;
    },
    // Which player a link belongs to, or null.
    whoseLink(code) {
      if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null;
      const h = Buffer.from(hash(code), 'hex');
      for (const [id, p] of Object.entries(db.players)) {
        if (p.link && crypto.timingSafeEqual(Buffer.from(p.link, 'hex'), h)) return id;
      }
      return null;
    },
    hasLink: id => !!(get(id) && get(id).link),
    live: id => (get(id) && get(id).live) || null,
    pending: id => (get(id) && get(id).pending) || null,
    waiting: () => Object.entries(db.players).filter(([, p]) => p.pending).map(([id, p]) => ({ id, live: p.live || null, pending: p.pending })),
    // A player's submission: checked, then kept as waiting for approval (replacing anything already waiting).
    submit(id, body) {
      const { data, errors, photo } = check(body);
      if (errors.length) return { ok: false, errors };
      const p = slot(id);
      const before = p.pending && p.pending.photo;
      let photoName = body.removePhoto ? '' : (p.pending ? p.pending.photo : (p.live && p.live.photo)) || '';
      if (photo) {
        photoName = `${crypto.randomBytes(12).toString('hex')}.jpg`;
        fs.writeFileSync(photoPath(photoName), photo);
      }
      p.pending = { ...data, photo: photoName, submitted: new Date().toISOString() };
      save();
      if (before && before !== photoName) drop(before);
      return { ok: true };
    },
    approve(id) {
      const p = get(id);
      if (!p || !p.pending) return false;
      const old = p.live && p.live.photo;
      p.live = { ...p.pending, approved: new Date().toISOString() };
      delete p.live.submitted;
      p.pending = null;
      save();
      if (old && old !== p.live.photo) drop(old);
      return true;
    },
    reject(id) {
      const p = get(id);
      if (!p || !p.pending) return false;
      const photo = p.pending.photo;
      p.pending = null;
      save();
      drop(photo);
      return true;
    },
    // A photo file, by its stored name (names are random, so they can't be guessed or walked).
    photoFile(name) {
      if (!/^[a-f0-9]{24}\.jpg$/.test(name || '')) return null;
      const f = photoPath(name);
      return fs.existsSync(f) ? f : null;
    },
    isLivePhoto: name => Object.values(db.players).some(p => p.live && p.live.photo === name),
  };
}

// Checks a submission: known fields only, lengths and choices enforced, consent ticked, photo a real JPEG.
function check(body) {
  const errors = [];
  const data = {};
  if (!body || typeof body !== 'object') return { data, errors: ['Nothing was sent'] };
  for (const f of FIELDS) {
    let v = body[f.key];
    v = typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+\n/g, '\n').trim() : '';
    if (!f.long) v = v.replace(/\s+/g, ' ');
    if (!v) continue;
    if (f.choices && !f.choices.includes(v)) { errors.push(`${f.label}: pick one of the options`); continue; }
    if (f.year && !(/^\d{4}$/.test(v) && +v >= 1940 && +v <= THIS_YEAR)) { errors.push(`${f.label}: a year like 2008`); continue; }
    if (f.max && v.length > f.max) { errors.push(`${f.label}: ${f.max} characters at most`); continue; }
    data[f.key] = v;
  }
  if (body.consent !== true) errors.push('Tick the box to say you\'re happy for this to appear on the website');
  let photo = null;
  if (body.photo) {
    const m = typeof body.photo === 'string' && body.photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    const buf = m ? Buffer.from(m[1], 'base64') : null;
    if (!buf || buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) errors.push('The photo couldn\'t be read: try another one');
    else if (buf.length > PHOTO_MAX_BYTES) errors.push('The photo is too big');
    else photo = buf;
  }
  return { data, errors, photo };
}

// What the public site may show of an approved profile.
function publicProfile(live) {
  if (!live) return undefined;
  const out = {};
  for (const f of FIELDS) if (live[f.key]) out[f.key] = live[f.key];
  if (live.photo) out.photo = `/photos/${live.photo}`;
  return Object.keys(out).length ? out : undefined;
}

module.exports = { makeStore, publicProfile, FIELDS, check };
