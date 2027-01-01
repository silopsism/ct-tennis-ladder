'use strict';
const Ladder = require('./ladder.js');
const Roundup = require('./roundup.js');
// Share links: /s/p/<player>, /s/i/<player> (his invite), /s/f/<fixture id>, /s/r/<date>/<winner>/<loser> and /s/n[/<week's last day>] (News). Each answers with a page
// whose only job is the preview WhatsApp (and the rest) draw from its tags: a title, a line under it and a
// picture. A person who opens the link is sent straight on to the page on the site; the apps that draw the
// preview don't run scripts, so they stay and read the tags.

const SITE = 'Cape Town Challengers Ladder';
// The site's one address. It also answers at the others, which send people (and search engines) here.
const MAIN = 'https://challengersladder.co.za';
const OTHERS = new Set(['www.challengersladder.co.za', 'ladder.salwood.co.za']);
const DEFAULT_LINE = "Year-round men's singles. Players from every club welcome.";
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = iso => { const d = new Date(`${iso}T12:00:00Z`); return isNaN(d) ? '' : `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
// "5pm", "17h00", "5:30 pm" → "17:00", "17:30"; anything else as written.
function time(t) {
  const m = String(t || '').trim().toLowerCase().match(/^(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return String(t || '').trim();
  let h = +m[1];
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;
const photoOf = p => (p.profile && p.profile.photo) || '';
const side = (p, rank) => ({ name: p.name, rank: rank || p.rank || 0, club: p.club || '', photo: photoOf(p) });
const rankName = (p, rank) => `${rank || p.rank ? `#${rank || p.rank} ` : ''}${p.name}`;

// The preview for a share link, or null when there's nothing by that name (the link then opens the site).
// view: the public ladder (players with their approved profiles), moving: ids of matches being moved.
function card(parts, view, moving) {
  const [kind, a, b, c] = parts;
  const P = k => view.players[k];
  if (kind === 'p' && P(a)) {
    // The player's numbers, most telling first: WhatsApp shows about two lines of this.
    const p = P(a), s = p.stats || {}, form = (s.form || []).slice(-5);
    const line = [
      p.frozen ? 'Unavailable for now' : '',
      s.played ? `Won ${s.wins} of ${s.played} (${Math.round((s.winRate || 0) * 100)}%)` : `No matches yet${p.joined ? `, on the ladder since ${day(p.joined).replace(/^\w+ /, '')}` : ''}`,
      s.streak >= 2 ? `${s.streak} wins in a row` : '',
      form.length >= 2 ? `form ${form.join(' ')}` : '',
      p.mv30 > 0 ? `up ${p.mv30} in 30 days` : '',
      p.bestRank && p.rank && p.bestRank < p.rank ? `best #${p.bestRank}` : '',
      s.upsets ? plural(s.upsets, 'upset') : '',
    ].filter(Boolean).join(' · ');
    // The picture: photo, rank and name, then four tiles of numbers.
    const home = (view.settings && view.settings.homeClub) || 'Claremont';
    const tiles = s.played ? [
      ['Record', `${s.wins}–${s.losses}`, false],
      ['Win rate', `${Math.round((s.winRate || 0) * 100)}%`, true],
      s.streak >= 2 ? ['Win streak', String(s.streak), true] : ['Sets', `${s.setsW || 0}–${s.setsL || 0}`, false],
      ['Best rank', p.bestRank ? `#${p.bestRank}` : '–', false],
    ] : [
      ['Joined', p.joined ? day(p.joined).replace(/^\w+ /, '') : '–', false],
      ['Matches', 'None yet', false],
      ['Best rank', p.bestRank ? `#${p.bestRank}` : '–', false],
    ];
    return {
      title: `${rankName(p)}${p.club ? ` · ${p.club}` : ''}`,
      line,
      photo: photoOf(p),
      to: `#/p/${a}`,
      pic: { kind: 'player', name: p.name, rank: p.rank || 0, club: p.club || '', photo: photoOf(p), unavailable: !!p.frozen,
        chip: !p.member ? 'Visitor' : p.club === home ? 'Member' : `${home} member`, tiles },
    };
  }
  if (kind === 'i' && P(a)) {
    // A player's invite: the link he sends a friend. It opens the Join page, which then says who sent it.
    const p = P(a), all = (view.ladder || []).map(P).filter(Boolean);
    const clubs = new Set(all.map(q => String(q.club || '').trim().toLowerCase()).filter(Boolean)).size;
    const played = (view.matches || []).filter(m => m.counts && !m.drawn).length;
    return {
      title: `${p.name} invites you to the ${SITE}`,
      line: DEFAULT_LINE,
      photo: photoOf(p),
      to: `#/invite/${a}`,
      pic: { kind: 'invite', name: p.name, rank: p.rank || 0, club: p.club || '', photo: photoOf(p),
        tiles: [['Players', String(all.length)], ['Matches', String(played)], ['Clubs', String(clubs)]] },
    };
  }
  if (kind === 'f') {
    const f = [...view.fixtures, ...(view.outside || [])].find(x => x.id === a);
    if (!f || !P(f.challenger) || !P(f.defender)) return null;
    if (['played', 'forfeit'].includes(f.status)) {
      const m = view.matches.filter(x => [x.w, x.l].sort().join() === [f.challenger, f.defender].sort().join() && x.date >= (f.issued || ''))
        .sort((x, y) => x.date.localeCompare(y.date))[0];
      if (m) return result(m, P);
    }
    const cp = P(f.challenger), dp = P(f.defender);
    // The match Fixtures shows as its poster says so, as the poster does: the Title match when it's for #1.
    const feature = Ladder.featureMatch([...view.fixtures, ...(view.outside || [])], k => P(k) && P(k).rank, view.today || new Date().toISOString().slice(0, 10), moving) === f;
    const label = !feature ? '' : !f.outside && (dp.rank || f.dRank) === 1 ? 'Title match' : 'Feature match';
    const when = moving.includes(f.id) ? 'Being moved: new time to be agreed'
      : f.status === 'rain' ? `Rained out${f.deadline ? `: replay by ${day(f.deadline)}` : ''}`
      : f.status === 'confirmed' && f.matchDate ? `${day(f.matchDate)}${f.time ? `, ${time(f.time)}` : ''}`
      : ['requested', 'finalising'].includes(f.status) ? 'Challenge being arranged'
      : f.status === 'cancelled' ? 'Cancelled' : '';
    const moved = moving.includes(f.id);
    return {
      title: `${label ? `★ ${label}: ` : ''}${rankName(cp, cp.rank)} v ${rankName(dp, dp.rank)}`,
      line: [f.outside ? f.event || f.label : '', when, f.venue, SITE].filter(Boolean).join(' · '),
      to: `#/fixtures/${encodeURIComponent(f.id)}`,
      pic: {
        kind: 'match',
        kicker: label ? label.toUpperCase() : moved ? 'BEING MOVED' : f.status === 'rain' ? 'RAINED OUT' : f.outside ? f.label.toUpperCase() : 'LADDER CHALLENGE',
        starred: !!label,
        sides: [side(cp), side(dp)],
        pill: moved ? 'New time to be agreed'
          : f.status === 'rain' ? (f.deadline ? `Replay by ${day(f.deadline)}` : 'Replay to be arranged')
          : f.status === 'confirmed' && f.matchDate ? [day(f.matchDate), f.time ? time(f.time) : '', f.venue].filter(Boolean).join(' · ')
          : ['requested', 'finalising'].includes(f.status) ? 'Being arranged' : '',
      },
    };
  }
  if (kind === 'n') {
    // The News page's weekly Round-up: its headline on a newspaper front page.
    const wk = Roundup.week(view, a), t = wk.top, q = t ? null : Roundup.quiet(view, wk), dates = Roundup.range(wk.from, wk.end);
    const n = wk.res.length;
    const foot = !n ? '' : [`${n} ${n === 1 ? 'match' : 'matches'}`, wk.climbed ? `${plural(wk.climbed, 'place')} climbed` : '', wk.fresh.length ? plural(wk.fresh.length, 'new player') : ''].filter(Boolean).join(' · ');
    return {
      title: t ? `${t.text}: the week's round-up` : `The week's round-up: ${dates}`,
      line: [dates, foot, SITE].filter(Boolean).join(' · '),
      to: `#/news/${wk.end}`,
      pic: { kind: 'news', masthead: 'The Challengers Ladder News', kicker: "The week's round-up", dates,
        words: t ? t.words : q ? q.words : ['A quiet week', 'on court'], sub: t ? Roundup.sub(t, x => plural(x, 'place')) : q ? q.sub : 'No ladder results that week.', foot },
    };
  }
  if (kind === 'r') {
    const m = view.matches.find(x => x.date === a && x.w === b && x.l === c);
    return m && P(m.w) && P(m.l) ? result(m, P) : null;
  }
  return null;
}

function result(m, P) {
  const w = P(m.w), l = P(m.l);
  const title = m.drawn ? `${w.name} v ${l.name}${m.score ? ` ${m.score}` : ''}`
    : m.type === 'forfeit' ? `${w.name} beat ${l.name} by walkover`
    : `${w.name} beat ${l.name}${m.score ? ` ${m.score}` : ''}`;
  const what = m.drawn ? 'Match to be finished' : !m.counts ? m.label || 'Friendly'
    : m.placed ? `${w.name} is placed at #${m.placed}`
    : m.moved ? ((m.to || m.lRank) === 1 ? `${w.name} is the new #1` : `${w.name} climbs to #${m.to || m.lRank}`)
    : m.wRank && m.lRank && m.wRank < m.lRank ? `${w.name} holds #${m.wRank}` : '';
  return {
    title,
    line: [day(m.date), what, SITE].filter(Boolean).join(' · '),
    photo: !m.drawn && photoOf(w),
    to: `#/results/m/${encodeURIComponent(`${m.date}~${m.w}~${m.l}`)}`,
    // The ranks are the ones they had going into the match.
    pic: {
      kind: 'result',
      kicker: `${m.drawn ? 'NO RESULT YET' : !m.counts ? String(m.label || 'Friendly').toUpperCase() : 'RESULT'} · ${day(m.date).toUpperCase()}`,
      sides: [side(w, m.wRank), side(l, m.lRank)],
      vs: m.drawn ? 'v' : 'beat',
      dim: !m.drawn,
      note: m.drawn ? '' : m.placed ? `PLACED AT #${m.placed}` : m.moved ? ((m.to || m.lRank) === 1 ? 'THE NEW #1' : `CLIMBS TO #${m.to || m.lRank}`) : 'WON',
      score: m.type === 'forfeit' ? 'Walkover' : m.score || '',
    },
  };
}

// Where a page asked for at another of the site's addresses (or over plain http) should be opened instead, or ''.
// Pages only: files and /api/ still answer everywhere, so a tab already open at an old address keeps working.
// Browsers carry the part after # across by themselves, so old links to #/me/… and the rest still land.
// cf-visitor is Cloudflare's note of what the visitor used; the proxies behind it always say http.
function moveTo(method, headers, url) {
  if (!['GET', 'HEAD'].includes(method) || !(url.pathname === '/' || url.pathname === '/index.html' || url.pathname.startsWith('/s/'))) return '';
  const host = String(headers.host || '').toLowerCase().replace(/:\d+$/, '');
  const plain = host === new URL(MAIN).host && /"scheme":\s*"http"/.test(String(headers['cf-visitor'] || ''));
  if (!OTHERS.has(host) && !plain) return '';
  return `${MAIN}${url.pathname === '/index.html' ? '/' : url.pathname}${url.search}`;
}

// The page for a share link. site: "https://challengersladder.co.za"; picture: the site's own card's path.
// drawn: the address of the card's own drawn picture, when the server can draw it.
function page(c, site, self, picture, drawn) {
  c = c || { title: SITE, line: DEFAULT_LINE, to: '' };
  const big = drawn || !c.photo;
  const img = drawn ? `${site}${drawn}` : c.photo ? `${site}${c.photo}` : `${site}${picture}`;
  const to = `/${c.to}`;
  // Which kind of share link it was (p, i, f, r, n), for the site's count of where visits come from: kept in this
  // tab only, and read once by the page it opens.
  const kind = (/^\/s\/([a-z])\b/.exec(self || '') || [])[1] || '';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(c.title)}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${esc(c.line)}">
<meta property="og:site_name" content="${SITE}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(c.title)}">
<meta property="og:description" content="${esc(c.line)}">
<meta property="og:url" content="${esc(site + self)}">
<meta property="og:image" content="${esc(img)}">
${big ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:type" content="image/jpeg">\n' : ''}<meta property="og:image:alt" content="${esc(drawn || c.photo ? c.title : SITE)}">
<meta name="twitter:card" content="${big ? 'summary_large_image' : 'summary'}">
<meta name="theme-color" content="#24503a">
<script>try{sessionStorage.setItem('ladder-from',${JSON.stringify(`s-${kind}`)})}catch(e){}location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')});</script>
<style>body{background:#24503a;color:#fff8ee;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0}a{color:#d9e64a}</style>
</head><body><p><a href="${esc(to)}">Open the ${SITE}</a></p></body></html>`;
}

module.exports = { card, page, moveTo, SITE, MAIN, DEFAULT_LINE, time, day };
