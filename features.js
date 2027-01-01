// The stats in a feature article (News, a Q&A with one player): worked out from the public ladder (the same data
// the site reads) for one player. The admin's editor works them out live for its preview; the server works them
// out when the article is published and keeps them with it (stories.js), so they stay as they were that day.
//
// In the article's text a stat is a paragraph of its own: [stat: climb], or with the Director's own heading,
// [stat: climb | Sliding while winning]. A question is a paragraph starting "Q:".

(function (root) {
'use strict';

const Ladder = typeof module !== 'undefined' && module.exports ? require('./ladder.js') : root.Ladder;

const BLOCKS = [
  { key: 'climb', label: 'Ladder position' },
  { key: 'pressure', label: 'Under pressure' },
  { key: 'win', label: 'Biggest win' },
  { key: 'standing', label: 'Where they stand' },
];
// One big number, shown large: whichever of these the Director picks.
const NUMBERS = [
  { key: 'record', label: 'Won and lost', cap: 'Matches won and lost' },
  { key: 'sets', label: 'Sets', cap: 'Sets won and lost' },
  { key: 'games', label: 'Games', cap: 'Games won and lost' },
  { key: 'streak', label: 'Best streak', cap: 'Longest winning streak, in matches' },
  { key: 'places', label: 'Places gained', cap: 'Places gained by beating someone higher' },
];
const KEYS = [...BLOCKS, ...NUMBERS].map(b => b.key);
const TOP = 10; // Where they stand only lists the top ten places

// One paragraph of a feature: { q } a question, { stat, head } a stat, or { text }.
function part(t) {
  const s = /^\[\s*stat\s*:\s*([a-z]+)\s*(?:\|\s*(.*?)\s*)?\]$/i.exec(t);
  if (s && KEYS.includes(s[1].toLowerCase())) return { stat: s[1].toLowerCase(), head: s[2] || '' };
  const q = /^Q\s*:\s*(.+)$/i.exec(t);
  return q ? { q: q[1] } : { text: t };
}

// How a match was decided, from its score (winner's side first): { a, b, tb } for a deciding set or 10-point
// tie-break played to the end, else null. Also whether the winner lost the first set.
function decider(score) {
  const s = String(score || '');
  if (!s || /ret/i.test(s)) return null;
  const sets = s.match(/\[?\d+-\d+\]?/g) || [];
  if (sets.length < 3) return null;
  const last = sets[sets.length - 1], [a, b] = last.replace(/[[\]]/g, '').split('-').map(Number);
  return { a, b, tb: last[0] === '[' };
}
const fromBehind = score => { const m = /^\s*(\d+)-(\d+)/.exec(String(score || '')); return !!m && +m[1] < +m[2]; };

// Every stat for one player, or null if there's no such player. A stat there isn't enough for yet is null.
function stats(view, k) {
  const p = view && view.players && view.players[k];
  if (!p) return null;
  const today = view.today, s = p.stats || {};
  // A forfeit isn't a win or a loss, so it's in none of these. Oldest first.
  const mine = (view.matches || []).filter(m => m.counts && m.type !== 'forfeit' && (m.w === k || m.l === k)).slice().reverse().sort((a, b) => a.date.localeCompare(b.date));
  const wins = mine.filter(m => m.w === k);

  // Their place over time, with the wins on it.
  let climb = null;
  const h = Ladder.sinceRestart(p.history, p.since).slice();
  if (p.rank && h.length && h.some(v => v[1] !== h[0][1])) {
    if (h[h.length - 1][0] < today) h.push([today, p.rank]);
    const at = d => { let r = h[0][1]; for (const [x, v] of h) if (x <= d) r = v; return r; };
    const ranks = h.map(v => v[1]);
    climb = { h, best: Math.min(...ranks), low: Math.max(...ranks), wins: wins.filter(m => m.date >= h[0][0]).map(m => ({ d: m.date, o: m.l, r: at(m.date) })) };
  }

  // Deciding sets and tie-breaks: the latest five, and the count of them all.
  const dec = mine.map(m => ({ m, x: decider(m.score) })).filter(v => v.x).map(({ m, x }) => m.w === k
    ? { d: m.date, o: m.l, won: true, us: x.a, them: x.b, tb: x.tb } : { d: m.date, o: m.w, won: false, us: x.b, them: x.a, tb: x.tb });
  const back = wins.filter(m => fromBehind(m.score)).length;
  const pressure = dec.length ? { won: dec.filter(x => x.won).length, lost: dec.filter(x => !x.won).length, allTb: dec.every(x => x.tb), back, tbW: s.tbW || 0, tbL: s.tbL || 0, list: dec.slice(-5) } : null;

  // The win that took them up the most places; with none that did, the one over the highest-placed player.
  let win = null;
  for (const m of wins) {
    const better = !win || (m.moved || 0) > (win.moved || 0) || ((m.moved || 0) === (win.moved || 0) && (m.lRank || 999) < (win.lRank || 999));
    if (better) win = m;
  }
  if (win) {
    const f = (view.fixtures || []).find(x => x.status === 'played' && x.matchDate === win.date && [x.challenger, x.defender].sort().join() === [win.w, win.l].sort().join());
    win = { d: win.date, o: win.l, score: win.score || '', from: win.wRank || 0, to: (win.moved && win.to) || win.lRank || 0, up: win.moved || 0, venue: (f && f.venue && Ladder.clubOf(f.venue)) || '' };
  }

  // Their place among everyone on the ladder: the four best, top ten only.
  const all = Object.values(view.players).filter(x => x.rank && x.stats).map(x => x.stats);
  const place = (label, f, show) => {
    const v = f(s);
    if (!(v > 0)) return null;
    return { label, pos: 1 + all.filter(x => f(x) > v).length, tied: all.filter(x => f(x) === v).length > 1, v: show ? show(v) : String(v) };
  };
  const rate = x => x.wins + x.losses >= 3 && x.winRate >= 0.5 ? x.winRate : 0; // from three matches, as on the Stats page; under half isn't one to show off
  const standing = !p.rank ? [] : [
    place('Matches won', x => x.wins),
    place('Win rate', rate, v => `${Math.round(v * 100)}%`),
    place('Longest winning streak', x => x.bestStreak > 1 ? x.bestStreak : 0, v => `${v} in a row`),
    place('Places gained by beating someone higher', x => x.spotsGained),
    place('Sets won', x => x.setsW),
    place('Games won', x => x.gamesW),
    place('Matches played', x => x.wins + x.losses),
  ].filter(x => x && x.pos <= TOP).map((x, i) => ({ x, i })).sort((a, b) => a.x.pos - b.x.pos || a.x.tied - b.x.tied || a.i - b.i).slice(0, 4).map(v => v.x);

  const pair = (a, b) => a + b > 0 ? `${a}–${b}` : null;
  return {
    player: k, at: today, rank: p.rank || 0, of: (view.ladder || []).length,
    climb, pressure, win, standing: standing.length ? standing : null,
    record: pair(s.wins || 0, s.losses || 0), sets: pair(s.setsW || 0, s.setsL || 0), games: pair(s.gamesW || 0, s.gamesL || 0),
    streak: s.bestStreak > 1 ? String(s.bestStreak) : null, places: s.spotsGained > 0 ? `+${s.spotsGained}` : null,
  };
}

const api = { stats, part, decider, BLOCKS, NUMBERS, KEYS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Features = api;
})(this);
