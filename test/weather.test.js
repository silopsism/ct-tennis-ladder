const test = require('node:test');
const assert = require('node:assert');
const Weather = require('../weather');

test('a venue on the map gets its own courts; no venue is Claremont; any other has no weather', () => {
  assert.strictEqual(Weather.place('constantia').name, 'Constantia');
  assert.strictEqual(Weather.place('Constantia').known, true);
  const other = Weather.place('My back garden');
  assert.strictEqual(other.name, 'My back garden');
  assert.strictEqual(other.known, false);
  assert.strictEqual(Weather.place('').name, 'Claremont');
  for (const v of ['George', 'George TC', 'george tennis club', 'George T.C., court 3']) assert.strictEqual(Weather.place(v).name, 'George', v);
  for (const v of ['Hartenbos', 'Hartenbosh Tennis Club', 'Hartenbosch TC, court 2']) assert.strictEqual(Weather.place(v).name, 'Hartenbos', v);
  for (const [v, at] of [['Glenhaven Tennis Club', 'Bellville'], ['Hermanus Sports Club', 'Hermanus'], ['De Rust TennisKlub', 'De Rust'], ['Van der Stel', 'Van der Stel'], ['Wesbank Tennis Club', 'Oudtshoorn']]) assert.strictEqual(Weather.place(v).name, at, v);
});

test('a venue that is not on the map asks for no weather', async () => {
  assert.deepStrictEqual(await Weather.hours('My back garden', () => assert.fail('asked')), {});
});

test("a match's weather is the hour it starts and the one after", () => {
  const day = [];
  day[17] = [26, 30, 'SE', 50, 0];
  day[18] = [24, 38, 'SE', 61, 10];
  assert.deepStrictEqual(Weather.slot(day, 17), { t: 25, w: 34, d: 'SE', g: 61, r: 10 });
  assert.strictEqual(Weather.slot(day, 18), null); // 19:00 isn't there
  assert.strictEqual(Weather.compass(135), 'SE');
  assert.strictEqual(Weather.compass(350), 'N');
});

test('hours() turns Open-Meteo into days of hours, and keeps them', async () => {
  let asked = 0;
  const fake = async () => { asked++; return { ok: true, json: async () => ({ hourly: { time: ['2026-12-12T17:00', '2026-12-12T18:00'], temperature_2m: [26.4, 24.2], wind_speed_10m: [30.1, 37.8], wind_direction_10m: [130, 140], wind_gusts_10m: [50, 61], precipitation_probability: [0, 10] } }) }; };
  const days = await Weather.hours('Bergvliet', fake);
  assert.deepStrictEqual(days['2026-12-12'][17], [26, 30, 'SE', 50, 0]);
  await Weather.hours('bergvliet', fake);
  assert.strictEqual(asked, 1);
});

test('a venue with its court number is still that club', () => {
  const { clubOf } = require('../ladder.js');
  for (const v of ['Meadowridge, court 2', 'Meadowridge court 2', 'Meadowridge (Court 2)', 'Meadowridge - ct 12', ' Meadowridge ']) assert.strictEqual(clubOf(v), 'Meadowridge', v);
  assert.strictEqual(clubOf('Kelvin Grove'), 'Kelvin Grove');
  assert.strictEqual(clubOf('Courtrai 2'), 'Courtrai 2');
  const at = require('../weather.js').place('meadowridge, court 2');
  assert.deepStrictEqual([at.name, at.known], ['Meadowridge', true]);
});
