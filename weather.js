// The weather at a match: the forecast while it's being booked and before it's played, and what it was once it
// has been. From Open-Meteo (free, no key): only a venue's coordinates are sent, from venues.json; with no
// venue it's Claremont's, and a venue that isn't there has no weather (it could be anywhere).
//
// One request per venue gives every hour from 92 days back to 16 days ahead, kept for an hour. The forecast for a
// match is the hour it starts and the one after; so is what it was, from the same data once the day is past (the
// forecast models' own analysis of those hours, close to what was measured).
const fs = require('fs');
const path = require('path');
const { clubOf } = require('./ladder.js');

let COURTS = {};
try { COURTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'venues.json'), 'utf8')); } catch { /* none: Claremont only */ }
const HOME = 'Claremont', HOME_AT = { lat: -33.985732, lon: 18.462612 };

// The courts a venue name means: { name, lat, lon, known }. One that isn't on the map: { name (as typed), known: false }.
function place(venue) {
  const v = clubOf(venue).toLowerCase();
  const name = Object.keys(COURTS).find(k => k.toLowerCase() === v);
  if (name) return { name, lat: COURTS[name].lat, lon: COURTS[name].lon, known: true };
  if (v) return { name: String(venue).trim(), known: false };
  const home = COURTS[HOME] || HOME_AT;
  return { name: HOME, lat: home.lat, lon: home.lon, known: true };
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = deg => (typeof deg === 'number' ? COMPASS[Math.round(deg / 45) % 8] : '');
const round = v => (typeof v === 'number' ? Math.round(v) : null);

const KEEP_MS = 60 * 60 * 1000;
const cache = new Map(); // "lat,lon" → { at, days } or a promise while it's being fetched
// Every hour Open-Meteo has for a venue's courts: { '2026-12-12': [[temp °C, wind km/h, from (N…NW), gusts km/h,
// rain %] × 24], … }, Cape Town time. {} for a venue that isn't on the map.
async function hours(venue, fetchFn = fetch) {
  const at = place(venue);
  if (!at.known) return {};
  const key = `${at.lat},${at.lon}`, hit = cache.get(key);
  if (hit && hit.then) return hit;
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.days;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lon}`
    + '&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability'
    + '&past_days=92&forecast_days=16&timezone=Africa%2FJohannesburg';
  const job = (async () => {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`weather: HTTP ${res.status}`);
    const h = (await res.json()).hourly || {};
    const days = {};
    (h.time || []).forEach((t, i) => {
      const [d, hh] = t.split('T');
      (days[d] = days[d] || [])[+hh.slice(0, 2)] = [round(h.temperature_2m[i]), round(h.wind_speed_10m[i]), compass(h.wind_direction_10m[i]), round(h.wind_gusts_10m[i]), round(h.precipitation_probability[i])];
    });
    return days;
  })();
  cache.set(key, job);
  try { const days = await job; cache.set(key, { at: Date.now(), days }); return days; }
  catch (e) { if (hit && !hit.then) cache.set(key, hit); else cache.delete(key); throw e; }
}

// A match's weather: the hour it starts (0-23) and the one after, on a day from hours(). { t, w, d, g, r }
// (temperature and wind averaged, the wind's direction at the start, the strongest gust and the likeliest rain),
// or null when those hours aren't there.
function slot(day, hour) {
  const a = day && day[hour], b = day && day[hour + 1];
  if (!a || !b || a[0] == null || b[0] == null || a[1] == null || b[1] == null) return null;
  const max = (x, y) => (x == null && y == null ? null : Math.max(x ?? y, y ?? x));
  return { t: Math.round((a[0] + b[0]) / 2), w: Math.round((a[1] + b[1]) / 2), d: a[2], g: max(a[3], b[3]), r: max(a[4], b[4]) };
}

module.exports = { place, hours, slot, compass, COURTS };
