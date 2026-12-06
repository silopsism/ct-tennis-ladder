// Online challenges: players challenge, book and report results through their personal link (#/me/<code>),
// instead of WhatsApping the Ladder Director. The sheet stays the record: every agreed step is written to the
// Fixtures tab (a new row for a challenge; Status, Match Date, Time, Venue, Format, then Winner and Score). What's
// still being agreed (times offered, a result waiting for the other player to confirm it) is kept here, in
// bookings.json next to the profiles, and only shown on the two players' own pages.
// The Director approves each step that counts: a time both players agree is written as "Awaiting approval" until
// he approves it (Confirmed), and a result both agree is kept here until he approves it (then it goes in the sheet).
//
// Switched on by the Settings tab's "Online Challenges" row:
//   Off (or no row)            nothing changes
//   Test: Fin Manjoo, David …  only those players, and only with each other. Their challenges are written with
//                              Type "Test", which the ladder ignores, so nobody else sees them
//   On                         everyone with a link
'use strict';
const fs = require('fs');
const Ladder = require('./ladder.js');

const tidy = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const headKey = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const fullName = p => tidy(`${p.first} ${p.last}`);

// Which players may use online challenges, from the Settings value. { on, test, testers: Set of player IDs }.
function mode(value, model) {
  const v = tidy(value);
  if (/^(on|yes|everyone|all)$/i.test(v)) return { on: true, test: false, testers: null, unknown: [] };
  const m = v.match(/^test(?:ing)?\s*:?\s*(.*)$/i);
  if (!m) return { on: false, test: false, testers: null, unknown: [] };
  const find = name => {
    const n = tidy(name).toLowerCase();
    return [...model.players.values()].find(p => [fullName(p), p.name, p.id, p.displayOverride].some(x => tidy(x).toLowerCase() === n));
  };
  const testers = new Set(), unknown = [];
  for (const name of m[1].split(/[,;]/).map(tidy).filter(Boolean)) {
    const p = find(name);
    if (p) testers.add(p.id); else unknown.push(name);
  }
  return { on: testers.size > 0, test: true, testers, unknown };
}
const allowed = (md, id) => md.on && (!md.test || md.testers.has(id));

// The Fixtures tab's columns: where each one is (0-based), or -1.
const COLS = {
  id: ['id'], opened: ['openeddate', 'opened', 'issued'], p1: ['player1challenger', 'challenger', 'player1'],
  p2: ['player2defender', 'defender', 'player2'], status: ['status'], date: ['matchdate', 'date'], time: ['time'],
  venue: ['venue'], format: ['format'], winner: ['winner'], score: ['score'], type: ['type'], event: ['event'], notes: ['notes'],
};
function columns(header) {
  const h = (header || []).map(headKey);
  return Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, names.map(n => h.indexOf(n)).find(i => i >= 0) ?? -1]));
}

function statusOf(s, winner) {
  const t = tidy(s).toLowerCase().replace(/[^a-z]/g, '');
  if (winner || /played|done|complete/.test(t)) return 'played';
  if (/cancel|void|drop/.test(t)) return 'cancelled';
  if (/forfeit|walk/.test(t)) return 'forfeit';
  if (/rain/.test(t)) return 'rain';
  if (/approv/.test(t)) return 'approval'; // "Awaiting approval": a time agreed on the site, for the Director to approve
  if (/confirm|accept|booked|agreed/.test(t)) return 'confirmed';
  if (/final/.test(t)) return 'finalising';
  return 'requested';
}

// The match types played outside the ladder (league, TSA, club champs, club ladder) whose results still count.
const OUTSIDE = ['league', 'tsa', 'clubchamps', 'clubladder'];

// Every challenge row on the Fixtures tab, test ones included, and every outside match between two ladder
// players (outside: true, with its kind and event), with the players found:
// [{ row, id, opened, challenger, defender, status, matchDate, time, venue, format, winner, score, test, outside, kind, event }].
function fixtures(tabs, model) {
  const rows = tabs.Fixtures || [];
  const c = columns(rows[0]);
  if (c.id < 0 || c.p1 < 0 || c.p2 < 0) return [];
  const byName = new Map();
  for (const p of model.players.values()) for (const n of [fullName(p), p.name, p.id]) if (n && !byName.has(n.toLowerCase())) byName.set(n.toLowerCase(), p.id);
  const who = v => byName.get(tidy(v).toLowerCase()) || null;
  const cell = (r, k) => (c[k] >= 0 ? tidy(r[c[k]]) : '');
  const out = [];
  rows.slice(1).forEach((r, i) => {
    const type = Ladder.matchType(cell(r, 'type'));
    const outside = OUTSIDE.includes(type);
    if (!outside && !['challenge', 'placement', 'forfeit', 'test'].includes(type)) return; // friendlies, rain-outs
    const challenger = who(cell(r, 'p1')), defender = who(cell(r, 'p2'));
    const id = cell(r, 'id');
    if (!id || !challenger || !defender) return;
    out.push({
      row: i + 2, id, opened: Ladder.parseDate(cell(r, 'opened')), challenger, defender,
      status: statusOf(cell(r, 'status'), cell(r, 'winner')), matchDate: Ladder.parseDate(cell(r, 'date')),
      time: cell(r, 'time'), venue: cell(r, 'venue'), format: cell(r, 'format'), winner: who(cell(r, 'winner')),
      score: cell(r, 'score'), test: type === 'test', placement: type === 'placement',
      outside, kind: type, event: cell(r, 'event'),
    });
  });
  return out;
}

// The next challenge ID: one more than the biggest number in the ID column, written the same way (12 → 13,
// C056 → C057).
function nextId(tabs) {
  const rows = tabs.Fixtures || [];
  const c = columns(rows[0]);
  let best = null;
  for (const r of rows.slice(1)) {
    const m = tidy(r[c.id]).match(/^([A-Za-z]*)(\d+)$/);
    if (m && (!best || +m[2] > best.n)) best = { prefix: m[1], n: +m[2], width: m[2].length };
  }
  return best ? best.prefix + String(best.n + 1).padStart(best.width, '0') : '1';
}

const FORMATS = ['Full 3rd set', '4-game short set', '10-point tiebreak'];

// Times offered for a match: 1 to 3, each a date (from today to the deadline) and a time, with a venue.
function checkSlots(slots, today, deadline) {
  const list = (Array.isArray(slots) ? slots : []).map(s => ({ date: tidy(s && s.date), time: tidy(s && s.time), venue: tidy(s && s.venue).slice(0, 60) }))
    .filter(s => s.date || s.time);
  if (!list.length) return { error: 'Offer at least one day and time.' };
  if (list.length > 3) return { error: 'Offer up to three times.' };
  for (const s of list) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !Ladder.parseDate(s.date)) return { error: 'Each time needs a date.' };
    if (!/^\d{1,2}:\d{2}$/.test(s.time)) return { error: 'Each date needs a time, like 17:30.' };
    if (s.date < today) return { error: `${s.date} has already gone.` };
    if (deadline && s.date > deadline) return { error: `The match has to be played by ${deadline}: pick a date up to then, or ask the Ladder Director for more time.` };
    if (!s.venue) return { error: 'Each time needs a venue.' };
  }
  return { slots: list };
}

// A score as the site writes it: from the winner's side ("6-4 3-6 10-7"), or an error.
function checkScore(text) {
  const s = Ladder.parseScore(tidy(text).slice(0, 40));
  if (!s) return { error: 'Type the score set by set, like 6-4 3-6 10-7.' };
  if (s.setsW === s.setsL && !s.retired) return { error: "That score doesn't have a winner. Type it set by set, like 6-4 3-6 10-7." };
  return { score: s.text.replace(/\[(\d+)-(\d+)\]/, '$1-$2') };
}

// A time as typed in the sheet, in minutes after midnight: "10:30am" → 630, "5pm" → 1020, "17:00pm" → 1020
// (a slip), "16:00" → 960. Null for anything else ("", "after work").
function minutesOf(t) {
  const m = tidy(t).match(/^(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm)?$/i);
  if (!m || (!m[2] && !m[3])) return null;
  let h = +m[1];
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h > 23 || +(m[2] || 0) > 59 ? null : h * 60 + +(m[2] || 0);
}

// When the result of a booked match can be entered, as local "YYYY-MM-DDTHH:MM": an hour before it starts,
// from the start of the match day when the sheet has no usable time, and '' (straight away) with no date.
function resultFrom(f) {
  if (!f.matchDate) return '';
  const m = minutesOf(f.time);
  if (m === null) return `${f.matchDate}T00:00`;
  return new Date(Date.parse(`${f.matchDate}T00:00:00Z`) + (m - 60) * 60000).toISOString().slice(0, 16);
}

// What's being agreed, by challenge ID: offers (times offered and by whom), a result waiting to be confirmed,
// a dispute, and a log of every step (who, what, when) for the Director.
function makeStore(file) {
  let db = { items: {} };
  try { if (file) db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  db.items = db.items || {};
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
  };
  const item = id => (db.items[id] = db.items[id] || { log: [] });
  const now = () => new Date().toISOString();
  return {
    get: id => db.items[id] || null,
    all: () => db.items,
    log(id, by, what) { item(id).log.push({ at: now(), by, what }); save(); },
    offer(id, by, slots, format) { Object.assign(item(id), { offers: { by, slots, format, at: now() } }); save(); },
    clearOffers(id) { if (db.items[id]) { delete db.items[id].offers; save(); } },
    report(id, by, winner, score, date) { Object.assign(item(id), { report: { by, winner, score, date, at: now() } }); delete item(id).dispute; save(); },
    // Both players agree the result: it waits for the Director to approve it before it goes into the sheet.
    // solo: only the player who entered it could (the other isn't on the site), so the Director checks it with him.
    agree(id, solo) { if (db.items[id] && db.items[id].report) { db.items[id].report.agreed = now(); if (solo) db.items[id].report.solo = true; save(); } },
    unreport(id) { if (db.items[id]) { delete db.items[id].report; delete db.items[id].dispute; save(); } },
    dispute(id, by, why) { Object.assign(item(id), { dispute: { by, why, at: now() } }); save(); },
    settle(id) { if (db.items[id]) { delete db.items[id].report; delete db.items[id].dispute; delete db.items[id].offers; save(); } },
    rename(from, to) {
      for (const it of Object.values(db.items)) {
        for (const k of ['offers', 'report', 'dispute']) if (it[k] && it[k].by === from) it[k].by = to;
        if (it.report && it.report.winner === from) it.report.winner = to;
        for (const l of it.log) if (l.by === from) l.by = to;
      }
      save();
    },
  };
}

// For the Director's checks: results waiting to be confirmed for more than two days, and disputed ones.
function checks(store, list, nm, today) {
  const out = [];
  for (const f of list) {
    const it = store.get(f.id);
    if (!it || f.status === 'played' || f.test || (it.report && it.report.agreed)) continue;
    if (it.dispute) out.push({ date: it.dispute.at.slice(0, 10), text: `${nm(it.dispute.by)} says the result ${nm(it.report.by)} entered for ${nm(f.challenger)} v ${nm(f.defender)} (${nm(it.report.winner)} won ${it.report.score}) is wrong${it.dispute.why ? `: “${it.dispute.why}”` : ''}. Enter the right result in the sheet.`, where: `Fixtures row ${f.row}` });
    else if (it.report && Ladder.daysBetween(it.report.at.slice(0, 10), today) >= 2) {
      const other = it.report.by === f.challenger ? f.defender : f.challenger;
      out.push({ date: it.report.at.slice(0, 10), text: `${nm(it.report.by)} entered ${nm(f.challenger)} v ${nm(f.defender)} as ${nm(it.report.winner)} winning ${it.report.score}, and ${nm(other)} hasn't confirmed it yet. If it's right, enter it in the sheet.`, where: `Fixtures row ${f.row}` });
    }
  }
  return out;
}

// A match in the Fixtures tab waiting to be played: a booked challenge (Confirmed), or an outside match with a
// date and no result yet.
const scheduled = f => f.status === 'confirmed' || (f.outside && !!f.matchDate && f.status === 'requested');

// Which matches a player's page shows. Everyone with a link sees every scheduled real match of theirs, however it
// was booked (on the site or typed into the sheet), to enter its result. Where online challenges are switched on
// for them, they also see their challenges being arranged (Test rows while testing, real ones when it's on).
// { f, resultOnly } for each.
function shown(list, md, id) {
  const on = allowed(md, id), out = [];
  for (const f of list) {
    if (f.challenger !== id && f.defender !== id) continue;
    if (on && !f.outside && f.test === md.test && ['requested', 'finalising', 'approval', 'confirmed', 'rain'].includes(f.status)) out.push({ f, resultOnly: false });
    else if (!f.test && scheduled(f)) out.push({ f, resultOnly: true });
  }
  return out;
}

module.exports = { mode, allowed, columns, fixtures, nextId, checkSlots, checkScore, minutesOf, resultFrom, scheduled, shown, makeStore, checks, FORMATS, fullName };
