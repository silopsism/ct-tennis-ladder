// Achievement badges. Which badges exist, and how each is earned, is secret: the rules live in secret/badges.js,
// which is never committed (the repo holds an encrypted copy, secret.enc; see tools/secret.js). Without the
// key the site runs with no secret badges at all. Nothing here names one.
//
// What the public site gets: for each player, only the badges they have earned. The full list is only on the
// owner's own page (#/badges, password BADGE_PAGE_KEY), never on the Director's admin page.
//
// The Ladder Director's own badges are the exception: he awards them in the sheet's "Badges" tab
// (Date, Player, Badge, Tier, Reason), so those are his to see.
const fs = require('fs');
const path = require('path');
const Module = require('module');
const Secret = require('./tools/secret.js');

const TIERS = ['club', 'challenger', 'masters', 'slam', 'special'];
const tierOf = v => {
  const s = String(v || '').toLowerCase();
  return /special|limited|occasion/.test(s) ? 'special' : /slam|grand|unique/.test(s) ? 'slam' : /master|hard|gold/.test(s) ? 'masters' : /challeng|medium|silver/.test(s) ? 'challenger' : /club|easy|bronze/.test(s) ? 'club' : '';
};
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The secret files: from secret/ when it's there (on the owner's computer), else unlocked from secret.enc.
// Returns { files, rules } or null (no secret badges).
function loadSecret(root, keyText) {
  let files = null;
  const dir = path.join(root, 'secret');
  if (fs.existsSync(path.join(dir, 'badges.js'))) files = Secret.readDir(dir);
  else if (keyText && fs.existsSync(path.join(root, 'secret.enc'))) files = Secret.unlock(fs.readFileSync(path.join(root, 'secret.enc'), 'utf8'), Secret.keyFrom(keyText));
  if (!files || !files['badges.js']) return null;
  const m = new Module(path.join(dir, 'badges.js'), module);
  m.filename = path.join(dir, 'badges.js');
  m.paths = Module._nodeModulePaths(root);
  m._compile(files['badges.js'].toString('utf8'), m.filename);
  return { files, rules: m.exports };
}

// The Director's Badges tab: { player, name, tier, reason, date } rows (the player resolved to an ID).
function finAwards(model, rows) {
  if (!rows || !rows.length) return [];
  const head = rows[0].map(h => String(h || '').toLowerCase().replace(/[^a-z]/g, ''));
  const col = (...names) => head.findIndex(h => names.includes(h));
  const ci = { date: col('date'), player: col('player'), badge: col('badge', 'award', 'name'), tier: col('tier', 'level'), reason: col('reason', 'for', 'notes', 'note') };
  if (ci.player < 0 || ci.badge < 0) return [];
  const byName = new Map();
  for (const p of model.players.values()) {
    for (const n of [p.id, p.name, `${p.first} ${p.last}`]) byName.set(String(n).toLowerCase().replace(/\s+/g, ' ').trim(), p.id);
  }
  const cell = (r, i) => i < 0 ? '' : String((r || [])[i] ?? '').trim();
  const out = [];
  rows.slice(1).forEach((r, i) => {
    const id = byName.get(cell(r, ci.player).toLowerCase().replace(/\s+/g, ' '));
    const name = cell(r, ci.badge);
    if (!name) return;
    if (!id) { model.warnings.push({ date: '', who: cell(r, ci.player), text: 'On the Badges tab, but that name isn’t a player (unknown player).', fix: 'Check the spelling.', where: `Badges row ${i + 2}` }); return; }
    const d = cell(r, ci.date).match(/^(\d{4})-(\d{2})-(\d{2})/);
    out.push({ player: id, name, tier: tierOf(cell(r, ci.tier)) || 'masters', reason: cell(r, ci.reason), date: d ? d[0] : '' });
  });
  return out;
}

// What a medal carries besides its tier (medal.js): a baton for one that passes on, a stand for one given out once
// ever, else a Grand Slam's star.
const topOf = b => b.kind === 'held' ? 'baton' : b.kind === 'once' ? 'once' : b.tier === 'slam' ? 'star' : undefined;

// Every player's badges: Map(playerId → [{ id, name, tier, how, date, top?, fin? }]), newest first.
//   secret: from loadSecret (or null)    ctx: what the rules need besides the model (photos, notes, today)
function compute(model, secret, finRows, ctx) {
  const byPlayer = new Map();
  const add = (id, b) => { if (!byPlayer.has(id)) byPlayer.set(id, []); byPlayer.get(id).push(b); };
  if (secret) {
    const cat = new Map(secret.rules.BADGES.map(b => [b.id, b]));
    let won;
    // Badges given by hand live with the rules, in secret/awards.json: [{ "player", "badge", "date" }].
    let manual = [];
    try { if (secret.files['awards.json']) manual = JSON.parse(secret.files['awards.json'].toString('utf8')); } catch (e) { console.error('Badges: awards.json:', e.message); }
    try { won = secret.rules.award(model, { ...ctx, manual }); } catch (e) { console.error('Badges:', e.message); won = new Map(); }
    for (const [id, list] of won) {
      for (const w of list) {
        const b = cat.get(w.id);
        if (!b || !model.players.has(id)) continue;
        // A badge whose tier grows (the award says which): its art in that tier's metal, if it has one (art/<id>-<tier>.svg).
        const tier = w.tier || b.tier, art = [`${b.id}-${tier}`, b.id].find(a => secret.files[`art/${a}.svg`]);
        add(id, { id: b.id, name: b.name, tier, how: w.how || b.how, date: w.date || '', top: topOf({ ...b, tier }), art });
      }
    }
  }
  for (const f of finAwards(model, finRows)) {
    add(f.player, { id: `fin-${slug(f.name)}`, name: f.name, tier: f.tier, how: f.reason, date: f.date, top: f.tier === 'slam' ? 'star' : undefined, fin: true });
  }
  // How many players hold each badge, shown with it ("3 players have this").
  const count = new Map();
  for (const list of byPlayer.values()) for (const b of new Set(list.map(b => b.id))) count.set(b, (count.get(b) || 0) + 1);
  for (const list of byPlayer.values()) {
    list.forEach(b => { b.holders = count.get(b.id); });
    list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier));
  }
  return byPlayer;
}

// The owner's page: every badge, earned or not, with who has it.
function catalogue(model, secret, byPlayer) {
  const holders = new Map();
  for (const [id, list] of byPlayer) {
    for (const b of list) {
      if (!holders.has(b.id)) holders.set(b.id, { id: b.id, name: b.name, tier: b.tier, how: b.how, top: b.top, fin: b.fin, art: b.art, holders: [] });
      holders.get(b.id).holders.push({ p: model.players.get(id).key, name: model.players.get(id).name, date: b.date });
    }
  }
  const list = secret ? secret.rules.BADGES.map(b => ({
    id: b.id, name: b.name, tier: b.tier, how: b.how, kind: b.kind || '', series: b.series || '', manual: b.kind === 'manual' || undefined,
    top: topOf(b),
    // the art itself, inline: this page is the owner's, so it shows art for badges nobody has earned yet too
    artSvg: secret.files[`art/${b.id}.svg`] ? secret.files[`art/${b.id}.svg`].toString('utf8') : undefined,
    holders: holders.has(b.id) ? holders.get(b.id).holders.sort((x, y) => (x.date || '').localeCompare(y.date || '')) : [],
  })) : [];
  const fin = [...holders.values()].filter(b => b.fin);
  return { secret: !!secret, badges: list, fin };
}

// Small notes the rules need that the sheet doesn't keep, in badge-notes.json next to the profiles (persistent
// storage): that a challenge was once rained off (its Status later changes to Played), and anything the secret
// rules look up from outside and want remembered (value / set, by key).
function notesStore(file) {
  let notes = { rain: [], data: {} };
  try { if (file) notes = { ...notes, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* none yet */ }
  const save = () => {
    if (!file) return;
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(notes)); fs.renameSync(tmp, file); } catch (e) { console.error('Badge notes:', e.message); }
  };
  return {
    get: () => notes,
    seeRain(ids) {
      const add = ids.filter(id => !notes.rain.includes(id));
      if (!add.length) return;
      notes.rain.push(...add);
      save();
    },
    value: k => notes.data[k],
    set(k, v) { notes.data[k] = v; save(); },
    // When each player first used each part of the site (uses[part][player id, lower case] = local time), kept
    // for good: only the first time is written.
    used(part, id, at) {
      const u = notes.uses || (notes.uses = {}), m = u[part] || (u[part] = {}), k = String(id).toLowerCase();
      if (!k || m[k]) return;
      m[k] = at;
      save();
    },
    // Forgets a player's first use of a part if it was on or before upTo (a day), so their next use is kept
    // instead. True if it forgot one.
    forget(part, id, upTo) {
      const m = (notes.uses || {})[part], k = String(id).toLowerCase();
      if (!m || !m[k] || String(m[k]).slice(0, 10) > upTo) return false;
      delete m[k];
      save();
      return true;
    },
    renameUses(from, to) {
      from = String(from).toLowerCase(); to = String(to).toLowerCase();
      let changed = false;
      for (const m of Object.values(notes.uses || {})) {
        if (from === to || !m[from]) continue;
        if (!m[to] || m[from] < m[to]) m[to] = m[from];
        delete m[from]; changed = true;
      }
      if (changed) save();
    },
  };
}

module.exports = { loadSecret, compute, catalogue, finAwards, notesStore, tierOf, TIERS };
