// node --test test/pages.test.js
const test = require('node:test');
const assert = require('node:assert');
global.window = {};
require('../pages.js');
const { fromSheet } = window.Pages;
const s = { director: 'Fin Manjoo', directorWhatsApp: '27820000000' };

test('the Director\'s sheet text becomes a laid-out page', () => {
  const lines = [
    'How the Ladder Works', '',
    'A short opening line.', '',
    'Climbing Up (Issuing a Challenge): see the full [Rules] for details.', '',
    'Setting Up a Match', '',
    '1. Contact Your Opponent', 'Reach out to them <directly>.', '',
    'Be sure to send through:', '',
    'Finalized date, time, and venue', '',
    'Claremont Members: book the court yourselves.', '',
    'Back to normal text after the list.', '',
    'Fin Manjoo', 'Challengers Ladder', '',
    '[Message Fin on WhatsApp to Apply]',
  ];
  const { title, body } = fromSheet('join', lines, s);
  assert.strictEqual(title, 'How the Ladder Works');
  assert.match(body, /<p class="lede">A short opening line\.<\/p>/);
  assert.match(body, /<b>Climbing Up \(Issuing a Challenge\):<\/b> see the full <a href="#\/rules">Rules<\/a>/);
  assert.match(body, /<h3>Setting Up a Match<\/h3>/);
  assert.match(body, /<h4 class="step"><span>1<\/span> Contact Your Opponent<\/h4>\n<p>Reach out to them &lt;directly&gt;\.<\/p>/);
  assert.match(body, /<p>Be sure to send through:<\/p>\n<ul>\n<li>Finalized date, time, and venue<\/li>\n<li><b>Claremont Members:<\/b> book the court yourselves\.<\/li>\n<\/ul>\n<p>Back to normal/);
  assert.match(body, /<p class="signoff">Fin Manjoo<br>Challengers Ladder<\/p>/);
  assert.match(body, /<a class="btn" href="https:\/\/wa\.me\/27820000000\?text=[^"]+"[^>]*>Message Fin on WhatsApp to Apply<\/a>/);
});

test('ordinary sentences with a colon or question mark are left alone', () => {
  const { body } = fromSheet('about', ['Title', '', 'To the professional players based in Cape Town: we want you here.', '', 'Believe you are a cut above? Show us.'], s);
  assert.doesNotMatch(body, /<b>/);
  assert.doesNotMatch(body, /<h3>/);
});
