// Merges a sheet's Challenges and Matches tabs into one Fixtures tab (Dec 2026): one row per match, from the
// challenge to its result. Each challenge row takes on its result (found the way the ladder links them: the
// Challenge column, or the open challenge between the same two players); results with no challenge (league,
// TSA, club champs, friendlies, or a ladder match only sent in afterwards) become rows of their own.
// Rows come out in date order: the OpenedDate, or the match date for a row with none.
//
//   node tools/fixtures.js <folder>   reads <folder>/Challenges.csv and Matches.csv, writes <folder>/Fixtures.csv
const fs = require('fs');
const path = require('path');
const L = require('../ladder.js');

const HEADERS = ['ID', 'OpenedDate', 'Player 1 (Challenger)', 'Player 2 (Defender)', 'Status', 'Match Date', 'Time', 'Venue', 'Format', 'Winner', 'Score', 'Type', 'Event', 'Notes'];

const key = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const objects = rows => {
  if (!rows || !rows.length) return [];
  const h = rows[0].map(key);
  return rows.slice(1).map((r, i) => {
    const o = { _row: i + 2 };
    h.forEach((k, j) => { if (k) o[k] = String(r[j] ?? '').trim(); });
    return o;
  }).filter(o => Object.keys(o).some(k => k !== '_row' && o[k] && !/^false$/i.test(o[k])));
};

function mergeTabs(tabs, today = new Date().toISOString().slice(0, 10)) {
  const model = L.build({ ...tabs, Fixtures: [] }, today);
  const resultOf = new Map(); // Challenges row → Matches row
  for (const m of model.matches) if (m.challenge) resultOf.set(m.challenge.row, m.row);
  const matchRows = new Map(objects(tabs.Matches).map(m => [m._row, m]));
  const used = new Set();
  const out = [];
  for (const c of objects(tabs.Challenges)) {
    const m = matchRows.get(resultOf.get(c._row));
    if (m) used.add(m._row);
    out.push({
      sort: c.openeddate || c.issued || (m && m.date) || c.matchdate || '',
      row: [c.id, c.openeddate || c.issued, c.challenger, c.defender, c.status, (m && m.date) || (c.status.toLowerCase() === 'rain' && c.raindate) || c.matchdate, c.time, c.venue, c.format,
        m ? m.winner : '', m ? m.score : '', m ? m.type : '', m ? m.event : '', [c.notes, m && m.notes].filter(Boolean).join(' · ')],
    });
  }
  for (const m of matchRows.values()) {
    // A Matches row with no winner isn't a result (e.g. a fixture copied in ahead of time): its challenge row has it.
    if (used.has(m._row) || !m.winner) continue;
    out.push({ sort: m.date || '', row: ['', '', m.player1, m.player2, '', m.date, '', '', '', m.winner, m.score, m.type, m.event, m.notes] });
  }
  // Undated rows go last; otherwise date order, keeping the original order within a day.
  const sorted = out.map((o, i) => ({ ...o, i })).sort((a, b) => (a.sort || '9999').localeCompare(b.sort || '9999') || a.i - b.i);
  return [HEADERS, ...sorted.map(o => o.row.map(v => v ?? ''))];
}

// ---------- CSV, for the command line ----------

function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const toCSV = rows => rows.map(r => r.map(v => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\n') + '\n';

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node tools/fixtures.js <folder with Challenges.csv and Matches.csv>'); process.exit(1); }
  const read = n => { const f = path.join(dir, `${n}.csv`); return fs.existsSync(f) ? parseCSV(fs.readFileSync(f, 'utf8')) : []; };
  const tabs = Object.fromEntries(['Players', 'Challenges', 'Matches', 'Freezes', 'Adjustments', 'Settings'].map(n => [n, read(n)]));
  const rows = mergeTabs(tabs);
  fs.writeFileSync(path.join(dir, 'Fixtures.csv'), toCSV(rows));
  console.log(`${dir}/Fixtures.csv: ${rows.length - 1} rows (${tabs.Challenges.length - 1} challenges, ${tabs.Matches.length - 1} matches)`);
}

module.exports = { mergeTabs, parseCSV, toCSV, HEADERS };
