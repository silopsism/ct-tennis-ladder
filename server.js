// Cape Town Challengers Ladder: serves the site and a small read-only API, with no dependencies.
// The Google Sheet is read here on the server (never in the browser), so full names, phone numbers and
// emails in it stay private: the page only ever gets display names ("David A.") and public stats.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Ladder = require('./ladder.js');
const Profiles = require('./profiles.js');
const Rules = require('./rules.js');
const Ask = require('./ask.js');
const Awards = require('./awards.js');
const Bookings = require('./bookings.js');
const Weather = require('./weather');
const Traffic = require('./traffic.js');
const Commentary = require('./commentary.js');
const Reactions = require('./reactions.js');
const Stories = require('./stories.js');
const Features = require('./features.js');
const Share = require('./share.js');
const Push = require('./push.js');
const vm = require('vm');

const PORT = +process.env.PORT || 8419;
const ROOT = __dirname;
const SHEET_ID = process.env.SHEET_ID || '';
const SERVICE_ACCOUNT = process.env.GOOGLE_SERVICE_ACCOUNT || ''; // the key's JSON, or a path to it
const ADMIN_KEY = process.env.ADMIN_KEY || (process.env.NODE_ENV === 'production' ? '' : 'dev');
const CACHE_SECONDS = +process.env.CACHE_SECONDS || 60;
const TIME_ZONE = 'Africa/Johannesburg';
const TABS = ['Players', 'Fixtures', 'Matches', 'Challenges', 'Freezes', 'Adjustments', 'Settings', 'Badges'];
// The Director's own pages, written in the sheet as one paragraph per row (column A). Public text, so it's
// sent to the site as is; pages.js turns it into headings, lists and links.
const PAGE_TABS = { about: 'About', join: 'Join', how: 'How it Works', rankings: 'Behind The Rankings' };
// For trying the site out locally: DATA_DIR reads the tabs from CSV files in another folder instead of
// sample/ (e.g. an export of the real sheet), and TODAY pretends it's another day (e.g. 2026-12-03).
const DATA_DIR = process.env.DATA_DIR || '';
// Player profiles (answers and photos) live here, outside the sheet. On the server this must be a
// persistent folder (Coolify: Persistent Storage mounted at /app/profiles), or a redeploy loses them.
// Locally it defaults to ./profiles. PROFILE_DIR=off switches profiles off.
const PROFILE_DIR = process.env.PROFILE_DIR === 'off' ? '' : process.env.PROFILE_DIR || path.join(__dirname, 'profiles');
// Local testing only: every "Send profile link" WhatsApp goes to this number instead of the player's.
const TEST_WHATSAPP = process.env.TEST_WHATSAPP || '';
// Achievement badges (awards.js). The rules are secret: BADGE_SECRET unlocks secret.enc (see tools/secret.js),
// and BADGE_PAGE_KEY is the password for the owner's own page of every badge (#/badges). Without the first,
// only the Director's own badges (the sheet's Badges tab) are given.
// Whether players see badges on profiles is a switch on the owner's page, kept in badge-settings.json next to
// the profiles (persistent storage, so it survives a redeploy). Until it's first used: off on the live site, on
// locally. While off, badges are still worked out, for the owner's page.
const BADGE_SETTINGS = PROFILE_DIR ? path.join(PROFILE_DIR, 'badge-settings.json') : '';
// Site feedback (the footer's Feedback link): kept next to the profiles, never in the sheet, and read only on the
// owner's page (#/feedback/inbox, the owner key), so it reaches the site's builder without landing on the Director.
const FEEDBACK_FILE = PROFILE_DIR ? path.join(PROFILE_DIR, 'feedback.json') : '';
const readFeedback = () => { try { return JSON.parse(fs.readFileSync(FEEDBACK_FILE, 'utf8')).items || []; } catch { return []; } };
const writeFeedback = items => { const tmp = `${FEEDBACK_FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ items }, null, 1)); fs.renameSync(tmp, FEEDBACK_FILE); };
const FEEDBACK_KINDS = ['Something’s wrong', 'An idea', 'Other'];
let badgeSettings = {};
try { if (BADGE_SETTINGS) badgeSettings = JSON.parse(fs.readFileSync(BADGE_SETTINGS, 'utf8')); } catch { /* not set yet */ }
const badgesPublic = () => typeof badgeSettings.public === 'boolean' ? badgeSettings.public : process.env.NODE_ENV !== 'production';
function setBadgesPublic(on) {
  badgeSettings = { ...badgeSettings, public: !!on, changed: new Date().toISOString() };
  if (BADGE_SETTINGS) { const tmp = `${BADGE_SETTINGS}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(badgeSettings)); fs.renameSync(tmp, BADGE_SETTINGS); }
}
const BADGE_PAGE_KEY = process.env.BADGE_PAGE_KEY || (process.env.NODE_ENV === 'production' ? '' : 'dev');
const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(process.env.TODAY || '') ? process.env.TODAY : '';

// ---------- reading the sheet ----------

function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function fromFolder(dir) {
  const tabs = {};
  for (const t of [...TABS, ...Object.values(PAGE_TABS)]) {
    const f = path.join(dir, `${t}.csv`);
    tabs[t] = fs.existsSync(f) ? parseCSV(fs.readFileSync(f, 'utf8')) : [];
  }
  return tabs;
}
async function fromSample() { return fromFolder(DATA_DIR || path.join(ROOT, 'sample')); }

// Until the first real fixture or result is in the sheet, Fixtures, Results and Stats show the made-up
// sample matches (clearly labelled) so people can see how the site will work. The ladder itself is real.
const hasRows = rows => (rows || []).slice(1).some(r => (r || []).some(c => String(c ?? '').trim() && !/^(true|false)$/i.test(String(c).trim())));
const started = tabs => hasRows(tabs.Fixtures) || hasRows(tabs.Matches) || hasRows(tabs.Challenges);
function exampleView(day) {
  const model = Ladder.build(fromFolder(path.join(ROOT, 'sample')), day);
  return Ladder.publicView(model, { source: 'sample', updated: new Date().toISOString() });
}

// Sheet shared as "anyone with the link can view". The ID is only known to the server.
async function fromLinkShared() {
  const tabs = {};
  await Promise.all(TABS.map(async t => {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(t)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Sheet tab ${t}: HTTP ${res.status}`);
    const text = await res.text();
    if (/^\s*</.test(text)) throw new Error('The sheet isn\'t shared as "anyone with the link can view"');
    tabs[t] = parseCSV(text);
  }));
  // The page tabs are optional: a missing one leaves the site's own wording in place.
  await Promise.all(Object.values(PAGE_TABS).map(async t => {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=0&sheet=${encodeURIComponent(t)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const text = res.ok ? await res.text() : '';
      tabs[t] = /^\s*</.test(text) ? [] : parseCSV(text);
    } catch { tabs[t] = []; }
  }));
  return tabs;
}

// Private sheet shared with a Google service account.
let token = { value: '', expires: 0 };
async function googleToken() {
  if (token.value && token.expires > Date.now() + 60000) return token.value;
  const raw = SERVICE_ACCOUNT.trim().startsWith('{') ? SERVICE_ACCOUNT : fs.readFileSync(SERVICE_ACCOUNT, 'utf8');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    // Only files shared with the service account: the sheet (read, and new Players rows from the admin page,
    // which needs it shared as Editor) and the rules doc (read-only).
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google sign-in failed: ${body.error_description || body.error || res.status}`);
  token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return token.value;
}
async function fromServiceAccount() {
  const auth = { Authorization: `Bearer ${await googleToken()}` };
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;
  const meta = await fetch(`${base}?fields=sheets.properties.title`, { headers: auth, signal: AbortSignal.timeout(15000) }).then(r => r.json());
  if (meta.error) throw new Error(`Sheet: ${meta.error.message}`);
  // Tab names are matched ignoring case, so "How It Works" still counts as the How it Works page.
  const titles = new Map(meta.sheets.map(s => [s.properties.title.toLowerCase(), s.properties.title]));
  const want = [...TABS, ...Object.values(PAGE_TABS)].filter(t => titles.has(t.toLowerCase()));
  const q = want.map(t => `ranges=${encodeURIComponent(`'${titles.get(t.toLowerCase()).replace(/'/g, "''")}'`)}`).join('&');
  const data = await fetch(`${base}/values:batchGet?${q}&valueRenderOption=FORMATTED_VALUE`, { headers: auth, signal: AbortSignal.timeout(15000) }).then(r => r.json());
  if (data.error) throw new Error(`Sheet: ${data.error.message}`);
  const tabs = Object.fromEntries(TABS.map(t => [t, []]));
  data.valueRanges.forEach((v, i) => { tabs[want[i]] = v.values || []; });
  return tabs;
}

const source = !SHEET_ID ? (DATA_DIR ? 'local' : 'sample') : SERVICE_ACCOUNT ? 'service-account' : 'link';
const load = { sample: fromSample, local: fromSample, link: fromLinkShared, 'service-account': fromServiceAccount }[source];

// Adding a player from the Director's admin page: one new row at the end of the Players tab, with the day he
// joins and the place he goes in at. Nothing else in the sheet is touched (the site moves everyone below him down
// itself). For the real sheet the service account must be an Editor of it; locally it's the DATA_DIR folder's
// Players.csv.
const canAddPlayers = source === 'service-account' || source === 'local';
const headKey = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const csvCell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
// Calls to the Sheets API for the site's few writes, with a plain message when the sheet isn't shared for editing.
async function sheetsCall(url, init = {}) {
  const auth = { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': 'application/json' };
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}${url}`, { headers: auth, signal: AbortSignal.timeout(15000), ...init });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) {
    const raw = SERVICE_ACCOUNT.trim().startsWith('{') ? SERVICE_ACCOUNT : fs.readFileSync(SERVICE_ACCOUNT, 'utf8');
    throw new Error(`The site can't write to the sheet yet: share it with ${JSON.parse(raw).client_email} as an Editor.`);
  }
  if (!res.ok) throw new Error(`Sheet: ${(body.error && body.error.message) || res.status}`);
  return body;
}
// Columns the sheet fills in by itself: a formula in the header cell (like Full Name's ARRAYFORMULA). Typing into
// any cell below one stops the formula filling the column, so the site never writes there.
async function formulaColumns(title) {
  const r = await sheetsCall(`/values/${encodeURIComponent(`'${title.replace(/'/g, "''")}'!1:1`)}?valueRenderOption=FORMULA`);
  return new Set(((r.values || [])[0] || []).map((v, i) => String(v).startsWith('=') ? i : -1).filter(i => i >= 0));
}
// A date the site writes ("2026-12-04") goes in as a real date, like the Director's own: the day number Sheets
// counts from 30 Dec 1899, shown as yyyy-mm-dd. As text it would sit left-aligned and sort as text.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const sheetDay = v => {
  if (!ISO_DAY.test(String(v))) return v;
  const t = Date.parse(`${v}T00:00:00Z`);
  return isNaN(t) ? v : Math.round((t - Date.UTC(1899, 11, 30)) / 864e5);
};
const dayFormat = (sheetId, row, col) => ({ repeatCell: {
  range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col, endColumnIndex: col + 1 },
  cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } }, fields: 'userEnteredFormat.numberFormat',
} });
async function appendRow(tabName, values) {
  if (source === 'local') {
    const file = path.join(DATA_DIR, `${tabName}.csv`), text = fs.readFileSync(file, 'utf8');
    fs.appendFileSync(file, (text.endsWith('\n') ? '' : '\n') + values.map(csvCell).join(',') + '\n');
    return;
  }
  // Not Google's "append", which guesses where the list ends and can be thrown by a stray space or a gap: the
  // site finds the last row with anything real in it, writes to the row after by its number (adding rows to the
  // tab first if it's full), then reads it back.
  const api = '', call = sheetsCall;
  const meta = await call(`${api}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`);
  const tab = meta.sheets.map(x => x.properties).find(x => x.title.trim().toLowerCase() === tabName.toLowerCase());
  if (!tab) throw new Error(`The sheet has no ${tabName} tab.`);
  const a1 = r => encodeURIComponent(`'${tab.title.replace(/'/g, "''")}'!${r}`);
  const row = Ladder.nextFreeRow((await call(`${api}/values/${a1('A1:ZZ')}`)).values || []);
  const have = tab.gridProperties.rowCount;
  if (row > have) {
    await call(`${api}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: row - have + 20 } }] }) });
  }
  const computed = await formulaColumns(tab.title);
  const send = values.map((v, i) => computed.has(i) ? null : v); // null: Google leaves that cell as it is
  // The new row looks like the one above it (alignment, text and date columns), and its dates are real dates.
  const fmt = [];
  if (row > 2) {
    const span = r => ({ sheetId: tab.sheetId, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 0, endColumnIndex: values.length });
    fmt.push({ copyPaste: { source: span(row - 1), destination: span(row), pasteType: 'PASTE_FORMAT' } });
  }
  send.forEach((v, i) => { if (v !== null && sheetDay(v) !== v) fmt.push(dayFormat(tab.sheetId, row, i)); });
  if (fmt.length) await call(`${api}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: fmt }) });
  await call(`${api}/values/${a1(`A${row}`)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [send.map(v => v === null ? null : sheetDay(v))] }) });
  const back = ((await call(`${api}/values/${a1(`A${row}:ZZ${row}`)}`)).values || [[]])[0] || [];
  if (send.some((v, i) => v !== null && String(v) !== '' && String(back[i] ?? '').trim().toLowerCase() !== String(v).trim().toLowerCase())) { // a tick reads back as TRUE
    throw new Error(`The new row (row ${row} of the ${tab.title} tab) didn't read back as written: check it in the sheet.`);
  }
  return row;
}
const appendPlayerRow = values => appendRow('Players', values);
// What adding this player would do, without doing it: { error } or { values, name, rank, moved, joined }.
function planPlayer(d, f) {
  const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const first = clean(f.first), last = clean(f.last), display = clean(f.display), club = clean(f.club), phone = clean(f.phone), pass = clean(f.passUntil);
  if (!first || !last) return { error: 'Fill in their first and last name.' };
  const same = [...d.model.players.values()].find(p => `${p.first} ${p.last}`.replace(/\s+/g, ' ').trim().toLowerCase() === `${first} ${last}`.toLowerCase());
  if (same) return { error: `${first} ${last} is already on the Players tab (row ${same.row}).`, existing: same.id };
  const size = d.model.ladder.length;
  const at = clean(f.position) ? parseInt(f.position, 10) : 0;
  if (clean(f.position) && !(at >= 1 && at <= size + 1)) return { error: `The place they go in at is a number from 1 to ${size + 1}, or blank for the bottom.` };
  if (pass && !/^\d{4}-\d{2}-\d{2}$/.test(pass)) return { error: 'Visitor pass until: a date like 2027-06-30.' };
  const launch = d.model.settings.launchDate || '';
  const joined = launch > d.day ? launch : d.day;
  const head = (d.tabs.Players[0] || []).map(headKey);
  const ids = d.tabs.Players.slice(1).map(r => String(r[head.indexOf('id')] || '')).filter(x => /^P\d+$/.test(x)).map(x => +x.slice(1));
  const id = head.includes('id') ? `P${String(Math.max(0, ...ids) + 1).padStart(2, '0')}` : '';
  const cell = {
    id, fullname: `${first} ${last}`, firstname: first, lastname: last, displayname: display, club,
    member: f.member === undefined ? (/claremont/i.test(club) ? 'Y' : 'N') : f.member ? 'Y' : 'N',
    joined, entryposition: at || '', visitorpassuntil: pass, passuntil: pass, phone, mobile: phone, cell: phone,
    invitedby: '',
  };
  // Invited by: the player whose invite link brought him, written as his full name.
  if (clean(f.invitedBy)) {
    const by = [...d.model.players.values()].find(q => [`${q.first} ${q.last}`, q.name, q.displayOverride].some(n => n && clean(n).toLowerCase() === clean(f.invitedBy).toLowerCase()));
    if (!by) return { error: `Invited by: nobody called “${clean(f.invitedBy)}” is on the Players tab.` };
    if (!head.includes('invitedby')) return { error: 'The Players tab has no Invited By column, so leave Invited by blank, or add the column to the sheet first.' };
    cell.invitedby = `${clean(by.first)} ${clean(by.last)}`;
  }
  const values = head.map(h => cell[h] ?? '');
  const after = Ladder.build({ ...d.tabs, Players: [...d.tabs.Players, values] }, d.day, d.opts);
  const newId = id || `${first} ${last}`;
  const rank = after.ladder.indexOf(newId) + 1;
  const was = new Map(d.model.ladder.map((pid, i) => [pid, i + 1]));
  const moved = after.ladder.map((pid, i) => ({ pid, now: i + 1 })).filter(x => was.has(x.pid) && was.get(x.pid) !== x.now).map(x => d.model.players.get(x.pid).name);
  if (display && !head.includes('displayname')) return { error: 'The Players tab has no Display name column, so leave Display name blank, or add the column to the sheet first.' };
  const shown = after.players.get(newId)?.name || '';
  return { values, name: `${first} ${last}`, shown, rank, moved, joined, size };
}
// Editing a player from the Director's Players tab. Only his own row changes, and only the cells that differ. A new
// name is also written into every cell of the other tabs that names him, so his fixtures, freezes and badges stay
// his. A new place on the ladder is planPlace's: his Entry Position, or a row on the Adjustments tab.
const REF_TABS = ['Fixtures', 'Matches', 'Challenges', 'Freezes', 'Adjustments', 'Badges', 'Players'];
// Players: only its Invited By column names another player.
const isRefColumn = h => /player|challenger|defender|winner|invited/.test(h);
const EDIT_FIELDS = [
  ['firstname', 'First name', []], ['lastname', 'Last name', []], ['displayname', 'Display name', []], ['club', 'Club', []],
  ['member', 'Member', []], ['phone', 'Phone', ['mobile', 'cell']], ['visitorpassuntil', 'Visitor pass until', ['passuntil']],
];
const tidy = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const yes = v => /^(y|yes|true|1)$/i.test(tidy(v));
// Every player for the picker, in ladder order, with what the edit form shows.
function playerList(d) {
  const rank = new Map(d.model.ladder.map((id, i) => [id, i + 1]));
  const off = new Map((d.model.offNow || []).map(x => [x.id, x.from]));
  return [...d.model.players.values()].map(p => ({
    id: p.id, first: tidy(p.first), last: tidy(p.last), name: p.name, display: p.displayOverride, club: p.club,
    member: p.member, phone: p.phone, passUntil: p.passUntil, rank: rank.get(p.id) || 0,
    off: off.get(p.id) || undefined, canDelete: !rowsNaming(d.tabs, p).length, // off the ladder since; named nowhere else
  })).sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6) || a.name.localeCompare(b.name));
}
// Moving him to another place on the ladder, without doing it: null (no change), { error }, or
// { how, from, to, entry, cells, append, moved }.
// - If correcting where he went in changes nothing for anyone else (every result, the ranks it was played at and
//   every other player's movements come out the same, and no new warnings), his Entry Position is corrected, as if
//   he'd gone in there: nothing public says he was moved. Results between other players that moved nobody don't
//   stand in the way. An earlier Move to for him today (a first try at this) is cleared.
// - Otherwise his start stays as it was, and he's moved from today by an Adjustments row (Move to), which the
//   ladder's movements show (quietly before Placements From: quiet: true). An existing Move to for him today is changed rather than adding a second.
function planPlace(tabs, model, p, target, opts) {
  const size = model.ladder.length, from = model.ladder.indexOf(p.id) + 1, day = model.today;
  if (!from) return { error: `${p.name} isn't on the ladder today, so their place can't be changed here.` };
  if (!(Number.isInteger(target) && target >= 1 && target <= size)) return { error: `Their place on the ladder is a number from 1 to ${size}.` };
  if (target === from) return null;
  const was = new Map(model.ladder.map((id, i) => [id, i + 1]));
  const moved = after => after.ladder.map((id, i) => ({ id, now: i + 1 })).filter(x => x.id !== p.id && was.has(x.id) && was.get(x.id) !== x.now)
    .map(x => ({ name: model.players.get(x.id).name, was: was.get(x.id), now: x.now }));
  const withCells = cells => {
    const t = JSON.parse(JSON.stringify(tabs));
    for (const c of cells) { const r = t[c.tab][c.row - 1] || (t[c.tab][c.row - 1] = []); r[c.col] = c.value; }
    return t;
  };
  const head = (tabs.Players[0] || []).map(headKey), entryCol = head.indexOf('entryposition');
  const rows = tabs.Adjustments || [], ah = (rows[0] || []).map(headKey), col = k => ah.indexOf(k);
  const names = new Set([`${tidy(p.first)} ${tidy(p.last)}`, p.name, p.id, p.displayOverride].map(n => tidy(n).toLowerCase()).filter(Boolean));
  // His Move to row from today, if there is one (an earlier correction).
  const at = col('date') < 0 || col('player') < 0 ? -1
    : rows.findIndex((r, i) => i > 0 && Ladder.parseDate(r[col('date')]) === day && names.has(tidy(r[col('player')]).toLowerCase()) && /move|place|set|rejoin/i.test(String(r[col('action')] || '')));
  if (p.joined && entryCol >= 0) {
    // Everything public about the others: each result (who, whether and how far it moved anyone, the ranks it was
    // played at, his own rank aside), the other players' movements, and the warnings.
    const others = m => JSON.stringify([
      m.matches.map(x => [x.row, x.w, x.l, x.counts, x.moved || 0, x.placed || 0, x.penalty || 0, x.w === p.id ? 0 : x.wRank, x.l === p.id ? 0 : x.lRank]),
      m.movements.filter(x => x.id !== p.id).map(x => [x.date, x.kind, x.id, x.text]),
      m.warnings.map(w => w.text).sort(),
    ]);
    const now = others(model);
    const clear = at > 0 ? ah.map((h, c) => ({ tab: 'Adjustments', row: at + 1, col: c, value: '' })) : [];
    // The Entry Position that puts him there: usually the place itself, unless others went in above him since.
    const tries = [...Array(size + 1).keys()].map(i => i + 1).sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
    for (const e of tries) {
      const cells = [{ tab: 'Players', row: p.row, col: entryCol, value: e }, ...clear];
      const after = Ladder.build(withCells(cells), day, opts);
      if (after.ladder.indexOf(p.id) + 1 !== target) continue;
      if (others(after) === now) return { how: 'entry', from, to: target, entry: { was: p.entry || '', now: e }, cells, moved: moved(after), cleared: at > 0 || undefined };
      break; // the start that puts him there changes something for someone else: move him from today instead
    }
  }
  if (['date', 'player', 'action', 'spots'].some(k => col(k) < 0)) return { error: 'Changing where they went in would change other results, so this needs a row on the Adjustments tab, and that tab needs Date, Player, Action and Spots columns.' };
  let cells = [], append = null, t;
  if (at > 0) {
    cells = [{ tab: 'Adjustments', row: at + 1, col: col('spots'), value: target }];
    t = withCells(cells);
  } else {
    const cell = { date: day, player: `${tidy(p.first)} ${tidy(p.last)}`, action: 'Move to', spots: target, reason: 'place corrected' };
    append = ah.map(h => cell[h] ?? '');
    t = { ...tabs, Adjustments: [...rows, append] };
  }
  const after = Ladder.build(t, day, opts);
  if (after.ladder.indexOf(p.id) + 1 !== target) return { error: `Moving ${p.name} to #${target} didn't come out right, so nothing was changed. Add a Move to row on the Adjustments tab by hand.` };
  return { how: 'adjust', from, to: target, cells, append, moved: moved(after), quiet: !!model.settings.placementsFrom && day < model.settings.placementsFrom || undefined };
}

// What editing him would do, without doing it: { error } or { name, changes, cells, refs, place, append }.
// cells: [{ tab, row, col, value }] with sheet row numbers (from 1) and column indexes (from 0).
function planEdit(tabs, model, f, opts) {
  const p = model.players.get(f.edit);
  if (!p) return { error: "That player isn't on the Players tab any more. Refresh the page." };
  const want = {
    firstname: tidy(f.first), lastname: tidy(f.last), displayname: tidy(f.display), club: tidy(f.club),
    member: f.member ? 'Y' : 'N', phone: tidy(f.phone), visitorpassuntil: tidy(f.passUntil),
  };
  if (!want.firstname || !want.lastname) return { error: 'Fill in their first and last name.' };
  if (want.visitorpassuntil && !/^\d{4}-\d{2}-\d{2}$/.test(want.visitorpassuntil)) return { error: 'Visitor pass until: a date like 2027-06-30.' };
  const full = `${want.firstname} ${want.lastname}`;
  const other = [...model.players.values()].find(q => q.id !== p.id && `${tidy(q.first)} ${tidy(q.last)}`.toLowerCase() === full.toLowerCase());
  if (other) return { error: `There's already a ${full} on the Players tab (row ${other.row}).` };
  const head = (tabs.Players[0] || []).map(headKey), row = tabs.Players[p.row - 1] || [];
  if (tidy(row[head.indexOf('firstname')]) !== tidy(p.first) || tidy(row[head.indexOf('lastname')]) !== tidy(p.last)) {
    return { error: 'The Players tab changed while you were editing. Refresh the page and try again.' };
  }
  const cells = [], changes = [];
  for (const [k, label, alt] of EDIT_FIELDS) {
    let col = head.indexOf(k);
    for (const a of alt) if (col < 0) col = head.indexOf(a);
    const v = want[k];
    if (col < 0) { if (v && k !== 'member') return { error: `The Players tab has no ${label} column, so that can't be saved.` }; continue; }
    const was = tidy(row[col]);
    if (k === 'member' ? (was ? yes(was) : p.member) === (v === 'Y') : was === v) continue;
    cells.push({ tab: 'Players', row: p.row, col, value: v });
    changes.push({ field: label, was: k === 'member' ? (p.member ? 'Y' : 'N') : was, now: v });
  }
  const renamed = full !== `${tidy(p.first)} ${tidy(p.last)}`;
  const fullCol = head.indexOf('fullname');
  if (renamed && fullCol >= 0) cells.push({ tab: 'Players', row: p.row, col: fullCol, value: full });
  // The names other tabs may use for him today.
  const refs = [];
  if (renamed || changes.some(c => c.field === 'Display name')) {
    const namesOf = q => [`${tidy(q.first)} ${tidy(q.last)}`, q.name, q.displayOverride, q.id].map(n => tidy(n).toLowerCase()).filter(Boolean);
    const taken = new Set([...model.players.values()].filter(q => q.id !== p.id).flatMap(namesOf));
    const names = new Set(namesOf(p).filter(n => !taken.has(n))); // a name two players answer to is left alone
    if (head.includes('id')) names.delete(p.id.toLowerCase()); // an ID stays valid whatever he's called
    for (const t of REF_TABS) {
      const rows = tabs[t] || [], h = (rows[0] || []).map(headKey);
      rows.slice(1).forEach((r, i) => h.forEach((hk, c) => {
        if (isRefColumn(hk) && names.has(tidy(r[c]).toLowerCase()) && tidy(r[c]) !== full) refs.push({ tab: t, row: i + 2, col: c, value: full });
      }));
    }
  }
  const place = tidy(f.place) ? planPlace(tabs, model, p, Number(tidy(f.place)), opts) : null;
  if (place && place.error) return { error: place.error };
  if (!cells.length && !refs.length && !place) return { error: 'Nothing has changed.' };
  // Last check: after the edit, nothing in the sheet may name a player the site can't find.
  const unknown = m => m.warnings.filter(w => /^Unknown player/.test(w.text)).length;
  const after = JSON.parse(JSON.stringify(tabs));
  for (const c of [...cells, ...refs]) { const r = after[c.tab][c.row - 1] || (after[c.tab][c.row - 1] = []); r[c.col] = c.value; }
  if (unknown(Ladder.build(after, model.today)) > unknown(Ladder.build(tabs, model.today))) {
    return { error: 'Saving that would leave some rows naming a player the site can’t find. Nothing was changed: check the name.' };
  }
  const byTab = {};
  const seenRows = new Set();
  for (const r of refs) if (!seenRows.has(`${r.tab}|${r.row}`)) { seenRows.add(`${r.tab}|${r.row}`); byTab[r.tab] = (byTab[r.tab] || 0) + 1; } // rows, not cells
  return {
    name: full, was: `${tidy(p.first)} ${tidy(p.last)}`, changes, cells: [...cells, ...refs, ...(place ? place.cells : [])], refs: byTab, from: p.id, to: head.includes('id') ? p.id : full,
    place: place ? { how: place.how, from: place.from, to: place.to, entry: place.entry, moved: place.moved, joined: p.joined, cleared: place.cleared } : undefined,
    append: place ? place.append : null, id: p.id,
  };
}
// Taking a player off the ladder, or putting him back, from the edit form, without doing it: { error } or
// { what, name, moved, note, cells, append, remove }. what:
//   off     quietly, until the Director brings him back: a Freezes row (Off ladder, from today, no end, approved)
//   leave   for good, in the ladder's movements: an Adjustments row (Leave, today)
//   back    after off: today goes in as the To date of his open Off ladder row, so he's back where he was
//   delete  his Players row is deleted, only when no row on any other tab names him (added by mistake)
// Everyone below him moves up one (back: down one).
const sameName = (q, v) => [`${tidy(q.first)} ${tidy(q.last)}`, q.name, q.displayOverride, q.id].some(n => n && tidy(n).toLowerCase() === tidy(v).toLowerCase());
function rowsNaming(tabs, p) {
  const out = [];
  for (const t of REF_TABS) {
    const rows = tabs[t] || [], h = (rows[0] || []).map(headKey);
    rows.slice(1).forEach((r, i) => { if (h.some((hk, c) => isRefColumn(hk) && sameName(p, r[c]))) out.push({ tab: t, row: i + 2 }); });
  }
  return out;
}
function planRemove(d, f) {
  const { tabs, model } = d, day = model.today;
  const p = model.players.get(f.edit);
  if (!p) return { error: "That player isn't on the Players tab any more. Refresh the page." };
  const full = `${tidy(p.first)} ${tidy(p.last)}`, reason = tidy(f.reason).slice(0, 120);
  const rank = model.ladder.indexOf(p.id) + 1;
  const off = (model.offNow || []).find(x => x.id === p.id);
  const was = new Map(model.ladder.map((id, i) => [id, i + 1]));
  const after = t => {
    const m = Ladder.build(t, day, d.opts);
    return { rank: m.ladder.indexOf(p.id) + 1, moved: m.ladder.map((id, i) => ({ id, now: i + 1 })).filter(x => x.id !== p.id && was.has(x.id) && was.get(x.id) !== x.now).length };
  };
  const row = (tab, vals) => { const h = ((tabs[tab] || [])[0] || []).map(headKey); return h.length ? h.map(k => vals[k] ?? '') : null; };
  const open = ((model.active && model.active[p.id]) || []).length;
  const openNote = open ? ` They have ${open === 1 ? 'a challenge' : `${open} challenges`} still open on the Fixtures tab: cancel ${open === 1 ? 'it' : 'them'} or enter the result.` : '';

  if (f.remove === 'off' || f.remove === 'leave') {
    if (!rank) return { error: `${p.name} isn't on the ladder today, so there's nothing to take them off.` };
    const tab = f.remove === 'off' ? 'Freezes' : 'Adjustments';
    const values = f.remove === 'off'
      ? row('Freezes', { player: full, reason: 'Off ladder', from: day, to: '', approved: true, notes: reason })
      : row('Adjustments', { date: day, player: full, action: 'Leave', spots: '', reason });
    if (!values) return { error: `The sheet has no ${tab} tab.` };
    const a = after({ ...tabs, [tab]: [...tabs[tab], values] });
    if (a.rank) return { error: `Taking ${p.name} off didn't come out right, so nothing was changed. Add the ${tab} row by hand.` };
    return { what: f.remove, name: full, from: rank, moved: a.moved, append: { tab, values }, cells: [], note: openNote };
  }
  if (f.remove === 'back') {
    const fr = off && (model.freezes || []).find(x => x.approved && x.id === p.id && Ladder.FREEZES[x.reason].off && x.from <= day && (!x.to || x.to > day));
    if (!fr) return { error: `${p.name} isn't off the ladder through a Freezes row, so there's nothing to end. If they left, put them back with a Move to row on the Adjustments tab.` };
    const h = (tabs.Freezes[0] || []).map(headKey), col = h.indexOf('to');
    if (col < 0) return { error: 'The Freezes tab has no To column.' };
    const cells = [{ tab: 'Freezes', row: fr.row, col, value: day }];
    const t = JSON.parse(JSON.stringify(tabs)); t.Freezes[fr.row - 1][col] = day;
    const a = after(t);
    if (!a.rank) return { error: `Bringing ${p.name} back didn't come out right, so nothing was changed. Put today in the To column of Freezes row ${fr.row}.` };
    return { what: 'back', name: full, to: a.rank, moved: a.moved, cells, append: null, note: '' };
  }
  if (f.remove === 'delete') {
    const refs = rowsNaming(tabs, p);
    if (refs.length) {
      const by = {}; for (const r of refs) by[r.tab] = (by[r.tab] || 0) + 1;
      return { error: `${full} can't be deleted: ${Object.entries(by).map(([t, n]) => `${n} ${t} row${n === 1 ? '' : 's'}`).join(', ')} name${refs.length === 1 ? 's' : ''} them. Take them off the ladder instead.` };
    }
    const t = { ...tabs, Players: tabs.Players.filter((_, i) => i !== p.row - 1) };
    const a = after(t);
    return { what: 'delete', name: full, from: rank, moved: a.moved, cells: [], append: null, remove: { row: p.row, first: tidy(p.first), last: tidy(p.last) }, note: '' };
  }
  return { error: 'Pick what to do.' };
}
// Deletes one row of the Players tab, after checking it's still the same player's.
async function deletePlayerRow({ row, first, last }) {
  const same = r => tidy(r && r[head.indexOf('firstname')]) === first && tidy(r && r[head.indexOf('lastname')]) === last;
  let head;
  if (source === 'local') {
    const file = path.join(DATA_DIR, 'Players.csv'), rows = parseCSV(fs.readFileSync(file, 'utf8'));
    head = (rows[0] || []).map(headKey);
    if (!same(rows[row - 1])) throw new Error('The Players tab changed while you were editing. Refresh the page and try again.');
    rows.splice(row - 1, 1);
    fs.writeFileSync(file, rows.map(r => r.map(v => csvCell(v ?? '')).join(',')).join('\n') + '\n');
    return;
  }
  const meta = await sheetsCall('?fields=sheets.properties(sheetId,title)');
  const tab = meta.sheets.map(x => x.properties).find(x => x.title.trim().toLowerCase() === 'players');
  if (!tab) throw new Error('The sheet has no Players tab.');
  const a1 = r => encodeURIComponent(`'${tab.title.replace(/'/g, "''")}'!${r}`);
  head = (((await sheetsCall(`/values/${a1('1:1')}`)).values || [[]])[0] || []).map(headKey);
  const now = (((await sheetsCall(`/values/${a1(`A${row}:ZZ${row}`)}`)).values || [[]])[0]) || [];
  if (!same(now)) throw new Error('The Players tab changed while you were editing. Refresh the page and try again.');
  await sheetsCall(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }] }) });
}

const colLetter = n => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
// A challenge made on the site to a player who hadn't opened his ladder page says so in its Notes (he was sent it on
// WhatsApp). Once he has opened his page the note is out of date, so it goes back to plain "Made on the site". Checked
// when a player opens his page and when the admin page reads the checks; it writes only when there's one to fix.
let notesBusy = false;
function staleNotes(d) {
  if (!profiles || !canAddPlayers || notesBusy) return;
  const rows = d.tabs.Fixtures || [], cols = Bookings.columns(rows[0]);
  if (cols.notes < 0) return;
  const byName = new Map([...d.model.players.values()].map(p => [Bookings.fullName(p), p]));
  const cells = [];
  rows.forEach((r, i) => {
    const m = /^Made on the site\. (.+) hadn't opened (?:his|their) ladder page yet$/.exec(String(r[cols.notes] || '').trim());
    const p = m && byName.get(m[1]);
    if (p && profiles.hasOpened(p.id)) cells.push({ tab: 'Fixtures', row: i + 1, col: cols.notes, value: 'Made on the site' });
  });
  if (!cells.length) return;
  notesBusy = true;
  writeCells(cells).then(() => { if (cache) cache.at = 0; }).catch(e => console.error('Notes:', e.message)).finally(() => { notesBusy = false; });
}

async function writeCells(cells) {
  if (source === 'local') {
    for (const tab of new Set(cells.map(c => c.tab))) {
      const file = path.join(DATA_DIR, `${tab}.csv`), rows = parseCSV(fs.readFileSync(file, 'utf8'));
      for (const c of cells.filter(x => x.tab === tab)) { const r = rows[c.row - 1] || (rows[c.row - 1] = []); while (r.length <= c.col) r.push(''); r[c.col] = c.value; }
      fs.writeFileSync(file, rows.map(r => r.map(v => csvCell(v ?? '')).join(',')).join('\n') + '\n');
    }
    return;
  }
  const meta = await sheetsCall('?fields=sheets.properties(sheetId,title)');
  const titles = new Map(meta.sheets.map(x => [x.properties.title.trim().toLowerCase(), x.properties]));
  const title = tab => (titles.get(tab.toLowerCase()) || { title: tab }).title;
  const keep = [];
  for (const tab of new Set(cells.map(c => c.tab))) {
    const computed = await formulaColumns(title(tab));
    keep.push(...cells.filter(c => c.tab === tab && !computed.has(c.col)));
  }
  if (!keep.length) return;
  const range = c => `'${title(c.tab).replace(/'/g, "''")}'!${colLetter(c.col)}${c.row}`;
  // Dates go in as real dates (see sheetDay), formatted first so they show as yyyy-mm-dd.
  const days = keep.filter(c => sheetDay(c.value) !== c.value && titles.get(c.tab.toLowerCase()));
  if (days.length) {
    await sheetsCall(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: days.map(c => dayFormat(titles.get(c.tab.toLowerCase()).sheetId, c.row, c.col)) }) });
  }
  await sheetsCall('/values:batchUpdate', {
    method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: keep.map(c => ({ range: range(c), values: [[sheetDay(c.value)]] })) }),
  });
}

// Each page tab as a list of paragraphs, with '' for a blank row (blank rows separate paragraphs).
function pagesOf(tabs) {
  const pages = {};
  for (const [key, t] of Object.entries(PAGE_TABS)) {
    const lines = (tabs[t] || []).map(r => (r || []).map(c => String(c ?? '').trim()).filter(Boolean).join(' '));
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (lines.some(Boolean)) pages[key] = lines;
  }
  return pages;
}

const today = () => TODAY || new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// The local time now, as "YYYY-MM-DDTHH:MM" (on the TODAY day when that's set, for testing).
const nowLocal = () => {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${TODAY || `${t.year}-${t.month}-${t.day}`}T${t.hour}:${t.minute}`;
};
// A stored moment (an ISO time, in UTC) as local "YYYY-MM-DDTHH:MM:SS".
const localOf = iso => {
  const t = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}:${t.second}`;
};

let secret = null;
try { secret = Awards.loadSecret(ROOT, process.env.BADGE_SECRET); } catch (e) { console.error('Badges: the secret rules could not be loaded:', e.message); }
// Things the badge rules need that the sheet forgets (a challenge once rained off), kept with the profiles.
const badgeNotes = Awards.notesStore(PROFILE_DIR ? path.join(PROFILE_DIR, 'badge-notes.json') : '');
// When each player first used each part of the site (the badge rules read it): their profile (from when it was
// sent, once approved), their own page (by their link), entering a result, offering or picking match times, and
// challenging. Written as it happens; the first time this runs it's filled in from what the site had already kept.
const used = (part, id) => { if (source !== 'sample') badgeNotes.used(part, id, nowLocal()); };
function seedUses(model) {
  if (source === 'sample' || !PROFILE_DIR || badgeNotes.value('usesSeeded')) return;
  for (const p of model.players.values()) {
    const live = profiles && profiles.live(p.id);
    if (live && live.approved) badgeNotes.used('profile', p.id, localOf(live.approved));
    const seen = traffic && traffic.player(p.id.toLowerCase());
    if (seen && seen.first) badgeNotes.used('page', p.id, seen.first);
  }
  const logged = Object.values((bookings && bookings.all()) || {}).flatMap(it => it.log || []).sort((a, b) => a.at.localeCompare(b.at));
  for (const l of logged) {
    const parts = [/^entered /.test(l.what) && 'result', /^(offered|agreed) |, offering /.test(l.what) && 'booking', /^challenged /.test(l.what) && 'challenge'];
    if (model.players.has(l.by)) for (const part of parts.filter(Boolean)) badgeNotes.used(part, l.by, localOf(l.at));
  }
  badgeNotes.set('usesSeeded', nowLocal());
}
function badgesFor(model, tabs, day) {
  if (source !== 'sample') badgeNotes.seeRain(model.challenges.filter(c => c.status === 'rain').map(c => c.id));
  seedUses(model);
  const photos = new Map();
  if (profiles) for (const p of model.players.values()) { const live = profiles.live(p.id); if (live && live.photo) photos.set(p.id, String(live.approved || day).slice(0, 10)); }
  return Awards.compute(model, secret, tabs.Badges, { today: day, photos, rain: new Set(badgeNotes.get().rain), store: badgeNotes });
}
// Some secret rules need data from outside the sheet: they say so with an async prepare(model, ctx), which looks it
// up and remembers it in the badge notes. It runs in the background, one at a time, so pages never wait for it;
// when it learns something new, the badges are worked out again on the next read.
let preparing = false;
function prepareBadges(model, day) {
  if (!secret || typeof secret.rules.prepare !== 'function' || preparing) return;
  preparing = true;
  Promise.resolve(secret.rules.prepare(model, { today: day, store: badgeNotes, moving: movingIds() || [] }))
    .then(changed => { if (changed && cache) cache.at = 0; })
    .catch(e => console.error('Badges (prepare):', e.message))
    .finally(() => { preparing = false; });
}

// When the site first saw each player who has no Joined date in the sheet, so a newcomer the Director adds without
// one joins that day (and stays joined that day), not on the Launch Date. Kept next to the profiles. The first
// time it's used, everyone already on the sheet counts as the founding roster and joins on the Launch Date.
// (players-joined.json: the first version of this file, players-seen.json, gave founders who hadn't played yet
// that day's date, so it's set aside.)
function seenStore(file) {
  let seen = null;
  try { if (file) seen = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  let seeding = !seen;
  seen = seen || {};
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(seen)); fs.renameSync(tmp, file); } catch (e) { console.error('Players seen:', e.message); }
  };
  return {
    // For Ladder.build: the date this player was first seen (recording today if they're new).
    firstSeen: day => (id, active, launch) => {
      if (!seen[id]) { seen[id] = seeding ? launch : day; save(); }
      return seen[id];
    },
    // After the first look past the Launch Date, anyone new is a newcomer.
    seeded(day, launch) { if (seeding && launch && day > launch) { seeding = false; save(); } },
    rename(from, to) { if (seen[from] && !seen[to]) { seen[to] = seen[from]; delete seen[from]; save(); } },
  };
}
const playersSeen = seenStore(PROFILE_DIR && source !== 'sample' ? path.join(PROFILE_DIR, 'players-joined.json') : '');

// Each player's Joined date and Entry Position as the site last saw them, in players-placed.json next to the
// profiles. Changing either after the Launch Date rewrites the ladder's history, so when one changes the
// Director's admin page says what changed and who it moved, for two weeks. (Before the Launch Date the starting
// order is still being set, so nothing is flagged.)
function placedStore(file) {
  let st = null;
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  st = st || { placed: {}, notes: [] };
  const save = () => {
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Players placed:', e.message); }
  };
  // "Entry Position 21 → 20" as Fin says it ("starting place 21 → 20"), with dates short ("Joined date 29 Nov → 2 Dec").
  const plain = w => w.replace(/^Entry Position/, 'starting place').replace(/\d{4}-\d\d-\d\d/g, d => Ladder.shortDay(d));
  const say = r => {
    const n = r.changes.length;
    const onlyPlaces = r.changes.every(c => c.what.every(w => /^Entry Position/.test(w)));
    const what = n <= 2 ? `${r.changes.map(c => `${c.name}’s ${c.what.map(plain).join(' and ')}`).join('; ')}.`
      : `${onlyPlaces ? 'Starting places' : 'Starting places or Joined dates'} changed for ${n} players.`;
    const moved = !r.moved.length ? 'No places change.'
      : r.moved.length <= 5 ? `Ladder now: ${r.moved.map(m => `${m.name} #${m.now}`).join(', ')}.`
      : `${r.moved.length} players change places, including ${r.moved.slice(0, 3).map(m => `${m.name} #${m.was} → #${m.now}`).join(', ')}.`;
    return `${what} ${moved}`;
  };
  // A change and the change that puts it back (21 → 20, then 20 → 21): shown as one line, not two long ones.
  const sig = r => r.changes.flatMap(c => c.what.map(w => `${c.id}|${w}`)).sort().join('\n');
  const back = r => r.changes.flatMap(c => c.what.map(w => `${c.id}|${w.replace(/^(.*?) (\S+) → (\S+)$/, '$1 $3 → $2')}`)).sort().join('\n');
  return {
    check(day, tabs, opts, model) {
      if (!file) return;
      const launch = model.settings.launchDate;
      if (!launch || day <= launch) return;
      let dirty = false;
      const r = Ladder.placementChanges(st.placed, tabs, day, opts, model);
      if (r) {
        const last = st.notes[st.notes.length - 1];
        if (last && last.sig && last.sig === back(r)) {
          last.text = `${r.changes.length === 1 ? `${r.changes[0].name}’s ${r.changes[0].what.map(plain).join(' and ')}` : `Starting places for ${r.changes.length} players`} changed and then changed back. No places change.`;
          last.sig = '';
        } else st.notes.push({ on: day, text: say(r), sig: sig(r) });
        dirty = true;
      }
      for (const p of model.players.values()) {
        const v = { joined: p.joined, entry: p.entry }, b = st.placed[p.id];
        if (!b || b.joined !== v.joined || b.entry !== v.entry) { st.placed[p.id] = v; dirty = true; }
      }
      const keep = st.notes.filter(n => Ladder.daysBetween(n.on, day) <= 14);
      if (keep.length !== st.notes.length) { st.notes = keep; dirty = true; }
      if (dirty) save();
      for (const n of st.notes.slice().reverse()) model.warnings.unshift({ date: n.on, text: n.text, where: 'Players tab', kind: 'change' });
    },
    rename(from, to) {
      if (!file || !st.placed[from]) return;
      if (!st.placed[to]) st.placed[to] = st.placed[from];
      delete st.placed[from];
      save();
    },
    // What the site last saw of a player, by his ID in any case: { id, joined, entry }, or null.
    was(id) {
      const k = Object.keys(st.placed).find(x => x.toLowerCase() === String(id).toLowerCase());
      return k ? { id: k, ...st.placed[k] } : null;
    },
    // A note for the Director's admin page, kept two weeks like the others.
    note(day, text) { if (file) { st.notes.push({ on: day, text }); save(); } },
    // The Director changed it himself, from the admin page: nothing to flag.
    accept(id, v) { if (file && st.placed[id]) { st.placed[id] = v; save(); } },
  };
}
// When each challenge's day and time were agreed: the Fixtures tab's Confirmed On column, which players'
// reliability is mostly worked out from. The site fills it in when two players agree a time on their pages. For one
// agreed some other way (WhatsApp, then typed into the sheet), the day the site first sees it with a match date
// coming up is the day it was agreed, near enough. confirm-watch.json next to the profiles keeps which challenges
// it has seen and whether they had a date. The first look only records what's there: for older rows the day
// isn't known, so the Checks tab asks the Director to fill them in. A day with no time isn't agreed yet.
// It also keeps the day it first saw each challenge cancelled (ended), for one cancelled in the sheet or by the
// Director: called off within the week, it isn't held against the player challenged (Ladder.replyRating).
// ENDED_BEFORE: two it can't know, cancelled before it kept these (Dec 2026), from older copies of the sheet.
const ENDED_BEFORE = { 7: '2026-12-06', 19: '2026-12-09' };
function confirmWatch(file) {
  let st = null;
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Confirm watch:', e.message); }
  };
  return {
    endedOn: id => (st && st.ended && st.ended[id]) || '',
    // The challenges to fill in today's date for: just given a day and time (today or later), Confirmed On empty.
    due(list, day) {
      const first = !st, out = [];
      st = st || { since: day, seen: {} };
      st.ended = st.ended || { ...ENDED_BEFORE };
      let dirty = first;
      for (const f of list) {
        if (f.outside) continue;
        if (f.status === 'cancelled' ? !st.ended[f.id] : st.ended[f.id]) { if (f.status === 'cancelled') st.ended[f.id] = day; else delete st.ended[f.id]; dirty = true; }
        const dated = ['approval', 'confirmed'].includes(f.status) || !!(f.matchDate && (f.time || ['rain', 'played', 'forfeit'].includes(f.status)));
        const now = dated ? 'dated' : 'open';
        if (!first && dated && st.seen[f.id] !== 'dated' && !f.confirmedOn && (!f.matchDate || f.matchDate >= day)) out.push(f);
        if (st.seen[f.id] !== now) { st.seen[f.id] = now; dirty = true; }
      }
      if (dirty) save();
      return out;
    },
  };
}
const confirmWatcher = confirmWatch(PROFILE_DIR && source !== 'sample' ? path.join(PROFILE_DIR, 'confirm-watch.json') : '');

// The checks the Director has cleared on the Checks tab ("OK, clear"), in checks-cleared.json next to the profiles.
// A check is known by who it's about and what it says, so if what's wrong changes (an 18-day freeze becomes 20
// days), it's a new check and shows again. Kept for a year after it was last seen.
function clearedStore(file) {
  let st = {};
  try { if (file) st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, file); } catch (e) { console.error('Checks cleared:', e.message); }
  };
  return {
    key: w => crypto.createHash('sha1').update(`${w.who || ''}|${w.text}`).digest('hex').slice(0, 12),
    has: k => !!st[k],
    set(k, on, day) { if (on) st[k] = { at: day, seen: day }; else delete st[k]; save(); },
    // Called with the keys of today's checks: still-cleared ones stay, ones gone a year are forgotten.
    seen(keys, day) {
      let dirty = false;
      for (const k of keys) if (st[k] && st[k].seen !== day) { st[k].seen = day; dirty = true; }
      for (const [k, v] of Object.entries(st)) if (Ladder.daysBetween(v.seen, day) > 365) { delete st[k]; dirty = true; }
      if (dirty) save();
    },
  };
}
const checksCleared = clearedStore(PROFILE_DIR ? path.join(PROFILE_DIR, 'checks-cleared.json') : '');

// The sheet's tabs, for the Checks tab's "Fixtures row 18 ↗" links: { title: gid }. Only with the service
// account (it can read the sheet's layout); otherwise the links open the sheet at its first tab. Looked up hourly.
let tabIds = { at: 0, ids: {} };
async function sheetTabs() {
  if (source !== 'service-account') return {};
  if (Date.now() - tabIds.at < 3600e3) return tabIds.ids;
  try {
    const meta = await sheetsCall('?fields=sheets.properties(sheetId,title)');
    tabIds = { at: Date.now(), ids: Object.fromEntries(meta.sheets.map(s => [s.properties.title, s.properties.sheetId])) };
  } catch (e) { console.error('Sheet tabs:', e.message); tabIds.at = Date.now() - 3000e3; }
  return tabIds.ids;
}

const playersPlaced = placedStore(PROFILE_DIR && source !== 'sample' ? path.join(PROFILE_DIR, 'players-placed.json') : '');

// A player renamed straight in the sheet: his link, profile and bookings follow him (Profiles.matchRenames says
// how he's recognised). The admin page's Edit moves them itself; this catches a name changed by hand.
function followRenames(model, day) {
  if (!profiles || source === 'sample') return;
  const players = [...model.players.values()].map(p => ({ id: p.id, joined: p.joined, entry: p.entry }));
  for (const { from, to } of Profiles.matchRenames(profiles.ids(), players, id => playersPlaced.was(id))) {
    profiles.rename(from, to);
    if (bookings) bookings.rename(from, to);
    if (push) push.rename(from, to);
    if (traffic) traffic.rename(from, to); badgeNotes.renameUses(from, to);
    playersSeen.rename(from, to);
    playersPlaced.rename(from, to);
    const was = String(from).replace(/\b\w/g, c => c.toUpperCase()); // his old ID, as typed (often all small letters)
    playersPlaced.note(day, `${was} renamed ${to}. Their link, profile and challenges went with them.`);
    console.log(`Renamed in the sheet: ${from} → ${to}. Their link, profile and bookings follow them.`);
  }
}

let cache = null;   // { at, model, view, badges }
let loading = null;
let lastError = '';
async function data(fresh) {
  const age = cache ? (Date.now() - cache.at) / 1000 : Infinity;
  if (cache && fresh !== 'now' && age < (fresh ? 10 : CACHE_SECONDS) && cache.day === today()) return cache;
  if (!loading) {
    loading = (async () => {
      try {
        const tabs = await load();
        const day = today();
        const opts = source === 'sample' ? {} : { firstSeen: playersSeen.firstSeen(day), moving: movingIds() || [] };
        let model = Ladder.build(tabs, day, opts);
        playersSeen.seeded(day, model.settings.launchDate);
        playersPlaced.check(day, tabs, opts, model);
        followRenames(model, day);
        // Before the Launch Date, show the ladder as it will stand on launch day: the starting order.
        const startsOn = model.settings.launchDate > day ? model.settings.launchDate : undefined;
        if (startsOn) model = Ladder.build(tabs, startsOn, opts);
        const view = Ladder.publicView(model, { source, updated: new Date().toISOString(), startsOn });
        const example = source !== 'sample' && !started(tabs) ? exampleView(day) : undefined;
        const badges = badgesFor(model, tabs, startsOn || day);
        prepareBadges(model, startsOn || day);
        fillConfirmed(tabs, model, day);
        fillWeather(tabs, day);
        cache = { at: Date.now(), day, tabs, opts, model, badges, view: { ...view, pages: pagesOf(tabs), example }, rulesDoc: settingOf(tabs, 'Rules Doc') };
        try { articleScores(cache); } catch (e) { console.error('Articles:', e.message); } // never in the way of the ladder
        try { notifyResults(cache); } catch (e) { console.error('Notifications:', e.message); }
        lastError = '';
      } catch (e) {
        lastError = e.message;
        console.error('Loading the sheet failed:', e.message);
        if (!cache) throw e;
      } finally { loading = null; }
    })();
  }
  await loading;
  return cache;
}

// Challenges just given a date some other way than the site: today goes in their Confirmed On (see confirmWatch).
function fillConfirmed(tabs, model, day) {
  if (source === 'sample' || !canAddPlayers) return;
  const col = Bookings.columns((tabs.Fixtures || [])[0]).confirmed;
  const due = confirmWatcher.due(Bookings.fixtures(tabs, model, movingIds()), day);
  if (col < 0 || !due.length) return;
  writeCells(due.map(f => ({ tab: 'Fixtures', row: f.row, col, value: day })))
    .then(() => { if (cache) cache.at = 0; }) // read it back next time
    .catch(e => console.error('Filling Confirmed On:', e.message));
}

// The weather each match was played in: the Fixtures tab's Temp °C and Wind km/h, filled in the day after it was
// played (the hour it started and the one after, at its venue: weather.js). Up to 90 days back; a row with either
// filled in by hand is left alone, and so is one at a venue that isn't on the map.
let weatherBusy = false;
function fillWeather(tabs, day) {
  if (source === 'sample' || !canAddPlayers || weatherBusy) return;
  const rows = tabs.Fixtures || [], c = Bookings.columns(rows[0]);
  if (c.temp < 0 || c.wind < 0 || c.date < 0 || c.time < 0) return;
  const since = Ladder.addDays(day, -90), due = [];
  rows.slice(1).forEach((r, i) => {
    const v = k => (c[k] >= 0 ? String(r[c[k]] ?? '').trim() : '');
    const date = Ladder.parseDate(v('date')), t = Bookings.minutesOf(v('time'));
    if (!date || date >= day || date < since || t == null || !(v('winner') || v('score')) || v('temp') || v('wind') || !Weather.place(v('venue')).known) return;
    due.push({ row: i + 2, date, hour: Math.floor(t / 60), venue: v('venue') });
  });
  if (!due.length) return;
  weatherBusy = true;
  (async () => {
    const cells = [];
    for (const f of due.slice(0, 40)) {
      const s = Weather.slot((await Weather.hours(f.venue))[f.date], f.hour);
      if (s) cells.push({ tab: 'Fixtures', row: f.row, col: c.temp, value: s.t }, { tab: 'Fixtures', row: f.row, col: c.wind, value: s.w });
    }
    if (cells.length) { await writeCells(cells); if (cache) cache.at = 0; } // read it back next time
  })().catch(e => console.error('Filling the weather:', e.message)).finally(() => { weatherBusy = false; });
}

// A Settings row's value, for settings the ladder rules don't use (e.g. "Rules Doc").
const settingOf = (tabs, name) => {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const row = (tabs.Settings || []).find(r => String((r || [])[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '') === k);
  return row ? String(row[1] ?? '').trim() : '';
};

// ---------- the rules doc ----------
// The full rules come from the Director's Google Doc: Settings "Rules Doc" is a link to it, shared with the
// service account like the sheet. It's read when the server starts and when he presses Re-read the rules
// on the admin page's Updates tab. The last good copy is kept on disk (next to the profiles), so a restart or a failed read keeps it;
// with none at all, the site shows its built-in copy (pages.js).
const RULES_FILE = PROFILE_DIR ? path.join(PROFILE_DIR, 'rules.json') : '';
let rulesDoc = null; // { html, sections, at }
let rulesError = '';
try { if (RULES_FILE) rulesDoc = JSON.parse(fs.readFileSync(RULES_FILE, 'utf8')); } catch { /* none yet */ }
async function rulesMarkdown() {
  // Trying the site out locally: a Rules.md (the doc exported as Markdown) in the DATA_DIR folder.
  const local = DATA_DIR && path.join(DATA_DIR, 'Rules.md');
  if (source !== 'service-account') {
    if (local && fs.existsSync(local)) return fs.readFileSync(local, 'utf8');
    throw new Error('the rules doc can only be read by the live site');
  }
  const d = await data();
  const id = Rules.docId(process.env.RULES_DOC || d.rulesDoc);
  if (!id) throw new Error('there is no "Rules Doc" link in the Settings tab');
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=text/markdown`, {
    headers: { Authorization: `Bearer ${await googleToken()}` }, signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error((b.error && b.error.message) || `Google said ${res.status}`);
  }
  return res.text();
}
async function readRules() {
  const r = Rules.rulesFromMarkdown(await rulesMarkdown());
  // A doc with hardly any sections is probably the wrong doc: keep the rules the site already has.
  if (r.sections < 3) throw new Error(`only ${r.sections} sections found in the doc, so the site kept the rules it had`);
  rulesDoc = { html: r.html, sections: r.sections, at: new Date().toISOString() };
  rulesError = '';
  if (RULES_FILE) { const tmp = `${RULES_FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(rulesDoc)); fs.renameSync(tmp, RULES_FILE); }
  return rulesDoc;
}
// The rules as the Rules page shows them: from the Director's doc, else the built-in copy in pages.js (run
// in a sandbox of its own, as it's written for the browser).
let pagesJs = null;
function rulesHTML(settings) {
  if (rulesDoc) return rulesDoc.html;
  if (!pagesJs) { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'pages.js'), 'utf8'), ctx); pagesJs = ctx.window.Pages; }
  return pagesJs.rules(settings);
}

// ---------- ask about the rules ----------
// Players' questions, answered from the rules by Google's Gemini (free tier). Off without GEMINI_API_KEY.
// GEMINI_MODEL picks the model (default: the newest Flash-Lite); ASK_DAILY_LIMIT caps questions a day.
const asker = process.env.GEMINI_API_KEY
  ? Ask.makeAsker({ key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || '', dailyLimit: +process.env.ASK_DAILY_LIMIT || 300 })
  : null;
// The questions asked and whether the answers helped, for the Site stats tab (never who asked).
const askLog = PROFILE_DIR ? Ask.makeLog(path.join(PROFILE_DIR, 'ask-log.json')) : null;

const rulesStatus = () => ({ at: rulesDoc ? rulesDoc.at : null, sections: rulesDoc ? rulesDoc.sections : 0, error: rulesError || undefined });

// ---------- serving ----------

const FILES = {
  '/styles.css': 'text/css; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/pages.js': 'text/javascript; charset=utf-8',
  '/medal.js': 'text/javascript; charset=utf-8',
  '/news.js': 'text/javascript; charset=utf-8',
  '/ladder.js': 'text/javascript; charset=utf-8',
  '/roundup.js': 'text/javascript; charset=utf-8',
  '/features.js': 'text/javascript; charset=utf-8',
  '/articles.js': 'text/javascript; charset=utf-8',
  '/sw.js': 'text/javascript; charset=utf-8',
  '/icon-180.png': 'image/png',
  '/icon-192.png': 'image/png',
  '/icon-512.png': 'image/png',
  '/icon-mask.png': 'image/png',
  '/icon-badge.png': 'image/png',
  '/favicon.svg': 'image/svg+xml',
  '/logo.webp': 'image/webp',
  '/hero-player.webp': 'image/webp',
  '/howto-activate.mp4': 'video/mp4',
  '/howto-activate-poster.webp': 'image/webp',
  '/howto-challenge.mp4': 'video/mp4',
  '/howto-challenge-poster.webp': 'image/webp',
  '/howto-result.mp4': 'video/mp4',
  '/howto-result-poster.webp': 'image/webp',
  '/card.jpg': 'image/jpeg',
};

// The page links each file with a fingerprint of its contents ("app.js?v=3f9c…"), so phones pick up a
// deploy straight away while the files themselves can be cached for good.
const prints = {};
function fingerprint(file) {
  const full = path.join(ROOT, file);
  const stat = fs.statSync(full);
  const hit = prints[file];
  if (hit && hit.mtime === stat.mtimeMs) return hit.hash;
  const hash = crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex').slice(0, 10);
  prints[file] = { mtime: stat.mtimeMs, hash };
  return hash;
}
// ---------- share pictures ----------
// A share link's picture (a player, a match, a result) is drawn by tools/card.py with Python's Pillow, once for
// each version of the card: the file's name is a hash of what's on it, so a new rank or score is a new picture.
// Kept in PROFILE_DIR/cards (the newest 400). Without Python and Pillow, links show the photo or the site's card.
const CARD_DIR = path.join(PROFILE_DIR || require('os').tmpdir(), 'cards');
const cardPython = (() => {
  for (const cmd of [process.env.PYTHON, 'python3', 'python'].filter(Boolean)) {
    try { if (require('child_process').spawnSync(cmd, ['-c', 'import PIL'], { timeout: 15000 }).status === 0) return cmd; } catch { /* not this one */ }
  }
  return null;
})();
console.log(cardPython ? `Share pictures: drawn with ${cardPython} and Pillow` : 'Share pictures: no Python with Pillow here, so shared links show photos or the site card');
// What to draw, with photos as files, and its hash (which changes with the card, the drawing code or the logo).
function cardJob(pic) {
  const file = u => { const name = String(u || '').replace(/^\/photos\//, ''); return name && profiles ? profiles.photoFile(name) || '' : ''; };
  const job = { ...pic, photo: file(pic.photo), sides: pic.sides && pic.sides.map(sd => ({ ...sd, photo: file(sd.photo) })) };
  const json = JSON.stringify(job);
  const hash = crypto.createHash('sha1').update(json + fingerprint('tools/card.py') + fingerprint('logo.webp')).digest('hex').slice(0, 16);
  return { json, hash };
}
const drawing = new Map();
function drawCard({ json, hash }) {
  const out = path.join(CARD_DIR, `${hash}.jpg`);
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (drawing.has(hash)) return drawing.get(hash);
  const job = new Promise((resolve, reject) => {
    fs.mkdirSync(CARD_DIR, { recursive: true });
    const tmp = `${out}.${process.pid}.tmp`;
    const py = require('child_process').spawn(cardPython, [path.join(ROOT, 'tools', 'card.py'), tmp], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => py.kill(), 30000);
    py.stderr.on('data', b => { err += b; });
    py.on('error', e => { clearTimeout(timer); reject(e); });
    py.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) { fs.rmSync(tmp, { force: true }); return reject(new Error(`card.py: ${err.trim().split('\n').pop() || `exit ${code}`}`)); }
      fs.renameSync(tmp, out);
      pruneCards();
      resolve(out);
    });
    py.stdin.end(json);
  }).finally(() => drawing.delete(hash));
  drawing.set(hash, job);
  return job;
}
function pruneCards() {
  try {
    const files = fs.readdirSync(CARD_DIR).filter(f => f.endsWith('.jpg')).map(f => ({ f, t: fs.statSync(path.join(CARD_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { f } of files.slice(400)) fs.rmSync(path.join(CARD_DIR, f), { force: true });
  } catch { /* tidy next time */ }
}

// The picture a shared link to the site shows (WhatsApp's preview), and the rest of the preview's tags.
const cardPath = () => `/card.jpg?v=${fingerprint('card.jpg')}`;
// Which version of the site is live: changes whenever the page or any of its code does. An open tab asks for it
// (/api/version) when it comes back into view, and reloads if it's out of date.
const PAGE_FILES = ['index.html', 'styles.css', 'app.js', 'pages.js', 'medal.js', 'news.js', 'ladder.js', 'roundup.js', 'features.js', 'articles.js'];
const buildId = () => crypto.createHash('sha1').update(PAGE_FILES.map(fingerprint).join()).digest('hex').slice(0, 10);
function indexHTML(req) {
  return fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
    .replace(/\{\{main\}\}/g, Share.MAIN).replace(/\{\{site\}\}/g, siteURL(req)).replace(/\{\{card\}\}/g, cardPath()).replace(/\{\{build\}\}/g, buildId())
    .replace(/(href|src)="(styles\.css|app\.js|pages\.js|medal\.js|news\.js|ladder\.js|roundup\.js|features\.js|articles\.js|favicon\.svg|logo\.webp|hero-player\.webp)"/g, (m, attr, f) => `${attr}="${f}?v=${fingerprint(f)}"`);
}

function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// ---------- player profiles ----------

const profiles = PROFILE_DIR ? Profiles.makeStore(PROFILE_DIR) : null;
const keyMatches = (given, want) => !!want && given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
const isBadgeOwner = req => keyMatches(String(req.headers['x-badges-key'] || ''), BADGE_PAGE_KEY);
// The admin page opens with the Ladder Director's key or the site admin's (the owner key, which opens everything).
const isAdmin = req => {
  const k = String(req.headers['x-admin-key'] || '');
  return keyMatches(k, ADMIN_KEY) || keyMatches(k, BADGE_PAGE_KEY);
};
// The request body as JSON, refusing anything over the size limit (a photo plus the answers fits easily).
const readJSON = (req, limit = 700 * 1024) => new Promise((resolve, reject) => {
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('Too big'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('Not JSON'), { status: 400 })); } });
  req.on('error', reject);
});
// Submissions from one address are capped (a handful an hour is plenty for real use).
const hits = new Map();
const tooMany = (ip, max = 10, perMs = 3600e3) => {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < perMs);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
};
const clientIP = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
// A player by their public key ("kyler-h"), in the current model.
const byKey = (model, key) => [...model.players.values()].find(p => p.key === key) || null;
// A South African number as WhatsApp wants it (27…), from 079 123 4567, +27 79 123 4567 and so on.
const waNumber = phone => {
  const d = String(phone || '').replace(/\D/g, '');
  return d.startsWith('27') ? d : d.startsWith('0') ? `27${d.slice(1)}` : d;
};
// The site's own address, for the links Fin sends (behind Cloudflare and Coolify the original is forwarded).
// The site's own address, for links it sends out. Anything but a local address is https: the proxy in front
// (Cloudflare, then Coolify's) reaches the server over http and says so, but people and WhatsApp use https.
const siteURL = req => `${/^localhost|^127\.|^192\.168\./.test(req.headers.host || '') ? String(req.headers['x-forwarded-proto'] || 'http').split(',')[0] : 'https'}://${req.headers.host}`;

// ---------- online challenges (bookings.js) ----------
// Players challenge, offer and pick times, and enter results on their own page (#/me/<code>). The sheet's
// Settings row "Online Challenges" switches it on: Off or On.

const bookings = PROFILE_DIR ? Bookings.makeStore(path.join(PROFILE_DIR, 'bookings.json')) : null;
// Visitors, for the admin page's Traffic tab (traffic.js: counts only, no cookies).
const traffic = PROFILE_DIR ? Traffic.makeStore(path.join(PROFILE_DIR, 'traffic.json')) : null;
// Who has opened his link: marked whenever it's used from now on; for before, from his visits and challenge steps.
if (profiles) {
  const seen = [];
  try { for (const [id, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(PROFILE_DIR, 'traffic.json'), 'utf8')).players || {})) if (v.last) seen.push({ id, at: v.last }); } catch { /* no visits kept yet */ }
  if (bookings) for (const it of Object.values(bookings.all() || {})) for (const l of it.log || []) if (l.by && !['site', 'director'].includes(l.by)) seen.push({ id: l.by, at: l.at });
  profiles.backfillOpened(seen);
}
// Live commentary on matches being played, and where each club's courts are (for "are you at the courts?").
const commentary = PROFILE_DIR ? Commentary.makeStore(path.join(PROFILE_DIR, 'commentary.json')) : null;
// News articles the Ladder Director writes on the site (Admin → News). The first time, it starts with articles.js.
const seedArticles = () => {
  try { const box = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'articles.js'), 'utf8'), box); return box.window.Articles || []; }
  catch (e) { console.error('Articles seed:', e.message); return []; }
};
// Their photos are in news-photos/ beside it.
const stories = PROFILE_DIR ? Stories.makeStore(path.join(PROFILE_DIR, 'articles.json'), seedArticles(), path.join(PROFILE_DIR, 'news-photos'),
  k => cache ? Features.stats(cache.view, k) : null) : null; // a feature article's stats, kept as they are when it's published
// Reactions on the articles (reactions.js): anyone taps an emoji, counted once per browser.
const reacts = PROFILE_DIR ? Reactions.makeStore(path.join(PROFILE_DIR, 'reactions.json')) : null;
let VENUES = {};
try { VENUES = JSON.parse(fs.readFileSync(path.join(__dirname, 'venues.json'), 'utf8')); } catch { /* no pins: nobody is "at the courts" */ }
// Minutes past midnight now, Cape Town time.
const nowMins = () => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':'); return +h * 60 + +m; };
// Commentary can be posted from half an hour before a match's booked time until five hours after it.
const LIVE_FROM = -30, LIVE_TO = 300;
const liveWindow = (f, day) => {
  if (!f || f.status !== 'confirmed' || f.matchDate !== day) return false;
  const t = /^(\d{1,2})[:h.](\d\d)/.exec(String(f.time || ''));
  if (!t) return false;
  const start = +t[1] * 60 + +t[2], now = nowMins();
  return now >= start + LIVE_FROM && now <= start + LIVE_TO;
};
// Whether a phone is at the match's courts, for keeping its live score: '' if it is, else why not. Within NEAR_M of
// the nearest court, allowing for what the phone says its accuracy is (up to 100 m of it).
const NEAR_M = 200;
const venueKnown = v => !!Object.keys(VENUES).find(k => k.toLowerCase() === Ladder.clubOf(v).toLowerCase());
const atCourts = (f, b, metres) => {
  if (!venueKnown(f.venue)) return `${f.venue || 'This venue'} isn’t on the site’s map yet, so its live score can’t be updated from a phone.`;
  if (metres == null) return 'Share your location: the live score can only be updated from the courts.';
  const acc = Math.min(Math.max(Number(b && b.acc) || 0, 0), 100);
  if (metres - acc > NEAR_M) return `You’re ${metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`} from the courts at ${f.venue}: the live score can only be updated from there.`;
  return '';
};
// Notifications on players' phones (push.js): any player can turn them on from their own page's Notifications tab.
let push = null;
try { if (PROFILE_DIR) push = Push.makeStore(path.join(PROFILE_DIR, 'push.json'), Share.MAIN); } catch (e) { console.error(`Notifications are off: ${e.message}`); }
// Tell a player something on their phone. Never waited for, and never in the way: the step it's about is already done.
// id: the match it's about; a later one about the same match takes its place on the phone.
function notify(p, id, title, body) {
  if (!push || !p) return;
  push.send(p.id, { title, body: body.replace(/\.\.(?!\.)/g, '.'), tag: `match-${id}`, url: '/#/my' }).catch(e => console.error('Notifications:', e.message));
}
// What the Director's WhatsApps to the players would say, to their phones too. messages: [{ to, whatsapp }].
function notifyFromDirector(d, id, messages) {
  for (const m of messages || []) {
    const p = [...d.model.players.values()].find(x => x.name === m.to);
    if (!push || !p) continue;
    const text = (new URL(m.whatsapp).searchParams.get('text') || '').replace(/^Hi [^,]*, /, '');
    notify(p, id, 'From the Ladder Director', `${text.charAt(0).toUpperCase()}${text.slice(1)}`);
  }
}
// A new article on News, to everyone who asked to hear about them.
async function notifyArticle(a) {
  const d = await data();
  for (const p of d.model.players.values()) {
    if (push && push.wants(p.id, 'news')) push.send(p.id, { title: a.title, body: [`${a.kind} on the ladder`, a.line].filter(Boolean).join(': '), tag: `news-${a.id}`, url: `/#/news/a/${a.id}` }).catch(e => console.error('Notifications:', e.message));
  }
}
// Results that have just gone onto the ladder, however they got there (both players, the Director, or typed into the
// sheet), to everyone who asked to hear about them, but not the two who played. Called each time the sheet is read.
function notifyResults(d) {
  if (!push || source === 'sample') return;
  // A row half typed into the sheet waits for its score.
  const list = (d.view.matches || []).filter(m => m.score || m.type === 'forfeit').map(m => ({ key: `${m.date}~${[m.w, m.l].sort().join('~')}${m.drawn ? '~unfinished' : ''}`, date: m.date, m }));
  const fresh = push.newResults(list, d.day);
  if (!fresh.length) return;
  const nm = k => (d.view.players[k] || { name: k }).name;
  const say = ({ key, m }) => ({
    title: m.drawn ? `${nm(m.w)} v ${nm(m.l)}: to be finished` : `${nm(m.w)} beat ${nm(m.l)}${m.type === 'forfeit' ? ' by walkover' : ''}`,
    body: [m.score, m.event || m.label, m.drawn || !m.counts ? '' : m.placed ? `${nm(m.w)} is placed at #${m.placed}` : m.moved ? ((m.to || m.lRank) === 1 ? `${nm(m.w)} is the new #1` : `${nm(m.w)} climbs to #${m.to || m.lRank}`) : ''].filter(Boolean).join(' · '),
    tag: `result-${key}`, url: `/#/results/m/${encodeURIComponent(`${m.date}~${m.w}~${m.l}`)}`,
  });
  // Several at once (the sheet caught up after a weekend): one notification, not a string of them.
  const notes = fresh.length > 3 ? [{ note: { title: `${fresh.length} new results`, body: fresh.map(x => say(x).title).join(' · '), tag: 'results', url: '/#/results' } }] : fresh.map(x => ({ note: say(x), m: x.m }));
  for (const p of d.model.players.values()) {
    if (!push.wants(p.id, 'results')) continue;
    for (const { note, m } of notes) if (!m || ![m.w, m.l].includes(p.key)) push.send(p.id, note).catch(e => console.error('Notifications:', e.message));
  }
}
const onlineMode = d => Bookings.mode(settingOf(d.tabs, 'Online Challenges'));
const OPEN = ['requested', 'finalising', 'approval', 'confirmed', 'rain'];
// Fin isn't a step any more unless he's needed: a time the players agree is Confirmed straight away, and a result
// both have agreed goes into the sheet. He checks those later (To check on Approvals). A time waits for him
// ("Awaiting approval") only for a visitor without a pass for the day, or two visitors at Claremont (he books the court).
const directorWA = (s, text) => waTo({ phone: s.directorWhatsApp }, text);
// The last day a challenge can be played: its window from the day it was made, or after a rain-out its replay window.
const deadlineOf = (f, s) => f.status === 'rain' && f.matchDate ? Ladder.addDays(f.matchDate, s.rainWindowDays) : f.opened ? Ladder.addDays(f.opened, s.matchWindowDays) : '';
// A WhatsApp message to a player: to their number when the Players tab has one, else WhatsApp asks which chat.
const waTo = (p, text) => `https://wa.me/${waNumber(TEST_WHATSAPP || (p && p.phone) || '')}?text=${encodeURIComponent(text)}`;
// "Thu 10 Dec" from 2026-12-10, and offered times as lines for a message.
const dayText = iso => {
  const t = new Date(`${iso}T12:00:00Z`);
  return isNaN(t) ? iso : `${'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[t.getUTCDay()]} ${t.getUTCDate()} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[t.getUTCMonth()]}`;
};
const slotLines = slots => slots.map(x => `• ${dayText(x.date)} at ${x.time}, ${x.venue}`).join('\n');

// The weekly limits (Ladder.openWeeks): a challenge's times have to fall in a week where the challenger hasn't got
// another challenge he made, and the defender another he received. f: { challenger, defender } (IDs); me: the
// player asking, for "you"; opts: Ladder.openWeeks's (skip, end). An error to show, or ''.
function weekClash(d, f, slots, me, opts = {}) {
  const k = id => d.model.players.get(id).key;
  const weeks = Ladder.openWeeks(withMoves(d), k(f.challenger), k(f.defender), opts);
  const bad = slots.find(x => !Ladder.inWeeks(weeks, x.date));
  if (!bad) return '';
  const w = Ladder.weekOf(bad.date);
  const moving = movingIds() || [];
  const has = (id, side) => withEnded(d.view.fixtures || []).some(x => x.id !== opts.skip && !moving.includes(x.id) && x[side] === k(id) && Ladder.holdsWeek(x) && Ladder.weekOf(Ladder.weekDay(x)) === w);
  const you = id => id === me;
  const why = has(f.challenger, 'challenger')
    ? `${you(f.challenger) ? 'you already have a challenge you made' : `${d.model.players.get(f.challenger).name} already has a challenge they made`} booked that week`
    : `${you(f.defender) ? 'you already have a challenge you received' : `${d.model.players.get(f.defender).name} already has a challenge they received`} booked that week`;
  const ranges = weeks.map(x => x.from === x.to ? dayText(x.from) : `${dayText(x.from)} to ${dayText(x.to)}`).join(', or ');
  return `${dayText(bad.date)} won't work: ${why} (one challenge made and one received a week). ${weeks.length ? `Pick times from ${ranges}.` : "There's no free week left to play it in."}`;
}

// Why a time agreed on the site still needs the Ladder Director before it's booked (Bookings.heldFor), in words for
// him and the players: { why, text }, or null when it can be Confirmed straight away.
function heldWhy(d, f, venue, date) {
  const ps = [f.challenger, f.defender].map(x => d.model.players.get(x));
  const h = Bookings.heldFor(venue, date, ps, d.model.settings.homeClub);
  if (!h) return null;
  const home = d.model.settings.homeClub || 'the club';
  return { why: h.why, text: h.why === 'pass'
    ? `${h.who.name} isn't a ${home} member and ${h.who.passUntil ? `their visitor pass ends ${dayText(h.who.passUntil)}, before the match` : 'has no visitor pass in the sheet'}`
    : `they're both visitors, so the Ladder Director books the court` };
}

// Who books the court for a match at the home club booked without the Director: the member (or one of the two),
// who shares the booking with him. In words for the player on the site (mine), for his WhatsApp to the other
// player (msg) and for the Director (fin). null anywhere else, or with two visitors (held for the Director).
// A match's court: once one of them has booked it, its venue says so ("Claremont, court 2"), the way Ladder.clubOf
// reads it, so the weather and the venue pins still find the club.
const COURT_RE = /[\s,(–-]+(?:courts?|cts?)\.?\s*(\d+[a-z]?)\)?\s*$/i;
const courtNo = v => (String(v || '').match(COURT_RE) || [])[1] || '';
const noCourt = v => String(v || '').replace(COURT_RE, '').trim();
// Who books the court: at the home club its members; elsewhere a player whose club the venue names; otherwise (or
// two visitors at the home club, which the Director books) either of them.
function courtBookers(d, f) {
  const v = noCourt(f.venue).toLowerCase(), home = String(d.model.settings.homeClub || '').toLowerCase();
  const ps = [f.challenger, f.defender], pl = x => d.model.players.get(x) || {};
  const who = home && v.includes(home) ? ps.filter(x => pl(x).member)
    : ps.filter(x => { const c = String(pl(x).club || '').toLowerCase().trim(); return c && v && v.includes(c); });
  return who.length ? who : ps;
}
// The Court step on a player's card: booked (its number), gone by without one, or still to book (and by whom).
function courtOf(d, f, me) {
  if (f.outside || !['confirmed', 'approval'].includes(f.status) || !f.matchDate) return undefined;
  const no = courtNo(f.venue);
  if (no) return { no };
  if (f.matchDate < d.day) return { past: true };
  const bk = courtBookers(d, f);
  return { by: bk.length === 2 ? 'both' : bk[0] === me ? 'you' : 'them', who: tidy(d.model.players.get(bk[0]).first), club: noCourt(f.venue) };
}

function courtLines(d, f, venue, me, director, moving) {
  const home = d.model.settings.homeClub;
  if (!home || !String(venue || '').toLowerCase().includes(String(home).toLowerCase())) return null;
  const ms = [f.challenger, f.defender].filter(x => (d.model.players.get(x) || {}).member);
  if (!ms.length) return null;
  const [v, v3] = moving ? ['move the court booking', 'moves the court booking'] : ['book the court', 'books the court'];
  const fn = x => tidy(d.model.players.get(x).first);
  const both = ms.length === 2, mine = ms.includes(me);
  return {
    // Short, as it shows on the match card: an instruction for a member, who does it for a visitor.
    mine: both || mine ? (moving ? 'Next: move the court booking and put the new court in.' : 'Next: book the court and put its number in.')
      : moving ? `${fn(ms[0])} moves the court booking.` : `${fn(ms[0])} books the court.`,
    msg: both ? `One of us needs to ${v} at ${home} and put the court on the site.` : mine ? `I'll ${v} at ${home} and put the court on the site.` : `Please could you ${v} at ${home} (you're the member) and put the court on the site?`,
    fin: both ? ` They're both members, so they ${v} themselves.` : ` ${d.model.players.get(ms[0]).name} ${v3}.`,
  };
}

// What a player's own page shows: their scheduled matches, to enter results (everyone), and where online
// challenges are on, their challenges with what's being agreed.
function playState(d, p) {
  const md = onlineMode(d);
  if (!bookings) return undefined;
  const online = Bookings.allowed(md, p.id);
  const k = id => d.model.players.get(id).key;
  const list = fixturesOf(d);
  const now = nowLocal();
  const mine = Bookings.shown(list, md, p.id).map(({ f, resultOnly }) => {
    const it = bookings.get(f.id) || {};
    const from = Bookings.resultFrom(f);
    const you = f.challenger === p.id ? 'challenger' : 'defender';
    const opp = d.model.players.get(you === 'challenger' ? f.defender : f.challenger);
    return {
      // The opponent's WhatsApp number, for the card's Remind button, and whether he can answer on the site.
      waOpp: waNumber(TEST_WHATSAPP || (opp && opp.phone) || ''), oppLinked: !!(opp && profiles.hasLink(opp.id)),
      id: f.id, challenger: k(f.challenger), defender: k(f.defender), you, status: f.status,
      opened: f.opened, matchDate: f.matchDate, time: f.time, venue: f.venue, format: f.format, deadline: deadlineOf(f, d.model.settings),
      placement: f.placement || undefined, resultOnly: resultOnly || undefined,
      // Why an agreed time is with the Director, and who books the court for one booked without him.
      held: f.status === 'approval' && !f.outside ? (heldWhy(d, f, f.venue, f.matchDate) || {}).text : undefined,
      toConfirm: !!(it.review && it.review.booking && it.review.booking.how === 'whatsapp') || undefined,
      court: resultOnly ? undefined : courtOf(d, f, p.id),
      kind: f.outside ? f.kind : undefined, event: f.outside ? f.event || undefined : undefined, balls: f.outside ? f.balls || undefined : undefined,
      resultFrom: from, resultOpen: !from || now >= from,
      offers: it.offers ? { byYou: it.offers.by === p.id, slots: it.offers.slots, format: it.offers.format } : undefined,
      // A new challenge: whether the challenger has let the other player know yet (only he sees it).
      tell: it.tell && you === 'challenger' ? { state: it.tell.state, by: it.tell.by } : undefined,
      report: it.report ? { byYou: it.report.by === p.id, winner: it.report.winner ? k(it.report.winner) : '', score: it.report.score, date: it.report.date, balls: it.report.balls || undefined, jump: it.report.jump || undefined, agreed: !!it.report.agreed || undefined, solo: it.report.solo || undefined } : undefined,
      dispute: it.dispute ? { byYou: it.dispute.by === p.id, why: it.dispute.why } : undefined,
      cancel: it.cancel && ['confirmed', 'approval'].includes(f.status) ? { byYou: it.cancel.by === p.id, why: Bookings.cancelWhy(it.cancel) } : undefined,
      move: it.move ? { byYou: it.move.by === p.id, why: Bookings.MOVE_WHY[it.move.why] || '',
        offer: it.move.offer ? { byYou: it.move.offer.by === p.id, slots: it.move.offer.slots } : undefined,
        agreed: it.move.agreed ? { date: it.move.agreed.date, time: it.move.agreed.time, venue: it.move.agreed.venue } : undefined } : undefined,
    };
  });
  const venues = [...new Set([d.model.settings.homeClub, ...list.filter(f => !f.outside).map(f => f.venue)].map(v => String(v || '').trim()).filter(Boolean))].slice(0, 12);
  return {
    // clubs: every club the site has a pin for, for the venue menus.
    mode: online ? 'on' : 'off', me: p.key, mine, venues, clubs: Object.keys(VENUES).sort(), formats: Bookings.FORMATS, balls: Bookings.BALLS, today: d.day,
    newDeadline: Ladder.addDays(d.day, d.model.settings.matchWindowDays), // the last day for a challenge made today
    // Who can be challenged online: only players with their own link, so they can answer on their page.
    linked: online ? [...d.model.players.values()].filter(x => x.id !== p.id && profiles.hasLink(x.id)).map(x => x.key) : undefined,
    // Of those, who hasn't opened his link yet: a challenge still reaches his page, but he may not look.
    unopened: online ? [...d.model.players.values()].filter(x => x.id !== p.id && profiles.hasLink(x.id) && !profiles.hasOpened(x.id)).map(x => x.key) : undefined,
    canWrite: canAddPlayers,
    // Challenges the other player called off in the last week (declined, or withdrew), to say so on his page.
    ended: list.filter(f => [f.challenger, f.defender].includes(p.id) && ['cancelled', 'declined'].includes(f.status)).map(f => {
      const e = (bookings.get(f.id) || {}).ended;
      if (!e || e.by === p.id || !d.model.players.get(e.by) || Ladder.daysBetween(localOf(e.at).slice(0, 10), d.day) > 7) return null;
      return { id: f.id, opp: k(e.by), how: e.how, why: Bookings.END_WHY[e.why] || '', note: e.note || '', stage: e.stage, at: localOf(e.at).slice(0, 10), you: f.challenger === p.id ? 'challenger' : 'defender' };
    }).filter(Boolean),
  };
}

// Add a match: an outside match (league, TSA, club champs, club ladder) between two ladder players, as a new Fixtures
// row. One a player adds waits for the Director (Awaiting approval: not on Fixtures, and no score yet); one added in
// Admin goes straight in. a, b: the two players; v: from Bookings.checkOutside; by: who added it, for its Notes.
// Returns its ID, or { error }.
async function addOutside(d, a, b, v, by, approved) {
  for (const x of [a, b]) if (!x || !d.model.ladder.includes(x.id)) return { error: x ? `${x.name} isn’t on the ladder.` : 'Pick a player from the list: they must be on the ladder.' };
  if (a.id === b.id) return { error: 'Pick two different players.' };
  const twin = Bookings.sameOutside(fixturesOf(d), a.id, b.id, v.date);
  if (twin) return { twin, error: `${a.name} v ${b.name} on ${dayText(v.date)} is already there (${twin.event || Ladder.MATCH_TYPES[twin.kind].label}), so it isn’t added twice.` };
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const row = ((d.tabs.Fixtures || [])[0] || []).map(() => '');
  const put = (k, val) => { if (cols[k] >= 0) row[cols[k]] = val; };
  const id = Bookings.nextId(d.tabs);
  put('id', id); put('p1', Bookings.fullName(a)); put('p2', Bookings.fullName(b)); put('status', approved ? 'Confirmed' : 'Awaiting approval');
  put('date', v.date); put('time', v.time); put('venue', v.venue); put('type', Bookings.OUTSIDE_TYPE[v.type]); put('event', v.event); put('balls', v.balls);
  put('notes', `Added on the site by ${by}`);
  await appendRow('Fixtures', row);
  if (bookings) bookings.settle(id); // anything left from a deleted row that had the same ID
  return { id };
}
// A ladder challenge the Ladder Director adds (one played, or agreed off the site): a, the challenger, must be the lower
// of the two on the ladder. The site's other rules only warn him here: it's his call. Returns { id, v, ps, note } or { error }.
async function addLadder(d, a, b, body) {
  for (const x of [a, b]) if (!x || !d.model.ladder.includes(x.id)) return { error: x ? `${x.name} isn’t on the ladder.` : 'Pick a player from the list: they must be on the ladder.' };
  if (a.id === b.id) return { error: 'Pick two different players.' };
  const v = Bookings.checkOutside({ ...body, type: 'league', event: 'Ladder' }, { today: d.day, launch: d.model.settings.launchDate });
  if (v.error) return v;
  const rank = p => d.model.ladder.indexOf(p.id) + 1;
  if (rank(a) < rank(b)) return { error: `${a.name} is above ${b.name} on the ladder: the challenger is the lower of the two.` };
  const [c, df] = [a, b];
  const open = fixturesOf(d).find(f => !f.outside && OPEN.includes(f.status) && [f.challenger, f.defender].sort().join('|') === [a.id, b.id].sort().join('|'));
  if (open) return { error: `${c.name} and ${df.name} already have a challenge open (ID ${open.id}): set its time or result instead.` };
  const can = Ladder.canChallenge(withMoves(d), c.key, df.key);
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const row = ((d.tabs.Fixtures || [])[0] || []).map(() => '');
  const put = (k, val) => { if (cols[k] >= 0) row[cols[k]] = val; };
  const id = Bookings.nextId(d.tabs);
  put('id', id); put('opened', v.date < d.day ? v.date : d.day); put('p1', Bookings.fullName(c)); put('p2', Bookings.fullName(df)); put('status', 'Confirmed');
  put('date', v.date); put('time', v.time); put('venue', v.venue); put('type', can.placement ? 'Placement' : 'Challenge'); put('confirmed', d.day);
  const balls = Bookings.checkBalls(body.ballBrand, body.ballState);
  if (balls) put('balls', balls);
  put('notes', 'Added on the site by the Ladder Director');
  await appendRow('Fixtures', row);
  if (bookings) bookings.settle(id);
  return { id, v, ps: [c, df], note: can.ok ? '' : `Note: the site wouldn’t allow it (${can.why}).` };
}
const outsideWhen = v => `${dayText(v.date || v.matchDate)}${v.time ? ` at ${v.time}` : ''}${v.venue ? `, ${v.venue}` : ''}`;

// One step from a player's page: challenge, offer, accept, withdraw, report, confirm or dispute. Each is checked
// against the sheet as it is this second, then written to it (or, for what's still being agreed, kept here).
async function playAction(req, res, code, action) {
  if (!bookings) return send(res, 404, { error: 'Online challenges are switched off on this site.' });
  if (tooMany(`play:${clientIP(req)}`, 40)) return send(res, 429, { error: 'Too many changes from here just now. Try again in an hour.' });
  const body = await readJSON(req, 16 * 1024);
  if (!canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet, so this has to go through the Ladder Director for now." });
  const d = await data('now');
  const id = profiles.whoseLink(code);
  const p = id && [...d.model.players.values()].find(x => x.id.toLowerCase() === id);
  if (!p) return send(res, 404, { error: "This link isn't valid any more. Ask the Ladder Director for a new one." });
  profiles.opened(p.id, d.day);
  const md = onlineMode(d);
  // Results are for everyone; challenging and booking only where online challenges are on for this player.
  if (!Bookings.allowed(md, p.id) && !['report', 'confirm', 'dispute', 'add-match', 'remove-match'].includes(action)) return send(res, 403, { error: "Online challenges aren't switched on for you yet." });
  const s = d.model.settings, nm = x => d.model.players.get(x).name, firstOf = x => tidy(d.model.players.get(x).first);
  const director = String(s.director || 'the Ladder Director').split(' ')[0];
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const list = fixturesOf(d);
  // A message can't carry the other player's own link (the sender would have it), so it gives #/my: their page on
  // any phone where they've opened their link before, and a way to ask for it where they haven't.
  const myPageURL = `${siteURL(req)}/#/my`;
  const fail = msg => send(res, 400, { error: msg });
  const timesOf = slots => slots.map(x => `${dayText(x.date)} ${x.time}, ${x.venue}`).join(' · ');
  const cellsFor = (f, vals) => Object.entries(vals).filter(([c]) => cols[c] >= 0).map(([c, value]) => ({ tab: 'Fixtures', row: f.row, col: cols[c], value }));
  // whatsapp: a message ready to send (to: whose chat it's for, as the button says).
  // also: a second message ({ whatsapp, to }), when two people need to hear.
  const done = async (whatsapp, said, to, also) => {
    const fresh = await data('now');
    return send(res, 200, { ok: true, said, whatsapp, to, also, play: playState(fresh, p) });
  };

  if (action === 'challenge') {
    const them = byKey(d.model, String(body.opponent || ''));
    if (!them || them.id === p.id) return fail('Pick who to challenge.');
    const open = list.find(f => !f.outside && OPEN.includes(f.status) && [f.challenger, f.defender].sort().join('|') === [p.id, them.id].sort().join('|'));
    if (open) return fail(`You and ${them.name} already have a challenge open (ID ${open.id}).`);
    if (!profiles.hasLink(them.id)) return fail(`${them.name} hasn't got their ladder link yet, so they can't answer a challenge here. Ask the Ladder Director to send it, or challenge them through the Ladder Director.`);
    const c = Ladder.canChallenge(withMoves(d), p.key, them.key);
    if (!c.ok) return fail(`You can't challenge ${them.name}: ${c.why}.`);
    const type = c.placement ? 'Placement' : 'Challenge';
    // Beyond the usual range: only in the week(s) it's allowed in.
    const outWeek = c.weeks && (Array.isArray(body.slots) ? body.slots : []).find(x => x && !Ladder.inWeeks(c.weeks, Ladder.parseDate(x.date) || ''));
    if (outWeek) return fail(`${them.name} is only in range ${c.weeks.map(x => x.from === x.to ? dayText(x.from) : `${dayText(x.from)} to ${dayText(x.to)}`).join(', or ')}: pick times then.`);
    // A challenge comes with the challenger's times, so the other player can book it in one tap.
    const r = Bookings.checkSlots(body.slots, d.day, Ladder.addDays(d.day, s.matchWindowDays));
    if (r.error) return fail(r.error);
    const clash = weekClash(d, { challenger: p.id, defender: them.id }, r.slots, p.id);
    if (clash) return fail(clash);
    const format = String(body.format || '');
    if (!Bookings.FORMATS.includes(format)) return fail('Pick the 3rd-set format.');
    const fid = Bookings.nextId(d.tabs);
    const head = (d.tabs.Fixtures || [])[0] || [];
    const row = head.map(() => '');
    const put = (c, v) => { if (cols[c] >= 0) row[cols[c]] = v; };
    put('id', fid); put('opened', d.day); put('p1', Bookings.fullName(p)); put('p2', Bookings.fullName(them)); put('status', 'Finalising');
    const unopened = !profiles.hasOpened(them.id);
    put('type', type); put('notes', unopened ? `Made on the site. ${Bookings.fullName(them)} hadn't opened their ladder page yet` : 'Made on the site');
    await appendRow('Fixtures', row);
    bookings.settle(fid); // anything left from a deleted row that had the same ID
    bookings.offer(fid, p.id, r.slots, format);
    bookings.log(fid, p.id, `challenged ${them.id}, offering ${r.slots.map(x => `${x.date} ${x.time} ${x.venue}`).join('; ')} (${format})`);
    used('challenge', p.id); used('booking', p.id);
    // Nothing to say at the top: the new card's steps take over (Let him know, on WhatsApp or through the Director).
    bookings.tell(fid, 'due');
    notify(them, fid, `New challenge from ${p.name}`, `Pick a time: ${timesOf(r.slots)}`);
    return done('', '', them.name);
  }

  // A challenge to someone who isn't on the site yet: the challenger's phone opens a WhatsApp to the Ladder
  // Director with it (as this is sent), and a Requested row goes into the Fixtures tab so it's tracked, with the
  // times offered in its Notes. The site can't tell whether the WhatsApp was then sent, so the note says it was opened.
  if (action === 'whatsapp-challenge') {
    const them = byKey(d.model, String(body.opponent || ''));
    if (!them || them.id === p.id) return fail('Pick who to challenge.');
    const open = list.find(f => !f.outside && OPEN.includes(f.status) && [f.challenger, f.defender].sort().join('|') === [p.id, them.id].sort().join('|'));
    if (open) return fail(`You and ${them.name} already have a challenge open (ID ${open.id}), so it isn't on the sheet twice.`);
    const c = Ladder.canChallenge(withMoves(d), p.key, them.key);
    if (!c.ok) return fail(`You can't challenge ${them.name}: ${c.why}.`);
    const slots = (Array.isArray(body.slots) ? body.slots : []).slice(0, 3)
      .map(x => [Ladder.parseDate(x && x.date) ? dayText(Ladder.parseDate(x.date)) : '', tidy(String((x && x.time) || '')), tidy(String((x && x.venue) || ''))].filter(Boolean).join(' '))
      .filter(Boolean);
    const format = Bookings.FORMATS.includes(String(body.format || '')) ? String(body.format) : '';
    const fid = Bookings.nextId(d.tabs);
    const row = ((d.tabs.Fixtures || [])[0] || []).map(() => '');
    const put = (k, v) => { if (cols[k] >= 0) row[cols[k]] = v; };
    put('id', fid); put('opened', d.day); put('p1', Bookings.fullName(p)); put('p2', Bookings.fullName(them)); put('status', 'Requested');
    put('format', format); put('type', c.placement ? 'Placement' : 'Challenge');
    put('notes', `WhatsApp challenge opened on the site${slots.length ? `. Times offered: ${slots.join('; ')}` : ''}`);
    await appendRow('Fixtures', row);
    bookings.settle(fid); // anything left from a deleted row that had the same ID
    bookings.log(fid, p.id, `opened a WhatsApp challenge to ${them.id}, for ${director}`);
    used('challenge', p.id);
    return done(null, `Your challenge to ${them.name} is on the ladder sheet (ID ${fid}). Send the WhatsApp so ${director} can set it up.`);
  }

  // A match outside the ladder, against another player on it.
  if (action === 'add-match') {
    const v = Bookings.checkOutside(body, { today: d.day, launch: s.launchDate, back: Bookings.OUTSIDE_BACK });
    if (v.error) return fail(v.error);
    const them = byKey(d.model, String(body.opponent || ''));
    if (them && them.id === p.id) return fail('Pick who you’re playing.');
    const r = await addOutside(d, p, them, v, Bookings.fullName(p));
    if (r.twin) return fail(`Your match against ${them.name} on ${dayText(v.date)} is already there${r.twin.event ? ` (${r.twin.event})` : ''}: see your matches above.`);
    if (r.error) return fail(r.error);
    bookings.log(r.id, p.id, `added an outside match against ${them.id}: ${v.event}, ${v.date} ${v.time} ${v.venue}`);
    const over = nowLocal() >= Bookings.resultFrom({ matchDate: v.date, time: v.time });
    return done(directorWA(s, `Hi ${director}, I've added an external match for you to approve: ${p.name} v ${them.name}, ${v.event}, ${outsideWhen(v)}.${v.balls ? ` Balls: ${v.balls}.` : ''}\n${siteURL(req)}/#/admin/approvals`),
      `Sent to the Ladder Director to approve. Once approved, ${over ? 'you can enter the score here' : 'it goes on Fixtures'}.`, director);
  }

  const sh = Bookings.shown(list, md, p.id).find(x => x.f.id === String(body.id || ''));
  if (!sh) return fail('That challenge isn’t yours, or it has gone. Refresh the page.');
  const f = sh.f;
  // A result in words: "Jean Claude won 6-4 6-3", or "no result at 6-4 4-6 (Jean Claude's games first)".
  const resText = rp => rp.winner ? `${nm(rp.winner)} won ${rp.score}` : `no result at ${rp.score} (${nm(f.challenger)}'s games first)`;
  // A match shown for its result only (online challenges off, or an outside match) can only get a result here.
  if (sh.resultOnly && !['report', 'confirm', 'dispute', ...(f.outside ? ['remove-match'] : [])].includes(action)) return fail(`Ask the Ladder Director to change this match.`);
  const other = f.challenger === p.id ? f.defender : f.challenger;
  const otherP = d.model.players.get(other);
  const it = bookings.get(f.id) || {};
  const whenWas = `${dayText(f.matchDate)}${f.time ? ` at ${f.time}` : ''}`;
  const ping = (title, body) => notify(otherP, f.id, title, body);

  // Cancelling once a time is agreed (rules, Dec 2026): whoever cancels can expect to forfeit. The Director rules on it
  // (approve), and nothing in the sheet changes until he has; until then, the one who cancelled can take it back.
  if (action === 'cancel-match') {
    if (f.outside || !['confirmed', 'approval'].includes(f.status)) return fail('Only a match with an agreed time can be cancelled here.');
    if (it.report) return fail('A result has been entered for this match, so it can’t be cancelled.');
    if (it.cancel) return fail('This match is already cancelled, and with the Ladder Director to clear.');
    if (!Bookings.CANCEL_WHY[body.why]) return fail('Pick why you’re cancelling.');
    bookings.cancel(f.id, p.id, String(body.why), tidy(body.note).slice(0, 80));
    const said = Bookings.cancelWhy(bookings.get(f.id).cancel), because = said ? ` (${said})` : '';
    bookings.log(f.id, p.id, `cancelled ${f.matchDate} ${f.time}${because}, for ${director} to rule on`);
    ping(`${p.name} cancelled your match`, `It was on ${whenWas}${because}. ${director} will rule on it.`);
    return done(waTo(otherP, `Hi ${firstOf(other)}, sorry, I have to cancel our ladder match on ${whenWas}${because}. ${director} will rule on it: normally that's a forfeit by me.`),
      `Cancelled, and sent to the Ladder Director to rule on. Expect it to be a forfeit. Let ${nm(other)} know, so they don't go to the court.`, nm(other),
      { whatsapp: directorWA(s, `Hi ${director}, I've cancelled my ladder match: ${nm(f.challenger)} v ${nm(f.defender)}, ${whenWas}${f.venue ? `, ${f.venue}` : ''}${because}. Please rule on it on the admin page:\n${siteURL(req)}/#/admin/approvals`), to: director });
  }
  // The challenger has let the other player know about a new challenge (wa: on WhatsApp himself; findone: the
  // Director has), or asked the Director to (fin). Only while the challenge is still waiting on the other player.
  if (action === 'tell') {
    if (f.challenger !== p.id || !it.tell) return fail('Refresh the page: this isn’t waiting on you.');
    const how = { wa: ['done', 'wa'], fin: ['fin'], findone: ['done', 'fin'] }[body.how];
    if (!how) return fail('Refresh the page and try again.');
    bookings.tell(f.id, ...how);
    bookings.log(f.id, p.id, { wa: `let ${other} know on WhatsApp`, fin: `asked ${director} to let ${other} know`, findone: `${director} let ${other} know` }[body.how]);
    return done('', '', '');
  }
  if (action === 'cancel-undo') {
    if (!it.cancel) return fail('This match isn’t cancelled any more. Refresh the page.');
    if (it.cancel.by !== p.id) return fail('Only the player who cancelled it can take that back.');
    bookings.uncancel(f.id);
    bookings.log(f.id, p.id, 'can play after all: took back the cancellation');
    ping(`Your match with ${p.name} is still on`, `${whenWas}${f.venue ? `, ${f.venue}` : ''}. They can play after all.`);
    return done(waTo(otherP, `Hi ${firstOf(other)}, I can play our ladder match on ${whenWas} after all, so it's still on.`), `It's still on: ${whenWas}.`, nm(other));
  }
  if (it.cancel && ['confirmed', 'approval'].includes(f.status)) return fail('This match has been cancelled, and is with the Ladder Director to clear. Ask them if that’s wrong.');

  // A time agreed (picked on the site, or agreed on WhatsApp and put in here): Confirmed straight away, for the
  // Director to check when he likes, unless he's needed first (heldWhy): then "Awaiting approval" until he approves
  // it. Either way the challenger's other challenges still being arranged are cancelled by the site (rules: once one
  // is booked, the others go). It isn't him cancelling them, so nothing counts against anyone.
  const book = async (slot, format, how) => {
    const held = f.outside ? null : heldWhy(d, f, slot.venue, slot.date);
    const dropped = f.outside ? [] : list.filter(x => !x.outside && x.id !== f.id && x.challenger === f.challenger && ['requested', 'finalising'].includes(x.status));
    const full = id => Bookings.fullName(d.model.players.get(id));
    const dropNote = x => `${x.notes ? `${x.notes}. ` : ''}Cancelled by the site: ${full(f.challenger)} booked their challenge against ${full(f.defender)} (${f.id})`;
    await writeCells([
      ...cellsFor(f, { status: held ? 'Awaiting approval' : 'Confirmed', date: slot.date, time: slot.time, venue: slot.venue, format, confirmed: d.day }),
      ...dropped.flatMap(x => cellsFor(x, { status: 'Cancelled', notes: dropNote(x) })),
    ]);
    bookings.clearOffers(f.id);
    bookings.log(f.id, p.id, `agreed ${how === 'whatsapp' ? 'on WhatsApp, ' : ''}${slot.date} ${slot.time} ${slot.venue}${held ? `, for ${director} to approve (${held.why})` : ''}`);
    if (!held) {
      bookings.log(f.id, 'site', `booked ${slot.date} ${slot.time} ${slot.venue}: no approval needed, for ${director} to check`);
      bookings.review(f.id, 'booking', { by: p.id, how });
    }
    used('booking', p.id);
    for (const x of dropped) { bookings.settle(x.id); bookings.log(x.id, 'site', `cancelled: ${f.challenger} booked ${f.id}`); notify(d.model.players.get(x.defender), x.id, `${nm(f.challenger)}'s challenge is cancelled`, 'They booked another match first, so their challenge to you is off.'); }
    const names = dropped.map(x => nm(x.defender)).join(' and ').replace(/ and (?=.* and )/g, ', ');
    const gone = dropped.length ? `${dropped.length === 1 ? 'challenge' : 'challenges'} (to ${names}) ${dropped.length === 1 ? 'was' : 'were'} cancelled by the site now this one is booked. That doesn't count against you.` : '';
    return { held, gone, when: `${dayText(slot.date)} at ${slot.time}, ${slot.venue}`, court: held ? null : courtLines(d, f, slot.venue, p.id, director) };
  };

  if (action === 'offer') {
    if (!['requested', 'finalising', 'rain'].includes(f.status)) return fail('Times can only be offered before the match is booked.');
    const deadline = deadlineOf(f, s);
    const r = Bookings.checkSlots(body.slots, d.day, deadline);
    if (r.error) return fail(r.error);
    const clash = f.outside ? '' : weekClash(d, f, r.slots, p.id, { skip: f.id, end: deadline || undefined });
    if (clash) return fail(clash);
    const format = String(body.format || '');
    if (!Bookings.FORMATS.includes(format)) return fail('Pick the 3rd-set format.');
    bookings.offer(f.id, p.id, r.slots, format);
    bookings.log(f.id, p.id, `offered ${r.slots.map(x => `${x.date} ${x.time} ${x.venue}`).join('; ')} (${format})`);
    used('booking', p.id);
    if (f.status === 'requested') await writeCells(cellsFor(f, { status: 'Finalising' }));
    ping(`${p.name} offered times`, `Pick one: ${timesOf(r.slots)}`);
    return done(waTo(otherP, `Hi ${firstOf(other)}, I've offered some times for our ladder match (3rd set: ${format}):\n${slotLines(r.slots)}\nPick one on your ladder page:\n${myPageURL}`), `Times sent to ${nm(other)}.`, nm(other));
  }

  if (action === 'accept') {
    const of = it.offers;
    if (!of || of.by === p.id) return fail('There are no times from the other player to pick from.');
    const slot = of.slots[+body.slot];
    if (!slot) return fail('Pick one of the times.');
    if (slot.date < d.day) return fail('That time has gone. Ask for new times.');
    const clash = f.outside ? '' : weekClash(d, f, [slot], p.id, { skip: f.id, end: slot.date });
    if (clash) return fail(`${clash.replace(/ Pick times from .*| There's no free .*/, '')} Offer other times instead.`);
    const r = await book(slot, of.format, 'site');
    const mineGone = r.gone && p.id === f.challenger ? ` Your other ${r.gone}` : '', theirsGone = r.gone && other === f.challenger ? ` Your other ${r.gone}` : '';
    ping(r.held ? `${p.name} picked a time` : `Match booked with ${p.name}`, `${r.when} (3rd set: ${of.format}).${r.held ? ` ${director} just has to approve it.` : ''}${theirsGone}`);
    if (r.held) {
      return done(directorWA(s, `Hi ${director}, ${nm(f.challenger)} and ${nm(f.defender)} have agreed their ladder match: ${r.when} (3rd set: ${of.format}). It needs you first: ${r.held.text}. Please approve it on the admin page:\n${siteURL(req)}/#/admin/approvals`),
        `Agreed: ${r.when}. The Ladder Director approves it first (${r.held.text}), then it's booked.${mineGone}`, director,
        { whatsapp: waTo(otherP, `Hi ${firstOf(other)}, agreed: our ladder match is on ${r.when} (3rd set: ${of.format}). ${director} just has to approve it.${theirsGone}`), to: nm(other) });
    }
    const c = r.court;
    return done(waTo(otherP, `Hi ${firstOf(other)}, booked: our ladder match is on ${r.when} (3rd set: ${of.format}).${c ? ` ${c.msg}` : ''}${theirsGone}`),
      `Booked: ${r.when}.${c ? ` ${c.mine}` : ''}${mineGone}`, nm(other),
      { whatsapp: directorWA(s, `Hi ${director}, for your info: ${nm(f.challenger)} and ${nm(f.defender)} have booked their ladder match on the site: ${r.when} (3rd set: ${of.format}).${c ? c.fin : ''}`), to: director });
  }

  // Agreed on WhatsApp with a player who isn't on the site: the player who is puts in the day, time, venue and 3rd
  // set, and it's booked as if picked here (held for the Director where he's needed). It can be a day just gone,
  // for a match played before it was put in, so its result can go in next.
  if (action === 'put-time') {
    if (f.outside || !['requested', 'finalising', 'rain'].includes(f.status)) return fail('Only a challenge still being arranged can be put in here.');
    if (profiles.hasLink(other)) return fail(`${nm(other)} is on the site, so offer them times and they pick one.`);
    const sl = body.slot || {};
    const slot = { date: tidy(sl.date), time: tidy(sl.time), venue: tidy(sl.venue).slice(0, 60) };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(slot.date) || !Ladder.parseDate(slot.date)) return fail('Pick the day.');
    if (!/^\d{1,2}:\d{2}$/.test(slot.time)) return fail('Put in the time, like 17:30.');
    if (!slot.venue) return fail('Put in the venue.');
    const deadline = deadlineOf(f, s), earliest = [f.opened || '', Ladder.addDays(d.day, -14)].sort().pop();
    if (slot.date < earliest) return fail(`That's before the challenge was made. Ask the Ladder Director.`);
    if (deadline && slot.date > deadline) return fail(`The match has to be played by ${dayText(deadline)}. Ask the Ladder Director for more time.`);
    const format = String(body.format || '');
    if (!Bookings.FORMATS.includes(format)) return fail('Pick the 3rd-set format.');
    if (body.agreed !== true) return fail(`Tick the box to say ${nm(other)} agreed to this on WhatsApp.`);
    if (slot.date >= d.day) {
      const clash = weekClash(d, f, [slot], p.id, { skip: f.id, end: slot.date });
      if (clash) return fail(clash.replace(/ Pick times from .*| There's no free .*/, ''));
    }
    const r = await book(slot, format, 'whatsapp');
    await writeCells(cellsFor(f, { notes: `${f.notes ? `${f.notes}. ` : ''}Put in by ${Bookings.fullName(p)}, who says ${Bookings.fullName(otherP)} agreed it on WhatsApp${r.held ? '' : `: for ${director} to confirm with them`}` }));
    const mineGone = r.gone && p.id === f.challenger ? ` Your other ${r.gone}` : '';
    if (r.held) {
      return done(directorWA(s, `Hi ${director}, ${nm(f.challenger)} and ${nm(f.defender)} agreed their ladder match on WhatsApp: ${r.when} (3rd set: ${format}). It needs you first: ${r.held.text}. Please approve it on the admin page:\n${siteURL(req)}/#/admin/approvals`),
        `Put in: ${r.when}. The Ladder Director approves it first (${r.held.text}), then it's booked.${mineGone}`, director);
    }
    const c = r.court;
    return done(waTo(otherP, `Hi ${firstOf(other)}, I've put our ladder match on the site: ${r.when} (3rd set: ${format}).${c ? ` ${c.msg}` : ''}`),
      `Booked: ${r.when}. The Ladder Director confirms it with ${firstOf(other)}. ${slot.date <= d.day ? 'Enter the result once you’ve played. ' : ''}${c ? c.mine : ''}${mineGone}`.trim(), nm(other),
      { whatsapp: directorWA(s, `Hi ${director}, ${nm(f.challenger)} and ${nm(f.defender)} agreed their ladder match on WhatsApp and I've put it on the site: ${r.when} (3rd set: ${format}). ${nm(other)} isn't on the site, so please confirm it with them:\n${siteURL(req)}/#/admin/approvals${c ? `\n${c.fin.trim()}` : ''}`), to: director });
  }

  // Moving a booked match (Confirmed, or agreed and waiting for the Director): either player offers new times, up
  // to the end of the match window; the other picks one, offers others, or keeps the time it has. Until a new one
  // is picked (and, once Confirmed, the Director approves it), the match stays where it is.
  if (['move', 'move-pick', 'move-keep'].includes(action)) {
    if (!['confirmed', 'approval'].includes(f.status) || f.outside) return fail('Only a booked ladder match can be moved here. Ask the Ladder Director.');
    if (it.report) return fail('A result has been entered for this match, so it can’t be moved.');
    const mv = it.move;
    if (mv && mv.agreed) return fail(`The new time is with ${director} to approve. Ask them if it needs to change again.`);
    const was = `${dayText(f.matchDate)}${f.time ? ` at ${f.time}` : ''}`;
    const why = mv ? Bookings.MOVE_WHY[mv.why] : '';

    if (action === 'move') {
      const deadline = deadlineOf(f, s);
      const r = Bookings.checkSlots(body.slots, d.day, deadline);
      if (r.error) return fail(r.error);
      r.slots.forEach(x => { x.venue = noCourt(x.venue) || x.venue; }); // a new time needs its court booked again
      const clash = weekClash(d, f, r.slots, p.id, { skip: f.id, end: deadline || undefined });
      if (clash) return fail(clash);
      if (!mv) {
        const reason = Object.keys(Bookings.MOVE_WHY).includes(body.why) ? body.why : '';
        bookings.move(f.id, p.id, r.slots, reason);
        // Rescheduling unbooks it: the sheet says Finalising until a new time is picked (or the old one kept).
        if (f.status === 'confirmed') await writeCells(cellsFor(f, { status: 'Finalising' }));
        bookings.log(f.id, p.id, `asked to move it from ${f.matchDate} ${f.time}${reason ? ` (${reason})` : ''}, offering ${r.slots.map(x => `${x.date} ${x.time} ${x.venue}`).join('; ')}`);
        used('booking', p.id);
        const because = reason ? ` (${Bookings.MOVE_WHY[reason]})` : '';
        ping(`${p.name} needs to move your match`, `It was on ${was}${because}. Pick a new time: ${timesOf(r.slots)}`);
        return done(waTo(otherP, `Hi ${firstOf(other)}, I need to move our ladder match on ${was}${because}. These times suit me:\n${slotLines(r.slots)}\nPick one on your ladder page, or keep the original time:\n${myPageURL}`),
          `Sent to ${nm(other)} to pick a new time. Until then the match isn't booked.`, nm(other));
      }
      bookings.moveOffer(f.id, p.id, r.slots);
      bookings.log(f.id, p.id, `offered other times for the move: ${r.slots.map(x => `${x.date} ${x.time} ${x.venue}`).join('; ')}`);
      used('booking', p.id);
      ping(`${p.name} offered other times`, `To move your match on ${was}: ${timesOf(r.slots)}`);
      return done(waTo(otherP, `Hi ${firstOf(other)}, about moving our ladder match on ${was}: these times suit me:\n${slotLines(r.slots)}\nPick one on your ladder page:\n${myPageURL}`),
        `Sent to ${nm(other)} to pick one.`, nm(other));
    }

    if (action === 'move-pick') {
      if (!mv || !mv.offer || mv.offer.by === p.id) return fail('There are no new times from the other player to pick from.');
      const slot = mv.offer.slots[+body.slot];
      if (!slot) return fail('Pick one of the times.');
      if (slot.date < d.day) return fail('That time has gone. Offer other times.');
      const clash = weekClash(d, f, [slot], p.id, { skip: f.id, end: slot.date });
      if (clash) return fail(`${clash.replace(/ Pick times from .*| There's no free .*/, '')} Offer other times instead.`);
      const when = `${dayText(slot.date)} at ${slot.time}, ${slot.venue}`;
      const note = `Moved from ${was}${f.venue ? `, ${f.venue}` : ''}, asked by ${firstOf(mv.by)}${why ? ` (${why})` : ''}`;
      if (f.status === 'approval') {
        // Not approved yet: the new time simply replaces the one waiting for the Director.
        await writeCells(cellsFor(f, { date: slot.date, time: slot.time, venue: slot.venue, notes: f.notes ? `${f.notes}. ${note}` : note }));
        bookings.unmove(f.id);
        bookings.log(f.id, p.id, `moved it to ${slot.date} ${slot.time} ${slot.venue}, for ${director} to approve`);
        ping(`${p.name} picked a new time`, `${when}. ${director} just has to approve it.`);
        return done(directorWA(s, `Hi ${director}, ${nm(f.challenger)} and ${nm(f.defender)} have moved their ladder match (not approved yet) from ${was} to ${when}. Please approve the new time on the admin page${/claremont/i.test(slot.venue) ? ' and book the court' : ''}:\n${siteURL(req)}/#/admin/approvals`),
          `Moved to ${when}. The Ladder Director approves it next.`, director,
          { whatsapp: waTo(otherP, `Hi ${firstOf(other)}, I've picked ${when} for our ladder match. ${director} just has to approve it.`), to: nm(other) });
      }
      // Moved straight away, for the Director to check, unless he's needed: a pass that doesn't cover the new day,
      // or two visitors at the home club, old venue or new (he books the court, so he moves it).
      const held = heldWhy(d, f, slot.venue, slot.date) || heldWhy(d, f, f.venue || '', slot.date);
      if (!held) {
        await writeCells(cellsFor(f, { ...(f.unconfirmed ? { status: 'Confirmed' } : {}), date: slot.date, time: slot.time, venue: slot.venue, notes: f.notes ? `${f.notes}. ${note}` : note }));
        bookings.unmove(f.id);
        bookings.log(f.id, p.id, `moved it to ${slot.date} ${slot.time} ${slot.venue}: no approval needed, for ${director} to check`);
        bookings.review(f.id, 'move', { by: p.id, askedBy: mv.by, why: mv.why || '', from: { date: f.matchDate, time: f.time, venue: f.venue }, to: { date: slot.date, time: slot.time, venue: slot.venue } });
        const c = courtLines(d, f, `${f.venue || ''} ${slot.venue}`, p.id, director, true);
        ping(`Your match with ${p.name} has moved`, `Now ${when}. It was on ${was}.`);
        return done(waTo(otherP, `Hi ${firstOf(other)}, I've picked ${when}: our ladder match has moved.${c ? ` ${c.msg}` : ''}`),
          `Moved to ${when}.${c ? ` ${c.mine}` : ''}`, nm(other),
          { whatsapp: directorWA(s, `Hi ${director}, for your info: ${nm(f.challenger)} and ${nm(f.defender)} have moved their ladder match from ${was} to ${when}${why ? ` (${why})` : ''}.${c ? c.fin : ''}`), to: director });
      }
      bookings.moveAgree(f.id, p.id, slot);
      bookings.log(f.id, p.id, `agreed to move it to ${slot.date} ${slot.time} ${slot.venue}, for ${director} to approve`);
      ping(`${p.name} picked a new time`, `${when}. ${director} just has to approve the move.`);
      return done(directorWA(s, `Hi ${director}, ${nm(f.challenger)} and ${nm(f.defender)} want to move their ladder match from ${was} to ${when}${why ? ` (${why})` : ''}. It needs you: ${held.text}. Please approve it on the admin page${/claremont/i.test(slot.venue) || /claremont/i.test(f.venue) ? ' and move the court booking' : ''}:\n${siteURL(req)}/#/admin/approvals`),
        `Agreed: ${when}. Once the Ladder Director approves it, it's booked.`, director,
        { whatsapp: waTo(otherP, `Hi ${firstOf(other)}, I've picked ${when} for our ladder match. ${director} just has to approve the move.`), to: nm(other) });
    }

    // move-keep: the match stays where it is (the one who asked changed his mind, or the other can't move it).
    if (!mv) return fail('This match isn’t being moved.');
    if (f.unconfirmed) await writeCells(cellsFor(f, { status: 'Confirmed' }));
    bookings.unmove(f.id);
    bookings.log(f.id, p.id, 'kept the original time');
    const mine = mv.by === p.id;
    ping(`Your match with ${p.name} isn't moving`, `It stays ${was}${f.venue ? `, ${f.venue}` : ''}.`);
    return done(waTo(otherP, mine ? `Hi ${firstOf(other)}, I can make our ladder match on ${was} after all, so let's keep it.`
      : `Hi ${firstOf(other)}, sorry, I can't move our ladder match, so it stays ${was}. If that doesn't work for you, let's ask ${director}.`),
      `It stays ${was}.`, nm(other));
  }

  // Calling off a challenge before a time is agreed: the challenger withdraws it (Cancelled, free), or the player
  // challenged refuses it (Declined: nobody moves, but it costs him days of his own challenges). Once they've agreed
  // a time, it's cancel-match. The sheet's Notes say who, at what step and why, and the other player's page says so
  // for a few days.
  // The court, once it's booked: the club and its number, which go in the venue ("Claremont, court 2").
  if (action === 'court') {
    if (f.outside || !['confirmed', 'approval'].includes(f.status)) return fail('The court is booked once the match has a time.');
    if (it.report) return fail('A result has been entered, so the court is done with.');
    if (it.move && !it.move.agreed) return fail('The match is being moved: book the court once the new time is set.');
    const club = noCourt(tidy(body.club)).slice(0, 50), no = tidy(body.court).replace(/^(?:court|ct)\.?\s*/i, '');
    if (!club) return fail('Put in the club.');
    if (!/^\d{1,2}[a-z]?$/i.test(no)) return fail('Put in the court number.');
    const venue = `${club}, court ${no}`;
    await writeCells(cellsFor(f, { venue }));
    bookings.log(f.id, p.id, `booked court ${no} at ${club}`);
    return done(); // the card shows it (Court ✓, the venue with its court): nothing to say, nobody to tell
  }

  if (action === 'withdraw' || action === 'decline') {
    const declining = action === 'decline';
    if (declining ? f.defender !== p.id : f.challenger !== p.id) return fail(declining ? 'Only the player who was challenged can refuse it.' : 'Only the player who made the challenge can withdraw it.');
    if (f.outside || !['requested', 'finalising'].includes(f.status)) return fail(`You've both agreed a time, so it can't be ${declining ? 'refused' : 'withdrawn'} now: reschedule or cancel it.`);
    const whyKey = Bookings.END_WHY[body.why] ? String(body.why) : '';
    const extra = tidy(body.note).slice(0, 80);
    const why = [whyKey === 'other' && extra ? '' : Bookings.END_WHY[whyKey], extra].filter(Boolean).join(': ');
    const stage = Bookings.stageOf(f, it, p.id);
    const words = { none: 'before any times were offered', theirs: `with ${Bookings.fullName(otherP)}'s times offered`, own: 'after offering times' }[stage];
    const note = `${f.notes ? `${f.notes}. ` : ''}${declining ? 'Declined' : 'Withdrawn'} by ${Bookings.fullName(p)} on the site, ${words}${why ? ` (${why})` : ''}`;
    await writeCells(cellsFor(f, { status: declining ? 'Declined' : 'Cancelled', notes: note }));
    bookings.settle(f.id);
    bookings.end(f.id, p.id, declining ? 'declined' : 'withdrew', whyKey, extra, stage);
    bookings.log(f.id, p.id, `${declining ? 'declined' : 'withdrew'}, ${words}${why ? ` (${why})` : ''}`);
    const said = why ? ` (${why})` : '';
    ping(declining ? `${p.name} refused your challenge` : `${p.name} withdrew their challenge`, `${why ? `${why.charAt(0).toUpperCase()}${why.slice(1)}. ` : ''}${declining ? 'Nobody moves, and you can challenge again.' : 'Nothing for you to do.'}`);
    return declining
      ? done(waTo(otherP, `Hi ${firstOf(other)}, sorry, I can’t take your ladder challenge${said}.`), `Challenge refused. Nobody moves, and ${nm(other)} can challenge again. It costs you days of your own challenges: see who you can challenge, and when, below.`, nm(other))
      : done(waTo(otherP, `Hi ${firstOf(other)}, I've withdrawn my ladder challenge${said}. Sorry!`), 'Challenge withdrawn. No penalty.', nm(other));
  }

  // Either player takes an outside match off, until a result is entered. Its row stays, as Cancelled.
  if (action === 'remove-match') {
    if (!f.outside) return fail('That’s a challenge: withdraw it instead.');
    if (it.report) return fail('A result has been entered, so ask the Ladder Director to take it off.');
    const note = `Removed on the site by ${Bookings.fullName(p)}`;
    await writeCells(cellsFor(f, { status: 'Cancelled', notes: f.notes ? `${f.notes.replace(/\.\s*$/, '')}. ${note}` : note }));
    bookings.settle(f.id);
    bookings.log(f.id, p.id, 'removed the outside match');
    ping(`${p.name} took your match off the site`, `${f.event || Ladder.MATCH_TYPES[f.kind].label}, ${outsideWhen(f)}.`);
    return done(waTo(otherP, `Hi ${firstOf(other)}, I've taken our ${f.event || Ladder.MATCH_TYPES[f.kind].label} match (${outsideWhen(f)}) off the ladder site.`), 'Match removed.', nm(other));
  }

  if (action === 'report') {
    if (!Bookings.scheduled(f) && f.status !== 'rain') return fail(f.status === 'approval' ? `A result can be entered once the Ladder Director has approved the ${f.outside ? 'match' : 'booking'}.` : 'A result can be entered once the match is booked.');
    if (it.report && it.report.agreed) return fail(`You've both agreed the result: it's with the Ladder Director to approve.`);
    const from = Bookings.resultFrom(f);
    if (from && nowLocal() < from) return fail(`The result can be entered from ${from.slice(11)} on ${dayText(from.slice(0, 10))}, an hour before the match.`);
    // "none": no result (play was stopped and the Director lets the score stand). The score is typed from the
    // reporter's side and kept from the challenger's.
    const none = String(body.winner || '') === 'none';
    const winner = none ? null : byKey(d.model, String(body.winner || ''));
    if (!none && (!winner || ![f.challenger, f.defender].includes(winner.id))) return fail('Pick who won.');
    const date = String(body.date || f.matchDate || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Pick the day you played.');
    if (date > d.day) return fail("That day hasn't come yet: enter the result after the match.");
    const sc = none ? Bookings.checkNoResult(body.score, p.id !== f.challenger) : Bookings.checkScore(body.score, winner.id === p.id);
    if (sc.error) return fail(sc.error);
    const balls = f.outside ? Bookings.eventBalls(body.ballBrand) : Bookings.checkBalls(body.ballBrand, body.ballState); // optional
    // The other player retired from an outside match: the winner says how far he goes up (rules, section 7). Entered by
    // the other player, he says it when he confirms; not on the site, the Director puts it in.
    const jc = none ? null : jumpChoice(d, f, winner.id, sc.score, date);
    const jump = jc && winner.id === p.id ? jumpOK(jc, body.jump) : '';
    if (jc && winner.id === p.id && !jump) return fail('Choose how far you go up the ladder.');
    bookings.report(f.id, p.id, none ? '' : winner.id, sc.score, date, balls, jump);
    bookings.unmove(f.id);
    bookings.log(f.id, p.id, `entered ${none ? 'no result at' : `${winner.id} won`} ${sc.score} on ${date}${balls ? ` (balls: ${balls})` : ''}${jump ? `, jump: ${jump}` : ''}`);
    used('result', p.id);
    const res = resText({ winner: none ? '' : winner.id, score: sc.score });
    // The other player isn't on the site to confirm it: it goes into the sheet now (the ladder moves), and the
    // Director checks it with him when he likes. The other player hears on WhatsApp, to say if it's wrong.
    if (!profiles.hasLink(other)) {
      bookings.log(f.id, p.id, `${other} isn't on the site: in the sheet straight away, for ${director} to check`);
      await putResult(d, f, bookings.get(f.id).report, { by: p.id, solo: true });
      return done(waTo(otherP, `Hi ${firstOf(other)}, I've put our ladder result on the site: ${res} (${dayText(date)}). ${director} will confirm it with you. If it's not right, please tell them.`),
        `Result in: ${res}. ${none ? 'It goes into the stats; nobody moves.' : jc && !jump ? `The ladder moves once ${firstOf(other)} has chosen how far to go up.` : 'The ladder is updated.'} The Ladder Director confirms it with ${firstOf(other)}.`, nm(other),
        { whatsapp: directorWA(s, `Hi ${director}, ladder result: ${nm(f.challenger)} v ${nm(f.defender)}: ${res} (${dayText(date)}). ${nm(other)} isn't on the site, so please confirm it with them:\n${siteURL(req)}/#/admin/approvals`), to: director });
    }
    ping(`${p.name} entered your result`, `${res}. Check it and confirm.`);
    return done(waTo(otherP, `Hi ${firstOf(other)}, I've entered our ladder result: ${res}. Please confirm it on your ladder page:\n${myPageURL}`), `Result sent to ${nm(other)} to confirm.`, nm(other));
  }

  if (action === 'confirm') {
    const rp = it.report;
    if (!rp || rp.by === p.id || rp.agreed) return fail('There is no result from the other player to confirm.');
    const balls = rp.balls ? '' : f.outside ? Bookings.eventBalls(body.ballBrand) : Bookings.checkBalls(body.ballBrand, body.ballState); // if the first player left them out
    const jc = jumpChoice(d, f, rp.winner, rp.score, rp.date), mine = jc && rp.winner === p.id ? jumpOK(jc, body.jump) : '';
    if (jc && rp.winner === p.id && !mine) return fail('Choose how far you go up the ladder.');
    bookings.agree(f.id, false, balls, mine);
    bookings.log(f.id, p.id, `confirmed the result: in the sheet straight away, for ${director} to check${balls ? ` (balls: ${balls})` : ''}`);
    // Both agree: it goes into the sheet now and the ladder moves. The Director checks it when he likes.
    await putResult(d, f, bookings.get(f.id).report, { by: rp.by, confirmedBy: p.id });
    return done(waTo(otherP, `Hi ${firstOf(other)}, I've confirmed our ladder result (${resText(rp)}). It's in.`),
      `Result in: ${resText(rp)}. ${rp.winner ? 'The ladder is updated.' : 'It goes into the stats; nobody moves.'} The Ladder Director checks it later.`, nm(other));
  }

  if (action === 'dispute') {
    if (!it.report || it.report.by === p.id || it.report.agreed) return fail('There is no result from the other player to dispute.');
    const why = String(body.why || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    bookings.dispute(f.id, p.id, why);
    bookings.log(f.id, p.id, `disputed the result${why ? `: ${why}` : ''}`);
    const dirP = { phone: s.directorWhatsApp };
    return done(waTo(dirP, `Hi ${director}, ${nm(it.report.by)} entered our ladder result (${nm(f.challenger)} v ${nm(f.defender)}) as ${resText(it.report)}, but that's not right${why ? `: ${why}` : ''}.`), `The Ladder Director will sort it out. Send them a message to explain.`, director);
  }

  return send(res, 404, { error: 'Not found' });
}

// The fixtures two players are moving (a new time being arranged), for the Fixtures page.
// The view with them, for the weekly limits: a match being moved holds no week until its new time is picked.
const withMoves = d => ({ ...d.view, fixtures: withEnded(d.view.fixtures), moving: movingIds() || [], owes: owesOf(d) });
// The public challenges, with the day each one called off was called off on the site (endedOn): declined, for the days
// that costs (Ladder.declineBlocks); withdrawn, cut by the site when another was booked, or cancelled by the Director
// (the day the site first saw it), so the reply rating can tell it was called off in good time. And, for a forfeit cleared before its match day, the day it was booked
// for (weekDate), for the weekly limits.
const localDay = iso => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
function withEnded(list) {
  if (!bookings || !list) return list;
  return list.map(f => {
    if (!['declined', 'cancelled', 'forfeit'].includes(f.status)) return f;
    const it = bookings.get(f.id) || {}, e = it.ended;
    if (f.status === 'forfeit') return it.week && it.week > (f.matchDate || '') ? { ...f, weekDate: it.week } : f;
    if (e && e.at && e.how === (f.status === 'declined' ? 'declined' : 'withdrew')) return { ...f, endedOn: localDay(e.at) };
    const cut = f.status === 'cancelled' && (it.log || []).find(l => l.by === 'site' && /^cancelled: /.test(l.what));
    const on = cut ? localDay(cut.at) : f.status === 'cancelled' ? confirmWatcher.endedOn(f.id) : '';
    return on ? { ...f, endedOn: on } : f;
  });
}
// Replies owed (rules, Dec 2026: no new challenge while one is owed), by player key: [{ id, other (key), move }].
// Owed by whoever has the other player's times to pick from, on a challenge being arranged or a booked match being
// moved; or, on one with no times offered yet, by the player challenged (when he's on the site).
function owesOf(d) {
  if (!bookings || !d.model) return undefined;
  const out = {}, key = id => (d.model.players.get(id) || {}).key;
  const other = (f, id) => (id === f.challenger ? f.defender : f.challenger);
  for (const f of fixturesOf(d)) {
    if (f.outside) continue;
    const it = bookings.get(f.id) || {};
    if (it.cancel) continue;
    let w = null, move = false;
    if (f.status === 'confirmed' && it.move && !it.move.agreed && !it.report) { w = other(f, it.move.offer ? it.move.offer.by : it.move.by); move = true; }
    else if (['requested', 'finalising'].includes(f.status) && !it.report) w = it.offers ? other(f, it.offers.by) : profiles && profiles.hasLink(f.defender) ? f.defender : null;
    if (!w || !key(w)) continue;
    (out[key(w)] = out[key(w)] || []).push({ id: f.id, other: key(other(f, w)), move: move || undefined });
  }
  return out;
}
const movingIds = () => {
  if (!bookings) return undefined;
  const ids = Object.entries(bookings.all()).filter(([, it]) => it.move).map(([id]) => id);
  return ids.length ? ids : undefined;
};
// The Fixtures tab as the booking steps see it: a match being rescheduled (Finalising in the sheet) is still a
// booked match with a move on it.
const fixturesOf = d => Bookings.fixtures(d.tabs, d.model, movingIds());

// An outside match the other player retired from (rules, section 7): what the winner can choose, or null when there's
// nothing to choose (no retirement, a winner from above, from before the rule, or only one jump possible).
function jumpChoice(d, f, winner, score, date) {
  if (!f.outside || !winner || date < Ladder.RETIRE_RULES_FROM) return null;
  const at = id => d.model.ladder.indexOf(id), loser = winner === f.challenger ? f.defender : f.challenger;
  const j = at(winner) < 0 || at(loser) < 0 ? null : Ladder.retireJump(Ladder.parseScore(score), at(winner) - at(loser));
  return j && j.options.length > 1 ? j : null;
}
const jumpOK = (j, v) => (j.options.find(o => o.v === String(v || '')) || {}).v || '';
const jumpSays = v => (v === 'Full' ? 'the full jump' : v === 'Stay' ? 'staying where they are' : `up to ${v} places`);

// What's waiting for the Director: each time agreed on the site (stage 'booking', the Fixtures row is "Awaiting
// approval") and each result both players have agreed (stage 'result'), oldest first.
function approvals(d) {
  if (!bookings) return [];
  const nm = x => d.model.players.get(x).name;
  const out = [];
  for (const f of fixturesOf(d)) {
    const it = bookings.get(f.id) || {};
    const base = { id: f.id, row: f.row, placement: f.placement || undefined, challenger: nm(f.challenger), defender: nm(f.defender),
      matchDate: f.matchDate, time: f.time, venue: f.venue, format: f.format };
    const when = st => ((it.log || []).filter(l => st.test(l.what)).pop() || {}).at || '';
    if (it.cancel && ['confirmed', 'approval'].includes(f.status)) {
      // Cancelled by a player: whatever else it's waiting for comes after this.
      const cx = it.cancel, plan = planChallenge(d, { id: f.id, kind: 'close', how: cx.by === f.challenger ? 'forfeit-c' : 'forfeit-d' });
      out.push({ ...base, stage: 'cancel', at: cx.at, on: localDay(cx.at), by: nm(cx.by), other: nm(cx.by === f.challenger ? f.defender : f.challenger), why: Bookings.cancelWhy(cx), moves: plan.moves || '' });
    } else if (f.status === 'approval' && f.outside) {
      const l = (it.log || []).filter(x => /^added an outside match/.test(x.what)).pop();
      out.push({ ...base, stage: 'external', at: l ? l.at : '', by: l ? nm(l.by) : '', label: Ladder.MATCH_TYPES[f.kind].label, event: f.event || undefined, balls: f.balls || undefined });
    } else if (f.status === 'approval') out.push({ ...base, stage: 'booking', at: when(/^agreed/), held: (heldWhy(d, f, f.venue, f.matchDate) || {}).text });
    else if (f.status === 'confirmed' && it.move && it.move.agreed) {
      const mv = it.move;
      out.push({ ...base, stage: 'move', at: mv.agreed.at, to: { date: mv.agreed.date, time: mv.agreed.time, venue: mv.agreed.venue },
        held: (heldWhy(d, f, mv.agreed.venue, mv.agreed.date) || heldWhy(d, f, f.venue || '', mv.agreed.date) || {}).text,
        by: nm(mv.by), why: Bookings.MOVE_WHY[mv.why] || '', asked: mv.at.slice(0, 10) });
    }
    else if (!['played', 'forfeit'].includes(f.status) && it.report) {
      // Every result entered on the site, from the moment it's entered: who has confirmed it (the one who entered
      // it; the other once he agrees), so the Director can finalise it without waiting for a player who never looks.
      const rp = it.report, other = rp.by === f.challenger ? f.defender : f.challenger;
      const sides = rp.winner ? [rp.winner, rp.winner === f.challenger ? f.defender : f.challenger] : [f.challenger, f.defender];
      const yes = id => id === rp.by || (id === other && !!rp.agreed && !rp.solo);
      out.push({ ...base, stage: 'result', at: rp.at, winner: rp.winner ? nm(rp.winner) : '', score: rp.score, played: rp.date, balls: rp.balls || undefined,
        jump: rp.jump ? jumpSays(rp.jump) : undefined,
        players: sides.map((id, i) => ({ name: nm(id), wl: rp.winner ? (i ? 'L' : 'W') : '', confirmed: yes(id), entered: id === rp.by, onSite: profiles.hasLink(id) })),
        enteredAt: rp.at, dispute: it.dispute ? { by: nm(it.dispute.by), why: it.dispute.why || '' } : undefined });
    }
  }
  // A retirement in an outside match whose winner hasn't chosen how far to go up: nobody moves until it's chosen.
  for (const m of d.model.matches) {
    if (!m.jumpDue || /^R\d+$/.test(m.id)) continue; // (a row with no ID is on the sheet checks)
    const f = fixturesOf(d).find(x => x.row === m.row);
    if (!f) continue;
    out.push({ id: f.id, row: f.row, challenger: nm(f.challenger), defender: nm(f.defender), stage: 'jump', at: m.date, winner: nm(m.w), loser: nm(m.l), score: m.score.text, played: m.date,
      label: Ladder.MATCH_TYPES[f.kind].label, event: f.event || undefined, rule: m.jump.rule, from: m.wRank, options: m.jump.options,
      ask: waTo(d.model.players.get(m.w), `Hi ${tidy(d.model.players.get(m.w).first)}, ${nm(m.l)} retired from your ${f.event || Ladder.MATCH_TYPES[f.kind].label} match, so you choose how far you go up the ladder: ${m.jump.options.map(o => (o.places ? `${o.v === 'Full' ? 'the full ' : ''}${o.places} place${o.places === 1 ? '' : 's'} (to #${m.wRank - o.places})` : `stay at #${m.wRank}`)).join(', ')}. Which would you like?`) });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// A result into its Fixtures row: Winner, Score, Status Played (or No result), the day and the balls, and the
// ladder moves. review: when it goes in without the Director ({ by, confirmedBy } or { by, solo }), it's kept for him
// to check later, with what the row had before, so he can take it out again.
async function putResult(d, f, rp, review) {
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const cells = vals => Object.entries(vals).filter(([c]) => cols[c] >= 0).map(([c, value]) => ({ tab: 'Fixtures', row: f.row, col: cols[c], value }));
  const raw = ((d.tabs.Fixtures || [])[f.row - 1] || [])[cols.status] || '';
  const w = rp.winner ? d.model.players.get(rp.winner) : null;
  await writeCells(cells({ winner: w ? Bookings.fullName(w) : '', score: rp.score, status: w ? 'Played' : 'No result', date: rp.date, jump: rp.jump || '', ...(rp.balls ? { balls: rp.balls } : {}) }));
  bookings.settle(f.id);
  if (review) bookings.review(f.id, 'result', { ...review, winner: rp.winner || '', score: rp.score, date: rp.date, was: { status: String(raw), date: f.matchDate || '', balls: !!rp.balls && !f.balls } });
  return w;
}

// What went through on the site without the Director, for him to check when he likes (Approvals tab, To check):
// times booked, matches moved and results in the sheet, oldest first. Each says whether it can still be undone
// (nothing has happened to it since in the sheet).
function toCheck(d) {
  if (!bookings) return [];
  const nm = x => (d.model.players.get(x) || { name: x }).name;
  const out = [];
  for (const f of fixturesOf(d)) {
    const it = bookings.get(f.id) || {}, rv = it.review;
    if (!rv || it.cancel) continue;
    const base = { id: f.id, row: f.row, challenger: nm(f.challenger), defender: nm(f.defender), matchDate: f.matchDate, time: f.time, venue: f.venue, format: f.format, placement: f.placement || undefined,
      label: f.outside ? Ladder.MATCH_TYPES[f.kind].label : undefined, event: f.outside ? f.event || undefined : undefined };
    // must: only one player vouched for it (the other isn't on the site), so the Director confirms it with him.
    const other = id => nm(id === f.challenger ? f.defender : f.challenger);
    if (rv.booking) out.push({ ...base, stage: 'booking', at: rv.booking.at, by: nm(rv.booking.by), how: rv.booking.how, must: rv.booking.how === 'whatsapp', other: other(rv.booking.by),
      undo: f.status === 'confirmed' && !it.report && !rv.result });
    if (rv.move) out.push({ ...base, stage: 'move', at: rv.move.at, by: nm(rv.move.by), askedBy: nm(rv.move.askedBy), why: Bookings.MOVE_WHY[rv.move.why] || '', from: rv.move.from, to: rv.move.to,
      undo: f.status === 'confirmed' && !it.report && f.matchDate === rv.move.to.date && f.time === rv.move.to.time });
    if (rv.result) {
      const r = rv.result;
      out.push({ ...base, stage: 'result', at: r.at, winner: r.winner ? nm(r.winner) : '', score: r.score, played: r.date, by: nm(r.by), confirmedBy: r.confirmedBy ? nm(r.confirmedBy) : '', solo: !!r.solo, must: !!r.solo, other: other(r.by),
        undo: f.status === 'played' && f.score === r.score && (f.winner || '') === (r.winner || '') });
    }
  }
  return out.sort((a, b) => (b.must - a.must) || a.at.localeCompare(b.at));
}

// The Director on one of them: OK (signed off: it goes from the list), or not OK, which undoes it: a booking goes
// back to Finalising for the players to agree another time, a move goes back to the old time, a result comes out of
// the sheet for them to enter again. Returns what was done, with a message for each player when it's undone.
async function signOff(d, c, ok, why) {
  const f = fixturesOf(d).find(x => x.id === c.id);
  if (ok || !c.undo) {
    bookings.signOff(c.id, c.stage);
    bookings.log(c.id, 'director', c.must ? `confirmed the ${c.stage} with ${c.other}` : `checked the ${c.stage}: OK`);
    return { ok: true, said: '', messages: [] };
  }
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const cells = vals => Object.entries(vals).filter(([k]) => cols[k] >= 0).map(([k, value]) => ({ tab: 'Fixtures', row: f.row, col: cols[k], value }));
  const rv = bookings.get(c.id).review[c.stage];
  const ps = [f.challenger, f.defender].map(x => d.model.players.get(x));
  const because = why ? ` (${why})` : '';
  const note = what => (f.notes ? `${f.notes}. ${what}` : what);
  let said, text;
  if (c.stage === 'booking') {
    const when = `${dayText(f.matchDate)} at ${f.time}, ${f.venue}`;
    await writeCells(cells({ status: 'Finalising', date: '', time: '', venue: '', confirmed: '', notes: note(`Booking for ${when} taken back by the Ladder Director${because}`) }));
    said = `Taken back: ${c.challenger} v ${c.defender} goes back to them to agree another time.`;
    text = (p, o) => `I've had to take back ${when} for your ladder match against ${o}${because}. Please agree another time on your ladder page (or with me).`;
  } else if (c.stage === 'move') {
    const fr = rv.from, was = `${dayText(fr.date)}${fr.time ? ` at ${fr.time}` : ''}${fr.venue ? `, ${fr.venue}` : ''}`;
    await writeCells(cells({ date: fr.date, time: fr.time, venue: fr.venue, notes: note(`Move put back by the Ladder Director${because}`) }));
    said = `Put back: ${c.challenger} v ${c.defender} is on ${was} again.`;
    text = (p, o) => `I've had to put your ladder match against ${o} back to ${was}${because}. If that doesn't work, message me.`;
  } else {
    await writeCells(cells({ winner: '', score: '', jump: '', status: rv.was.status || 'Confirmed', date: rv.was.date, ...(rv.was.balls ? { balls: '' } : {}) }));
    said = `Taken out: ${c.challenger} v ${c.defender} (${c.winner ? `${c.winner} won ${c.score}` : `no result at ${c.score}`}). The ladder goes back; they enter it again.`;
    text = (p, o) => `I've taken your result against ${o} out of the ladder for now${because}. Please enter it again on your ladder page, or message me.`;
  }
  bookings.signOff(c.id, c.stage);
  bookings.log(c.id, 'director', `undid the ${c.stage}${because}`);
  return { ok: true, said, messages: ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, ${text(p, ps[1 - i].name)}`) })) };
}

// The Director's answer to one of them. A booking: Confirmed, or back to Finalising (the time cleared) for the
// players to agree another. A result: written to the sheet (the ladder moves), or set aside for them to enter again.
// Returns what was done, with a message for each player.
// The Challenges tab: the Director edits one challenge's row in Fixtures. kind 'when': date, time, venue, format;
// 'result': winner ('challenger' | 'defender' | 'none'), score, date, balls (for a player not on the site); 'close':
// how ('withdrew' | 'declined' | 'cancelled' | 'forfeit-c' | 'forfeit-d': who didn't play), why. Returns the cells and
// what changes (was → now), or { error }. It's planned again on the sheet as it is when he saves.
const CLOSE_HOW = { withdrew: 'Withdrawn by the challenger', declined: 'Declined by the player challenged', cancelled: 'Cancelled', 'forfeit-c': 'Forfeit: the challenger didn’t play', 'forfeit-d': 'Forfeit: the player challenged didn’t play' };
function planChallenge(d, b) {
  const f = fixturesOf(d).find(x => x.id === String(b.id || '').trim());
  if (!f) return { error: 'That challenge isn’t in the Fixtures tab any more. Reload the page.' };
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const raw = c => (cols[c] >= 0 ? String(((d.tabs.Fixtures || [])[f.row - 1] || [])[cols[c]] || '').trim() : '');
  const ps = [f.challenger, f.defender].map(x => d.model.players.get(x));
  if (!ps[0] || !ps[1]) return { error: 'One of its players isn’t on the Players tab.' };
  const rank = p => d.model.ladder.indexOf(p.id) + 1;
  const want = {};
  const addNote = t => { const n = raw('notes').replace(/\.\s*$/, ''); want.notes = n ? `${n}. ${t}` : t; };
  let note = '', said = '', text = null, log = '', settle = true, week = '', moves = '', quiet = false;
  const clash = () => cols.score >= 0 && (want.score !== raw('score') || want.winner !== raw('winner'));
  if (b.kind === 'close' && b.how === 'void') {
    // Entered by mistake, or a test: Type "Void" takes the row off the ladder altogether, as Type "Test" does. It holds
    // no week, isn't on either player's record or reply rating, and a result on it comes off (the ladder is worked out
    // again without it). No message is needed, so the players are only told if he chooses to.
    const why = tidy(b.why).slice(0, 200), because = why ? `: ${why}` : '';
    const key = p => p.key, done = ['played', 'forfeit'].includes(f.status);
    const m = done && (d.view.matches || []).find(x => x.date === f.matchDate && [x.w, x.l].sort().join('|') === ps.map(key).sort().join('|'));
    const W = m && ps.find(p => p.key === m.w), L = m && ps.find(p => p.key === m.l);
    want.type = 'Void';
    addNote(`Voided by the Ladder Director${because}`);
    note = !done ? 'It comes off Fixtures and counts for nothing: no week used, nothing on either player’s record.'
      : m && (m.moved || m.placed) && W && L ? `The result comes off and the ladder is worked out again without it: ${W.name} loses the places they took by beating ${L.name}.`.replace(/\.\.$/, '.')
      : 'The result comes off. Nobody moved for it, so the ladder stays as it is.';
    said = `${ps[0].name} v ${ps[1].name} is void: it’s off the ladder site.`;
    text = o => `your ${f.outside ? `${f.event || Ladder.MATCH_TYPES[f.kind].label} match` : 'ladder challenge'} against ${o} was entered by mistake, so it’s off the ladder site${because}. It counts for nothing.`;
    log = `voided it${because}`;
    quiet = true;
  } else if (f.outside && b.kind === 'when' && b.type === 'ladder') {
    // An outside match that was really a ladder challenge: the lower of the two on the ladder (on the day, if it has
    // been played) becomes the challenger, Player 1. A result already in stays.
    const v = Bookings.checkOutside({ ...b, type: 'league', event: 'Ladder' }, { today: d.day, launch: d.model.settings.launchDate });
    if (v.error) return v;
    const key = p => p.key, m = f.status === 'played' && (d.view.matches || []).find(x => x.date === f.matchDate && [x.w, x.l].sort().join('|') === ps.map(key).sort().join('|'));
    const lowFirst = m ? (m.wRank > m.lRank ? m.w : m.l) === ps[0].key : rank(ps[0]) > rank(ps[1]);
    const [c, df] = lowFirst ? ps : [ps[1], ps[0]];
    Object.assign(want, { type: 'Challenge', event: '', p1: Bookings.fullName(c), p2: Bookings.fullName(df) }, b.ballBrand ? { balls: Bookings.checkBalls(b.ballBrand, b.ballState) } : {});
    if (f.status !== 'played') Object.assign(want, { date: v.date, time: v.time, venue: v.venue, ...(f.status === 'approval' ? { status: 'Confirmed' } : {}) });
    if (!raw('opened')) want.opened = f.matchDate && f.matchDate < d.day ? f.matchDate : d.day;
    note = `${c.name} is the challenger${f.status === 'played' ? '. The result stays as it is.' : '.'}`;
    said = `${c.name} v ${df.name} is a ladder challenge now.`;
    text = o => `your match against ${o} (${outsideWhen(f.status === 'played' ? f : v)}) is on the ladder site as a ladder challenge.`;
    log = 'made it a ladder challenge';
    settle = false;
  } else if (f.outside && b.kind === 'when') {
    // An outside match: everything about it but the players (for those, remove it and add it again).
    if (f.status === 'played') return { error: 'It has been played: change the result instead.' };
    const v = Bookings.checkOutside(b, { today: d.day, launch: d.model.settings.launchDate });
    if (v.error) return v;
    const twin = Bookings.sameOutside(fixturesOf(d), f.challenger, f.defender, v.date, f.id);
    if (twin) return { error: `They already have a match on ${dayText(v.date)} (${twin.event || Ladder.MATCH_TYPES[twin.kind].label}).` };
    Object.assign(want, { date: v.date, time: v.time, venue: v.venue, event: v.event, ...('ballBrand' in b ? { balls: v.balls } : {}) }, v.type !== f.kind ? { type: Bookings.OUTSIDE_TYPE[v.type] } : {});
    if (f.status === 'approval') want.status = 'Confirmed'; // saving it approves it, as with a challenge's time
    said = `${ps[0].name} v ${ps[1].name}: ${v.event}, ${outsideWhen(v)}.`;
    text = o => `your match against ${o} is on the ladder site as ${v.event}, ${outsideWhen(v)}.`;
    log = `changed the outside match: ${v.event}, ${v.date} ${v.time} ${v.venue}`;
    settle = false;
  } else if (f.outside && b.kind === 'close') {
    if (f.status === 'played') return { error: 'It has been played: change the result instead.' };
    const why = tidy(b.why).slice(0, 200), because = why ? `: ${why}` : '';
    want.status = 'Cancelled';
    addNote(`Removed by the Ladder Director${because}`);
    said = `${ps[0].name} v ${ps[1].name} is off Fixtures.`;
    text = o => `your ${f.event || Ladder.MATCH_TYPES[f.kind].label} match against ${o} (${outsideWhen(f)}) is off the ladder site${because}.`;
    log = `removed the outside match${because}`;
  } else if (b.kind === 'when' && b.type && b.type !== 'ladder') {
    // A ladder challenge put in by mistake for a match in another event: it becomes that outside match. A result stays.
    if (f.kind === 'forfeit') return { error: 'A forfeit is a ladder result: it can’t be an outside match.' };
    const v = Bookings.checkOutside(b, { today: d.day, launch: d.model.settings.launchDate });
    if (v.error) return v;
    const played = f.status === 'played';
    if (played && v.date > d.day) return { error: 'It has been played: pick the day it was (not after today).' };
    Object.assign(want, { type: Bookings.OUTSIDE_TYPE[v.type], event: v.event, date: v.date, time: v.time, venue: v.venue }, played || f.status === 'confirmed' ? {} : { status: 'Confirmed' });
    note = `It stops being a ladder challenge and counts as a ${v.event} match${played ? '. The result stays as it is.' : '.'}`;
    said = `${ps[0].name} v ${ps[1].name} is a ${v.event} match now.`;
    text = o => `your match against ${o} is on the ladder site as ${v.event}, ${outsideWhen(v)}.`;
    log = `made it an outside match: ${v.event}, ${v.date} ${v.time} ${v.venue}`;
  } else if (b.kind === 'when') {
    const date = String(b.date || ''), time = String(b.time || ''), venue = tidy(b.venue), format = String(b.format || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Pick a date.' };
    const done = ['played', 'forfeit'].includes(f.status);
    if (!/^\d{2}:\d{2}$/.test(time) && !(done && !time)) return { error: 'Pick a time.' };
    if (!venue) return { error: 'Say where.' };
    if (format && !Bookings.FORMATS.includes(format)) return { error: 'Pick the 3rd-set format.' };
    if (done) {
      // Played: when and where it was can still be put right. The result stays.
      if (date > d.day) return { error: 'It has been played: pick the day it was (not after today).' };
      Object.assign(want, { date, time, venue }, format ? { format } : {});
      const at = `${dayText(date)}${time ? ` at ${time}` : ''}, ${venue}`;
      note = 'The result stays as it is.';
      said = `${ps[0].name} v ${ps[1].name}: played ${at}.`;
      text = o => `your ladder match against ${o} is down as played ${at}.`;
      log = `corrected when and where it was played: ${date} ${time} ${venue}`;
      settle = false;
    } else {
    Object.assign(want, { date, time, venue }, format ? { format } : {});
    if (f.status !== 'confirmed') want.status = 'Confirmed';
    if (date !== f.matchDate || time !== f.time || !f.confirmedOn) want.confirmed = d.day;
    // One challenge made and one received a week: say so if this breaks it (it's his call).
    const wk = Ladder.weekOf(date), moving = movingIds() || [];
    const busy = (p, side) => withEnded(d.view.fixtures || []).find(x => x.id !== f.id && !moving.includes(x.id) && x[side] === p.key && Ladder.holdsWeek(x) && Ladder.weekOf(Ladder.weekDay(x)) === wk);
    const o = busy(ps[0], 'challenger'), o2 = busy(ps[1], 'defender');
    if (o || o2) note = `${o ? `${ps[0].name} already has a challenge they made` : `${ps[1].name} already has a challenge they received`} booked that week (#${(o || o2).id}).`;
    const when = `${dayText(date)} at ${time}, ${venue}`;
    said = `${ps[0].name} v ${ps[1].name} is now ${when}.`;
    text = o => `your ladder match against ${o} is now ${when}${format && format !== f.format ? ` (3rd set: ${format})` : ''}. Good luck!`;
    log = `set it to ${date} ${time} ${venue}`;
    settle = false;
    }
  } else if (b.kind === 'result') {
    const date = String(b.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > d.day) return { error: 'Pick the day it was played (not after today).' };
    const balls = f.outside ? Bookings.eventBalls(b.ballBrand) : Bookings.checkBalls(b.ballBrand, b.ballState); // optional
    if (b.winner === 'none') {
      const r = Bookings.checkNoResult(b.score, false);
      if (r.error) return r;
      Object.assign(want, { status: 'No result', winner: '', score: r.score, date });
      note = 'No result: nobody moves; the sets and games go into the stats.';
      said = `${ps[0].name} v ${ps[1].name}: no result at ${r.score}.`;
      text = o => `your match against ${o} is in as no result at ${r.score}. Nobody moves.`;
    } else {
      const w = b.winner === 'challenger' ? ps[0] : b.winner === 'defender' ? ps[1] : null;
      if (!w) return { error: 'Pick who won.' };
      const r = Bookings.checkScore(b.score, w === ps[0]); // the form has the challenger's games first
      if (r.error) return r;
      Object.assign(want, { status: 'Played', winner: Bookings.fullName(w), score: r.score, date });
      const l = w === ps[0] ? ps[1] : ps[0];
      const jc = jumpChoice(d, f, w.id, r.score, date);
      note = jc ? `${l.name} retired, so ${w.name} chooses how far to go up. ${clash() ? 'Once this is saved, put the choice in on To do: nobody moves until then.' : ''}`.trim()
        : (w === ps[0] || f.outside) && rank(w) > rank(l) && !f.placement
        ? `${w.name} goes from #${rank(w)} to #${rank(l)}; ${l.name} and those between go down one.`
        : f.placement ? 'A placement match: the ladder moves as the placement rules say.' : 'Nobody moves on the ladder.';
      said = `${w.name} won ${r.score.replace(/\.$/, '')}.`;
      text = o => `your result against ${o} (${w.name} won ${r.score}) is in and the ladder is updated.`;
    }
    if (raw('jump') && clash()) want.jump = ''; // chosen for another score
    if (balls) want.balls = balls;
    log = `put in the result: ${want.winner || 'no result'} ${want.score}`;
  } else if (b.kind === 'close') {
    const how = String(b.how || ''), why = tidy(b.why).slice(0, 200);
    if (!CLOSE_HOW[how]) return { error: 'Pick how it ended.' };
    if (['played', 'forfeit'].includes(f.status) && !how.startsWith('forfeit')) return { error: 'It has been played: change the result instead.' };
    const because = why ? `: ${why}` : '';
    if (how.startsWith('forfeit')) {
      const w = how === 'forfeit-c' ? ps[1] : ps[0], l = w === ps[0] ? ps[1] : ps[0];
      Object.assign(want, { type: 'Forfeit', status: 'Played', winner: Bookings.fullName(w), score: '', date: f.matchDate && f.matchDate <= d.day ? f.matchDate : d.day });
      // Before its match day: it goes in today, so the ladder moves now, and still takes up the week it was booked for.
      if (f.matchDate > d.day) week = f.matchDate;
      addNote(`Forfeit by ${Bookings.fullName(l)}${because}${week ? `. It was booked for ${dayText(f.matchDate)}${f.time ? ` at ${f.time}` : ''}` : ''}`);
      moves = w === ps[0] && rank(w) > rank(l) ? `${w.name} goes to #${rank(l)}` : 'nobody moves';
      note = `${l.name} forfeits to ${w.name}${w === ps[0] && rank(w) > rank(l) ? `; ${w.name} goes to #${rank(l)}` : ''}.`;
      said = `${l.name} forfeits to ${w.name}.`;
      text = o => `your ladder match against ${o} goes down as a forfeit by ${l.name}${because}.`;
    } else {
      want.status = how === 'declined' ? 'Declined' : 'Cancelled';
      addNote(`${how === 'withdrew' ? `Withdrawn by ${Bookings.fullName(ps[0])}` : how === 'declined' ? `Declined by ${Bookings.fullName(ps[1])}` : 'Cancelled by the Ladder Director'}${because}`);
      said = `${ps[0].name} v ${ps[1].name}: ${CLOSE_HOW[how].toLowerCase()}.`;
      text = o => `your ladder challenge with ${o} is ${how === 'withdrew' ? 'withdrawn' : how === 'declined' ? 'declined' : 'cancelled'}${because}.`;
    }
    log = `closed it: ${CLOSE_HOW[how]}${because}`;
  } else return { error: 'Unknown change.' };
  const LABEL = { status: 'Status', date: 'Match Date', time: 'Time', venue: 'Venue', format: 'Format', winner: 'Winner', score: 'Score', balls: 'Balls', jump: 'Jump', confirmed: 'Confirmed On', notes: 'Notes', type: 'Type', event: 'Event', p1: 'Challenger', p2: 'Defender', opened: 'Opened' };
  const diff = Object.entries(want).filter(([c, v]) => cols[c] >= 0 && String(v) !== raw(c));
  if (!diff.length) return { error: 'Nothing would change.' };
  return {
    f, settle, log, note, said, week, moves, quiet,
    cells: diff.map(([c, value]) => ({ tab: 'Fixtures', row: f.row, col: cols[c], value })),
    changes: diff.map(([c, v]) => ({ what: LABEL[c], was: raw(c), now: String(v) })),
    messages: ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, ${text(ps[1 - i].name)}`) })),
  };
}

// how: the Director's answer to a match a player cancelled: 'forfeit', 'cancel' (no forfeit) or 'keep' (it's still on).
async function approve(d, a, ok, why, how) {
  const f = fixturesOf(d).find(x => x.id === a.id);
  const cols = Bookings.columns((d.tabs.Fixtures || [])[0]);
  const cells = vals => Object.entries(vals).filter(([c]) => cols[c] >= 0).map(([c, value]) => ({ tab: 'Fixtures', row: f.row, col: cols[c], value }));
  const s = d.model.settings, director = String(s.director || 'the Ladder Director').split(' ')[0];
  const ps = [f.challenger, f.defender].map(x => d.model.players.get(x));
  const because = why ? ` (${why})` : '';
  // text(p, opponent's name): the message to one of the two players.
  let said, text;
  if (a.stage === 'jump') {
    const o = a.options.find(x => x.v === how);
    if (!o) throw Object.assign(new Error('Pick how far they go up.'), { status: 400 });
    if (!(cols.jump >= 0)) throw Object.assign(new Error('The Fixtures tab has no Jump column: add one (just the heading Jump), then try again.'), { status: 400 });
    await writeCells(cells({ jump: o.v }));
    bookings.log(f.id, 'director', `put in the jump: ${o.v}`);
    const went = o.places ? `goes up ${o.places} place${o.places === 1 ? '' : 's'}, from #${a.from} to #${a.from - o.places}` : `stays at #${a.from}`;
    said = `${a.winner} ${went}.`;
    text = () => `${a.loser} retired from your ${f.event || Ladder.MATCH_TYPES[f.kind].label} match (${a.score}), and ${a.winner} ${went} on the ladder.`;
    return { ok: true, said: said.replace(/\.\./g, '.'), messages: ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, ${text(p, ps[1 - i].name)}`) })) };
  }
  if (a.stage === 'cancel') {
    const cx = bookings.get(f.id).cancel, when = `${dayText(f.matchDate)}${f.time ? ` at ${f.time}` : ''}${f.venue ? `, ${f.venue}` : ''}`;
    if (how === 'keep') {
      bookings.uncancel(f.id);
      bookings.log(f.id, 'director', `kept it on${because}`);
      said = `Still on: ${a.challenger} v ${a.defender}, ${when}.`;
      text = (p, o) => `your ladder match against ${o} is still on: ${when}${because}.`;
    } else {
      const reason = how === 'forfeit' ? [`they cancelled it${a.why ? ` (${a.why})` : ''}`, why].filter(Boolean).join('. ') : why;
      const plan = planChallenge(d, { id: f.id, kind: 'close', how: how === 'forfeit' ? (cx.by === f.challenger ? 'forfeit-c' : 'forfeit-d') : 'cancelled', why: reason });
      if (plan.error) throw Object.assign(new Error(plan.error), { status: 400 });
      await writeCells(plan.cells);
      if (plan.week) bookings.holdWeek(f.id, plan.week);
      bookings.settle(f.id);
      bookings.log(f.id, 'director', plan.log);
      said = how === 'forfeit' ? `${plan.said} ${plan.moves.charAt(0).toUpperCase()}${plan.moves.slice(1)}.` : `Cancelled, no forfeit: ${a.challenger} v ${a.defender}.`;
      return { ok: true, said: said.replace(/\.\./g, '.'), messages: plan.messages };
    }
    return { ok: true, said, messages: ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, ${text(p, ps[1 - i].name)}`) })) };
  } else if (a.stage === 'move') {
    const mv = bookings.get(f.id).move, to = mv.agreed, was = `${dayText(f.matchDate)}${f.time ? ` at ${f.time}` : ''}`;
    const when = `${dayText(to.date)} at ${to.time}, ${to.venue}`;
    bookings.unmove(f.id);
    if (ok) {
      const first = tidy(d.model.players.get(mv.by).first), why = Bookings.MOVE_WHY[mv.why];
      const note = `Moved from ${was}${f.venue ? `, ${f.venue}` : ''}, asked by ${first}${why ? ` (${why})` : ''}`;
      await writeCells(cells({ ...(f.unconfirmed ? { status: 'Confirmed' } : {}), date: to.date, time: to.time, venue: to.venue, notes: f.notes ? `${f.notes}. ${note}` : note }));
      said = `Approved: ${a.challenger} v ${a.defender} moves to ${when}.`;
      text = (p, o) => `your ladder match against ${o} has moved to ${when}. Good luck!`;
    } else {
      if (f.unconfirmed) await writeCells(cells({ status: 'Confirmed' }));
      said = `Not approved: ${a.challenger} v ${a.defender} stays ${was}.`;
      text = (p, o) => `I can't move your ladder match against ${o} to ${when}${because}, so it stays ${was}.`;
    }
  } else if (a.stage === 'external') {
    // An outside match a player added: onto Fixtures (and its score can go in), or off.
    const what = f.event || Ladder.MATCH_TYPES[f.kind].label, over = nowLocal() >= Bookings.resultFrom(f);
    if (ok) {
      await writeCells(cells({ status: 'Confirmed' }));
      said = `Approved: ${a.challenger} v ${a.defender}, ${what}, ${outsideWhen(f)}. ${over ? 'They can enter the score now.' : 'It’s on Fixtures.'}`;
      text = (p, o) => `your ${what} match against ${o} (${outsideWhen(f)}) is approved${over ? '' : ' and on Fixtures'}. It counts on the ladder: ${profiles.hasLink(p.id) ? `${over ? 'one of you enters the score' : 'afterwards one of you enters the score'} on your ladder page and the other confirms it` : `${over ? 'please' : 'afterwards, please'} send me the score`}.`;
    } else {
      const note = `Not approved by the Ladder Director${why ? `: ${why}` : ''}`;
      await writeCells(cells({ status: 'Cancelled', notes: f.notes ? `${f.notes.replace(/\.\s*$/, '')}. ${note}` : note }));
      bookings.settle(f.id);
      said = `Not approved: ${a.challenger} v ${a.defender}, ${what}. It stays off Fixtures.`;
      text = (p, o) => `I can't add your ${what} match against ${o} (${outsideWhen(f)}) to the ladder site${because}.`;
    }
  } else if (a.stage === 'booking') {
    const when = `${dayText(f.matchDate)} at ${f.time}, ${f.venue}`;
    if (ok) {
      await writeCells(cells({ status: 'Confirmed', ...(f.confirmedOn ? {} : { confirmed: d.day }) }));
      said = `Approved: ${a.challenger} v ${a.defender}, ${when}.`;
      text = (p, o) => `your ladder match against ${o} is confirmed for ${when}. Good luck!`;
    } else {
      await writeCells(cells({ status: 'Finalising', date: '', time: '', venue: '', confirmed: '' }));
      said = `Not approved: ${a.challenger} v ${a.defender} goes back to them to agree another time.`;
      text = (p, o) => `I can't approve ${when} for your ladder match against ${o}${because}. Please agree another time on your ladder page.`;
    }
  } else {
    const rp = { ...bookings.get(f.id).report }; // settle() below clears it
    if (ok) {
      // No result (no winner): Status "No result", nobody moves, and the score (the challenger's games first) goes into the stats.
      const w = await putResult(d, f, rp);
      const res = w ? `${w.name} won ${rp.score}` : `no result at ${rp.score} (${ps[0].name}'s games first)`;
      said = `Approved: ${res}. ${w ? 'The ladder is updated.' : 'Nobody moves; the sets and games go into the stats.'}`;
      text = (p, o) => w ? `your result against ${o} (${res}) is in and the ladder is updated.`
        : `your match against ${o} is in as ${res}. Nobody moves, and you can challenge each other again whenever you're ready.`;
    } else {
      bookings.unreport(f.id);
      said = `Not approved: ${a.challenger} v ${a.defender} goes back to them to enter the result again.`;
      text = (p, o) => `I can't approve the result of your ladder match against ${o}${because}. Please enter it again on your ladder page.`;
    }
  }
  bookings.log(f.id, 'director', `${ok ? 'approved' : 'did not approve'} the ${a.stage}${because}`);
  return { ok: true, said, messages: ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, ${text(p, ps[1 - i].name)}`) })) };
}

async function profileRoutes(req, res, url) {
  if (!profiles) return send(res, 404, { error: 'Profiles are switched off on this site' });
  const parts = url.pathname.split('/').filter(Boolean); // api, me|admin, …
  const d = await data();
  // A player's own form: read what's there, or send a new version for Fin to approve.
  if (parts[1] === 'me') {
    // The header's "My ladder page" count: his matches only. Not a visit to his page, so the Traffic list isn't told.
    if (parts[3] === 'play' && req.method === 'GET') {
      const id = profiles.whoseLink(parts[2]);
      const p = id && [...d.model.players.values()].find(x => x.id.toLowerCase() === id);
      if (!p) return send(res, 404, { error: 'This link isn\'t valid any more.' });
      if (traffic) traffic.link(today(), { ip: clientIP(req), ua: String(req.headers['user-agent'] || '') }, id); // his phone and computer count as one visitor
      profiles.opened(id, d.day);
      staleNotes(d);
      // With it, the emoji this player gave each article from any of their devices, for the reaction button.
      return send(res, 200, { key: p.key, play: playState(d, p) || null, rx: reacts ? reacts.mineOf(id) : {}, quiet: RX_QUIET.has(p.key) || undefined });
    }
    // Notifications: the switch on the player's page, and what makes the site an app on
    // their Home Screen (an iPhone only allows notifications there). The app opens on their own link, as it doesn't
    // share what Safari remembers.
    if (['push', 'app.webmanifest'].includes(parts[3])) {
      const id = profiles.whoseLink(parts[2]), p = id && [...d.model.players.values()].find(x => x.id.toLowerCase() === id);
      if (!push || !p) return send(res, 404, { error: 'Not found' });
      if (parts[3] === 'app.webmanifest' && req.method === 'GET') return send(res, 200, { id: '/', name: d.model.settings.ladderName, short_name: 'Ladder', start_url: `/?app=1#/me/${parts[2]}`, scope: '/', display: 'standalone', background_color: '#10251a', theme_color: '#24503a',
        icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }, 'application/manifest+json; charset=utf-8');
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
      if (tooMany(`push:${clientIP(req)}`, 600)) return send(res, 429, { error: 'Too many changes from here just now. Try again in an hour.' });
      const b = await readJSON(req, 8192), at = String((b.sub && b.sub.endpoint) || '');
      if (b.do === 'choose') return push.choose(id, b.kind, b.on) ? send(res, 200, { ok: true }) : send(res, 400, { error: 'That isn’t one of the choices.' });
      if (b.do === 'off') { push.remove(id, at); return send(res, 200, { ok: true, on: push.count(id) > 0 }); }
      // check: has the first one got through? keep: the page found it's on, and says so again in case the site has lost it
      // (a new link clears them). A dead one, and the page signs up again.
      if (b.do === 'check') return send(res, 200, { state: push.state(id, at) });
      if (!push.add(id, b.sub)) return Push.checkSub(b.sub) ? send(res, 200, { state: 'dead' }) : send(res, 400, { error: 'This browser’s notifications can’t be used here.' });
      if (b.do === 'keep') return send(res, 200, { state: push.state(id, at) });
      // Not waited for: a new device's can take a few tries.
      push.send(id, { title: 'Notifications are on', body: 'You’ll hear about your challenges here. Articles and all results are on your page’s Notifications tab, if you want them.', tag: 'setup', url: '/#/my' }, at).catch(e => console.error('Notifications:', e.message));
      return send(res, 200, { state: 'wait' });
    }
    if (parts[3] && req.method === 'POST') {
      try { return await playAction(req, res, parts[2], parts[3]); } catch (e) {
        if (e.status) throw e;
        console.error('Online challenges:', e);
        return send(res, 500, { error: `That didn't go through: ${e.message}` });
      }
    }
    const id = profiles.whoseLink(parts[2]);
    const p = id && [...d.model.players.values()].find(x => x.id.toLowerCase() === id);
    if (!p) return send(res, 404, { error: 'This profile link isn\'t valid any more. Ask the Ladder Director for a new one.' });
    // Whose link it is, for the welcome shown before it's used on a device. Not a visit: it only counts as opened
    // once they've said yes and their page loads.
    if (parts[3] === 'who' && req.method === 'GET') return send(res, 200, { name: p.name, key: p.key, online: !!(bookings && Bookings.allowed(onlineMode(d), p.id)) });
    if (req.method === 'GET') {
      if (traffic) traffic.opened(id, d.day); used('page', id);
      profiles.opened(id, d.day);
      staleNotes(d);
      if (traffic) traffic.link(today(), { ip: clientIP(req), ua: String(req.headers['user-agent'] || '') }, id); // his phone and computer count as one visitor

      const pend = profiles.pending(id), live = profiles.live(id);
      const shown = pend || live || {};
      return send(res, 200, { name: p.name, key: p.key, push: push ? { key: push.key, kinds: push.choices(id), on: push.count(id) > 0, apple: ((push.about(id) || {}).devices || []).some(x => x.via === 'apple') } : undefined, play: playState(d, p), fields: Profiles.FIELDS, answers: Object.fromEntries(Profiles.FIELDS.map(f => [f.key, shown[f.key] || ''])), hasPhoto: !!shown.photo, photo: (live && live.photo && !pend) ? `/photos/${live.photo}` : '', waiting: !!pend });
    }
    if (req.method === 'POST') {
      if (tooMany(clientIP(req))) return send(res, 429, { error: 'Too many saves from here just now. Try again in an hour.' });
      const r = profiles.submit(id, await readJSON(req));
      return r.ok ? send(res, 200, { ok: true }) : send(res, 400, { error: r.errors.join('. ') });
    }
  }
  // The Ladder Director's side: what's waiting, approve or reject it, and make a player's link.
  if (parts[1] === 'admin') {
    if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
    if (req.method === 'GET' && parts[2] === 'profiles') {
      const byId = new Map([...d.model.players.values()].map(p => [p.id.toLowerCase(), p]));
      const waiting = profiles.waiting().map(w => ({ key: byId.get(w.id) ? byId.get(w.id).key : '', name: byId.get(w.id) ? byId.get(w.id).name : w.id, live: w.live, pending: w.pending })).filter(w => w.key);
      const players = [...d.model.players.values()].filter(p => d.model.ladder.includes(p.id) || profiles.live(p.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(p => ({ key: p.key, name: p.name, hasLink: profiles.hasLink(p.id), hasProfile: !!profiles.live(p.id), phone: !!(TEST_WHATSAPP || p.phone) }));
      return send(res, 200, { fields: Profiles.FIELDS, waiting, players });
    }
    if (req.method === 'POST' && parts[2] === 'profiles' && ['approve', 'reject'].includes(parts[4])) {
      const p = byKey(d.model, parts[3]);
      if (!p) return send(res, 404, { error: 'No such player' });
      // A profile counts as used once it's approved, from when the player sent it (not when it was approved).
      const sent = (profiles.pending(p.id) || {}).submitted;
      const done = parts[4] === 'approve' ? profiles.approve(p.id) : profiles.reject(p.id);
      if (done && parts[4] === 'approve' && source !== 'sample') badgeNotes.used('profile', p.id, sent ? localOf(sent) : nowLocal());
      return done ? send(res, 200, { ok: true }) : send(res, 404, { error: 'Nothing waiting for that player' });
    }
    if (req.method === 'POST' && parts[2] === 'link') {
      // Making a link cancels the player's old one, so this is also how a lost or shared link is reset.
      const p = byKey(d.model, parts[3]);
      if (!p) return send(res, 404, { error: 'No such player' });
      // With a number on the Players tab, WhatsApp opens on that player's chat; without one, it opens with the
      // message ready and the Director picks the chat himself.
      const number = waNumber(TEST_WHATSAPP || p.phone);
      const link = `${siteURL(req)}/#/me/${profiles.newLink(p.id)}`;
      if (push) push.clear(p.id); // whoever had the old link stops getting their notifications too
      const online = bookings && Bookings.allowed(onlineMode(d), p.id);
      const text = online
        ? `Hi ${p.first.trim()}, here's your private ${d.model.settings.ladderName} link. Use it to challenge players, book your matches, enter results and update your profile:\n${link}\nPlease don't share it: anyone with it can act as you. Open it on your phone and tap Yes, and the site will remember you there.`
        : `Hi ${p.first.trim()}, here's your private ${d.model.settings.ladderName} link. Use it to enter your match results and set up your profile:\n${link}\nPlease don't share it: anyone with it can act as you. Open it on your phone and tap Yes, and the site will remember you there.`;
      return send(res, 200, { link, whatsapp: `https://wa.me/${number}?text=${encodeURIComponent(text)}` });
    }
  }
  return send(res, 404, { error: 'Not found' });
}

// ---------- join requests ----------
// The Join page's "leave your details" form. Each request is a row on the sheet's Join Requests tab, which the site
// makes (with its headings) the first time someone sends one. The tab isn't one the site reads for the ladder, so
// names and phone numbers never reach the public site: only the Director's admin page reads them back.
const JOIN_TAB = 'Join Requests';
const JOIN_HEAD = ['Date', 'Name', 'Phone', 'Tennis', 'Club / Location', 'Status', 'Notes', 'Invited by'];
// Which request field a heading is, so the Director can reorder or rename the columns a little.
const joinField = h => { const k = headKey(h); return ['invited', 'date', 'name', 'phone', 'tennis', 'club', 'status', 'notes'].find(f => k.includes(f)) || (k.includes('location') ? 'club' : ''); };
// The tab's rows (headings first), or null when there's no such tab yet.
async function readJoinTab() {
  if (source === 'local') {
    const file = path.join(DATA_DIR, `${JOIN_TAB}.csv`);
    return fs.existsSync(file) ? parseCSV(fs.readFileSync(file, 'utf8')) : null;
  }
  if (source !== 'service-account') return null;
  const meta = await sheetsCall('?fields=sheets.properties(title)');
  const tab = meta.sheets.map(x => x.properties.title).find(t => t.trim().toLowerCase() === JOIN_TAB.toLowerCase());
  if (!tab) return null;
  return (await sheetsCall(`/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'`)}`)).values || [];
}
async function makeJoinTab() {
  if (source === 'local') { fs.writeFileSync(path.join(DATA_DIR, `${JOIN_TAB}.csv`), JOIN_HEAD.join(',') + '\n'); return; }
  const made = await sheetsCall(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title: JOIN_TAB, gridProperties: { frozenRowCount: 1 } } } }] }) });
  const sheetId = made.replies[0].addSheet.properties.sheetId;
  await sheetsCall(`/values/${encodeURIComponent(`'${JOIN_TAB}'!A1`)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ values: [JOIN_HEAD] }) });
  await sheetsCall(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } }] }) });
}
// What someone typed, tidied and checked: { error } or { name, phone, tennis, club }.
function joinRequest(f) {
  const tidy = (v, max) => String(v ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
  const r = { name: tidy(f.name, 80).replace(/\n/g, ' '), phone: tidy(f.phone, 30).replace(/\n/g, ' '), tennis: tidy(f.tennis, 600), club: tidy(f.club, 120).replace(/\n/g, ' '), invited: tidy(f.invited, 80).replace(/\n/g, ' ') };
  if (r.name.length < 2) return { error: 'Please add your name.' };
  const digits = r.phone.replace(/\D/g, '').length;
  if (digits < 9 || digits > 15 || /[^\d\s+()-]/.test(r.phone)) return { error: 'Please add a phone number the Ladder Director can WhatsApp, like 082 123 4567.' };
  return r;
}
async function saveJoinRequest(r) {
  let rows = await readJoinTab();
  if (!rows) { await makeJoinTab(); rows = [JOIN_HEAD]; }
  let head = rows[0] && rows[0].some(Boolean) ? rows[0] : JOIN_HEAD;
  // A tab made before invites: its Invited by heading goes in after the last one, the first time it's needed.
  if (r.invited && !head.some(h => joinField(h) === 'invited')) {
    await writeCells([{ tab: JOIN_TAB, row: 1, col: head.length, value: 'Invited by' }]);
    head = [...head, 'Invited by'];
  }
  const cell = { ...r, date: today(), status: 'New', notes: '' };
  await appendRow(JOIN_TAB, head.map(h => cell[joinField(h)] ?? ''));
}
// The requests for the admin page, newest first: { row, date, name, phone, tennis, club, status, notes }.
async function joinRequests() {
  const rows = await readJoinTab();
  if (!rows || !rows.length) return [];
  const cols = rows[0].map(joinField);
  return rows.slice(1).map((r, i) => {
    const o = { row: i + 2 };
    cols.forEach((f, c) => { if (f && !o[f]) o[f] = String((r || [])[c] ?? '').trim(); });
    o.status = o.status || 'New';
    return o;
  }).filter(o => o.name || o.phone).reverse();
}
const joinStatusCol = async () => { const rows = await readJoinTab(); return rows ? rows[0].map(joinField).indexOf('status') : -1; };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    // One address for the site: the old one, www and plain http send people on to it.
    const moved = Share.moveTo(req.method, req.headers, url);
    if (moved) { res.writeHead(301, { Location: moved, 'Cache-Control': 'public, max-age=3600' }); return res.end(); }
    if (url.pathname === '/api/ask' && req.method === 'POST') {
      if (!asker) return send(res, 404, { error: 'The rules assistant is not switched on.' });
      if (tooMany(`ask:${clientIP(req)}`, 8)) return send(res, 429, { error: "That's a lot of questions for one hour. Try again later, or ask the Ladder Director." });
      const { question, own } = await readJSON(req, 4096); // own: from a browser that has had the admin page open, so a try-out: not kept
      const d = await data();
      try {
        const a = await asker.ask({ question, rulesHTML: rulesHTML(d.model.settings), settings: d.model.settings, today: today() });
        // id: for "Did this answer help?".
        return send(res, 200, { ...a, id: (askLog && !own && askLog.add({ question, ...a })) || undefined });
      } catch (e) {
        if (askLog && !own && e.status !== 400) askLog.add({ question, err: e.busy ? 'Google’s limit for the minute or the day' : e.status === 429 ? 'the site’s questions for the day were used up' : e.message });
        if (e.status) return send(res, e.status, { error: e.message });
        console.error('Rules assistant:', e.message);
        // 503, not 502: Cloudflare puts its own page in place of a 502's.
        return send(res, 503, { error: "The rules assistant couldn't answer just now. Try again in a minute, or ask the Ladder Director." });
      }
    }
    // Did the answer help? { id, help: yes|part|no, why: missed|unclear|wrong, wa: went on to WhatsApp the Director }.
    if (url.pathname === '/api/ask/feedback' && req.method === 'POST') {
      if (tooMany(`askfb:${clientIP(req)}`, 60)) return send(res, 429, { error: 'That’s a lot of taps: try again later.' });
      const b = await readJSON(req, 1024);
      return askLog && askLog.feedback(String(b.id || ''), b) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'That answer isn’t kept any more.' });
    }
    // The questions, for the Site stats tab, on either key; and Done (or Undo) on some of them: { ids, done }.
    if (url.pathname === '/api/admin/questions' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      return send(res, 200, { on: !!asker, items: askLog ? askLog.all() : [] });
    }
    if (url.pathname === '/api/admin/questions/done' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req);
      if (!askLog || !askLog.done((Array.isArray(b.ids) ? b.ids : []).map(String), !!b.done)) return send(res, 404, { error: 'Those questions aren’t kept any more.' });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/admin/questions/remove' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req);
      if (!askLog || !askLog.remove((Array.isArray(b.ids) ? b.ids : []).map(String))) return send(res, 404, { error: 'Those questions aren’t kept any more.' });
      return send(res, 200, { ok: true });
    }
    // The Join page's form. A hidden "website" box catches bots: they fill it in, people never see it.
    if (url.pathname === '/api/join' && req.method === 'POST') {
      const f = await readJSON(req, 8 * 1024);
      if (f.website) return send(res, 200, { ok: true });
      if (tooMany(`join:${clientIP(req)}`, 5)) return send(res, 429, { error: "That's a few requests from here this hour. Please WhatsApp Fin instead." });
      const r = joinRequest(f);
      if (r.error) return send(res, 400, { error: r.error });
      // Invited by: the page sends the inviter's key; the sheet gets his full name (nothing, if it's no player's).
      if (r.invited) {
        try { const d = await data(); const p = [...d.model.players.values()].find(q => q.key === r.invited); r.invited = p ? `${tidy(p.first)} ${tidy(p.last)}` : ''; }
        catch { r.invited = ''; }
      }
      if (!canAddPlayers) return send(res, 503, { error: "Your details couldn't be saved just now. Please WhatsApp Fin instead." });
      try { await saveJoinRequest(r); } catch (e) {
        console.error('Join request:', e.message);
        return send(res, 502, { error: "Your details couldn't be saved just now. Please WhatsApp Fin instead." });
      }
      return send(res, 200, { ok: true });
    }
    // Site feedback: anyone can send it (the same hidden bot box as Join); only the owner key reads it.
    if (url.pathname === '/api/feedback' && req.method === 'POST') {
      const f = await readJSON(req, 8 * 1024);
      if (f.website) return send(res, 200, { ok: true });
      if (!FEEDBACK_FILE) return send(res, 503, { error: "Feedback can't be saved on this site." });
      if (tooMany(`feedback:${clientIP(req)}`, 5)) return send(res, 429, { error: "That's a few messages from here this hour. Please try again later." });
      const tidy = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
      const item = {
        id: crypto.randomBytes(6).toString('hex'), at: new Date().toISOString(), status: 'New',
        kind: FEEDBACK_KINDS.includes(f.kind) ? f.kind : 'Other', message: tidy(f.message, 2000),
        name: tidy(f.name, 80).replace(/\n/g, ' '), contact: tidy(f.contact, 80).replace(/\n/g, ' '),
        page: tidy(f.page, 120).replace(/\s/g, ''), device: tidy(f.device, 40).replace(/\n/g, ' '),
      };
      if (item.message.length < 3) return send(res, 400, { error: 'Please write a few words about it.' });
      writeFeedback([...readFeedback(), item].slice(-1000));
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/feedback' && req.method === 'GET') {
      if (!isBadgeOwner(req)) return send(res, 403, { error: 'Wrong key' });
      return send(res, 200, { items: readFeedback().reverse() });
    }
    if (url.pathname === '/api/feedback/status' && req.method === 'POST') {
      if (!isBadgeOwner(req)) return send(res, 403, { error: 'Wrong key' });
      const f = await readJSON(req, 1024);
      if (!['New', 'Done'].includes(f.status)) return send(res, 400, { error: 'Unknown status' });
      const items = readFeedback(), it = items.find(x => x.id === f.id);
      if (!it) return send(res, 404, { error: 'Not found' });
      it.status = f.status;
      writeFeedback(items);
      return send(res, 200, { ok: true });
    }
    // Live commentary. Reading is open to all: today's posts by match. Anyone at the courts can update the score:
    // their phone sends where it is with each update ({ lat, lon, acc }), checked against the venue's courts and
    // never kept. The site admin and the Ladder Director can score from anywhere, and remove any post.
    if (url.pathname === '/api/live' && req.method === 'GET') {
      if (!commentary) return send(res, 200, { posts: {} });
      return send(res, 200, { posts: commentary.day(today()) });
    }
    const lm = /^\/api\/live\/([\w-]{1,20})(?:\/([0-9a-f]{8}))?$/.exec(url.pathname);
    if (lm && (req.method === 'POST' || req.method === 'DELETE')) {
      if (!commentary) return send(res, 503, { error: 'Live score isn’t switched on here.' });
      const anywhere = isBadgeOwner(req) || isAdmin(req);
      // The admins remove any post, from anywhere, whatever the match.
      if (req.method === 'DELETE' && anywhere) return commentary.remove(lm[1], lm[2] || '') ? send(res, 200, { ok: true }) : send(res, 404, { error: 'No such post' });
      if (tooMany(`live:${clientIP(req)}`, 120)) return send(res, 429, { error: 'That’s a lot of score updates: try again in a while.' });
      const b = await readJSON(req, 4096).catch(() => null);
      if (!b) return send(res, 400, { error: 'Couldn’t read that.' });
      const d = await data();
      const f = [...(d.view.fixtures || []), ...(d.view.outside || [])].find(x => x.id === lm[1]);
      if (!f) return send(res, 404, { error: 'No such match' });
      if (!liveWindow(f, d.day)) return send(res, 409, { error: 'The live score can be updated from half an hour before the match until five hours after it starts.' });
      const metres = Commentary.distance(VENUES, f.venue, Number(b.lat), Number(b.lon));
      const near = anywhere ? '' : atCourts(f, b, metres);
      if (near) return send(res, 403, { error: near });
      if (req.method === 'DELETE') {
        // At the courts, only the latest update can be taken back (the pad's Undo).
        const ps = commentary.posts(f.id), last = ps[ps.length - 1];
        if (!last || last.id !== lm[2]) return send(res, 409, { error: 'Only the last update can be undone.' });
        return commentary.remove(f.id, lm[2]) ? send(res, 200, { ok: true }) : send(res, 404, { error: 'No such post' });
      }
      // A phone asking whether it can update the score here (before showing the pad): yes, and how far it is.
      if (b.check) return send(res, 200, { ok: true, metres });
      // Live score only for now: any written commentary is dropped.
      const post = commentary.add(f.id, d.day, { text: '', score: b.score, sets: b.sets, serve: b.serve, third: b.third });
      if (!post) return send(res, 400, { error: 'Put in the score.' });
      return send(res, 200, { ok: true, post, metres, known: venueKnown(f.venue) });
    }
    // Reactions on a News article: { emoji, on, device, link? } taps one on or off; the reply is the article's counts,
    // which of them are this browser's, and the names of the players who gave them. The admins clear an article's with { clear: true }.
    const rm = /^\/api\/reactions\/([\w-]{1,80})$/.exec(url.pathname);
    if (rm && req.method === 'POST') {
      if (!reacts) return send(res, 503, { error: 'Reactions aren’t switched on here.' });
      const b = await readJSON(req, 1024).catch(() => null);
      if (!b) return send(res, 400, { error: 'Couldn’t read that.' });
      if (b.clear) {
        if (!isAdmin(req) && !isBadgeOwner(req)) return send(res, 403, { error: 'Wrong key' });
        reacts.clear(rm[1]);
        return send(res, 200, { ok: true, counts: {} });
      }
      if (tooMany(`rx:${clientIP(req)}`, 300)) return send(res, 429, { error: 'That’s a lot of reactions: try again in a while.' });
      if (stories && !stories.showing().some(a => a.id === rm[1])) return send(res, 404, { error: 'That article isn’t showing.' });
      // A phone that has opened a player's personal link sends it ({ link }): his name shows with the tap.
      const player = profiles && b.link ? profiles.whoseLink(String(b.link)) : null;
      const r = reacts.set(rm[1], String(b.emoji || ''), String(b.device || ''), !!b.on, player);
      if (r.error) return send(res, 400, { error: r.error });
      return send(res, 200, { ok: true, ...r, who: rxWho(await data(), { [rm[1]]: reacts.whoOf(rm[1]) })[rm[1]] || {} });
    }
    // A page opened, from the browser ({ page, arg, phone, pl: it has a player's link, sub, sw, first, from, ms }):
    // counted for the Site stats tab. Or a button tapped ({ tap }), a problem ({ problem }) or an error ({ err, page }).
    if (url.pathname === '/api/hit' && req.method === 'POST') {
      const h = await readJSON(req, 1024).catch(() => ({}));
      const who = { ip: clientIP(req), ua: String(req.headers['user-agent'] || '') };
      // A how-to video ({ video, step }): how far someone got with it.
      if (traffic && !tooMany(`hit:${clientIP(req)}`, 600)) {
        if (h.video) traffic.video(today(), { ...who, pl: !!h.pl }, String(h.video), String(h.step || ''));
        else if (h.article) traffic.article(today(), { ...who, pl: !!h.pl }, String(h.article), String(h.step || ''));
        else if (h.tap) traffic.tap(today(), { ...who, pl: !!h.pl }, String(h.tap));
        else if (h.problem) traffic.problem(today(), { ...who, pl: !!h.pl }, String(h.problem));
        else if (h.err) traffic.error(today(), who, String(h.err), String(h.page || ''));
        else traffic.hit(today(), { page: String(h.page || ''), arg: String(h.arg || ''), phone: !!h.phone, pl: !!h.pl, sub: String(h.sub || ''), sw: !!h.sw, first: !!h.first, from: String(h.from || ''), ms: Number(h.ms) || 0, ...who });
      }
      return send(res, 204, '');
    }
    // Whose key it is, for the admin page's tabs: the site admin's (owner) or the Ladder Director's.
    if (url.pathname === '/api/admin/whoami' && req.method === 'GET') {
      const k = String(req.headers['x-admin-key'] || '');
      const role = keyMatches(k, BADGE_PAGE_KEY) ? 'owner' : keyMatches(k, ADMIN_KEY) ? 'director' : '';
      return role ? send(res, 200, { role }) : send(res, 403, { error: 'Wrong key' });
    }
    // The admin page's Site stats tab (#/admin/stats), on either key: visitors by day, the pages they open, and which players open their own page.
    if (url.pathname === '/api/traffic' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      if (!traffic) return send(res, 404, { error: 'Visitors aren’t counted on this site.' });
      const d = await data();
      // Site adoption: what each player has done on the site himself, from the bookings log.
      const done = {};
      for (const it of Object.values(bookings ? bookings.all() : {})) for (const l of it.log || []) {
        const x = (done[l.by] = done[l.by] || {});
        if (/^(challenged |opened a WhatsApp challenge)/.test(l.what)) x.challenged = true;
        if (/^(challenged .*offering|offered )/.test(l.what)) x.offered = true;
        if (/^agreed /.test(l.what)) x.picked = true;
        if (/^(entered |confirmed the result)/.test(l.what)) x.result = true;
      }
      const players = d.model.ladder.map(id => d.model.players.get(id)).filter(Boolean).map(p => {
        const o = traffic.player(p.id.toLowerCase()), live = profiles ? profiles.live(p.id) : null, x = done[p.id] || {};
        return { key: p.key, name: p.name, rank: d.model.ladder.indexOf(p.id) + 1, hasLink: !!(profiles && profiles.hasLink(p.id)), first: o ? o.first : '', last: o ? o.last : '', days: o ? o.days : 0, views: o ? o.views || 0 : 0, pv: traffic.playerViews(p.id.toLowerCase(), d.day), nt: push ? push.about(p.id) : null,
          did: { profile: !!live, photo: !!(live && live.photo), challenged: !!x.challenged, offered: !!x.offered, picked: !!x.picked, result: !!x.result } };
      });
      // Challenges made on the site in each period (today, the last 24 hours, 7 and 30 days), and how many of them
      // have since had a time agreed and a result entered: the end of the Site stats tab's "Challenging" steps.
      const real = new Set((d.model.challenges || []).map(c => String(c.id)));
      const ctDay = at => new Date(Date.parse(at) + 2 * 3600e3).toISOString().slice(0, 10);
      const since = { today: d.day, week: Ladder.addDays(d.day, -6), month: Ladder.addDays(d.day, -29) };
      const chLog = Object.fromEntries(['today', 'day', 'week', 'month'].map(k => [k, { sent: 0, agreed: 0, result: 0 }]));
      for (const [id, it] of Object.entries(bookings ? bookings.all() : {})) {
        if (!real.has(String(id))) continue; // a test or a voided row
        const made = (it.log || []).find(l => /^(challenged |opened a WhatsApp challenge)/.test(l.what));
        if (!made) continue;
        const agreed = (it.log || []).some(l => /^agreed /.test(l.what)), result = (it.log || []).some(l => /^(entered |confirmed the result)/.test(l.what));
        const inside = { today: ctDay(made.at) >= since.today, day: Date.now() - Date.parse(made.at) < 24 * 3600e3, week: ctDay(made.at) >= since.week, month: ctDay(made.at) >= since.month };
        for (const k of Object.keys(chLog)) if (inside[k]) { chLog[k].sent++; if (agreed) chLog[k].agreed++; if (result) chLog[k].result++; }
      }
      return send(res, 200, { ...traffic.report(d.day), today: d.day, players, chLog, ntKinds: Push.KINDS.filter(k => !k.always).map(({ key, label }) => ({ key, label })) });
    }
    // The admin page's Join requests tab, and its Done / Not for us buttons ({ row, name, status }).
    if (url.pathname === '/api/admin/join-requests' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      return send(res, 200, { requests: await joinRequests(), canWrite: canAddPlayers });
    }
    if (url.pathname === '/api/admin/join-request' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const f = await readJSON(req, 4096);
      if (!['New', 'Done', 'Not for us'].includes(f.status)) return send(res, 400, { error: 'Unknown status' });
      if (!canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet. Change the Status in the Join Requests tab by hand." });
      const hit = (await joinRequests()).find(x => x.row === +f.row);
      if (!hit || hit.name !== f.name) return send(res, 409, { error: 'The Join Requests tab changed. Reload the page and try again.' });
      const col = await joinStatusCol();
      if (col < 0) return send(res, 400, { error: 'The Join Requests tab has no Status column.' });
      await writeCells([{ tab: JOIN_TAB, row: hit.row, col, value: f.status }]);
      return send(res, 200, { ok: true });
    }
    // The admin page's News tab: every article, and writing, showing, hiding, pinning or deleting one.
    if (url.pathname.startsWith('/api/admin/articles')) {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      if (!stories) return send(res, 404, { error: 'Articles can’t be kept on this site.' });
      if (req.method === 'GET' && url.pathname === '/api/admin/articles') return send(res, 200, { articles: stories.all(), kinds: Stories.KINDS, shown: Stories.SHOWN });
      if (req.method === 'POST') {
        // Room for a photo (cropped and shrunk in the browser) with the article.
        const f = await readJSON(req, 128 * 1024 + Math.ceil(Stories.PHOTO_MAX_BYTES * 4 / 3) + 1024).catch(e => ({ tooBig: e.status === 413 }));
        if (f.tooBig) return send(res, 413, { error: 'The article and its photo are too big to save.' });
        const id = String(f.id || '');
        const was = (stories.all().find(a => a.id === id) || { status: '' }).status;
        const r = url.pathname === '/api/admin/articles' ? stories.save(f)
          : url.pathname === '/api/admin/articles/set' ? stories.set(id, { status: f.status, pinned: f.pinned, home: f.home })
          : url.pathname === '/api/admin/articles/delete' ? (stories.remove(id) ? (reacts && reacts.clear(id), { ok: true }) : { error: 'That article isn’t there any more.' })
          : { error: 'Not found' };
        if (r.id && stories.firstShown(r.id, was)) notifyArticle(r).catch(e => console.error('Notifications:', e.message));
        return r.error ? send(res, 400, { error: r.error }) : send(res, 200, { ok: true, article: r.id ? r : undefined, articles: stories.all() });
      }
    }
    // The admin page's Approvals tab: times and results agreed on the site, and its Approve / Not approved buttons
    // ({ id, stage, ok, why }).
    // The challenge tracker: each challenge's steps, who did them and when.
    if (url.pathname === '/api/admin/tracker' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      if (!bookings) return send(res, 200, { rows: [], steps: Bookings.TRACK_STEPS });
      const d = await data('now');
      const nm = x => (d.model.players.get(x) || { name: x }).name;
      const st = d.model.settings, director = String(st.director || 'the Ladder Director').split(' ')[0];
      // The Director's own player ID, when he plays on the ladder too: his challenges are marked as his.
      const me = ([...d.model.players.values()].find(p => Bookings.fullName(p).toLowerCase() === String(st.director || '').trim().toLowerCase()) || {}).id || '';
      const rows = Bookings.tracker(fixturesOf(d), bookings, nm, d.day, localOf, {
        windowDays: st.matchWindowDays, rainDays: st.rainWindowDays, me, onSite: id => profiles.hasLink(id), opened: id => profiles.hasOpened(id),
        held: f => (heldWhy(d, f, f.venue, f.matchDate) || {}).text || '',
      });
      // Each button's WhatsApp, written for him to send: to both players, or to the one it waits on.
      const pl = id => d.model.players.get(id);
      for (const r of rows) {
        const a = r.board && r.board.act;
        if (!a) continue;
        const [c, df] = r.ids, opp = id => nm(id === c ? df : c);
        const hi = id => `Hi ${tidy(pl(id).first)}, it's ${director}. `;
        const say = id => a.msg === 'result'
          ? `${hi(id)}How did your ladder match against ${opp(id)} on ${dayText(r.matchDate)} go? ${profiles.hasLink(id) ? 'Please enter the result on your ladder page.' : 'Please send me the score.'}`
          : `${hi(id)}About your ladder challenge, ${nm(c)} v ${nm(df)} (#${r.id}): it has to be played by ${dayText(r.board.deadline)}. Have you agreed a time?${profiles.hasLink(id) ? ' You can book it on your ladder page.' : ''}`;
        if (a.kind === 'wa-both') a.wa = r.ids.filter(pl).map(id => ({ to: nm(id), url: waTo(pl(id), say(id)) }));
        if (a.kind === 'wa' && pl(a.to)) a.wa = [{ to: nm(a.to), url: waTo(pl(a.to), a.msg === 'move'
          ? `${hi(a.to)}Your ladder match against ${opp(a.to)} (#${r.id}) is being moved. Please pick one of the new times on your ladder page, or offer others:\n${siteURL(req)}/#/my`
          : `${hi(a.to)}${opp(a.to)} has entered your ladder result. Please confirm it (or say it's wrong) on your ladder page:\n${siteURL(req)}/#/my`) }];
        if (a.kind === 'link' && pl(a.to)) { a.key = pl(a.to).key; a.name = nm(a.to); }
        delete a.to;
      }
      const tabs = SHEET_ID ? await sheetTabs().catch(() => ({})) : {};
      const gid = Object.entries(tabs || {}).find(([t]) => t.toLowerCase() === 'fixtures');
      const venues = [...new Set([st.homeClub, ...fixturesOf(d).filter(f => !f.outside).map(f => f.venue)].map(v => String(v || '').trim()).filter(Boolean))].slice(0, 12);
      return send(res, 200, { rows, outside: Bookings.outsideRows(fixturesOf(d), bookings, nm, d.day), steps: Bookings.TRACK_STEPS, formats: Bookings.FORMATS, balls: Bookings.BALLS, venues, clubs: Object.keys(VENUES).sort(), sheet: SHEET_ID ? `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit${gid ? `#gid=${gid[1]}` : ''}` : '' });
    }
    if (url.pathname === '/api/admin/approvals' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const d = await data('now');
      return send(res, 200, { approvals: approvals(d), checks: toCheck(d), canWrite: canAddPlayers });
    }
    if (url.pathname === '/api/admin/approve' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req, 4096);
      if (!canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet, so change the Fixtures tab by hand." });
      const d = await data('now');
      const a = approvals(d).find(x => x.id === String(b.id || '') && x.stage === b.stage);
      if (!a) return send(res, 409, { error: 'That has changed since the page loaded. Reload it and try again.' });
      if (a.stage === 'cancel' && !['forfeit', 'cancel', 'keep'].includes(b.how)) return send(res, 400, { error: 'Pick what happens to it.' });
      const out = await approve(d, a, !!b.ok, String(b.why || '').replace(/\s+/g, ' ').trim().slice(0, 300), b.how);
      await data('now'); // the public ladder and fixtures show it straight away
      notifyFromDirector(d, a.id, out.messages);
      return send(res, 200, out);
    }
    // The Challenges tab's editor: { id, kind, ... } says what would change; with confirm, it's written to the sheet.
    if (url.pathname === '/api/admin/challenge' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req, 8192);
      let plan = planChallenge(await data(), b);
      if (plan.error) return send(res, 400, { error: plan.error });
      const out = p => ({ id: p.f.id, row: p.f.row, changes: p.changes, note: p.note, canWrite: canAddPlayers });
      if (!b.confirm) return send(res, 200, out(plan));
      if (!canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet, so change the Fixtures tab by hand." });
      plan = planChallenge(await data('now'), b); // on the sheet as it is this second
      if (plan.error) return send(res, 400, { error: plan.error });
      await writeCells(plan.cells);
      if (bookings) { if (plan.week) bookings.holdWeek(plan.f.id, plan.week); if (plan.settle) bookings.settle(plan.f.id); else { bookings.unmove(plan.f.id); bookings.clearOffers(plan.f.id); } bookings.log(plan.f.id, 'director', plan.log); }
      const after = await data('now');
      if (!plan.quiet) notifyFromDirector(after, plan.f.id, plan.messages);
      return send(res, 200, { ...out(plan), saved: true, said: plan.said, messages: plan.messages, quiet: plan.quiet || undefined });
    }
    // Add a match from the Challenges tab: { p1, p2 (player keys), type, event, venue, date, time }.
    if (url.pathname === '/api/admin/add-match' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req, 8192);
      if (!canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet, so add a row to the Fixtures tab by hand." });
      const d = await data('now');
      if (b.type === 'ladder') {
        const r = await addLadder(d, ...[b.p1, b.p2].map(x => byKey(d.model, String(x || ''))), b);
        if (r.error) return send(res, 400, { error: r.error });
        if (bookings) bookings.log(r.id, 'director', `added a ladder challenge: ${r.v.date} ${r.v.time} ${r.v.venue}`);
        await data('now');
        const over = nowLocal() >= Bookings.resultFrom({ matchDate: r.v.date, time: r.v.time });
        const messages = r.ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, your ladder match against ${r.ps[1 - i].name} is on the ladder site: ${outsideWhen(r.v)}.`) }));
        notifyFromDirector(d, r.id, messages);
        return send(res, 200, { ok: true, id: r.id, over, messages, said: `${over ? 'Added. Now enter the score.' : 'Added. It’s on Fixtures.'}${r.note ? ` ${r.note}` : ''}` });
      }
      const v = Bookings.checkOutside(b, { today: d.day, launch: d.model.settings.launchDate });
      if (v.error) return send(res, 400, { error: v.error });
      const ps = [b.p1, b.p2].map(x => byKey(d.model, String(x || '')));
      const r = await addOutside(d, ps[0], ps[1], v, 'the Ladder Director', true);
      if (r.error) return send(res, 400, { error: r.error });
      if (bookings) bookings.log(r.id, 'director', `added an outside match: ${v.event}, ${v.date} ${v.time} ${v.venue}`);
      await data('now');
      const over = nowLocal() >= Bookings.resultFrom({ matchDate: v.date, time: v.time });
      const messages = ps.map((p, i) => ({ to: p.name, whatsapp: waTo(p, `Hi ${tidy(p.first)}, your ${v.event} match against ${ps[1 - i].name} is on the ladder site: ${outsideWhen(v)}. It counts on the ladder.`) }));
      notifyFromDirector(d, r.id, messages);
      return send(res, 200, { ok: true, id: r.id, over, messages, said: over ? 'Added. Now enter the score.' : 'Added. It’s on Fixtures.' });
    }
    // Checking what went through without him: { id, stage, ok, why }, or { all: true } for OK on everything listed.
    if (url.pathname === '/api/admin/signoff' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req, 4096);
      const d = await data('now');
      const list = toCheck(d);
      if (b.all) { const easy = list.filter(c => !c.must); for (const c of easy) await signOff(d, c, true); return send(res, 200, { ok: true, said: `${easy.length} checked.`, messages: [] }); }
      const c = list.find(x => x.id === String(b.id || '') && x.stage === b.stage);
      if (!c) return send(res, 409, { error: 'That has changed since the page loaded. Reload it and try again.' });
      if (!b.ok && !canAddPlayers) return send(res, 400, { error: "The site can't write to the sheet, so change the Fixtures tab by hand." });
      const out = await signOff(d, c, !!b.ok, String(b.why || '').replace(/\s+/g, ' ').trim().slice(0, 300));
      if (!b.ok) await data('now');
      notifyFromDirector(d, c.id, out.messages);
      return send(res, 200, out);
    }
    // The Director's Update button: read the sheet and the rules doc again, now.
    // Adding a player: { first, last, club, member, position, phone, passUntil, confirm }. Without confirm it only
    // says what would happen; with it, the row is written to the sheet.
    if (url.pathname === '/api/admin/players' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const d = await data();
      return send(res, 200, { players: playerList(d), canWrite: canAddPlayers });
    }
    if (url.pathname === '/api/admin/player' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const f = await readJSON(req, 20 * 1024);
      if (f.edit && f.remove) {
        let d = await data();
        let plan = planRemove(d, f);
        if (plan.error) return send(res, 400, { error: plan.error });
        const out = { what: plan.what, name: plan.name, from: plan.from, to: plan.to, moved: plan.moved, note: plan.note, canWrite: canAddPlayers };
        if (!f.confirm) return send(res, 200, out);
        if (!canAddPlayers) return send(res, 400, { error: "The site reads the sheet by its share link, so it can't write to it. Make the change in the sheet by hand." });
        d = await data('now');
        plan = planRemove(d, f);
        if (plan.error) return send(res, 400, { error: plan.error });
        if (plan.cells.length) await writeCells(plan.cells);
        if (plan.append) await appendRow(plan.append.tab, plan.append.values);
        if (plan.remove) await deletePlayerRow(plan.remove);
        await data('now');
        return send(res, 200, { ...out, saved: true });
      }
      if (f.edit) {
        let d = await data();
        let plan = planEdit(d.tabs, d.model, f, d.opts);
        if (plan.error) return send(res, 400, { error: plan.error });
        const out = { name: plan.name, was: plan.was, changes: plan.changes, refs: plan.refs, place: plan.place, canWrite: canAddPlayers };
        if (!f.confirm) return send(res, 200, out);
        if (!canAddPlayers) return send(res, 400, { error: "The site reads the sheet by its share link, so it can't write to it. Change the row in the sheet by hand." });
        d = await data('now'); // plan again on the sheet as it is this second, so nothing anyone just typed is overwritten
        plan = planEdit(d.tabs, d.model, f, d.opts);
        if (plan.error) return send(res, 400, { error: plan.error });
        // A result or move since he checked can turn a correction into an Adjustments row: show him first.
        if ((plan.place && plan.place.how) !== (out.place && out.place.how)) return send(res, 400, { error: 'The ladder changed while you were editing. Press Check again.' });
        await writeCells(plan.cells);
        if (plan.append) await appendRow('Adjustments', plan.append);
        if (plan.place && plan.place.how === 'entry') playersPlaced.accept(plan.id, { joined: plan.place.joined, entry: plan.place.entry.now });
        if (plan.from !== plan.to) { if (profiles) profiles.rename(plan.from, plan.to); if (bookings) bookings.rename(plan.from, plan.to); if (push) push.rename(plan.from, plan.to); if (traffic) traffic.rename(plan.from, plan.to); badgeNotes.renameUses(plan.from, plan.to); playersSeen.rename(plan.from, plan.to); playersPlaced.rename(plan.from, plan.to); }
        await data('now');
        return send(res, 200, { ...out, changes: plan.changes, refs: plan.refs, place: plan.place, saved: true });
      }
      const d = await data();
      const plan = planPlayer(d, f);
      if (plan.error) return send(res, 400, { error: plan.error, existing: plan.existing });
      const out = { name: plan.name, shown: plan.shown, rank: plan.rank, moved: plan.moved, joined: plan.joined, canWrite: canAddPlayers };
      if (!f.confirm) return send(res, 200, out);
      if (!canAddPlayers) return send(res, 400, { error: "The site reads the sheet by its share link, so it can't write to it. Add the row in the sheet by hand." });
      await appendPlayerRow(plan.values);
      await data('now');
      return send(res, 200, { ...out, added: true });
    }
    if (url.pathname === '/api/admin/update' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      // ?what=sheet or ?what=rules for just one (the admin page's Updates tab); neither: both.
      const what = url.searchParams.get('what');
      const d = await data(what === 'rules' ? false : 'now');
      const sheet = lastError ? { error: lastError } : { at: new Date(d.at).toISOString() };
      if (what !== 'sheet') { try { await readRules(); } catch (e) { rulesError = e.message; } }
      return send(res, 200, { sheet, rules: rulesStatus() });
    }
    if (url.pathname.startsWith('/api/me/') || url.pathname.startsWith('/api/admin/')) return await profileRoutes(req, res, url);
    // Photos: approved ones for everyone; one still waiting only for the Director (to check before approving).
    if (url.pathname.startsWith('/photos/') && profiles) {
      const name = url.pathname.slice(8), file = profiles.photoFile(name);
      if (!file || !(profiles.isLivePhoto(name) || isAdmin(req))) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(file), 'image/jpeg', { 'Cache-Control': profiles.isLivePhoto(name) ? 'public, max-age=31536000, immutable' : 'no-store' });
    }
    // An article's photo (Admin → News). Names are random; a draft's shows only to whoever has its address.
    if (url.pathname.startsWith('/news-photos/') && stories) {
      const file = stories.photoFile(url.pathname.slice(13));
      if (!file) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(file), 'image/jpeg', { 'Cache-Control': 'public, max-age=31536000, immutable' });
    }
    // The owner's switch: show badges on players' profiles, or hide them.
    if (url.pathname === '/api/badges/public' && req.method === 'POST') {
      if (!isBadgeOwner(req)) return send(res, 403, { error: 'Wrong key' });
      const { on } = await readJSON(req, 1024);
      setBadgesPublic(on);
      console.log(`Badges: ${on ? 'now shown on profiles' : 'now hidden from players'} (owner's switch)`);
      return send(res, 200, { public: badgesPublic() });
    }
    // "OK, clear" on a check or a change in the sheet, or bringing a cleared one back: { key, back }, or
    // { keys } to clear several at once (Clear all on the changes).
    if (url.pathname === '/api/checks/clear' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const b = await readJSON(req, 16 * 1024).catch(() => ({}));
      const keys = Array.isArray(b.keys) ? b.keys.slice(0, 500).map(String) : [String(b.key || '')];
      if (!keys.length || keys.some(k => !/^[0-9a-f]{12}$/.test(k))) return send(res, 400, { error: 'No such check' });
      for (const k of keys) checksCleared.set(k, !b.back, today());
      return send(res, 200, { ok: true });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Read only' });
    if (url.pathname === '/api/ladder') {
      const d = await data(url.searchParams.has('fresh'));
      const md = onlineMode(d);
      return send(res, 200, { ...d.view, players: withProfiles(d), online: (bookings && md.on) || undefined, fixtures: withEnded(d.view.fixtures), moving: movingIds(), owes: owesOf(d), articles: stories ? stories.showing() : undefined, reactions: reacts ? reacts.counts() : undefined, reactors: reacts ? rxWho(d, reacts.who()) : undefined, badges: badgesPublic() || undefined, stale: lastError ? true : undefined, rulesAt: rulesDoc ? rulesDoc.at : undefined, ask: asker ? true : undefined, pins: Object.keys(VENUES) });
    }
    // The full rules from the Director's doc (fetched by the Rules page only, as they're long).
    if (url.pathname === '/api/rules') return rulesDoc ? send(res, 200, { html: rulesDoc.html, at: rulesDoc.at }) : send(res, 404, { error: 'No rules doc read yet' });
    if (url.pathname === '/api/checks') {
      if (!isAdmin(req)) return send(res, 403, { error: 'Wrong key' });
      const d = await data(url.searchParams.has('fresh'));
      staleNotes(d);
      const off = (d.model.offNow || []).map(o => ({ name: o.name, from: o.from, until: o.until, at: o.at }));
      const md = onlineMode(d);
      const online = [
        ...(bookings ? Bookings.checks(bookings, fixturesOf(d), x => d.model.players.get(x).name, d.day) : []),
        ...Bookings.confirmChecks(fixturesOf(d), x => d.model.players.get(x).name, d.day, Bookings.columns((d.tabs.Fixtures || [])[0]).confirmed >= 0),
      ];
      const joins = await joinRequests().then(l => l.filter(x => x.status === 'New').length).catch(() => 0);
      const all = [...online, ...d.model.warnings].map(w => ({ ...w, key: checksCleared.key(w) }));
      checksCleared.seen(all.map(w => w.key), d.day);
      const sheet = SHEET_ID ? { url: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`, tabs: await sheetTabs() } : null;
      const tc = toCheck(d);
      return send(res, 200, { approvals: approvals(d).length, toConfirm: tc.filter(c => c.must).length, toCheck: tc.filter(c => !c.must).length, source, loadedAt: new Date(d.at).toISOString(), error: lastError || undefined,
        warnings: all.filter(w => !checksCleared.has(w.key)), cleared: all.filter(w => checksCleared.has(w.key)), sheet, off, joins, rules: { ...rulesStatus(), linked: !!Rules.docId(process.env.RULES_DOC || d.rulesDoc) } });
    }
    // The owner's page of every badge: secret, so not even the Director's key opens it.
    if (url.pathname === '/api/badges') {
      if (!isBadgeOwner(req)) return send(res, 403, { error: 'Wrong key' });
      const d = await data(url.searchParams.has('fresh'));
      return send(res, 200, { ...Awards.catalogue(d.model, secret, d.badges), today: d.day, public: badgesPublic(), changed: badgeSettings.changed || null });
    }
    // Badge artwork: only for a badge somebody has (or for the owner), so the art gives nothing away.
    if (url.pathname.startsWith('/badge-art/')) {
      const id = url.pathname.slice(11).replace(/\.svg$/, '');
      const file = secret && /^[a-z0-9-]+$/.test(id) && secret.files[`art/${id}.svg`];
      const d = file && await data();
      const earned = badgesPublic() && d && [...d.badges.values()].some(list => list.some(b => b.id === id || b.art === id));
      if (!file || !(earned || isBadgeOwner(req))) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      return send(res, 200, file, 'image/svg+xml', { 'Cache-Control': 'public, max-age=3600', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
    }
    // Designing the badge frames (local only): tools/medal-gallery.html, with placeholder art.
    if (url.pathname === '/tools/medal-gallery.html' && process.env.NODE_ENV !== 'production') return send(res, 200, fs.readFileSync(path.join(ROOT, 'tools/medal-gallery.html')), 'text/html; charset=utf-8');
    // The forecast at a venue's courts, for the booking forms and the fixtures: every hour from 05:00 to 21:00
    // (from: 5), today to 16 days ahead, as weather.js gives it. The same for everyone, so it can be cached.
    if (url.pathname === '/api/weather') {
      const venue = String(url.searchParams.get('venue') || '').slice(0, 60), at = Weather.place(venue);
      try {
        const all = await Weather.hours(venue), from = today(), to = Ladder.addDays(from, 16), days = {};
        for (const [d, h] of Object.entries(all)) if (d >= from && d <= to) days[d] = h.slice(5, 22);
        return send(res, 200, { venue: at.name, known: at.known, from: 5, days }, undefined, { 'Cache-Control': 'public, max-age=900' });
      } catch (e) {
        console.error('Weather:', e.message);
        return send(res, 502, { error: 'No forecast just now.' });
      }
    }
    if (url.pathname === '/health') return send(res, 200, { ok: true });
    // For search engines. The site is one page to them (everything after # is the same address), so the map has one
    // entry. Cloudflare puts its own rules for AI crawlers in front of this robots.txt.
    if (url.pathname === '/robots.txt') return send(res, 200, `User-agent: *\nAllow: /\n\nSitemap: ${Share.MAIN}/sitemap.xml\n`, 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
    if (url.pathname === '/sitemap.xml') return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${Share.MAIN}/</loc></url>\n</urlset>\n`, 'application/xml; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
    if (url.pathname === '/api/version') return send(res, 200, { build: buildId() });
    if (url.pathname === '/' || url.pathname === '/index.html') return send(res, 200, indexHTML(req), 'text/html; charset=utf-8');
    // A share link: a page of preview tags for WhatsApp and the like, which sends people on to the site.
    // The same link with /pic.jpg on the end is its picture, drawn for it (see drawCard).
    if (url.pathname.startsWith('/s/')) {
      const parts = url.pathname.slice(3).split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return ''; } });
      const wantsPic = parts[parts.length - 1] === 'pic.jpg';
      if (wantsPic) parts.pop();
      let c = null;
      try { const d = await data(); c = Share.card(parts, { ...d.view, players: withProfiles(d) }, movingIds() || []); } catch (e) { console.error('Share link:', e.message); }
      const pic = c && c.pic && cardPython ? cardJob(c.pic) : null;
      if (wantsPic) {
        if (!pic) { res.writeHead(302, { Location: c && c.photo ? c.photo : cardPath(), 'Cache-Control': 'no-store' }); return res.end(); }
        try {
          return send(res, 200, fs.readFileSync(await drawCard(pic)), 'image/jpeg', { 'Cache-Control': 'public, max-age=86400' });
        } catch (e) {
          console.error('Share picture:', e.message);
          res.writeHead(302, { Location: cardPath(), 'Cache-Control': 'no-store' });
          return res.end();
        }
      }
      const self = `/s/${parts.map(encodeURIComponent).join('/')}`;
      return send(res, 200, Share.page(c, siteURL(req), self, cardPath(), pic && `${self}/pic.jpg?v=${pic.hash}`), 'text/html; charset=utf-8', { 'Cache-Control': 'public, max-age=300' });
    }
    const type = FILES[url.pathname];
    if (!type) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    const cacheControl = url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache';
    const body = fs.readFileSync(path.join(ROOT, url.pathname.slice(1)));
    // Videos are fetched in pieces (iPhones won't play one otherwise, and it's how seeking works).
    if (type === 'video/mp4') {
      const headers = { 'Cache-Control': cacheControl, 'Accept-Ranges': 'bytes' };
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (!m || (m[1] === '' && m[2] === '')) return send(res, 200, body, type, { ...headers, 'Content-Length': body.length });
      const n = body.length;
      const from = m[1] === '' ? Math.max(0, n - +m[2]) : +m[1];
      const to = m[1] === '' || m[2] === '' ? n - 1 : Math.min(+m[2], n - 1);
      if (from >= n || from > to) return send(res, 416, '', type, { ...headers, 'Content-Range': `bytes */${n}` });
      return send(res, 206, body.subarray(from, to + 1), type, { ...headers, 'Content-Range': `bytes ${from}-${to}/${n}`, 'Content-Length': to + 1 - from });
    }
    return send(res, 200, body, type, { 'Cache-Control': cacheControl });
  } catch (e) {
    if (e.status) return send(res, e.status, { error: e.status === 413 ? 'That was too big to save' : 'That couldn\'t be read' });
    console.error(e);
    return send(res, 503, { error: `Couldn't read the ladder sheet: ${e.message}` });
  }
});

// The public ladder with each player's approved profile added (looked up per request, so an approval
// shows straight away).
// (and their badges: only the ones they've earned).
// Who reacted, for the site: the players' ids turned into the keys the site knows them by. A player no longer on
// the ladder is counted with the ones that have no name. { articleId: { emoji: { keys, more } } }
// The Ladder Director's and the site owner's reactions count, but never with their names (not even as You).
const RX_QUIET = new Set(['i-fin-m', 'david-alexander']);
function rxWho(d, who) {
  const keyOf = new Map([...d.model.players.values()].map(p => [p.id.toLowerCase(), p.key]));
  const out = {};
  for (const [art, es] of Object.entries(who)) {
    for (const [e, w] of Object.entries(es)) {
      const keys = w.ids.map(id => keyOf.get(id)).filter(k => k && d.view.players[k] && !RX_QUIET.has(k));
      if (keys.length) (out[art] = out[art] || {})[e] = { keys, more: w.more + w.ids.length - keys.length };
    }
  }
  return out;
}
// A result corrected after its match report was written: the score in the report's line follows it.
function articleScores(d) {
  if (!stories) return;
  const byKey = new Map((d.view.matches || []).map(m => [`${m.date}~${m.w}~${m.l}`, m]));
  const n = stories.fixScores(a => {
    const m = byKey.get(a.match);
    return m && m.score && m.type !== 'forfeit' ? { score: m.score } : null;
  });
  if (n) console.log(`Articles: ${n} score line${n === 1 ? '' : 's'} brought up to date with ${n === 1 ? 'its result' : 'their results'}.`);
}
function withProfiles(d) {
  const out = { ...d.view.players };
  for (const p of d.model.players.values()) {
    if (!out[p.key]) continue;
    const pub = profiles && Profiles.publicProfile(profiles.live(p.id));
    const badges = badgesPublic() && d.badges && d.badges.get(p.id);
    if (pub || badges) out[p.key] = { ...out[p.key], ...(pub ? { profile: pub } : {}), ...(badges ? { badges } : {}) };
  }
  return out;
}

// Read the sheet once an hour even when nobody visits, so the badge notes (and anything the secret rules
// watch for) stay current on quiet days.
setInterval(() => { data().catch(() => {}); }, 3600e3).unref();

// On a redeploy, save the visitor counts before stopping.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { if (traffic) traffic.flush(); process.exit(0); });

server.listen(PORT, () => {
  // Read the rules doc once at start (a deploy picks up the latest), then only on the Director's Update.
  if (source === 'service-account' || DATA_DIR) readRules().catch(e => { rulesError = e.message; console.error('Reading the rules doc failed:', e.message); });
  console.log(`Badges: ${badgesPublic() ? 'shown on profiles' : 'hidden from players (switch on the #/badges page)'}; ${secret ? `${secret.rules.BADGES.length} secret badges loaded` : 'secret rules not loaded (no secret/ folder, or no BADGE_SECRET)'}`);
  console.log(`Ladder on http://localhost:${PORT} (data: ${source}${source === 'sample' ? ', set SHEET_ID for the real sheet' : ''})${ADMIN_KEY ? '' : ' (admin page disabled: set ADMIN_KEY)'}`);
});
