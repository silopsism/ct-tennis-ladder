// News articles written on the site by the Ladder Director (Admin → News): match reports and the like, for the
// homepage's News box. Kept in articles.json next to the profiles. Each one:
//   id       a short name, unique (made from the date and title)
//   date     the day it's about (YYYY-MM-DD)
//   kind     the small label above the headline: Match report, News or Announcement
//   title    the headline
//   line     the line under the headline (the score, who moved); optional
//   match    optional: 'date~winner~loser', so the line links to that result
//   body     the paragraphs, as plain text
//   status   'showing' (on the homepage), 'draft' (only in the admin) or 'hidden' (taken off; can come back)
//   pinned   kept first on the homepage, whatever its date
// The first time (no file yet) it starts with the articles in articles.js, all showing.
'use strict';
const fs = require('fs');

const KINDS = ['Match report', 'News', 'Announcement'];
const STATUSES = ['showing', 'draft', 'hidden'];
const LIMITS = { title: 140, line: 220, para: 4000, paras: 60 };
const SHOWN = 6; // the homepage's News box: the newest six showing (a pinned one first)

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
  const match = /^\d{4}-\d\d-\d\d~[a-z0-9-]+~[a-z0-9-]+$/.test(String(f.match || '')) ? String(f.match) : '';
  return { kind, date, title, line: tidy(f.line, LIMITS.line), match, body };
}

// Pinned first, then newest first (by date, then the latest written).
const order = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.date.localeCompare(a.date) || String(b.made || '').localeCompare(String(a.made || ''));

function makeStore(file, seed = []) {
  let list = null;
  try { if (file) list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  if (!Array.isArray(list)) list = seed.map(a => ({ ...a, body: [...(a.body || [])], status: 'showing', pinned: false, made: '' }));
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(list, null, 1)); fs.renameSync(tmp, file); } catch (e) { console.error('Articles:', e.message); }
  };
  const find = id => list.find(a => a.id === id);
  return {
    // Every article, for the admin: pinned first, then newest first.
    all: () => list.slice().sort(order),
    // The News page's: every showing one, pinned first, then newest (the homepage shows the first six).
    showing: () => list.filter(a => a.status === 'showing').sort(order)
      .map(({ id, date, kind, title, line, match, body, pinned }) => ({ id, date, kind, title, line, match, body, ...(pinned ? { pinned } : {}) })),
    // The homepage's: the first six of those.
    shown() { return this.showing().slice(0, SHOWN); },
    // A new article ({ ..., status }), or a change to one (id): the saved article, or { error }.
    save(f) {
      const c = clean(f);
      if (c.error) return c;
      const status = STATUSES.includes(f.status) ? f.status : 'draft';
      const now = new Date().toISOString();
      if (f.id) {
        const a = find(f.id);
        if (!a) return { error: 'That article isn’t there any more. Reload the page.' };
        Object.assign(a, c, { status, edited: now });
        save();
        return a;
      }
      let id = `${c.date}-${slug(c.title)}`;
      for (let n = 2; find(id); n++) id = `${c.date}-${slug(c.title)}-${n}`;
      const a = { id, ...c, status, pinned: false, made: now };
      list.push(a);
      save();
      return a;
    },
    // Show, hide or publish: { status }. Pin (only one at a time) or unpin: { pinned }.
    set(id, { status, pinned }) {
      const a = find(id);
      if (!a) return { error: 'That article isn’t there any more. Reload the page.' };
      if (status !== undefined) {
        if (!STATUSES.includes(status)) return { error: 'Unknown status' };
        a.status = status;
        if (status !== 'showing') a.pinned = false;
      }
      if (pinned !== undefined) {
        if (pinned) { for (const x of list) x.pinned = false; a.status = 'showing'; }
        a.pinned = !!pinned;
      }
      save();
      return a;
    },
    remove(id) {
      const i = list.findIndex(a => a.id === id);
      if (i < 0) return false;
      list.splice(i, 1);
      save();
      return true;
    },
  };
}

module.exports = { makeStore, clean, KINDS, STATUSES, LIMITS, SHOWN };
