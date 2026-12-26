#!/usr/bin/env node
// SatisfyLoop server-side uploader.
//
// - One-time browser consent stores a refresh token locally.
// - Daily auth validation is done once at the start of the upload window.
// - One existing file from output/shorts is uploaded every 30 minutes (48/day).
// - uploadLimitExceeded / quota stops cleanly and preserves pending slots.
//
// Setup:  npm run server-upload -- login
// Run:    npm run server-upload -- run

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, '.server-upload');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const TOKEN_PATH = path.join(DATA_DIR, 'tokens.json');
const STATE_PATH = path.join(DATA_DIR, 'state.json');
const LOG_PATH = path.join(DATA_DIR, 'daemon.log');
const CONTENT_QUEUE_PATH = path.join(DATA_DIR, 'content-queue.jsonl');
const VIDEOS_DIR = path.join(ROOT, 'output', 'shorts');

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const YT_API = 'https://www.googleapis.com/youtube/v3';
const YT_UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos';
const DEFAULT_CLIENT_ID =
  '880883465751-4g960mkaregicaaccoujb614harvkhle.apps.googleusercontent.com';

const DEFAULT_CONFIG = Object.freeze({
  clientId: DEFAULT_CLIENT_ID,
  clientSecret: '',
  oauthClientType: 'web', // 'web' uses client_secret; 'installed' omits it.
  redirectUri: 'http://127.0.0.1:4179/callback',
  oauthPort: 4179,
  scope: 'https://www.googleapis.com/auth/youtube',
  privacyStatus: 'public',
  madeForKids: false,
  categoryId: '24',
  startAt: '06:00',
  intervalMinutes: 30,
  dailyTarget: 48,
  allowRepeats: true,
  allowUnknownMedia: true,
  maxRetries: 3,
  retryDelayMs: 5000,
  requestTimeoutMs: 1800000,
});

const EBML_MASTER = new Set([
  0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0,
]);

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function localClock(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts
    .map((p) => (typeof p === 'string' ? p : JSON.stringify(p)))
    .join(' ')}`;
  console.log(line);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_PATH, `${line}\n`);
  } catch {}
}

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(file, 0o600);
    } catch {}
  }
}

function parseFlags(argv) {
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      flags._.push(arg);
      continue;
    }
    const raw = arg.slice(2);
    const eq = raw.indexOf('=');
    const key = eq >= 0 ? raw.slice(0, eq) : raw;
    let value = eq >= 0 ? raw.slice(eq + 1) : true;
    if (eq < 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      value = argv[i + 1];
      i++;
    }
    flags[key] = value;
  }
  return flags;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function extractReason(text = '') {
  if (!text) return '';
  try {
    const obj = typeof text === 'string' ? JSON.parse(text) : text;
    return obj?.error?.errors?.[0]?.reason || obj?.error?.status || obj?.reason || '';
  } catch {
    const match = String(text).match(/"reason"\s*:\s*"([^"]+)"/);
    return match?.[1] || '';
  }
}

function youtubeError(status, text) {
  const err = new Error(`YouTube API failed (${status}): ${text}`);
  err.status = status;
  err.body = text;
  err.reason = extractReason(text);
  return err;
}

function isStopError(err) {
  const reason = `${err?.reason || ''} ${err?.body || ''} ${err?.message || ''}`;
  return (
    err?.reason === 'uploadLimitExceeded' ||
    /uploadLimitExceeded|quotaExceeded|rateLimitExceeded|dailyLimitExceeded|invalidGrant|invalidCredentials/i.test(
      reason,
    ) ||
    err?.status === 401 ||
    err?.status === 403
  );
}

function isPermanentError(err) {
  const status = Number(err?.status);
  return Number.isFinite(status) && status >= 400 && status < 500;
}

// ---------------------------------------------------------------------------
// Config, tokens, state
// ---------------------------------------------------------------------------

function loadConfig() {
  const stored = readJson(CONFIG_PATH, {});
  const cfg = { ...DEFAULT_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) };
  const env = {
    clientId: process.env.YOUTUBE_CLIENT_ID,
    clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
    redirectUri: process.env.YOUTUBE_REDIRECT_URI,
  };
  for (const [key, value] of Object.entries(env)) {
    if (value) cfg[key] = value;
  }
  cfg.oauthPort = Number(cfg.oauthPort) || 4179;
  cfg.intervalMinutes = Number(cfg.intervalMinutes) || 30;
  cfg.dailyTarget = Number(cfg.dailyTarget) || 48;
  cfg.maxRetries = Number(cfg.maxRetries) || 3;
  cfg.retryDelayMs = Number(cfg.retryDelayMs) || 5000;
  cfg.requestTimeoutMs = Number(cfg.requestTimeoutMs) || 1800000;
  cfg.madeForKids = !!cfg.madeForKids;
  cfg.allowRepeats = cfg.allowRepeats !== false;
  cfg.allowUnknownMedia = cfg.allowUnknownMedia !== false;
  return cfg;
}

function saveConfig(cfg) {
  writeJson(CONFIG_PATH, cfg);
}

function loadTokens() {
  return readJson(TOKEN_PATH, null);
}

function saveTokens(tokens) {
  writeJson(TOKEN_PATH, tokens);
}

function freshState() {
  return {
    version: 1,
    dayKey: '',
    lastSlotKey: 0,
    attemptedSlotsToday: 0,
    uploadedCountToday: 0,
    tokenValidatedDayKey: '',
    uploaded: [],
    failures: [],
    skippedFiles: [],
    stoppedReason: '',
    stoppedAt: '',
  };
}

function loadState() {
  const stored = readJson(STATE_PATH, {});
  const base = freshState();
  const state = { ...base, ...(stored && typeof stored === 'object' ? stored : {}) };
  for (const key of ['uploaded', 'failures', 'skippedFiles']) {
    state[key] = Array.isArray(state[key]) ? state[key] : [];
  }
  for (const key of ['lastSlotKey', 'attemptedSlotsToday', 'uploadedCountToday']) {
    state[key] = Number(state[key]) || 0;
  }
  return state;
}

function saveState(state) {
  state.uploaded = (state.uploaded || []).slice(-1000);
  state.failures = (state.failures || []).slice(-300);
  writeJson(STATE_PATH, state);
}

async function prompt(label, defaultValue = '') {
  if (!process.stdin.isTTY) {
    throw new Error(
      `Interactive input required (${label}). Pass it via a flag or environment variable instead.`,
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const suffix = defaultValue ? ` [${defaultValue}]` : '';
    const answer = await rl.question(`${label}${suffix}: `);
    return String(answer || '').trim() || defaultValue;
  } finally {
    rl.close();
  }
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      // `start` treats unquoted & as a command separator, which truncates OAuth URLs.
      const child = spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {}
}

function parseStartAt(value) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error(`Invalid startAt "${value}". Use HH:MM, for example 06:00.`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid startAt "${value}". Use HH:MM between 00:00 and 23:59.`);
  }
  return { hour, minute };
}

function validateSchedule(cfg) {
  parseStartAt(cfg.startAt);
  if (cfg.intervalMinutes < 1) throw new Error('intervalMinutes must be at least 1.');
  if (cfg.dailyTarget < 1) throw new Error('dailyTarget must be at least 1.');
  if (cfg.intervalMinutes * cfg.dailyTarget > 1440) {
    throw new Error(
      `intervalMinutes (${cfg.intervalMinutes}) x dailyTarget (${cfg.dailyTarget}) exceeds 24 hours.`,
    );
  }
}

function startToday(now, cfg) {
  const { hour, minute } = parseStartAt(cfg.startAt);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
}

function nextDay(date) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + 1);
  return copy;
}

function windowFor(now, cfg) {
  const today = startToday(now, cfg);
  const start = now < today ? new Date(today.getTime() - 86400000) : today;
  return { start, dayKey: localDateKey(start) };
}

function nextWindowStart(now, cfg) {
  const today = startToday(now, cfg);
  return now < today ? today : nextDay(today);
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

function effectiveState(state, win) {
  return state.dayKey === win.dayKey ? state : freshState();
}

function nextSlots(now, state, cfg, count) {
  validateSchedule(cfg);
  const win = windowFor(now, cfg);
  const eff = effectiveState(state, win);
  const elapsed = Math.max(0, now.getTime() - win.start.getTime());
  const slotNow = Math.floor(elapsed / (cfg.intervalMinutes * 60000)) + 1;
  let slot = Math.max((eff.lastSlotKey || 0) + 1, slotNow);
  const slots = [];
  while (slots.length < count && slot <= cfg.dailyTarget) {
    slots.push({ slot, at: addMinutes(win.start, (slot - 1) * cfg.intervalMinutes) });
    slot++;
  }
  return { win, slots };
}

// ---------------------------------------------------------------------------
// OAuth + YouTube auth
// ---------------------------------------------------------------------------

async function postToken(params, cfg) {
  const form = new URLSearchParams(params);
  if (cfg.oauthClientType === 'web' && cfg.clientSecret) {
    form.set('client_secret', cfg.clientSecret);
  }
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    const err = new Error(`Token request failed (${res.status}): ${text}`);
    err.status = res.status;
    err.body = text;
    err.reason = extractReason(text);
    throw err;
  }
  return json;
}

async function exchangeCode(code, cfg) {
  return postToken(
    {
      code,
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code',
    },
    cfg,
  );
}

async function refreshAccessToken(cfg, force = false) {
  const tokens = loadTokens();
  const hasValidAccessToken =
    !!tokens?.access_token && Number(tokens.expiry) > Date.now() + 60000;
  if (hasValidAccessToken && (!force || !tokens?.refresh_token)) {
    // A browser-exported access token works until it expires; only a refresh
    // token can survive past that, but live research/uploads can continue now.
    return tokens.access_token;
  }
  if (!tokens?.refresh_token) {
    throw new Error('Not connected. Run: npm run server-upload -- login');
  }
  const json = await postToken(
    {
      client_id: cfg.clientId,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    },
    cfg,
  );
  const next = {
    ...tokens,
    access_token: json.access_token || tokens.access_token,
    expiry: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    scope: json.scope || tokens.scope || cfg.scope,
    refreshedAt: new Date().toISOString(),
  };
  if (json.refresh_token) next.refresh_token = json.refresh_token;
  if (!next.access_token) throw new Error('Token refresh returned no access token.');
  saveTokens(next);
  return next.access_token;
}

async function validateAccessToken(token, cfg) {
  const res = await fetch(`${YT_API}/channels?part=snippet&mine=true`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (res.ok) {
    try {
      const data = JSON.parse(text || '{}');
      return data.items?.[0]?.snippet?.title || 'YouTube account';
    } catch {
      return 'YouTube account';
    }
  }
  const reason = extractReason(text);
  if (/insufficient|forbidden|permission|scope/i.test(`${reason} ${text}`)) {
    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(30000) },
    );
    if (infoRes.ok) return 'token accepted (channel lookup needs a broader scope)';
  }
  throw youtubeError(res.status, text);
}

async function dailyValidate(cfg, state) {
  const token = await refreshAccessToken(cfg, true);
  const channel = await validateAccessToken(token, cfg);
  state.tokenValidatedDayKey = state.dayKey;
  saveState(state);
  log(`Daily auth validated for ${channel}`);
  return token;
}

function waitForOAuthCode(port, callbackPath, expectedState) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try {
        server.close();
      } catch {}
      fn(value);
    };
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const error = url.searchParams.get('error');
      const description = url.searchParams.get('error_description') || error || '';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (!error && code && state === expectedState) {
        res.end(
          '<h1>Connected</h1><p>You can close this tab. The uploader will continue in the terminal.</p>',
        );
        finish(resolve, code);
      } else {
        res.end(`<h1>Connection failed</h1><p>${description || 'Invalid OAuth response.'}</p>`);
        finish(reject, new Error(description || 'Invalid OAuth response.'));
      }
    });
    server.on('error', (err) => finish(reject, err));
    server.listen(port, '127.0.0.1');
  });
}

async function loginCommand(cfg, flags) {
  let clientId = flags['client-id'] || cfg.clientId;
  let clientSecret = flags['client-secret'];
  if (clientSecret === undefined || clientSecret === true) clientSecret = cfg.clientSecret;
  if (!clientId) clientId = await prompt('Google OAuth client ID');
  if (flags.installed) cfg.oauthClientType = 'installed';
  if (flags.web) cfg.oauthClientType = 'web';
  if (cfg.oauthClientType === 'web' && !clientSecret) {
    clientSecret = await prompt('Google OAuth client secret (web client)');
  }
  const redirectUri = flags['redirect-uri'] || cfg.redirectUri;
  let port = Number(flags.port || cfg.oauthPort || 4179);
  try {
    port = Number(new URL(redirectUri).port) || port;
  } catch {
    throw new Error(`Invalid redirectUri: ${redirectUri}`);
  }
  const callbackPath = new URL(redirectUri).pathname || '/callback';
  const nextCfg = {
    ...cfg,
    clientId,
    clientSecret: clientSecret || '',
    redirectUri,
    oauthPort: port,
    oauthClientType: cfg.oauthClientType,
  };
  saveConfig(nextCfg);

  const state = crypto.randomBytes(18).toString('hex');
  const authUrl = new URL(AUTH_ENDPOINT);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', cfg.scope);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);

  console.log('\nSatisfyLoop server-side YouTube login');
  console.log('--------------------------------------');
  if (cfg.oauthClientType === 'web') {
    console.log(`Web client: add this exact redirect URI in Google Cloud if needed:`);
    console.log(`  ${redirectUri}`);
  } else {
    console.log('Installed-app client: the loopback redirect is allowed automatically.');
  }
  console.log('A browser will open. Approve YouTube access, then return here.\n');
  console.log(authUrl.toString());

  const codePromise = waitForOAuthCode(port, callbackPath, state);
  openBrowser(authUrl.toString());
  const code = await withTimeout(
    codePromise,
    5 * 60 * 1000,
    'OAuth login timed out after 5 minutes.',
  );
  const tokens = await exchangeCode(code, nextCfg);
  if (!tokens.refresh_token) {
    throw new Error(
      'No refresh token was returned. Revoke the app in your Google account, then run login again.',
    );
  }
  saveTokens({
    refresh_token: tokens.refresh_token,
    access_token: tokens.access_token || '',
    expiry: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
    scope: tokens.scope || cfg.scope,
    obtainedAt: new Date().toISOString(),
  });
  const channel = await validateAccessToken(
    tokens.access_token || (await refreshAccessToken(nextCfg)),
    nextCfg,
  );
  console.log(`\nConnected: ${channel}`);
  console.log('Refresh token saved locally. The daemon no longer needs browser logins.');
}

// ---------------------------------------------------------------------------
// Best-effort media probe (WebM + MP4), so bad files are skipped before upload
// ---------------------------------------------------------------------------

function readVint(buf, offset, keepMarker = false) {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  let length = 1;
  while (length < 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (offset + length > buf.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + buf[offset + i];
  return { value, length };
}

function readUintBe(buf, start, length) {
  if (length <= 0 || start < 0 || start + length > buf.length) return null;
  if (length <= 6) return buf.readUIntBE(start, length);
  if (length === 8) return Number(buf.readBigUInt64BE(start));
  let value = 0;
  for (let i = 0; i < length; i++) value = value * 256 + buf[start + i];
  return value;
}

function parseEbml(buf, start, end, visit, depth = 0) {
  if (depth > 8) return;
  let offset = start;
  while (offset + 2 <= end) {
    const id = readVint(buf, offset, true);
    if (!id) break;
    const size = readVint(buf, offset + id.length, false);
    if (!size) break;
    const dataStart = offset + id.length + size.length;
    if (dataStart > end) break;
    let dataEnd = dataStart + size.value;
    if (!Number.isFinite(dataEnd) || dataEnd > end) dataEnd = end;
    if (dataEnd < dataStart) break;
    visit(id.value, dataStart, dataEnd);
    if (EBML_MASTER.has(id.value)) {
      parseEbml(buf, dataStart, dataEnd, visit, depth + 1);
    }
    offset = dataEnd;
  }
}

function probeWebm(buf) {
  const found = { timecodeScale: 1000000, duration: null, width: null, height: null };
  parseEbml(buf, 0, buf.length, (id, start, end) => {
    const len = end - start;
    if (id === 0x2ad7b1 && len > 0) {
      found.timecodeScale = readUintBe(buf, start, len) || 1000000;
    } else if (id === 0x4489 && (len === 4 || len === 8)) {
      found.duration = len === 4 ? buf.readFloatBE(start) : buf.readDoubleBE(start);
    } else if (id === 0xb0 && len > 0) {
      found.width = readUintBe(buf, start, len);
    } else if (id === 0xba && len > 0) {
      found.height = readUintBe(buf, start, len);
    }
  });
  return {
    durationMs: Number.isFinite(found.duration) && found.duration > 0
      ? (found.duration * found.timecodeScale) / 1e6
      : null,
    width: found.width || null,
    height: found.height || null,
  };
}

function parseBoxes(buf, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    let type = buf.toString('latin1', offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = Number(buf.readBigUInt64BE(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({ type, start: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function findBox(boxes, type) {
  return boxes.find((box) => box.type === type) || null;
}

function probeMp4(buf) {
  const top = parseBoxes(buf, 0, buf.length);
  const moov = findBox(top, 'moov');
  if (!moov) return { durationMs: null, width: null, height: null };
  const moovBoxes = parseBoxes(buf, moov.start, moov.end);
  const mvhd = findBox(moovBoxes, 'mvhd');
  let durationMs = null;
  if (mvhd) {
    const version = buf[mvhd.start];
    let timescale;
    let duration;
    if (version === 1) {
      timescale = buf.readUInt32BE(mvhd.start + 20);
      duration = Number(buf.readBigUInt64BE(mvhd.start + 24));
    } else {
      timescale = buf.readUInt32BE(mvhd.start + 12);
      duration = buf.readUInt32BE(mvhd.start + 16);
    }
    if (timescale > 0 && duration > 0) durationMs = (duration / timescale) * 1000;
  }

  let width = null;
  let height = null;
  let fallback = null;
  const traks = moovBoxes.filter((box) => box.type === 'trak');
  for (const trak of traks) {
    const trakBoxes = parseBoxes(buf, trak.start, trak.end);
    const mdia = findBox(trakBoxes, 'mdia');
    const tkhd = findBox(trakBoxes, 'tkhd');
    if (!tkhd) continue;
    const version = buf[tkhd.start];
    const widthOffset = version === 1 ? 88 : 76;
    const heightOffset = version === 1 ? 92 : 80;
    const w = buf.readUInt32BE(tkhd.start + widthOffset) / 65536;
    const h = buf.readUInt32BE(tkhd.start + heightOffset) / 65536;
    if (w > 0 && h > 0 && !fallback) fallback = { width: w, height: h };
    let handler = '';
    if (mdia) {
      const mdiaBoxes = parseBoxes(buf, mdia.start, mdia.end);
      const hdlr = findBox(mdiaBoxes, 'hdlr');
      if (hdlr && hdlr.start + 12 <= hdlr.end) {
        handler = buf.toString('latin1', hdlr.start + 8, hdlr.start + 12);
      }
    }
    if (handler === 'vide') {
      width = w;
      height = h;
      break;
    }
  }
  if (!width && fallback) {
    width = fallback.width;
    height = fallback.height;
  }
  return { durationMs, width, height };
}

function probeMedia(file) {
  const stat = fs.statSync(file);
  if (stat.size > 200 * 1024 * 1024) return {};
  const buf = fs.readFileSync(file);
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return probeWebm(buf);
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') return probeMp4(buf);
  return {};
}

function checkMedia(file, cfg) {
  let info = {};
  try {
    info = probeMedia(file);
  } catch (err) {
    info = { probeError: err.message };
  }
  const problems = [];
  if (Number.isFinite(info.durationMs) && info.durationMs > 180000) {
    problems.push(`duration ${(info.durationMs / 1000).toFixed(1)}s exceeds 3 minutes`);
  }
  if (Number.isFinite(info.width) && Number.isFinite(info.height)) {
    if (info.width >= info.height) {
      problems.push(`not vertical (${Math.round(info.width)}x${Math.round(info.height)})`);
    }
  } else if (!cfg.allowUnknownMedia) {
    problems.push('dimensions could not be read');
  }
  if (!Number.isFinite(info.durationMs) && !cfg.allowUnknownMedia) {
    problems.push('duration could not be read');
  }
  return { ok: problems.length === 0, problems, info };
}

// ---------------------------------------------------------------------------
// Candidates + metadata
// ---------------------------------------------------------------------------

function listCandidates() {
  if (!fs.existsSync(VIDEOS_DIR)) return [];
  return fs
    .readdirSync(VIDEOS_DIR)
    .filter((name) => /\.(webm|mp4)$/i.test(name))
    .map((name) => path.join(VIDEOS_DIR, name))
    .filter((file) => {
      try {
        return fs.statSync(file).size > 0;
      } catch {
        return false;
      }
    })
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
}

function pickNextFile(state, cfg, depth = 0) {
  const candidates = listCandidates();
  if (!candidates.length) {
    throw new Error(`No non-empty .webm/.mp4 files found in ${VIDEOS_DIR}`);
  }
  const skipped = new Set(state.skippedFiles || []);
  const pool = candidates.filter((file) => !skipped.has(path.basename(file)));
  if (!pool.length) throw new Error('Every candidate video has been marked as skipped.');

  const uploadedKeys = new Set(
    (state.uploaded || []).map((item) => item.fileKey || path.basename(item.file || '')),
  );
  const fresh = pool.filter((file) => !uploadedKeys.has(path.basename(file)));
  let file;
  let cycle = 0;
  if (fresh.length) {
    file = fresh[0];
  } else if (cfg.allowRepeats) {
    const total = (state.uploaded || []).length;
    file = pool[total % pool.length];
    cycle = Math.floor(total / pool.length);
  } else {
    throw new Error('All candidate videos have been uploaded and repeats are disabled.');
  }

  const check = checkMedia(file, cfg);
  if (!check.ok) {
    state.skippedFiles.push(path.basename(file));
    saveState(state);
    log(`Skipping ${path.basename(file)}: ${check.problems.join('; ')}`);
    if (depth >= candidates.length) throw new Error('No uploadable candidate video remains.');
    return pickNextFile(state, cfg, depth + 1);
  }
  return { file, cycle, check };
}

function humanizeFile(file) {
  const ext = path.extname(file);
  let base = path.basename(file, ext);
  base = base.replace(/^satisfyloop[-_]/i, '');
  let suffix = '';
  const seedMatch = base.match(/[-_](\d{2,4})-([a-z0-9]+)$/i);
  if (seedMatch) {
    suffix = ` — Short #${seedMatch[1]}`;
    base = base.slice(0, seedMatch.index);
  }
  base = base.replace(/-animation-|_animation_/gi, ' — ');
  base = base.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  base = base.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  base = base.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  const parts = base.split(' — ').map((part) => part.trim());
  if (parts.length === 2) {
    const first = parts[0].toLowerCase();
    const second = parts[1].toLowerCase();
    if (second === first) {
      base = parts[0];
    } else if (second.startsWith(first)) {
      base = `${parts[0]} — ${parts[1].slice(first.length).trim()}`;
    }
  }
  return { subject: base || 'Satisfying Loop', suffix };
}

function metadataFor(file, cycle = 0, uploadNumber = 1) {
  const { subject, suffix } = humanizeFile(file);
  const take = cycle > 0 ? ` · Take ${cycle + 1}` : '';
  const core = `${subject}${suffix}${take}`;
  const tail = ' | Oddly Satisfying #Shorts';
  const title =
    core.length + tail.length <= 100
      ? `${core}${tail}`
      : `${core.slice(0, Math.max(1, 100 - tail.length)).trimEnd()}${tail}`;
  const description = [
    `${subject}${suffix} — a vertical procedural animation rendered live from code.`,
    '',
    `Upload ${uploadNumber}${take} · 1080x1920 · 60 fps · vertical Short`,
    `Source: ${path.basename(file)}`,
    '',
    'No AI-generated video and no copyrighted audio. Motion is deterministic by seed; sound is synthesized in the browser.',
    '',
    '#Shorts #OddlySatisfying #Satisfying #ASMR #ProceduralAnimation',
  ]
    .join('\n')
    .slice(0, 5000);
  const words = [
    ...new Set(subject.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2)),
  ].slice(0, 12);
  const tags = [
    ...words,
    'oddly satisfying',
    'satisfying animation',
    'procedural animation',
    'youtube shorts',
    'no ai video',
    'web audio',
    'satisfying loop',
    'asmr',
  ].slice(0, 60);
  return { title, description, tags };
}

function loadContentQueue() {
  if (!fs.existsSync(CONTENT_QUEUE_PATH)) return [];
  return fs
    .readFileSync(CONTENT_QUEUE_PATH, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function queuedEntryFor(file) {
  const key = path.basename(file);
  return (
    loadContentQueue().find((entry) => {
      if (entry.status === 'uploaded' || entry.status === 'skipped') return false;
      const names = [
        entry.expectedFile,
        entry.videoFile,
        entry.settings?.expectedFile,
        entry.settings?.videoFile,
      ].filter(Boolean);
      return names.some((name) => path.basename(String(name)) === key);
    }) || null
  );
}

function metadataFromQueue(entry, fallback) {
  const meta = entry?.metadata?.final || entry?.metadata || {};
  return {
    title: String(meta.title || fallback.title).slice(0, 100),
    description: String(meta.description || fallback.description).slice(0, 5000),
    tags: Array.isArray(meta.tags) && meta.tags.length ? meta.tags.slice(0, 60) : fallback.tags,
  };
}

function markQueueUploaded(id, videoId) {
  if (!id || !fs.existsSync(CONTENT_QUEUE_PATH)) return;
  const lines = loadContentQueue().map((entry) => {
    if (entry.id !== id) return entry;
    return { ...entry, status: 'uploaded', videoId, uploadedAt: new Date().toISOString() };
  });
  fs.writeFileSync(CONTENT_QUEUE_PATH, `${lines.map((entry) => JSON.stringify(entry)).join('\n')}\n`);
}

// ---------------------------------------------------------------------------
// YouTube resumable upload
// ---------------------------------------------------------------------------

async function uploadVideoOnce(cfg, token, file, metadata) {
  const stat = fs.statSync(file);
  if (!stat.size) throw new Error(`Refusing to upload empty file: ${file}`);
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.mp4' ? 'video/mp4' : 'video/webm';
  const body = {
    snippet: {
      title: String(metadata.title).slice(0, 100),
      description: String(metadata.description).slice(0, 5000),
      tags: (metadata.tags || []).slice(0, 60),
      categoryId: String(cfg.categoryId || '24'),
    },
    status: {
      privacyStatus: cfg.privacyStatus || 'public',
      selfDeclaredMadeForKids: !!cfg.madeForKids,
    },
  };

  const init = await fetch(
    `${YT_UPLOAD}?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(stat.size),
        'X-Upload-Content-Type': mime,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    },
  );
  const initText = await init.text();
  if (!init.ok) throw youtubeError(init.status, initText);
  const uploadUrl = init.headers.get('location');
  if (!uploadUrl) throw new Error('YouTube did not return a resumable upload URL.');

  const bytes = fs.readFileSync(file);
  const upload = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': mime,
    },
    body: bytes,
    signal: AbortSignal.timeout(cfg.requestTimeoutMs),
  });
  const text = await upload.text();
  if (!upload.ok) throw youtubeError(upload.status, text);
  let result = {};
  try {
    result = text ? JSON.parse(text) : {};
  } catch {}
  if (!result.id) throw new Error(`YouTube upload returned no video id: ${text.slice(0, 300)}`);
  return result;
}

async function uploadVideo(cfg, file, metadata) {
  const retries = Math.max(1, Number(cfg.maxRetries) || 1);
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const token = await refreshAccessToken(cfg);
      return await uploadVideoOnce(cfg, token, file, metadata);
    } catch (err) {
      lastError = err;
      if (isStopError(err) || (isPermanentError(err) && !isStopError(err))) throw err;
      if (attempt >= retries) throw err;
      const wait = cfg.retryDelayMs * attempt;
      log(`Upload attempt ${attempt} failed (${err.message}); retrying in ${wait / 1000}s.`);
      await delay(wait);
    }
  }
  throw lastError || new Error('Upload failed.');
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function helpCommand() {
  console.log(`SatisfyLoop server-side Shorts uploader

Usage:
  npm run server-upload -- help
  npm run server-upload -- login                 One-time browser consent (refresh token)
  npm run server-upload -- check                 Validate saved auth once
  npm run server-upload -- status                Show schedule/state/next slots
  npm run server-upload -- dry-run [--slots 8]   Preview upcoming uploads (no network)
  npm run server-upload -- probe [file]          Inspect a file's duration/dimensions + title
  npm run server-upload -- upload-one            Upload one file now (test)
  npm run server-upload -- run                   Run continuously: 48 slots, 1 per 30 min
  npm run server-upload -- run --resume-limit    Retry after a quota/limit stop
  npm run server-upload -- reset-state --yes     Clear counters/history (keeps auth)
  npm run server-upload -- install-task          Register Windows logon task (optional)

Files (all local and gitignored):
  ${DATA_DIR}
    config.json  OAuth + schedule settings
    tokens.json  refresh token / access token
    state.json   slot counters + upload history
    daemon.log   append-only log

Environment overrides:
  YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REDIRECT_URI
`);
}

async function checkCommand(cfg, flags) {
  const token = await refreshAccessToken(cfg, !!flags.refresh);
  const channel = await validateAccessToken(token, cfg);
  console.log(`Auth OK: ${channel}`);
  const tokens = loadTokens();
  console.log(`Access token expires: ${new Date(tokens.expiry).toLocaleString()}`);
}

function statusCommand(cfg) {
  const state = loadState();
  const tokens = loadTokens();
  console.log('SatisfyLoop server uploader status');
  console.log(`  Config:        ${CONFIG_PATH}`);
  console.log(`  Client ID:     ${cfg.clientId}`);
  console.log(`  Client secret: ${cfg.clientSecret ? 'set' : 'not set'}`);
  console.log(`  Client type:   ${cfg.oauthClientType}`);
  console.log(`  Redirect URI:  ${cfg.redirectUri}`);
  console.log(`  Refresh token: ${tokens?.refresh_token ? 'set' : 'MISSING (run login)'}`);
  if (tokens?.expiry) {
    console.log(`  Access token:  expires ${new Date(tokens.expiry).toLocaleString()}`);
  }
  console.log(`  Schedule:      start ${cfg.startAt}, every ${cfg.intervalMinutes} min, target ${cfg.dailyTarget}/day`);
  console.log(`  Upload day:    ${state.dayKey || 'not started'}`);
  console.log(`  Slot:          ${state.lastSlotKey || 0}/${cfg.dailyTarget}`);
  console.log(`  Uploaded today: ${state.uploadedCountToday || 0}`);
  console.log(`  Auth validated: ${state.tokenValidatedDayKey || 'not yet'}`);
  console.log(`  Stopped:       ${state.stoppedReason || 'no'}`);
  console.log(`  Candidate files: ${listCandidates().length}`);
  const { slots } = nextSlots(new Date(), state, cfg, 5);
  if (slots.length) {
    console.log('  Next slots:');
    for (const slot of slots) {
      console.log(`    ${localClock(slot.at)}  slot ${slot.slot}/${cfg.dailyTarget}`);
    }
  } else {
    console.log('  Next slots: none in the current window (waiting for next start).');
  }
}

function dryRunCommand(cfg, flags) {
  const count = Math.max(1, Number(flags.slots) || 8);
  const state = loadState();
  const { slots } = nextSlots(new Date(), state, cfg, count);
  if (!slots.length) {
    console.log('No slots remain in the current upload window.');
    return;
  }
  const win = windowFor(new Date(), cfg);
  const eff = effectiveState(state, win);
  const skipped = new Set(eff.skippedFiles || []);
  const uploaded = new Set(
    (eff.uploaded || []).map((item) => item.fileKey || path.basename(item.file || '')),
  );
  const pool = listCandidates().filter((file) => {
    const key = path.basename(file);
    return !skipped.has(key) && !uploaded.has(key);
  });
  if (!pool.length) throw new Error('No fresh candidate videos available.');

  console.log(`Dry run (${slots.length} slots, no uploads):`);
  let cursor = 0;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const total = (eff.uploaded || []).length + i;
    let file;
    let cycle = 0;
    if (cursor < pool.length) {
      file = pool[cursor++];
    } else if (cfg.allowRepeats) {
      file = pool[total % pool.length];
      cycle = Math.floor(total / pool.length);
    } else {
      console.log(`  ${localClock(slot.at)}  slot ${slot.slot}/${cfg.dailyTarget}  [no file]`);
      continue;
    }
    const meta = metadataFor(file, cycle, total + 1);
    console.log(
      `  ${localClock(slot.at)}  slot ${slot.slot}/${cfg.dailyTarget}  ${path.basename(file)}\n      ${meta.title}`,
    );
  }
}

async function uploadOneCommand(cfg) {
  const state = loadState();
  const picked = pickNextFile(state, cfg);
  const queued = queuedEntryFor(picked.file);
  const meta = queued
    ? metadataFromQueue(queued, metadataFor(picked.file, picked.cycle, (state.uploaded || []).length + 1))
    : metadataFor(picked.file, picked.cycle, (state.uploaded || []).length + 1);
  log(`Manual upload: ${path.basename(picked.file)} -> ${meta.title}`);
  try {
    const result = await uploadVideo(cfg, picked.file, meta);
    state.uploaded.push({
      file: path.basename(picked.file),
      fileKey: path.basename(picked.file),
      videoId: result.id,
      title: meta.title,
      slot: 'manual',
      cycle: picked.cycle,
      queueId: queued?.id || '',
      at: new Date().toISOString(),
    });
    markQueueUploaded(queued?.id, result.id);
    saveState(state);
    console.log(`Uploaded: https://youtu.be/${result.id}`);
  } catch (err) {
    if (isStopError(err)) {
      state.stoppedReason = err.reason || err.message;
      state.stoppedAt = new Date().toISOString();
      saveState(state);
    }
    throw err;
  }
}

function probeCommand(cfg, flags) {
  const state = loadState();
  const file = flags._[0]
    ? path.resolve(String(flags._[0]))
    : pickNextFile(state, cfg).file;
  if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
  const check = checkMedia(file, cfg);
  const meta = metadataFor(file, 0, 1);
  console.log(`File:   ${file}`);
  console.log(`Probe:  ${JSON.stringify(check.info)}`);
  console.log(`OK:     ${check.ok}`);
  if (check.problems.length) console.log(`Problems: ${check.problems.join('; ')}`);
  console.log(`Title:  ${meta.title}`);
}

function resetStateCommand(flags) {
  if (flags.yes !== true && flags.yes !== 'true') {
    throw new Error('reset-state requires --yes so counters are not cleared by accident.');
  }
  saveState(freshState());
  log('State reset (auth and config preserved).');
  console.log('State reset. Auth and config were preserved.');
}

function installTaskCommand() {
  const script = path.join(__dirname, 'install-server-upload-task.ps1');
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status && result.status !== 0) process.exitCode = result.status;
}

// ---------------------------------------------------------------------------
// Daemon
// ---------------------------------------------------------------------------

async function runDaemon(cfg, flags) {
  if (flags['start-at']) cfg.startAt = String(flags['start-at']);
  validateSchedule(cfg);
  const state = loadState();
  if (flags['resume-limit'] && state.stoppedReason) {
    state.stoppedReason = '';
    state.stoppedAt = '';
    saveState(state);
    log('Cleared previous stop reason (--resume-limit).');
  }

  log(
    `Daemon started: ${cfg.startAt}, every ${cfg.intervalMinutes} min, target ${cfg.dailyTarget}/day, ${cfg.privacyStatus}`,
  );

  while (true) {
    const now = new Date();
    const win = windowFor(now, cfg);

    if (state.dayKey && state.dayKey !== win.dayKey) {
      log(`New upload day ${win.dayKey}; resetting counters.`);
      Object.assign(state, freshState(), { dayKey: win.dayKey });
      saveState(state);
    } else if (!state.dayKey) {
      state.dayKey = win.dayKey;
      saveState(state);
    }

    if (state.stoppedReason && !flags['resume-limit']) {
      log(`Stopped (${state.stoppedReason}). Pending slots were preserved.`);
      console.log(
        `Stopped because of "${state.stoppedReason}". Restart tomorrow, or use --resume-limit.`,
      );
      return;
    }

    if (state.tokenValidatedDayKey !== state.dayKey) {
      try {
        const token = await dailyValidate(cfg, state);
        if (flags.debug) log(`Access token valid until ${new Date(loadTokens()?.expiry || 0).toISOString()}`);
      } catch (err) {
        state.stoppedReason = err.reason || err.message;
        state.stoppedAt = new Date().toISOString();
        saveState(state);
        log(`Auth validation failed: ${err.message}`);
        console.error(`Auth validation failed: ${err.message}`);
        console.error('Run: npm run server-upload -- login');
        return;
      }
    }

    if ((state.uploadedCountToday || 0) >= cfg.dailyTarget) {
      await sleepUntil(nextWindowStart(now, cfg));
      continue;
    }

    const elapsed = Math.max(0, now.getTime() - win.start.getTime());
    const slotNow = Math.floor(elapsed / (cfg.intervalMinutes * 60000)) + 1;
    let slot = Math.max((state.lastSlotKey || 0) + 1, slotNow);
    if (slot > cfg.dailyTarget) {
      await sleepUntil(nextWindowStart(now, cfg));
      continue;
    }

    const due = addMinutes(win.start, (slot - 1) * cfg.intervalMinutes);
    if (now < due) {
      await sleepUntil(due);
      continue;
    }

    let picked;
    try {
      picked = pickNextFile(state, cfg);
    } catch (err) {
      log(`No uploadable file for slot ${slot}: ${err.message}`);
      await sleepUntil(nextWindowStart(now, cfg));
      continue;
    }
    const queued = queuedEntryFor(picked.file);
    const meta = queued
      ? metadataFromQueue(queued, metadataFor(picked.file, picked.cycle, (state.uploaded || []).length + 1))
      : metadataFor(picked.file, picked.cycle, (state.uploaded || []).length + 1);
    log(`[slot ${slot}/${cfg.dailyTarget}] ${path.basename(picked.file)} -> ${meta.title}`);

    try {
      const result = await uploadVideo(cfg, picked.file, meta);
      state.uploaded.push({
        file: path.basename(picked.file),
        fileKey: path.basename(picked.file),
        videoId: result.id,
        title: meta.title,
        slot,
        cycle: picked.cycle,
        queueId: queued?.id || '',
        at: new Date().toISOString(),
      });
      markQueueUploaded(queued?.id, result.id);
      state.uploadedCountToday = (state.uploadedCountToday || 0) + 1;
      state.lastSlotKey = slot;
      state.attemptedSlotsToday = (state.attemptedSlotsToday || 0) + 1;
      saveState(state);
      log(`Uploaded slot ${slot}: https://youtu.be/${result.id}`);
    } catch (err) {
      state.lastSlotKey = slot;
      state.attemptedSlotsToday = (state.attemptedSlotsToday || 0) + 1;
      state.failures.push({
        file: path.basename(picked.file),
        slot,
        reason: err.reason || '',
        message: err.message,
        at: new Date().toISOString(),
      });
      if (isPermanentError(err) && !isStopError(err)) {
        const skipped = new Set(state.skippedFiles || []);
        skipped.add(path.basename(picked.file));
        state.skippedFiles = [...skipped];
      }
      saveState(state);

      if (isStopError(err)) {
        // Leave the failed slot pending so --resume-limit can retry it.
        state.lastSlotKey = Math.max(0, slot - 1);
        state.stoppedReason = err.reason || err.message;
        state.stoppedAt = new Date().toISOString();
        saveState(state);
        log(`STOP at slot ${slot}: ${state.stoppedReason}. Pending slots preserved.`);
        console.log(`Stopped at slot ${slot}: ${state.stoppedReason}. Pending slots preserved.`);
        return;
      }
      log(`Slot ${slot} failed: ${err.message}. Next slot will try another file.`);
    }

    await delay(1000);
  }
}

async function sleepUntil(date) {
  let announced = false;
  while (true) {
    const ms = date.getTime() - Date.now();
    if (ms <= 0) return;
    if (ms > 60000 && !announced) {
      log(`Waiting until ${localClock(date)} (${Math.ceil(ms / 60000)} min).`);
      announced = true;
    }
    await delay(Math.min(ms, 60000));
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const command = process.argv[2] || 'help';
const flags = parseFlags(process.argv.slice(3));

try {
  if (command === 'help' || command === '--help' || command === '-h') {
    helpCommand();
  } else if (command === 'login') {
    await loginCommand(loadConfig(), flags);
  } else if (command === 'check' || command === 'validate') {
    await checkCommand(loadConfig(), flags);
  } else if (command === 'status') {
    statusCommand(loadConfig());
  } else if (command === 'dry-run') {
    dryRunCommand(loadConfig(), flags);
  } else if (command === 'upload-one') {
    await uploadOneCommand(loadConfig());
  } else if (command === 'probe') {
    probeCommand(loadConfig(), flags);
  } else if (command === 'reset-state') {
    resetStateCommand(flags);
  } else if (command === 'install-task') {
    installTaskCommand();
  } else if (command === 'run' || command === 'daemon') {
    await runDaemon(loadConfig(), flags);
  } else {
    throw new Error(`Unknown command "${command}". Run "npm run server-upload -- help".`);
  }
} catch (err) {
  console.error(`ERROR: ${err?.message || err}`);
  if (flags.debug) console.error(err?.stack || String(err));
  process.exitCode = 1;
}
