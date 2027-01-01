// Online challenges: players challenge, book and report results through their personal link (#/me/<code>),
// instead of WhatsApping the Ladder Director. The sheet stays the record: every agreed step is written to the
// Fixtures tab (a new row for a challenge; Status, Match Date, Time, Venue, Format, then Winner and Score). What's
// still being agreed (times offered, a result waiting for the other player to confirm it) is kept here, in
// bookings.json next to the profiles, and only shown on the two players' own pages.
// The Director approves each step that counts: a time both players agree is written as "Awaiting approval" until
// he approves it (Confirmed), and a result both agree is kept here until he approves it (then it goes in the sheet).
//
// Switched on by the Settings tab's "Online Challenges" row:
//   Off (or no row)   nothing changes
//   On                everyone with a link
'use strict';
const fs = require('fs');
const Ladder = require('./ladder.js');

const tidy = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const headKey = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const fullName = p => tidy(`${p.first} ${p.last}`);

// Whether online challenges are on, from the Settings value: { on }.
const mode = value => ({ on: /^(on|yes|everyone|all)$/i.test(tidy(value)) });
const allowed = md => md.on;

// The Fixtures tab's columns: where each one is (0-based), or -1.
const COLS = {
  id: ['id'], opened: ['openeddate', 'opened', 'issued'], p1: ['player1challenger', 'challenger', 'player1'],
  p2: ['player2defender', 'defender', 'player2'], status: ['status'], date: ['matchdate', 'date'], time: ['time'],
  venue: ['venue'], format: ['format'], winner: ['winner'], score: ['score'], type: ['type'], event: ['event'], notes: ['notes'],
  confirmed: ['confirmedon', 'confirmed'], // the day the two players agreed a day and time
  jump: ['jump'], // how far up the winner chose to go when the other player retired from an outside match (Ladder.retireJump)
  balls: ['balls', 'ballsused'], // the balls a match was played with: "Dunlop Fort, new tin"
  temp: ['tempc', 'temp', 'temperature'], wind: ['windkmh', 'wind'], // the weather it was played in (weather.js)
};

// The balls a match was played with, as the player says it on his result (optional): the approved brands, or
// another, and a new tin or used balls. "Dunlop Fort, new tin", "Other brand, used balls", or '' if not given.
// (The Soderlings aren't the usual ones, but turn up.)
const BALLS = ['Slazenger Wimbledon', 'Dunlop Fort', 'Wilson US Open', 'Soderling White', 'Soderling Pro'];
function checkBalls(brand, state) {
  const b = tidy(brand), s = tidy(state);
  const name = BALLS.find(x => x.toLowerCase() === b.toLowerCase()) || (/^other/i.test(b) ? 'Other brand' : '');
  const cond = s === 'new' ? 'new tin' : s === 'used' ? 'used balls' : '';
  return [name, cond].filter(Boolean).join(', ');
}
// An external event match is always played with new balls, so only the brand is asked: "Dunlop Fort, new tin", or ''.
const eventBalls = brand => (tidy(brand) ? checkBalls(brand, 'new') : '');
function columns(header) {
  const h = (header || []).map(headKey);
  return Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, names.map(n => h.indexOf(n)).find(i => i >= 0) ?? -1]));
}

function statusOf(s, winner) {
  const t = tidy(s).toLowerCase().replace(/[^a-z]/g, '');
  if (winner || /played|done|complete/.test(t) || Ladder.isNoResult(s)) return 'played'; // No result: over too
  if (/cancel|void|drop/.test(t)) return 'cancelled';
  if (/declin/.test(t)) return 'declined';
  if (/forfeit|walk/.test(t)) return 'forfeit';
  if (/rain/.test(t)) return 'rain';
  if (/approv/.test(t)) return 'approval'; // "Awaiting approval": a time agreed on the site, for the Director to approve
  if (/confirm|accept|booked|agreed/.test(t)) return 'confirmed';
  if (/final/.test(t)) return 'finalising';
  return 'requested';
}

// The match types played outside the ladder (league, TSA, club champs, club ladder) whose results still count.
const OUTSIDE = ['league', 'tsa', 'clubchamps', 'clubladder'];
// How the Fixtures tab's Type column says each one (its dropdown).
const OUTSIDE_TYPE = { league: 'League', tsa: 'TSA', clubchamps: 'Club Champs', clubladder: 'Club Ladder' };
const OUTSIDE_AHEAD = 180, OUTSIDE_BACK = 14;

// An outside match as typed on the site (Add a match): { type, event, venue, date, time }, checked, or { error }.
// Its time can be left out once its day has gone. back: how many days ago it can have been (a player's: two weeks,
// so a forgotten score can go in but nobody rewrites last month's ladder; none for the Director).
function checkOutside(b, { today, launch = '', back = 0 }) {
  const type = tidy(b && b.type), event = tidy(b && b.event), venue = tidy(b && b.venue), date = tidy(b && b.date), time = tidy(b && b.time);
  if (!OUTSIDE.includes(type)) return { error: 'Pick the type of match.' };
  if (!event) return { error: 'Say which event it is.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Ladder.parseDate(date)) return { error: 'Pick the date.' };
  if (time ? minutesOf(time) === null || !/^\d{1,2}:\d{2}$/.test(time) : date >= today) return { error: 'Pick the time.' };
  if (!venue) return { error: 'Say where it is.' };
  if (event.length > 60) return { error: 'Keep the event to 60 characters.' };
  if (venue.length > 60) return { error: 'Keep the location to 60 characters.' };
  if (launch && date < launch) return { error: `The ladder started on ${Ladder.shortDay(launch)}: a match before then doesn’t count.` };
  if (back && date < Ladder.addDays(today, -back)) return { error: `That’s more than ${back} days ago. Ask the Ladder Director to add it.` };
  if (date > Ladder.addDays(today, OUTSIDE_AHEAD)) return { error: 'That’s more than six months away. Check the date.' };
  return { type, event, venue, date, time, balls: eventBalls(b && b.ballBrand) };
}
// The same outside match already in the sheet: the two players, either way round, on that day (but not one that was
// taken off).
const sameOutside = (list, a, b, date, skip) => list.find(f => f.outside && f.id !== skip && f.matchDate === date && !['cancelled', 'declined'].includes(f.status)
  && [f.challenger, f.defender].sort().join('|') === [a, b].sort().join('|'));

// Every challenge row on the Fixtures tab, test ones included, and every outside match between two ladder
// players (outside: true, with its kind and event), with the players found:
// [{ row, id, opened, challenger, defender, status, matchDate, time, venue, format, winner, score, test, outside, kind, event }].
// moving: the IDs of matches being rescheduled on the site. While one is, the sheet says Finalising (it isn't booked
// any more), but here it stays a booked match with a move on it (unconfirmed: true), so the move steps carry on.
function fixtures(tabs, model, moving) {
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
    if (!outside && !['challenge', 'placement', 'forfeit'].includes(type)) return; // friendlies, rain-outs, old Test rows
    const challenger = who(cell(r, 'p1')), defender = who(cell(r, 'p2'));
    const id = cell(r, 'id');
    if (!id || !challenger || !defender) return;
    let status = statusOf(cell(r, 'status'), cell(r, 'winner'));
    const unconfirmed = status === 'finalising' && !!moving && moving.includes(id);
    if (unconfirmed) status = 'confirmed';
    if (type === 'forfeit' && status === 'played') status = 'forfeit';
    out.push({
      row: i + 2, id, opened: Ladder.parseDate(cell(r, 'opened')), challenger, defender, unconfirmed: unconfirmed || undefined,
      status, matchDate: Ladder.parseDate(cell(r, 'date')),
      time: cell(r, 'time'), venue: cell(r, 'venue'), format: cell(r, 'format'), winner: who(cell(r, 'winner')),
      score: cell(r, 'score'), placement: type === 'placement', notes: cell(r, 'notes'),
      outside, kind: type, event: cell(r, 'event'), confirmedOn: Ladder.parseDate(cell(r, 'confirmed')), balls: cell(r, 'balls'),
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

// A score as the site writes it: from the winner's side ("6-4 3-6 10-7"), or an error. firstWon: whether the
// first games in the text are the winner's. A retirement needs it: its sets can't say who won ("6-3 3-6 2-2 ret.").
function checkScore(text, firstWon) {
  const s = Ladder.parseScore(tidy(text).slice(0, 40));
  if (!s) return { error: 'Type the score set by set, like 6-4 3-6 10-7.' };
  if (s.setsW + s.mtbW === s.setsL + s.mtbL && !s.retired) return { error: "That score doesn't have a winner. Type it set by set, like 6-4 3-6 10-7." };
  if (s.retired && typeof firstWon === 'boolean') {
    const sets = [...tidy(text).slice(0, 40).matchAll(/(\d{1,2})\s*[-–:\/]\s*(\d{1,2})/g)].map(m => (firstWon ? `${m[1]}-${m[2]}` : `${m[2]}-${m[1]}`));
    return { score: `${sets.join(' ')} ret.` };
  }
  return { score: s.text.replace(/\[(\d+)-(\d+)\]/, '$1-$2') };
}

// A score with no result (play stopped, and the Director lets it stand): set by set as far as they got, the
// reporter's games first. flip turns it round, so the sheet always has it from Player 1's (the challenger's) side.
function checkNoResult(text, flip) {
  const sets = [...tidy(text).slice(0, 40).matchAll(/(\d{1,2})\s*[-–:\/]\s*(\d{1,2})/g)].map(m => [+m[1], +m[2]]);
  if (!sets.length) return { error: 'Type the score as far as you got, set by set, like 6-4 4-6.' };
  const won = side => sets.filter((st, i) => Ladder.setDone(st, i) && st[side] > st[1 - side]).length;
  if (won(0) >= 2 || won(1) >= 2) return { error: 'Someone won two sets, so that match has a winner: pick who won.' };
  return { score: sets.map(([a, b]) => (flip ? `${b}-${a}` : `${a}-${b}`)).join(' ') };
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
    // Whether the challenged player has been told about a new challenge: due (not yet), fin (the challenger asked the
    // Ladder Director to pass it on) or done (by: 'wa', the challenger's own WhatsApp, or 'fin').
    tell(id, state, by) { item(id).tell = { state, ...(by ? { by } : {}), at: now() }; save(); },
    clearOffers(id) { if (db.items[id]) { delete db.items[id].offers; save(); } },
    report(id, by, winner, score, date, balls, jump) { Object.assign(item(id), { report: { by, winner, score, date, ...(balls ? { balls } : {}), ...(jump ? { jump } : {}), at: now() } }); delete item(id).dispute; save(); },
    // Both players agree the result (it then goes into the sheet, for the Director to check later).
    // solo: only the player who entered it could (the other isn't on the site); kept for results from before.
    // balls: the other player's, when he confirms a result entered without them.
    // jump: the winner's choice, when he confirms a retirement the other player entered.
    agree(id, solo, balls, jump) {
      const rp = db.items[id] && db.items[id].report;
      if (!rp) return;
      rp.agreed = now();
      if (solo) rp.solo = true;
      if (balls && !rp.balls) rp.balls = balls;
      if (jump) rp.jump = jump;
      save();
    },
    unreport(id) { if (db.items[id]) { delete db.items[id].report; delete db.items[id].dispute; save(); } },
    dispute(id, by, why) { Object.assign(item(id), { dispute: { by, why, at: now() } }); save(); },
    // Called off on the site before it was booked: declined by the player challenged, or withdrawn by the challenger.
    // Kept (settle leaves it) so the other player's page can say so for a few days. how: 'declined' or 'withdrew';
    // why: a key of END_WHY ('' for rather not say); note: his own words; stage: a key of stageOf.
    end(id, by, how, why, note, stage) { item(id).ended = { by, how, why, note, stage, at: now() }; save(); },
    settle(id) { if (db.items[id]) { delete db.items[id].report; delete db.items[id].dispute; delete db.items[id].offers; delete db.items[id].move; delete db.items[id].cancel; save(); } },
    // Cancelled by a player once its time was agreed: he forfeits, but the match stands as it is until the Director
    // clears it (a forfeit, cancelled with no forfeit, or kept on). why: a key of CANCEL_WHY; note: his own words.
    cancel(id, by, why, note) { item(id).cancel = { by, why, note, at: now() }; save(); },
    uncancel(id) { if (db.items[id] && db.items[id].cancel) { delete db.items[id].cancel; save(); } },
    // A forfeit cleared before its match day goes in on the day it's cleared, so the ladder moves then. It still
    // takes up the week it was booked for: that day, kept here.
    holdWeek(id, date) { item(id).week = date; save(); },
    // What went through on the site without the Director (a time booked, a move, a result in the sheet), for him to
    // check when he likes: review[stage] = { by, at, … }, kept (settle leaves it) until he signs it off.
    // stage: 'booking', 'move' or 'result'.
    review(id, stage, info) { const it = item(id); it.review = { ...(it.review || {}), [stage]: { ...info, at: now() } }; save(); },
    signOff(id, stage) {
      const it = db.items[id];
      if (!it || !it.review || !it.review[stage]) return false;
      delete it.review[stage];
      if (!Object.keys(it.review).length) delete it.review;
      save();
      return true;
    },
    // Moving a booked match: the time it has stands until a new one is agreed (and, once it's Confirmed, approved).
    // move: { by (who asked), why, at, offer: { by, slots, at } (the times on the table, from either player),
    // agreed: { date, time, venue, by, at } (picked, for the Director to approve) }.
    move(id, by, slots, why) { item(id).move = { by, why: why || '', at: now(), offer: { by, slots, at: now() } }; save(); },
    moveOffer(id, by, slots) { const m = db.items[id] && db.items[id].move; if (m) { m.offer = { by, slots, at: now() }; save(); } },
    moveAgree(id, by, slot) { const m = db.items[id] && db.items[id].move; if (m) { m.agreed = { date: slot.date, time: slot.time, venue: slot.venue, by, at: now() }; save(); } },
    unmove(id) { if (db.items[id] && db.items[id].move) { delete db.items[id].move; save(); } },
    rename(from, to) {
      for (const it of Object.values(db.items)) {
        for (const k of ['offers', 'report', 'dispute', 'move', 'ended', 'cancel']) if (it[k] && it[k].by === from) it[k].by = to;
        if (it.move) for (const k of ['offer', 'agreed']) if (it.move[k] && it.move[k].by === from) it.move[k].by = to;
        for (const r of Object.values(it.review || {})) for (const k of ['by', 'confirmedBy', 'askedBy']) if (r[k] === from) r[k] = to;
        if (it.report && it.report.winner === from) it.report.winner = to;
        for (const l of it.log) if (l.by === from) l.by = to;
      }
      save();
    },
  };
}

// For the Director's checks: results waiting to be confirmed for more than two days, and disputed ones.
// Why a player is moving a match, as he picked it: in words for the other player and the Director.
const MOVE_WHY = { clash: 'a clash', injury: 'injured or ill', weather: 'the weather', other: 'something came up' };
// Why a player calls off a challenge before it's booked (declines it, or withdraws it), as he picked it. Not
// saying is fine too.
const END_WHY = { injury: 'injured or ill', away: 'away or travelling', busy: 'no time in the match window', break: 'taking a break from the ladder', other: 'something else' };
// Why a player cancels a match once its time is agreed, as he picked it. All of them are a forfeit (rules, Dec 2026).
const CANCEL_WHY = { injury: 'injured or ill', clash: 'work, family or travel', emergency: 'a personal emergency', other: 'something else' };
const cancelWhy = cx => [cx.why === 'other' && cx.note ? '' : CANCEL_WHY[cx.why] || '', cx.note ? `“${cx.note}”` : ''].filter(Boolean).join(': ');
// Whether a time agreed on the site still needs the Director before it's booked, or can be Confirmed straight away.
// It needs him when a visitor's pass doesn't cover the day (the pass is paid before you play; the same rule as the
// sheet check), or when both players are visitors at the home club (he books the court for them). players: the
// two from the model ({ name, member, passUntil }). Returns { why: 'pass' | 'court', who } or null.
function heldFor(venue, date, players, home) {
  const noPass = players.find(p => p && !p.member && (!p.passUntil || p.passUntil < date));
  if (noPass) return { why: 'pass', who: noPass };
  const atHome = !!home && String(venue || '').toLowerCase().includes(String(home).toLowerCase());
  if (atHome && players.every(p => p && !p.member)) return { why: 'court' };
  return null;
}

// Where a challenge was when a player called it off: no times offered yet, the other player's times waiting for him,
// his own times waiting for the other player, or a time agreed and waiting for the Director's approval.
const stageOf = (f, it, by) => (f.status === 'approval' ? 'agreed' : it && it.offers ? (it.offers.by === by ? 'own' : 'theirs') : 'none');

function checks(store, list, nm, today) {
  const out = [];
  const won = r => r.winner ? `${nm(r.winner)} won ${r.score}` : `no result at ${r.score}`;
  for (const f of list) {
    const it = store.get(f.id);
    if (!it || f.status === 'played' || (it.report && it.report.agreed)) continue;
    const who = `${nm(f.challenger)} v ${nm(f.defender)}`;
    if (it.dispute) out.push({ date: it.dispute.at.slice(0, 10), who, text: `${nm(it.dispute.by)} says the result ${nm(it.report.by)} entered (${won(it.report)}) is wrong${it.dispute.why ? `: “${it.dispute.why}”` : ''}.`, fix: 'Sort it out, then finalise it or send it back on the Approvals tab.', where: `Fixtures row ${f.row}` });
    else if (it.report && Ladder.daysBetween(it.report.at.slice(0, 10), today) >= 2) {
      const other = it.report.by === f.challenger ? f.defender : f.challenger;
      out.push({ date: it.report.at.slice(0, 10), who, text: `Entered on the site by ${nm(it.report.by)}: ${won(it.report)}. ${nm(other)} hasn’t confirmed it yet.`, fix: 'If it’s right, finalise it on the Approvals tab.', where: `Fixtures row ${f.row}` });
    }
  }
  return out;
}

// For the Director's checks: ladder challenges from the last 12 months with a match date but no Confirmed On (the
// day a day and time were agreed), which players' reliability is mostly worked out from. One check for them all.
function confirmChecks(list, nm, today, hasColumn) {
  const from = Ladder.addDays(today, -365);
  const miss = list.filter(f => !f.outside && f.matchDate && (f.time || ['confirmed', 'played', 'forfeit', 'rain'].includes(f.status)) && !f.confirmedOn && f.opened && f.opened >= from).sort((a, b) => a.row - b.row);
  if (!miss.length) return [];
  const one = f => `row ${f.row}: ${nm(f.challenger)} v ${nm(f.defender)}, challenged ${Ladder.shortDay(f.opened)}, match ${Ladder.shortDay(f.matchDate)}`;
  return [{
    date: today, who: 'Confirmed On',
    text: `${miss.length === 1 ? 'A ladder challenge has' : `${miss.length} ladder challenges have`} a match date but no Confirmed On (the day the two players agreed the day and time): ${miss.slice(0, 10).map(one).join('; ')}${miss.length > 10 ? `; and ${miss.length - 10} more` : ''}.`,
    fix: `${hasColumn ? 'Fill' : 'Add a Confirmed On column to the Fixtures tab, then fill'} in roughly when each was agreed, if you can. It’s the main part of a player’s reliability on their profile. New ones fill themselves in.`,
    where: `Fixtures row ${miss[0].row}`,
  }];
}

// A match in the Fixtures tab waiting to be played: a booked challenge (Confirmed), or an outside match with a
// date and no result yet.
const scheduled = f => f.status === 'confirmed' || (f.outside && !!f.matchDate && f.status === 'requested');

// Which matches a player's page shows. Everyone with a link sees every scheduled real match of theirs, however it
// was booked (on the site or typed into the sheet), to enter its result. Where online challenges are switched on
// for them, they also see their challenges being arranged.
// { f, resultOnly } for each.
function shown(list, md, id) {
  const on = allowed(md, id), out = [];
  for (const f of list) {
    if (f.challenger !== id && f.defender !== id) continue;
    if (on && !f.outside && ['requested', 'finalising', 'approval', 'confirmed', 'rain'].includes(f.status)) out.push({ f, resultOnly: false });
    else if (scheduled(f) || (f.outside && f.status === 'approval')) out.push({ f, resultOnly: true });
  }
  return out;
}

// The Director's challenge tracker: each ladder challenge from the last 45 days (and any still open), as five steps
// (challenged, times offered, time picked, approved, played), each with who and when where the site saw it. A step
// done in the sheet (typed in by hand) has no who: it shows as done by hand. Plus how it ended, if it did, and one
// line on where it is now. nm: a player's name; when: a stored moment as local time.
const TRACK_DAYS = 45;
const TRACK_STEPS = ['Challenged', 'Times offered', 'Time picked', 'Booked', 'Played'];

// Where a challenge stands for the Director, by whose move it is: group 'you' (he has something to do: approve,
// confirm, sort out, chase or decide, or it's his own match), 'player' (a player has to answer) or 'booked' (just to
// be played). b and t: one line on what happens next (b in bold); tags; act: what he can do about it (approvals,
// wa-both, wa (to one player, `to`), link (resend `to`'s link)); urgent: how soon, for sorting (lower first);
// since: days a player has been waiting. null for a challenge that's over, unless it still needs him.
// o: { today, windowDays, rainDays, me (the Director's own player ID, if he plays), onSite(id), opened(id),
// held(f) (why an agreed time waits for him) }.
const BOARD = { wait: 3, late: 2, ending: 2 };
function board(f, it, nm, o) {
  const today = o.today, dm = Ladder.shortDay;
  const ago = iso => (iso ? Ladder.daysBetween(String(iso).slice(0, 10), today) : 0);
  const other = id => (id === f.challenger ? f.defender : f.challenger);
  const first = id => String(nm(id)).split(' ')[0];
  const me = o.me || '', mine = !!me && [f.challenger, f.defender].includes(me);
  const onSite = o.onSite || (() => true), opened = o.opened || (() => true);
  // "Michal to pick one of Noah's times", or for the Director himself "Pick one of Noah's times".
  const to = (id, what) => (id === me ? `${what.charAt(0).toUpperCase()}${what.slice(1)}.` : `${first(id)} to ${what}.`);
  const tags = mine ? [{ t: 'You’re playing', k: 'me' }] : [];
  const deadline = f.status === 'rain' && f.matchDate ? Ladder.addDays(f.matchDate, o.rainDays || 7) : f.opened ? Ladder.addDays(f.opened, o.windowDays || 10) : '';
  const left = deadline ? Ladder.daysBetween(today, deadline) : null;
  const when = `${dm(f.matchDate)}${f.time ? ` ${f.time}` : ''}`;
  const won = r => (r.winner ? `${nm(r.winner)} won ${r.score}` : `no result at ${r.score}`);
  const row = (group, b, t, act, x = {}) => ({ group, b, t, act, tags, deadline, left, urgent: 50, since: 0, ...x });
  const rv = it.review || {};
  // Past its window: the Director decides (get a date booked, or cancel it); the line says so, then who it waits on.
  const overdue = (b, t) => (left !== null && left < 0 ? [`Window ended ${dm(deadline)}: get a date booked, or cancel it.`, [b, t].filter(Boolean).join(' ')] : [b, t]);

  // Over, but put in by one player only: he confirms it with the other.
  if (['played', 'forfeit'].includes(f.status)) {
    if (rv.result && rv.result.solo) return row('you', `Confirm the result with ${first(other(rv.result.by))}.`, `${nm(rv.result.by)} put in ${won(rv.result)}; ${nm(other(rv.result.by))} isn’t on the site.`, { kind: 'approvals', label: 'Confirm' }, { urgent: 1 });
    return null;
  }
  if (!['requested', 'finalising', 'approval', 'confirmed', 'rain'].includes(f.status)) return null;

  if (it.cancel && ['confirmed', 'approval'].includes(f.status)) return row('you', `${nm(it.cancel.by)} cancelled it.`, `${when}${cancelWhy(it.cancel) ? ` (${cancelWhy(it.cancel)})` : ''}: for you to clear.`, { kind: 'approvals', label: 'Clear it' }, { urgent: 0 });
  if (it.dispute && it.report) return row('you', 'Result disputed.', `${nm(it.dispute.by)} says ${won(it.report)} is wrong${it.dispute.why ? `: “${it.dispute.why}”` : ''}.`, { kind: 'approvals', label: 'Sort it out' }, { urgent: 0 });
  if (it.report && !it.report.agreed) {
    const w = other(it.report.by), n = ago(it.report.at);
    if (n >= BOARD.wait) return row('you', `Result not confirmed for ${n} days.`, `${nm(it.report.by)} entered “${won(it.report)}”; ${nm(w)} hasn’t confirmed it. Check it with them, then finalise it.`, { kind: 'approvals', label: 'Finalise' }, { urgent: 2 });
    return row('player', to(w, 'confirm the result'), `${nm(it.report.by)} entered “${won(it.report)}”${n ? `, ${n === 1 ? 'yesterday' : `${n} days ago`}` : ' today'}.`, w === me ? null : { kind: 'wa', to: w, label: 'Remind' }, { since: n });
  }
  if (f.status === 'approval') {
    const h = o.held ? o.held(f) : '';
    return row('you', 'Waiting for your approval.', `${when}, ${f.venue || ''}${h ? `: ${h}` : ''}.`, { kind: 'approvals', label: 'Approve' }, { urgent: Math.max(0, ago(today) - ago(f.matchDate)) });
  }
  if (it.move && it.move.agreed) return row('you', 'Move waiting for your approval.', `From ${when} to ${dm(it.move.agreed.date)} ${it.move.agreed.time}, ${it.move.agreed.venue}.`, { kind: 'approvals', label: 'Approve' }, { urgent: 1 });
  if (rv.booking && rv.booking.how === 'whatsapp') return row('you', `Confirm it with ${first(other(rv.booking.by))}.`, `Booked for ${when} by ${nm(rv.booking.by)} only; ${nm(other(rv.booking.by))} isn’t on the site.`, { kind: 'approvals', label: 'Confirm' }, { urgent: 1 });

  // Being moved: not booked any more until a new time is picked. It waits on whoever has the new times to pick from,
  // and comes to the Director the same way as one still being arranged (kept waiting, or the window nearly over).
  if (f.status === 'confirmed' && it.move && !it.move.agreed && !it.report) {
    const mv = it.move, w = mv.offer ? other(mv.offer.by) : other(mv.by), since = ago(mv.offer ? mv.offer.at : mv.at);
    const gone = !!f.matchDate && f.matchDate < today;
    const [b, t] = overdue(to(w, 'pick a new time'), `${nm(mv.by)} asked to move it${MOVE_WHY[mv.why] ? ` (${MOVE_WHY[mv.why]})` : ''}${f.matchDate ? `${gone ? '; it was' : ' from'} ${when}` : ''}.`);
    tags.push({ t: 'Being moved', k: 'ok' });
    const ending = left !== null && left <= BOARD.ending;
    if (ending) tags.push({ t: left < 0 ? 'Overdue' : `Ends ${dm(deadline)}`, k: 'due' });
    if (w === me) return row('you', b, t, null, { urgent: 4 + Math.max(left ?? 9, 0), since });
    if (ending || since >= BOARD.wait) {
      if (!ending) tags.push({ t: `Waiting ${since} days`, k: 'due' });
      return row('you', b, t, { kind: 'wa-both', msg: 'arrange', label: 'WhatsApp both' }, { urgent: 4 + Math.max(left ?? 9, 0), since });
    }
    return row('player', b, t, { kind: 'wa', to: w, msg: 'move', label: 'Remind' }, { since });
  }

  // Booked: to be played, or played with no result yet.
  if (f.status === 'confirmed') {
    const past = f.matchDate ? ago(f.matchDate) : 0;
    if (f.matchDate && past >= BOARD.late) return row('you', `No result ${past} days after the match.`, `Played ${dm(f.matchDate)}? Ask them how it went.`, { kind: 'wa-both', msg: 'result', label: 'WhatsApp both' }, { urgent: 3 });
    const x = { urgent: 0, date: f.matchDate || '9999' };
    if (f.matchDate && past >= 0) tags.push({ t: past ? 'Result due' : 'Result due today', k: 'ok' });
    else if (left !== null && left < 0) tags.push({ t: `After its window (ended ${dm(deadline)})`, k: 'due' });
    return row('booked', '', [f.venue, f.format].filter(Boolean).join(' · '), null, x);
  }

  // Still being arranged: who it waits on, and since when.
  let w, b, t = '', since;
  const nobody = !onSite(f.challenger) && !onSite(f.defender);
  if (it.offers) {
    w = other(it.offers.by); since = ago(it.offers.at);
    b = to(w, `pick one of ${it.offers.by === me ? 'your' : `${first(it.offers.by)}’s`} times`);
  } else if (nobody) {
    b = 'No time agreed yet.'; t = 'Neither is on the site, so it’s arranged on WhatsApp.'; since = ago(f.opened);
  } else if (onSite(f.challenger) !== onSite(f.defender)) {
    w = onSite(f.challenger) ? f.challenger : f.defender; since = ago(f.opened);
    b = to(w, `agree a time with ${first(other(w))} on WhatsApp`); t = `Then put it in on ${w === me ? 'your' : 'their'} ladder page; ${first(other(w))} isn’t on the site.`;
  } else {
    w = f.defender; since = ago(f.opened);
    b = to(w, 'offer times');
  }
  const unopened = w && w !== me && onSite(w) && !opened(w);
  if (unopened) { tags.push({ t: 'Hasn’t opened their page', k: 'due' }); t = t || `${first(w)} hasn’t opened their ladder page yet.`; }
  const ending = left !== null && left <= BOARD.ending;
  if (ending) tags.push({ t: left < 0 ? 'Overdue' : `Ends ${dm(deadline)}`, k: 'due' });
  [b, t] = overdue(b, t);
  if (w === me || mine && nobody) return row('you', b, t, null, { urgent: 4 + Math.max(left ?? 9, 0), since });
  if (nobody) return row('you', b, t, { kind: 'wa-both', msg: 'arrange', label: 'WhatsApp both' }, { urgent: 4 + Math.max(left ?? 9, 0), since });
  if (ending || since >= BOARD.wait) {
    if (!ending) tags.push({ t: `Waiting ${since} days`, k: 'due' });
    return row('you', b, t, unopened ? { kind: 'link', to: w, label: `Resend ${first(w)}’s link` } : { kind: 'wa-both', msg: 'arrange', label: 'WhatsApp both' }, { urgent: 4 + Math.max(left ?? 9, 0), since });
  }
  return row('player', b, t, unopened ? { kind: 'link', to: w, label: `Resend ${first(w)}’s link` } : null, { since });
}

function tracker(list, store, nm, today, when = iso => iso, o = {}) {
  const from = Ladder.addDays(today, -TRACK_DAYS), dm = Ladder.shortDay;
  const rows = [];
  for (const f of list) {
    if (f.outside) continue;
    const open = ['requested', 'finalising', 'approval', 'confirmed', 'rain'].includes(f.status);
    if (!open && (f.opened || '') < from) continue;
    const it = store.get(f.id) || {}, log = it.log || [];
    const find = re => log.find(l => re.test(l.what));
    const who = by => (by === 'director' ? 'Ladder Director' : by === 'site' ? 'the site' : nm(by));
    const step = (l, done, day) => (l ? { done: true, at: when(l.at), by: who(l.by) } : done ? { done: true, at: day || '', hand: true } : { done: false });
    const played = ['played', 'forfeit'].includes(f.status), booked = played || ['confirmed', 'rain'].includes(f.status);
    const agreed = booked || f.status === 'approval';
    const made = find(/^(challenged |opened a WhatsApp challenge)/);
    const steps = [
      made ? step(made) : { done: true, at: f.opened, hand: true },
      step(find(/^(challenged .*offering|offered )/), agreed),
      step(find(/^agreed /), agreed, f.confirmedOn),
      step(find(/^(approved the booking|booked )/), booked),
      step(played ? find(/^entered /) : null, played, f.matchDate),
    ];
    // How it ended, before being played.
    const e = it.ended, siteCut = find(/^cancelled: /);
    const end = e ? e.how : f.status === 'declined' ? 'declined' : f.status === 'cancelled' ? 'cancelled' : '';
    const when2 = (d, t) => `${dm(d)}${t ? ` ${t}` : ''}`;
    const waitOn = id => nm(id);
    let now;
    if (e) now = `${e.how === 'declined' ? 'Declined' : 'Withdrawn'} by ${nm(e.by)}${END_WHY[e.why] && e.why !== 'other' ? `: ${END_WHY[e.why]}` : ''}${e.note ? ` (“${e.note}”)` : ''}`;
    else if (end === 'declined') now = 'Declined (in the sheet)';
    else if (end === 'cancelled') now = siteCut ? 'Cancelled by the site: another challenge was booked' : 'Cancelled';
    else if (f.status === 'forfeit') now = f.winner ? `Forfeit: ${nm(f.winner)} won` : 'Forfeit';
    else if (played) now = `${f.winner ? `${nm(f.winner)} won ${f.score}` : `No result${f.score ? `: ${f.score}` : ''}`}${it.review && it.review.result ? (it.review.result.solo ? ' · for you to confirm' : ' · for you to check') : ''}`;
    else if (it.cancel && ['confirmed', 'approval'].includes(f.status)) now = `Cancelled by ${nm(it.cancel.by)}, for you to clear`;
    else if (it.report) now = it.report.agreed ? 'Result with you to approve' : `Result entered by ${nm(it.report.by)}, for ${waitOn(it.report.by === f.challenger ? f.defender : f.challenger)} to confirm`;
    else if (it.move) now = it.move.agreed ? `Move with you to approve: ${when2(it.move.agreed.date, it.move.agreed.time)}` : 'Being moved';
    else if (f.status === 'rain') now = 'Rained out: to be replayed';
    else if (f.status === 'confirmed') now = `Booked: ${when2(f.matchDate, f.time)}${it.review && it.review.booking && it.review.booking.how === 'whatsapp' ? ' · agreed on WhatsApp, for you to confirm' : it.review && (it.review.booking || it.review.move) ? ' · for you to check' : ''}`;
    else if (f.status === 'approval') now = `With you to approve: ${when2(f.matchDate, f.time)}`;
    else if (it.offers) now = `Waiting on ${waitOn(it.offers.by === f.challenger ? f.defender : f.challenger)} to pick a time`;
    else if (made && /^opened a WhatsApp/.test(made.what)) now = 'WhatsApp challenge: being arranged';
    else now = `Waiting on ${waitOn(f.defender)} to offer times`;
    const bd = board(f, it, nm, { today, ...o });
    rows.push({ id: f.id, row: f.row, challenger: nm(f.challenger), defender: nm(f.defender), ids: [f.challenger, f.defender], opened: f.opened, open, site: !!made, steps, end: end || undefined, endBy: e ? nm(e.by) : siteCut ? 'the site' : undefined, endAt: e ? when(e.at) : siteCut ? when(siteCut.at) : undefined, now,
      matchDate: f.matchDate || undefined, time: f.time || undefined, venue: f.venue || undefined, status: f.status, board: bd || undefined,
      format: f.format || undefined, winner: f.winner ? nm(f.winner) : undefined, score: f.score || undefined, balls: f.balls || undefined, placement: f.placement || undefined });
  }
  return rows.sort((a, b) => (b.open - a.open) || (b.opened || '').localeCompare(a.opened || '') || (+b.id || 0) - (+a.id || 0));
}

// The outside matches for the Challenges tab, as the tracker gives the challenges: those still to be played, and those
// played or taken off in the last 45 days.
function outsideRows(list, store, nm, today) {
  const from = Ladder.addDays(today, -TRACK_DAYS);
  return list.filter(f => f.outside && (scheduled(f) || f.status === 'approval' || (['played', 'cancelled'].includes(f.status) && f.matchDate >= from))).map(f => {
    const held = f.status === 'approval', open = held || scheduled(f), rp = (store.get(f.id) || {}).report;
    return {
      id: f.id, row: f.row, outside: true, type: f.kind, label: Ladder.MATCH_TYPES[f.kind].label, event: f.event || undefined, challenger: nm(f.challenger), defender: nm(f.defender),
      open, status: held ? 'approval' : open ? 'confirmed' : f.status, matchDate: f.matchDate || undefined, time: f.time || undefined, venue: f.venue || undefined,
      winner: f.winner ? nm(f.winner) : undefined, score: f.score || undefined, balls: f.balls || undefined, end: f.status === 'cancelled' ? 'cancelled' : undefined,
      now: held ? 'With you to approve' : f.status === 'cancelled' ? 'Removed' : !open ? (f.winner ? `${nm(f.winner)} won ${f.score}` : `No result${f.score ? `: ${f.score}` : ''}`) : rp ? `Result entered by ${nm(rp.by)}, for ${nm(rp.by === f.challenger ? f.defender : f.challenger)} to confirm` : 'Booked',
    };
  }).sort((a, b) => (b.open - a.open) || (a.open ? 1 : -1) * (a.matchDate || '').localeCompare(b.matchDate || ''));
}

module.exports = { eventBalls, OUTSIDE_TYPE, OUTSIDE_BACK, checkOutside, sameOutside, outsideRows, MOVE_WHY, END_WHY, CANCEL_WHY, cancelWhy, stageOf, heldFor, board, BOARD, tracker, TRACK_STEPS, mode, allowed, columns, fixtures, nextId, checkSlots, checkScore, checkNoResult, checkBalls, minutesOf, resultFrom, scheduled, shown, makeStore, checks, confirmChecks, FORMATS, BALLS, fullName };
