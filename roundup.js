// The week's Round-up, worked out from the public ladder (the same data the site reads): which week, its
// results, the headline, the numbers and who moved. The News page draws it (app.js) and its share link's
// picture says the same (share.js), so both come from here.

(function (root) {
'use strict';

const Ladder = typeof module !== 'undefined' && module.exports ? require('./ladder.js') : root.Ladder;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dt = iso => new Date(`${iso}T12:00:00Z`);
// "Fri 4 Dec"; a week: "Fri 4 – Thu 10 December", or across months "Sat 28 Nov – Fri 4 Dec".
const day = iso => { const d = dt(iso); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`; };
function range(a, b) {
  const x = dt(a), y = dt(b);
  return x.getUTCMonth() === y.getUTCMonth()
    ? `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} – ${DAYS[y.getUTCDay()]} ${y.getUTCDate()} ${MONTHS[y.getUTCMonth()]}`
    : `${day(a)} – ${day(b)}`;
}

// A player's place on a day, from his rank history ([day, rank] each time it changed); 0 before he joined.
function rankOn(p, iso) {
  let r = 0;
  for (const [d, rank] of (p && p.history) || []) { if (d <= iso) r = rank; else break; }
  return r;
}

// Where a winner from below landed: the loser's place, or short of it after a retirement (Ladder.retireJump).
const landed = m => m.to || m.lRank;
// How a match was won, for the words: a match tie-break, three sets, a walkover.
function how(m) {
  const s = String(m.score || '');
  return { wo: m.type === 'forfeit', tb: /\[\d+-\d+\]/.test(s), decider: (s.match(/\d+-\d+/g) || []).length >= 3 };
}

// The Round-up is of a whole week, Monday to Sunday. The latest one is the last complete week: it rolls over at
// 10pm on Sunday (Cape Town time) to the week just ending, and the results of the week under way wait for the next.
// clock: { day, mins } in Cape Town, now (the default); on a day that isn't today (a sample or test view) it's
// taken as before 10pm.
const ROLL_MINS = 22 * 60;
function capeNow() {
  const s = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Johannesburg' }); // "2026-12-06 16:05:00"
  return { day: s.slice(0, 10), mins: +s.slice(11, 13) * 60 + +s.slice(14, 16) };
}
const sundayOf = iso => Ladder.addDays(Ladder.weekOf(iso), 6);
function latestEnd(today, clock = capeNow()) {
  const sun = sundayOf(today);
  return sun === today && clock.day === today && clock.mins >= ROLL_MINS ? today : Ladder.addDays(sun, -7);
}

// The week (Monday to Sunday) that `end` falls in, or the latest complete week when it's missing, not a date, or
// not over yet. current: it's the latest.
function week(view, end, clock) {
  const latest = latestEnd(view.today, clock);
  end = /^\d{4}-\d\d-\d\d$/.test(end || '') ? sundayOf(end) : latest;
  if (end > latest) end = latest;
  return span(view, Ladder.addDays(end, -6), end, end === latest);
}

// The last 7 days, today included, rolling day by day: the homepage's Latest on the ladder (the weekly Round-ups
// stay in News).
const recent = view => span(view, Ladder.addDays(view.today, -6), view.today, true);

// Any 7 days, from `from` to `end`: what week and recent tell.
function span(view, from, end, current) {
  const P = k => view.players[k] || {};
  const all = view.matches.filter(m => m.counts).sort((a, b) => a.date.localeCompare(b.date));
  const res = all.filter(m => m.date >= from && m.date <= end);

  // The headline: a new #1, else the biggest climb, else the highest place defended. Failing those, any
  // result at all, so a week with one is never told as a quiet one: a newcomer placed, then the win by the
  // highest-ranked player, then a walkover.
  const climbs = res.filter(m => m.moved).sort((a, b) => (landed(a) === 1 ? -1 : 0) - (landed(b) === 1 ? -1 : 0) || b.moved - a.moved || b.date.localeCompare(a.date));
  const byRank = (a, b) => (a.placed || a.wRank || 999) - (b.placed || b.wRank || 999) || b.date.localeCompare(a.date);
  const told = climbs[0] || res.filter(x => x.type === 'challenge' && x.wRank && !x.placed && x.wRank < x.lRank).sort((a, b) => a.wRank - b.wRank)[0];
  const m = told || res.filter(x => x.placed).sort(byRank)[0] || res.filter(x => x.type !== 'forfeit').sort(byRank)[0] || res.slice().sort(byRank)[0];
  let top = null;
  if (m) {
    const kind = m.moved && landed(m) === 1 ? 'top' : m.moved ? 'climb' : told ? 'hold' : m.placed ? 'placed' : m.type === 'forfeit' ? 'walkover' : 'win';
    let days = 0;
    if (kind === 'top') {
      // How long the old #1 had been there.
      let since = '';
      for (const [d, rank] of P(m.l).history || []) { if (d >= m.date) break; since = rank === 1 ? since || d : ''; }
      days = since ? Ladder.daysBetween(since, m.date) : 0;
    }
    const w = P(m.w).name, l = P(m.l).name;
    const words = kind === 'top' ? [`${w} is`, 'the new #1'] : kind === 'climb' ? [`${w} climbs`, `to #${landed(m)}`] : kind === 'hold' ? [`${w} holds`, `#${m.wRank}`]
      : kind === 'placed' ? [`${w} comes in`, `at #${m.placed}`] : kind === 'win' ? [w, `beats ${l}`] : [w, 'goes through'];
    top = { m, kind, days, from: m.moved ? m.wRank : 0, to: m.moved ? landed(m) : m.placed || m.wRank, words, text: words.join(' '), winner: w, loser: l };
  }

  // Who moved, by their own matches only: a winner who climbs goes up by the places he took, and the player he
  // beat goes down one. Players pushed down by someone else's climb, or by a break, aren't in it. Each mover's
  // whole week goes with it (`week`, places up), knock-ons included, when it can be told: from his place the day
  // before the week, or where he came in if he joined during it.
  const moved = {};
  for (const x of res) {
    if (!x.moved && !x.placed) continue;
    if (x.moved) moved[x.w] = (moved[x.w] || 0) + x.moved; // a placement win isn't a climb: he's in New players
    moved[x.l] = (moved[x.l] || 0) - 1;
  }
  const before = Ladder.addDays(from, -1);
  const startOf = p => {
    const r = rankOn(p, before);
    if (r) return r;
    const first = ((p.history || []).find(([d]) => d >= from && d <= end) || [])[1];
    return p.joined && p.joined >= from && first ? first : 0;
  };
  const moves = Object.entries(moved).filter(([, n]) => n).map(([k, n]) => {
    const rank = rankOn(P(k), end) || P(k).rank || 0, start = startOf(P(k));
    return { k, n, rank, week: start && rank ? start - rank : null };
  });

  // New players: by their Joined date, the day they came onto the ladder. The Director correcting where someone
  // went in later doesn't change it.
  const arrived = p => p.joined || ((p.history || [])[0] || [])[0] || '';
  // Someone who's off the ladder now without having played a match never really joined: no welcome.
  const gone = p => p.rank === 0 && !(p.stats && p.stats.played);
  const fresh = Object.keys(view.players).filter(k => !gone(P(k)) && arrived(P(k)) >= from && arrived(P(k)) <= end);
  return { from, end, current, all, res, top, moves, fresh, climbed: res.reduce((t, x) => t + (x.moved || 0), 0) };
}

// The headline's line underneath, as plain words.
function sub(top, places) {
  if (!top) return '';
  const m = top.m, h = how(m);
  const score = h.wo ? 'by walkover' : `${h.tb ? 'in a match tie-break, ' : h.decider ? 'in three sets, ' : ''}${m.score || ''}`.trim();
  if (top.kind === 'top') return `Came from #${m.wRank} to knock ${top.loser} off the top${top.days > 1 ? ` after ${top.days} days` : ''}, ${score}.`;
  if (top.kind === 'climb') return `Up ${places(m.moved)} from #${m.wRank}, beating ${top.loser} ${score}.`;
  if (top.kind === 'placed') return h.wo ? `By walkover against ${top.loser} in their placement match.` : `Beat ${top.loser} ${score} in their placement match.`;
  if (top.kind === 'walkover') return `By walkover against ${top.loser.replace(/\.$/, '')}.`;
  if (top.kind === 'win') {
    // Where: a tournament or league by its name; a ladder match needs none.
    const ev = ['challenge', 'placement'].includes(m.type) ? '' : String(m.event || m.label || '').trim().replace(/^the\s+/i, '');
    const line = [score, ev && `${m.type === 'tsa' ? 'at' : 'in'} the ${ev}`].filter(Boolean).join(' ') || 'No score given';
    return `${line[0].toUpperCase()}${line.slice(1)}.`;
  }
  return `Saw off #${m.lRank} ${top.loser} ${score}.`;
}

// The month the festive break starts in, told by who has been playing (the weekly Round-ups tell the climbs and
// upsets): { n: the ladder's players, first: it was the ladder's first full month, unbeaten, tiles: [[number, label]] }.
// Null when nobody played.
function monthOf(view, iso) {
  const month = iso.slice(0, 7), P = k => view.players[k] || {}, plural = (n, a, b) => n === 1 ? a : b;
  const ladder = view.ladder || [];
  const played = view.matches.filter(m => m.counts && m.type !== 'forfeit' && m.date.slice(0, 7) === month);
  if (!played.length) return null;
  const on = new Set(played.flatMap(m => [m.w, m.l])), won = new Set(played.map(m => m.w));
  const clubs = new Set(ladder.map(k => String(P(k).club || '').trim().toLowerCase()).filter(Boolean));
  // Those who joined that month: worth a line while none of them has lost, that month or since.
  const isNew = k => String(P(k).joined || '').slice(0, 7) === month;
  const newWins = played.filter(m => isNew(m.w)).length;
  const unbeaten = newWins >= 3 && !view.matches.some(m => m.counts && isNew(m.l));
  const launch = (view.settings || {}).launchDate || '';
  // The day before the month began falls in the launch month (or it launched on the 1st).
  const first = !!launch && (launch === `${month}-01` || Ladder.addDays(`${month}-01`, -1).slice(0, 7) === launch.slice(0, 7) && launch.slice(8) !== '01');
  return { n: ladder.length, first, unbeaten, tiles: [
    [on.size, 'played a match'], [won.size, 'won a match'], [clubs.size, plural(clubs.size, 'club', 'clubs')],
    unbeaten ? [`${newWins}/${newWins}`, 'newcomer wins'] : [played.length, plural(played.length, 'match', 'matches')],
  ] };
}

// What to say of days without a result: null for the usual quiet-week words. In the festive break (Settings:
// Festive From / To) it's the break, and on the homepage (rolling) a look back at its month; then, on the homepage,
// the new year, until its first result (four weeks at most).
// { kick, words: [plain, yellow], sub, label: the box's label, tiles }
function quiet(view, wk, rolling = false) {
  const { festiveFrom: a, festiveTo: b } = view.settings || {};
  if (!a || !b || wk.res.length) return null;
  const kick = `Festive break · ${day(a).slice(4)} – ${day(b).slice(4)}`, words = ['Enjoying the', 'festive break'];
  if (!rolling) return wk.from <= b && wk.end >= a ? { kick, words, sub: 'No ladder results that week: many players were taking time off.' } : null;
  const t = view.today;
  if (t >= a && t <= b) {
    const m = monthOf(view, a), month = MONTHS[dt(a).getUTCMonth()];
    if (!m) return { kick, words, sub: 'Many players are taking time off. Any matches played will show here.' };
    const sub = `${m.n} players ${m.first ? 'after our first full month' : 'on the ladder'}${m.unbeaten ? `, and ${month}’s newcomers haven’t lost yet` : ''}.`;
    return { kick, words, sub, label: month, tiles: m.tiles };
  }
  if (t > b && t <= Ladder.addDays(b, 28) && !wk.all.some(m => m.date > b)) {
    return { kick: 'Back from the break', words: ['New year,', 'new climbs'], sub: `The festive break is over. The first results of ${t.slice(0, 4)} will show here.` };
  }
  return null;
}

const api = { week, recent, sub, quiet, how, rankOn, day, range, latestEnd, sundayOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Roundup = api;
})(this);
