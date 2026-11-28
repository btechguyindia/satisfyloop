// YouTube Data API v3 resumable upload (client-side).
// Requires an OAuth 2.0 Client ID (Web application) with YouTube Data API v3 enabled.

const GIS_SRC = 'https://accounts.google.com/gsi/client';
let gisLoaded = false;
let gisLoading = null;
let tokenClient = null;
let accessToken = null;
let tokenExpiry = 0;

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

export async function getAccessToken(clientId, scope = 'https://www.googleapis.com/auth/youtube.upload') {
  if (!clientId) throw new Error('Missing Google OAuth Client ID');
  await loadGis();
  if (accessToken && Date.now() < tokenExpiry - 60_000) return accessToken;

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
          resolve(accessToken);
        },
      });
      tokenClient.requestAccessToken({ prompt: accessToken ? '' : 'consent' });
    } catch (e) {
      reject(e);
    }
  });
}

export function clearToken() {
  accessToken = null;
  tokenExpiry = 0;
}

export async function uploadVideo({
  clientId,
  file,
  metadata,
  privacyStatus = 'private',
  madeForKids = false,
  categoryId = '24', // Entertainment
  onProgress,
}) {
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
    throw new Error(`YouTube init failed (${initRes.status}): ${text}`);
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) throw new Error('Missing resumable upload URL from YouTube');

  // Step 2: upload bytes (single shot; for very large files chunking could be added)
  await uploadWithProgress(uploadUrl, token, file, onProgress);

  // Step 3: finalize - the upload response contains video resource
  // uploadWithProgress resolves with response JSON
}

async function uploadWithProgress(uploadUrl, token, file, onProgress) {
  // Use XHR for upload progress
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', file.type || 'video/webm');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total, e.loaded, e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)); }
        catch { resolve({ raw: xhr.responseText }); }
      } else {
        reject(new Error(`YouTube upload failed (${xhr.status}): ${xhr.responseText}`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during YouTube upload'));
    xhr.send(file);
  });
}
