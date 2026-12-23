import { FULL_FRAME, getForm } from './layout.js';

/**
 * Shared-world canvas animation. Each device draws only its tile rect of a virtual
 * world of size (W / rect.w) x (H / rect.h), where W/H are local CSS pixels.
 *
 * Animation clock is driven by a shared mediaTime (seconds since play start),
 * not by requestAnimationFrame timestamps alone — so devices stay visually aligned.
 */
export class CanvasAnimPlayer {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.formId = '2x2';
    this.rect = FULL_FRAME;
    this.lang = 'ja';
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.playing = false;
    this.mediaTime = 0;
    this._baseHostTime = 0;
    this._baseMediaTime = 0;
    this._raf = 0;
    this._lastFrame = 0;
    this.fps = 0;
    this._frames = 0;
    this._fpsWindow = 0;
    this.onFps = null;
    this.getHostNow = () => Date.now();
  }

  setTile({ formId, rect, lang }) {
    this.formId = formId;
    this.rect = rect ?? FULL_FRAME;
    if (lang) this.lang = lang;
  }

  setAdjust({ scale, offsetX, offsetY }) {
    if (scale != null) this.scale = scale;
    if (offsetX != null) this.offsetX = offsetX;
    if (offsetY != null) this.offsetY = offsetY;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._cssW = w;
    this._cssH = h;
  }

  playAt(mediaTime) {
    this.mediaTime = mediaTime;
    this._baseMediaTime = mediaTime;
    this._baseHostTime = this.getHostNow();
    this.playing = true;
    this._ensureLoop();
  }

  pause(atMediaTime) {
    if (typeof atMediaTime === 'number') this.mediaTime = atMediaTime;
    else this.mediaTime = this.getMediaTime();
    this.playing = false;
  }

  seek(mediaTime) {
    this.mediaTime = mediaTime;
    this._baseMediaTime = mediaTime;
    this._baseHostTime = this.getHostNow();
  }

  getMediaTime() {
    if (!this.playing) return this.mediaTime;
    return this._baseMediaTime + (this.getHostNow() - this._baseHostTime) / 1000;
  }

  /**
   * Soft-correct animation clock toward host media time.
   * @returns {number} drift seconds
   */
  correctDrift(targetMediaTime, { softThreshold = 0.05, hardThreshold = 0.15 } = {}) {
    if (!this.playing) return 0;
    const local = this.getMediaTime();
    const drift = local - targetMediaTime;
    const abs = Math.abs(drift);
    if (abs >= hardThreshold) {
      this.seek(targetMediaTime);
    } else if (abs >= softThreshold) {
      // Nudge base so we converge over ~300ms
      const blend = targetMediaTime * 0.35 + local * 0.65;
      this.seek(blend);
    }
    return drift;
  }

  startPreview() {
    // Idle animation even when paused (frozen at mediaTime)
    this._ensureLoop();
  }

  stop() {
    this.playing = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _ensureLoop() {
    if (this._raf) return;
    this.resize();
    const loop = (ts) => {
      this._raf = requestAnimationFrame(loop);
      this._updateFps(ts);
      this.draw();
    };
    this._raf = requestAnimationFrame(loop);
  }

  _updateFps(ts) {
    if (!this._fpsWindow) this._fpsWindow = ts;
    this._frames += 1;
    if (ts - this._fpsWindow >= 500) {
      this.fps = Math.round((this._frames * 1000) / (ts - this._fpsWindow));
      this._frames = 0;
      this._fpsWindow = ts;
      this.onFps?.(this.fps);
    }
  }

  draw() {
    const ctx = this.ctx;
    const w = this._cssW || this.canvas.clientWidth;
    const h = this._cssH || this.canvas.clientHeight;
    const t = this.getMediaTime();
    const rect = this.rect;

    // Virtual world size
    const worldW = w / rect.w;
    const worldH = h / rect.h;

    // Camera origin for this tile + bezel adjust
    const camX = rect.x * worldW - this.offsetX / this.scale;
    const camY = rect.y * worldH - this.offsetY / this.scale;

    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f7f5f0';
    ctx.fillRect(0, 0, w, h);

    ctx.translate(w / 2, h / 2);
    ctx.scale(this.scale, this.scale);
    ctx.translate(-w / 2, -h / 2);
    ctx.translate(-camX, -camY);

    this._drawWorld(ctx, worldW, worldH, t);

    ctx.restore();

    ctx.fillStyle = '#6b6862';
    ctx.font = "600 12px 'JetBrains Mono', monospace";
    ctx.fillText(`t=${t.toFixed(2)}s`, 12, 22);
  }

  _drawWorld(ctx, worldW, worldH, t) {
    // Tile guides with position names
    getForm(this.formId).tiles.forEach((tile, i) => {
      const x = tile.x * worldW;
      const y = tile.y * worldH;
      const tw = tile.w * worldW;
      const th = tile.h * worldH;
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#efece6';
      ctx.fillRect(x, y, tw, th);
      ctx.strokeStyle = '#f7f5f0';
      ctx.lineWidth = 8;
      ctx.strokeRect(x, y, tw, th);
      ctx.fillStyle = 'rgba(107,104,98,0.55)';
      ctx.font = `600 ${Math.min(tw, th) * 0.1}px 'Roboto Flex', 'Noto Sans JP', sans-serif`;
      ctx.fillText(tile.name[this.lang] ?? tile.name.ja, x + 16, y + 16 + Math.min(tw, th) * 0.1);
    });

    // Giant digital clock centered in world
    const clock = formatClock(t);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1f1f1f';
    ctx.font = `500 ${Math.min(worldW, worldH) * 0.14}px 'JetBrains Mono', monospace`;
    ctx.fillText(clock, worldW / 2, worldH / 2);

    // Orbiting ball crossing tiles
    const cx = worldW / 2 + Math.cos(t * 1.2) * worldW * 0.32;
    const cy = worldH / 2 + Math.sin(t * 0.9) * worldH * 0.28;
    const radius = Math.min(worldW, worldH) * 0.06;

    // Trail / ripple
    for (let i = 4; i >= 0; i--) {
      const k = i / 4;
      const px = worldW / 2 + Math.cos((t - k * 0.18) * 1.2) * worldW * 0.32;
      const py = worldH / 2 + Math.sin((t - k * 0.18) * 0.9) * worldH * 0.28;
      ctx.beginPath();
      ctx.arc(px, py, radius * (0.45 + (1 - k) * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(43,91,132,${0.06 + (1 - k) * 0.18})`;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#2b5b84';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Sweeping beam
    const beamX = ((t * 180) % (worldW + 120)) - 60;
    const grad = ctx.createLinearGradient(beamX - 40, 0, beamX + 40, 0);
    grad.addColorStop(0, 'rgba(31,31,31,0)');
    grad.addColorStop(0.5, 'rgba(31,31,31,0.05)');
    grad.addColorStop(1, 'rgba(31,31,31,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(beamX - 40, 0, 80, worldH);

    // Expanding ripple from center
    const ripple = ((t * 140) % (Math.min(worldW, worldH) * 0.6));
    ctx.beginPath();
    ctx.arc(worldW / 2, worldH / 2, ripple, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(43,91,132,${0.6 - 0.6 * ripple / (Math.min(worldW, worldH) * 0.6)})`;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}

function formatClock(t) {
  const ms = Math.floor((t % 1) * 1000);
  const total = Math.floor(t);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
