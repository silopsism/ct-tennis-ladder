// Player profiles: what players tell us about themselves (playing since, racquet, achievements, a photo…).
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
  { key: 'nationality', label: 'Nationality', hint: 'e.g. South African', max: 40 },
  { key: 'hand', label: 'Plays', choices: ['Right-handed', 'Left-handed'] },
  { key: 'backhand', label: 'Backhand', choices: ['One-handed', 'Two-handed'] },
  { key: 'racquet', label: 'Racquet', hint: 'e.g. Babolat Pure Aero', max: 60 },
  { key: 'times', label: 'Ladder availability', hint: 'e.g. Weekday evenings after 6, Saturday mornings', max: 200, long: true },
  { key: 'achievements', label: 'Tennis achievements', hint: 'e.g. league titles, club champs, TSA results', max: 400, long: true },
  { key: 'summary', label: 'Personal summary', hint: 'Anything else you\'d like people to know about you', max: 800, long: true, rows: 6 },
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
      Object.assign(slot(id), { link: hash(code), linkMade: new Date().toISOString(), opened: '' }); // a new link has to be opened again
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
    // Whether he has opened his current link (on any phone or computer): the day he first did.
    hasOpened: id => !!(get(id) && get(id).link && get(id).opened),
    opened(id, day) { const p = get(id); if (p && p.link && !p.opened) { p.opened = day; save(); } },
    // For links opened before this was kept: what each player has done since his link was made (a profile sent in,
    // and whatever the caller knows, [{ id, at }]: his visits, his steps on challenges) shows he opened it.
    backfillOpened(seen = []) {
      let dirty = false;
      const mark = (id, at) => {
        const p = get(id), day = String(at || '').slice(0, 10);
        if (!p || !p.link || p.opened || !day || (p.linkMade && day < p.linkMade.slice(0, 10))) return;
        p.opened = day; dirty = true;
      };
      for (const [id, p] of Object.entries(db.players)) for (const v of [p.live, p.pending]) if (v && v.submitted) mark(id, v.submitted);
      for (const x of seen) mark(x.id, x.at);
      if (dirty) save();
    },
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
    // Every name something is kept under (a link or a profile), lower case.
    ids: () => Object.keys(db.players),
    // A player renamed in the sheet (his ID is his name when the sheet has no ID column): his profile goes with him.
    rename(from, to) {
      const a = from.toLowerCase(), b = to.toLowerCase();
      if (a === b || !db.players[a] || db.players[b]) return false;
      db.players[b] = db.players[a];
      delete db.players[a];
      save();
      return true;
    },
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

// Players renamed straight in the sheet. With no ID column a player's ID is his name, and his link and profile are
// kept under it, so a new spelling typed into the Players tab leaves them behind (the admin page's Edit carries them
// across itself). kept: the names something is kept under, lower case. players: [{ id, joined, entry }] as on the
// Players tab now. wasOf(name): what the site last saw of that name ({ id, joined, entry }), or null.
// Each kept name that's no longer on the Players tab goes to the one player it plainly belongs to: a close
// spelling (the same first name, the same surname, or a few letters apart), with nothing kept under his own name,
// and, where the site saw the old name's place, the same Joined date and Entry Position. Returns [{ from, to }]:
// from as the site last saw it (lower case if it never did), to his ID now.
function matchRenames(kept, players, wasOf) {
  const low = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const here = new Set(players.map(p => low(p.id))), taken = new Set(kept);
  const out = [];
  for (const old of kept) {
    if (here.has(old)) continue;
    const was = wasOf(old);
    const fits = players.filter(p => !taken.has(low(p.id)) && closeName(old, low(p.id))
      && (!was || (String(was.joined || '') === String(p.joined || '') && String(was.entry || '') === String(p.entry || ''))));
    if (fits.length !== 1) continue;
    out.push({ from: was ? was.id : old, to: fits[0].id });
    taken.add(low(fits[0].id));
  }
  return out;
}
function closeName(a, b) {
  const x = a.split(' '), y = b.split(' ');
  if (x[0] === y[0] || x[x.length - 1] === y[y.length - 1]) return true;
  return editDistance(a, b) <= 3;
}
function editDistance(a, b) {
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// What the public site may show of an approved profile.
function publicProfile(live) {
  if (!live) return undefined;
  const out = {};
  for (const f of FIELDS) if (live[f.key]) out[f.key] = live[f.key];
  if (live.photo) out.photo = `/photos/${live.photo}`;
  return Object.keys(out).length ? out : undefined;
}

module.exports = { makeStore, publicProfile, FIELDS, check, matchRenames };
