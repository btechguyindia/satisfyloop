// YouTube Data API v3 resumable upload (client-side).
// Requires an OAuth 2.0 Client ID (Web application) with YouTube Data API v3 enabled.

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_KEY = 'sl_yt_access_token';
const TOKEN_EXPIRY_KEY = 'sl_yt_token_expiry';
const TOKEN_SCOPE_KEY = 'sl_yt_token_scope';
export const UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube';
let gisLoaded = false;
let gisLoading = null;
let tokenClient = null;
let accessToken = localStorage.getItem(TOKEN_KEY) || null;
let tokenExpiry = Number(localStorage.getItem(TOKEN_EXPIRY_KEY) || 0);
let tokenScope = localStorage.getItem(TOKEN_SCOPE_KEY) || '';

export function loadGis() {
  if (gisLoaded) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => { gisLoaded = true; resolve(); });
      existing.addEventListener('error', reject);
      if (window.google?.accounts?.oauth2) { gisLoaded = true; resolve(); }
      return;
    }
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => { gisLoaded = true; resolve(); };
    s.onerror = () => reject(new Error('Failed to load Google Identity Services'));
    document.head.appendChild(s);
  });
  return gisLoading;
}

export async function getAccessToken(clientId, scope = UPLOAD_SCOPE) {
  if (!clientId) throw new Error('Missing Google OAuth Client ID');
  await loadGis();
  const cachedScope = tokenScope || UPLOAD_SCOPE;
  // The full `youtube` scope also covers uploads; the narrow upload scope does not cover edits.
  const scopeSatisfied = cachedScope === scope || (scope === UPLOAD_SCOPE && cachedScope === YOUTUBE_SCOPE);
  if (accessToken && Date.now() < tokenExpiry - 5 * 60_000 && scopeSatisfied) return accessToken;
  if (accessToken && !scopeSatisfied) clearToken();
  const hadToken = !!accessToken;

  return new Promise((resolve, reject) => {
    try {
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope,
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          accessToken = resp.access_token;
          tokenExpiry = Date.now() + (Number(resp.expires_in || 3600) * 1000);
          tokenScope = scope;
          try {
            localStorage.setItem(TOKEN_KEY, accessToken);
            localStorage.setItem(TOKEN_EXPIRY_KEY, String(tokenExpiry));
            localStorage.setItem(TOKEN_SCOPE_KEY, scope);
          } catch {}
          resolve(accessToken);
        },
      });
      tokenClient.requestAccessToken({ prompt: hadToken && scopeSatisfied ? '' : 'consent' });
    } catch (e) {
      reject(e);
    }
  });
}

export function clearToken() {
  accessToken = null;
  tokenExpiry = 0;
  tokenScope = '';
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
    localStorage.removeItem(TOKEN_SCOPE_KEY);
  } catch {}
}

function assertShortVideo(durationMs, videoWidth, videoHeight) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error('Shorts-only upload blocked: video duration is unavailable.');
  }
  if (durationMs > 180_000) {
    throw new Error('Shorts-only upload blocked: videos must be 3 minutes or shorter.');
  }
  if (!Number.isFinite(videoWidth) || !Number.isFinite(videoHeight) || videoWidth <= 0 || videoHeight <= videoWidth) {
    throw new Error('Shorts-only upload blocked: video must be vertical (portrait).');
  }
}

export async function uploadVideo({
  clientId,
  file,
  durationMs,
  videoWidth,
  videoHeight,
  metadata,
  privacyStatus = 'private',
  madeForKids = false,
  categoryId = '24', // Entertainment
  thumbnail = null,
  onProgress,
  signal,
}) {
  assertShortVideo(durationMs, videoWidth, videoHeight);
  const token = await getAccessToken(clientId);
  const snippet = {
    title: metadata.title,
    description: metadata.description,
    tags: metadata.tags || [],
    categoryId,
  };
  const status = {
    privacyStatus,
    selfDeclaredMadeForKids: !!madeForKids,
  };

  // Step 1: initiate resumable upload
  const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(file.size),
      'X-Upload-Content-Type': file.type || 'video/webm',
    },
    body: JSON.stringify({ snippet, status }),
  });

  if (!initRes.ok) {
    const text = await initRes.text();
    const err = new Error(`YouTube init failed (${initRes.status}): ${text}`);
    err.status = initRes.status;
    err.body = text;
    err.reason = extractYoutubeReason(text);
    throw err;
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) throw new Error('Missing resumable upload URL from YouTube');

  // Step 2: upload bytes (single shot; for very large files chunking could be added)
  const video = await uploadWithProgress(uploadUrl, token, file, onProgress, signal);

  // Step 3: try the custom thumbnail. Shorts sometimes need a retry after the
  // video finishes processing, so callers also queue the thumbnail for later.
  let thumbnailError = null;
  if (thumbnail && video?.id) {
    try {
      await uploadThumbnail({ clientId, videoId: video.id, image: thumbnail });
    } catch (e) {
      thumbnailError = e?.message || String(e);
    }
  }
  return Object.assign({}, video, {
    thumbnailSet: !!thumbnail && !thumbnailError,
    thumbnailError,
  });
}

export async function uploadThumbnail({ clientId, videoId, image }) {
  if (!clientId) throw new Error('Missing Google OAuth Client ID');
  if (!videoId) throw new Error('Missing YouTube video ID');
  if (!image) throw new Error('Missing thumbnail image');
  const token = await getAccessToken(clientId);
  const type = image.type || 'image/jpeg';
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': type,
      },
      body: image,
    }
  );
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`Thumbnail upload failed (${res.status}): ${text}`);
    err.status = res.status;
    err.body = text;
    err.reason = extractYoutubeReason(text);
    throw err;
  }
  return res.json().catch(() => ({}));
}

export async function listMyVideos(clientId, maxResults = 50) {
  if (!clientId) throw new Error('Missing Google OAuth Client ID');
  const token = await getAccessToken(clientId, YOUTUBE_SCOPE);
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&mine=true&maxResults=${Math.min(50, Math.max(1, maxResults))}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Listing videos failed (${res.status}): ${text}`);
    err.status = res.status;
    err.reason = extractYoutubeReason(text);
    throw err;
  }
  const data = JSON.parse(text || '{}');
  return data.items || [];
}

export async function updateVideoMetadata(clientId, videoId, { title, description, tags }) {
  if (!clientId) throw new Error('Missing Google OAuth Client ID');
  if (!videoId) throw new Error('Missing video ID');
  const token = await getAccessToken(clientId, YOUTUBE_SCOPE);

  // Preserve YouTube-managed snippet fields (category, language, etc.).
  const getRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const getText = await getRes.text();
  if (!getRes.ok) {
    const err = new Error(`Reading video failed (${getRes.status}): ${getText}`);
    err.status = getRes.status;
    err.reason = extractYoutubeReason(getText);
    throw err;
  }
  const current = JSON.parse(getText || '{}').items?.[0];
  if (!current?.snippet) throw new Error(`Video ${videoId} not found on this channel`);

  const snippet = {
    ...current.snippet,
    title: String(title || current.snippet.title).slice(0, 100),
    description: String(description ?? current.snippet.description).slice(0, 5000),
    tags: Array.isArray(tags) ? tags.filter(Boolean).slice(0, 60) : current.snippet.tags || [],
  };
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ id: videoId, snippet }),
    }
  );
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Updating video failed (${res.status}): ${text}`);
    err.status = res.status;
    err.reason = extractYoutubeReason(text);
    throw err;
  }
  return JSON.parse(text || '{}');
}

export function hasCachedAccessToken() {
  const scope = tokenScope || UPLOAD_SCOPE;
  return !!accessToken && Date.now() < tokenExpiry - 5 * 60_000 &&
    (scope === UPLOAD_SCOPE || scope === YOUTUBE_SCOPE);
}

export function extractYoutubeReason(text = '') {
  try {
    const obj = typeof text === 'string' ? JSON.parse(text) : text;
    return obj?.error?.errors?.[0]?.reason || obj?.error?.status || '';
  } catch {
    const m = String(text).match(/"reason"\s*:\s*"([^"]+)"/);
    return m ? m[1] : '';
  }
}

export function isUploadLimitExceeded(err) {
  const reason = err?.reason || extractYoutubeReason(err?.body || err?.message || '');
  return reason === 'uploadLimitExceeded';
}

async function uploadWithProgress(uploadUrl, token, file, onProgress, signal) {
  // Use XHR for upload progress
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (fn, value) => { if (settled) return; settled = true; cleanup(); fn(value); };
    const cleanup = () => {
      try { signal?.removeEventListener?.('abort', onAbort); } catch {}
    };
    const onAbort = () => {
      try { xhr.abort(); } catch {}
      const err = new Error('Upload cancelled.');
      err.name = 'AbortError';
      err.cancelled = true;
      finish(reject, err);
    };
    if (signal?.aborted) { onAbort(); return; }
    try { signal?.addEventListener?.('abort', onAbort, { once: true }); } catch {}
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', file.type || 'video/webm');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total, e.loaded, e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { finish(resolve, JSON.parse(xhr.responseText)); }
        catch { finish(resolve, { raw: xhr.responseText }); }
      } else {
        const err = new Error(`YouTube upload failed (${xhr.status}): ${xhr.responseText}`);
        err.status = xhr.status;
        err.body = xhr.responseText;
        err.reason = extractYoutubeReason(xhr.responseText);
        finish(reject, err);
      }
    };
    xhr.onerror = () => finish(reject, new Error('Network error during YouTube upload'));
    xhr.ontimeout = () => {
      try { xhr.abort(); } catch {}
      finish(reject, new Error('YouTube upload timed out (120s).'));
    };
    xhr.onabort = () => {
      if (signal?.aborted) return; // handled by onAbort
      const err = new Error('Upload cancelled.');
      err.name = 'AbortError';
      err.cancelled = true;
      finish(reject, err);
    };
    xhr.timeout = 120_000;
    xhr.send(file);
  });
}
