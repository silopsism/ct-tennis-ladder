// Reactions on News articles: a fixed set of emoji, anyone can give one per article (picking another moves it), and
// each count is how many phones or browsers gave it. Each browser has its own random ID (kept in its localStorage); only a short hash of it is
// kept, in reactions.json next to the profiles: { articleId: { emoji: [hash, ...] } }. A tap from a phone that has
// opened a player's personal link also keeps whose it is, as "hash|playerId", so the name can show with it, and the
// player has one reaction an article whichever of their phones or computers they tap from.
'use strict';
const fs = require('fs');
const crypto = require('crypto');

const EMOJI = ['🎾', '🔥', '👏', '😂', '😮', '💪', '🍿', '🐐', '🙌', '🍺', '🚀', '🏆'];
const MAX_PER = 20000; // taps on one emoji of one article, a ceiling against anyone filling the file
const ART_ID = /^[\w-]{1,80}$/;
const DEVICE = /^[0-9a-f]{16,64}$/;

const hashOf = device => crypto.createHash('sha256').update(`rx:${device}`).digest('hex').slice(0, 16);

function makeStore(file) {
  let st = {};
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* none yet */ }
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Reactions:', e.message); }
  };
  // One article's counts, in the set's order, leaving out the ones nobody tapped: { emoji: n }.
  const countsOf = id => {
    const out = {}, a = st[id] || {};
    for (const e of EMOJI) if (a[e] && a[e].length) out[e] = a[e].length;
    return out;
  };
  const hashPart = x => x.split('|')[0];
  // One article's names: { emoji: { ids: [playerId, ...], more: taps with no name } }, only emoji with names.
  const whoOf = id => {
    const out = {}, a = st[id] || {};
    for (const e of EMOJI) {
      const list = a[e] || [], ids = [...new Set(list.filter(x => x.includes('|')).map(x => x.slice(x.indexOf('|') + 1)))];
      if (ids.length) out[e] = { ids, more: list.filter(x => !x.includes('|')).length };
    }
    return out;
  };
  return {
    // Every article's names, only articles with any: { articleId: { emoji: { ids, more } } }.
    who() {
      const out = {};
      for (const id of Object.keys(st)) { const w = whoOf(id); if (Object.keys(w).length) out[id] = w; }
      return out;
    },
    whoOf,
    // One player's reactions, by their link: { articleId: emoji }, from whichever of their devices gave them.
    mineOf(player) {
      const pid = String(player || '').replace(/\|/g, ''), out = {};
      if (!pid) return out;
      for (const [id, a] of Object.entries(st)) {
        const e = EMOJI.find(e => (a[e] || []).some(x => x.includes('|') && x.slice(x.indexOf('|') + 1) === pid));
        if (e) out[id] = e;
      }
      return out;
    },
    // Every article's counts: { articleId: { emoji: n } }, only articles with any.
    counts() {
      const out = {};
      for (const id of Object.keys(st)) { const c = countsOf(id); if (Object.keys(c).length) out[id] = c; }
      return out;
    },
    countsOf,
    // Tap an emoji on (on: true) or off; player: the player whose link this phone has opened, if any. Returns
    // { counts, mine } for the article, or { error }.
    set(id, emoji, device, on, player) {
      if (!ART_ID.test(String(id || ''))) return { error: 'No such article.' };
      if (!EMOJI.includes(emoji)) return { error: 'That reaction isn’t one of the choices.' };
      if (!DEVICE.test(String(device || ''))) return { error: 'Couldn’t tell which browser this is.' };
      const h = hashOf(device), a = st[id] = st[id] || {}, list = a[emoji] = a[emoji] || [];
      const pid = player ? String(player).replace(/\|/g, '') : '', entry = pid ? `${h}|${pid}` : h;
      // Yours: given from this browser, or from any phone or computer with the same player's link open.
      const isMe = x => hashPart(x) === h || (!!pid && x.includes('|') && x.slice(x.indexOf('|') + 1) === pid);
      const i = list.findIndex(isMe);
      // One reaction each: giving one takes your others on the article away (ones given before reactions were one
      // each stay until then).
      if (on && (i >= 0 || list.length < MAX_PER)) {
        for (const e of EMOJI) {
          if (e === emoji || !a[e] || !a[e].some(isMe)) continue;
          a[e] = a[e].filter(x => !isMe(x));
          if (!a[e].length) delete a[e];
          save();
        }
      }
      if (on && i < 0 && list.length < MAX_PER) { list.push(entry); save(); }
      if (on && i >= 0) { // keep one, from this browser (it may have been tapped before the link was opened, or on another device)
        const next = [...list.slice(0, i), entry, ...list.slice(i + 1).filter(x => !isMe(x))];
        if (next.length !== list.length || list[i] !== entry) { list.splice(0, list.length, ...next); save(); }
      }
      if (!on && i >= 0) { const keep = list.filter(x => !isMe(x)); list.splice(0, list.length, ...keep); }
      if (!list.length) delete a[emoji];
      if (!Object.keys(a).length) delete st[id];
      if (!on && i >= 0) save();
      return { counts: countsOf(id), mine: EMOJI.filter(e => (st[id] && st[id][e] || []).some(isMe)) };
    },
    // Clear an article's reactions (Admin → News), or when it's deleted.
    clear(id) { if (!st[id]) return false; delete st[id]; save(); return true; },
  };
}

module.exports = { makeStore, EMOJI, hashOf };
