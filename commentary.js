// Live commentary on a match being played: short posts (a line of text, and the score if there is one), shown in
// the match's banner on Fixtures. Kept in commentary.json next to the profiles, by fixture ID, with the day it was
// played. Where the poster was is checked against the venue's courts (venues.json) and never kept.
'use strict';
const fs = require('fs');
const { clubOf } = require('./ladder.js');
const crypto = require('crypto');

const MAX_TEXT = 280;
const MAX_SCORE = 30;
const KEEP_DAYS = 400;

// The score pad's sets: one to three [challenger, defender] pairs of whole numbers (games, or points in a tiebreak).
const cleanSets = sets => {
  if (!Array.isArray(sets) || !sets.length || sets.length > 3) return null;
  const ok = sets.every(s => Array.isArray(s) && s.length === 2 && s.every(n => Number.isInteger(n) && n >= 0 && n <= 30));
  return ok ? sets.map(s => [s[0], s[1]]) : null;
};
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function makeStore(file) {
  let st = {};
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { /* none yet */ }
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Commentary:', e.message); }
  };
  return {
    // Every match's posts for that day, oldest first: { fixtureId: [{ id, at, text, score }] }.
    day(day) {
      const out = {};
      for (const [fid, m] of Object.entries(st)) if (m.day === day && m.posts.length) out[fid] = m.posts;
      return out;
    },
    posts: fid => (st[fid] ? st[fid].posts : []),
    add(fid, day, { text, score, sets, serve, third }) {
      text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
      // A score typed in as games ("6-4 3-2") becomes the pad's sets too, so the pad carries on from it.
      if (!sets && /^\d{1,2}\s*[-–]\s*\d{1,2}(\s+\d{1,2}\s*[-–]\s*\d{1,2}){0,2}$/.test(String(score || '').trim())) sets = String(score).trim().split(/\s+(?=\d)/).map(x => x.split(/\s*[-–]\s*/).map(Number));
      sets = cleanSets(sets);
      // From the score pad: the games in each set, challenger first; the score line is made from them.
      if (sets) score = sets.map(s => s.join('–')).join(' ');
      score = String(score || '').replace(/\s+/g, ' ').trim().slice(0, MAX_SCORE);
      if (!text && !score) return null;
      const m = st[fid] = st[fid] || { day, posts: [] };
      m.day = day;
      // Who's serving after this update: 0 the challenger, 1 the defender (only with the pad's sets).
      const sv = sets && (serve === 0 || serve === 1) ? { serve } : {};
      // The deciding set chosen on the pad at one set all: a full set, a 4-game short set, or a 10-point tiebreak.
      if (sets && ['full', 'short', 'tb'].includes(third)) sv.third = third;
      const post = { id: crypto.randomBytes(4).toString('hex'), at: new Date().toISOString(), text, score, ...(sets ? { sets } : {}), ...sv };
      m.posts.push(post);
      if (m.posts.length > 300) m.posts.shift();
      // Old days go after a year or so.
      const cut = addDays(day, -KEEP_DAYS);
      for (const [k, v] of Object.entries(st)) if (v.day < cut) delete st[k];
      save();
      return post;
    },
    remove(fid, id) {
      const m = st[fid];
      if (!m) return false;
      const n = m.posts.length;
      m.posts = m.posts.filter(p => p.id !== id);
      if (m.posts.length === n) return false;
      save();
      return true;
    },
  };
}

// How far (metres) a point is from the nearest court at a venue, or null if the venue has no pin.
// venues: { name: { lat, lon, courts: [[x east, y north], …] } } with court positions in metres from (lat, lon).
function distance(venues, venue, lat, lon) {
  const name = Object.keys(venues || {}).find(k => k.toLowerCase() === clubOf(venue).toLowerCase());
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const v = venues[name];
  const x = (lon - v.lon) * 111320 * Math.cos(v.lat * Math.PI / 180), y = (lat - v.lat) * 110574;
  const spots = v.courts && v.courts.length ? v.courts : [[0, 0]];
  return Math.round(Math.min(...spots.map(([cx, cy]) => Math.hypot(x - cx, y - cy))));
}

module.exports = { makeStore, distance, MAX_TEXT, MAX_SCORE };
