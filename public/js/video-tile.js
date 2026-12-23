import { FULL_FRAME } from './layout.js';

/** A streamed video counts as ready once this many seconds are buffered ahead (or canplaythrough fires). */
export const STREAM_READY_AHEAD_SEC = 2;
/** Give up on a stream that is not ready within this time. */
export const STREAM_TIMEOUT_MS = 10000;

export class StreamError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

/**
 * Shows one normalized rect { x, y, w, h } of a full-frame video by scaling the
 * <video> element by (1/w, 1/h) and translating so the rect fills the viewport.
 */
export class VideoTilePlayer {
  /**
   * @param {HTMLVideoElement} video
   */
  constructor(video) {
    this.video = video;
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.preload = 'auto';
    this.video.crossOrigin = 'anonymous';
    this.rect = FULL_FRAME;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.objectUrl = null;
    this.playing = false;
    this._driftRateUntil = 0;
  }

  setRect(rect) {
    this.rect = rect ?? FULL_FRAME;
    this.applyTransform();
  }

  setAdjust({ scale, offsetX, offsetY }) {
    if (scale != null) this.scale = scale;
    if (offsetX != null) this.offsetX = offsetX;
    if (offsetY != null) this.offsetY = offsetY;
    this.applyTransform();
  }

  hasSource() {
    return !!this.video.currentSrc && this.video.readyState >= 1;
  }

  /**
   * Load a Blob/File (via object URL) or a plain URL. Resolves once metadata and the
   * first frame are available; waits briefly for canplaythrough but does not require it,
   * because iOS often withholds buffering until play().
   */
  async loadSource(source) {
    this.unload();
    let src = source;
    if (source instanceof Blob) {
      this.objectUrl = URL.createObjectURL(source);
      src = this.objectUrl;
    }
    this.video.src = src;
    this.video.load();
    await waitForEvent(this.video, 'loadedmetadata', 20000);
    await Promise.race([
      waitForEvent(this.video, 'canplaythrough', 6000).catch(() => {}),
      new Promise((r) => setTimeout(r, 6000)),
    ]);
    this.applyTransform();
    return this.snapshot();
  }

  /** Seconds buffered contiguously from currentTime. */
  bufferedAhead() {
    const v = this.video;
    const now = v.currentTime;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= now + 0.1 && v.buffered.end(i) > now) return v.buffered.end(i) - now;
    }
    return 0;
  }

  /**
   * Stream a URL straight into the <video> (no Blob/ArrayBuffer copy). Resolves when
   * canplaythrough fires or STREAM_READY_AHEAD_SEC are buffered (or the whole clip, if shorter).
   * Rejects with StreamError: 'network' | 'decode' | 'timeout' | 'aborted'.
   */
  loadStream(url, { aheadSec = STREAM_READY_AHEAD_SEC, timeoutMs = STREAM_TIMEOUT_MS, signal, onProgress } = {}) {
    this.unload();
    const v = this.video;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poll);
        for (const name of EVENTS) v.removeEventListener(name, check);
        v.removeEventListener('canplaythrough', ready);
        v.removeEventListener('error', fail);
        signal?.removeEventListener('abort', abort);
        if (err) {
          this.unload();
          reject(err);
        } else {
          this.applyTransform();
          resolve(this.snapshot());
        }
      };
      const ready = () => finish();
      const fail = () => {
        const code = v.error?.code;
        // Browsers report an unreachable URL (or a CORS rejection) as SRC_NOT_SUPPORTED (4) before any
        // metadata arrives, so 4 only means "decode" once the file has actually started loading.
        const decode = code === 3 || (code === 4 && v.readyState >= 1);
        finish(new StreamError(decode ? 'decode' : 'network', v.error?.message));
      };
      const abort = () => finish(new StreamError('aborted'));
      const check = () => {
        if (v.readyState < 1) return;
        const d = Number.isFinite(v.duration) ? v.duration : 0;
        const need = d ? Math.min(aheadSec, Math.max(0, d - v.currentTime - 0.1)) : aheadSec;
        const ahead = this.bufferedAhead();
        onProgress?.(need ? Math.min(1, ahead / need) : 1, this.snapshot());
        if (ahead >= need && v.readyState >= 2) finish();
      };
      const timer = setTimeout(() => finish(new StreamError('timeout')), timeoutMs);
      const poll = setInterval(check, 250);
      for (const name of EVENTS) v.addEventListener(name, check);
      v.addEventListener('canplaythrough', ready);
      v.addEventListener('error', fail);
      if (signal?.aborted) return abort();
      signal?.addEventListener('abort', abort);
      v.src = url;
      v.load();
    });
  }

  unload() {
    this.pause();
    this.video.removeAttribute('src');
    this.video.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }

  snapshot() {
    const v = this.video;
    let bufferedEnd = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.1) bufferedEnd = Math.max(bufferedEnd, v.buffered.end(i));
    }
    return {
      readyState: v.readyState,
      bufferedEnd,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
    };
  }

  /**
   * The <video> is sized to the whole wall (all screens, assuming each has this screen's shape)
   * and uses object-fit: cover, so the picture keeps its aspect and is cropped rather than stretched.
   * It is then shifted so this screen's rect lands in the viewport.
   */
  applyTransform() {
    const { x, y, w, h } = this.rect;
    const stage = this.video.parentElement;
    const vw = stage?.clientWidth || window.innerWidth;
    const vh = stage?.clientHeight || window.innerHeight;
    const wallW = (vw / w) * this.scale;
    const wallH = (vh / h) * this.scale;
    const tx = -x * wallW + this.offsetX;
    const ty = -y * wallH + this.offsetY;
    Object.assign(this.video.style, {
      width: `${wallW}px`,
      height: `${wallH}px`,
      right: 'auto',
      bottom: 'auto',
      transformOrigin: '0 0',
      transform: `translate(${tx}px, ${ty}px)`,
    });
  }

  /** Seek ahead of a scheduled start so play() at the deadline does not also pay seek latency. */
  prepare(mediaTime) {
    this.seek(mediaTime);
  }

  async playAt(mediaTime) {
    // play() on an ended video restarts from 0, so always seek explicitly in that case.
    if (this.video.ended || Math.abs(this.video.currentTime - mediaTime) > 0.03) this.seek(mediaTime);
    this.video.playbackRate = 1;
    await this.video.play();
    this.playing = true;
  }

  pause(mediaTime) {
    this.video.pause();
    this.playing = false;
    this.video.playbackRate = 1;
    if (typeof mediaTime === 'number') this.seek(mediaTime);
  }

  seek(mediaTime) {
    try {
      this.video.currentTime = Math.max(0, mediaTime);
    } catch {
      /* not seekable yet */
    }
  }

  getMediaTime() {
    return this.video.currentTime || 0;
  }

  /**
   * Soft drift correction: nudge playbackRate toward target, or hard-seek if large.
   * @returns {number} signed drift in seconds (local - target)
   */
  correctDrift(targetMediaTime, { softThreshold = 0.05, hardThreshold = 0.25 } = {}) {
    if (!this.playing || this.video.paused) return 0;
    const drift = this.video.currentTime - targetMediaTime;
    const abs = Math.abs(drift);

    if (abs >= hardThreshold) {
      this.video.currentTime = targetMediaTime;
      this.video.playbackRate = 1;
      this._driftRateUntil = 0;
      return drift;
    }

    if (abs >= softThreshold) {
      this.video.playbackRate = drift > 0 ? 0.96 : 1.04;
      this._driftRateUntil = performance.now() + 400;
    } else if (this._driftRateUntil && performance.now() > this._driftRateUntil) {
      this.video.playbackRate = 1;
      this._driftRateUntil = 0;
    }
    return drift;
  }
}

const EVENTS = ['loadedmetadata', 'loadeddata', 'progress', 'canplay'];

function waitForEvent(el, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`${name} timeout`));
    }, timeoutMs);
    const ok = () => {
      cleanup();
      resolve();
    };
    const err = () => {
      cleanup();
      reject(new Error(el.error?.message || 'media error'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      el.removeEventListener(name, ok);
      el.removeEventListener('error', err);
    };
    el.addEventListener(name, ok);
    el.addEventListener('error', err);
  });
}
