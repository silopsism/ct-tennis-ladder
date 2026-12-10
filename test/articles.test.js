'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// articles.js is a browser file (window.Articles): run it in a sandbox and check every article is well formed.
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'articles.js'), 'utf8'), box);
const arts = box.window.Articles;

test('every article has what the homepage needs', () => {
  assert.ok(Array.isArray(arts) && arts.length);
  const ids = new Set();
  for (const a of arts) {
    assert.ok(a.id && !ids.has(a.id), `id ${a.id} is missing or used twice`); ids.add(a.id);
    assert.match(a.date, /^\d{4}-\d\d-\d\d$/, `${a.id}: date`);
    assert.ok(a.title && a.kind, `${a.id}: title and kind`);
    assert.ok(Array.isArray(a.body) && a.body.length && a.body.every(p => typeof p === 'string' && p.trim()), `${a.id}: body paragraphs`);
    if (a.match) assert.match(a.match, /^\d{4}-\d\d-\d\d~[a-z0-9-]+~[a-z0-9-]+$/, `${a.id}: match is date~winner~loser`);
  }
});
