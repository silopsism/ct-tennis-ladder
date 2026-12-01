// The rules assistant, with Google's API replaced by a stand-in.
const test = require('node:test');
const assert = require('node:assert');
const { makeAsker, rulesText, sectionsOf } = require('../ask.js');

const HTML = `<p class="lede">The official rules.</p><nav class="toc"><a href="#/rules/seeding">1. Seeding</a></nav>
  <h3 id="seeding">1. Seeding &amp; New Entrants</h3><ul><li><b>Initial:</b> seeded by the Director.</li></ul>
  <h3 id="scheduling">5. Scheduling</h3><p>Play within 10 days.<!--bank--></p><div class="contact-card">Fin</div>`;
const settings = { ladderName: 'Cape Town Challengers Ladder', director: 'Fin Manjoo' };

function stub(reply) {
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url, body: opts.body ? JSON.parse(opts.body) : null });
    if (url.endsWith('/models?pageSize=200')) {
      return { ok: true, status: 200, json: async () => ({ models: ['gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-3.9-flash-lite-preview', 'gemini-3.1-flash-lite-image', 'gemini-2.5-flash-lite'].map(n => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) }) };
    }
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) };
  };
  return calls;
}

test('the rules go to the model as plain text with their section tags', () => {
  const t = rulesText(HTML);
  assert.match(t, /## \[#seeding\] 1\. Seeding & New Entrants/);
  assert.match(t, /- Initial: seeded by the Director\./);
  assert.match(t, /bank details are shown on the Rules page/);
  assert.doesNotMatch(t, /toc|contact|Fin<|<\w/);
  assert.deepStrictEqual(sectionsOf(HTML).map(s => s.id), ['seeding', 'scheduling']);
});

test('the answer and its "but if" come back as one short answer', async () => {
  stub({ answer: 'No, only the approved brands.', butIf: 'If you both agree, you can still play with other balls.', covered: true, sections: ['scheduling'] });
  const r = await makeAsker({ key: 'k' }).ask({ question: 'Can I use other balls?', rulesHTML: HTML, settings, today: '2026-12-01' });
  assert.strictEqual(r.answer, 'No, only the approved brands. If you both agree, you can still play with other balls.');
  stub({ answer: 'Within 10 days.', butIf: '', covered: true, sections: [] });
  const r2 = await makeAsker({ key: 'k' }).ask({ question: 'How long?', rulesHTML: HTML, settings, today: '2026-12-01' });
  assert.strictEqual(r2.answer, 'Within 10 days.', 'no "but if": just the answer');
});

test('an answer: newest Flash-Lite model, only real sections linked, repeats answered from memory, a daily cap', async () => {
  const calls = stub({ answer: 'Within 10 days.', covered: true, sections: ['#scheduling', 'made-up'] });
  const a = makeAsker({ key: 'k', dailyLimit: 2 });
  const r = await a.ask({ question: 'How long do I have?', rulesHTML: HTML, settings, today: '2026-12-01' });
  assert.strictEqual(a.model(), 'gemini-3.1-flash-lite');
  assert.deepStrictEqual(r, { answer: 'Within 10 days.', covered: true, sections: [{ id: 'scheduling', title: '5. Scheduling' }] });
  assert.match(calls[1].body.systemInstruction.parts[0].text, /ONLY from the official rules/);
  assert.match(calls[1].body.systemInstruction.parts[0].text, /happens if the player does it anyway/, 'it is told to go past the headline rule');
  assert.ok(calls[1].body.generationConfig.responseSchema.required.includes('butIf'), 'and has to fill in the "but if"');
  await a.ask({ question: 'how long do I have?', rulesHTML: HTML, settings, today: '2026-12-01' }); // same question
  assert.strictEqual(calls.length, 2);
  await a.ask({ question: 'Another question', rulesHTML: HTML, settings, today: '2026-12-01' });
  await assert.rejects(a.ask({ question: 'A third one', rulesHTML: HTML, settings, today: '2026-12-01' }), e => e.status === 429);
  await a.ask({ question: 'A third one', rulesHTML: HTML, settings, today: '2026-12-02' }); // a new day
  await assert.rejects(a.ask({ question: 'x', rulesHTML: HTML, settings, today: '2026-12-02' }), e => e.status === 400);
});
