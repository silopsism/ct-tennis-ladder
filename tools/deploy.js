// Redeploy the ladder on Coolify and wait until it is live.
//
//   node tools/deploy.js
//
// A git push alone does not deploy: Coolify is on the home network, where GitHub
// can't reach it, so the redeploy has to be asked for. This asks, then follows the
// deployment until Coolify says it finished and the site answers /health.
//
// The Coolify address and token come from the shared C:\Code\.coolify.env (one level
// above this repo, never committed), which every repo that deploys to Coolify reads:
//   COOLIFY_URL=http://192.168.3.60:8000
//   COOLIFY_TOKEN=<api token>
// A .coolify.env in this repo (gitignored) is read afterwards and wins.
// The token is never printed.
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const APP_UUID = 'ktxqvy5xzdzqpkcbj632kn6a'; // ct-tennis-ladder in Coolify (not a secret)
const SITE = 'https://challengersladder.co.za';
const POLL_MS = 10000;
const TIMEOUT_MS = 10 * 60 * 1000;

const repo = path.join(__dirname, '..');
const files = [path.join(repo, '..', '.coolify.env'), path.join(repo, '.coolify.env')];
const cfg = { COOLIFY_APP_UUID: APP_UUID };
let found = false;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  found = true;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    cfg[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
}
if (!found) fail(`.coolify.env not found - expected the shared one at ${path.normalize(files[0])}`);
const missing = ['COOLIFY_URL', 'COOLIFY_TOKEN', 'COOLIFY_APP_UUID'].filter((k) => !cfg[k]);
if (missing.length) fail(`.coolify.env is missing ${missing.join(', ')}`);
const api = cfg.COOLIFY_URL.replace(/\/+$/, '') + '/api/v1';

function fail(msg) { console.error(msg); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, url) {
  const res = await fetch(api + url, {
    method,
    headers: { Authorization: `Bearer ${cfg.COOLIFY_TOKEN}`, Accept: 'application/json' },
  });
  const text = await res.text();
  if (!res.ok) fail(`Coolify ${method} ${url}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function git(cmd) {
  try { return execSync(`git ${cmd}`, { cwd: repo, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return ''; }
}

(async () => {
  // Coolify builds what is on GitHub, so say so if this PC has commits it hasn't got.
  git('fetch -q origin main');
  const ahead = git('rev-list --count origin/main..HEAD');
  if (ahead && ahead !== '0') console.log(`warning: ${ahead} local commit(s) not pushed - Coolify won't see them`);
  console.log(`deploying ${git('rev-parse --short origin/main') || 'origin/main'}  ${git('log -1 --format=%s origin/main')}`);

  const started = await call('POST', `/deploy?uuid=${cfg.COOLIFY_APP_UUID}`);
  const dep = (started.deployments || [])[0];
  if (!dep || !dep.deployment_uuid) fail(`unexpected reply: ${JSON.stringify(started).slice(0, 300)}`);
  console.log(`queued   deployment ${dep.deployment_uuid}`);

  const deadline = Date.now() + TIMEOUT_MS;
  let last = '';
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const d = await call('GET', `/deployments/${dep.deployment_uuid}`);
    if (d.status !== last) console.log(`status   ${d.status}`);
    last = d.status;
    if (d.status === 'finished') break;
    if (d.status === 'failed' || /cancel/.test(d.status)) fail(`deployment ${d.status} - see the logs in Coolify`);
  }
  if (last !== 'finished') fail('timed out waiting for Coolify - check the deployment there');

  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(`${SITE}/health`, { cache: 'no-store' });
      if (res.ok) { console.log(`live     ${SITE} answers /health`); return; }
    } catch { /* container still starting */ }
    await sleep(5000);
  }
  fail(`Coolify finished but ${SITE}/health isn't answering yet`);
})().catch((e) => fail(e.message));
