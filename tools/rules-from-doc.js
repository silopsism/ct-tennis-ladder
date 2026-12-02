// Writes the Ladder Director's rules doc ("Rules: Challengers Ladder", exported from Google Docs as Markdown)
// into pages.js, between the rules:begin and rules:end markers, as the site's built-in copy of the rules.
//   node tools/rules-from-doc.js <exported.md>        then check the diff and the page before deploying.
// The live site normally reads the doc itself (Re-read the rules, on the admin page's Updates tab), and only falls back
// to this copy when it can't. The conversion is in rules.js.
const fs = require('fs');
const path = require('path');
const { rulesFromMarkdown } = require('../rules.js');

const src = process.argv[2];
if (!src) { console.error('Usage: node tools/rules-from-doc.js <exported.md>'); process.exit(1); }
const PAGES = process.env.PAGES_OUT || path.join(__dirname, '..', 'pages.js');

const r = rulesFromMarkdown(fs.readFileSync(src, 'utf8'));
if (!r.bank) console.warn('Note: no bank details found, so no bank box.');
// Inside pages.js the rules sit in a template string: escape what would end it, and put the bank box in.
const block = r.html.replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/<!--bank-->/g, '${bank}');
const pages = fs.readFileSync(PAGES, 'utf8');
const crlf = pages.includes('\r\n');
const p = pages.replace(/\r\n/g, '\n');
const begin = p.indexOf('      <!-- rules:begin -->\n'), end = p.indexOf('      <!-- rules:end -->');
if (begin < 0 || end < 0) throw new Error('rules:begin / rules:end markers not found in pages.js');
const next = p.slice(0, begin) + '      <!-- rules:begin -->\n' + block + p.slice(end);
fs.writeFileSync(PAGES, crlf ? next.replace(/\n/g, '\r\n') : next);
console.log(`Rules updated: ${r.sections} sections.`);
