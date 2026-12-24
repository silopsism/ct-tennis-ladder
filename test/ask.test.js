// The rules assistant, with Google's API replaced by a stand-in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeAsker, makeLog, rulesText, sectionsOf } = require('../ask.js');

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

// Google answering each question with the next of these: a status, an error to throw, or the reply's text.
function script(...replies) {
  let asked = 0;
  global.fetch = async url => {
    if (url.endsWith('/models?pageSize=200')) return { ok: true, status: 200, json: async () => ({ models: [{ name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'] }] }) };
    const r = replies[asked++];
    if (r instanceof Error) throw r;
    if (typeof r === 'number') return { ok: false, status: r, json: async () => ({ error: { message: `status ${r}` } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: r }] } }] }) };
  };
  return () => asked;
}
const good = JSON.stringify({ answer: 'Within 10 days.', butIf: '', covered: true, sections: ['scheduling'] });
const one = () => makeAsker({ key: 'k', pause: 1 }).ask({ question: 'How long?', rulesHTML: HTML, settings, today: '2026-12-01' });

test('Google busy, cut off or not answering: tried again, three goes at most', async () => {
  let n = script(503, '{"answer": "Within', good);
  assert.strictEqual((await one()).answer, 'Within 10 days.');
  assert.strictEqual(n(), 3);
  n = script(Object.assign(new Error('x'), { name: 'TimeoutError' }), good);
  assert.strictEqual((await one()).answer, 'Within 10 days.');
  n = script(500, 500, 500, good);
  await assert.rejects(one(), e => e.message === 'status 500' && !e.status);
  assert.strictEqual(n(), 3);
});

test('a used-up quota or a refused key is not tried again', async () => {
  let n = script(429, good);
  await assert.rejects(one(), e => e.status === 429 && e.busy);
  assert.strictEqual(n(), 1);
  n = script(403, good);
  await assert.rejects(one(), /status 403/);
  assert.strictEqual(n(), 1);
});

test('questions kept: whether each helped, only by its id and within a day; Done; a year; a restart', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-')), 'ask-log.json');
  let at = new Date('2026-12-24T10:00:00Z');
  let log = makeLog(file, { now: () => at });
  const id = log.add({ question: '  How  long? ', answer: 'Within 10 days.', covered: true, sections: [{ id: 'scheduling', title: '5. Scheduling' }] });
  const bad = log.add({ question: 'Late?', err: 'Google took too long' });
  assert.match(id, /^[0-9a-f]{24}$/);
  assert.strictEqual(log.feedback('nope', { help: 'yes' }), false);
  assert.strictEqual(log.feedback(id, { help: 'no', why: 'unclear' }), true);
  assert.strictEqual(log.feedback(id, { help: '<b>', why: 'constructor', wa: true }), true);
  log = makeLog(file, { now: () => at }); // a restart
  const [x, y] = log.all();
  assert.deepStrictEqual(x, { id, at: '2026-12-24T10:00:00.000Z', q: 'How long?', a: 'Within 10 days.', covered: true, sections: [{ id: 'scheduling', title: '5. Scheduling' }], help: 'no', why: 'unclear', wa: true });
  assert.deepStrictEqual(y, { id: bad, at: '2026-12-24T10:00:00.000Z', q: 'Late?', err: 'Google took too long' });
  log.feedback(id, { help: 'yes', why: 'wrong' });
  assert.strictEqual(log.all()[0].help, 'yes');
  assert.strictEqual(log.all()[0].why, undefined); // it helped: nothing was wrong
  assert.strictEqual(log.done([id, 'nope'], true), 1);
  assert.strictEqual(log.all()[0].done, true);
  log.done([id], false);
  assert.strictEqual(log.all()[0].done, undefined);
  assert.strictEqual(log.remove(['nope']), 0);
  assert.strictEqual(log.remove([bad]), 1);
  assert.deepStrictEqual(makeLog(file, { now: () => at }).all().map(i => i.id), [id]);
  at = new Date('2026-12-25T10:00:01Z');
  assert.strictEqual(log.feedback(id, { help: 'no' }), false);
  at = new Date('2027-12-25T10:00:00Z');
  log.add({ question: 'A new one', answer: 'Yes.', covered: false });
  assert.deepStrictEqual(log.all().map(i => i.q), ['A new one']);
});

test('a flood of questions in a day stops being kept', () => {
  const log = makeLog('', { now: () => new Date('2026-12-24T10:00:00Z') });
  for (let i = 0; i < 500; i++) log.add({ question: `q ${i}`, answer: 'a', covered: true });
  assert.strictEqual(log.add({ question: 'one more', answer: 'a', covered: true }), '');
  assert.strictEqual(log.all().length, 500);
});
