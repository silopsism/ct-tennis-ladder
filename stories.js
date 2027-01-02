// News articles written on the site by the Ladder Director (Admin → News): match reports and the like, for the
// homepage's News box. Kept in articles.json next to the profiles. Each one:
//   id       a short name, unique (made from the date and title)
//   date     the day it's about (YYYY-MM-DD)
//   kind     the small label above the headline: Match report, News, Announcement or Feature
//   title    the headline
//   line     the line under the headline (the score, who moved); optional
//   match    optional: 'date~winner~loser', so the line links to that result
//   body     the paragraphs, as plain text
//   status   'showing' (on the site: News, and Home unless offHome), 'draft' (only in the admin) or 'hidden' (taken off; can come back)
//   pinned   kept first on the homepage, whatever its date
//   offHome  true: in News but kept off the homepage's News box (Admin → News, Off Home)
//   photo    optional: '/news-photos/<random>.jpg', cropped in the Director's browser (Admin → News)
//   photoShape  'wide' (3:2) or 'tall' (4:5), as it was cropped
//   photoCap the line under the photo; optional
//   player   a Feature's player (a Q&A: its questions and stats are marked in the body, see features.js)
//   stats    a Feature's stats (features.js), kept as they were the day it was published or last brought up to date
// The first time (no file yet) it starts with the articles in articles.js, all showing.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KINDS = ['Match report', 'News', 'Announcement', 'Feature'];
const STATUSES = ['showing', 'draft', 'hidden'];
const LIMITS = { title: 140, line: 220, para: 4000, paras: 60, cap: 160 };
const PHOTO_MAX_BYTES = 900 * 1024; // a 1500-wide JPEG from the cropper is about 200–400 KB
const SHAPES = ['wide', 'tall'];
// A photo's file name, from its address; null for anything else.
const photoName = u => { const m = String(u || '').match(/^\/news-photos\/([a-f0-9]{24}\.jpg)$/); return m ? m[1] : null; };
// A cropped photo as sent (a JPEG data: address): its bytes, or null.
function photoBytes(s) {
  const m = typeof s === 'string' && s.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  const b = m ? Buffer.from(m[1], 'base64') : null;
  return b && b.length > 1000 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? b : null;
}
// A score in a line: sets like 6-3, a match tiebreak as [10-8] or 10-8, and "ret." if someone retired.
const SCORE_IN = /\b\d{1,2}-\d{1,2}(?:\s+\[?\d{1,2}-\d{1,2}\]?)*(?:\s+ret\.?)?/;
const SHOWN = 6; // the homepage's News box: the newest six showing and not off Home (a pinned one first)

const tidy = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const slug = s => tidy(s, 200).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'article';

// One article from a form ({ kind, date, title, line, match, body } with body as text or paragraphs): the clean
// version, or { error }.
function clean(f) {
  const title = tidy(f.title, LIMITS.title);
  if (!title) return { error: 'Give it a title.' };
  const date = String(f.date || '');
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(new Date(`${date}T12:00:00Z`))) return { error: 'Pick a date.' };
  const kind = KINDS.includes(f.kind) ? f.kind : 'News';
  const raw = Array.isArray(f.body) ? f.body.join('\n\n') : String(f.body || '');
  const body = raw.replace(/\r/g, '').split(/\n\s*\n/).map(p => tidy(p, LIMITS.para)).filter(Boolean).slice(0, LIMITS.paras);
  if (!body.length) return { error: 'Write the article first.' };
  const player = kind === 'Feature' && /^[a-z0-9-]{1,80}$/i.test(String(f.player || '')) ? String(f.player) : '';
  if (kind === 'Feature' && !player) return { error: 'Pick the player it’s about.' };
  const match = kind !== 'Feature' && /^\d{4}-\d\d-\d\d~[a-z0-9-]+~[a-z0-9-]+$/.test(String(f.match || '')) ? String(f.match) : '';
  return { kind, date, title, line: tidy(f.line, LIMITS.line), match, player, body, photoShape: SHAPES.includes(f.photoShape) ? f.photoShape : 'wide', photoCap: tidy(f.photoCap, LIMITS.cap) };
}

// Pinned first, then newest first (by date, then the latest written).
const order = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.date.localeCompare(a.date) || String(b.made || '').localeCompare(String(a.made || ''));

// photoDir: where the articles' photos are kept (none: articles can't have photos).
// statsOf(player): a player's stats today, for a Feature (null: no such player, or the ladder isn't read yet).
function makeStore(file, seed = [], photoDir = '', statsOf = () => null) {
  let list = null;
  try { if (file) list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  if (!Array.isArray(list)) list = seed.map(a => ({ ...a, body: [...(a.body || [])], status: 'showing', pinned: false, made: '' }));
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(list, null, 1)); fs.renameSync(tmp, file); } catch (e) { console.error('Articles:', e.message); }
  };
  const find = id => list.find(a => a.id === id);
  if (photoDir) fs.mkdirSync(photoDir, { recursive: true });
  const dropPhoto = u => { const n = photoName(u); if (n && photoDir && !list.some(a => a.photo === u)) fs.rm(path.join(photoDir, n), { force: true }, () => {}); };
  // Sets an article's photo from the form: a new one (a JPEG data: address), '' to take it off, anything else
  // keeps it. The caption and shape only count with a photo.
  const setPhoto = (a, f, c, bytes) => {
    const old = a.photo;
    if (bytes) {
      const name = `${crypto.randomBytes(12).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(photoDir, name), bytes);
      a.photo = `/news-photos/${name}`;
    } else if (f.photo === '') delete a.photo;
    if (a.photo) { a.photoShape = c.photoShape; a.photoCap = c.photoCap; } else { delete a.photoShape; delete a.photoCap; }
    if (old && old !== a.photo) dropPhoto(old);
  };
  // A Feature on the site has its stats kept with it: worked out when it's first published, when its player
  // changes, or when asked (again). A draft has none: its preview works them out as they are that day.
  const setStats = (a, again) => {
    if (a.kind !== 'Feature') { delete a.player; delete a.stats; return; }
    if (a.status === 'draft' || (a.stats && a.stats.player !== a.player)) delete a.stats;
    if (a.status === 'showing' && (again || !a.stats)) a.stats = statsOf(a.player) || a.stats;
    if (!a.stats) delete a.stats;
  };
  return {
    // Every article, for the admin: pinned first, then newest first.
    all: () => list.slice().sort(order),
    // The News page's: every showing one, pinned first, then newest (the homepage shows the first six).
    showing: () => list.filter(a => a.status === 'showing').sort(order)
      .map(({ id, date, kind, title, line, match, body, pinned, offHome, photo, photoShape, photoCap, player, stats }) => ({ id, date, kind, title, line, match, body, ...(player ? { player } : {}), ...(stats ? { stats } : {}), ...(pinned ? { pinned } : {}), ...(offHome ? { offHome } : {}), ...(photo ? { photo, photoShape, ...(photoCap ? { photoCap } : {}) } : {}) })),
    // The homepage's: the first six of those that aren't off Home.
    shown() { return this.showing().filter(a => !a.offHome).slice(0, SHOWN); },
    // A new article ({ ..., status }), or a change to one (id): the saved article, or { error }.
    save(f) {
      const { photoShape, photoCap, ...c } = clean(f);
      if (c.error) return c;
      let bytes = null;
      if (typeof f.photo === 'string' && f.photo.startsWith('data:')) {
        if (!photoDir) return { error: 'Photos can’t be kept on this site.' };
        bytes = photoBytes(f.photo);
        if (!bytes) return { error: 'The photo couldn’t be read: try another one.' };
        if (bytes.length > PHOTO_MAX_BYTES) return { error: 'The photo is too big.' };
      }
      const ph = { photoShape, photoCap };
      const status = STATUSES.includes(f.status) ? f.status : 'draft';
      const now = new Date().toISOString();
      if (f.id) {
        const a = find(f.id);
        if (!a) return { error: 'That article isn’t there any more. Reload the page.' };
        Object.assign(a, c, { status, edited: now });
        setPhoto(a, f, ph, bytes);
        setStats(a, !!f.newStats);
        save();
        return a;
      }
      let id = `${c.date}-${slug(c.title)}`;
      for (let n = 2; find(id); n++) id = `${c.date}-${slug(c.title)}-${n}`;
      const a = { id, ...c, status, pinned: false, made: now };
      setPhoto(a, f, ph, bytes);
      setStats(a);
      list.push(a);
      save();
      return a;
    },
    // Show, hide or publish: { status }. Pin (only one at a time) or unpin: { pinned }. On or off Home, staying in
    // News: { home }.
    set(id, { status, pinned, home }) {
      const a = find(id);
      if (!a) return { error: 'That article isn’t there any more. Reload the page.' };
      if (status !== undefined) {
        if (!STATUSES.includes(status)) return { error: 'Unknown status' };
        a.status = status;
        if (status !== 'showing') a.pinned = false;
        setStats(a);
      }
      if (pinned !== undefined) {
        if (pinned) { for (const x of list) x.pinned = false; a.status = 'showing'; delete a.offHome; }
        a.pinned = !!pinned;
      }
      if (home !== undefined) {
        if (home) delete a.offHome; else { a.offHome = true; a.pinned = false; }
      }
      save();
      return a;
    },
    // Keeps the score in an article's line the same as its result's, when the result is corrected afterwards (in
    // the admin or on the sheet). want(article): { score } for one linked to a result. Only a line that says who beat
    // whom with a score ("Francios beat Fin 6-3 3-6 2-2 ret. · ...") has its score changed, and only when it has as
    // many sets as the result's; any other is left alone.
    // Returns how many changed.
    fixScores(want) {
      let n = 0;
      for (const a of list) {
        const w = a.match && a.line && /\bbeat\b/.test(a.line) ? want(a) : null;
        const m = w && w.score ? SCORE_IN.exec(a.line) : null;
        // Only a correction of the same match: as many sets either way (a line with a different match's score, or
        // one written on purpose another way, stays as it is).
        const sets = t => (t.match(/\d{1,2}-\d{1,2}/g) || []).length;
        if (!m || m[0] === w.score || sets(m[0]) !== sets(w.score)) continue;
        a.line = a.line.slice(0, m.index) + w.score + a.line.slice(m.index + m[0].length);
        n++;
      }
      if (n) save();
      return n;
    },
    // Whether an article that was (draft, hidden, showing, or '' for a new one) has just gone up for the first time, so
    // players can be told: true once only. Taking one off and putting it back isn't news.
    firstShown(id, was) {
      const a = find(id);
      if (!a || a.told || (a.status !== 'showing' && was !== 'showing')) return false;
      a.told = new Date().toISOString();
      save();
      return a.status === 'showing' && was !== 'showing' && was !== 'hidden';
    },
    remove(id) {
      const i = list.findIndex(a => a.id === id);
      if (i < 0) return false;
      const [a] = list.splice(i, 1);
      save();
      if (a.photo) dropPhoto(a.photo);
      return true;
    },
    // A photo file, by its address's name (names are random, so they can't be guessed or walked).
    photoFile(name) {
      if (!photoDir || !/^[a-f0-9]{24}\.jpg$/.test(name || '')) return null;
      const f = path.join(photoDir, name);
      return fs.existsSync(f) ? f : null;
    },
  };
}

module.exports = { makeStore, clean, KINDS, STATUSES, LIMITS, SHOWN, SHAPES, PHOTO_MAX_BYTES };
