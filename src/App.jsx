import React, { useEffect, useRef, useState, useCallback } from 'react';
import { BASE_SCENES, TREND_SCENES, THREE_D_SCENES, getScene } from './scenes/index.js';
import { PALETTES } from './utils/palettes.js';
import { SCALES, ROOT_NOTES } from './utils/scales.js';
import { RESOLUTIONS, DURATIONS, INSTRUMENTS, defaultSettings } from './utils/presets.js';
import { MEME_SOUNDS } from './audio/instruments.js';
import { createRng, randomSeedString } from './utils/rng.js';
import { FixedLoop } from './engine/fixedTimestep.js';
import { AudioEngine } from './audio/audioEngine.js';
import { Recorder, downloadBlob, extForMime } from './recording/recorder.js';
import { captureThumbnail, canvasToDataUrl, frameScore } from './recording/thumbnail.js';
import { convertToMp4 } from './recording/ffmpegExport.js';
import { generateMetadata } from './youtube/metadata.js';
import { uploadVideo } from './youtube/youtube.js';

const BASE_SCENE_OPTIONS = BASE_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description }));
const TREND_SCENE_OPTIONS = TREND_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description, family: s.variant?.family, mood: s.variant?.mood }));
const THREE_D_SCENE_OPTIONS = THREE_D_SCENES.map(s => ({ id: s.id, name: s.name, description: s.description }));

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

const AUTH_EMAIL = 'nakateprathmesh999@gmail.com';
const AUTH_PASS = 'ssg@123';

const HOURLY_FLAG_KEY = 'sl_auto_hourly';
const HOURLY_RUNS_KEY = 'sl_hourly_runs';
const HOURLY_LIMIT = 24;
const HOUR_MS = 60 * 60 * 1000;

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
  const [authed, setAuthed] = useState(() => localStorage.getItem('sl_authed') === '1');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginError, setLoginError] = useState('');

  const canvasRef = useRef(null);
  const loopRef = useRef(null);
  const sceneRef = useRef(null);
  const audioRef = useRef(null);
  const recorderRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordStartTimeRef = useRef(0);
  const bestThumbRef = useRef({ score: -1, dataUrl: null });
  const autoGenerateRef = useRef(false);
  const hourlyJobRef = useRef({ pendingUpload: false });
  const batchRef = useRef({ active: false, items: [], index: 0 });

  const [settings, setSettings] = useState(() => defaultSettings(randomSeedString()));
  const [playing, setPlaying] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [lastRecording, setLastRecording] = useState(null); // {blob,mimeType,durationMs,url,thumbnail}
  const [status, setStatus] = useState('Ready. Audio is on (click anywhere if your browser blocks sound).');
  const [error, setError] = useState('');
  const [ytClientId, setYtClientId] = useState(() => localStorage.getItem('sl_yt_client_id') || '');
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
  const [batchCount, setBatchCount] = useState(24);
  const [hourlyRuns, setHourlyRuns] = useState(() => readHourlyRuns().count);
  const [batchItems, setBatchItems] = useState([]);
  const [autoHourly, setAutoHourly] = useState(() => {
    try {
      if (new URLSearchParams(window.location.search).get('autohourly') === '1') return true;
      return localStorage.getItem('sl_auto_hourly') === '1';
    } catch { return false; }
  });
  const autoHourlyRef = useRef(null);
  const startAutoHourlyRef = useRef(null);
  const usedCombosRef = useRef(new Set(JSON.parse(localStorage.getItem('sl_used_combos') || '[]')));
  const [ffmpegBusy, setFfmpegBusy] = useState(false);
  const [ffmpegProgress, setFfmpegProgress] = useState(0);
  const [trendQuery, setTrendQuery] = useState('');
  const [trendFamily, setTrendFamily] = useState('All');
  const [layoutMode, setLayoutMode] = useState(() => (Number(localStorage.getItem('sl_layout_mode')) === 2 ? 2 : 1));
  const [dimensionMode, setDimensionMode] = useState(() => localStorage.getItem('sl_dimension_mode') === '3d' ? '3d' : '2d');
  const [soundOn, setSoundOn] = useState(true);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const ensureAudio = useCallback(async () => {
    if (!audioRef.current) audioRef.current = new AudioEngine();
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
    const scene = sceneRef.current;
    const res = RESOLUTIONS[nextSettings.resolution] || RESOLUTIONS['1080p'];
    const config = {
      ...nextSettings,
      width: res.width,
      height: res.height,
      palette: PALETTES[nextSettings.palette % PALETTES.length],
    };
    scene.init(nextSettings.seed, config);
    bestThumbRef.current = { score: -1, dataUrl: null };
  }, []);

  const renderFrame = useCallback((alpha = 1) => {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene) return;
    const ctx = canvas.getContext('2d');
    scene.render(ctx, canvas.width, canvas.height, alpha);
    // Track best thumbnail while recording
    if (recorderRef.current?.isRecording()) {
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
        sceneRef.current?.update(dt, time);
      },
      render: (alpha) => {
        renderFrame(alpha);
      },
      onFrame: (time) => {
        if (recorderRef.current?.isRecording()) {
          const elapsed = (performance.now() - recordStartTimeRef.current) / 1000;
          setRecordElapsed(elapsed);
          const dur = settingsRef.current.duration;
          if (dur > 0 && elapsed >= dur) {
            stopRecording();
          }
        }
      }
    });
    loopRef.current = loop;
    loop.start();
    setYtMeta(generateMetadata(settings, videoNumber));

    // Auto-resume hourly automation if enabled (persisted or triggered by scheduler URL).
    try {
      const wantsHourly = localStorage.getItem(HOURLY_FLAG_KEY) === '1'
        || new URLSearchParams(window.location.search).get('autohourly') === '1';
      if (wantsHourly) {
        const last = Number(localStorage.getItem('sl_hourly_last_run_at') || '0');
        const overdue = !last || Date.now() - last >= 55 * 60 * 1000;
        setTimeout(() => { startAutoHourlyRef.current?.({ force: overdue }); }, 1200);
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
      if (autoHourlyRef.current) { clearInterval(autoHourlyRef.current); autoHourlyRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  // Re-init on key settings changes
  useEffect(() => {
    if (!authed) return;
    settingsRef.current = settings;
    applyResolution(settings.resolution);
    initScene(settings);
    // Resizing the canvas clears it. Draw one frame immediately so switching
    // scenes while paused never leaves a black preview.
    renderFrame(1);
    audioRef.current?.updateSettings(settings);
  }, [authed, settings.seed, settings.scene, settings.palette, settings.resolution, settings.gravity, settings.count, settings.size, settings.speed, settings.scale, settings.root, settings.instrument, settings.bpm, settings.volume, settings.ambient, settings.asmr, settings.seamlessLoop, settings.duration, applyResolution, initScene, renderFrame]);

  useEffect(() => {
    setYtMeta(generateMetadata(settings, videoNumber));
  }, [settings, videoNumber]);

  const updateSetting = (key, value) => setSettings(s => ({ ...s, [key]: value }));

  const changeLayout = (mode) => {
    setLayoutMode(mode);
    localStorage.setItem('sl_layout_mode', String(mode));
  };

  const changeDimension = (mode) => {
    if (mode === dimensionMode) return;
    setDimensionMode(mode);
    localStorage.setItem('sl_dimension_mode', mode);
    const ids = mode === '3d' ? THREE_D_SCENE_OPTIONS : BASE_SCENE_OPTIONS;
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
    const eng = audioRef.current;
    if (eng) {
      eng.enabled = next;
      if (eng.ctx) eng.master?.gain.setTargetAtTime(next ? settingsRef.current.volume : 0, eng.ctx.currentTime, 0.05);
    }
    setStatus(next ? 'Sound on.' : 'Sound muted.');
  };

  const randomize = useCallback(() => {
    const rng = createRng(randomSeedString());
    const allSceneIds = [...BASE_SCENE_OPTIONS.map(s => s.id), ...THREE_D_SCENE_OPTIONS.map(s => s.id), ...TREND_SCENE_OPTIONS.map(s => s.id)];
    const scene = rng.pick(allSceneIds);
    const palette = Math.floor(rng() * PALETTES.length);
    const scale = rng.pick(Object.keys(SCALES));
    const root = rng.pick(Object.keys(ROOT_NOTES));
    const instrument = rng.pick(INSTRUMENTS);
    const bpm = rng.pick([60, 72, 80, 90, 100, 110, 120]);
    const next = {
      ...settingsRef.current,
      seed: randomSeedString(),
      scene, palette, scale, root, instrument, bpm,
      speed: Number((0.7 + rng() * 0.8).toFixed(2)),
      gravity: Number((0.7 + rng() * 0.8).toFixed(2)),
      count: Math.floor(12 + rng() * 36),
      size: Number((0.7 + rng() * 0.8).toFixed(2)),
    };
    setSettings(next);
    setStatus('Randomized settings.');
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
    else { loop.start(); setPlaying(true); audioRef.current?.resume(); }
  }, []);

  const startRecording = useCallback(async () => {
    if (recorderRef.current?.isRecording()) return;
    setError('');
    await ensureAudio();
    // Ensure loop running
    if (!loopRef.current?.running) { loopRef.current?.start(); setPlaying(true); }
    const canvas = canvasRef.current;
    const audioStream = audioRef.current?.getRecordStream();
    const rec = new Recorder({ canvas, audioStream, fps: 60 });
    recorderRef.current = rec;
    bestThumbRef.current = { score: -1, dataUrl: canvasToDataUrl(canvas, 'image/jpeg', 0.9) };

    rec.onStop = async ({ blob, mimeType, durationMs }) => {
      setRecording(false);
      setRecordElapsed(0);
      const url = URL.createObjectURL(blob);
      let thumb = bestThumbRef.current.dataUrl;
      if (!thumb) thumb = canvasToDataUrl(canvas, 'image/jpeg', 0.9);
      setLastRecording(prev => { if (prev?.url) URL.revokeObjectURL(prev.url); return { blob, mimeType, durationMs, url, thumbnail: thumb, name: fileBaseName(settingsRef.current) + '.' + extForMime(mimeType) }; });
      setStatus(`Recording complete (${(durationMs / 1000).toFixed(1)}s).`);
      setVideoNumber(n => { const next = n + 1; localStorage.setItem('sl_video_number', String(next)); return next; });
      // Auto-generate flow
      if (autoGenerateRef.current) {
        autoGenerateRef.current = false;
        downloadBlob(blob, fileBaseName(settingsRef.current) + '.' + extForMime(mimeType));
      }
      // Hourly auto-upload flow
      if (hourlyJobRef.current.pendingUpload) {
        hourlyJobRef.current.pendingUpload = false;
        const clientId = localStorage.getItem('sl_yt_client_id') || ytClientId;
        if (clientId) {
          try {
            setYtStatus('Uploading hourly auto video...');
            setYtProgress(0);
            const file = new File([blob], fileBaseName(settingsRef.current) + '.' + extForMime(mimeType), { type: mimeType || 'video/webm' });
            const meta = generateMetadata(settingsRef.current, Math.max(1, Number(localStorage.getItem('sl_video_number') || '1')));
            await uploadVideo({
              clientId,
              file,
              metadata: meta,
              privacyStatus: ytPrivacy,
              madeForKids: ytKids,
              categoryId: ytCategory,
              onProgress: (p) => setYtProgress(p),
            });
            setYtStatus('Hourly auto video uploaded.');
            setYtProgress(1);
          } catch (e) {
            setError(`Hourly upload failed: ${e?.message || e}`);
            setYtStatus('');
          }
        } else {
          setStatus('Hourly job recorded. Set YouTube OAuth Client ID to auto-upload.');
        }
      }
      // Batch flow
      if (batchRef.current.active) {
        const idx = batchRef.current.index;
        const items = [...batchRef.current.items];
        if (items[idx]) { items[idx].status = 'done'; items[idx].file = fileBaseName(settingsRef.current) + '.' + extForMime(mimeType); }
        batchRef.current.items = items;
        setBatchItems(items);
        downloadBlob(blob, fileBaseName(settingsRef.current) + '.' + extForMime(mimeType));

        const clientId = localStorage.getItem('sl_yt_client_id') || ytClientId;
        if (clientId) {
          try {
            setYtStatus(`Uploading batch item ${idx + 1}/${items.length}...`);
            setYtProgress(0);
            const file = new File([blob], fileBaseName(settingsRef.current) + '.' + extForMime(mimeType), { type: mimeType || 'video/webm' });
            const meta = generateMetadata(settingsRef.current, Math.max(1, Number(localStorage.getItem('sl_video_number') || '1')));
            await uploadVideo({
              clientId,
              file,
              metadata: meta,
              privacyStatus: ytPrivacy,
              madeForKids: ytKids,
              categoryId: ytCategory,
              onProgress: (p) => setYtProgress(p),
            });
            setYtStatus(`Uploaded batch item ${idx + 1}/${items.length}.`);
            setYtProgress(1);
          } catch (e) {
            setError(`Batch upload failed at item ${idx + 1}: ${e?.message || e}`);
            setYtStatus('');
          }
        }

        const nextIdx = idx + 1;
        if (nextIdx < items.length) {
          batchRef.current.index = nextIdx;
          items[nextIdx].status = 'active';
          setBatchItems([...items]);
          const nextItem = items[nextIdx];
          const nextSettings = {
            ...settingsRef.current,
            seed: nextItem.seed,
            scene: nextItem.scene || settingsRef.current.scene,
            palette: nextItem.palette ?? settingsRef.current.palette,
            resolution: 'shorts',
          };
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          applyResolution(nextSettings.resolution);
          initScene(nextSettings);
          setTimeout(() => { startRecording(); }, clientId ? 1200 : 400);
        } else {
          batchRef.current.active = false;
          setStatus(clientId ? 'Batch complete (recorded + upload attempted).' : 'Batch complete.');
        }
      }
    };
    rec.onError = (e) => {
      setError(`Recording error: ${e?.message || e}`);
      setRecording(false);
      batchRef.current.active = false;
    };

    try {
      rec.start(1000);
      recordStartTimeRef.current = performance.now();
      setRecording(true);
      setRecordElapsed(0);
      setStatus('Recording...');
    } catch (e) {
      setError(e.message || String(e));
    }
  }, [ensureAudio]);

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
  }, []);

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

  const handleAutoGenerate = async () => {
    autoGenerateRef.current = true;
    const next = randomize();
    settingsRef.current = next;
    applyResolution(next.resolution);
    initScene(next);
    setStatus('Auto-generating: randomizing and recording...');
    setTimeout(() => startRecording(), 350);
  };

  const startBatch = async (countArg) => {
    const n = Math.max(1, Math.min(24, Number(countArg ?? batchCount) || 1));
    const allSceneIds = [...BASE_SCENE_OPTIONS, ...TREND_SCENE_OPTIONS, ...(typeof THREE_D_SCENE_OPTIONS !== 'undefined' ? THREE_D_SCENE_OPTIONS : [])].map(s => s.id);
    const items = Array.from({ length: n }, (_, i) => ({
      seed: randomSeedString(),
      scene: allSceneIds[Math.floor(Math.random() * allSceneIds.length)] || settingsRef.current.scene,
      palette: Math.floor(Math.random() * PALETTES.length),
      status: i === 0 ? 'active' : 'queued',
      file: '',
    }));
    batchRef.current = { active: true, items, index: 0 };
    setBatchItems(items);
    const nextSettings = {
      ...settingsRef.current,
      seed: items[0].seed,
      scene: items[0].scene,
      palette: items[0].palette,
      resolution: 'shorts',
      duration: Math.min(60, Math.max(15, settingsRef.current.duration || 30)),
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    applyResolution(nextSettings.resolution);
    initScene(nextSettings);
    setStatus(`Batch started: ${n} shorts.`);
    setTimeout(() => startRecording(), 400);
  };

  const startBulkUpload = () => {
    const clientId = localStorage.getItem('sl_yt_client_id') || ytClientId;
    if (!clientId) { setError('Enter your YouTube OAuth Client ID first, then use Upload 24 Shorts.'); return; }
    if (recording || batchRef.current.active) { setError('A recording or batch is already running.'); return; }
    if (autoHourlyRef.current) stopAutoHourly();
    setBatchCount(24);
    startBatch(24);
  };

  const stopBatch = () => {
    batchRef.current.active = false;
    setBatchItems(items => items.map(it => it.status === 'active' || it.status === 'queued' ? { ...it, status: 'stopped' } : it));
    if (recorderRef.current?.isRecording()) stopRecording();
    setStatus('Batch stopped.');
  };

  const pickUniqueCombo = () => {
    const allSceneIds = [...BASE_SCENE_OPTIONS, ...TREND_SCENE_OPTIONS, ...(typeof THREE_D_SCENE_OPTIONS !== 'undefined' ? THREE_D_SCENE_OPTIONS : [])].map(s => s.id);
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
        return { scene, palette, seed, key };
      }
    }
    const fallback = { scene: settingsRef.current.scene, palette: Math.floor(Math.random() * PALETTES.length), seed: randomSeedString() };
    return { ...fallback, key: `${fallback.scene}|${fallback.palette}|${fallback.seed}` };
  };

  const runHourlyJob = async ({ force = false } = {}) => {
    if (recorderRef.current?.isRecording() || batchRef.current.active) return;
    // Cross-tab guard: avoid duplicate hourly runs when scheduler opens multiple tabs.
    try {
      const last = Number(localStorage.getItem('sl_hourly_last_run_at') || '0');
      if (!force && Date.now() - last < 55 * 60 * 1000) {
        setStatus('Hourly job skipped: another run happened recently.');
        return;
      }
      localStorage.setItem('sl_hourly_last_run_at', String(Date.now()));
    } catch {}
    const runs = readHourlyRuns();
    if (runs.count >= HOURLY_LIMIT) {
      setStatus(`Hourly limit reached (${HOURLY_LIMIT}/${HOURLY_LIMIT} today). Resets tomorrow.`);
      return;
    }
    const nextRuns = { date: runs.date, count: runs.count + 1 };
    writeHourlyRuns(nextRuns);
    setHourlyRuns(nextRuns.count);
    const combo = pickUniqueCombo();
    const next = {
      ...settingsRef.current,
      ...combo,
      resolution: 'shorts',
      duration: Math.min(60, Math.max(15, settingsRef.current.duration || 30)),
    };
    settingsRef.current = next;
    setSettings(next);
    applyResolution(next.resolution);
    initScene(next);
    hourlyJobRef.current.pendingUpload = true;
    setStatus(`Hourly job ${nextRuns.count}/${HOURLY_LIMIT}: ${combo.scene} / ${combo.seed}`);
    setTimeout(() => startRecording(), 400);
  };

  const stopAutoHourly = () => {
    if (autoHourlyRef.current) { clearInterval(autoHourlyRef.current); autoHourlyRef.current = null; }
    localStorage.removeItem(HOURLY_FLAG_KEY);
    setAutoHourly(false);
    setStatus('Auto hourly upload stopped.');
  };

  const startAutoHourly = ({ force = false } = {}) => {
    if (autoHourlyRef.current) return;
    localStorage.setItem(HOURLY_FLAG_KEY, '1');
    setAutoHourly(true);
    setStatus(`Auto hourly upload enabled (1/hour, up to ${HOURLY_LIMIT}/day).`);
    runHourlyJob({ force });
    autoHourlyRef.current = setInterval(() => { runHourlyJob(); }, 60 * 60 * 1000);
  };
  startAutoHourlyRef.current = startAutoHourly;

  const downloadRecording = () => {
    if (!lastRecording) return;
    downloadBlob(lastRecording.blob, lastRecording.name || 'satisfyloop.webm');
  };

  const downloadThumb = () => {
    if (!lastRecording?.thumbnail) return;
    const a = document.createElement('a');
    a.href = lastRecording.thumbnail;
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
      downloadBlob(mp4, (lastRecording.name || 'satisfyloop.webm').replace(/\.[^.]+$/, '') + '.mp4');
      setStatus('MP4 conversion complete.');
    } catch (e) {
      setError(`MP4 conversion failed: ${e.message || e}. You can still download the WebM.`);
    } finally {
      setFfmpegBusy(false);
    }
  };

  const saveYtClientId = (val) => {
    setYtClientId(val);
    localStorage.setItem('sl_yt_client_id', val);
  };

  const handleUpload = async () => {
    if (!lastRecording?.blob) { setError('Record a video first.'); return; }
    if (!ytClientId) { setError('Enter a Google OAuth Client ID in the YouTube panel.'); return; }
    setError(''); setYtStatus('Uploading...'); setYtProgress(0);
    try {
      const file = new File([lastRecording.blob], lastRecording.name || 'satisfyloop.webm', { type: lastRecording.mimeType || 'video/webm' });
      await uploadVideo({
        clientId: ytClientId,
        file,
        metadata: ytMeta,
        privacyStatus: ytPrivacy,
        madeForKids: ytKids,
        categoryId: ytCategory,
        onProgress: (p) => setYtProgress(p),
      });
      setYtStatus('Upload complete! Check YouTube Studio.');
      setYtProgress(1);
    } catch (e) {
      setYtStatus('');
      setError(`YouTube upload failed: ${e.message || e}`);
    }
  };

  const copyMetadata = async () => {
    const text = `Title: ${ytMeta.title}\n\nDescription:\n${ytMeta.description}\n\nTags: ${(ytMeta.tags || []).join(', ')}`;
    try { await navigator.clipboard.writeText(text); setStatus('Metadata copied to clipboard.'); }
    catch { setError('Could not copy metadata to clipboard.'); }
  };

  const handleLogin = (e) => {
    e.preventDefault();
    if (loginEmail.trim().toLowerCase() === AUTH_EMAIL.toLowerCase() && loginPass === AUTH_PASS) {
      localStorage.setItem('sl_authed', '1');
      setAuthed(true);
      setLoginError('');
      // Create/resume the AudioContext inside the sign-in gesture so sound starts immediately.
      ensureAudio();
    } else {
      setLoginError('Invalid email or password.');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('sl_authed');
    if (autoHourlyRef.current) { clearInterval(autoHourlyRef.current); autoHourlyRef.current = null; }
    setAutoHourly(false);
    setAuthed(false);
    setLoginPass('');
    audioRef.current?.close();
    audioRef.current = null;
  };

  if (!authed) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0b0d12', padding: 20 }}>
        <form onSubmit={handleLogin} className="panel" style={{ width: '100%', maxWidth: 420, padding: 24 }}>
          <h2 style={{ margin: '0 0 6px 0', fontSize: '1.5rem' }}>SatisfyLoop</h2>
          <p className="meta" style={{ marginTop: 0, marginBottom: 18 }}>Sign in to continue.</p>
          <div className="field">
            <label>Email</label>
            <input type="email" value={loginEmail} onChange={e => setLoginEmail(e.target.value)} autoComplete="username" required />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" value={loginPass} onChange={e => setLoginPass(e.target.value)} autoComplete="current-password" required />
          </div>
          {loginError && <div className="notice error" style={{ marginBottom: 12 }}>{loginError}</div>}
          <button className="btn primary" type="submit" style={{ width: '100%' }}>Sign In</button>
          <p className="meta" style={{ marginTop: 12, marginBottom: 0 }}>Client-side gate for local use. For real security, use server-side authentication.</p>
        </form>
      </div>
    );
  }

  const res = RESOLUTIONS[settings.resolution];
  const trendFamilies = ['All', ...Array.from(new Set(TREND_SCENE_OPTIONS.map(t => t.family).filter(Boolean)))];
  const filteredTrends = TREND_SCENE_OPTIONS.filter(t => {
    const q = trendQuery.trim().toLowerCase();
    const matchQ = !q || t.name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q);
    const matchF = trendFamily === 'All' || t.family === trendFamily;
    return matchQ && matchF;
  }).slice(0, 60);

  return (
    <div className={`app ${layoutMode === 2 ? 'app--split' : ''} ${dimensionMode === '3d' ? 'app--3d' : ''}`}>
      <main className="preview-pane">
        <div className="header">
          <div className="brand">
            <h1>SatisfyLoop</h1>
            <span>Oddly satisfying, generated in code</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="mode-toggle" role="group" aria-label="Dimension mode">
              <button type="button" className={dimensionMode === '2d' ? 'active' : ''} onClick={() => changeDimension('2d')} aria-pressed={dimensionMode === '2d'} title="2D scenes">◈ 2D</button>
              <button type="button" className={dimensionMode === '3d' ? 'active' : ''} onClick={() => changeDimension('3d')} aria-pressed={dimensionMode === '3d'} title="3D scenes">◉ 3D</button>
            </div>
            <div className="layout-toggle" role="group" aria-label="Layout mode">
              <button type="button" className={layoutMode === 1 ? 'active' : ''} onClick={() => changeLayout(1)} aria-pressed={layoutMode === 1} title="Layout 1: full preview with controls sidebar">1 <span>Classic</span></button>
              <button type="button" className={layoutMode === 2 ? 'active' : ''} onClick={() => changeLayout(2)} aria-pressed={layoutMode === 2} title="Layout 2: half preview, half configuration">2 <span>Split</span></button>
            </div>
            <div className="status-pill">{res.width}×{res.height} · {settings.duration}s · {SCENE_MAP_NAME(settings.scene)}</div>
            <button className="btn ghost" onClick={handleLogout} style={{ padding: '6px 10px', fontSize: '0.8rem' }}>Logout</button>
          </div>
        </div>

        <div className="canvas-wrap" aria-label="Animation preview">
          <canvas ref={canvasRef} width={res.width} height={res.height} />
          {recording && (
            <div className="canvas-overlay">
              <span className="rec-dot" aria-hidden="true"></span>
              <span className="status-pill">REC {fmtTime(recordElapsed)} / {fmtTime(settings.duration)}</span>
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
            <div className="meta" style={{marginBottom:10}}>
              {lastRecording.name} · {(lastRecording.blob.size / 1024 / 1024).toFixed(2)} MB · {(lastRecording.durationMs/1000).toFixed(1)}s
            </div>
            <div className="row" style={{marginBottom:10}}>
              <button className="btn primary" onClick={handleUpload} disabled={ffmpegBusy || recording}>Upload to YouTube</button>
              <button className="btn" onClick={downloadRecording}>Download</button>
            </div>
            <div className="row" style={{marginBottom:10}}>
              <button className="btn" onClick={retakeRecording} disabled={recording || ffmpegBusy}>Retake</button>
              <button className="btn danger" onClick={deleteRecording} disabled={recording || ffmpegBusy}>Delete</button>
            </div>
            <div className="row">
              <button className="btn" onClick={downloadThumb}>Thumbnail</button>
              <button className="btn" onClick={convertMp4} disabled={ffmpegBusy}>{ffmpegBusy ? `Converting ${Math.round(ffmpegProgress*100)}%` : 'Convert MP4'}</button>
            </div>
            {ytProgress !== null && <div className="progress" style={{marginTop:10}}><div style={{width:`${Math.round(ytProgress*100)}%`}} /></div>}
            {ytStatus && <div className="notice success" style={{marginTop:10}}>{ytStatus}</div>}
            {lastRecording.thumbnail && <img src={lastRecording.thumbnail} alt="Recording thumbnail" style={{width:'100%',marginTop:10,borderRadius:8,border:'1px solid var(--line)'}} />}
          </div>
        )}
      </main>

      <aside className="sidebar" aria-label="Controls">
        <details className="panel">
          <summary><span className="panel-title">Base Scenes</span></summary>
          <div className="panel-body">
          <div className="scene-grid">
            {BASE_SCENE_OPTIONS.map(s => (
              <button key={s.id} className={`scene-card ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '2d') changeDimension('2d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          </div>
        </details>

        <details className="panel panel--3d">
          <summary><span className="panel-title">3D Motion <span className="badge">NEW</span></span></summary>
          <div className="panel-body">
          <div className="scene-grid">
            {THREE_D_SCENE_OPTIONS.map(s => (
              <button key={s.id} className={`scene-card scene-3d ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '3d') changeDimension('3d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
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
          <div className="scene-grid" style={{ maxHeight: 260, overflowY: 'auto', paddingRight: 2 }}>
            {filteredTrends.map(s => (
              <button key={s.id} className={`scene-card ${settings.scene === s.id ? 'active' : ''}`} onClick={() => { if (dimensionMode !== '2d') changeDimension('2d'); updateSetting('scene', s.id); }} aria-pressed={settings.scene === s.id}>
                {s.name}
                <small>{s.description}</small>
              </button>
            ))}
          </div>
          <div className="meta" style={{ marginTop: 8 }}>1000 unique trend variants generated from modern motion archetypes. Use search/family to explore.</div>
          </div>
        </details>

        <details className="panel">
          <summary><span className="panel-title">Palette</span></summary>
          <div className="panel-body">
          <div className="palette-grid">
            {PALETTES.map((p, i) => (
              <button key={p.name} className={`palette-btn ${settings.palette === i ? 'active' : ''}`} onClick={() => updateSetting('palette', i)} title={p.name} aria-label={`Palette ${p.name}`}>
                <div className="palette-swatch">{p.colors.map(c => <span key={c} style={{background:c}} />)}</div>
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
            <label>Meme SFX (synthesized)</label>
            <select value={settings.memeSound} onChange={e => updateSetting('memeSound', e.target.value)}>
              {MEME_SOUNDS.map(s => <option key={s} value={s}>{s === 'none' ? 'None' : s}</option>)}
            </select>
          </div>
          <Slider label="Meme Level" value={settings.memeLevel ?? 0.35} min={0} max={1} step={0.01} onChange={v => updateSetting('memeLevel', v)} />
          <button className="btn" onClick={async () => { await ensureAudio(); const name = settings.memeSound; if (name !== 'none') await audioRef.current?.loadMeme?.(name === 'meowMeow' ? 'meow' : name); audioRef.current?.playMemeSound(name, 0.9); setStatus(name === 'none' ? 'Select a meme sound first.' : `Played meme SFX: ${name}`); }} disabled={settings.memeSound === 'none'}>Test Meme Sound</button>
          </div>
        </details>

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
            <select value={String(settings.duration)} onChange={e => updateSetting('duration', Number(e.target.value))}>
              {DURATIONS.map(d => <option key={d.value} value={String(d.value)}>{d.label}</option>)}
              <option value="120">2 min</option>
              <option value="300">5 min</option>
            </select>
          </div>
          <label className="checkbox"><input type="checkbox" checked={settings.seamlessLoop} onChange={e => updateSetting('seamlessLoop', e.target.checked)} /> Seamless loop (best for short durations)</label>
          <div className="meta">Recording uses <code>canvas.captureStream(60)</code> + <code>MediaRecorder</code>. WebM/VP9+Opus preferred, with fallback.</div>
          </div>
        </details>

        <details className="panel" open>
          <summary><span className="panel-title">Batch Mode</span></summary>
          <div className="panel-body">
          <div className="row" style={{marginBottom:10}}>
            <input type="number" min="1" max="24" value={batchCount} onChange={e => setBatchCount(e.target.value)} aria-label="Batch count" />
            {!batchRef.current.active ? <button className="btn" onClick={() => startBatch()} disabled={recording}>Start Batch</button> : <button className="btn danger" onClick={stopBatch}>Stop Batch</button>}
          </div>
          <button className="btn primary" style={{ width: '100%', marginBottom: 10 }} onClick={startBulkUpload} disabled={recording || batchRef.current.active}>Upload 24 Shorts Now</button>
          <div className="meta" style={{ marginBottom: 10 }}>Records 24 unique shorts (capped at 60s each) and uploads each one as public when OAuth is configured.</div>
          <div className="batch-list">
            {batchItems.map((it, i) => (
              <div key={i} className={`batch-item ${it.status}`}>#{i+1} {it.seed} <span>{it.status}</span></div>
            ))}
          </div>
          <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <div className="field"><label>Auto Hourly Upload</label></div>
            <div className="meta" style={{ marginBottom: 8 }}>Runs daily: 1 random unique short per hour, up to {HOURLY_LIMIT}/day. State is saved, so it resumes after a browser restart. Today: <strong>{hourlyRuns}/{HOURLY_LIMIT}</strong>.</div>
            <div className="row">
              {!autoHourly
                ? <button className="btn" onClick={() => startAutoHourly({ force: true })} disabled={recording || batchRef.current.active}>Start Hourly Auto</button>
                : <button className="btn danger" onClick={stopAutoHourly}>Stop Hourly Auto</button>}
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
          <div className="row">
            <button className="btn primary" onClick={handleUpload} disabled={!lastRecording}>Upload to YouTube</button>
            <button className="btn" onClick={copyMetadata}>Copy Metadata</button>
          </div>
          <div className="meta" style={{marginTop:8}}>24 uploads/day needs about 38,400 API quota units. Default projects allow only ~6 uploads/day; request a quota increase for full automation. Unverified projects may upload as private until audited.</div>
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
