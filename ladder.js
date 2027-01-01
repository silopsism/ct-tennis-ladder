// The ladder engine. It reads the sheet's tabs (as rows of cells), replays every join, adjustment, injury
// drop and match in date order from an empty ladder, and returns what the site shows plus a list of
// checks for the Ladder Director. Nothing here stores positions: the ladder is always recalculated, so
// fixing a row in the sheet fixes everything after it.

(function (root) {
'use strict';

const DAY = 86400000;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);

const DEFAULTS = {
  ladderName: 'Cape Town Challengers Ladder',
  director: 'Fin Manjoo',
  directorWhatsApp: '27794782718',
  launchDate: '',
  placementsFrom: '', // newcomers who join from this date owe a placement match; blank means after the Launch Date
  challengeRange: 4,
  matchWindowDays: 10,
  rainWindowDays: 7,
  rematchCooldownDays: 28,
  openRequestsMax: 4, // challenges a player can have out at once while they're being arranged (Settings row "Open Requests Max")
  forfeitsInARow: 3,
  forfeitPenaltySpots: 5,
  injuryGraceDays: 14,
  holidayMaxDays: 14,
  holidayEveryMonths: 6,
  festiveFrom: '2026-12-19',
  festiveTo: '2027-01-03',
  homeClub: 'Claremont',
};

const MATCH_TYPES = {
  challenge: { label: 'Challenge', counts: true },
  placement: { label: 'Placement', counts: true },
  forfeit: { label: 'Forfeit', counts: true },
  league: { label: 'CT Singles League', counts: true, external: true },
  tsa: { label: 'TSA tournament', counts: true, external: true },
  clubchamps: { label: 'Club Champs', counts: true, external: true },
  clubladder: { label: 'Club ladder', counts: true, external: true },
  incomplete: { label: 'Incomplete', counts: false }, // play stopped: nobody moves, but the sets and games go into the stats
  friendly: { label: 'Friendly', counts: false },
};

// Unavailable (rules, Dec 2026): a player is only marked Unavailable while he's away for 7 days or more from that day
// (his return 7 or more days off, or no end date), whatever the reason. Away for less, he can challenge and be
// challenged as usual: only the days he's away can't be booked (openWeeks leaves them out). So a short event
// (a TSA tournament, say) doesn't make anyone unavailable.
const UNAVAILABLE_DAYS = 7;
// From this day the sheet checks go by these rules; challenges made before it are checked by the old ones (any
// freeze made a player unavailable, and unavailable players were skipped when counting the range).
const NEW_RULES_FROM = '2026-12-13';
// What a freeze reason allows. No unavailable player can challenge or be challenged. During an event freeze (rules
// section 6) the official event's own matches against other ladder players still count (section 7): those are
// outside matches, never challenges, so nothing here stops them (the Director confirmed this, 6 Dec 2026).
const FREEZES = {
  holiday: { label: 'Holiday', canIssue: false },
  festive: { label: 'Festive break', canIssue: false },
  injury: { label: 'Injury', canIssue: false, decays: true },
  illness: { label: 'Illness', canIssue: false, decays: true },
  league: { label: 'Singles League', canIssue: false },
  tsa: { label: 'TSA tournament', canIssue: false },
  clubchamps: { label: 'Club Champs', canIssue: false },
  other: { label: 'Unavailable', canIssue: false },
  // Off ladder: the Director takes a player off, quietly, for any reason. From the From date they're not on
  // the ladder (everyone below moves up one); on the To date they're back at the place they left. Their
  // history stays, and nothing is said in public.
  off: { label: 'Off the ladder', canIssue: false, off: true },
};

// A challenge's stages (the Fixtures tab's Status): Requested (a player has challenged; the other hasn't replied),
// Finalising (both agreed, sorting out the details), Confirmed, Rain (rained out, to be replayed), then Played,
// Cancelled, Declined (the player challenged turned it down, with no penalty) or Forfeit. The first two are still
// being arranged: they don't stop anyone being challenged.
// An old "Open" reads as Requested.
const OPEN_STATUSES = new Set(['requested', 'finalising', 'confirmed', 'rain']);
const ARRANGING = new Set(['requested', 'finalising']);

// ---------- cell helpers ----------

const key = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = v => String(v ?? '').trim();
const truthy = v => /^(y|yes|true|1|x|✓|✔|approved)$/i.test(clean(v));

function parseDate(v) {
  const s = clean(v);
  if (!s) return '';
  let m = s.match(/^Date\((\d{4}),(\d{1,2}),(\d{1,2})/); // gviz JSON style, month from 0
  if (m) return iso(+m[1], +m[2] + 1, +m[3]);
  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let [a, b, y] = [+m[1], +m[2], +m[3]];
    if (y < 100) y += 2000;
    return b > 12 ? iso(y, a, b) : iso(y, b, a); // South African day/month unless that can't be
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? '' : new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Turns a tab (array of rows, first row headers) into objects keyed by squashed header names.
// A number typed in a cell ("26", "34 km/h"), or null.
const numOrNull = v => { const m = String(v ?? '').match(/-?\d+(\.\d+)?/); return m ? Math.round(+m[0]) : null; };

function table(rows, required) {
  if (!rows || !rows.length) return [];
  const headers = rows[0].map(key);
  if (required && !headers.includes(required)) return []; // not the tab we asked for
  return rows.slice(1)
    .map((r, i) => {
      const o = { _row: i + 2 };
      headers.forEach((h, j) => { if (h) o[h] = clean(r[j]); });
      return o;
    })
    // An empty row can still hold an unticked checkbox (read as FALSE): that alone isn't data.
    .filter(o => Object.keys(o).some(k => k !== '_row' && o[k] && !/^false$/i.test(o[k])));
}

// The Fixtures tab: one row per match, from challenge to result. Returns the rows as the old Challenges and
// Matches tabs would have given them (keeping the Fixtures row numbers), or null when there's no Fixtures tab
// with any rows, so the old tabs are read instead.
//   A challenge: a ladder row (Type blank, Challenge, Placement or Forfeit) with an OpenedDate, or one that
//   hasn't been played yet (so a missing OpenedDate gets flagged).
//   A result: any row with a Winner. On a challenge row it's that challenge's result.
// Player 1 / Player 2 are the challenger and defender; outside matches (league, TSA, friendlies…) use them too.
const LADDER_TYPES = ['challenge', 'placement', 'forfeit'];
const OUTSIDE_SHOWN_DAYS = 14;
function splitFixtures(rows) {
  const fx = table(rows, 'winner');
  if (!fx.length) return null;
  const challenges = [], matches = [], stale = [], outside = [];
  for (const r of fx) {
    // Type "Test" (made by the players testing online challenges) or "Void" (the Director's "entered by mistake or a
    // test"): not part of the ladder at all.
    if (matchType(r.type) === 'test') continue;
    const p1 = r.player1challenger || r.challenger || r.player1 || '';
    const p2 = r.player2defender || r.defender || r.player2 || '';
    const date = r.matchdate || r.date || '';
    const ladder = LADDER_TYPES.includes(matchType(r.type));
    // No result: play was stopped and the Director let the score stand (Status "No result", or Type Incomplete
    // with no Winner). Nobody wins or moves; the score, from Player 1's side, still goes into the stats.
    const noResult = isNoResult(r.status) || (matchType(r.type) === 'incomplete' && !r.winner);
    const isChallenge = ladder && (r.openeddate || r.opened || r.issued || !r.winner);
    if (isChallenge) {
      challenges.push({ _row: r._row, id: r.id || '', openeddate: r.openeddate || r.opened || r.issued || '', challenger: p1, defender: p2,
        status: r.status || '', matchdate: date, time: r.time || '', venue: r.venue || '', raindate: r.raindate || '', format: r.format || '',
        confirmedon: r.confirmedon || r.confirmed || '' });
    }
    // A result typed in by hand, leaving Status as it was before the match (Confirmed and so on). The site already
    // counts it as played; the Checks tab asks for the Status to be set to Played so the sheet says so too.
    if (r.winner && /request|final|confirm|accept|booked|agreed|approv|rain/.test(clean(r.status).toLowerCase())) stale.push({ row: r._row, p1, p2, status: clean(r.status), date });
    if (noResult ? r.score : r.winner) {
      matches.push({ _row: r._row, id: r.id || `R${r._row}`, status: r.status || '', _sameRow: !!isChallenge, noResult, date, player1: p1, player2: p2, winner: noResult ? '' : r.winner, score: r.score || '',
        type: r.type || '', event: r.event || '', jump: r.jump || '', notes: r.notes || '', time: r.time || '', venue: r.venue || '',
        tempc: r.tempc || r.temp || r.temperature || '', windkmh: r.windkmh || r.wind || '' });
    } else if ((MATCH_TYPES[matchType(r.type)] || {}).external && date && !noResult && !/played|done|complete|cancel|void|drop|declin|forfeit|walk|rain|approv/.test(clean(r.status).toLowerCase())) {
      // An outside match (league, TSA, club champs, club ladder) with a day and no result yet: not a challenge, so it
      // stays out of them (the weekly limits, what's pending…) and only shows on Fixtures. One a player added waits for
      // the Director first (Awaiting approval), and isn't public until then.
      outside.push({ id: r.id || `R${r._row}`, row: r._row, type: matchType(r.type), p1, p2, date, time: r.time || '', venue: r.venue || '', event: r.event || '' });
    }
  }
  return { challenges, matches, stale, outside };
}

// A Status saying the match ended with no result: "No result", "Drawn", "Incomplete", "Abandoned", "Unfinished".
// ("Withdrawn" has "draw" in it, so draw only counts on its own.)
function isNoResult(v) {
  return /noresult|^drawn?$|incomplete|abandon|unfinished/.test(clean(v).toLowerCase().replace(/[^a-z]/g, ''));
}

function matchType(v) {
  const s = clean(v).toLowerCase();
  if (!s) return 'challenge';
  if (/^(test|void)/.test(s)) return 'test'; // Void: entered by mistake, counts for nothing (as a Test row)
  if (/friend|practi|social/.test(s)) return 'friendly';
  if (/incomplete|rain|abandon|no ?result/.test(s)) return 'incomplete';
  if (/forfeit|walk ?over|w\/o|default/.test(s)) return 'forfeit';
  if (/place/.test(s)) return 'placement';
  if (/club ?ladder|internal/.test(s)) return 'clubladder';
  if (/champ/.test(s)) return 'clubchamps';
  if (/league/.test(s)) return 'league';
  if (/tsa|master|open|tournament/.test(s)) return 'tsa';
  return 'challenge';
}

function freezeReason(v) {
  const s = clean(v).toLowerCase();
  if (/off ?(the )?ladder|suspend|inactive|hidden|hide|remove|withdraw/.test(s)) return 'off';
  if (/festive|christmas|xmas/.test(s)) return 'festive';
  if (/holiday|leave|travel|away/.test(s)) return 'holiday';
  if (/injur/.test(s)) return 'injury';
  if (/ill|sick/.test(s)) return 'illness';
  if (/league/.test(s)) return 'league';
  if (/champ/.test(s)) return 'clubchamps';
  if (/tsa|master|tournament|open/.test(s)) return 'tsa';
  return 'other';
}

// "6-4 3-6 10-7", "7-6(5) 6-2", "6-4 2-1 ret". Read from either player's side: whoever won more sets is the winner.
// Not for a retirement: the winner may have been behind, so it's read as written, the winner's games first.
function parseScore(score) {
  const sets = [];
  for (const m of clean(score).replace(/\(\d+\)/g, '').matchAll(/(\d+)\s*[-–:\/]\s*(\d+)/g)) sets.push([+m[1], +m[2]]);
  if (!sets.length) return null;
  const won = sets.filter(([a, b]) => a > b).length, lost = sets.filter(([a, b]) => b > a).length;
  const retired = /ret|inj/i.test(score);
  const flip = !retired && lost > won;
  const s = flip ? sets.map(([a, b]) => [b, a]) : sets;
  // A match tiebreak (10 points by two) can only be the deciding set: the 3rd of three, or the 5th of a best of five.
  const isTb = ([a, b], i) => Math.max(a, b) >= 10 && Math.abs(a - b) >= 2 && (s.length === 3 || s.length === 5) && i === s.length - 1;
  // tbW/tbL: tiebreaks in a set (7-6, or 5-4 in a 4-game short third set); mtbW/mtbL: the match tiebreak.
  const out = { sets: s, setsW: 0, setsL: 0, gamesW: 0, gamesL: 0, tbW: 0, tbL: 0, mtbW: 0, mtbL: 0, mtb: -1, retired, flipped: flip };
  s.forEach((set, i) => {
    const [a, b] = set, hi = Math.max(a, b), lo = Math.min(a, b);
    // A match tiebreak isn't a set: it counts as one game, to whoever won it, and its points aren't games.
    if (isTb(set, i)) {
      out.mtb = i;
      if (a > b) { out.mtbW++; out.gamesW++; } else { out.mtbL++; out.gamesL++; }
      return;
    }
    if (a > b) out.setsW++; else if (b > a) out.setsL++;
    out.gamesW += a; out.gamesL += b;
    if ((hi === 7 && lo === 6) || (i === 2 && s.length === 3 && hi === 5 && lo === 4)) { if (a > b) out.tbW++; else out.tbL++; }
  });
  out.text = s.map(([a, b], i) => (isTb([a, b], i) ? `[${a}-${b}]` : `${a}-${b}`)).join(' ') + (out.retired ? ' ret.' : '');
  return out;
}

// Whether a set was played to the end: 6 games with a 2-game lead, or 7 (7-5, 7-6). As the third set, also a
// match tiebreak (10 points by two) or a 4-game short set (4 by two, or 5-4 after the tiebreak at 4-4). A set
// stopped part-way isn't.
function setDone([a, b], i) {
  const hi = Math.max(a, b), lead = Math.abs(a - b);
  if (hi >= 6 && (lead >= 2 || hi === 7)) return true;
  return i === 2 && ((hi >= 10 && lead >= 2) || (hi === 4 && lead >= 2) || (hi === 5 && Math.min(a, b) === 4));
}

// ---------- a retirement in an outside match ----------
// Rules, section 7 (from RETIRE_RULES_FROM): when the higher-ranked player retires from an outside match, how far the
// winner goes up is his choice, from what the score allows:
//   'ahead'  (a set was finished and he was winning): the full jump, or 5 to 8 places.
//   'behind' (anything else: losing, level, or no set finished): 4 places, or stay where he is.
// Winning is more finished sets; level on those, a lead of two games in the set being played. No jump goes past the
// player he beat. Fixtures' Jump column has the choice: Full, 5 to 8, 4 or Stay. Until it's made, nobody moves.
const RETIRE_RULES_FROM = '2027-01-01';
// score: from parseScore, the winner's games first. gap: how many places above him the other player was.
// { rule, options: [{ v, places }] }; a single option is no choice. Null when it's no retirement, or not from below.
function retireJump(score, gap) {
  if (!score || !score.retired || !(gap > 0)) return null;
  let won = 0, lost = 0, lead = 0;
  score.sets.forEach((st, i) => { if (!setDone(st, i)) lead = st[0] - st[1]; else if (st[0] > st[1]) won++; else lost++; });
  const ahead = won + lost > 0 && (won > lost || (won === lost && lead >= 2));
  if (!ahead) return { rule: 'behind', options: [{ v: '4', places: Math.min(4, gap) }, { v: 'Stay', places: 0 }] };
  return { rule: 'ahead', options: [{ v: 'Full', places: gap }, ...[8, 7, 6, 5].filter(n => n < gap).map(n => ({ v: String(n), places: n }))] };
}
// The choice as typed or picked, in places; null when there's none yet, or it isn't one the score allows.
function jumpPlaces(j, choice, gap) {
  const t = clean(choice).toLowerCase();
  if (j.options.length === 1) return j.options[0].places;
  if (!t) return null;
  const v = /^full/.test(t) ? 'full' : /^(stay|0|none|no)/.test(t) ? 'stay' : (t.match(/\d+/) || [''])[0];
  const o = j.options.find(x => x.v.toLowerCase() === v);
  if (o) return o.places;
  if (j.rule === 'ahead' && +v >= 5 && +v <= 8) return Math.min(+v, gap);
  return null;
}

// ---------- names ----------

function slug(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// First name and surname initial; where two players would share it, more of the surname until they don't.
function displayNames(players) {
  const out = new Map();
  const want = p => p.displayOverride || '';
  const fixed = players.filter(want);
  fixed.forEach(p => out.set(p.id, p.displayOverride));
  let pool = players.filter(p => !want(p));
  for (let n = 1; pool.length && n <= 30; n++) {
    const label = p => {
      if (!p.last) return p.first;
      // "van Wyk" → "van W.": lower-case particles stay whole, the surname proper is shortened.
      const words = p.last.split(/\s+/);
      const core = words.pop();
      const lead = words.length && words.every(w => w === w.toLowerCase()) ? words.join(' ') + ' ' : '';
      const rest = lead ? core : p.last;
      return `${p.first} ${lead}${rest.slice(0, n)}${rest.length > n ? '.' : ''}`;
    };
    const counts = new Map();
    pool.forEach(p => counts.set(label(p).toLowerCase(), (counts.get(label(p).toLowerCase()) || 0) + 1));
    fixed.forEach(p => counts.set(p.displayOverride.toLowerCase(), (counts.get(p.displayOverride.toLowerCase()) || 0) + 1));
    const next = [];
    for (const p of pool) {
      if (counts.get(label(p).toLowerCase()) === 1 || n === 30 || n >= p.last.length) out.set(p.id, label(p)); // unique, or nothing left to add
      else next.push(p);
    }
    pool = next;
  }
  // Exact twins (same first and last name) get a number.
  const seen = new Map();
  for (const [id, name] of out) {
    const k = name.toLowerCase();
    seen.set(k, (seen.get(k) || 0) + 1);
    if (seen.get(k) > 1) out.set(id, `${name} (${seen.get(k)})`);
  }
  return out;
}

function division(birthYear, year) {
  const y = parseInt(birthYear, 10);
  if (!y || y < 1900) return '';
  const age = year - y; // age reached during the year, as TSA age groups work
  if (age >= 65) return '65+';
  if (age >= 55) return '55+';
  if (age >= 45) return '45+';
  if (age >= 35) return '35+';
  return 'Open';
}

// A short date for the Director's checks: 2026-12-07 → 7 Dec.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = iso => /^\d{4}-\d\d-\d\d$/.test(iso || '') ? `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}` : String(iso || '');

// ---------- the build ----------

function build(tabs, today, opts = {}) {
  const warnings = [];
  // A check for the Director's Checks tab: who it's about (a player, a pair, or a part of the sheet), what's wrong
  // in a sentence, and what to do about it (fix), with the sheet row it's on (where).
  const warn = (date, text, where, x = {}) => warnings.push({ date: date || '', text, where: where || '', ...x });
  const ALLOW = 'or clear this if you allowed it.';

  // Settings
  const settings = { ...DEFAULTS };
  for (const r of table(tabs.Settings, 'setting')) {
    const k = Object.keys(DEFAULTS).find(d => key(d) === key(r.setting));
    if (!k) continue;
    const v = r.value;
    if (typeof DEFAULTS[k] === 'number') { if (v !== '' && !Number.isNaN(+v)) settings[k] = +v; }
    else if (/date|from|to$/i.test(k)) settings[k] = parseDate(v) || DEFAULTS[k];
    else settings[k] = v;
  }

  // Players
  const players = new Map();
  const lookup = new Map();
  for (const r of table(tabs.Players, 'firstname')) {
    const first = r.firstname, last = r.lastname || r.surname || '';
    if (!first) continue;
    const id = r.id || `${first} ${last}`.trim();
    if (players.has(id)) { warn('', 'Two players have this ID.', `Players row ${r._row}`, { who: `ID “${id}”`, fix: 'Give each player their own ID.' }); continue; }
    const p = {
      id, first, last,
      displayOverride: r.displayname || '',
      club: r.club || '',
      member: r.member ? truthy(r.member) : /claremont/i.test(r.club || ''),
      birthYear: r.birthyear || '',
      joined: parseDate(r.joined), // blank: worked out below, once the matches are read
      entry: parseInt(r.entryposition, 10) || 0,
      range: parseInt(r.challengerange, 10) || 0, // set by the Director for a few players (e.g. 1): blank is the usual range
      passUntil: parseDate(r.visitorpassuntil || r.passuntil),
      phone: r.phone || r.mobile || r.cell || '', // private: only for the Director's WhatsApp buttons, never sent to the site
      invitedRaw: r.invitedby || '', // who sent him the site's invite link, as the Director wrote it (resolved below)
      row: r._row,
    };
    players.set(id, p);
    lookup.set(id.toLowerCase(), id);
    lookup.set(`${first} ${last}`.toLowerCase().replace(/\s+/g, ' '), id);
  }
  const full = id => { const p = players.get(id); return p ? `${p.first} ${p.last}`.trim() : String(id || ''); };
  const names = displayNames([...players.values()]);
  for (const p of players.values()) {
    p.name = names.get(p.id);
    p.key = slug(p.name);
    lookup.set(p.name.toLowerCase(), lookup.get(p.name.toLowerCase()) || p.id);
  }
  const resolve = (ref, where, date) => {
    const s = clean(ref);
    if (!s) return null;
    const id = lookup.get(s.toLowerCase().replace(/\s+/g, ' '));
    if (!id) warn(date, `Unknown player “${s}”: that name isn’t on the Players tab.`, where, { who: s, fix: 'Check the spelling, or add them to the Players tab.' });
    return id || null;
  };
  // Invited By: the player whose invite link brought him (Join page → Join Requests → Add to the ladder).
  for (const p of players.values()) {
    const id = p.invitedRaw ? resolve(p.invitedRaw, `Players row ${p.row} (Invited By)`) : null;
    p.invitedBy = id && id !== p.id ? id : '';
  }

  // Freezes (only approved ones change anything; the rest are listed as requests)
  const freezes = [];
  for (const r of table(tabs.Freezes, 'player')) {
    const id = resolve(r.player, `Freezes row ${r._row}`);
    if (!id) continue;
    const f = {
      id, reason: freezeReason(r.reason), from: parseDate(r.from), to: parseDate(r.to),
      approved: truthy(r.approved), row: r._row,
    };
    // The festive break is optional: a player who takes it gets a Festive row, and blank dates mean the
    // whole break (Settings: Festive From / Festive To). Everyone else keeps playing.
    if (f.reason === 'festive') {
      f.from = f.from || settings.festiveFrom;
      f.to = f.to || settings.festiveTo;
      if (f.from < settings.festiveFrom || f.to > settings.festiveTo) warn(f.from, `Festive freeze runs outside the festive break (${dm(settings.festiveFrom)} to ${dm(settings.festiveTo)}).`, `Freezes row ${r._row}`, { who: full(id), fix: `Fit it inside the break, ${ALLOW}` });
    }
    if (!f.from) { warn('', 'Freeze has no From date.', `Freezes row ${r._row}`, { who: full(id), fix: 'Add the day it starts.' }); continue; }
    if (f.to && f.to < f.from) warn(f.from, 'Freeze ends before it starts.', `Freezes row ${r._row}`, { who: full(id), fix: 'Check its From and To dates.' });
    freezes.push(f);
  }
  // Off-ladder rows aren't freezes on the ladder: the player is taken off it instead (see 'off' below).
  const frozenOn = (id, date) => freezes.find(f => f.approved && !FREEZES[f.reason].off && f.id === id && f.from <= date && (!f.to || f.to >= date));
  // The day he's back from the freeze he's on at `date` (back-to-back freezes run on): '' if it has no end.
  const backOn = (id, date) => {
    let f = frozenOn(id, date);
    for (let i = 0; f && i < 20; i++) {
      if (!f.to) return '';
      const next = frozenOn(id, addDays(f.to, 1));
      if (!next) return addDays(f.to, 1);
      f = next;
    }
    return '';
  };
  // Unavailable on `date`: away that day, and for 7 days or more from it.
  const unavailableOn = (id, date) => {
    if (!frozenOn(id, date)) return false;
    const back = backOn(id, date);
    return !back || daysBetween(date, back) >= UNAVAILABLE_DAYS;
  };
  // For the sheet checks: as the rules stood on that day (before NEW_RULES_FROM, any freeze).
  const unavailableThen = (id, date) => (date < NEW_RULES_FROM ? !!frozenOn(id, date) : unavailableOn(id, date));
  const offs = freezes.filter(f => f.approved && FREEZES[f.reason].off);

  // Holiday allowance: 14 days, once every 6 months (the festive break doesn't count).
  const holidays = freezes.filter(f => f.approved && f.reason === 'holiday').sort((a, b) => a.from.localeCompare(b.from));
  holidays.forEach((f, i) => {
    const name = full(f.id);
    const end = f.to || today;
    if (daysBetween(f.from, end) + 1 > settings.holidayMaxDays) warn(f.from, `Holiday freeze of ${daysBetween(f.from, end) + 1} days. The allowance is ${settings.holidayMaxDays}.`, `Freezes row ${f.row}`, { who: name, fix: `Shorten it, ${ALLOW}` });
    const prev = holidays.slice(0, i).filter(h => h.id === f.id).pop();
    if (prev) {
      const back = new Date(Date.parse(f.from + 'T00:00:00Z'));
      back.setUTCMonth(back.getUTCMonth() - settings.holidayEveryMonths);
      if (prev.from > back.toISOString().slice(0, 10)) warn(f.from, `Second holiday freeze within ${settings.holidayEveryMonths} months (the last one started ${dm(prev.from)}).`, `Freezes row ${f.row}`, { who: name, fix: `Remove one, ${ALLOW}` });
    }
  });

  // Since Dec 2026 one Fixtures tab holds what were two (Challenges and Matches). Split back into those two
  // shapes here, so the rules below read them as before. Without a Fixtures tab, the old two are read.
  const fx = splitFixtures(tabs.Fixtures);
  const CT = fx ? 'Fixtures' : 'Challenges', MT = fx ? 'Fixtures' : 'Matches';
  for (const r of fx ? fx.stale : []) warn(parseDate(r.date), `Has a winner, but its Status still says ${r.status}.`, `Fixtures row ${r.row}`, { who: `${r.p1} v ${r.p2}`, fix: 'Change the Status to Played.' });

  // Challenges (fixtures)
  const challenges = [];
  for (const r of fx ? fx.challenges : table(tabs.Challenges, 'challenger')) {
    const where = `${CT} row ${r._row}`;
    const issued = parseDate(r.openeddate || r.opened || r.issued); // "OpenedDate" (called "Issued" until Dec 2026)
    const c = {
      id: r.id || `C${r._row}`, issued,
      challenger: resolve(r.challenger, where, issued), defender: resolve(r.defender, where, issued),
      status: (clean(r.status).toLowerCase() || 'requested').replace(/[^a-z]/g, ''),
      matchDate: parseDate(r.matchdate), time: r.time || '', venue: r.venue || '',
      rainDate: parseDate(r.raindate), format: r.format || '', row: r._row,
      confirmedOn: parseDate(r.confirmedon), // the day a date and time were agreed (Confirmed On)
    };
    if (!c.challenger || !c.defender) continue;
    if (!issued) { warn('', 'Challenge has no OpenedDate.', where, { who: `${clean(r.challenger)} v ${clean(r.defender)}`, fix: 'Add the day it was made.' }); continue; }
    if (c.status === 'played' || c.status === 'done' || c.status === 'complete') c.status = 'played';
    if (/cancel|void|drop/.test(c.status)) c.status = 'cancelled';
    if (/declin/.test(c.status)) c.status = 'declined';
    if (/forfeit|walk/.test(c.status)) c.status = 'forfeit';
    if (/confirm|accept|booked|agreed/.test(c.status)) c.status = 'confirmed';
    if (/rain/.test(c.status)) c.status = 'rain';
    if (isNoResult(c.status)) { c.status = 'played'; c.noResult = true; } // over, with no result: see splitFixtures
    if (/final/.test(c.status)) c.status = 'finalising'; // Finalising or Finalizing
    if (/approv/.test(c.status)) { c.status = 'finalising'; c.agreed = true; } // Awaiting approval: a time agreed on the site, not approved yet (it holds its week)
    if (!['requested', 'finalising', 'confirmed', 'rain', 'played', 'cancelled', 'declined', 'forfeit'].includes(c.status)) c.status = 'requested'; // Requested, Open, anything else
    // Rained out: the replay window runs from the day it was rained out, which is its Match Date (an old
    // Challenges tab could give a separate Rain Date).
    const rainedOn = c.rainDate || c.matchDate;
    c.deadline = c.status === 'rain' && rainedOn ? addDays(rainedOn, settings.rainWindowDays) : addDays(issued, settings.matchWindowDays);
    challenges.push(c);
  }
  const challengeById = new Map(challenges.map(c => [c.id.toLowerCase(), c]));
  const challengeByRow = new Map(challenges.map(c => [c.row, c]));

  // Outside matches still to be played, between two players on the ladder. One with a name that isn't is nobody's
  // mistake (a league match against someone else), so it isn't flagged.
  const known = v => lookup.get(clean(v).toLowerCase().replace(/\s+/g, ' ')) || null;
  const outside = (fx ? fx.outside : []).map(r => ({ id: r.id, row: r.row, type: r.type, a: known(r.p1), b: known(r.p2), matchDate: parseDate(r.date), time: r.time, venue: r.venue, event: r.event }))
    .filter(r => r.a && r.b && r.a !== r.b && r.matchDate);

  // Matches
  const matches = [];
  for (const r of fx ? fx.matches : table(tabs.Matches, 'winner')) {
    const where = `${MT} row ${r._row}`;
    const date = parseDate(r.date);
    if (!date) { warn('', 'Match has no date.', where, { who: `${clean(r.player1)} v ${clean(r.player2)}`, fix: 'Add its Match Date.' }); continue; }
    const a = resolve(r.player1, where, date), b = resolve(r.player2, where, date), w = r.noResult ? a : resolve(r.winner, where, date);
    if (!a || !b || !w) continue;
    if (a === b) { warn(date, 'Has the same player on both sides.', where, { who: full(a), fix: 'Fix one of the names.' }); continue; }
    if (w !== a && w !== b) { warn(date, `The Winner, ${full(w)}, isn’t one of the two players.`, where, { who: `${full(a)} v ${full(b)}`, fix: 'Fix the Winner.' }); continue; }
    const type = r.noResult ? 'incomplete' : matchType(r.type);
    if (type === 'test') continue;
    // An outside match only counts once it has started on court (rules, section 7): a walkover or withdrawal before it
    // changes nothing here. One that was started and stopped has a score.
    if (MATCH_TYPES[type].external && !parseScore(r.score) && /forfeit|walk|withdr|w\/?o\b|default/i.test(`${clean(r.status)} ${clean(r.score)}`)) {
      warn(date, `A walkover in an outside event (${r.event || MATCH_TYPES[type].label}) doesn’t count for the ladder, so it’s left out.`, where, { who: `${full(a)} v ${full(b)}`, fix: 'Delete the row. If they did start playing, type the score.' });
      continue;
    }
    const m = {
      id: r.id || '', row: r._row, date, w, l: w === a ? b : a, type, counts: MATCH_TYPES[type].counts,
      score: parseScore(r.score), scoreRaw: r.score || '', jumpRaw: r.jump || '', event: r.event || '', time: r.time || '', venue: r.venue || '',
      temp: numOrNull(r.tempc), wind: numOrNull(r.windkmh), // the weather it was played in, once the site has filled it in
      challenge: r._sameRow ? challengeByRow.get(r._row) || null : r.challenge ? challengeById.get(r.challenge.toLowerCase()) || null : null,
    };
    // No result: no winner. w and l are just its two sides, the one whose games the score lists first on top.
    if (r.noResult) { m.drawn = true; if (m.score && m.score.flipped) [m.w, m.l] = [m.l, m.w]; }
    if (r.challenge && !m.challenge) warn(date, `Refers to challenge “${r.challenge}”, which isn’t in the Challenges tab.`, where, { who: `${full(a)} v ${full(b)}`, fix: 'Fix the challenge ID.' });
    if (type !== 'forfeit' && type !== 'incomplete' && m.counts && !m.score) warn(date, 'Counts for the ladder, but its score can’t be read.', where, { who: `${full(a)} v ${full(b)}`, fix: 'Type the score in sets, like 6-4 3-6 10-7.' });
    matches.push(m);
  }

  // A challenge-type match with no Challenge ID belongs to the open challenge between the same two players.
  const used = new Set(matches.map(m => m.challenge).filter(Boolean));
  for (const m of matches.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    if (m.challenge || !['challenge', 'placement', 'forfeit'].includes(m.type)) continue;
    const c = challenges.find(c => !used.has(c) && !['cancelled', 'declined'].includes(c.status) && c.issued <= m.date && daysBetween(c.issued, m.date) <= 45 &&
      [c.challenger, c.defender].sort().join('|') === [m.w, m.l].sort().join('|'));
    if (c) { m.challenge = c; used.add(c); }
  }

  // Adjustments by the Ladder Director
  const adjustments = [];
  for (const r of table(tabs.Adjustments, 'action')) {
    const where = `Adjustments row ${r._row}`;
    const date = parseDate(r.date);
    const id = resolve(r.player, where, date);
    if (!date || !id) continue;
    const a = clean(r.action).toLowerCase();
    const kind = /leave|remove|withdraw/.test(a) ? 'leave' : /move|place|rejoin|set/.test(a) ? 'move' : /drop|penal/.test(a) ? 'drop' : 'note';
    adjustments.push({ date, id, kind, spots: parseInt(r.spots, 10) || 0, reason: r.reason || '', action: r.action, row: r._row });
  }

  // A player with no Joined date. Up to the Launch Date they're the founding roster and join on it. After it
  // they're a newcomer: they join the day the site first saw them (opts.firstSeen, which the server remembers),
  // or on their first challenge, match or adjustment if that's earlier, so nothing they did comes before it.
  // Without that memory (tests, the sample data), the Launch Date as before.
  for (const p of players.values()) {
    if (p.joined) continue;
    const active = [
      ...challenges.filter(c => c.challenger === p.id || c.defender === p.id).map(c => c.issued || c.matchDate),
      ...matches.filter(m => m.w === p.id || m.l === p.id).map(m => m.date),
      ...adjustments.filter(a => a.id === p.id).map(a => a.date),
    ].filter(Boolean).sort()[0] || '';
    const launch = settings.launchDate || '';
    const seen = launch && today > launch && opts.firstSeen ? opts.firstSeen(p.id, active, launch) : '';
    p.joined = seen ? [seen, active].filter(Boolean).sort()[0] : launch;
    if (!p.joined) warn('', 'Has no Joined date.', `Players row ${p.row}`, { who: full(p.id), fix: 'Fill it in on the Players tab.' });
    else if (seen && seen !== launch) warn('', `Has no Joined date, so counts as joining on ${dm(p.joined)}.`, `Players row ${p.row}`, { who: full(p.id), fix: 'Fill it in to be sure.' });
  }
  // Someone's Joined date and Entry Position as they were before an edit (opts.placed, from placementChanges):
  // to see what the ladder would be without the edit.
  for (const [id, v] of Object.entries(opts.placed || {})) {
    const p = players.get(id);
    if (p) { p.joined = v.joined; p.entry = v.entry; }
  }

  // Entry Positions that don't add up. Each is used once, on that player's Joined date: the same position on
  // different days is fine. On one day, two players at the same position leave their order to the order of the
  // rows. And the founders' positions are the starting order, so they should run 1, 2, 3… with none missed: a gap
  // usually means someone's position was changed after the fact.
  const byDay = new Map();
  for (const p of players.values()) {
    if (!p.joined || !p.entry) continue;
    const k = `${p.joined}|${p.entry}`;
    byDay.set(k, [...(byDay.get(k) || []), p]);
  }
  for (const list of byDay.values()) {
    if (list.length < 2) continue;
    const who = list.map(p => `${p.first} ${p.last}`), { joined, entry } = list[0];
    warn(joined, `${who.slice(0, -1).join(', ')} and ${who.at(-1)} all have it, joining ${dm(joined)}. Only one can.`,
      `Players rows ${list.map(p => p.row).join(', ')}`, { who: `Entry Position ${entry}`, fix: 'Give each their own.' });
  }
  const launchDay = settings.launchDate || '';
  const starting = new Set([...players.values()].filter(p => p.joined === launchDay && p.entry).map(p => p.entry));
  const missed = [];
  for (let i = 1; i <= Math.max(0, ...starting); i++) if (!starting.has(i)) missed.push(i);
  if (launchDay && missed.length) {
    const gap = missed.length > 6 ? `${missed.slice(0, 6).join(', ')} and ${missed.length - 6} more` : missed.length > 1 ? `${missed.slice(0, -1).join(', ')} or ${missed.at(-1)}` : missed[0];
    warn(launchDay, `Nobody has Entry Position ${gap}, so the founders’ starting places skip ${missed.length > 1 ? 'numbers' : 'a number'}.`, 'Players tab',
      { who: 'Starting order', fix: missed.length > 1 ? 'Fill the gaps, or move everyone below up.' : `Give someone ${missed[0]}, or move everyone below up one.` });
  }

  // ---------- replay ----------

  const events = [];
  for (const p of players.values()) if (p.joined) events.push({ date: p.joined, order: 0, sub: p.entry || 1e6, kind: 'join', p });
  // Move rows on the same date are one event, applied together (see 'moves' below).
  const moveDays = new Map();
  for (const a of adjustments) {
    if (a.kind !== 'move') { events.push({ date: a.date, order: 1, sub: a.row, kind: a.kind, a }); continue; }
    if (!moveDays.has(a.date)) { const e = { date: a.date, order: 1, sub: a.row, kind: 'moves', list: [] }; moveDays.set(a.date, e); events.push(e); }
    moveDays.get(a.date).list.push(a);
  }
  for (const f of freezes.filter(f => f.approved && FREEZES[f.reason].decays)) {
    // Injury decay (rules, section 6): nothing for the first 2 weeks, then 2 places a fortnight at 4, 6, 8 and
    // 10 weeks (8 in all), then 1 more a fortnight until fit.
    const end = f.to && f.to < today ? f.to : today;
    for (let k = 1; ; k++) {
      const d = addDays(f.from, settings.injuryGraceDays * k);
      if (d > end) break;
      const spots = k <= 1 ? 0 : k <= 5 ? 2 : 1;
      if (spots) events.push({ date: d, order: 2, sub: f.row, kind: 'decay', f, spots, weeks: settings.injuryGraceDays * k / 7 });
    }
  }
  // Off ladder: off at the start of the From day; back at the start of the To day, before that day's Move
  // rows, so a Move to on the return day still decides where they go.
  for (const f of offs) {
    events.push({ date: f.from, order: 0.5, sub: f.row, kind: 'off', f });
    if (f.to) events.push({ date: f.to, order: 0.6, sub: f.row, kind: 'back', f });
  }
  for (const c of challenges) events.push({ date: c.issued, order: 4, sub: c.row, kind: 'issue', c }); // after that day's results
  for (const m of matches) events.push({ date: m.date, order: 3, sub: m.row, kind: 'match', m });
  for (const e of events) if (e.kind === 'match' && e.date > today) warn(e.date, `Dated ${dm(e.date)}, in the future, so it’s left out for now.`, `${MT} row ${e.m.row}`, { who: `${full(e.m.w)} v ${full(e.m.l)}`, fix: 'Check the date.' });
  events.sort((x, y) => x.date.localeCompare(y.date) || x.order - y.order || x.sub - y.sub);
  events.splice(0, events.length, ...events.filter(e => e.date <= today)); // later rows wait until their day

  const ladder = [];
  const rankOf = id => { const i = ladder.indexOf(id); return i < 0 ? 0 : i + 1; };
  const history = new Map([...players.keys()].map(id => [id, []]));
  // A quiet correction of where someone went in, or a placement win, is where his "started" and "best" count
  // from: the day it happened. His rank history itself is never cut, so the day he joined stays his first.
  const restart = new Map();
  const record = new Map([...players.keys()].map(id => [id, []]));
  const movements = [];
  const forfeitRun = new Map();
  const lastMet = new Map(); // "a|b" → date of last counted match or challenge between them
  const pair = (a, b) => [a, b].sort().join('|');
  const placementUsed = new Set();
  const offAt = new Map(); // player taken off the ladder → the place they left, for their return
  const nm = id => players.get(id).name;
  // Title Shot (rules): consecutive ladder wins, reset by a loss or by dropping from #2 to below it.
  const titleRun = new Map();
  let second = null;
  // Who owes a placement match: newcomers joining from Placements From (blank: after the Launch Date).
  // Before that (e.g. a December head start) the Director slots late entries in with Entry Position instead.
  const needsPlacement = id => {
    const j = players.get(id).joined;
    if (!j) return false;
    return settings.placementsFrom ? j >= settings.placementsFrom : !!settings.launchDate && j > settings.launchDate;
  };

  const snapshot = date => {
    ladder.forEach((id, i) => {
      const h = history.get(id);
      if (!h.length || h[h.length - 1][1] !== i + 1) {
        if (h.length && h[h.length - 1][0] === date) h[h.length - 1][1] = i + 1; else h.push([date, i + 1]);
      }
    });
  };
  const moveDown = (id, spots) => {
    const i = ladder.indexOf(id);
    if (i < 0 || spots <= 0) return 0;
    const to = Math.min(ladder.length - 1, i + spots);
    ladder.splice(i, 1); ladder.splice(to, 0, id);
    return to - i;
  };
  // How far up a player may challenge: the N places directly above him (unavailable or not). Further only when
  // none of those N is available, and then no further than the nearest player above them who is (rules, Dec 2026).
  // The site goes by the week (canChallenge: free that week); the sheet check goes by the day the challenge was made.
  const inRange = (from, to, date) => {
    const own = players.get(ladder[from - 1]).range, theirs = players.get(ladder[to - 1]).range;
    if (own || theirs) return from - to <= Math.min(own || Infinity, theirs || Infinity);
    const R = settings.challengeRange;
    if (from - to <= R) return true;
    const free = i => !unavailableThen(ladder[i], date);
    if (date < NEW_RULES_FROM) { let n = 0; for (let i = from - 2; i >= to - 1; i--) if (free(i)) n++; return n <= R; }
    for (let i = from - 2; i >= from - 1 - R; i--) if (free(i)) return false;
    for (let i = from - 2 - R; i > to - 1; i--) if (free(i)) return false;
    return true;
  };

  for (const e of events) {
    const d = e.date;
    if (e.kind === 'join') {
      const p = e.p;
      if (ladder.includes(p.id)) continue;
      const at = p.entry ? Math.min(Math.max(p.entry - 1, 0), ladder.length) : ladder.length;
      ladder.splice(at, 0, p.id);
      if (settings.launchDate && p.joined > settings.launchDate) {
        movements.push({ date: d, kind: 'join', id: p.id, text: `joined at #${at + 1}` });
      }
    } else if (e.kind === 'off') {
      // Quietly: no movement line and nothing on the player's public record.
      const r = rankOf(e.f.id);
      if (r) { ladder.splice(r - 1, 1); offAt.set(e.f.id, r); }
    } else if (e.kind === 'back') {
      const at = offAt.get(e.f.id);
      if (at && !rankOf(e.f.id)) ladder.splice(Math.min(at - 1, ladder.length), 0, e.f.id);
      offAt.delete(e.f.id);
    } else if (e.kind === 'leave') {
      const r = rankOf(e.a.id);
      if (r) { ladder.splice(r - 1, 1); movements.push({ date: d, kind: 'leave', id: e.a.id, text: `left the ladder (was #${r})` }); }
      record.get(e.a.id).push({ date: d, kind: 'leave', text: e.a.reason || 'Left the ladder' });
    } else if (e.kind === 'moves') {
      // The Director's Move rows for one day are applied together, so a big reshuffle comes out exactly as
      // written: everyone moved is taken out, then put back in from the top down. Moving one player is the
      // same thing, with everyone in between sliding one place.
      const last = new Map();
      for (const a of e.list) {
        if (last.has(a.id)) warn(d, `Moved twice on ${dm(d)}. Only Adjustments row ${a.row} is used.`, `Adjustments row ${last.get(a.id).row}`, { who: full(a.id), fix: 'Delete the row that isn’t meant.' });
        last.set(a.id, a);
      }
      const list = [...last.values()].sort((x, y) => (x.spots || 1e6) - (y.spots || 1e6) || x.row - y.row);
      list.forEach((a, i) => {
        const twin = list[i - 1];
        if (twin && a.spots && twin.spots === a.spots) warn(d, `Both moved to #${a.spots} on ${dm(d)}.`, `Adjustments row ${a.row}`, { who: `${full(twin.id)} and ${full(a.id)}`, fix: 'Change one of them.' });
      });
      // Before Placements From (the December head start) a move is a quiet correction of where he went in: no
      // movement line, and his "started" and "best" count from the new place (his rank history and Joined date
      // stay as they were). Everyone in between still slides, as with any move.
      const quiet = !!settings.placementsFrom && d < settings.placementsFrom;
      for (const a of list) { const r = rankOf(a.id); if (r) ladder.splice(r - 1, 1); }
      for (const a of list) {
        const to = Math.min(Math.max((a.spots || ladder.length + 1) - 1, 0), ladder.length);
        ladder.splice(to, 0, a.id);
        if (quiet) {
          restart.set(a.id, d);
          const joined = movements.findLast(m => m.kind === 'join' && m.id === a.id);
          if (joined) joined.text = `joined at #${to + 1}`;
        } else movements.push({ date: d, kind: 'move', id: a.id, text: `placed at #${to + 1} by the Ladder Director${a.reason ? ` (${a.reason})` : ''}` });
      }
    } else if (e.kind === 'drop') {
      const moved = moveDown(e.a.id, e.a.spots);
      record.get(e.a.id).push({ date: d, kind: 'penalty', text: `${e.a.reason || 'Penalty'}: down ${moved} place${moved === 1 ? '' : 's'}` });
      movements.push({ date: d, kind: 'drop', id: e.a.id, text: `dropped ${moved} (${e.a.reason || 'penalty'})` });
    } else if (e.kind === 'note') {
      record.get(e.a.id).push({ date: d, kind: 'note', text: e.a.reason || e.a.action });
    } else if (e.kind === 'decay') {
      const moved = moveDown(e.f.id, e.spots);
      if (moved) {
        record.get(e.f.id).push({ date: d, kind: 'decay', text: `Injury break over ${e.weeks} weeks: down ${moved}` });
        movements.push({ date: d, kind: 'decay', id: e.f.id, text: `down ${moved} (injury break)` });
      }
    } else if (e.kind === 'issue') {
      const c = e.c, where = `${CT} row ${c.row}`;
      const cr = rankOf(c.challenger), dr = rankOf(c.defender);
      if (!cr || !dr) {
        const off = [c.challenger, c.defender].find(id => offAt.has(id));
        warn(d, off ? `${full(off)} is off the ladder.` : 'One of them isn’t on the ladder yet.', where, { who: `${full(c.challenger)} v ${full(c.defender)}`, fix: `Cancel the challenge, ${ALLOW}` });
        continue;
      }
      if (c.status === 'cancelled' || c.status === 'declined') continue;
      const isPlacement = !placementUsed.has(c.challenger) && needsPlacement(c.challenger);
      const cx = { who: full(c.challenger), fix: `Cancel the challenge, ${ALLOW}` };
      if (dr >= cr) warn(d, `Challenged ${full(c.defender)} (#${dr}), who isn’t above the challenger (#${cr}).`, where, cx);
      else if (isPlacement) { if (dr < 2) warn(d, 'Placement match against #1. Placements are capped at #2.', where, cx); }
      else if (dr === 1 && cr !== 2) warn(d, `Challenged #1 from #${cr}. Only #2 can, in a Title Match.`, where, cx);
      else if (dr === 1 && (titleRun.get(c.challenger) || 0) < 3) warn(d, `Challenged #1 with ${titleRun.get(c.challenger) || 0} wins in a row. A Title Shot needs 3.`, where, cx);
      else if (!inRange(cr, dr, d)) warn(d, `Challenged ${full(c.defender)} (#${dr}) from #${cr}: more than ${settings.challengeRange} spots up.`, where, cx);
      // Unavailable: away for 7 days or more from that day. Away for less is fine (the match is just booked around it).
      const fz = unavailableThen(c.defender, d) && frozenOn(c.defender, d);
      if (fz) warn(d, `Challenged by ${full(c.challenger)} while unavailable (${FREEZES[fz.reason].label}).`, where, { ...cx, who: full(c.defender) });
      const fc = unavailableThen(c.challenger, d) && frozenOn(c.challenger, d);
      if (fc && !FREEZES[fc.reason].canIssue) warn(d, `Challenged ${full(c.defender)} while unavailable (${FREEZES[fc.reason].label}).`, where, cx);
      const lm = lastMet.get(pair(c.challenger, c.defender));
      if (lm && daysBetween(lm, d) < settings.rematchCooldownDays) warn(d, `Challenge again within ${settings.rematchCooldownDays / 7} weeks of their last match (${dm(lm)}).`, where, { ...cx, who: `${full(c.challenger)} v ${full(c.defender)}` });
      // A challenge that ended with no result doesn't start the rematch wait: they can play it again when they like.
      if (!c.noResult) lastMet.set(pair(c.challenger, c.defender), d);
      c.cRank = cr; c.dRank = dr; c.placement = !!isPlacement;
    } else if (e.kind === 'match') {
      const m = e.m, where = `${MT} row ${m.row}`;
      const wr = rankOf(m.w), lr = rankOf(m.l);
      m.wRank = wr; m.lRank = lr;
      if (!m.counts) continue;
      if (!wr || !lr) { warn(d, 'Counts for the ladder, but one of them isn’t on it.', where, { who: `${full(m.w)} v ${full(m.l)}`, fix: 'Check both are on the Players tab and the ladder.' }); m.counts = false; continue; }
      for (const id of [m.w, m.l]) {
        const f = frozenOn(id, d);
        if (f && FREEZES[f.reason].decays && m.type !== 'forfeit') warn(d, `Played ${full(id === m.w ? m.l : m.w)} while frozen for ${FREEZES[f.reason].label.toLowerCase()}.`, where, { who: full(id), fix: `End the freeze before that day, ${ALLOW}` });
        const p = players.get(id);
        if (!p.member && !MATCH_TYPES[m.type].external && (!p.passUntil || p.passUntil < d)) warn(d, `Isn’t a Claremont member and had no visitor pass on ${dm(d)}.`, where, { who: full(id), fix: `Add a Visitor Pass Until date, ${ALLOW}` });
      }
      const lower = wr > lr ? m.w : m.l, higher = wr > lr ? m.l : m.w;
      const newcomer = needsPlacement(lower) && !placementUsed.has(lower);
      if (m.type === 'challenge' && !m.challenge && !newcomer) {
        const lm = lastMet.get(pair(m.w, m.l));
        if (lm && lm !== d && daysBetween(lm, d) < settings.rematchCooldownDays) warn(d, `Played again within ${settings.rematchCooldownDays / 7} weeks of their last match (${dm(lm)}).`, where, { who: `${full(m.w)} v ${full(m.l)}`, fix: `Clear this if you allowed it.` });
        if (!inRange(rankOf(lower), rankOf(higher), d)) warn(d, `#${rankOf(lower)} v #${rankOf(higher)}: more than ${settings.challengeRange} spots apart.`, where, { who: `${full(lower)} v ${full(higher)}`, fix: `Clear this if you allowed it.` });
      }
      // A newcomer's first ladder match is his placement match: winning it is where he goes in (m.placed), not a climb.
      // (An outside match leaves him still to be placed: m.newcomer.)
      if (['challenge', 'placement', 'forfeit'].includes(m.type)) { if (newcomer) m.placement = true; placementUsed.add(lower); }
      else if (newcomer) m.newcomer = true;
      lastMet.set(pair(m.w, m.l), d);
      titleRun.set(m.w, (titleRun.get(m.w) || 0) + 1); titleRun.set(m.l, 0);
      // Leapfrog: a lower-ranked winner takes the loser's spot; everyone in between slides down one. When the loser
      // retired from an outside match, he goes up by as much as he chose (retireJump), or nowhere until he has.
      const jump = MATCH_TYPES[m.type].external && d >= RETIRE_RULES_FROM ? retireJump(m.score, wr - lr) : null;
      const up = wr <= lr ? 0 : jump ? jumpPlaces(jump, m.jumpRaw, wr - lr) : wr - lr;
      m.to = wr - (up || 0); // where the winner is after it
      if (jump) {
        m.jump = jump;
        if (up === null) {
          m.jumpDue = true;
          if (clean(m.jumpRaw)) warn(d, `Jump says “${clean(m.jumpRaw)}”, which the score (${m.score.text}) doesn’t allow, so nobody has moved.`, where, { who: `${full(m.w)} v ${full(m.l)}`, fix: `Use ${jump.options.map(o => o.v).join(', ')}.` });
          else if (/^R\d+$/.test(m.id)) warn(d, `${full(m.l)} retired, and the Jump column is blank, so nobody has moved.`, where, { who: `${full(m.w)} v ${full(m.l)}`, fix: `Fill in Jump: ${jump.options.map(o => o.v).join(', ')}.` });
        } else if (!up) m.stayed = true;
      }
      if (up) {
        ladder.splice(wr - 1, 1); ladder.splice(m.to - 1, 0, m.w);
        if (m.placement) {
          // Placed: his "started" and "best" count from here (#lr; his rank history stays whole), and it's
          // not a climb (no ▲, Climbers, places gained or Giant-killers). The player he beat still slides one.
          m.placed = lr;
          restart.set(m.w, d);
          movements.push({ date: d, kind: 'move', id: m.w, other: m.l, text: `placed at #${lr}, beating ${nm(m.l)} in their placement match` });
        } else {
          m.moved = up;
          movements.push({ date: d, kind: 'climb', id: m.w, other: m.l, text: `beat ${nm(m.l)}: #${wr} → #${m.to}` });
        }
      }
      if (m.type === 'forfeit') {
        const run = (forfeitRun.get(m.l) || 0) + 1;
        forfeitRun.set(m.l, run);
        record.get(m.l).push({ date: d, kind: 'forfeit', text: `Forfeited to ${nm(m.w)}` });
        if (run >= settings.forfeitsInARow) {
          const moved = moveDown(m.l, settings.forfeitPenaltySpots);
          m.penalty = moved; // counts against the loser's own 30-day change (stats: mv30)
          forfeitRun.set(m.l, 0);
          record.get(m.l).push({ date: d, kind: 'penalty', text: `${settings.forfeitsInARow} forfeits in a row: down ${moved} more` });
          movements.push({ date: d, kind: 'drop', id: m.l, text: `dropped ${moved} (${settings.forfeitsInARow} forfeits in a row)` });
        }
      } else {
        forfeitRun.set(m.w, 0); forfeitRun.set(m.l, 0);
      }
      // (A forfeit's Status in the sheet is Played too: its Type says which it was.)
      if (m.challenge && m.type === 'forfeit') m.challenge.status = 'forfeit';
      else if (m.challenge && !['played', 'forfeit'].includes(m.challenge.status)) m.challenge.status = 'played';
      if (m.challenge && m.type === 'forfeit') m.challenge.forfeitBy = m.l;
    }
    if (second && second !== ladder[1] && rankOf(second) > 2) titleRun.set(second, 0);
    second = ladder[1] || null;
    snapshot(d);
  }

  // ---------- today ----------

  // pending: each player's Confirmed (or rained-out) challenge, the soonest if he has two (for the ladder's ⚔).
  // awaiting: each player's challenges still being arranged (Requested, Finalising, Awaiting approval). active:
  // every open challenge a player is in, either side. Who can challenge whom is the weekly limits' business
  // (canChallenge): one challenge made and one received a week.
  const open = challenges.filter(c => OPEN_STATUSES.has(c.status));
  const pending = {}, awaiting = {}, active = {};
  const when = c => c.matchDate || c.deadline || '';
  for (const c of open) {
    for (const id of [c.challenger, c.defender]) {
      (active[id] = active[id] || []).push(c.id);
      if (ARRANGING.has(c.status)) { (awaiting[id] = awaiting[id] || []).push(c.id); continue; }
      const cur = pending[id] && open.find(x => x.id === pending[id]);
      if (!cur || when(c) < when(cur)) pending[id] = c.id;
    }
    // A challenge past its window isn't a sheet mistake but the Director's decision: To do lists it (bookings.board).
  }
  for (const f of freezes.filter(f => !f.approved && (!f.to || f.to >= today))) {
    warn(f.from, FREEZES[f.reason].off
      ? `Down to come off the ladder from ${dm(f.from)}, but the row isn’t ticked Approved.`
      : `Asked for a ${FREEZES[f.reason].label.toLowerCase()} freeze from ${dm(f.from)}${f.to ? ` to ${dm(f.to)}` : ''}. Not approved yet.`, `Freezes row ${f.row}`,
      { who: full(f.id), fix: 'Tick Approved, or delete the row.' });
  }
  // The weekly limits (rules): one challenge made and one received a week, by the day it's played. From this week
  // on, a second in the same week is flagged (the sheet decides what stands), and so is a player with more
  // challenges out being arranged than Open Requests Max.
  const held = new Map(), thisWeek = weekOf(today), moving = new Set(opts.moving || []);
  for (const c of challenges) {
    if (!holdsWeek(c) || moving.has(c.id) || weekOf(c.matchDate) < thisWeek) continue;
    for (const [id, side] of [[c.challenger, 'made'], [c.defender, 'received']]) {
      const k = `${id}|${side}|${weekOf(c.matchDate)}`;
      if (held.has(k)) warn(c.matchDate, `Two challenges ${side} in the week of ${dm(weekOf(c.matchDate))} (${held.get(k).id} and ${c.id}). The limit is one.`, `${CT} row ${c.row}`, { who: full(id), fix: `Cancel one, ${ALLOW}` });
      else held.set(k, c);
    }
  }
  const asking = new Map();
  for (const c of open) if (ARRANGING.has(c.status) && !c.agreed) asking.set(c.challenger, [...(asking.get(c.challenger) || []), c]);
  for (const [id, list] of asking) {
    if (list.length <= settings.openRequestsMax) continue;
    warn(today, `${list.length} challenges being arranged. The limit is ${settings.openRequestsMax}.`, `${CT} row ${list[list.length - 1].row}`, { who: full(id), fix: `Cancel some, ${ALLOW}` });
  }
  // Who is off the ladder today, for the Director's admin page (never shown in public).
  const offNow = [...offAt].map(([id, at]) => {
    const f = offs.filter(x => x.id === id && x.from <= today).sort((a, b) => b.from.localeCompare(a.from))[0];
    if (pending[id] || awaiting[id]) warn(today, 'Off the ladder, but has a challenge open.', f ? `Freezes row ${f.row}` : '', { who: full(id), fix: 'Cancel it, or enter the result.' });
    return { id, name: nm(id), from: f ? f.from : '', until: f ? f.to : '', at };
  });

  // Unavailable today (away 7 days or more from today): until, the last day away ('' for no end); free, the first day
  // he can challenge and be challenged again (6 days before he's back). awayNow: every freeze from today on (Off
  // aside), the days he's away, which can't be booked, unavailable or not.
  const frozenNow = new Map(), awayNow = new Map();
  for (const id of ladder) {
    const f = frozenOn(id, today);
    if (f && unavailableOn(id, today)) {
      const back = backOn(id, today);
      frozenNow.set(id, { reason: f.reason, label: FREEZES[f.reason].label, from: f.from, until: back ? addDays(back, -1) : '', free: back ? addDays(back, 1 - UNAVAILABLE_DAYS) : '', canIssue: FREEZES[f.reason].canIssue });
    }
    const away = freezes.filter(x => x.approved && !FREEZES[x.reason].off && x.id === id && (!x.to || x.to >= today)).map(x => ({ from: x.from, to: x.to || '' }));
    if (away.length) awayNow.set(id, away);
  }

  const stats = playerStats(players, matches, history, ladder, today, restart);
  const placementDue = new Set();
  for (const p of players.values()) {
    if (needsPlacement(p.id) && !placementUsed.has(p.id) && ladder.includes(p.id)) placementDue.add(p.id);
  }

  warnings.sort((a, b) => b.date.localeCompare(a.date));
  return { settings, players, ladder, matches, challenges, outside, freezes, frozenNow, awayNow, pending, awaiting, active, lastMet, history, restart, record, movements, stats, placementDue, titleRun, offNow, warnings, today };
}

// ---------- stats ----------

// His rank history from a quiet correction or placement win on (from): his place that day, then what came after.
// No from: the whole history. The whole history is still kept; this is what "started", "best", the badges' places
// climbed and his profile's chart go by.
function sinceRestart(all, from) {
  if (!from) return all || [];
  let at = 0;
  for (const [d, r] of all || []) { if (d <= from) at = r; else break; }
  const after = (all || []).filter(([d]) => d > from);
  return at ? [[from, at], ...after] : after;
}

function playerStats(players, matches, history, ladder, today, restart = new Map()) {
  const out = new Map();
  for (const id of players.keys()) {
    out.set(id, { played: 0, wins: 0, losses: 0, fw: 0, fl: 0, setsW: 0, setsL: 0, gamesW: 0, gamesL: 0, tbW: 0, tbL: 0, mtbW: 0, mtbL: 0, form: [], streak: 0, bestStreak: 0, upsets: 0, spotsGained: 0, recent: 0, lastPlayed: '', mv30: 0 });
  }
  // The last 30 days: today and the 29 before it (a result drops out on its 31st day). rank30: the rank 30 days ago.
  const month = addDays(today, -29);
  const sorted = matches.filter(m => m.counts).sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row);
  for (const m of sorted) {
    const w = out.get(m.w), l = out.get(m.l);
    // A forfeit moves the ladder as if it had been played, but it's no win or loss: only fw and fl (and the places
    // won or lost, below) count it (rules, Dec 2026).
    const forfeit = m.type === 'forfeit';
    if (forfeit) { w.fw++; l.fl++; } else { w.wins++; l.losses++; w.played++; l.played++; }
    if (!forfeit) for (const [s, won] of [[w, true], [l, false]]) {
      s.form.push(won ? 'W' : 'L');
      s.streak = won ? Math.max(s.streak, 0) + 1 : Math.min(s.streak, 0) - 1;
      if (s.streak > s.bestStreak) s.bestStreak = s.streak;
      if (m.date >= month) s.recent++;
      s.lastPlayed = m.date;
    }
    if (m.score && !forfeit) {
      w.setsW += m.score.setsW; w.setsL += m.score.setsL; l.setsW += m.score.setsL; l.setsL += m.score.setsW;
      w.gamesW += m.score.gamesW; w.gamesL += m.score.gamesL; l.gamesW += m.score.gamesL; l.gamesL += m.score.gamesW;
      w.tbW += m.score.tbW; w.tbL += m.score.tbL; l.tbW += m.score.tbL; l.tbL += m.score.tbW;
      w.mtbW += m.score.mtbW; w.mtbL += m.score.mtbL; l.mtbW += m.score.mtbL; l.mtbL += m.score.mtbW;
    }
    if (m.moved && !forfeit) { w.upsets++; w.spotsGained += m.moved; }
    // The ladder's ▲▼: places won or lost through a player's own results in the last 30 days. A winner from below
    // takes the loser's spot (the loser slides one); a forfeit penalty counts too. Places moved because of
    // others (someone joining above, other players' matches, the Director's moves) don't. A placement win isn't a
    // climb, but the player beaten in it still slides one.
    if (m.date >= month) { w.mv30 += m.moved || 0; l.mv30 -= (m.placed || (m.moved && m.to <= m.lRank) ? 1 : 0) + (m.penalty || 0); }
  }
  // An incomplete match (play stopped, no result) is no win or loss and moves nobody, but its finished sets and
  // all its games go into the stats.
  for (const m of matches) {
    if (m.type !== 'incomplete' || !m.score) continue;
    const a = out.get(m.w), b = out.get(m.l);
    m.score.sets.forEach((set, i) => {
      if (!setDone(set, i) || set[0] === set[1]) return;
      const hi = Math.max(...set), lo = Math.min(...set), won = set[0] > set[1];
      // A finished match tiebreak isn't a set; a set won in a tiebreak is a tiebreak too.
      if (i === m.score.mtb) { if (won) { a.mtbW++; b.mtbL++; } else { b.mtbW++; a.mtbL++; } return; }
      if ((hi === 7 && lo === 6) || (i === 2 && hi === 5 && lo === 4)) { if (won) { a.tbW++; b.tbL++; } else { b.tbW++; a.tbL++; } }
      if (won) { a.setsW++; b.setsL++; } else { b.setsW++; a.setsL++; }
    });
    a.gamesW += m.score.gamesW; a.gamesL += m.score.gamesL; b.gamesW += m.score.gamesL; b.gamesL += m.score.gamesW;
  }
  const rankAt = (id, date) => {
    let r = 0;
    for (const [d, rank] of history.get(id) || []) { if (d <= date) r = rank; else break; }
    return r;
  };
  for (const [id, s] of out) {
    const h = sinceRestart(history.get(id), restart.get(id));
    s.rank = ladder.indexOf(id) + 1;
    s.bestRank = h.length ? Math.min(...h.map(x => x[1])) : 0;
    s.startRank = h.length ? h[0][1] : 0;
    s.rank7 = rankAt(id, addDays(today, -7)) || s.startRank;
    s.rank30 = rankAt(id, addDays(today, -30)) || s.startRank;
    const decided = s.wins + s.losses;
    s.winRate = decided ? s.wins / decided : 0;
    s.form = s.form.slice(-5);
  }
  return out;
}

// ---------- the weekly limits ----------
// Each week, Monday to Sunday by the day it's played, a player can play one challenge he made and one he
// received. A challenge holds its week once its time is agreed (on the site: the other player picked one, and
// it's awaiting the Director's approval), and keeps it when it's confirmed, rained out, played or forfeited.
// Challenges still being arranged hold nothing: a player can have up to Open Requests Max out at once, and when
// one is booked the site cancels the rest (server.js).
function weekOf(iso) {
  const t = new Date(`${iso}T12:00:00Z`);
  return addDays(iso, -((t.getUTCDay() + 6) % 7));
}
// The day that says which week: its match day, or for a forfeit cleared before then, the day it was booked for.
const weekDay = c => c.weekDate || c.matchDate;
const holdsWeek = c => !!c.matchDate && (['confirmed', 'rain', 'played', 'forfeit'].includes(c.status) || !!c.agreed);

// The weeks a challenge from `me` to `them` could be played in: the days from today to `end` (default: the
// match window), less the weeks where me has already got a challenge he made, or them one he received.
// Either can be null, to look at one side only. skip: a challenge to leave out (the one being booked).
// A booked match that's being moved (state.moving: its ID) holds no week until its new time is picked: it's
// treated like a challenge still being arranged.
// [{ week, from, to }]: each week's Monday, and its first and last days that can be used.
// The days either player is away (a freeze, unavailable or not) are left out too: they can't be booked
// (opts.withAway keeps them, to tell the two apart). A week can then come in more than one stretch.
function openWeeks(state, me, them, opts = {}) {
  const end = opts.end || addDays(state.today, state.settings.matchWindowDays);
  const moving = new Set(state.moving || []);
  const used = (id, side) => new Set(id ? (state.fixtures || []).filter(f => f.id !== opts.skip && !moving.has(f.id) && f[side] === id && holdsWeek(f)).map(f => weekOf(weekDay(f))) : []);
  const mine = used(me, 'challenger'), theirs = used(them, 'defender');
  // A new challenge (not one being booked, opts.skip): the days his declines have cost him are out too.
  const blocks = me && !opts.skip && !opts.noDeclines ? declineBlocks(state, me) : [];
  const away = opts.withAway ? [] : [me, them].flatMap(k => (k && state.players && state.players[k] && state.players[k].away) || []);
  const out = [];
  for (let d = state.today; d <= end; d = addDays(d, 1)) {
    const w = weekOf(d);
    if (mine.has(w) || theirs.has(w)) continue;
    if (away.some(x => x.from <= d && (!x.to || x.to >= d)) || blockedOn(blocks, d)) continue;
    const last = out[out.length - 1];
    if (last && last.week === w && last.to === addDays(d, -1)) last.to = d; else out.push({ week: w, from: d, to: d });
  }
  return out;
}

// Declining (rules, Dec 2026): each challenge a player declines costs him 14 days of his own challenges: no
// challenge he made can be played on them, counted from the day he declines, so it's the same whatever day of the
// week that is. A day in a week whose challenge-made slot is already taken (he's playing one he made that week)
// doesn't count, so the time moves on and a decline is never free; days he's unavailable do count. Booking a time
// on a challenge he received after the decline halves it to 7 days (each acceptance for one decline). Declines add
// up. A decline the Director turns into Cancelled costs nothing. The decline's day: endedOn (when it was declined
// on the site), else the day the challenge was made; declines before the rule began don't count.
// Returns the stretches: [{ from, to, by (the challenger he declined) }].
const DECLINE_DAYS = 14;
function declineBlocks(state, me) {
  const fx = state.fixtures || [];
  const on = f => f.endedOn || f.issued || '';
  const declines = fx.filter(f => f.defender === me && f.status === 'declined' && on(f) >= NEW_RULES_FROM).sort((a, b) => on(a).localeCompare(on(b)));
  if (!declines.length) return [];
  const made = new Set(fx.filter(f => f.challenger === me && holdsWeek(f)).map(f => weekOf(weekDay(f))));
  const accepted = fx.filter(f => f.defender === me && holdsWeek(f)).map(f => ({ on: f.confirmedOn || f.issued || '', used: false })).sort((a, b) => a.on.localeCompare(b.on));
  const taken = new Set(), out = [];
  for (const f of declines) {
    const back = accepted.find(x => !x.used && x.on >= on(f));
    if (back) back.used = true;
    let n = back ? DECLINE_DAYS / 2 : DECLINE_DAYS, cur = null;
    for (let d = on(f), i = 0; n > 0 && i < 400; d = addDays(d, 1), i++) {
      if (taken.has(d) || made.has(weekOf(d))) { cur = null; continue; }
      taken.add(d); n--;
      if (cur && cur.to === addDays(d, -1)) cur.to = d; else out.push(cur = { from: d, to: d, by: f.challenger });
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}
const blockedOn = (blocks, d) => blocks.some(x => x.from <= d && x.to >= d);

// Beyond the usual range (rules, Dec 2026): `me` may challenge `them`, more than challengeRange places up, only in a
// week when none of the challengeRange players directly above him is available, and then no further than the nearest
// player above them who is. Available in a week: not marked unavailable, with a day he's around in that week, and
// that week still free for him to receive a challenge (one received a week). Returns the weeks it's allowed in,
// as openWeeks gives them (the days both are free), or [].
function reachWeeks(state, me, them) {
  const a = state.players[me], b = state.players[them], R = state.settings.challengeRange || 4;
  if (!a || !b || !a.rank || !b.rank || a.rank - b.rank <= R) return [];
  const free = (k, week) => !state.players[k].frozen && openWeeks(state, null, k).some(x => x.week === week);
  const both = openWeeks(state, me, them);
  const ok = new Set([...new Set(both.map(x => x.week))].filter(week => {
    for (let r = a.rank - 1; r >= a.rank - R; r--) if (free(state.ladder[r - 1], week)) return false;
    for (let r = a.rank - R - 1; r > b.rank; r--) if (free(state.ladder[r - 1], week)) return false;
    return true;
  }));
  return both.filter(x => ok.has(x.week));
}
// The club in a venue as typed, for finding it on the map: without its court, or "TC", "Tennis Club" or "Sports Club" at the end
// ("Meadowridge, court 2" is Meadowridge, "George TC" is George).
// Other names and spellings people use for a club.
const VENUE_SPELT = { hartenbosh: 'Hartenbos', hartenbosch: 'Hartenbos', glenhaven: 'Bellville', 'bellville united': 'Bellville', wesbank: 'Oudtshoorn', 'loerie park': 'Knysna' };
const clubOf = venue => (v => VENUE_SPELT[v.toLowerCase()] || v)(String(venue || '').replace(/[\s,(–-]+(?:courts?|cts?)\.?\s*\d+[a-z]?\)?\s*$/i, '').replace(/\s+(?:tennis\s*[ck]lub|sports?\s+club|t\.?c\.?)\s*$/i, '').trim());
const inWeeks = (weeks, date) => weeks.some(w => date >= w.from && date <= w.to);

// Can `me` challenge `them` today? Used by the page, so it only reads the public state. lasting: it won't
// change by waiting (the ladder would have to move first), so opensOn needn't look ahead.
function canChallenge(state, me, them) {
  const r = state.players;
  const a = r[me], b = r[them];
  const no = (why, lasting) => ({ ok: false, why, lasting: lasting || undefined });
  if (!a || !a.rank) return no("You're not on the ladder", true);
  if (!b || !b.rank) return no(`${b ? b.name : 'They'} isn't on the ladder`, true);
  if (me === them) return no("That's you", true);
  if (b.rank >= a.rank) return no(`Challenges go up the ladder: ${b.name} is below you`, true);
  // A freeze shows on the site as Unavailable.
  const uaWhy = f => f.label === 'Unavailable' ? '' : ` (${f.label.toLowerCase().replace(/^tsa/, 'TSA')})`;
  if (a.frozen && !a.frozen.canIssue) return no(`You're marked unavailable${uaWhy(a.frozen)}`, !a.frozen.until);
  if (b.frozen) return no(`${b.name} is unavailable${uaWhy(b.frozen)}${b.frozen.until ? ` until ${dm(b.frozen.until)}` : ''}`, !b.frozen.until);
  // A reply owed comes first (rules, Dec 2026): times another player offered, on a challenge or to move a booked
  // match, waiting for him to pick one (or a challenge he was sent with no times yet, for him to offer some).
  const owe = ((state.owes || {})[me] || [])[0];
  if (owe) {
    const o = r[owe.other];
    return no(`Reply to ${o ? o.name : 'the other player'}'s ${owe.move ? 'request to move your match' : 'challenge'} first${owe.move ? ': pick a new time, or keep the one you have' : ': pick one of their times, offer others, or refuse it'}`, true);
  }

  const s = state.settings, many = s.openRequestsMax || 4;
  const asking = (state.fixtures || []).filter(f => f.challenger === me && ARRANGING.has(f.status) && !f.agreed).length;
  if (asking >= many) return no(`You already have ${many} challenges being arranged: once one is booked, the others are cancelled`, true);
  // Declining costs days of your own challenges (declineBlocks).
  if (!openWeeks(state, me, them).length && openWeeks(state, me, them, { noDeclines: true }).length) {
    const dw = declineBlocks(state, me).filter(x => x.to >= state.today);
    const by = [...new Set(dw.map(x => (r[x.by] || {}).name).filter(Boolean))];
    return no(`You refused ${by.length ? `${by.join(' and ')}'s challenge${by.length > 1 ? 's' : ''}` : 'a challenge'}, so no challenge of your own can be played ${dw.map(x => x.from <= state.today ? `before ${dm(addDays(x.to, 1))}` : `from ${dm(x.from)} to ${dm(x.to)}`).join(', or ')}`);
  }
  if (!openWeeks(state, me, them).length && openWeeks(state, me, them, { withAway: true }).length) {
    const x = [a, b].find(p => (p.away || []).some(f => f.from <= addDays(state.today, s.matchWindowDays)));
    if (x) return no(`${x === a ? "You're" : `${b.name} is`} away on the days still free in the match window`);
  }
  if (!openWeeks(state, me, them).length) {
    const span = n => n > 2 ? 'this week and the next two' : n > 1 ? 'this week and next' : 'this week';
    const n = openWeeks(state, null, null).length;
    if (!openWeeks(state, me, null).length) return no(`One challenge you make a week: you've already got one ${span(n)}`);
    if (!openWeeks(state, null, them).length) return no(`One challenge received a week: ${b.name} already has one ${span(n)}`);
    return no(`One challenge each way a week: there's no week you're both free (you've got one you made, ${b.name} one they received)`);
  }
  const lm = state.lastMet[[me, them].sort().join('|')];
  if (lm && daysBetween(lm, state.today) < s.rematchCooldownDays) return no(`${s.rematchCooldownDays / 7}-week rematch cooldown until ${addDays(lm, s.rematchCooldownDays)}`);
  if (a.placementDue) {
    if (b.rank < 2) return no('Placement matches are capped at #2', true);
    return { ok: true, placement: true, why: `Your placement match: ${s.director.split(' ')[0]} approves the opponent` };
  }
  if (b.rank === 1) {
    if (a.rank !== 2) return no('#1 can only be challenged by #2, in a Title Match', true);
    if ((a.titleRun || 0) < 3) return no(`A Title Shot needs 3 ladder wins in a row: you have ${a.titleRun || 0}`, true);
    return { ok: true, title: true, why: `You've earned a Title Shot: ${a.titleRun} ladder wins in a row` };
  }
  if (a.range || b.range) {
    const lim = Math.min(a.range || Infinity, b.range || Infinity);
    if (a.rank - b.rank > lim) return no(`Out of range: this match must be within ${lim} place${lim === 1 ? '' : 's'}`, true);
    return { ok: true, why: `${b.name} is within range` };
  }
  const R = s.challengeRange;
  if (a.rank - b.rank <= R) return { ok: true, why: `${b.name} is within your ${R}-spot range` };
  // Further only in a week when none of the R above you is available, as far as the nearest who is.
  const weeks = reachWeeks(state, me, them);
  if (!weeks.length) return no(`Out of range: you can challenge up to ${R} places above you, or further only in a week when none of those ${R} is available`, true);
  const w0 = weekOf(state.today), names = [...new Set(weeks.map(x => x.week === w0 ? 'this week' : x.week === addDays(w0, 7) ? 'next week' : `the week of ${dm(x.week)}`))];
  return { ok: true, weeks, why: `None of the ${R} above you is available ${names.join(' or ')}, so ${b.name} is in range then (only ${names.join(' or ')})` };
}

// When a player says they're free (their profile's "Ladder availability", free text): the days and times of day
// it mentions, for matching two players up.
function timeTags(text) {
  const s = ` ${String(text || '').toLowerCase()} `;
  const tags = new Set();
  // "Flexible", "any time", "whenever" on its own: free at every time below (and "any", so two of them can say so).
  // With days ("Sunday any time", "Weekdays anytime"): any time of day, on the days it names.
  const days = /week ?days?|week ?ends?|\b(mon|tue|wed|thu|fri|sat|sun)/.test(s);
  const hours = /morn|early|afternoon|lunch|midday|evening|night|after work|after [4-8](?!\d)|\b[5-9] ?pm\b|during the day|daytime/.test(s);
  if (/flexib|any ?time|any ?day|whenever|all week/.test(s) && !/\b(not|in) ?flexib/.test(s)) {
    if (!days && !hours) ['any', 'weekday', 'weekend', 'morning', 'afternoon', 'evening'].forEach(t => tags.add(t));
    else if (days) ['morning', 'afternoon', 'evening'].forEach(t => tags.add(t));
  }
  if (/during the day|daytime/.test(s)) { tags.add('morning'); tags.add('afternoon'); }
  if (/week ?days?|\b(mon|tue|wed|thu|fri)/.test(s)) tags.add('weekday');
  if (/week ?ends?|\b(sat|sun)/.test(s)) tags.add('weekend');
  if (/morn|early|before work/.test(s)) tags.add('morning');
  if (/afternoon|lunch|midday/.test(s)) tags.add('afternoon');
  if (/evening|night|after work|after [4-8](?!\d)|\b[5-9] ?pm\b/.test(s)) tags.add('evening'); // "after 5pm", "6pm"
  return tags;
}
const DAY_WORDS = { weekday: 'weekdays', weekend: 'weekends' };
const TIME_WORDS = { morning: 'mornings', afternoon: 'afternoons', evening: 'evenings' };
// A player's free times a part at a time ("Weekdays after 5pm, Sunday any time"): each part's days and times of
// day, so a day and a time are only paired when he said them together. A part that names no day means any day;
// one that names no time of day means any time.
function freeSlots(text) {
  return String(text || '').split(/[,;.\n]+/).map(part => {
    const t = timeTags(part);
    const days = Object.keys(DAY_WORDS).filter(x => t.has(x)), hours = Object.keys(TIME_WORDS).filter(x => t.has(x));
    if (!days.length && !hours.length) return null;
    return { days: days.length ? days : Object.keys(DAY_WORDS), hours: hours.length ? hours : Object.keys(TIME_WORDS) };
  }).filter(Boolean);
}
function bothFree(a, b) {
  const fa = timeTags(a).has('any'), fb = timeTags(b).has('any');
  if (fa && fb) return "You're both flexible";
  const sa = freeSlots(a), sb = freeSlots(b);
  if (fb && sa.length) return "They're flexible: any time you're free";
  if (fa && sb.length) return "You're flexible: any of their times suit you";
  for (const x of sa) for (const y of sb) {
    const day = x.days.find(d => y.days.includes(d)), time = x.hours.find(h => y.hours.includes(h));
    if (day && time) return `You're both free ${day === 'weekday' ? 'weekday' : 'weekend'} ${TIME_WORDS[time]}`;
  }
  return '';
}

// When `me` could challenge `them`, who is locked out today, if nothing else changes: the first day the
// time-limited locks have all lifted (a freeze with an end date, a week with nothing free in it, the rematch
// cooldown). Null when one never lifts on its own (a freeze with no end date, challenges at the limit being
// arranged), or the rules rule them out anyway (below you, out of range, #1 without a Title Shot), or they're
// already arranging one. { date, c }: c is what canChallenge would say on that day.
function opensOn(state, me, them) {
  const a = state.players[me], b = state.players[them];
  if (!a || !b || !a.rank || !b.rank || me === them) return null;
  const active = state.active || {};
  if ((active[me] || []).some(id => (active[them] || []).includes(id))) return null; // they're already playing each other
  const now = canChallenge(state, me, them);
  if (now.ok || now.lasting) return null;
  for (let i = 1; i <= 90; i++) {
    const day = addDays(state.today, i);
    const thaw = p => (p.frozen && p.frozen.free && p.frozen.free <= day ? { ...p, frozen: null } : p);
    const c = canChallenge({ ...state, today: day, players: { ...state.players, [me]: thaw(a), [them]: thaw(b) } }, me, them);
    if (c.ok) return { date: day, c };
    if (c.lasting) return null;
  }
  return null;
}

// The pick score out of 10 on the challenge list, and the most each part of it is worth. The everyday parts add up
// to 10 (a Title Shot can go over; the score stops at 10). When more is added (a rating, say), these are
// reweighted so the parts still add up to 10. How responsive he is isn't part of it: that's shown beside it, on its
// own, for the challenger to weigh. The page shows the score as a word (PICK_TIERS), not a number.
const PICK = { climb: 5, rusty: 2, free: 1.5, form: 0.5, fresh: 1, title: 3, busy: -3 };
const PICK_TIERS = [[6.5, 3, 'Top pick'], [4, 2, 'Good pick'], [-Infinity, 1, 'Fair pick']]; // [from, dots, word]
const pickTier = pick => { const [, dots, word] = PICK_TIERS.find(([from]) => pick >= from); return { dots, word }; };

// How reliable a player is at getting his challenges agreed and played, from the Fixtures tab (the last 12 months).
// Each challenge he was in is scored on three things, by weight:
//   confirm (most): the days from the challenge to its Confirmed On date (a day and time agreed). One never
//     confirmed (cancelled before a date, or a week with none) scores nothing, against the player challenged only:
//     the challenger was keen enough to make it. One called off before the week was up (endedOn: the day it was)
//     doesn't count: it wasn't his doing, or no time suited them both. A day with no time isn't agreed yet.
//   played (next): played scores full; confirmed but then cancelled, half for both (it may have been rain, an injury,
//     or the other player); a forfeit, nothing for the player who forfeited (full for the other). One still to come
//     isn't scored on this yet.
//   days (a little): the days from the challenge to its match day.
// A part that isn't known (no Confirmed On yet, not played yet) is left out; his score out of 10 pools the rest by
// weight, so a challenge known only by its match day hardly counts, and that alone isn't enough to rate him.
// A challenge he declined (Declined) doesn't count either way: declining is allowed, with no penalty.
// Every rated player also starts with one typical challenge's worth (prior: 7 out of 10, the weight of a confirm), so
// one bad challenge doesn't define him (nor one good one), and it matters less the more he's played.
// Words: Quick to reply (8+), Responsive (6 to 8), then Slow to reply or Often falls through (whichever part pulls
// him down); Try phoning when no challenge to him got confirmed; No challenges yet / Not rated yet with nothing to go on.
const REPLY = { stall: 7, weights: { confirm: 0.65, played: 0.3, days: 0.05 }, prior: { score: 0.7, weight: 0.65 }, cancelled: 0.5 };
const REPLY_WORDS = { q: 'Quick to reply', s: 'Responsive', t: 'Slow to reply', m: 'Often falls through', h: 'Try phoning' };
const confirmScore = d => (d <= 1 ? 1 : d <= 3 ? 0.75 : d <= 6 ? 0.4 : 0.1);
const daysScore = d => (d <= 7 ? 1 : d <= 10 ? 0.6 : 0.3);
const median = xs => { const v = xs.slice().sort((a, b) => a - b), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };
function replyRating(state, k) {
  const today = state.today, from = addDays(today, -365), list = [], W = REPLY.weights;
  let involved = 0;
  for (const f of state.fixtures || []) {
    if ((f.challenger !== k && f.defender !== k) || !f.issued || f.issued < from || f.issued > today) continue;
    involved++;
    if (f.status === 'declined') continue;
    const role = f.challenger === k ? 'challenger' : 'defender';
    const e = { id: f.id, other: role === 'challenger' ? f.defender : f.challenger, role, issued: f.issued, status: f.status, matchDate: f.matchDate || '', confirmedOn: f.confirmedOn || '' };
    // Agreed means a day and a time: a day pencilled in with no time isn't. A Confirmed On says it was agreed once,
    // even if it has fallen through since and the day is gone.
    const agreed = !!((f.matchDate && f.time) || f.confirmedOn || ['confirmed', 'played', 'forfeit', 'rain'].includes(f.status));
    if (!agreed) {
      const waited = daysBetween(f.issued, f.endedOn || today);
      if ((f.status !== 'cancelled' || f.endedOn) && waited < REPLY.stall) continue; // still being arranged, or called off, in good time
      list.push({ ...e, never: true, waited, counts: role === 'defender', parts: role === 'defender' ? { confirm: 0 } : {} });
      continue;
    }
    const parts = {};
    if (f.confirmedOn) { e.confirmDays = Math.max(0, daysBetween(f.issued, f.confirmedOn)); parts.confirm = confirmScore(e.confirmDays); }
    if (f.status === 'played') parts.played = 1;
    else if (f.status === 'forfeit') { e.forfeited = f.forfeitBy === k; parts.played = f.forfeitBy && f.forfeitBy !== k ? 1 : 0; }
    else if (f.status === 'cancelled') parts.played = REPLY.cancelled;
    if (f.matchDate) { e.days = Math.max(0, daysBetween(f.issued, f.matchDate)); parts.days = daysScore(e.days); }
    list.push({ ...e, parts, counts: true });
  }
  list.sort((a, b) => b.issued.localeCompare(a.issued));
  let got = 0, out = 0;
  const avg = { confirm: [], played: [] };
  for (const x of list) for (const [p, v] of Object.entries(x.parts)) { got += W[p] * v; out += W[p]; if (avg[p]) avg[p].push(v); }
  const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 1);
  const rated = avg.confirm.length + avg.played.length > 0; // the match day alone isn't enough to go on
  const pr = REPLY.prior;
  const score = rated ? Math.round(((got + pr.score * pr.weight) / (out + pr.weight)) * 100) / 10 : null;
  const tone = !rated ? 'n' : list.every(x => x.never) ? 'h' : score >= 8 ? 'q' : score >= 6 ? 's'
    : mean(avg.confirm) <= mean(avg.played) ? 't' : 'm';
  // What it's from, in words: "confirms in about 2 days, 2 of 2 played, a challenge to him never confirmed".
  const never = list.filter(x => x.never && x.counts);
  const cd = median(list.filter(x => x.confirmDays != null).map(x => x.confirmDays));
  const bits = [];
  if (cd != null) { const m = Math.round(cd); bits.push(m === 0 ? 'confirms the same day, typically' : `confirms in about ${m} ${m === 1 ? 'day' : 'days'}`); }
  if (avg.played.length) bits.push(`${avg.played.filter(v => v === 1).length} of ${avg.played.length} played`);
  if (never.length === 1) bits.push(never[0].status === 'cancelled' ? 'a challenge to them was cancelled before it was confirmed' : `a challenge to them has gone ${never[0].waited} days without being confirmed`);
  else if (never.length) bits.push(`${never.length} challenges to them were never confirmed`);
  const line = tone === 'n' ? (involved ? 'not enough known yet: no confirm date or result so far' : 'hasn’t been in a ladder challenge yet') : bits.join(', ');
  const short = tone === 'n' ? line : bits.slice(0, 2).join(', ');
  const word = tone === 'n' ? (involved ? 'Not rated yet' : 'No challenges yet') : REPLY_WORDS[tone];
  return { word, tone, line, short, score, list, confirmed: list.filter(x => x.confirmDays != null).length, played: avg.played.length, never: never.length };
}

// Who `me` might challenge next: everyone they can challenge today, best first, each with the reasons and its pick
// score (pick, out of 10, and parts: what went into it). When that's
// fewer than opts.limit (default 3), the rest are players locked out for now, soonest first, each with the day they
// open up (opens) and what's stopping it today (lock). Used by the page (it reads only the public state).
// opts.ignoreOwn: leave out the checks on `me` themself (the challenges they've made, a freeze), for a preview.
// The order: the places a win gains count most, then someone who hasn't played for a while (likely keen), then
// a weak run of form, a time you're both free, and a first meeting or a rematch to settle. Someone already
// arranging another challenge goes down the list. Anyone you're already arranging a challenge with is left out.
// The feature match (Fixtures' poster, and the "Feature match" on a shared link): of the confirmed matches not
// yet past and not being moved, the one between the highest-ranked pair, by the sum of their two ranks, then the
// higher of the two. An external event match (view.outside) can be it too. rankOf(key) gives a player's rank today.
function featureMatch(fixtures, rankOf, today, moving) {
  const ranks = f => [rankOf(f.challenger) || 999, rankOf(f.defender) || 999].sort((a, b) => a - b);
  const sum = r => r[0] + r[1];
  return fixtures.filter(f => f.status === 'confirmed' && !(moving || []).includes(f.id) && !(f.matchDate && f.matchDate < today))
    .sort((a, b) => (a.matchDate || a.deadline || '').localeCompare(b.matchDate || b.deadline || ''))
    .sort((a, b) => { const x = ranks(a), y = ranks(b); return sum(x) - sum(y) || x[0] - y[0]; })[0] || null;
}

function suggest(state, me, opts = {}) {
  const a = state.players[me];
  if (!a || !a.rank) return [];
  const limit = opts.limit || 3;
  const st = opts.ignoreOwn ? { ...state, fixtures: (state.fixtures || []).filter(f => f.challenger !== me), players: { ...state.players, [me]: { ...a, frozen: null } } } : state;
  const mine = new Set((state.awaiting || {})[me] || []);
  const range = a.range || (state.settings && state.settings.challengeRange) || 4;
  const one = n => Math.round(n * 10) / 10;
  // parts: what went into the score, as the player sees it ("Climb 2 places", +2). why: the same, as reasons.
  const scored = (k, c) => {
    const b = state.players[k];
    const why = [], parts = [];
    const add = (pts, label, reason = label) => { parts.push({ label, pts: one(pts) }); if (reason) why.push(reason); };
    const climb = a.rank - b.rank;
    if (c.title) add(PICK.title, 'Your Title Shot');
    if (climb > 0) add(PICK.climb * Math.min(1, climb / range), `Climb ${climb} ${climb === 1 ? 'place' : 'places'}`, '');
    const last = b.stats && b.stats.lastPlayed;
    if (!last) add(PICK.rusty, "Hasn't played a ladder match yet");
    else {
      const idle = daysBetween(last, state.today);
      if (idle >= 14) add(PICK.rusty, `No ladder match in ${idle} days`, `Hasn't played since ${last}`);
    }
    const form = (b.stats && b.stats.form) || [];
    const lost = form.filter(r => r === 'L').length;
    if (form.length >= 3 && lost >= 3) add(PICK.form, `Lost ${lost} of their last ${form.length}`);
    const free = bothFree(a.profile && a.profile.times, b.profile && b.profile.times);
    if (free) add(PICK.free, free);
    const met = (state.matches || []).filter(m => m.counts && m.type !== 'forfeit' && [m.w, m.l].includes(me) && [m.w, m.l].includes(k));
    if (!met.length) add(PICK.fresh, "You haven't played each other");
    else if (met[0].w === k) add(PICK.fresh, `A rematch: they beat you on ${met[0].date}`);
    const rr = replyRating(state, k); // shown beside the pick, not part of it
    const busy = ((state.awaiting || {})[k] || []).length;
    if (busy) add(PICK.busy, 'Already arranging another challenge');
    const sum = one(parts.reduce((t, p) => t + p.pts, 0));
    const pick = Math.max(0, Math.min(10, sum));
    if (c.weeks) why.unshift(c.why); // beyond the usual range: only in the week(s) it's allowed in
    return { key: k, rank: b.rank, climb, score: sum, pick, ...pickTier(pick), parts, why, reply: rr, placement: !!c.placement, title: !!c.title, weeks: c.weeks };
  };
  const now = [], later = [];
  for (const k of state.ladder) {
    if (k === me || ((state.awaiting || {})[k] || []).some(id => mine.has(id))) continue;
    const c = canChallenge(st, me, k);
    if (c.ok) { now.push(scored(k, c)); continue; }
    const o = opensOn(st, me, k);
    if (o) later.push({ ...scored(k, o.c), opens: o.date, lock: c.why });
  }
  now.sort((x, y) => y.score - x.score || y.climb - x.climb);
  later.sort((x, y) => x.opens.localeCompare(y.opens) || y.score - x.score || y.climb - x.climb);
  return [...now, ...later].slice(0, limit);
}

// What the browser gets: display names and public keys only (no surnames, contact details or birth years).
function publicView(model, extra = {}) {
  const { players, ladder, stats, frozenNow, settings } = model;
  const k = id => players.get(id).key;
  const out = {
    ...extra,
    today: model.today,
    settings: {
      ladderName: settings.ladderName, director: settings.director, directorWhatsApp: settings.directorWhatsApp,
      challengeRange: settings.challengeRange, matchWindowDays: settings.matchWindowDays, rematchCooldownDays: settings.rematchCooldownDays,
      openRequestsMax: settings.openRequestsMax, launchDate: settings.launchDate, homeClub: settings.homeClub,
      festiveFrom: settings.festiveFrom, festiveTo: settings.festiveTo,
    },
    ladder: ladder.map(k),
    players: {},
    matches: [],
    fixtures: [],
    // Someone off the ladder is off quietly: his own lines (joined, climbed…) leave the feed until he's back.
    movements: model.movements.filter(m => !(model.offNow || []).some(o => o.id === m.id)).slice(-40).reverse().map(m => ({ date: m.date, kind: m.kind, p: k(m.id), other: m.other ? k(m.other) : undefined, text: m.text })),
    pending: {}, awaiting: {}, active: {}, lastMet: {},
  };
  for (const p of players.values()) {
    const s = stats.get(p.id);
    out.players[p.key] = {
      name: p.name, club: p.club, member: p.member, // age groups (division()) are dropped for now
      joined: p.joined, rank: s.rank, bestRank: s.bestRank, startRank: s.startRank, rank7: s.rank7, rank30: s.rank30, mv30: s.mv30,
      frozen: frozenNow.get(p.id) || null,
      away: (model.awayNow && model.awayNow.get(p.id)) || undefined,
      placementDue: model.placementDue.has(p.id) || undefined,
      titleRun: model.titleRun.get(p.id) || 0,
      range: p.range || undefined,
      stats: { played: s.played, wins: s.wins, losses: s.losses, fw: s.fw, fl: s.fl, setsW: s.setsW, setsL: s.setsL, gamesW: s.gamesW, gamesL: s.gamesL, tbW: s.tbW, tbL: s.tbL, mtbW: s.mtbW, mtbL: s.mtbL, form: s.form, streak: s.streak, bestStreak: s.bestStreak, upsets: s.upsets, spotsGained: s.spotsGained, recent: s.recent, lastPlayed: s.lastPlayed, winRate: s.winRate },
      history: model.history.get(p.id),
      since: (model.restart && model.restart.get(p.id)) || undefined, // a quiet correction or placement: his chart starts here
      invitedBy: p.invitedBy && players.has(p.invitedBy) ? players.get(p.invitedBy).key : undefined, // whose invite brought him
      record: model.record.get(p.id),
    };
  }
  out.matches = model.matches
    .slice().sort((a, b) => b.date.localeCompare(a.date) || b.row - a.row)
    .map(m => ({
      date: m.date, w: k(m.w), l: k(m.l), type: m.type, label: m.drawn ? 'No result' : MATCH_TYPES[m.type].label, counts: m.counts, drawn: m.drawn || undefined,
      score: m.score ? m.score.text : m.scoreRaw, event: m.event, wRank: m.wRank, lRank: m.lRank, moved: m.moved || 0, placed: m.placed || undefined,
      to: m.moved ? m.to : undefined, jumpDue: m.jumpDue || undefined, stayed: m.stayed || undefined,
      temp: m.temp ?? undefined, wind: m.wind ?? undefined,
    }));
  out.fixtures = model.challenges
    .slice().sort((a, b) => (a.matchDate || a.deadline).localeCompare(b.matchDate || b.deadline))
    .map(c => ({
      id: c.id, issued: c.issued, challenger: k(c.challenger), defender: k(c.defender), cRank: c.cRank, dRank: c.dRank,
      status: c.status, matchDate: c.matchDate, time: c.time, venue: c.venue, deadline: c.deadline, placement: c.placement || undefined,
      format: c.format, agreed: c.agreed || undefined, confirmedOn: c.confirmedOn || undefined, forfeitBy: c.forfeitBy ? k(c.forfeitBy) : undefined,
    }));
  // Outside matches to come, in a list of their own: a booked match to show on Fixtures, but never a challenge. One
  // nobody has entered a result for drops off two weeks after its day.
  out.outside = (model.outside || []).filter(o => o.matchDate >= addDays(model.today, -OUTSIDE_SHOWN_DAYS))
    .sort((a, b) => a.matchDate.localeCompare(b.matchDate))
    .map(o => ({ id: o.id, challenger: k(o.a), defender: k(o.b), outside: true, type: o.type, label: MATCH_TYPES[o.type].label, event: o.event || undefined,
      status: 'confirmed', matchDate: o.matchDate, time: o.time, venue: o.venue }));
  for (const [id, c] of Object.entries(model.pending)) out.pending[k(id)] = c;
  for (const [id, list] of Object.entries(model.awaiting || {})) out.awaiting[k(id)] = list;
  for (const [id, list] of Object.entries(model.active || {})) out.active[k(id)] = list;
  const cutoff = addDays(model.today, -settings.rematchCooldownDays);
  for (const [pr, d] of model.lastMet) {
    if (d <= cutoff) continue;
    out.lastMet[pr.split('|').map(k).sort().join('|')] = d;
  }
  return out;
}

// Joined dates and Entry Positions that changed since they were last seen. Changing one rewrites the ladder's
// history from that day on, so the server keeps what it saw (before: { id: { joined, entry } }) and the
// Director's admin page says what changed and who it moved. Null when nothing did.
function placementChanges(before, tabs, today, opts, model) {
  const was = {}, changes = [];
  for (const p of model.players.values()) {
    const b = before[p.id];
    if (!b) continue;   // new to the sheet
    const what = [];
    if (b.joined !== p.joined) what.push(`Joined date ${b.joined || 'blank'} → ${p.joined || 'blank'}`);
    if (b.entry !== p.entry) what.push(`Entry Position ${b.entry || 'blank'} → ${p.entry || 'blank'}`);
    if (what.length) { was[p.id] = b; changes.push({ id: p.id, name: `${p.first} ${p.last}`, what }); }
  }
  if (!changes.length) return null;
  const old = build(tabs, today, { ...opts, placed: was });
  const then = new Map(old.ladder.map((id, i) => [id, i + 1]));
  const moved = model.ladder.map((id, i) => ({ name: model.players.get(id).name, was: then.get(id), now: i + 1 })).filter(m => m.was && m.was !== m.now);
  return { changes, moved };
}

// Where a new row goes on a tab: the row after the last one with anything in it (a row of only spaces, or of
// unticked checkboxes, like the Freezes tab's ready-made rows, doesn't count). Numbered from 1, as the sheet
// numbers rows.
function nextFreeRow(rows) {
  let last = 0;
  (rows || []).forEach((r, i) => { if ((r || []).some(c => { const v = String(c ?? '').trim(); return v && v.toUpperCase() !== 'FALSE'; })) last = i + 1; });
  return last + 1;
}

const api = { RETIRE_RULES_FROM, retireJump, jumpPlaces, weekDay, shortDay: dm, sinceRestart, reachWeeks, declineBlocks, blockedOn, DECLINE_DAYS, UNAVAILABLE_DAYS, replyRating, featureMatch, build, publicView, placementChanges, nextFreeRow, canChallenge, suggest, opensOn, openWeeks, inWeeks, clubOf, weekOf, holdsWeek, timeTags, matchType, isNoResult, setDone, parseScore, parseDate, displayNames, division, addDays, daysBetween, MATCH_TYPES, FREEZES, DEFAULTS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ladder = api;
})(this);
