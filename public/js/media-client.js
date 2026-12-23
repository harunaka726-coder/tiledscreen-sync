/**
 * Host-side upload and client-side download of the room's temporary video.
 */

export class UploadError extends Error {
  constructor(status, code) {
    super(code || `HTTP ${status}`);
    this.status = status;
    this.code = code;
  }
}

/** POST the file to the room's temp slot. Resolves with the server's media meta. */
export function uploadMedia({ code, hostToken, file, duration, onProgress }) {
  return new Promise((resolve, reject) => {
    const q = new URLSearchParams({ name: file.name, duration: String(duration || 0) });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/rooms/${encodeURIComponent(code)}/media?${q}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Host-Token', hostToken);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON error page */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.media) resolve(body.media);
      else reject(new UploadError(xhr.status, body?.error));
    };
    xhr.onerror = () => reject(new UploadError(0, 'network'));
    xhr.send(file);
  });
}

/**
 * Plays the room media by streaming it straight into the <video> (never copied into memory).
 * Reports { mediaVersion, status, progress, readyState, bufferedEnd, duration, error } via onStatus.
 *
 * status: idle | loading | ready | local | fallback
 *   loading:  progress = share of the ready threshold buffered so far
 *   fallback: network / decode / timeout failure; this device shows the Canvas animation instead
 */
export class MediaLoader {
  constructor(player, onStatus) {
    this.player = player;
    this.onStatus = onStatus;
    this.status = { mediaVersion: null, status: 'idle', progress: 0 };
    this._abort = null;
    this._lastEmit = 0;
  }

  _emit(patch, force = false) {
    this.status = { ...this.status, ...patch };
    const now = performance.now();
    if (!force && now - this._lastEmit < 250) return;
    this._lastEmit = now;
    this.onStatus({ ...this.status });
  }

  /** Merge fields (e.g. a new mediaVersion or fresh buffer snapshot) and report immediately. */
  update(patch) {
    this._emit(patch, true);
  }

  cancel() {
    this._abort?.abort();
    this._abort = null;
  }

  reset() {
    this.cancel();
    this.player.unload();
    this._emit({ mediaVersion: null, status: 'idle', progress: 0, error: null, readyState: 0, bufferedEnd: 0, duration: 0 }, true);
  }

  async loadRemote(meta) {
    this.cancel();
    const ac = new AbortController();
    this._abort = ac;
    this._emit({ mediaVersion: meta.mediaVersion, status: 'loading', progress: 0, error: null }, true);
    try {
      const snap = await this.player.loadStream(meta.url, {
        signal: ac.signal,
        onProgress: (p, s) => this._emit({ progress: p, ...s }),
      });
      if (ac.signal.aborted) return;
      this._emit({ status: 'ready', progress: 1, ...snap }, true);
    } catch (err) {
      if (ac.signal.aborted || err?.code === 'aborted') return;
      console.warn('stream failed, falling back to canvas', err);
      this._emit({ status: 'fallback', error: err?.code || String(err?.message || err) }, true);
    }
  }

  /** Fallback: the user picks the same file locally. `mediaVersion` ties it to the host's current media. */
  async loadLocal(file, mediaVersion) {
    this.cancel();
    this._emit({ mediaVersion, status: 'loading', progress: 0, error: null }, true);
    try {
      const snap = await this.player.loadSource(file);
      this._emit({ status: 'local', progress: 1, ...snap }, true);
      return snap;
    } catch (err) {
      this._emit({ status: 'fallback', error: 'decode' }, true);
      throw err;
    }
  }
}