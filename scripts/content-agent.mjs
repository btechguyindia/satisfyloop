#!/usr/bin/env node
// SatisfyLoop content-creator agent.
//
// - Researches live YouTube trending Shorts/Entertainment videos with the saved OAuth token.
// - Analyzes them against the local viral-idea taxonomy.
// - Writes new procedural scene configs + YouTube titles/descriptions/tags into a queue.
// - Deterministic metadata by default; optional OpenAI-compatible LLM rewrite via LLM_API_KEY.
//
// This agent never generates AI video/images. It only creates configs and metadata.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { VIRAL_IDEAS, sceneForIdea, ideaHook } from '../src/ideas/viralIdeas.js';
import { generateMetadata } from '../src/youtube/metadata.js';
import { defaultSettings, INSTRUMENTS, TEMPOS } from '../src/utils/presets.js';
import { PALETTES } from '../src/utils/palettes.js';
import { SCALES, ROOT_NOTES } from '../src/utils/scales.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, '.server-upload');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const TOKEN_PATH = path.join(DATA_DIR, 'tokens.json');
const RESEARCH_PATH = path.join(DATA_DIR, 'research-latest.json');
const QUEUE_PATH = path.join(DATA_DIR, 'content-queue.jsonl');
const REPORT_PATH = path.join(DATA_DIR, 'content-report.md');

const YT_API = 'https://www.googleapis.com/youtube/v3';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const DEFAULT_REGIONS = ['US', 'IN', 'GB'];
const SCALE_KEYS = Object.keys(SCALES);
const ROOT_KEYS = Object.keys(ROOT_NOTES);

const CATEGORY_INSTRUMENT = {
  'soft-body': 'softBell',
  guessing: 'marimba',
  metronome: 'pluck',
  race: 'sparkle',
  multiply: 'pluck',
  'marble-music': 'marimba',
  loop: 'glass',
  geometry: 'softBell',
  drop: 'kalimba',
  sound: 'glass',
  satisfying: 'softBell',
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < String(value).length; i++) {
    hash ^= String(value).charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function seedsFrom(value, count) {
  const results = [];
  let n = 0;
  while (results.length < count) {
    const seed = `${value}|${n++}`;
    const id = hashString(seed);
    if (!results.includes(id)) results.push(id);
  }
  return results;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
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

function log(...parts) {
  console.log(`[${new Date().toISOString()}] ${parts.join(' ')}`);
}

function loadConfig() {
  return readJson(CONFIG_PATH, {}) || {};
}

function extractReason(text = '') {
  try {
    const obj = typeof text === 'string' ? JSON.parse(text) : text;
    return obj?.error?.errors?.[0]?.reason || obj?.error?.status || '';
  } catch {
    return String(text).match(/"reason"\s*:\s*"([^"]+)"/)?.[1] || '';
  }
}

async function apiFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {}
  if (!res.ok) {
    const err = new Error(`YouTube API failed (${res.status}): ${text.slice(0, 500)}`);
    err.status = res.status;
    err.reason = extractReason(text);
    throw err;
  }
  return json;
}

// ---------------------------------------------------------------------------
// Auth (shares the local refresh token written by server-upload-daemon.mjs)
// ---------------------------------------------------------------------------

async function postToken(params) {
  const cfg = loadConfig();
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
  } catch {}
  if (!res.ok) {
    throw new Error(`Token refresh failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return json;
}

async function getAccessToken() {
  const tokens = readJson(TOKEN_PATH, null);
  const hasValidAccessToken =
    !!tokens?.access_token && Number(tokens.expiry) > Date.now() + 60000;
  if (hasValidAccessToken) {
    // Temporary browser-exported token can serve until it expires.
    return tokens.access_token;
  }
  if (!tokens?.refresh_token) {
    throw new Error('No usable token. Run: npm run server-upload -- login');
  }
  const cfg = loadConfig();
  const json = await postToken({
    client_id: cfg.clientId,
    refresh_token: tokens.refresh_token,
    grant_type: 'refresh_token',
  });
  const next = {
    ...tokens,
    access_token: json.access_token || tokens.access_token,
    refresh_token: json.refresh_token || tokens.refresh_token,
    expiry: Date.now() + (Number(json.expires_in) || 3600) * 1000,
    scope: json.scope || tokens.scope || '',
    refreshedAt: new Date().toISOString(),
  };
  writeJson(TOKEN_PATH, next);
  return next.access_token;
}

// ---------------------------------------------------------------------------
// Research: live YouTube trending + optional recent search
// ---------------------------------------------------------------------------

function normalizeWords(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .match(/[a-z0-9%]+/g)
      .filter((word) => word.length > 2),
  );
}

function overlapScore(a, b) {
  const left = normalizeWords(a);
  const right = normalizeWords(b);
  let score = 0;
  for (const word of left) if (right.has(word)) score += 1;
  return score;
}

function bestLocalIdea(title) {
  let best = VIRAL_IDEAS[0];
  let bestScore = -1;
  for (const idea of VIRAL_IDEAS) {
    const haystack = `${idea.categoryTags?.join(' ') || ''} ${idea.title || ''} ${idea.categoryLabel || ''}`;
    const score = overlapScore(title, haystack) + Math.log10(idea.heat + 1) / 10;
    if (score > bestScore) {
      best = idea;
      bestScore = score;
    }
  }
  return { idea: best, score: bestScore };
}

function trendScore(item) {
  const views = Number(item.statistics?.viewCount) || 0;
  const published = Date.parse(item.snippet?.publishedAt || '') || Date.now() - 7 * 86400000;
  const ageDays = Math.max(0, (Date.now() - published) / 86400000);
  const freshness = Math.max(0, 14 - ageDays);
  return Math.log10(views + 1) * 20 + freshness;
}

async function fetchTrendingRegion(token, region, maxResults) {
  const url = new URL(`${YT_API}/videos`);
  url.searchParams.set('part', 'snippet,statistics');
  url.searchParams.set('chart', 'mostPopular');
  url.searchParams.set('regionCode', region);
  url.searchParams.set('videoCategoryId', '24'); // Entertainment
  url.searchParams.set('maxResults', String(Math.min(50, maxResults)));
  const data = await apiFetch(url.toString(), token);
  return (data.items || []).map((item) => ({
    kind: 'trending',
    region,
    videoId: item.id,
    title: item.snippet?.title || '',
    channel: item.snippet?.channelTitle || '',
    publishedAt: item.snippet?.publishedAt || '',
    views: Number(item.statistics?.viewCount) || 0,
    likes: Number(item.statistics?.likeCount) || 0,
    description: String(item.snippet?.description || '').slice(0, 600),
  }));
}

async function fetchRecentSearch(token, query, maxResults) {
  const url = new URL(`${YT_API}/search`);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('type', 'video');
  url.searchParams.set('order', 'viewCount');
  url.searchParams.set('q', query);
  url.searchParams.set('maxResults', String(Math.min(50, maxResults)));
  const since = new Date(Date.now() - 14 * 86400000);
  url.searchParams.set('publishedAfter', since.toISOString());
  const data = await apiFetch(url.toString(), token);
  return (data.items || []).map((item) => ({
    kind: 'search',
    region: 'search',
    videoId: item.id?.videoId || '',
    title: item.snippet?.title || '',
    channel: item.snippet?.channelTitle || '',
    publishedAt: item.snippet?.publishedAt || '',
    views: 0,
    likes: 0,
    description: String(item.snippet?.description || '').slice(0, 600),
  }));
}

async function researchCommand(flags) {
  let token = null;
  try {
    token = await getAccessToken();
  } catch (err) {
    if (!flags['allow-local']) throw err;
    console.warn(`[content-agent] Live YouTube research unavailable: ${err.message}`);
    console.warn('[content-agent] Falling back to local viral ideas. Run: npm run server-upload -- login');
  }
  const cfg = loadConfig();
  const regions = String(flags.regions || cfg.trendRegions || DEFAULT_REGIONS.join(','))
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const perRegion = Math.max(1, Math.min(50, Number(flags['per-region']) || 25));
  const items = [];
  const warnings = [];
  if (!token) warnings.push('No usable YouTube token; used local viral-idea taxonomy only.');

  for (const region of regions) {
    if (!token) break;
    try {
      const found = await fetchTrendingRegion(token, region, perRegion);
      items.push(...found);
      log(`Trending ${region}: ${found.length} videos`);
    } catch (err) {
      warnings.push(`${region}: ${err.message}`);
      log(`Trending ${region} failed: ${err.message}`);
    }
  }

  if (flags.search && token) {
    const query = String(flags.search === true ? 'oddly satisfying shorts' : flags.search);
    try {
      const found = await fetchRecentSearch(token, query, Math.min(20, perRegion));
      items.push(...found);
      log(`Recent search "${query}": ${found.length} videos (higher YouTube quota cost)`);
    } catch (err) {
      warnings.push(`search: ${err.message}`);
      log(`Recent search failed: ${err.message}`);
    }
  }

  if (!items.length) {
    warnings.push('No live YouTube data available; using local viral ideas only.');
  }

  const analyzed = [...new Map(items.map((item) => [item.videoId || item.title, item])).values()]
    .map((item) => {
      const match = bestLocalIdea(item.title);
      return {
        ...item,
        score: trendScore(item),
        matchedIdeaId: match.idea.id,
        matchedCategory: match.idea.category,
        matchedCategoryLabel: match.idea.categoryLabel,
        matchScore: Number(match.score.toFixed(3)),
      };
    })
    .sort((a, b) => b.score - a.score);

  const snapshot = {
    researchedAt: new Date().toISOString(),
    day: dayKey(),
    regions,
    sources: !token ? 'local-fallback' : flags.search ? 'youtube-trending+search' : 'youtube-trending',
    warnings,
    itemCount: analyzed.length,
    items: analyzed.slice(0, 200),
  };
  writeJson(RESEARCH_PATH, snapshot);
  console.log(
    `Saved research: ${RESEARCH_PATH} (${analyzed.length} videos, ${warnings.length} warning(s))`,
  );
  if (flags.json) console.log(JSON.stringify(snapshot, null, 2).slice(0, 20000));
}

// ---------------------------------------------------------------------------
// Planning: live trend -> local idea -> scene config -> metadata
// ---------------------------------------------------------------------------

function nextIdea(preferredId, used) {
  if (preferredId && !used.has(preferredId)) return VIRAL_IDEAS.find((idea) => idea.id === preferredId);
  const preferred = VIRAL_IDEAS.find((idea) => idea.id === preferredId);
  const pool = preferred
    ? VIRAL_IDEAS.filter((idea) => idea.category === preferred.category && !used.has(idea.id))
    : [];
  const fallback = pool.length
    ? pool
    : VIRAL_IDEAS.filter((idea) => !used.has(idea.id));
  return [...fallback].sort((a, b) => b.heat - a.heat)[0] || VIRAL_IDEAS[0];
}

function buildPlans(flags, research) {
  const count = Math.max(1, Math.min(96, Number(flags.count) || 48));
  const day = research?.day || dayKey();
  const trends = Array.isArray(research?.items) ? research.items : [];
  const usedIdeas = new Set();
  const plans = [];

  for (let i = 0; i < count; i++) {
    const trend = trends.length ? trends[i % trends.length] : null;
    const hottest = [...VIRAL_IDEAS].sort((a, b) => b.heat - a.heat);
    const preferredId = trend?.matchedIdeaId || (i < 8 ? hottest[i % 8].id : bestLocalIdea(trend?.title || 'oddly satisfying').idea.id);
    const idea = nextIdea(preferredId, usedIdeas);
    usedIdeas.add(idea.id);

    const trendKey = trend?.videoId || trend?.title || idea.id;
    const seed = `agent-${day}-${pad2(i + 1)}-${hashString(trendKey).slice(0, 6)}`;
    const sceneId = sceneForIdea(idea, seed);
    const settings = defaultSettings(seed);
    const countForScene =
      idea.category === 'metronome' ? 32 : idea.category === 'multiply' ? 18 : 24;
    const expectedFile = `satisfyloop-agent-${day}-${pad2(i + 1)}.mp4`;

    Object.assign(settings, {
      scene: sceneId,
      palette: i % PALETTES.length,
      resolution: 'shorts',
      duration: 30,
      speed: idea.category === 'hyperdynamic' ? 2.4 : 1,
      gravity: 1,
      motionProfile: idea.category === 'hyperdynamic' ? 'hyper-rush' : '',
      count: countForScene,
      size: 1,
      scale: SCALE_KEYS[i % SCALE_KEYS.length],
      root: ROOT_KEYS[i % ROOT_KEYS.length],
      instrument:
        CATEGORY_INSTRUMENT[idea.category] || INSTRUMENTS[i % INSTRUMENTS.length],
      bpm: TEMPOS[i % TEMPOS.length],
      volume: 0.8,
      seamlessLoop: true,
      hookEnabled: true,
      hookText: ideaHook(idea, settings, i + 1),
      frequencyEnabled: true,
      frequencyIndex: 9,
      frequencyAutoCycle: true,
      frequencyCycleSec: 15,
      frequencyOverlay: true,
      expectedFile,
      videoFile: expectedFile,
    });

    const metadata = generateMetadata(settings, i + 1, idea);
    plans.push({
      id: `${day}-${pad2(i + 1)}`,
      createdAt: new Date().toISOString(),
      day,
      source: trend ? (research?.sources || 'youtube-trending') : 'local-fallback',
      trend: trend
        ? {
            videoId: trend.videoId,
            region: trend.region,
            title: trend.title,
            channel: trend.channel,
            views: trend.views,
            score: Number((trend.score || 0).toFixed(2)),
          }
        : null,
      ideaId: idea.id,
      category: idea.category,
      categoryLabel: idea.categoryLabel,
      scene: sceneId,
      hook: settings.hookText,
      settings,
      metadata: {
        deterministic: metadata,
        final: metadata,
      },
      status: 'pending',
    });
  }
  return plans;
}

// ---------------------------------------------------------------------------
// Optional LLM rewrite (deterministic metadata is kept if no key or any error)
// ---------------------------------------------------------------------------

function stripJsonFence(text) {
  const trimmed = String(text || '').trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  return match ? match[1].trim() : trimmed;
}

async function rewriteWithLlm(plans) {
  const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '';
  if (!apiKey) return false;
  const baseUrl = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';

  const payload = {
    model,
    temperature: 0.7,
    messages: [
      {
        role: 'system',
        content:
          'You edit YouTube Shorts metadata for an oddly-satisfying procedural animation channel. Return JSON only, no prose. Never use copyrighted audio or AI-generated video claims. Keep titles hook-first, under 100 characters, and do not copy competitor titles word for word.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          instruction:
            'Rewrite each item title, description, and tags. Preserve ids. Descriptions must say every frame is rendered live from code and all audio is synthesized. Return {"items":[{"id":"...","title":"...","description":"...","tags":["..."]}]}.',
          items: plans.map((plan) => ({
            id: plan.id,
            category: plan.categoryLabel,
            scene: plan.scene,
            seed: plan.settings.seed,
            hook: plan.hook,
            trendTitle: plan.trend?.title || '',
            trendChannel: plan.trend?.channel || '',
            deterministic: plan.metadata.deterministic,
          })),
        }),
      },
    ],
    response_format: { type: 'json_object' },
  };

  try {
    const call = (body) =>
      fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000),
      });
    let res = await call(payload);
    let text = await res.text();
    if (!res.ok && /response_format|unsupported parameter/i.test(text)) {
      const simpler = { ...payload };
      delete simpler.response_format;
      res = await call(simpler);
      text = await res.text();
    }
    if (!res.ok) throw new Error(`LLM request failed (${res.status}): ${text.slice(0, 300)}`);
    const data = JSON.parse(text || '{}');
    const content = stripJsonFence(data.choices?.[0]?.message?.content || '');
    const parsed = JSON.parse(content);
    const byId = new Map((parsed.items || []).map((item) => [item.id, item]));
    let changed = 0;
    for (const plan of plans) {
      const item = byId.get(plan.id);
      if (!item) continue;
      const title = String(item.title || '').trim().slice(0, 100);
      const description = String(item.description || '').trim().slice(0, 5000);
      const tags = Array.isArray(item.tags)
        ? item.tags.filter((tag) => typeof tag === 'string' && tag.trim()).slice(0, 60)
        : [];
      if (!title || !description || !tags.length) continue;
      plan.metadata.final = { title, description, tags };
      plan.metadata.llm = { model, rewrittenAt: new Date().toISOString() };
      changed++;
    }
    log(`LLM rewrote ${changed}/${plans.length} metadata entries using ${model}.`);
    return changed > 0;
  } catch (err) {
    log(`LLM rewrite skipped (${err.message}); deterministic metadata kept.`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Queue + report
// ---------------------------------------------------------------------------

function loadQueue() {
  if (!fs.existsSync(QUEUE_PATH)) return [];
  return fs
    .readFileSync(QUEUE_PATH, 'utf8')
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

function writeQueue(plans, flags) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (flags.force) {
    fs.writeFileSync(QUEUE_PATH, `${plans.map((plan) => JSON.stringify(plan)).join('\n')}\n`);
    return plans.length;
  }
  const existing = new Set(loadQueue().map((plan) => plan.id));
  const fresh = plans.filter((plan) => !existing.has(plan.id));
  if (fresh.length) {
    fs.appendFileSync(QUEUE_PATH, `${fresh.map((plan) => JSON.stringify(plan)).join('\n')}\n`);
  }
  return fresh.length;
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').slice(0, 180);
}

function writeReport(plans, research) {
  const lines = [
    '# SatisfyLoop content agent plan',
    '',
    `- Generated: ${new Date().toISOString()}`,
    `- Research: ${research?.researchedAt || 'none'} (${research?.sources || 'unknown'}, ${research?.itemCount || 0} videos)`,
    `- Plans: ${plans.length}`,
    `- Queue: \`${QUEUE_PATH}\``,
    `- Expected video filenames: \`satisfyloop-agent-YYYYMMDD-NN.mp4\` in \`output/shorts\``,
    '',
  ];
  if (research?.warnings?.length) {
    lines.push('## Research warnings', '');
    for (const warning of research.warnings) lines.push(`- ${warning}`);
    lines.push('');
  }
  lines.push('| # | Live trend | Category | Scene | Title |', '|---:|---|---|---|---|');
  plans.forEach((plan, index) => {
    lines.push(
      `| ${index + 1} | ${escapeCell(plan.trend?.title || 'local idea')} | ${escapeCell(plan.categoryLabel)} | ${escapeCell(plan.scene)} | ${escapeCell(plan.metadata.final.title)} |`,
    );
  });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${lines.join('\n')}\n`);
}

function planCommand(flags) {
  const research = readJson(RESEARCH_PATH, null);
  if (!research && !flags['allow-local']) {
    log('No research snapshot found; falling back to local viral ideas.');
  }
  const plans = buildPlans(flags, research);
  return rewriteWithLlm(plans).then(() => {
    const written = writeQueue(plans, flags);
    writeReport(plans, research);
    console.log(`Queued ${written} new content plan(s).`);
    console.log(`Queue:  ${QUEUE_PATH}`);
    console.log(`Report: ${REPORT_PATH}`);
    if (plans[0]) console.log(`First:  ${plans[0].metadata.final.title}`);
  });
}

async function runCommand(flags) {
  await researchCommand({ ...flags, 'allow-local': true });
  await planCommand(flags);
}

function statusCommand() {
  const research = readJson(RESEARCH_PATH, null);
  const queue = loadQueue();
  const counts = {};
  for (const item of queue) counts[item.status || 'pending'] = (counts[item.status || 'pending'] || 0) + 1;
  console.log('SatisfyLoop content agent status');
  console.log(`  Research:  ${research?.researchedAt || 'none'} (${research?.itemCount || 0} videos)`);
  console.log(`  Sources:   ${research?.sources || 'n/a'}`);
  console.log(`  Queue:     ${QUEUE_PATH}`);
  console.log(`  Entries:   ${queue.length} ${JSON.stringify(counts)}`);
  console.log(`  Report:    ${REPORT_PATH}`);
  const pending = queue.filter((item) => item.status === 'pending').slice(0, 5);
  for (const item of pending) {
    console.log(`  ${item.id}  ${item.settings.expectedFile}  ${item.metadata.final.title}`);
  }
}

function clearCommand(flags) {
  if (flags.yes !== true && flags.yes !== 'true') {
    throw new Error('clear requires --yes so the content queue is not removed by accident.');
  }
  for (const file of [QUEUE_PATH, REPORT_PATH]) {
    try {
      fs.unlinkSync(file);
    } catch {}
  }
  console.log('Content queue and report cleared. Research snapshot kept.');
}

function helpCommand() {
  console.log(`SatisfyLoop content-creator agent

Usage:
  npm run content-agent -- help
  npm run content-agent -- research [--regions US,IN,GB] [--per-region 25] [--search "oddly satisfying shorts"]
  npm run content-agent -- plan [--count 48] [--force]
  npm run content-agent -- run [--count 48] [--search]
  npm run content-agent -- status
  npm run content-agent -- clear --yes

Research uses the saved YouTube OAuth token from \`npm run server-upload -- login\`.
--search uses YouTube search.list and costs much more API quota than trending.

Titles/descriptions/tags are deterministic by default. To use an OpenAI-compatible LLM:
  set LLM_API_KEY (or OPENAI_API_KEY), optional LLM_BASE_URL and LLM_MODEL.

Outputs:
  ${RESEARCH_PATH}
  ${QUEUE_PATH}
  ${REPORT_PATH}

The agent creates scene configs + metadata only. It does not create AI video/images.
Record the expected files into output/shorts; the uploader will use queued metadata by filename.
`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const command = process.argv[2] || 'help';
const flags = parseFlags(process.argv.slice(3));

try {
  if (command === 'help' || command === '--help' || command === '-h') {
    helpCommand();
  } else if (command === 'research') {
    await researchCommand(flags);
  } else if (command === 'plan') {
    await planCommand(flags);
  } else if (command === 'run') {
    await runCommand(flags);
  } else if (command === 'status') {
    statusCommand();
  } else if (command === 'clear') {
    clearCommand(flags);
  } else {
    throw new Error(`Unknown command "${command}". Run "npm run content-agent -- help".`);
  }
} catch (err) {
  console.error(`ERROR: ${err?.message || err}`);
  process.exitCode = 1;
}
