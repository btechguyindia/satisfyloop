import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { BASE_SCENES, TREND_SCENES, THREE_D_SCENES, VIRAL_SCENES, getScene } from './scenes/index.js';
import { PALETTES } from './utils/palettes.js';
import { SCALES, ROOT_NOTES } from './utils/scales.js';
import { RESOLUTIONS, DURATIONS, INSTRUMENTS, AUDIO_PRESETS, defaultSettings } from './utils/presets.js';
import { FREQUENCIES, FREQUENCY_CATEGORIES } from './utils/frequencies.js';
import { MEME_SOUNDS } from './audio/instruments.js';
import { createRng, randomSeedString } from './utils/rng.js';
import { FixedLoop } from './engine/fixedTimestep.js';
import { createDirector, drawDirectorOverlay } from './engine/director.js';
import { AudioEngine } from './audio/audioEngine.js';
import { Recorder, saveBlob, extForMime } from './recording/recorder.js';
import {
  captureThumbnail,
  canvasToDataUrl,
  frameScore,
  makeYouTubeThumbnailDataUrl,
  dataUrlToBlob,
  imageFileToThumbnailDataUrl,
} from './recording/thumbnail.js';
import { drawHookOverlay, captureHookFrameDataUrl } from './recording/overlay.js';
import { convertToMp4, repairToMp4, killFfmpeg } from './recording/ffmpegExport.js';
import { generateMetadata } from './youtube/metadata.js';
import { getAccessToken, uploadVideo, uploadThumbnail, listMyVideos, updateVideoMetadata, isUploadLimitExceeded, hasCachedAccessToken } from './youtube/youtube.js';
import { RETITLE_PACK } from './youtube/retitlePackData.js';
import { VIRAL_IDEAS, VIRAL_CATEGORIES, VIRAL_IDEA_MAP, pickViralIdea, resolveIdea, sceneForIdea, ideaHook } from './ideas/viralIdeas.js';
import { ANIMATION_PRESETS, ANIMATION_SUBJECTS, ANIMATION_SCENE_IDS, findAnimationPreset } from './scenes/animationPresets.js';
import { HYPER_SCENES } from './scenes/index.js';
import { CinematicRenderer } from './engine/cinematicRenderer.js';
import { BALL_BRAWL_BATCH_ITEMS, ballBrawlBatchItemKey, batchBallBrawlSettings } from './scenes/ballBrawlBatch.js';
import { mergeBallBrawlConfig, DEFAULT_BALL_BRAWL, variantBallBrawl } from './scenes/ballBrawlConfig.js';
import BallBrawlSettings from './ui/BallBrawlSettings.jsx';

const BASE_SCENE_OPTIONS = BASE_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description }));
const TREND_SCENE_OPTIONS = TREND_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description, family: s.variant?.family, mood: s.variant?.mood }));
const THREE_D_SCENE_OPTIONS = THREE_D_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description }));
const VIRAL_SCENE_OPTIONS = VIRAL_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description }));
// Hand-drawn 2D scenes live in Base Scenes but are not 3D cinematic presets.
const HAND_DRAWN_SCENES = new Set(['softBallBattle', 'ballBrawl']);
const isCinematicScene = (id) => ANIMATION_SCENE_IDS.includes(id) && !HAND_DRAWN_SCENES.has(id);

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function fileBaseName(settings) {
  const scene = getScene(settings.scene).name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return `satisfyloop-${scene}-${settings.seed}`;
}

// No login gate - local tool.

const HOURLY_FLAG_KEY = 'sl_auto_hourly';
const HOURLY_RUNS_KEY = 'sl_hourly_runs';
const HOURLY_LIMIT = 100;
const HOURLY_STOPPED_KEY = 'sl_auto_hourly_stopped';
const AUTO_INTERVAL_MS = 30 * 60 * 1000;
const AUTO_COOLDOWN_MS = AUTO_INTERVAL_MS - 5 * 60 * 1000;
const BATCH_STATE_KEY = 'sl_batch_state';
const BATCH_UPLOADS_KEY = 'sl_batch_uploads';
const BATCH_LEASE_KEY = 'sl_batch_lease';
const BATCH_TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
let batchLeaseTimer = null;

function acquireBatchLease() {
  try {
    const now = Date.now();
    const existing = JSON.parse(localStorage.getItem(BATCH_LEASE_KEY) || 'null');
    if (existing?.id && existing.id !== BATCH_TAB_ID && now - (existing.heartbeat || 0) < 15000) return false;
    const beat = () => localStorage.setItem(BATCH_LEASE_KEY, JSON.stringify({ id: BATCH_TAB_ID, heartbeat: Date.now() }));
    beat();
    if (batchLeaseTimer) clearInterval(batchLeaseTimer);
    batchLeaseTimer = setInterval(beat, 4000);
    return true;
  } catch { return true; }
}
function releaseBatchLease() {
  if (batchLeaseTimer) { clearInterval(batchLeaseTimer); batchLeaseTimer = null; }
  try {
    const existing = JSON.parse(localStorage.getItem(BATCH_LEASE_KEY) || 'null');
    if (existing?.id === BATCH_TAB_ID) localStorage.removeItem(BATCH_LEASE_KEY);
  } catch {}
}
window.addEventListener('beforeunload', releaseBatchLease);

function readBatchUploads() {
  try { return JSON.parse(localStorage.getItem(BATCH_UPLOADS_KEY) || '{}'); }
  catch { return {}; }
}
function saveBatchUpload(key, data) {
  try {
    const map = readBatchUploads();
    map[key] = { ...(map[key] || {}), ...data, updatedAt: Date.now() };
    localStorage.setItem(BATCH_UPLOADS_KEY, JSON.stringify(map));
  } catch {}
}
function batchItemKey(item) {
  return ballBrawlBatchItemKey(item);
}
function shuffleAnimationPresets(pool = ANIMATION_PRESETS) {
  const presets = [...pool];
  for (let i = presets.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [presets[i], presets[j]] = [presets[j], presets[i]];
  }
  return presets;
}
function batchAnimationSettings(item) {
  if (item?.ballBrawl) return batchBallBrawlSettings(item);
  const preset = ANIMATION_PRESETS.find(candidate => candidate.id === item?.presetId);
  const base = preset?.settings || { seed: item.seed, scene: item.scene, palette: item.palette };
  return item?.motionProfile ? { ...base, motionProfile: item.motionProfile } : base;
}
function saveBatchState(state) {
  try { localStorage.setItem(BATCH_STATE_KEY, JSON.stringify(state)); }
  catch {}
}

function persistBatchState(state) {
  saveBatchState(state);
  try { window.dispatchEvent(new CustomEvent('sl-batch-state', { detail: state })); } catch {}
}
function readBatchState() {
  try { return JSON.parse(localStorage.getItem(BATCH_STATE_KEY) || 'null'); }
  catch { return null; }
}
function clearBatchState() {
  try { localStorage.removeItem(BATCH_STATE_KEY); } catch {}
}

const SHORTS_MIN_DURATION = 20;
const SHORTS_MAX_DURATION = 30;
const HOOK_OVERLAY_MS = 1800;
const THUMB_QUEUE_KEY = 'sl_yt_thumbnail_queue';

function shortsDuration(value) {
  const n = Number(value) || 30;
  return Math.min(SHORTS_MAX_DURATION, Math.max(SHORTS_MIN_DURATION, n));
}

// Ball Brawl uses the full 1-minute format (50s fight + 10s winner sequence);
// other Shorts keep the 20-30s clamp.
function effectiveDuration(settings) {
  const n = Number(settings?.duration) || 30;
  return settings?.scene === 'ballBrawl' ? 60 : shortsDuration(n);
}

function getActiveFrequency(settings, startedAtMs = 0) {
  const list = FREQUENCIES.length ? FREQUENCIES : [{ hz: 432, label: '432 Hz', benefit: 'commonly associated with calm and natural harmony', category: 'Solfeggio/Sacred' }];
  let idx = Math.max(0, Math.min(list.length - 1, Number(settings.frequencyIndex) || 0));
  if (settings.frequencyAutoCycle) {
    const sec = Math.max(3, Number(settings.frequencyCycleSec) || 15);
    const t = startedAtMs ? (performance.now() - startedAtMs) / 1000 : performance.now() / 1000;
    idx = (idx + Math.floor(t / sec)) % list.length;
  }
  return { ...list[idx], index: idx, total: list.length };
}

function drawFrequencyFocusCard(ctx, w, h, freq, alpha = 1) {
  if (!freq) return;
  const t = performance.now() / 1000;
  const hz = Number(freq.hz) || 432;
  const pulse = 0.5 + 0.5 * Math.sin(t * Math.max(0.4, Math.min(6, hz / 120)));
  const cardW = w * 0.8;
  const cardH = h * 0.8;
  const x = (w - cardW) / 2;
  const y = (h - cardH) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  // backdrop
  ctx.fillStyle = `rgba(5, 8, 20, ${0.28 + pulse * 0.05})`;
  ctx.fillRect(0, 0, w, h);
  // card glow
  const g = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(cardW, cardH) * 0.65);
  g.addColorStop(0, `rgba(120, 180, 255, ${0.14 + pulse * 0.08})`);
  g.addColorStop(0.55, `rgba(255,255,255, ${0.05})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, cardW, cardH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = Math.max(10, w * 0.012);
  ctx.fillStyle = 'rgba(255,255,255,0.98)';
  ctx.font = `700 ${Math.max(42, Math.round(w * 0.075))}px "Palatino Linotype", "Book Antiqua", Georgia, serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText(`${hz} Hz`, w / 2, h * 0.42);

  ctx.shadowBlur = Math.max(8, w * 0.009);
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.font = `600 ${Math.max(22, Math.round(w * 0.032))}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
  const label = String(freq.label || '');
  ctx.fillText(label.length > 60 ? label.slice(0, 57) + '…' : label, w / 2, h * 0.52);

  ctx.shadowBlur = Math.max(6, w * 0.007);
  ctx.fillStyle = `rgba(255,255,255,${0.82 + pulse * 0.08})`;
  ctx.font = `400 ${Math.max(16, Math.round(w * 0.022))}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0.4px';
  const benefit = String(freq.benefit || '');
  ctx.fillText(benefit.length > 90 ? benefit.slice(0, 87) + '…' : benefit, w / 2, h * 0.6, cardW * 0.92);

  // wave
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(255,255,255,${0.28 + pulse * 0.22})`;
  ctx.lineWidth = Math.max(2, w * 0.0022);
  ctx.beginPath();
  const waveW = cardW * 0.72;
  const startX = (w - waveW) / 2;
  const waveY = h * 0.69;
  for (let i = 0; i <= 120; i++) {
    const px = startX + (i / 120) * waveW;
    const py = waveY + Math.sin((i / 120) * Math.PI * 6 + t * (hz / 160)) * (8 + pulse * 10);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function drawFrequencyOverlay(ctx, w, h, freq, alpha = 1) {
  if (!freq) return;
  const t = performance.now() / 1000;
  const hz = Number(freq.hz) || 432;
  const pulse = 0.5 + 0.5 * Math.sin(t * Math.max(0.4, Math.min(6, hz / 120)));
  const cx = w / 2;
  const baseY = h - Math.max(70, h * 0.11);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Soft ambient glow behind text (no solid box)
  const glowR = Math.max(120, w * 0.22);
  const grad = ctx.createRadialGradient(cx, baseY, 10, cx, baseY, glowR);
  grad.addColorStop(0, `rgba(255,255,255,${0.10 + pulse * 0.06})`);
  grad.addColorStop(0.5, `rgba(140, 200, 255,${0.05 + pulse * 0.03})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, baseY - glowR, w, glowR * 2);

  // Animated frequency wave line
  ctx.strokeStyle = `rgba(255,255,255,${0.22 + pulse * 0.18})`;
  ctx.lineWidth = Math.max(1, w * 0.0015);
  ctx.beginPath();
  const waveW = Math.min(w * 0.5, 420);
  const startX = cx - waveW / 2;
  const waveY = baseY + Math.max(28, h * 0.038);
  for (let i = 0; i <= 80; i++) {
    const x = startX + (i / 80) * waveW;
    const y = waveY + Math.sin((i / 80) * Math.PI * 4 + t * (hz / 180)) * (3 + pulse * 4);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Main frequency text
  ctx.shadowColor = `rgba(0,0,0,${0.55})`;
  ctx.shadowBlur = Math.max(8, w * 0.012);
  ctx.shadowOffsetY = Math.max(1, w * 0.002);
  ctx.fillStyle = `rgba(255,255,255,${0.95})`;
  ctx.font = `600 ${Math.max(20, Math.round(w * 0.028))}px "Palatino Linotype", "Book Antiqua", Georgia, serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '1px';
  ctx.fillText(`${hz} Hz`, cx, baseY - Math.max(16, h * 0.018));

  // Label
  ctx.shadowBlur = Math.max(6, w * 0.008);
  ctx.fillStyle = `rgba(255,255,255,${0.9})`;
  ctx.font = `500 ${Math.max(13, Math.round(w * 0.016))}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0.5px';
  const label = String(freq.label || '');
  ctx.fillText(label.length > 56 ? label.slice(0, 53) + '…' : label, cx, baseY + Math.max(8, h * 0.008));

  // Benefit
  ctx.shadowBlur = Math.max(5, w * 0.006);
  ctx.fillStyle = `rgba(255,255,255,${0.72 + pulse * 0.08})`;
  ctx.font = `400 ${Math.max(11, Math.round(w * 0.0125))}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0.2px';
  const benefit = String(freq.benefit || '');
  ctx.fillText(benefit.length > 72 ? benefit.slice(0, 69) + '…' : benefit, cx, waveY + Math.max(18, h * 0.022));

  ctx.restore();
}

function readThumbQueue() {
  try { return JSON.parse(localStorage.getItem(THUMB_QUEUE_KEY) || '{}'); }
  catch { return {}; }
}

function writeThumbQueue(queue) {
  try { localStorage.setItem(THUMB_QUEUE_KEY, JSON.stringify(queue)); }
  catch {}
}

function queueThumbnail(videoId, dataUrl) {
  if (!videoId || !dataUrl) return 0;
  const queue = readThumbQueue();
  queue[videoId] = { dataUrl, attempts: 0, updatedAt: Date.now() };
  writeThumbQueue(queue);
  return Object.keys(queue).length;
}

function dayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readHourlyRuns() {
  const today = dayKey();
  try {
    const v = JSON.parse(localStorage.getItem(HOURLY_RUNS_KEY) || '{}');
    if (v.date === today && Number.isFinite(v.count)) return { date: today, count: v.count };
  } catch {}
  return { date: today, count: 0 };
}

function writeHourlyRuns(v) {
  try { localStorage.setItem(HOURLY_RUNS_KEY, JSON.stringify(v)); } catch {}
}

export default function App() {
  const authed = true;

  const canvasRef = useRef(null);
  const loopRef = useRef(null);
  const sceneRef = useRef(null);
  const directorRef = useRef(null);
  const cinematicRendererRef = useRef(null);
  const tuneTimerRef = useRef(null);
  const tuneInitSkipRef = useRef(true);
  const cinematicErrorRef = useRef(false);
  const audioRef = useRef(null);
  const recorderRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordWatchdogRef = useRef(null);
  const recordStartTimeRef = useRef(0);
  const stopRecordingRef = useRef(null);
  const freqFocusTimerRef = useRef(null);
  const freqFocusRef = useRef(null);
  const bestThumbRef = useRef({ score: -1, dataUrl: null });
  const lastThumbSampleRef = useRef(0);
  const hookOverlayRef = useRef({ text: '', startedAt: 0, durationMs: HOOK_OVERLAY_MS });
  const autoGenerateRef = useRef(false);
  const hourlyJobRef = useRef({ pendingUpload: false });
  const batchRef = useRef({ active: false, items: [], index: 0 });
  const saveDirHandleRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const [settings, setSettings] = useState(() => defaultSettings(randomSeedString()));
  const [playing, setPlaying] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const recordElapsedRef = useRef(0);
  const sceneClockRef = useRef(0);
  const recordElapsedUiRef = useRef(0);
  const renderedFramesRef = useRef(0);
  const [lastRecording, setLastRecording] = useState(null); // {blob,mimeType,durationMs,url,thumbnail}
  const [status, setStatus] = useState('Ready.');
  const [error, setError] = useState('');
  const [savedBatch, setSavedBatch] = useState(null);
  const DEFAULT_YT_CLIENT_ID = '880883465751-4g960mkaregicaaccoujb614harvkhle.apps.googleusercontent.com';
  const [ytClientId, setYtClientId] = useState(() => localStorage.getItem('sl_yt_client_id') || DEFAULT_YT_CLIENT_ID);
  const [audioCredit, setAudioCredit] = useState(() => localStorage.getItem('sl_audio_credit') || '');
  const [ytPrivacy, setYtPrivacy] = useState('public');
  const [ytCategory, setYtCategory] = useState('24');
  const [ytKids, setYtKids] = useState(false);
  const [videoNumber, setVideoNumber] = useState(() => {
    const n = Number(localStorage.getItem('sl_video_number') || '1');
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  });
  const [ytMeta, setYtMeta] = useState(() => generateMetadata(defaultSettings('seed'), Number(localStorage.getItem('sl_video_number') || '1')));
  const [ytProgress, setYtProgress] = useState(null);
  const [ytStatus, setYtStatus] = useState('');
  const [ytAuthBusy, setYtAuthBusy] = useState(false);
  const [ytAuthStatus, setYtAuthStatus] = useState('');
  const [retitleBusy, setRetitleBusy] = useState(false);
  const [retitleStatus, setRetitleStatus] = useState('');
  const [batchCount, setBatchCount] = useState(50);
  const [hourlyRuns, setHourlyRuns] = useState(() => readHourlyRuns().count);
  const [batchItems, setBatchItems] = useState([]);
  const [thumbQueueCount, setThumbQueueCount] = useState(() => Object.keys(readThumbQueue()).length);
  const [autoHourly, setAutoHourly] = useState(() => {
    try {
      if (localStorage.getItem(HOURLY_STOPPED_KEY) === '1') return false;
      if (new URLSearchParams(window.location.search).get('autohourly') === '1') return true;
      return localStorage.getItem('sl_auto_hourly') === '1';
    } catch { return false; }
  });
  const autoHourlyRef = useRef(null);
  const startAutoHourlyRef = useRef(null);
  const thumbQueueBusyRef = useRef(false);
  const ytClientIdRef = useRef(ytClientId);
  ytClientIdRef.current = ytClientId;
  const audioCreditRef = useRef(audioCredit);
  audioCreditRef.current = audioCredit;
  const usedCombosRef = useRef(new Set(JSON.parse(localStorage.getItem('sl_used_combos') || '[]')));
  const [ffmpegBusy, setFfmpegBusy] = useState(false);
  const [ffmpegProgress, setFfmpegProgress] = useState(0);
  const [customThumb, setCustomThumb] = useState(null);
  const [thumbStatus, setThumbStatus] = useState('');
  const [backingTrack, setBackingTrack] = useState(null); // { name, duration }
  const [trendQuery, setTrendQuery] = useState('');
  const [freqQuery, setFreqQuery] = useState('');
  const [freqCategory, setFreqCategory] = useState('All');
  const [animationQuery, setAnimationQuery] = useState('');
  const [animationSubject, setAnimationSubject] = useState('All');
  const [freqFocus, setFreqFocus] = useState(null); // { index, until }
  useEffect(() => { freqFocusRef.current = freqFocus; }, [freqFocus]);
  const [trendFamily, setTrendFamily] = useState('All');
  const [viralIdeaId, setViralIdeaId] = useState(() => localStorage.getItem('sl_viral_idea_id') || 'auto');
  const [viralCategory, setViralCategory] = useState('All');
  const [viralQuery, setViralQuery] = useState('');
  const [matchSceneToIdea, setMatchSceneToIdea] = useState(() => {
    const saved = localStorage.getItem('sl_match_scene_idea');
    return saved === null ? settings.scene !== 'waterCascade' : saved !== '0';
  });
  const [layoutMode, setLayoutMode] = useState(() => (Number(localStorage.getItem('sl_layout_mode')) === 2 ? 2 : 1));
  const [activeView, setActiveView] = useState(() => localStorage.getItem('sl_active_view') === 'page' ? 'page' : 'studio');
  const [dimensionMode, setDimensionMode] = useState(() =>
    isCinematicScene(settings.scene) || localStorage.getItem('sl_dimension_mode') === '3d' ? '3d' : '2d'
  );
  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const viralIdeaIdRef = useRef(viralIdeaId);
  viralIdeaIdRef.current = viralIdeaId;
  const viralCategoryRef = useRef(viralCategory);
  viralCategoryRef.current = viralCategory;
  const matchSceneRef = useRef(matchSceneToIdea);
  matchSceneRef.current = matchSceneToIdea;
  const dimensionModeRef = useRef(dimensionMode);
  dimensionModeRef.current = dimensionMode;

  const ensureAudio = useCallback(async () => {
    if (!audioRef.current) audioRef.current = new AudioEngine();
    audioRef.current.enabled = soundOnRef.current;
    audioRef.current.updateSettings(settingsRef.current);
    try { await audioRef.current.ensureRunning(); } catch {}
  }, []);

  const applyResolution = useCallback((resKey) => {
    const res = RESOLUTIONS[resKey] || RESOLUTIONS['1080p'];
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = res.width;
    canvas.height = res.height;
  }, []);

  const sceneUnsubRef = useRef(null);
  const initScene = useCallback((nextSettings = settingsRef.current) => {
    const sceneDef = getScene(nextSettings.scene);
    if (!sceneRef.current || sceneRef.current._id !== sceneDef.id) {
      sceneUnsubRef.current?.();
      sceneRef.current = sceneDef.create();
      sceneRef.current._id = sceneDef.id;
      sceneUnsubRef.current = sceneRef.current.onEvent((ev) => {
        audioRef.current?.triggerCollision(ev);
      });
    }
    const activeIdea = resolveIdea(viralIdeaIdRef.current, nextSettings.seed, viralCategoryRef.current);
    const isBrawl = sceneDef.id === 'ballBrawl';
    const isRush = nextSettings.motionProfile === 'hyper-rush';
    const isSmooth = isRush || nextSettings.motionProfile === 'hyper-smooth';
    const isHyper = !isSmooth && (activeIdea?.category === 'hyperdynamic' || nextSettings.scene === 'viralHyperLoop');
    // Ball Brawl has its own camera, shake and HUD; keep the reference animation exact.
    directorRef.current = isBrawl ? null : createDirector(
      `${nextSettings.seed}|${nextSettings.scene}|${nextSettings.palette}|${activeIdea?.category || ''}|${nextSettings.motionProfile || ''}`,
      { category: activeIdea?.category || '', profile: isRush ? 'hyper-rush' : isSmooth ? 'hyper-smooth' : isHyper ? 'hyperdynamic' : 'cinematic', loopSec: 8 }
    );
    const scene = sceneRef.current;
    scene.hideFrequencyOverlay = isBrawl;
    const res = RESOLUTIONS[nextSettings.resolution] || RESOLUTIONS['1080p'];
    const config = {
      ...nextSettings,
      width: res.width,
      height: res.height,
      palette: PALETTES[nextSettings.palette % PALETTES.length],
    };
    scene.init(nextSettings.seed, config);
    sceneClockRef.current = 0;
    if (isCinematicScene(sceneDef.id) && !cinematicErrorRef.current) {
      try {
        if (!cinematicRendererRef.current) cinematicRendererRef.current = new CinematicRenderer();
        cinematicRendererRef.current.setScene({
          sceneId: sceneDef.id,
          seed: nextSettings.seed,
          width: res.width,
          height: res.height,
          palette: config.palette,
          settings: nextSettings,
        });
        cinematicErrorRef.current = false;
      } catch (error) {
        cinematicRendererRef.current?.dispose();
        cinematicRendererRef.current = null;
        if (!cinematicErrorRef.current) {
          setError(`Realistic 3D renderer unavailable; using the standard scene. ${error?.message || error}`);
          cinematicErrorRef.current = true;
        }
      }
    }
    bestThumbRef.current = { score: -1, dataUrl: null };
    lastThumbSampleRef.current = 0;
  }, []);

  const renderFrame = useCallback((alpha = 1) => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene) return;
    const ctx = canvas.getContext('2d');
    const activeSceneId = settingsRef.current.scene;
    const cinematic = cinematicRendererRef.current;
    const dir = directorRef.current?.sample(recordElapsedRef.current || 0) || { zoom: 1, panX: 0, panY: 0, shake: 0, flash: 0 };
    const shake = dir.shake || 0;
    const sx = shake ? (Math.sin((recordElapsedRef.current||0)*47) * shake) : 0;
    const sy = shake ? (Math.cos((recordElapsedRef.current||0)*53) * shake) : 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const z = dir.zoom || 1;
    ctx.translate(canvas.width * 0.5 + sx, canvas.height * 0.5 + sy);
    ctx.scale(z, z);
    ctx.translate(-canvas.width * (0.5 + (dir.panX || 0)), -canvas.height * (0.5 + (dir.panY || 0)));
    let renderedCinematically = false;
    if (dimensionModeRef.current === '3d' && isCinematicScene(activeSceneId) && cinematic?.activeSceneId === activeSceneId) {
      try {
        ctx.drawImage(cinematic.render(), 0, 0, canvas.width, canvas.height);
        renderedCinematically = true;
      } catch (error) {
        cinematic.dispose();
        cinematicRendererRef.current = null;
        if (!cinematicErrorRef.current) {
          setError(`Realistic 3D rendering stopped; using the standard scene. ${error?.message || error}`);
          cinematicErrorRef.current = true;
        }
      }
    }
    if (!renderedCinematically) scene.render(ctx, canvas.width, canvas.height, alpha);
    ctx.restore();
    drawDirectorOverlay(ctx, canvas.width, canvas.height, dir);
    if (dir.flash > 0.001) {
      ctx.save();
      ctx.fillStyle = `rgba(255,255,255,${dir.flash})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    // Draw the viral hook into the recorded canvas itself for the first moments.
    const hook = hookOverlayRef.current;
    if (hook.text && recorderRef.current?.isRecording()) {
      const elapsed = performance.now() - hook.startedAt;
      if (elapsed >= 0 && elapsed < hook.durationMs) {
        const p = elapsed / hook.durationMs;
        const fade = p > 0.72 ? Math.max(0, 1 - (p - 0.72) / 0.28) : 1;
        drawHookOverlay(ctx, canvas.width, canvas.height, hook.text, fade);
      }
    }
    // Frequency overlay (recorded into video)
    const sRef = settingsRef.current;
    const focus = freqFocusRef.current;
    if (!sceneRef.current?.hideFrequencyOverlay) {
      if (focus && (!focus.until || focus.until > Date.now())) {
        const f = FREQUENCIES[Math.max(0, Math.min(FREQUENCIES.length - 1, Number(focus.index) || 0))];
        drawFrequencyFocusCard(ctx, canvas.width, canvas.height, f, 1);
      } else if (sRef?.frequencyEnabled && sRef?.frequencyOverlay) {
        const freq = getActiveFrequency(sRef, recordStartTimeRef.current || 0);
        drawFrequencyOverlay(ctx, canvas.width, canvas.height, freq, 1);
      }
    }
    // Track best thumbnail while recording
    const now = performance.now();
    if (recorderRef.current?.isRecording() && now - lastThumbSampleRef.current >= 250) {
      lastThumbSampleRef.current = now;
      const s = frameScore(ctx, canvas.width, canvas.height);
      if (s > bestThumbRef.current.score) {
        bestThumbRef.current = { score: s, dataUrl: canvasToDataUrl(canvas, 'image/jpeg', 0.9) };
      }
    }
  }, []);

  // Setup loop once
  useEffect(() => {
    if (!authed) return;
    applyResolution(settings.resolution);
    initScene(settings);
    const loop = new FixedLoop({
      fps: 60,
      update: (dt, time) => {
        // Director samples wall-clock time so freeze/slowmo holds stay predictable.
        const dir = directorRef.current?.sample(recordElapsedRef.current || 0);
        const speedMul = dir?.speedMul ?? 1;
        const sdt = dt * speedMul;
        // Let scene scripts react to the same anticipation/payoff track (optional).
        if (sceneRef.current && dir) sceneRef.current._director = dir;
        // Scene clock advances with the directed speed, so slow-mo actually slows the scene.
        sceneClockRef.current = (sceneClockRef.current || 0) + sdt;
        const stime = sceneClockRef.current;
        sceneRef.current?.update(sdt, stime);
        const sceneId = settingsRef.current.scene;
        if (dimensionModeRef.current === '3d' && isCinematicScene(sceneId) && cinematicRendererRef.current?.activeSceneId === sceneId) {
          cinematicRendererRef.current.update(sdt, stime, settingsRef.current);
        }
        // Keep a wall-clock elapsed for director pacing even when not recording.
        if (!recorderRef.current?.isRecording()) {
          recordElapsedRef.current = (recordElapsedRef.current || 0) + dt;
        }
      },
      render: (alpha) => {
        renderFrame(alpha);
      },
      onFrame: () => {
        if (recorderRef.current?.isRecording()) {
          recorderRef.current?.requestFrame?.();
          renderedFramesRef.current += 1;
          const elapsed = (performance.now() - recordStartTimeRef.current) / 1000;
          recordElapsedRef.current = elapsed;
          const whole = elapsed | 0;
          if (whole !== recordElapsedUiRef.current) {
            recordElapsedUiRef.current = whole;
            setRecordElapsed(whole);
          }
          const dur = effectiveDuration(settingsRef.current);
          if (dur > 0 && elapsed >= dur) {
            stopRecordingRef.current?.();
          }
        }
      }
    });
    loopRef.current = loop;
    loop.start();
    setYtMeta(generateMetadata(settings, videoNumber, ideaForCurrent()));

    // Auto-resume scheduled automation unless an earlier failure explicitly stopped it.
    try {
      const stopped = localStorage.getItem(HOURLY_STOPPED_KEY) === '1';
      const wantsHourly = !stopped && (
        localStorage.getItem(HOURLY_FLAG_KEY) === '1'
        || new URLSearchParams(window.location.search).get('autohourly') === '1'
      );
      if (wantsHourly) {
        setTimeout(() => { startAutoHourlyRef.current?.(); }, 1200);
      }
    } catch {}

    // Keep retrying audio on interaction so autoplay blocking can't leave it silent.
    const unlock = () => { if (playingRef.current) ensureAudio(); };
    const onVisible = () => { if (!document.hidden && playingRef.current) ensureAudio(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', onVisible);

    // Do NOT close audio here: React StrictMode runs this cleanup on its
    // development double-mount, which would leave the AudioContext closed.
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', onVisible);
      loop.stop();
      recorderRef.current?.stop();
      cinematicRendererRef.current?.dispose();
      cinematicRendererRef.current = null;
      if (autoHourlyRef.current) { clearInterval(autoHourlyRef.current); autoHourlyRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  // Re-init scene when visual/sim settings that require a rebuild change.
  useEffect(() => {
    if (!authed) return;
    applyResolution(settings.resolution);
    initScene(settings);
    renderFrame(1); // canvas clear on resize/scene change
  }, [authed, settings.seed, settings.scene, settings.palette, settings.resolution, settings.seamlessLoop, settings.duration, settings.battleMode, viralIdeaId, viralCategory, applyResolution, initScene, renderFrame]);

  // Debounce tuning sliders (speed/gravity/count/size) to avoid stutter/flicker while dragging.
  useEffect(() => {
    if (!authed) return;
    if (tuneInitSkipRef.current) { tuneInitSkipRef.current = false; return; }
    clearTimeout(tuneTimerRef.current);
    tuneTimerRef.current = setTimeout(() => {
      initScene(settingsRef.current);
      renderFrame(1);
    }, 180);
    return () => clearTimeout(tuneTimerRef.current);
  }, [authed, settings.speed, settings.gravity, settings.count, settings.size, initScene, renderFrame]);

  // Audio settings update live without resetting the visual scene.
  useEffect(() => {
    if (!authed) return;
    audioRef.current?.updateSettings(settings);
  }, [authed, settings.scale, settings.root, settings.instrument, settings.bpm, settings.volume, settings.ambient, settings.asmr, settings.memeSound, settings.memeLevel, settings.backingLevel]);

  useEffect(() => {
    setYtMeta(generateMetadata(settings, videoNumber, ideaForSettings(settings)));
  }, [settings, videoNumber, viralIdeaId, viralCategory]);

  const updateSetting = (key, value) => setSettings(s => ({ ...s, [key]: value }));
  const updateBallBrawlConfig = (rawCfg) => {
    const nextCfg = rawCfg ? mergeBallBrawlConfig(rawCfg) : mergeBallBrawlConfig(DEFAULT_BALL_BRAWL);
    const next = { ...settingsRef.current, scene: 'ballBrawl', ballBrawl: nextCfg, hookText: nextCfg.hook || '' };
    settingsRef.current = next;
    setSettings(next);
    initScene(next);
    setStatus('Ball Brawl Studio settings updated.');
  };

  const stopFrequencyFocus = useCallback(() => {
    if (freqFocusTimerRef.current) { clearTimeout(freqFocusTimerRef.current); freqFocusTimerRef.current = null; }
    try { audioRef.current?.stopFrequencyTone?.(); } catch {}
    setFreqFocus(null);
  }, []);

  const playFrequencyFocus = useCallback(async (idxArg) => {
    const idx = Math.max(0, Math.min(FREQUENCIES.length - 1, Number(idxArg ?? settingsRef.current.frequencyIndex) || 0));
    const f = FREQUENCIES[idx];
    if (!f) return;
    updateSetting('frequencyIndex', idx);
    updateSetting('frequencyEnabled', true);
    updateSetting('frequencyOverlay', true);
    updateSetting('frequencyAutoCycle', false);
    await ensureAudio();
    try { audioRef.current?.startFrequencyTone?.(f.hz, { durationSec: 60, gain: 0.12 }); } catch {}
    if (freqFocusTimerRef.current) clearTimeout(freqFocusTimerRef.current);
    setFreqFocus({ index: idx, until: Date.now() + 60000 });
    freqFocusTimerRef.current = setTimeout(() => {
      setFreqFocus(null);
      try { audioRef.current?.stopFrequencyTone?.(); } catch {}
      freqFocusTimerRef.current = null;
    }, 60000);
    setStatus(`Playing ${f.hz} Hz — ${f.label} for 1 minute.`);
  }, [ensureAudio]);

  // "Auto" mode picks a fresh hot idea from the selected category for every seed.
  const ideaForSettings = (s) => resolveIdea(viralIdeaId, s.seed, viralCategory);
  const ideaForCurrent = () => resolveIdea(viralIdeaIdRef.current, settingsRef.current.seed, viralCategoryRef.current);
  const hookForSettings = (s) => {
    if (s.hookEnabled === false) return '';
    if (String(s.hookText || '').trim()) return String(s.hookText).trim().slice(0, 90);
    const animationPreset = findAnimationPreset(s);
    if (animationPreset || s.scene === 'waterCascade') {
      const suffix = s.motionProfile === 'hyper-rush' ? ' — HYPER SPEED' : s.motionProfile === 'hyper-smooth' ? ' — HYPER SMOOTH' : ' IN MOTION';
      return `${(animationPreset?.subject || getScene(s.scene).name).toUpperCase()}${suffix}`.slice(0, 90);
    }
    const idea = ideaForSettings(s);
    return ideaHook(idea, {
      ...s,
      sceneName: getScene(s.scene).name,
      paletteName: PALETTES[s.palette % PALETTES.length].name,
      scaleName: SCALES[s.scale]?.name || s.scale,
    });
  };
  const hookForSettingsRef = useRef(hookForSettings);
  hookForSettingsRef.current = hookForSettings;
  const withAudioCredit = (meta) => {
    const credit = audioCreditRef.current.trim();
    if (!credit) return meta;
    return { ...meta, description: `${meta.description}\n\nMusic: ${credit} (YouTube Audio Library).` };
  };

  const selectViralIdea = (id) => {
    const next = id === 'auto' ? 'auto' : (id || 'auto');
    setViralIdeaId(next);
    localStorage.setItem('sl_viral_idea_id', next);
    setStatus(next === 'auto'
      ? 'Viral ideas: auto (fresh idea for each video).'
      : `Viral idea selected: ${VIRAL_IDEA_MAP[next]?.title || next}`);
  };
  const prepareAnimationSelection = (sceneId) => {
    const mode = isCinematicScene(sceneId) ? '3d' : '2d';
    setDimensionMode(mode);
    dimensionModeRef.current = mode;
    localStorage.setItem('sl_dimension_mode', mode);
    if (matchSceneRef.current) {
      setMatchSceneToIdea(false);
      matchSceneRef.current = false;
      localStorage.setItem('sl_match_scene_idea', '0');
    }
  };
  const selectAnimationPreset = (preset) => {
    prepareAnimationSelection(preset.settings.scene);
    if (viralIdeaId !== 'auto') selectViralIdea('auto');
    const next = { ...settingsRef.current, ...preset.settings, motionProfile: preset.settings.motionProfile || '' };
    settingsRef.current = next;
    setSettings(next);
    setStatus(`Animation selected: ${preset.name}.`);
  };
  const rollViralIdea = () => {
    const idea = pickViralIdea(createRng(`roll|${Math.random()}|${Date.now()}`), viralCategory);
    selectViralIdea(idea.id);
  };

  // Keep the animation in sync with the chosen viral format (soft body, race, etc).
  useEffect(() => {
    if (!authed || !matchSceneRef.current) return;
    const s = settingsRef.current;
    const idea = resolveIdea(viralIdeaIdRef.current, s.seed, viralCategoryRef.current);
    const sceneId = sceneForIdea(idea, s.seed);
    if (sceneId && sceneId !== s.scene) {
      setSettings(prev => ({ ...prev, scene: sceneId }));
      if (dimensionModeRef.current === '3d') {
        setDimensionMode('2d');
        localStorage.setItem('sl_dimension_mode', '2d');
      }
      setStatus(`Scene matched to viral idea: ${getScene(sceneId).name}`);
    }
  }, [authed, viralIdeaId, viralCategory, settings.seed]);

  const changeLayout = (mode) => {
    setLayoutMode(mode);
    localStorage.setItem('sl_layout_mode', String(mode));
  };

  const changeView = (view) => {
    setActiveView(view);
    localStorage.setItem('sl_active_view', view);
  };

  const changeDimension = (mode) => {
    if (mode === dimensionMode) return;
    setDimensionMode(mode);
    dimensionModeRef.current = mode;
    localStorage.setItem('sl_dimension_mode', mode);
    const ids = mode === '3d' ? ANIMATION_SCENE_IDS.filter(isCinematicScene).map(id => ({ id })) : [...BASE_SCENE_OPTIONS, ...VIRAL_SCENE_OPTIONS];
    if (!ids.some(s => s.id === settingsRef.current.scene)) {
      updateSetting('scene', ids[0].id);
      setStatus(mode === '3d' ? '3D mode: pick an animated scene below.' : '2D mode: pick a scene below.');
    } else {
      setStatus(mode === '3d' ? '3D mode enabled.' : '2D mode enabled.');
    }
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    soundOnRef.current = next;
    const eng = audioRef.current;
    if (eng) {
      eng.enabled = next;
      if (eng.ctx) eng.master?.gain.setTargetAtTime(next ? settingsRef.current.volume : 0, eng.ctx.currentTime, 0.05);
    }
    // Unlock the AudioContext on the gesture that turns sound back on.
    if (next) ensureAudio();
    setStatus(next ? 'Sound on.' : 'Sound muted.');
  };

  const applyAudioPreset = (name) => {
    const preset = AUDIO_PRESETS[name];
    if (!preset) return;
    setSettings(s => ({ ...s, ...preset }));
    setStatus(`Audio preset applied: ${name}.`);
  };

  const handleBackingTrack = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await ensureAudio();
      const duration = await audioRef.current.loadBackingTrack(file);
      setBackingTrack({ name: file.name, duration });
      setAudioCredit(file.name.replace(/\.[^.]+$/, ''));
      localStorage.setItem('sl_audio_credit', file.name.replace(/\.[^.]+$/, ''));
      setStatus(`Backing track loaded: ${file.name}. It will be mixed into recordings.`);
    } catch (err) {
      setError(`Could not load audio file: ${err?.message || err}`);
    }
    e.target.value = '';
  };

  const handleCustomThumb = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const hook = hookForSettingsRef.current(settingsRef.current);
      const dataUrl = await imageFileToThumbnailDataUrl(file, hook);
      const blob = await dataUrlToBlob(dataUrl);
      setCustomThumb({ name: file.name, dataUrl, blob });
      setThumbStatus(`Custom thumbnail ready: ${file.name}.`);
    } catch (err) {
      setError(`Could not load thumbnail: ${err?.message || err}`);
    }
    e.target.value = '';
  };

  const randomize = useCallback(() => {
    const rng = createRng(randomSeedString());
    const preset = rng.pick(ANIMATION_PRESETS);
    const scale = rng.pick(Object.keys(SCALES));
    const root = rng.pick(Object.keys(ROOT_NOTES));
    const instrument = rng.pick(INSTRUMENTS);
    const bpm = rng.pick([60, 72, 80, 90, 100, 110, 120]);
    const next = {
      ...settingsRef.current,
      ...preset.settings,
      palette: preset.settings.palette,
      scale, root, instrument, bpm,
    };
    prepareAnimationSelection(next.scene);
    setSettings(next);
    setStatus(`Randomized animation: ${preset.name}.`);
    return next;
  }, []);

  const resetSettings = useCallback(() => {
    const next = defaultSettings(randomSeedString());
    setSettings(next);
    setTrendQuery('');
    setTrendFamily('All');
    setStatus('Settings reset to defaults.');
  }, []);

  const togglePlay = useCallback(() => {
    const loop = loopRef.current;
    if (!loop) return;
    if (loop.running) { loop.stop(); setPlaying(false); audioRef.current?.suspend(); }
    else { loop.start(); setPlaying(true); ensureAudio(); }
  }, [ensureAudio]);

  const startRecording = useCallback(async () => {
    if (recorderRef.current?.isRecording()) return;
    setError('');
    await ensureAudio();
    // Ensure loop running
    if (!loopRef.current?.running) { loopRef.current?.start(); setPlaying(true); }
    loopRef.current?.setFastTick?.(true);
    const canvas = canvasRef.current;
    const audioStream = audioRef.current?.getRecordStream();
    const hookText = hookForSettingsRef.current(settingsRef.current);
    hookOverlayRef.current = { text: settingsRef.current.scene === 'ballBrawl' ? '' : hookText, startedAt: performance.now(), durationMs: HOOK_OVERLAY_MS };
    audioRef.current?.startBackingTrack?.({ loop: true });
    const targetDurationMs = effectiveDuration(settingsRef.current) * 1000;
    const rec = new Recorder({ canvas, audioStream, fps: 30, maxDurationMs: targetDurationMs });
    recorderRef.current = rec;
    bestThumbRef.current = { score: -1, dataUrl: canvasToDataUrl(canvas, 'image/jpeg', 0.9) };
    lastThumbSampleRef.current = 0;

    rec.onStop = async ({ blob: rawBlob, mimeType: rawMimeType, durationMs: rawDurationMs, videoWidth, videoHeight }) => {
      // Keep the worker ticker alive between batch items so Chromium does not
      // throttle canvas capture when the batch resumes the next video.
      if (!batchRef.current.active) loopRef.current?.setFastTick?.(false);
      audioRef.current?.stopBackingTrack?.();
      if (recordTimerRef.current) { clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
      if (recordWatchdogRef.current) { clearInterval(recordWatchdogRef.current); recordWatchdogRef.current = null; }
      setRecording(false);
      let blob = rawBlob;
      let mimeType = rawMimeType;
      const targetDurationMs = rec.maxDurationMs || effectiveDuration(settingsRef.current) * 1000;
      const durationMs = Math.min(Math.max(Number(rawDurationMs) || targetDurationMs, 1), targetDurationMs);
      const capturedFrames = renderedFramesRef.current;
      recordElapsedRef.current = 0;
      recordElapsedUiRef.current = 0;
      setRecordElapsed(0);
      // Background tabs throttle animation frames. Repair sparse captures into
      // a constant-frame-rate MP4 instead of uploading a malformed WebM.
      const expectedFrames = Math.max(30, Math.round(durationMs / 1000 * 3));
      if (capturedFrames < expectedFrames) {
        try {
          setStatus(`Repairing sparse capture (${capturedFrames} frames)...`);
          let timer = null;
          blob = await Promise.race([
            repairToMp4(blob, durationMs, (p) => setFfmpegProgress(p)),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                killFfmpeg();
                reject(new Error('MP4 repair timed out (ffmpeg worker reset).'));
              }, 45000);
            }),
          ]).finally(() => { if (timer) clearTimeout(timer); });
          mimeType = 'video/mp4';
          setStatus('Recording repaired to MP4.');
        } catch (e) {
          const message = `Sparse recording could not be repaired (${capturedFrames} frames): ${e?.message || e}`;
          setError(message);
          setStatus(message);
          if (batchRef.current.active) {
            const idx = batchRef.current.index;
            const items = [...batchRef.current.items];
            const retries = ((items[idx]?.retries || 0) + 1);
            if (items[idx]) { items[idx].status = 'active'; items[idx].retries = retries; }
            batchRef.current.items = items;
            setBatchItems([...items]);
            persistBatchState({ active: true, index: idx, items });
            if (retries <= 2) {
              // Re-record this item instead of aborting the whole batch.
              setStatus(`Sparse capture on item ${idx + 1}; retrying recording (${retries}/2)...`);
              setTimeout(() => {
                if (!batchRef.current.active) return;
                const item = batchRef.current.items[idx];
                const retrySettings = {
                  ...settingsRef.current,
                  ...batchAnimationSettings(item),
                  resolution: 'shorts',
                  duration: effectiveDuration({ ...settingsRef.current, ...batchAnimationSettings(item) }),
                };
                settingsRef.current = retrySettings;
                setSettings(retrySettings);
                initScene(retrySettings);
                setTimeout(() => { if (batchRef.current.active) startRecording(); }, 600);
              }, 1200);
              return;
            }
            if (items[idx]) items[idx].status = 'pending';
            for (let j = idx + 1; j < items.length; j++) {
              if (items[j].status === 'queued' || items[j].status === 'active') items[j].status = 'pending';
            }
            batchRef.current.active = false;
            loopRef.current?.setFastTick?.(false);
            releaseBatchLease();
            batchRef.current.items = items;
            setBatchItems([...items]);
            persistBatchState({ active: false, index: idx, items, stoppedReason: 'repair-failed' });
          }
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      let thumb = bestThumbRef.current.dataUrl;
      if (!thumb) thumb = canvasToDataUrl(canvas, 'image/jpeg', 0.9);
      let thumbYt = null;
      try {
        const hookFrame = captureHookFrameDataUrl(canvas, hookText);
        thumbYt = await makeYouTubeThumbnailDataUrl(hookFrame, hookText);
      } catch (e) {
        try { thumbYt = await makeYouTubeThumbnailDataUrl(thumb, hookText); } catch { thumbYt = null; }
      }
      setLastRecording(prev => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          blob, mimeType, durationMs, videoWidth, videoHeight, url,
          thumbnail: thumb,
          thumbnailYt: thumbYt,
          hook: hookText,
          name: fileBaseName(settingsRef.current) + '.' + extForMime(mimeType),
        };
      });
      setStatus(`Recording complete (${(durationMs / 1000).toFixed(1)}s).`);
      setVideoNumber(n => { const next = n + 1; localStorage.setItem('sl_video_number', String(next)); return next; });
      // Auto-generate flow
      if (autoGenerateRef.current) {
        autoGenerateRef.current = false;
        saveBlob(blob, fileBaseName(settingsRef.current) + '.' + extForMime(mimeType), saveDirHandleRef.current);
      }
      // Scheduled auto-upload flow
      if (hourlyJobRef.current.pendingUpload) {
        hourlyJobRef.current.pendingUpload = false;
        const clientId = (localStorage.getItem('sl_yt_client_id') || ytClientId || DEFAULT_YT_CLIENT_ID || '').trim();
        if (clientId) {
          try {
            setYtStatus('Uploading scheduled video...');
            setYtProgress(0);
            const file = new File([blob], fileBaseName(settingsRef.current) + '.' + extForMime(mimeType), { type: mimeType || 'video/webm' });
            const meta = withAudioCredit(generateMetadata(settingsRef.current, Math.max(1, Number(localStorage.getItem('sl_video_number') || '1')), ideaForCurrent()));
            const thumbnail = thumbYt ? await dataUrlToBlob(thumbYt) : null;
            const video = await uploadVideo({
              clientId,
              file,
              durationMs,
              videoWidth,
              videoHeight,
              metadata: meta,
              privacyStatus: ytPrivacy,
              madeForKids: ytKids,
              categoryId: ytCategory,
              thumbnail,
              onProgress: (p) => setYtProgress(p),
            });
            if (video?.id && thumbYt) { const n = queueThumbnail(video.id, thumbYt); if (n) setThumbQueueCount(n); }
            setYtStatus(`Scheduled video uploaded${video?.id ? ` (${video.id})` : ''}${video?.thumbnailError ? ' · thumbnail queued for retry' : ''}.`);
            setYtProgress(1);
          } catch (e) {
            if (isUploadLimitExceeded(e)) {
              setYtStatus('');
              setError('YouTube channel daily upload limit reached. Scheduled uploads stopped. Try again after the limit resets or verification is approved.');
              stopAutoHourly('Scheduled uploads stopped after a YouTube upload error.');
            } else {
              setError(`Scheduled upload failed: ${e?.message || e}`);
              setYtStatus('');
              stopAutoHourly('Scheduled uploads stopped after an upload error.');
            }
          }
        } else {
          setError('Scheduled upload stopped: enter a YouTube OAuth Client ID and authorize uploads.');
          stopAutoHourly('Scheduled uploads stopped because YouTube authorization is missing.');
        }
      }
      // Batch flow
      if (batchRef.current.active) {
        const idx = batchRef.current.index;
        const items = [...batchRef.current.items];
        const currentItem = items[idx];
        const itemKey = currentItem ? batchItemKey(currentItem) : '';
        const fileName = fileBaseName(settingsRef.current) + '.' + extForMime(mimeType);
        if (currentItem) { currentItem.status = 'recorded'; currentItem.file = fileName; }
        batchRef.current.items = items;
        setBatchItems([...items]);
        persistBatchState({ active: true, index: idx, items });
        // Await local save so large 60s blobs don't pile up across batch items.
        try { await saveBlob(blob, fileName, saveDirHandleRef.current); } catch (e) { console.warn('Local batch save failed:', e); }

        const clientId = (localStorage.getItem('sl_yt_client_id') || ytClientId || DEFAULT_YT_CLIENT_ID || '').trim();
        let limitExceeded = false;
        let uploadedVideoId = currentItem?.videoId || '';
        if (clientId && !uploadedVideoId) {
          try {
            setYtStatus(`Uploading batch item ${idx + 1}/${items.length}...`);
            setYtProgress(0);
            const file = new File([blob], fileName, { type: mimeType || 'video/webm' });
            const meta = withAudioCredit(generateMetadata(settingsRef.current, Math.max(1, Number(localStorage.getItem('sl_video_number') || '1')), ideaForCurrent()));
            const thumbnail = thumbYt ? await dataUrlToBlob(thumbYt) : null;
            let video = null;
            let lastUploadError = null;
            for (let attempt = 1; attempt <= 2 && !video; attempt++) {
              try {
                if (attempt > 1) setYtStatus(`Retrying upload for batch item ${idx + 1}/${items.length} (${attempt}/2)...`);
                uploadAbortRef.current?.abort?.();
                uploadAbortRef.current = new AbortController();
                video = await uploadVideo({
                  clientId,
                  file,
                  durationMs,
                  videoWidth,
                  videoHeight,
                  metadata: meta,
                  privacyStatus: ytPrivacy,
                  madeForKids: ytKids,
                  categoryId: ytCategory,
                  thumbnail,
                  onProgress: (p) => setYtProgress(p),
                  signal: uploadAbortRef.current.signal,
                });
              } catch (err) {
                lastUploadError = err;
                if (err?.name === 'AbortError' || err?.cancelled) throw err;
                if (isUploadLimitExceeded(err)) throw err;
                if (attempt === 2) throw err;
              }
            }
            if (!video) throw lastUploadError || new Error('Upload failed');
            if (video?.id && thumbYt) { const n = queueThumbnail(video.id, thumbYt); if (n) setThumbQueueCount(n); }
            uploadedVideoId = video?.id || '';
            if (currentItem) {
              currentItem.status = 'uploaded';
              currentItem.videoId = uploadedVideoId;
            }
            if (itemKey) saveBatchUpload(itemKey, { status: 'uploaded', videoId: uploadedVideoId, file: fileName });
            setYtStatus(`Uploaded batch item ${idx + 1}/${items.length}${uploadedVideoId ? ` (${uploadedVideoId})` : ''}${video?.thumbnailError ? ' · thumbnail queued for retry' : ''}.`);
            setYtProgress(1);
            // Release the 60s blob/object URL before recording the next episode.
            setLastRecording(prev => {
              if (prev?.url) URL.revokeObjectURL(prev.url);
              return null;
            });
          } catch (e) {
            if (e?.name === 'AbortError' || e?.cancelled) {
              if (currentItem) currentItem.status = 'pending-upload';
              if (itemKey) saveBatchUpload(itemKey, { status: 'pending-upload', file: fileName, error: 'cancelled' });
              for (let j = idx + 1; j < items.length; j++) {
                if (items[j].status === 'queued' || items[j].status === 'active') items[j].status = 'pending';
              }
              batchRef.current.active = false;
              loopRef.current?.setFastTick?.(false);
              releaseBatchLease();
              batchRef.current.items = items;
              setBatchItems([...items]);
              persistBatchState({ active: false, index: idx, items, stoppedReason: 'user' });
              setYtStatus('');
              setStatus('Upload cancelled. Pending videos saved for resume.');
              return;
            }
            if (isUploadLimitExceeded(e)) {
              limitExceeded = true;
              if (currentItem) currentItem.status = 'pending-upload';
              if (itemKey) saveBatchUpload(itemKey, { status: 'pending-upload', file: fileName, error: 'uploadLimitExceeded' });
              for (let j = idx + 1; j < items.length; j++) {
                if (items[j].status === 'queued' || items[j].status === 'active') items[j].status = 'pending';
              }
              batchRef.current.active = false;
              releaseBatchLease();
              batchRef.current.items = items;
              setBatchItems([...items]);
              persistBatchState({ active: false, index: idx, items, stoppedReason: 'uploadLimitExceeded' });
              setYtStatus('');
              setError('YouTube channel daily upload limit reached. Batch stopped. Pending videos were saved and can be resumed after the limit resets/verification is approved.');
            } else {
              if (currentItem) currentItem.status = 'upload-failed';
              if (itemKey) saveBatchUpload(itemKey, { status: 'upload-failed', file: fileName, error: e?.message || String(e) });
              setError(`Batch upload failed at item ${idx + 1}: ${e?.message || e}`);
              setYtStatus('');
            }
          }
        } else if (uploadedVideoId) {
          if (currentItem) currentItem.status = 'uploaded';
          setYtStatus(`Batch item ${idx + 1}/${items.length} already uploaded (${uploadedVideoId}).`);
        }

        batchRef.current.items = items;
        setBatchItems([...items]);
        persistBatchState({ active: batchRef.current.active, index: idx, items, stoppedReason: batchRef.current.active ? undefined : 'stopped' });
        if (!batchRef.current.active) return;

        // Advance to next item that still needs work (skip already-uploaded).
        let nextIdx = idx + 1;
        while (nextIdx < items.length && items[nextIdx].videoId) {
          items[nextIdx].status = 'uploaded';
          nextIdx++;
        }
        if (nextIdx < items.length) {
          batchRef.current.index = nextIdx;
          items[nextIdx].status = 'active';
          batchRef.current.items = items;
          setBatchItems([...items]);
          persistBatchState({ active: true, index: nextIdx, items });
          const nextItem = items[nextIdx];
          const nextSettings = {
            ...settingsRef.current,
            ...batchAnimationSettings(nextItem),
            motionProfile: items[nextIdx].motionProfile || '',
            resolution: 'shorts',
          };
          prepareAnimationSelection(nextSettings.scene);
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          applyResolution(nextSettings.resolution);
          initScene(nextSettings);
          setTimeout(() => { if (batchRef.current.active) startRecording(); }, clientId ? 1200 : 400);
        } else {
          batchRef.current.active = false;
          loopRef.current?.setFastTick?.(false);
          releaseBatchLease();
          persistBatchState({ active: false, index: idx, items, stoppedReason: 'complete' });
          setStatus(clientId ? 'Batch complete (recorded + upload attempted).' : 'Batch complete.');
        }
      }
    };
    rec.onError = (e) => {
      loopRef.current?.setFastTick?.(false);
      if (recordTimerRef.current) { clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
      if (recordWatchdogRef.current) { clearInterval(recordWatchdogRef.current); recordWatchdogRef.current = null; }
      setError(`Recording error: ${e?.message || e}`);
      setRecording(false);
      if (batchRef.current.active) {
        batchRef.current.active = false;
        loopRef.current?.setFastTick?.(false);
        releaseBatchLease();
        const items = (batchRef.current.items || []).map(it => (it.status === 'active' || it.status === 'queued') ? { ...it, status: 'pending' } : it);
        batchRef.current.items = items;
        setBatchItems([...items]);
        persistBatchState({ active: false, index: batchRef.current.index || 0, items, stoppedReason: 'recording-error' });
      }
    };

    try {
      rec.start(1000);
      recordStartTimeRef.current = performance.now();
      recordElapsedRef.current = 0;
      recordElapsedUiRef.current = 0;
      renderedFramesRef.current = 0;
      if (recordTimerRef.current) clearTimeout(recordTimerRef.current);
      if (recordWatchdogRef.current) clearInterval(recordWatchdogRef.current);
      // Wall-clock stop: requestAnimationFrame can be throttled to a crawl in
      // background tabs, so never rely on it to end a Shorts recording.
      recordTimerRef.current = setTimeout(() => stopRecordingRef.current?.(), targetDurationMs + 250);
      // Independent watchdog: force-stop if rAF and the single timeout both stall.
      recordWatchdogRef.current = setInterval(() => {
        const recNow = recorderRef.current;
        if (recNow?.isRecording() && performance.now() - recordStartTimeRef.current >= targetDurationMs + 500) {
          try { recNow.stop(); } catch (e) { console.warn('Watchdog stop failed', e); }
        }
      }, 1000);
      setRecordElapsed(0);
      setRecording(true);
      setStatus('Recording...');
    } catch (e) {
      if (recordTimerRef.current) { clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
      if (recordWatchdogRef.current) { clearInterval(recordWatchdogRef.current); recordWatchdogRef.current = null; }
      setError(e.message || String(e));
    }
  }, [ensureAudio]);

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current) { clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
    if (recordWatchdogRef.current) { clearInterval(recordWatchdogRef.current); recordWatchdogRef.current = null; }
    try { recorderRef.current?.stop(); } catch (e) { console.warn('stopRecording failed', e); }
  }, []);
  useEffect(() => { stopRecordingRef.current = stopRecording; }, [stopRecording]);

  const handleRecordToggle = useCallback(() => {
    if (recorderRef.current?.isRecording()) stopRecording();
    else startRecording();
  }, [startRecording, stopRecording]);

  const handleNewSeed = useCallback(() => {
    updateSetting('seed', randomSeedString());
    setStatus('New seed generated.');
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); handleRecordToggle(); }
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); handleNewSeed(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, handleRecordToggle, handleNewSeed]);

  useEffect(() => {
    const saved = readBatchState();
    if (saved?.items?.length && !batchRef.current.active) setBatchItems(saved.items);
  }, []);

  const handleAutoGenerate = async () => {
    autoGenerateRef.current = true;
    const next = randomize();
    settingsRef.current = next;
    applyResolution(next.resolution);
    initScene(next);
    setStatus('Auto-generating: randomizing and recording...');
    setTimeout(() => startRecording(), 350);
  };

  const startBatch = async (countArg, options = {}) => {
    const smooth = !!options.smooth;
    const profile = options.profile || (smooth ? 'hyper-smooth' : '');
    const presetPool = options.presetPool || ANIMATION_PRESETS;
    const n = Number(countArg ?? batchCount);
    if (!Number.isInteger(n) || n < 1 || n > 400) {
      setError('Enter a whole number between 1 and 400 for Batch count.');
      return;
    }
    if (!acquireBatchLease()) {
      setError('Another app tab is already running a batch. Keep only one SatisfyLoop tab open and stop it there first.');
      return;
    }
    const uploads = readBatchUploads();
    const presetOrder = shuffleAnimationPresets(presetPool);
    const freshPresets = presetOrder.filter(preset => !uploads[batchItemKey(preset.settings)]?.videoId);
    const orderedPresets = [...freshPresets, ...presetOrder.filter(preset => uploads[batchItemKey(preset.settings)]?.videoId)];
    const items = Array.from({ length: n }, (_, i) => {
      const preset = orderedPresets[i % orderedPresets.length];
      const key = batchItemKey(preset.settings);
      const prev = uploads[key];
      return {
        ...preset.settings,
        presetId: preset.id,
        presetName: preset.name,
        motionProfile: profile,
        status: i === 0 ? 'active' : 'queued',
        file: prev?.file || '',
        videoId: prev?.videoId || '',
      };
    });
    // Skip any already-uploaded leading items
    let startIdx = 0;
    while (startIdx < items.length && items[startIdx].videoId) { items[startIdx].status = 'uploaded'; startIdx++; }
    if (startIdx >= items.length) {
      setBatchItems(items);
      persistBatchState({ active: false, index: items.length - 1, items, stoppedReason: 'complete' });
      setStatus('Batch complete: all items already uploaded.');
      return;
    }
    items[startIdx].status = 'active';
    for (let i = startIdx + 1; i < items.length; i++) if (!items[i].videoId) items[i].status = 'queued';
    batchRef.current = { active: true, items, index: startIdx };
    setBatchItems([...items]);
    persistBatchState({ active: true, index: startIdx, items });
    const nextSettings = {
      ...settingsRef.current,
      ...batchAnimationSettings(items[startIdx]),
      motionProfile: profile,
      resolution: 'shorts',
      duration: effectiveDuration({ ...settingsRef.current, ...batchAnimationSettings(items[startIdx]) }),
    };
    prepareAnimationSelection(nextSettings.scene);
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    applyResolution(nextSettings.resolution);
    initScene(nextSettings);
    setStatus(`Batch started: ${n} ${profile === 'hyper-rush' ? 'hyper-speed ' : smooth ? 'hyper-smooth ' : ''}shorts.`);
    setTimeout(() => startRecording(), 400);
  };

  const resumeBatch = () => {
    const state = readBatchState();
    if (!state?.items?.length) { setError('No saved batch to resume.'); return; }
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (!acquireBatchLease()) {
      setError('Another app tab is already running a batch. Keep only one SatisfyLoop tab open and stop it there first.');
      return;
    }
    const uploads = readBatchUploads();
    const items = state.items.map(it => {
      const prev = uploads[batchItemKey(it)] || {};
      const videoId = it.videoId || prev.videoId || '';
      return { ...it, videoId, file: it.file || prev.file || '', status: videoId ? 'uploaded' : (it.status === 'uploaded' ? 'pending' : it.status) };
    });
    let idx = Math.max(0, Math.min(state.index || 0, items.length - 1));
    // find next not-uploaded
    while (idx < items.length && items[idx].videoId) { items[idx].status = 'uploaded'; idx++; }
    if (idx >= items.length) {
      setBatchItems(items);
      persistBatchState({ active: false, index: items.length - 1, items, stoppedReason: 'complete' });
      setStatus('Batch already complete: all items uploaded.');
      return;
    }
    items[idx].status = 'active';
    for (let i = idx + 1; i < items.length; i++) if (!items[i].videoId && items[i].status !== 'pending') items[i].status = items[i].status === 'pending-upload' ? 'pending' : 'queued';
    for (let i = idx + 1; i < items.length; i++) if (!items[i].videoId && (items[i].status === 'queued' || items[i].status === 'active')) items[i].status = 'queued';
    items[idx].status = 'active';
    batchRef.current = { active: true, items, index: idx };
    setBatchItems([...items]);
    persistBatchState({ active: true, index: idx, items });
    const nextSettings = {
      ...settingsRef.current,
      ...batchAnimationSettings(items[idx]),
      motionProfile: items[idx].motionProfile || '',
      resolution: 'shorts',
      duration: effectiveDuration({ ...settingsRef.current, ...batchAnimationSettings(items[idx]) }),
    };
    prepareAnimationSelection(nextSettings.scene);
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    applyResolution(nextSettings.resolution);
    initScene(nextSettings);
    setStatus(`Resuming batch at item ${idx + 1}/${items.length}.`);
    setTimeout(() => startRecording(), 400);
  };

  const startBulkUpload = async () => {
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    await startBatch(batchCount);
  };

  const startStyleBatch = async () => {
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    await startBatch(batchCount);
  };

  const startHyperSmoothBatch = async () => {
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    await startBatch(batchCount, { smooth: true });
  };

  const startHyperSpeedBatch = async () => {
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    const hyperIds = new Set(HYPER_SCENES.map(s => s.id));
    const presetPool = ANIMATION_PRESETS.filter(p => hyperIds.has(p.settings.scene) && p.settings.motionProfile === 'hyper-rush');
    await startBatch(batchCount, { profile: 'hyper-rush', presetPool });
  };

  const startBallBrawlBatch = async () => {
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    const n = Number(batchCount);
    if (!Number.isInteger(n) || n < 1 || n > 400) {
      setError('Enter a whole number between 1 and 400 for Batch count.');
      return;
    }
    if (!acquireBatchLease()) {
      setError('Another app tab is already running a batch. Keep only one SatisfyLoop tab open and stop it there first.');
      return;
    }
    const uploads = readBatchUploads();
    const items = BALL_BRAWL_BATCH_ITEMS.slice(0, Math.min(n, BALL_BRAWL_BATCH_ITEMS.length)).map((ep, i) => {
      const key = batchItemKey(ep);
      const prev = uploads[key];
      return {
        ...ep,
        status: i === 0 ? 'active' : 'queued',
        file: prev?.file || '',
        videoId: prev?.videoId || '',
      };
    });
    let startIdx = 0;
    while (startIdx < items.length && items[startIdx].videoId) { items[startIdx].status = 'uploaded'; startIdx++; }
    if (startIdx >= items.length) {
      setBatchItems(items);
      persistBatchState({ active: false, index: items.length - 1, items, stoppedReason: 'complete' });
      setStatus(`Ball Brawl batch complete: all ${items.length} episodes already uploaded.`);
      return;
    }
    items[startIdx].status = 'active';
    for (let i = startIdx + 1; i < items.length; i++) if (!items[i].videoId) items[i].status = 'queued';
    batchRef.current = { active: true, items, index: startIdx };
    setBatchItems([...items]);
    persistBatchState({ active: true, index: startIdx, items, series: 'ballBrawl' });
    const nextSettings = {
      ...settingsRef.current,
      ...batchAnimationSettings(items[startIdx]),
      resolution: 'shorts',
      duration: effectiveDuration({ ...settingsRef.current, ...batchAnimationSettings(items[startIdx]) }),
    };
    prepareAnimationSelection(nextSettings.scene);
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    applyResolution(nextSettings.resolution);
    initScene(nextSettings);
    setStatus(`Ball Brawl batch started: episode ${startIdx + 1}/${items.length}.`);
    setTimeout(() => startRecording(), 400);
  };

  const stopBatch = () => {
    batchRef.current.active = false;
    loopRef.current?.setFastTick?.(false);
    releaseBatchLease();
    try { uploadAbortRef.current?.abort?.(); } catch {}
    uploadAbortRef.current = null;
    setBatchItems(items => {
      const next = items.map(it => (it.status === 'active' || it.status === 'queued' || it.status === 'recorded') ? { ...it, status: 'pending' } : it);
      persistBatchState({ active: false, index: batchRef.current.index || 0, items: next, stoppedReason: 'user' });
      return next;
    });
    if (recorderRef.current?.isRecording()) stopRecording();
    setYtStatus('');
    setStatus('Batch stopped. Pending videos saved for resume.');
  };

  const pickUniqueCombo = () => {
    for (const preset of shuffleAnimationPresets()) {
      const settings = preset.settings;
      const key = batchItemKey(settings);
      if (usedCombosRef.current.has(key)) continue;
      usedCombosRef.current.add(key);
      const arr = Array.from(usedCombosRef.current).slice(-2000);
      usedCombosRef.current = new Set(arr);
      localStorage.setItem('sl_used_combos', JSON.stringify(arr));
      return { settings, key, presetId: preset.id, name: preset.name };
    }
    const allSceneIds = [...BASE_SCENE_OPTIONS, ...VIRAL_SCENE_OPTIONS, ...TREND_SCENE_OPTIONS, ...(typeof THREE_D_SCENE_OPTIONS !== 'undefined' ? THREE_D_SCENE_OPTIONS : [])].map(s => s.id);
    for (let i = 0; i < 200; i++) {
      const scene = allSceneIds[Math.floor(Math.random() * allSceneIds.length)] || settingsRef.current.scene;
      const palette = Math.floor(Math.random() * PALETTES.length);
      const seed = randomSeedString();
      const key = `${scene}|${palette}|${seed}`;
      if (!usedCombosRef.current.has(key)) {
        usedCombosRef.current.add(key);
        const arr = Array.from(usedCombosRef.current).slice(-2000);
        usedCombosRef.current = new Set(arr);
        localStorage.setItem('sl_used_combos', JSON.stringify(arr));
        return { settings: { scene, palette, seed }, key, name: getScene(scene).name };
      }
    }
    const fallback = { scene: settingsRef.current.scene, palette: Math.floor(Math.random() * PALETTES.length), seed: randomSeedString() };
    return { settings: fallback, key: `${fallback.scene}|${fallback.palette}|${fallback.seed}`, name: getScene(fallback.scene).name };
  };

  const runHourlyJob = async ({ force = false } = {}) => {
    if (recorderRef.current?.isRecording() || batchRef.current.active) return;
    if (localStorage.getItem(HOURLY_STOPPED_KEY) === '1') return;
    const claimRun = () => {
      const last = Number(localStorage.getItem('sl_hourly_last_run_at') || '0');
      if (!force && last && Date.now() - last < AUTO_COOLDOWN_MS) return false;
      localStorage.setItem('sl_hourly_last_run_at', String(Date.now()));
      return true;
    };
    let claimed = false;
    try {
      if (navigator.locks?.request) {
        claimed = await navigator.locks.request('satisfyloop-scheduled-upload', { ifAvailable: true }, lock => {
          return lock ? claimRun() : false;
        });
      } else {
        claimed = claimRun();
      }
    } catch (e) {
      setError(`Could not claim the scheduled upload slot: ${e?.message || e}`);
      stopAutoHourly('Scheduled uploads stopped because local scheduling state is unavailable.');
      return;
    }
    if (!claimed) {
      if (!force) setStatus('Scheduled run skipped: another tab already claimed this slot.');
      return;
    }
    const runs = readHourlyRuns();
    if (runs.count >= HOURLY_LIMIT) {
      setStatus(`Daily scheduled limit reached (${HOURLY_LIMIT}/${HOURLY_LIMIT}). Resets tomorrow.`);
      return;
    }
    const nextRuns = { date: runs.date, count: runs.count + 1 };
    writeHourlyRuns(nextRuns);
    setHourlyRuns(nextRuns.count);
    const combo = pickUniqueCombo();
    const next = {
      ...settingsRef.current,
      ...combo.settings,
      resolution: 'shorts',
      duration: shortsDuration(settingsRef.current.duration || 30),
    };
    prepareAnimationSelection(next.scene);
    settingsRef.current = next;
    setSettings(next);
    applyResolution(next.resolution);
    initScene(next);
    hourlyJobRef.current.pendingUpload = true;
    setStatus(`Scheduled video ${nextRuns.count}/${HOURLY_LIMIT}: ${combo.name} / ${combo.settings.seed}`);
    setTimeout(() => {
      if (!hourlyJobRef.current.pendingUpload || recorderRef.current?.isRecording()) return;
      const shortSettings = {
        ...settingsRef.current,
        resolution: 'shorts',
        duration: shortsDuration(settingsRef.current.duration || 30),
      };
      settingsRef.current = shortSettings;
      setSettings(shortSettings);
      applyResolution(shortSettings.resolution);
      initScene(shortSettings);
      startRecording();
    }, 400);
  };

  const stopAutoHourly = (message = 'Scheduled uploads stopped.') => {
    if (autoHourlyRef.current) { clearInterval(autoHourlyRef.current); autoHourlyRef.current = null; }
    localStorage.removeItem(HOURLY_FLAG_KEY);
    localStorage.setItem(HOURLY_STOPPED_KEY, '1');
    setAutoHourly(false);
    setStatus(message);
  };

  const startAutoHourly = ({ force = false } = {}) => {
    if (autoHourlyRef.current) return;
    if (!(ytClientIdRef.current || localStorage.getItem('sl_yt_client_id'))) {
      setError('Enter your YouTube OAuth Client ID before starting scheduled uploads.');
      stopAutoHourly('Scheduled uploads paused until YouTube OAuth is configured.');
      return;
    }
    localStorage.removeItem(HOURLY_STOPPED_KEY);
    localStorage.setItem(HOURLY_FLAG_KEY, '1');
    setAutoHourly(true);
    setStatus(`Scheduled uploads enabled (every 30 minutes, up to ${HOURLY_LIMIT}/day).`);
    runHourlyJob({ force });
    autoHourlyRef.current = setInterval(() => { runHourlyJob(); }, AUTO_INTERVAL_MS);
  };
  startAutoHourlyRef.current = startAutoHourly;

  const flushThumbnailQueue = useCallback(async () => {
    if (thumbQueueBusyRef.current || !hasCachedAccessToken()) return;
    const clientId = ytClientIdRef.current || localStorage.getItem('sl_yt_client_id') || '';
    if (!clientId) return;
    const queue = readThumbQueue();
    const ids = Object.keys(queue);
    setThumbQueueCount(ids.length);
    if (!ids.length) return;
    thumbQueueBusyRef.current = true;
    setThumbStatus(`Retrying ${ids.length} thumbnail${ids.length === 1 ? '' : 's'}...`);
    for (const videoId of ids) {
      const item = queue[videoId];
      try {
        const image = await dataUrlToBlob(item.dataUrl);
        await uploadThumbnail({ clientId, videoId, image });
        delete queue[videoId];
        writeThumbQueue(queue);
        setThumbQueueCount(Object.keys(queue).length);
        setThumbStatus(`Custom thumbnail set for ${videoId}.`);
      } catch (e) {
        const attempts = Number(item.attempts || 0) + 1;
        queue[videoId] = {
          ...item,
          attempts,
          lastError: e?.message || String(e),
          updatedAt: Date.now(),
        };
        if (attempts >= 6) delete queue[videoId];
        writeThumbQueue(queue);
        setThumbQueueCount(Object.keys(queue).length);
      }
    }
    thumbQueueBusyRef.current = false;
    if (!Object.keys(queue).length) setThumbStatus('All queued thumbnails processed.');
  }, []);

  useEffect(() => {
    const first = setTimeout(() => { flushThumbnailQueue(); }, 20_000);
    const interval = setInterval(() => { flushThumbnailQueue(); }, 10 * 60_000);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, [flushThumbnailQueue]);

  const downloadRecording = () => {
    if (!lastRecording) return;
    saveBlob(lastRecording.blob, lastRecording.name || 'satisfyloop.webm', saveDirHandleRef.current);
  };

  const downloadThumb = () => {
    const thumb = lastRecording?.thumbnailYt || lastRecording?.thumbnail;
    if (!thumb) return;
    const a = document.createElement('a');
    a.href = thumb;
    a.download = (lastRecording.name || 'satisfyloop').replace(/\.[^.]+$/, '') + '-thumb.jpg';
    a.click();
  };

  const deleteRecording = () => {
    setLastRecording(prev => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setYtProgress(null);
    setYtStatus('');
    setStatus('Recording deleted.');
  };

  const retakeRecording = async () => {
    setLastRecording(prev => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setYtProgress(null);
    setYtStatus('');
    setStatus('Retaking recording...');
    await startRecording();
  };

  const convertMp4 = async () => {
    if (!lastRecording?.blob) return;
    setFfmpegBusy(true); setFfmpegProgress(0); setError('');
    try {
      const mp4 = await convertToMp4(lastRecording.blob, setFfmpegProgress);
      saveBlob(mp4, (lastRecording.name || 'satisfyloop.webm').replace(/\.[^.]+$/, '') + '.mp4', saveDirHandleRef.current);
      setStatus('MP4 conversion complete.');
    } catch (e) {
      setError(`MP4 conversion failed: ${e.message || e}. You can still download the WebM.`);
    } finally {
      setFfmpegBusy(false);
    }
  };

  const saveYtClientId = (val) => {
    const next = (val || DEFAULT_YT_CLIENT_ID).trim();
    setYtClientId(next);
    localStorage.setItem('sl_yt_client_id', next);
    ytClientIdRef.current = next;
  };

  const authorizeYouTube = async () => {
    const clientId = (ytClientId || localStorage.getItem('sl_yt_client_id') || DEFAULT_YT_CLIENT_ID).trim();
    if (!clientId) { setError('Enter a Google OAuth Client ID first.'); return; }
    if (clientId !== ytClientId) setYtClientId(clientId);
    setYtAuthBusy(true);
    setYtAuthStatus('');
    setError('');
    try {
      await getAccessToken(ytClientId);
      setYtAuthStatus('YouTube upload access authorized in this browser. Google may require you to renew access after it expires.');
    } catch (e) {
      setError(`YouTube authorization failed: ${e?.message || e}`);
    } finally {
      setYtAuthBusy(false);
    }
  };

  const handleUpload = async () => {
    if (!lastRecording?.blob) { setError('Record a video first.'); return; }
    if (!ytClientId) { setError('Enter a Google OAuth Client ID in the YouTube panel.'); return; }
    setError(''); setYtStatus('Uploading...'); setYtProgress(0);
    try {
      const file = new File([lastRecording.blob], lastRecording.name || 'satisfyloop.webm', { type: lastRecording.mimeType || 'video/webm' });
      let thumbDataUrl = customThumb?.dataUrl || lastRecording.thumbnailYt || null;
      if (!thumbDataUrl && lastRecording.thumbnail) {
        thumbDataUrl = await makeYouTubeThumbnailDataUrl(lastRecording.thumbnail, lastRecording.hook || ytMeta.hook || '');
      }
      const thumbnail = customThumb?.blob || (thumbDataUrl ? await dataUrlToBlob(thumbDataUrl) : null);
      uploadAbortRef.current?.abort?.();
      uploadAbortRef.current = new AbortController();
      const video = await uploadVideo({
        clientId: ytClientId,
        file,
        durationMs: lastRecording.durationMs,
        videoWidth: lastRecording.videoWidth,
        videoHeight: lastRecording.videoHeight,
        metadata: withAudioCredit(ytMeta),
        privacyStatus: ytPrivacy,
        madeForKids: ytKids,
        categoryId: ytCategory,
        thumbnail,
        onProgress: (p) => setYtProgress(p),
        signal: uploadAbortRef.current.signal,
      });
      if (video?.id && thumbDataUrl) queueThumbnail(video.id, thumbDataUrl);
      setYtStatus(`Upload complete! Check YouTube Studio.${video?.thumbnailError ? ' Thumbnail queued for retry.' : ''}`);
      setYtProgress(1);
    } catch (e) {
      if (e?.name === 'AbortError' || e?.cancelled) {
        setYtStatus('Upload cancelled.');
      } else {
        setYtStatus('');
        setError(`YouTube upload failed: ${e.message || e}`);
      }
    }
  };

  const applyRetitlePack = async () => {
    if (!ytClientId) { setError('Enter a Google OAuth Client ID in the YouTube panel.'); return; }
    setError(''); setRetitleStatus('Connecting to YouTube…'); setRetitleBusy(true);
    try {
      const videos = await listMyVideos(ytClientId, 50);
      if (!videos.length) throw new Error('No uploaded videos found on this account.');
      const targets = videos
        .slice()
        .sort((a, b) => new Date(a.snippet?.publishedAt || 0) - new Date(b.snippet?.publishedAt || 0))
        .slice(0, RETITLE_PACK.length);
      const preview = targets.map((v, i) => `${i + 1}. ${v.snippet?.title || '(untitled)'} → ${RETITLE_PACK[i].title}`).join('\n');
      const ok = window.confirm(
        `Retitle ${targets.length} uploads (oldest first)? This permanently changes titles, descriptions, and tags on YouTube.\n\n${preview}`
      );
      if (!ok) { setRetitleStatus('Cancelled.'); setRetitleBusy(false); return; }

      for (let i = 0; i < targets.length; i++) {
        const row = RETITLE_PACK[i];
        setRetitleStatus(`Updating ${i + 1}/${targets.length}: ${row.title}`);
        await updateVideoMetadata(ytClientId, targets[i].id, {
          title: row.title,
          description: row.description,
          tags: String(row.tags || '').split(',').map(t => t.trim()).filter(Boolean),
        });
      }
      setRetitleStatus(`Done — ${targets.length} videos retitled.`);
    } catch (e) {
      setRetitleStatus('');
      setError(`Retitle failed: ${e.message || e}`);
    } finally {
      setRetitleBusy(false);
    }
  };

  const copyMetadata = async () => {
    const meta = withAudioCredit(ytMeta);
    const text = `Title: ${meta.title}\n\nDescription:\n${meta.description}\n\nTags: ${(meta.tags || []).join(', ')}`;
    try { await navigator.clipboard.writeText(text); setStatus('Metadata copied to clipboard.'); }
    catch { setError('Could not copy metadata to clipboard.'); }
  };



  const res = RESOLUTIONS[settings.resolution];
  const trendFamilies = useMemo(() => ['All', ...Array.from(new Set(TREND_SCENE_OPTIONS.map(t => t.family).filter(Boolean)))], []);
  const filteredTrends = useMemo(() => {
    const q = trendQuery.trim().toLowerCase();
    return TREND_SCENE_OPTIONS.filter(t => {
      const matchQ = !q || t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q);
      const matchF = trendFamily === 'All' || t.family === trendFamily;
      return matchQ && matchF;
    }).slice(0, 60);
  }, [trendQuery, trendFamily]);
  const matchingAnimations = useMemo(() => {
    const q = animationQuery.trim().toLowerCase();
    return ANIMATION_PRESETS.filter(preset => {
      const matchesQuery = !q || `${preset.name} ${preset.subject} ${preset.description}`.toLowerCase().includes(q);
      const matchesSubject = animationSubject === 'All' || preset.subject === animationSubject;
      return matchesQuery && matchesSubject;
    });
  }, [animationQuery, animationSubject]);
  const visibleAnimations = matchingAnimations.slice(0, 60);
  const animationSubjects = useMemo(() => ['All', ...ANIMATION_SUBJECTS], []);

  const freqCategories = useMemo(() => ['All', ...FREQUENCY_CATEGORIES], []);
  const filteredFrequencies = useMemo(() => {
    const q = freqQuery.trim().toLowerCase();
    const out = FREQUENCIES.filter(f => {
      const matchQ = !q || String(f.hz).includes(q) || f.label.toLowerCase().includes(q) || (f.benefit || '').toLowerCase().includes(q);
      const matchC = freqCategory === 'All' || f.category === freqCategory;
      return matchQ && matchC;
    }).slice(0, 120);
    const sel = Number(settings.frequencyIndex) || 0;
    if (FREQUENCIES[sel] && !out.includes(FREQUENCIES[sel])) out.unshift(FREQUENCIES[sel]);
    return out;
  }, [freqQuery, freqCategory, settings.frequencyIndex]);

  const filteredViralIdeas = useMemo(() => {
    const q = viralQuery.trim().toLowerCase();
    return VIRAL_IDEAS.filter(i => {
      const matchQ = !q || i.title.toLowerCase().includes(q) || i.channel.toLowerCase().includes(q);
      const matchC = viralCategory === 'All' || i.category === viralCategory;
      return matchQ && matchC;
    }).sort((a, b) => b.heat - a.heat).slice(0, 60);
  }, [viralQuery, viralCategory]);
  const activeIdea = viralIdeaId !== 'auto' ? VIRAL_IDEA_MAP[viralIdeaId] : null;

  return (
    <div className={`app ${layoutMode === 2 ? 'app--split' : ''} ${dimensionMode === '3d' ? 'app--3d' : ''}`}>
      <main className="preview-pane">
        <div className="header">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            <div className="brand-copy">
              <h1>SatisfyLoop</h1>
              <span>Procedural motion studio</span>
            </div>
          </div>
          <div className="header-actions">
            <div className="view-toggle" role="group" aria-label="App view">
              <button type="button" className={activeView === 'studio' ? 'active' : ''} onClick={() => changeView('studio')} aria-pressed={activeView === 'studio'} title="Motion studio">Studio</button>
              <button type="button" className={activeView === 'page' ? 'active' : ''} onClick={() => changeView('page')} aria-pressed={activeView === 'page'} title="SatisfyLoop Orb Clash page">Orb Clash <span>NEW</span></button>
            </div>
            <div className="mode-toggle" role="group" aria-label="Dimension mode">
              <button type="button" className={dimensionMode === '2d' ? 'active' : ''} onClick={() => changeDimension('2d')} aria-pressed={dimensionMode === '2d'} title="2D scenes">◈ 2D</button>
              <button type="button" className={dimensionMode === '3d' ? 'active' : ''} onClick={() => changeDimension('3d')} aria-pressed={dimensionMode === '3d'} title="3D scenes">◉ 3D</button>
            </div>
            <div className="layout-toggle" role="group" aria-label="Layout mode">
              <button type="button" className={layoutMode === 1 ? 'active' : ''} onClick={() => changeLayout(1)} aria-pressed={layoutMode === 1} title="Layout 1: full preview with controls sidebar">1 <span>Classic</span></button>
              <button type="button" className={layoutMode === 2 ? 'active' : ''} onClick={() => changeLayout(2)} aria-pressed={layoutMode === 2} title="Layout 2: half preview, half configuration">2 <span>Split</span></button>
            </div>
            <div className="status-pill">{res.width}×{res.height} · {effectiveDuration(settings)}s · {SCENE_MAP_NAME(settings.scene)}</div>

          </div>
        </div>

        <div className="stage-topline">
          <div>
            <span className="eyebrow"><span className="live-dot" /> LIVE MOTION / 01</span>
            <h2>{SCENE_MAP_NAME(settings.scene)}</h2>
          </div>
          <div className="stage-detail">
            <span>{dimensionMode === '3d' ? 'CINEMATIC 3D' : 'GENERATIVE 2D'}</span>
            <span>{effectiveDuration(settings)}s LOOP</span>
          </div>
        </div>

        <div className="canvas-wrap" aria-label="Animation preview">
          <canvas ref={canvasRef} width={res.width} height={res.height} />
          <div className="preview-stamp" aria-hidden="true">
            <span className="stamp-mark">S</span>
            <span>LIVE<br />RENDER</span>
          </div>
          {recording && (
            <div className="canvas-overlay">
              <span className="rec-dot" aria-hidden="true"></span>
              <span className="status-pill">REC {fmtTime(recordElapsed)} / {fmtTime(effectiveDuration(settings))}</span>
            </div>
          )}
        </div>

        <div className="transport">
          <button className="btn" onClick={togglePlay} aria-label={playing ? 'Pause animation and sound' : 'Play animation and sound'}>{playing ? 'Pause Anim & Sound' : 'Play Anim & Sound'}</button>
          <button className={`btn ${recording ? 'danger' : 'primary'}`} onClick={handleRecordToggle}>{recording ? 'Stop Recording' : 'Record'}</button>
          <button className={`btn sound-btn ${soundOn ? 'on' : 'off'}`} onClick={toggleSound} aria-pressed={soundOn}>{soundOn ? '♪ Sound On' : '♪ Muted'}</button>
          <button className="btn" onClick={handleNewSeed}>New Seed</button>
          <button className="btn" onClick={randomize}>Randomize</button>
          <button className="btn" onClick={resetSettings}>Reset Settings</button>
          <button className="btn" onClick={handleAutoGenerate} disabled={recording}>Auto-Generate</button>
          <span className="kbd"><kbd>Space</kbd> pause <kbd>R</kbd> record <kbd>N</kbd> new seed</span>
        </div>

        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="notice">{status}</div>

        {lastRecording && (
          <div className="panel">
            <h3>Last Recording</h3>
            <div className="meta meta-tight">
              {lastRecording.name} · {(lastRecording.blob.size / 1024 / 1024).toFixed(2)} MB · {(lastRecording.durationMs/1000).toFixed(1)}s
              {lastRecording.hook ? ` · Hook: ${lastRecording.hook}` : ''}
            </div>
            <div className="row row-tight">
              <button className="btn primary" onClick={handleUpload} disabled={ffmpegBusy || recording}>Upload to YouTube</button>
              <button className="btn" onClick={downloadRecording}>Download</button>
            </div>
            <div className="row row-tight">
              <button className="btn" onClick={retakeRecording} disabled={recording || ffmpegBusy}>Retake</button>
              <button className="btn danger" onClick={deleteRecording} disabled={recording || ffmpegBusy}>Delete</button>
            </div>
            <div className="row">
              <button className="btn" onClick={downloadThumb}>Thumbnail</button>
              <button className="btn" onClick={convertMp4} disabled={ffmpegBusy}>{ffmpegBusy ? `Converting ${Math.round(ffmpegProgress*100)}%` : 'Convert MP4'}</button>
            </div>
            {ytProgress !== null && <div className="progress progress-mt"><div style={{width:`${Math.round(ytProgress*100)}%`}} /></div>}
            {ytStatus && <div className="notice success notice-mt">{ytStatus}</div>}
            {(lastRecording.thumbnailYt || lastRecording.thumbnail) && <img src={lastRecording.thumbnailYt || lastRecording.thumbnail} alt="Recording thumbnail" className="thumb-img" />}
          </div>
        )}

        {activeView === 'page' && (
          <section className="page-tab" aria-label="SatisfyLoop Orb Clash page">
            <div className="page-tab-bar">
              <strong>Orb Clash</strong>
              <span className="meta">Standalone SatisfyLoop page</span>
              <div className="page-tab-actions">
                <button type="button" className="btn" onClick={() => changeView('studio')}>Back to Studio</button>
                <a className="btn" href="./satisfyloop/index.html" target="_blank" rel="noreferrer">Open in new tab</a>
              </div>
            </div>
            <iframe className="page-tab-frame" src="./satisfyloop/index.html" title="SatisfyLoop Orb Clash" />
          </section>
        )}
      </main>

      <aside className="sidebar" aria-label="Controls">
        <div className="sidebar-heading">
          <div>
            <span className="eyebrow">THE WORKSHOP</span>
            <h2>Shape your loop</h2>
          </div>
          <span className="sidebar-count">400</span>
        </div>
        <button type="button" className="btn btn-full" onClick={() => changeView(activeView === 'page' ? 'studio' : 'page')}>
          {activeView === 'page' ? 'Back to Studio' : 'Open Orb Clash Page'}
        </button>
        <div className="quick-upload">
          <div className="quick-upload-title"><h3>YouTube Upload</h3><span>Available here and in Orb Clash</span></div>
          <input
            className="quick-upload-id"
            type="text"
            value={ytClientId}
            onChange={e => saveYtClientId(e.target.value)}
            placeholder="Google OAuth Client ID"
            aria-label="YouTube OAuth Client ID (quick upload)"
          />
          <div className="row row-sm">
            <button className="btn primary" onClick={handleUpload} disabled={!lastRecording || recording || !!ffmpegBusy}>Upload to YouTube</button>
            <button className="btn" onClick={authorizeYouTube} disabled={!ytClientId || ytAuthBusy}>{ytAuthBusy ? 'Connecting…' : 'Connect YouTube'}</button>
            {(ytProgress !== null || batchRef.current.active || batchItems.some(i => ['active','queued','recorded'].includes(i.status))) && <button className="btn danger" onClick={stopBatch}>Cancel Batch / Upload</button>}
          </div>
          <div className="meta">
            {lastRecording ? `Ready: ${lastRecording.name}` : 'Record a video first. Add your OAuth Client ID below if not connected.'}
          </div>
          <div className="row row-center">
            <label className="meta label-nowrap">Videos</label>
            <input type="number" min="1" max="400" step="1" required value={batchCount} onChange={e => setBatchCount(e.target.value)} aria-label="Batch count" />
          </div>
          <button className="btn btn-full btn-sm" onClick={startStyleBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Unique Styles</button>
          <button className="btn btn-full btn-primary-sm" onClick={startBallBrawlBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Ball Brawl (1 Min)</button>
          <button className="btn btn-full btn-sm" onClick={startHyperSpeedBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Hyper Speed</button>
          <button className="btn btn-full btn-sm" onClick={startHyperSmoothBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Hyper Smooth</button>
          {ytProgress !== null && <div className="progress progress-sm"><div style={{ width: `${Math.round(ytProgress * 100)}%` }} /></div>}
          {ytStatus && <div className="notice success notice-sm">{ytStatus}</div>}
          {ytAuthStatus && <div className="notice success notice-sm">{ytAuthStatus}</div>}
        </div>
        <details className="panel" open>
          <summary><span className="panel-title">Animation Library <span className="badge">{ANIMATION_PRESETS.length}</span></span></summary>
          <div className="panel-body">
          <div className="meta library-intro">Find a motion that feels made for your next loop.</div>
          <div className="field">
            <label>Search animations <strong>{matchingAnimations.length} matches</strong></label>
            <input type="text" value={animationQuery} onChange={e => setAnimationQuery(e.target.value)} placeholder="water, marble, sunrise..." aria-label="Search animation library" />
          </div>
          <div className="field">
            <label>Subject</label>
            <select value={animationSubject} onChange={e => setAnimationSubject(e.target.value)}>
              {animationSubjects.map(subject => <option key={subject} value={subject}>{subject}</option>)}
            </select>
          </div>
          <div className="scene-grid scene-grid-compact">
            {visibleAnimations.map(preset => (
              <button
                key={preset.id}
                className={`scene-card scene-card--${preset.settings.scene} scene-treatment--${preset.id.slice(preset.settings.scene.length + 1)} ${settings.scene === preset.settings.scene && settings.seed === preset.settings.seed ? 'active' : ''}`}
                onClick={() => selectAnimationPreset(preset)}
                aria-pressed={settings.scene === preset.settings.scene && settings.seed === preset.settings.seed}
              >
                <span className="scene-card-art" aria-hidden="true"><i /></span>
                {preset.name}
                <small>{preset.description}</small>
              </button>
            ))}
          </div>
          {matchingAnimations.length > visibleAnimations.length && <div className="meta">Showing the first {visibleAnimations.length}; narrow the search to find other animations.</div>}
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Base Scenes</span></summary>
          <div className="panel-body">
          <div className="scene-grid">
            {BASE_SCENE_OPTIONS.map(s => (
              <button key={s.id} className={`scene-card scene-card--${s.id} ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '2d') changeDimension('2d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                <span className="scene-card-art" aria-hidden="true"><i /></span>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          {settings.scene === 'softBallBattle' && (
            <div className="row row-mt-10">
              <label className="label-mr-8" htmlFor="battle-mode">Battle Mode</label>
              <select id="battle-mode" value={settings.battleMode || 'auto'} onChange={e => updateSetting('battleMode', e.target.value)}>
                <option value="auto">Auto (rotate 1v1 / Duo / Tag)</option>
                <option value="1v1">1 on 1</option>
                <option value="duo">Duo (2v2)</option>
                <option value="tag">Tag Team</option>
              </select>
            </div>
          )}
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Viral Scenes <span className="badge">{VIRAL_SCENE_OPTIONS.length}</span></span></summary>
          <div className="panel-body">
          <div className="scene-grid">
            {VIRAL_SCENE_OPTIONS.map(s => (
              <button key={s.id} className={`scene-card scene-card--${s.id} ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '2d') changeDimension('2d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                <span className="scene-card-art" aria-hidden="true"><i /></span>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          <div className="meta meta-mt-8">Built to match viral formats: soft body, multiplying balls, synced metronomes, marble music, races, guess-the-song, endless drops, and xylophone notes.</div>
          </div>
        </details>

        <details className="panel panel--3d">
          <summary><span className="panel-title">3D Motion <span className="badge">NEW</span></span></summary>
          <div className="panel-body">
          <div className="scene-grid">
            {THREE_D_SCENE_OPTIONS.map(s => (
              <button key={s.id} className={`scene-card scene-3d scene-card--${s.id} ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '3d') changeDimension('3d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                <span className="scene-card-art" aria-hidden="true"><i /></span>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Trend Lab (1000)</span></summary>
          <div className="panel-body">
          <div className="field">
            <label>Search trends <strong>{filteredTrends.length} shown</strong></label>
            <input type="text" value={trendQuery} onChange={e => setTrendQuery(e.target.value)} placeholder="neon, aurora, retro, #0042..." aria-label="Search trend scenes" />
          </div>
          <div className="field">
            <label>Family</label>
            <select value={trendFamily} onChange={e => setTrendFamily(e.target.value)}>
              {trendFamilies.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div className="scene-grid scene-grid-short">
            {filteredTrends.map(s => (
              <button key={s.id} className={`scene-card ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '2d') changeDimension('2d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          <div className="meta meta-mt-8">1000 unique trend variants generated from modern motion archetypes. Use search/family to explore.</div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Viral Ideas <span className="badge">{VIRAL_IDEAS.length}</span></span></summary>
          <div className="panel-body">
          <div className="row" style={{marginBottom:10}}>
            <button className={`btn ${viralIdeaId === 'auto' ? 'primary' : ''}`} onClick={() => selectViralIdea('auto')}>Auto (fresh each video)</button>
            <button className="btn" onClick={rollViralIdea}>Surprise me</button>
          </div>
          <div className="field">
            <label>Search ideas <strong>{filteredViralIdeas.length} shown</strong></label>
            <input type="text" value={viralQuery} onChange={e => setViralQuery(e.target.value)} placeholder="hyperdynamic, whip pan, marble, guess, race..." aria-label="Search viral ideas" />
          </div>
          <div className="field">
            <label>Category</label>
            <select value={viralCategory} onChange={e => setViralCategory(e.target.value)}>
              {VIRAL_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <label className="checkbox"><input type="checkbox" checked={matchSceneToIdea} onChange={e => {
            const v = e.target.checked;
            setMatchSceneToIdea(v);
            localStorage.setItem('sl_match_scene_idea', v ? '1' : '0');
            if (v) {
              const s = settingsRef.current;
              const idea = resolveIdea(viralIdeaIdRef.current, s.seed, viralCategoryRef.current);
              const sceneId = sceneForIdea(idea, s.seed);
              if (sceneId) {
                setSettings(prev => ({ ...prev, scene: sceneId }));
                if (dimensionModeRef.current === '3d') {
                  setDimensionMode('2d');
                  localStorage.setItem('sl_dimension_mode', '2d');
                }
              }
            }
          }} /> Match animation to idea format</label>
          <label className="checkbox"><input type="checkbox" checked={settings.hookEnabled !== false} onChange={e => updateSetting('hookEnabled', e.target.checked)} /> First-frame text hook</label>
          <div className="field">
            <label>Custom hook (blank = auto)</label>
            <input type="text" value={settings.hookText || ''} onChange={e => updateSetting('hookText', e.target.value)} placeholder="Wait for the last drop…" maxLength={90} aria-label="First-frame hook" />
          </div>
          <div className="meta" style={{ marginBottom: 8 }}>
            {activeIdea
              ? `Using: ${activeIdea.title.replace(/#\S+/g, '').trim()} · ${activeIdea.views} views · ${activeIdea.multiplier}`
              : 'Auto mode: each new video picks a hot idea from the selected category.'}
          </div>
          <div className="scene-grid scene-grid-short">
            {filteredViralIdeas.map(idea => (
              <button key={idea.id} className={`scene-card ${viralIdeaId === idea.id ? 'active' : ''}`} onClick={() => selectViralIdea(idea.id)} aria-pressed={viralIdeaId === idea.id}>
                {idea.title.replace(/#\S+/g, '').trim()}
                <small>{idea.categoryLabel} · {idea.views} views · {idea.multiplier} · heat {idea.heat}</small>
              </button>
            ))}
          </div>
          <div className="meta meta-mt-8">Sorted by estimated heat (views × multiplier × channel size). Titles are rewritten into original hook-style titles, not copied.</div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Palette</span></summary>
          <div className="panel-body">
          <div className="palette-grid">
            {PALETTES.map((p, i) => (
              <button key={p.name} className={`palette-btn ${settings.palette === i ? 'active' : ''}`} onClick={() => updateSetting('palette', i)} title={p.name} aria-label={`Palette ${p.name}`}>
                <div className="palette-swatch">{p.colors.map(c => <span key={c} className="palette-color" style={{background:c}} />)}</div>
                <div className="palette-name">{p.name}</div>
              </button>
            ))}
          </div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Simulation</span></summary>
          <div className="panel-body">
          <Slider label="Speed" value={settings.speed} min={0.2} max={2} step={0.05} onChange={v => updateSetting('speed', v)} />
          <Slider label="Gravity" value={settings.gravity} min={0.1} max={2.5} step={0.05} onChange={v => updateSetting('gravity', v)} />
          <Slider label="Count" value={settings.count} min={6} max={80} step={1} onChange={v => updateSetting('count', Math.round(v))} />
          <Slider label="Size" value={settings.size} min={0.4} max={2} step={0.05} onChange={v => updateSetting('size', v)} />
          <div className="field">
            <label>Seed <strong>{settings.seed}</strong></label>
            <input type="text" value={settings.seed} onChange={e => updateSetting('seed', e.target.value)} aria-label="Seed" />
          </div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Audio</span></summary>
          <div className="panel-body">
          <button className="btn primary btn-full btn-mb-10" onClick={() => applyAudioPreset('nostalgia')}>Nostalgia Vibe (copyright-safe)</button>
          <div className="row">
            <div className="field">
              <label>Scale</label>
              <select value={settings.scale} onChange={e => updateSetting('scale', e.target.value)}>
                {Object.entries(SCALES).map(([k,v]) => <option key={k} value={k}>{v.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Root</label>
              <select value={settings.root} onChange={e => updateSetting('root', e.target.value)}>
                {Object.keys(ROOT_NOTES).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Instrument</label>
              <select value={settings.instrument} onChange={e => updateSetting('instrument', e.target.value)}>
                {INSTRUMENTS.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            </div>
            <div className="field">
              <label>BPM</label>
              <select value={settings.bpm} onChange={e => updateSetting('bpm', Number(e.target.value))}>
                {[60,72,80,90,100,110,120].map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
          </div>
          <Slider label="Master" value={settings.volume} min={0} max={1} step={0.01} onChange={v => updateSetting('volume', v)} />
          <Slider label="Ambient" value={settings.ambient} min={0} max={1} step={0.01} onChange={v => updateSetting('ambient', v)} />
          <Slider label="ASMR" value={settings.asmr} min={0} max={1} step={0.01} onChange={v => updateSetting('asmr', v)} />
          <div className="field">
            <label>YouTube Audio Library track (downloaded file)</label>
            <input type="file" accept="audio/*" onChange={handleBackingTrack} aria-label="Backing track audio file" />
            <div className="meta">
              {backingTrack
                ? `Loaded: ${backingTrack.name} (${Math.round(backingTrack.duration)}s). Mixed into recordings.`
                : 'Download a free track from YouTube Audio Library, then choose it here. It is mixed locally — nothing is uploaded.'}
            </div>
          </div>
          <Slider label="Track Level" value={settings.backingLevel ?? 0.35} min={0} max={1} step={0.01} onChange={v => updateSetting('backingLevel', v)} />
          <div className="field">
            <label>Track name for description (optional)</label>
            <input type="text" value={audioCredit} onChange={e => { setAudioCredit(e.target.value); localStorage.setItem('sl_audio_credit', e.target.value); }} placeholder="Spring In My Step" aria-label="Audio credit" />
          </div>
          <div className="field">
            <label>Meme SFX (synthesized)</label>
            <select value={settings.memeSound} onChange={e => updateSetting('memeSound', e.target.value)}>
              {MEME_SOUNDS.map(s => <option key={s} value={s}>{s === 'none' ? 'None' : s}</option>)}
            </select>
          </div>
          <Slider label="Meme Level" value={settings.memeLevel ?? 0.35} min={0} max={1} step={0.01} onChange={v => updateSetting('memeLevel', v)} />
          <button className="btn" onClick={async () => { await ensureAudio(); const name = settings.memeSound; if (name !== 'none') await audioRef.current?.loadMeme?.(name === 'meowMeow' ? 'meow' : name); audioRef.current?.playMemeSound(name, 0.9); setStatus(name === 'none' ? 'Select a meme sound first.' : `Played meme SFX: ${name}`); }} disabled={settings.memeSound === 'none'}>Test Meme Sound</button>

          <hr className="divider-thin" />
          <div className="field">
            <label>Frequency Overlay <strong>{FREQUENCIES.length} available</strong></label>
            <label className="checkbox"><input type="checkbox" checked={!!settings.frequencyEnabled} onChange={e => updateSetting('frequencyEnabled', e.target.checked)} /> Enable frequency overlay</label>
          </div>
          <div className="row">
            <div className="field">
              <label>Category</label>
              <select value={freqCategory} onChange={e => setFreqCategory(e.target.value)}>
                {freqCategories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Search</label>
              <input type="text" value={freqQuery} onChange={e => setFreqQuery(e.target.value)} placeholder="432, solfeggio, calm..." aria-label="Search frequencies" />
            </div>
          </div>
          <div className="field">
            <label>Frequency <strong>{filteredFrequencies.length} shown</strong></label>
            <select value={String(settings.frequencyIndex ?? 0)} onChange={e => { updateSetting('frequencyIndex', Number(e.target.value)); updateSetting('frequencyAutoCycle', false); }}>
              {filteredFrequencies.map((f) => {
                const idx = FREQUENCIES.indexOf(f);
                return <option key={`${f.label}-${f.hz}-${idx}`} value={idx}>{f.hz} Hz — {f.label}</option>;
              })}
            </select>
          </div>
          <label className="checkbox"><input type="checkbox" checked={!!settings.frequencyAutoCycle} onChange={e => updateSetting('frequencyAutoCycle', e.target.checked)} /> Auto-cycle frequencies during recording</label>
          <div className="field">
            <label>Cycle every (seconds)</label>
            <input type="number" min="3" max="120" value={settings.frequencyCycleSec ?? 15} onChange={e => updateSetting('frequencyCycleSec', Math.max(3, Math.min(120, Number(e.target.value) || 15)))} />
          </div>
          <label className="checkbox"><input type="checkbox" checked={!!settings.frequencyOverlay} onChange={e => updateSetting('frequencyOverlay', e.target.checked)} /> Show overlay on recorded video</label>
            <div className="row row-mt-8 row-mb-8">
            <button className="btn primary" onClick={() => playFrequencyFocus(settings.frequencyIndex)}>Apply & Play 1 Min</button>
            <button className="btn" onClick={stopFrequencyFocus} disabled={!freqFocus}>Stop Frequency</button>
          </div>
          <div className="meta">
            {(() => { const f = FREQUENCIES[Math.max(0, Math.min(FREQUENCIES.length-1, Number(settings.frequencyIndex)||0))]; return f ? `Selected: ${f.hz} Hz — ${f.label}. Benefit: ${f.benefit}.` : 'Select a frequency.'; })()}
          </div>
          </div>
        </details>

        {settings.scene === 'ballBrawl' && (
          <BallBrawlSettings
            cfg={mergeBallBrawlConfig(settings.ballBrawl)}
            onChange={updateBallBrawlConfig}
            onRandomizeStyle={() => {
              const seed = Math.floor(Math.random() * 900000) + 100000;
              const cfg = variantBallBrawl(settingsRef.current.ballBrawl, seed);
              cfg.smooth = 'on';
              const next = { ...settingsRef.current, seed: String(seed), scene: 'ballBrawl', ballBrawl: cfg, hookText: cfg.hook || '' };
              settingsRef.current = next;
              setSettings(next);
              initScene(next);
              setStatus(`Randomized Ball Brawl style: ${cfg.mode} · ${cfg.arena} · ${cfg.style}.`);
            }}
          />
        )}

        <details className="panel">
          <summary><span className="panel-title">Export</span></summary>
          <div className="panel-body">
          <div className="field">
            <label>Resolution</label>
            <select value={settings.resolution} onChange={e => updateSetting('resolution', e.target.value)}>
              {Object.entries(RESOLUTIONS).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Duration</label>
            <select value={String(settings.duration)} onChange={e => updateSetting('duration', Number(e.target.value))} disabled={settings.scene === 'ballBrawl'}>
              {DURATIONS.map(d => <option key={d.value} value={String(d.value)}>{d.label}</option>)}
              <option value="120">2 min</option>
              <option value="300">5 min</option>
            </select>
            {settings.scene === 'ballBrawl' && <span className="field-note ballbrawl-note">Ball Brawl is locked to 60s (50s fight + 10s win animation).</span>}
          </div>
          <label className="checkbox"><input type="checkbox" checked={settings.seamlessLoop} onChange={e => updateSetting('seamlessLoop', e.target.checked)} /> Seamless loop (best for short durations)</label>
          <div className="meta">For viral Shorts use <strong>20–30s</strong> (default 30s, 60fps). Batch and hourly jobs automatically clamp duration to that range. Recording uses <code>canvas.captureStream(60)</code> + <code>MediaRecorder</code> with high-bitrate export (1080×1920 Shorts ~16 Mbps, 4K ~35 Mbps).</div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Batch Mode</span></summary>
          <div className="panel-body">
          <div className="row row-tight">
            <input type="number" min="1" max="400" step="1" required value={batchCount} onChange={e => setBatchCount(e.target.value)} aria-label="Batch count" />
            {!batchRef.current.active ? <button className="btn" onClick={() => startBatch()} disabled={recording}>Start Batch</button> : <button className="btn danger" onClick={stopBatch}>Stop Batch</button>}
          </div>
          <button className="btn btn-full btn-sm" onClick={startBallBrawlBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Ball Brawl (1 Min)</button>
          <button className="btn btn-full btn-sm" onClick={startHyperSpeedBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Hyper Speed</button>
          <button className="btn btn-full btn-sm" onClick={startHyperSmoothBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Hyper Smooth</button>
          <button className="btn btn-full btn-sm" onClick={startStyleBatch} disabled={recording || batchRef.current.active}>Record & Upload {batchCount} Unique Styles</button>
          <button className="btn btn-full btn-sm" onClick={startBulkUpload} disabled={recording || batchRef.current.active}>Record & Save {batchCount} Shorts</button>
          {(() => {
            const saved = batchItems.length
              ? { items: batchItems, stoppedReason: readBatchState()?.stoppedReason }
              : savedBatch;
            const pending = saved?.items?.filter(it => !it.videoId && it.status !== 'uploaded').length || 0;
            const uploaded = saved?.items?.filter(it => it.videoId || it.status === 'uploaded').length || 0;
            if (!saved?.items?.length || batchRef.current.active) return null;
            return (
              <div className="notice notice-mt">
                <div className="meta-tight">Saved batch: {uploaded} uploaded, {pending} pending{saved.stoppedReason === 'uploadLimitExceeded' ? ' (stopped: YouTube daily upload limit reached)' : ''}.</div>
                {pending > 0 && <button className="btn" onClick={resumeBatch} disabled={recording}>Resume Pending Batch</button>}
              </div>
            );
          })()}
          <div className="meta meta-tight">Records up to 50 unique animation presets as Shorts (20–30s each), with animation-matched hooks and metadata. If YouTube OAuth is configured it also uploads; on <code>uploadLimitExceeded</code> it saves pending items for resume.</div>
          <div className="batch-list">
            {batchItems.map((it, i) => (
              <div key={i} className={`batch-item ${it.status}`}>#{i+1} {it.presetName || it.seed} <span>{it.status}{it.videoId ? ` · ${it.videoId}` : ''}</span></div>
            ))}
          </div>
          <div className="panel-section">
            <div className="field"><label>Auto Scheduled Upload</label></div>
            <div className="meta meta-sm">Runs every 30 minutes, prioritizing unused animation presets, up to {HOURLY_LIMIT} Shorts per day. State resumes after a browser restart and pauses after upload errors. Today: <strong>{hourlyRuns}/{HOURLY_LIMIT}</strong>.</div>
            <div className="row">
              {!autoHourly
                ? <button className="btn" onClick={() => startAutoHourly({ force: true })} disabled={recording || batchRef.current.active}>Start Auto Upload</button>
                : <button className="btn danger" onClick={() => stopAutoHourly()}>Stop Auto Upload</button>}
            </div>
          </div>
          </div>
        </details>

        <details className="panel" open>
          <summary><span className="panel-title">YouTube Upload</span></summary>
          <div className="panel-body">
          <div className="field">
            <label>OAuth Client ID</label>
            <input type="text" value={ytClientId} onChange={e => saveYtClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" aria-label="YouTube OAuth Client ID" />
          </div>
          <div className="row row-mb-8">
            <button className="btn" onClick={authorizeYouTube} disabled={!ytClientId || ytAuthBusy}>
              {ytAuthBusy ? 'Authorizing…' : 'Authorize YouTube Uploads'}
            </button>
          </div>
          {ytAuthStatus && <div className="notice success meta-mb-8">{ytAuthStatus}</div>}
          <div className="row">
            <div className="field">
              <label>Video # (auto-increment)</label>
              <input type="number" min="1" value={videoNumber} onChange={e => { const n = Math.max(1, Math.floor(Number(e.target.value) || 1)); setVideoNumber(n); localStorage.setItem('sl_video_number', String(n)); }} aria-label="Video number" />
            </div>
            <div className="field">
              <label>Format</label>
              <select value={settings.resolution === 'shorts' ? 'short' : 'long'} onChange={e => updateSetting('resolution', e.target.value === 'short' ? 'shorts' : '1080p')} aria-label="Video format">
                <option value="short">YouTube Short (9:16)</option>
                <option value="long">Long Video (16:9)</option>
              </select>
            </div>
          </div>
          <div className="field"><label>Title</label><input type="text" value={ytMeta.title} onChange={e => setYtMeta(m => ({...m, title: e.target.value}))} /></div>
          <div className="field"><label>Description</label><textarea value={ytMeta.description} onChange={e => setYtMeta(m => ({...m, description: e.target.value}))} /></div>
          <div className="field"><label>Tags (comma separated)</label><input type="text" value={(ytMeta.tags||[]).join(', ')} onChange={e => setYtMeta(m => ({...m, tags: e.target.value.split(',').map(t=>t.trim()).filter(Boolean)}))} /></div>
          <div className="field">
            <label>Custom thumbnail (JPG/PNG, normalized to 1280×720)</label>
            <input type="file" accept="image/jpeg,image/png" onChange={handleCustomThumb} aria-label="Custom thumbnail image" />
            <div className="meta">{customThumb ? `Selected: ${customThumb.name}` : 'Auto uses the most interesting frame with the first-frame hook.'}</div>
          </div>
          {customThumb && (
            <div className="row row-mb-8 row-center">
              <img src={customThumb.dataUrl} alt="Custom thumbnail preview" className="thumb-preview" />
              <button className="btn" onClick={() => { setCustomThumb(null); setThumbStatus('Using auto thumbnail.'); }}>Use auto thumbnail</button>
            </div>
          )}
          {thumbStatus && <div className="meta meta-mb-8">{thumbStatus}</div>}
          {thumbQueueCount > 0 && <button className="btn btn-mb-8" onClick={flushThumbnailQueue}>Retry {thumbQueueCount} Thumbnail{thumbQueueCount === 1 ? '' : 's'}</button>}
          <div className="meta" style={{marginBottom:8}}>YouTube Audio Library tracks stay copyright-safe: download a free track, choose it in the Audio panel, and it is mixed into the video locally. The track name is added to the description.</div>
          <div className="row">
            <div className="field">
              <label>Privacy</label>
              <select value={ytPrivacy} onChange={e => setYtPrivacy(e.target.value)}>
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </div>
            <div className="field">
              <label>Category</label>
              <select value={ytCategory} onChange={e => setYtCategory(e.target.value)}>
                <option value="24">Entertainment</option>
                <option value="10">Music</option>
                <option value="27">Education</option>
                <option value="22">People & Blogs</option>
              </select>
            </div>
          </div>
          <label className="checkbox"><input type="checkbox" checked={ytKids} onChange={e => setYtKids(e.target.checked)} /> Made for kids</label>
          {!ytKids && <div className="meta" style={{marginBottom:8}}>Set as "Not made for kids" when unchecked.</div>}
          {ytProgress !== null && <div className="progress" style={{marginBottom:8}}><div style={{width:`${Math.round(ytProgress*100)}%`}} /></div>}
          {ytStatus && <div className="notice success" style={{marginBottom:8}}>{ytStatus}</div>}
          <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <div className="meta" style={{ marginBottom: 8 }}>Retitle the first {RETITLE_PACK.length} uploads with the generated hook-first pack. This asks for the broader YouTube manage scope once; uploading still works afterwards.</div>
            {retitleStatus && <div className="notice success" style={{marginBottom:8}}>{retitleStatus}</div>}
            <button className="btn" onClick={applyRetitlePack} disabled={retitleBusy || !ytClientId}>{retitleBusy ? 'Retitling…' : `Retitle First ${RETITLE_PACK.length} Uploads`}</button>
          </div>
          <div className="row">
            <button className="btn primary" onClick={handleUpload} disabled={!lastRecording}>Upload to YouTube</button>
            <button className="btn" onClick={copyMetadata}>Copy Metadata</button>
          </div>
          <div className="meta" style={{marginTop:8}}>Shorts may need a thumbnail retry after YouTube finishes processing. 50 uploads/day needs about 80,000 API quota units; default projects allow only ~6 uploads/day. Unverified projects may upload as private until audited.</div>
          </div>
        </details>
      </aside>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange }) {
  return (
    <div className="field">
      <label>{label} <strong>{typeof value === 'number' ? (step >= 1 ? value : value.toFixed(2)) : value}</strong></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} aria-label={label} />
    </div>
  );
}

function SCENE_MAP_NAME(id) {
  return getScene(id).name;
}
