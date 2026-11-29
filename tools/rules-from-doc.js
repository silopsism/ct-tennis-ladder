// Turns the Ladder Director's rules doc ("Rules: Challengers Ladder", exported from Google Docs as Markdown)
// into the full rules page, word for word, between the rules:begin and rules:end markers in pages.js.
//   node tools/rules-from-doc.js <exported.md>        then check the diff and the page before deploying.
// Only the formatting is changed: headings get anchors for the contents links, and the bank details become
// the site's bank box. The ladder's old name is updated to its current one.
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) { console.error('Usage: node tools/rules-from-doc.js <exported.md>'); process.exit(1); }
const PAGES = path.join(__dirname, '..', 'pages.js');

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeMd = s => s.replace(/\\([\\`*_{}[\]()#+\-.!=|>~])/g, '$1');
const inline = s => esc(unescapeMd(s.trim()))
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')
  .replace(/<b>\s*<\/b>/g, '')
  .replace(/Cape Town Singles Ladder/g, 'Cape Town Challengers Ladder')
  .replace(/\$\{/g, '\\${').replace(/`/g, '\\`');
const plain = s => unescapeMd(s.replace(/\*\*/g, '')).replace(/:\s*$/, '').trim();

// Section anchors, kept stable so links like #/rules/freezes keep working when Fin renumbers.
const ANCHORS = [
  [/seed/i, 'seeding'], [/challenge rules|movement/i, 'challenges'], [/format|balls/i, 'format'], [/venue|fees/i, 'venue'],
  [/schedul/i, 'scheduling'], [/freez|injur/i, 'freezes'], [/external/i, 'external'], [/title shot/i, 'title-shot'],
  [/1-rank|restriction/i, 'one-rank'], [/govern|amend/i, 'governing'], [/sportsman/i, 'sportsmanship'],
];
const anchor = t => (ANCHORS.find(([re]) => re.test(t)) || [, t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')])[1];
// A bold line on its own is a sub-heading, except these, which are sections in their own right.
const TOP = /^(\d+\.|section \d+|the title shot|1-rank)/i;
// Short labels for the contents links, numbered as the doc numbers them.
const LABELS = {
  seeding: 'Seeding', challenges: 'Challenges', format: 'Format &amp; balls', venue: 'Venue &amp; fees', scheduling: 'Scheduling &amp; forfeits',
  freezes: 'Freezes &amp; injury', external: 'External matches', 'title-shot': 'Title Shot', 'one-rank': '1-rank tier', governing: 'Governing rules', sportsmanship: 'Sportsmanship',
};
const label = (title, id) => { const n = title.match(/^(\d+)\.\s/); return (n ? `${n[1]}. ` : '') + (LABELS[id] || esc(title)); };

const lines = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n').split('\n');
const out = [];
const toc = [];
let list = []; // open <ul> levels
let bankPending = false;
const pad = n => '    ' + '  '.repeat(n);
const closeLists = (to = 0) => { while (list.length > to) { out.push(pad(list.length) + (list.length > 1 ? '</ul></li>' : '</ul>')); list.pop(); } };
const h3 = t => {
  closeLists();
  const title = plain(t).replace(/^section\s+(\d+):\s*/i, '$1. ').replace(/^(\d+)\.\s*/, '$1. ');
  const id = anchor(title);
  toc.push(`<a href="#/rules/${id}">${label(title, id)}</a>`);
  out.push('', `      <h3 id="${id}">${inline(title)}</h3>`);
};

for (let i = 1; i < lines.length; i++) { // line 0 is the doc's title
  const raw = lines[i];
  if (!raw.trim() || /^\s*#+\s*$/.test(raw) || /<!--/.test(raw)) { if (!raw.trim() && !/^\s{2,}\*/.test(lines[i + 1] || '')) closeLists(); continue; }
  const bullet = raw.match(/^(\s*)\*\s+(.*)$/);
  const quote = raw.match(/^>\s*(.*)$/);
  if (/^#{2,4}\s/.test(raw)) { h3(raw.replace(/^#+\s*/, '')); continue; }
  if (bullet) {
    const level = Math.floor(bullet[1].length / 2) + 1;
    if (level > list.length) {
      while (list.length < level) {
        if (list.length) out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, '');
        out.push(pad(list.length + 1) + '<ul>'); list.push(level);
      }
    } else closeLists(level);
    out.push(pad(level + 1) + `<li>${inline(bullet[2])}</li>`);
    continue;
  }
  if (/^\s+\S/.test(raw) && list.length) { // a line continuing the last bullet
    if (/071855033|Claremont Tennis Club\*\*\s*$/.test(raw)) { bankPending = true; continue; }
    out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, ` ${inline(raw)}</li>`);
    continue;
  }
  if (bankPending) bankPending = false;
  if (quote) {
    closeLists();
    const q = quote[1];
    if (/^\*\*\d+\.\d+/.test(q.trim())) out.push(`      <h4>${inline(plain(q))}</h4>`);
    else if (q.trim()) out.push(`      <p>${inline(q)}</p>`);
    continue;
  }
  const boldOnly = raw.trim().match(/^\*\*([^*]+)\*\*\s*$/);
  if (boldOnly && TOP.test(plain(boldOnly[1]))) { h3(boldOnly[1]); continue; }
  closeLists();
  if (boldOnly) out.push(`      <h4>${inline(plain(boldOnly[1]))}:</h4>`);
  else out.push(`      <p>${inline(raw)}</p>`);
}
closeLists();
// The bank details go in the site's bank box, after the bullet that introduces them.
const html = out.join('\n').replace(/(with proof of payment sent to Fin:)<\/li>/, '$1${bank}</li>');
if (!html.includes('${bank}')) console.warn('Note: no bank details found, so no bank box.');

const block = `      <nav class="toc">\n        ${toc.join('')}\n      </nav>\n${html}\n`;
const pages = fs.readFileSync(PAGES, 'utf8');
const crlf = pages.includes('\r\n');
const p = pages.replace(/\r\n/g, '\n');
const begin = p.indexOf('      <!-- rules:begin -->\n'), end = p.indexOf('      <!-- rules:end -->');
if (begin < 0 || end < 0) throw new Error('rules:begin / rules:end markers not found in pages.js');
const next = p.slice(0, begin) + '      <!-- rules:begin -->\n' + block + p.slice(end);
fs.writeFileSync(PAGES, crlf ? next.replace(/\n/g, '\r\n') : next);
console.log(`Rules updated: ${toc.length} sections.`);
